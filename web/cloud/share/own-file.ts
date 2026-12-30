// An owner's own way to the files of a share that others may not have (now): a private link whose plan has ended, a version
// that waits to be looked at or was refused.  The files host has no session, so it can't tell who asks; the site can.
//
//   GET /api/share/mine/<share>/<version>/<sha256>   the site: for a live session of the share's owner, asked by a script of
//                                                    this site's own page: 303, no-store, to
//   GET /o/<share>/<version>/<sha256>?exp=&sig=      the files host: that one file, for OWN_MS
//
// Uploaded bytes so never come from the site itself.  The signature is made with SYNC_URL_KEY, which both have (a synced
// file's address is signed with it too, web/cloud/sync/server.ts): over a prefix of its own, so neither is ever taken for the
// other, and over the share, the version, the file, the owner's account and the end.  The account isn't in the address: the
// files host reads whose the share is, and an address made for one account is none for another.
// Both ask OWN_FILE: nothing of a share that was taken down (shown.ts), or of an account that is blocked or being closed, so
// that ends at once, not with the address.  They don't ask whether others may have it.
import { OWNER_PUBLIC } from "../../share/files.ts";
import type { D1, R2 } from "./server.ts";
import { NOT_TAKEN } from "./shown.ts";

/** How long an address opens its file */
export const OWN_MS = 5 * 60_000;

export interface OwnFileEnv { SHARE_DB?: D1; SHARE_BUCKET?: R2; AUTH_PROVIDER?: string; SYNC_URL_KEY?: string; FILES_ORIGIN?: string; SYNC_SITE_ORIGIN?: string;
  SYNC_FILES_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> } }

/** Whether the owner of collection `c` may have it themselves (SQL).  (A self-hosted site also disables an account while its
 * password is being changed, which takes nothing down.) */
export const OWN_MAY = (env: { AUTH_PROVIDER?: string }) =>
  `(${OWNER_PUBLIC} AND ${NOT_TAKEN}${env.AUTH_PROVIDER === "local" ? "" : " AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = c.owner AND a.disabled IS NOT NULL)"})`;

const ownFile = (env: OwnFileEnv, share: string, version: string, sha: string) => env.SHARE_DB!.prepare(
  `SELECT c.owner, h.key, h.size FROM collections c JOIN versions v ON v.collection = c.id JOIN version_blobs vb ON vb.version = v.hash
   JOIN holdings h ON h.account_id = c.owner AND h.sha256 = vb.sha256 WHERE c.id = ?1 AND v.hash = ?2 AND vb.sha256 = ?3 AND ${OWN_MAY(env)} LIMIT 1`)
  .bind(share, version, sha).first<{ owner: string; key: string; size: number }>();
// (hmacHex and same of web/sync-protocol/protocol.ts, written here: the share server needs nothing else of that file)
const enc = new TextEncoder();
async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** Equal strings, in time independent of where they differ. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const signed = (key: string, share: string, version: string, sha: string, account: string, exp: number) => hmacHex(key, `share-own-v1\n${share}\n${version}\n${sha}\n${account}\n${exp}`);

/** The site's step: the address of a file of `account`'s own share; null when there is none for them. */
export async function ownFileUrl(env: OwnFileEnv, account: string, share: string, version: string, sha: string): Promise<string | null> {
  if (!env.SYNC_URL_KEY || !env.FILES_ORIGIN) return null;
  const f = await ownFile(env, share, version, sha);
  if (!f || f.owner !== account) return null;
  const exp = Date.now() + OWN_MS, to = new URL(`/o/${share}/${version}/${sha}`, env.FILES_ORIGIN);
  to.searchParams.set("exp", String(exp));
  to.searchParams.set("sig", await signed(env.SYNC_URL_KEY, share, version, sha, account, exp));
  return to.toString();
}

/** The files host's step; null: it isn't such an address. */
export async function serveOwnFile(req: Request, env: OwnFileEnv): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/o/")) return null;
  const base: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "cross-origin",
    "referrer-policy": "no-referrer",
    "x-robots-tag": "noindex, nofollow",
    "cache-control": "private, no-store",
    // (a script may read it on the site's own pages only)
    ...(env.SYNC_SITE_ORIGIN ? { "access-control-allow-origin": env.SYNC_SITE_ORIGIN, vary: "origin" } : {}),
  };
  const no = (status: number, text: string) => new Response(text, { status, headers: { ...base, "content-type": "text/plain; charset=utf-8" } });
  const m = /^\/o\/([a-z2-7]{12})\/([0-9a-f]{64})\/([0-9a-f]{64})$/.exec(url.pathname);
  // (without its key or its limit per address, none is served, as with synced files)
  if (!m || !env.SYNC_URL_KEY || !env.SHARE_DB || !env.SHARE_BUCKET || !env.SYNC_FILES_LIMIT) return no(404, "not found");
  if (!(await env.SYNC_FILES_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success) return no(429, "too many requests");
  if (req.method !== "GET") return no(405, "method not allowed");
  const exp = Number(url.searchParams.get("exp")), sig = url.searchParams.get("sig") ?? "";
  if (!Number.isSafeInteger(exp) || exp < Date.now() || exp > Date.now() + OWN_MS + 60_000) return no(403, "this link has expired");
  // (the owner is part of what was signed. No such file, and a signature that isn't right, are answered alike)
  const f = await ownFile(env, m[1], m[2], m[3]);
  if (!f || !same(sig, await signed(env.SYNC_URL_KEY, m[1], m[2], m[3], f.owner, exp))) return no(403, "not a valid link");
  const o = await env.SHARE_BUCKET.get(f.key);
  if (!o) return no(404, "not found");
  return new Response(o.body, { headers: { ...base, "content-type": "application/octet-stream", "content-disposition": "attachment", "content-length": String(f.size) } });
}
