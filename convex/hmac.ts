// HMAC-SHA256 helpers (Web Crypto, works in the default Convex runtime, no "use node").
//
// Signature = hex(HMAC(secret, `${timestamp}.${rawBody}`)), sent as:
//   X-LendLoop-Timestamp: <unix seconds>
//   X-LendLoop-Signature: sha256=<hex>
// The timestamp is inside the signed string, so it can't be swapped to replay an old message.

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signHeaders(secret: string, rawBody: string) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  return {
    "X-LendLoop-Timestamp": timestamp,
    "X-LendLoop-Signature": `sha256=${await hmacHex(secret, `${timestamp}.${rawBody}`)}`,
  };
}

export const MAX_SKEW_SECONDS = 300; // replay window: reject messages older/newer than 5 minutes

// Compares every byte even after a mismatch, so response time doesn't leak how much matched.
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(
  secret: string,
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!timestamp || !signature) return { ok: false, reason: "missing signature headers" };
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "stale or invalid timestamp" };
  }
  const expected = `sha256=${await hmacHex(secret, `${timestamp}.${rawBody}`)}`;
  return constantTimeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "bad signature" };
}
