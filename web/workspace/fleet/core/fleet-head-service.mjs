// The fleet Worker's freshness receipt as a pure handler (fleet reachability r2.2 §9 #2b; fleet-head.mjs; the service
// key's custody plan, sagebrush#3749 for its interim limit):
//
//   GET /api/fleet/v1/host/fleet-head?nonce=<b64 32>   a host's signed poll; 200: an sb.fleet-head.v1 receipt
//
// The host polls every 60 s with 32 fresh random bytes; the receipt binds them, the fleet's chain head and the host's
// current grant, and lives at most 60 s. It is signed by the chain SERVICE key in force at the head it answers
// (serviceKeyAt): the Worker holds the deployment's key (and the next one during a rotation), and signs only with the
// one this fleet's chain has pinned; a fleet that pinned none, or whose key in force the Worker doesn't hold, is
// not_granted, never an unverifiable signature. The receipt proves the poll was answered live, not that the head is the
// latest (fleet-head.mjs's honest limit).
//
// It takes the request as data ({ method, target, scheme, source, header, body }) and a ctx of the Worker's state, and
// returns { status, headers, body }. It holds no state and logs nothing. The Worker reads the body with a cap of 0 + 1.
//
// ---- The ctx (every read is current: none may be cached across requests)
//
//   aud, now                       the audience; the Worker's own clock, ms. Read once
//   host(host)                     -> { fleet, sign_key (32 raw bytes), revoked } for the CURRENT pairing, or null
//   currentGen(fleet, host)        -> the host's current generation (a positive safe integer)
//   bucket, peek                   the rate buckets (ATOMIC, across instances; source-rate.mjs)
//   nonces.spend(d)                the chain read's own nonce store (chain-service.mjs): one domain per fleet and host
//   chain(fleet)                   -> the fleet's device chain state (replayed from genesis), or null
//   grant(fleet, host)             -> { gen, digest } of the host's current grant (digest: sha256b64 of its signed
//                                  bytes), or null before its first
//   serviceKeys                    [{ id, raw (32 bytes), sign(bytes) }]: the keys the Worker holds, at most two. The
//                                  Worker has already checked each id against the deployment's published key list
//                                  (a mismatch is its own 503, before this handler runs)

import { FleetError, bytesEqual, enc, refuse } from "./bytes.mjs";
import { canonText } from "./canonical.mjs";
import { keyId } from "./ed25519.mjs";
import { AUDIENCES, open, seal } from "./envelope.mjs";
import { serviceKeyAt } from "./chain.mjs";
import { bodyValidator } from "./schemas.mjs";
import { FLEET_HEAD_TYPE, RECEIPT_LIFE_MS } from "./fleet-head.mjs";
import { SKEW_MS, parseSig, verifyRequest } from "./request.mjs";
import { sourceAdmit, sourceFail, sourceFailRate } from "./source-rate.mjs";

export const FLEET_HEAD_ROUTE = "/api/fleet/v1/host/fleet-head";
export const FLEET_HEAD_MS = 10_000;
/** A host polls every 60 s; a burst after a reconnect is a few. */
export const FLEET_HEAD_RATE = Object.freeze({ limit: 12, windowMs: 60_000 });

const STATUS = Object.freeze({
  bad_form: 400, bad_audience: 401, bad_signature: 401, clock_skew: 401, unknown_host: 401, host_revoked: 403, not_granted: 403,
  stale_generation: 409, replay: 409, limit: 413, rate: 429,
});
const HEADERS = Object.freeze({ "content-type": "application/json", "cache-control": "no-store" });
const bare = (status) => ({ status, headers: { "cache-control": "no-store" }, body: new Uint8Array(0) });
const refusal = (code, extra = {}) => ({ status: STATUS[code], headers: { ...HEADERS }, body: enc(canonText({ error: code, ...extra })) });
const rateRefusal = (rate) => refusal("rate", { retry_after_s: Math.ceil(rate.windowMs / 1000) });
const sample = (ctx) => { const t = ctx.now; if (!Number.isSafeInteger(t) || t < 0) throw new Error("the service clock"); return t; };
const B32 = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** The poll's target for `nonce` (base64url of 32 bytes). */
export const fleetHeadTarget = (nonce) => `${FLEET_HEAD_ROUTE}?nonce=${nonce}`;

/** The nonce a target names, or a bad_form refusal: exactly ?nonce=<43 base64url chars, 32 bytes>. */
export function parseFleetHeadTarget(target) {
  if (typeof target !== "string") refuse("bad_form", "the target is a string");
  const m = /^\/api\/fleet\/v1\/host\/fleet-head\?nonce=([A-Za-z0-9_-]{43})$/.exec(target);
  if (!m || !B32.test(m[1])) refuse("bad_form", "the target is ?nonce=<32 bytes, base64url>");
  return m[1];
}

