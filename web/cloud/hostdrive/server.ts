// The account side of a host's folder in the person's cloud (host/docs/drive.md): a volume of the store (web/cloud/store)
// for each host of an account, the grant its host asks for write access with, and the person's own reading of it.
//   GET  /api/drive/v1/hosts                  -> {hosts: [{host, volume, created, last_used, on}], limit}
//   POST /api/drive/v1/hosts          {host}  -> {volume, grant, limit, made}: its volume, made if there's none (`made`:
//                                                by this request); a new grant
//                                                (shown only here; the one before ends)
//   POST /api/drive/v1/hosts/off      {host}  -> {ok}: the grant ends, and all access minted so far; the copy stays
//   POST /api/drive/v1/hosts/delete   {host}  -> {done}: as off, and the copy is removed (false: it goes on by itself)
//     (off and delete with {grant}: only if that's still the grant given last; else 409, and nothing is done)
//   GET  /api/drive/v1/keys?host=H            -> {keys: [id]}: the volume's key files
//   GET  /api/drive/v1/object?host=H&key=K    -> one object as it's stored, encrypted (HEAD, repo/...)
//   POST /api/drive/v1/token   Authorization: Bearer <grant>  -> the store's credentials, short-lived, for that volume
// All but the last are the person's: signed in, same origin, an account that may (DRIVE_ACCOUNTS). The last is a host's.
// Inert, 404, until bound: SHARE_DB (migration 0025), DRIVE_STORE (the store), DRIVE_STORE_URL (its public address),
// DRIVE_STORE_ADMIN (this site's admin key there: "<base64url>" or "<id>:<base64url>") and DRIVE_ACCOUNTS.
// Nothing here logs a grant, a credential or a volume.
import { ID_RE } from "../../../host/src/relay/wire.ts";
import { sessionResult, type Ctx, type ShareEnv } from "../share/server.ts";
import { hmac, sha256hex, sigV4 } from "../store/auth.ts";
import { b64uDecode, b64uEncode } from "../store/backend.ts";

export interface HostDriveEnv extends ShareEnv {
  DRIVE_STORE?: { fetch(req: Request): Promise<Response> };
  DRIVE_STORE_URL?: string;
  DRIVE_STORE_ADMIN?: string;
  /** "*": every signed-in account; else a comma-separated list of account ids */
  DRIVE_ACCOUNTS?: string;
  /** bytes each host's copy may take (default DEFAULT_BYTES) */
  DRIVE_BYTES?: string;
  /** a self-hosted site's own rule for who may use it, asked each time (web/cloud/portable) */
  DRIVE_SELF?: { allows(account: string): boolean };
}

/** hosts an account may have a copy of, and copies in all, those still being deleted too */
export const MAX_HOSTS = 20, MAX_COPIES = 40;
export const DEFAULT_BYTES = 20 * 10 ** 9, TOKEN_S = 3600;
const GRANT_RE = /^hd_[A-Za-z0-9_-]{43}$/;
/** What a browser may read of a volume: what a repository's reader needs, nothing else that's there. */
export const READABLE = /^(HEAD|repo\/config|repo\/(keys|index|snapshots)\/[0-9a-f]{64}|repo\/data\/([0-9a-f]{2})\/\3[0-9a-f]{62})$/;

const SAFE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" } as const;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", ...SAFE } });
const err = (status: number, error: string) => json({ error }, status);
const seconds = () => Math.floor(Date.now() / 1000);
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const bound = (env: HostDriveEnv) => !!(env.SHARE_DB && env.DRIVE_STORE && env.DRIVE_STORE_URL && env.DRIVE_STORE_ADMIN && (env.DRIVE_SELF || env.DRIVE_ACCOUNTS));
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
const mint = (env: HostDriveEnv, volume: string, mode: "ro" | "rw" | "cleanup", more: { host?: string; role: string }) =>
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
      if (!at) return err(404, "no copy of that host");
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
    if (route === "POST hosts/off" || route === "POST hosts/delete") {
      const v = await volumeOf(env, s.id, b.host);
      if (!v) return err(404, "no copy of that host");
      const del = route.endsWith("delete"), only = b.grant === undefined ? null : await sha256hex(b.grant as string);
      // (the grant first: from here on nothing new is minted for it (token, below), and then everything minted ends)
      const set = await env.SHARE_DB!.prepare(`UPDATE host_drives SET grant_hash = NULL, deleting = COALESCE(?2, deleting) WHERE volume = ?1 AND (?3 IS NULL OR grant_hash = ?3)`).bind(v, del ? seconds() : null, only).run();
      if (only && !set.meta?.changes) return err(409, "it was turned on again since");
      await fence(env, v);
      return json(del ? { done: await empty(env, v, 15_000) } : { ok: true });
    }
    return err(404, "not found");
  } catch (e) {
    if (e instanceof StoreDown) return err(502, "the store can't be reached right now; try again soon");
    throw e;
  }
}

