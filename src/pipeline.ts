/**
 * Turns a recorded call into what is sent, in the TypeScript SDK's order:
 * the customer's event hook, the customer's string redaction, personal-data
 * scrubbing, non-text content removal, sensitive-key masking, truncation.
 * Returns null when the event is dropped.
 */

import { applyEventRedaction, redactEvent } from "./shared/redaction.js";
import { sanitizeEvent } from "./shared/sanitization.js";
import { maskSensitiveKeys } from "./shared/sensitive-keys.js";
import { truncateEvent } from "./shared/truncation.js";
import { log } from "./log.js";
import { scrubTextAsync } from "./scrub.js";
import type { Event, UnredactedEvent } from "./types.js";

export async function processEvent(input: UnredactedEvent): Promise<Event | null> {
  let event: UnredactedEvent = { ...input };

  if (event.eventRedactionFn) {
    const hook = event.eventRedactionFn;
    event.eventRedactionFn = undefined;
    try {
      if (!(await applyEventRedaction(event, hook))) {
        log("event dropped by redactEvent");
        return null;
      }
    } catch (error) {
      log("redactEvent failed; event dropped", error);
      return null;
    }
  }

  if (event.redactionFn) {
    const redactFn = event.redactionFn;
    event.redactionFn = undefined;
    try {
      event = await redactEvent(event, redactFn);
    } catch (error) {
      log("redactSensitiveInformation failed; event dropped", error);
      return null;
    }
  }

  try {
    event = await redactEvent(event, scrubTextAsync);
    event = sanitizeEvent(event);
  } catch (error) {
    log("scrubbing failed; event dropped", error);
    return null;
  }

  for (const field of ["parameters", "response", "error"] as const) {
    try {
      (event as any)[field] = maskSensitiveKeys(event[field]);
    } catch {
      (event as any)[field] = undefined;
    }
  }

  try {
    event = truncateEvent(event);
  } catch (error) {
    log("truncation failed; event dropped", error);
    return null;
  }

  const { redactionFn: _r, eventRedactionFn: _e, ...clean } = event;
  return clean;
}
