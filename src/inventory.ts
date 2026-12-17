/**
 * The page's tools, sent to `POST /v1/public/server-info/` once per session
 * and whenever they change. Each entry says whether it is a script or form
 * tool and whether the tracker sees its calls. The server combines the day's
 * lists from every page into one inventory for the site.
 */

import { formTools } from "./forms.js";
import { currentSessionId } from "./identity.js";
import { log } from "./log.js";
import type { Tracker } from "./tracker.js";
import type { ToolKind } from "./types.js";
import { SDK_LANGUAGE } from "./version.js";

export interface InventoryTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: unknown;
  kind: ToolKind;
  /** True when the tracker records this tool's calls. */
  wrapped: boolean;
}

const SENT_KEY = "agentcat_webmcp_inventory";
const DEBOUNCE_MS = 1000;
const NO_SESSION = "none";

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function plain(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

export class Inventory {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly tracker: Tracker) {}

  schedule(): void {
    if (this.tracker.lifetime.signal.aborted) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush().catch((error) => log("could not send tool inventory", error));
    }, DEBOUNCE_MS);
  }

  cancel(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Every tool on the page: wrapped script tools, form tools, then tools registered before the tracker loaded. */
  async collect(): Promise<InventoryTool[]> {
    const tools = new Map<string, InventoryTool>();
    for (const tool of this.tracker.tools.values()) tools.set(tool.name, tool);
    const forms = formTools();
    for (const form of forms) {
      if (!tools.has(form.name)) {
        tools.set(form.name, { name: form.name, description: form.description, kind: "form", wrapped: true });
      }
    }
    const modelContext = this.tracker.modelContext;
    if (modelContext && typeof modelContext.getTools === "function") {
      try {
        const registered: any[] = await modelContext.getTools();
        for (const tool of registered ?? []) {
          const name = tool?.name;
          if (typeof name !== "string" || tools.has(name)) continue;
          tools.set(name, {
            name,
            title: tool.title ?? undefined,
            description: tool.description ?? undefined,
            inputSchema: typeof tool.inputSchema === "string" ? safeParse(tool.inputSchema) : tool.inputSchema ?? undefined,
            annotations: tool.annotations ?? undefined,
            kind: "script",
            wrapped: false,
          });
        }
      } catch (error) {
        log("getTools failed", error);
      }
    }
    return Array.from(tools.values())
      .map((tool) => {
        const entry: Record<string, unknown> = { ...tool, inputSchema: plain(tool.inputSchema), annotations: plain(tool.annotations) };
        for (const key of Object.keys(entry)) if (entry[key] === undefined) delete entry[key];
        return entry as unknown as InventoryTool;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async flush(): Promise<void> {
    const tools = await this.collect();
    if (tools.length === 0) return;
    const sessionId = currentSessionId() ?? NO_SESSION;
    const fingerprint = hash(JSON.stringify(tools));
    const sent = this.sentThisSession(sessionId);
    if (sent.includes(fingerprint)) return;

    const body: Record<string, unknown> = {
      project_id: this.tracker.options.projectId,
      server_name: location.hostname,
      sdk_language: SDK_LANGUAGE,
      features: { tools },
    };
    if (this.tracker.options.siteVersion) body.server_version = this.tracker.options.siteVersion;
    if (await this.tracker.transport.sendServerInfo(body)) {
      this.remember(sessionId, [...sent, fingerprint]);
    }
  }

  private sentThisSession(sessionId: string): string[] {
    try {
      const stored = JSON.parse(sessionStorage.getItem(SENT_KEY) || "null") as { sessionId: string; sent: string[] } | null;
      if (!stored || !Array.isArray(stored.sent)) return [];
      // Lists sent before the tab's first call count toward the session that call starts.
      return stored.sessionId === sessionId || stored.sessionId === NO_SESSION ? stored.sent : [];
    } catch {
      return [];
    }
  }

  private remember(sessionId: string, sent: string[]): void {
    try {
      sessionStorage.setItem(SENT_KEY, JSON.stringify({ sessionId, sent: sent.slice(-50) }));
    } catch {
      // sent again on the next page
    }
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
