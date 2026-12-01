// The keys Worker's request handling (browser-first fleet security d3 §1). Today it answers one route, GET /healthz,
// so a deploy and its domain can be checked without credentials; everything else is 404. Every answer carries the
// signer origin's headers: no framing, no referrer, no sniffing, no caching, and a CSP that allows nothing to load.
// A request for a host other than KEYS_ORIGIN's is refused, so the Worker never answers under a name it wasn't meant to.

export interface KeysEnv {
  KEYS_ORIGIN: string;
}

/** Every powerful feature off, but WebAuthn's get and create, on this origin only (d3 §1.2). */
export const PERMISSIONS = [
  "publickey-credentials-get=(self)", "publickey-credentials-create=(self)",
  ...["accelerometer", "ambient-light-sensor", "autoplay", "bluetooth", "browsing-topics", "camera", "clipboard-read", "clipboard-write", "display-capture",
    "encrypted-media", "fullscreen", "gamepad", "geolocation", "gyroscope", "hid", "identity-credentials-get", "idle-detection", "local-fonts", "magnetometer",
    "microphone", "midi", "otp-credentials", "payment", "picture-in-picture", "screen-wake-lock", "serial", "storage-access", "usb", "web-share",
    "window-management", "xr-spatial-tracking"].map((f) => `${f}=()`),
].join(", ");

/** The headers on every answer from the signer origin. */
export const HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  // (everything off but the two WebAuthn features the signer will use, on its own origin only: d3 §1.2)
  "permissions-policy": PERMISSIONS,
  "strict-transport-security": "max-age=31536000",
  "cache-control": "no-store",
});

/** The body GET /healthz answers, so a probe can tell this Worker from any other at the same name. */
export const HEALTH = "sagebrush-keys ok\n";

const answer = (status: number, body: string | null) => new Response(body, { status, headers: { ...HEADERS, ...(body === null ? {} : { "content-type": "text/plain; charset=utf-8" }) } });

export function handleKeys(request: Request, env: KeysEnv): Response {
  const url = new URL(request.url);
  if (!env.KEYS_ORIGIN || url.origin !== env.KEYS_ORIGIN) return answer(421, null);
  if (url.pathname === "/healthz" && url.search === "") {
    if (request.method === "GET" || request.method === "HEAD") return answer(200, request.method === "HEAD" ? null : HEALTH);
    return answer(405, null);
  }
  return answer(404, null);
}
