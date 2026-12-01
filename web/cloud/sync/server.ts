// The sync service's routes on sagebrush.space (web/cloud/design/sync-server.md §2,
// §5).  Every request is authenticated here, by sharing's session
// (web/share/server.ts sessionOf), and then reaches exactly one object, the
// account's, which it names by the account it authenticated:
//
//   POST /api/sync/v1/enable             turn sync on for this account (allowlisted on dev)
//   GET  /api/sync/v1/account            the account socket (upgrade; Origin checked)
//   POST /api/sync/v1/blobs/check        {blobs: [{address, ct_sha256, size}]} -> {missing, conflicts?}
//   PUT  /api/sync/v1/blob/<address>     the bytes, with x-sb-ct-sha256: their SHA-256, which R2 checks
//   GET  /api/sync/v1/blob/<address>     303 to a signed URL on the user-content domain
//
// (a blob's `address` is 64 hex, a plaintext account's (the bytes' own hash), or under end-to-end encryption a keyed
// address carrying its scheme's version, "a1:" and 64 hex (design/e2e-encryption.md §3.3; protocol.ts isAddress).
// So the server never assumes it is the bytes' hash: it checks the declared
// ct_sha256, and holds one (ct_sha256, size) per address, the first; another at that address is a 409 conflict
// naming what is held.  The account object's tables still call the address column sha256)
//
// and, with chunked files on (SYNC_TIERED, DEV only; design/tiered-files.md §4.1):
//
//   POST /api/sync/v1/manifest                   {manifest} -> {state, position, chunks}
//   POST /api/sync/v1/manifest/<address>/verify   one step of the server's check -> {state, position}
//     (each call debits at least 64 MiB from the day's verification meter, so at most verify_bytes_per_day / 64 MiB
//     calls start a day, each with at most 8 R2 gets; the cross-day assumption and its production gate: design/tiered-files.md §6)
//   GET  /api/sync/v1/manifest/<address>         a verified file's manifest
//
// and, with agents on (SYNC_AGENT, DEV only; web/cloud/design/agent-endpoint.md, fs-sync step 1a):
//
//   GET  /api/sync/v1/grants                     the person's grants (session)
//   POST /api/sync/v1/grants                     {agent, scopes, days} -> {grant, token}, the token shown once
//   POST /api/sync/v1/grants/<id>/revoke|rotate  revoke, or a new token for the same grant
//   GET  /api/sync/v1/grants/log                 the access log, newest first (?grant=, ?before=)
//   POST /api/sync/v1/index/rebuild              the agents' index rebuilt from the first op (step 1a2)
//   POST /api/agent/v1/<verb>                    an agent's request, Authorization: Bearer sbg1… (no session, no
//                                                Origin); list and stat read the server's index (step 1a2),
//                                                the other verbs answer 404 not_built
//
// and, on the user-content Worker (web/cloud/files), /p/<key>: a signed read (§5.4).
//
// Without the sync bindings (a deployment that has none), every route is a 404:
// the bindings are the flag (§11).  Before authentication, a raw ingress limit per IP (SYNC_INGRESS_IP); requests
// refused before they authenticate count against a failure limit per IP (SYNC_PREAUTH); authenticated ones against
// their account's ingress (SYNC_ACCOUNT_INGRESS): Cloudflare's rate-limiting bindings (§2).

import { adminLength, bindPurge, onSessionsEnded, sessionOf, signedWith, SHARING_USED, nowSeconds, type Ctx, type ShareEnv } from "../share/server.ts";
import { parseRange } from "../../share/files.ts";
import { openBlobToken } from "./blob-token.ts";
import { accountHash, checkRelease, fields, hmacHex, isAddress, isNat, isSha, same, LIMITS, NO_RELEASE, URL_MS, SyncError, type Release, type Result } from "../../sync-protocol/protocol.ts";
import { FloorCache, admitted, floorWire, isStaleBuild, served } from "./floors.ts";
import { e2eOn, agentOn, allowed, gate, gateOn, testMode, tieredOn, type SyncEnv } from "../../sync/env.ts";
import { NOT_YET, noPlanSource } from "./interim-plan.ts";
import { AGENT, tokenOf } from "../../sync/agent-token.ts";
import { TIERED } from "./manifest.ts";
import { Sha256 } from "../../sync/sha256.ts";
import type { SyncAccount } from "./account.ts";

export interface RateLimit { limit(o: { key: string }): Promise<{ success: boolean }> }
/** How long before its reservation ends an upload is cut off (§5.4, CORR-5E2-2). */
const PUT_MARGIN_MS = 60_000;
declare class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(length: number);
}

export type Env = SyncEnv & ShareEnv & {
  /** a test seam: this account id's enable stops after its registration, as if its answer were held (CORR-A62-1) */
  SYNC_TEST_HOLD_ENABLE?: string;
  /** a test seam: registering this account id in D1 fails, as an outage would (CORR-00F-1) */
  SYNC_TEST_FAIL_ENROLL?: string;
  /** tests only: CoCalc's purge of this account id fails to reach its account object */
  SYNC_TEST_FAIL_PURGE?: string;
  /** a test seam: the sync reset's D1 "deleting" mark fails for this account id, after its purge started (N-2) */
  SYNC_TEST_FAIL_RESET_RECORD?: string;
  /** a test seam: the Worker's immediate delete after a failed finalize is off, so durability is shown without it */
  SYNC_TEST_NO_WORKER_DELETE?: string;
  /** a test seam: status's read of sharing's bytes fails for this account id, as a D1 outage would (status-limit plan r2) */
  SYNC_TEST_FAIL_SHARING_READ?: string; SYNC_PREAUTH?: RateLimit; SYNC_INGRESS_IP?: RateLimit; SYNC_ACCOUNT_INGRESS?: RateLimit; SYNC_AGENT_FAIL?: RateLimit; SYNC_FILES_LIMIT?: RateLimit; SYNC_ADMIN_LIMIT?: RateLimit; SYNC_SITE_ORIGIN?: string; LIMITS_KEY?: string };

/** An admin call's body: at most this many bytes (LIMIT-5E2-1). */
const ADMIN_BODY = 4096;
/**
 * Before any work on an admin call (LIMIT-5E2-1): the per-IP admin limit
 * (mandatory: without it, sync's admin routes are off), then, for a POST,
 * a declared Content-Length of at most ADMIN_BODY, judged by sharing's own
 * adminLength, so a purge gets the same 411 or 413 whether or not sync is on
 * (none, empty, not ASCII digits or 0: 411; over 4096: 413; core #211).  A
 * refusal here reads no body and calls no object and no database.
 */
async function adminGate(req: Request, env: Env): Promise<Response | null> {
  if (!env.SYNC_ADMIN_LIMIT || !env.SYNC_ACCOUNT) return err(404, "sync is not enabled here");
  if (!(await env.SYNC_ADMIN_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success) return err(429, "too many requests");
  if (req.method === "POST") {
    const bad = adminLength(req.headers.get("content-length"));
    if (bad === 411) return err(411, "a body with its Content-Length is required");
    if (bad === 413) return err(413, "too large");
  }
  return null;
}
/** A body read to at most `max` bytes, as text, or null if it is longer (whatever its headers say). */
async function readBounded(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) all.set(p, (at += p.length) - p.length);
  return new TextDecoder().decode(all);
}

// (typed and nosniff, as sharing's: security audit G-3a)
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}) => json({ error, ...extra }, status);

// ---- the force-reload floors at the Worker (plan force-reload r7.2 §2; cloud PR A census r3 §4-§7)
/** this isolate's cache of the floors (the blob PUT's check, /api/client-floor, the status's fields) */
const workerFloors = new FloorCache();
/** A blob PUT's `x-sync-release: <n>:<core sha>` (absent or malformed: no release, n 0), as core's reference server */
export function releaseHeader(h: string | null): Release {
  const m = /^([1-9][0-9]{0,9}):([0-9a-f]{40})$/.exec(h ?? "");
  if (!m) return NO_RELEASE;
  try {
    return checkRelease({ n: Number(m[1]), core: m[2] });
  } catch {
    return NO_RELEASE;
  }
}
/** The floors as clients read them: the stored R (r7.2's field), the effective min(R, served) admission uses, C, and
 * the served n; integers only (census r3 §5, Q-A5) */
async function floorsNow(env: Env): Promise<{ reload: number; reload_effective: number; compat: number; served: number }> {
  await workerFloors.ensureFresh(env.SHARE_DB);
  const e = workerFloors.now();
  if (!e) throw new Error("the floors went stale at once");
  const n = served().n;
  return { reload: e.r, reload_effective: Math.min(e.r, n), compat: e.c, served: n };
}
/** A floor failure as an HTTP answer: a known transient `busy`, retry_after at the top level, where an old client's
 * http() reads it (never `floor_refresh`, census r3 §3) */
const floorBusy = (e: unknown) => { const w = floorWire(e); return w ? err(503, "busy", { message: w.detail.message, retry_after: w.detail.retry_after, reason: w.detail.reason }) : null; };

/**
 * Status's storage line (the status-limit plan r2): `limit_bytes`, the plan's one sharing + sync budget, and
 * `used_bytes`, what it has in use, settled only: sharing's accounted bytes (SHARING_USED: its holdings, its
 * versions' manifests and its live reservations) plus sync's settled ones (`syncSettled`, from the account
 * object).  Both known, or both null: when no plan is known the sharing read isn't made, and when it fails the
 * limit is withheld with it, for this answer only (the stored plan is untouched), so a page never shows a known
 * limit beside an unknown use.  For display only: two reads, not one snapshot; what is enforced is the claim (§6.1).
 */
