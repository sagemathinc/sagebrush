// Shared collections: the API on sagebrush.space (design/sharing.md).
//
//   GET  /auth/login?return=/path      with AUTH_PROVIDER "workos", sign in with WorkOS AuthKit (code + PKCE);
//                                      &reauth=1: sign in again, recorded as sessions.reauth_ms.  No other
//                                      mode has a sign-in here (404)
//   GET  /auth/callback                WorkOS sends the user back here
//   POST /auth/logout
//   POST /auth/dev                     dev only: a session for a test account
//   GET  /api/share/me                 who you are, your usage and limits, and private_link: whether you may make a
//                                      private link now, "yes", "no" or "unknown" (couldn't be read)
//   GET  /api/share/mine               your collections
//   POST /api/share/first-upload       {title, license, files, attempt} -> {collection, version}: a
//                                      new share, created with its first version (its own path: a
//                                      server from before it answers 404 and creates nothing)
//   POST /api/share/collections        {title} -> {id}: an older page's empty collection, kept for
//                                      now (it is left empty when its upload fails); with files: 400
//   POST /api/share/check              {blobs: [{sha256, size}]} -> {missing}
//   PUT  /api/share/blob/<sha256>      the bytes (R2 checks the hash)
//   POST /api/share/collections/<id>/versions   {title, license, files} -> {version}
//                                      (both also take kind: "private", a link whose files and title were sealed in the
//                                      page: {kind, files} and nothing else.  Only for a paid account: 403
//                                      plan_required; 503 plan_unknown.  A link keeps its kind: 409 other_kind)
//   GET  /api/share/collections/<id>/versions   yours: its versions, oldest first -> {versions: [{hash, created, size, title}]}
//   GET  /api/share/c/<id>[?at=hash]   a collection's (latest) manifest
//   GET  /api/share/held               -> {held: true|false}: whether any share is held back from its readers (503: not known)
//   DELETE /api/share/collections/<id> delete a collection and its files
//   POST /api/share/delete-everything  {confirm: "delete"}: all of yours, after a sign-in of the last minutes (../auth/fresh.ts)
//   POST /api/share/delete-account     {confirm: "delete my account", account}: the account itself and all it has here,
//                                      with WorkOS only, where CLOUD_DELETES is "1", and after a sign-in of the last
//                                      minutes (deleteAccount)
//
// At the signer origin (signer-session-gate-d1.md), only through the site's SignerGate (web/cloud/keys/signer-gate.ts),
// under its context (SignerContext), and only with WorkOS:
//   GET  /auth/login[?return=/path]    always a fresh sign-in (max_age=0), its redirect SIGNER_ORIGIN/auth/callback
//   GET  /auth/callback                makes a 'signer' session: the __Host-sb_signer cookie, an hour idle, 8 hours at most
//   POST /auth/logout                  ends that signer session
//
// How storage stays consistent (D1 and R2 can't share a transaction):
//
// - Every upload is its own R2 object, a/<sha256(account_id)>/<random>, so
//   no object is ever shared between accounts or uploads: deleting one can
//   never remove bytes someone else (or a later upload) relies on.
//   Deduplication is per account (holdings), so nobody can learn whether
//   someone else has a file.
// - Bytes are reserved before they go to R2, by one conditional INSERT that
//   counts the account's files, manifests and other reservations: concurrent
//   uploads can't all pass one check.  Manifests count too.
// - A write that depends on a check made earlier ends in one D1 batch (a
//   transaction) with a guard row that fails, rolling the batch back, if the
//   check no longer holds (the account is being deleted, a file is no longer
//   held, the collection is gone).
// - An R2 object D1 stops referencing goes into the r2_deletes outbox in the
//   same batch, and leaves the outbox only once R2 has deleted it.  An object
//   written to R2 whose D1 write then failed is found from its expired
//   reservation.  So a failure anywhere leaves a state the scheduled job
//   finishes.
// - Deleting an account first marks it deleting (no sessions, no writes, in
//   the same batch that drops its sessions), then deletes its rows, then
//   everything under its R2 prefix.  A deleted account (a purge of kind
//   'admin': its person's own request, or a self-hosted site's command) keeps
//   a tombstone (by hash) so it never signs in again, and its sign-in
//   identities, at WorkOS too, go last.
//
// Files are read from the user-content domain (web/share/files.ts) only
// through a collection: /c/<collection>/<sha256>, for files of its versions.

import { purgeRemotes, remoteDeletes } from "../remote/server.ts";
import { endHostRelay, purgeHostRelay } from "../hostrelay/server.ts";
import { endReading, endReadingOf, purgeHostDrives, readingEnded, readingGoesOn, type HostDriveEnv } from "../hostdrive/server.ts";
import { relaySelf, type HostRelayEnv } from "../hostrelay/tokens.ts";
import { shutOut } from "../billing/block.ts";
import { FREE_STORAGE_BYTES, grantTotals, handleGrantsAdmin } from "./grants.ts";
import { FIRST_STATE, HELD, latestShown, versionAt } from "./shown.ts";
import { domainsValue, freshAfter, NO_SITES, PAID, paidNow } from "./paid.ts";
import { CLASS_RETENTION_S, handleClassesAdmin } from "./classes.ts";
import { purgeFleet } from "../fleet/purge.ts";
import { anyWay, freshCovers, freshRefusal, wayRefusal, wayWorks } from "../auth/fresh.ts";
import { OWNER_PUBLIC } from "../../share/files.ts";
import { authorizeUrl, deleteUser, exchangeCode, refreshSession, revokeSession, sidOf, verifyAccessToken, type WorkosConfig, type WorkosUser } from "../../share/identity/workos.ts";
import { seal, sealKeys, unseal } from "../../share/identity/seal.ts";
import { periods } from "./periods.ts";
// (the signer origin's own pieces, signer-session-gate-d1.md: its cookies, the kind sets every session lookup requires,
// its sign-in's context and its /auth routes. This file calls them at a few points and holds none of their rules)
import { factorOf, freshChoice, FRESH_DEFAULT_MS, grantMs, type FreshChoice, type FreshFactor } from "../auth/fresh-grant.ts";
import { atSignerOrigin, kindsSql, signerOf, PUBLIC_KINDS, readSessionFor, signerNoAccount, SIGNER_ABS_S, SIGNER_IDLE_S, SIGNER_KIND, signerAuth, signerCookie, signerRowsOnly, signerToken, signInOf, stateFits, type KindSet, type SignerContext } from "./signer.ts";

export interface D1Result<T> { results: T[]; meta?: { changes?: number } }
export interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<unknown>>;
}
export interface D1 { prepare(sql: string): D1Stmt; batch(s: D1Stmt[]): Promise<unknown[]> }
export interface R2Obj { size: number; body: ReadableStream }
export interface R2 {
  put(key: string, body: ReadableStream | ArrayBuffer | string, opts?: Record<string, unknown>): Promise<{ size: number } | null>;
  get(key: string, opts?: Record<string, unknown>): Promise<R2Obj | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(keys: string | string[]): Promise<void>;
  list(opts: { prefix: string; limit?: number; cursor?: string }): Promise<{ objects: { key: string; uploaded: Date }[]; truncated: boolean; cursor?: string }>;
}
export interface ShareEnv {
  SHARE_DB?: D1;
  SHARE_BUCKET?: R2;
  /** "on" once migration 0016 (budget_claims) is applied here: a holder (none at present) may then write its claim on the
   *  storage budget (claimsWritable).  Counting claims doesn't depend on it: wherever the table exists, they count */
  BUDGET_CLAIMS?: string;
  /** signs the sign-in state cookie */
  SESSION_KEY?: string;
  /** where shared files are served, the FILES_ORIGIN binding from web/content-domains.mts */
  FILES_ORIGIN?: string;
  /** dev deployments only: "1" enables /auth/dev and default limits */
  SHARE_DEV?: string;
  DEV_AUTH_TOKEN?: string;
  /**
   * "workos": sign-in is WorkOS AuthKit's and accounts are Sagebrush's own; only this mode's sessions count (and
   * /auth/dev's, under DEV's gates).  "local": sessions of kind 'local' only, made by
   * a sign-in this code doesn't have (a deployment's own, outside this repository); limits are DEFAULT_LIMITS or an
   * account_limits row.  Unset (or ""): no sign-in provider at all: no /auth/login, and no session counts but
   * /auth/dev's under DEV's gates (limits: DEV_LIMITS with SHARE_DEV "1", else none).  Any other value: no session
   * counts at all (fail closed).
   */
  AUTH_PROVIDER?: string;
  /** with AUTH_PROVIDER "local": every account's limits unless account_limits has its own row, as JSON
   * {"storage_bytes": n, "max_file_bytes": n}; missing or invalid, no uploads (fail closed) */
  DEFAULT_LIMITS?: string;
  /** with AUTH_PROVIDER "workos": the admins who may make and revoke grants, comma-separated account ids (grants.ts
   * adminSet: parsed exactly, any malformed entry means no admins); kept in the versioned Worker config */
  SAGEBRUSH_ADMINS?: string;
  /** this deployment's name in identity configuration ("id-dev"): no two environments share a key cache */
  AUTH_ENV?: string;
  /** the one origin sign-in runs on (the callback's): a request for another origin is refused */
  AUTH_ORIGIN?: string;
  WORKOS_CLIENT_ID?: string;
  /** the exact issuer this environment's WorkOS tokens carry, established independently */
  WORKOS_ISSUER?: string;
  WORKOS_API_KEY?: string;
  /** "1": the files stored for an account are deleted with it (sync/volume.ts), and so a person can delete their account */
  CLOUD_DELETES?: string;
  /** "1", in DEV only: the account menu offers "Sign out everywhere…" (the route itself is WorkOS mode's, whatever this is) */
  SIGN_OUT_EVERYWHERE?: string;
  /** tests only: WorkOS's API origin */
  WORKOS_API?: string;
  /** tests only (with DEV's gates): a smaller AUTH_STATES_MAX */
  AUTH_STATES_MAX?: string;
  /** the keys that seal WorkOS refresh tokens at rest (web/share/identity/seal.ts): "<version>:<base64>", current first */
  REFRESH_KEYS?: string;
  /** tests only (with DEV's gates): a smaller REVOKE_CAPACITY */
  REVOKE_CAPACITY?: string;
  /**
   * The sync service's account objects, when sync is on here: one storage
   * budget covers both (design/sync-server.md §6.1), so sharing counts the
   * bytes sync has claimed, and asks sync to give back what it doesn't use.
   */
  SYNC_ACCOUNT?: { idFromName(name: string): unknown; get(id: unknown): SyncClaims };
  /** a self-hosted server's only (web/cloud/portable/store-age.ts): while `held` (since when, in ms), the daily jobs delete
   *  no file for the reason that no row names it: the database may be older than the files.  Asked at each run */
  INVENTORY?: { held(): number | null };
}
/** What sharing asks of a sync account object (web/sync/account.ts). */
export interface SyncClaims {
  releaseClaim(a: { account: string }): Promise<{ released: number }>;
  usage(a: { account: string }): Promise<{ files: number; documents: number; claim: number; retention?: { state: string; readonly_since: number | null; purge_after: number | null } } | null>;
}
export interface Ctx { waitUntil(p: Promise<unknown>): void }

export interface Limits { storage_bytes: number; max_file_bytes: number; private_links: boolean; tier?: string }

const DAY = 86400;
const SESSION_DAYS = 30;
/** /auth/dev's (DEV only) shortest and longest session it makes when asked for one (seconds): 5 minutes to 9 hours,
 * the sync fuzz harness's longest run plus its margin (plan-fuzz-F3b A1) */
const DEV_TTL_MIN = 300, DEV_TTL_MAX = 9 * 3600;
/** sessions an account may have at once (the oldest go: a sign-in loop can't pile them up) */
const SESSIONS_MAX = 20;
/** records of finished deletions: how long (collections and self-deletions; account deletions), and at most how many collection records per account */
const DELETION_RECORD_DAYS = 30, ADMIN_RECORD_DAYS = 365, DELETION_RECORDS_MAX = 1000;
/**
 * Deleted shares' receipts kept per account (beside its live ones), newest first: a retry of a deleted
 * share's attempt gets 410 for DELETION_RECORD_DAYS, or until the account has deleted this many newer
 * shares; after either, it makes a new share with a new id (the deleted link stays dead).  So the table
 * holds at most MAX_COLLECTIONS + RETIRED_RECEIPTS_MAX rows per account, however fast shares are made
 * and deleted (the hardening review's S1).
 */
const RETIRED_RECEIPTS_MAX = 1000;
/** the deleted shares' receipts past their days, removed per scheduled run: pages of 500, until none is left or this many */
const RETIRED_RECEIPT_PAGES = 20;
/** how long an upload may take before its reservation is reclaimed */
const RESERVE_SECONDS = 3600;
/** a Worker can't take a request body over 100 MB; larger files will go up in parts */
export const MAX_PUT = 95 * 1024 * 1024;
export const MAX_FILES = 10000;
export const MAX_COLLECTIONS = 1000;
export const MAX_VERSIONS = 1000;
// (a version's byline, as its publisher typed it: at most this many characters)
export const MAX_AUTHOR = 200;
const DEV_LIMITS: Limits = { tier: "dev", storage_bytes: 1 << 30, max_file_bytes: MAX_PUT, private_links: false };
/** Sagebrush's own free plan, with AUTH_PROVIDER "workos" (an account's grants may give more) */
export const FREE_LIMITS: Limits = { tier: "free", storage_bytes: FREE_STORAGE_BYTES, max_file_bytes: MAX_PUT, private_links: false };
/**
 * A WorkOS session's life here (identity plan, sessions):
 * - It ends SESSION_DAYS after it began (abs_expires), whatever else happens; nothing moves that end.
 * - It is good for WORKOS_VALID_S after its last validation (WorkOS's check at sign-in, or a refresh WorkOS accepted).
 *   A request after that first refreshes it with WorkOS, before it is served: WorkOS refusing ends it then.  So while
 *   WorkOS can be asked, a session WorkOS has ended stops working here at its next use, within the hour.
 * - While WorkOS can't be asked, it keeps working until GRACE_S after its last validation (never after a failed
 *   attempt), then answers "unavailable" (its row and the user's work are kept: signing in again can't help then).
 *   A failed attempt isn't retried for REFRESH_RETRY_S.  A local sign-out, sign-out everywhere or disable ends it at
 *   once, grace or not.  A refresh WorkOS answered whose access token can't be verified yet counts as a failed
 *   attempt, but keeps WorkOS's replacement refresh token (the old one is spent), unverified until the next refresh.
 */
const WORKOS_VALID_S = 3600;
const GRACE_S = 24 * 3600;
const REFRESH_RETRY_S = 60;
/**
 * Every WorkOS session must be revocable: pending exchanges + sessions holding a provider sid + revoke outbox rows
 * never exceed REVOKE_CAPACITY.  A sign-in reserves its slot before its code is sent to WorkOS (at capacity it is
 * refused and WorkOS is never asked); every later move (a session made, ended, evicted, swept) turns a slot into
 * another in the same batch, so local revocation always fits.  A pending exchange lasts PENDING_S; one that never
 * finished is kept as an outbox row whose sid is unknown.  A queued revoke is tried REVOKE_ATTEMPTS times, with
 * backoff, then kept (exhausted) until an admin resolves it: an obligation is never dropped.
 */
const REVOKE_CAPACITY = 100_000;
const PENDING_S = 120;
const REVOKE_ATTEMPTS = 8;
/** D1's clock in milliseconds: sign-in attempts' starts and the sign-out-everywhere barrier are on this one clock */
const D1_NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const SLOTS_USED = "((SELECT COUNT(*) FROM pending_exchanges) + (SELECT COUNT(*) FROM sessions WHERE provider_sid IS NOT NULL) + (SELECT COUNT(*) FROM revoke_outbox))";
const HEX64 = /^[0-9a-f]{64}$/;

const now = () => Math.floor(Date.now() / 1000);
const enc = new TextEncoder();

// (every JSON body is typed and nosniff, so a same-origin <script src> can't run it: security audit G-3a)
const NOSNIFF = { "x-content-type-options": "nosniff" } as const;
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers, ...NOSNIFF } });
const err = (status: number, error: string) => json({ error }, status);

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const b = typeof data === "string" ? enc.encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", b));
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function newId(): string {
  const a = "abcdefghijklmnopqrstuvwxyz234567";
  return [...random(12)].map((x) => a[x & 31]).join("");
}
/** An account's R2 prefix: by hash, so a tombstone (a hash) still finds it. */
const prefixOf = async (account: string) => `a/${(await sha256Hex("sagebrush-account\n" + account)).slice(0, 32)}/`;
export const accountHash = (account: string) => sha256Hex("sagebrush-account\n" + account);
const newKey = async (account: string) => (await prefixOf(account)) + b64url(random(18));

export async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
/** equal strings, in time independent of where they differ */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** JSON with sorted keys and no spaces: a manifest's hash is the hash of this */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** A file's path in a collection: relative, plain segments, no "..". */
export function validPath(p: unknown): p is string {
  if (typeof p !== "string" || p.length === 0 || p.length > 512) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(p)) return false;
  return p.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

function cookies(req: Request): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) m.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return m;
}
const SESSION = "__Host-sb_session";
/** A session token as this site makes it: 32 random bytes, base64url without padding (43 characters). */
export const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const OAUTH = "__Host-sb_oauth";
const cookie = (name: string, value: string, maxAge: number) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

/**
 * A path on this site to go back to after signing in, never another site:
 * parsed against this origin (as a browser would resolve it: tabs and
 * newlines removed, \ as /), accepted only if it stays on it.
 */
