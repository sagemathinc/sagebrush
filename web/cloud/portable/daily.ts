// The site's daily jobs on a self-hosted server (sharing's daily job, sync's inventory and receipt prune: the site
// Worker's `scheduled`), as Cloudflare's cron runs them, at most once a UTC day.  The day is claimed durably first, in
// one SQLite transaction (selfhost_jobs: last_attempt_day only moves forward), and a run starts only if its claim
// changed the row: a restart, or two timers, never run a day twice, and a run never overlaps another.  A claimed day
// that fails or crashes waits for the next day: the jobs are idempotent, as they are under Cloudflare's cron.
import type { Database } from "bun:sqlite";
import { gate } from "./disk-gate.ts";

export interface JobState { job: string; last_attempt_day: string; last_attempt_at: number | null; last_success_at: number | null; last_error: string | null }

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Claim `day` for `job`: true only for the one caller whose transaction moved last_attempt_day to it */
export function claimDay(db: Database, job: string, day: string, nowMs: number): boolean {
  let won = false;
  db.transaction(() => {
    db.query("INSERT OR IGNORE INTO selfhost_jobs (job, last_attempt_day) VALUES (?, '')").run(job);
    won = db.query("UPDATE selfhost_jobs SET last_attempt_day = ?, last_attempt_at = ? WHERE job = ? AND last_attempt_day < ?").run(day, Math.floor(nowMs / 1000), job, day).changes === 1;
  })();
  return won;
}

export function recordResult(db: Database, job: string, nowMs: number, error: unknown) {
  if (error === undefined) db.query("UPDATE selfhost_jobs SET last_success_at = ?, last_error = NULL WHERE job = ?").run(Math.floor(nowMs / 1000), job);
  else db.query("UPDATE selfhost_jobs SET last_error = ? WHERE job = ?").run(String(error instanceof Error ? error.message : error).slice(0, 500), job);
}

export const jobState = (db: Database, job: string) => db.query("SELECT * FROM selfhost_jobs WHERE job = ?").get(job) as JobState | null;

/**
 * Run `run` once a UTC day, at or after `hourUtc`, checking every `everyMs`.  One run at a time in this process too: a
 * run still going when the next day comes is reported (its day stays claimed), never doubled.  Stops with the returned
 * function.  `now` is the clock (tests move it).
 */
export function startDaily(db: Database, job: string, run: () => Promise<unknown>, o: { hourUtc: number; everyMs?: number; now?: () => number; log?: (m: string) => void }) {
  const now = o.now ?? Date.now;
  const log = o.log ?? ((m: string) => console.log(m));
  let running: Promise<void> | null = null;
  const tick = async () => {
    const t = now();
    if (new Date(t).getUTCHours() < o.hourUtc) return;
    if (running) {
      if (jobState(db, job)?.last_attempt_day !== dayOf(t)) log(`daily ${job}: the run that began ${jobState(db, job)?.last_attempt_day} is still going; not starting another`);
      return;
    }
    if (!claimDay(db, job, dayOf(t), t)) return;
    running = (async () => {
      let error: unknown = undefined;
      try {
        await run();
      } catch (e) {
        error = e ?? "failed";
        log(`daily ${job} failed: ${String(e instanceof Error ? e.message : e).slice(0, 300)}`);
      }
      recordResult(db, job, now(), error);
    })().finally(() => {
      running = null;
    });
    await running;
  };
  // (nobody waits for a tick: an error left to itself, a lock held a moment too long, would end the server)
  const look = () => void tick().catch((e) => {
    if (!gate()?.poisoned) log(`daily ${job}: its record couldn't be read or written (${(e as Error)?.message ?? e}): looked at again at the next check`);
  });
  const timer = setInterval(look, o.everyMs ?? 60_000);
  (timer as { unref?: () => void }).unref?.();
  look();
  return { stop: () => clearInterval(timer), tick };
}
