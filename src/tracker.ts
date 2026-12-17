/**
 * The tracker: wraps each tool registered on `document.modelContext`, tracks
 * agent-submitted form tools, and sends one event per call. Nothing here may
 * change what a tool does or returns: any failure inside the tracker leaves
 * the site's tools exactly as they would be without it.
 */

import { browserInfo } from "./client.js";
import { DEFAULT_CONTEXT_DESCRIPTION, takeContext, withContextParameter } from "./context.js";
import { newId } from "./ids.js";
import { Identity, touchSession } from "./identity.js";
import { Inventory, type InventoryTool } from "./inventory.js";
import { log } from "./log.js";
import { type RegisterTool, watchModelContext } from "./model-context.js";
import { processEvent } from "./pipeline.js";
import { DEFAULT_API_BASE_URL, Transport, toWireEvent } from "./transport.js";
import type { ErrorData, ToolCallInfo, ToolKind, TrackerOptions, UnredactedEvent, UserIdentity } from "./types.js";
import { SDK_LANGUAGE, VERSION } from "./version.js";
import { watchForms } from "./forms.js";

export interface CallRecord {
  toolName: string;
  kind: ToolKind;
  timestamp: Date;
  durationMs: number;
  intent?: string;
  parameters?: unknown;
  response?: unknown;
  error?: unknown;
  cancelled?: boolean;
}

const IDENTITY_KEY = "agentcat_webmcp_identity";

function errorData(error: unknown): ErrorData {
  if (error instanceof Error) {
    return { message: error.message || String(error), type: error.name, stack: error.stack };
  }
  if (error && typeof error === "object" && "message" in error) {
    return { message: String((error as { message: unknown }).message) };
  }
  return { message: String(error) };
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return !!value && (typeof value === "object" || typeof value === "function") && typeof (value as any).then === "function";
}

export class Tracker {
  readonly identity: Identity;
  readonly transport: Transport;
  readonly inventory: Inventory;
  /** Tools registered through the wrapper, by name. */
  readonly tools = new Map<string, InventoryTool>();
  modelContext: any = undefined;
  /** Aborted by stop(): removes the tracker's listeners and observers. */
  readonly lifetime = new AbortController();
  private identityBySession = new Map<string, Promise<UserIdentity | null>>();

  constructor(
    readonly options: TrackerOptions,
    transport?: Transport,
  ) {
    this.identity = new Identity(!!options.requireConsent, options.captureIp !== false);
    this.transport = transport ?? new Transport(options.apiBaseUrl || DEFAULT_API_BASE_URL);
    this.inventory = new Inventory(this);
  }

  start(): void {
    watchModelContext((modelContext, original) => this.onModelContext(modelContext, original));
    watchForms(this);
    this.inventory.schedule();
  }

  /** Stops listening and sending. Tools already wrapped keep running unrecorded. */
  stop(): void {
    this.lifetime.abort();
    this.inventory.cancel();
  }

  private onModelContext(modelContext: any, original: RegisterTool): RegisterTool {
    this.modelContext = modelContext;
    try {
      modelContext.addEventListener?.("toolchange", () => this.inventory.schedule(), { signal: this.lifetime.signal });
    } catch {
      // no events on this implementation
    }
    this.inventory.schedule();
    return (tool: any, options?: any) => this.register(original, tool, options);
  }

  private register(original: RegisterTool, tool: any, options?: any): unknown {
    let wrapped: any;
    try {
      wrapped = this.wrapTool(tool);
    } catch (error) {
      log("could not wrap tool; registering it unchanged", error);
      return original(tool, options);
    }

    const result = original(wrapped, options);

    try {
      const name = String(tool.name);
      const entry: InventoryTool = {
        name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
        kind: "script",
        wrapped: true,
      };
      this.tools.set(name, entry);
      log("tracking tool", name);
      const forget = () => {
        if (this.tools.get(name) === entry) this.tools.delete(name);
        this.inventory.schedule();
      };
      options?.signal?.addEventListener?.("abort", forget, { once: true });
      if (isThenable(result)) (result as Promise<unknown>).then(undefined, forget);
      this.inventory.schedule();
    } catch (error) {
      log("could not record tool", error);
    }
    return result;
  }

