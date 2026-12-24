// The site signs a pass. Only the Linux origin exchanges it for a cookie.
// The messages are disjoint even for the same account, expiry and key.
export const MAX_AGE = 600;
// The site and the Linux origin are separate Workers. The site mints a pass exactly MAX_AGE ahead on its own clock, so
// allow this many seconds for a verifier whose clock is behind. The cookie carries the same expiry and gets the same room.
const SKEW = 5;
type Context = "linux-pass-v1" | "linux-asset-v1";

export async function assetKey(secret?: string): Promise<CryptoKey | null> {
  if (!secret) return null;
  let raw;
  try {
    raw = Uint8Array.from(atob(secret.trim()), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (raw.length < 32) return null;
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const message = (context: Context, account: string, expires: number) => new TextEncoder().encode(`${context}|${account}|${expires}`);

export async function ticket(key: CryptoKey, context: Context, account: string, expires: number): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", key, message(context, account, expires));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${account}.${expires}.${b64}`;
}

export async function verify(key: CryptoKey, context: Context, value: string, now: number) {
  // Exactly 32 bytes in canonical unpadded base64url (two unused low bits).
  const m = /^([A-Za-z0-9_-]{1,64})\.([1-9]\d*)\.([A-Za-z0-9_-]{42}[AEIMQUYcgkosw048])$/.exec(value);
  if (!m || m[1] === "proto") return null;
  const account = m[1], expires = Number(m[2]);
  if (!Number.isSafeInteger(expires) || expires <= now || expires > now + MAX_AGE + SKEW) return null;
  const sig = Uint8Array.from(atob(m[3].replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
  return await crypto.subtle.verify("HMAC", key, sig, message(context, account, expires)) ? { account, expires } : null;
}
