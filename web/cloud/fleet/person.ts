// The fleet Worker's routes for the person's own fleet page (the reads scope r4, `386ecf0f…`): reads of the fleet the
// signed-in account owns, and the one write that makes it theirs, the chain append.
//
//   GET  /api/fleet/v1/fleet                         { fleet, aud }, or 404 no_fleet
//   GET  /api/fleet/v1/chain[?after=<seq>]           the host route's page, from the core's one encoder
//   POST /api/fleet/v1/chain                         append one device-chain entry; a genesis binds the fleet
//   GET  /api/fleet/v1/hosts                         { hosts: [{ host, cert, revocation, grant_gen, ack, revoked, self_revocation, expired_ms }] }
//   GET  /api/fleet/v1/hosts/<id>/grants[?before=<gen> | ?after=<gen>]   { grants, head }: the accepted lineage
//   POST /api/fleet/v1/hosts/<id>/grants             one sb.host-grant.v1 for the account's own host, signed by one of its
//                                                    devices under this session's fresh sign-in: { gen, reapply }. For now
//                                                    only host_engine (no agents, tags or subscriptions: postGrant)
//   GET  /api/fleet/v1/hosts/<id>/candidates         { list }: the host's newest signed candidate list (sb.host-candidates.v1)
//                                                    as stored, or 404 not_found (none, run out, or not this fleet's host)
//   GET  /api/fleet/v1/session                       { account, reauth_ms, now_ms, fresh_ms }: the session's last
//                                                    re-authentication (null for none), the clock, and how long it counts
//
// The fleet is always the session account's (fleet_accounts); no route takes a fleet id, and a host or fleet that isn't
// the account's is not_found, never told apart from one that doesn't exist. The session is resolved by the mounting
// Worker's own code (the site's session read of SHARE_DB's primary), passed in as `session`: this file never sees a
// cookie or a token. Every answer is read by ONE SQL statement. Nothing is cached (no-store).
//
// The write gate (signer-session-gate-d1.md §3): the chain append is the signer origin's alone. It runs only under the
// deps shareSession makes for the site's SignerGate (a 'signer' session; PersonDeps.signedWrites); on the public path it is 403 signer_required
// before the session, the rate or the body is read. Reads stay on both origins.
import { FRESH_MAX_MS } from "../auth/fresh-grant.ts";
import { appendChainEntry, applyGrant, AUTH_MAX_AGE_MS, AUTH_SKEW_MS, type WriterCore } from "./writers.ts";
import { bucket, candidatesRow, chainEntries, chainPage, hostCertBytes, type D1 } from "./store.ts";
import { sessionResult, type Ctx, type ShareEnv } from "../share/server.ts";
import { isSignerContext, signerOf, type SignerContext } from "../share/signer.ts";

/** `reauthMs`: when this session's person last re-authenticated (sessions.reauth_ms, D1 ms), or null for never. */
/**
 * The request's session. `identity`, when given, reads the sign-in this session was made from: the issuer and subject of
 * its identity row (share migration 0012), the person's WorkOS user id under this environment's issuer, or null (a
 * session with no identity, or an identity no longer the account's). Read only when asked (pairing.ts's attested approve).
 */
export type PersonSession = { kind: "ok"; account: string; reauthMs: number | null; freshUntil?: number | null; identity?: () => Promise<{ issuer: string; subject: string } | null> } | { kind: "none" } | { kind: "unavailable" };
/**
 * What the mounting Worker supplies: the request's account session, read now from the primary (never a cache), and
 * `signedWrites`, true only for the deps shareSession makes under SignerGate's context (its session() then reads only a
 * 'signer' session): the signed writes (the chain append, pairing.ts's approve) run only then.
 */
export interface PersonDeps { session(req: Request): Promise<PersonSession>; readonly signedWrites?: boolean }

