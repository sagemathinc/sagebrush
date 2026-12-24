// The daily jobs' durable claim (web/cloud/portable/daily.ts): once a UTC day at most, across restarts and two timers; a
// crash or a failure waits for the next day; a run that outlasts its day is never doubled; attempt and success apart.
//   bun web/cloud/portable/test/daily.ts <run dir>
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { claimDay, jobState, recordResult, startDaily } from "../daily.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: daily.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const file = join(dir, "share.sqlite");
const open = () => {
  const db = new Database(file, { create: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000");
  db.exec(readFileSync(join(import.meta.dir, "..", "site-migrations", "0001_selfhost_jobs.sql"), "utf8").replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS"));
  return db;
};
const DAY1 = Date.UTC(2026, 10, 17, 3, 0, 0), DAY2 = Date.UTC(2026, 10, 18, 3, 0, 0);
let clock = DAY1;
const now = () => clock;

// ---- the claim itself
{
  const a = open(), b = open();
  ok(claimDay(a, "j0", "2026-11-17", DAY1) && !claimDay(b, "j0", "2026-11-17", DAY1), "two connections claim one day: exactly one wins");
  ok(!claimDay(a, "j0", "2026-11-16", DAY1), "an earlier day can't be claimed after a later one (last_attempt_day only moves forward)");
  ok(claimDay(b, "j0", "2026-11-18", DAY2), "the next day can be");
  a.close();
  b.close();
}

// ---- a run, a restart that day, the next day
{
  let runs = 0;
  let db = open();
  let d = startDaily(db, "j1", async () => void runs++, { hourUtc: 2, everyMs: 3_600_000, now });
  await d.tick();
  await d.tick();
  ok(runs === 1, `runs once a day however often it ticks (${runs})`);
  const st = jobState(db, "j1")!;
  ok(st.last_attempt_day === "2026-11-17" && st.last_success_at !== null && st.last_error === null, "attempt and success recorded apart");
  d.stop();
  db.close();
  db = open();
  d = startDaily(db, "j1", async () => void runs++, { hourUtc: 2, everyMs: 3_600_000, now });
  await d.tick();
  ok(runs === 1, "a restart the same day doesn't run it again");
  clock = DAY2;
  await d.tick();
  ok(runs === 2, "the next day it runs");
  d.stop();
  db.close();
  clock = DAY1;
}

// ---- before its hour, nothing
{
  let runs = 0;
  const db = open();
  clock = Date.UTC(2026, 10, 17, 1, 0, 0);
  const d = startDaily(db, "j2", async () => void runs++, { hourUtc: 2, everyMs: 3_600_000, now });
  await d.tick();
  ok(runs === 0 && jobState(db, "j2") === null, "before its UTC hour it doesn't claim or run");
  d.stop();
  db.close();
  clock = DAY1;
}

// ---- a failure: recorded; that day not retried; the next day runs
{
  let runs = 0;
  const db = open();
  const logs: string[] = [];
  const d = startDaily(db, "j3", async () => {
    runs++;
    if (runs === 1) throw new Error("boom");
  }, { hourUtc: 0, everyMs: 3_600_000, now, log: (m) => logs.push(m) });
  await d.tick();
  await d.tick();
  const st = jobState(db, "j3")!;
  ok(runs === 1 && st.last_error === "boom" && st.last_success_at === null && logs.some((l) => l.includes("boom")), "a failed run: its error recorded and logged, no success, not retried that day");
  clock = DAY2;
  await d.tick();
  ok(runs === 2 && jobState(db, "j3")!.last_error === null && jobState(db, "j3")!.last_success_at !== null, "the next day it runs again, and succeeds");
  d.stop();
  db.close();
  clock = DAY1;
}

// ---- a crash mid-run: the day stays claimed (no success), so a restart doesn't rerun it; the next day does
{
  const db = open();
  ok(claimDay(db, "j4", "2026-11-17", DAY1), "(the claim a crashed run left)");
  let runs = 0;
  const d = startDaily(db, "j4", async () => void runs++, { hourUtc: 0, everyMs: 3_600_000, now });
  await d.tick();
  ok(runs === 0 && jobState(db, "j4")!.last_success_at === null, "after a crash mid-run, a restart that day doesn't run it again (attempt without success, reported)");
  clock = DAY2;
  await d.tick();
  ok(runs === 1, "the next day it runs");
  d.stop();
  db.close();
  clock = DAY1;
}

// ---- two timers at once (two processes on one database): one run
{
  let runs = 0;
  const a = open(), b = open();
  const da = startDaily(a, "j5", async () => void runs++, { hourUtc: 0, everyMs: 3_600_000, now });
  const db2 = startDaily(b, "j5", async () => void runs++, { hourUtc: 0, everyMs: 3_600_000, now });
  await Promise.all([da.tick(), db2.tick(), da.tick(), db2.tick()]);
  ok(runs === 1, `two timers on one database: one run (${runs})`);
  da.stop();
  db2.stop();
  a.close();
  b.close();
}

// ---- a run that outlasts its day: the next day's tick doesn't start another while it runs
{
  let runs = 0, release!: () => void;
  const db = open();
  const logs: string[] = [];
  const d = startDaily(db, "j6", async () => {
    runs++;
    await new Promise<void>((r) => (release = r));
  }, { hourUtc: 0, everyMs: 3_600_000, now, log: (m) => logs.push(m) });
  const first = d.tick();
  await Bun.sleep(10);
  clock = DAY2;
  await d.tick();
  ok(runs === 1 && logs.some((l) => l.includes("still going")), "a run still going the next day: no second run, and it says so");
  release();
  await first;
  // (the run that was going settles: the server's own first tick started it, not `first`)
  await Bun.sleep(10);
  void d.tick();
  await Bun.sleep(10);
  ok(runs === 2, "once it ends, the next day's run starts");
  release();
  await Bun.sleep(10);
  d.stop();
  db.close();
  clock = DAY1;
}

// ---- its record locked for a moment: said, the server goes on, and the next check runs the day's job
{
  let runs = 0;
  const db = open(), other = open();
  db.exec("PRAGMA busy_timeout = 20");
  other.exec("BEGIN IMMEDIATE");
  const logs: string[] = [], left: unknown[] = [];
  const onLeft = (e: unknown) => void left.push(e);
  process.on("unhandledRejection", onLeft);
  const d = startDaily(db, "j7", async () => void runs++, { hourUtc: 0, everyMs: 50, now, log: (m) => logs.push(m) });
  await Bun.sleep(150);
  const locked = runs;
  other.exec("ROLLBACK");
  await Bun.sleep(150);
  process.off("unhandledRejection", onLeft);
  ok(locked === 0 && left.length === 0 && logs.some((l) => /looked at again/.test(l) && /lock/.test(l)), `a locked record: said, no error left to itself (${left.length} left: ${String(left[0])})`);
  ok(runs === 1, `…and the job runs once the lock is gone (${runs})`);
  d.stop();
  db.close();
  other.close();
}
void recordResult;

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
