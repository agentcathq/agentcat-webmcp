/**
 * KSUIDs, the ID format the event API uses (`evt_...`, `ses_...`): 4 bytes of
 * seconds since the KSUID epoch and 16 random bytes, in 27 base62 characters.
 */

const KSUID_EPOCH_SECONDS = 1_400_000_000;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ENCODED_LENGTH = 27;

function base62(bytes: Uint8Array): string {
  let digits = Array.from(bytes);
  let out = "";
  while (digits.length > 0) {
    const quotient: number[] = [];
    let remainder = 0;
    for (const digit of digits) {
      const accumulator = digit + remainder * 256;
      const q = Math.floor(accumulator / 62);
      remainder = accumulator % 62;
      if (quotient.length > 0 || q > 0) quotient.push(q);
    }
    out = BASE62[remainder] + out;
    digits = quotient;
  }
  return out.padStart(ENCODED_LENGTH, "0");
}

export function ksuid(now: number = Date.now()): string {
  const bytes = new Uint8Array(20);
  const seconds = Math.floor(now / 1000) - KSUID_EPOCH_SECONDS;
  new DataView(bytes.buffer).setUint32(0, seconds);
  crypto.getRandomValues(bytes.subarray(4));
  return base62(bytes);
}

export function newId(prefix: "evt" | "ses" | "vis", now?: number): string {
  return `${prefix}_${ksuid(now)}`;
}