async function storageShown(env: Env, id: string, limit: number | null, syncSettled: number): Promise<{ fields: { limit_bytes: number | null; used_bytes: number | null }; read: "skipped" | "ok" | "failed" }> {
  if (limit === null) return { fields: { limit_bytes: null, used_bytes: null }, read: "skipped" };
  try {
    if (testMode(env) && (env.SYNC_TEST_FAIL_SHARING_READ ?? "").split(",").includes(id)) throw new Error("test: the sharing read fails");
    const row = await env.SHARE_DB!.prepare(`SELECT ${SHARING_USED} AS n`).bind(id, nowSeconds()).first<{ n: number }>();
    if (!row || !Number.isSafeInteger(row.n)) throw new Error("no row");
    return { fields: { limit_bytes: limit, used_bytes: row.n + syncSettled }, read: "ok" };
  } catch {
    return { fields: { limit_bytes: null, used_bytes: null }, read: "failed" };
  }
}
/**
 * A request from this site's own pages: Origin says so, or, for a GET
 * (which browsers send without Origin from the same origin), Sec-Fetch-Site.
 */
const sameSite = (req: Request) => {
  const o = req.headers.get("origin");
  if (o !== null) return o === new URL(req.url).origin;
  return req.method === "GET" && req.headers.get("sec-fetch-site") === "same-origin" && req.headers.get("upgrade") === null;
};
const answer = <T>(r: Result<T>, ok: (v: T) => Response) => ("error" in r ? err(STATUS[r.error.code] ?? 400, r.error.code, { message: r.error.message, ...r.error.detail }) : ok(r.ok));

const STATUS: Partial<Record<SyncError["code"], number>> = { conflict: 409, forbidden: 403, deleting: 409, readonly: 409, invalid: 400, limit: 413, rate: 429, busy: 503, missing: 404, storage_full: 507 };

/**
 * An agent's request, `POST /api/agent/v1/<verb>` with `Authorization: Bearer sbg1…` (web/cloud/design/agent-endpoint.md §3;
 * fs-sync step 1a, behind SYNC_AGENT on DEV).  Before any object: the IP's pre-authentication limit; a request with
 * an Origin header refused (a page can't use these routes, and no cookie is ever read here); then the token's exact
 * form and its tag (agent-token.ts), so a made-up or altered token gets 401 here and reaches no object.  Only then is
 * the body read, at most AGENT.bodyBytes, and the account object named by the token's hash.
 */
async function handleAgent(req: Request, env: Env): Promise<Response> {
  // (both IP limits are part of the switch: without either, agents are off)
  if (!agentOn(env) || !env.SYNC_ACCOUNT || !env.SYNC_PREAUTH || !env.SYNC_AGENT_FAIL) return err(404, "not found");
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.SYNC_PREAUTH.limit({ key: ip })).success) return err(429, "too many requests", { retry_after: 60_000 });
  // a failed authentication, here or in the account object, counts against the IP's own limit (§7: 10 a minute); past
  // it the answer is 429.  (The binding can't be read without counting, so only failures are counted: a request that
  // authenticates is never refused by it.)
  const failed = async () =>
    (await env.SYNC_AGENT_FAIL!.limit({ key: ip })).success ? err(401, "unauthorized") : err(429, "rate", { limit: "failed_auth_per_ip", retry_after: 60_000 });
  if (req.headers.get("origin") !== null) return err(403, "cross-site request");
  const v = new URL(req.url).pathname.match(/^\/api\/agent\/v1\/([a-z]{1,16})$/);
  if (!v) return err(404, "not found");
  if (req.method !== "POST") return err(405, "POST only");
  const t = await tokenOf(req.headers.get("authorization"), env.GRANT_TAG_KEY!);
  if (!t) return failed();
  if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
  const text = await readBounded(req, AGENT.bodyBytes);
  if (text === null) return err(413, "limit", { limit: "body_bytes", max: AGENT.bodyBytes });
  let params: unknown;
  try {
    params = JSON.parse(text);
  } catch {
    return err(400, "invalid", { message: "a JSON object" });
  }
  const r = await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + t.hash)).agentCall({ hash: t.hash, id: t.id, secret: t.secret, verb: v[1], params });
  return r.status === 401 ? failed() : json(r.body, r.status);
}

/** Whether an account has sync to revoke at (on, or being turned off, but not purged). */
async function syncOn(env: Env, hash: string): Promise<boolean> {
  return !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1 AND state <> 'purged'").bind(hash).first());
}

/**
 * Every session of an account revoked at sync, before sharing deletes them all (a sign-out everywhere, a disable): each
 * revocation lasts as long as its session could, its later end.  A session made while the revocations are awaited would
 * be deleted by sharing but never revoked here, so the account's sessions are read again after each round, until a read
 * finds none not yet revoked.  (No fixed number of rounds: a sign-in takes seconds, a round milliseconds; and a request
 * that ran out of time ends before sharing deletes anything.)  Throws if any can't be recorded: the caller then deletes
 * nothing (a revocation already recorded stays, failing toward more sign-out).  Returns the sessions it revoked.
 */
async function revokeRounds(env: Env, account: string, hash: string): Promise<Set<string>> {
  const stub = env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash));
  const done = new Set<string>();
  for (;;) {
    const { results } = await env.SHARE_DB!.prepare("SELECT token_hash, MAX(expires, COALESCE(abs_expires, 0)) AS ends FROM sessions WHERE account_id = ?1").bind(account).all<{ token_hash: string; ends: number }>();
    const todo = results.filter((s) => !done.has(s.token_hash));
    if (todo.length === 0) return done;
    // (a round's revocations together: the account object takes them one at a time anyway, and the request waits once
    // per round, not once per session)
    await Promise.all(todo.map((s) => stub.revoke({ session: s.token_hash, expires: s.ends * 1000 })));
    for (const s of todo) done.add(s.token_hash);
    await gate(env, "logout-everywhere-round");
  }
}

// Sharing's bulk ends of sessions (sign-out everywhere, disable), registered at import (core's onSessionsEnded):
// - `ending`, before sharing deletes anything: every session revoked here (revokeRounds). A failure throws; sharing then
//   refuses a sign-out everywhere with nothing deleted (503, sign out again), but always goes ahead with a disable. It
//   returns what it revoked, which sharing hands back to this same call's `ended`: nothing is kept between requests.
// - `ended`, after the delete, with exactly the sessions it deleted: each one `ending` didn't revoke (one signed in
//   between the last round's read and the delete, or every one if `ending` failed) is revoked here too. Best effort: all
//   awaited, together, before the answer; a failure is logged as a count only. Such a session is already gone from D1, so
//   it opens nothing new, its requests are refused, and its sockets and in-flight writes end at their next D1 recheck:
//   the bound is RECHECK_MS (protocol.ts), and a change that lengthens it must revisit this (test-socket-deadline asserts
//   the value).
onSessionsEnded({
  ending: async (shareEnv, account) => {
    const env = shareEnv as unknown as Env;
    if (!env.SYNC_ACCOUNT || !env.SHARE_DB) return undefined;
    const hash = await accountHash(account);
    if (!(await syncOn(env, hash))) return undefined;
    let done: Set<string>;
    try {
      done = await revokeRounds(env, account, hash);
    } catch (e) {
      console.log(JSON.stringify({ code: "sync_revoke_before_end_failed" }));
      throw e;
    }
    // (tests only: held after the last round, before sharing's delete, where a sign-in can still land)
    await gate(env, "logout-everywhere-final");
    return done;
  },
  ended: async (shareEnv, account, sessions, before) => {
    const env = shareEnv as unknown as Env;
    const done = before instanceof Set ? (before as Set<string>) : new Set<string>();
    const left = sessions.filter((s) => !done.has(s.session));
    if (left.length === 0 || !env.SYNC_ACCOUNT || !env.SHARE_DB) return;
    const hash = await accountHash(account);
    if (!(await syncOn(env, hash))) return;
    const stub = env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + hash));
    const r = await Promise.allSettled(left.map((s) => stub.revoke({ session: s.session, expires: s.ends * 1000 })));
    const failed = r.filter((x) => x.status === "rejected").length;
    if (failed > 0) console.log(JSON.stringify({ code: "sync_revoke_after_end_failed", count: failed }));
  },
});

/** The sync API's response to req, or null if req is not for it.  With `ctx`, an authenticated sync request counts
 * toward the account's last_active (admin-visibility-plan r1d §5; sign-out's revoke doesn't). */
