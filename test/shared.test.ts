/**
 * The modules in src/shared/ are the TypeScript SDK's. These are the SDK's own
 * checks, so the tracker masks and truncates exactly as the SDK does;
 * `pnpm check:shared <sdk path>` compares the files themselves.
 */

import { describe, expect, it } from "vitest";
import { isSensitiveKey, maskSensitiveKeys } from "../src/shared/sensitive-keys.js";
import { MAX_EVENT_BYTES, truncateEvent } from "../src/shared/truncation.js";
import vectors from "./fixtures/sensitive-keys-vectors.json";

describe("sensitive keys vectors", () => {
  it("classifies every key case", () => {
    for (const c of vectors.keys) expect(isSensitiveKey(c.key), c.key).toBe(c.sensitive);
  });

  it("masks every tree case without changing the input", () => {
    for (const c of vectors.trees as Array<{ name: string; input: unknown; expected: unknown }>) {
      const before = structuredClone(c.input);
      expect(maskSensitiveKeys(c.input), c.name).toEqual(c.expected);
      expect(c.input, c.name).toEqual(before);
    }
  });
});

describe("truncation", () => {
  it("keeps every event under the keepalive limit", () => {
    const big = "x".repeat(30_000);
    const event = truncateEvent({
      id: "evt_1",
      sessionId: "ses_1",
      eventType: "mcp:tools/call",
      timestamp: new Date(),
      parameters: { a: big, b: big, c: big },
      response: { content: [{ type: "text", text: big }] },
    });
    const bytes = new TextEncoder().encode(JSON.stringify(event)).length;
    expect(MAX_EVENT_BYTES).toBeLessThan(64 * 1024);
    expect(bytes).toBeLessThanOrEqual(MAX_EVENT_BYTES);
  });
});
