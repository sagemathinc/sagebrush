// The one place a cocalc.ai service's refusal becomes the S2 contract's error (web/cocalc/fake-session.js lists the
// codes): the page's lanes see {code, message, retryMs?} only, never the wire's own names.
//
// What the services send (CoCalc's file service, as of Dec 6 2026): an fs admission refusal (C2: 32 calls in flight per project) is
// {code: 429, retry_after_ms}; the host-wide service cap (128 in flight) is a 503. Both are RATE_LIMITED, with
// retryMs the service's retry_after_ms when it gives one, else DEFAULT_RETRY_MS, so a backoff always waits.
//
// The hub's /api/sagebrush answers and the files.project-<id> service's thrown codes (wire contract v1, Dec 7 2026):
// every refusal that needs the person (a dead sid, a used code, no longer a collaborator, exam mode) is AUTH_LAPSED,
// with the wire's code as `reason` so the page can say which; the kill switch is OFFLINE for at least 5 minutes.
//
// CoCalc's files client (contract v1.5, Dec 10 2026: conat/files/sagebrush-client.ts, through web/cocalc/conat-files.js)
// adds `sent` to each refusal: false, the request never left the page (OFFLINE: not connected, or closed before sending);
// true, it reached the facade. UNKNOWN_OUTCOME is a request sent with no answer in time (or cut off by a dropped
// connection): it may have acted, so it is OFFLINE with `unknownOutcome` (a create, rename, trash, mkdir or unlink is
// checked with versions() before it is sent again; writeIfUnchanged is safe through its compare-and-set). READ_ONLY is
// a write on a read-only token; PROTOCOL_MISMATCH is a facade speaking another protocol (OFFLINE: the page can't use it).
// `sent` is carried on every mapped refusal that has it.

export const DEFAULT_RETRY_MS = 1000;
export const RETRY_MAX_MS = 60_000;

const NAMED = new Set(["OFFLINE", "AUTH_LAPSED", "PROJECT_MOVING", "PROJECT_NOT_RESIDENT", "ARCHIVED", "RATE_LIMITED",
  "DISK_FULL", "NOT_FOUND", "EEXIST", "CONFLICT", "TOO_LARGE", "BAD_PATH", "SYMLINK", "READ_ONLY"]);
// (EACCES is the service's path rule, a dot path among them: NOT_FOUND, as the fake answers a dot path)
const POSIX = { ENOENT: "NOT_FOUND", EEXIST: "EEXIST", ENOSPC: "DISK_FULL", EDQUOT: "DISK_FULL", EFBIG: "TOO_LARGE", EACCES: "NOT_FOUND" };
const HUB = { CODE_INVALID: "AUTH_LAPSED", SID_DEAD: "AUTH_LAPSED", TOKEN_EXPIRED: "AUTH_LAPSED", NOT_COLLABORATOR: "AUTH_LAPSED",
  EXAM_MODE: "AUTH_LAPSED", ORIGIN_MISMATCH: "AUTH_LAPSED", PROJECT_ARCHIVED: "ARCHIVED", BAD_REQUEST: "BAD_PATH",
  PLACEMENT_STALE: "PROJECT_MOVING" };
export const KILL_SWITCH_RETRY_MS = 5 * 60_000;

const retryOf = (w) => {
  const v = w?.retry_after_ms ?? w?.retryMs;
  return Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), RETRY_MAX_MS) : DEFAULT_RETRY_MS;
};

/** A wire refusal (an object with code, a number or a string; or anything thrown) as the contract's error. */
export function contractError(w) {
  // (a bare number or string is the code itself)
  if (typeof w === "number" || typeof w === "string") w = { code: w };
  const raw = w?.code;
  const message = typeof w?.message === "string" ? w.message.slice(0, 300) : undefined;
  const sent = typeof w?.sent === "boolean" ? { sent: w.sent } : {};
  const make = (code, extra = {}) => Object.assign(new Error(message ?? code), { code, ...sent, ...extra });
  if (raw === 429 || raw === "429" || raw === 503 || raw === "503") return make("RATE_LIMITED", { retryMs: retryOf(w) });
  if (raw === 401 || raw === 403 || raw === "401" || raw === "403") return make("AUTH_LAPSED");
  if (raw === 404 || raw === "404") return make("NOT_FOUND");
  if (raw === 413 || raw === "413") return make("TOO_LARGE");
  if (raw === "UNKNOWN_OUTCOME") return make("OFFLINE", { reason: raw, unknownOutcome: true });
  if (raw === "PROTOCOL_MISMATCH") return make("OFFLINE", { reason: raw });
  // (EACCES is only the facade's path rules: shown as a missing file, the code kept as the reason for logs)
  if (raw === "EACCES") return make("NOT_FOUND", { reason: raw });
  if (raw === "SAGEBRUSH_OFF") return make("OFFLINE", { reason: raw, retryMs: KILL_SWITCH_RETRY_MS });
  if (typeof raw === "string" && Object.hasOwn(HUB, raw)) {
    const c = HUB[raw];
    return make(c, { reason: raw, ...(c === "PROJECT_MOVING" ? { retryMs: retryOf(w) } : {}) });
  }
  if (typeof raw === "string" && NAMED.has(raw)) {
    if (raw === "RATE_LIMITED" || raw === "PROJECT_MOVING") return make(raw, { retryMs: retryOf(w) });
    if (raw === "CONFLICT") return make(raw, { version: w.version ?? null });
    return make(raw);
  }
  if (typeof raw === "string" && Object.hasOwn(POSIX, raw)) return make(POSIX[raw]);
  // (no answer at all, or one this client doesn't know: the call didn't land, as far as the page can tell)
  return make("OFFLINE");
}