export function returnPath(p: string | null, origin: string): string {
  if (!p || p.length > 1000 || /[\u0000- \u007f\\]/.test(p) || !p.startsWith("/") || p.startsWith("//")) return "/";
  try {
    const u = new URL(p, origin);
    // (and checked again as normalized: /%2e%2e//host is //host, another site, SEC-SHARE-1)
    // (a quick link's cells, a z= or c= fragment, and an agent outside's, a host's pairing or a private link's key are never kept, as signInUrl drops them in the page: not in the state
    // cookie, nor in the redirect back)
    const out = u.pathname + u.search + (/[zc]=[\w-]|[#&](?:outside|code|pair|k)=/.test(u.hash) ? "" : u.hash);
    return u.origin === origin && out.startsWith("/") && !out.startsWith("//") ? out : "/";
  } catch {
    return "/";
  }
}

const ph = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `?${i + from}`).join(",");
/** Statements of a batch that fail it (rolling it back) unless `cond` (SQL) holds. */
const guard = (db: D1, cond: string, ...binds: unknown[]) => [
  db.prepare(`INSERT INTO guard (x) SELECT CASE WHEN ${cond} THEN 1 ELSE NULL END`).bind(...binds),
  db.prepare("DELETE FROM guard"),
];
/**
 * Who a request is: the account, and the session it authenticated with.
 * Every write checks, inside its transaction, that this exact session still
 * exists for an account not being deleted (live()): purge drops the sessions
 * first, so a request already past its first check can't write afterwards.
 */
interface Who { id: string; session: string }
const LIVE = "EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?3 AND a.deleting IS NULL)";
const live = (db: D1, who: Who) => guard(db, LIVE, who.id, who.session, now());
/** Whether `who`'s session is still live, outside any transaction: what a failed guarded write is answered by. */
export const isLive = async (db: D1, who: Who) => (await db.prepare(`SELECT ${LIVE} AS x`).bind(who.id, who.session, now()).first<{ x: number }>())?.x === 1;

// ---- sessions

/**
 * "Last active" (admin-visibility-plan r1d §5): the UTC hour an authenticated request fell in, in seconds (a
 * multiple of 3600), never the exact time.  Written at most once an hour per account, after the response (never
 * awaited: a failed write fails no request), and only while the exact session the request carried is still live
 * for the same account, not being deleted, checked in the UPDATE itself: a purge drops every session in the batch
 * that marks the account deleting, so a write queued before a purge writes nothing after it, a self-purge's end
 * (deleting NULL again) included.
 */
const TOUCH = "UPDATE accounts SET last_active = ?3 WHERE account_id = ?1 AND deleting IS NULL AND (last_active IS NULL OR last_active < ?3) AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)";
/** the clock last_active's hour comes from (milliseconds); only the test entries replace it, by setTouchClock */
let touchClock = () => Date.now();
/** Tests only (web/site/test-admin-entry.ts, web/sync/test-entry.ts): the hour's clock, and a hold on the write. */
export function setTouchClock(f: () => number): void {
  touchClock = f;
}
let touchHeld = false;
export function holdTouch(on: boolean): void {
  touchHeld = on;
}
/**
 * Active users (active-users plan r2 §1.1, the country addendum r2): the account's activity counted once per UTC day.
 * A1 adds the account to today's row only while last_active is still before today (so only the day's first touch
 * counts), its week and month flags from the old last_active against the ISO week's and the month's starts; A1C is the
 * same count by the request's country, under the same WHERE; both run before A2 (TOUCH) moves last_active, in one
 * batch (one transaction), with the same exact-session and deleting guards.  ?1 account, ?2 session hash, ?3 the
 * hour (A2's), ?4 now (s), ?5 the day, ?6 its ISO week's start, ?7 its month's start, ?8 its start, ?9 the country.
 */
const A1_FROM = `FROM accounts a
WHERE a.account_id = ?1 AND a.deleting IS NULL AND (a.last_active IS NULL OR a.last_active < ?8)
  AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1 AND s.expires > ?4)`;
const A1_ON = `DO UPDATE SET first_day = first_day + 1, first_week = first_week + excluded.first_week, first_month = first_month + excluded.first_month`;
const A1 = `INSERT INTO activity_days (day, population, client, first_day, first_week, first_month)
SELECT ?5, 'account', 'all', 1, (a.last_active IS NULL OR a.last_active < ?6), (a.last_active IS NULL OR a.last_active < ?7)
${A1_FROM}
ON CONFLICT (day, population, client) ${A1_ON}`;
const A1C = `INSERT INTO activity_country_days (day, population, country, first_day, first_week, first_month)
SELECT ?5, 'account', ?9, 1, (a.last_active IS NULL OR a.last_active < ?6), (a.last_active IS NULL OR a.last_active < ?7)
${A1_FROM}
ON CONFLICT (day, population, country) ${A1_ON}`;
/** A request's country, for the aggregate counts only (country addendum r2 §1): request.cf's two upper-case letters
 * except XX, else "other" (T1, missing, anything else).  Read from request.cf only, never a header; never stored with
 * an id or an IP. */
export function country(req: Request): string {
  const c = (req as { cf?: { country?: unknown } }).cf?.country;
  return typeof c === "string" && /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : "other";
}
/** A1, A1C and A2 for one account and session, at `ms` (the touch clock): one batch, so one transaction. */
export function activityBatch(db: D1, id: string, session: string, ms: number, cty: string) {
  const h = hourOf(ms), p = periods(Math.floor(ms / 1000)), t = now();
  return [
    db.prepare(A1).bind(id, session, h, t, p.day, p.weekStart, p.monthStart, p.dayStart),
    db.prepare(A1C).bind(id, session, h, t, p.day, p.weekStart, p.monthStart, p.dayStart, cty),
    db.prepare(TOUCH).bind(id, session, h, t),
  ];
}
/** The touch clock now (milliseconds): the activity day's clock (tests set it with setTouchClock) */
export const touchNow = () => touchClock();
/** Tests only: the rows the writes changed, summed (two requests released together must change one) */
export const touchStats = { changes: 0, failed: 0 };
export const hourOf = (ms: number) => { const t = Math.floor(ms / 1000); return t - (t % 3600); };
function touch(env: ShareEnv, ctx: Ctx | undefined, id: string, session: string, last: number | null, cty: string): void {
  const ms = touchClock(), h = hourOf(ms);
  if (!ctx || (last !== null && last >= h)) return;
  ctx.waitUntil((async () => {
    // (tests only: the write waits, polling, as a promise resolved from another request can't be awaited here)
    while (touchHeld) await new Promise((r) => setTimeout(r, 20));
    // (A1 and A1C count the day's first touch; A2, the last, moves last_active: its changes are the touch's)
    const rs = await env.SHARE_DB!.batch(activityBatch(env.SHARE_DB!, id, session, ms, cty));
    touchStats.changes += rs[rs.length - 1].meta?.changes ?? 0;
  })().catch(() => { touchStats.failed++; }));
}

/**
 * The sessions a lookup accepts, as SQL (?2: now, as readSession binds it): `set`'s (signer.ts kindsSql: SIGNER_KINDS,
 * the signer's 'signer' rows alone; PUBLIC_KINDS, the public path's, below, never 'signer').  The public path's are only
 * its own mode's kinds (a WorkOS sign-in's only with WorkOS; never an old 'legacy' row, which no mode makes now),
 * /auth/dev's only while DEV's gates are configured, and never one whose account is disabled or that is past its
 * absolute end.
 */
function sessionKinds(env: ShareEnv, set: KindSet): string {
  // (an unknown provider name accepts no session at all, never a fallback to another mode's)
  if (!knownProvider(env)) return " AND 0";
  return kindsSql(set, {
    workos: workosMode(env),
    publicKinds: () => {
      const dev = devGates(env);
      // (a 'local' row is valid only whole: a bounded idle limit, its last activity and an absolute end, so its expires
      // is the idle check; a partial or invalid row counts as no session)
      if (localMode(env)) return LOCAL_KINDS;
      // (with no AUTH_PROVIDER, there is no sign-in: only /auth/dev's sessions, under DEV's gates, else none)
      const k = workosMode(env) ? (dev ? "'workos', 'dev'" : "'workos'") : dev ? "'dev'" : null;
      return k ? ` AND s.kind IN (${k}) AND a.disabled IS NULL AND (s.abs_expires IS NULL OR s.abs_expires > ?2)` : " AND 0";
    },
  });
}
/** DEV's test sign-in, /auth/dev: on only with both of its gates, never with AUTH_PROVIDER "local" or an unknown one;
 * its sessions count only while they are on */
const devGates = (env: ShareEnv) => env.SHARE_DEV === "1" && !!env.DEV_AUTH_TOKEN && knownProvider(env) && !localMode(env);
/** AUTH_PROVIDER "local": sessions of kind 'local', made outside this code (see ShareEnv.AUTH_PROVIDER) */
export const localMode = (env: ShareEnv) => env.AUTH_PROVIDER === "local";
/** unset (no sign-in provider: /auth/dev's sessions alone, under DEV's gates), "workos" or "local"; anything else is no
 * mode: nothing counts */
const knownProvider = (env: ShareEnv) => env.AUTH_PROVIDER === undefined || env.AUTH_PROVIDER === "" || env.AUTH_PROVIDER === "workos" || localMode(env);

export type SessionResult =
  | { kind: "ok"; id: string; session: string; expires: number; created: number; reauthMs: number | null; freshUntil: number | null; sessionKind: string }
  | { kind: "none" }
  | { kind: "unavailable" };

/**
 * The session a request carries, with its expiry and when it was made (seconds), for the sync service
 * (web/sync/server.ts), which authenticates exactly as sharing does, and the admin page (web/site/src/admin).
 * With `ctx`, the request's activity counts toward last_active.  Fails closed: a session that is "unavailable"
 * (see sessionResult) is none here; a caller that can say "retry" uses sessionResult.
 */
export async function sessionOf(req: Request, env: ShareEnv, ctx?: Ctx): Promise<{ id: string; session: string; expires: number; created: number; kind: string; reauthMs: number | null; freshUntil: number | null } | null> {
  const r = await sessionResult(req, env, ctx);
  return r.kind === "ok" ? { id: r.id, session: r.session, expires: r.expires, created: r.created, kind: r.sessionKind, reauthMs: r.reauthMs, freshUntil: r.freshUntil } : null;
}

export interface SessionRow {
  account_id: string; expires: number; created: number; last_active: number | null; kind: string;
  validated: number | null; abs_expires: number | null; refresh_ct: string | null; key_version: string | null;
  refresh_failed: number | null; identity_id: string | null; provider_sid: string | null; generation: number;
  agen: number; subject: string | null; idle_s: number | null; last_used: number | null; reauth_ms: number | null;
  fresh_until: number | null; fresh_factor: string | null;
}
const SESSION_ROW = `SELECT s.account_id, s.expires, s.created, a.last_active, s.kind, s.validated, s.abs_expires, s.refresh_ct, s.key_version, s.idle_s, s.last_used,
  s.reauth_ms, s.fresh_until, s.fresh_factor, s.refresh_failed, s.identity_id, s.provider_sid, s.generation, a.generation AS agen, i.subject
  FROM sessions s JOIN accounts a ON a.account_id = s.account_id LEFT JOIN identities i ON i.identity_id = s.identity_id`;

/**
 * THE session lookup (B2): the one place the sessions table is read to learn whose a token is.  The row for token hash
 * `hash`, of an account not being deleted, unexpired unless a WorkOS row (whose hour is decided by refreshing), and of a
 * kind `kinds` accepts: required, and every caller names one of signer.ts's two sets
 * (web/cloud/keys/test-session-lookup-census.mjs).  Every other read of sessions either writes, or re-checks a session this one
 * already resolved, by its hash and its account together.
 */
export async function readSession(env: ShareEnv, hash: string, kinds: KindSet): Promise<SessionRow | null> {
  return env.SHARE_DB!.prepare(`${SESSION_ROW} WHERE s.token_hash = ?1 AND (s.kind = 'workos' OR s.expires > ?2) AND a.deleting IS NULL${sessionKinds(env, kinds)}`).bind(hash, now()).first<SessionRow>();
}

/**
 * The session a request carries.  A WorkOS session last validated WORKOS_VALID_S ago or more is refreshed with WorkOS
 * first (see WORKOS_VALID_S): "ok" once WorkOS accepts, or while WorkOS can't be asked and it is within its grace;
 * "none" when WorkOS refuses (the session is then ended) or there is no session; "unavailable" past the grace.
 * With `signer` (SignerGate's context only), the signer session instead: the signer's own cookie, a 'signer' row
 * (signer.ts readSessionFor), which is never refreshed (its sign-in was a fresh one, at most SIGNER_ABS_S ago) and whose idle limit
 * moves as any.  Each path reads its own cookie and no other, so neither one's cookie is a session on the other.
 */
export async function sessionResult(req: Request, env: ShareEnv, ctx?: Ctx, given?: SignerContext): Promise<SessionResult> {
  // (a signer context only if SignerGate minted it; anything else is the public path)
  const signer = signerOf(given);
  // (under the signer context, only a request at SIGNER_ORIGIN, as SignerGate rebuilds it: G4)
  if (signer && !atSignerOrigin(req, signer)) return { kind: "none" };
  const tok = signer ? signerToken(req) : cookies(req).get(SESSION);
  // (a token not of the shape this site makes is none, before any hash or D1 read: the sync service's failure
  // limit counts it with no database work)
  if (!tok || !SESSION_TOKEN.test(tok) || !env.SHARE_DB) return { kind: "none" };
  const session = await sha256Hex(tok);
  // (a WorkOS row past its hour is still read: whether it may be used is decided below, by refreshing)
  // (which kinds count is signer.ts's to say: the signer's 'signer' rows under its context, else the public path's)
  const read = () => readSessionFor(env, session, signer);
  let row = await read();
  // (every decision is made on a row read now and on the clock now: after any await (a refresh, its D1 writes) the
  // row is read again and decided afresh, so a grace or an absolute end that passed meanwhile is never let through)
  let usable = !!row && row.kind !== "workos";
  for (let pass = 0; row && !usable && pass < 3; pass++) {
    const d = decide(row, now());
    if (d === "ok") {
      usable = true;
      break;
    }
    if (d !== "refresh") return { kind: d };
    const out = await refreshOnce(env, session, row);
    if (out === "refused") return { kind: "none" };
    row = await read();
  }
  if (!row) return { kind: "none" };
  if (!usable && decide(row, now()) !== "ok") return { kind: row.kind === "workos" && now() < (row.abs_expires ?? 0) ? "unavailable" : "none" };
  touch(env, ctx, row.account_id, session, row.last_active, country(req));
  // (a session with an idle limit: this request is its holder's activity, which moves its end; the end returned is the
  // stored one after the touch, read again with this mode's whole check when another touch won)
  let expires = row.expires;
  if (row.idle_s !== null) {
    const t = await touchIdle(env.SHARE_DB!, session, row);
    if (t.won) expires = t.expires;
    else if (t.raced) {
      const again = await read();
      if (!again) return { kind: "none" };
      expires = again.expires;
    }
    // (decided afresh after the await, on the clock now: a touch that took long, or failed, never lets a request
    // through past the session's stored end)
    if (!(expires > now())) return { kind: "none" };
  }
  return { kind: "ok", id: row.account_id, session, expires, created: row.created, reauthMs: row.reauth_ms, freshUntil: row.fresh_until, sessionKind: row.kind };
}

/** How often a session with an idle limit records its holder's activity (seconds): at most once an hour, and always
 * well inside its limit (half of it), so a holder active at least that often, whose touches succeed, keeps the session
 * until its absolute end (abs_expires), which no touch moves */
export const IDLE_TOUCH_S = 3600;
/** The idle limits a 'local' session may carry (seconds): 10 minutes to 90 days */
export const IDLE_MIN_S = 600, IDLE_MAX_S = 90 * 86400;
/** The public path's sessions with AUTH_PROVIDER "local" (sessionKinds; PUBLIC_KINDS adds its refusal of 'signer'), as
 * SQL (?2: now): a 'local' row valid only whole. The portable server's own store keeps the same text (its CORE_LOCAL,
 * compared with this one by its auth-machine test). */
export const LOCAL_KINDS = ` AND s.kind = 'local' AND s.idle_s >= ${IDLE_MIN_S} AND s.idle_s <= ${IDLE_MAX_S} AND s.last_used IS NOT NULL AND s.last_used <= ?2 AND s.abs_expires IS NOT NULL AND s.expires <= s.abs_expires AND s.expires <= s.last_used + s.idle_s AND a.disabled IS NULL AND s.abs_expires > ?2`;
export const touchEvery = (idle_s: number) => Math.min(IDLE_TOUCH_S, Math.max(1, Math.floor(idle_s / 2)));
/**
 * A session with an idle limit (sessions.idle_s, set by whoever made it) keeps `expires` at
 * MIN(abs_expires, last_used + idle_s), so every check of `expires` is also its idle check.  Its holder's activity (a
 * request it authenticates, here; a message on one of its sync sockets is planned to be the other, not yet a caller)
 * moves last_used, at most once every touchEvery(idle_s), in a compare-and-set: two concurrent touches write once, and
 * nothing else (another session, a timer) ever moves it.  The session's end, as stored after the touch (seconds).
 */
export async function touchIdle(db: D1, session: string, row: { idle_s: number | null; last_used: number | null; expires: number }): Promise<{ won: boolean; raced: boolean; expires: number }> {
  const t = now();
  if (row.idle_s === null || !Number.isSafeInteger(row.idle_s) || row.idle_s <= 0 || (row.last_used ?? 0) > t - touchEvery(row.idle_s)) return { won: false, raced: false, expires: row.expires };
  try {
    const r = await db.prepare(`UPDATE sessions SET last_used = ?2, expires = MIN(abs_expires, ?2 + idle_s) WHERE token_hash = ?1 AND idle_s >= ${IDLE_MIN_S} AND idle_s <= ${IDLE_MAX_S} AND last_used IS ?3 AND last_used <= ?2 AND abs_expires IS NOT NULL AND expires > ?2 AND expires <= abs_expires AND expires <= last_used + idle_s RETURNING expires`).bind(session, t, row.last_used).first<{ expires: number }>();
    // (lost: another touch won the compare-and-set, or the session ended meanwhile; the caller reads the row again,
    // with its whole check, and uses what is stored)
    return r ? { won: true, raced: false, expires: r.expires } : { won: false, raced: true, expires: row.expires };
  } catch {
    // (a touch that failed extends nothing: the stored end is still the one before it)
    return { won: false, raced: false, expires: row.expires };
  }
}

/**
 * The session a sign-out names, read as it is, without refreshing: a sign-out is decided locally and never asks WorkOS
 * (the sync service records its socket revocation with this before the session goes).
 */
export async function sessionForSignOut(req: Request, env: ShareEnv): Promise<{ id: string; session: string; reauthMs: number | null; factor: string | null } | null> {
  const tok = cookies(req).get(SESSION);
  if (!tok || !env.SHARE_DB) return null;
  const session = await sha256Hex(tok);
  const row = await readSession(env, session, PUBLIC_KINDS);
  return row ? { id: row.account_id, session, reauthMs: row.reauth_ms, factor: row.fresh_factor } : null;
}

/**
 * What a WorkOS session row allows at time t: "ok" inside its validation hour, or within its grace after a refresh
 * failed for want of WorkOS less than REFRESH_RETRY_S ago; "refresh" when WorkOS should be asked now; "unavailable"
 * past its grace while WorkOS was just found unreachable; "none" at its absolute end.
 */
function decide(row: SessionRow, t: number): "ok" | "refresh" | "unavailable" | "none" {
  if (row.abs_expires === null || row.abs_expires <= t) return "none";
  const validated = row.validated ?? 0;
  if (validated + WORKOS_VALID_S > t && row.expires > t) return "ok";
  if (row.refresh_failed !== null && t - row.refresh_failed < REFRESH_RETRY_S) return t < validated + GRACE_S ? "ok" : "unavailable";
  return "refresh";
}

type RefreshOutcome = "ok" | "refused" | "unavailable" | "raced";
/** one refresh at a time per session in this isolate: concurrent requests share it (across isolates, the fence below) */
const refreshing = new Map<string, Promise<RefreshOutcome>>();
function refreshOnce(env: ShareEnv, session: string, row: SessionRow): Promise<RefreshOutcome> {
  let p = refreshing.get(session);
  if (!p) {
    p = refreshSessionRow(env, session, row).finally(() => refreshing.delete(session));
    refreshing.set(session, p);
  }
  return p;
}

/**
 * The fence every refresh outcome is written under: the row still exists with exactly the refresh token this attempt
 * started from, its generation and its account's are unchanged, the account isn't disabled or being deleted, and its
 * absolute end hasn't passed.  So a refresh that lost a race, or that finishes after a sign-out, sign-out everywhere
 * or disable, changes nothing (and can't recreate the row), and a stale refusal for a rotated-away token never ends
 * the session that rotated it.  ?1 token hash, ?2 refresh_ct, ?3 generation, ?4 account, ?5 account generation, ?6 now
 * (taken when the write is made, after every await), ?7 key_version.
 */
const REFRESH_FENCE = "token_hash = ?1 AND refresh_ct IS ?2 AND key_version IS ?7 AND generation = ?3 AND abs_expires > ?6 AND EXISTS (SELECT 1 FROM accounts WHERE account_id = ?4 AND generation = ?5 AND disabled IS NULL AND deleting IS NULL)";

async function refreshSessionRow(env: ShareEnv, session: string, row: SessionRow): Promise<RefreshOutcome> {
  const c = workosConfig(env);
  const keys = await sealKeys(env.REFRESH_KEYS);
  const db = env.SHARE_DB!;
  // (the fence's values, with the clock read when each write is made)
  const fence = () => [session, row.refresh_ct, row.generation, row.account_id, row.agen, now(), row.key_version] as const;
  // (WorkOS can't be asked from here at all: as an outage, never as a refusal)
  if (!c || !keys) return markUnavailable(db, fence, row);
  const ctxSeal = { env: c.env, identity: row.identity_id ?? "", session };
  const plain = await unseal(keys, ctxSeal, row.key_version, row.refresh_ct);
  // (its key retired, or the sealed token doesn't open in this row: the session can't be kept valid, so it ends)
  if (plain === null) return endFenced(db, fence, "refresh-key");
  // (this answer's place among the identity's email observations, taken before WorkOS is asked; without one, as an
  // outage: the stored address stays as it is)
  const ticket = await emailTicket(db);
  if (ticket === null) return markUnavailable(db, fence, row);
  const r = await refreshSession(c, plain);
  if (!r.ok) return r.kind === "refused" ? endFenced(db, fence, "refused") : markUnavailable(db, fence, row);
  const v = await verifyAccessToken(c, r.accessToken);
  if (!v.ok && v.kind !== "unavailable") return endFenced(db, fence, "refresh-invalid");
  // (a refresh never moves a session to another identity, or onto another WorkOS session)
  if (v.ok && (v.subject !== row.subject || v.sid !== row.provider_sid)) return endFenced(db, fence, "refresh-mismatch");
  const sealed = await seal(keys, ctxSeal, r.refreshToken);
  // (WorkOS rotated the token but its answer can't be checked yet: the old token is spent, so the replacement is kept,
  // as an outage, and checked at the next refresh before anything moves)
  if (!v.ok) return keepUnverified(db, fence, sealed);
  // (the identity's verified email, as this refresh's answer gives it for this very subject: anything else, a missing,
  // unverified or malformed address or another user's, clears it.  Updated on a successful fenced refresh, in the same
  // batch and only if the session update took, and only if no newer answer (a later ticket) was written already; an
  // outage leaves the stored address unchanged)
  const t = now();
  const rs = await db.batch([
    db.prepare(`UPDATE sessions SET refresh_ct = ?8, key_version = ?9, validated = ?6, expires = MIN(?6 + ${WORKOS_VALID_S}, abs_expires), refresh_failed = NULL WHERE ${REFRESH_FENCE}`).bind(session, row.refresh_ct, row.generation, row.account_id, row.agen, t, row.key_version, sealed.ct, sealed.version),
    db.prepare(`UPDATE identities SET email = ?3, email_at = ?4, email_obs = ?7 WHERE identity_id = ?1 AND subject = ?2 AND ${emailNewer(7)} AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?5 AND identity_id = ?1 AND refresh_ct = ?6 AND validated = ?4)`).bind(row.identity_id, v.subject, verifiedEmail(r.user, v.subject), t, session, sealed.ct, ticket),
  ]);
  return Number((rs[0] as D1Result<unknown>).meta?.changes ?? 0) === 1 ? "ok" : "raced";
}

/** WorkOS couldn't be asked: the session may be used until its grace ends; validated never moves. */
async function markUnavailable(db: D1, fence: () => readonly unknown[], _row: SessionRow): Promise<RefreshOutcome> {
  const res = await db.prepare(`UPDATE sessions SET refresh_failed = ?6, expires = MIN(COALESCE(validated, 0) + ${GRACE_S}, abs_expires) WHERE ${REFRESH_FENCE}`).bind(...fence()).run();
  return Number(res.meta?.changes ?? 0) === 1 ? "unavailable" : "raced";
}

/**
 * A refresh WorkOS answered whose access token can't be verified yet (its keys unreachable): as markUnavailable, plus
 * the replacement refresh token, since WorkOS refuses the spent one after its short reuse window.  validated, the
 * email and the identity don't move: the next refresh verifies the token this one leads to before any of them do.
 */
async function keepUnverified(db: D1, fence: () => readonly unknown[], sealed: Awaited<ReturnType<typeof seal>>): Promise<RefreshOutcome> {
  const res = await db.prepare(`UPDATE sessions SET refresh_ct = ?8, key_version = ?9, refresh_failed = ?6, expires = MIN(COALESCE(validated, 0) + ${GRACE_S}, abs_expires) WHERE ${REFRESH_FENCE}`).bind(...fence(), sealed.ct, sealed.version).run();
  return Number(res.meta?.changes ?? 0) === 1 ? "unavailable" : "raced";
}

/** The session ends, under the fence, its WorkOS session queued for revoking in the same batch. */
async function endFenced(db: D1, fence: () => readonly unknown[], reason: string): Promise<RefreshOutcome> {
  const f = fence();
  const rs = await db.batch([
    db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT provider_sid, account_id, ?8, ?6, ?6 FROM sessions WHERE provider_sid IS NOT NULL AND ${REFRESH_FENCE}`).bind(...f, reason),
    db.prepare(`DELETE FROM admin_grants WHERE session IN (SELECT token_hash FROM sessions WHERE ${REFRESH_FENCE})`).bind(...f),
    db.prepare(`DELETE FROM sessions WHERE ${REFRESH_FENCE}`).bind(...f),
  ]);
  return Number((rs[2] as D1Result<unknown>).meta?.changes ?? 0) === 1 ? "refused" : "raced";
}

/** A session cookie, and when it ends, or null if the account is being deleted or was deleted (a tombstone).
 * `ttl` (seconds): SESSION_DAYS unless given (only /auth/dev, on DEV, gives one). */
async function startSession(env: ShareEnv, who: { account_id: string; email?: string; name?: string }, ttl = SESSION_DAYS * DAY, ident?: SessionIdentity): Promise<{ cookie: string; expires: number; hash: string } | null> {
  const db = env.SHARE_DB!;
  const token = b64url(random(32));
  const t = now();
  const h = await accountHash(who.account_id);
  const hash = await sha256Hex(token);
  // (a session needs its identity: with WorkOS, a WorkOS sign-in's or /auth/dev's; otherwise /auth/dev's alone)
  if (!ident) return null;
  if (workosMode(env)) return startIdentitySession(env, who.account_id, ttl, ident, token, hash, h, t);
  if (ident.kind !== "dev") return null;
  try {
    await db.batch([
      ...guard(db, `NOT EXISTS (SELECT 1 FROM tombstones WHERE account_hash = ?1) AND NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2 AND deleting IS NOT NULL)`, h, who.account_id),
      // (active users, r2 §1.1: a new account counts on its day, only while no account row exists yet)
      db.prepare("INSERT INTO activity_days (day, population, client, new_accounts) SELECT ?1, 'account', 'all', 1 WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2) ON CONFLICT (day, population, client) DO UPDATE SET new_accounts = new_accounts + 1").bind(periods(Math.floor(touchClock() / 1000)).day, who.account_id),
      db.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(account_id) DO UPDATE SET email = ?2, name = ?3, last_login = ?4").bind(who.account_id, who.email ?? null, who.name ?? null, t),
      // (only /auth/dev (DEV only) makes a session here, its reauth_ms now; with no identity, none is made)
      db.prepare(`INSERT INTO sessions (token_hash, account_id, created, expires, kind, reauth_ms, fresh_until, fresh_ms, fresh_factor) VALUES (?1, ?2, ?3, ?4, 'dev', ${D1_NOW_MS}, MIN(${D1_NOW_MS} + ${FRESH_DEFAULT_MS}, ?4 * 1000), ${FRESH_DEFAULT_MS}, 'other')`).bind(hash, who.account_id, t, t + ttl),
      // (at most SESSIONS_MAX per account: the oldest go, HARD-SHARE-3.  Not through the onSessionsEnded hooks: it's the
      // account's own new sign-in, and an evicted session is gone from D1, so it opens nothing new and its sync sockets end
      // at their next recheck)
      db.prepare("DELETE FROM sessions WHERE account_id = ?1 AND rowid NOT IN (SELECT rowid FROM sessions WHERE account_id = ?1 ORDER BY created DESC, rowid DESC LIMIT ?2)").bind(who.account_id, SESSIONS_MAX),
    ]);
  } catch {
    return null;
  }
  return { cookie: cookie(SESSION, token, ttl), expires: t + ttl, hash };
}

/**
 * A session's identity, with AUTH_PROVIDER "workos": a WorkOS sign-in's, or /auth/dev's (DEV only).  A WorkOS one
 * carries its refresh token (sealed here, bound to the new session), when its attempt started (D1 ms, for the
 * sign-out-everywhere barrier) and the slot its callback reserved (pending_exchanges), which becomes the session.
 * `reauthUntil` (D1 ms): for a re-authentication (see reauthUntil), the last moment its session may record one.
 * `signerSession`: a sign-in at the signer origin (SignerGate's context), whose session is a 'signer' one.
 */
type SessionIdentity = { kind: "workos"; identity_id: string; sid: string; refreshToken: string; started: number; pending: string; email: string | null; ticket: number; reauthUntil: number | null; fresh: FreshGrant; signerSession?: true } | { kind: "dev" };
/** A re-authentication's grant as its callback decides it: the ms it gets, how the person signed in, and the browser. */
type FreshGrant = { ms: number; factor: FreshFactor; ua: string | null };
/** The grant of a callback: the signed state's asked-for duration (none or not a choice: the default), as the sign-in's
 * method allows (fresh-grant.ts grantMs). It counts only for a re-authentication's session (the INSERTs' CASE). */
function freshOf(asked: unknown, method: string | null, req: Request): FreshGrant {
  const choice: FreshChoice = (typeof asked === "string" && freshChoice(asked)) || "default";
  const factor = factorOf(method);
  const ua = req.headers.get("user-agent");
  return { ms: grantMs(choice, factor), factor, ua: ua ? ua.slice(0, 80) : null };
}
/** The SQL of a new session's fresh-auth columns, given its reauth_ms expression `r`, the grant's ms, factor and UA
 * parameters and its absolute end (seconds): fresh_until, fresh_ms, fresh_factor, fresh_ua, each NULL without a
 * re-authentication, and fresh_until never past the session's own end. */
const freshCols = (r: string, ms: string, factor: string, ua: string, absS: string) =>
  `CASE WHEN (${r}) IS NOT NULL THEN MIN((${r}) + ${ms}, ${absS} * 1000) END, CASE WHEN (${r}) IS NOT NULL THEN ${ms} END, CASE WHEN (${r}) IS NOT NULL THEN ${factor} END, CASE WHEN (${r}) IS NOT NULL THEN ${ua} END`;

/** The address to store for the identity of a verified token's subject: WorkOS's verified one for that same user, or null. */
const verifiedEmail = (u: WorkosUser | null, subject: string) => (u && u.id === subject ? u.email : null);

/**
 * A ticket for one /authenticate answer, taken before the request: the next n of identity_email_clock, strictly
 * increasing across every sign-in and refresh; null if D1 can't give one.  An identity's address is written only with a
 * ticket greater than its email_obs (emailNewer, in the same UPDATE), so answers land in the order they were asked for.
 */
async function emailTicket(db: D1): Promise<number | null> {
  try {
    const r = await db.prepare("UPDATE identity_email_clock SET n = n + 1 WHERE id = 1 RETURNING n").first<{ n: number }>();
    return r && Number.isSafeInteger(r.n) ? r.n : null;
  } catch {
    return null;
  }
}
/** the UPDATE's condition that its ticket, parameter ?n, is newer than the identity's last written one */
const emailNewer = (n: number) => `(email_obs IS NULL OR email_obs < ?${n})`;

/** the sessions of account ?1 beyond the newest SESSIONS_MAX (?2): those an insert evicts */
const EVICTED = "SELECT rowid FROM sessions WHERE account_id = ?1 AND rowid NOT IN (SELECT rowid FROM sessions WHERE account_id = ?1 ORDER BY created DESC, rowid DESC LIMIT ?2)";

/**
 * A session with AUTH_PROVIDER "workos": refused for an account being deleted, tombstoned or disabled, and a WorkOS
 * session also for an attempt that started before the account's last sign-out everywhere.  A WorkOS session's expiry
 * is its validation hour (WORKOS_VALID_S), never past its absolute end; a /auth/dev session's, as asked.  A WorkOS
 * session takes over its callback's reserved slot, and the sessions it evicts move into the revoke outbox, all in the
 * same batch.
 *
 * A signer sign-in's (signer-session-gate-d1.md §2) is a 'signer' row instead: the same guards, barrier, slot and cap,
 * with an idle limit of SIGNER_IDLE_S (kept as for 'local': expires is MIN(abs_expires, last_used + idle_s)), an
 * absolute end SIGNER_ABS_S after it was made, and its re-authentication recorded as any re-authentication is.  It holds
 * its WorkOS session's sid (so every way it ends queues that session's revocation, as for 'workos') but no refresh
 * token: it is never refreshed, since it ends within SIGNER_ABS_S and every signed write needs a sign-in within the last
 * 5 minutes anyway.
 */
async function startIdentitySession(env: ShareEnv, account: string, ttl: number, ident: SessionIdentity, token: string, hash: string, h: string, t: number): Promise<{ cookie: string; expires: number; hash: string } | null> {
  const db = env.SHARE_DB!;
  const signer = ident.kind === "workos" && ident.signerSession === true;
  const abs = t + (signer ? SIGNER_ABS_S : SESSION_DAYS * DAY);
  const expires = signer ? Math.min(t + SIGNER_IDLE_S, abs) : ident.kind === "workos" ? Math.min(t + WORKOS_VALID_S, abs) : Math.min(t + ttl, abs);
  let sealed: { version: string; ct: string } | null = null;
  if (ident.kind === "workos" && !signer) {
    const c = workosConfig(env);
    const keys = await sealKeys(env.REFRESH_KEYS);
    if (!c || !keys) return null;
    sealed = await seal(keys, { env: c.env, identity: ident.identity_id, session: hash }, ident.refreshToken);
  }
  try {
    await db.batch([
      ...guard(db, `NOT EXISTS (SELECT 1 FROM tombstones WHERE account_hash = ?1) AND NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2 AND (deleting IS NOT NULL OR disabled IS NOT NULL))`, h, account),
      // (the barrier: only an attempt that started after the account's last sign-out everywhere stands)
      ...(ident.kind === "workos" ? guard(db, "NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?1 AND signed_out_all_at IS NOT NULL AND signed_out_all_at >= ?2)", account, ident.started) : []),
      db.prepare("INSERT INTO activity_days (day, population, client, new_accounts) SELECT ?1, 'account', 'all', 1 WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?2) ON CONFLICT (day, population, client) DO UPDATE SET new_accounts = new_accounts + 1").bind(periods(Math.floor(touchClock() / 1000)).day, account),
      db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2) ON CONFLICT(account_id) DO UPDATE SET last_login = ?2").bind(account, t),
      ...(ident.kind === "workos"
        ? [
            // (the callback's reserved slot becomes this session's, only while the reservation still holds it: one the
            // sweep has already turned into a sid-unknown row makes no session, and is settled by the caller)
            ...guard(db, "EXISTS (SELECT 1 FROM pending_exchanges WHERE id = ?1)", ident.pending),
            db.prepare("DELETE FROM pending_exchanges WHERE id = ?1").bind(ident.pending),
            signer
              ? db.prepare(`INSERT INTO sessions (token_hash, account_id, created, expires, kind, identity_id, provider_sid, abs_expires, validated, idle_s, last_used, generation, reauth_ms, fresh_until, fresh_ms, fresh_factor, fresh_ua) SELECT ?1, ?2, ?3, ?4, '${SIGNER_KIND}', ?5, ?6, ?7, ?3, ?8, ?3, (SELECT generation FROM accounts WHERE account_id = ?2), ${reauthAt(D1_NOW_MS, "?9")}, ${freshCols(reauthAt(D1_NOW_MS, "?9"), "?10", "?11", "?12", "?7")} WHERE EXISTS (SELECT 1 FROM identities WHERE identity_id = ?5 AND account_id = ?2)`).bind(hash, account, t, expires, ident.identity_id, ident.sid, abs, SIGNER_IDLE_S, ident.reauthUntil, ident.fresh.ms, ident.fresh.factor, ident.fresh.ua)
              : db.prepare(`INSERT INTO sessions (token_hash, account_id, created, expires, kind, identity_id, provider_sid, abs_expires, validated, refresh_ct, key_version, generation, reauth_ms, fresh_until, fresh_ms, fresh_factor, fresh_ua) SELECT ?1, ?2, ?3, ?4, 'workos', ?5, ?6, ?7, ?3, ?8, ?9, (SELECT generation FROM accounts WHERE account_id = ?2), ${reauthAt(D1_NOW_MS, "?10")}, ${freshCols(reauthAt(D1_NOW_MS, "?10"), "?11", "?12", "?13", "?7")} WHERE EXISTS (SELECT 1 FROM identities WHERE identity_id = ?5 AND account_id = ?2)`).bind(hash, account, t, expires, ident.identity_id, ident.sid, abs, sealed!.ct, sealed!.version, ident.reauthUntil, ident.fresh.ms, ident.fresh.factor, ident.fresh.ua),
          ]
        : [db.prepare(`INSERT INTO sessions (token_hash, account_id, created, expires, kind, abs_expires, validated, reauth_ms, fresh_until, fresh_ms, fresh_factor) VALUES (?1, ?2, ?3, ?4, 'dev', ?5, ?3, ${D1_NOW_MS}, MIN(${D1_NOW_MS} + ${FRESH_DEFAULT_MS}, ?4 * 1000), ${FRESH_DEFAULT_MS}, 'other')`).bind(hash, account, t, expires, abs)]),
      // (the session must exist: a WorkOS session whose identity isn't this account's inserted nothing above)
      ...guard(db, "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2)", hash, account),
      // (the identity's verified email, as this sign-in's WorkOS answer gave it, or null: in the session's own batch, so
      // a sign-in that stands has always offered it, and one refused wrote nothing; a newer answer already written wins)
      ...(ident.kind === "workos" ? [db.prepare(`UPDATE identities SET email = ?2, email_at = ?3, email_obs = ?4 WHERE identity_id = ?1 AND ${emailNewer(4)}`).bind(ident.identity_id, ident.email, t, ident.ticket)] : []),
      // (at most SESSIONS_MAX per account: the oldest go, their WorkOS sessions queued for revoking.  Not through the
      // onSessionsEnded hooks: it's the account's own new sign-in, and an evicted session is gone from D1, so it opens
      // nothing new and its sync sockets end at their next recheck)
      db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT DISTINCT provider_sid, account_id, 'evicted', ?3, ?3 FROM sessions WHERE provider_sid IS NOT NULL AND rowid IN (${EVICTED})`).bind(account, SESSIONS_MAX, t),
      db.prepare(`DELETE FROM admin_grants WHERE session IN (SELECT token_hash FROM sessions WHERE rowid IN (${EVICTED}))`).bind(account, SESSIONS_MAX),
      db.prepare(`DELETE FROM sessions WHERE rowid IN (${EVICTED})`).bind(account, SESSIONS_MAX),
    ]);
  } catch {
    return null;
  }
  // (a WorkOS session's cookie lasts to its absolute end: past each validation hour the browser must still send it,
  // so the server can refresh; whether it is usable stays the server's decision.  A signer session's too, past each
  // idle touch; it is the signer's own cookie, never SESSION)
  if (signer) return { cookie: signerCookie(token, abs - t), expires, hash };
  return { cookie: cookie(SESSION, token, (ident.kind === "workos" ? abs : expires) - t), expires, hash };
}

