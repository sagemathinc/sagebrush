// The fleet Worker's host self-revoke route as a pure handler (Open in Sagebrush, the GPU machine's stop):
//
//   POST /api/fleet/v1/host/revoke    a host revokes its own pairing; body: canonical {"host": <its id>}
//
// A host route: the request carries a Sagebrush-Sig header (request.mjs) at the host's current generation, signed by the
// host's certified key over the body, and its nonce is spent once accepted, as on the other host routes. What it does:
// the host's pairing is marked revoked in ONE store write (ctx.revokeHost), after which the service treats the host as
// any revoked host: its grants answer host_revoked, its candidates are not served, a browser's admission check fails.
// Only the host itself can revoke this way (its key signs; the body names the signer), and revoking is all it can do:
// a revoked host can't un-revoke, and a re-pair is the person's approval, as always.
//
// Idempotent: a host already revoked gets 200 {revoked: true, already: true} once its signature verifies against the
// pairing's key, so a retry after a lost answer, or a stop that runs twice, succeeds. (A replay of the same request is
// refused by its spent nonce; one with a fresh nonce changes nothing.) An unknown host, a bad signature or a stale
// generation are refused as on the other host routes, and counted against the source's failed-authentication bound.
//
// The ctx (every read current): aud, now; host(host) -> { fleet, sign_key, revoked } or null; currentGen(fleet, host);
// bucket, peek (rate buckets, source-rate.mjs); nonces.spend(d); revokeHost({fleet, host, sign_key, gen}) -> "revoked" |
// "already" | "stale", ONE conditional statement: it revokes only the pairing this request authenticated, the one
// whose key is sign_key (a re-pair under the same host id always has a new key, so a pairing replaced meanwhile is
// "stale" and is left alone, refused stale_generation, as candidates.put binds its certificate). gen is the request's
// own generation, for the record only.
//
// The generation: a revoke may be signed at any generation from 1 up to the host's current one. A stopped host keeps
// the generation of the last grant it applied, and the person may have changed grants since; revoking is all this
// route does, and the pairing's key is what identifies it, so an older generation of the same key is enough. One above
// the current is refused stale_generation, as on the other host routes. The Worker reads the body with a cap of REVOKE_BODY_MAX + 1 bytes.

import { FleetError, enc, isId, refuse } from "./bytes.mjs";
import { canonText } from "./canonical.mjs";
import { AUDIENCES } from "./envelope.mjs";
import { SKEW_MS, parseSig, verifyRequest } from "./request.mjs";
import { sourceAdmit, sourceFail, sourceFailRate } from "./source-rate.mjs";

export const HOST_REVOKE_ROUTE = "/api/fleet/v1/host/revoke";
export const REVOKE_BODY_MAX = 128;
/** A stop revokes once, perhaps retried: a few a minute is plenty. */
export const HOST_REVOKE_RATE = Object.freeze({ limit: 6, windowMs: 60_000 });

const STATUS = Object.freeze({
  bad_form: 400, bad_audience: 401, bad_signature: 401, clock_skew: 401, unknown_host: 401, stale_generation: 409, replay: 409, limit: 413, rate: 429,
});
const HEADERS = Object.freeze({ "content-type": "application/json", "cache-control": "no-store" });
const bare = (status) => ({ status, headers: { "cache-control": "no-store" }, body: new Uint8Array(0) });
const refusal = (code, extra = {}) => ({ status: STATUS[code], headers: { ...HEADERS }, body: enc(canonText({ error: code, ...extra })) });
const sample = (ctx) => { const t = ctx.now; if (!Number.isSafeInteger(t) || t < 0) throw new Error("the service clock"); return t; };

/** The exact body a host sends to revoke itself. */
export const hostRevokeBody = (host) => enc(canonText({ host }));

