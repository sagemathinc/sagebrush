// The fleet Worker (fleet Worker design r1.6): it mounts the fleet core's pure handlers over FLEET_DB:
//
//   POST /api/fleet/v1/host/lease    a host's lease request; 200: the execution lease (core lease-service.mjs)
//   GET  /api/fleet/v1/host/chain    a host's signed read of its fleet's device chain (core chain-service.mjs; the
//                                    chain-read note r1.2)
//   /api/fleet/v1/{fleet,chain,hosts,hosts/<id>/grants}   the person's own fleet (person.ts; the reads scope r4)
//   POST /api/fleet/v1/host/pair[/result], /api/fleet/v1/pairings/{lookup,approve}   host pairing (pairing.ts; the
//                                    pairing service note d3)
//   PUT  /api/fleet/v1/host/candidates             a host's own signed candidate list; GET ?host=<id>: a fleet peer's
//                                    (core candidates-service.mjs; fleet reachability r2.2 §9 #2)
//   POST /api/fleet/v1/host/revoke   a host revokes its own pairing (core host-revoke-service.mjs; a GPU machine's stop)
//
// The handler holds every rule; this file supplies its ctx: the Worker's clock, the body read with a cap and a
// deadline, the scheme and the source address, the D1 store (store.ts) and the lease key. It logs nothing.
import { fleetCore } from "../../workspace/fleet/install.ts";
import { LEASE_ISSUE_DEADLINE_MS, bucket, candidatesRow, chainEntries, chainPage, grantRead, grantedAgentCount, hostCertBytes, hostGen, hostRow, issueLease, peekBucket, putCandidates, expireQuietHosts, revokeHostSelf, sourceOf, spendRequestNonce, type D1 } from "./store.ts";
import { handlePerson, type PersonDeps } from "./person.ts";
import { handlePairing, type PairingHooks } from "./pairing.ts";
import type { ShareEnv } from "../share/server.ts";

/** ShareEnv: the person's routes read the site's own session (SHARE_DB, AUTH_PROVIDER, ...; person.ts shareSession). */
export interface FleetEnv extends ShareEnv {
  FLEET_DB?: D1;
  /** the audience: "https://sagebrush.space" or "https://dev.sagebrush.space" */
  FLEET_AUD?: string;
  /** the lease key's id and its 32-byte Ed25519 seed (base64url): a secret, never in argv, logs or a repository */
  LEASE_KEY_ID?: string;
  LEASE_KEY_SEED?: string;
}

const LEASE_ROUTE = "/api/fleet/v1/host/lease";
const CHAIN_ROUTE = "/api/fleet/v1/host/chain";
const GRANT_ROUTE = "/api/fleet/v1/host/grant";
const CANDIDATES_ROUTE = "/api/fleet/v1/host/candidates";
const HOST_REVOKE_ROUTE = "/api/fleet/v1/host/revoke";
/** A self-revoke's body is read within this long (ms): a few hundred bytes at most. */
const REVOKE_MS = 10_000;

/** The body, at most `max` + 1 bytes and within `ms`: null past either bound (the handler then refuses it). */
async function readBody(req: Request, max: number, ms: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    for (;;) {
      const r = await Promise.race([reader.read(), deadline]);
      if (r === null) { void reader.cancel(); return null; }
      if (r.done) break;
      n += r.value.length;
      // (one byte past the cap is enough for the handler's limit refusal; nothing more is read)
      if (n > max) { void reader.cancel(); return new Uint8Array(max + 1); }
      chunks.push(r.value);
    }
  } finally { clearTimeout(timer); }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const bare = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
// (a 503 for missing configuration names what is missing, by name only, never a value, so a DEV gap is obvious from
//  one request: header fleet-unconfigured)
const unconfigured = (env: Record<string, unknown>, names: readonly string[]): Response | null => {
  const missing = names.filter((n) => !env[n]);
  return missing.length ? new Response(null, { status: 503, headers: { "cache-control": "no-store", "fleet-unconfigured": missing.join(",") } }) : null;
};

/** Test seams (test-entry.ts only; the deployed entry passes none). */
export interface FleetHooks {
  /** runs after the handler's checks and its issue-time sample, immediately before the lease batch */
  beforeIssue?: (db: D1) => Promise<void>;
  /** the issue deadline (test-entry.ts only: a short one, so a test can pass it without waiting a minute) */
  issueDeadlineMs?: number;
  /** runs before the handler's chain read (test-entry.ts only: a stall well before the batch) */
  beforeChain?: () => Promise<void>;
  /** runs immediately before the liveness sweep (test-entry.ts only: a sweep whose store fails) */
  beforeSweep?: () => Promise<void>;
  /** the pairing routes' seams (pairing.ts) */
  pairing?: PairingHooks;
}

