import { defineConfig } from "tsup";

export default defineConfig([
  // npm: `import { init } from "agentcat-webmcp"`.
  {
    entry: { index: "src/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    target: "es2020",
  },
  // CDN: `<script src=".../agentcat-webmcp.min.js" data-project-id="proj_...">`.
  {
    entry: { "agentcat-webmcp.min": "src/script.ts" },
    format: ["iife"],
    globalName: "agentcatWebmcp",
    minify: true,
    sourcemap: true,
    target: "es2020",
    outExtension: () => ({ js: ".js" }),
  },
]);
