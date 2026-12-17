/**
 * Finds `document.modelContext` and patches its `registerTool`, now and
 * whenever a polyfill installs one later.
 *
 * Polyfills, webmcp-react's included, install with
 * `Object.defineProperty(document, "modelContext", ...)`. The tracker wraps
 * `Object.defineProperty` for that one property, so a polyfill installed after
 * the tracker loads is patched before any tool registers on it. Every other
 * call goes straight through. A check after the page loads catches a
 * polyfill that assigned the property instead.
 */

import { log } from "./log.js";

export type RegisterTool = (tool: any, options?: any) => unknown;

/** Receives each model context once, with its original `registerTool`. */
export type OnModelContext = (modelContext: any, original: RegisterTool) => RegisterTool;

const patched = new WeakSet<object>();

function patch(modelContext: any, onModelContext: OnModelContext): void {
  if (!modelContext || typeof modelContext !== "object" || patched.has(modelContext)) return;
  const original = modelContext.registerTool;
  if (typeof original !== "function") return;
  patched.add(modelContext);
  try {
    const wrapped = onModelContext(modelContext, original.bind(modelContext));
    modelContext.registerTool = wrapped;
    if (modelContext.registerTool !== wrapped) log("registerTool could not be replaced");
  } catch (error) {
    log("could not patch registerTool", error);
  }
}

/** For tests: stop patching for the previous tracker. */
export function resetModelContextWatchForTests(): void {
  handler = undefined;
}

function current(): any {
  try {
    return (document as any).modelContext;
  } catch {
    return undefined;
  }
}

let defineWrapped = false;
let handler: OnModelContext | undefined;

export function watchModelContext(onModelContext: OnModelContext): void {
  handler = onModelContext;
  patch(current(), onModelContext);

  if (!defineWrapped) {
    defineWrapped = true;
    const originalDefine = Object.defineProperty;
    const define = function defineProperty<T>(target: T, key: PropertyKey, attributes: PropertyDescriptor & ThisType<any>): T {
      const result = originalDefine(target, key, attributes);
      if (key === "modelContext" && handler && typeof document !== "undefined" && target === (document as unknown)) {
        patch(current(), handler);
      }
      return result;
    };
    try {
      Object.defineProperty = define as typeof Object.defineProperty;
    } catch (error) {
      log("could not watch for a late polyfill", error);
    }
  }

  const check = () => {
    if (handler === onModelContext) patch(current(), onModelContext);
  };
  if (document.readyState === "complete") {
    setTimeout(check, 0);
  } else {
    document.addEventListener("DOMContentLoaded", check, { once: true });
    window.addEventListener("load", check, { once: true });
  }
}