/**
 * The fleet routes, or null for any other path. `person` is the mounting Worker's session resolver for the person's own
 * routes (person.ts); without it they answer 503.
 */
export async function handleFleet(req: Request, env: FleetEnv, hooks: FleetHooks = {}, person?: PersonDeps): Promise<Response | null> {
  const url = new URL(req.url);
  // (the request's arrival, before anything else, the sweep included: the lease batch must sample its `now` within
  //  LEASE_ISSUE_DEADLINE_MS of it, which is what lets the nonce floor bound a stalled copy, #2539 SEC hold)
  const arrived = Date.now();
  // (the gpu-course liveness expiry, store.ts expireQuietHosts, before ANY fleet route reads a host's revocation: every
  //  reader of FLEET_DB is behind this function, so none answers from state older than this request. A store fault in
  //  the sweep answers 503, never the route's answer from state the sweep couldn't bring up to date.)
  if (url.pathname.startsWith("/api/fleet/") && env.FLEET_DB) {
    try { if (hooks.beforeSweep) await hooks.beforeSweep(); await expireQuietHosts(env.FLEET_DB, Date.now()); } catch { return bare(503); }
  }
  const mine = await handlePerson(req, url, env, fleetCore, person);
  if (mine) return mine;
  const pairing = await handlePairing(req, url, env, fleetCore, person, hooks.pairing);
  if (pairing) return pairing;
  if (url.pathname === CHAIN_ROUTE) return chainRead(req, url, env);
  if (url.pathname === GRANT_ROUTE) return grantReadRoute(req, url, env);
  if (url.pathname === CANDIDATES_ROUTE) return candidatesRoute(req, url, env);
  if (url.pathname === HOST_REVOKE_ROUTE) return hostRevokeRoute(req, url, env);
  if (url.pathname !== LEASE_ROUTE) return null;
  const db = env.FLEET_DB;
  const gap = unconfigured(env as unknown as Record<string, unknown>, ["FLEET_DB", "FLEET_AUD", "LEASE_KEY_ID", "LEASE_KEY_SEED"]);
  if (gap || !db || !env.FLEET_AUD || !env.LEASE_KEY_ID || !env.LEASE_KEY_SEED) return gap ?? bare(503);
  // (`arrived`, sampled at the top: the sweep's time counts against the issue deadline too)
  const core = fleetCore();
  const body = await readBody(req, core.LEASE_BODY_MAX, 10_000);
  if (body === null) return bare(408);
  let leaseKey;
  try {
    const k = await core.keyFromSeed(core.unb64(env.LEASE_KEY_SEED, 32));
    leaseKey = { id: env.LEASE_KEY_ID, raw: k.raw, sign: (b: Uint8Array) => k.sign(b) };
  } catch { return bare(503); }
  const ctx = {
    aud: env.FLEET_AUD,
    // (the Worker's own clock, read by the handler exactly twice; never the request's at_ms)
    get now() { return Date.now(); },
    host: async (h: string) => {
      const r = await hostRow(db, h);
      return r && { fleet: r.fleet, sign_key: core.unb64(r.sign_key, 32), fingerprint: r.fingerprint, revoked: r.revoked === 1 };
    },
    chain: async (fleet: string) => {
      if (hooks.beforeChain) await hooks.beforeChain();
      const entries = await chainEntries(db, fleet);
      if (entries.length === 0) return null;
      return core.replayChain(entries.map((e) => core.enc(e)), { aud: env.FLEET_AUD, fleet });
    },
    leaseKey,
    bucket: (key: string, limit: number, windowMs: number) => bucket(db, key, limit, windowMs, Date.now(), core.newId()),
    peek: (key: string, limit: number, windowMs: number) => peekBucket(db, key, limit, windowMs, Date.now()),
    grantedAgents: (fleet: string, host: string) => grantedAgentCount(db, fleet, host),
    leases: {
      issue: async (d: Parameters<typeof issueLease>[1]) => {
        if (hooks.beforeIssue) await hooks.beforeIssue(db);
        // (a request that took longer than the deadline is refused: the handler answers 503, nothing signed; the later of
        // the issue sample and the clock now, so time spent in the seam counts too)
        if (!(Math.max(d.now, Date.now()) - arrived <= (hooks.issueDeadlineMs ?? LEASE_ISSUE_DEADLINE_MS))) throw new Error("the lease request passed its issue deadline");
        return issueLease(db, d);
      },
    },
  };
  const r = await core.handleLease({
    method: req.method,
    target: url.pathname + url.search,
    scheme: url.protocol === "https:" ? "https" : url.protocol.replace(/:$/, ""),
    source: sourceOf(req.headers.get("cf-connecting-ip")),
    body,
  }, ctx);
  return new Response(r.body.length ? r.body : null, { status: r.status, headers: r.headers });
}

