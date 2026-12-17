let enabled = false;

export function setDebug(on: boolean): void {
  enabled = on;
}

/** Logs only with the `debug` option, so the tracker never writes to a customer's console otherwise. */
export function log(...args: unknown[]): void {
  if (enabled) console.debug("[agentcat-webmcp]", ...args);
}
