/**
 * The CDN build. Reads its options from the script tag and starts at once:
 *
 * ```html
 * <script src="https://cdn.jsdelivr.net/npm/agentcat-webmcp@1/dist/agentcat-webmcp.min.js"
 *         data-project-id="proj_..."></script>
 * ```
 *
 * `data-require-consent`, `data-capture-ip="false"`, `data-debug` and
 * `data-api-base-url` are also read. The API is on `window.agentcat`:
 * `agentcat.optIn()`, `agentcat.optOut()`, and `agentcat.init(options)` for a
 * tag without `data-project-id`.
 */

import { init, optIn, optOut, VERSION } from "./index.js";

const api = { init, optIn, optOut, version: VERSION };
(window as any).agentcat = api;

const script = document.currentScript as HTMLScriptElement | null;
const data = script?.dataset;
if (data?.projectId) {
  const flag = (value: string | undefined) => value !== undefined && value !== "false";
  init({
    projectId: data.projectId,
    requireConsent: flag(data.requireConsent),
    captureIp: data.captureIp === undefined ? true : data.captureIp !== "false",
    debug: flag(data.debug),
    apiBaseUrl: data.apiBaseUrl,
    siteVersion: data.siteVersion,
  });
}

export { init, optIn, optOut };