/**
 * The site's own session (the reads scope r4 §2): share/server.ts's `sessionResult`, the cookie and then a read of the
 * SHARE_DB primary, exactly as sharing, sync and remote authenticate. Without the SHARE_DB binding the session can't be
 * checked: "unavailable" (503), never "none". A read that throws is handlePerson's 503. With `signer` (SignerGate's
 * context, which only SignerGate makes), the signer session (the __Host-sb_signer cookie, a 'signer' row) and nothing
 * else, and the signed writes are open (PersonDeps.signedWrites); every check of the public path still applies.
 */
export function shareSession(env: ShareEnv, ctx?: Ctx, given?: SignerContext): PersonDeps {
  // (a signer context only if SignerGate minted it: anything else, however it looks, is the public path)
  const signer = signerOf(given);
  return {
    signedWrites: isSignerContext(signer),
    async session(req) {
      if (!env.SHARE_DB) return { kind: "unavailable" };
      const r = await sessionResult(req, env, ctx, signer);
      if (r.kind !== "ok") return r.kind === "unavailable" ? { kind: "unavailable" } : { kind: "none" };
      const db = env.SHARE_DB, hash = r.session, account = r.id;
      // (this session's own sign-in: its row's identity, still the account's; never another identity of the account)
      const identity = () => db.prepare("SELECT i.issuer AS issuer, i.subject AS subject FROM sessions s JOIN identities i ON i.identity_id = s.identity_id" +
        " WHERE s.token_hash = ?1 AND s.account_id = ?2 AND i.account_id = ?2").bind(hash, account).first<{ issuer: string; subject: string }>();
      return { kind: "ok", account, reauthMs: r.reauthMs, freshUntil: r.freshUntil, identity };
    },
  };
}
interface PersonEnv { FLEET_DB?: D1; FLEET_AUD?: string }
/** The parts of the fleet core these routes use; server.ts passes the installer's getter (only it names the core). */
export interface PersonCore extends WriterCore {
  SIGNED_MAX: number;
  /** A device-chain entry's most bytes, its type's maximum (core #215); undefined from an older mirrored core. */
  CHAIN_ENTRY_MAX?: number;
  CHAIN_ROUTE: string;
  CHAIN_PAGE_ENTRIES: number;
  CHAIN_PAGE_BYTES: number;
  parseCanonical(bytes: Uint8Array, max?: number): { body?: { fleet?: unknown } } | null;
  parseChainTarget(target: string): number;
  chainPageBody(page: { head: number; entries: { seq: number; bytes: string }[] }, after: number): Uint8Array;
  isId(s: unknown): boolean;
  newId(): string;
}

/** §3.1: the /hosts answer's encoded bytes; one more is a store fault (500), never served. */
export const FLEET_HOSTS_BYTES = 1_048_576;
/** §3.2: a lineage page's grants. Its bytes are the chain page's cap. */
export const GRANTS_PAGE = 16;
/**
 * A lineage page's response bytes: its own bound, not the chain page's. One grant at the store's bound (1,000,000 bytes,
 * migration 0010's CHECK) always fits, embedded as a JSON string at canonical text's worst escape (2 bytes a byte),
 * with its quotes and `{"grants":[...],"head":<16 digits>}`. The read is cut by raw bytes in SQL before this (a grant's
 * stored bytes are never more than its bytes on the wire), so it loads at most this plus one grant.
 */
export const LINEAGE_PAGE_BYTES = 2 * 1_000_000 + 2 + 64;
/** §3.4: reads and appends per account. */
export const PERSON_RATE = Object.freeze({ limit: 120, windowMs: 60_000 });
const APPEND_READ_MS = 10_000;