// ---- sign in with WorkOS AuthKit (AUTH_PROVIDER "workos")

export const workosMode = (env: ShareEnv) => env.AUTH_PROVIDER === "workos";
/** The settings sign-in with WorkOS needs, each of them. */
const WORKOS_SETTINGS = ["AUTH_ENV", "AUTH_ORIGIN", "WORKOS_CLIENT_ID", "WORKOS_ISSUER", "WORKOS_API_KEY", "REFRESH_KEYS", "SESSION_KEY"] as const;
/** The names of those that are missing here. */
const workosMissing = (env: ShareEnv) => WORKOS_SETTINGS.filter((k) => !env[k]);
/** The WorkOS configuration, or null when any part is missing: sign-in is then unavailable, never another's. */
function workosConfig(env: ShareEnv): WorkosConfig | null {
  if (!env.SHARE_DB || workosMissing(env).length) return null;
  const e = env as Required<Pick<ShareEnv, (typeof WORKOS_SETTINGS)[number]>>;
  return { env: e.AUTH_ENV, clientId: e.WORKOS_CLIENT_ID, issuer: e.WORKOS_ISSUER, apiKey: e.WORKOS_API_KEY, ...(env.WORKOS_API ? { api: env.WORKOS_API } : {}) };
}
/** sign-in responses: never cached, and never sending this URL (its code or state) on as a referrer */
const AUTH_HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer" } as const;
const authErr = (status: number, error: string) => json({ error }, status, { "referrer-policy": "no-referrer" });
const STATE_MAX = 2048;
const CODE_MAX = 512;
/**
 * Sign-in states used once are remembered until they can no longer be accepted (their exp has passed, plus
 * STATE_SKEW_S), then deleted: by each callback (a few) and by the scheduled job (all).  At most AUTH_STATES_MAX are
 * kept; a callback finding the table full is refused before anything is asked of WorkOS, and no unexpired record is
 * ever removed to make room.
 */
const AUTH_STATES_MAX = 100_000;
const STATE_SKEW_S = 60;
const statesMax = (env: ShareEnv) => (devGates(env) && env.AUTH_STATES_MAX ? Number(env.AUTH_STATES_MAX) : AUTH_STATES_MAX);
const STATES_EXPIRED = "DELETE FROM auth_states WHERE rowid IN (SELECT rowid FROM auth_states WHERE expires < ?1 LIMIT ?2)";

/**
 * A re-authentication (sessions.reauth_ms): /auth/login?reauth=1 asks AuthKit to sign the person in again (max_age=0)
 * and writes `reauth: true` into the signed sign-in state, never anywhere the browser could set it.  Its callback's
 * session records D1's clock when it is made, only within the state's life (REAUTH_LIFE_MS from `started`), and only
 * if the access token's auth_time (AuthKit's time of the person's last active sign-in, whole seconds) isn't before
 * `started`.  Without a usable auth_time it records nothing: the token's iat is this exchange's own and proves no sign-in.
 * Every other session's reauth_ms is NULL, except /auth/dev's (DEV only), which is now.
 */
const REAUTH_LIFE_MS = 600_000;
/** the SQL value of a new session's reauth_ms: `nowSql` while it is at most `until` (a parameter, NULL for none), else NULL */
export const reauthAt = (nowSql: string, until: string) => `CASE WHEN ${until} IS NOT NULL AND ${nowSql} <= ${until} THEN ${nowSql} END`;
/** The last moment (D1 ms) a callback's session may record a re-authentication, or null when it may not record one. */
export function reauthUntil(st: { reauth?: unknown; started: number }, claims: Readonly<Record<string, unknown>>): number | null {
  if (st.reauth !== true) return null;
  const at = claims.auth_time;
  // (whole seconds: a sign-in within the second `started` falls in stands, one in any earlier second doesn't)
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at * 1000 + 999 < st.started) return null;
  return st.started + REAUTH_LIFE_MS;
}

async function workosLogin(req: Request, env: ShareEnv, given?: SignerContext): Promise<Response> {
  // (a signer context only if SignerGate minted it; anything else is the public path)
  const signer = signerOf(given);
  const c = workosConfig(env);
  const url = new URL(req.url);
  // (no usable refresh-token keys: a session couldn't be kept valid, so sign-in is unavailable before WorkOS is asked)
  if (!c || !(await sealKeys(env.REFRESH_KEYS))) return authErr(503, "sign-in is unavailable");
  // (the app's sign-in runs only for AUTH_ORIGIN; the signer's is SignerGate's, whose origin is its own binding.  Each
  // one's redirect, state cookie and return location come from its context (signer.ts signInOf, H2, G4))
  if (!signer && url.origin !== env.AUTH_ORIGIN) return authErr(404, "not found");
  const si = signInOf({ origin: env.AUTH_ORIGIN!, stateCookie: OAUTH }, signer);
  const state = b64url(random(16));
  const nonce = b64url(random(16));
  const verifier = b64url(random(32));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
  // (when this attempt started, on D1's clock: a session from it stands only if it started after the account's last
  // sign-out everywhere, which is on the same clock)
  const d = await env.SHARE_DB!.prepare(`SELECT ${D1_NOW_MS} AS t`).first<{ t: number }>().catch(() => null);
  if (!d || !Number.isSafeInteger(d.t)) return authErr(503, "sign-in is unavailable; try again soon");
  // (a signer sign-in is always a fresh one, max_age=0, whatever the request asks, and never a sign-up screen)
  const reauth = si.reauth(url.searchParams.get("reauth") === "1");
  // (a re-authentication's asked-for grant (fresh-grant.ts), in the signed state, never anywhere the browser could set
  //  it later; none asked is the default, 15 minutes, and so is any ask without a re-authentication)
  const fresh = freshChoice(url.searchParams.get("fresh"));
  if (fresh === undefined) return authErr(400, "invalid_fresh_auth_duration");
  const ret = si.returnTo(url.searchParams.get("return"));
  const payload = b64url(enc.encode(JSON.stringify({ kind: si.kind, redirect_uri: si.redirectUri, state, nonce, verifier, ret, exp: now() + REAUTH_LIFE_MS / 1000, started: d.t, ...(reauth ? { reauth: true } : {}), ...(reauth && fresh !== "default" ? { fresh } : {}) })));
  const signed = `${payload}.${await hmac(env.SESSION_KEY!, si.stateLabel + "\n" + payload)}`;
  const to = authorizeUrl(c, { redirectUri: si.redirectUri, state, challenge, signUp: si.signUp(url.searchParams.get("screen") === "sign-up"), reauth });
  return new Response(null, { status: 302, headers: { location: to, "set-cookie": cookie(si.stateCookie, signed, 600), ...AUTH_HEADERS } });
}

/** The account a WorkOS identity already has, or null: nothing is made. */
export const existingIdentityAccount = (db: D1, issuer: string, subject: string) =>
  db.prepare("SELECT identity_id, account_id FROM identities WHERE issuer = ?1 AND subject = ?2").bind(issuer, subject).first<{ identity_id: string; account_id: string }>();

/**
 * The account for a WorkOS identity: the existing one, or a new account made with it in one batch.  The identity
 * insert has no ON CONFLICT: if a parallel sign-in made the same identity first, it fails on UNIQUE(issuer, subject),
 * the whole batch rolls back (so no account is left without its identity), and the winner's is read instead.
 */
export async function identityAccount(db: D1, issuer: string, subject: string): Promise<{ identity_id: string; account_id: string } | null> {
  const find = () => existingIdentityAccount(db, issuer, subject);
  const found = await find();
  if (found) return found;
  const account_id = crypto.randomUUID(), identity_id = crypto.randomUUID(), t = now();
  try {
    await db.batch([
      db.prepare("INSERT INTO activity_days (day, population, client, new_accounts) VALUES (?1, 'account', 'all', 1) ON CONFLICT (day, population, client) DO UPDATE SET new_accounts = new_accounts + 1").bind(periods(Math.floor(touchClock() / 1000)).day),
      db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, ?2, ?2)").bind(account_id, t),
      db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, last_used) VALUES (?1, ?2, ?3, ?4, ?5, ?5)").bind(identity_id, issuer, subject, account_id, t),
    ]);
    return { identity_id, account_id };
  } catch {
    return await find();
  }
}

// ---- the revoke outbox: every WorkOS session we hold, or held, stays revocable

const revokeCapacity = (env: ShareEnv) => (devGates(env) && env.REVOKE_CAPACITY ? Number(env.REVOKE_CAPACITY) : REVOKE_CAPACITY);

/**
 * A reserved exchange settled without a session.  The exchange owns exactly one counted slot: its pending row, or,
 * once the sweep has found it stale, the sid-unknown outbox row that took the pending row's place (same exchange id).
 * Settling acts on whichever holds it, in one batch, and never makes a second one:
 * - "none" (WorkOS answered and refused the code, so it made no session): the slot is freed;
 * - a sid, or sid unknown: the slot becomes (or stays, now naming the sid) that exchange's outbox row.
 */
async function settleExchange(db: D1, pending: string, then: "none" | { sid: string | null; account?: string; reason: string }): Promise<void> {
  const t = now();
  const held = "EXISTS (SELECT 1 FROM pending_exchanges WHERE id = ?1)";
  await db.batch(
    then === "none"
      ? [
          db.prepare(`DELETE FROM revoke_outbox WHERE exchange_id = ?1 AND sid_unknown = 1 AND NOT ${held}`).bind(pending),
          db.prepare("DELETE FROM pending_exchanges WHERE id = ?1").bind(pending),
        ]
      : [
          db.prepare(`INSERT INTO revoke_outbox (sid, account_id, sid_unknown, reason, created, next_at, exchange_id) SELECT ?2, ?3, ?4, ?5, ?6, ?6, ?1 WHERE ${held}`).bind(pending, then.sid, then.account ?? null, then.sid ? 0 : 1, then.reason, t),
          // (swept already: the exchange's sid-unknown row now names the sid, in the same slot)
          ...(then.sid ? [db.prepare(`UPDATE revoke_outbox SET sid = ?2, account_id = ?3, sid_unknown = 0, reason = ?4, next_at = ?5 WHERE exchange_id = ?1 AND sid_unknown = 1 AND NOT ${held}`).bind(pending, then.sid, then.account ?? null, then.reason, t)] : []),
          db.prepare("DELETE FROM pending_exchanges WHERE id = ?1").bind(pending),
        ],
  ).catch(() => {});
}

/** how long a drain's claim on a row lasts: longer than one revoke's deadline plus its D1 writes */
const CLAIM_S = 30;

/**
 * Ask WorkOS to end up to `n` queued sessions that are due, one at a time, stopping once `budgetMs` of wall time has
 * passed (so a request's waitUntil or the scheduled run is bounded: at most n revokes, each with its 3 s deadline).
 * Each row is claimed first, atomically (a claim token, valid CLAIM_S): another drain, in this isolate or another,
 * skips a claimed row, and every completion is written only for the exact row and claim it started from (row ids are
 * never reused), so a drain finishing late can't delete or update a newer obligation.  Delivered: the row goes,
 * freeing its slot.  Not delivered: tried again later, with backoff (a minute, doubling), and after REVOKE_ATTEMPTS
 * kept as exhausted.
 */
