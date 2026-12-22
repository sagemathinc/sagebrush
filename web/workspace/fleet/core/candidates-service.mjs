// The fleet Worker's candidate-list routes as pure handlers (fleet reachability r2.2 §9 #2; candidates.mjs):
//
//   PUT /api/fleet/v1/host/candidates             a host publishes its own signed sb.host-candidates.v1 list
//   GET /api/fleet/v1/host/candidates?host=<id>   a host reads another host's list in its own fleet; 200: the list's
//                                                 exact bytes
//
// Both are host routes: the request carries a Sagebrush-Sig header (request.mjs) at the host's current generation, and
// its nonce is spent once the request is accepted, as on the chain read. The list itself is the host's signed object, so
// the Worker stores it opaquely: it verifies it (openHostCandidates, against the host's certificate as verified from the
// fleet's device chain) only so that nothing unverifiable is ever stored or served, and keeps the newest by `rev`.
// Nothing served is trusted for what it says: a reader verifies the list from its own pinned chain, and the responder's
// Noise key always comes from the certificate, never from a candidate. A dishonest Worker can withhold or serve an
// older list (a dial then fails or uses older ways in); it can't forge one. The person's own read is the Worker's
// person route (GET /api/fleet/v1/hosts/<id>/candidates), under the person's session.
//
// They take the request as data ({ method, target, scheme, source, header, body }) and a ctx of the Worker's state, and
// return { status, headers, body }. They hold no state and log nothing. The Worker reads a PUT's body with a cap of
// HOST_CANDIDATES_MAX + 1 bytes and a GET's with a cap of 0 + 1 (any body is refused).
//
// ---- The ctx (every read is current: none may be cached across requests)
//
//   aud, now                       the audience; the Worker's own clock, ms. Read once
//   host(host)                     -> { fleet, sign_key (32 raw bytes), revoked } for the CURRENT pairing, or null
//   currentGen(fleet, host)        -> the host's current generation (a positive safe integer)
//   bucket, peek                   the rate buckets (ATOMIC, across instances; source-rate.mjs)
//   nonces.spend(d)                the chain read's own nonce store (chain-service.mjs): one domain per fleet and host
//   hostCert(fleet, host)          -> the certificate's stored bytes (Uint8Array) for the host's current pairing, or null
//   chain(fleet)                   -> the fleet's device chain state (replayed from genesis), or null
//   candidates.get(fleet, host)    -> { cert, rev, bytes (Uint8Array), not_after_ms } (the newest list held), or null
//   candidates.put(d)              d = { fleet, host, cert, rev, bytes, not_after_ms }: in ONE statement, and only while
//                                  the host's CURRENT pairing holds certificate `cert` (its hash, checked in that same
//                                  statement), write the row if none is held, the held one is under another
//                                  certificate, or the held rev is lower; answer "written", "same" (the identical bytes
//                                  are already held: a re-delivery) or "stale" (anything else: a list under this
//                                  certificate at this rev or above is held, or the host was re-paired meanwhile)
//
// rev counts within one certificate: a host re-paired under the same id starts a new certificate, and its first list
// replaces whatever the old certificate's lists held (a key that was compromised and revoked can't have pinned the slot
// with a huge rev). A PUT verified under the old certificate that reaches the store after the re-pair is stale (the
// store's own check of the current pairing), so it can't overwrite the new pairing's list. A GET serves a list only
// under the peer's current certificate as it verifies against the chain NOW: a certificate whose issuing device was
// removed serves nothing, as the PUT accepts nothing under it.
//
// The list's rules are candidates.mjs's (openHostCandidates): signed by the host's certified key, under its current
// certificate, the host not revoked, inside its window, and rev above the held list (the same bytes again is a
// re-delivery). This route adds only: the signer of the request and of the list is the same host.

import { FleetError, enc, isId, refuse } from "./bytes.mjs";
import { canonText } from "./canonical.mjs";
import { HOST_CANDIDATES_MAX, openHostCandidates } from "./candidates.mjs";
import { AUDIENCES } from "./envelope.mjs";
import { SKEW_MS, parseSig, verifyRequest } from "./request.mjs";
import { sourceAdmit, sourceFail, sourceFailRate } from "./source-rate.mjs";
import { verifyHostCert } from "./verify.mjs";

export const CANDIDATES_ROUTE = "/api/fleet/v1/host/candidates";
export const CANDIDATES_MS = 10_000;
/** A host publishes on a change and before its list's 24 hours run out: a few a minute is plenty. */
export const CANDIDATES_RATE_PUT = Object.freeze({ limit: 6, windowMs: 60_000 });
/** A host reads a peer's list before dialing it, for each peer it sends to. */
export const CANDIDATES_RATE_GET = Object.freeze({ limit: 120, windowMs: 60_000 });