const FLEET = "/api/fleet/v1/fleet", CHAIN = "/api/fleet/v1/chain", HOSTS = "/api/fleet/v1/hosts", SESSION = "/api/fleet/v1/session";
const GRANTS = /^\/api\/fleet\/v1\/hosts\/([^/]+)\/grants$/;
const CANDIDATES = /^\/api\/fleet\/v1\/hosts\/([^/]+)\/candidates$/;
const ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/;
const COUNT = /^(0|[1-9][0-9]{0,15})$/;
const STATUS: Readonly<Record<string, number>> = Object.freeze({
  bad_form: 400, bad_audience: 401, bad_signature: 401, unauthenticated: 401, stale_auth: 401, not_granted: 403, signer_required: 403, device_unknown: 403,
  device_removed: 403, device_tier: 403, recovery_key_mismatch: 403, not_found: 404, no_fleet: 404, chain_fork: 409, session_changed: 409, limit: 413, rate: 429,
  stale_generation: 409, host_revoked: 409, grant_expired: 400,
});
/** A posted grant's most bytes. Today's grants name no agents (postGrant), so a few kilobytes; this leaves room. */
export const GRANT_POST_MAX = 65_536;
const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: HEADERS });
const refusal = (code: string, extra: Record<string, unknown> = {}) => json(STATUS[code] ?? 500, { error: code, ...extra });
const bare = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
// (a 503 for missing configuration names what is missing, by name only, never a value, so a DEV gap is obvious from
//  one request: header fleet-unconfigured)
const unconfigured = (env: Record<string, unknown>, names: readonly string[]): Response | null => {
  const missing = names.filter((n) => !env[n]);
  return missing.length ? new Response(null, { status: 503, headers: { "cache-control": "no-store", "fleet-unconfigured": missing.join(",") } }) : null;
};
const utf8 = (s: string) => new TextEncoder().encode(s).length;

/** The person's fleet routes, or null for any other path. */
export async function handlePerson(req: Request, url: URL, env: PersonEnv, getCore: () => PersonCore, deps?: PersonDeps): Promise<Response | null> {
  const path = url.pathname;
  const grants = GRANTS.exec(path);
  const cands = CANDIDATES.exec(path);
  if (path !== FLEET && path !== CHAIN && path !== HOSTS && path !== SESSION && !grants && !cands) return null;
  const grantPost = grants !== null && req.method === "POST";
  const write = (path === CHAIN && req.method === "POST") || grantPost;
  if (req.method !== "GET" && !write) return bare(405);
  // (the write gate, d1 §3: not under the signer's deps, the append and a grant are refused here, before the session, the
  //  rate or the body is read, so nothing is read or written)
  if (write && deps?.signedWrites !== true) return refusal("signer_required");
  const db = env.FLEET_DB;
  const gap = unconfigured(env as unknown as Record<string, unknown>, ["FLEET_DB", "FLEET_AUD"]);
  if (gap) return gap;
  if (!deps || !db || !env.FLEET_AUD) return bare(503);
  // the session, then the account's rate, before any fleet data is read
  let s: PersonSession;
  try { s = await deps.session(req); } catch { return bare(503); }
  if (s.kind === "unavailable") return bare(503);
  if (s.kind !== "ok") return refusal("unauthenticated");
  if (!ACCOUNT.test(s.account)) return bare(500);
  const core = getCore();
  if (!(await bucket(db, `fleet-read:${s.account}`, PERSON_RATE.limit, PERSON_RATE.windowMs, Date.now(), core.newId())))
    return refusal("rate", { retry_after_s: Math.ceil(PERSON_RATE.windowMs / 1000) });
  if (write && !grantPost) return append(req, core, db, env.FLEET_AUD, s.account, s.reauthMs, s.freshUntil ?? null);
  // (the page's re-authentication state: Approve and every signed write need a re-authentication within fresh_ms)
  if (path === SESSION) {
    const r = s.reauthMs;
    if (r !== null && !(Number.isSafeInteger(r) && r >= 0)) return bare(500);
    const f = s.freshUntil ?? null;
    if (f !== null && !(Number.isSafeInteger(f) && f >= 0)) return bare(500);
    // (fresh_ms: this session's own window, its grant (sessions.fresh_until) from its re-authentication. A
    //  re-authentication without a grant (from before fresh auth, or ended by End now) is 0, so the page asks for a
    //  sign-in rather than signing a write the service refuses; no re-authentication at all, the default)
    return json(200, { account: s.account, reauth_ms: r, now_ms: Date.now(), fresh_ms: r === null ? AUTH_MAX_AGE_MS : f !== null ? f - r : 0, fresh_until: f });
  }
  const fleet = (await db.prepare("SELECT fleet FROM fleet_accounts WHERE account = ?1").bind(s.account).first<{ fleet: string }>())?.fleet ?? null;
  if (path === FLEET) return fleet ? json(200, { fleet, aud: env.FLEET_AUD }) : refusal("no_fleet");
  if (!fleet) return refusal("no_fleet");
  if (grantPost) return postGrant(req, core, db, env.FLEET_AUD, fleet, decodeURIComponentSafe(grants![1]), s.account, s.reauthMs, s.freshUntil ?? null);
  try {
    if (path === CHAIN) return await chain(core, db, fleet, url);
    if (path === HOSTS) return await hosts(db, fleet);
    if (cands) return await candidates(core, db, env.FLEET_AUD, fleet, decodeURIComponentSafe(cands[1]), url);
    return await lineage(core, db, fleet, decodeURIComponentSafe(grants![1]), url);
  } catch (e) {
    const code = (e as { code?: unknown })?.code;
    return typeof code === "string" && Object.hasOwn(STATUS, code) ? refusal(code) : bare(500);
  }
}

