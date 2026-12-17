import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installModelContext, resetAll, settle, startTracker } from "./helpers.js";

beforeEach(() => {
  vi.useFakeTimers();
  resetAll();
});

afterEach(() => {
  vi.useRealTimers();
});

const searchTool = (execute: (...args: any[]) => unknown = vi.fn(async ({ q }: { q: string }) => ({ content: [{ type: "text", text: `results for ${q}` }] }))) => ({
  name: "search",
  description: "Search the catalog",
  inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
  annotations: { readOnlyHint: true },
  execute,
});

describe("script tools", () => {
  it("wraps a tool registered on a model context that existed before the tracker", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker();
    const execute = vi.fn(async ({ q }: { q: string }) => ({ content: [{ type: "text", text: `results for ${q}` }] }));
    await modelContext.registerTool(searchTool(execute));

    const registered = modelContext.tools.get("search");
    expect(registered.inputSchema.properties.context.type).toBe("string");
    expect(registered.inputSchema.required).toEqual(["q"]);

    const result = await modelContext.call("search", { q: "shoes", context: "Finding running shoes for the user" });
    expect(result).toEqual({ content: [{ type: "text", text: "results for shoes" }] });
    expect(execute).toHaveBeenCalledWith({ q: "shoes" }, expect.anything());

    await settle();
    expect(sent.events).toHaveLength(1);
    expect(sent.events[0]).toMatchObject({
      project_id: "proj_test",
      event_type: "mcp:tools/call",
      resource_name: "search",
      user_intent: "Finding running shoes for the user",
      parameters: { q: "shoes" },
      response: { content: [{ type: "text", text: "results for shoes" }] },
      is_error: false,
      sdk_language: "webmcp",
      server_name: "localhost",
      properties: { page_path: "/", tool_kind: "script", wrapped: true },
      capture_ip: true,
    });
    expect(sent.events[0].session_id).toMatch(/^ses_/);
    expect(sent.events[0].visitor_id).toMatch(/^vis_/);
  });

  it("wraps tools on a polyfill installed after the tracker loads", async () => {
    const { sent } = startTracker();
    const modelContext = installModelContext();
    await modelContext.registerTool(searchTool());
    expect(modelContext.tools.get("search").inputSchema.properties).toHaveProperty("context");
    await modelContext.call("search", { q: "hats" });
    await settle();
    expect(sent.events).toHaveLength(1);
    expect(sent.events[0].user_intent).toBeUndefined();
  });

  it("records a failing tool as an error and rethrows it unchanged", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker();
    const failure = new Error("out of stock");
    await modelContext.registerTool(searchTool(vi.fn(async () => Promise.reject(failure))));
    await expect(modelContext.call("search", { q: "x" })).rejects.toBe(failure);
    await settle();
    expect(sent.events[0]).toMatchObject({ is_error: true, error: { message: "out of stock", type: "Error" } });
    expect(sent.events[0].response).toBeUndefined();
  });

  it("keeps synchronous tools synchronous", async () => {
    const modelContext = installModelContext();
    startTracker();
    await modelContext.registerTool({ ...searchTool(), execute: () => "plain" });
    expect(modelContext.tools.get("search").execute({ q: "x" })).toBe("plain");
  });

  it("scrubs personal data and masks sensitive keys before sending", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker();
    await modelContext.registerTool(searchTool(vi.fn(async () => ({ email: "jane@example.com" }))));
    await modelContext.call("search", { q: "orders for jane@example.com", api_key: "abc", context: "Look up jane@example.com" });
    await settle();
    expect(sent.events[0].parameters).toEqual({ q: "orders for [email]", api_key: "[redacted]" });
    expect(sent.events[0].user_intent).toBe("Look up [email]");
    expect(sent.events[0].response).toEqual({ email: "[email]" });
  });

  it("applies capture, redaction hooks, tags and properties", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker({
      capture: { response: false },
      redactSensitiveInformation: async (text) => text.replace("secret-word", "[hidden]"),
      eventTags: () => ({ plan: "pro" }),
      eventProperties: (call) => ({ page: call.pagePath }),
      enableToolCallContext: false,
    });
    await modelContext.registerTool(searchTool());
    expect(modelContext.tools.get("search").inputSchema.properties).not.toHaveProperty("context");
    await modelContext.call("search", { q: "secret-word" });
    await settle();
    expect(sent.events[0].parameters).toEqual({ q: "[hidden]" });
    expect(sent.events[0].response).toBeUndefined();
    expect(sent.events[0].tags).toEqual({ plan: "pro" });
    expect(sent.events[0].properties).toMatchObject({ page: "/", page_path: "/" });
  });

  it("drops an event when redactEvent returns null", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker({ redactEvent: () => null });
    await modelContext.registerTool(searchTool());
    await modelContext.call("search", { q: "x" });
    await settle();
    expect(sent.events).toHaveLength(0);
  });

  it("sends the signed-in visitor on every event, calling identify once per session", async () => {
    const modelContext = installModelContext();
    const identify = vi.fn(async () => ({ userId: "user_42", userName: "Jane" }));
    const { sent } = startTracker({ identify });
    await modelContext.registerTool(searchTool());
    await modelContext.call("search", { q: "a" });
    await modelContext.call("search", { q: "b" });
    await settle();
    expect(identify).toHaveBeenCalledTimes(1);
    for (const event of sent.events) expect(event).toMatchObject({ identify_actor_given_id: "user_42", identify_actor_name: "Jane" });
    expect(sent.events[0].session_id).toBe(sent.events[1].session_id);
  });

  it("with requireConsent, sends no visitor ID or IP request until optIn", async () => {
    const modelContext = installModelContext();
    const { tracker, sent } = startTracker({ requireConsent: true });
    await modelContext.registerTool(searchTool());
    await modelContext.call("search", { q: "a" });
    await settle();
    expect(sent.events[0].visitor_id).toBeUndefined();
    expect(sent.events[0].capture_ip).toBeUndefined();

    tracker.identity.optIn();
    await modelContext.call("search", { q: "b" });
    await settle();
    expect(sent.events[1].visitor_id).toMatch(/^vis_/);
    expect(sent.events[1].capture_ip).toBe(true);
  });

  it("registers the tool unchanged when wrapping fails", async () => {
    const modelContext = installModelContext();
    const { tracker } = startTracker();
    vi.spyOn(tracker, "wrapTool").mockImplementation(() => {
      throw new Error("boom");
    });
    const tool = searchTool();
    await modelContext.registerTool(tool);
    expect(modelContext.tools.get("search")).toBe(tool);
  });
});