export async function handleSync(req: Request, env: Env, ctx?: Ctx): Promise<Response | null> {
  const url = new URL(req.url);
  const p = url.pathname;
  // signing out ends the session's sync sockets too, before sharing deletes the session (§2)
  if (p === "/auth/logout" && req.method === "POST") {
    if (env.SYNC_ACCOUNT && env.SHARE_DB && req.headers.get("origin") === url.origin) {
      const who = await sessionOf(req, env);
      if (who && (await env.SHARE_DB.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1 AND state <> 'purged'").bind(await accountHash(who.id)).first())) {
        // the revoke is recorded before the session goes; if it can't be, the sign-out fails, and
        // the session stays, rather than signing out while a socket could still write (CORR-6D6-2)
        try {
          await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(who.id)))).revoke({ session: who.session, expires: who.expires * 1000 });
        } catch {
          return err(503, "busy", { message: "signing out didn't finish; try again" });
        }
      }
    }
    return null;
  }
  // ("Sign out everywhere" ends every session's sync sockets too: sharing answers it, through the onSessionsEnded hooks
  // registered above)
  // CoCalc's signed calls (§6, §9): a plan notice, and its purge of a deleted account, which
  // sharing then handles too (sync's part runs from the account object's alarm)
  if (p === "/api/admin/limits" && req.method === "POST") return (await adminGate(req, env)) ?? adminLimits(req, env);
  if (p === "/api/admin/purge" && req.method === "POST") {
    if (env.SYNC_ACCOUNT && env.SHARE_DB) {
      // (gated here first: sharing then reads the same request, which has passed the same bounds)
      const no = await adminGate(req, env);
      if (no) return no;
      const refused = await adminSyncPurge(req.clone(), env);
      if (refused) return refused;
    }
    return null;
  }
  // The operators' signed sync reset (plan-exact-only r1 §4, the coordinator's ruling B): one account's synced data
  // deleted as its own "Delete my synced data" deletes it, nothing of sharing's; answered here, never by sharing
  if (p === "/api/admin/sync-reset" && req.method === "POST") return (await adminGate(req, env)) ?? adminSyncReset(req, env);
  // CoCalc's signed question, for its emails (§6.2): when an account's synced data will be deleted
  const sr = p.match(/^\/api\/admin\/sync-retention\/([0-9a-f-]{8,100})$/i);
  if (sr && req.method === "GET") return (await adminGate(req, env)) ?? adminSyncRetention(req, env, sr[1]);
  const sp = p.match(/^\/api\/admin\/sync-purge\/([0-9a-f-]{8,64})(?:\/([0-9a-f-]{8,100}))?$/i);
  if (sp && req.method === "GET") return (await adminGate(req, env)) ?? adminSyncPurgeStatus(req, env, sp[1], sp[2]);
  // GET /api/client-floor: the floors, public (a page reads them before it signs in), briefly cacheable; a failure to
  // read them is 503, never a zero (census r3 §4); the deploy gate reads this (§6)
  if (p === "/api/client-floor" && req.method === "GET") {
    try {
      const f = await floorsNow(env);
      return new Response(JSON.stringify(f), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30", "x-content-type-options": "nosniff" } });
    } catch (e) {
      return floorBusy(e) ?? err(503, "busy", { message: "try again", retry_after: 1000 });
    }
  }
  // POST /api/admin/client-floor: ALWAYS 503 in this PR.  The real /admin gate (an admin with a fresh 2FA) doesn't exist
  // yet; until it does, nothing raises or lowers a floor in production (census r3 §6-§7, T7, T16, T24)
  if (p === "/api/admin/client-floor") return err(503, "unavailable", { message: "setting the floors isn't enabled here" });
  if (p.startsWith("/api/agent/")) return handleAgent(req, env);
  if (!p.startsWith("/api/sync/")) return null;
  // (the three limits are part of the flag: without any of them, sync is off, LIMIT-321-1)
  if (!env.SYNC_ACCOUNT || !env.SYNC_DOC || !env.SHARE_DB || !env.SYNC_PREAUTH || !env.SYNC_INGRESS_IP || !env.SYNC_ACCOUNT_INGRESS) return err(404, "sync is not enabled here");
  // (each limit counts a minute: a refused page waits that long, LIMIT-SYNC-STATUS-1)
  const limited = (limit: string) => err(429, "rate", { limit, retry_after: 60_000 });
  // first, before anything that reads a session: the raw ingress per IP, whatever the request claims (1,000,000 a
  // minute where deployed, meant to leave room for ordinary classroom traffic behind one address).  A well-formed but
  // unknown session cookie costs one session lookup, and failures are charged after that lookup: this cap is what
  // bounds that work per IP
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.SYNC_INGRESS_IP.limit({ key: ip })).success) return limited("ingress_per_ip");
  // a request refused before it is known whose it is (cross-site, even with a valid cookie; or no valid session)
  // counts against its IP's failure limit, and past it is refused with 429.  A valid same-site session skips this
  // limit (it still counts against the raw ingress).  (The binding can't be read without counting: only failures
  // call it.)
  const failed = async (r: Response) => ((await env.SYNC_PREAUTH!.limit({ key: ip })).success ? r : limited("failed_sync_per_ip"));
  const m = req.method;
  // every sync request is state-changing or a socket: both come only from this site's pages
  if (!sameSite(req)) return failed(err(403, "cross-site request"));
  const who = await sessionOf(req, env, ctx);
  if (!who) return failed(err(401, "sign in first"));
  // then the account's own ingress, keyed by the account of this request's session (never one the request names),
  // before any object: every request of every device of the account, status included; the account object's own
  // limits (ops, batches, tickets, reads, uploads at once) still apply after it
  if (!(await env.SYNC_ACCOUNT_INGRESS.limit({ key: await accountHash(who.id) })).success) return limited("account_ingress_per_minute");
  // the page's question, whether this account may turn sync on and how it is: it never creates or
  // registers anything.  Off the allowlist it is answered here, before any object is asked (the page
  // hides its switch then: the reason is for the page's logic, not to show)
  if (p === "/api/sync/v1/status" && m === "GET") {
    // (the account the answer is for, as its hash: from this same request's session, never from anything the caller
    // sends; the page checks it against /api/share/me's, so an answer computed for another session is never taken as
    // its own (core PR #130, a reviewer's CORR-PR130-4; the same change as core's web/sync/server.ts there))
    const account = await accountHash(who.id);
    // (with every answer, both or neither known: limit_bytes and used_bytes, the page's storage line; status-limit
    // plan r2.  Their presence is also the page's sign that enable and delete check `account` below)
    if (!allowed(env, who.id)) return json({ available: false, reason: "not_allowlisted", state: "off", ...(noPlanSource(env) ? { message: NOT_YET } : {}), account, limit_bytes: null, used_bytes: null });
    const { sync_settled, ...st } = await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + account)).status({ account: who.id });
    const shown = await storageShown(env, who.id, st.limit_bytes, sync_settled);
    // (the floors too, as /api/client-floor has them; when they can't be read the fields are absent, never zeros: the
    // status itself still answers, as an old page needs it to connect, and it ignores fields it doesn't know)
    const floors = await floorsNow(env).catch(() => null);
    const r = json({ ...st, ...shown.fields, account, ...(floors ?? {}) });
    if (testMode(env) && shown.read !== "skipped") r.headers.set("x-sync-test-sharing-read", shown.read);
    return r;
  }
  // enable's and delete's body, read once: the account precondition comes first (status-limit plan r2, step-5 §1.4)
  const body = (p === "/api/sync/v1/enable" || p === "/api/sync/v1/delete") && m === "POST" ? await req.json().catch(() => null) : null;
  if (body !== null && typeof body === "object" && !Array.isArray(body) && Object.hasOwn(body, "account")) {
    const claimed = (body as { account?: unknown }).account;
    if (typeof claimed !== "string" || !/^[0-9a-f]{64}$/.test(claimed)) return err(400, "invalid", { message: "account: the account hash status gives, 64 lowercase hex" });
    if (claimed !== (await accountHash(who.id))) return err(409, "account_mismatch", { message: "this page was for another account than the one signed in now; nothing was changed" });
  }
  if (!allowed(env, who.id)) return err(403, noPlanSource(env) ? NOT_YET : "sync isn't enabled for this account");
  const hash = await accountHash(who.id);
  const stub = env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + hash));
  // GET /api/sync/v1/compat: the compat floor as D1 has it NOW, with D1's own clock, in one statement, never from a
  // cache (plan r7.2 §2: compatConfirmed reads only this; census r3 §8 T11); a failure is 503, never a guess
  if (p === "/api/sync/v1/compat" && m === "GET") {
    let row: Record<string, unknown> | null = null;
    try {
      row = await env.SHARE_DB.prepare("SELECT c, epoch, state, set_at, unixepoch('subsec') AS d1now FROM client_floor WHERE kind = 'compat'").first();
    } catch {
      row = null;
    }
    const ok = row && isNat(row.c) && isNat(row.epoch) && (row.state === "pending" || row.state === "final") && (row.set_at === null || typeof row.set_at === "number") && typeof row.d1now === "number";
    if (!ok) return err(503, "busy", { message: "the compat floor can't be read now; try again", retry_after: 1000 });
    return json({ compat: row!.c, epoch: row!.epoch, state: row!.state, set_at: row!.set_at, d1now: row!.d1now });
  }
  if (p === "/api/sync/v1/enable" && m === "POST") {
    // The account object decides (CORR-02C-1): it answers the generation, registering, or refuses
    // while a deletion runs.  Nothing is taken until D1 records that generation and the object hears
    // so (CORR-00F-1: the daily inventory finds an account's objects by its row).
    const e = await stub.enable({ account: who.id, hash });
    if ("error" in e) return answer(e, json);
    // (a test seam: the registration is held here, after the account object answered and before D1,
    // for generation 1 only; the test then sends the rest itself, through /__test/register)
    if (testMode(env) && (env.SYNC_TEST_HOLD_ENABLE ?? "").split(",").includes(who.id) && e.ok.generation === 1) return json({ held: e.ok.generation });
    return register(env, stub, who.id, hash, e.ok.generation);
  }
  if (p === "/api/sync/v1/delete" && m === "POST") {
    // (the generation the device was given, by enable or the socket's welcome: a late request for an
    // older one leaves a newer alone, CORR-3ED-1)
    const b = body as { confirm?: unknown; generation?: unknown } | null;
    if (b?.confirm !== "delete" || !Number.isSafeInteger(b.generation) || (b.generation as number) < 1) return err(400, "invalid", { message: 'send {"confirm": "delete", "generation": <the account\'s generation>}' });
    const rid = crypto.randomUUID();
    const r = await stub.purge({ request_id: rid, kind: "self", generation: b.generation as number });
    await recordPurge(env, hash, r, "self");
    return json(r, 202);
  }
  if (p === "/api/sync/v1/account" && m === "GET") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return err(426, "a WebSocket upgrade");
    const h = new Headers(req.headers);
    // (the object trusts only these, which only this Worker can send it)
    h.set("x-sync-account", who.id);
    h.set("x-sync-session", who.session);
    h.set("x-sync-expires", String(who.expires * 1000));
    return stub.fetch(new Request(req.url, { method: "GET", headers: h }));
  }
  const dg = p.match(/^\/api\/sync\/v1\/doc\/([0-9a-f]{64})\/([0-9a-f]{12}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/);
  if (dg && m === "GET") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return err(426, "a WebSocket upgrade");
    // (phase 1 and 2: the account's own documents; another owner's come with collaboration)
    if (dg[1] !== hash) return err(404, "unknown_doc");
    const h = new Headers(req.headers);
    h.set("x-sync-account", who.id);
    h.set("x-sync-session", who.session);
    return env.SYNC_DOC.get(env.SYNC_DOC.idFromName(`doc:${dg[1]}:${dg[2]}`)).fetch(new Request(req.url, { method: "GET", headers: h }));
  }
  // (the client's binding on its blob requests: the account hash and generation whose outbox the bytes are for,
  // checked by the account object before anything is reserved or answered, CORR-PR58-1)
  const bindAccount = req.headers.get("x-sync-account"), bindGen = req.headers.get("x-sync-generation");
  if ((bindAccount !== null && !/^[0-9a-f]{64}$/.test(bindAccount)) || (bindGen !== null && !/^\d{1,15}$/.test(bindGen))) return err(400, "invalid", { message: "x-sync-account is an account hash, x-sync-generation a number" });
  const bind = { ...(bindAccount !== null ? { account: bindAccount } : {}), ...(bindGen !== null ? { generation: Number(bindGen) } : {}) };
  if (p === "/api/sync/v1/blobs/check" && m === "POST") {
    if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
    const text = await req.text();
    if (text.length > 128 << 10) return err(413, "limit");
    let blobs: { address: string; ct_sha256: string; size: number }[];
    try {
      const b = fields(JSON.parse(text), ["blobs"], "check");
      if (!Array.isArray(b.blobs) || b.blobs.length > LIMITS.checkItems) throw new SyncError("limit", "at most " + LIMITS.checkItems);
      blobs = b.blobs.map((x) => {
        const o = fields(x, ["address", "ct_sha256", "size"], "blob");
        if (!isAddress(o.address) || !isSha(o.ct_sha256) || !isNat(o.size)) throw new SyncError("invalid", "blob");
        return { address: o.address, ct_sha256: o.ct_sha256, size: o.size };
      });
    } catch (e) {
      return err(e instanceof SyncError && e.code === "limit" ? 413 : 400, e instanceof SyncError ? e.code : "invalid");
    }
    return answer(await stub.missing({ account: who.id, blobs, bind }), (v) => json({ missing: v.missing, ...(v.verifying.length ? { verifying: v.verifying } : {}), ...(v.conflicts.length ? { conflicts: v.conflicts } : {}) }));
  }
  // the agents' index, rebuilt by the person (fs-sync 1a2: a failed index stays failed until this; single-flight)
  if (p === "/api/sync/v1/index/rebuild" && m === "POST") {
    if (!agentOn(env)) return err(404, "not found");
    return answer(await stub.indexRebuild({ account: who.id }), json);
  }
  // the E2E key chain and the enrollment mailbox (design/e2e-encryption.md §2, PR 2c), from the person's devices: a
  // 404 while the switch is off. Every route carries the client's binding (x-sync-account, x-sync-generation).
  if (p.startsWith("/api/sync/v1/e2e/")) {
    if (!e2eOn(env)) return err(404, "not found");
    if (p === "/api/sync/v1/e2e/chain" && m === "GET") {
      const from = url.searchParams.get("from") ?? "0";
      if (!/^\d{1,15}$/.test(from)) return err(400, "invalid", { message: "from" });
      return answer(await stub.e2eChain({ account: who.id, bind, from: Number(from) }), json);
    }
    if (p === "/api/sync/v1/e2e/chain" && m === "POST") {
      if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
      const text = await readBounded(req, 1 << 20);
      if (text === null) return err(413, "limit", { limit: "body_bytes", max: 1 << 20 });
      let b: Record<string, unknown>;
      try {
        b = fields(JSON.parse(text), ["entry", "keyring", "wrappers"], "append");
      } catch {
        return err(400, "invalid", { message: "send {entry, keyring?, wrappers}" });
      }
      return answer(await stub.e2eAppend({ account: who.id, bind, entry: b.entry, keyring: b.keyring, wrappers: b.wrappers }), (v) => json(v, 201));
    }
    if (p === "/api/sync/v1/e2e/wrapper" && m === "GET") {
      const kind = url.searchParams.get("kind"), id = url.searchParams.get("id");
      return answer(await stub.e2eWrapper({ account: who.id, bind, kind, ...(id !== null ? { id } : {}) }), json);
    }
    const kr = p.match(/^\/api\/sync\/v1\/e2e\/keyring\/(\d{1,15})$/);
    if (kr && m === "GET") return answer(await stub.e2eKeyring({ account: who.id, bind, epoch: Number(kr[1]) }), json);
    const mb = p.match(/^\/api\/sync\/v1\/e2e\/enroll\/([a-z2-7]{25}[aeimquy4])\/([1-5])$/);
    if (mb && m === "GET") return answer(await stub.e2eMailRead({ account: who.id, bind, session: mb[1], phase: Number(mb[2]) }), json);
    if (mb && m === "POST") {
      if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
      const text = await readBounded(req, 32 << 10);
      if (text === null) return err(413, "limit", { limit: "body_bytes", max: 32 << 10 });
      let b: Record<string, unknown>;
      try {
        b = fields(JSON.parse(text), ["msg"], "message");
      } catch {
        return err(400, "invalid", { message: "send {msg}" });
      }
      return answer(await stub.e2eMailPost({ account: who.id, bind, session: mb[1], phase: Number(mb[2]), msg: b.msg }), (v) => json(v, 201));
    }
    return err(404, "not found");
  }
  // agents' grants, from the person's session (web/cloud/design/agent-endpoint.md §2, the grant dialog's calls; §8, the log): a
  // 404 while the switch is off
  if (p === "/api/sync/v1/grants" || p.startsWith("/api/sync/v1/grants/")) {
    if (!agentOn(env)) return err(404, "not found");
    if (p === "/api/sync/v1/grants" && m === "GET") return answer(await stub.grantList({ account: who.id }), json);
    if (p === "/api/sync/v1/grants/log" && m === "GET") {
      const g = url.searchParams.get("grant"), b = url.searchParams.get("before");
      if (b !== null && !/^\d{1,15}$/.test(b)) return err(400, "invalid", { message: "before" });
      return answer(await stub.grantLog({ account: who.id, ...(g !== null ? { grant: g } : {}), ...(b !== null ? { before: Number(b) } : {}) }), json);
    }
    if (p === "/api/sync/v1/grants" && m === "POST") {
      if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
      const text = await readBounded(req, 8 << 10);
      if (text === null) return err(413, "limit", { limit: "body_bytes", max: 8 << 10 });
      let b: Record<string, unknown>;
      try {
        b = fields(JSON.parse(text), ["agent", "scopes", "days"], "grant");
      } catch {
        return err(400, "invalid", { message: "send {agent, scopes: [{path, access}], days}" });
      }
      return answer(await stub.grantMake({ account: who.id, agent: b.agent, scopes: b.scopes, ...("days" in b ? { days: b.days } : {}) }), (v) => json(v, 201));
    }
    const gm = p.match(/^\/api\/sync\/v1\/grants\/([a-z2-7]{12})\/(revoke|rotate)$/);
    if (gm && m === "POST") return answer(gm[2] === "revoke" ? await stub.grantRevoke({ account: who.id, id: gm[1] }) : await stub.grantRotate({ account: who.id, id: gm[1] }), json);
    return err(404, "not found");
  }
  // chunked files (design/tiered-files.md §4.1, §4.4): a 404 while the switch is off, as every sync route is without its flag
  if (p.startsWith("/api/sync/v1/manifest")) {
    if (!tieredOn(env)) return err(404, "not found");
    if (p === "/api/sync/v1/manifest" && m === "POST") {
      if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
      const text = await readBounded(req, 2 * TIERED.manifestBytes);
      if (text === null) return err(413, "limit", { limit: "manifest_bytes", max: TIERED.manifestBytes });
      let body: { manifest?: unknown };
      try {
        body = fields(JSON.parse(text), ["manifest"], "body") as { manifest?: unknown };
      } catch {
        return err(400, "invalid");
      }
      return answer(await stub.registerManifest({ account: who.id, manifest: body.manifest, bind }), json);
    }
    const mv = p.match(/^\/api\/sync\/v1\/manifest\/([0-9a-f]{64})(\/verify)?$/);
    if (mv && !mv[2] && m === "GET") return answer(await stub.getManifest({ account: who.id, sha256: mv[1], bind }), json);
    if (mv && mv[2] && m === "POST") return verifyStep(env, stub, who.id, mv[1], bind);
    return err(404, "not found");
  }
  // (a data file's versions on the server, read only: version-history note r1, PR 1)
  if (p === "/api/sync/v1/versions" && m === "GET") {
    const fid = url.searchParams.get("fid") ?? "";
    if (!/^[0-9a-f]{16}$/.test(fid)) return err(400, "invalid", { message: "fid: a data file's id, 16 hex" });
    return answer(await stub.versions({ account: who.id, fid, bind }), (versions) => json({ versions }));
  }
  const g = p.match(/^\/api\/sync\/v1\/blob\/((?:a1:)?[0-9a-f]{64})$/);
  if (g && m === "PUT") {
    // (the release at the request's start, before anything is reserved (census r3 §1 W6): a stale build's bytes are
    // refused 409 with a retry_after, never 400/413, which a build from before these codes treats as final; the
    // blob is inert until an admitted op names it, and that op is checked at its own commit)
    const release = releaseHeader(req.headers.get("x-sync-release"));
    try {
      await admitted(workerFloors, env.SHARE_DB, () => workerFloors.check(release));
    } catch (e) {
      if (isStaleBuild(e)) return err(409, "stale_build", { ...e.detail, retry_after: 60_000 });
      const busy = floorBusy(e);
      if (busy) return busy;
      throw e;
    }
    return putBlob(req, env, stub, who.id, g[1], bind);
  }
  if (g && m === "GET") {
    if (!env.SYNC_URL_KEY || !env.FILES_ORIGIN) return err(404, "reading blobs is not enabled here");
    const r = await stub.read({ account: who.id, sha256: g[1], who: "devices" });
    if ("error" in r) return answer(r, json);
    const exp = Date.now() + URL_MS;
    const sig = await hmacHex(env.SYNC_URL_KEY, `p\n${r.ok.key}\n${exp}`);
    const to = new URL(`/p/${r.ok.key}`, env.FILES_ORIGIN);
    to.searchParams.set("exp", String(exp));
    to.searchParams.set("sig", sig);
    return new Response(null, { status: 303, headers: { location: to.toString(), "cache-control": "no-store" } });
  }
  return err(404, "not found");
}

