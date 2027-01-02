// The account side of a host's folder in the person's cloud (host/docs/drive.md): a volume of the store (web/cloud/store)
// for each host of an account, the grant its host asks for write access with, and the person's own reading of it.
//   GET  /api/drive/v1/hosts                  -> {hosts: [{host, volume, created, last_used, on, signs}], limit, days}
//                                                (`signs`: the host signs for its access, below; `days`: how many a copy whose deletion was
//                                                asked for waits here; `opens`: whether a key for it is sealed for the account's
//                                                key chain as it is now, so that the recovery code opens it; left out where that
//                                                can't be asked)
//   POST /api/drive/v1/hosts          {host, beside?}  -> {volume, grant, limit, made}: its volume, made if there's none (`made`:
//                                                by this request); a new grant
//                                                (shown only here). It waits: the host's first use of it
//                                                ends the one before, and the access given out under that;
//                                                not used within 15 minutes it lapses, and that one stays
//   POST /api/drive/v1/hosts/off      {host}  -> {ok}: the grant ends, and all access minted so far; the copy stays
//                                                ({ok, kept}: with {grant}, one that still waited: only it
//                                                goes, and the host saves on by the one before)
//   POST /api/drive/v1/hosts/delete   {host, at, signer, sig}  -> {done: false, asked, goes}: saving ends now, and the copy
//                                                goes at `goes`, seven days later (the daily job); reading it goes on till
//                                                then. It wants a recent sign-in and, with a key chain, one of its devices'
//                                                signature (`folderPress`, ../sync/account.ts), not in the first week of one that was
//                                                added (403 {code: "new", until, other}: from when it can, in seconds,
//                                                and whether an older browser can now). Asked again: the same days
//                                                ({done}: with {grant}, a place that no host has used yet: it goes at once;
//                                                and a copy whose days are over: false, it goes on by itself)
//   POST /api/drive/v1/hosts/keep     {host}  -> {ok}: the copy stays; saving is off until it's turned on again. For any of
//                                                the account's sign-ins, without a device's token
//   POST /api/drive/v1/hosts/whole    {host, doubt}  -> {ok}: a device has read the whole copy (`doubt`: as the list gave it)
//     (off and delete with {grant}: only if that's still the grant given last, or was when it was ended; else 409, and
//      nothing is done. Sent again after no answer, or one that the store can't be reached, either goes on with the rest)
//   POST /api/drive/v1/hosts/restore  {host}  -> {volume, grant, until}: a grant to read it for a while, for the host the
//                                                person puts it back on (the one before ends)
//   While a copy is going (409, code "going"), {beside: true} makes a new, empty one: another volume, with another key. The one that
//   goes is then apart from it, by {aside} beside {host} (or &aside=), a number that the list gives, in `aside`: it is read, kept and
//   deleted as before, and never saved to again, also once it's kept. One at most, a kept one too: 409, code "beside", with until where that
//   one is going: when it's gone.
//   The list says of a copy that was kept, for 30 days, `kept`: when, for whoever had pressed "Delete the copy" and finds it there.
// All of these take {folder} beside {host} (or &folder=): another folder of that computer, by a random id of 32 hex digits, with a
// volume of its own; without it, the one that the computer saves all the time. The list has those in `folders`.
//   GET  /api/drive/v1/keys?host=H            -> {keys: [id]}: the volume's key files
//   GET  /api/drive/v1/object?host=H&key=K    -> one object as it's stored, encrypted (HEAD, repo/...)
//   GET  /api/drive/v1/device                 -> {token, expires_ms}, or with a key chain {challenge, expires_ms}
//   POST /api/drive/v1/device  {device, challenge, sig}  -> {token, expires_ms}: this browser's own token, given and
//                                                checked as the cloud volumes' is (../sync/device-token.ts)
//   POST /api/drive/v1/token   Authorization: Bearer <grant>  -> the store's credentials, short-lived, for that volume
//                                                (to write with a host's grant, only to read with one for restoring).
//     A host's grant is "hd_…" as the browser gave it. A host that signs sends "hk_…", the same letters after that,
//     and is answered 401 {code: "sign", challenge}; it asks again with {pub, challenge, sig}, by the key its id is
//     made of (accessText). "hd_…" by itself is taken only where DRIVE_OLD_HOSTS is "1", for hosts whose program
//     doesn't sign yet; and from the first good signature on, for as long as the copy is there, it gives nothing
//     there either, a new one neither: 403, code "program". Such a grant ends when a device is removed from the
//     account's key chain. A challenge is for one use within two minutes; late or used, the answer is a new one. A
//     signature by another key, or for another address: 403, code "key", with the site's own address in `site`, to be
//     shown and never signed.
//   POST /api/drive/v1/held    Authorization: Bearer <hk_ grant>  {do, hold, head?, pub, challenge, sig}  -> {held}
//     A computer holds a copy before its folder leaves the disk, as the copy is the only one then (../store/held.ts): "hold",
//     with an id of its own making and the HEAD's ETag; "final" right before the folder goes, with `read`, the sum
//     of the second copy's reading that it compared, and `sealed`, {epoch, sum} of the key that it had opened ("look" gives both); "take" takes back one that isn't
//     final; "look". It signs each (heldText), by a challenge as above. {held: {hold, state, since, copied, read}}, or null; 409 with
//     `code`: "going" (the copy is to be deleted), "held" (another hold is there), "head", "copy" (the second copy hasn't got
//     it yet, or there's another reading than that one: look and compare again), "unsealed" (no key of the account's opens it now: to
//     "hold" and "final"; it waits for a browser), "sealed" (another key row than the one named: look, and have it opened again), "unsettled" (these two: ask again), "back" (the site
//     was put back from an earlier time: ask again later), "later" (this site isn't ready for it: DRIVE_READS_STAY), "final", "ended". "look" answers `sealed` too:
//     {epoch, sum} of the row that opens the copy, sealed for the epoch that the account's key chain has now: the SHA-256 of its text
//     as it's given to a browser; sum null: no row for that epoch; null: the account has no key chain.
//     Held, a copy is written by nobody, and its host's grant gives access only to read. A final hold ends by the person's
//     signed "Delete the copy" alone, once its seven days are over, or as the whole account is deleted.
// All but the last two are the person's: signed in, same origin, an account that may (DRIVE_ACCOUNTS). The last two are a host's.
// An account that may save no more (without a plan, where "*" means whoever pays: MY_FILES_PLANS "1"; or not in DRIVE_ACCOUNTS any
// longer) has what it has: it lists, opens, restores, turns off, deletes and keeps its copies as ever, for as long as they are
// here, and its computers look at a held copy, take it back and get access to read it. What would save or hold more is
// refused with {error, room: {max, reading_only: true}}: 403 to the person, 503 to a host, never 401, at which it would stop for good. Its
// grant stays, so it goes on by itself once it may again. One that is blocked, or being deleted, gets nothing.
// Where the account has a key chain, they also want the token of one of its devices (Authorization: Bearer), checked against
// the chain on every request: else 401 or 403 with code "device" or "removed", and nothing is read or changed. Only "off"
// and "keep" are done for the sign-in alone, and the list then says no more than which hosts there are, whether each is on and
// signs, the day one goes, and whether it may not be whole.
// CLOUD_PUT_BACK is another text after each time that the database was set back: presses from before stand still.
// Inert, 404, until bound: SHARE_DB (migrations 0025, 0026, 0032, 0033, 0035), DRIVE_STORE (the store), DRIVE_STORE_URL (its public address),
// DRIVE_STORE_ADMIN (this site's admin key there: "<base64url>" or "<id>:<base64url>"), DRIVE_ACCOUNTS, DRIVE_LIMIT
// (new copies, for an account) and DRIVE_HOST_LIMIT (a grant's requests for access: two for each, where the computer signs).
// Without any of the last three the routes are 404 and what was being removed goes on being removed.
// Nothing here logs a grant, a credential or a volume.
import { ID_RE, idOf, unb64u, verifySig } from "../../../host/src/relay/wire.ts";
import { accountHash, hmacHex, same } from "../../sync-protocol/protocol.ts";
import { freshCovers, freshRefusal } from "../auth/fresh.ts";
import { ask, prove, tokenOf, type DeviceAccount } from "../sync/device-token.ts";
import { chainsOn, type MyFilesEnv } from "../sync/my-files-on.ts";
import { isLive, sessionResult, type Ctx, type ShareEnv } from "../share/server.ts";
import { holdOf, type HoldEnv } from "../share/put-back.ts";
import { FREE_STORAGE_BYTES } from "../share/grants.ts";
import { paidNow, siteDomains } from "../share/paid.ts";
import { sayHeld, saySoon, type RecordsEnv } from "../records/away.ts";
import { hmac, sha256hex, sigV4 } from "../store/auth.ts";
import { b64uDecode, b64uEncode, xmlEsc, xmlUnesc } from "../store/backend.ts";

/** The Worker that writes the second copy's records is told again of a folder that waits for its word after so long (seconds), and for this long at most
 *  it's waited for (ms) */
const TOLD_S = 600, TELL_MS = 10_000;

export interface HostDriveEnv extends ShareEnv, HoldEnv, RecordsEnv {
  DRIVE_STORE?: { fetch(req: Request): Promise<Response> };
  DRIVE_STORE_URL?: string;
  DRIVE_STORE_ADMIN?: string;
  /** "*": every signed-in account; else a comma-separated list of account ids */
  DRIVE_ACCOUNTS?: string;
  /** "1": with "*" above, saving is for whoever pays. Anything else: nobody is asked about */
  MY_FILES_PLANS?: string;
  /** the domains with a site licence (../share/paid.ts) */
  SITE_LICENCE_DOMAINS?: string;
  /** "1": this site gives an account that may save no more all that it has here, and deletes none of it before the days it was
   *  told are over. Unset: no folder leaves its computer for a copy here ("final") */
  DRIVE_READS_STAY?: string;
  /** bytes each host's copy may take (default DEFAULT_BYTES) */
  DRIVE_BYTES?: string;
  /** new volumes an account may make: 5 a minute */
  DRIVE_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  DRIVE_HOST_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** "1": a host whose program doesn't sign for its access gets it for its grant alone. Unset: none does */
  DRIVE_OLD_HOSTS?: string;
  /** "1": old versions can be removed here (web/cloud/sync/volume.ts). Then every host signs, as an older program could save
   *  by a list of what's there from before */
  CLOUD_TRIM?: string;
  /** the accounts' objects (web/cloud/sync), where what opens a copy is kept, sealed under the account's key chain */
  SYNC_ACCOUNT?: { idFromName(n: string): unknown; get(id: any): unknown };
  /** signs the devices' tokens (web/cloud/sync/device-token.ts) */
  SYNC_URL_KEY?: string;
  /** which life of the database this is: another text once it was set back to an earlier time (absent: "0") */
  CLOUD_PUT_BACK?: string;
  SYNC_VOLUME?: { idFromName(n: string): unknown; get(id: any): unknown };
  /** "none": this site has no second copy, so a folder may leave its computer without one. Unset: it waits for the copier's word */
  DRIVE_SECOND_COPY?: string;
  /** this site's own address, which a host signs for; without either, the address it was asked at */
  SITE_ORIGIN?: string;
  AUTH_ORIGIN?: string;
  /** a self-hosted site's own rule for who may use it, asked each time (web/cloud/portable) */
  DRIVE_SELF?: { allows(account: string): boolean };
}