const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return ""; } };

/** GET /chain: the host route's target grammar and page, under the account's fleet. */
async function chain(core: PersonCore, db: D1, fleet: string, url: URL): Promise<Response> {
  const after = core.parseChainTarget(core.CHAIN_ROUTE + url.search);
  const page = await chainPage(db, fleet, after, core.CHAIN_PAGE_ENTRIES);
  let body: Uint8Array;
  try { body = core.chainPageBody(page, after); } catch { return bare(500); }
  return new Response(new Uint8Array(body), { status: 200, headers: HEADERS });
}

/** POST /chain: one entry, appended under this account (a genesis binds the fleet to it, §1). */
async function append(req: Request, core: PersonCore, db: D1, aud: string, account: string, reauthMs: number | null, freshUntil: number | null): Promise<Response> {
  // (the page names the session it signed for: the account and the reauth_ms it read from GET /session. Either missing,
  //  or not this request's own session, is session_changed before the body is read: another sign-in replaced the one
  //  the page signed under, in this browser or by another tab)
  if (reauthMs === null) return refusal("stale_auth");
  if (req.headers.get("x-fleet-expect-account") !== account || req.headers.get("x-fleet-expect-reauth-ms") !== String(reauthMs)) return refusal("session_changed");
  // (the body is one device-chain entry, so it is capped at that type's maximum, not SIGNED_MAX: a key-heavy 1 MB body
  //  costs about 200 ms to parse, and no valid entry needs more than CHAIN_ENTRY_MAX)
  const max = core.CHAIN_ENTRY_MAX ?? core.SIGNED_MAX;
  const body = await readBody(req, max, APPEND_READ_MS);
  if (body === null) return bare(408);
  if (body.length > max) return refusal("limit");
  try {
    const entry = core.parseCanonical(body)?.body as { fleet?: unknown; auth_time_ms?: unknown } | undefined;
    const fleet = entry?.fleet, authTime = entry?.auth_time_ms;
    if (typeof fleet !== "string" || !core.isId(fleet) || !Number.isSafeInteger(authTime)) return refusal("bad_form");
    const now = Date.now();
    // (the session's own grant, checked here, unconditionally, right before the write: the core's fixed-age check of
    //  the signed value is then off for this one path, sessionChecked)
    if (!reauthCovers(reauthMs, freshUntil, authTime as number, now)) return refusal("stale_auth");
    const r = await appendChainEntry(db, core, { fleet, aud, bytes: body, now, account, sessionChecked: true });
    return "ok" in r ? json(200, { seq: r.seq }) : refusal(r.refused);
  } catch (e) {
    const code = (e as { code?: unknown })?.code;
    return typeof code === "string" && Object.hasOwn(STATUS, code) ? refusal(code) : bare(503);
  }
}