export async function drainRevokes(env: ShareEnv, n = 200, budgetMs = 20_000): Promise<{ delivered: number; failed: number; held: number }> {
  const out = { delivered: 0, failed: 0, held: 0 };
  const c = workosMode(env) ? workosConfig(env) : null;
  if (!c) return out;
  const db = env.SHARE_DB!;
  const start = Date.now();
  const due = (await db.prepare("SELECT id, sid, account_id, attempts FROM revoke_outbox WHERE exhausted = 0 AND sid_unknown = 0 AND next_at <= ?1 AND (claim IS NULL OR claim_until < ?1) ORDER BY next_at LIMIT ?2").bind(now(), n).all<{ id: number; sid: string; account_id: string | null; attempts: number }>()).results;
  for (const r of due) {
    if (Date.now() - start > budgetMs) break;
    const claim = b64url(random(12));
    const t = now();
    // (a WorkOS session another local session of the same account still holds isn't revoked: several local sessions can share one sid (one
    // AuthKit sign-in, used twice), and ending one of them, by sign-out, cap eviction or expiry, mustn't end the
    // others' provider session.  Its row goes instead, in the same batch as the claim that then can't happen: the
    // obligation is the holder's now, whose own end queues the sid again.  So the last local session to end revokes it)
    const [held, got] = await db.batch([
      db.prepare("DELETE FROM revoke_outbox WHERE id = ?1 AND sid = ?2 AND attempts = ?3 AND exhausted = 0 AND (claim IS NULL OR claim_until < ?4) AND EXISTS (SELECT 1 FROM sessions s WHERE s.provider_sid = ?2 AND s.account_id = revoke_outbox.account_id)").bind(r.id, r.sid, r.attempts, t),
      // (and only while no other row for this account's sid is claimed: one drain at a time owns a sid, so two drains
      // never send it together, and the one delivery then retires its siblings below)
      db.prepare("UPDATE revoke_outbox SET claim = ?2, claim_until = ?3 WHERE id = ?1 AND sid = ?4 AND attempts = ?5 AND exhausted = 0 AND (claim IS NULL OR claim_until < ?6) AND NOT EXISTS (SELECT 1 FROM revoke_outbox o WHERE o.sid = ?4 AND o.account_id IS revoke_outbox.account_id AND o.id != ?1 AND o.claim IS NOT NULL AND o.claim_until >= ?6)").bind(r.id, claim, t + CLAIM_S, r.sid, r.attempts, t),
    ]);
    if (Number(held.meta?.changes ?? 0) === 1) {
      out.held++;
      continue;
    }
    if (Number(got.meta?.changes ?? 0) !== 1) continue;
    if ((await revokeSession(c, r.sid)) === "revoked") {
      // (and the same account's other rows for this sid, met by this one delivery: the ends that remove several rows at
      // once queue each sid once (SELECT DISTINCT), but rows queued at different times can still name one sid, and a
      // second delivery would be answered 404, retried until exhausted.  None is claimed by another drain: the claim
      // above refuses a sid already claimed; one whose claim lapsed meanwhile is left alone by the claim check, as before)
      await db.batch([
        db.prepare("DELETE FROM revoke_outbox WHERE id = ?1 AND claim = ?2").bind(r.id, claim),
        db.prepare("DELETE FROM revoke_outbox WHERE sid = ?1 AND account_id IS ?2 AND id != ?3 AND sid_unknown = 0 AND (claim IS NULL OR claim_until < ?4)").bind(r.sid, r.account_id, r.id, now()),
      ]);
      out.delivered++;
    } else {
      const a = r.attempts + 1;
      await db.prepare("UPDATE revoke_outbox SET attempts = ?3, next_at = ?4, exhausted = ?5, claim = NULL, claim_until = NULL WHERE id = ?1 AND claim = ?2").bind(r.id, claim, a, now() + 60 * 2 ** Math.min(a, 12), a >= REVOKE_ATTEMPTS ? 1 : 0).run();
      out.failed++;
    }
  }
  return out;
}

/** What the outbox holds: queued, exhausted, sid unknown (the admin page's numbers), and the slots in use. */
export async function outboxCounts(db: D1): Promise<{ queued: number; exhausted: number; unknown: number; used: number }> {
  return (await db.prepare(`SELECT (SELECT COUNT(*) FROM revoke_outbox WHERE exhausted = 0 AND sid_unknown = 0) AS queued, (SELECT COUNT(*) FROM revoke_outbox WHERE exhausted = 1) AS exhausted, (SELECT COUNT(*) FROM revoke_outbox WHERE sid_unknown = 1) AS unknown, ${SLOTS_USED} AS used`).first<{ queued: number; exhausted: number; unknown: number; used: number }>())!;
}

/** A session ended in bulk (sign-out everywhere, disable): its token hash, and its latest end (seconds), the longest it
 * could have lasted. */
export type EndedSession = { session: string; ends: number };
type EndingHook = (env: ShareEnv, account: string, keep?: string) => Promise<unknown>;
type EndedHook = (env: ShareEnv, account: string, sessions: EndedSession[], before: unknown) => Promise<void>;
let endingHook: EndingHook | null = null;
let endedHook: EndedHook | null = null;
/**
 * What else ends an account's sessions, registered once at import by the code that holds them (the sync service's
 * sockets), each given the request's bindings.  `ending` runs before every bulk end (sign-out everywhere, disable)
 * deletes anything; a failure refuses a sign-out everywhere with nothing changed (it can be asked again), but never a
 * disable.  Its `keep` is the session (its token's hash) that stays, when only the others are ended.  `ended` gets
 * exactly the sessions that bulk end deleted, after the delete, so none made meanwhile is missed, with what this same call's `ending` returned (its own
 * record, scoped to the request: nothing is shared between requests).  Neither is set here: without them, ending
 * sessions is only this module's.
 */
export function onSessionsEnded(hooks: { ending?: EndingHook; ended?: EndedHook }): void {
  endingHook = hooks.ending ?? null;
  endedHook = hooks.ended ?? null;
}
/** The deleted sessions handed on, to the hosted relay (the pipes they opened to the account's hosts end) and to the hook.
 * They are gone already, so a failure is the hook's to handle (it logs it), never the
 * request's answer. */
async function sessionsEnded(env: ShareEnv, account: string, sessions: EndedSession[], before: unknown): Promise<void> {
  if (sessions.length === 0) return;
  // (the hook handles its own failures; one that throws anyway doesn't fail a bulk end that already happened)
  const hook = async () => { try { await endedHook?.(env, account, sessions, before); } catch {} };
  await Promise.all([hook(), endHostRelay(env, account, "signed out", sessions.map((s) => s.session))]);
}

/** The session that a sign-out of the others keeps: this one, of this account, and not at its end. */
const KEPT = "EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?2 AND s.account_id = ?1 AND COALESCE(s.abs_expires, s.expires) > ?3 AND a.deleting IS NULL AND a.disabled IS NULL)";
/**
 * Every session of an account ends now, its WorkOS sessions queued for revoking, in one batch with the account's
 * generation bumped (a refresh started before can't write) and, for a sign-out everywhere, the barrier set on D1's
 * clock (a sign-in started before can't make a session); the grants to read its hosts' copies end with them
 * (hostdrive/server.ts endReading).  With `disable`, the account also can't sign in again; for one
 * disabled already, by another request of the same moment too, its row stays as it is.
 * With `keep` (a session's token hash), every session but that one: the batch fails, changing nothing, unless that session
 * is there and hasn't reached its end.  The account's generation stays then: a refresh of the kept session that is under
 * way must still be written, or its new refresh token is lost; one of a session deleted here finds no row.
 * With reason "everywhere", each of a browser's sessions that ends is noted in the same batch, for that browser (endedWhy).
 * Returns the sessions the batch deleted.
 */
async function endAllSessions(env: ShareEnv, account: string, reason: "everywhere" | "disabled" | "deleted", disable = false, keep: string | null = null): Promise<EndedSession[]> {
  const t = now(), db = env.SHARE_DB!, reading = endReading(env as HostDriveEnv, account);
  const own = keep === null ? [] : guard(db, KEPT, account, keep, t), kept = keep === null ? [] : [keep];
  const but = (n: number) => keep === null ? "" : ` AND token_hash <> ?${n}`;
  const note = reason !== "everywhere" ? [] : [
    db.prepare(`INSERT INTO ended_sessions (token_hash, why, account_id, ends) SELECT token_hash, 'everywhere', account_id, MAX(expires, COALESCE(abs_expires, 0)) FROM sessions WHERE account_id = ?1 AND kind <> '${SIGNER_KIND}'${but(2)} ON CONFLICT (token_hash) DO NOTHING`).bind(account, ...kept),
  ];
  const batch = async (statements: D1Stmt[], noted: D1Stmt[] = []) => (await db.batch([...own, ...noted, ...statements])).slice(own.length + noted.length);
  const all = [
    db.prepare(`UPDATE accounts SET ${keep === null ? "generation = generation + 1, " : ""}signed_out_all_at = ${D1_NOW_MS}${disable ? ", disabled = ?2" : ""} WHERE account_id = ?1${disable ? " AND disabled IS NULL" : ""}`).bind(account, ...(disable ? [t] : [])),
    db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT DISTINCT provider_sid, account_id, ?2, ?3, ?3 FROM sessions WHERE account_id = ?1 AND provider_sid IS NOT NULL${but(4)}`).bind(account, reason, t, ...kept),
    db.prepare(`DELETE FROM admin_grants WHERE session IN (SELECT token_hash FROM sessions WHERE account_id = ?1${but(2)})`).bind(account, ...kept),
    db.prepare(`DELETE FROM sessions WHERE account_id = ?1${but(2)} RETURNING token_hash, MAX(expires, COALESCE(abs_expires, 0)) AS ends`).bind(account, ...kept),
  ];
  // (what a disabled account pays for ends in the same transaction: billing/block.ts)
  const pays = disable ? shutOut(db, account, t) : [], read = reading ? [...all, reading] : all;
  // (a site whose migrations aren't that far has no such grants, notes or payments: the sessions end all the same)
  const older = (then: () => Promise<unknown[]>) => (e: unknown) => {
    if (/no such (table|column)|has no column named/i.test(String((e as Error)?.message))) return then();
    throw e;
  };
  const rs = await batch([...read, ...pays], note).catch(older(() => {
    // (nobody would notice: somebody who can't sign in may still be charged)
    if (disable) console.log(JSON.stringify({ code: "block_payments_not_written" }));
    return batch(read).catch(older(() => batch(all)));
  }));
  if (reading && rs.length > 4) await readingEnded(env as HostDriveEnv, (rs[4] as D1Result<{ volume: string }>).results ?? []);
  return ((rs[3] as D1Result<{ token_hash: string; ends: number }>).results ?? []).map((r) => ({ session: r.token_hash, ends: Number(r.ends) }));
}

/** Disable an account: no sign-in, every session ended at once; one disabled already keeps the time it was (the admin action that needs I3's proof calls this).
 * The registered `ending` hook first; a disable always happens, even if it fails (D1's disable is the authoritative
 * stop, and `ended` still gets every deleted session). */
export async function disableAccount(env: ShareEnv, account: string): Promise<void> {
  let before: unknown;
  try {
    before = endingHook ? await endingHook(env, account) : undefined;
  } catch {
    // (the hook's own failure, never a reason to leave an account enabled)
  }
  await sessionsEnded(env, account, await endAllSessions(env, account, "disabled", true), before);
  // (and its hosts' own links: a disabled account's relay tokens admit nothing)
  await endHostRelay(env, account, "this account was disabled");
}

/** Undo disableAccount: the account can sign in again, and what it published is shown again. The sessions that ended stay
 * ended. Nothing for an account being deleted. */
export async function enableAccount(env: ShareEnv, account: string): Promise<void> {
  await env.SHARE_DB!.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1 AND deleting IS NULL").bind(account).run();
}

async function workosCallback(req: Request, env: ShareEnv, ctx: Ctx, given?: SignerContext): Promise<Response> {
  // (a signer context only if SignerGate minted it; anything else is the public path)
  const signer = signerOf(given);
  const c = workosConfig(env);
  const url = new URL(req.url);
  if (!c || !(await sealKeys(env.REFRESH_KEYS))) return authErr(503, "sign-in is unavailable");
  if (!signer && url.origin !== env.AUTH_ORIGIN) return authErr(404, "not found");
  const si = signInOf({ origin: env.AUTH_ORIGIN!, stateCookie: OAUTH }, signer);
  const db = env.SHARE_DB!;
  // (the state cookie this context's /auth/login set (G7); at the signer origin exactly one of its name, S2)
  const raw = si.state(req) ?? "";
  const [payload, sig] = raw.length <= STATE_MAX ? raw.split(".") : [];
  if (!payload || !sig || !same(sig, await hmac(env.SESSION_KEY!, si.stateLabel + "\n" + payload))) return authErr(400, "sign-in expired; try again");
  let st: { kind?: unknown; redirect_uri?: unknown; state?: unknown; nonce?: unknown; verifier?: unknown; ret?: unknown; exp?: unknown; started?: unknown; reauth?: unknown; fresh?: unknown };
  try {
    st = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0))));
  } catch {
    return authErr(400, "sign-in expired; try again");
  }
  const clear = cookie(si.stateCookie, "", 0);
  if (typeof st.exp !== "number" || st.exp < now() || typeof st.state !== "string" || typeof st.nonce !== "string" || typeof st.verifier !== "string" || typeof st.started !== "number" || !Number.isSafeInteger(st.started) || !same(st.state, url.searchParams.get("state") ?? "")) return authErr(400, "sign-in expired; try again");
  // (H2: a state of this context's own kind, sent to WorkOS with this context's own redirect_uri; any other, an app
  // state at the signer origin or a signer state on the public path, whatever cookie it came in, is refused here,
  // before its state is spent, a slot reserved or a code sent to WorkOS)
  if (!stateFits(st, si)) return authErr(400, "sign-in expired; try again");
  // (checked again: the cookie was written by this code, but never trust a path twice removed; at the signer origin,
  // an absolute URL on SIGNER_ORIGIN, G4)
  const ret = si.location(si.returnTo(typeof st.ret === "string" ? st.ret : null));
  const code = url.searchParams.get("code");
  const failed = url.searchParams.get("error") !== null;
  // (a callback with neither a code nor an error is refused before its state is spent)
  if (!failed && (!code || code.length > CODE_MAX)) return authErr(400, "sign-in didn't finish; try again");
  // (each state once: a replayed callback, even with its own cookie, is refused; the table is bounded, see AUTH_STATES_MAX)
  await db.prepare(STATES_EXPIRED).bind(now() - STATE_SKEW_S, 20).run().catch(() => {});
  let spent: number;
  try {
    const r = await db.prepare("INSERT INTO auth_states (nonce_hash, expires) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM auth_states) < ?3").bind(await sha256Hex(st.nonce), st.exp, statesMax(env)).run();
    spent = Number(r.meta?.changes ?? 0);
  } catch {
    return authErr(400, "sign-in expired; try again");
  }
  if (spent !== 1) return authErr(503, "sign-in is busy; try again soon");
  if (failed) return new Response(null, { status: 302, headers: { location: ret, "set-cookie": clear, ...AUTH_HEADERS } });
  if (!code) return authErr(400, "sign-in didn't finish; try again");
  // (this answer's email ticket, taken before WorkOS is asked: without one, refused here, before any WorkOS session)
  const ticket = await emailTicket(db);
  if (ticket === null) return authErr(503, "sign-in is busy; try again soon");
  // (this sign-in's slot, reserved before WorkOS is asked: at capacity it is refused and WorkOS makes no session)
  const pending = crypto.randomUUID();
  const tr = now();
  const reserved = await db.prepare(`INSERT INTO pending_exchanges (id, started, expires) SELECT ?1, ?2, ?3 WHERE ${SLOTS_USED} < ?4`).bind(pending, tr, tr + PENDING_S, revokeCapacity(env)).run().catch(() => null);
  if (Number(reserved?.meta?.changes ?? 0) !== 1) return authErr(503, "sign-in is busy; try again soon");
  const x = await exchangeCode(c, code, st.verifier);
  if (!x.ok) {
    // (WorkOS answered: no session was made, the slot is free again; no answer: a session may exist, so the slot is
    // kept as an outbox row whose sid is unknown)
    await settleExchange(db, pending, x.definite ? "none" : { sid: null, reason: "exchange-lost" });
    return x.kind === "unavailable" ? authErr(503, "sign-in is unavailable; try again soon") : authErr(400, "sign-in failed; try again");
  }
  const v = await verifyAccessToken(c, x.accessToken);
  if (!v.ok || !x.refreshToken) {
    // (WorkOS made a session we won't keep: its revocation is queued in the reserved slot)
    await settleExchange(db, pending, { sid: v.ok ? v.sid : sidOf(x.accessToken), reason: "refused-token" });
    ctx.waitUntil(drainRevokes(env, 5, 6000));
    return !v.ok && v.kind === "unavailable" ? authErr(503, "sign-in is unavailable; try again soon") : authErr(401, "sign-in failed; try again");
  }
  // (at the signer origin, only an identity that already has an account here: a signer sign-in makes no account and no
  // session for a new one, whose WorkOS session is queued for revoking in its slot; the person is told to sign up on
  // the app first, by a page linking AUTH_ORIGIN, the configured one, never the request's)
  if (signer && !(await existingIdentityAccount(db, c.issuer, v.subject))) {
    await settleExchange(db, pending, { sid: v.sid, reason: "signer-no-account" });
    ctx.waitUntil(drainRevokes(env, 5, 6000));
    return signerNoAccount(env.AUTH_ORIGIN!, clear);
  }
  const ident = await identityAccount(db, c.issuer, v.subject);
  const session = ident && (await startSession(env, { account_id: ident.account_id }, undefined, { kind: "workos", identity_id: ident.identity_id, sid: v.sid, refreshToken: x.refreshToken, email: verifiedEmail(x.user, v.subject), ticket, started: st.started, pending, reauthUntil: reauthUntil({ reauth: st.reauth, started: st.started }, v.claims), fresh: freshOf(st.fresh, x.method, req), ...(signer ? { signerSession: true as const } : {}) }));
  if (!ident || !session) {
    // (refused here: the account disabled or being deleted, the sign-out-everywhere barrier, no account could be made,
    // or the exchange took so long that the sweep counted it as unknown; WorkOS's session is queued for revoking in
    // the slot the exchange holds)
    const swept = !(await db.prepare("SELECT 1 AS x FROM pending_exchanges WHERE id = ?1").bind(pending).first().catch(() => ({ x: 1 })));
    await settleExchange(db, pending, { sid: v.sid, account: ident?.account_id, reason: swept ? "late-sign-in" : "refused-sign-in" });
    ctx.waitUntil(drainRevokes(env, 5, 6000));
    return swept ? authErr(503, "sign-in took too long; try again") : ident ? authErr(403, "this account can't sign in") : authErr(503, "sign-in is unavailable; try again soon");
  }
  await db.batch(activityBatch(db, ident.account_id, session.hash, touchClock(), country(req))).catch(() => {});
  // (a re-authentication replaces the session this browser held: it is ended as a sign-out ends it, its WorkOS session
  // queued for revoking unless it is the new session's own.  At the signer origin, the signer session it held, and
  // only a 'signer' row)
  const prior = st.reauth === true ? (signer ? signerToken(req) : cookies(req).get(SESSION)) : undefined;
  if (prior && SESSION_TOKEN.test(prior)) {
    const ph = await sha256Hex(prior);
    const only = signerRowsOnly(signer);
    if (ph !== session.hash) {
      if (!signer) await readingGoesOn(env as HostDriveEnv, ident.account_id, ph, session.hash).catch(() => {});
      await db.batch([
        db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT provider_sid, account_id, 'replaced', ?2, ?2 FROM sessions WHERE token_hash = ?1 AND provider_sid IS NOT NULL AND provider_sid != ?3${only}`).bind(ph, now(), v.sid),
        db.prepare("DELETE FROM admin_grants WHERE session = ?1").bind(ph),
        db.prepare(`DELETE FROM sessions WHERE token_hash = ?1${only}`).bind(ph),
      ]).catch(() => {});
      ctx.waitUntil(drainRevokes(env, 5, 6000));
    }
  }
  const h = new Headers({ location: ret, ...AUTH_HEADERS });
  h.append("set-cookie", clear);
  h.append("set-cookie", session.cookie);
  return new Response(null, { status: 302, headers: h });
}

// ---- limits

/**
 * Tests only: per-account plans, for sharing's limits (with no AUTH_PROVIDER) and sync's plan (on DEV, sync/account.ts),
 * in place of a plan source this code no longer has.  Only a test entry installs one (with the setter below; they install
 * test-plans.ts's); no production entry does, so outside the tests seamPlan always answers undefined at once.
 * web/cloud/site/test-no-probe-in-prod.mjs checks that only this file and test entries (test-*entry.ts) name the setter
 * and that neither site entry's bundle installs a seam.  A seam answers an account's plan as a test set it (any JSON,
 * checked by its caller), null for "no plan", or undefined for "no say" (the normal path then decides).
 */
type PlanSeam = (env: { SHARE_DB?: D1 }, account: string) => Promise<unknown>;
let planSeam: PlanSeam | null = null;
/** Tests only (a test entry, at load): install the plan seam, or remove it with null. */
export function setPlanSeam(f: PlanSeam | null): void {
  planSeam = f;
}
/** The plan a test set for `account`: undefined when no seam is installed (always, outside tests) or it has no say. */
export async function seamPlan(env: { SHARE_DB?: D1 }, account: string): Promise<unknown> {
  return planSeam ? planSeam(env, account) : undefined;
}

/** With AUTH_PROVIDER "local": the account's own account_limits row, else DEFAULT_LIMITS; neither valid, null (no uploads) */
async function localLimits(env: ShareEnv, id: string): Promise<Limits | null> {
  // (safe integers, nonnegative, a file no larger than the whole allowance; an invalid row fails closed, never falling
  // back to the default)
  const ok = (v: unknown): v is { storage_bytes: number; max_file_bytes: number } =>
    !!v && typeof v === "object" && Number.isSafeInteger((v as Limits).storage_bytes) && (v as Limits).storage_bytes >= 0 && Number.isSafeInteger((v as Limits).max_file_bytes) && (v as Limits).max_file_bytes >= 0 && (v as Limits).max_file_bytes <= (v as Limits).storage_bytes;
  const row = await env.SHARE_DB!.prepare("SELECT storage_bytes, max_file_bytes FROM account_limits WHERE account_id = ?1").bind(id).first<{ storage_bytes: number; max_file_bytes: number }>();
  let v: unknown = row;
  if (!row) {
    try {
      v = JSON.parse(env.DEFAULT_LIMITS ?? "null");
    } catch {
      return null;
    }
  }
  return ok(v) ? { tier: "local", storage_bytes: v.storage_bytes, max_file_bytes: Math.min(v.max_file_bytes, MAX_PUT), private_links: false } : null;
}

/** A grants read that failed: the request is answered 503, never with the free plan taken as the truth. */
export class GrantsUnavailable extends Error {}

/** With WorkOS sign-in: Sagebrush's free plan, with what the account's grants active now give (grants.ts grantTotals:
 * the largest storage, never a sum), and private links for whoever is paid (paid.ts); read from the primary each time, so
 * a revocation counts on the next request. */
async function grantLimits(env: ShareEnv, id: string): Promise<Limits> {
  let g, p;
  try {
    const t = now();
    [g, p] = await Promise.all([grantTotals(env.SHARE_DB!, id, t), paidNow(env.SHARE_DB!, id, t, NO_SITES)]);
  } catch {
    throw new GrantsUnavailable("grants unreadable");
  }
  if (g.count === 0 && !p.paid) return FREE_LIMITS;
  return { tier: "grant", storage_bytes: Math.max(FREE_LIMITS.storage_bytes, g.storage_bytes ?? 0, p.storage_bytes), max_file_bytes: FREE_LIMITS.max_file_bytes, private_links: FREE_LIMITS.private_links || p.paid };
}

/** The account's limits: with WorkOS sign-in, Sagebrush's free plan and the account's grants; with "local", the
 * deployment's own; with no AUTH_PROVIDER, DEV's fixed limits where SHARE_DEV is "1" (or a test's plan, seamPlan above);
 * otherwise none (no uploads). */