/** hosts an account may have a copy of, and copies in all, those still being deleted too */
export const MAX_HOSTS = 20, MAX_COPIES = 40;
/** …and other folders of theirs, and those with the ones still being deleted */
export const MAX_FOLDERS = 200, MAX_FOLDER_COPIES = 400;
/** A place: a host's id (26 characters) and, right after it, which of its folders ("": the one it saves all the time). Of the
 *  parameter `p`: */
const PLACE = (p: string) => `host = substr(${p}, 1, 26) AND folder || CASE WHEN aside IS NULL THEN '' ELSE '@' || aside END = substr(${p}, 27)`;
const FOLDER_RE = /^[0-9a-f]{32}$/;
export const DEFAULT_BYTES = 20 * 10 ** 9, TOKEN_S = 3600, RESTORE_S = 86400;
/** how long a deletion waits, and how old a signed press may be as it comes; how long it's said that a copy was kept */
export const DAYS_S = 7 * 86400, PRESS_S = 600, KEPT_S = 30 * 86400;
/** (a site without that object: its first life is "1" there too, any other goes by its value) */
const alone = (value: string): string => (value === "0" ? "1" : `v${value}`);
/** Which life of the database this is. Where the site has an object that outlives it, that one counts: a value that comes back after
 *  another (a setting that a deploy put back) is a new life too, never the old one. */
async function lifeOf(env: HostDriveEnv): Promise<string> {
  const value = env.CLOUD_PUT_BACK || "0", ns = env.SYNC_VOLUME;
  if (!ns) return alone(value);
  try { return await (ns.get(ns.idFromName("site:trims")) as { siteLife(a: { value: string }): Promise<string> }).siteLife({ value }); } catch { throw new StoreDown("life"); }
}
/** …and since when, in seconds. */
async function lifeSince(env: HostDriveEnv): Promise<{ life: string; at: number }> {
  const value = env.CLOUD_PUT_BACK || "0", ns = env.SYNC_VOLUME;
  if (!ns) return { life: alone(value), at: 0 };
  try { return await (ns.get(ns.idFromName("site:trims")) as { siteLifeSince(a: { value: string }): Promise<{ life: string; at: number }> }).siteLifeSince({ value }); } catch { throw new StoreDown("life"); }
}
/** Deletions that had begun in another life of the site's database: they stand still (hostDriveScheduled takes no such row). A person's is
 *  again a press that waits for its person, and the copy is theirs, with "Keep it"; unless the host has another place by now.
 *  (One without a press, of a closed account or a place never used, stays as it is until one of us has looked: `put_back` set to
 *  the life there is now, the number in the log's site_life, lets it go on.) */
async function awake(env: HostDriveEnv, life: string, account: string | null): Promise<void> {
  await env.SHARE_DB!.prepare(`UPDATE host_drives SET deleting = NULL WHERE deleting IS NOT NULL AND goes IS NOT NULL AND account_id <> '' AND put_back IS NOT ?1 AND (?2 IS NULL OR account_id = ?2)
    AND NOT EXISTS (SELECT 1 FROM host_drives o WHERE o.account_id = host_drives.account_id AND o.host = host_drives.host AND o.folder = host_drives.folder AND o.aside IS host_drives.aside AND o.volume <> host_drives.volume AND (o.deleting IS NULL OR o.created > host_drives.created))`).bind(life, account).run();
}
/** After the database was set back: whether a copy from before is still whole (0032). HEAD goes first (empty, below), so while it's there
 *  nothing else has gone. A copy that can't be looked at now is looked at the next time. */
const UNSEEN = "deleting IS NULL AND last_used IS NOT NULL AND seen IS NOT ?1 AND ?1 <> '1' AND (created < ?2 OR (?2 = 0 AND goes IS NOT NULL))";
async function looks(env: HostDriveEnv, now: { life: string; at: number }, account: string | null): Promise<void> {
  const db = env.SHARE_DB!, end = Date.now() + 15_000;
  const rows = (await db.prepare(`SELECT volume FROM host_drives WHERE ${UNSEEN} AND (?3 IS NULL OR account_id = ?3) ORDER BY RANDOM() LIMIT 200`).bind(now.life, now.at, account).all<{ volume: string }>()).results;
  for (const { volume } of rows) {
    if (Date.now() > end) return;
    try {
      const r = await within(5000, reading(env, volume, (c) => s3(env, c, "GET", `/vols/${volume}/HEAD`)));
      await r.body?.cancel();
      if (r.status !== 200 && r.status !== 404) throw new StoreDown("head");
      await db.prepare("UPDATE host_drives SET seen = ?2, doubt = CASE WHEN ?3 THEN COALESCE(doubt, ?4) ELSE doubt END WHERE volume = ?1 AND deleting IS NULL").bind(volume, now.life, r.status === 404 ? 1 : 0, seconds()).run();
      if (r.status === 404) console.log(JSON.stringify({ code: "copy_may_not_be_whole", life: now.life }));
    } catch (e) { if (!(e instanceof StoreDown)) throw e; }
  }
}
/** One of the account's devices has read the whole copy, since it was found to be in doubt. */
async function whole(env: HostDriveEnv, account: string, place: string, doubt: unknown): Promise<Response> {
  if (typeof doubt !== "number" || !Number.isSafeInteger(doubt)) return err(400, "doubt: as the list gave it");
  const r = await env.SHARE_DB!.prepare(`UPDATE host_drives SET doubt = NULL WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL AND doubt = ?3`).bind(account, place, doubt).run();
  return r.meta?.changes ? json({ ok: true }) : err(409, "it's another copy, or another doubt, by now");
}
/** (asked only where the account has such a row) */
async function awakeOf(env: HostDriveEnv, account: string): Promise<void> {
  if (await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE account_id = ?1 AND deleting IS NOT NULL AND goes IS NOT NULL").bind(account).first()) await awake(env, await lifeOf(env), account);
}
/** the store gives nothing out for less than this (web/cloud/store/handler.ts) */
const MINT_MIN_S = 60;
const GRANT_RE = /^hd_[A-Za-z0-9_-]{43}$/, READ_GRANT_RE = /^hr_[A-Za-z0-9_-]{43}$/;
const KEY_GRANT_RE = /^hk_[A-Za-z0-9_-]{43}$/;
/** What a browser may read of a volume: what a repository's reader needs, nothing else that's there. */
export const READABLE = /^(HEAD|repo\/config|repo\/(keys|index|snapshots)\/[0-9a-f]{64}|repo\/data\/([0-9a-f]{2})\/\3[0-9a-f]{62})$/;

const SAFE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" } as const;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", ...SAFE } });
const err = (status: number, error: string) => json({ error }, status);
const seconds = () => Math.floor(Date.now() / 1000);
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** The store can be asked: enough to remove what's to be removed, also while nobody may use this. */
const reaches = (env: HostDriveEnv) => !!(env.SHARE_DB && env.DRIVE_STORE && env.DRIVE_STORE_URL && env.DRIVE_STORE_ADMIN);
const bound = (env: HostDriveEnv) => reaches(env) && !!(env.DRIVE_SELF || env.DRIVE_ACCOUNTS) && typeof env.DRIVE_LIMIT?.limit === "function" && typeof env.DRIVE_HOST_LIMIT?.limit === "function";
export function driveAllowed(env: HostDriveEnv, account: string): boolean {
  if (env.DRIVE_SELF) return env.DRIVE_SELF.allows(account);
  const list = (env.DRIVE_ACCOUNTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.includes(account);
}
/** Whether it is there by its id. */
const named = (env: HostDriveEnv, account: string) => (env.DRIVE_ACCOUNTS ?? "").split(",").some((s) => s.trim() === account);
/** The room of an account that may read its copies here and save nothing: one that isn't in the list, or that has no plan where that
 *  takes one. null: it may save. Throws where the database can't say: that is neither. */
async function onlyReads(env: HostDriveEnv, account: string): Promise<{ max: number; reading_only: true } | null> {
  if (env.DRIVE_SELF || named(env, account)) return null;
  if (driveAllowed(env, account) && (env.MY_FILES_PLANS !== "1" || (await paidNow(env.SHARE_DB!, account, seconds(), { domains: siteDomains(env.SITE_LICENCE_DOMAINS).domains, storage_bytes: 0 })).paid)) return null;
  return { max: FREE_STORAGE_BYTES, reading_only: true };
}
const NO_SAVE = "nothing new is saved here for this account now; what is saved can still be opened, restored and deleted";
/** Why an account may not save now, as an answer (`status` for one that only reads), or null. */
async function refusedSave(env: HostDriveEnv, account: string, status: number): Promise<Response | null> {
  let room;
  try { room = await onlyReads(env, account); } catch { return err(503, "it can't be checked right now whether this account may save; try again soon"); }
  return room && json({ error: NO_SAVE, room }, status);
}
/** Whether it may come here at all: to save, or for what it has (`copy`: that is known). A self-hosted site's rule is about who is blocked. */
const maySee = async (env: HostDriveEnv, account: string, copy = false): Promise<boolean> =>
  driveAllowed(env, account) || (!env.DRIVE_SELF && (copy || !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE account_id = ?1 AND deleting IS NULL").bind(account).first())));
const limitOf = (env: HostDriveEnv) => { const n = Number(env.DRIVE_BYTES); return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_BYTES; };

// ---------- the store, as its admin ----------
type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; endpoint: string; bucket: string; region: string; expires: number };
class StoreDown extends Error {}

/** One of the store's admin calls (web/cloud/store/handler.ts): its answer, or StoreDown. `says`: a 409 is an answer too. */
async function admin(env: HostDriveEnv, path: string, body: unknown, message: (time: string, text: string, sha: string) => string, says = false): Promise<Record<string, unknown>> {
  const text = JSON.stringify(body), time = String(seconds());
  const [id, key] = env.DRIVE_STORE_ADMIN!.includes(":") ? env.DRIVE_STORE_ADMIN!.split(":", 2) : [null, env.DRIVE_STORE_ADMIN!];
  const sig = b64uEncode(await hmac(b64uDecode(key), message(time, text, await sha256hex(text))));
  let r: Response;
  try {
    r = await env.DRIVE_STORE!.fetch(new Request(env.DRIVE_STORE_URL!.replace(/\/+$/, "") + path, { method: "POST", body: text, headers: { "content-type": "application/json", "content-length": String(new TextEncoder().encode(text).length), "x-sb-time": time, authorization: `SBAdmin ${id ? id + ":" : ""}${sig}` } }));
    if (!r.ok && !(says && r.status === 409)) { await r.body?.cancel(); throw new StoreDown(`${path}: ${r.status}`); }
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
    if (route === "POST token") return await token(req, env, ctx);
    if (route === "POST held") return await holding(req, env, ctx);
    const s = await sessionResult(req, env, ctx);
    if (s.kind === "unavailable") return err(503, "sign-in can't be checked right now; try again soon");
    if (s.kind !== "ok") return err(401, "not signed in");
    if (!(await maySee(env, s.id))) return err(403, "not enabled for this account");
    if (route === "GET device" || route === "POST device") return await deviceToken(req, env, url, s);
    const no = route === "POST hosts/off" || route === "POST hosts/keep" ? null : await notDevice(req, env, s);
    if (no && route !== "GET hosts") return no;
    if (req.method === "GET") {
      if (route === "GET hosts") return await list(env, s.id, !no);
      const at = await volumeOf(env, s.id, (url.searchParams.get("host") ?? "") + (url.searchParams.get("folder") ?? "") + (url.searchParams.has("aside") ? `@${url.searchParams.get("aside")}` : ""));
      if (!at) return err(404, "no copy of that computer");
      if (route === "GET keys") return await keys(env, at);
      if (route === "GET object") return await object(req, env, at, url.searchParams.get("key") ?? "");
      return err(404, "not found");
    }
    if (req.method !== "POST") return err(405, "method not allowed");
    if (req.headers.get("origin") !== url.origin) return err(403, "cross-site request");
    let b: { host?: unknown; folder?: unknown; aside?: unknown; beside?: unknown; doubt?: unknown; grant?: unknown; at?: unknown; signer?: unknown; sig?: unknown };
    try { b = await req.json(); } catch { return err(400, "invalid_request"); }
    if (typeof b?.host !== "string" || !ID_RE.test(b.host)) return err(400, "host: a host's id");
    if (b.folder !== undefined && (typeof b.folder !== "string" || !FOLDER_RE.test(b.folder))) return err(400, "folder: 32 hex digits");
    if (b.aside !== undefined && !(Number.isSafeInteger(b.aside) && (b.aside as number) > 0 && (b.aside as number) < 1e12)) return err(400, "aside: as the list gave it");
    const place = b.host + (b.folder ?? "") + (b.aside === undefined ? "" : `@${b.aside}`);
    if (b.grant !== undefined && (typeof b.grant !== "string" || !(GRANT_RE.test(b.grant) || KEY_GRANT_RE.test(b.grant)))) return err(400, "grant: as it was given");
    if (route === "POST hosts" || route === "POST hosts/restore") {
      // (before anything is written)
      const none = route === "POST hosts" ? await refusedSave(env, s.id, 403) : null;
      if (none) return none;
      const r = await (route === "POST hosts" ? grant : restoring)(env, s.id, s.session, (await deviceOf(req, env, s)) ?? NO_DEVICE, place, b.beside === true), gone = r.ok ? await notDevice(req, env, s) : null;
      // (removed from the chain meanwhile: what ended the grants then may have come before this one)
      if (gone) await endGrants(env, s.id, true);
      return gone ?? r;
    }
    if (route === "POST hosts/off" || route === "POST hosts/delete") {
      const del = route.endsWith("delete"), only = b.grant === undefined ? null : await grantHash(b.grant as string);
      return (del ? await press(env, s, place, b, only) : null) ?? (await end(env, s.id, place, del, only));
    }
    if (route === "POST hosts/keep") return await keep(env, s.id, place);
    if (route === "POST hosts/whole") return await whole(env, s.id, place, b.doubt);
    return err(404, "not found");
  } catch (e) {
    if (e instanceof StoreDown) return err(502, "the store can't be reached right now; try again soon");
    throw e;
  }
}

/** The account's object, which has its key chain; null where the site has none. */
const accountOf = async (env: HostDriveEnv, account: string) =>
  env.SYNC_ACCOUNT ? (env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(account)))) as DeviceAccount) : null;