async function volumeOf(env: HostDriveEnv, account: string, host: string | null): Promise<string | null> {
  if (!host || !ID_RE.test(host)) return null;
  return (await env.SHARE_DB!.prepare("SELECT volume FROM host_drives WHERE account_id = ?1 AND host = ?2 AND deleting IS NULL").bind(account, host).first<{ volume: string }>())?.volume ?? null;
}

async function list(env: HostDriveEnv, account: string): Promise<Response> {
  const rows = await env.SHARE_DB!.prepare("SELECT host, volume, created, last_used, grant_hash IS NOT NULL AS on_ FROM host_drives WHERE account_id = ?1 AND deleting IS NULL ORDER BY created").bind(account).all<{ host: string; volume: string; created: number; last_used: number | null; on_: number }>();
  return json({ hosts: rows.results.map(({ on_, ...r }) => ({ ...r, on: !!on_ })), limit: limitOf(env) });
}

async function grant(env: HostDriveEnv, account: string, session: string, host: string): Promise<Response> {
  const db = env.SHARE_DB!, value = "hd_" + b64uEncode(crypto.getRandomValues(new Uint8Array(32))), hash = await sha256hex(value), now = seconds();
  const LIVE = "EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?3 AND s.account_id = ?2 AND a.deleting IS NULL)";
  let volume = await volumeOf(env, account, host), madeNow = false;
  if (!volume) {
    const n = await db.prepare("SELECT COUNT(*) AS n, COUNT(deleting) AS going FROM host_drives WHERE account_id = ?1").bind(account).first<{ n: number; going: number }>();
    if (n && n.n - n.going >= MAX_HOSTS) return err(409, `at most ${MAX_HOSTS} hosts: delete one's copy first`);
    if (n && n.n >= MAX_COPIES) return err(409, "the copies deleted before are still being removed: try again later");
    const made = (await admin(env, "/v1/volumes", {}, byHash("sb-admin-volume"))).volume;
    if (typeof made !== "string") throw new StoreDown("volume");
    await admin(env, "/v1/budget", { volume: made, b: limitOf(env) }, byHash("sb-admin-budget"));
    // (one statement: only while the session is live and its account isn't being deleted, and only the first of two
    //  requests at once; the other's volume was never used)
    const put = await db.prepare(`INSERT OR IGNORE INTO host_drives (volume, account_id, host, created) SELECT ?1, ?2, ?4, ?5
      WHERE (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2 AND deleting IS NULL) < ?6 AND (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2) < ?7 AND ${LIVE}`).bind(made, account, session, host, now, MAX_HOSTS, MAX_COPIES).run();
    volume = await volumeOf(env, account, host);
    if (!volume) return err(401, "not signed in");
    madeNow = put.meta?.changes === 1 && volume === made;
  }
  const set = await db.prepare(`UPDATE host_drives SET grant_hash = ?4 WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND ${LIVE}`).bind(volume, account, session, hash).run();
  if (!set.meta?.changes) return err(401, "not signed in");
  return json({ volume, grant: value, limit: limitOf(env), made: madeNow });
}

