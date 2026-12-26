// The older way to one's own computer (`sagebrush remote`, through this Worker), which hosts have replaced: its routes
// have ended, and nothing passes through here to a computer any more.
//
//   GET  /remote/connect, /remote/activate   old addresses: one sentence that says where hosts are
//   any method on /api/remote/v1/challenge   404: a runner still installed somewhere stops for good on it (on any other
//                                            refusal it would try again, up to once a minute, for as long as it is there)
//   anything else under /api/remote/         410
//
// None of them reads the session, the database or an object.  What the routes stored (the tables of migrations 0009 to
// 0011, the objects of relay.ts and account.ts) is still there, and an account's own is deleted with it (remoteDeletes).
import type { ShareEnv, D1Stmt } from "../share/server.ts";

export interface RemoteEnv extends ShareEnv {
  /** the relay's objects (relay.ts), one per computer: only their stored state is left */
  REMOTE_RELAY?: DurableObjectNamespace;
}

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hosts - Sagebrush</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:3rem auto;padding:0 1rem}</style></head><body><p>Your own computers are hosts now: add one on the <a href="/agents/">Agents page</a>.</p></body></html>`;
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer", // (an old address can carry a code)
};

/** The old routes' response to req, or null if req is not for them. */
export function handleRemote(req: Request): Response | null {
  const p = new URL(req.url).pathname;
  if (p === "/remote/connect" || p === "/remote/activate") return new Response(PAGE, { headers: PAGE_HEADERS });
  if (!p.startsWith("/api/remote/")) return null;
  return p === "/api/remote/v1/challenge" ? refuse(404, "unknown_remote") : refuse(410, "gone");
}

/**
 * Mark every remote of an account revoked in its relay, before its rows go: that closes whatever is still open there.
 * Throws if a relay can't be reached, so the purge stays where it is and is retried.
 */
async function revokeRelays(env: ShareEnv, account: string): Promise<void> {
  const relay = (env as RemoteEnv).REMOTE_RELAY;
  if (!relay) return;
  const rows = await env.SHARE_DB!.prepare("SELECT remote_id FROM remotes WHERE account = ?1").bind(account).all<{ remote_id: string }>();
  for (const { remote_id } of rows.results ?? []) {
    const r = await relay.get(relay.idFromName(remote_id)).fetch("https://relay/revoke", { method: "POST" });
    if (!r.ok) throw new Error(`the relay of ${remote_id} didn't revoke (${r.status})`);
  }
}

/**
 * An account's remotes, deleted with it (web/share's purge): remoteDeletes are the statements, [] where 0009 isn't
 * applied, for the purge's final batch, so they commit in the same transaction as its completion; purgeRemotes runs them
 * on their own, when the purge starts, after it has marked the account deleting.  Any failure but a missing 0009 throws,
 * and the purge stays where it was, to be retried.
 */
export async function remoteDeletes(env: ShareEnv, account: string): Promise<D1Stmt[]> {
  const db = env.SHARE_DB!;
  if (!(await db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'remotes'").first())) return []; // (no 0009 here yet)
  await revokeRelays(env, account);
  return [
    db.prepare("DELETE FROM remotes WHERE account = ?1").bind(account),
    db.prepare("DELETE FROM remote_devices WHERE account = ?1").bind(account),
    db.prepare("DELETE FROM remote_wrong WHERE account = ?1").bind(account),
  ];
}
/** (see remoteDeletes: the same statements, on their own, for purgeAccount before it advances the purge) */
export async function purgeRemotes(env: ShareEnv, account: string): Promise<void> {
  const db = env.SHARE_DB;
  if (!db) return;
  try {
    await revokeRelays(env, account);
    await db.batch([
      db.prepare("DELETE FROM remotes WHERE account = ?1").bind(account),
      db.prepare("DELETE FROM remote_devices WHERE account = ?1").bind(account),
      db.prepare("DELETE FROM remote_wrong WHERE account = ?1").bind(account),
    ]);
  } catch (e) {
    if (/no such table: remote(s|_devices|_wrong)\b/.test(String((e as Error)?.message ?? e))) return; // (no 0009 here yet)
    throw e;
  }
}
