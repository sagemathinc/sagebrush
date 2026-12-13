// The bench's own checks: the driver counts every shard, fails on a failed shard or a server that dies, refuses data
// directories it must not empty, and the restore timer refuses targets it must not touch and makes every name it
// creates durable, including after its checks rewrite a database copied in a crash state.  Run before any capacity run.
//   bun web/cloud/portable/bench/selftest.ts <new or empty dir> <path to the fsync-counting shim (test/fsync-fail.c, built)>

import { spawn, spawnSync } from "node:child_process";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [root0, shim] = process.argv.slice(2);
const root = resolve(root0);
if (existsSync(root) && readdirSync(root).length > 0) throw new Error(`selftest: ${root} is not empty`);
mkdirSync(root, { recursive: true });
const here = import.meta.dir;
const check = (cond: unknown, what: string, ev: unknown) => {
  if (!cond) {
    console.log(JSON.stringify({ ok: false, failed: what, evidence: ev }));
    process.exit(1);
  }
};
const parse = (stdout: string) => stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
const step = (dir: string, users: number, shards: number, env: Record<string, string> = {}, more: string[] = []) => {
  const r = spawnSync(process.execPath, [join(here, "run.ts"), dir, "--users", String(users), "--profile", "active", "--duration", "4", "--warmup", "2", "--interval", "2", "--shards", String(shards), ...more], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 90_000 });
  const lines = parse(r.stdout ?? "");
  return { code: r.status, signal: r.signal, summary: lines.find((l) => l.phase === "summary"), intervals: lines.filter((l) => l.phase === "interval"), failed: lines.find((l) => l.phase === "failed") };
};
const out: Record<string, unknown> = {};

// ---- the driver
const a = step(join(root, "s-4-2"), 4, 2);
check(a.code === 0 && a.summary?.users === 4 && a.intervals.length === 2 && a.intervals.every((i) => i.shards === 2 && i.users === 4) && a.intervals.reduce((n, i) => n + i.ackMs.n, 0) > 0, "4 users on 2 shards are all counted", a);
check(a.intervals.every((i) => i.driver.cpuPct.length === 2 && i.driver.rssMB.every((m: number) => m > 0) && i.offeredPerSec >= 0) && a.summary.driverMaxRssMB > 0, "the generator's CPU, RSS and offered load are reported per shard", a.intervals);
check(a.summary.parentDriver?.peakRssMB > 0 && a.summary.parentDriver.maxCpuPct !== null && a.intervals.some((i) => i.driver.parent?.rssMB > 0), "the parent driver's CPU and RSS are reported", a.summary);
out.fourOnTwo = { users: a.summary.users, parentDriver: a.summary.parentDriver, intervals: a.intervals.map((i) => ({ users: i.users, acks: i.ackMs.n, offeredPerSec: i.offeredPerSec, driver: i.driver })) };
const b = step(join(root, "s-5-2"), 5, 2);
check(b.code === 0 && b.summary?.users === 5, "5 users on 2 shards are all counted", b);
out.fiveOnTwo = { users: b.summary.users };
const c = step(join(root, "s-fail"), 4, 2, { SB_LOAD_FAIL_SHARD: "1" });
check(c.code !== 0 && !c.summary && /load shard 1 exited 3/.test(c.failed?.why ?? ""), "a failed shard fails the step", c);
out.failedShard = c.failed;
const t0 = performance.now();
const d = step(join(root, "s-server-dies"), 4, 2, { SB_SERVER_EXIT_AFTER_READY_MS: "3000" });
check(d.signal === null && d.code === 1 && !d.summary && /server exited 9 before the step ended/.test(d.failed?.why ?? ""), "a server that dies after ready fails the step, without hanging", d);
out.serverDies = { why: d.failed.why, ms: Math.round(performance.now() - t0) };
// (the readiness timeout: a step lasting well past it still passes (the timer is cleared once ready), and a server
// whose ready line comes after it fails the step)
const r1 = step(join(root, "s-ready"), 2, 1, {}, ["--ready-timeout", "2"]);
check(r1.code === 0 && r1.summary?.users === 2, "a step longer than the readiness timeout passes", r1);
const r2 = step(join(root, "s-late"), 2, 1, { SB_SERVER_READY_DELAY_MS: "4000" }, ["--ready-timeout", "1"]);
check(r2.code === 1 && /server not ready in 1 s/.test(r2.failed?.why ?? ""), "a server not ready in time fails the step", r2);
await Bun.sleep(4500);
check(!spawnSync("pgrep", ["-f", join(root, "s-late")]).stdout.toString().trim(), "a failed step leaves no server behind", r2);
out.readiness = { longStep: "pass", late: r2.failed.why };
// (a step directory reused: run.ts marked it, so it may empty it again)
check(step(join(root, "s-4-2"), 2, 1).code === 0, "a marked step directory is reused", null);
// (refusals: an unmarked directory with something in it, and one holding the bench's code; nothing is touched)
const theirs = join(root, "theirs");
mkdirSync(theirs);
writeFileSync(join(theirs, "keep.txt"), "mine");
const e = step(theirs, 2, 1);
check(e.code === 1 && /not empty and not a bench scratch directory/.test(e.failed?.why ?? "") && readFileSync(join(theirs, "keep.txt"), "utf8") === "mine", "run.ts refuses an unmarked non-empty directory and leaves it", e);
const f = step(resolve(here, ".."), 2, 1);
check(f.code === 1 && /holds the bench/.test(f.failed?.why ?? "") && existsSync(join(here, "run.ts")), "run.ts refuses a directory holding the bench", f);
out.runRefusals = [e.failed.why, f.failed.why];