type Who = { id: string; session: string };
const refuse = (status: number, code: string, error: string) => json({ error, code }, status);
/** Why the request isn't one of the account's devices', or null when it is, or when the account has no key chain. */
async function notDevice(req: Request, env: HostDriveEnv, s: Who): Promise<Response | null> {
  const device = await deviceOf(req, env, s), is = await inChain(env, s.id, device);
  if (is === null) return refuse(503, "unavailable", "this browser couldn't be checked; try again");
  if (is === "session" || is === "current") return null;
  return device === null ? refuse(401, "device", "this needs one of the account's devices") : refuse(403, "removed", REMOVED);
}
/** The device that the request's token names, or null. */
async function deviceOf(req: Request, env: HostDriveEnv, s: Who): Promise<string | null> {
  const t = env.SYNC_URL_KEY ? await tokenOf(env.SYNC_URL_KEY, s.session, req.headers.get("authorization")) : false;
  return t ? t.device : null;
}
/** What the account's key chain says of a device now: "session" when the account, or the site, has none; null: it can't be asked. */
async function inChain(env: HostDriveEnv, account: string, device: string | null): Promise<"session" | "current" | "none" | null> {
  const a = await accountOf(env, account);
  return a ? await a.cloudDevice({ device }).catch(() => null) : "session";
}
/** Whether what a device was given stands, as a row names it (NO_DEVICE, or none: one from an account without a chain). */
async function stays(env: HostDriveEnv, account: string, device: string | null): Promise<boolean | null> {
  if (!device || device === NO_DEVICE) return true;
  const is = await inChain(env, account, device);
  return is === null ? null : is !== "none";
}
const REMOVED = "This browser isn't one of your account's devices. Approve it from another one first.";
async function deviceToken(req: Request, env: HostDriveEnv, url: URL, s: Who): Promise<Response> {
  const account = await accountOf(env, s.id), key = env.SYNC_URL_KEY;
  if (!account || !key) return err(404, "not found");
  let g;
  if (req.method === "GET") g = await ask(key, s.session, account);
  else {
    if (req.headers.get("origin") !== url.origin) return err(403, "cross-site request");
    let b: unknown;
    try { const text = await req.text(); b = text.length <= 4096 ? JSON.parse(text) : null; } catch { b = null; }
    if (!b || typeof b !== "object") return err(400, "invalid_request");
    g = await prove(key, s, account, b as Record<string, unknown>);
  }
  return "ok" in g ? json(g.ok) : refuse(g.status, g.code, g.code === "device" ? REMOVED : g.message);
}

/** What the account's object says of a press: signed by one of its devices ("ok"), or by none ("no"), or by one that was added
 *  in the last seven days (from when it may, in ms, and whether an older browser may now); "session": the account has no key chain. */
type Press = { at: number; signer: string; sig: string };
type By = "ok" | "no" | "session" | { until: number; other: boolean };
async function pressedBy(env: HostDriveEnv, account: string, volume: string, p: Press | null): Promise<By> {
  if (!env.SYNC_ACCOUNT) return "session";
  const owner = await accountHash(account), store = env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + owner)) as { folderPress(a: { owner: string; volume: string; press: Press | null }): Promise<By> };
  try { return await store.folderPress({ owner, volume, press: p }); } catch { throw new StoreDown("account"); }
}
/** "Delete the copy": saving ends now, and the day it goes is written down. Null: for end() below, as nothing of a person's is
 *  there: a place that no host has used, by the grant it was made with, or a copy whose days are over. */
async function press(env: HostDriveEnv, s: Who & { reauthMs: number | null }, host: string, b: { at?: unknown; signer?: unknown; sig?: unknown }, only: string | null): Promise<Response | null> {
  const db = env.SHARE_DB!, life = await lifeOf(env), now = seconds();
  await awakeOf(env, s.id);
  const row = () => db.prepare(`SELECT volume, asked, goes, put_back, last_used FROM host_drives WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL`).bind(s.id, host).first<{ volume: string; asked: number | null; goes: number | null; put_back: string | null; last_used: number | null }>();
  let d = await row();
  if (!d || (only && d.last_used === null)) return null;
  if (d.goes === null || d.put_back !== life) {
    if (!freshCovers(s.reauthMs)) return freshRefusal();
    const given = typeof b.at === "number" && Number.isSafeInteger(b.at) && Math.abs(b.at - now) <= PRESS_S && typeof b.signer === "string" && typeof b.sig === "string" ? { at: b.at, signer: b.signer, sig: b.sig } : null;
    const by = await pressedBy(env, s.id, d.volume, given);
    if (by === "no") return refuse(403, "signature", "This needs the signature of one of your account's devices.");
    if (typeof by === "object") return json({ error: "This browser was added less than 7 days ago: it can't delete a saved copy yet.", code: "new", until: Math.ceil(by.until / 1000), other: by.other }, 403);
    const last = `COALESCE(${NEXT("?3")}, ${HAS}, ${ENDED})`;
    // (saving ends in the same step; what was given to read it goes on)
    await db.prepare(`UPDATE host_drives SET grant_hash = NULL, ended_hash = ${over(last)}, fence_owed = ?5, asked = ?3, goes = ?4, press = ?6, put_back = ?7, kept = NULL
      WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND (goes IS NULL OR put_back IS NOT ?7) AND (?8 IS NULL OR ${last} = ?8)`).bind(d.volume, s.id, now, now + DAYS_S, mark(), by === "ok" ? JSON.stringify(given) : null, life, only).run();
    d = await row();
    if (!d) return null;
    if (d.goes === null) return err(409, "it was turned on again since");
  }
  await settle(env, d.volume);
  return json({ done: false, asked: d.asked, goes: d.goes });
}
/** "Keep it", before its days are over. (The one statement here and the one in begins decide: only one of them finds the row.) */
async function keep(env: HostDriveEnv, account: string, host: string): Promise<Response> {
  await awakeOf(env, account);
  await env.SHARE_DB!.prepare(`UPDATE host_drives SET kept = CASE WHEN goes IS NULL THEN kept ELSE ?3 END, asked = NULL, goes = NULL, press = NULL, put_back = NULL WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL`).bind(account, host, seconds()).run();
  return (await volumeOf(env, account, host)) ? json({ ok: true }) : err(404, "no copy of that computer");
}
/** The days of a press are over: from here on the copy is being removed, and nothing takes that back. Its press is held against
 *  the account once more: one by a device that was removed since counts for nothing, and the copy stays; one by a device that is new
 *  waits until it isn't. */
async function begins(env: HostDriveEnv, volume: string, life: string): Promise<void> {
  const db = env.SHARE_DB!, d = await db.prepare("SELECT account_id, goes, press FROM host_drives WHERE volume = ?1 AND deleting IS NULL AND goes <= ?2 AND put_back = ?3").bind(volume, seconds(), life).first<{ account_id: string; goes: number; press: string | null }>();
  if (!d) return;
  const by = await pressedBy(env, d.account_id, volume, d.press === null ? null : (JSON.parse(d.press) as Press));
  const at = "volume = ?1 AND deleting IS NULL AND goes = ?2 AND put_back = ?3";
  if (by === "no") await db.prepare(`UPDATE host_drives SET kept = ?4, asked = NULL, goes = NULL, press = NULL, put_back = NULL WHERE ${at}`).bind(volume, d.goes, life, seconds()).run();
  else if (by === "ok" || by === "session") await db.prepare(`UPDATE host_drives SET deleting = ?4, grant_hash = NULL, restore_hash = NULL, restore_until = NULL, fence_owed = ?5 WHERE ${at}`).bind(volume, d.goes, life, seconds(), mark()).run();
}

/** Turn a host off, or delete its copy; `only`: the hash of the grant this is meant for. */
async function end(env: HostDriveEnv, account: string, host: string, del: boolean, only: string | null): Promise<Response> {
  const db = env.SHARE_DB!;
  if (only && !del) {
    // (a new one the host never used, with another before it: that's as it was)
    const back = await db.prepare(`UPDATE host_drives SET grant_hash = ${HAS} WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL AND ${NEXT("?4")} = ?3 AND ${HAS} IS NOT NULL`).bind(account, host, only, seconds()).run();
    if (back.meta?.changes) return json({ ok: true, kept: true });
  }
  /** the one given last, if it hasn't lapsed */
  const last = `COALESCE(${NEXT("?6")}, ${HAS}, ${ENDED})`, life = del ? await lifeOf(env) : null;
  // (the grant first: from here on nothing new is minted for it (token, below), and then everything minted ends)
  const set = await db.prepare(`UPDATE host_drives SET grant_hash = NULL, ended_hash = ${over(last)}, restore_hash = NULL, restore_until = NULL, fence_owed = ?5, deleting = ?3, put_back = COALESCE(?7, put_back)
    WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL AND (?3 IS NULL OR (?4 IS NOT NULL AND last_used IS NULL)) AND (?4 IS NULL OR ${last} = ?4) RETURNING volume`).bind(account, host, del ? seconds() : null, only, mark(), seconds(), life).all<{ volume: string }>();
  let volumes = set.results.map((r) => r.volume);
  // (asked again: the copy is being removed since the first time)
  if (!volumes.length) volumes = (await db.prepare(`SELECT volume FROM host_drives WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NOT NULL AND (?3 IS NULL OR ${ENDED} = ?3) AND ((?4 = 1 AND (goes IS NULL OR put_back = ?5)) OR (?4 = 0 AND fence_owed IS NOT NULL))`).bind(account, host, only, del ? 1 : 0, life).all<{ volume: string }>()).results.map((r) => r.volume);
  if (!volumes.length) return (await volumeOf(env, account, host)) ? err(409, "it was turned on again since") : err(404, "no copy of that computer");
  const till = Date.now() + 15_000;
  let done = true;
  for (const v of volumes) {
    await settle(env, v);
    if (life === null) continue;
    if (backNow(env)) { done = false; continue; }
    // (asked for now, whatever life it had begun in)
    await db.prepare("UPDATE host_drives SET put_back = ?2 WHERE volume = ?1 AND deleting IS NOT NULL").bind(v, life).run();
    await keysGone(env, account, v);
    if (!(await empty(env, v, Math.max(0, till - Date.now()), life))) done = false;
  }
  return json(del ? { done } : { ok: true });
}

