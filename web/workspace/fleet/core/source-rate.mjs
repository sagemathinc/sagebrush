// The per-source bound before authentication (SEC on #212): it limits what one address can make the service do
// WITHOUT authenticating (parse, host lookup, signature check), never how many honest hosts share an address behind a
// NAT. So a source's bucket is checked before any work and charged only for a request that fails before or at
// authentication; a request whose signature verifies is charged to its host's own bucket instead.
//
// The Worker supplies ctx.peek(key, limit, windowMs) (true while the bucket is under its limit, writing nothing) for
// this. A ctx without peek gets the older behaviour: every request is charged to the source at the same low bound,
// which is safe against abuse but counts honest hosts behind one address.

/** The default: failed authentications per source address per minute. */
export const SOURCE_FAIL_LIMIT = 600;
/** The documented range of a deployment's ctx.sourceFailLimit. */
export const SOURCE_FAIL_RANGE = Object.freeze({ min: 60, max: 60_000 });
export const SOURCE_WINDOW_MS = 60_000;

/** The deployment's bound, or the default; a value outside the range is a configuration error (thrown, a 500). */
export function sourceFailRate(ctx) {
  const v = ctx.sourceFailLimit;
  if (v === undefined) return { limit: SOURCE_FAIL_LIMIT, windowMs: SOURCE_WINDOW_MS };
  if (!Number.isSafeInteger(v) || v < SOURCE_FAIL_RANGE.min || v > SOURCE_FAIL_RANGE.max) throw new Error("sourceFailLimit out of range");
  return { limit: v, windowMs: SOURCE_WINDOW_MS };
}

/** Before any work: may this source proceed? (With peek, nothing is written; without it, the request is charged.) */
export async function sourceAdmit(ctx, key, rate) {
  if (typeof ctx.peek === "function") return !!(await ctx.peek(key, rate.limit, rate.windowMs));
  return !!(await ctx.bucket(key, rate.limit, rate.windowMs));
}

/** A request that failed before or at authentication: charge its source (with peek; without it, already charged). */
export async function sourceFail(ctx, key, rate) {
  if (typeof ctx.peek !== "function") return;
  try { await ctx.bucket(key, rate.limit, rate.windowMs); } catch { /* (a failed charge never changes the answer) */ }
}
