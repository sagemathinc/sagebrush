// A sync socket's session, as the account and document objects check it (web/cloud/design/sync-server.md §2): the socket keeps
// the session's end as it last read it, nothing is sent to it at or after that end, and at that end (or every
// RECHECK_MS of use) D1 is asked again, with the same conditions as every authority read (web/cloud/share/server.ts,
// sessionKinds).  A message the client sent is its holder's activity: a session with an idle limit is touched then
// (touchIdle), never by an alarm, a push or the connection itself.
import { nowSeconds, sessionKinds, touchIdle, type ShareEnv } from "../share/server.ts";
import { testMode, type SyncEnv } from "../../sync/env.ts";

/** A socket closed because its session's end, as it last knew it, has come: the client connects again, and its new
 * upgrade is authenticated afresh (a session still live then, extended elsewhere, carries on; an ended one doesn't).
 * Not 4401, which tells the client its session was revoked. */
export const SESSION_CHECK_DUE = 4411;

/** Whether a socket's stored end has come (ms; a missing or invalid end has come: fail closed) */
export const pastEnd = (end: unknown, now = Date.now()) => !(typeof end === "number" && now < end);

/**
 * A socket's session, read from D1: its stored end (ms), after a touch when `touch` (a message the client sent, for a
 * session with an idle limit); "gone" when it isn't live; "unknown" when D1 can't be asked.
 */
export async function sessionEnd(env: SyncEnv, session: string, account: string, touch: boolean): Promise<number | "gone" | "unknown"> {
  const db = env.SHARE_DB;
  if (!db) return "gone";
  const t = nowSeconds();
  // (?2 is now, as sessionKinds' own condition expects)
  const read = () => db.prepare(`SELECT s.expires, s.idle_s, s.last_used FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?1 AND s.expires > ?2 AND s.account_id = ?3 AND a.deleting IS NULL${sessionKinds(env as unknown as ShareEnv)}`).bind(session, t, account).first<{ expires: number; idle_s: number | null; last_used: number | null }>();
  const out = await (async (): Promise<number | "gone" | "unknown"> => {
    try {
      const row = await read();
      if (!row) return "gone";
      if (!touch || row.idle_s === null) return row.expires * 1000;
      const r = await touchIdle(db as never, session, row);
      if (r.won || !r.raced) return r.expires * 1000;
      const again = await read();
      return again ? again.expires * 1000 : "gone";
    } catch {
      return "unknown";
    }
  })();
  // (tests only: the answer held after the read, or made to fail, to show the caller decides on the clock after it)
  if (testMode(env)) {
    const seam = env as { SYNC_TEST_SESSION_HOLD_MS?: string; SYNC_TEST_SESSION_FAIL?: string };
    const hold = Number(seam.SYNC_TEST_SESSION_HOLD_MS);
    if (hold > 0) await new Promise((r) => setTimeout(r, hold));
    if (seam.SYNC_TEST_SESSION_FAIL === "1") return "unknown";
  }
  return out;
}

/** RECHECK_MS, or (tests only) SYNC_TEST_RECHECK_MS */
export function recheckMs(env: SyncEnv, base: number): number {
  const v = Number((env as { SYNC_TEST_RECHECK_MS?: string }).SYNC_TEST_RECHECK_MS);
  return testMode(env) && v > 0 ? v : base;
}
