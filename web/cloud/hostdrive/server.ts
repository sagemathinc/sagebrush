// The account side of a host's folder in the person's cloud (host/docs/drive.md): a volume of the store (web/cloud/store)
// for each host of an account, the grant its host asks for write access with, and the person's own reading of it.
//   GET  /api/drive/v1/hosts                  -> {hosts: [{host, volume, created, last_used, on}], limit}
//   POST /api/drive/v1/hosts          {host}  -> {volume, grant, limit, made}: its volume, made if there's none (`made`:
//                                                by this request); a new grant
//                                                (shown only here; the one before ends)
//   POST /api/drive/v1/hosts/off      {host}  -> {ok}: the grant ends, and all access minted so far; the copy stays
//   POST /api/drive/v1/hosts/delete   {host}  -> {done}: as off, and the copy is removed (false: it goes on by itself)
//     (off and delete with {grant}: only if that's still the grant given last, or was when it was ended; else 409, and
//      nothing is done. Sent again after no answer, or one that the store can't be reached, either goes on with the rest)
//   POST /api/drive/v1/hosts/restore  {host}  -> {volume, grant, until}: a grant to read it for a while, for the host the
//                                                person puts it back on (the one before ends)
//   GET  /api/drive/v1/keys?host=H            -> {keys: [id]}: the volume's key files
//   GET  /api/drive/v1/object?host=H&key=K    -> one object as it's stored, encrypted (HEAD, repo/...)
//   POST /api/drive/v1/token   Authorization: Bearer <grant>  -> the store's credentials, short-lived, for that volume
//                                                (to write with a host's grant, only to read with one for restoring)
// All but the last are the person's: signed in, same origin, an account that may (DRIVE_ACCOUNTS). The last is a host's.
// Inert, 404, until bound: SHARE_DB (migrations 0025, 0026), DRIVE_STORE (the store), DRIVE_STORE_URL (its public address),
// DRIVE_STORE_ADMIN (this site's admin key there: "<base64url>" or "<id>:<base64url>"), DRIVE_ACCOUNTS and DRIVE_LIMIT.
// Without either of the last two the routes are 404 and what was being removed goes on being removed.
// Nothing here logs a grant, a credential or a volume.
import { ID_RE } from "../../../host/src/relay/wire.ts";
import { accountHash } from "../../sync-protocol/protocol.ts";
import { isLive, sessionResult, type Ctx, type ShareEnv } from "../share/server.ts";
import { hmac, sha256hex, sigV4 } from "../store/auth.ts";
import { b64uDecode, b64uEncode, xmlEsc, xmlUnesc } from "../store/backend.ts";

export interface HostDriveEnv extends ShareEnv {
  DRIVE_STORE?: { fetch(req: Request): Promise<Response> };
  DRIVE_STORE_URL?: string;
  DRIVE_STORE_ADMIN?: string;
  /** "*": every signed-in account; else a comma-separated list of account ids */
  DRIVE_ACCOUNTS?: string;
  /** bytes each host's copy may take (default DEFAULT_BYTES) */
  DRIVE_BYTES?: string;
  /** new volumes an account may make: 5 a minute */
  DRIVE_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** the accounts' objects (web/cloud/sync), where what opens a copy is kept, sealed under the account's key chain */
  SYNC_ACCOUNT?: { idFromName(n: string): unknown; get(id: any): unknown };
  /** a self-hosted site's own rule for who may use it, asked each time (web/cloud/portable) */
  DRIVE_SELF?: { allows(account: string): boolean };
}

/** hosts an account may have a copy of, and copies in all, those still being deleted too */
export const MAX_HOSTS = 20, MAX_COPIES = 40;
export const DEFAULT_BYTES = 20 * 10 ** 9, TOKEN_S = 3600, RESTORE_S = 86400;
/** the store gives nothing out for less than this (web/cloud/store/handler.ts) */
const MINT_MIN_S = 60;
const GRANT_RE = /^hd_[A-Za-z0-9_-]{43}$/, READ_GRANT_RE = /^hr_[A-Za-z0-9_-]{43}$/;
/** What a browser may read of a volume: what a repository's reader needs, nothing else that's there. */
export const READABLE = /^(HEAD|repo\/config|repo\/(keys|index|snapshots)\/[0-9a-f]{64}|repo\/data\/([0-9a-f]{2})\/\3[0-9a-f]{62})$/;

