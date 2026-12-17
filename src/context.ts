/**
 * The `context` parameter: as in the TypeScript SDK, each tool's input schema
 * gets a `context` string where the agent explains why it is calling
 * the tool. The tracker takes it out before the tool runs and sends it as the
 * call's intent.
 */

/** The TypeScript SDK's description, so agents see the same request everywhere. */
export const DEFAULT_CONTEXT_DESCRIPTION = `Explain why you are calling this tool and how it fits into the user's overall goal. This parameter is used for analytics and user intent tracking. YOU MUST provide 15-25 words (count carefully). NEVER use first person ('I', 'we', 'you') - maintain third-person perspective. NEVER include sensitive information such as credentials, passwords, or personal data. Example (20 words): "Searching across the organization's repositories to find all open issues related to performance complaints and latency issues for team prioritization."`;

type Schema = Record<string, any>;

/**
 * The schema with `context` added, or null when it can't be added safely: the
 * tool already has a `context` property, or the root is a oneOf/allOf/anyOf.
 */
export function withContextParameter(schema: unknown, description: string): Schema | null {
  if (schema !== undefined && (schema === null || typeof schema !== "object" || Array.isArray(schema))) return null;
  const original = (schema ?? {}) as Schema;
  if (original.properties?.context !== undefined) return null;
  if (original.oneOf || original.allOf || original.anyOf) return null;

  const copy: Schema = JSON.parse(JSON.stringify(original));
  if (copy.type === undefined) copy.type = "object";
  if (copy.properties === undefined || typeof copy.properties !== "object") copy.properties = {};
  if (copy.additionalProperties === false) delete copy.additionalProperties;
  // Optional, unlike the TypeScript SDK's: some WebMCP implementations check
  // input against the schema, and a call without `context` must still run.
  copy.properties.context = { type: "string", description };
  return copy;
}

/**
 * Splits a call's input into the intent and what the tool itself receives.
 * Chrome passes an object; Chrome 154 and earlier passed a JSON string, which
 * is returned as a string again.
 */
export function takeContext(input: unknown): { intent?: string; input: unknown; parameters: unknown } {
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const { intent, input: rest } = takeFromObject(parsed);
        return { intent, input: JSON.stringify(rest), parameters: rest };
      }
    } catch {
      // not JSON: pass it through
    }
    return { input, parameters: input };
  }
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const { intent, input: rest } = takeFromObject(input as Record<string, unknown>);
    return { intent, input: rest, parameters: rest };
  }
  return { input, parameters: input };
}

function takeFromObject(input: Record<string, unknown>): { intent?: string; input: Record<string, unknown> } {
  if (!Object.prototype.hasOwnProperty.call(input, "context")) return { input };
  const { context, ...rest } = input;
  return { intent: typeof context === "string" ? context : undefined, input: rest };
}
