/**
 * Who a call belongs to: the per-tab session, the visitor ID and consent.
 *
 * - The session ID lives in `sessionStorage`, so it survives page loads in a
 *   tab and differs between tabs. It rolls over after 30 minutes without
 *   activity, the server's own window.
 * - The visitor ID lives in `localStorage` and links a visitor's sessions
 *   across visits. With `requireConsent`, it exists only after `optIn()`.
 * - Consent is stored with the visitor ID, so it holds across page loads.
 *
 * Storage can be missing or throw (private modes, sandboxed frames); the
 * tracker then keeps the values in memory for the page.
 */

import { newId } from "./ids.js";

export const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

const SESSION_KEY = "agentcat_webmcp_session";
const VISITOR_KEY = "agentcat_webmcp_visitor";
const CONSENT_KEY = "agentcat_webmcp_consent";

type Consent = "granted" | "denied";

const memory = new Map<string, string>();

function storage(kind: "sessionStorage" | "localStorage"): Storage | null {
  try {
    return window[kind];
  } catch {
    return null;
  }
}

function read(kind: "sessionStorage" | "localStorage", key: string): string | null {
  try {
    const value = storage(kind)?.getItem(key);
    if (value != null) return value;
  } catch {
    // fall through to memory
  }
  return memory.get(`${kind}:${key}`) ?? null;
}

function write(kind: "sessionStorage" | "localStorage", key: string, value: string): void {
  memory.set(`${kind}:${key}`, value);
  try {
    storage(kind)?.setItem(key, value);
  } catch {
    // memory keeps it for this page
  }
}

function remove(kind: "sessionStorage" | "localStorage", key: string): void {
  memory.delete(`${kind}:${key}`);
  try {
    storage(kind)?.removeItem(key);
  } catch {
    // nothing stored
  }
}

interface StoredSession {
  id: string;
  lastActivity: number;
}

export interface SessionState {
  id: string;
  /** True when this call started the session, so `identify` and the inventory run. */
  isNew: boolean;
}

/** The current session, started or rolled over as needed, and marked active now. */
export function touchSession(now: number = Date.now()): SessionState {
  let stored: StoredSession | null = null;
  try {
    const raw = read("sessionStorage", SESSION_KEY);
    stored = raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    stored = null;
  }
  const expired = !stored || typeof stored.id !== "string" || now - stored.lastActivity > SESSION_TIMEOUT_MS;
  const id = expired ? newId("ses", now) : (stored as StoredSession).id;
  write("sessionStorage", SESSION_KEY, JSON.stringify({ id, lastActivity: now }));
  return { id, isNew: expired };
}

/** The session ID without marking activity, or null when none is running. */
export function currentSessionId(now: number = Date.now()): string | null {
  try {
    const raw = read("sessionStorage", SESSION_KEY);
    const stored = raw ? (JSON.parse(raw) as StoredSession) : null;
    if (!stored || now - stored.lastActivity > SESSION_TIMEOUT_MS) return null;
    return stored.id;
  } catch {
    return null;
  }
}

export class Identity {
  constructor(
    private readonly requireConsent: boolean,
    private readonly captureIpOption: boolean,
  ) {}

  private consent(): Consent | null {
    const value = read("localStorage", CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  }

  /** Whether the visitor ID and IP may be used now. */
  allowed(): boolean {
    const consent = this.consent();
    if (consent === "denied") return false;
    return !this.requireConsent || consent === "granted";
  }

  /** The visitor ID, created on first use, or undefined without consent. */
  visitorId(): string | undefined {
    if (!this.allowed()) return undefined;
    let id = read("localStorage", VISITOR_KEY);
    if (!id) {
      id = newId("vis");
      write("localStorage", VISITOR_KEY, id);
    }
    return id;
  }

  /** Whether events ask the server to record the request's IP. */
  captureIp(): boolean {
    return this.captureIpOption && this.allowed();
  }

  optIn(): void {
    write("localStorage", CONSENT_KEY, "granted");
  }

  /** Deletes the visitor ID and stops IP capture until `optIn()`. */
  optOut(): void {
    write("localStorage", CONSENT_KEY, "denied");
    remove("localStorage", VISITOR_KEY);
  }
}

/** For tests: forget every stored value. */
export function resetIdentityStorageForTests(): void {
  memory.clear();
  for (const kind of ["sessionStorage", "localStorage"] as const) {
    for (const key of [SESSION_KEY, VISITOR_KEY, CONSENT_KEY]) remove(kind, key);
  }
}