/** A host's: its grant for short-lived write access. */
async function token(req: Request, env: HostDriveEnv): Promise<Response> {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!GRANT_RE.test(given)) return err(401, "no such grant");
  const hash = await sha256hex(given);
  const row = () => env.SHARE_DB!.prepare("SELECT d.volume, d.account_id, d.host FROM host_drives d JOIN accounts a ON a.account_id = d.account_id WHERE d.grant_hash = ?1 AND d.deleting IS NULL AND a.deleting IS NULL AND a.disabled IS NULL").bind(hash).first<{ volume: string; account_id: string; host: string }>();
  const d = await row();
  if (!d || !driveAllowed(env, d.account_id)) return err(401, "no such grant");
  const c = await mint(env, d.volume, "rw", { host: d.host, role: "host" });
  // (ended while this was minted: it may have been minted after the volume's access was ended, so it isn't given)
  const now = await row();
  if (now?.volume !== d.volume) return err(401, "no such grant");
  await env.SHARE_DB!.prepare("UPDATE host_drives SET last_used = ?2 WHERE grant_hash = ?1").bind(hash, seconds()).run();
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
const keysIn = (xml: string) => [...xml.matchAll(/<Key>([^<&]*)<\/Key>/g)].map((m) => m[1]);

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
/** Remove a volume's objects for up to `ms`; its row goes with the last. False: there's more (the daily job goes on). */
async function empty(env: HostDriveEnv, volume: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms, c = await mint(env, volume, "cleanup", { role: "delete" });
  for (;;) {
    const l = await s3(env, c, "GET", "", `list-type=2&max-keys=100&prefix=${encodeURIComponent(`vols/${volume}/`)}`);
    if (!l.ok) { await l.body?.cancel(); throw new StoreDown("list"); }
    const found = listed(await l.text());
    if (!found.length) {
      await env.SHARE_DB!.prepare("DELETE FROM host_drives WHERE volume = ?1 AND deleting IS NOT NULL").bind(volume).run();
      return true;
    }
    if (Date.now() > end) return false;
    const r = await s3(env, c, "POST", "", "delete=", { body: `<Delete><Quiet>true</Quiet>${found.map((k) => `<Object><Key>${k}</Key></Object>`).join("")}</Delete>` });
    const said = await r.text();
    // (none of them went: what stops it isn't over by asking again at once)
    if (!r.ok || (said.match(/<Error>/g)?.length ?? 0) >= found.length) throw new StoreDown("delete");
  }
}

/** An account's copies, for its deletion (share/server.ts's purge): cut off from it now, their objects removed now or by
 *  the daily job; nothing where migration 0025 isn't applied. */
export async function purgeHostDrives(env: HostDriveEnv, account: string): Promise<void> {
  if (!env.SHARE_DB) return;
  let volumes: string[];
  try {
    volumes = (await env.SHARE_DB.prepare("UPDATE host_drives SET grant_hash = NULL, deleting = COALESCE(deleting, ?2), account_id = '', host = '' WHERE account_id = ?1 RETURNING volume").bind(account, seconds()).all<{ volume: string }>()).results.map((r) => r.volume);
  } catch (e) {
    if (/no such table/i.test(String((e as Error)?.message))) return;
    throw e;
  }
  if (!bound(env)) return;
  const end = Date.now() + 15_000;
  for (const v of volumes) {
    try { await fence(env, v); await empty(env, v, Math.max(0, end - Date.now())); } catch (e) { if (!(e instanceof StoreDown)) throw e; }
  }
}

/** The daily job: what's left of copies that are being removed. */
export async function hostDriveScheduled(env: HostDriveEnv): Promise<void> {
  if (!bound(env)) return;
  let rows: { volume: string }[];
  try { rows = (await env.SHARE_DB!.prepare("SELECT volume FROM host_drives WHERE deleting IS NOT NULL ORDER BY deleting LIMIT 50").all<{ volume: string }>()).results; }
  catch (e) { if (/no such table/i.test(String((e as Error)?.message))) return; throw e; }
  const end = Date.now() + 300_000;
  for (const { volume } of rows) {
    if (Date.now() > end) return;
    // (fenced again: the first time may have failed)
    try { await fence(env, volume); await empty(env, volume, Math.min(60_000, end - Date.now())); } catch (e) { if (!(e instanceof StoreDown)) throw e; }
  }
}
