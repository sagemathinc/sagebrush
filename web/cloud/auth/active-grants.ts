// "Security actions allowed" in the account dialog (web/auth-client/active-grants.ts): where this account's confirmed
// sign-ins still count (sessions.fresh_until), and ending them early (design: fresh-auth r1.2 §6).
//   GET  /api/share/fresh       {account_id, account, grants: [{id, current, keys, browser, factor, started_ago_ms, left_ms}], more}
//   POST /api/share/fresh/end   one of {current: true}, {id}, {all: true} -> {ended}
// Ending a grant leaves the session signed in; its next sensitive action asks for a sign-in again (sensitive.ts).  It is
// not a sensitive action itself: it only takes something away.  It covers the account's sessions at the signer origin too
// (kind 'signer', the keys page): they are rows of the same table.
import { browserOf } from "./fresh-grant.ts";
import { ACCOUNT_HEADER, freshCovers } from "./sensitive.ts";

interface Db { prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results?: T[] }>; run(): Promise<{ meta?: { changes?: number } }> } } }
export interface GrantsDeps {
  readonly db: Db;
  /** who asks: the session's account, by both names its pages know, and the session's stored hash */
  readonly id: string;
  readonly account: string;
  readonly session: string;
  /** this clock, in ms */
  readonly now: number;
  sha256Hex(s: string): Promise<string>;
}
interface GrantRow { token_hash: string; kind: string; reauth_ms: number | null; fresh_until: number; fresh_factor: string | null; fresh_ua: string | null }

/** The most rows a list shows; "End all" isn't bounded by it. */
export const LIST_MAX = 50;
/** A listed session's public name: neither its token nor the hash it is stored by. */
export const publicId = async (hash: string, sha256Hex: GrantsDeps["sha256Hex"]) => (await sha256Hex("fresh-auth-session:" + hash)).slice(0, 32);

/** The browser's name as the grant keeps it (fresh-grant.ts browserOf); a grant from before that kept the start of its
 * user agent. */
const nameOf = (kept: string | null) => (kept?.startsWith("Mozilla/") ? browserOf(kept) : kept ?? "");

const answer = (v: object, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** The account's sessions whose grant covers now, the last to end first.  (A session's hourly check with the sign-in
 * provider doesn't end it, so for one of those its absolute end counts.) */
async function live(d: GrantsDeps): Promise<GrantRow[]> {
  const r = await d.db.prepare(`SELECT token_hash, kind, reauth_ms, fresh_until, fresh_factor, fresh_ua FROM sessions
    WHERE account_id = ?1 AND fresh_until >= ?2 AND CASE WHEN kind = 'workos' THEN abs_expires ELSE expires END > ?3 ORDER BY fresh_until DESC, token_hash`)
    .bind(d.id, d.now, Math.floor(d.now / 1000)).all<GrantRow>();
  return (r.results ?? []).filter((s) => freshCovers({ reauthMs: s.reauth_ms, freshUntil: s.fresh_until }, d.now));
}

/** These two routes, or null for any other request.  The caller has checked the session, and a POST's origin and type. */
export async function handleGrants(req: Request, pathname: string, d: GrantsDeps): Promise<Response | null> {
  if (pathname === "/api/share/fresh" && req.method === "GET") {
    const rows = await live(d);
    // (this browser's own always shows)
    rows.sort((a, b) => Number(b.token_hash === d.session) - Number(a.token_hash === d.session));
    const grants = await Promise.all(rows.slice(0, LIST_MAX).map(async (s) => ({
      id: await publicId(s.token_hash, d.sha256Hex), current: s.token_hash === d.session, keys: s.kind === "signer",
      browser: nameOf(s.fresh_ua), factor: s.fresh_factor ?? "other", started_ago_ms: Math.max(0, d.now - s.reauth_ms!), left_ms: s.fresh_until - d.now,
    })));
    return answer({ account_id: d.id, account: d.account, grants, more: rows.length > LIST_MAX });
  }
  if (pathname !== "/api/share/fresh/end" || req.method !== "POST") return null;
  // (a page still open from another account's sign-in ends nothing of this one's)
  const named = req.headers.get(ACCOUNT_HEADER);
  if (named !== null && named !== d.id && named !== d.account) return answer({ error: "account_mismatch" }, 409);
  const b = (await req.json().catch(() => null)) as { id?: unknown; current?: unknown; all?: unknown } | null;
  const which = typeof b === "object" && b !== null && !Array.isArray(b) ? Object.keys(b) : [];
  const END = "UPDATE sessions SET fresh_until = NULL WHERE account_id = ?1 AND fresh_until IS NOT NULL";
  const one = async (hash: string) => (await d.db.prepare(`${END} AND token_hash = ?2`).bind(d.id, hash).run()).meta?.changes ?? 0;
  if (which.length === 1) {
    if (b!.all === true) return answer({ ended: (await d.db.prepare(END).bind(d.id).run()).meta?.changes ?? 0 });
    if (b!.current === true) return answer({ ended: await one(d.session) });
    if (typeof b!.id === "string" && /^[0-9a-f]{32}$/.test(b!.id)) {
      // (one that ended meanwhile is no error: it is as the person asked)
      for (const s of await live(d)) if ((await publicId(s.token_hash, d.sha256Hex)) === b!.id) return answer({ ended: await one(s.token_hash) });
      return answer({ ended: 0 });
    }
  }
  return answer({ error: "send one of {id}, {current: true} or {all: true}" }, 400);
}
