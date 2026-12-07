// The one place a cocalc.ai service's refusal becomes the S2 contract's error (web/cocalc/fake-session.js lists the
// codes): the page's lanes see {code, message, retryMs?} only, never the wire's own names.
//
// What the services send (CoCalc's file service, as of Dec 6 2026): an fs admission refusal (C2: 32 calls in flight per project) is
// {code: 429, retry_after_ms}; the host-wide service cap (128 in flight) is a 503. Both are RATE_LIMITED, with
// retryMs the service's retry_after_ms when it gives one, else DEFAULT_RETRY_MS, so a backoff always waits.

export const DEFAULT_RETRY_MS = 1000;
export const RETRY_MAX_MS = 60_000;

const NAMED = new Set(["OFFLINE", "AUTH_LAPSED", "PROJECT_MOVING", "PROJECT_NOT_RESIDENT", "ARCHIVED", "RATE_LIMITED",
  "DISK_FULL", "NOT_FOUND", "EEXIST", "CONFLICT", "TOO_LARGE", "BAD_PATH"]);
const POSIX = { ENOENT: "NOT_FOUND", EEXIST: "EEXIST", ENOSPC: "DISK_FULL", EDQUOT: "DISK_FULL", EFBIG: "TOO_LARGE" };

const retryOf = (w) => {
  const v = w?.retry_after_ms ?? w?.retryMs;
  return Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), RETRY_MAX_MS) : DEFAULT_RETRY_MS;
};

/** A wire refusal (an object with code, a number or a string; or anything thrown) as the contract's error. */
export function contractError(w) {
  const raw = w?.code;
  const message = typeof w?.message === "string" ? w.message.slice(0, 300) : undefined;
  const make = (code, extra = {}) => Object.assign(new Error(message ?? code), { code, ...extra });
  if (raw === 429 || raw === "429" || raw === 503 || raw === "503") return make("RATE_LIMITED", { retryMs: retryOf(w) });
  if (raw === 401 || raw === 403 || raw === "401" || raw === "403") return make("AUTH_LAPSED");
  if (raw === 404 || raw === "404") return make("NOT_FOUND");
  if (raw === 413 || raw === "413") return make("TOO_LARGE");
  if (typeof raw === "string" && NAMED.has(raw)) {
    if (raw === "RATE_LIMITED" || raw === "PROJECT_MOVING") return make(raw, { retryMs: retryOf(w) });
    if (raw === "CONFLICT") return make(raw, { version: w.version ?? null });
    return make(raw);
  }
  if (typeof raw === "string" && Object.hasOwn(POSIX, raw)) return make(POSIX[raw]);
  // (no answer at all, or one this client doesn't know: the call didn't land, as far as the page can tell)
  return make("OFFLINE");
}
