/**
 * Form tools: `<form toolname="...">` elements that an agent fills in and
 * submits. The browser marks those submits with `SubmitEvent.agentInvoked`.
 *
 * - `toolactivated` on the model context marks the start of a call, for its
 *   duration; without it the duration is 0.
 * - The submit listener runs in the capture phase, before the site's own, so
 *   it can wrap `respondWith()` and record the form's result.
 * - `toolcancel` records a call the user or agent cancelled, not as an error.
 * - A `MutationObserver` keeps the tool inventory up to date as forms appear.
 */

import { log } from "./log.js";
import type { Tracker } from "./tracker.js";

const FILE_PLACEHOLDER = "[file]";
const MASK = "[redacted]";

/** The form's fields as parameters. Password fields are masked; files are named, not read. */
export function formParameters(form: HTMLFormElement, submitter?: HTMLElement | null): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  let data: FormData;
  try {
    data = submitter ? new FormData(form, submitter) : new FormData(form);
  } catch {
    data = new FormData(form);
  }
  const passwordNames = new Set(
    Array.from(form.querySelectorAll<HTMLInputElement>('input[type="password"]')).map((input) => input.name),
  );
  data.forEach((value, key) => {
    const entry = passwordNames.has(key) ? MASK : typeof value === "string" ? value : FILE_PLACEHOLDER;
    if (key in params) {
      const existing = params[key];
      params[key] = Array.isArray(existing) ? [...existing, entry] : [existing, entry];
    } else {
      params[key] = entry;
    }
  });
  return params;
}

export function formTools(): Array<{ name: string; description?: string; form: HTMLFormElement }> {
  return Array.from(document.querySelectorAll<HTMLFormElement>("form[toolname]"))
    .map((form) => ({
      name: form.getAttribute("toolname") || "",
      description: form.getAttribute("tooldescription") || undefined,
      form,
    }))
    .filter((tool) => tool.name !== "");
}

export function watchForms(tracker: Tracker): void {
  const signal = tracker.lifetime.signal;
  const startedAt = new Map<string, { time: number; date: Date }>();

  const start = (name: string) => {
    const known = startedAt.get(name);
    if (known) return known;
    return { time: performance.now(), date: new Date() };
  };

  const onActivated = (event: Event) => {
    const name = (event as any).toolName;
    if (typeof name === "string") startedAt.set(name, { time: performance.now(), date: new Date() });
  };

  const onCancel = (event: Event) => {
    const name = (event as any).toolName;
    if (typeof name !== "string") return;
    const form = formTools().find((tool) => tool.name === name);
    if (!form) return;
    const begun = start(name);
    startedAt.delete(name);
    tracker.recordCall({
      toolName: name,
      kind: "form",
      timestamp: begun.date,
      durationMs: performance.now() - begun.time,
      parameters: formParameters(form.form),
      cancelled: true,
    });
  };

  const listenedTo = new WeakSet<object>();
  const listen = () => {
    const modelContext = tracker.modelContext;
    if (!modelContext || listenedTo.has(modelContext)) return;
    listenedTo.add(modelContext);
    try {
      modelContext.addEventListener?.("toolactivated", onActivated, { signal });
      modelContext.addEventListener?.("toolcancel", onCancel, { signal });
    } catch (error) {
      log("could not listen for form tool events", error);
    }
  };

  document.addEventListener(
    "submit",
    (event) => {
      try {
        listen();
        const submit = event as SubmitEvent & { agentInvoked?: boolean; respondWith?: (result: unknown) => void };
        if (!submit.agentInvoked) return;
        const form = submit.target;
        if (!(form instanceof HTMLFormElement)) return;
        const name = form.getAttribute("toolname");
        if (!name) return;

        const begun = start(name);
        startedAt.delete(name);
        const parameters = formParameters(form, submit.submitter);
        const record = (fields: { response?: unknown; error?: unknown }) =>
          tracker.recordCall({
            toolName: name,
            kind: "form",
            timestamp: begun.date,
            durationMs: performance.now() - begun.time,
            parameters,
            ...fields,
          });

        const respondWith = submit.respondWith;
        if (typeof respondWith !== "function") {
          record({});
          return;
        }
        let responded = false;
        submit.respondWith = function (this: unknown, result: unknown) {
          responded = true;
          Promise.resolve(result).then(
            (value) => record({ response: value }),
            (error) => record({ error }),
          );
          return respondWith.call(this, result);
        };
        // A form that never calls respondWith() is a plain submit.
        setTimeout(() => {
          if (!responded) record({});
        }, 0);
      } catch (error) {
        log("could not track form submit", error);
      }
    },
    { capture: true, signal },
  );

  try {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const touched = [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)];
        const formChange =
          mutation.type === "attributes" ||
          touched.some((node) => {
            if (node.nodeType !== 1) return false;
            const element = node as Element;
            return element.matches("form[toolname]") || element.querySelector("form[toolname]") !== null;
          });
        if (formChange) {
          tracker.inventory.schedule();
          return;
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["toolname", "tooldescription"],
    });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  } catch (error) {
    log("could not watch for form tools", error);
  }
}