/** GET /api/fleet/v1/host/chain: the core's handler over FLEET_DB, with a body cap of 0 (any body is refused). */
async function chainRead(req: Request, url: URL, env: FleetEnv): Promise<Response> {
  const db = env.FLEET_DB;
  if (!db || !env.FLEET_AUD) return bare(503);
  const core = fleetCore();
  const body = await readBody(req, 0, core.CHAIN_READ_MS);
  if (body === null) return bare(408);
  const ctx = {
    aud: env.FLEET_AUD,
    // (the Worker's own clock, read by the handler once)
    get now() { return Date.now(); },
    host: async (h: string) => {
      const r = await hostRow(db, h);
      return r && { fleet: r.fleet, sign_key: core.unb64(r.sign_key, 32), revoked: r.revoked === 1 };
    },
    currentGen: (fleet: string, host: string) => hostGen(db, fleet, host),
    bucket: (key: string, limit: number, windowMs: number) => bucket(db, key, limit, windowMs, Date.now(), core.newId()),
    peek: (key: string, limit: number, windowMs: number) => peekBucket(db, key, limit, windowMs, Date.now()),
    nonces: { spend: (d: { fleet: string; host: string; nonce: string; now: number }) => spendRequestNonce(db, d, core.CHAIN_NONCE_KEEP_MS) },
    chain: { page: (fleet: string, after: number, max: number) => chainPage(db, fleet, after, max) },
  };
  const r = await core.handleChainRead({
    method: req.method,
    target: url.pathname + url.search,
    scheme: url.protocol === "https:" ? "https" : url.protocol.replace(/:$/, ""),
    source: sourceOf(req.headers.get("cf-connecting-ip")),
    header: req.headers.get("sagebrush-sig"),
    body,
  }, ctx);
  return new Response(r.body.length ? r.body : null, { status: r.status, headers: r.headers });
}

/**
 * GET /api/fleet/v1/host/grant: the core's handler over FLEET_DB (the grant-read note r0.4), with a body cap of 0. Its
 * nonces are the chain read's own store: one domain per fleet and host, so a nonce spent on either read is a replay on
 * the other.
 */
async function grantReadRoute(req: Request, url: URL, env: FleetEnv): Promise<Response> {
  const db = env.FLEET_DB;
  if (!db || !env.FLEET_AUD) return bare(503);
  const core = fleetCore();
  const body = await readBody(req, 0, core.GRANT_READ_MS);
  if (body === null) return bare(408);
  const ctx = {
    aud: env.FLEET_AUD,
    // (the Worker's own clock, read by the handler once)
    get now() { return Date.now(); },
    host: async (h: string) => {
      const r = await hostRow(db, h);
      return r && { fleet: r.fleet, sign_key: core.unb64(r.sign_key, 32), revoked: r.revoked === 1 };
    },
    currentGen: (fleet: string, host: string) => hostGen(db, fleet, host),
    bucket: (key: string, limit: number, windowMs: number) => bucket(db, key, limit, windowMs, Date.now(), core.newId()),
    peek: (key: string, limit: number, windowMs: number) => peekBucket(db, key, limit, windowMs, Date.now()),
    nonces: { spend: (d: { fleet: string; host: string; nonce: string; now: number }) => spendRequestNonce(db, d, core.CHAIN_NONCE_KEEP_MS) },
    grant: { read: (fleet: string, host: string, gen: number | null) => grantRead(db, fleet, host, gen) },
  };
  const r = await core.handleGrantRead({
    method: req.method,
    target: url.pathname + url.search,
    scheme: url.protocol === "https:" ? "https" : url.protocol.replace(/:$/, ""),
    source: sourceOf(req.headers.get("cf-connecting-ip")),
    header: req.headers.get("sagebrush-sig"),
    body,
  }, ctx);
  return new Response(r.body.length ? r.body : null, { status: r.status, headers: r.headers });
}


const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * POST /api/fleet/v1/host/revoke: a host revokes its own pairing (core host-revoke-service.mjs) over FLEET_DB. The
 * body is read with a cap of REVOKE_BODY_MAX. Its nonces are the chain read's own store, as the other host routes'.
 * The write is store.ts revokeHostSelf: one batch, conditioned on the key that authenticated (a host id's keys never
 * change), with the receipt of migration 0018.
 */
