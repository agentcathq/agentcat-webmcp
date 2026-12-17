// Serves the example page and dist/, and stands in for the AgentCat API:
// posts to /v1/public/* are printed and listed at /received.
//
//   pnpm build && node examples/serve.mjs   (http://localhost:4317)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const port = Number(process.env.PORT || 4317);
const received = [];
const types = { ".html": "text/html", ".js": "text/javascript", ".map": "application/json" };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.writeHead(204).end();

  if (req.method === "POST" && url.pathname.startsWith("/v1/public/")) {
    let body = "";
    for await (const chunk of req) body += chunk;
    const entry = { path: url.pathname, origin: req.headers.origin, body: JSON.parse(body) };
    received.push(entry);
    console.log(JSON.stringify(entry));
    return res.writeHead(202, { "Content-Type": "application/json" }).end("{}");
  }
  if (url.pathname === "/received") {
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(received, null, 2));
  }

  const path = url.pathname === "/" ? "examples/index.html" : normalize(url.pathname).replace(/^\/+/, "");
  if (!path.startsWith("examples/") && !path.startsWith("dist/")) return res.writeHead(404).end();
  try {
    const file = await readFile(join(root, path));
    res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" }).end(file);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