/**
 * The rest of turning sync on, once the account object has answered
 * `generation` (CORR-02C-1): D1 records it, then the object is told, and only
 * then takes writes.  D1's row only moves forward: a write for an older
 * generation than it holds changes nothing, so a registration held for any
 * time can't take the row back.  If the object answers that the generation
 * was retired meanwhile, its row (and only its) is marked purged, as no
 * storage will hold it again.  Exported for the test entry, which resumes a
 * registration held by its seam.
 */
export async function register(env: Env, stub: ReturnType<NonNullable<Env["SYNC_ACCOUNT"]>["get"]>, account: string, hash: string, generation: number): Promise<Response> {
  const db = env.SHARE_DB!;
  let reg: { state: string; generation: number } | null;
  try {
    if (testMode(env) && env.SYNC_TEST_FAIL_ENROLL === account) throw new Error("D1 unavailable (test seam)");
    await db.prepare("INSERT INTO sync_accounts (account_hash, prefix, state, created, generation) VALUES (?1, substr(?1, 1, 32), 'active', ?2, ?3) ON CONFLICT(account_hash) DO UPDATE SET state = 'active', request_id = NULL, kind = NULL, finished = NULL, docs = NULL, bytes = NULL, claim_bytes = 0, generation = excluded.generation WHERE sync_accounts.generation < excluded.generation")
      .bind(hash, Math.floor(Date.now() / 1000), generation).run();
    reg = await db.prepare("SELECT state, generation FROM sync_accounts WHERE account_hash = ?1").bind(hash).first<{ state: string; generation: number }>();
  } catch {
    // (the object stays registering, taking nothing; turning sync on again goes on from here)
    return err(503, "busy", { message: "turning sync on didn't finish; try again" });
  }
  // (the row is past this generation, or this generation's deletion has begun: nothing to confirm)
  if (reg?.generation !== generation || reg.state !== "active") return err(409, "conflict", { message: "turning sync on met another change; try again" });
  const c = await stub.confirm({ account, generation });
  if ("error" in c && typeof c.error.detail?.retired === "number") {
    await gate(env, "register-cleanup");
    await db.prepare("UPDATE sync_accounts SET state = 'purged', finished = ?2, docs = COALESCE(docs, 0), bytes = COALESCE(bytes, 0), claim_bytes = 0 WHERE account_hash = ?1 AND generation = ?3 AND state = 'active'")
      .bind(hash, Math.floor(Date.now() / 1000), generation).run();
  }
  return answer(c, json);
}