/** GET: one receipt for the polling host, signed by the service key its fleet's chain has in force at the head. */
export async function handleFleetHead({ method, target, scheme, source, header, body }, ctx) {
  if (typeof target !== "string" || !target.startsWith(`${FLEET_HEAD_ROUTE}?`)) return bare(404);
  if (method !== "GET") return bare(405);
  if (scheme !== "https") return bare(403);
  if (!(body instanceof Uint8Array)) return bare(400);
  const srcKey = `fleet-head-src:${source}`;
  let srcRate = null, authed = false, now = null, ts = null, h, f, pollNonce;
  try {
    // (before any work: the source's failed-authentication bound, charged below only if authentication fails)
    srcRate = sourceFailRate(ctx);
    if (!(await sourceAdmit(ctx, srcKey, srcRate))) return rateRefusal(srcRate);
    if (body.length !== 0) refuse("bad_form", "a poll has no body");
    pollNonce = parseFleetHeadTarget(target);
    if (typeof header !== "string") refuse("bad_form", "no Sagebrush-Sig header");
    const p = parseSig(header);
    if (p.agent !== "-" || p.cap !== "-" || p.idem !== "-" || p.op !== "-") refuse("bad_form", "a host request carries no agent, capability or idempotency key");
    ts = Number(p.ts);
    now = sample(ctx);
    if (!AUDIENCES.includes(ctx.aud)) refuse("bad_audience");
    if (Math.abs(ts - now) > SKEW_MS) refuse("clock_skew");
    h = await ctx.host(p.host);
    const current = h && !h.revoked ? await ctx.currentGen(h.fleet, p.host) : null;
    // (the body was refused above unless empty: the signed digest is the empty body's)
    f = await verifyRequest({ header, method, target, body: new Uint8Array(0) }, {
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
    if (!(await ctx.bucket(`fleet-head:${f.host}`, FLEET_HEAD_RATE.limit, FLEET_HEAD_RATE.windowMs))) return rateRefusal(FLEET_HEAD_RATE);
  } catch (e) {
    if (!authed && srcRate) await sourceFail(ctx, srcKey, srcRate);
    const code = e instanceof FleetError ? e.code : null;
    if (code === "clock_skew" && now !== null) return refusal("clock_skew", { service_time_ms: now, skew_ms: ts - now });
    if (code === null || !Object.hasOwn(STATUS, code)) return bare(500);
    return refusal(code);
  }
  let chain, grant;
  try {
    if (!(await ctx.nonces.spend({ fleet: h.fleet, host: f.host, nonce: f.nonce, now }))) return refusal("replay");
    [chain, grant] = await Promise.all([ctx.chain(h.fleet), ctx.grant(h.fleet, f.host)]);
  } catch { return bare(503); }
  // (everything below reads the Worker's state and keys: any fault in it is a bounded 500, never a rejection, and
  //  never a receipt the host couldn't verify)
  try {
    if (!chain || !Number.isSafeInteger(chain.seq) || chain.seq < 0 || chain.fleet !== h.fleet) return bare(500);
    // (none pinned at the head is not_granted)
    if (!chain.serviceKeys.some((k) => k.seq <= chain.seq)) return refusal("not_granted", { reason: "no_service_key" });
    // (the held key that is the one in force at the head, by the host's own rule, serviceKeyAt; its other refusal,
    //  device_unknown, means a faulty seq and is a 500 below)
    let held = null, signer = null;
    for (const k of ctx.serviceKeys) {
      const s = { kind: "service", id: k.id, alg: "ed25519", key: await keyId("ed25519", k.raw) };
      try {
        if (bytesEqual(serviceKeyAt(chain, s, chain.seq), k.raw)) [held, signer] = [k, s];
      } catch (e) { if (!(e instanceof FleetError) || e.code !== "bad_signature") throw e; }
    }
    // (the fleet pinned a key this deployment doesn't hold: an old key after a rotation's window, or another deployment's)
    if (!held) return refusal("not_granted", { reason: "service_key_not_held" });
    // (the grant is null before the host's first, else an object; anything else from the store is a fault, never "no
    //  grant". The object's gen and digest are the receipt schema's, checked by the self-check below)
    if (grant !== null && (typeof grant !== "object" || Array.isArray(grant))) return bare(500);
    const receipt = {
      fleet: h.fleet, aud: ctx.aud, host: f.host, nonce: pollNonce, chain_seq: chain.seq, head_hash: chain.head,
      grant_gen: grant ? grant.gen : null, grant_digest: grant ? grant.digest : null, issued_at_ms: now, expires_at_ms: now + RECEIPT_LIFE_MS,
    };
    const bytes = await seal(FLEET_HEAD_TYPE, signer, receipt, held);
    // (the receipt as the host will open it, before it is answered: its schema (a malformed head or grant from the
    //  store is caught here) and its signature by the key the chain has in force at its seq (serviceKeyAt, the
    //  host's own rule), so a faulty signer or a mismatched key never yields a receipt the host must refuse)
    await open(bytes, {
      aud: ctx.aud, fleet: h.fleet,
      resolveKey: (sg, t, body) => {
        if (t !== FLEET_HEAD_TYPE) refuse("bad_form", "another type");
        bodyValidator("fleet-head")(body);
        return serviceKeyAt(chain, sg, body.chain_seq);
      },
    });
    return { status: 200, headers: { ...HEADERS }, body: bytes };
  } catch { return bare(500); }
}