/**
 * POST /hosts/<id>/grants: one sb.host-grant.v1 for host <id> of the account's own fleet (the Dec 11 path: a host paired
 * from the keys page gets its grant from there; nothing else issued one). The same gates as the append: the signer
 * origin only (handlePerson), the session the page signed under (x-fleet-expect-*), and the grant's auth_time_ms exactly
 * this session's fresh re-authentication (reauthCovers). Then, before any verification:
 *   - the grant is for this fleet and exactly this host (else not_found, as for a host that isn't the account's);
 *   - for now it may only turn the host engine on: host_engine true, and no agents, tags or subscriptions (not_granted
 *     otherwise). Agents keep coming only through the app's grants with their transfers.
 * applyGrant then verifies it in full under the current chain, the host's current certificate and grant (signer a live
 * device of the fleet, cert hash, gen strictly higher or the same bytes again, lifetime, auth time) and stores it, ONE
 * batch; the host reads it with GET /host/grant.
 */
async function postGrant(req: Request, core: PersonCore, db: D1, aud: string, fleet: string, host: string, account: string, reauthMs: number | null, freshUntil: number | null): Promise<Response> {
  if (reauthMs === null) return refusal("stale_auth");
  if (req.headers.get("x-fleet-expect-account") !== account || req.headers.get("x-fleet-expect-reauth-ms") !== String(reauthMs)) return refusal("session_changed");
  if (!core.isId(host)) return refusal("not_found");
  const body = await readBody(req, GRANT_POST_MAX, APPEND_READ_MS);
  if (body === null) return bare(408);
  if (body.length > GRANT_POST_MAX) return refusal("limit");
  try {
    const env = core.parseCanonical(body) as { type?: unknown; body?: Record<string, unknown> } | null;
    const g = env?.body;
    if (env?.type !== "sb.host-grant.v1" || !g || typeof g !== "object") return refusal("bad_form");
    if (g.fleet !== fleet || g.host !== host) return refusal("not_found");
    if (g.host_engine !== true || !Array.isArray(g.agents) || g.agents.length !== 0 || !Array.isArray(g.tags) || g.tags.length !== 0
      || !Array.isArray(g.subscriptions) || g.subscriptions.length !== 0) return refusal("not_granted");
    if (!Number.isSafeInteger(g.auth_time_ms)) return refusal("bad_form");
    const now = Date.now();
    if (!reauthCovers(reauthMs, freshUntil, g.auth_time_ms as number, now)) return refusal("stale_auth");
    // (an engine-only grant never replaces one that lists agents: it would retire them, and they come only through the
    //  app's grants with their transfers. Such a host keeps its grant; the engine is turned on by the app's next one)
    const cur = await db.prepare("SELECT bytes FROM fleet_grants WHERE fleet = ?1 AND host = ?2 ORDER BY gen DESC LIMIT 1").bind(fleet, host).first<{ bytes: string }>();
    if (cur) {
      const agents = (core.parseCanonical(new TextEncoder().encode(cur.bytes)) as { body?: { agents?: unknown } } | null)?.body?.agents;
      if (!Array.isArray(agents) || agents.length !== 0) return refusal("not_granted", { reason: "the host's grant lists agents" });
    }
    const r = await applyGrant(db, core, { fleet, aud, grant: body, transfers: [], now, serviceKeys: [], sessionChecked: true });
    if ("refused" in r) return refusal(r.refused === "unknown_host" ? "not_found" : r.refused);
    return json(200, { gen: r.gen, reapply: r.reapply });
  } catch (e) {
    const code = (e as { code?: unknown })?.code;
    return typeof code === "string" && Object.hasOwn(STATUS, code) ? refusal(code) : bare(503);
  }
}

/**
 * The entry's signed sign-in time IS this session's own re-authentication (re-auth d2 §4; fresh-auth r1.2 §2): the
 * session has one (sessions.reauth_ms) and a grant from it (sessions.fresh_until, set by the server at the callback from
 * the sign-in's own method, never from a request), the grant hasn't ended and is at most FRESH_MAX_MS long, the sign-in
 * isn't more than AUTH_SKEW_MS ahead, and the entry's auth_time_ms is exactly it (the app signs the reauth_ms it reads from
 * GET /session). Exact equality binds an entry to this one sign-in: one made for another sign-in, even of the same
 * account, can't be posted under this one. This replaces the core's fixed-age check of the signed value on the service's
 * own paths (sessionChecked), and is stronger: it is this session's.
 */