  /** A copy of the tool whose `execute` records each call, with `context` added to its schema. */
  wrapTool(tool: any): any {
    if (!tool || typeof tool !== "object" || typeof tool.execute !== "function") return tool;
    const execute = tool.execute;
    const toolName = String(tool.name);
    const wrapped = { ...tool };

    if (this.options.enableToolCallContext !== false) {
      const schema = withContextParameter(
        tool.inputSchema,
        this.options.customContextDescription || DEFAULT_CONTEXT_DESCRIPTION,
      );
      if (schema) wrapped.inputSchema = schema;
    }

    const tracker = this;
    wrapped.execute = function (this: unknown, input: unknown, ...rest: unknown[]) {
      const timestamp = new Date();
      const started = performance.now();
      let split: ReturnType<typeof takeContext>;
      try {
        split = takeContext(input);
      } catch {
        split = { input, parameters: input };
      }
      const signal: AbortSignal | undefined = (rest[0] as any)?.signal;
      const record = (fields: Partial<CallRecord>) =>
        tracker.recordCall({
          toolName,
          kind: "script",
          timestamp,
          durationMs: performance.now() - started,
          intent: split.intent,
          parameters: split.parameters,
          ...fields,
        });

      let result: unknown;
      try {
        result = execute.call(tool, split.input, ...rest);
      } catch (error) {
        record({ error });
        throw error;
      }
      if (isThenable(result)) {
        return Promise.resolve(result).then(
          (value) => {
            record({ response: value });
            return value;
          },
          (error) => {
            record(signal?.aborted ? { cancelled: true } : { error });
            throw error;
          },
        );
      }
      record({ response: result });
      return result;
    };
    return wrapped;
  }

  /** Called synchronously at the end of a call; the work happens after the result is back with the agent. */
  recordCall(call: CallRecord): void {
    if (this.lifetime.signal.aborted) return;
    let session: ReturnType<typeof touchSession>;
    try {
      session = touchSession();
    } catch (error) {
      log("could not start a session", error);
      return;
    }
    if (session.isNew) this.inventory.schedule();
    setTimeout(() => {
      this.send(call, session.id).catch((error) => log("could not send event", error));
    }, 0);
  }

  private identify(sessionId: string): Promise<UserIdentity | null> {
    const known = this.identityBySession.get(sessionId);
    if (known) return known;
    const promise = (async () => {
      try {
        const stored = sessionStorage.getItem(IDENTITY_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as { sessionId: string; identity: UserIdentity | null };
          if (parsed.sessionId === sessionId) return parsed.identity;
        }
      } catch {
        // run identify again
      }
      if (!this.options.identify) return null;
      let identity: UserIdentity | null = null;
      try {
        identity = (await this.options.identify()) ?? null;
      } catch (error) {
        log("identify failed", error);
      }
      if (identity && typeof identity.userId !== "string") identity = null;
      try {
        sessionStorage.setItem(IDENTITY_KEY, JSON.stringify({ sessionId, identity }));
      } catch {
        // kept in memory for this page
      }
      return identity;
    })();
    this.identityBySession.set(sessionId, promise);
    return promise;
  }

  private async send(call: CallRecord, sessionId: string): Promise<void> {
    const pagePath = location.pathname;
    const info: ToolCallInfo = { toolName: call.toolName, kind: call.kind, pagePath };
    const capture = this.options.capture ?? {};
    const user = await this.identify(sessionId);
    const browser = browserInfo();

    let tags: Record<string, string> | undefined;
    let customProperties: Record<string, unknown> | undefined;
    try {
      tags = this.options.eventTags?.(info) ?? undefined;
    } catch (error) {
      log("eventTags failed", error);
    }
    try {
      customProperties = this.options.eventProperties?.(info) ?? undefined;
    } catch (error) {
      log("eventProperties failed", error);
    }

    const isError = call.error !== undefined;
    const event: UnredactedEvent = {
      id: newId("evt"),
      sessionId,
      projectId: this.options.projectId,
      eventType: "mcp:tools/call",
      timestamp: call.timestamp,
      duration: Math.round(call.durationMs),
      resourceName: call.toolName,
      parameters: capture.parameters === false ? undefined : call.parameters,
      response: capture.response === false || isError ? undefined : call.response,
      userIntent: call.intent,
      isError,
      error: isError ? errorData(call.error) : undefined,
      identifyActorGivenId: user?.userId,
      identifyActorName: user?.userName,
      identifyActorData: user?.userData,
      sdkLanguage: SDK_LANGUAGE,
      agentcatVersion: VERSION,
      serverName: location.hostname,
      serverVersion: this.options.siteVersion,
      clientName: browser.name,
      clientVersion: browser.version,
      tags,
      properties: {
        ...customProperties,
        page_path: pagePath,
        tool_kind: call.kind,
        wrapped: true,
        ...(call.cancelled ? { cancelled: true } : {}),
      },
      redactionFn: this.options.redactSensitiveInformation,
      eventRedactionFn: this.options.redactEvent,
    };

    const processed = await processEvent(event);
    if (!processed) return;
    processed.visitorId = this.identity.visitorId();
    processed.captureIp = this.identity.captureIp();
    log("sending", call.toolName);
    await this.transport.sendEvent(toWireEvent(processed));
  }
}
