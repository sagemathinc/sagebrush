// The end of the site's daily job: every part has settled, then one request says so to a monitor outside (a heartbeat: the
// monitor wakes somebody when none comes in time, or when one says that something failed).  A failure is said where a part
// failed or stopped at its deadline, where the database or the files' store is missing (the parts then do nothing), and
// where an account's deletion is still open after LATE_S: it takes a day or two, so one that takes longer waits for a
// person (share/server.ts signInWaits logs what for).  The request says that alone: no name, number or reason.
//
// The heartbeat's address is a secret of the deployment, DAILY_HEARTBEAT, set by hand.  Without it nothing is asked for and
// nothing is counted.  It is never logged, and the job ends as it would have whatever the monitor answers.

interface Count { prepare(sql: string): { bind(...v: unknown[]): { first<T>(): Promise<T | null> } } }
export interface DailyEnv { DAILY_HEARTBEAT?: string; SHARE_DB?: unknown; SHARE_BUCKET?: unknown }

/** An account's deletion open for longer than this is late (seconds) */
export const LATE_S = 3 * 86400;
const DEADLINE_MS = 10_000, TRIES = 2;
/** Better Stack's, whole: nothing else may be put here, so that a slip in the setting asks no other site */
const ADDRESS = /^https:\/\/(?:incidents|uptime)\.betterstack\.com\/api\/v1\/heartbeat\/[A-Za-z0-9]{8,64}$/;
const say = (code: string) => console.log(JSON.stringify({ code }));

async function late(db: Count, now: number): Promise<boolean> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM purges WHERE kind = 'admin' AND status <> 'done' AND created < ?1").bind(Math.floor(now / 1000) - LATE_S).first<{ n: number }>();
  return !r || Number(r.n) > 0;
}

/** Tell the monitor how the daily job went.  Never throws. */
export async function beat(env: DailyEnv, failed: boolean, f: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i), now = Date.now()): Promise<void> {
  const to = env.DAILY_HEARTBEAT?.trim();
  if (!to) return;
  if (!ADDRESS.test(to)) return say("daily_heartbeat_address_invalid");
  let bad = failed;
  // (a database that is missing or can't be asked is a failure too)
  if (!bad) bad = !env.SHARE_DB || !env.SHARE_BUCKET || await late(env.SHARE_DB as Count, now).catch(() => true);
  for (let i = 0; i < TRIES; i++) {
    try {
      const r = await f(to + (bad ? "/fail" : ""), { redirect: "manual", signal: AbortSignal.timeout(DEADLINE_MS) });
      await r.body?.cancel().catch(() => {});
      if (r.ok) return;
    } catch { /* (asked again) */ }
  }
  say("daily_heartbeat_not_taken");
}

/** Sync's job, past its deadline, ends without an error and says so in what it returns (syncScheduled) */
const stopped = (j: PromiseSettledResult<unknown>) => j.status === "fulfilled" && (j.value as { stopped?: unknown } | undefined)?.stopped === true;

/** The daily job's parts, side by side: one failing never stops another.  All settled, the monitor is told; then a part's
 *  error still fails the run, as Cloudflare's cron status should show (one stopped at its deadline doesn't, as before). */
export async function daily(env: DailyEnv, parts: Promise<unknown>[], tell: typeof beat = beat): Promise<void> {
  const all = await Promise.allSettled(parts);
  const failed = all.filter((j): j is PromiseRejectedResult => j.status === "rejected");
  await tell(env, failed.length > 0 || all.some(stopped));
  if (failed.length) throw new AggregateError(failed.map((j) => j.reason), "a scheduled job failed");
}
