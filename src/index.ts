/**
 * agentcat-webmcp: sends every WebMCP tool call on a website to AgentCat.
 *
 * ```ts
 * import { init } from "agentcat-webmcp";
 * init({ projectId: "proj_..." }); // before any tool registers
 * ```
 */

import { log, setDebug } from "./log.js";
import { Tracker } from "./tracker.js";
import type { TrackerOptions } from "./types.js";

export type { ToolCallInfo, ToolKind, TrackerOptions, UserIdentity, Event, RedactFunction, RedactEventFunction } from "./types.js";
export { VERSION } from "./version.js";

let tracker: Tracker | undefined;

/** Starts tracking. Call once, before the site's own scripts register tools. Later calls are ignored. */
export function init(options: TrackerOptions): void {
  if (tracker) {
    log("init called again; ignored");
    return;
  }
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (!options || typeof options.projectId !== "string" || options.projectId === "") {
    console.warn("[agentcat-webmcp] init needs a projectId");
    return;
  }
  setDebug(!!options.debug);
  try {
    tracker = new Tracker(options);
    tracker.start();
    log("started for", options.projectId);
  } catch (error) {
    tracker = undefined;
    log("could not start", error);
  }
}

/** Records the visitor's consent: the visitor ID and IP are used from now on. */
export function optIn(): void {
  tracker?.identity.optIn();
}

/** Withdraws consent: deletes the visitor ID and stops IP capture. */
export function optOut(): void {
  tracker?.identity.optOut();
}

/** For tests. */
export function getTrackerForTests(): Tracker | undefined {
  return tracker;
}

export function resetForTests(): void {
  tracker = undefined;
}
