// Redaction before any logging (a reviewer on phase 2 r1; William's DEV-session exception, Oct 27): what the front
// records about HTTP requests, socket frames and answers passes through here FIRST, so no session cookie, socket
// ticket, signed URL, token or auth answer reaches the transcript, the manifest, a log line or a failure record.
// A redacted value keeps only its length (and for a URL its origin and path), enough to debug the run.

/** Header names whose values are never kept. */
const SECRET_HEADERS = new Set(["cookie", "set-cookie", "authorization", "proxy-authorization", "x-dev-auth", "sec-websocket-protocol"]);
/** JSON keys whose values are never kept, at any depth. */
const SECRET_KEY = /(ticket|token|secret|session|password|passwd|cookie|auth|signature|^sig$|credential|api_?key)/i;
/** A URL with a query or a fragment: kept as origin + path (a signed URL's signature lives in its query). */
const URLISH = /\b(?:https?|wss?):\/\/[^\s"'<>]+/gi;
/** Bare JWT-looking or long opaque tokens inside free text. */
const OPAQUE = /\b(?:eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|[A-Za-z0-9_-]{40,})\b/g;

const mark = (v) => `[redacted ${typeof v === "string" ? v.length : JSON.stringify(v ?? null).length}]`;

/** A URL string with its query and fragment removed. */
export function redactUrl(s) {
  return String(s).replace(URLISH, (u) => {
    try {
      const x = new URL(u);
      return x.search || x.hash ? `${x.origin}${x.pathname}?[redacted]` : `${x.origin}${x.pathname}`;
    } catch {
      return "[redacted url]";
    }
  });
}
/** A request path (relative, no scheme): its query and fragment removed, like a URL's. */
export const redactPath = (p) => {
  const s = String(p), i = s.search(/[?#]/);
  return redactText(i < 0 ? s : s.slice(0, i) + "?[redacted]");
};
/** Free text: URLs stripped of their queries, opaque tokens removed. */
export const redactText = (s) => redactUrl(s).replace(OPAQUE, (t) => mark(t));

/** A JSON value (a parsed frame or answer), deep: secret keys' values replaced, every string redacted as text. */
export function redactValue(v, depth = 0) {
  if (depth > 32) return "[redacted: too deep]";
  if (typeof v === "string") return redactText(v);
  if (Array.isArray(v)) return v.map((x) => redactValue(x, depth + 1));
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEY.test(k) ? mark(x) : redactValue(x, depth + 1);
    return o;
  }
  return v;
}
/** Headers (an object or a Headers): secret ones replaced by their length; the rest as text. */
export function redactHeaders(h) {
  const o = {};
  const entries = typeof h?.entries === "function" ? [...h.entries()] : Object.entries(h ?? {});
  for (const [k, v] of entries) o[k.toLowerCase()] = SECRET_HEADERS.has(k.toLowerCase()) ? mark(String(v)) : redactText(String(v));
  return o;
}
/** An HTTP exchange for the transcript.  Auth routes' bodies, both ways, are never kept, only their lengths. */
export function redactHttp({ method, path, status, reqHeaders, resHeaders, reqBody, resBody }) {
  const auth = /^\/(auth|api\/auth|api\/session)\b/.test(path ?? "");
  const body = (b) => (b == null ? undefined : auth ? mark(String(b)) : typeof b === "string" ? redactText(b) : `[${b.length ?? 0} bytes]`);
  return { method, path: redactPath(path ?? ""), status, req_headers: redactHeaders(reqHeaders), res_headers: redactHeaders(resHeaders), req_body: body(reqBody), res_body: body(resBody), ...(auth ? { auth: true } : {}) };
}
/** A socket frame for the transcript: parsed and redacted, or (not JSON) kept by length only. */
export function redactFrame(data) {
  const s = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
  try {
    return redactValue(JSON.parse(s));
  } catch {
    return `[non-JSON frame, ${s.length} chars]`;
  }
}
/** The evidence check: every secret the run held, searched for in a text (the transcript, manifest, logs). */
export function leaks(text, secrets) {
  return secrets.filter((s) => s && s.length >= 8 && text.includes(s));
}
