// The keys Worker's request handling (browser-first fleet security d3 §1; signer-session-gate-d1.md §1, §7 G5). It
// answers GET /healthz itself, so a deploy and its domain can be checked without credentials, serves the signer page
// (/fleet/: its HTML, script and stylesheet, built into page.gen.ts from ./page/, under a CSP of its own), and forwards the signer
// routes (./allow.ts, the one table the site's SignerGate also enforces) to the site through its SITE service binding;
// / and /fleet, exactly, redirect to /fleet/ (a sign-in's return lands on one of them); everything else is 404. Every answer, its own or a forwarded one, carries the signer origin's headers: no framing, no
// referrer, no sniffing, no caching, and a CSP that allows nothing to load. A request for a host other than
// KEYS_ORIGIN's is refused, so the Worker never answers under a name it wasn't meant to.
//
// It stays dumb: it holds no secret and no state, reads no session, and never adds or rewrites Origin, Cookie or any
// session header. The site's SignerGate decides everything (sessions, the Origin check, the write gate).
import { SIGNER_BODY_MAX, signerRoute } from "./allow.ts";
import { PAGE_CSS, PAGE_HTML, PAGE_JS } from "./page.gen.ts";

/** The site's SignerGate entrypoint, as the service binding gives it. */
export interface SiteGate { fetch(request: Request): Promise<Response> }
export interface KeysEnv {
  KEYS_ORIGIN: string;
  /** the service binding to the site Worker's SignerGate (cloudflare.config.ts); unbound, the signer routes are 503 */
  SITE?: SiteGate;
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

/**
 * The signer page's CSP (the Dec 12 path, piece 7): its own script, stylesheet and fetches, from this origin only, and
 * nothing else: no inline script or style, no eval, no frames, no images, no form posts, no plugin, no other origin.
 * Trusted Types are required with no policy allowed, so no HTML string can reach a DOM sink even by mistake. Every
 * other header is HEADERS'.
 */
export const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; " +
  "frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";

/** The page's three files, by exact path (no query): its HTML at /fleet/, its script and its stylesheet. */
const PAGE: Readonly<Record<string, { type: string; body: string }>> = Object.freeze({
  "/fleet/": { type: "text/html; charset=utf-8", body: PAGE_HTML },
  "/fleet/fleet.js": { type: "text/javascript; charset=utf-8", body: PAGE_JS },
  "/fleet/fleet.css": { type: "text/css; charset=utf-8", body: PAGE_CSS },
});

/** The two paths, exactly and with no query, that redirect to the page at /fleet/: the origin's root (where a sign-in
 * with no return lands) and /fleet without its slash (a return of /fleet). */
const TO_PAGE: ReadonlySet<string> = new Set(["/", "/fleet"]);

/** The body GET /healthz answers, so a probe can tell this Worker from any other at the same name. */
export const HEALTH = "sagebrush-keys ok\n";

/** 405 for the routes this Worker answers itself (GET and HEAD only), with the Allow header RFC 9110 §15.5.6 asks for. */
const notAllowed = () => new Response(null, { status: 405, headers: { ...HEADERS, allow: "GET, HEAD" } });
const answer = (status: number, body: string | null) => new Response(body, { status, headers: { ...HEADERS, ...(body === null ? {} : { "content-type": "text/plain; charset=utf-8" }) } });

/**
 * The request headers the site is given (G5), and no others: the browser's own cookie and origin (the site's checks
 * read them as sent), the body's type and length, the fetch metadata, the page's naming of the session it signed for,
 * and the client address (the per-source limits). Anything else a client sends, a forged x-sagebrush-* or
 * x-forwarded-host among them, never reaches the site.
 */
export const FORWARDED = Object.freeze(["cookie", "origin", "content-type", "content-length", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest",
  "x-fleet-expect-account", "x-fleet-expect-reauth-ms", "cf-connecting-ip"]);

export async function handleKeys(request: Request, env: KeysEnv): Promise<Response> {
  const url = new URL(request.url);
  if (!env.KEYS_ORIGIN || url.origin !== env.KEYS_ORIGIN) return answer(421, null);
  if (url.pathname === "/healthz" && url.search === "") {
    if (request.method === "GET" || request.method === "HEAD") return answer(200, request.method === "HEAD" ? null : HEALTH);
    return notAllowed();
  }
  // (exactly the path, with no query at all: a bare "?" is no query to URL, so the raw request URL is asked)
  const page = url.search === "" && !request.url.includes("?") ? PAGE[url.pathname] : undefined;
  if (page) {
    if (request.method !== "GET" && request.method !== "HEAD") return notAllowed();
    // (the page's own CSP, and no COOP isolation: the site's hosts page opens /fleet/ and the page answers it through
    //  window.opener (the browser-key binding, its messages checked by exact origin and source), which COOP same-origin
    //  would sever. It still can't be framed: frame-ancestors 'none' and X-Frame-Options DENY stay)
    return new Response(request.method === "HEAD" ? null : page.body, { status: 200, headers: { ...HEADERS, "content-security-policy": PAGE_CSP, "cross-origin-opener-policy": "unsafe-none", "content-type": page.type } });
  }
  if (url.search === "" && !request.url.includes("?") && TO_PAGE.has(url.pathname)) {
    if (request.method !== "GET" && request.method !== "HEAD") return notAllowed();
    return new Response(null, { status: 302, headers: { ...HEADERS, location: "/fleet/" } });
  }
  if (!signerRoute(request.method, url)) return answer(404, null);
  if (!env.SITE) return answer(503, null);
  return forward(request, url, env.KEYS_ORIGIN, env.SITE);
}

/**
 * One signer route, to the site's SignerGate: a NEW request for KEYS_ORIGIN (which the host check above made equal to
 * the request's own origin) with the path and query as matched, the FORWARDED headers copied as they came, and a POST's
 * body read whole, at most SIGNER_BODY_MAX bytes (413 past it, before the site is asked). A GET carries no body.
 */
async function forward(request: Request, url: URL, origin: string, site: SiteGate): Promise<Response> {
  const headers = new Headers();
  for (const name of FORWARDED) {
    const v = request.headers.get(name);
    if (v !== null) headers.set(name, v);
  }
  let body: Uint8Array<ArrayBuffer> | null = null;
  if (request.method === "POST") {
    const cl = request.headers.get("content-length");
    if (cl !== null && !(/^[0-9]{1,12}$/.test(cl) && Number(cl) <= SIGNER_BODY_MAX)) return answer(413, null);
    body = await readBounded(request, SIGNER_BODY_MAX);
    if (body === null) return answer(413, null);
    // (the length the site is told is the body it gets: a stated length that isn't is refused, never passed on)
    if (cl !== null && Number(cl) !== body.length) return answer(400, null);
  }
  // (manual: a redirect the site answers, a sign-in's, goes back to the browser as it is, never followed here)
  const r = await site.fetch(new Request(origin + url.pathname + url.search, { method: request.method, headers, body, redirect: "manual" }));
  return answered(r);
}

/**
 * The site's answer, with the signer origin's HEADERS put on it over any of the same name, and every
 * access-control-* header dropped (the signer origin is never readable cross-origin). The rest stays as the site
 * sent it: its status, content-type, body, every set-cookie and its location.
 */
export function answered(r: Response): Response {
  const h = new Headers(r.headers);
  for (const name of [...h.keys()]) if (name.toLowerCase().startsWith("access-control-")) h.delete(name);
  for (const [k, v] of Object.entries(HEADERS)) h.set(k, v);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

/** The body, or null once it passes `max` bytes (nothing past that is read). */
async function readBounded(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    n += r.value.length;
    if (n > max) {
      void reader.cancel();
      return null;
    }
    chunks.push(r.value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) (out.set(c, o), (o += c.length));
  return out;
}