/** Whether the site was put back from an earlier time and nobody has said yet that it's compared (../share/put-back.ts). Until then no copy is
 *  deleted: what was pressed, and what had begun, stands still, and goes on by itself afterwards. Asked each time, never kept. */
const backNow = (env: HostDriveEnv) => (holdOf(env)?.held() ?? null) !== null;

const placeOk = (host: string) => ID_RE.test(host.slice(0, 26)) && /^(?:[0-9a-f]{32})?(?:@[1-9][0-9]{0,11})?$/.test(host.slice(26));
async function volumeOf(env: HostDriveEnv, account: string, host: string | null): Promise<string | null> {
  if (!host || !placeOk(host)) return null;
  return (await env.SHARE_DB!.prepare(`SELECT volume FROM host_drives WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL`).bind(account, host).first<{ volume: string }>())?.volume ?? null;
}

/** Whether a volume is a copy of one of the account's hosts, and isn't being deleted. */
export async function ownsHostCopy(env: HostDriveEnv, account: string, volume: string): Promise<boolean> {
  if (!bound(env)) return false;
  return !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL").bind(volume, account).first());
}
/** What opens a copy, sealed under the account's key chain, as it lies there now: the chain's epoch, and the SHA-256 of the row for it
 *  (`sum` null: there's none). A computer whose person's browser opened that row knows by it that nothing has changed. */
type SealedNow = { epoch: number; sum: string | null } | null;
async function sealedOf(env: HostDriveEnv, account: string, volume: string): Promise<SealedNow> {
  if (!env.SYNC_ACCOUNT || !account) return null;
  try { return await (env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(account)))) as { volumeKeySum(a: { vid: string }): Promise<SealedNow> }).volumeKeySum({ vid: volume }); } catch { throw new StoreDown("keys"); }
}
/** The volumes that have such a row now: none in an account without a key chain; null: it can't be asked, or there are no key chains on this
 *  site, and so no recovery codes to say anything of. */
async function sealedNow(env: HostDriveEnv, account: string): Promise<Set<string> | null> {
  if (!chainsOn(env as MyFilesEnv)) return null;
  const a = await accountOf(env, account);
  return a ? await (a as unknown as { volumesNow(): Promise<string[]> }).volumesNow().then((l) => new Set(l), () => null) : new Set();
}
/** A copy is being deleted: what opens it, sealed under the account's key chain, goes, and none is taken for it any more
 *  (web/cloud/sync/account.ts volumeGone). Asked again until it's done: the copy's row stays till then. */
async function keysGone(env: HostDriveEnv, account: string, volume: string): Promise<void> {
  if (!env.SYNC_ACCOUNT || !account) return;
  // (an account without a key chain has nothing there, and gets nothing made)
  try { await (env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName("acct:" + (await accountHash(account)))) as { volumeGone(a: { vid: string }): Promise<void> }).volumeGone({ vid: volume }); } catch { throw new StoreDown("keys"); }
}

/** (`all`: for one of the account's devices; else only which hosts there are, whether each is on and signs, and what "Keep it" needs) */
async function list(env: HostDriveEnv, account: string, all: boolean): Promise<Response> {
  // (an account that has none isn't kept waiting for what only a copy needs)
  const any = await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE account_id = ?1").bind(account).first(), now = any ? await lifeSince(env) : { life: "1", at: 0 };
  await awakeOf(env, account);
  if (any) await looks(env, now, account);
  const rows = await env.SHARE_DB!.prepare(`SELECT host, folder, aside, kept, held_state, held_since, held_copied, volume, created, last_used, asked, goes, put_back, doubt, (${UNSEEN}) AS unseen, ${HAS} IS NOT NULL AS on_, ${SIGNED} <> '' AS signs, (grant_hash IS NULL AND ended_hash GLOB '*;r') AS removed FROM host_drives WHERE account_id = ?3 AND deleting IS NULL ORDER BY created`).bind(now.life, now.at, account).all<{ doubt: number | null; unseen: number; host: string; folder: string; aside: number | null; kept: number | null; held_state: string | null; held_since: number | null; held_copied: number | null; volume: string; created: number; last_used: number | null; asked: number | null; goes: number | null; put_back: string | null; on_: number; signs: number | null; removed: number | null }>();
  const sealed = rows.results.length ? await sealedNow(env, account) : null;
  // (`stands`: its day comes only after another press)
  const life = now.life;
  const days = (r: { asked: number | null; goes: number | null; put_back: string | null }) => (r.goes === null ? {} : { asked: r.asked, goes: r.goes, ...(r.put_back === life ? {} : { stands: true }) });
  /** (`whole`: false where files may be missing, or where that can't be seen now) */
  const lost = (r: { doubt: number | null; unseen: number }) => (r.doubt === null && !r.unseen ? {} : { whole: false, ...(r.doubt === null ? {} : { doubt: r.doubt }) });
  // (`opens`: a key of the account's as its key chain is now opens it, and so its recovery code does; not said where that can't be asked)
  const said = rows.results.map(({ on_, signs, removed, host, folder, aside, kept, volume, created, last_used, held_state, held_since, held_copied, ...r }) => ({ host, ...(folder ? { folder } : {}), ...(aside ? { aside } : {}), ...(kept && kept > seconds() - KEPT_S ? { kept } : {}), ...(all ? { volume, created, last_used } : {}), ...days(r), ...lost(r), ...(all && held_state ? { held: { state: held_state, since: held_since, copied: held_copied } } : {}), ...(sealed ? { opens: sealed.has(volume) } : {}), on: !!on_, signs: !!signs, ...(removed ? { ended: "removed" } : {}) }));
  const own = said.filter((r) => !r.aside), aside = said.filter((r) => r.aside), folders = own.filter((r) => r.folder);
  // (not known: nothing is said of it)
  const room = all ? await onlyReads(env, account).catch(() => null) : null;
  // (`days`: so many pass between the press and the deleting; a site that doesn't say it deletes at once)
  return json({ hosts: own.filter((r) => !r.folder), ...(folders.length ? { folders } : {}), ...(aside.length ? { aside } : {}), limit: limitOf(env), days: DAYS_S / 86400, ...(room ? { room } : {}) });
}

/** the session the request came with, still good, and its account neither disabled nor being deleted (?2 the account, ?3 the session) */
const LIVE = "EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?3 AND s.account_id = ?2 AND a.deleting IS NULL AND a.disabled IS NULL)";
async function grant(env: HostDriveEnv, account: string, session: string, device: string, host: string, beside = false): Promise<Response> {
  if (host.includes("@")) return refuse(409, "aside", "This is an older copy, and nothing is saved to it any more.");
  const other = host.length > 26 ? 1 : 0, [most, copies] = other ? [MAX_FOLDERS, MAX_FOLDER_COPIES] : [MAX_HOSTS, MAX_COPIES];
  const db = env.SHARE_DB!, value = "hd_" + b64uEncode(crypto.getRandomValues(new Uint8Array(32))), hash = await sha256hex(value), now = seconds(), limit = limitOf(env);
  /** why there's no room for one more, or null */
  const full = async () => {
    const n = await db.prepare("SELECT COUNT(*) AS n, COUNT(COALESCE(deleting, aside)) AS going FROM host_drives WHERE account_id = ?1 AND (folder <> '') = ?2").bind(account, other).first<{ n: number; going: number }>();
    if (n && n.n - n.going >= most) return err(409, other ? `at most ${most} folders: delete one's copy first` : `at most ${most} computers: delete one's copy first`);
    return n && n.n >= copies ? err(409, "the copies deleted before are still being removed: try again later") : null;
  };
  /** one of the statements below that ask for a live session did nothing: for that reason, or because the copies changed meanwhile */
  const refused = async () => ((await isLive(db, { id: account, session })) ? (await full()) ?? err(409, "it was changed at the same moment: try again") : err(401, "not signed in"));
  const going = async () => (await db.prepare(`SELECT 1 AS x FROM host_drives WHERE account_id = ?1 AND ${PLACE("?2")} AND deleting IS NULL AND goes IS NOT NULL`).bind(account, host).first()) !== null;
  const waits = () => refuse(409, "going", "This computer's saved copy is going to be deleted. Press “Keep it” first.");
  await awakeOf(env, account);
  let volume = await volumeOf(env, account, host), madeNow = false;
  /** the one that goes, which makes room for a new one beside it */
  let old: string | null = null;
  if (volume && (await going())) {
    if (!beside) return waits();
    if ((await heldRow(env, volume))?.held_state) return refuse(409, "held", "This folder was closed, and this copy may be the only one: no other begins beside it.");
    // (one older copy at most, whether it's going or was kept)
    const another = await db.prepare(`SELECT goes FROM host_drives WHERE account_id = ?1 AND host = substr(?2, 1, 26) AND folder = substr(?2, 27) AND aside IS NOT NULL AND deleting IS NULL ORDER BY goes DESC LIMIT 1`).bind(account, host).first<{ goes: number | null }>();
    if (another) return json(another.goes ? { error: "An older copy of this folder is still being deleted: a new one can begin once that's done.", code: "beside", until: another.goes } : { error: "An older copy of this folder was kept. Delete that one first: a new one can begin once it's gone.", code: "beside" }, 409);
    [old, volume] = [volume, null];
  }
  // (one that is only begun: its computer needs a grant to take that back, and gets access to read till then)
  if (volume && (await heldRow(env, volume))?.held_state === "final") return refuse(409, "held", "This folder was closed, and this copy may be the only one: nothing is saved over it.");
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
    // (in one step with that, and by the same conditions: the one that goes is never set apart for a new one that isn't made. A press from
    //  before the database was set back stands still, so there's no day by which it would be gone)
    const apart = old === null ? [] : [db.prepare(`UPDATE host_drives SET aside = ?4 WHERE volume = ?1 AND account_id = ?2 AND aside IS NULL AND deleting IS NULL AND goes > ?4 AND put_back = ?5 AND held IS NULL
      AND NOT EXISTS (SELECT 1 FROM host_drives o WHERE o.account_id = ?2 AND o.host = host_drives.host AND o.folder = host_drives.folder AND o.aside IS NOT NULL AND o.deleting IS NULL)
      AND (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2 AND (folder <> '') = ?7) < ?6 AND ${LIVE}`).bind(old, account, session, now, await lifeOf(env), copies, other)];
    const put = (await db.batch([...apart, db.prepare(`INSERT OR IGNORE INTO host_drives (volume, account_id, host, folder, created) SELECT ?1, ?2, substr(?4, 1, 26), substr(?4, 27), ?5
      WHERE (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2 AND deleting IS NULL AND aside IS NULL AND (folder <> '') = ?8) < ?6 AND (SELECT COUNT(*) FROM host_drives WHERE account_id = ?2 AND (folder <> '') = ?8) < ?7 AND ${LIVE}`).bind(made, account, session, host, now, most, copies, other)])).at(-1) as { meta?: { changes?: number } };
    volume = await volumeOf(env, account, host);
    if (old !== null && volume === old) return waits();
    if (!volume) return refused();
    madeNow = put.meta?.changes === 1 && volume === made;
  }
  // (all that can refuse was asked by now. The one before goes on until the host uses this one: token, below)
  const set = await db.prepare(`UPDATE host_drives SET grant_hash = 'n:' || ?4 || ':' || ?6 || ':' || ?7 || ':' || COALESCE(${HAS}, ''), budget = ?5 WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND goes IS NULL AND ${LIVE}`).bind(volume, account, session, hash, limit, String(seconds() + WAIT_S), device).run();
  if (!set.meta?.changes) return (await going()) ? waits() : refused();
  return json({ volume, grant: value, limit, made: madeNow });
}