async function hostRevokeRoute(req: Request, url: URL, env: FleetEnv): Promise<Response> {
  const db = env.FLEET_DB;
  if (!db || !env.FLEET_AUD) return bare(503);
  const core = fleetCore();
  const body = await readBody(req, core.REVOKE_BODY_MAX, REVOKE_MS);
  if (body === null) return bare(408);
  const ctx = {
    aud: env.FLEET_AUD,
    get now() { return Date.now(); },
    host: async (h: string) => {
      const r = await hostRow(db, h);
      return r && { fleet: r.fleet, sign_key: core.unb64(r.sign_key, 32), revoked: r.revoked === 1 };
    },
    currentGen: (fleet: string, host: string) => hostGen(db, fleet, host),
    bucket: (key: string, limit: number, windowMs: number) => bucket(db, key, limit, windowMs, Date.now(), core.newId()),
    peek: (key: string, limit: number, windowMs: number) => peekBucket(db, key, limit, windowMs, Date.now()),
    nonces: { spend: (d: { fleet: string; host: string; nonce: string; now: number }) => spendRequestNonce(db, d, core.CHAIN_NONCE_KEEP_MS) },
    // (the key's own bytes, copied from whatever the handler passes, then compared as the row's base64url text)
    revokeHost: (d: { fleet: string; host: string; sign_key: Uint8Array; gen: number }) =>
      revokeHostSelf(db, { fleet: d.fleet, host: d.host, sign_key: core.b64(Uint8Array.from(d.sign_key)), gen: d.gen, at_ms: Date.now() }),
  };
  const q = {
    method: req.method,
    // (the request's own target, exactly: rebuilt from pathname + search, a bare "?" would vanish and pass the core's exact check)
    target: req.url.slice(url.origin.length),
    scheme: url.protocol === "https:" ? "https" : url.protocol.replace(/:$/, ""),
    source: sourceOf(req.headers.get("cf-connecting-ip")),
    header: req.headers.get("sagebrush-sig"),
    body,
  };
  const r = await core.handleHostRevoke(q, ctx);
  return new Response(r.body.length ? r.body : null, { status: r.status, headers: r.headers });
}

/**
 * PUT /api/fleet/v1/host/candidates and GET ?host=<id>: the core's handlers over FLEET_DB. A PUT's body is read with a
 * cap of the list's bound (HOST_CANDIDATES_MAX) and a GET's with 0. Its nonces are the chain read's own store, as the
 * grant read's are. The list is stored as its exact text (the core verified it, so it is canonical UTF-8).
 */
async function candidatesRoute(req: Request, url: URL, env: FleetEnv): Promise<Response> {
  const db = env.FLEET_DB;
  if (!db || !env.FLEET_AUD) return bare(503);
  const core = fleetCore();
  const aud = env.FLEET_AUD;
  const put = req.method === "PUT";
  const body = await readBody(req, put ? core.HOST_CANDIDATES_MAX : 0, core.CANDIDATES_MS);
  if (body === null) return bare(408);
  const ctx = {
    aud,
    // (the Worker's own clock, read by the handler once)
    get now() { return Date.now(); },
    host: async (h: string) => {
      const r = await hostRow(db, h);
      return r && { fleet: r.fleet, sign_key: core.unb64(r.sign_key, 32), revoked: r.revoked === 1 };
    },
    currentGen: (fleet: string, host: string) => hostGen(db, fleet, host),
    bucket: (key: string, limit: number, windowMs: number) => bucket(db, key, limit, windowMs, Date.now(), core.newId()),
    peek: (key: string, limit: number, windowMs: number) => peekBucket(db, key, limit, windowMs, Date.now()),
    nonces: { spend: (d: { fleet: string; host: string; nonce: string; now: number }) => spendRequestNonce(db, d, core.CHAIN_NONCE_KEEP_MS) },
    hostCert: async (fleet: string, host: string) => { const b = await hostCertBytes(db, fleet, host); return b === null ? null : core.enc(b); },
    chain: async (fleet: string) => {
      const entries = await chainEntries(db, fleet);
      if (entries.length === 0) return null;
      return core.replayChain(entries.map((e) => core.enc(e)), { aud, fleet });
    },
    candidates: {
      get: async (fleet: string, host: string) => {
        const r = await candidatesRow(db, fleet, host);
        return r && { cert: r.cert, rev: r.rev, bytes: core.enc(r.bytes), not_after_ms: r.not_after_ms };
      },
      put: (d: { fleet: string; host: string; cert: string; rev: number; bytes: Uint8Array; not_after_ms: number }) =>
        putCandidates(db, { fleet: d.fleet, host: d.host, cert: d.cert, rev: d.rev, bytes: utf8.decode(d.bytes), not_after_ms: d.not_after_ms }),
    },
  };
  const q = {
    method: req.method,
    target: url.pathname + url.search,
    scheme: url.protocol === "https:" ? "https" : url.protocol.replace(/:$/, ""),
    source: sourceOf(req.headers.get("cf-connecting-ip")),
    header: req.headers.get("sagebrush-sig"),
    body,
  };
  const r = put ? await core.handleCandidatesPut(q, ctx) : await core.handleCandidatesGet(q, ctx);
  return new Response(r.body.length ? r.body : null, { status: r.status, headers: r.headers });
}