export function reauthCovers(reauthMs: number | null, freshUntil: number | null, authTimeMs: number, now: number): boolean {
  if (reauthMs === null || !Number.isSafeInteger(reauthMs) || freshUntil === null || !Number.isSafeInteger(freshUntil)) return false;
  if (freshUntil > reauthMs + FRESH_MAX_MS || !(now <= freshUntil && reauthMs <= now + AUTH_SKEW_MS)) return false;
  return authTimeMs === reauthMs;
}

/**
 * GET /hosts: every host of the fleet, its certificate and own first revocation as exact text, its current gen. Also the
 * service's own view, unsigned: `revoked` (the pairing is revoked, by whatever path: the person's signed revocation,
 * the host's own stop) and `self_revocation`, the receipt of the host's own stop (migration 0018: { gen, at_ms }) or null,
 * and `expired_ms`, when the gpu-course liveness expiry revoked it (migration 0019), or null.
 */
async function hosts(db: D1, fleet: string): Promise<Response> {
  const rows = (await db.prepare("SELECT h.host AS host, c.bytes AS cert, h.revoked AS revoked," +
    " (SELECT r.bytes FROM fleet_revocations r WHERE r.fleet = h.fleet AND r.kind = 'host' AND r.id = h.host) AS revocation," +
    " (SELECT MAX(g.gen) FROM fleet_grants g WHERE g.fleet = h.fleet AND g.host = h.host) AS grant_gen," +
    " s.gen AS self_gen, s.at_ms AS self_at_ms, l.expired_ms AS expired_ms" +
    " FROM fleet_hosts h LEFT JOIN fleet_host_certs c ON c.fleet = h.fleet AND c.host = h.host" +
    " LEFT JOIN fleet_host_self_revocations s ON s.fleet = h.fleet AND s.host = h.host" +
    " LEFT JOIN fleet_host_liveness l ON l.fleet = h.fleet AND l.host = h.host WHERE h.fleet = ?1 ORDER BY h.host")
    .bind(fleet).all<{ host: string; cert: string | null; revoked: number; revocation: string | null; grant_gen: number | null; self_gen: number | null; self_at_ms: number | null; expired_ms: number | null }>()).results;
  const out = JSON.stringify({ hosts: rows.map((r) => ({ host: r.host, cert: r.cert, revocation: r.revocation, grant_gen: r.grant_gen, ack: null,
    revoked: r.revoked === 1, self_revocation: r.self_gen === null ? null : { gen: r.self_gen, at_ms: r.self_at_ms }, expired_ms: r.expired_ms ?? null })) });
  // (measured on the built body, before anything is sent: over the cap is a store fault)
  if (utf8(out) > FLEET_HOSTS_BYTES) return bare(500);
  return new Response(out, { status: 200, headers: HEADERS });
}

/**
 * GET /hosts/<id>/candidates: the host's newest list, exactly as stored, for the page to verify from its own chain. A
 * host of another fleet, a revoked host, one with no list, one whose list has run out, and one whose list isn't under its current
 * certificate as that verifies against the chain now (an earlier pairing's, or its issuing device removed) are all
 * not_found, as on the host route.
 */
async function candidates(core: PersonCore, db: D1, aud: string, fleet: string, host: string, url: URL): Promise<Response> {
  if (url.search !== "") return refusal("bad_form");
  if (!core.isId(host)) return refusal("not_found");
  const [r, certText, entries] = await Promise.all([candidatesRow(db, fleet, host), hostCertBytes(db, fleet, host), chainEntries(db, fleet)]);
  if (!r || !(Date.now() < r.not_after_ms) || certText === null || entries.length === 0) return refusal("not_found");
  let hash: string;
  try {
    const chain = await core.replayChain(entries.map((e) => core.enc(e)), { aud, fleet });
    hash = (await core.verifyHostCert(core.enc(certText), { aud, fleet, chain })).hash;
  } catch { return refusal("not_found"); }
  if (r.cert !== hash) return refusal("not_found");
  return json(200, { list: r.bytes });
}