/** `grant_hash` is the hash of the host's grant or, while a new one waits for its first use, "n:", the new one's hash, ":",
 *  when that lapses (seconds, ten digits), ":", the device it was given to (26 characters, "-" each without one; the
 *  first version of this had no such part: PLAIN), ":", and the hash before, if any. (Such rows are few: they can be looked
 *  through.) */
const WAITS = "grant_hash >= 'n:' AND grant_hash < 'n;'", WAIT_S = 900;
/** …the one the host has; … */
const PLAIN = "length(grant_hash) IN (78, 142)";
const HAS = `(CASE WHEN grant_hash LIKE 'n:%' THEN NULLIF(substr(grant_hash, CASE WHEN ${PLAIN} THEN 79 ELSE 106 END), '') ELSE grant_hash END)`;
/** …the device the one that waits was given to; … */
const WAITER = `(CASE WHEN grant_hash LIKE 'n:%' AND NOT ${PLAIN} THEN substr(grant_hash, 79, 26) END)`;
/** `ended_hash` is the hash of the last one that was turned off or deleted and, once the host has signed for its access, ";"
 *  and when the challenge it signed last was made (ms). That stays, through "off" and a new grant, for as long as the copy is
 *  there; `grant_hash` is the same as ever. While the host has a grant it doesn't sign for, ";d" and the device that was given
 *  to follow instead; and ";r" where such a one ended because a device was removed. That hash, … */
const ENDED = "NULLIF(substr(ended_hash, 1, instr(ended_hash || ';', ';') - 1), '')";
/** …what follows it once the host has signed, else ""; … */
const SIGNED = "(CASE WHEN ended_hash GLOB '*;[0-9]*' THEN substr(ended_hash, instr(ended_hash, ';')) ELSE '' END)";
/** …what's written there as the grant `hash` ends: that the host has signed stays; … */
const over = (hash: string) => `NULLIF(COALESCE(${hash}, '') || ${SIGNED}, '')`;
/** …the device of a grant that isn't signed for; … */
const GIVEN = "(CASE WHEN ended_hash GLOB '*;d*' THEN substr(ended_hash, instr(ended_hash, ';') + 2) END)";
/** …and the one that waits at the time of parameter `t`. */
const NEXT = (t: string) => `(CASE WHEN grant_hash LIKE 'n:%' AND CAST(substr(grant_hash, 68, 10) AS INTEGER) > ${t} THEN substr(grant_hash, 3, 64) END)`;

/** `restore_hash` is the grant's hash, ":", the session that asked for it, ":", and its device, as above: that session. */
const OF = "substr(restore_hash, 66, 64)";
const NO_DEVICE = "-".repeat(26);
/** A grant to read a host's copy for a while: the person's browser gives it to the host the copy is put back on. */
async function restoring(env: HostDriveEnv, account: string, session: string, device: string, host: string): Promise<Response> {
  const volume = await volumeOf(env, account, host);
  if (!volume) return err(404, "no copy of that computer");
  const value = "hr_" + b64uEncode(crypto.getRandomValues(new Uint8Array(32))), until = seconds() + RESTORE_S;
  const set = await env.SHARE_DB!.prepare(`UPDATE host_drives SET restore_hash = ?4, restore_until = ?5 WHERE volume = ?1 AND account_id = ?2 AND deleting IS NULL AND ${LIVE}`).bind(volume, account, session, `${await sha256hex(value)}:${session}:${device}`, until).run();
  if (set.meta?.changes) return json({ volume, grant: value, until });
  return (await isLive(env.SHARE_DB!, { id: account, session })) ? err(404, "no copy of that computer") : err(401, "not signed in");
}

/** Every session of an account ends (a sign-out everywhere, a disable): so do its grants to read its copies, and what was
 *  given out for them. In one batch with the end of the sessions (share/server.ts), so none is made in between; a host's
 *  own grant stays, but a new one it hasn't used yet goes. Null: nothing of this here. */
export const endReading = (env: HostDriveEnv, account: string) =>
  reaches(env) ? env.SHARE_DB!.prepare(`UPDATE host_drives SET grant_hash = ${HAS}, restore_hash = NULL, restore_until = NULL, fence_owed = CASE WHEN restore_hash IS NULL THEN fence_owed ELSE ?2 END WHERE account_id = ?1 AND (restore_hash IS NOT NULL OR ${WAITS}) RETURNING volume`).bind(account, mark()) : null;
/** The same as one sign-in ends: the grants to read that it asked for (OF), in one batch with the session's end; another
 *  browser's stay. A session that ends in any other way takes them with it too: token() looks for it. */
export const endReadingOf = (env: HostDriveEnv, session: string) =>
  reaches(env) ? env.SHARE_DB!.prepare(`UPDATE host_drives SET restore_hash = NULL, restore_until = NULL, fence_owed = ?2 WHERE account_id = (SELECT account_id FROM sessions WHERE token_hash = ?1) AND ${OF} = ?1 RETURNING volume`).bind(session, mark()) : null;
/** A browser signed in once more in its session's place: what it was given goes on. */
export async function readingGoesOn(env: HostDriveEnv, account: string, from: string, to: string): Promise<void> {
  if (reaches(env)) await env.SHARE_DB!.prepare(`UPDATE host_drives SET restore_hash = substr(restore_hash, 1, 65) || ?3 || substr(restore_hash, 130) WHERE account_id = ?1 AND ${OF} = ?2`).bind(account, from, to).run();
}
/** …and the store told of it, for a few seconds at most: the daily job, or whatever comes next for the volume, does the rest. */
export async function readingEnded(env: HostDriveEnv, rows: { volume: string }[]): Promise<void> {
  await Promise.all(rows.map((r) => within(5000, settle(env, r.volume)).catch(() => {})));
}

/** Both, by themselves, as a device leaves an account's key chain (`left`: it's known that one did): the account's grants to
 *  read its copies, and to save where the host doesn't sign, as whoever was handed one can use it as well as the host.
 *  Those hosts are off then, and the list says why. */
export async function endGrants(env: HostDriveEnv, account: string, left = false): Promise<void> {
  const reading = endReading(env, account);
  if (!reading) return;
  const saving = env.SHARE_DB!.prepare(`UPDATE host_drives SET grant_hash = NULL, ended_hash = COALESCE(${HAS}, '') || ';r', fence_owed = ?2 WHERE account_id = ?1 AND ${HAS} IS NOT NULL AND ${SIGNED} = '' RETURNING volume`).bind(account, mark());
  // (three times; then what names a device is ended as it's used next, or by the daily job)
  for (let i = 0; ; i++) {
    try { return await readingEnded(env, (await env.SHARE_DB!.batch<{ volume: string }>(left ? [saving, reading] : [reading])).flatMap((r) => r.results)); }
    catch (e) { if (i === 2) throw e; await new Promise((r) => setTimeout(r, 200 * (i + 1))); }
  }
}

/** What a `grant_hash` says: the hash the host has, what is written before it, and the hash that waits. */
function grantsIn(g: string): { has: string | null; pre: string; next: string | null } {
  const w = /^n:([0-9a-f]{64}):(\d{10}):(?:[a-z2-7-]{26}:)?/.exec(g), pre = w?.[0] ?? "";
  return { has: g.slice(pre.length) || null, pre, next: w && Number(w[2]) > seconds() ? w[1] : null };
}
/** A host's grant is kept by the hash of its first form, whichever comes. */
const grantHash = (given: string) => sha256hex(given.replace(/^hk_/, "hd_"));
/** What a host signs for its access: bound to the site, the host, the volume, the grant and one challenge. */
export const accessText = (origin: string, host: string, volume: string, sha256OfGrant: string, challenge: string) => `sb-drive/1 access ${origin} ${host} ${volume} ${sha256OfGrant} ${challenge}`;
const CHALLENGE_MS = 2 * 60_000;
const challengeFor = async (env: HostDriveEnv, hash: string, made: number) => `${made}.${await hmacHex(env.SYNC_URL_KEY || env.DRIVE_STORE_ADMIN!, `drive-access-v1\n${hash}\n${made}`)}`;
/** When a challenge for that grant was made, or null: not one, late, or not after `last`. */
async function madeAt(env: HostDriveEnv, hash: string, c: unknown, last: number): Promise<number | null> {
  const m = typeof c === "string" ? /^(\d{1,16})\.([0-9a-f]{64})$/.exec(c) : null, made = Number(m?.[1]);
  if (!m || !(made > last) || Math.abs(Date.now() - made) > CHALLENGE_MS) return null;
  return same((await challengeFor(env, hash, made)).split(".")[1], m[2]) ? made : null;
}

/** What it's told that has to sign: the challenge for it. */
const toSign = async (env: HostDriveEnv, hash: string, last: number | null) => json({ error: "sign for it", code: "sign", challenge: await challengeFor(env, hash, Math.max(Date.now(), (last ?? 0) + 1)) }, 401);
/** The request's body, signed by that host over `text`; when its challenge was made. Else what the host is told. */
async function signedBy(req: Request, env: HostDriveEnv, given: string, hash: string, host: string, last: number | null, text: (origin: string, sum: string, challenge: string, b: Record<string, unknown>) => string | null): Promise<{ made: number; b: Record<string, unknown> } | Response> {
  // (what is signed names the site by the address in its settings, never by the one that was asked)
  const address = env.SITE_ORIGIN || env.AUTH_ORIGIN;
  if (!address) return json({ error: "this site's own address isn't set yet, so no computer can sign for its access", code: "unset" }, 503);
  let b: Record<string, unknown> | null = null;
  try { const t = await req.text(); b = t.length <= 4096 ? JSON.parse(t) : null; } catch {}
  const made = await madeAt(env, hash, b?.challenge, last ?? 0);
  if (made === null) return await toSign(env, hash, last);
  const pub = unb64u(b!.pub, 32), origin = new URL(address).origin, what = text(origin, await sha256hex(given), b!.challenge as string, b!);
  if (what === null) return err(400, "invalid_request");
  if (!pub || idOf(pub) !== host || !verifySig(pub, what, b!.sig)) return json({ error: "that isn't this computer's signature for this site", code: "key", site: origin }, 403);
  return { made, b: b! };
}

