# agentcat-webmcp

See how AI agents use your website. agentcat-webmcp records every [WebMCP](https://github.com/webmachinelearning/webmcp) tool call on your site and sends it to [AgentCat](https://agentcat.com), where it shows up next to your MCP server traffic: which tools agents call, why (the agent's stated intent), what they pass and get back, how long calls take, and which fail.

It works with Chrome's built-in `document.modelContext` and with WebMCP polyfills such as webmcp-react's, and it tracks `<form toolname>` form tools as well as tools registered in JavaScript.

## Set up

Setup is one step: add the tracker to your site. You need your AgentCat project ID (`proj_...`), from the project's setup page in the dashboard.

Add the tracker so it runs before any of your code registers tools. Calls to a tool registered earlier aren't recorded.

**Script tag:** put this first in your page's `<head>`:

```html
<script src="https://cdn.jsdelivr.net/npm/agentcat-webmcp@0/dist/agentcat-webmcp.min.js"
        data-project-id="proj_..."></script>
```

**npm:** install the package, then call `init` in your entry point, before any code that registers tools:

```bash
npm install agentcat-webmcp
```

```ts
import { init } from "agentcat-webmcp";

init({ projectId: "proj_..." });
```

**Next.js:** add the script to the root layout with `strategy="beforeInteractive"`:

```tsx
import Script from "next/script";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Script
          src="https://cdn.jsdelivr.net/npm/agentcat-webmcp@0/dist/agentcat-webmcp.min.js"
          data-project-id="proj_..."
          strategy="beforeInteractive"
        />
        {children}
      </body>
    </html>
  );
}
```

**Only if your site sets a Content Security Policy:** allow the API, and the CDN if you use the script tag:

```
connect-src https://api.agentcat.com;
script-src https://cdn.jsdelivr.net;
```

**To check it works**, add `data-debug` to the script tag (or `debug: true` to `init`) and open the browser console: the tracker logs each tool it tracks and each event it sends. In AgentCat, the calls appear in Sessions with the SDK **Website (WebMCP)** and your site's hostname as the server.

## Recommended: limit which sites can send

Your project ID is visible in your page's source, so another site could send events to your project. To stop that, list your sites' origins under **Allowed origins** in your project's settings in AgentCat, such as `https://example.com`, or `https://*.example.com` for its subdomains. AgentCat then drops events and tool lists from any other site. This is a setting in AgentCat, not a change to your site.

## Optional settings

### Signed-in visitors

Add `identify` if you want calls attached to the person using your site, by your own user ID. Without it, visitors are anonymous.

```ts
init({
  projectId: "proj_...",
  identify: async () => {
    const user = await getCurrentUser(); // your own code
    return user ? { userId: user.id, userName: user.name, userData: { plan: user.plan } } : null;
  },
});
```

It runs once per session, and its result goes on every event.

### Consent

You only need this if your privacy policy requires consent before storing a device ID or recording IP addresses.

By default the tracker keeps an anonymous visitor ID in `localStorage`, so a visitor's sessions link across visits, and AgentCat records the IP each request comes from. With `requireConsent`, it does neither until you call `optIn()`:

```ts
import { init, optIn, optOut } from "agentcat-webmcp";

init({ projectId: "proj_...", requireConsent: true });

consentBanner.onAccept(() => optIn());
consentBanner.onDecline(() => optOut());
```

With the script tag, add `data-require-consent` and call `agentcat.optIn()` and `agentcat.optOut()`.

- Until `optIn()`, no visitor ID is kept and no IP is recorded, so a visitor's sessions aren't linked across visits. Tool calls are still recorded.
- `optOut()` deletes the visitor ID and stops IP capture.
- To never record IPs, whatever the consent, set `captureIp: false` (`data-capture-ip="false"`).

### All options

Only `projectId` is required. Options that the AgentCat TypeScript SDK also has use its names.

| Option | Script tag | What it does |
| --- | --- | --- |
| `projectId` | `data-project-id` | The AgentCat project (required) |
| `identify` | | Returns the signed-in person: `{ userId, userName?, userData? }` |
| `requireConsent` | `data-require-consent` | Keep no visitor ID and record no IP until `optIn()` (default off) |
| `captureIp` | `data-capture-ip` | Record the visitor's IP (default on) |
| `capture` | | `{ parameters, response }`: whether to send each (both default on) |
| `redactSensitiveInformation` | | Your function, applied to every string sent |
| `redactEvent` | | Your function, applied to each event; return `null` to drop it |
| `eventTags`, `eventProperties` | | Extra tags and properties per call; each gets `{ toolName, kind, pagePath }` |
| `enableToolCallContext` | | Ask agents why they call each tool, through a `context` parameter (default on) |
| `customContextDescription` | | The `context` parameter's description |
| `siteVersion` | `data-site-version` | Your site's version, shown as the server version |
| `debug` | `data-debug` | Log what the tracker does to the console |

## How it works

- **Each call:** the tool name, the agent's intent, parameters and response, duration, errors, the page path and the browser. Cancelled calls are recorded but not as errors. For form tools, the form's fields are the parameters.
- **Your tools:** the page's tool list, once per session and whenever it changes, so the dashboard shows your site's tools before any are called.
- **Before sending:** your `redactEvent` and `redactSensitiveInformation` run first. Then emails, phone numbers, card numbers, IP addresses and credentials are replaced, values under sensitive keys (passwords, tokens, API keys) are masked, password fields of form tools are masked, and each event is cut to 60 KB.
- **Your tools stay the same:** the `context` parameter the tracker adds is optional and is taken out before your tool runs, so your code never sees it. The tracker never changes what a tool returns, and if it fails, your tools register and run as they would without it.

## Contributing

For working on this package itself:

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm build && node examples/serve.mjs     # example page at http://localhost:4317
pnpm check:shared <path to the TypeScript SDK checkout>
```

`src/shared/` is copied from the AgentCat TypeScript SDK and must stay identical to it, apart from the event size limit; `check:shared` compares them.