/**
 * D1's record of a purge the account object has answered (CORR-02C-1): what
 * it says, for the generation it names, never more.  `deleting`: that
 * generation's row, unless it is purged already (its deletion finished
 * first).  `none`: every generation up to the highest retired, none of which
 * any storage can hold again.  `stale`: nothing.
 */
async function recordPurge(env: Env, hash: string, r: { state: string; request_id: string; kind?: string; generation?: number; retired?: number }, kind: "self" | "admin"): Promise<void> {
  const db = env.SHARE_DB!;
  if (r.state === "deleting" && r.generation !== undefined) {
    await gate(env, "record-deleting");
    await db.prepare("UPDATE sync_accounts SET state = 'deleting', request_id = ?2, kind = ?3 WHERE account_hash = ?1 AND generation = ?4 AND state <> 'purged'").bind(hash, r.request_id, r.kind ?? kind, r.generation).run();
  } else if (r.state === "none" && (r.retired ?? 0) > 0) {
    await gate(env, "record-none");
    const now = Math.floor(Date.now() / 1000);
    const marks = [db.prepare("UPDATE sync_accounts SET state = 'purged', finished = ?2, request_id = ?3, kind = ?4, docs = COALESCE(docs, 0), bytes = COALESCE(bytes, 0), claim_bytes = 0 WHERE account_hash = ?1 AND generation <= ?5 AND state <> 'purged'")
      .bind(hash, now, r.request_id, kind, r.retired)];
    await db.batch(marks);
  }
}

/**
 * POST /api/admin/sync-reset (signed with PURGE_KEY; plan-exact-only r1 §4, the coordinator's ruling B): the
 * cutover's reset of one account's sync, {account_id, generation}.  It runs the account's own deletion
 * (purge kind self, as "Delete my synced data"): its documents and its s/<hash>/ prefix go, sharing's data
 * stays, and the account is not marked deleted, so turning sync on again starts empty as the next
 * generation.  Never CoCalc's purge of a deleted account (/api/admin/purge), and never sharing's handler:
 * every answer is this route's own.
 * - `generation` is the one to delete: an account on another generation is left alone (409 stale), so a
 *   retried or late reset can't delete a generation enabled since (a reviewer's report);
 * - an account CoCalc's purge deleted is refused (409 deleted); one with no synced data, never enabled,
 *   gets 404 and nothing is written; one already reset (that generation retired) answers purged again;
 * - repeating it is harmless: a reset running is joined, a finished one answers purged.
 * Logged: the account id and the outcome, nothing else.
 */
async function adminSyncReset(req: Request, env: Env): Promise<Response> {
  if (!env.SYNC_ACCOUNT || !env.SHARE_DB || !env.PURGE_KEY) return err(404, "sync is not enabled here");
  const body = await readBounded(req, ADMIN_BODY);
  if (body === null) return err(400, "bad request", { message: "the body is longer than it said" });
  if (!(await signedWith(req, env.PURGE_KEY, body))) return err(401, "bad signature");
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(body);
  } catch {
    return err(400, "bad request");
  }
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.keys(v).some((k) => k !== "account_id" && k !== "generation")) return err(400, "bad request", { message: 'send {"account_id": <one account id>, "generation": <the generation to delete>}' });
  const account = v.account_id, generation = v.generation;
  if (typeof account !== "string" || !account || account.length > 100 || !Number.isSafeInteger(generation) || (generation as number) < 1) return err(400, "bad request", { message: 'send {"account_id": <one account id>, "generation": <the generation to delete>}' });
  const hash = await accountHash(account);
  const stub = env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + hash));
  const log = (outcome: string) => console.log(JSON.stringify({ sync_reset: account, outcome }));
  let r: Awaited<ReturnType<SyncAccount["purge"]>>;
  try {
    // (an account CoCalc's purge deleted stays deleted: a reset is not for it)
    if ((await stub.purgeState()).state !== "not_requested") {
      log("deleted");
      return err(409, "deleted", { message: "this account was deleted by CoCalc's purge; there is no sync to reset" });
    }
    r = await stub.purge({ request_id: crypto.randomUUID(), kind: "self", generation: generation as number });
  } catch {
    log("busy");
    return err(503, "busy", { message: "the reset didn't start; send it again" });
  }
  if (r.state === "stale") {
    log("stale");
    return err(409, "stale", { message: "the account is on another generation; nothing was deleted", generation: r.generation });
  }
  if (r.state === "none" && (r.retired ?? 0) < (generation as number)) {
    log("unknown");
    return err(404, "unknown_account", { message: "this account has no synced data of that generation; nothing was deleted", retired: r.retired ?? 0 });
  }
  // (done already: nothing is recorded again.  The account object's own record, written when its purge finished or
  // still waiting to be, is the one that stands: a repeat, or a late request for an older generation, never restamps
  // the row in its own name; the review's R-3, a reviewer's lagging row)
  if (r.state === "none") {
    log("purged");
    return json({ state: "purged", generation, retired: r.retired }, 200);
  }
  try {
    if (testMode(env) && env.SYNC_TEST_FAIL_RESET_RECORD === account) throw new Error("D1 unavailable (test seam)");
    await recordPurge(env, hash, r, "self");
  } catch {
    // (the deletion has started and goes on; only D1's "deleting" mark is late, and the account object's record
    // follows when it finishes: N-2)
    log("started, unrecorded");
    return err(503, "busy", { message: "the reset started, but D1 didn't record it yet; read the account's row, and send the same reset again if it isn't deleting or purged", generation: r.generation });
  }
  log(r.state);
  return json({ state: r.state, generation: r.generation, request_id: r.request_id }, 202);
}