const STATUS = Object.freeze({
  bad_form: 400, bad_audience: 401, bad_signature: 401, clock_skew: 401, unknown_host: 401, host_revoked: 403, not_granted: 403,
  not_found: 404, grant_expired: 409, stale_generation: 409, replay: 409, limit: 413, rate: 429,
});
const HEADERS = Object.freeze({ "content-type": "application/json", "cache-control": "no-store" });
const bare = (status) => ({ status, headers: { "cache-control": "no-store" }, body: new Uint8Array(0) });
const refusal = (code, extra = {}) => ({ status: STATUS[code], headers: { ...HEADERS }, body: enc(canonText({ error: code, ...extra })) });
const rateRefusal = (rate) => refusal("rate", { retry_after_s: Math.ceil(rate.windowMs / 1000) });
const sample = (ctx) => { const t = ctx.now; if (!Number.isSafeInteger(t) || t < 0) throw new Error("the service clock"); return t; };

/** The GET target for `host`'s list. */
export const candidatesTarget = (host) => `${CANDIDATES_ROUTE}?host=${host}`;

/** The host a GET target names, or a bad_form refusal: exactly ?host=<id>. */
export function parseCandidatesTarget(target) {
  if (typeof target !== "string") refuse("bad_form", "the target is a string");
  const m = /^\/api\/fleet\/v1\/host\/candidates\?host=([a-z2-7]{26})$/.exec(target);
  if (!m || !isId(m[1])) refuse("bad_form", "the target is ?host=<id>");
  return m[1];
}

/**
 * The request's authentication, shared by both routes, in the chain read's order: the source's failed-authentication
 * bound, the header's form, aud and the window on one clock sample, then the host (paired, not revoked, at its current
 * generation) and the signature over the body. Returns { h, f, now } or a response. Every step is inside the one try,
 * so a store or configuration fault is the handler's 500, never a rejected promise; and only a request that failed
 * before or at authentication is charged to its source, never one whose signature verified. A store fault before
 * authentication is charged too, as on the chain read: after an outage, honest hosts behind one busy address may see
 * 429 for at most one window, never longer.
 */
async function authenticate({ method, target, source, header, body }, ctx, kind, form = () => {}) {
  const srcKey = `candidates-src:${source}`;
  let srcRate = null, authed = false, now = null, ts = null;
  try {
    // (before any work: the source's failed-authentication bound, charged below only if authentication fails)
    srcRate = sourceFailRate(ctx);
    if (!(await sourceAdmit(ctx, srcKey, srcRate))) return { response: rateRefusal(srcRate) };
    // (the route's own form, first: a malformed request is charged to its source, as on the chain read)
    form();
    if (typeof header !== "string") refuse("bad_form", "no Sagebrush-Sig header");
    const p = parseSig(header);
    if (p.agent !== "-" || p.cap !== "-" || p.idem !== "-" || p.op !== "-") refuse("bad_form", "a host request carries no agent, capability or idempotency key");
    ts = Number(p.ts);
    now = sample(ctx);
    if (!AUDIENCES.includes(ctx.aud)) refuse("bad_audience");
    if (Math.abs(ts - now) > SKEW_MS) refuse("clock_skew");
    const h = await ctx.host(p.host);
    const current = h && !h.revoked ? await ctx.currentGen(h.fleet, p.host) : null;
    const f = await verifyRequest({ header, method, target, body }, {
      aud: ctx.aud, now,
      hostKey: () => {
        if (!h) refuse("unknown_host");
        if (h.revoked) refuse("host_revoked");
        return h.sign_key;
      },
      currentGen: () => {
        if (!Number.isSafeInteger(current) || current < 1) refuse("stale_generation");
        return current;
      },
    });
    authed = true;
    const rate = kind === "put" ? CANDIDATES_RATE_PUT : CANDIDATES_RATE_GET;
    if (!(await ctx.bucket(`candidates-${kind}:${f.host}`, rate.limit, rate.windowMs))) return { response: rateRefusal(rate) };
    return { h, f, now };
  } catch (e) {
    if (!authed && srcRate) await sourceFail(ctx, srcKey, srcRate);
    const code = e instanceof FleetError ? e.code : null;
    if (code === "clock_skew" && now !== null) return { response: refusal("clock_skew", { service_time_ms: now, skew_ms: ts - now }) };
    if (code === null || !Object.hasOwn(STATUS, code)) return { response: bare(500) };
    return { response: refusal(code) };
  }
}

