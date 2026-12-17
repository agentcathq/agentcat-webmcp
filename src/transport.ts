/**
 * Sends events and tool lists. One request per item, as JSON, without
 * credentials. Requests use `keepalive` so they survive a navigation; the
 * browser caps all `keepalive` bodies in flight at 64 KB together, so a
 * request it refuses is sent again without `keepalive`. Network errors and
 * 503s are retried twice, then the item is dropped.
 */

import { log } from "./log.js";
import type { Event } from "./types.js";

export const DEFAULT_API_BASE_URL = "https://api.agentcat.com";
const RETRY_DELAYS_MS = [1000, 3000];

export type Fetch = typeof fetch;

/** The event API's body: snake_case, with `visitor_id` and `capture_ip` from the tracker. */
export function toWireEvent(event: Event): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: event.id,
    project_id: event.projectId,
    session_id: event.sessionId,
    event_type: event.eventType,
    timestamp: event.timestamp instanceof Date ? event.timestamp.toISOString() : event.timestamp,
    duration: event.duration,
    resource_name: event.resourceName,
    parameters: event.parameters,
    response: event.response,
    user_intent: event.userIntent,
    is_error: event.isError,
    error: event.error,
    identify_actor_given_id: event.identifyActorGivenId,
    identify_actor_name: event.identifyActorName,
    identify_data: event.identifyActorData,
    visitor_id: event.visitorId,
    capture_ip: event.captureIp || undefined,
    sdk_language: event.sdkLanguage,
    agentcat_version: event.agentcatVersion,
    server_name: event.serverName,
    server_version: event.serverVersion,
    client_name: event.clientName,
    client_version: event.clientVersion,
    tags: event.tags,
    properties: event.properties,
  };
  for (const key of Object.keys(body)) if (body[key] === undefined) delete body[key];
  return body;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Transport {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  sendEvent(body: Record<string, unknown>): Promise<boolean> {
    return this.post("/v1/public/events/", body);
  }

  sendServerInfo(body: Record<string, unknown>): Promise<boolean> {
    return this.post("/v1/public/server-info/", body);
  }

  private async post(path: string, body: Record<string, unknown>): Promise<boolean> {
    const url = this.baseUrl.replace(/\/+$/, "") + path;
    const payload = JSON.stringify(body);
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        const response = await this.request(url, payload);
        if (response.status !== 503) {
          if (!response.ok) log(`${path} answered ${response.status}`);
          return response.ok;
        }
      } catch (error) {
        log(`${path} failed`, error);
      }
      if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
    }
    return false;
  }

  private request(url: string, payload: string): Promise<Response> {
    const init: RequestInit = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      credentials: "omit",
      mode: "cors",
    };
    // A refused keepalive request rejects like a network error, so any
    // rejection is tried once more without keepalive before counting as a failure.
    const withoutKeepalive = () => this.fetchImpl(url, init);
    try {
      return this.fetchImpl(url, { ...init, keepalive: true }).catch(withoutKeepalive);
    } catch {
      return withoutKeepalive();
    }
  }
}