export async function limits(env: ShareEnv, who: Who): Promise<Limits | null> {
  if (workosMode(env)) return grantLimits(env, who.id);
  if (localMode(env)) return localLimits(env, who.id);
  if (!knownProvider(env)) return null;
  // (tests only: the plan a test entry's seam gives; never in production, where no seam is installed)
  const t = (await seamPlan(env, who.id)) as Limits | null | undefined;
  if (t !== undefined) return t && Number.isSafeInteger(t.storage_bytes) && Number.isSafeInteger(t.max_file_bytes) ? { tier: typeof t.tier === "string" ? t.tier : "", storage_bytes: t.storage_bytes, max_file_bytes: t.max_file_bytes, private_links: t.private_links === true } : null;
  return env.SHARE_DEV === "1" ? DEV_LIMITS : null;
}

// (SQL: what sharing holds for account ?1, reservations still running at ?2 included; the sync
// service's claim on the same budget, CLAIM, is added where sync is on)
export const SHARING_USED = `(SELECT COALESCE(SUM(size), 0) FROM holdings WHERE account_id = ?1)
  + (SELECT COALESCE(SUM(manifest_bytes), 0) FROM versions WHERE owner = ?1)
  + (SELECT COALESCE(SUM(bytes), 0) FROM reservations WHERE account_id = ?1 AND expires > ?2)`;
/**
 * Whether other holders' claims on the budget can exist here: whether the database has budget_claims (migration
 * 0016).  One way: asked of the database until it says yes, never again after (a table is never dropped).  So a
 * database without 0016 is never read for claims, and once it has the table every check counts every claim in it,
 * whatever the bindings say: turning BUDGET_CLAIMS off (which only lets a holder write) can
 * never leave a claim uncounted.
 */
let claimsTable = false;
export async function budgetClaims(env: { SHARE_DB?: D1 }): Promise<boolean> {
  if (claimsTable) return true;
  if (!env.SHARE_DB) return false;
  const found = !!(await env.SHARE_DB.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'budget_claims'").first());
  // (only ever to true: an older probe's "no" that answers after a newer "yes" changes nothing)
  if (found) claimsTable = true;
  return claimsTable;
}
/** Whether a holder may write a claim here: BUDGET_CLAIMS "on" (a deployment's word that 0016 is applied), and the table there. */
export async function claimsWritable(env: { SHARE_DB?: D1; BUDGET_CLAIMS?: string }): Promise<boolean> {
  return env.BUDGET_CLAIMS === "on" && (await budgetClaims(env));
}
/** SHARING_USED, and every other holder's claim wherever there can be any (budgetClaims). */
export const sharingUsed = async (env: { SHARE_DB?: D1 }) =>
  SHARING_USED + ((await budgetClaims(env)) ? `\n  + (SELECT COALESCE(SUM(bytes), 0) FROM budget_claims WHERE account_id = ?1)` : "");
/** sharing's clock, in seconds (reservations' expiry) */
export const nowSeconds = () => now();
// (the bytes sync has claimed of account ?8's budget (its hash): every byte of it may be in use, so
// sharing counts all of it; once documents have taken sync into its ceiling, sharing is already over
// and refuses, §6.1)
const CLAIM = ` + (SELECT COALESCE(SUM(claim_bytes), 0) FROM sync_accounts WHERE account_hash = ?8 AND state <> 'purged')`;
// (without sync, ?8 is still named, adding nothing, so every caller binds the same parameters)
const used = async (env: ShareEnv) => (await sharingUsed(env)) + (env.SYNC_ACCOUNT ? CLAIM : " + 0 * COALESCE(length(?8), 0)");

/** What the account's budget has in use: sharing's bytes, and sync's claim where sync is on. */
async function usage(env: ShareEnv, id: string): Promise<number> {
  const u = await used(env);
  const r = await env.SHARE_DB!.prepare(`SELECT ${u} AS n`).bind(id, now(), null, null, null, null, null, await accountHash(id)).first<{ n: number }>();
  return r?.n ?? 0;
}

/**
 * The account's usage, and what each part holds (§6.1): sharing's files, its
 * versions' manifests, and sync's files and documents.  `usage` is their sum,
 * against the one storage_bytes.  For display only: what is enforced is the
 * claim (above).  If the account object can't be reached, sync's claim stands
 * in for its parts.
 */
async function breakdown(env: ShareEnv, id: string): Promise<{ usage: number; usage_breakdown: { sharing_files: number; sharing_versions: number; sync_files: number; sync_documents: number; sync_claim?: number; claims?: number }; sync_retention?: { state: string; readonly_since: number | null; purge_after: number | null } }> {
  const db = env.SHARE_DB!;
  const t = now();
  const s = await db.prepare("SELECT (SELECT COALESCE(SUM(size), 0) FROM holdings WHERE account_id = ?1) + (SELECT COALESCE(SUM(bytes), 0) FROM reservations WHERE account_id = ?1 AND expires > ?2) AS files, (SELECT COALESCE(SUM(manifest_bytes), 0) FROM versions WHERE owner = ?1) AS versions").bind(id, t).first<{ files: number; versions: number }>();
  const parts = { sharing_files: s?.files ?? 0, sharing_versions: s?.versions ?? 0, sync_files: 0, sync_documents: 0 } as { sharing_files: number; sharing_versions: number; sync_files: number; sync_documents: number; sync_claim?: number; claims?: number };
  let retention: { state: string; readonly_since: number | null; purge_after: number | null } | undefined;
  if (env.SYNC_ACCOUNT) {
    const h = await accountHash(id);
    const row = await db.prepare("SELECT claim_bytes FROM sync_accounts WHERE account_hash = ?1 AND state <> 'purged'").bind(h).first<{ claim_bytes: number }>();
    if (row) {
      try {
        const u = await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + h)).usage({ account: id });
        if (u) {
          parts.sync_files = u.files;
          parts.sync_documents = u.documents;
          // (after a membership ends: read-only, and when the synced data will be deleted, §6.2)
          retention = u.retention;
        }
      } catch {
        parts.sync_claim = row.claim_bytes;
      }
    }
  }
  // (other holders' claims on the budget, budget_claims; named only when there are any)
  const claims = (await budgetClaims(env)) ? ((await db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM budget_claims WHERE account_id = ?1").bind(id).first<{ n: number }>())?.n ?? 0) : 0;
  if (claims > 0) parts.claims = claims;
  return { usage: parts.sharing_files + parts.sharing_versions + parts.sync_files + parts.sync_documents + (parts.sync_claim ?? 0) + claims, usage_breakdown: parts, ...(retention ? { sync_retention: retention } : {}) };
}

/**
 * At the edge (§6.1): sharing was refused for space, so sync is asked once to
 * give back the part of its claim it doesn't use.  True if it gave back any,
 * and the caller may try once more; false if there was none, sync isn't on
 * here, or its account object couldn't be reached (the refusal then stands:
 * never fail open).
 */
async function releaseSync(env: ShareEnv, id: string): Promise<boolean> {
  if (!env.SYNC_ACCOUNT) return false;
  try {
    const h = await accountHash(id);
    if (!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM sync_accounts WHERE account_hash = ?1 AND state <> 'purged' AND claim_bytes > 0").bind(h).first())) return false;
    return (await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + h)).releaseClaim({ account: id })).released > 0;
  } catch {
    return false;
  }
}

/** Reserve bytes for an R2 object about to be written: one conditional INSERT. */
async function reserve(env: ShareEnv, who: Who, bytes: number, limit: number, key: string, again = true): Promise<{ id: string; expires: number } | null> {
  const db = env.SHARE_DB!;
  const rid = crypto.randomUUID();
  const t = now();
  const h = await accountHash(who.id);
  try {
    const u = await used(env);
    const r = (await db.batch([...live(db, who), db.prepare(`INSERT INTO reservations (id, account_id, bytes, key, expires) SELECT ?3, ?1, ?4, ?5, ?6 WHERE ${u} + ?4 <= ?7`).bind(who.id, t, rid, bytes, key, t + RESERVE_SECONDS, limit, h)])) as D1Result<unknown>[];
    if (r[2]?.meta?.changes === 1) return { id: rid, expires: t + RESERVE_SECONDS };
  } catch {
    return null;
  }
  // (refused for space: sync gives back what it doesn't use, and this is tried once more, §6.1)
  return again && (await releaseSync(env, who.id)) ? reserve(env, who, bytes, limit, key, false) : null;
}
/** Batch statements that use up the reservation, failing the batch if it expired or was reclaimed. */
const consume = (db: D1, rid: string) => [
  ...guard(db, "EXISTS (SELECT 1 FROM reservations WHERE id = ?1 AND expires > ?2)", rid, now()),
  db.prepare("DELETE FROM reservations WHERE id = ?1").bind(rid),
];

/** An R2 write whose D1 write failed: undo it now if possible (else the scheduled job does). */
async function abandon(env: ShareEnv, key: string, rid: string) {
  try {
    await env.SHARE_BUCKET!.delete(key);
    await env.SHARE_DB!.prepare("DELETE FROM reservations WHERE id = ?1").bind(rid).run();
  } catch {}
}

// ---- uploading

async function check(req: Request, env: ShareEnv, who: Who): Promise<Response> {
  const id = who.id;
  const body = (await req.json().catch(() => null)) as { blobs?: { sha256: string; size: number }[] } | null;
  const blobs = body?.blobs;
  if (!Array.isArray(blobs) || blobs.length > MAX_FILES || !blobs.every((b) => b && HEX64.test(b.sha256) && Number.isSafeInteger(b.size) && b.size >= 0)) return err(400, "bad request");
  const lim = await limits(env, who);
  if (!lim) return err(403, "uploads need an account in good standing");
  const max = Math.min(lim.max_file_bytes, MAX_PUT);
  const big = blobs.find((b) => b.size > max);
  if (big) return json({ error: "file too large", sha256: big.sha256, max_file_bytes: max }, 413);
  const held = new Set<string>();
  for (let i = 0; i < blobs.length; i += 90) {
    const part = blobs.slice(i, i + 90).map((b) => b.sha256);
    const r = await env.SHARE_DB!.prepare(`SELECT sha256 FROM holdings WHERE account_id = ?1 AND sha256 IN (${ph(part.length, 2)})`).bind(id, ...part).all<{ sha256: string }>();
    for (const x of r.results) held.add(x.sha256);
  }
  const missing = [...new Map(blobs.filter((b) => !held.has(b.sha256)).map((b) => [b.sha256, b])).values()];
  // (advisory: each PUT reserves its bytes atomically; at the edge, sync gives back what it doesn't
  // use first, §6.1)
  const adding = missing.reduce((s, b) => s + b.size, 0);
  let inUse = await usage(env, id);
  if (inUse + adding > lim.storage_bytes && (await releaseSync(env, id))) inUse = await usage(env, id);
  if (inUse + adding > lim.storage_bytes) return json({ error: "over your storage limit", used: inUse, adding, storage_bytes: lim.storage_bytes }, 413);
  return json({ missing: missing.map((b) => b.sha256) });
}

async function putBlob(req: Request, env: ShareEnv, who: Who, sha: string): Promise<Response> {
  const id = who.id;
  const cl = req.headers.get("content-length");
  if (!cl || !/^\d{1,12}$/.test(cl)) return err(411, "content-length required");
  const size = Number(cl);
  const lim = await limits(env, who);
  if (!lim) return err(403, "uploads need an account in good standing");
  if (size > Math.min(lim.max_file_bytes, MAX_PUT)) return err(413, "file too large");
  const db = env.SHARE_DB!;
  if (await db.prepare("SELECT 1 AS x FROM holdings WHERE account_id = ?1 AND sha256 = ?2").bind(id, sha).first()) return json({ ok: true });
  const key = await newKey(id);
  const res = await reserve(env, who, size, lim.storage_bytes, key);
  if (!res) return err(413, "over your storage limit");
  const rid = res.id;
  let obj: { size: number } | null = null;
  try {
    // R2 refuses the upload unless the bytes hash to sha
    obj = await env.SHARE_BUCKET!.put(key, req.body ?? new ArrayBuffer(0), { sha256: sha, httpMetadata: { contentType: "application/octet-stream" } });
  } catch {}
  if (!obj || obj.size !== size) {
    await abandon(env, key, rid);
    return err(400, obj ? "the file's size is not its content-length" : "the file's SHA-256 does not match");
  }
  // (an upload outlives its reservation: the scheduled job may reclaim it, so this one is abandoned)
  if (now() >= res.expires) {
    await abandon(env, key, rid);
    return err(408, "the upload took too long; try again");
  }
  const t = now();
  try {
    await db.batch([
      ...live(db, who),
      ...consume(db, rid),
      // (the same file uploaded twice at once: this copy is not needed)
      db.prepare("INSERT INTO r2_deletes (key, created) SELECT ?3, ?4 WHERE EXISTS (SELECT 1 FROM holdings WHERE account_id = ?1 AND sha256 = ?2)").bind(id, sha, key, t),
      db.prepare("INSERT INTO holdings (account_id, sha256, size, key, created) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING").bind(id, sha, size, key, t),
    ]);
  } catch {
    await abandon(env, key, rid);
    return err(403, "uploads need an account in good standing");
  }
  return json({ ok: true });
}

async function createCollection(env: ShareEnv, who: Who, body: { title?: unknown } | null): Promise<Response> {
  const id = who.id;
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 200) : "";
  if (!title) return err(400, "a title is required");
  if (!(await limits(env, who))) return err(403, "uploads need an account in good standing");
  const cid = newId();
  const t = now();
  const db = env.SHARE_DB!;
  let r: D1Result<unknown>[];
  try {
    r = (await db.batch([...live(db, who), db.prepare("INSERT INTO collections (id, owner, title, created, updated) SELECT ?2, ?1, ?3, ?4, ?4 WHERE (SELECT COUNT(*) FROM collections WHERE owner = ?1) < ?5").bind(id, cid, title, t, MAX_COLLECTIONS)])) as D1Result<unknown>[];
  } catch {
    return err(401, "sign in first");
  }
  if (r[2]?.meta?.changes !== 1) return err(403, `at most ${MAX_COLLECTIONS} collections`);
  return json({ id: cid }, 201);
}

const LICENSE = /^[A-Za-z0-9.+\- ()]{1,64}$/;

const ATTEMPT = /^[0-9a-f]{32}$/;
/** The site licences that private links count (paid.ts): none has been set. */
const LINK_SITES = NO_SITES;
/** Whether the account may make a private link now: it is paid (paid.ts); null: that couldn't be read, which is no answer, so
 * nobody is told they aren't. */
async function privateLinks(db: D1, id: string): Promise<boolean | null> {
  try { return (await paidNow(db, id, now(), LINK_SITES)).paid; } catch { return null; }
}
/** The same inside the transaction that makes one: it fails unless the account is paid then. */
const paidStill = (db: D1, id: string, t: number) => guard(db, PAID("?1", "?2", "?3", "?4"), id, t, freshAfter(t), domainsValue(LINK_SITES));
/** The refusal for an answer of privateLinks that isn't yes. */
const notPaid = (may: false | null) => (may === false ? json({ error: "plan_required" }, 403) : json({ error: "plan_unknown" }, 503));
/** What the server lists of a private link (design/e2e-encryption.md §5, sealed in the page by web/workspace/e2e/link-seal.ts):
 * "m", its sealed manifest, and "0" up, its sealed files.  No other name, no title and nobody's name: those are sealed in "m",
 * so a page that sent one by mistake is refused, not listened to. */
function privateForm(body: CommitBody, files: { path: string }[]): string | null {
  if (body.title !== undefined || body.author !== undefined || body.license !== undefined) return "a private link's title, author and license are sealed in it";
  const names = new Set(files.map((f) => f.path));
  if (!names.has("m") || files.length < 2 || files.some((f, i) => i < files.length - 1 && !names.has(`${i}`))) return "a private link's files are m, and 0 up";
  return null;
}
const shareUrls = (cid: string, version: string) => ({ url: `/s/${cid}`, frozen: `/s/${cid}@${version.slice(0, 16)}` });

/** A new version of one of the account's collections. */
async function commit(req: Request, env: ShareEnv, who: Who, cid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as CommitBody | null;
  return commitVersion(env, who, body, cid, null);
}

/**
 * A new share: its collection and its first version, in one transaction, with
 * the attempt's receipt (plan-upload-leak r3 §3b).  `attempt` is the page's
 * random 128 bits, kept with the notebook until the share is made: a retry of
 * it (its response lost, the page reloaded) is answered from the receipt.
 */
async function firstUpload(env: ShareEnv, who: Who, body: CommitBody & { attempt?: unknown }): Promise<Response> {
  if (body.kind !== "private" && (typeof body.title !== "string" || !body.title.trim())) return err(400, "a title is required");
  if (typeof body.attempt !== "string" || !ATTEMPT.test(body.attempt)) return err(400, "attempt: 32 hex digits");
  return commitVersion(env, who, body, null, body.attempt);
}

/**
 * What a retry of an attempt gets, if the attempt made a share already: its
 * own version (not the share's latest) when it asks for the same contents; a
 * 409 naming that share when it asks for other contents (never a success:
 * the share holds what the first request sent); a 410 once the share was
 * deleted.  Null when the attempt made nothing yet.
 */
async function replay(env: ShareEnv, owner: string, attemptHash: string, digest: string): Promise<Response | null> {
  const db = env.SHARE_DB!;
  const r = await db.prepare("SELECT request_digest, collection, version, state FROM upload_receipts WHERE owner = ?1 AND attempt_hash = ?2").bind(owner, attemptHash).first<{ request_digest: string; collection: string; version: string; state: string }>();
  if (!r) return null;
  const live = r.state === "committed" && (await db.prepare("SELECT kind FROM collections WHERE id = ?1 AND owner = ?2").bind(r.collection, owner).first<{ kind: string }>());
  if (!live) return json({ error: "attempt_retired" }, 410);
  if (r.request_digest !== digest) return json({ error: "attempt_used", collection: r.collection, version: r.version, kind: live.kind, ...shareUrls(r.collection, r.version) }, 409);
  return json({ version: r.version, collection: r.collection, kind: live.kind, ...shareUrls(r.collection, r.version) }, 200);
}

type CommitBody = { kind?: unknown; title?: unknown; license?: unknown; author?: unknown; files?: unknown };

/** A version: of collection `cidIn`, or (cidIn null) of a new one, made by `attempt`. */
async function commitVersion(env: ShareEnv, who: Who, body: CommitBody | null, cidIn: string | null, attempt: string | null): Promise<Response> {
  const id = who.id;
  const db = env.SHARE_DB!;
  // (said by the page before anything is sent, and never decided here in its place)
  const kind = body?.kind ?? "public";
  if (kind !== "public" && kind !== "private") return err(400, "kind: public or private");
  let col: { owner: string; latest: string | null; title: string; kind: string } | null = null;
  if (cidIn !== null) {
    col = await db.prepare("SELECT owner, latest, title, kind FROM collections WHERE id = ?1").bind(cidIn).first<{ owner: string; latest: string | null; title: string; kind: string }>();
    if (!col || col.owner !== id) return err(404, "no such collection");
    // (a link stays what it was made as: the other kind is another link)
    if (col.kind !== kind) return json({ error: "other_kind", kind: col.kind }, 409);
  }
  const files = body?.files;
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return err(400, "files: 1 to 10000 entries");
  const seen = new Set<string>();
  for (const f of files) {
    if (!f || !validPath(f.path) || !HEX64.test(f.sha256) || !Number.isSafeInteger(f.size) || f.size < 0) return err(400, `bad file entry ${JSON.stringify(f).slice(0, 200)}`);
    if (seen.has(f.path)) return err(400, `duplicate path ${f.path}`);
    seen.add(f.path);
  }
  const wrong = kind === "private" ? privateForm(body!, files) : null;
  if (wrong) return err(400, wrong);
  const title = typeof body?.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : col?.title ?? "";
  if (body?.license !== undefined && !(typeof body.license === "string" && LICENSE.test(body.license))) return err(400, "license: an SPDX identifier");
  // (who it's by, as the publisher typed it, shown on the page as "by <it>": any names, or none (empty), never taken
  // from an account and never checked against one; plain text on one line, at most MAX_AUTHOR characters)
  let author: string | undefined;
  if (body?.author !== undefined && body.author !== null) {
    if (typeof body.author !== "string" || /[\u0000-\u001f\u007f]/.test(body.author)) return err(400, "author: plain text on one line");
    const a = body.author.trim();
    if (a.length > MAX_AUTHOR) return err(400, `author: at most ${MAX_AUTHOR} characters`);
    author = a || undefined;
  }
  const listed = files.map((f: { path: string; sha256: string; size: number }) => ({ path: f.path, sha256: f.sha256, size: f.size })).sort((a, b) => (a.path < b.path ? -1 : 1));
  // (a first upload's receipt: its attempt, and what it asked for, exactly the manifest's own fields)
  let attemptHash: string | null = null, digest: string | null = null;
  if (attempt !== null) {
    attemptHash = await sha256Hex("sagebrush-attempt\n" + attempt);
    digest = await sha256Hex(canonical({ ...(kind === "private" ? { kind } : {}), title, license: body?.license ?? null, author, files: listed }));
    const again = await replay(env, id, attemptHash, digest);
    if (again) return again;
  }
  // (a private link is for an account that is paid, asked as each version is made, here and again as it's written; those it
  // has stay as they are once that ends.  Not known: neither made, nor made public in its place)
  if (kind === "private") {
    const may = await privateLinks(db, id);
    if (may !== true) return notPaid(may);
  }
  // (after the receipt: a retry's answer needs no limits, and what follows may wait on a grants read)
  const lim = await limits(env, who);
  if (!lim) return err(403, "uploads need an account in good standing");
  // every file must be one this account has uploaded, at its stated size
  // (a held file's size can't change: it is the size of bytes with that hash)
  const shas = [...new Set(files.map((f: { sha256: string }) => f.sha256))];
  const sizes = new Map<string, number>();
  for (let i = 0; i < shas.length; i += 90) {
    const part = shas.slice(i, i + 90);
    const r = await db.prepare(`SELECT sha256, size FROM holdings WHERE account_id = ?1 AND sha256 IN (${ph(part.length, 2)})`).bind(id, ...part).all<{ sha256: string; size: number }>();
    for (const x of r.results) sizes.set(x.sha256, x.size);
  }
  for (const f of files) if (sizes.get(f.sha256) !== f.size) return err(409, `not uploaded: ${f.path}`);
  const t = now();
  const cid = cidIn ?? newId();
  const manifest = {
    format: "sagebrush-collection",
    version: 1,
    ...(kind === "private" ? { kind } : {}),
    collection: cid,
    created: new Date(t * 1000).toISOString(),
    title,
    license: body?.license,
    author,
    parent: col?.latest ?? undefined,
    files: listed,
  };
  const text = canonical(manifest);
  const bytes = enc.encode(text).length;
  const hash = await sha256Hex(text);
  const key = await newKey(id);
  // (a manifest is stored and counted as the account's bytes too)
  const res = await reserve(env, who, bytes, lim.storage_bytes, key);
  if (!res) return err(413, "over your storage limit");
  const rid = res.id;
  try {
    await env.SHARE_BUCKET!.put(key, text, { sha256: hash, httpMetadata: { contentType: "application/json" } });
  } catch {
    await abandon(env, key, rid);
    return err(503, "storage failed; try again");
  }
  const size = [...sizes.values()].reduce((s, n) => s + n, 0);
  const stmts: D1Stmt[] = [
    // (the same version committed twice: this copy of its manifest is not needed)
    db.prepare("INSERT INTO r2_deletes (key, created) SELECT ?2, ?3 WHERE EXISTS (SELECT 1 FROM versions WHERE hash = ?1)").bind(hash, key, t),
    // (a new share: its collection, and its attempt's receipt, exist only if this version does; the
    // receipt's plain INSERT fails the batch for an attempt already used, or retired by a deletion)
    ...(attemptHash !== null
      ? [
          db.prepare("INSERT INTO collections (id, owner, title, created, updated, latest, kind) VALUES (?1, ?2, ?3, ?4, ?4, NULL, ?5)").bind(cid, id, title, t, kind),
          db.prepare("INSERT INTO upload_receipts (owner, attempt_hash, request_digest, collection, version, state, created) VALUES (?1, ?2, ?3, ?4, ?5, 'committed', ?6)").bind(id, attemptHash, digest, cid, hash, t),
          ...guard(db, "(SELECT COUNT(*) FROM collections WHERE owner = ?1) <= ?2", id, MAX_COLLECTIONS),
        ]
      : []),
    db.prepare(`INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes, title, state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ${FIRST_STATE("?9")}) ON CONFLICT(hash) DO NOTHING`).bind(hash, cid, id, t, size, key, bytes, title, kind),
  ];
  for (let i = 0; i < shas.length; i += 500) {
    const part = shas.slice(i, i + 500);
    stmts.push(db.prepare("INSERT INTO version_blobs (version, sha256) SELECT ?1, value FROM json_each(?2) WHERE true ON CONFLICT DO NOTHING").bind(hash, JSON.stringify(part)));
  }
  stmts.push(
    db.prepare("UPDATE collections SET latest = ?1, updated = ?2, title = ?3 WHERE id = ?4").bind(hash, t, title, cid),
    ...consume(db, rid),
    // the checks made above, again, inside the transaction: the session is
    // live, the collection is still its own and under the version limit, and
    // every file is still held
    ...live(db, who),
    ...(kind === "private" ? paidStill(db, id, now()) : []),
    ...guard(db, `EXISTS (SELECT 1 FROM collections WHERE id = ?2 AND owner = ?1)
      AND (SELECT COUNT(*) FROM versions WHERE collection = ?2) <= ?4
      AND NOT EXISTS (SELECT 1 FROM version_blobs vb WHERE vb.version = ?3 AND NOT EXISTS (SELECT 1 FROM holdings h WHERE h.account_id = ?1 AND h.sha256 = vb.sha256))`, id, cid, hash, MAX_VERSIONS),
  );
  try {
    await db.batch(stmts);
  } catch {
    await abandon(env, key, rid);
    if (attemptHash !== null) {
      // (the same attempt's twin, committed meanwhile, answers as a retry would; else the limit, or a change)
      const again = await replay(env, id, attemptHash, digest!);
      if (again) return again;
      const n = await db.prepare("SELECT COUNT(*) AS n FROM collections WHERE owner = ?1").bind(id).first<{ n: number }>();
      if ((n?.n ?? 0) >= MAX_COLLECTIONS) return err(403, `at most ${MAX_COLLECTIONS} collections`);
    }
    if (kind === "private") {
      const may = await privateLinks(db, id);
      if (may !== true) return notPaid(may);
    }
    return err(409, "the collection or its files changed; upload again");
  }
  return json({ version: hash, collection: cid, kind, ...shareUrls(cid, hash) }, 201);
}

