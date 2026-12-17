// Compares src/shared/ with the TypeScript SDK's copies, which they must match.
// The one allowed difference is MAX_EVENT_BYTES, kept under the browser's
// 64 KB keepalive limit.
//
//   pnpm check:shared <path to a checkout of the agentcat TypeScript SDK>
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sdk = process.argv[2];
if (!sdk) {
  console.error("usage: pnpm check:shared <path to the TypeScript SDK checkout>");
  process.exit(2);
}

const FILES = ["sensitive-keys.ts", "sanitization.ts", "truncation.ts", "redaction.ts"];
const ALLOWED = /^export const MAX_EVENT_BYTES = /;

let failed = false;
for (const file of FILES) {
  const ours = readFileSync(join("src/shared", file), "utf8").split("\n");
  const theirs = readFileSync(join(sdk, "src/modules", file), "utf8").split("\n");
  const length = Math.max(ours.length, theirs.length);
  for (let i = 0; i < length; i++) {
    if (ours[i] === theirs[i]) continue;
    if (ALLOWED.test(ours[i] ?? "") && ALLOWED.test(theirs[i] ?? "")) continue;
    console.error(`${file}:${i + 1}\n  ours:   ${ours[i] ?? "(missing)"}\n  SDK:    ${theirs[i] ?? "(missing)"}`);
    failed = true;
  }
}
for (const fixture of ["sensitive-keys-vectors.json"]) {
  const ours = readFileSync(join("test/fixtures", fixture), "utf8");
  const theirs = readFileSync(join(sdk, "src/tests/fixtures", fixture), "utf8");
  if (ours !== theirs) {
    console.error(`test/fixtures/${fixture} differs from the SDK's`);
    failed = true;
  }
}
if (failed) process.exit(1);
console.log("src/shared matches the TypeScript SDK");
