/**
 * Replaces personal data and credentials in free text: emails, phone numbers,
 * card numbers, IP addresses, JWTs, bearer tokens and common API key formats.
 * Runs on intent text, error messages and every captured string, after the
 * customer's own redaction.
 */

const REPLACEMENTS: Array<[RegExp, string]> = [
  // JWTs: three base64url parts, the first starting with `eyJ`.
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, "[jwt]"],
  // `Bearer <token>` and `Basic <credentials>`.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [credential]"],
  // Key formats with a known prefix: OpenAI/Anthropic/Stripe `sk-`/`sk_`/`pk_`/`rk_`, GitHub, Slack, AWS, Google.
  [
    /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{16,}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[A-Za-z0-9_-]{35}\b/g,
    "[credential]",
  ],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]"],
  // IPv4, then IPv6 written with at least two colons and hex groups.
  [/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, "[ip]"],
  [/\b(?:[A-Fa-f0-9]{1,4}:){2,7}[A-Fa-f0-9]{1,4}\b|\b(?:[A-Fa-f0-9]{1,4}:){1,7}:(?:[A-Fa-f0-9]{1,4})?\b/g, "[ip]"],
];

/** 13 to 19 digits, optionally split by spaces or hyphens. */
const CARD_CANDIDATE = /\b\d(?:[ -]?\d){12,18}\b/g;

/**
 * International or North American phone numbers with at least 10 digits, not
 * part of a longer run of digit groups (which is an ID or account number).
 */
const PHONE_CANDIDATE =
  /(?<!\d[\s.-]?)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}\b(?![\s.-]?\d)/g;

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function scrubText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REPLACEMENTS) out = out.replace(pattern, replacement);
  out = out.replace(CARD_CANDIDATE, (match) => {
    const digits = match.replace(/[ -]/g, "");
    return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits) ? "[card]" : match;
  });
  out = out.replace(PHONE_CANDIDATE, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15 ? "[phone]" : match;
  });
  return out;
}

/** The async form the shared redaction walk takes. */
export async function scrubTextAsync(text: string): Promise<string> {
  return scrubText(text);
}