// ---- reading

/** Whether the owner of collection `c` is blocked (SQL, 0 or 1), which takes down what they published until it is undone.
 * Only with WorkOS sign-in: a self-hosted site also disables an account while its password is being changed. */
const ownerBlocked = (env: ShareEnv) => (workosMode(env) ? "EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = c.owner AND a.disabled IS NOT NULL)" : "0");

/**
 * A share's title for its page's link preview (share-ux-plan r2 §6): what
 * the page itself shows as its title.  D1 only (two reads), never the R2
 * manifest; the version resolved as getCollection does, the latest or a
 * unique prefix.  Null for anything but a live, unambiguous version with a
 * stored title (an unknown, deleted or purged share, a pre-migration old
 * version), for a deployment without D1, and on any error: the caller then
 * serves the generic page.  Nothing is cached, so a deletion or a purge is
 * seen by the next request everywhere (a purge from its first step, which marks
 * the owner as being deleted), as is a blocked owner.
 */
export async function sharePreview(env: ShareEnv, cid: string, at: string | null): Promise<{ title: string; version: string } | null> {
  try {
    const db = env.SHARE_DB;
    if (!db || !/^[a-z2-7]{12}$/.test(cid) || (at !== null && !/^[0-9a-f]{8,64}$/.test(at))) return null;
    const col = await db.prepare(`SELECT latest FROM collections c WHERE id = ?1 AND ${OWNER_PUBLIC} AND NOT ${ownerBlocked(env)}`).bind(cid).first<{ latest: string | null }>();
    if (!col?.latest) return null;
    // (only a version that may be shown: shown.ts)
    const v = at === null ? await latestShown(db, cid) : await versionAt(db, cid, at).then((x) => (x?.shown ? x : null));
    if (!v) return null;
    const title = `${v.title ?? ""}`.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
    return title ? { title, version: v.hash } : null;
  } catch {
    return null;
  }
}

async function getCollection(env: ShareEnv, cid: string, at: string | null): Promise<Response> {
  const db = env.SHARE_DB!;
  const col = await db.prepare(`SELECT latest, kind, ${ownerBlocked(env)} AS blocked FROM collections c WHERE id = ?1 AND ${OWNER_PUBLIC}`).bind(cid).first<{ latest: string | null; kind: string; blocked: number }>();
  if (!col || !col.latest) return err(404, "no such collection, or it was deleted by its owner");
  // (not a 404, which tells the owner's own page that the share is gone for good, and to forget it)
  if (col.blocked) return err(403, "this collection isn't available");
  if (at && !/^[0-9a-f]{8,64}$/.test(at)) return err(400, "bad version");
  // (a reader's latest is the newest version that may be shown (shown.ts), the author's own newest or one before it)
  const latest = await latestShown(db, cid);
  const v = at === null ? latest : await versionAt(db, cid, at);
  if (at !== null && !v) return err(404, "no such version");
  // (as for a blocked owner, not a 404: the share is still there, and its author's page must not forget it)
  if (!v || !latest || ("shown" in v && !v.shown)) return err(403, "this collection isn't available");
  const o = await env.SHARE_BUCKET!.get(v.manifest_key);
  if (!o) return err(404, "no such version");
  return json({ id: cid, version: v.hash, latest: latest.hash, kind: col.kind, files_origin: env.FILES_ORIGIN ?? null, manifest: JSON.parse(await new Response(o.body).text()) });
}

/** one of the account's collections, its versions oldest first (the n-th is version n); 404 for a collection that isn't theirs */
async function versionsOf(env: ShareEnv, id: string, cid: string): Promise<Response> {
  const db = env.SHARE_DB!;
  const c = await db.prepare("SELECT owner, latest FROM collections WHERE id = ?1").bind(cid).first<{ owner: string; latest: string | null }>();
  if (!c || c.owner !== id) return err(404, "no such collection");
  const r = await db.prepare("SELECT hash, created, size, title FROM versions WHERE collection = ?1 ORDER BY created, rowid").bind(cid).all();
  return json({ latest: c.latest, versions: r.results });
}

async function mine(env: ShareEnv, id: string): Promise<Response> {
  const r = await env.SHARE_DB!.prepare("SELECT id, title, created, updated, latest, kind FROM collections WHERE owner = ?1 ORDER BY updated DESC").bind(id).all();
  return json({ collections: r.results });
}

// ---- deleting

/**
 * Delete one collection: its rows, and (into the outbox) its manifests and
 * the files no other version of the owner's uses, in one transaction.  Its
 * files stop being served at once; R2 follows (drain).
 */
async function deleteCollection(env: ShareEnv, who: Who, cid: string): Promise<{ bytes: number } | "ended" | "gone"> {
  const db = env.SHARE_DB!;
  const account = who.id;
  const t = now();
  // (held files this collection uses that no other collection of the owner's does)
  const unused = `SELECT h.sha256 FROM holdings h WHERE h.account_id = ?1 AND h.sha256 IN (SELECT vb.sha256 FROM version_blobs vb JOIN versions v ON v.hash = vb.version WHERE v.collection = ?2)
    AND NOT EXISTS (SELECT 1 FROM version_blobs vb JOIN versions v ON v.hash = vb.version WHERE vb.sha256 = h.sha256 AND v.owner = ?1 AND v.collection <> ?2)`;
  const b = await db.prepare(`SELECT COALESCE(SUM(size), 0) AS n FROM holdings WHERE account_id = ?1 AND sha256 IN (${unused})`).bind(account, cid).first<{ n: number }>();
  // (the session and the ownership checked again inside the transaction: a sign-out, or a twin delete, during the
  // awaits above leaves everything as it was)
  const stmts = [
    ...live(db, who),
    ...guard(db, "EXISTS (SELECT 1 FROM collections WHERE id = ?2 AND owner = ?1)", account, cid),
    db.prepare("INSERT OR IGNORE INTO r2_deletes (key, created) SELECT manifest_key, ?2 FROM versions WHERE collection = ?1").bind(cid, t),
    db.prepare(`INSERT OR IGNORE INTO r2_deletes (key, created) SELECT key, ?3 FROM holdings WHERE account_id = ?1 AND sha256 IN (${unused})`).bind(account, cid, t),
    db.prepare(`DELETE FROM holdings WHERE account_id = ?1 AND sha256 IN (${unused})`).bind(account, cid),
    db.prepare("DELETE FROM version_blobs WHERE version IN (SELECT hash FROM versions WHERE collection = ?1)").bind(cid),
    db.prepare("DELETE FROM versions WHERE collection = ?1").bind(cid),
    db.prepare("DELETE FROM collections WHERE id = ?1").bind(cid),
    // (its first upload's attempt can never make a share again: a retry of it gets 410)
    db.prepare("UPDATE upload_receipts SET state = 'retired', retired = ?3 WHERE owner = ?1 AND collection = ?2 AND state = 'committed'").bind(account, cid, t),
    // (and at most RETIRED_RECEIPTS_MAX of them per account, the newest)
    db.prepare("DELETE FROM upload_receipts WHERE owner = ?1 AND state = 'retired' AND rowid NOT IN (SELECT rowid FROM upload_receipts WHERE owner = ?1 AND state = 'retired' ORDER BY retired DESC, rowid DESC LIMIT ?2)").bind(account, RETIRED_RECEIPTS_MAX),
  ];
  try {
    await db.batch(stmts);
  } catch (e) {
    if (!(await isLive(db, who))) return "ended";
    if (!(await db.prepare("SELECT 1 AS x FROM collections WHERE id = ?1 AND owner = ?2").bind(cid, account).first())) return "gone";
    throw e;
  }
  return { bytes: b?.n ?? 0 };
}

/**
 * An account's grants at its purge (grants design d1 §4, d1r1 G2, William's Q3: anonymize, keep the audit trail): every
 * active grant is revoked, with its audit row; the holder's id becomes the account's hash (as tombstones keep it); and
 * every free-text field becomes the fixed "removed".  A Stripe grant's source_ref, the Stripe object id, is kept on
 * purpose: it points at Stripe's own records, which Stripe keeps under its accounting retention, and nothing beside it
 * here names the person.  An admin grant's source_ref is the admin's own request id, free text, so it becomes
 * "purged:<grant id>": unique, and outside the request id grammar (no ":"), so no admin request can take it first and
 * block the purge on the UNIQUE.  Every request hash (of the raw account id) goes.
 * The account's id is replaced by its hash wherever it appears as an admin too (created_by, revoked_by, the audit's actor),
 * and its rate rows go.  In the batch that marks the account deleting, so nothing new can name it after.
 * Where only what the account shared is deleted (`closes` false), what it pays for stays its own: those grants are left alone.
 */
function grantsPurge(db: D1, account: string, h: string, t: number, closes: boolean): D1Stmt[] {
  const ITS = closes ? "" : " AND source <> 'stripe'";
  return [
    // (a class the account holds (0020) isn't revoked: its students keep it to its end; its holder becomes the hash)
    db.prepare(`INSERT INTO grant_audit (grant_id, at, actor, action, detail) SELECT id, ?2, 'purge', 'revoke', NULL FROM grants WHERE account_id = ?1 AND revoked_at IS NULL AND id NOT IN (SELECT grant_id FROM grant_classes)${ITS}`).bind(account, t),
    db.prepare(`UPDATE grant_audit SET detail = 'removed' WHERE detail IS NOT NULL AND grant_id IN (SELECT id FROM grants WHERE account_id = ?1${ITS})`).bind(account),
    db.prepare("UPDATE grant_audit SET actor = ?2 WHERE actor = ?1").bind(account, h),
    db.prepare(`UPDATE grants SET revoked_at = COALESCE(revoked_at, ?3), revoked_by = COALESCE(revoked_by, 'purge'), revoke_reason = 'removed',
      note = CASE WHEN note IS NULL THEN NULL ELSE 'removed' END, account_id = ?2,
      source_ref = CASE WHEN source = 'admin' THEN 'purged:' || id ELSE source_ref END, request_hash = NULL WHERE account_id = ?1 AND id NOT IN (SELECT grant_id FROM grant_classes)${ITS}`).bind(account, h, t),
    // (a class it holds: its holder anonymized, its request id replaced, and its free text erased as every grant's is: its
    // revocation reason, and its title (an admin may have typed a name there); it stays active for its students, who
    // don't need the title)
    db.prepare(`UPDATE grants SET account_id = ?2, source_ref = 'purged:' || id, request_hash = NULL, note = CASE WHEN note IS NULL THEN NULL ELSE 'removed' END, revoke_reason = CASE WHEN revoke_reason IS NULL THEN NULL ELSE 'removed' END WHERE account_id = ?1 AND id IN (SELECT grant_id FROM grant_classes)`).bind(account, h),
    db.prepare("UPDATE grants SET created_by = ?2 WHERE created_by = ?1").bind(account, h),
    db.prepare("UPDATE grants SET revoked_by = ?2 WHERE revoked_by = ?1").bind(account, h),
    db.prepare("DELETE FROM grant_admin_hits WHERE admin = ?1").bind(account),
    // (classes, 0020: the account's addresses leave every class list, each replaced with 'removed', while its identities
    // still name them (this batch runs before they go); it leaves every class it teaches, its id becoming its hash; and
    // where it edited a class as an admin, its id becomes its hash too)
    db.prepare("UPDATE grant_emails SET email = 'removed', removed_at = COALESCE(removed_at, ?2), removed_by = COALESCE(removed_by, 'purge') WHERE email IN (SELECT email FROM identities WHERE account_id = ?1 AND email IS NOT NULL)").bind(account, t),
    db.prepare("UPDATE grant_instructors SET removed_at = COALESCE(removed_at, ?3), removed_by = COALESCE(removed_by, 'purge'), account_id = ?2 WHERE account_id = ?1").bind(account, h, t),
    db.prepare("UPDATE grant_emails SET added_by = ?2 WHERE added_by = ?1").bind(account, h),
    db.prepare("UPDATE grant_emails SET removed_by = ?2 WHERE removed_by = ?1").bind(account, h),
    db.prepare("UPDATE grant_instructors SET added_by = ?2 WHERE added_by = ?1").bind(account, h),
    db.prepare("UPDATE grant_instructors SET removed_by = ?2 WHERE removed_by = ?1").bind(account, h),
    db.prepare("UPDATE grant_class_events SET actor = ?2 WHERE actor = ?1").bind(account, h),
  ];
}

/**
 * Delete everything of an account's.  First, atomically, mark it deleting
 * (no sessions, no writes from now on, and its shares' links stop) and drop its sessions; for the deletion of the
 * account itself (kind 'admin'), also a tombstone, so it never signs in again.  Then its
 * rows, and its whole R2 prefix into the outbox, which drain() empties (and
 * then finishes the purge).  Every step can run again: a purge cut short anywhere is run from its start by the next
 * scheduled job, until all of it is done.
 */
/** Another service's part of an account deletion's purge (kind 'admin'), registered at import: the sync service's
 * (sync/server.ts).  Called with the purge's own request id, every time the purge runs until it advances. */
type AccountPurgeHook = (env: ShareEnv, account: string, rid: string) => Promise<void>;
let accountPurgeHook: AccountPurgeHook | null = null;
export function onAccountPurge(hook: AccountPurgeHook | null): void {
  accountPurgeHook = hook;
}
/** Whether an account deletion's purge still waits for something of the account's elsewhere: its cloud volumes
 * (sync/server.ts).  Asked by drain before such a purge is done, and only then: it may delete.  Everything of the
 * account's here is gone by then, so what it waits for keeps no share readable and no remote connected. */
type AccountPurgeWaits = (env: ShareEnv, account: string) => Promise<boolean>;
let accountPurgeWaits: AccountPurgeWaits | null = null;
export function onAccountPurgeWaits(waits: AccountPurgeWaits | null): void {
  accountPurgeWaits = waits;
}
/** Whether this account's deletion may be done, asked where one has got to its files.  Fails closed: no answer, or none
 * registered where cloud volumes are bound, and it waits (saying so in the log, without the account): the scheduled job
 * asks again each time, so it goes on whenever they can be deleted. */