/** POST /api/admin/limits (§6): CoCalc's signed plan notice, with LIMITS_KEY (never PURGE_KEY). */
async function adminLimits(req: Request, env: Env): Promise<Response> {
  if (!env.SYNC_ACCOUNT || !env.LIMITS_KEY) return err(404, "sync is not enabled here");
  const body = await readBounded(req, ADMIN_BODY);
  // (a body longer than the Content-Length that passed the gate: a second line, its own answer)
  if (body === null) return err(400, "bad request", { message: "the body is longer than it said" });
  if (!(await signedWith(req, env.LIMITS_KEY, body))) return err(401, "bad signature");
  let v: { request_id?: unknown; account_id?: unknown; issued?: unknown; limits?: unknown };
  try {
    v = JSON.parse(body);
  } catch {
    return err(400, "bad request");
  }
  if (typeof v.account_id !== "string" || !v.account_id || v.account_id.length > 100 || typeof v.request_id !== "string" || !Number.isSafeInteger(v.issued) || !v.limits || typeof v.limits !== "object") return err(400, "bad request");
  const stub = env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(v.account_id))));
  return answer(await stub.notice({ account: v.account_id, issued: v.issued as number, limits: v.limits }), json);
}

/**
 * Sync's part of CoCalc's signed purge (§9): the account object deletes
 * everything it holds.  Null lets sharing's part go on; a response refuses
 * the whole purge, only for a correctly signed request whose id is already
 * another account's (CORR-E0D-1).  Nothing else refuses it: sharing's
 * deletion never waits on sync's bookkeeping.
 */
async function adminSyncPurge(req: Request, env: Env): Promise<Response | null> {
  const body = await readBounded(req, ADMIN_BODY);
  if (body === null || !(await signedWith(req, env.PURGE_KEY, body))) return null;
  let v: { request_id?: unknown; account_id?: unknown };
  try {
    v = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof v.account_id !== "string" || !v.account_id || v.account_id.length > 100 || typeof v.request_id !== "string" || !/^[0-9a-f-]{8,64}$/i.test(v.request_id)) return null;
  const hash = await accountHash(v.account_id);
  const db = env.SHARE_DB!;
  // The request id is bound to this account BEFORE any account object is asked (CORR-E9C-1), by the
  // purge's own record, sharing's: one D1 row, made at most once for the id, which sharing's part of
  // this same request makes anyway, and whose pending run the scheduled job finishes whatever becomes
  // of this request.  So of two requests naming one new id for two accounts, exactly one binds it; the
  // other is refused here, its account object never touched; and sync adds no row of its own to bind
  // (LIMIT-5DC-1).
  if ((await bindPurge(env, v.account_id, v.request_id, "admin")) === "conflict") return err(409, "conflict", { message: "this request id belongs to another account's purge" });
  await gate(env, "purge-bound");
  // The account object decides, whatever D1 says (an account still registering has no row yet; no
  // generation named, as whatever it holds goes, CORR-02C-1).  Every purge is admitted: sharing's
  // deletion never waits on sync's bookkeeping.  If the object can't be reached, the whole purge
  // answers 503, for CoCalc to send again, and sync has recorded nothing (CORR-5D0-1).
  let r: Awaited<ReturnType<SyncAccount["purge"]>>;
  try {
    if (testMode(env) && env.SYNC_TEST_FAIL_PURGE === v.account_id) throw new Error("the account object is unavailable (test seam)");
    r = await env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)).purge({ request_id: v.request_id, kind: "admin" });
  } catch {
    return err(503, "busy", { message: "sync's part of the purge didn't start; send it again" });
  }
  await recordPurge(env, hash, r, "admin");
  // CoCalc's receipt, by its own id (CORR-1C2-1), written once the object has answered, and only for
  // an account that held sync state: so the table never holds more than RECEIPTS_PER_ACCOUNT x the
  // accounts that ever had sync state (LIMIT-233-1, CORR-5D0-1, LIMIT-5DC-1).  The id is this
  // account's already (above), so no other account's receipt can hold it.  A new id evicts the
  // account's oldest in the same transaction; a retried id keeps its receipt.  Whatever a receipt
  // says, the status call asks the object itself unless the receipt says purged, so a completion that
  // ran before this write, or an evicted receipt, never misleads it.
  if (!(r.state === "none" && (r.retired ?? 0) === 0)) {
    const now = Math.floor(Date.now() / 1000);
    const done = r.state === "none";
    await db.batch([
      db.prepare("DELETE FROM sync_admin_requests WHERE request_id IN (SELECT request_id FROM sync_admin_requests WHERE account_hash = ?2 AND NOT EXISTS (SELECT 1 FROM sync_admin_requests WHERE request_id = ?1) ORDER BY rowid DESC LIMIT -1 OFFSET ?3)")
        .bind(v.request_id, hash, RECEIPTS_PER_ACCOUNT - 1),
      db.prepare("INSERT OR IGNORE INTO sync_admin_requests (request_id, account_hash, state, created, finished, docs, bytes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)")
        .bind(v.request_id, hash, done ? "purged" : "deleting", now, done ? now : null, done ? 0 : null),
    ]);
  }
  return null;
}

/**
 * GET /api/admin/sync-retention/<account_id> (signed with LIMITS_KEY, a plan
 * matter): the account's sync state, when its plan stopped including sync
 * (`readonly_since`, ms) and when its synced data will be deleted
 * (`purge_after`, ms), both null if it isn't read-only.  CoCalc sends its
 * emails from this (§6.2): at the start, and about 14 days before
 * purge_after, asking again first.  404: the account never synced.
 */
async function adminSyncRetention(req: Request, env: Env, account: string): Promise<Response> {
  if (!env.SYNC_ACCOUNT || !(await signedWith(req, env.LIMITS_KEY, ""))) return err(401, "bad signature");
  const r = await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(account)))).retentionOf({ account });
  return r ? json({ account_id: account, ...r, now: Date.now() }) : err(404, "this account never synced");
}

/**
 * GET /api/admin/sync-purge/<request_id>[/<account_id>] (signed): where
 * sync's part of a purge is (CORR-5D0-1).  A receipt that says purged answers
 * with its counts.  Otherwise the account object answers, the authority:
 * `deleting`, `purged`, or `never_synced` (nothing to delete: done).  The
 * account is the receipt's, or the one named in the path; naming it is what
 * makes the answer certain after a receipt is evicted or for an account that
 * never synced.  404 only means sync's part never started (no receipt, and
 * the account object has had no CoCalc purge): send the purge again.  It
 * never means done.
 */
async function adminSyncPurgeStatus(req: Request, env: Env, rid: string, account: string | undefined): Promise<Response> {
  if (!env.SHARE_DB || !(await signedWith(req, env.PURGE_KEY, ""))) return err(401, "bad signature");
  const r = await env.SHARE_DB.prepare("SELECT account_hash, state, docs, bytes FROM sync_admin_requests WHERE request_id = ?1").bind(rid).first<{ account_hash: string; state: string; docs: number | null; bytes: number | null }>();
  const named = account ? await accountHash(account) : undefined;
  if (r && named && r.account_hash !== named) return err(409, "conflict", { message: "this request id belongs to another account's purge" });
  if (r?.state === "purged") return json({ request_id: rid, state: "purged", docs: r.docs, bytes: r.bytes, source: "receipt" });
  const hash = r?.account_hash ?? named;
  if (!hash || !env.SYNC_ACCOUNT) return err(404, "no such request", { message: "name the account to ask it: /api/admin/sync-purge/<request_id>/<account_id>" });
  const st = await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + hash)).purgeState();
  if (st.state === "not_requested") return err(404, "no such request", { state: "not_requested", message: "sync's part of this purge never started; send the purge again" });
  return json({ request_id: rid, state: st.state, source: "account" });
}

/**
 * The daily inventory (§9, CORR-5E2-2): every object under s/, a page at a
 * time, resuming where the last run stopped.  An object older than
 * INVENTORY_AGE whose account is purged or unknown, or whose account object
 * doesn't know its key, is deleted.  R2 gives no bound on when a put that
 * has sent its last byte commits, so this is what stays responsible for a
 * late commit, whenever it lands, even after its account is deleted or
 * turned on again: a live account keeps every key it knows.
 */