/** POST: the signing host revokes its own pairing. 200: { revoked: true, already: boolean }. */
export async function handleHostRevoke({ method, target, scheme, source, header, body }, ctx) {
  if (target !== HOST_REVOKE_ROUTE) return bare(404);
  if (method !== "POST") return bare(405);
  if (scheme !== "https") return bare(403);
  if (!(body instanceof Uint8Array)) return bare(400);
  if (body.length > REVOKE_BODY_MAX) return refusal("limit");
  const srcKey = `revoke-src:${source}`;
  let srcRate = null, authed = false, now = null, ts = null, h = null, f = null, key = null, gen = null;
  // (a store read that fails is the store's fault, 503, never an authentication answer)
  const storeRead = async (p) => { try { return await p; } catch { throw Object.assign(new Error("store"), { storeFault: true }); } };
  try {
    srcRate = sourceFailRate(ctx);
    if (!(await sourceAdmit(ctx, srcKey, srcRate))) return refusal("rate", { retry_after_s: Math.ceil(srcRate.windowMs / 1000) });
    if (typeof header !== "string") refuse("bad_form", "no Sagebrush-Sig header");
    const p = parseSig(header);
    if (p.agent !== "-" || p.cap !== "-" || p.idem !== "-" || p.op !== "-") refuse("bad_form", "a host request carries no agent, capability or idempotency key");
    // (the body names the signer, in its one canonical form: a request can only ever revoke its own host)
    if (!isId(p.host) || body.length !== hostRevokeBody(p.host).length || !hostRevokeBody(p.host).every((b, i) => b === body[i])) refuse("bad_form", "the body is {\"host\": <the signing host>}");
    ts = Number(p.ts);
    now = sample(ctx);
    if (!AUDIENCES.includes(ctx.aud)) refuse("bad_audience");
    if (Math.abs(ts - now) > SKEW_MS) refuse("clock_skew");
    h = await storeRead(ctx.host(p.host));
    // (a revoked host still proves itself with its pairing's key and generation: that is what makes a retry succeed.
    //  The key is copied once, here: the signature is verified against these bytes and the write is conditioned on
    //  these same bytes, whatever the store does to its row meanwhile)
    if (h) key = new Uint8Array(h.sign_key);
    const current = h ? await storeRead(ctx.currentGen(h.fleet, p.host)) : null;
    f = await verifyRequest({ header, method, target, body: new Uint8Array(body) }, { // (a typed copy: the monorepo's web type check takes Uint8Array<ArrayBuffer>)
      aud: ctx.aud, now,
      hostKey: () => { if (!h) refuse("unknown_host"); return key; },
      currentGen: () => {
        if (!Number.isSafeInteger(current) || current < 1) refuse("stale_generation");
        // (the request's own generation, when it is one this pairing has had: 1 up to the current)
        const asked = Number(p.gen);
        if (Number.isSafeInteger(asked) && asked >= 1 && asked <= current) return asked;
        refuse("stale_generation");
      },
    });
    gen = Number(f.gen);
    authed = true;
    if (!(await ctx.bucket(`revoke:${f.host}`, HOST_REVOKE_RATE.limit, HOST_REVOKE_RATE.windowMs))) return refusal("rate", { retry_after_s: Math.ceil(HOST_REVOKE_RATE.windowMs / 1000) });
  } catch (e) {
    if (e?.storeFault) return bare(503);
    if (!authed && srcRate) { try { await sourceFail(ctx, srcKey, srcRate); } catch { /* (the bound's own store fault: the refusal stands) */ } }
    const code = e instanceof FleetError ? e.code : null;
    if (code === "clock_skew" && now !== null) return refusal("clock_skew", { service_time_ms: now, skew_ms: ts - now });
    if (code === null || !Object.hasOwn(STATUS, code)) return bare(500);
    return refusal(code);
  }
  let done;
  try {
    if (!(await ctx.nonces.spend({ fleet: h.fleet, host: f.host, nonce: f.nonce, now }))) return refusal("replay");
    done = await ctx.revokeHost({ fleet: h.fleet, host: f.host, sign_key: new Uint8Array(key), gen });
  } catch { return bare(503); }
  // (the pairing changed between authentication and the write: the old key revokes nothing of the new pairing's)
  if (done === "stale") return refusal("stale_generation");
  if (done !== "revoked" && done !== "already") return bare(500);
  return { status: 200, headers: { ...HEADERS }, body: enc(canonText({ already: done === "already", revoked: true })) };
}