// ---- the restore timer
const restore = (src: string, dst: string, trace?: string) => {
  const r = spawnSync(process.execPath, [join(here, "restore-time.ts"), src, dst], { encoding: "utf8", env: { ...process.env, LD_PRELOAD: shim, SB_FSYNC_COUNT_FILE: join(root, "fsync-count"), ...(trace ? { SB_FSYNC_TRACE_FILE: trace } : {}) } });
  const last = (r.stdout ?? "").trim().split("\n").at(-1) ?? "";
  return { code: r.status, res: last.startsWith("{") ? JSON.parse(last) : null, stderr: (r.stderr ?? "").slice(-300) };
};
const src = join(root, "src");
for (const x of ["a/b", "a/c/d", "e"]) mkdirSync(join(src, x), { recursive: true });
for (const x of ["a/b/x.bin", "a/c/d/y.bin", "e/z.bin", "top.bin"]) writeFileSync(join(src, x), "x".repeat(100));
// (the target's parent exists, the target doesn't: every directory made and the parent gaining its name are fsynced)
const parent = join(root, "deep");
mkdirSync(parent);
rmSync(join(root, "fsync-count"), { force: true });
const trace = join(root, "trace");
const g = restore(src, join(parent, "restored"), trace);
const fsyncs = statSync(join(root, "fsync-count")).size;
const synced = readFileSync(trace, "utf8").split("\n").filter((l) => l.startsWith("F ")).map((l) => l.slice(2));
const want = ["", "/a", "/a/b", "/a/c", "/a/c/d", "/e"].map((x) => join(parent, "restored") + x).concat(parent);
check(g.code === 0 && g.res.directoriesSynced === 7 && fsyncs === g.res.files + g.res.directoriesSynced && want.every((w) => synced.includes(w)), "restore fsyncs every file, every directory it made and the target's parent, by path", { g, fsyncs, synced });
out.restore = { files: g.res.files, directoriesSynced: g.res.directoriesSynced, fsyncs, parentSynced: synced.includes(parent) };
// (refusals: a target with something in it, overlapping the source either way, or with no parent; nothing is touched)
const h1 = restore(src, theirs);
const h2 = restore(src, join(src, "a/inside"));
const h3 = restore(join(src, "a"), src);
const h4 = restore(src, join(root, "missing/restored"));
check(h1.code !== 0 && /not empty/.test(h1.stderr) && readFileSync(join(theirs, "keep.txt"), "utf8") === "mine", "restore refuses a non-empty target and leaves it", h1);
check(h2.code !== 0 && /overlap/.test(h2.stderr) && !existsSync(join(src, "a/inside")), "restore refuses a target inside the source", h2);
check(h3.code !== 0 && /overlap/.test(h3.stderr) && existsSync(join(src, "top.bin")), "restore refuses a source inside the target", h3);
check(h4.code !== 0 && /does not exist/.test(h4.stderr) && !existsSync(join(root, "missing")), "restore refuses a target without a parent", h4);
out.restoreRefusals = 4;
// (a database copied in a crash state: WAL frames not checkpointed, -wal and -shm present.  The check checkpoints
// and removes them; after the last removal, the database and its directory are fsynced again)
const crash = join(root, "crash");
mkdirSync(crash);
const writer = spawn(process.execPath, ["-e", `
  const { Database } = require("bun:sqlite");
  const db = new Database(${JSON.stringify(join(crash, "x.sqlite"))});
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE t(v); INSERT INTO t VALUES ('crash-row');");
  process.kill(process.pid, "SIGKILL");`], { stdio: "inherit" });
await new Promise((r) => writer.once("exit", r));
check(existsSync(join(crash, "x.sqlite-wal")) && statSync(join(crash, "x.sqlite-wal")).size > 0, "the crash-state source keeps its WAL", readdirSync(crash));
const trace2 = join(root, "trace2");
const dst2 = join(parent, "crash-restored");
const k = restore(crash, dst2, trace2);
const events = readFileSync(trace2, "utf8").split("\n").filter(Boolean);
const lastUnlink = events.findLastIndex((l) => l.startsWith("U "));
const after = events.slice(lastUnlink + 1);
const left = readdirSync(dst2);
const row = new Database(join(dst2, "x.sqlite"), { readonly: true }).query("SELECT v FROM t").get() as { v: string } | null;
check(k.code === 0 && k.res.quickCheckFailures === 0 && lastUnlink >= 0 && after.includes(`F ${join(dst2, "x.sqlite")}`) && after.includes(`F ${dst2}`) && after.includes(`F ${parent}`) && row?.v === "crash-row", "after the check removes the WAL, the database, its directory and the parent are fsynced again", { k, events, left });
out.crashWal = { removed: events.filter((l) => l.startsWith("U ")).map((l) => l.slice(l.lastIndexOf("/") + 1)), syncedAfter: after.length, left };

console.log(JSON.stringify({ ok: true, ...out }, null, 2));
rmSync(root, { recursive: true, force: true });