const SAFE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" } as const;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", ...SAFE } });
const err = (status: number, error: string) => json({ error }, status);
const seconds = () => Math.floor(Date.now() / 1000);
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** The store can be asked: enough to remove what's to be removed, also while nobody may use this. */
const reaches = (env: HostDriveEnv) => !!(env.SHARE_DB && env.DRIVE_STORE && env.DRIVE_STORE_URL && env.DRIVE_STORE_ADMIN);
const bound = (env: HostDriveEnv) => reaches(env) && !!(env.DRIVE_SELF || env.DRIVE_ACCOUNTS) && typeof env.DRIVE_LIMIT?.limit === "function";
export function driveAllowed(env: HostDriveEnv, account: string): boolean {
  if (env.DRIVE_SELF) return env.DRIVE_SELF.allows(account);
  const list = (env.DRIVE_ACCOUNTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.includes(account);
}
const limitOf = (env: HostDriveEnv) => { const n = Number(env.DRIVE_BYTES); return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_BYTES; };

// ---------- the store, as its admin ----------
type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; endpoint: string; bucket: string; region: string; expires: number };
class StoreDown extends Error {}

/** One of the store's admin calls (web/cloud/store/handler.ts): its answer, or StoreDown. */
async function admin(env: HostDriveEnv, path: string, body: unknown, message: (time: string, text: string, sha: string) => string): Promise<Record<string, unknown>> {
  const text = JSON.stringify(body), time = String(seconds());
  const [id, key] = env.DRIVE_STORE_ADMIN!.includes(":") ? env.DRIVE_STORE_ADMIN!.split(":", 2) : [null, env.DRIVE_STORE_ADMIN!];
  const sig = b64uEncode(await hmac(b64uDecode(key), message(time, text, await sha256hex(text))));
  let r: Response;
  try {
    r = await env.DRIVE_STORE!.fetch(new Request(env.DRIVE_STORE_URL!.replace(/\/+$/, "") + path, { method: "POST", body: text, headers: { "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).length), "x-sb-time": time, authorization: `SBAdmin ${id ? id + ":" : ""}${sig}` } }));
    if (!r.ok) { await r.body?.cancel(); throw new StoreDown(`${path}: ${r.status}`); }
    return (await r.json()) as Record<string, unknown>;
  } catch (e) { throw e instanceof StoreDown ? e : new StoreDown(path); }
}
const byHash = (what: string) => (t: string, _text: string, sha: string) => `${what}\n${t}\n${sha}`;
const fence = (env: HostDriveEnv, volume: string) => admin(env, "/v1/epoch", { volume }, byHash("sb-admin-epoch"));
const budget = (env: HostDriveEnv, volume: string, b?: number) => admin(env, "/v1/budget", { volume, b }, byHash("sb-admin-budget"));
/** What a row says while an end is owed: when it was last tried (the daily job goes by it), and whose end it is. */
const mark = () => `t${String(Date.now()).padStart(15, "0")}.${crypto.randomUUID()}`;
/** End the access minted for a volume, if its row says that's owed: written there with the end of the grant, and taken
 *  back once the store has done it. So whatever comes next for the row does what a store that was away didn't. */
async function settle(env: HostDriveEnv, volume: string): Promise<void> {
  const owed = (await env.SHARE_DB!.prepare("SELECT fence_owed FROM host_drives WHERE volume = ?1").bind(volume).first<{ fence_owed: string | null }>())?.fence_owed;
  if (!owed) return;
  await fence(env, volume);
  // (each end writes a mark of its own: one that came while the store was asked is still owed)
  await env.SHARE_DB!.prepare("UPDATE host_drives SET fence_owed = NULL WHERE volume = ?1 AND fence_owed = ?2").bind(volume, owed).run();
}
const mint = (env: HostDriveEnv, volume: string, mode: "ro" | "rw" | "cleanup", more: { host?: string; role: string; ttlSec?: number }) =>
  admin(env, "/v1/tokens", { volume, mode, ttlSec: TOKEN_S, ...more }, (t, text) => `sb-admin\n${t}\n${text}`) as unknown as Promise<Creds>;

/** One signed request to the store's S3 side. */
async function s3(env: HostDriveEnv, c: Creds, method: string, path: string, query = "", o: { headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
  const url = `${c.endpoint}/${c.bucket}${path}${query ? "?" + query : ""}`, u = new URL(url);
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d+/g, ""), payload = o.body === undefined ? EMPTY : await sha256hex(o.body);
  const h: Record<string, string> = { host: u.host, "x-amz-date": amzDate, "x-amz-content-sha256": payload, ...(c.sessionToken ? { "x-amz-security-token": c.sessionToken } : {}), ...o.headers };
  const signedHeaders = Object.keys(h).sort();
  const sig = await sigV4({ method, path: u.pathname, rawQuery: query, signedHeaders, payloadHash: payload, amzDate, region: c.region, service: "s3", secret: c.secretAccessKey, header: (n) => h[n] ?? null });
  const { host: _host, ...send } = h;
  try {
    return await env.DRIVE_STORE!.fetch(new Request(url, { method, headers: { ...send, host: u.host, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${amzDate.slice(0, 8)}/${c.region}/s3/aws4_request, SignedHeaders=${signedHeaders.join(";")}, Signature=${sig}` }, ...(o.body === undefined ? {} : { body: o.body }) }));
  } catch { throw new StoreDown("s3"); }
}

/** This site's own read access, kept for as long as it's good: in memory only, for one volume each. */
const readers = new WeakMap<object, Map<string, Creds>>();
async function reading(env: HostDriveEnv, volume: string, f: (c: Creds) => Promise<Response>): Promise<Response> {
  let kept = readers.get(env.DRIVE_STORE!);
  if (!kept) readers.set(env.DRIVE_STORE!, (kept = new Map()));
  for (let again = false; ; again = true) {
    let c = kept.get(volume);
    if (!c || again || c.expires - 120 < seconds()) {
      c = await mint(env, volume, "ro", { role: "page" });
      if (kept.size > 1000) kept.clear();
      kept.set(volume, c);
    }
    const r = await f(c);
    // (refused: the volume's access was ended meanwhile, this one's too; a new one is asked for, once)
    if (r.status !== 403 || again) return r;
    await r.body?.cancel();
  }
}

// ---------- the routes ----------
/** The routes of hosts' copies, or null when the request isn't one of them (or they aren't bound). */
export async function handleHostDrive(req: Request, env: HostDriveEnv, ctx: Ctx): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/api/drive/v1/") || !bound(env)) return null;
  const route = `${req.method} ${url.pathname.slice("/api/drive/v1/".length)}`;
  try {
    if (route === "POST token") return await token(req, env);
    const s = await sessionResult(req, env, ctx);
    if (s.kind === "unavailable") return err(503, "sign-in can't be checked right now; try again soon");
    if (s.kind !== "ok") return err(401, "not signed in");
    if (!driveAllowed(env, s.id)) return err(403, "not enabled for this account");
    if (req.method === "GET") {
      if (route === "GET hosts") return await list(env, s.id);
      const at = await volumeOf(env, s.id, url.searchParams.get("host"));
      if (!at) return err(404, "no copy of that computer");
      if (route === "GET keys") return await keys(env, at);
      if (route === "GET object") return await object(req, env, at, url.searchParams.get("key") ?? "");
      return err(404, "not found");
    }
    if (req.method !== "POST") return err(405, "method not allowed");
    if (req.headers.get("origin") !== url.origin) return err(403, "cross-site request");
    let b: { host?: unknown; grant?: unknown };
    try { b = await req.json(); } catch { return err(400, "invalid_request"); }
    if (typeof b?.host !== "string" || !ID_RE.test(b.host)) return err(400, "host: a host's id");
    if (b.grant !== undefined && (typeof b.grant !== "string" || !GRANT_RE.test(b.grant))) return err(400, "grant: as it was given");
    if (route === "POST hosts") return await grant(env, s.id, s.session, b.host);
    if (route === "POST hosts/restore") return await restoring(env, s.id, s.session, b.host);
    if (route === "POST hosts/off" || route === "POST hosts/delete") {
      return await end(env, s.id, b.host, route.endsWith("delete"), b.grant === undefined ? null : await sha256hex(b.grant as string));
    }
    return err(404, "not found");
  } catch (e) {
    if (e instanceof StoreDown) return err(502, "the store can't be reached right now; try again soon");
    throw e;
  }
}

/** Turn a host off, or delete its copy; `only`: the hash of the grant this is meant for. */
async function end(env: HostDriveEnv, account: string, host: string, del: boolean, only: string | null): Promise<Response> {
  const db = env.SHARE_DB!;
  // (the grant first: from here on nothing new is minted for it (token, below), and then everything minted ends)
  const set = await db.prepare(`UPDATE host_drives SET grant_hash = NULL, ended_hash = COALESCE(grant_hash, ended_hash), restore_hash = NULL, restore_until = NULL, fence_owed = ?5, deleting = ?3
    WHERE account_id = ?1 AND host = ?2 AND deleting IS NULL AND (?4 IS NULL OR COALESCE(grant_hash, ended_hash) = ?4) RETURNING volume`).bind(account, host, del ? seconds() : null, only, mark()).all<{ volume: string }>();
  let volumes = set.results.map((r) => r.volume);
  // (asked again: the copy is being removed since the first time)
  if (!volumes.length) volumes = (await db.prepare("SELECT volume FROM host_drives WHERE account_id = ?1 AND host = ?2 AND deleting IS NOT NULL AND (?3 IS NULL OR ended_hash = ?3) AND (?4 = 1 OR fence_owed IS NOT NULL)").bind(account, host, only, del ? 1 : 0).all<{ volume: string }>()).results.map((r) => r.volume);
  if (!volumes.length) return (await volumeOf(env, account, host)) ? err(409, "it was turned on again since") : err(404, "no copy of that computer");
  const till = Date.now() + 15_000;
  let done = true;
  for (const v of volumes) {
    await settle(env, v);
    if (del) await keysGone(env, account, v);
    if (del && !(await empty(env, v, Math.max(0, till - Date.now())))) done = false;
  }
  return json(del ? { done } : { ok: true });
}

async function volumeOf(env: HostDriveEnv, account: string, host: string | null): Promise<string | null> {
  if (!host || !ID_RE.test(host)) return null;
  return (await env.SHARE_DB!.prepare("SELECT volume FROM host_drives WHERE account_id = ?1 AND host = ?2 AND deleting IS NULL").bind(account, host).first<{ volume: string }>())?.volume ?? null;
}

/** Whether a volume is a copy of one of the account's hosts, and isn't being deleted. */
export async function ownsHostCopy(env: HostDriveEnv, account: string, volume: string): Promise<boolean> {
  if (!bound(env)) return false;
  return !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL").bind(volume, account).first());
}
/** A copy is being deleted: what opens it, sealed under the account's key chain, goes, and none is taken for it any more
 *  (web/cloud/sync/account.ts volumeGone). Asked again until it's done: the copy's row stays till then. */
async function keysGone(env: HostDriveEnv, account: string, volume: string): Promise<void> {
  if (!env.SYNC_ACCOUNT || !account) return;
  // (an account without a key chain has nothing there, and gets nothing made)
  try { await (env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(account)))) as { volumeGone(a: { vid: string }): Promise<void> }).volumeGone({ vid: volume }); } catch { throw new StoreDown("keys"); }
}

async function list(env: HostDriveEnv, account: string): Promise<Response> {
  const rows = await env.SHARE_DB!.prepare("SELECT host, volume, created, last_used, grant_hash IS NOT NULL AS on_ FROM host_drives WHERE account_id = ?1 AND deleting IS NULL ORDER BY created").bind(account).all<{ host: string; volume: string; created: number; last_used: number | null; on_: number }>();
  return json({ hosts: rows.results.map(({ on_, ...r }) => ({ ...r, on: !!on_ })), limit: limitOf(env) });
}

/** the session the request came with, still good, and its account neither disabled nor being deleted (?2 the account, ?3 the session) */
const LIVE = "EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?3 AND s.account_id = ?2 AND a.deleting IS NULL AND a.disabled IS NULL)";
async function grant(env: HostDriveEnv, account: string, session: string, host: string): Promise<Response> {
  const db = env.SHARE_DB!, value = "hd_" + b64uEncode(crypto.getRandomValues(new Uint8Array(32))), hash = await sha256hex(value), now = seconds(), limit = limitOf(env);
  /** why there's no room for one more, or null */
  const full = async () => {
    const n = await db.prepare("SELECT COUNT(*) AS n, COUNT(deleting) AS going FROM host_drives WHERE account_id = ?1").bind(account).first<{ n: number; going: number }>();
    if (n && n.n - n.going >= MAX_HOSTS) return err(409, `at most ${MAX_HOSTS} computers: delete one's copy first`);
    return n && n.n >= MAX_COPIES ? err(409, "the copies deleted before are still being removed: try again later") : null;
  };
  /** one of the statements below that ask for a live session did nothing: for that reason, or because the copies changed meanwhile */
  const refused = async () => ((await isLive(db, { id: account, session })) ? (await full()) ?? err(409, "it was changed at the same moment: try again") : err(401, "not signed in"));
  let volume = await volumeOf(env, account, host), madeNow = false;
  if (volume) {
    await settle(env, volume);
    // (the site's limit may be another since the volume was made)
    await budget(env, volume, limit);
  } else {
    const no = await full();
    if (no) return no;
    if (!(await env.DRIVE_LIMIT!.limit({ key: `drive:${account}` })).success) {
      const wait = err(429, "you set up several computers just now: wait a minute, then try again");
      wait.headers.set("retry-after", "60");
      return wait;
    }
    const made = (await admin(env, "/v1/volumes", {}, byHash("sb-admin-volume"))).volume;
    if (typeof made !== "string") throw new StoreDown("volume");
    await budget(env, made, limit);
    // (one statement: only while the session is live and its account isn't being deleted, and only the first of two
    //  requests at once; the other's volume was never used)
    const put = await db.prepare(`INSERT OR IGNORE INTO host_drives (volume, account_id, host, created) SELECT ?1, ?2, ?4, ?5
      WHERE (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2 AND deleting IS NULL) < ?6 AND (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2) < ?7 AND ${LIVE}`).bind(made, account, session, host, now, MAX_HOSTS, MAX_COPIES).run();
    volume = await volumeOf(env, account, host);
    if (!volume) return refused();
    madeNow = put.meta?.changes === 1 && volume === made;
  }
  const set = await db.prepare(`UPDATE host_drives SET grant_hash = ?4, budget = ?5 WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND ${LIVE}`).bind(volume, account, session, hash, limit).run();
  if (!set.meta?.changes) return refused();
  return json({ volume, grant: value, limit, made: madeNow });
}

/** A grant to read a host's copy for a while: the person's browser gives it to the host the copy is put back on. */
async function restoring(env: HostDriveEnv, account: string, session: string, host: string): Promise<Response> {
  const volume = await volumeOf(env, account, host);
  if (!volume) return err(404, "no copy of that computer");
  const value = "hr_" + b64uEncode(crypto.getRandomValues(new Uint8Array(32))), until = seconds() + RESTORE_S;
  const set = await env.SHARE_DB!.prepare(`UPDATE host_drives SET restore_hash = ?4, restore_until = ?5 WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND ${LIVE}`).bind(volume, account, session, await sha256hex(value), until).run();
  if (set.meta?.changes) return json({ volume, grant: value, until });
  return (await isLive(env.SHARE_DB!, { id: account, session })) ? err(404, "no copy of that computer") : err(401, "not signed in");
}

/** Every session of an account ends (a sign-out everywhere, a disable): so do its grants to read its copies, and what was
 *  given out for them. In one batch with the end of the sessions (share/server.ts), so none is made in between; a host's
 *  own grant stays. Null: nothing of this here. */
export const endReading = (env: HostDriveEnv, account: string) =>
  reaches(env) ? env.SHARE_DB!.prepare("UPDATE host_drives SET restore_hash = NULL, restore_until = NULL, fence_owed = ?2 WHERE account_id = ?1 AND restore_hash IS NOT NULL RETURNING volume").bind(account, mark()) : null;
/** …and the store told of it, for a few seconds at most: the daily job, or whatever comes next for the volume, does the rest. */
export async function readingEnded(env: HostDriveEnv, rows: { volume: string }[]): Promise<void> {
  await Promise.all(rows.map((r) => within(5000, settle(env, r.volume)).catch(() => {})));
}

/** A host's: its grant for short-lived access, to write its copy or to read the one it's putting back. */
async function token(req: Request, env: HostDriveEnv): Promise<Response> {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const read = READ_GRANT_RE.test(given);
  if (!read && !GRANT_RE.test(given)) return err(401, "no such grant");
  const hash = await sha256hex(given), limit = limitOf(env);
  const row = () => env.SHARE_DB!.prepare(`SELECT d.volume, d.account_id, d.host, d.budget, ${read ? "d.restore_until" : "NULL"} AS until, (a.deleting IS NOT NULL OR a.disabled IS NOT NULL) AS busy FROM host_drives d JOIN accounts a ON a.account_id = d.account_id WHERE ${read ? "d.restore_hash = ?1 AND d.restore_until > ?2" : "d.grant_hash = ?1"} AND d.deleting IS NULL`).bind(...(read ? [hash, seconds() + MINT_MIN_S] : [hash])).first<{ until: number | null; volume: string; account_id: string; host: string; budget: number | null; busy: number }>();
  // (its account's shares are being deleted, which the account and this copy outlive, or it is blocked, which may be undone:
  //  nothing is given out, but a host told "no such grant" would stop for good. An account that goes itself takes the grant
  //  with it)
  const busy = () => err(503, "not right now; try again soon");
  const d = await row();
  if (d?.busy) return busy();
  if (!d || !driveAllowed(env, d.account_id)) return err(401, "no such grant");
  // (what an earlier end of this volume's access still owes, before anything new is given out)
  await settle(env, d.volume);
  if (!read && d.budget !== limit) {
    await budget(env, d.volume, limit);
    await env.SHARE_DB!.prepare("UPDATE host_drives SET budget = ?2 WHERE volume = ?1").bind(d.volume, limit).run();
  }
  // (to read: for no longer than the grant itself has left)
  const c = await mint(env, d.volume, read ? "ro" : "rw", { host: d.host, role: read ? "restore" : "host", ...(d.until === null ? {} : { ttlSec: Math.min(TOKEN_S, d.until - seconds()) }) });
  // (ended while this was minted: it may have been minted after the volume's access was ended, so it isn't given)
  const now = await row();
  if (now?.busy) return busy();
  if (now?.volume !== d.volume) return err(401, "no such grant");
  if (!read) await env.SHARE_DB!.prepare("UPDATE host_drives SET last_used = ?2 WHERE grant_hash = ?1").bind(hash, seconds()).run();
  const { accessKeyId, secretAccessKey, sessionToken, endpoint, bucket, region, expires } = c;
  return json({ accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}), endpoint, bucket, region, expires });
}

async function keys(env: HostDriveEnv, volume: string): Promise<Response> {
  const prefix = `vols/${volume}/repo/keys/`;
  const r = await reading(env, volume, (c) => s3(env, c, "GET", "", `list-type=2&max-keys=100&prefix=${encodeURIComponent(prefix)}`));
  if (!r.ok) { await r.body?.cancel(); throw new StoreDown("keys"); }
  return json({ keys: listed(await r.text()).map((k) => k.slice(prefix.length)).filter((k) => /^[0-9a-f]{64}$/.test(k)) });
}
/** The keys of a listing; what isn't one says nothing of what's there. */
const listed = (xml: string) => { if (!/<ListBucketResult[\s>]/.test(xml)) throw new StoreDown("list"); return keysIn(xml); };
const keysIn = (xml: string) => [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => xmlUnesc(m[1]));

async function object(req: Request, env: HostDriveEnv, volume: string, key: string): Promise<Response> {
  if (!READABLE.test(key)) return err(400, "key: an object of the copy");
  const want = req.headers.get("if-none-match");
  const r = await reading(env, volume, (c) => s3(env, c, "GET", `/vols/${volume}/${key}`, "", want && want.length < 200 ? { headers: { "if-none-match": want } } : {}));
  if (r.status === 404) { await r.body?.cancel(); return err(404, "not there"); }
  if (r.status !== 200 && r.status !== 304) { await r.body?.cancel(); throw new StoreDown("object"); }
  // (what's stored is bytes to be decrypted by the page, whatever anyone says of them: never shown by a browser)
  const headers: Record<string, string> = { ...SAFE, "content-type": "application/octet-stream", "content-disposition": "attachment", "content-security-policy": "sandbox; default-src 'none'" };
  for (const n of ["etag", "content-length"]) { const v = r.headers.get(n); if (v && !(n === "content-length" && r.status === 304)) headers[n] = v; }
  return new Response(r.status === 304 ? null : r.body, { status: r.status, headers });
}

// ---------- removing a copy ----------
/** Remove a volume's objects for up to `ms`; its row goes with the last. False: there's more (the daily job goes on).
 *  Its access has been ended before (settle), so no new write begins. */
async function empty(env: HostDriveEnv, volume: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms, c = await mint(env, volume, "cleanup", { role: "delete" });
  for (let still = false; ; ) {
    const l = await s3(env, c, "GET", "", `list-type=2&max-keys=100&prefix=${encodeURIComponent(`vols/${volume}/`)}`);
    if (!l.ok) { await l.body?.cancel(); throw new StoreDown("list"); }
    const found = listed(await l.text());
    if (!found.length && still) {
      await keysGone(env, (await env.SHARE_DB!.prepare("SELECT account_id FROM host_drives WHERE volume = ?1").bind(volume).first<{ account_id: string }>())?.account_id ?? "", volume);
      await env.SHARE_DB!.prepare("DELETE FROM host_drives WHERE volume = ?1 AND deleting IS NOT NULL").bind(volume).run();
      return true;
    }
    if (!found.length) {
      // (a write that had begun before its access was ended may still land: the row stays until the store knows of none,
      //  and then one more look says it's empty)
      const open = ((await budget(env, volume)).stored as { open?: unknown } | undefined)?.open;
      if (typeof open !== "number") throw new StoreDown("open");
      if (open) return false;
      still = true;
      continue;
    }
    if (Date.now() > end) return false;
    const r = await s3(env, c, "POST", "", "delete=", { body: `<Delete><Quiet>true</Quiet>${found.map((k) => `<Object><Key>${xmlEsc(k)}</Key></Object>`).join("")}</Delete>` });
    const said = await r.text();
    // (none of them went: what stops it isn't over by asking again at once)
    if (!r.ok || (said.match(/<Error>/g)?.length ?? 0) >= found.length) throw new StoreDown("delete");
  }
}

/** An account's copies, for its deletion (share/server.ts's purge): cut off from it now, their objects removed now or by
 *  the daily job; nothing where migration 0025 isn't applied. (A grant to read one gives nothing from here on either:
 *  token, above, looks for the account. 0026 may not be applied, so it isn't named here.) */
export async function purgeHostDrives(env: HostDriveEnv, account: string): Promise<void> {
  if (!env.SHARE_DB) return;
  let volumes: string[];
  try {
    volumes = (await env.SHARE_DB.prepare("UPDATE host_drives SET grant_hash = NULL, ended_hash = NULL, fence_owed = ?3, deleting = COALESCE(deleting, ?2), account_id = '', host = '' WHERE account_id = ?1 RETURNING volume").bind(account, seconds(), mark()).all<{ volume: string }>()).results.map((r) => r.volume);
  } catch (e) {
    if (/no such table/i.test(String((e as Error)?.message))) return;
    throw e;
  }
  if (!reaches(env)) return;
  const end = Date.now() + 15_000;
  for (const v of volumes) {
    try { await settle(env, v); await empty(env, v, Math.max(0, end - Date.now())); } catch (e) { if (!(e instanceof StoreDown)) throw e; }
  }
}

/** What an account's hosts have saved here: how many copies, and their bytes (null: the store can't say now). Nothing
 *  where migration 0025 isn't applied. */
export async function heldHostDrives(env: HostDriveEnv, account: string): Promise<{ copies: number; bytes: number | null }> {
  const volumes = await volumesWhere(env, "account_id = ?1", account);
  let bytes = 0;
  try {
    if (volumes.length && !reaches(env)) return { copies: volumes.length, bytes: null };
    for (const v of volumes) {
      const n = ((await budget(env, v)).stored as { bytes?: unknown } | undefined)?.bytes;
      if (typeof n !== "number") throw new StoreDown("bytes");
      bytes += n;
    }
  } catch (e) { if (!(e instanceof StoreDown)) throw e; return { copies: volumes.length, bytes: null }; }
  return { copies: volumes.length, bytes };
}
/** Copies of deleted accounts that are still being removed: cut off from them (purgeHostDrives), so nobody's by name. */
export const orphanedHostDrives = async (env: HostDriveEnv) => (await volumesWhere(env, "account_id = ?1", "")).length;
async function volumesWhere(env: HostDriveEnv, where: string, ...v: unknown[]): Promise<string[]> {
  try { return (await env.SHARE_DB!.prepare(`SELECT volume FROM host_drives WHERE ${where}`).bind(...v).all<{ volume: string }>()).results.map((r) => r.volume); }
  catch (e) { if (/no such table/i.test(String((e as Error)?.message))) return []; throw e; }
}

/** The daily job: access whose end the store hasn't been told, and what's left of copies that are being removed. Each list
 *  goes by when a row was last tried, the longest ago first; that's written before a row is tried (in its mark, or as
 *  `deleting`), so one that never works, or stops the job, is behind the others the next day. A row has a time of its own
 *  as well, and the first list half of the job's. */
export async function hostDriveScheduled(env: HostDriveEnv, t = { all: 300_000, owed: 15_000, going: 90_000 }): Promise<void> {
  if (!reaches(env)) return;
  const db = env.SHARE_DB!, rows = async (where: string) => (await db.prepare(`SELECT volume FROM host_drives WHERE ${where}`).all<{ volume: string }>()).results;
  let owed: { volume: string }[], going: { volume: string }[];
  try { owed = await rows("fence_owed IS NOT NULL ORDER BY fence_owed LIMIT 200"); going = await rows("deleting IS NOT NULL ORDER BY deleting LIMIT 50"); }
  catch (e) { if (/no such table/i.test(String((e as Error)?.message))) return; throw e; }
  const start = Date.now(), end = start + t.all, failed: unknown[] = [];
  const each = async (l: { volume: string }[], till: number, ms: number, column: "fence_owed" | "deleting", now: () => string | number, f: (volume: string) => Promise<unknown>) => {
    for (const { volume } of l) {
      if (Date.now() > till) return;
      try {
        await db.prepare(`UPDATE host_drives SET ${column} = ?2 WHERE volume = ?1 AND ${column} IS NOT NULL`).bind(volume, now()).run();
        await within(ms, f(volume));
      } catch (e) { if (!(e instanceof StoreDown)) failed.push(e); }
    }
  };
  await each(owed, start + t.all / 2, t.owed, "fence_owed", mark, (v) => settle(env, v));
  await each(going, end, t.going, "deleting", seconds, async (v) => { await settle(env, v); await empty(env, v, Math.min(60_000, end - Date.now())); });
  // (what isn't the store's being away is said, once the others have had their turn)
  if (failed.length) throw new AggregateError(failed, "hosts' copies: the daily job");
}
/** `p`, or StoreDown when it takes longer than `ms`. */
async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let late!: (e: StoreDown) => void;
  const over = new Promise<never>((_, no) => { late = no; }), timer = setTimeout(() => late(new StoreDown("no answer")), ms);
  try { return await Promise.race([p, over]); } finally { clearTimeout(timer); }
}