export async function syncScheduled(env: Env, opts: { deadlineMs?: number; prefix?: string } = {}): Promise<{ pages: number; checked: number; deleted: number; calls: number; pruned: number; stopped: boolean }> {
  const out = { pages: 0, checked: 0, deleted: 0, calls: 0, pruned: 0, stopped: false };
  if (!env.SYNC_ACCOUNT || !env.SHARE_DB || !env.SHARE_BUCKET) return out;
  const db = env.SHARE_DB;
  const test = testMode(env);
  // (a wall-clock bound on the whole run, LIMIT-SYNC-CRON-1: every call it makes, D1, R2 or an
  // account object, starts only before the deadline and is waited for only until it; past it the
  // run stops where it is.  Each step is safe to stop after: a prune or a delete that lands late
  // only does what the run meant, and a page's cursor moves only after the page is done)
  const deadline = Date.now() + (test && opts.deadlineMs !== undefined ? opts.deadlineMs : INVENTORY_DEADLINE_MS);
  const step = async <T>(call: () => Promise<T>): Promise<{ v: T } | null> => {
    // (once stopped, stopped: a timer may fire a moment before the clock reads the deadline)
    if (out.stopped || Date.now() >= deadline) {
      out.stopped = true;
      return null;
    }
    out.calls++;
    const r = await beforeDeadline(call(), deadline);
    if (!r) out.stopped = true;
    return r;
  };
  const [page, pages] = test ? [50, 2] : [INVENTORY_PAGE, INVENTORY_PAGES];
  const old = Date.now() - (test ? 1000 : INVENTORY_AGE_MS);
  // CoCalc's purge receipts past their polling lifetime (CORR-1C2-1): 30 days after they finished,
  // 90 if they never did.  Each by its own partial index, a page at a time until none is left or
  // PRUNE_PAGES are done: 2 x PRUNE_PAGES x PRUNE_PAGE a run, twice what a day admits, so a backlog
  // (missed runs) drains too (LIMIT-233-1).
  const [prunePage, prunePages] = test ? [50, 3] : [PRUNE_PAGE, PRUNE_PAGES];
  const nowS = Math.floor(Date.now() / 1000);
  for (const [sql, before] of [
    ["DELETE FROM sync_admin_requests WHERE request_id IN (SELECT request_id FROM sync_admin_requests WHERE state = 'purged' AND finished < ?1 LIMIT ?2)", nowS - (test ? 2 : RECEIPT_TTL_MS / 1000)],
    ["DELETE FROM sync_admin_requests WHERE request_id IN (SELECT request_id FROM sync_admin_requests WHERE state = 'deleting' AND created < ?1 LIMIT ?2)", nowS - (test ? 6 : (3 * RECEIPT_TTL_MS) / 1000)],
  ] as const) {
    for (let n = 0; n < prunePages; n++) {
      const r = await step(() => db.prepare(sql).bind(before, prunePage).run() as unknown as Promise<{ meta?: { changes?: number } }>);
      if (!r) return out;
      const changed = r.v?.meta?.changes ?? 0;
      out.pruned += changed;
      if (changed < prunePage) break;
    }
  }
  // (a bound on the calls a run makes, LIMIT-268-1: a page is begun only if its worst case still
  // fits: the cursor read and the list, the account lookup, an account call per object, the delete
  // and the cursor write)
  const worst = 2 + 1 + page + 1 + 1;
  for (let n = 0; n < pages && out.calls + worst <= INVENTORY_CALLS; n++) {
    const at = await step(() => db.prepare("SELECT v FROM meta WHERE k = 'sync_inventory_cursor'").first<{ v: string }>());
    if (!at) return out;
    const cursor = at.v?.v;
    const listed = await step(() => env.SHARE_BUCKET!.list({ prefix: test && opts.prefix ? opts.prefix : "s/", limit: page, ...(cursor ? { cursor } : {}) }));
    if (!listed) return out;
    const l = listed.v;
    const byPrefix = new Map<string, string[]>();
    for (const o of l.objects) {
      if (new Date(o.uploaded).valueOf() > old) continue;
      const p = o.key.split("/")[1] ?? "";
      byPrefix.set(p, [...(byPrefix.get(p) ?? []), o.key]);
    }
    const known = new Set<string>();
    if (byPrefix.size) {
      // one lookup for the whole page, by the indexed prefix
      const found = await step(() => db.prepare("SELECT account_hash, prefix, state FROM sync_accounts WHERE prefix IN (SELECT value FROM json_each(?1))").bind(JSON.stringify([...byPrefix.keys()])).all<{ account_hash: string; prefix: string; state: string }>());
      if (!found) return out;
      // one call to each live account the page names, with its keys; a run that stops before all
      // have answered deletes nothing of the page (a key a slow account knows must not be lost)
      for (const a of found.v.results) {
        if (a.state === "purged") continue;
        const r = await step(() => env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + a.account_hash)).knownKeys({ keys: byPrefix.get(a.prefix) ?? [] }));
        if (!r) return out;
        for (const k of r.v.known) known.add(k);
      }
      // one delete for the page
      const gone = [...byPrefix.values()].flat().filter((k) => !known.has(k));
      if (gone.length) {
        if (!(await step(() => env.SHARE_BUCKET!.delete(gone)))) return out;
        out.deleted += gone.length;
      }
    }
    // (the cursor moves only past a page done in full)
    if (!(await step(() => db.prepare("INSERT INTO meta (k, v) VALUES ('sync_inventory_cursor', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(l.truncated ? (l.cursor ?? "") : "").run()))) return out;
    out.pages++;
    out.checked += l.objects.length;
    if (!l.truncated) break;
  }
  return out;
}
/** The inventory's pages: objects in each, at most this many a run, and at most this many calls a run (LIMIT-268-1). */
const INVENTORY_PAGE = 100, INVENTORY_PAGES = 5, INVENTORY_CALLS = 400;
/**
 * How long a run may take (LIMIT-SYNC-CRON-1), the whole of it: no call starts past it, and none is
 * waited for beyond it.  Cloudflare ends a cron at 15 minutes; this leaves 5.
 */
const INVENTORY_DEADLINE_MS = 10 * 60_000;
/** A call's answer, or null if the deadline passes first: a late answer is then let go (disposed). */
async function beforeDeadline<T>(p: Promise<T>, deadline: number): Promise<{ v: T } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), Math.max(0, deadline - Date.now()))));
  try {
    const r = await Promise.race([p.then((v) => ({ v })), late]);
    if (r === null) p.then((x) => (x as Partial<Disposable> | null)?.[Symbol.dispose]?.(), () => {});
    return r;
  } finally {
    clearTimeout(timer);
  }
}
/** How old an object must be before the inventory may delete it: far beyond any upload's reservation. */
const INVENTORY_AGE_MS = 2 * 86400_000;
/** How long CoCalc may poll a purge's status after it finished (CORR-1C2-1). */
const RECEIPT_TTL_MS = 30 * 86400_000;
/** At most this many purge receipts an account keeps (LIMIT-233-1): a new id evicts the oldest. */
const RECEIPTS_PER_ACCOUNT = 8;
/** The prune's pages: 2 kinds x 10 pages x 1,000 = 20,000 a run, at least twice RECEIPTS_PER_DAY each kind. */
const PRUNE_PAGE = 1000, PRUNE_PAGES = 10;

/**
 * An upload (§5.4): reserve, stream to R2 with the SHA-256 for R2 to
 * check, and finalize.  A failure between the two gives the reservation
 * and the object back at once (the alarm and the inventory catch the rest).
 */
async function putBlob(req: Request, env: Env, stub: ReturnType<NonNullable<Env["SYNC_ACCOUNT"]>["get"]>, account: string, sha256: string, bind: { account?: string; generation?: number } = {}): Promise<Response> {
  const len = req.headers.get("content-length");
  if (!len || !/^\d{1,12}$/.test(len)) return err(411, "Content-Length is required");
  const size = Number(len);
  // (the bytes' own SHA-256, declared: R2 checks the body against it, never against the address)
  const ct = req.headers.get("x-sb-ct-sha256") ?? "";
  if (!isSha(ct)) return err(400, "invalid", { message: "x-sb-ct-sha256: the bytes' SHA-256 is required" });
  const r = await stub.reserve({ account, sha256, ct_sha256: ct, size, bind });
  if ("error" in r) return answer(r, json);
  if ("have" in r.ok) return json({ address: sha256, have: true });
  const { id, key, expires } = r.ok;
  // The reservation's end is enforced on the upload itself (CORR-5E2-2): the body streams to R2
  // through a stream that is aborted a margin before it, and R2 makes an object only from a put that
  // completes.  So once a reservation has ended, no write of its key can still appear: a put that
  // finished in time is finalized, or its key is deleted when the reservation ends; one that didn't
  // never exists.
  const deadline = expires - (testMode(env) ? 1000 : PUT_MARGIN_MS);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.max(0, deadline - Date.now()));
  let stored: { size: number } | null = null;
  try {
    const fixed = new FixedLengthStream(size);
    req.body!.pipeTo(fixed.writable, { signal: ac.signal }).catch(() => {});
    stored = await env.SHARE_BUCKET!.put(key, fixed.readable, { sha256: ct });
  } catch {
    stored = null;
  } finally {
    clearTimeout(timer);
  }
  if (!stored && Date.now() >= deadline) {
    await stub.abandon({ id });
    return err(408, "busy", { message: "this upload took too long; send it again" });
  }
  // (R2 checks the SHA-256, and the runtime ends a request whose body isn't its Content-Length, so a
  // stored size that differs is not expected; it is still checked, a second line, LIMIT-7FB-4)
  if (!stored || stored.size !== size) {
    await stub.abandon({ id });
    return err(400, "invalid", { message: "the bytes don't match their SHA-256 or their length" });
  }
  const f = await stub.finalize({ account, id, size: stored.size });
  // (not finalized: nothing will own this object, so it goes now; the account's outbox has it too
  // when it can, CORR-5E2-2)
  if ("error" in f && !(testMode(env) && env.SYNC_TEST_NO_WORKER_DELETE)) await env.SHARE_BUCKET!.delete(key).catch(() => {});
  return answer(f, (v) => json(v, 201));
}

/**
 * One verify call (design/tiered-files.md §4.1, step 5): the account object hands out the next chunks' keys and the
 * saved SHA-256 state (and debits the verification budget); this Worker streams those exact objects from R2 in order,
 * through the resumable SHA-256, checking each one's length; then the object checks everything again and saves the
 * new position, or decides.  Nothing here is trusted by the object beyond the bytes it hashed: the captured
 * registration, incarnation, position and keys are compared in its transaction.
 */
