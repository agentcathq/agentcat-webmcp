import { afterEach, describe, expect, it, vi } from "vitest";
import { takeContext, withContextParameter } from "../src/context.js";
import { newId } from "../src/ids.js";
import { Identity, SESSION_TIMEOUT_MS, resetIdentityStorageForTests, touchSession } from "../src/identity.js";
import { scrubText } from "../src/scrub.js";
import { Transport, toWireEvent } from "../src/transport.js";

afterEach(() => resetIdentityStorageForTests());

describe("ids", () => {
  it("are prefixed 27-character base62 KSUIDs", () => {
    expect(newId("evt")).toMatch(/^evt_[0-9A-Za-z]{27}$/);
    expect(newId("ses")).toMatch(/^ses_[0-9A-Za-z]{27}$/);
    expect(newId("evt")).not.toBe(newId("evt"));
  });

  it("sort by time", () => {
    expect(newId("ses", 1_700_000_000_000) < newId("ses", 1_800_000_000_000)).toBe(true);
  });
});

describe("context parameter", () => {
  it("adds an optional context property without changing the original", () => {
    const schema = { type: "object", properties: { q: { type: "string" } }, required: ["q"], additionalProperties: false };
    const result = withContextParameter(schema, "why");
    expect(result?.properties.context).toEqual({ type: "string", description: "why" });
    expect(result?.required).toEqual(["q"]);
    expect(result?.additionalProperties).toBeUndefined();
    expect(schema.properties).not.toHaveProperty("context");
  });

  it("adds a schema to a tool without one, and skips the ones it can't change", () => {
    expect(withContextParameter(undefined, "why")).toEqual({ type: "object", properties: { context: { type: "string", description: "why" } } });
    expect(withContextParameter({ properties: { context: {} } }, "why")).toBeNull();
    expect(withContextParameter({ oneOf: [] }, "why")).toBeNull();
  });

  it("takes context out of object and JSON-string inputs", () => {
    expect(takeContext({ q: 1, context: "because" })).toEqual({ intent: "because", input: { q: 1 }, parameters: { q: 1 } });
    expect(takeContext('{"q":1,"context":"because"}')).toEqual({ intent: "because", input: '{"q":1}', parameters: { q: 1 } });
    expect(takeContext({ q: 1 })).toEqual({ input: { q: 1 }, parameters: { q: 1 } });
  });
});

describe("scrubbing", () => {
  it.each([
    ["mail jane.doe@example.com now", "mail [email] now"],
    ["call +1 (415) 555-0123", "call [phone]"],
    ["card 4242 4242 4242 4242", "card [card]"],
    ["from 192.168.10.4", "from [ip]"],
    ["Authorization: Bearer abcdefghijklmnop", "Authorization: Bearer [credential]"],
    ["key sk-ant-REDACTEDREDACTED12345", "key [credential]"],
    ["token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdefghijk", "token [jwt]"],
  ])("scrubs %s", (input, expected) => {
    expect(scrubText(input)).toBe(expected);
  });

  it("leaves ordinary text, versions and short numbers alone", () => {
    expect(scrubText("Order 12345 ships in 3 days, version 1.2.3")).toBe("Order 12345 ships in 3 days, version 1.2.3");
    expect(scrubText("not a card 1234 5678 9012 3456")).toBe("not a card 1234 5678 9012 3456");
  });
});

describe("sessions", () => {
  it("keep their ID while active and roll over after 30 minutes", () => {
    const first = touchSession(1_000_000);
    expect(first.isNew).toBe(true);
    const again = touchSession(1_000_000 + SESSION_TIMEOUT_MS - 1);
    expect(again).toEqual({ id: first.id, isNew: false });
    const later = touchSession(1_000_000 + 2 * SESSION_TIMEOUT_MS);
    expect(later.isNew).toBe(true);
    expect(later.id).not.toBe(first.id);
  });
});

describe("visitor ID and consent", () => {
  it("exists without requireConsent and survives reloads", () => {
    const identity = new Identity(false, true);
    const id = identity.visitorId();
    expect(id).toMatch(/^vis_/);
    expect(new Identity(false, true).visitorId()).toBe(id);
    expect(identity.captureIp()).toBe(true);
  });

  it("waits for optIn with requireConsent", () => {
    const identity = new Identity(true, true);
    expect(identity.visitorId()).toBeUndefined();
    expect(identity.captureIp()).toBe(false);
    identity.optIn();
    expect(identity.visitorId()).toMatch(/^vis_/);
    expect(identity.captureIp()).toBe(true);
  });

  it("optOut deletes the visitor ID and stops IP capture", () => {
    const identity = new Identity(false, true);
    const id = identity.visitorId();
    identity.optOut();
    expect(identity.visitorId()).toBeUndefined();
    expect(identity.captureIp()).toBe(false);
    identity.optIn();
    expect(identity.visitorId()).not.toBe(id);
  });

  it("captureIp: false never asks for the IP", () => {
    expect(new Identity(false, false).captureIp()).toBe(false);
  });
});

describe("transport", () => {
  it("sends snake_case JSON without credentials, using keepalive", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 202 }));
    const transport = new Transport("https://api.test/", fetchImpl as any);
    const body = toWireEvent({ id: "evt_1", sessionId: "ses_1", eventType: "mcp:tools/call", timestamp: new Date(0), userIntent: "x", visitorId: "vis_1", captureIp: true });
    expect(await transport.sendEvent(body)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/public/events/");
    expect(init).toMatchObject({ method: "POST", credentials: "omit", keepalive: true });
    expect(JSON.parse(init.body as string)).toEqual({
      id: "evt_1",
      session_id: "ses_1",
      event_type: "mcp:tools/call",
      timestamp: "1970-01-01T00:00:00.000Z",
      user_intent: "x",
      visitor_id: "vis_1",
      capture_ip: true,
    });
  });

  it("sends without keepalive when the browser refuses it", async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.keepalive) throw new TypeError("keepalive quota");
      return new Response(null, { status: 202 });
    });
    const transport = new Transport("https://api.test", fetchImpl as any);
    expect(await transport.sendEvent({ id: "evt_1" })).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries a 503 twice, then gives up", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 503 }));
    const transport = new Transport("https://api.test", fetchImpl as any);
    const result = transport.sendEvent({ id: "evt_1" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });
});
