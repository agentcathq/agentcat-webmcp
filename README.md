# agentcat-webmcp

Sends every WebMCP tool call on a website to [AgentCat](https://agentcat.com): which tools agents call, why (the agent's stated intent), what they pass and get back, errors, and the site's tool inventory.

## Install

Load it before the site's own scripts register tools.

```html
<script src="https://cdn.jsdelivr.net/npm/agentcat-webmcp@0/dist/agentcat-webmcp.min.js"
        data-project-id="proj_..."></script>
```

or

```ts
import { init } from "agentcat-webmcp";

init({ projectId: "proj_..." });
```

It works with Chrome's built-in `document.modelContext` and with polyfills such as webmcp-react's, including ones installed after the tracker. `<form toolname>` form tools are tracked too.

## Options

Options that the TypeScript SDK also has use its names.

| Option | What it does |
| --- | --- |
| `projectId` | The AgentCat project (required) |
| `enableToolCallContext` | Add a `context` parameter where the agent explains each call (default on) |
| `customContextDescription` | The `context` parameter's description |
| `identify` | Returns the signed-in person (`{ userId, userName?, userData? }`); runs once per session |
| `capture` | `{ parameters, response }`: whether to send each (both default on) |
| `redactSensitiveInformation` | Your function applied to every string sent |
| `redactEvent` | Your function applied to each event; return `null` to drop it |
| `eventTags`, `eventProperties` | Extra tags and properties per call |
| `requireConsent` | Keep no visitor ID and send no IP until `agentcat.optIn()` (default off) |
| `captureIp` | Record the visitor's IP (default on) |
| `siteVersion` | Sent as the server version |
| `debug` | Log what the tracker does to the console |

The script tag reads `data-project-id`, `data-require-consent`, `data-capture-ip="false"`, `data-site-version` and `data-debug`, and puts `optIn`, `optOut` and `init` on `window.agentcat`.

## Consent

`optIn()` records consent; `optOut()` deletes the visitor ID and stops IP capture. Connect them to your consent banner. With `requireConsent`, sessions are per tab until `optIn()`.

## What is sent

Before sending, each event passes through your `redactEvent` and `redactSensitiveInformation`. It then has emails, phone numbers, card numbers, IP addresses and credentials replaced, and values under sensitive keys (passwords, tokens, keys) masked. Finally it is truncated to 60 KB. Password fields in form tools are always masked.

## Development

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm build && node examples/serve.mjs     # example page at http://localhost:4317
pnpm check:shared <path to the TypeScript SDK checkout>
```

`src/shared/` is copied from the AgentCat TypeScript SDK and must stay identical to it, apart from the event size limit; `check:shared` compares them.