/** PUT: a host's own list, verified and kept if newer. 200: { rev, stored: "written" | "same" }. */
export async function handleCandidatesPut({ method, target, scheme, source, header, body }, ctx) {
  if (target !== CANDIDATES_ROUTE) return bare(404);
  if (method !== "PUT") return bare(405);
  if (scheme !== "https") return bare(403);
  if (!(body instanceof Uint8Array)) return bare(400);
  if (body.length > HOST_CANDIDATES_MAX) return refusal("limit");
  if (body.length === 0) return refusal("bad_form");
  const a = await authenticate({ method, target, source, header, body }, ctx, "put");
  if (a.response) return a.response;
  const { h, f, now } = a;
  let certBytes, chain, current;
  try {
    if (!(await ctx.nonces.spend({ fleet: h.fleet, host: f.host, nonce: f.nonce, now }))) return refusal("replay");
    [certBytes, chain, current] = await Promise.all([ctx.hostCert(h.fleet, f.host), ctx.chain(h.fleet), ctx.candidates.get(h.fleet, f.host)]);
  } catch { return bare(503); }
  // (a paired host has a certificate and its fleet a chain: either missing is a store fault)
  if (!(certBytes instanceof Uint8Array) || !chain) return bare(500);
  let cert;
  try {
    cert = await verifyHostCert(certBytes, { aud: ctx.aud, fleet: h.fleet, chain });
  } catch (e) {
    // (the stored certificate no longer verifies against the chain, e.g. its device was removed: the host has no
    //  certificate a reader would accept, so no list of its is either)
    if (e instanceof FleetError) return refusal("not_granted");
    return bare(500);
  }
  if (cert.body.host !== f.host) return bare(500);
  let list;
  try {
    list = await openHostCandidates(body, {
      aud: ctx.aud, fleet: h.fleet, cert, now,
      hostRevoked: () => h.revoked,
      // (a list held under another certificate isn't this certificate's: rev starts over)
      current: current && current.cert === cert.hash ? { rev: current.rev, bytes: current.bytes } : null,
    });
  } catch (e) {
    const code = e instanceof FleetError ? e.code : null;
    if (code === null || !Object.hasOwn(STATUS, code)) return bare(500);
    return refusal(code);
  }
  let stored;
  try {
    stored = await ctx.candidates.put({ fleet: h.fleet, host: f.host, cert: cert.hash, rev: list.body.rev, bytes: body, not_after_ms: list.body.not_after_ms });
  } catch { return bare(503); }
  // (a newer list landed between the read and the write: this one lost)
  if (stored === "stale") return refusal("stale_generation");
  if (stored !== "written" && stored !== "same") return bare(500);
  return { status: 200, headers: { ...HEADERS }, body: enc(canonText({ rev: list.body.rev, stored })) };
}

/**
 * GET: another host's list, in the reader's own fleet, exactly as stored. A host of another fleet, a revoked one, one
 * whose certificate no longer verifies against the chain, one with no list (under that certificate) and one whose list
 * has run out are all not_found, alike.
 */
export async function handleCandidatesGet({ method, target, scheme, source, header, body }, ctx) {
  if (typeof target !== "string" || !target.startsWith(`${CANDIDATES_ROUTE}?`)) return bare(404);
  if (method !== "GET") return bare(405);
  if (scheme !== "https") return bare(403);
  if (!(body instanceof Uint8Array)) return bare(400);
  let peer;
  const a = await authenticate({ method, target, source, header, body }, ctx, "get", () => {
    if (body.length !== 0) refuse("bad_form", "a read has no body");
    peer = parseCandidatesTarget(target);
  });
  if (a.response) return a.response;
  const { h, f, now } = a;
  let row, certBytes, chain;
  try {
    if (!(await ctx.nonces.spend({ fleet: h.fleet, host: f.host, nonce: f.nonce, now }))) return refusal("replay");
    const p = await ctx.host(peer);
    if (!p || p.fleet !== h.fleet || p.revoked) return refusal("not_found");
    [row, certBytes, chain] = await Promise.all([ctx.candidates.get(h.fleet, peer), ctx.hostCert(h.fleet, peer), ctx.chain(h.fleet)]);
  } catch { return bare(503); }
  if (!row || !(now < row.not_after_ms)) return refusal("not_found");
  // (only a list under the peer's current certificate as it verifies against the chain now: one from an earlier
  //  pairing, or under a certificate whose issuing device was since removed, is no longer the peer's)
  if (!(certBytes instanceof Uint8Array) || !chain) return bare(500);
  let cert;
  try {
    cert = await verifyHostCert(certBytes, { aud: ctx.aud, fleet: h.fleet, chain });
  } catch (e) {
    if (e instanceof FleetError) return refusal("not_found");
    return bare(500);
  }
  if (cert.body.host !== peer) return bare(500);
  if (row.cert !== cert.hash) return refusal("not_found");
  if (!(row.bytes instanceof Uint8Array) || row.bytes.length === 0 || row.bytes.length > HOST_CANDIDATES_MAX) return bare(500);
  return { status: 200, headers: { ...HEADERS }, body: row.bytes };
}