async function verifyStep(env: Env, stub: ReturnType<NonNullable<Env["SYNC_ACCOUNT"]>["get"]>, account: string, sha256: string, bind: { account?: string; generation?: number }): Promise<Response> {
  const b = await stub.verifyBegin({ account, sha256, bind });
  if ("error" in b) return answer(b, json);
  if (!("reg" in b.ok)) return json({ state: b.ok.state });
  const step = b.ok;
  // (tests: held here, between the two halves, so a test can change the row or a key meanwhile)
  await gate(env, "verify-stream");
  const h = Sha256.from(step.sha_state);
  let short = false;
  // (the work stops at its slot's end, a margin before it: the object records nothing from a call past its end, a reviewer's
  // #880 SEC 1.  Every R2 get and every pending read is raced with that deadline, and a read is cancelled at it
  // (a reviewer's r2 note).  An R2 get can't be aborted, so a step that stops waits for its get to settle (cancelling its
  // body unread) and only then frees its slot: the slot stays owned while any R2 operation of this call is outstanding
  // (a reviewer's b012addb note); a Worker that died holds none, and its slot is admitted again after the object's hold)
  const deadline = step.until - (testMode(env) ? 200 : 5000);
  const LATE = Symbol("late");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<typeof LATE>((r) => (timer = setTimeout(() => r(LATE), Math.max(0, deadline - Date.now()))));
  const stop = async () => {
    await stub.verifyRelease({ sha256, attempt: step.attempt });
    return err(503, "busy", { message: "this verification step took too long; verify again" });
  };
  // (a get or read that fails leaves nothing outstanding: the step frees its own slot, a reviewer's r4 note)
  const failed = async () => {
    await stub.verifyRelease({ sha256, attempt: step.attempt });
    return err(503, "busy", { message: "a chunk's bytes couldn't be read; try again" });
  };
  try {
    for (const c of step.chunks) {
      if (Date.now() > deadline) return await stop();
      const got = testMode(env) && (gateOn(env, "verify-get-stall") || gateOn(env, "verify-get-fail")) ? stalledGet(env, env.SHARE_BUCKET!.get(c.key)) : env.SHARE_BUCKET!.get(c.key);
      // (the get isn't raced with the deadline: it can't be aborted, and the slot stays owned until it settles, so a
      // step past its deadline answers only then either way; the loop below stops at the deadline before reading)
      let o: Awaited<typeof got>;
      try {
        o = await got;
      } catch {
        return await failed();
      }
      if (!o) {
        await stub.verifyRelease({ sha256, attempt: step.attempt });
        return err(503, "busy", { message: "a chunk's bytes couldn't be read; try again" });
      }
      const raw = o.body as ReadableStream<Uint8Array>;
      const body = testMode(env) ? counting(stallReads(env) ? stalling(raw) : gateOn(env, "verify-read-fail") ? failing(raw) : raw) : raw;
      const reader = body.getReader();
      let n = 0;
      for (;;) {
        if (Date.now() > deadline) {
          await reader.cancel().catch(() => {});
          return await stop();
        }
        let r: ReadableStreamReadResult<Uint8Array> | typeof LATE;
        try {
          r = await Promise.race([reader.read(), expiry]);
        } catch {
          await reader.cancel().catch(() => {});
          return await failed();
        }
        if (r === LATE) {
          await reader.cancel().catch(() => {});
          return await stop();
        }
        if (r.done) break;
        n += r.value.length;
        if (n > c.size) break;
        h.update(r.value);
      }
      if (n !== c.size) {
        await reader.cancel().catch(() => {});
        short = true;
        break;
      }
    }
  } finally {
    clearTimeout(timer);
  }
  const e = await stub.verifyEnd({ account, sha256, reg: step.reg, vinc: step.vinc, mdigest: step.mdigest, attempt: step.attempt, from: step.position, to: step.to, keys: step.chunks.map((c) => c.key), sha_state: h.save(), short, bind });
  if ("error" in e) return answer(e, json);
  if (e.ok.state === "invalid") return err(400, "invalid", { message: "the chunks don't make this file", reason: e.ok.reason });
  return json({ state: e.ok.state, position: e.ok.position, chunks: step.count });
}

/** Tests only: an R2 get that answers only once the "verify-get-stall" gate is cleared (or 30 s pass), as a stalled get. */
async function stalledGet<T>(env: Env, got: Promise<T>): Promise<T> {
  for (let i = 0; gateOn(env, "verify-get-stall") && i < 1500; i++) await new Promise((r) => setTimeout(r, 20));
  if (gateOn(env, "verify-get-fail")) throw new Error("test: the get failed");
  return got;
}
/** Tests only: whether verify's R2 reads stall (the "verify-read-stall" gate), and how many stalled reads were cancelled. */
const stallReads = (env: Env) => testMode(env) && gateOn(env, "verify-read-stall");
export const stallCancels = { n: 0 };
/** Tests only: a body whose first read doesn't answer until it is cancelled (or fails after 30 s), as an R2 read stalled mid-body. */
function stalling(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull: () => new Promise((_, reject) => setTimeout(() => reject(new Error("test: a stalled read gave up")), 30_000)),
    cancel: () => {
      stallCancels.n++;
      body.cancel().catch(() => {});
    },
  });
}
/** Tests only: a body whose first read fails (the "verify-read-fail" gate), as an R2 read that errors mid-body. */
function failing(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull: () => {
      body.cancel().catch(() => {});
      throw new Error("test: the read failed");
    },
  });
}
/** Tests only: the bytes verify's reads delivered, and how many bodies verify cancelled. */
export const verifyIO = { bytes: 0, cancels: 0 };
function counting(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      const r = await reader.read();
      if (r.done) return c.close();
      verifyIO.bytes += r.value.length;
      c.enqueue(r.value);
    },
    cancel: (why) => {
      verifyIO.cancels++;
      return reader.cancel(why).catch(() => {});
    },
  }, { highWaterMark: 0 });
}

/**
 * A signed read on the user-content Worker (§5.4): /p/<key>?exp&sig, for
 * 5 minutes, ranges allowed, as shared files are served: an attachment,
 * nosniff, a sandboxing CSP, private, and CORS for sagebrush.space only.
 *
 * And the opaque form /p/x/<token> (LTI amendment 5 r5 §4.3): the key and
 * etag come only from the decrypted token, the read is bound to that etag
 * by R2 (`onlyIf`), and any failure is 403 or the one 404 below.  It never
 * falls back to the /p/<key> form.
 */
export async function handleSyncFiles(req: Request, env: Env): Promise<Response | null> {
  const url = new URL(req.url);
  const m = url.pathname.match(/^\/p\/(s\/[0-9a-f]{32}\/[0-9a-f]{36})$/);
  const x = m ? null : url.pathname.match(/^\/p\/x\/([A-Za-z0-9_-]*)$/);
  if (!m && !x) return null;
  const base: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "cross-origin",
    "referrer-policy": "no-referrer",
    "cache-control": "private, no-store",
    ...(env.SYNC_SITE_ORIGIN ? { "access-control-allow-origin": env.SYNC_SITE_ORIGIN, vary: "origin", "access-control-expose-headers": "content-length, content-range" } : {}),
  };
  const no = (status: number, text: string) => new Response(text, { status, headers: { ...base, "content-type": "text/plain; charset=utf-8" } });
  // (the per-IP limit is part of the flag here too: without it, no signed read is served, LIMIT-7FB-2)
  if (!env.SYNC_URL_KEY || !env.SHARE_BUCKET || !env.SYNC_FILES_LIMIT) return no(404, "not found");
  // before anything touches R2: one limit per IP, so a reusable URL can't be replayed without bound
  if (!(await env.SYNC_FILES_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success) return no(429, "too many requests");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...base, "access-control-allow-methods": "GET, HEAD", "access-control-allow-headers": "range", "access-control-max-age": "600" } });
  if (req.method !== "GET" && req.method !== "HEAD") return no(405, "method not allowed");
  if (x) return redeemBlobToken(req, env, x[1], base, no);
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  if (!Number.isSafeInteger(exp) || exp < Date.now() || exp > Date.now() + URL_MS + 60_000) return no(403, "this link has expired");
  if (!same(sig, await hmacHex(env.SYNC_URL_KEY, `p\n${m[1]}\n${exp}`))) return no(403, "not a valid link");
  const head = await env.SHARE_BUCKET.head(m[1]);
  if (!head) return no(404, "not found");
  const range = parseRange(req.headers.get("range"), head.size);
  if (range === "bad") return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${head.size}` } });
  const headers = { ...base, "content-type": "application/octet-stream", "content-disposition": "attachment", "accept-ranges": "bytes" };
  if (req.method === "HEAD") return new Response(null, { headers: { ...headers, "content-length": String(head.size) } });
  const o = await env.SHARE_BUCKET.get(m[1], range ? { range } : {});
  if (!o) return no(404, "not found");
  if (range) return new Response(o.body, { status: 206, headers: { ...headers, "content-range": `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`, "content-length": String(range.length) } });
  return new Response(o.body, { headers: { ...headers, "content-length": String(head.size) } });
}

/** /p/x/<token>: the opaque collection-blob read (LTI amendment 5 r5 §4.3). */
async function redeemBlobToken(req: Request, env: Env, token: string, base: Record<string, string>, no: (status: number, text: string) => Response): Promise<Response> {
  const t = await openBlobToken(env.SYNC_URL_KEY!, token, Date.now());
  if ("error" in t) return no(403, t.error === "expired" ? "this link has expired" : "not a valid link");
  const { key, etag } = t.ok;
  const bucket = env.SHARE_BUCKET!;
  // (the head only sizes a range and answers HEAD; the read below is what R2 binds to the etag)
  const head = (await bucket.head(key)) as { size: number; etag?: string } | null;
  if (!head || head.etag !== etag) return no(404, "not found");
  const range = parseRange(req.headers.get("range"), head.size);
  if (range === "bad") return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${head.size}` } });
  const headers = { ...base, "content-type": "application/octet-stream", "content-disposition": "attachment", "accept-ranges": "bytes" };
  if (req.method === "HEAD") return new Response(null, { headers: { ...headers, "content-length": String(head.size) } });
  const o = (await bucket.get(key, { onlyIf: { etagMatches: etag }, ...(range ? { range } : {}) })) as { size: number; body?: ReadableStream } | null;
  // (a failed precondition answers the object without a body: another version, so the same 404)
  if (!o || !o.body) return no(404, "not found");
  if (range) return new Response(o.body, { status: 206, headers: { ...headers, "content-range": `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`, "content-length": String(range.length) } });
  return new Response(o.body, { headers: { ...headers, "content-length": String(head.size) } });
}
