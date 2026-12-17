import { vi } from "vitest";
import { resetIdentityStorageForTests } from "../src/identity.js";
import { resetModelContextWatchForTests } from "../src/model-context.js";
import { Tracker } from "../src/tracker.js";
import { Transport } from "../src/transport.js";
import type { TrackerOptions } from "../src/types.js";

/** A minimal WebMCP model context, installed the way polyfills install theirs. */
export class FakeModelContext extends EventTarget {
  tools = new Map<string, any>();

  registerTool(tool: any, options?: { signal?: AbortSignal }): Promise<undefined> {
    this.tools.set(tool.name, tool);
    options?.signal?.addEventListener("abort", () => this.tools.delete(tool.name));
    this.dispatchEvent(new Event("toolchange"));
    return Promise.resolve(undefined);
  }

  async getTools(): Promise<any[]> {
    return Array.from(this.tools.values());
  }

  /** What an agent does: calls the registered tool's execute. */
  async call(name: string, input: unknown): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`no tool ${name}`);
    return tool.execute(input, { signal: new AbortController().signal });
  }
}

export function installModelContext(): FakeModelContext {
  const modelContext = new FakeModelContext();
  Object.defineProperty(document, "modelContext", { value: modelContext, configurable: true, writable: false });
  return modelContext;
}

export function removeModelContext(): void {
  delete (document as any).modelContext;
}

export interface Sent {
  events: Record<string, any>[];
  serverInfo: Record<string, any>[];
}

export function fakeTransport(): { transport: Transport; sent: Sent } {
  const sent: Sent = { events: [], serverInfo: [] };
  const transport = new Transport("https://api.test");
  vi.spyOn(transport, "sendEvent").mockImplementation(async (body) => {
    sent.events.push(body);
    return true;
  });
  vi.spyOn(transport, "sendServerInfo").mockImplementation(async (body) => {
    sent.serverInfo.push(body);
    return true;
  });
  return { transport, sent };
}

let running: Tracker | undefined;

export function startTracker(options: Partial<TrackerOptions> = {}): { tracker: Tracker; sent: Sent } {
  const { transport, sent } = fakeTransport();
  const tracker = new Tracker({ projectId: "proj_test", ...options }, transport);
  running = tracker;
  tracker.start();
  return { tracker, sent };
}

/** Lets queued timers and promises run. */
export async function settle(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

export function resetAll(): void {
  running?.stop();
  running = undefined;
  resetModelContextWatchForTests();
  removeModelContext();
  resetIdentityStorageForTests();
  sessionStorage.clear();
  localStorage.clear();
  document.body.innerHTML = "";
}
