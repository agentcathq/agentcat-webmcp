/**
 * Types for the tracker. `Event` keeps the TypeScript SDK's field names, so
 * the modules in `shared/` work unchanged; `transport.ts` turns it into the
 * snake_case body the event API takes.
 */

export interface StackFrame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
  [key: string]: unknown;
}

export interface ErrorData {
  message: string;
  type?: string;
  stack?: string;
  frames?: StackFrame[];
}

export interface Event {
  id: string;
  sessionId: string;
  projectId?: string;
  eventType: string;
  timestamp: Date;
  duration?: number;
  resourceName?: string;
  parameters?: any;
  response?: any;
  userIntent?: string;
  isError?: boolean;
  error?: ErrorData;
  identifyActorGivenId?: string;
  identifyActorName?: string;
  identifyActorData?: object;
  visitorId?: string;
  captureIp?: boolean;
  sdkLanguage?: string;
  agentcatVersion?: string;
  serverName?: string;
  serverVersion?: string;
  clientName?: string;
  clientVersion?: string;
  tags?: Record<string, string>;
  properties?: Record<string, unknown>;
}

export type RedactFunction = (text: string) => Promise<string>;

export type RedactEventFunction = (event: Event) => Event | null | undefined | Promise<Event | null | undefined>;

export interface UnredactedEvent extends Event {
  redactionFn?: RedactFunction;
  eventRedactionFn?: RedactEventFunction;
}

/** The signed-in visitor, as returned by the `identify` option. */
export interface UserIdentity {
  userId: string;
  userName?: string;
  userData?: Record<string, unknown>;
}

/** What the tracker knows about a tool call when it calls the customer's hooks. */
export interface ToolCallInfo {
  toolName: string;
  kind: ToolKind;
  pagePath: string;
}

export type ToolKind = "script" | "form";

export interface TrackerOptions {
  /** The AgentCat project, `proj_...`. */
  projectId: string;
  /** Ask agents for their intent through a `context` parameter. Default true. */
  enableToolCallContext?: boolean;
  /** Replaces the description of the `context` parameter. */
  customContextDescription?: string;
  /** Returns the signed-in visitor, if any. Called once per session. */
  identify?: () => UserIdentity | null | undefined | Promise<UserIdentity | null | undefined>;
  /** Which parts of a call to send. Both default to true. */
  capture?: { parameters?: boolean; response?: boolean };
  /** Applied to every string in an event before it is sent. */
  redactSensitiveInformation?: RedactFunction;
  /** Rewrites an event, or returns null to drop it. */
  redactEvent?: RedactEventFunction;
  /** Extra tags per event. */
  eventTags?: (call: ToolCallInfo) => Record<string, string> | null | undefined;
  /** Extra properties per event. */
  eventProperties?: (call: ToolCallInfo) => Record<string, unknown> | null | undefined;
  /** Keep no visitor ID and send no IP until `optIn()`. Default false. */
  requireConsent?: boolean;
  /** Record the visitor's IP. Default true. */
  captureIp?: boolean;
  /** Log the tracker's activity to the console. */
  debug?: boolean;
  /** The site's version, sent as the server version. */
  siteVersion?: string;
  /** The API to send to. Default `https://api.agentcat.com`. */
  apiBaseUrl?: string;
}