/** A host's: its grant for short-lived access, to write its copy or to read the one it's putting back. */
async function token(req: Request, env: HostDriveEnv, ctx: Ctx): Promise<Response> {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const read = READ_GRANT_RE.test(given), signs = KEY_GRANT_RE.test(given);
  if (!read && !signs && !GRANT_RE.test(given)) return err(401, "no such grant");
  const hash = read ? await sha256hex(given) : await grantHash(given), limit = limitOf(env);
  // (one to read is good while the sign-in that asked for it is there)
  const row = () => env.SHARE_DB!.prepare(`SELECT d.volume, d.grant_hash AS g, d.ended_hash AS e, d.account_id, d.host, d.folder, d.held_state, d.budget, ${read ? "d.restore_until" : "NULL"} AS until, ${read ? "substr(d.restore_hash, 131)" : WAITER} AS device, ${GIVEN} AS given, CASE WHEN d.restore_until > unixepoch() THEN substr(d.restore_hash, 131) END AS reader, (a.deleting IS NOT NULL OR a.disabled IS NOT NULL) AS busy FROM host_drives d JOIN accounts a ON a.account_id = d.account_id WHERE ${read ? `d.restore_hash >= ?1 || ':' AND d.restore_hash < ?1 || ';' AND d.restore_until > ?2 AND EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ${OF} AND s.account_id = d.account_id)` : `(d.grant_hash = ?1 OR (${WAITS} AND (${HAS} = ?1 OR ${NEXT("?2")} = ?1)))`} AND d.deleting IS NULL`).bind(hash, seconds() + (read ? MINT_MIN_S : 0)).first<{ g: string | null; e: string | null; device: string | null; given: string | null; reader: string | null; until: number | null; volume: string; account_id: string; host: string; folder: string; held_state: string | null; budget: number | null; busy: number }>();
  /** which of the row's grants this is: the one the host has, a new one that waits, or none */
  const which = (g: string | null) => { if (read) return "has"; const p = grantsIn(g ?? ""); return p.next === hash ? "next" : p.has === hash ? "has" : null; };
  // (its account's shares are being deleted, which the account and this copy outlive, or it is blocked, which may be undone:
  //  nothing is given out, but a host told "no such grant" would stop for good. An account that goes itself takes the grant
  //  with it)
  const busy = (why = "not right now; try again soon") => err(503, why);
  const d = await row(), is = d && which(d.g);
  if (is && d.busy) return busy();
  if (!is || !(await maySee(env, d.account_id, true))) return err(401, "no such grant");
  if (!(await env.DRIVE_HOST_LIMIT!.limit({ key: `drive-host:${hash}` })).success) {
    const wait = err(429, "too many requests; try again in a minute");
    wait.headers.set("retry-after", "60");
    return wait;
  }
  // (what is held is only read, below)
  const none = read || d.held_state ? null : await refusedSave(env, d.account_id, 503);
  if (none) return none;
  // (one to read, or a new one: good while the device that asked for it is in the account's key chain. They end as it
  //  leaves; the row has the device so that an end that failed then is made up for here, or by the daily job)
  if (read || is === "next") {
    const there = await stays(env, d.account_id, d.device);
    if (there === null) return busy();
    if (!there) { await endGrants(env, d.account_id, true); return err(401, "no such grant"); }
  } else {
    const there = await stays(env, d.account_id, d.given);
    if (there === null) return busy();
    if (!there || (await stays(env, d.account_id, d.reader)) === false) await endGrants(env, d.account_id, true);
    if (!there) return err(401, "no such grant");
  }
  const p = grantsIn(d.g ?? ""), [ended, at] = (d.e ?? "").split(";"), last = /^\d+$/.test(at ?? "") ? Number(at) : null;
  // (whoever has only the grant of a host that signs isn't that host, or its program is an older one)
  const program = () => json({ error: "a computer signs for its access here: update the Sagebrush program there", code: "program" }, 403);
  if (!read && !signs && (last !== null || env.DRIVE_OLD_HOSTS !== "1" || env.CLOUD_TRIM === "1")) return program();
  let made: number | null = null;
  const again = () => toSign(env, hash, last);
  if (signs) {
    const by = await signedBy(req, env, given, hash, d.host, last, (origin, sum, challenge) => accessText(origin, d.host, d.volume, sum, challenge));
    if (by instanceof Response) return by;
    made = by.made;
  }
  // (what an earlier end of this volume's access still owes, before anything new is given out)
  await settle(env, d.volume);
  if (!read && (is === "next" || d.budget !== limit)) {
    await budget(env, d.volume, limit);
    await env.SHARE_DB!.prepare("UPDATE host_drives SET budget = ?2 WHERE volume = ?1").bind(d.volume, limit).run();
  }
  // (a new one, used for the first time, and the store answers: it takes its place, and what was given out under the one
  //  before ends; so does what was given out before the host first signed. A challenge is used up in this step: the row has to
  //  be as it was read. A new one that lapsed is tidied away as the one before is used)
  const hashes = (is === "has" && p.next ? p.pre : "") + hash, signed = made !== null ? `${ended};${made}` : is === "next" ? `${ended}${!d.device || d.device === NO_DEVICE ? "" : `;d${d.device}`}` || null : d.e;
  if (!read && (hashes !== d.g || signed !== d.e)) {
    const ends = is === "next" ? p.has !== null : signs && last === null;
    const set = await env.SHARE_DB!.prepare("UPDATE host_drives SET grant_hash = ?3, ended_hash = ?4, fence_owed = COALESCE(?5, fence_owed) WHERE volume = ?1 AND grant_hash = ?2 AND ended_hash IS ?6 AND deleting IS NULL").bind(d.volume, d.g, hashes, signed, ends ? mark() : null, d.e).run();
    if (!set.meta?.changes && signs) return await again();
    if (!set.meta?.changes && is === "next") return busy();
    if (ends) await settle(env, d.volume);
  }
  // (to read: for no longer than the grant itself has left)
  // (a copy that is held is nobody's to write: ../store/held.ts)
  const c = await mint(env, d.volume, read || d.held_state ? "ro" : "rw", { host: d.host, role: read ? "restore" : "host", ...(d.until === null ? {} : { ttlSec: Math.min(TOKEN_S, d.until - seconds()) }) });
  // (ended while this was minted: it may have been minted after the volume's access was ended, so it isn't given)
  const now = await row();
  if (now?.busy) return busy();
  if (now?.volume !== d.volume || which(now.g) !== "has") return err(401, "no such grant");
  if (!read && !signs && /;\d/.test(now.e ?? "")) return program();
  if (!read) await env.SHARE_DB!.prepare("UPDATE host_drives SET last_used = ?2 WHERE volume = ?1").bind(d.volume, seconds()).run();
  // (one of a computer's folders is about to be saved, to be put away: the second copy looks for it soon)
  if (!read && !d.held_state && d.folder) ctx.waitUntil(saySoon(env, d.volume));
  const { accessKeyId, secretAccessKey, sessionToken, endpoint, bucket, region, expires } = c;
  return json({ accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}), endpoint, bucket, region, expires, ...(!read && d.held_state ? { held: d.held_state } : {}) });
}

// ---------- a copy that is held ----------
/** What the store's /v1/held answers of a volume (../store/held.ts, Held), as far as it's needed here. */
type Mark = { volume: string; host: string; folder: string; account: string; created: number; signs: boolean; hold: string; state: "begun" | "final" | "ended"; n: number; since: number; sum: string };
const storeHeld = (env: HostDriveEnv, b: Record<string, unknown>) => admin(env, "/v1/held", b, byHash("sb-admin-held"), true) as Promise<{ held?: Mark | null; error?: string; volumes?: string[]; cursor?: string }>;
/** What a host signs: which step, for which hold (32 hex digits of its own making), and of which HEAD (its ETag; "final": the sum of the reading that
 *  it compared, a space, and the epoch and sum of the sealed key that its person's browser opened, "epoch:sum"; else "-"). */
export const heldText = (step: string, origin: string, host: string, volume: string, sha256OfGrant: string, challenge: string, hold: string, head: string) => `sb-drive/1 held-${step} ${origin} ${host} ${volume} ${sha256OfGrant} ${challenge} ${hold} ${head}`;
/** The sealed key that a host names, as it signs it: "<epoch>:<sum>". */
const sealedIn = (x: unknown): string | null => { const { epoch, sum } = (x ?? {}) as { epoch?: unknown; sum?: unknown }; return Number.isSafeInteger(epoch) && (epoch as number) >= 0 && typeof sum === "string" && HEX64.test(sum) ? `${epoch}:${sum}` : null; };
const HEX64 = /^[0-9a-f]{64}$/, HOLD_RE = /^[0-9a-f]{32}$/, HEAD_RE = /^[0-9A-Za-z-]{1,128}$/;
type HeldRow = { held: string; held_state: string | null; held_n: number | null; held_since: number | null; held_copied: number | null; held_read: string | null; held_told: number | null; goes: number | null };
/** The site's note that a volume is held, or null. */
const heldRow = (env: HostDriveEnv, volume: string) => env.SHARE_DB!.prepare("SELECT held, held_state, held_n, held_since, held_copied, held_read, held_told, goes FROM host_drives WHERE volume = ?1 AND held IS NOT NULL").bind(volume).first<HeldRow>();
/** The Worker that writes the second copy's records hears that a folder is held; when it has written that down is noted, else its computer's next look says it
 *  again. Nothing waits for it, and nothing fails by it: without the second copy's word the folder stays on its disk. */
async function tellHeld(env: HostDriveEnv, volume: string, hold: string): Promise<void> {
  if (!env.RECORDS) return;
  let t: ReturnType<typeof setTimeout> | undefined;
  const yes = await Promise.race([sayHeld(env, volume), new Promise<boolean>((r) => { t = setTimeout(() => r(false), TELL_MS); })]);
  clearTimeout(t);
  if (yes) await env.SHARE_DB!.prepare("UPDATE host_drives SET held_told = ?3 WHERE volume = ?1 AND held = ?2").bind(volume, hold, seconds()).run().catch(() => console.log(JSON.stringify({ code: "held_told" })));
}
/** What the store has of it, into the row, if the row's note is older. The second copy's word stays with the version it's about.
 *  `ends`: this request ended the hold. Else an end is written down only where it was the very next change after one that was
 *  "begun": a final one that ended since means that its person let the copy go, and a row that doesn't know that is of an earlier time. */
const noted = (env: HostDriveEnv, m: Mark, ends = false) => env.SHARE_DB!.prepare(`UPDATE host_drives SET held = ?2, held_state = ?3, held_n = ?4, held_since = ?5, held_head = ?6, held_copied = CASE WHEN held = ?2 AND held_head = ?6 THEN held_copied END, held_read = CASE WHEN held = ?2 AND held_head = ?6 THEN held_read END, held_told = CASE WHEN held = ?2 AND held_head = ?6 THEN held_told END
  WHERE volume = ?1 AND (held_n IS NULL OR held_n < ?4) AND (?2 IS NOT NULL OR ?7 OR (held_state = 'begun' AND held_n = ?4 - 1))`).bind(m.volume, ...(m.state === "ended" ? [null, null] : [m.hold, m.state]), m.n, Math.floor(m.since / 1000), m.sum, ends ? 1 : 0).run();

/** A host holds its copy, before the folder leaves its disk: "hold", "final", "take" (one that isn't final), "look". Each may be sent
 *  again. The row says it first, so that no access to write is given out, then the store does it, then the row has what
 *  the store says; one that is cut off in between is finished by the next request, or by the daily job (heldAgain). */