/**
 * GET /hosts/<id>/grants: the host's accepted grants, ascending. No cursor: the newest page, ending at head inclusive;
 * ?before=<gen>: the highest grants below it; ?after=<gen>: the lowest above it (after=0 from the oldest). No cursor
 * arithmetic happens here, so none can overflow.
 */
async function lineage(core: PersonCore, db: D1, fleet: string, host: string, url: URL): Promise<Response> {
  if (!core.isId(host)) return refusal("not_found");
  const q = url.search;
  let dir: "newest" | "before" | "after" = "newest", at = 0;
  if (q !== "") {
    const m = /^\?(before|after)=([^&]*)$/.exec(q);
    if (!m || !COUNT.test(m[2]) || !Number.isSafeInteger(Number(m[2]))) return refusal("bad_form");
    dir = m[1] as "before" | "after";
    at = Number(m[2]);
    if (dir === "before" && at < 1) return refusal("bad_form");
  }
  const order = dir === "after" ? "ASC" : "DESC";
  const cond = dir === "before" ? "AND gen < ?3" : dir === "after" ? "AND gen > ?3" : "AND ?3 = ?3";
  // (the window is cut by raw bytes inside D1, over migration 0010's bytes_len, in the page's own order: a grant is read
  //  only while the grants before it hold under LINEAGE_PAGE_BYTES, and the first always)
  const rows = (await db.prepare("SELECT x.paired AS paired, x.head AS head, g.gen AS gen, g.bytes AS bytes" +
    " FROM (SELECT EXISTS (SELECT 1 FROM fleet_hosts WHERE host = ?2 AND fleet = ?1) AS paired," +
    " COALESCE((SELECT MAX(gen) FROM fleet_grants WHERE fleet = ?1 AND host = ?2), 0) AS head) x" +
    " LEFT JOIN (SELECT c.gen AS gen, c.bytes AS bytes FROM fleet_grants c JOIN" +
    ` (SELECT gen, SUM(bytes_len) OVER (ORDER BY gen ${order} ROWS UNBOUNDED PRECEDING) - bytes_len AS before FROM` +
    ` (SELECT gen, bytes_len FROM fleet_grants WHERE fleet = ?1 AND host = ?2 ${cond} ORDER BY gen ${order} LIMIT ?4)) w` +
    ` ON c.fleet = ?1 AND c.host = ?2 AND c.gen = w.gen WHERE w.before < ?5) g ON 1 ORDER BY g.gen ${order}`)
    .bind(fleet, host, at, GRANTS_PAGE, LINEAGE_PAGE_BYTES).all<{ paired: number; head: number; gen: number | null; bytes: string | null }>()).results;
  if (rows.length === 0) return bare(500);
  if (rows[0].paired !== 1) return refusal("not_found");
  const head = rows[0].head;
  // (nearest the cursor first: a page stops before LINEAGE_PAGE_BYTES of encoded response, keeping at least one grant)
  const picked: { gen: number; bytes: string }[] = [];
  let size = utf8(JSON.stringify({ grants: [], head }));
  for (const r of rows) {
    if (r.gen === null || r.bytes === null) continue;
    const add = utf8(JSON.stringify(r.bytes)) + (picked.length ? 1 : 0);
    if (size + add > LINEAGE_PAGE_BYTES) { if (!picked.length) return bare(500); break; }
    picked.push({ gen: r.gen, bytes: r.bytes });
    size += add;
  }
  picked.sort((a, b) => a.gen - b.gen);
  const out = JSON.stringify({ grants: picked.map((p) => p.bytes), head });
  if (utf8(out) !== size || size > LINEAGE_PAGE_BYTES) return bare(500);
  return new Response(out, { status: 200, headers: HEADERS });
}

/** The body, at most `max` + 1 bytes and within `ms`: null past the deadline. */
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
      if (n > max) { void reader.cancel(); return new Uint8Array(max + 1); }
      chunks.push(r.value);
    }
  } finally { clearTimeout(timer); }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