async function volumesGone(env: ShareEnv, account: string, h: string): Promise<boolean> {
  if (!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM purges WHERE account_hash = ?1 AND kind = 'admin' AND status = 'files' LIMIT 1").bind(h).first())) return false;
  const left = accountPurgeWaits ? await accountPurgeWaits(env, account).catch(() => true) : !!(env as { SYNC_VOLUME?: unknown }).SYNC_VOLUME;
  if (left) console.log(JSON.stringify({ code: "account_deletion_waits", for: "volumes" }));
  return !left;
}

/** A purge's first step, in one batch: the account marked as being deleted, its sessions ended and everything it could
 * still do with them, its name and addresses gone.  A person's own deletion commits it together with its record, so an
 * account whose deletion is asked for can't sign in from that moment. */
function closing(env: ShareEnv, account: string, h: string, t: number, admin: boolean): D1Stmt[] {
  const db = env.SHARE_DB!;
  return [
    db.prepare("INSERT INTO accounts (account_id, created, deleting) VALUES (?1, ?2, ?2) ON CONFLICT(account_id) DO UPDATE SET deleting = ?2, email = NULL, name = NULL, last_active = NULL").bind(account, t),
    // (with WorkOS sign-in: the account's WorkOS sessions queued for revoking, in the batch that drops them)
    ...(workosMode(env) ? [db.prepare("INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT DISTINCT provider_sid, account_id, 'deleted', ?2, ?2 FROM sessions WHERE account_id = ?1 AND provider_sid IS NOT NULL").bind(account, t)] : []),
    // (its sessions end here, not through endAllSessions, so the onSessionsEnded hooks don't see them: safe, since this
    // batch marks the account deleting, which fails every live() check, and the sync service's own purge removes the
    // account's sockets and objects)
    // (each browser's is noted for that browser, endedWhy, without the account, and so is what was noted before: from here
    // on nothing there leads to it)
    ...(admin && workosMode(env)
      ? [
          db.prepare("UPDATE ended_sessions SET why = 'closed', account_id = NULL WHERE account_id = ?1").bind(account),
          db.prepare(`INSERT INTO ended_sessions (token_hash, why, account_id, ends) SELECT token_hash, 'closed', NULL, MAX(expires, COALESCE(abs_expires, 0)) FROM sessions WHERE account_id = ?1 AND kind <> '${SIGNER_KIND}' ON CONFLICT (token_hash) DO NOTHING`).bind(account),
        ]
      : []),
    db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(account),
    // (the sessions' admin grants with them: admin-visibility-plan r1h §1.8)
    db.prepare("DELETE FROM admin_grants WHERE account_id = ?1").bind(account),
    ...(admin
      ? [
          db.prepare("INSERT OR IGNORE INTO tombstones (account_hash, created) VALUES (?1, ?2)").bind(h, t),
          db.prepare("DELETE FROM account_limits WHERE account_id = ?1").bind(account),
          db.prepare("DELETE FROM admin_form_tokens WHERE account_id = ?1").bind(account),
        ]
      : []),
    ...grantsPurge(db, account, h, t, admin),
    // (what it pays: its customer at Stripe goes on the list of what must end there (0027, billing/plan.ts endAtStripe),
    // and its subscription by itself, since the customer may have to stay until what we owe back is settled (0028); that
    // list, and the card that had a trial, know the account by its hash from now on.  Both migrations are required before
    // this server is deployed)
    ...(admin
      ? [
          db.prepare(`INSERT INTO billing_ends (id, created_at, customer_id, charge_id, subscription_id, account_id, why)
            SELECT x.id, ?2, x.customer_id, x.charge_id, x.subscription_id, ?3, CASE x.state WHEN 'trial' THEN 'closed in the trial' ELSE 'closed' END FROM (
              SELECT customer_id AS id, customer_id, charge_id, subscription_id, state FROM billing_accounts WHERE account_id = ?1
              UNION ALL SELECT subscription_id, customer_id, charge_id, subscription_id, state FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS NOT NULL) x
            WHERE true ON CONFLICT (id) DO UPDATE SET how = 'now', created_at = excluded.created_at, tried_at = NULL, why = excluded.why WHERE how = 'end'`).bind(account, t, h),
          db.prepare("UPDATE billing_ends SET account_id = ?2 WHERE account_id = ?1").bind(account, h),
          db.prepare("UPDATE billing_owed SET account_id = ?2 WHERE account_id = ?1").bind(account, h),
          // (never looked at: nobody has had anything for what was paid until now, so none of it counts as used)
          db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT subscription_id, customer_id, account_id, COALESCE(paid_n, 0), ?2 FROM billing_accounts WHERE account_id = ?1 AND subscription_id IS NOT NULL ON CONFLICT DO NOTHING").bind(account, t),
          db.prepare("UPDATE billing_over SET account_id = ?2 WHERE account_id = ?1").bind(account, h),
          db.prepare("DELETE FROM billing_accounts WHERE account_id = ?1").bind(account),
          db.prepare("DELETE FROM billing_checkouts WHERE account_id = ?1").bind(account),
          db.prepare("UPDATE billing_trial_cards SET account_id = ?2, subscription_id = NULL, closed_at = ?3 WHERE account_id = ?1").bind(account, h, t),
        ]
      : []),
    // (the admin page's log keeps its visits, as it keeps the accounts an admin looked at: by hash)
    ...(admin ? [db.prepare("UPDATE admin_views SET admin_id = ?2 WHERE admin_id = ?1").bind(account, h)] : []),
    // (its identities' addresses, once the class lists above have been cleared of them; the identities themselves go last,
    // endSignIns)
    ...(admin ? [db.prepare("UPDATE identities SET email = NULL WHERE account_id = ?1").bind(account)] : []),
  ];
}

/** What the log says a deletion waits for at the sign-in service (endSignIns), and what a person has to do about it.  Names of
 * settings, never their values; and a query for the records of `issuer` that an account's own deletion waits for, not those of
 * an account that is only having what it shared deleted (a purge of another kind, whose person still signs in with them). */
const SIGN_IN_WAITS = {
  config: (names: string) => `This site's WorkOS configuration lacks ${names}. Set what is missing: the next daily job then ends the deletion.`,
  other_service: (issuer: string) => `This sign-in record is from another sign-in service than the one configured now, so this site can't delete the person there, and waits until somebody does. By hand: find the record (SELECT identity_id, issuer, subject FROM identities WHERE issuer = '${issuer.replaceAll("'", "''")}' AND account_id IN (SELECT account_id FROM purges WHERE kind = 'admin' AND status <> 'done' AND account_id IS NOT NULL)), delete that user at the service its issuer names, then delete that row of identities: the next daily job then ends the deletion.`,
  no_answer: () => "WorkOS didn't confirm that the person's user there is deleted. The next daily job asks again. If this line comes every day, look at the API key and at WorkOS's status.",
};
const signInWaits = (why: keyof typeof SIGN_IN_WAITS, todo: string, more: { issuer?: string; missing?: string[] } = {}) => console.log(JSON.stringify({ code: "account_deletion_waits", for: "sign_in", why, ...more, todo }));

/**
 * The last of a deleted account: its sign-in identities, each first at WorkOS (the person's user there, in this site's
 * environment, with its sessions), then its row here, with what was still to be revoked for them.  Whether none is left.
 * WorkOS not answering, or this site's key missing, leaves the identity, whose account can't sign in, and the purge
 * unfinished: the next scheduled job asks again, and the log says each time what is waited for and, where asking again
 * won't end it, what a person has to do (never whose it is).  Only with WorkOS: a self-hosted site's identities are its
 * own command's to delete.
 */
async function endSignIns(env: ShareEnv, account: string): Promise<boolean> {
  const db = env.SHARE_DB!, c = workosConfig(env);
  const all = (await db.prepare("SELECT identity_id, issuer, subject FROM identities WHERE account_id = ?1").bind(account).all<{ identity_id: string; issuer: string; subject: string }>()).results;
  if (!c) {
    const missing = workosMissing(env);
    if (all.length) signInWaits("config", SIGN_IN_WAITS.config(missing.join(", ")), { missing });
    return !all.length;
  }
  let left = false;
  for (const i of all) {
    const other = i.issuer !== c.issuer;
    if (other || (await deleteUser(c, i.subject)) !== "gone") {
      left = true;
      if (other) signInWaits("other_service", SIGN_IN_WAITS.other_service(i.issuer), { issuer: i.issuer });
      else signInWaits("no_answer", SIGN_IN_WAITS.no_answer());
      continue;
    }
    await db.batch([
      db.prepare("DELETE FROM identities WHERE identity_id = ?1").bind(i.identity_id),
      db.prepare("DELETE FROM revoke_outbox WHERE account_id = ?1 AND NOT EXISTS (SELECT 1 FROM identities WHERE account_id = ?1)").bind(account),
    ]);
  }
  return !left;
}

async function purgeAccount(env: ShareEnv, account: string, rid: string, admin: boolean): Promise<void> {
  const db = env.SHARE_DB!;
  const t = now();
  const h = await accountHash(account);
  await db.batch(closing(env, account, h, t, admin));
  // (an account deletion's purge, kind 'admin': the sync service's part too, through its registered hook (onAccountPurge,
  // sync/server.ts), an internal call to the account's object, never an HTTP route; a failure here leaves the purge
  // running, retried when its lease ends, and the object takes a repeat of the same request as one.  Fails closed: where
  // sync is bound but its hook was never registered (an entry that didn't import sync/server.ts), the purge waits rather
  // than finishing an account deletion with its synced data left behind)
  if (admin) {
    if (accountPurgeHook) await accountPurgeHook(env, account, rid);
    else if (env.SYNC_ACCOUNT) throw new Error("the sync service's purge hook isn't registered: the account's purge waits");
  }
  // (the account's remotes, web/remote: their enrolled keys, before the purge advances, so a failure here leaves it
  // running, retried when its lease ends; skipped where 0009 isn't applied yet)
  await purgeRemotes(env, account);
  // (the account's relay tokens and metering, web/cloud/hostrelay; skipped where 0023 isn't applied yet)
  await purgeHostRelay(env, account);
  // (an account deletion's only, as its cloud volumes: the copies of its hosts' folders, web/cloud/hostdrive, cut off from
  //  the account now, and removed now or by the daily job; skipped where 0025 isn't applied yet. Someone who deletes what
  //  they shared keeps them)
  if (admin) await purgeHostDrives(env as HostDriveEnv, account, (await db.prepare("SELECT created FROM purges WHERE request_id = ?1").bind(rid).first<{ created: number }>())?.created ?? 0);
  // (and its fleet: its hosts, their agents, grants and pairings, where this site has fleets)
  if (admin) await purgeFleet(env, account);
  // (and what `sagebrush remote` counted for it)
  if (admin) await db.prepare("DELETE FROM remote_usage WHERE account = ?1").bind(account).run();
  // (and which HEADs its volumes had in the last nights, records/word.ts: kept under its hash; skipped where that table isn't yet)
  if (admin) await db.prepare("DELETE FROM copy_heads WHERE account = ?1").bind(h).run().catch((e) => { if (!/no such table/i.test(String((e as Error)?.message))) throw e; });
  const counts = await db.prepare(`SELECT (SELECT COUNT(*) FROM collections WHERE owner = ?1) AS c, (SELECT COALESCE(SUM(size), 0) FROM holdings WHERE account_id = ?1) + (SELECT COALESCE(SUM(manifest_bytes), 0) FROM versions WHERE owner = ?1) AS b`).bind(account).first<{ c: number; b: number }>();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO r2_deletes (key, prefix, account_id, purge, created) VALUES (?1, 1, ?2, ?3, ?4)").bind(await prefixOf(account), account, rid, t),
    db.prepare("DELETE FROM version_blobs WHERE version IN (SELECT hash FROM versions WHERE owner = ?1)").bind(account),
    db.prepare("DELETE FROM versions WHERE owner = ?1").bind(account),
    db.prepare("DELETE FROM collections WHERE owner = ?1").bind(account),
    // (an account deleted by the admin purge never comes back: its receipts go; one deleting its own shares
    // may sign in again, and a retry of an old attempt then gets 410, not a new share)
    admin
      ? db.prepare("DELETE FROM upload_receipts WHERE owner = ?1").bind(account)
      : db.prepare("UPDATE upload_receipts SET state = 'retired', retired = ?2 WHERE owner = ?1 AND state = 'committed'").bind(account, t),
    ...(admin ? [] : [db.prepare("DELETE FROM upload_receipts WHERE owner = ?1 AND state = 'retired' AND rowid NOT IN (SELECT rowid FROM upload_receipts WHERE owner = ?1 AND state = 'retired' ORDER BY retired DESC, rowid DESC LIMIT ?2)").bind(account, RETIRED_RECEIPTS_MAX)]),
    db.prepare("DELETE FROM holdings WHERE account_id = ?1").bind(account),
    db.prepare("DELETE FROM limits_cache WHERE account_id = ?1").bind(account),
    // (added to what an earlier run of it removed: a purge waiting for sync's deletion runs again, with nothing left to count.
    // Its lease stays, as when it last ran: scheduled takes the least recently run first)
    db.prepare("UPDATE purges SET status = 'files', collections = COALESCE(collections, 0) + ?2, bytes = COALESCE(bytes, 0) + ?3 WHERE request_id = ?1").bind(rid, counts?.c ?? 0, counts?.b ?? 0),
  ]);
  if (admin && workosMode(env)) await endSignIns(env, account);
}

/** Run a purge, if no one else is running it (a lease, so a crashed run is taken over). */
async function runPurge(env: ShareEnv, rid: string): Promise<void> {
  const db = env.SHARE_DB!;
  const t = now();
  const claim = await db.prepare("UPDATE purges SET status = 'running', lease = ?2 WHERE request_id = ?1 AND kind <> 'collection' AND (status = 'pending' OR (status = 'running' AND lease < ?3))").bind(rid, t + 300, t).run();
  if (claim.meta?.changes !== 1) return;
  const p = await db.prepare("SELECT kind, account_id FROM purges WHERE request_id = ?1").bind(rid).first<{ kind: string; account_id: string }>();
  if (p?.account_id) await purgeAccount(env, p.account_id, rid, p.kind === "admin");
  await drain(env);
}

/**
 * With a database that may be older than the files (INVENTORY): the time (ms) before which a file must have come to go
 * with the account's own "delete everything I shared"; null: whenever it came (an account deleted for good, or a request
 * made since the database is `held`: nobody can share until that has ended).  A request from before may have ended long
 * ago, and the account have shared again since; one without its record says nothing, so its files stay.
 */
async function askedBefore(db: D1, account: string | null, held: number): Promise<number | null> {
  const p = await db.prepare("SELECT MAX(created) AS t, MAX(kind = 'admin') AS admin FROM purges WHERE account_id = ?1 AND kind <> 'collection' AND status <> 'done'").bind(account).first<{ t: number | null; admin: number | null }>();
  return p?.admin || (p?.t ?? 0) >= Math.floor(held / 1000) ? null : ((p?.t ?? 0) + 1) * 1000;
}

/**
 * Empty the outbox: delete each R2 object (or everything under a prefix,
 * a page at a time), and only then its row.  A prefix is done when it is
 * empty and its account has no upload still running; then its purge is
 * (an account deletion's, once its synced data and its cloud volumes are deleted too).
 */
export async function drain(env: ShareEnv, budget = 50): Promise<void> {
  const db = env.SHARE_DB!;
  const bucket = env.SHARE_BUCKET!;
  const rows = (await db.prepare("SELECT key, prefix, account_id, purge FROM r2_deletes ORDER BY created LIMIT ?1").bind(budget).all<{ key: string; prefix: number; account_id: string | null; purge: string | null }>()).results;
  for (const r of rows) {
    try {
      if (!r.prefix) {
        await bucket.delete(r.key);
        await db.prepare("DELETE FROM r2_deletes WHERE key = ?1").bind(r.key).run();
        continue;
      }
      const held = env.INVENTORY?.held(), until = held ? await askedBefore(db, r.account_id, held) : null;
      let more: boolean;
      if (until === null) {
        for (let page = 0; page < 10; page++) {
          const l = await bucket.list({ prefix: r.key, limit: 1000 });
          if (l.objects.length) await bucket.delete(l.objects.map((o) => o.key));
          if (!l.truncated && !l.objects.length) break;
        }
        more = (await bucket.list({ prefix: r.key, limit: 1 })).objects.length > 0;
      } else {
        // (what came later stays, and doesn't hold up the end)
        let cursor: string | undefined;
        do {
          const l = await bucket.list({ prefix: r.key, limit: 1000, ...(cursor ? { cursor } : {}) });
          const old = l.objects.filter((o) => new Date(o.uploaded).valueOf() < until);
          if (old.length) await bucket.delete(old.map((o) => o.key));
          cursor = l.truncated ? l.cursor : undefined;
        } while (cursor);
        more = false;
      }
      const uploading = r.account_id ? await db.prepare("SELECT 1 AS x FROM reservations WHERE account_id = ?1 AND expires > ?2 LIMIT 1").bind(r.account_id, now()).first() : null;
      if (more || uploading) continue; // (again next time)
      // (with INVENTORY: nobody can upload until this ends, and it ends in a later second than it was asked for, the
      // unit it is recorded in: whatever came in that second is then from before the request, askedBefore)
      if (env.INVENTORY && r.account_id) {
        const p = await db.prepare("SELECT MAX(created) AS t FROM purges WHERE account_id = ?1 AND kind = 'self' AND status <> 'done'").bind(r.account_id).first<{ t: number | null }>();
        const wait = ((p?.t ?? 0) + 1) * 1000 - Date.now();
        if (wait > 0) await new Promise((done) => setTimeout(done, Math.min(wait, 3000)));
      }
      // done: every purge of this account (they coalesce) is, but for an account deletion's (kind 'admin') whose sync
      // part isn't: one that hasn't got to its files (its sync part not called yet, or failed: it keeps its lease and is
      // retried when that ends), or, with sync bound, one whose synced data is still being deleted (scheduled runs it
      // again until it is), or whose cloud volumes are (volumesGone, asked first: an account whose volumes are gone can make no
      // more; a purge that got to its files since then isn't done here, and scheduled runs it again).  The rest is
      // decided in the batch itself, as below.  An account deleted
      // by the admin purge (it has a tombstone, whichever purge got here first) is gone;
      // one that only deleted its shared data can share again.  (Which one is
      // decided in the batch itself: a tombstone written meanwhile counts,
      // PRIV-SHARE-2.)
      const h = await accountHash(r.account_id!);
      const gone = await volumesGone(env, r.account_id!, h);
      const synced = env.SYNC_ACCOUNT ? " AND NOT EXISTS (SELECT 1 FROM sync_accounts WHERE account_hash = ?1 AND state <> 'purged')" : "";
      await db.batch([
        // (the account's remotes once more, in the completion's own transaction: none outlives it (B106-PURGE-4))
        ...(await remoteDeletes(env, r.account_id!)),
        db.prepare("DELETE FROM r2_deletes WHERE key = ?1").bind(r.key),
        db.prepare("DELETE FROM reservations WHERE account_id = ?1").bind(r.account_id),
        // (while a sign-in identity still names it, its row stays, marked as being deleted, and its deletion isn't done)
        db.prepare("DELETE FROM accounts WHERE account_id = ?1 AND EXISTS (SELECT 1 FROM tombstones WHERE account_hash = ?2) AND NOT EXISTS (SELECT 1 FROM identities WHERE account_id = ?1)").bind(r.account_id, h),
        // (what was still to be revoked for it: endSignIns removes that with the last identity, but one removed by hand)
        ...(workosMode(env) ? [db.prepare("DELETE FROM revoke_outbox WHERE account_id = ?1 AND EXISTS (SELECT 1 FROM tombstones WHERE account_hash = ?2) AND NOT EXISTS (SELECT 1 FROM identities WHERE account_id = ?1)").bind(r.account_id, h)] : []),
        db.prepare("UPDATE accounts SET deleting = NULL WHERE account_id = ?1 AND NOT EXISTS (SELECT 1 FROM tombstones WHERE account_hash = ?2)").bind(r.account_id, h),
        db.prepare("DELETE FROM limits_cache WHERE account_id = ?1").bind(r.account_id),
        // (other holders' claims on the budget, last: each holder's own data went before this batch)
        ...((await budgetClaims(env)) ? [db.prepare("DELETE FROM budget_claims WHERE account_id = ?1").bind(r.account_id)] : []),
        db.prepare(`UPDATE purges SET status = 'done', finished = ?2, account_id = NULL, lease = NULL WHERE account_hash = ?1 AND status <> 'done' AND kind <> 'collection' AND (kind <> 'admin' OR (?3 = 1 AND status = 'files' AND NOT EXISTS (SELECT 1 FROM identities WHERE account_id = ?4)${synced}))`).bind(h, now(), gone ? 1 : 0, r.account_id),
      ]);
    } catch {
      // (R2 or D1 failed: the row stays, and the next drain tries again)
    }
  }
}

/**
 * Bind a purge's request id to its account, for good: its record, made if
 * there is none (pending: the scheduled job runs a pending purge whatever
 * becomes of this request), and "conflict" if the id already names another
 * account or operation.
 */
export async function bindPurge(env: ShareEnv, account: string, rid: string, kind: "admin" | "self", who?: Who): Promise<"accepted" | "conflict" | "ended"> {
  const db = env.SHARE_DB!;
  const h = await accountHash(account);
  const insert = db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, ?4, 'pending', ?5) ON CONFLICT(request_id) DO NOTHING").bind(rid, h, account, kind, now());
  // (a person's own purge is admitted only while the session asking is live, in the same transaction; once admitted it
  // runs to the end without it, since the purge itself removes it)
  if (who) {
    try {
      await db.batch([...live(db, who), insert]);
    } catch (e) {
      if (!(await isLive(db, who))) return "ended";
      throw e;
    }
  } else await insert.run();
  const p = await db.prepare("SELECT account_hash, kind, collection FROM purges WHERE request_id = ?1").bind(rid).first<{ account_hash: string; kind: string; collection: string | null }>();
  // (a request id names one operation: the same id for another account is refused)
  return !p || p.account_hash !== h || p.kind !== kind || p.collection !== null ? "conflict" : "accepted";
}

/** Start (or resume) deleting all of an account's shared data. */
async function startPurge(env: ShareEnv, ctx: Ctx, account: string, rid: string, kind: "admin" | "self", who?: Who): Promise<"accepted" | "conflict" | "ended"> {
  const b = await bindPurge(env, account, rid, kind, who);
  if (b !== "accepted") return b;
  ctx.waitUntil(runPurge(env, rid));
  return "accepted";
}

/** Whether a person can delete their account here: with WorkOS sign-in, and only where the files the site stores for an
 * account are deleted with it (CLOUD_DELETES, sync/volume.ts): elsewhere a deletion would be begun and never end. */
const deletable = (env: ShareEnv) => workosMode(env) && env.CLOUD_DELETES === "1";
/** What the person types, and the page sends, to delete their account */
export const DELETE_ACCOUNT_PHRASE = "delete my account";
/**
 * A person deletes their own account.  Recorded and closed (closing) in one transaction, only while the session asking is
 * live: from then on the account can't sign in and its links are gone, whatever becomes of this request.  The rest is a
 * purge of kind 'admin', begun now and gone on with by the scheduled job until nothing is left.  `account` in the body is
 * the one the page showed: another one signed in meanwhile, in another tab, is never deleted for it.
 */
async function deleteAccount(req: Request, env: ShareEnv, ctx: Ctx, who: Who): Promise<Response> {
  const b = (await req.json().catch(() => null)) as { confirm?: unknown; account?: unknown } | null;
  if (b?.confirm !== DELETE_ACCOUNT_PHRASE) return err(400, `send {"confirm": "${DELETE_ACCOUNT_PHRASE}", "account": your account's id}`);
  if (b.account !== who.id) return err(409, "another account is signed in now");
  const db = env.SHARE_DB!, rid = crypto.randomUUID(), t = now(), h = await accountHash(who.id);
  try {
    await db.batch([
      ...live(db, who),
      db.prepare("INSERT INTO purges (request_id, account_hash, account_id, kind, status, created) VALUES (?1, ?2, ?3, 'admin', 'pending', ?4)").bind(rid, h, who.id, t),
      ...closing(env, who.id, h, t, true),
    ]);
  } catch (e) {
    if (!(await isLive(db, who))) return err(401, "sign in first");
    throw e;
  }
  // (its WorkOS sessions are revoked even when the rest has to wait: with the person's user there, none is left to)
  ctx.waitUntil(runPurge(env, rid).catch(() => {}).then(() => drainRevokes(env, 25, 6000)));
  return json({ ok: true, request_id: rid }, 200, { "set-cookie": cookie(SESSION, "", 0) });
}

/**
 * The scheduled job: purges whose run was cut short, the outbox, uploads
 * whose request died after writing to R2 (expired reservations), uploads
 * never used in a day, expired sessions.
 */