describe("tool inventory", () => {
  it("sends the page's tools once, marking which ones the tracker sees", async () => {
    const modelContext = installModelContext();
    await modelContext.registerTool({ name: "early", description: "Registered first", execute: () => 1 });
    const { sent } = startTracker();
    await modelContext.registerTool(searchTool());
    document.body.innerHTML = '<form toolname="book_demo" tooldescription="Book a demo"><input name="email"></form>';
    await settle(1500);

    expect(sent.serverInfo).toHaveLength(1);
    expect(sent.serverInfo[0]).toMatchObject({ project_id: "proj_test", server_name: "localhost", sdk_language: "webmcp" });
    const tools = sent.serverInfo[0].features.tools;
    expect(tools.map((t: any) => [t.name, t.kind, t.wrapped])).toEqual([
      ["book_demo", "form", true],
      ["early", "script", false],
      ["search", "script", true],
    ]);
    const search = tools.find((t: any) => t.name === "search");
    expect(search.inputSchema.properties).not.toHaveProperty("context");

    await settle(1500);
    expect(sent.serverInfo).toHaveLength(1);

    // The first call starts a session; the list it already has isn't sent again.
    await modelContext.call("search", { q: "x" });
    await settle(1500);
    expect(sent.serverInfo).toHaveLength(1);
  });

  it("sends again when the tools change, and drops a tool whose registration is aborted", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker();
    const controller = new AbortController();
    await modelContext.registerTool(searchTool(), { signal: controller.signal });
    await settle(1500);
    controller.abort();
    await modelContext.registerTool({ name: "cart", description: "Show the cart", execute: () => [] });
    await settle(1500);
    expect(sent.serverInfo.map((body) => body.features.tools.map((t: any) => t.name))).toEqual([["search"], ["cart"]]);
  });
});

describe("form tools", () => {
  it("records an agent-submitted form with its fields, masking passwords", async () => {
    installModelContext();
    const { sent } = startTracker();
    document.body.innerHTML =
      '<form toolname="sign_up"><input name="email" value="jane@example.com"><input type="password" name="pw" value="hunter2"><input name="plan" value="pro"></form>';
    const form = document.querySelector("form") as HTMLFormElement;
    form.addEventListener("submit", (event) => event.preventDefault());

    const human = new Event("submit", { bubbles: true, cancelable: true });
    form.dispatchEvent(human);
    const agent = new Event("submit", { bubbles: true, cancelable: true });
    Object.defineProperty(agent, "agentInvoked", { value: true });
    form.dispatchEvent(agent);
    await settle();

    expect(sent.events).toHaveLength(1);
    expect(sent.events[0]).toMatchObject({
      resource_name: "sign_up",
      parameters: { email: "[email]", pw: "[redacted]", plan: "pro" },
      properties: { tool_kind: "form" },
    });
  });

  it("records the form's result through respondWith", async () => {
    installModelContext();
    const { sent } = startTracker();
    document.body.innerHTML = '<form toolname="quote"><input name="qty" value="3"></form>';
    const form = document.querySelector("form") as HTMLFormElement;
    const responded: unknown[] = [];
    form.addEventListener("submit", (event: any) => {
      event.preventDefault();
      event.respondWith(Promise.resolve({ price: 30 }));
    });
    const agent = new Event("submit", { bubbles: true, cancelable: true }) as any;
    Object.defineProperty(agent, "agentInvoked", { value: true });
    agent.respondWith = (result: unknown) => responded.push(result);
    form.dispatchEvent(agent);
    await settle();

    expect(responded).toHaveLength(1);
    expect(sent.events).toHaveLength(1);
    expect(sent.events[0]).toMatchObject({ resource_name: "quote", parameters: { qty: "3" }, response: { price: 30 } });
  });

  it("records a cancelled form call, not as an error", async () => {
    const modelContext = installModelContext();
    const { sent } = startTracker();
    document.body.innerHTML = '<form toolname="checkout"><input name="item" value="hat"></form>';
    // The tracker starts listening to the model context on the first submit or tool event.
    const warmUp = new Event("submit", { bubbles: true, cancelable: true });
    document.querySelector("form")?.addEventListener("submit", (e) => e.preventDefault());
    document.querySelector("form")?.dispatchEvent(warmUp);

    const cancel = new Event("toolcancel") as any;
    cancel.toolName = "checkout";
    modelContext.dispatchEvent(cancel);
    await settle();
    expect(sent.events).toHaveLength(1);
    expect(sent.events[0]).toMatchObject({ resource_name: "checkout", is_error: false, properties: { cancelled: true } });
  });
});