async function holding(req: Request, env: HostDriveEnv, ctx: Ctx): Promise<Response> {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, ""), db = env.SHARE_DB!;
  if (!KEY_GRANT_RE.test(given)) return err(401, "no such grant");
  const hash = await grantHash(given);
  const d = await db.prepare(`SELECT d.volume, d.grant_hash AS g, d.ended_hash AS e, d.account_id, d.host, d.folder, d.created, d.goes, (a.deleting IS NOT NULL OR a.disabled IS NOT NULL) AS busy FROM host_drives d JOIN accounts a ON a.account_id = d.account_id
    WHERE (d.grant_hash = ?1 OR (${WAITS} AND ${HAS} = ?1)) AND d.deleting IS NULL`).bind(hash).first<{ volume: string; g: string; e: string | null; account_id: string; host: string; folder: string; created: number; goes: number | null; busy: number }>();
  if (d?.busy) return err(503, "not right now; try again soon");
  if (!d || !(await maySee(env, d.account_id, true))) return err(401, "no such grant");
  if (!(await env.DRIVE_HOST_LIMIT!.limit({ key: `drive-host:${hash}` })).success) { const wait = err(429, "too many requests; try again in a minute"); wait.headers.set("retry-after", "60"); return wait; }
  const [ended, at] = (d.e ?? "").split(";"), last = /^\d+$/.test(at ?? "") ? Number(at) : null;
  // (its first signature is for access: that ends what was given out before it signed)
  if (last === null) return refuse(403, "program", "a computer signs for its access first");
  const by = await signedBy(req, env, given, hash, d.host, last, (origin, sum, challenge, b) => (["hold", "final", "take", "look"].includes(b.do as string) && typeof b.hold === "string" && HOLD_RE.test(b.hold) && (b.do === "hold" ? typeof b.head === "string" && HEAD_RE.test(b.head) : b.head === undefined) && (b.do === "final" ? (b.read === undefined || (typeof b.read === "string" && HEX64.test(b.read))) && !!sealedIn(b.sealed) : b.read === undefined && b.sealed === undefined)
    ? heldText(b.do as string, origin, d.host, d.volume, sum, challenge, b.hold, (b.head as string | undefined) ?? (b.do === "final" ? `${(b.read as string | undefined) ?? "-"} ${sealedIn(b.sealed)}` : "-")) : null));
  if (by instanceof Response) return by;
  const used = await db.prepare("UPDATE host_drives SET ended_hash = ?4 WHERE volume = ?1 AND grant_hash = ?2 AND ended_hash = ?3 AND deleting IS NULL").bind(d.volume, d.g, d.e, `${ended};${by.made}`).run();
  if (!used.meta?.changes) return await toSign(env, hash, last);
  const step = by.b.do as "hold" | "final" | "take" | "look", hold = by.b.hold as string, volume = d.volume;
  // (also one sent again: its folder is still where it was)
  const none = step === "hold" || step === "final" ? await refusedSave(env, d.account_id, 503) : null;
  if (none) return none;
  await settle(env, volume);
  const no = (code: string, error: string, held?: Mark | null) => json({ error, code, ...(held ? { held: { hold: held.hold, state: held.state } } : {}) }, 409);
  const going = () => no("going", "this copy is to be deleted: its folder stays where it is");
  /** the row as it is now, for the answer */
  const said = async (more = {}) => { const n = await heldRow(env, volume); return json({ ...more, held: n && { hold: n.held, state: n.held_state, since: n.held_since, copied: n.held_copied, ...(n.held_read === null ? {} : { read: JSON.parse(n.held_read) }) } }); };
  /** the store's refusal, in this site's words */
  const why = async (a: { held?: Mark | null; error?: string }) => {
    if (a.held) await noted(env, a.held);
    switch (a.error) {
      case "Held": return no("held", "this copy is held by another hold", a.held);
      case "Ended": return no("ended", "that hold has ended: a new one has a new id");
      case "Head": return no("head", "the copy's HEAD isn't the one that was named: something was saved since");
      case "Unsettled": return no("unsettled", "what was on its way isn't settled yet; try again in a moment");
      case "State": return no("final", "the hold is final: only the person ends it", a.held);
      default: throw new StoreDown(`held: ${a.error}`);
    }
  };
  if (step === "look") {
    const a = await storeHeld(env, { volume, do: "look" });
    if (a.error) return await why(a);
    if (a.held) await noted(env, a.held);
    const n = await heldRow(env, volume);
    if (n?.held_state === "begun" && n.held_copied === null && (n.held_told ?? 0) < seconds() - TOLD_S) ctx.waitUntil(tellHeld(env, volume, n.held));
    return await said({ sealed: await sealedOf(env, d.account_id, volume) });
  }
  /** why the copy may not be the only one now: no key of the account's opens it, or another than the one that was opened (`one`) */
  const locked = async (one?: string) => {
    const now = await sealedOf(env, d.account_id, volume);
    if (!now || now.sum === null) return no("unsealed", "the recovery code doesn't open this copy now: one of the account's browsers has to seal its key first");
    return one !== undefined && one !== `${now.epoch}:${now.sum}` ? no("sealed", "the copy's key was sealed anew since: look, and have it opened again") : null;
  };
  if (step === "hold") {
    if (d.goes !== null) return going();
    const shut = await locked();
    if (shut) return shut;
    const set = await db.prepare("UPDATE host_drives SET held = ?2, held_state = 'begun', held_since = ?3, held_head = NULL, held_copied = NULL, held_read = NULL, held_told = NULL WHERE volume = ?1 AND deleting IS NULL AND goes IS NULL AND held IS NULL").bind(volume, hold, seconds()).run();
    const now = await heldRow(env, volume);
    if (!now) return going();
    if (now.held !== hold) return json({ error: "this copy is held by another hold", code: "held", held: { hold: now.held, state: now.held_state } }, 409);
    const a = await storeHeld(env, { volume, do: "hold", hold, head: by.b.head, of: { host: d.host, folder: d.folder, account: await accountHash(d.account_id), created: d.created, signs: true } });
    // (nothing is held by that id, and never was: the row as before)
    if (a.error === "Head" || a.error === "Ended" || (a.error === "Held" && set.meta?.changes)) await db.prepare("UPDATE host_drives SET held = NULL, held_state = NULL, held_since = NULL WHERE volume = ?1 AND held = ?2 AND held_head IS NULL").bind(volume, hold).run();
    if (a.error) return await why(a);
    await noted(env, a.held!);
    ctx.waitUntil(tellHeld(env, volume, hold));
    return await said();
  }
  const row = await heldRow(env, volume);
  if (row && row.held !== hold) return json({ error: "this copy is held by another hold", code: "held", held: { hold: row.held, state: row.held_state } }, 409);
  if (step === "final") {
    if (d.goes !== null) return going();
    if (!row) return no("ended", "this copy isn't held");
    if (row.held_state !== "final" && env.DRIVE_READS_STAY !== "1") return no("later", "folders can't be closed on this site yet: this one stays where it is");
    // (this database may be of an earlier time than the store: asked each time)
    if (row.held_state !== "final" && (holdOf(env)?.held() ?? null) !== null) return no("back", "the site was put back from an earlier time, and nothing is final until that is over; try again later");
    if (row.held_state !== "final" && !(row.held_copied === null && env.DRIVE_SECOND_COPY === "none")) {
      if (row.held_copied === null) return no("copy", "the second copy hasn't got this version yet; try again in a moment");
      // (from here on no later reading takes the place of the one that was compared)
      const is = await db.prepare("UPDATE host_drives SET held_read = json_set(held_read, '$.compared', 1) WHERE volume = ?1 AND held = ?2 AND json_extract(held_read, '$.sum') = ?3 AND deleting IS NULL").bind(volume, hold, by.b.read ?? "").run();
      if (!is.meta?.changes) return no("copy", "that isn't what the second copy read last: look, and compare again");
    }
    // (before it's final, and once more after: a browser may be removed at any moment, and the folder leaves the disk by this answer)
    const key = sealedIn(by.b.sealed)!, shut = await locked(key);
    if (shut) return shut;
    const a = await storeHeld(env, { volume, do: "final", hold });
    if (a.error) return await why(a);
    await noted(env, a.held!);
    const since = await locked(key);
    if (since) return since;
    // (pressed meanwhile: the folder stays on the disk, and the copy is held till its days are over)
    const now = await heldRow(env, volume);
    return !now || now.goes !== null ? going() : await said();
  }
  const a = await storeHeld(env, { volume, do: "take", hold, from: "begun" });
  // (the row said so, and the store never did it)
  if (a.error === "NotHeld") await db.prepare("UPDATE host_drives SET held = NULL, held_state = NULL, held_since = NULL, held_head = NULL, held_copied = NULL, held_read = NULL WHERE volume = ?1 AND held = ?2").bind(volume, hold).run();
  else if (a.error) return await why(a);
  else await noted(env, a.held!, true);
  return await said();
}

/** Those that wait for the second copy: what is held, by the SHA-256 of its HEAD, and the hold's id. */
export const heldWaiting = async (env: HostDriveEnv): Promise<{ volume: string; head: string; hold: string }[]> =>
  (await env.SHARE_DB!.prepare("SELECT volume, held_head AS head, held AS hold FROM host_drives WHERE held IS NOT NULL AND held_head IS NOT NULL AND held_copied IS NULL AND deleting IS NULL AND goes IS NULL ORDER BY held_since").all<{ volume: string; head: string; hold: string }>()).results;
/** What the second copy says it read (../records/folder.ts), and the signed bytes that say so: its computer checks them itself, with the public key it knows */
export interface HeldRead { hold: string; sum: string; files: number; bytes: number; from: string; number: number; word?: Uint8Array }
/** The second copy's word that it has that version: written down if that is the one that is held, else false. */
export async function heldCopied(env: HostDriveEnv, volume: string, head: string, r: HeldRead): Promise<boolean> {
  const n = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0;
  if (!r || !HOLD_RE.test(r.hold) || !/^[0-9a-f]{64}$/.test(r.sum) || !n(r.files) || !n(r.bytes) || !n(r.number) || typeof r.from !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(r.from)) return false;
  // (a later reading's word takes the place of the one before, until its computer has said which one it compared: "final" rests on that one)
  const newer = "(held_read IS NULL OR (held_state = 'begun' AND json_extract(held_read, '$.compared') IS NULL AND json_extract(held_read, '$.number') < ?6))";
  const { sum, files, bytes, from, number } = r, word = r.word && btoa(String.fromCharCode(...r.word));
  return ((await env.SHARE_DB!.prepare(`UPDATE host_drives SET held_copied = CASE WHEN ${newer} THEN ?3 ELSE held_copied END, held_read = CASE WHEN ${newer} THEN ?5 ELSE held_read END
    WHERE volume = ?1 AND held = ?4 AND held_head = ?2 AND deleting IS NULL`).bind(volume, head, seconds(), r.hold, JSON.stringify({ sum, files, bytes, from, number, word }), number).run()).meta?.changes ?? 0) === 1;
}

const HELD_LOOKS = 300;
/** Of a list, the `n` whose turn it is on that day: each has its turn within length/n days, rounded up. */
export const turnOf = <T>(l: T[], day: number, n: number): T[] => { const at = l.length > n ? ((day % Math.ceil(l.length / n)) * n) % l.length : 0; return [...l.slice(at), ...l.slice(0, at)].slice(0, n); };
/** The rows' notes of what is held, made again from what the store has, where they're older: a step that was cut off, or a database
 *  that was set back to an earlier time. A copy that has no row any more gets one, if its account is still there. What
 *  only a person can settle is counted in the log: held for nobody (`nobody`), no place for its row (`place`), or held by the row alone (`alone`). */