export async function scheduled(env: ShareEnv): Promise<void> {
  if (!env.SHARE_DB || !env.SHARE_BUCKET) return;
  const db = env.SHARE_DB;
  const t = now();
  // purges left waiting for a prefix another purge of the account finished (they coalesce: run again), or for sync's deletion;
  // and a deleted account's that was cut short, or that WorkOS didn't answer, before its sign-in identities had all gone
  await db.prepare("UPDATE purges SET status = 'pending' WHERE status = 'files' AND account_id IS NOT NULL AND (NOT EXISTS (SELECT 1 FROM r2_deletes d WHERE d.prefix = 1 AND d.account_id = purges.account_id) OR (kind = 'admin' AND EXISTS (SELECT 1 FROM identities i WHERE i.account_id = purges.account_id)))").run();
  // purges whose run was cut short: those never run first, then the least recently run (lease), so that however many wait
  // for sync's deletion, or keep failing, every other one gets its turn
  for (const p of (await db.prepare("SELECT request_id FROM purges WHERE kind <> 'collection' AND (status = 'pending' OR (status = 'running' AND lease < ?1)) ORDER BY lease, created, rowid LIMIT 20").bind(t).all<{ request_id: string }>()).results) {
    // (one purge failing (D1) leaves it running, retried when its lease ends; the others still run)
    await runPurge(env, p.request_id).catch(() => {});
  }
  const held = !!env.INVENTORY?.held();
  // reservations whose upload ended without its D1 write: the object, if any, is unreferenced.  (With INVENTORY a day
  // later: an upload that outlives its reservation puts its file after it, and that file must have its row meanwhile)
  for (const r of (await db.prepare("SELECT id, key FROM reservations WHERE expires < ?1 LIMIT 200").bind(env.INVENTORY ? t - DAY : t).all<{ id: string; key: string }>()).results) {
    await db.batch([
      ...(held ? [] : [db.prepare("INSERT OR IGNORE INTO r2_deletes (key, created) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM holdings WHERE key = ?1) AND NOT EXISTS (SELECT 1 FROM versions WHERE manifest_key = ?1)").bind(r.key, t)]),
      db.prepare("DELETE FROM reservations WHERE id = ?1").bind(r.id),
    ]);
  }
  // uploads no version uses, a day after: into the outbox, in the same statement's terms
  const idle = `SELECT rowid FROM holdings h WHERE h.created < ?1 AND NOT EXISTS (SELECT 1 FROM version_blobs vb JOIN versions v ON v.hash = vb.version WHERE vb.sha256 = h.sha256 AND v.owner = h.account_id) LIMIT 500`;
  if (!held) await db.batch([
    db.prepare(`INSERT OR IGNORE INTO r2_deletes (key, created) SELECT key, ?2 FROM holdings WHERE rowid IN (${idle})`).bind(t - DAY, t),
    db.prepare(`DELETE FROM holdings WHERE rowid IN (${idle})`).bind(t - DAY),
  ]);
  // (classes, 0020: a class's list keeps its addresses until CLASS_RETENTION_S after the class ended, by its window or
  // its revocation; then each becomes 'removed', with one event row per class.  The rows stay, as the record that a
  // student was listed and when)
  // (due at exactly CLASS_RETENTION_S after the end; 50 classes a batch, until none is left or 40 batches have run)
  const ended = `SELECT g.id FROM grants g JOIN grant_classes c ON c.grant_id = g.id WHERE COALESCE(MIN(g.revoked_at, g.valid_until), g.valid_until) <= ?1 AND EXISTS (SELECT 1 FROM grant_emails e WHERE e.grant_id = g.id AND e.email <> 'removed') LIMIT 50`;
  for (let i = 0; i < 40; i++) {
    const r = await db.batch([
      db.prepare(`INSERT INTO grant_class_events (grant_id, at, actor, action, detail) SELECT id, ?2, 'retention', 'retention', NULL FROM (${ended})`).bind(t - CLASS_RETENTION_S, t),
      db.prepare(`UPDATE grant_emails SET email = 'removed', removed_at = COALESCE(removed_at, ?2), removed_by = COALESCE(removed_by, 'retention') WHERE email <> 'removed' AND grant_id IN (${ended})`).bind(t - CLASS_RETENTION_S, t),
    ]).catch(() => null);
    if (!r || Number((r[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0) < 50) break;
  }
  await drain(env, 500);
  if (!held) await reconcile(env);
  if (workosMode(env)) {
    // (a WorkOS session isn't removed when its hour passes: it may be refreshed at its next use.  It goes at its
    // absolute end, its revocation queued in the same batch, so it holds its slot until then; a pending exchange that
    // never finished becomes an outbox row whose sid is unknown, never a freed slot)
    // (a signer session holds its WorkOS session's sid too, so it goes as a WorkOS one does, its revocation queued in the
    // same batch, once it is past its idle limit or its absolute end, which expires already is)
    await db.prepare(`DELETE FROM sessions WHERE expires < ?1 AND kind NOT IN ('workos', '${SIGNER_KIND}')`).bind(t).run();
    const past = `SELECT rowid FROM sessions WHERE ((kind = 'workos' AND abs_expires <= ?1) OR (kind = '${SIGNER_KIND}' AND expires < ?1)) ORDER BY rowid LIMIT 500`;
    const stale = "SELECT id FROM pending_exchanges WHERE expires < ?1 ORDER BY id LIMIT 500";
    for (let i = 0; i < 20; i++) {
      const rs = (await db.batch([
        db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT DISTINCT provider_sid, account_id, 'expired', ?1, ?1 FROM sessions WHERE provider_sid IS NOT NULL AND rowid IN (${past})`).bind(t),
        db.prepare(`DELETE FROM admin_grants WHERE session IN (SELECT token_hash FROM sessions WHERE rowid IN (${past}))`).bind(t),
        db.prepare(`DELETE FROM sessions WHERE rowid IN (${past})`).bind(t),
        db.prepare(`INSERT INTO revoke_outbox (sid, account_id, sid_unknown, reason, created, next_at, exchange_id) SELECT NULL, NULL, 1, 'exchange-stale', ?1, ?1, id FROM pending_exchanges WHERE id IN (${stale})`).bind(t),
        db.prepare(`DELETE FROM pending_exchanges WHERE id IN (${stale})`).bind(t),
      ])) as D1Result<unknown>[];
      if (Number(rs[2].meta?.changes ?? 0) < 500 && Number(rs[4].meta?.changes ?? 0) < 500) break;
    }
    await drainRevokes(env, 100, 20_000);
  } else {
    await db.prepare("DELETE FROM sessions WHERE expires < ?1").bind(t).run();
  }
  // sign-in states that can no longer be accepted (STATE_SKEW_S past their exp), in pages, until none is left
  for (let i = 0; i < 50; i++) {
    const r = await db.prepare(STATES_EXPIRED).bind(t - STATE_SKEW_S, 1000).run().catch(() => null);
    if (!r || Number(r.meta?.changes ?? 0) < 1000) break;
  }
  // the admin page's audit log, after ADMIN_RECORD_DAYS (admin-visibility-plan r1d §4): a view's targets with it, in
  // one batch, the targets first (they reference the view)
  await db.batch([
    db.prepare("DELETE FROM admin_view_targets WHERE view_id IN (SELECT id FROM admin_views WHERE at < ?1)").bind(t - ADMIN_RECORD_DAYS * DAY),
    db.prepare("DELETE FROM admin_views WHERE at < ?1").bind(t - ADMIN_RECORD_DAYS * DAY),
  ]);
  // why a session ended, once that session would have ended by itself (none on a database whose migrations aren't that far)
  await db.prepare("DELETE FROM ended_sessions WHERE ends <= ?1").bind(t).run().catch(() => null);
  // expired admin grants (r1h §1.8)
  await db.prepare("DELETE FROM admin_grants WHERE expires_at < ?1").bind(t).run();
  // records of finished deletions, after their time (HARD-SHARE-3, HARD-E55-2):
  // a collection's and a self-deletion's after DELETION_RECORD_DAYS; an
  // account deletion's (its caller may ask about it again by its request id)
  // after ADMIN_RECORD_DAYS.  Tombstones stay: they keep a deleted account out.
  await db.prepare("DELETE FROM purges WHERE status = 'done' AND ((kind IN ('collection', 'self') AND finished < ?1) OR (kind = 'admin' AND finished < ?2))").bind(t - DELETION_RECORD_DAYS * DAY, t - ADMIN_RECORD_DAYS * DAY).run();
  // the receipts of deleted shares' attempts, after DELETION_RECORD_DAYS: a later request carrying
  // such an attempt makes a new share, with a new id (the deleted one's link stays dead)
  for (let page = 0; page < RETIRED_RECEIPT_PAGES; page++) {
    const r = await db.prepare("DELETE FROM upload_receipts WHERE rowid IN (SELECT rowid FROM upload_receipts WHERE state = 'retired' AND retired < ?1 ORDER BY retired LIMIT 500)").bind(t - DELETION_RECORD_DAYS * DAY).run();
    if ((r.meta?.changes ?? 0) < 500) break;
  }
}

/**
 * The inventory check, a page of R2 at a time (resuming where the last run
 * stopped): an object no row references, two days after it was written, is
 * deleted.  This catches what nothing else can, such as an upload whose R2
 * write landed after its reservation was reclaimed and its key deleted.
 */
async function reconcile(env: ShareEnv): Promise<void> {
  const db = env.SHARE_DB!;
  const at = await db.prepare("SELECT v FROM meta WHERE k = 'reconcile_cursor'").first<{ v: string }>();
  const l = await env.SHARE_BUCKET!.list({ prefix: "a/", limit: 1000, ...(at?.v ? { cursor: at.v } : {}) });
  const old = Date.now() - 2 * DAY * 1000;
  for (const o of l.objects) {
    if (new Date(o.uploaded).valueOf() > old) continue;
    await db.prepare("INSERT OR IGNORE INTO r2_deletes (key, created) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM holdings WHERE key = ?1) AND NOT EXISTS (SELECT 1 FROM versions WHERE manifest_key = ?1) AND NOT EXISTS (SELECT 1 FROM reservations WHERE key = ?1)").bind(o.key, now()).run();
  }
  await db.prepare("INSERT INTO meta (k, v) VALUES ('reconcile_cursor', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(l.truncated ? (l.cursor ?? "") : "").run();
  await drain(env, 500);
}

// ---- routing

/** A state-changing request must come from this site's own pages. */
function sameSite(req: Request): boolean {
  return req.headers.get("origin") === new URL(req.url).origin;
}

/** What every share answer says to search engines: a share is reached by its link only, never through a search (its page,
 * its API, its files; errors and redirects too).  Its link previews (og/twitter cards) are still fetched and shown. */
export const NOINDEX = "noindex, nofollow";
/** `r`, saying NOINDEX (a copy: a redirect's or a fetched response's own headers can't be changed). */
export function noindex(r: Response): Response {
  const headers = new Headers(r.headers);
  headers.set("x-robots-tag", NOINDEX);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

/**
 * The share API (/auth/, /api/share/, /api/admin/), or null for any other path; every answer says NOINDEX.  With
 * `signer` (SignerGate's context, which only SignerGate makes), the signer origin's /auth/ routes alone (signerRoute).
 */
export async function handleShare(req: Request, env: ShareEnv, ctx: Ctx, given?: SignerContext): Promise<Response | null> {
  // (a signer context only if SignerGate minted it; anything else is the public path)
  const signer = signerOf(given);
  if (signer && !new URL(req.url).pathname.startsWith("/auth/")) return null;
  let r: Response | null;
  try {
    r = signer
      ? await signerAuth(req, ctx, signer, {
          on: !!env.SHARE_DB && workosMode(env),
          login: (q: Request, sc: SignerContext) => workosLogin(q, env, sc),
          callback: (q: Request, c: Ctx, sc: SignerContext) => workosCallback(q, env, c, sc),
          signOut: (c: Ctx, t: string | undefined, sc: SignerContext) => signOut(env, c, t, sc),
          err,
          json,
        })
      : await route(req, env, ctx);
  } catch (e) {
    if (!(e instanceof GrantsUnavailable)) throw e;
    r = err(503, "your plan can't be read right now; try again soon");
  }
  return r && noindex(r);
}

/**
 * A sign-out of the session `t` names, if any (the cookie's token): decided locally, never by asking WorkOS first, and
 * not activity (no last_active).  With `signer`, only a 'signer' row: the signer origin's sign-out ends that session and
 * nothing of the app's.
 */
async function signOut(env: ShareEnv, ctx: Ctx, t: string | undefined, given?: SignerContext): Promise<void> {
  // (a signer context only if SignerGate minted it; anything else is the public path)
  const signer = signerOf(given);
  if (!t) return;
  const h = await sha256Hex(t);
  const db = env.SHARE_DB!;
  const only = signerRowsOnly(signer);
  // (a WorkOS session: deleted here, its revocation queued in the same batch; WorkOS is then asked, and a failure
  // stays queued: the answer is never claimed as done.  And the session's admin grant, if any: admin-visibility-plan
  // r1h §1.8)
  // (what it was given to read hosts' copies ends in the same batch; a signer session was given none)
  const reading = signer ? null : endReadingOf(env as HostDriveEnv, h), all = [
    ...(workosMode(env) ? [db.prepare(`INSERT INTO revoke_outbox (sid, account_id, reason, created, next_at) SELECT provider_sid, account_id, 'logout', ?2, ?2 FROM sessions WHERE token_hash = ?1 AND provider_sid IS NOT NULL${only}`).bind(h, now())] : []),
    db.prepare("DELETE FROM admin_grants WHERE session = ?1").bind(h),
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?1${only}`).bind(h),
  ];
  // (a site whose migrations aren't that far has none: the session ends all the same)
  const rs = await db.batch(reading ? [reading, ...all] : all).catch((e) => { if (!reading || !/no such (table|column)/i.test(String((e as Error)?.message))) throw e; return null; });
  if (rs === null) await db.batch(all);
  else if (reading) ctx.waitUntil(readingEnded(env as HostDriveEnv, (rs[0] as D1Result<{ volume: string }>).results ?? []));
  if (workosMode(env)) ctx.waitUntil(drainRevokes(env, 5, 6000));
}

/** Why the session whose whole token this request carries was ended by its person ("everywhere": in another browser;
 * "closed": with the account), until the time it would have ended by itself; null for any other token, and when that can't
 * be read. */
async function endedWhy(req: Request, env: ShareEnv): Promise<string | null> {
  const tok = cookies(req).get(SESSION);
  if (!workosMode(env) || !tok || !SESSION_TOKEN.test(tok)) return null;
  const r = await env.SHARE_DB!.prepare("SELECT why FROM ended_sessions WHERE token_hash = ?1 AND ends > ?2").bind(await sha256Hex(tok), now()).first<{ why: string }>().catch(() => null);
  return r?.why ?? null;
}

async function route(req: Request, env: ShareEnv, ctx: Ctx): Promise<Response | null> {
  const url = new URL(req.url);
  const p = url.pathname;
  if (!p.startsWith("/auth/") && !p.startsWith("/api/share/") && !p.startsWith("/api/admin/")) return null;
  if (!env.SHARE_DB || !env.SHARE_BUCKET) return err(404, "sharing is not enabled here");
  const m = req.method;
  let g: RegExpMatchArray | null;
  if (!workosMode(env)) {
    // (no AUTH_PROVIDER (no sign-in provider: only /auth/dev, under DEV's gates), "local" (sign-in is a deployment's own,
    // outside this code), or no valid mode: no sign-in and no admin route here, and no other mode's is a fallback)
    if (p === "/auth/login" || p === "/auth/callback" || p.startsWith("/api/admin/")) return err(404, "not found");
  } else {
    // (WorkOS's sign-in, and Sagebrush's own admins' grant and class routes)
    if (p === "/auth/login" && m === "GET") return workosLogin(req, env);
    if (p === "/auth/callback" && m === "GET") return workosCallback(req, env, ctx);
    // (the grant routes, Sagebrush's own admins: same-origin for a write, then grants.ts's checks in order)
    // (and the class routes, classes.ts, behind the same checks)
    const grantRoute = p === "/api/admin/grants" || p.startsWith("/api/admin/grants/");
    if (grantRoute || p === "/api/admin/classes" || p.startsWith("/api/admin/classes/")) {
      // (same-origin is grants.ts's check, after the route and the session, as its order says)
      const deps = {
        session: async (q: Request) => {
          const r = await sessionResult(q, env, ctx);
          return r.kind === "ok" ? { kind: "ok" as const, id: r.id, session: r.session, reauthMs: r.reauthMs, freshUntil: r.freshUntil } : r;
        },
        now: () => Date.now(),
        sha256Hex,
        sameSite,
      };
      const g = await (grantRoute ? handleGrantsAdmin : handleClassesAdmin)(req, url, env.SHARE_DB, env.SAGEBRUSH_ADMINS, deps);
      if (g) return g;
    }
    if (p.startsWith("/api/admin/")) return err(404, "not found");
  }
  g = p.match(/^\/api\/share\/c\/([a-z2-7]{12})$/);
  if (g && m === "GET") return getCollection(env, g[1], url.searchParams.get("at"));
  // (public, and only yes or no: whether a share is held back from its readers, asked before a deploy; never a "no" that
  //  wasn't read)
  if (p === "/api/share/held" && m === "GET") {
    const r = await env.SHARE_DB.prepare(`SELECT ${HELD} AS held`).first<{ held: number }>().catch(() => null);
    return r?.held === 0 || r?.held === 1 ? json({ held: r.held === 1 }) : err(503, "not known now");
  }
  if (m !== "GET" && !sameSite(req)) return err(403, "cross-site request");
  if (p === "/auth/dev" && m === "POST") {
    if (!devGates(env)) return err(404, "not found");
    const b = (await req.json().catch(() => null)) as { token?: string; account_id?: string; ttl?: unknown } | null;
    if (!b || typeof b.token !== "string" || !same(b.token, env.DEV_AUTH_TOKEN) || typeof b.account_id !== "string" || !/^[0-9a-f-]{36}$/.test(b.account_id)) return err(403, "no");
    // (a short session if asked, whole seconds DEV_TTL_MIN to DEV_TTL_MAX: the sync fuzz harness's scratch sessions,
    // which end by themselves even if nothing revokes them, plan-fuzz-F3b A1; none asked: SESSION_DAYS, as before)
    if (b.ttl !== undefined && !(Number.isSafeInteger(b.ttl) && (b.ttl as number) >= DEV_TTL_MIN && (b.ttl as number) <= DEV_TTL_MAX)) return err(400, `ttl: whole seconds, ${DEV_TTL_MIN} to ${DEV_TTL_MAX}`);
    const s = await startSession(env, { account_id: b.account_id, email: "dev@example.com", name: "Dev" }, b.ttl === undefined ? undefined : (b.ttl as number), { kind: "dev" });
    return s ? json({ ok: true, expires: s.expires }, 200, { "set-cookie": s.cookie }) : err(403, "this account can't sign in to share files");
  }
  // (a sign-out isn't activity: it doesn't count toward last_active)
  if (p === "/auth/logout" && m === "POST") {
    // (whose it was, read before it goes: the pipes it opened to the account's hosts end with it)
    const s = (env as HostRelayEnv).HOST_RELAY ? await sessionForSignOut(req, env).catch(() => null) : null;
    await signOut(env, ctx, cookies(req).get(SESSION));
    if (s) ctx.waitUntil(endHostRelay(env, s.id, "signed out", [s.session]));
    return json({ ok: true }, 200, { "set-cookie": cookie(SESSION, "", 0) });
  }
  // ("others": every session but the one that asks, which has to come from a sign-in confirmed just now (reauth=1): that
  // sign-in made it, with a token of its own, so whoever held a copy of this browser's cookie before is out with the others.
  // A path of its own, so that a site that doesn't know it answers 404 and ends nothing)
  const others = p === "/auth/logout-others";
  if ((p === "/auth/logout-everywhere" || others) && m === "POST" && workosMode(env)) {
    // (a revocation, decided locally like a sign-out: the session that asks is identified as it is stored, without
    // asking WorkOS, so it works past the hour, past the grace and while WorkOS is down; same-origin was checked above)
    const s = await sessionForSignOut(req, env);
    if (!s) return err(401, "sign in first");
    // (the account the page asked about: another one signed in meanwhile, in another tab, is never signed out for it)
    const asked = (await req.json().catch(() => null)) as { account?: unknown } | null;
    if (asked?.account !== undefined && asked.account !== s.id) return err(409, "another account is signed in now");
    if (others) {
      // (nor by a way of signing in that hasn't been tried for this; while none has, nobody is asked to sign in for nothing)
      if (!anyWay()) return wayRefusal();
      if (!freshCovers(s.reauthMs)) return freshRefusal();
      if (!wayWorks(s.factor)) return wayRefusal();
    }
    // (the registered hooks: `ending` first, which can refuse the sign-out with nothing changed (then sign out again);
    // `ended` after, with the sessions this deleted, so one made in between is handed on too)
    let before: unknown;
    try {
      before = endingHook ? await endingHook(env, s.id, others ? s.session : undefined) : undefined;
    } catch {
      return err(503, "signing out didn't finish; try again");
    }
    if (others) {
      let gone: EndedSession[];
      try {
        gone = await endAllSessions(env, s.id, "everywhere", false, s.session);
      } catch {
        // (the session that asks ended meanwhile, or the store failed, perhaps after it was done: never said to be done)
        return (await sessionForSignOut(req, env).catch(() => s)) ? err(503, "signing out the others didn't finish; try again") : err(401, "sign in first");
      }
      await sessionsEnded(env, s.id, gone, before);
      ctx.waitUntil(drainRevokes(env, 25, 6000));
      // (said only here, once the others are gone and this one is known to be there)
      return json({ ok: true, ended: "others", sessions: gone.length });
    }
    await sessionsEnded(env, s.id, await endAllSessions(env, s.id, "everywhere"), before);
    ctx.waitUntil(drainRevokes(env, 25, 6000));
    return json({ ok: true }, 200, { "set-cookie": cookie(SESSION, "", 0) });
  }
  const r = await sessionResult(req, env, ctx);
  if (r.kind === "unavailable") return err(503, "sign-in can't be checked right now; try again soon");
  if (r.kind !== "ok") {
    // (the browser that had a session its person ended elsewhere is told so, here only; anybody else gets the plain answer)
    const why = p === "/api/share/me" && m === "GET" ? await endedWhy(req, env) : null;
    return why ? json({ error: "sign in first", ended: why }, 401) : err(401, "sign in first");
  }
  const id = r.id, who: Who = { id, session: r.session };
  if (p === "/api/share/me" && m === "GET") {
    // (who you are, for the account menu: the account's own address where it has one (a DEV test session's), else the
    //  newest verified address of one of its identities: WorkOS's own answer, stored at sign-in and each refresh, never
    //  anything a page sent; none, and the menu says only "Your account")
    const a = await env.SHARE_DB.prepare("SELECT name, COALESCE(email, (SELECT i.email FROM identities i WHERE i.account_id = accounts.account_id AND i.email IS NOT NULL ORDER BY i.email_at DESC LIMIT 1)) AS email FROM accounts WHERE account_id = ?1").bind(id).first();
    // (sign_out_others: whether "/auth/logout-others" can be done here, with a sign-in by one of the ways that were tried)
    const everywhere = workosMode(env) && env.SHARE_DEV === "1" && env.SIGN_OUT_EVERYWHERE === "1";
    // (relay "self": this site serves its own relay for hosts, and this account may use it: only ever a self-hosted site's
    // answer, web/cloud/portable/sync-server.ts; the Agents page asks, web/workspace/hostlink/pair-url.ts)
    const relay = env.AUTH_PROVIDER === "local" && relaySelf(env as HostRelayEnv, id) ? { relay: "self" } : {};
    // (how this session signed in, where that was a sign-in asked for anew: My files says by it what to change once somebody
    //  else has one of the person's browsers)
    const how = await env.SHARE_DB.prepare("SELECT fresh_factor AS how FROM sessions WHERE token_hash = ?1 AND account_id = ?2").bind(r.session, id).first<{ how: string | null }>().catch(() => null);
    const may = await privateLinks(env.SHARE_DB, id);
    return json({ account_id: id, ...(how?.how && how.how !== "other" ? { signed_in_with: how.how } : {}), ...a, ...(await breakdown(env, id)), limits: await limits(env, who), private_link: may === null ? "unknown" : may ? "yes" : "no", ...relay, ...(everywhere ? { sign_out_everywhere: true } : {}), sign_out_others: workosMode(env) && anyWay(), ...(deletable(env) ? { delete_account: true } : {}) });
  }
  if (p === "/api/share/mine" && m === "GET") return mine(env, id);
  if (m !== "GET" && m !== "PUT" && m !== "DELETE" && !/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return err(415, "JSON only");
  if (p === "/api/share/first-upload" && m === "POST") {
    const body = (await req.json().catch(() => null)) as (CommitBody & { attempt?: unknown }) | null;
    return body && typeof body === "object" ? firstUpload(env, who, body) : err(400, "a JSON object is required");
  }
  if (p === "/api/share/collections" && m === "POST") {
    const body = (await req.json().catch(() => null)) as (CommitBody & { attempt?: unknown }) | null;
    // (an older page's empty collection; a first upload's form is never taken for it)
    if (body && typeof body === "object" && (body.files !== undefined || body.attempt !== undefined)) return err(400, "a first upload goes to /api/share/first-upload");
    return createCollection(env, who, body);
  }
  if (p === "/api/share/check" && m === "POST") return check(req, env, who);
  g = p.match(/^\/api\/share\/blob\/([0-9a-f]{64})$/);
  if (g && m === "PUT") return putBlob(req, env, who, g[1]);
  g = p.match(/^\/api\/share\/collections\/([a-z2-7]{12})\/versions$/);
  if (g && m === "POST") return commit(req, env, who, g[1]);
  if (g && m === "GET") return versionsOf(env, id, g[1]);
  g = p.match(/^\/api\/share\/collections\/([a-z2-7]{12})$/);
  if (g && m === "DELETE") {
    const c = await env.SHARE_DB.prepare("SELECT owner FROM collections WHERE id = ?1").bind(g[1]).first<{ owner: string }>();
    if (!c || c.owner !== id) return err(404, "no such collection");
    const r = await deleteCollection(env, who, g[1]);
    if (r === "ended") return err(401, "sign in first");
    if (r === "gone") return err(404, "no such collection");
    // (a record of it, kept DELETION_RECORD_DAYS and at most DELETION_RECORDS_MAX per account, HARD-SHARE-3)
    const h = await accountHash(id);
    await env.SHARE_DB.batch([
      env.SHARE_DB.prepare("INSERT INTO purges (request_id, account_hash, collection, kind, status, collections, bytes, created, finished) VALUES (?1, ?2, ?3, 'collection', 'done', 1, ?4, ?5, ?5)").bind(crypto.randomUUID(), h, g[1], r.bytes, now()),
      env.SHARE_DB.prepare("DELETE FROM purges WHERE kind = 'collection' AND account_hash = ?1 AND rowid NOT IN (SELECT rowid FROM purges WHERE kind = 'collection' AND account_hash = ?1 ORDER BY created DESC, rowid DESC LIMIT ?2)").bind(h, DELETION_RECORDS_MAX),
    ]);
    ctx.waitUntil(drain(env));
    return json({ ok: true });
  }
  if (p === "/api/share/delete-everything" && m === "POST") {
    const b = (await req.json().catch(() => null)) as { confirm?: string } | null;
    if (b?.confirm !== "delete") return err(400, 'send {"confirm": "delete"}');
    // (nothing brings it back: the person is there now, not only a sign-in somebody else may be holding)
    if (!freshCovers(r.reauthMs)) return freshRefusal();
    const rid = crypto.randomUUID();
    if ((await startPurge(env, ctx, id, rid, "self", who)) === "ended") return err(401, "sign in first");
    return json({ ok: true, request_id: rid }, 200, { "set-cookie": cookie(SESSION, "", 0) });
  }
  if (p === "/api/share/delete-account" && m === "POST" && workosMode(env)) {
    if (!deletable(env)) return err(403, "accounts can't be deleted on this site yet: nothing was deleted, and your account is as it was");
    if (!freshCovers(r.reauthMs)) return freshRefusal();
    return deleteAccount(req, env, ctx, who);
  }
  return err(404, "not found");
}