async function heldAgain(env: HostDriveEnv, till: number): Promise<void> {
  const db = env.SHARE_DB!, ended = new Set<string>();
  // (a run that hasn't the time for all of its part doesn't leave out the same ones each time)
  const mixed = (l: string[]) => l.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  let nobody = 0, place = 0, accounts: Map<string, string> | null = null, late = false;
  // (HELD_LOOKS of those that have no row, and as many of the others; the next day goes on after them, so each has its turn)
  const lost: string[] = [], rest: string[] = [], named = new Set<string>(), day = Math.floor(Date.now() / 86_400_000);
  for (let cursor: string | undefined; ; ) {
    const page = await storeHeld(env, { do: "list", ...(cursor ? { cursor } : {}) });
    if (!page.volumes) throw new StoreDown("held: list");
    const there = new Set((await db.prepare("SELECT volume FROM host_drives WHERE volume IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(page.volumes)).all<{ volume: string }>()).results.map((r) => r.volume));
    for (const v of page.volumes) { named.add(v); (there.has(v) ? rest : lost).push(v); }
    if (!(cursor = page.cursor)) break;
    if (Date.now() > till) { late = true; break; }
  }
  for (const volume of [...mixed(turnOf(lost, day, HELD_LOOKS)), ...mixed(turnOf(rest, day, HELD_LOOKS))]) {
    if (Date.now() > till) { late = true; break; }
    const m = (await storeHeld(env, { volume, do: "look" })).held;
    if (!m) continue;
    if (m.state === "ended") { await noted(env, m); ended.add(volume); continue; }
    if (await db.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1").bind(volume).first()) { await noted(env, m); continue; }
    if (await db.prepare("SELECT 1 AS x FROM host_drives_gone WHERE volume = ?1").bind(volume).first()) continue;
    if (!accounts) { accounts = new Map(); for (const { id } of (await db.prepare("SELECT account_id AS id FROM accounts").all<{ id: string }>()).results) accounts.set(await accountHash(id), id); }
    const id = accounts.get(m.account);
    if (!id) { nobody++; continue; }
    // (";0": it signed before, so nothing less will do; it has no grant till its person gives it one)
    const put = await db.prepare("INSERT OR IGNORE INTO host_drives (volume, account_id, host, folder, created, last_used, ended_hash) SELECT ?1, account_id, ?3, ?4, ?5, ?5, ?6 FROM accounts WHERE account_id = ?2").bind(volume, id, m.host, m.folder, m.created, m.signs ? ";0" : null).run();
    if (put.meta?.changes) await noted(env, m); else place++;
  }
  if (late) console.log(JSON.stringify({ code: "held_not_all_seen" }));
  const alone = late ? 0 : (await db.prepare("SELECT volume FROM host_drives WHERE held IS NOT NULL AND deleting IS NULL").all<{ volume: string }>()).results.filter((r) => !named.has(r.volume) || ended.has(r.volume)).length;
  if (nobody || place || alone) console.log(JSON.stringify({ code: "held_to_look_at", nobody, place, alone }));
}
/** A copy that is being deleted, by its person's press or with its account, isn't held any more: only what the row knows of is ended. */
async function heldEnds(env: HostDriveEnv, volume: string): Promise<void> {
  const row = await heldRow(env, volume);
  if (!row) return;
  const m = (await storeHeld(env, { volume, do: "look" })).held;
  if (m && m.state !== "ended") {
    if (m.hold !== row.held) throw new StoreDown("held by another");
    const a = await storeHeld(env, { volume, do: "take", hold: m.hold, from: m.state });
    if (!a.held || a.error) throw new StoreDown(`held: ${a.error}`);
    await noted(env, a.held, true);
  }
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
 *  Its access has been ended before (settle), so no new write begins. HEAD goes first, by itself: a copy that has one has all its files. */
async function empty(env: HostDriveEnv, volume: string, ms: number, life: string): Promise<boolean> {
  const end = Date.now() + ms;
  /** the row once more, right before each deleting */
  const goes = async () => !backNow(env) && !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1 AND deleting IS NOT NULL AND put_back = ?2").bind(volume, life).first());
  if (!(await goes())) return false;
  await heldEnds(env, volume);
  const c = await mint(env, volume, "cleanup", { role: "delete" });
  if (!(await goes())) return false;
  const top = await s3(env, c, "DELETE", `/vols/${volume}/HEAD`);
  await top.body?.cancel();
  if (!top.ok && top.status !== 404) throw new StoreDown("delete");
  for (let still = false; ; ) {
    const l = await s3(env, c, "GET", "", `list-type=2&max-keys=100&prefix=${encodeURIComponent(`vols/${volume}/`)}`);
    if (!l.ok) { await l.body?.cancel(); throw new StoreDown("list"); }
    const found = listed(await l.text());
    if (!found.length && still) {
      await keysGone(env, (await env.SHARE_DB!.prepare("SELECT account_id FROM host_drives WHERE volume = ?1").bind(volume).first<{ account_id: string }>())?.account_id ?? "", volume);
      if (await env.SHARE_DB!.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1 AND held_n IS NOT NULL").bind(volume).first()) { const a = await storeHeld(env, { volume, do: "drop" }); if (a.error) throw new StoreDown(`held: ${a.error}`); }
      await env.SHARE_DB!.batch([
        env.SHARE_DB!.prepare("INSERT OR IGNORE INTO host_drives_gone (volume, asked, gone, press) SELECT volume, asked, ?2, press FROM host_drives WHERE volume = ?1 AND deleting IS NOT NULL").bind(volume, seconds()),
        env.SHARE_DB!.prepare("DELETE FROM host_drives WHERE volume = ?1 AND deleting IS NOT NULL").bind(volume),
      ]);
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
    if (!(await goes())) return false;
    const r = await s3(env, c, "POST", "", "delete=", { body: `<Delete><Quiet>true</Quiet>${found.map((k) => `<Object><Key>${xmlEsc(k)}</Key></Object>`).join("")}</Delete>` });
    const said = await r.text();
    // (none of them went: what stops it isn't over by asking again at once)
    if (!r.ok || (said.match(/<Error>/g)?.length ?? 0) >= found.length) throw new StoreDown("delete");
  }
}

/** An account's copies, for its deletion (share/server.ts's purge): cut off from it now, their objects removed now or by
 *  the daily job; nothing where migration 0025 isn't applied. (A grant to read one gives nothing from here on either:
 *  token, above, looks for the account. 0026 may not be applied, so it isn't named here.) `asked`: when the account's deletion was
 *  asked for, in seconds; before this life of the site's database began: the copies are cut off, and stand still (awake, above). */
export async function purgeHostDrives(env: HostDriveEnv, account: string, asked: number): Promise<void> {
  if (!env.SHARE_DB) return;
  let volumes: string[], now: { life: string; at: number };
  try {
    if (!(await env.SHARE_DB.prepare("SELECT 1 AS x FROM host_drives WHERE account_id = ?1").bind(account).first())) return;
    // (what can't be asked now stops the account's deletion here; it's tried again)
    now = await lifeSince(env);
    volumes = (await env.SHARE_DB.prepare("UPDATE host_drives SET grant_hash = NULL, ended_hash = NULL, fence_owed = ?3, deleting = COALESCE(deleting, ?2), account_id = '', host = '', put_back = ?4 WHERE account_id = ?1 RETURNING volume").bind(account, seconds(), mark(), asked < now.at ? null : now.life).all<{ volume: string }>()).results.map((r) => r.volume);
  } catch (e) {
    if (/no such table/i.test(String((e as Error)?.message))) return;
    throw e;
  }
  if (!reaches(env)) return;
  const end = Date.now() + 15_000;
  for (const v of volumes) {
    try { await settle(env, v); if (asked >= now.at) await empty(env, v, Math.max(0, end - Date.now()), now.life); } catch (e) { if (!(e instanceof StoreDown)) throw e; }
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
  let owed: { volume: string }[], going: { volume: string }[], life: string | null;
  try {
    // (new grants that lapsed: the row is again as it was)
    await db.prepare(`UPDATE host_drives SET grant_hash = ${HAS} WHERE ${WAITS} AND ${NEXT("?1")} IS NULL`).bind(seconds()).run();
    owed = await rows("fence_owed IS NOT NULL ORDER BY fence_owed LIMIT 200");
    // (presses whose days are over, first: what can't be asked now is asked the next day)
    life = await lifeOf(env).catch(() => null);
    if (life !== null) { await awake(env, life, null); await looks(env, await lifeSince(env), null).catch((e) => { if (!(e instanceof StoreDown)) throw e; }); }
    // (before anything is deleted: the store may know of a hold that the rows have lost)
    await within(t.all / 5, heldAgain(env, Date.now() + t.all / 6)).catch((e) => { if (!(e instanceof StoreDown)) throw e; });
    const over = life === null || backNow(env) ? [] : (await db.prepare("SELECT volume FROM host_drives WHERE goes <= ?1 AND put_back = ?2 AND deleting IS NULL ORDER BY goes LIMIT 200").bind(seconds(), life).all<{ volume: string }>()).results;
    for (const { volume } of over) await within(5000, begins(env, volume, life!)).catch((e) => { if (!(e instanceof StoreDown)) throw e; });
    going = life === null || backNow(env) ? [] : (await db.prepare("SELECT volume FROM host_drives WHERE deleting IS NOT NULL AND put_back = ?1 ORDER BY deleting LIMIT 50").bind(life).all<{ volume: string }>()).results;
    const stand = life === null ? 0 : (await db.prepare("SELECT COUNT(*) AS n FROM host_drives WHERE deleting IS NOT NULL AND (?2 = 1 OR put_back IS NOT ?1)").bind(life, backNow(env) ? 1 : 0).first<{ n: number }>())?.n;
    if (stand) console.log(JSON.stringify({ code: "copies_stand_still", copies: stand, life }));
  }
  catch (e) { if (/no such table/i.test(String((e as Error)?.message))) return; throw e; }
  const start = Date.now(), end = start + t.all, failed: unknown[] = [];
  // (what was given to a device that has left its account's key chain since, where ending it failed then)
  try {
    const given = (await db.prepare(`SELECT account, device FROM (SELECT account_id AS account, substr(restore_hash, 131) AS device FROM host_drives WHERE restore_until > ?1 AND length(restore_hash) > 130 UNION SELECT account_id, ${WAITER} FROM host_drives WHERE ${WAITS} UNION SELECT account_id, ${GIVEN} FROM host_drives WHERE grant_hash IS NOT NULL AND ${GIVEN} IS NOT NULL) ORDER BY random() LIMIT 500`).bind(seconds()).all<{ account: string; device: string }>()).results;
    for (const g of given) if (Date.now() < start + t.all / 4 && (await stays(env, g.account, g.device)) === false) await endGrants(env, g.account, true);
  } catch (e) { if (!/no such column/i.test(String((e as Error)?.message))) failed.push(e); }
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
  await each(going, end, t.going, "deleting", seconds, async (v) => { await settle(env, v); await empty(env, v, Math.min(60_000, end - Date.now()), life!); });
  // (what isn't the store's being away is said, once the others have had their turn)
  if (failed.length) throw new AggregateError(failed, "hosts' copies: the daily job");
}
/** `p`, or StoreDown when it takes longer than `ms`. */
async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let late!: (e: StoreDown) => void;
  const over = new Promise<never>((_, no) => { late = no; }), timer = setTimeout(() => late(new StoreDown("no answer")), ms);
  try { return await Promise.race([p, over]); } finally { clearTimeout(timer); }
}
