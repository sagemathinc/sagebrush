#!/usr/bin/env node
// ci: checks.6 order=38
// `make test`'s own checks (scripts/test.mjs, scripts/bootstrap.sh, ci/toolchain.env, ci/test-tiers.json): the
// arguments, the tier's plan, the per-job statuses, the working-tree snapshot (a scratch repository), and that the
// toolchain pins agree with ci.yml's. No toolchain is installed and no job is run.
//   node scripts/test-make-test.mjs
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as T from "./test.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) failed++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };

// ---- the arguments
const d = T.parseArgs([], 32);
ok(d.tier === "fast" && d.lanes === 10 && d.retry && !d.keep && d.only === null, "defaults: the fast tier, one lane per 3 CPUs (10 on 32), retries on");
ok(T.parseArgs([], 2).lanes === 1 && T.parseArgs([], 64).lanes === 12, "lanes: at least 1, at most 12 by default");
ok(T.KEEP.includes("node_modules") && T.KEEP.includes("/engine/target") && T.KEEP.every((k) => !/dist|build|cli/.test(k)), "a job's fresh checkout keeps only the dependency and build caches, never a generated output");
const f = T.parseArgs(["--tier", "full", "--lanes", "3", "--only", "checks,engine-rust", "--no-retry", "--keep"], 32);
ok(f.tier === "full" && f.lanes === 3 && f.only.join() === "checks,engine-rust" && !f.retry && f.keep, "every argument read");
ok(T.parseArgs(["--tmp", "/data/t"], 32).tmpRoot === "/data/t", "--tmp names where the jobs' TMPDIRs go");
{
  // (the work directory owns every lane: never the shared temp by default; a link, or a directory others can write, is
  //  refused or made private)
  const w = mkdtempSync(join(tmpdir(), "make-test-work-"));
  try {
    const made = T.ownWorkDir(join(w, "a", "work"));
    ok((statSync(made).mode & 0o777) === 0o700, "the work directory is made 0700");
    mkdirSync(join(w, "open"), { mode: 0o777 });
    chmodSync(join(w, "open"), 0o777);
    T.ownWorkDir(join(w, "open"));
    ok((statSync(join(w, "open")).mode & 0o777) === 0o700, "a work directory of this account's that others could write is made 0700 before use");
    symlinkSync(join(w, "a"), join(w, "link"));
    ok(throws(() => T.ownWorkDir(join(w, "link"))), "a work directory that is a link is refused");
    const src = readFileSync(join(ROOT, "scripts/test.mjs"), "utf8");
    ok(!/a\.work \?\?= join\(tmpdir\(\)/.test(src) && /a\.work \?\?= join\(process\.env\.XDG_CACHE_HOME \|\| join\(homedir\(\), "\.cache"\)/.test(src) && /ownWorkDir\(a\.work\)/.test(src),
      "the default work directory is under the account's own cache, never the shared temp, and it's checked before use");
  } finally {
    rmSync(w, { recursive: true, force: true });
  }
}
{
  const e = T.withoutCaseFilters({ ONLY: "web-export", ONLY_TABS: "1", SKIP: "a", REPEAT: "3", ONLY_X: "kept", PATH: "/bin" });
  ok(Object.keys(e).join() === "ONLY_X,PATH", "a shell's test case filters (ONLY, ONLY_TABS, SKIP, REPEAT) never reach a job; other variables do");
  const read = spawnSync("git", ["grep", "-lE", `process\\.env\\.(${T.CASE_FILTERS.join("|")})\\b`, "--", "web", "test"], { cwd: ROOT, encoding: "utf8" }).stdout;
  ok(read.includes("web/workspace/test-workspace-sync-old.mjs"), "the filters scrubbed are ones the tests read");
  ok(!/\.\.\.process\.env, TMPDIR: tmp/.test(readFileSync(join(ROOT, "scripts/test.mjs"), "utf8")) && /\.\.\.withoutCaseFilters\(process\.env\), TMPDIR: tmp/.test(readFileSync(join(ROOT, "scripts/test.mjs"), "utf8")), "a lane's job env is built without them");
}
{
  // (one run at a time per work directory: a second would clean the first's live lanes)
  const w = mkdtempSync(join(tmpdir(), "make-test-lock-"));
  try {
    const release = T.lockWork(w, process.pid);
    ok(throws(() => T.lockWork(w, process.pid + 1)), "a second run in a work directory a live run holds is refused");
    release();
    const again = T.lockWork(w, 4242);
    ok(existsSync(join(w, "lock")), "once the first releases it, the lock is taken again");
    again();
    // (a dead run's lock: its pid is gone, so it's taken over)
    const dead = spawnSync(process.execPath, ["-e", "console.log(process.pid)"], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(w, "lock"), `${dead}\n`);
    const over = T.lockWork(w, process.pid);
    ok(readFileSync(join(w, "lock"), "utf8").trim() === String(process.pid), "a lock whose run is gone is taken over");
    over();
    ok(!existsSync(join(w, "lock")), "release removes the lock");
    // (two runs that both find the lock stale: the one that pauses after reading it finds the other's live lock when it
    //  resumes, and is refused; the other keeps its lock)
    writeFileSync(join(w, "lock"), `${dead}\n`);
    let slow = null;
    ok(throws(() => T.lockWork(w, 5001, { onStale: () => { slow = T.lockWork(w, process.pid); } })) && readFileSync(join(w, "lock"), "utf8").trim() === String(process.pid) && !existsSync(join(w, "lock.takeover")),
      "a run that read the lock as stale, then lost the takeover to another, is refused and leaves the other's lock alone");
    slow();
    // (release removes only the lock it holds)
    const mine = T.lockWork(w, 4243);
    writeFileSync(join(w, "lock"), `${process.pid}\n`);
    mine();
    ok(readFileSync(join(w, "lock"), "utf8").trim() === String(process.pid), "release leaves a lock another run holds");
    rmSync(join(w, "lock"));
    // (a holder this account can't signal (EPERM, another user's process: pid 1 here) is alive, never taken over)
    writeFileSync(join(w, "lock"), "1\n");
    ok(throws(() => T.lockWork(w, process.pid)) && readFileSync(join(w, "lock"), "utf8").trim() === "1", "a holder that can't be signalled (EPERM) counts as alive");
    rmSync(join(w, "lock"));
    // (a takeover a live run holds: refused, naming it; one a run killed holding it left: cleared, the lock taken over)
    writeFileSync(join(w, "lock"), `${dead}\n`);
    mkdirSync(join(w, "lock.takeover")); writeFileSync(join(w, "lock.takeover", String(process.ppid)), "");
    let msg = "";
    try { T.lockWork(w, process.pid); } catch (e) { msg = e.message; }
    ok(/lock\.takeover/.test(msg) && existsSync(join(w, "lock.takeover", String(process.ppid))), "a takeover in progress is refused, naming it, and left to its run");
    rmSync(join(w, "lock.takeover"), { recursive: true });
    mkdirSync(join(w, "lock.takeover")); writeFileSync(join(w, "lock.takeover", dead), "");
    const after = T.lockWork(w, process.pid);
    ok(readFileSync(join(w, "lock"), "utf8").trim() === String(process.pid) && !existsSync(join(w, "lock.takeover")), "a takeover left by a run killed holding it is cleared, and the stale lock taken over");
    after();
    // (what a run killed in a takeover left, its takeover and its staging files, goes when the next run starts)
    mkdirSync(join(w, "lock.takeover")); writeFileSync(join(w, `lock.takeover/${dead}.ab12`), "");
    writeFileSync(join(w, `lock.${dead}.ab12.tmp`), ""); writeFileSync(join(w, `lock.takeover.${process.ppid}.ab12.tmp`), "");
    T.lockWork(w, process.pid)();
    ok(readdirSync(w).filter((n) => n.startsWith("lock")).join() === `lock.takeover.${process.ppid}.ab12.tmp`, "a dead run's takeover and staging files are cleared when the next run takes the lock (a live run's are left)");
    rmSync(join(w, `lock.takeover.${process.ppid}.ab12.tmp`));
    // (a takeover file, an older version's: refused, naming it)
    writeFileSync(join(w, "lock"), `${dead}\n`);
    writeFileSync(join(w, "lock.takeover"), "9\n");
    msg = "";
    try { T.lockWork(w, process.pid); } catch (e) { msg = e.message; }
    ok(/lock\.takeover/.test(msg), "an older version's takeover file is refused, naming it");
    rmSync(join(w, "lock.takeover"));
    rmSync(join(w, "lock"));
    // (a lock read before its pid is in it, or one that isn't a pid: never taken for a dead run's)
    writeFileSync(join(w, "lock"), "");
    ok(throws(() => T.lockWork(w, process.pid)) && readFileSync(join(w, "lock"), "utf8") === "", "an empty lock (a run between creating it and writing its pid) is held, never taken over");
    writeFileSync(join(w, "lock"), "garbage\n");
    ok(throws(() => T.lockWork(w, process.pid)), "a lock that isn't a pid is never taken over");
    rmSync(join(w, "lock"));
    const whole = T.lockWork(w, process.pid);
    ok(readFileSync(join(w, "lock"), "utf8") === `${process.pid}\n` && readdirSync(w).every((n) => !n.endsWith(".tmp")), "a lock appears with its pid already in it, and leaves no temporary file");
    whole();
    const src = readFileSync(join(ROOT, "scripts/test.mjs"), "utf8");
    ok(/ownWorkDir\(a\.work\);\n  const release = lockWork\(a\.work\);\n  try \{\n    return await run\(a, now, t0\);\n  \} finally \{\n    release\(\);/.test(src), "main takes the lock before anything in the work directory, and releases it at the end");
  } finally {
    rmSync(w, { recursive: true, force: true });
  }
}
{
  // (a job passes only when its run ended whole: an interrupted matrix with its first shard passed is a failure)
  const pass = { failed: false, interrupted: null, unresolved: null, jobs: [{ name: "web-sync", ok: true, seconds: 60 }] };
  ok(T.jobRows("web-sync", pass, 0).every((r) => r.ok) && T.jobRows("web-sync", pass, 0).length === 1, "a whole run's passing rows pass");
  const cut = { failed: true, interrupted: "SIGTERM", unresolved: null, jobs: [{ name: "web-sync", ok: true, seconds: 60 }] };
  ok(T.jobRows("web-sync", cut, 1).some((r) => !r.ok), "shard 1 passed, shard 2 interrupted (SIGTERM): the job fails");
  ok(T.jobRows("web-sync", { ...pass, interrupted: "SIGTERM" }, 0).some((r) => !r.ok), "interrupted, even with exit 0: fails");
  ok(T.jobRows("web-sync", { ...pass, unresolved: "1 left" }, 0).some((r) => !r.ok), "processes left behind: fails");
  ok(T.jobRows("web-sync", { ...pass, failed: true }, 0).some((r) => !r.ok) && T.jobRows("web-sync", pass, "SIGKILL").some((r) => !r.ok) && T.jobRows("web-sync", { ...pass, failed: undefined }, 0).some((r) => !r.ok),
    "ci-local's own failed flag (true, or absent), or a killed ci-local: fails");
  ok(T.jobRows("web-sync", null, 1).length === 0 && T.jobRows("web-sync", { jobs: [] }, 1).length === 0, "no report, or no rows: nothing (the job is missing, so the run fails)");
  ok(T.jobRows("web-sync", { ...cut, jobs: [{ name: "web-sync", ok: false, seconds: 5 }] }, 1).length === 1, "a run that already has a failed row gets no extra one");
}
{
  // (the full tier is ci-local's --long, for the plan and for each job's run; the fast one never is)
  ok(T.listArgs("full").includes("--long") && !T.listArgs("fast").includes("--long"), "the full tier's plan is ci-local --list-json --long");
  ok(T.jobArgs("full", "web-sync", "/r.json").includes("--long") && !T.jobArgs("fast", "web-sync", "/r.json").includes("--long"), "and each of its jobs runs with --long (the long tier's matrix values)");
  const longPlan = spawnSync("python3", T.listArgs("full"), { cwd: ROOT, encoding: "utf8" });
  const shortPlan = spawnSync("python3", T.listArgs("fast"), { cwd: ROOT, encoding: "utf8" });
  const names = (r) => JSON.parse(r.stdout).jobs.map((j) => j.name);
  ok(names(longPlan).includes("export-controls") && names(longPlan).includes("lookalike-controls") && !names(shortPlan).includes("export-controls"),
    "this repository's full plan has the long tier's own jobs; the fast one doesn't");
  const runs = (r, n) => JSON.parse(r.stdout).jobs.find((j) => j.name === n)?.runs;
  ok(runs(longPlan, "web-sync") > runs(shortPlan, "web-sync") || runs(longPlan, "mpmath-suite") > runs(shortPlan, "mpmath-suite"), "and the long tier's matrix values (more web-sync or mpmath-suite runs)");
  // (--only a job this repository's ci-local skips: refused with ci-local's reason, in either tier)
  const realTiers = JSON.parse(readFileSync(join(ROOT, "ci", "test-tiers.json"), "utf8"));
  for (const [tier, r] of [["fast", shortPlan], ["full", longPlan]]) {
    let m = null;
    try { T.tierPlan(JSON.parse(r.stdout), realTiers, { tier, only: ["examples-census"], engine: "rebuilt" }); } catch (e) { m = e.message; }
    ok(/^--only: examples-census: ci-local skips it: .*only CI passes between jobs/.test(m ?? ""), `--only examples-census, ${tier} tier: ci-local's reason (${m})`);
  }
}
{
  // (per-combination units: a matrix job split, spread across lanes, and folded back into the job's status)
  const jobs = [{ name: "web-sync", runs: 4, timeout_minutes: 40 }, { name: "checks", runs: 1, timeout_minutes: 6 }];
  const u = T.splitUnits(jobs, true);
  ok(u.map((j) => j.name).join() === "web-sync#0,web-sync#1,web-sync#2,web-sync#3,checks" && u[0].timeout_minutes === 40 && u[0].runs === 1 && u[4].timeout_minutes === 6,
    "a job of 4 combinations is 4 units, each weighing the job's per-run minutes (as the whole job weighed runs times them); a job of one run stays whole");
  ok(JSON.stringify(T.unitRows("web-sync#2", [{ name: "web-sync", ok: false, seconds: 3 }])) === '[{"name":"web-sync#2","ok":false,"seconds":3}]' && T.unitRows("checks", [{ name: "checks", ok: true, seconds: 1 }])[0].name === "checks",
    "a unit's report rows take the unit's name; a whole job's keep theirs");
  const sum = T.summary({ tier: "fast", outcome: "fail", minutes: 9, lanes: 3, engine: "pinned", commit: "c".repeat(40), dirty: false, jobs: { "web-sync": { status: "fail", seconds: 60 } }, units: { "web-sync#0": { status: "pass", seconds: 30 }, "web-sync#1": { status: "fail", seconds: 30 } }, left: [], tails: {}, logs: {} });
  ok(/fail\s+web-sync#1/.test(sum) && !/web-sync#0/.test(sum), "the summary names a split job's units that didn't pass, and only those");
  ok(T.splitUnits(jobs, false) === jobs, "a ci-local without units: the jobs as they are");
  const lanes = T.planUnits(u, 3);
  ok(lanes.length === 3 && lanes.flatMap((l) => l.jobs).sort().join() === u.map((j) => j.name).sort().join() && lanes.filter((l) => l.jobs.some((n) => n.startsWith("web-sync#"))).length >= 2,
    `the units are packed across the lanes under their own names, web-sync's spread over more than one (${JSON.stringify(lanes.map((l) => l.jobs))})`);
  const st = { "web-sync#0": { status: "pass", seconds: 60 }, "web-sync#1": { status: "flaky", seconds: 60 }, "web-sync#2": { status: "pass", seconds: 60 }, checks: { status: "pass", seconds: 30 },
    "m#0": { status: "flaky", seconds: 1 }, "m#1": { status: "missing", seconds: 0 }, "n#0": { status: "missing", seconds: 0 }, "n#1": { status: "fail", seconds: 2 } };
  const j = T.byJob(st);
  ok(j["web-sync"].status === "flaky" && j["web-sync"].seconds === 180 && j.checks.status === "pass" && j.m.status === "missing" && j.n.status === "fail" && j.n.seconds === 2,
    "a job's status is its worst unit's (fail, then missing, then flaky), its seconds their sum");
  ok(T.baseOf("web-sync#3") === "web-sync" && T.baseOf("checks") === "checks", "a unit's job is the name before its #");
  const src = readFileSync(join(ROOT, "scripts/test.mjs"), "utf8");
  ok(/slot\(\(\) => lane\(a, i, s\.jobs, snap\.commit, port\(\)\)\)\.then\(\(x\) => \{\n    if \(a\.retry\) for \(const n of s\.jobs\) if \(statuses\(\[x\], \[n\]\)\[n\]\.status !== "pass"\)/.test(src) && /for \(const \[n, y\] of again\) if \(st\[n\]\.status !== "pass" && statuses\(\[y\], \[n\]\)\[n\]\.status === "pass"\) st\[n\]\.status = "flaky"/.test(src),
    "a job or unit that didn't pass (failed, or missing: an interrupted combination) is retried as soon as its lane ends; not passed, then passed, is flaky");
  {
    // (the retries' limiter: at most n at once, each started when a slot frees, every result delivered)
    const slot = T.limiter(2);
    let live = 0, peak = 0;
    const task = (v) => () => new Promise((r) => { live++; peak = Math.max(peak, live); setTimeout(() => { live--; r(v); }, 20); });
    const got = await Promise.all([1, 2, 3, 4, 5].map((v) => slot(task(v))));
    ok(got.join() === "1,2,3,4,5" && peak === 2, `at most 2 retries at once, every one run (peak ${peak}, ${got.join()})`);
    ok(/slot\(\(\) => lane\(a, `again\$\{\+\+tries\}-/.test(src) && /slot\(\(\) => lane\(a, i, s\.jobs/.test(src) && /const slot = limiter\(width\)/.test(src), "the lanes and the retries share one limiter of --lanes: never more than --lanes jobs at once");
    ok(/const p = slot\([^\n]*\n[^\n]*\n\s*p\.catch\(\(\) => \{\}\);\n\s*retries\.push\(p\);/.test(src), "a retry's setup error is held for the run (await Promise.all(retries)), never an unhandled rejection");
  }
  {
    // (a timing-calibrated job runs alone: apart from the packed lanes, after them and their retries, one at a time)
    const js = [{ name: "interrupt-matrix" }, { name: "checks" }, { name: "web-sync#0" }, { name: "web-sync#1" }];
    const sp = T.aloneSplit(js, ["interrupt-matrix", "web-sync"]);
    ok(sp.packed.map((j) => j.name).join() === "checks" && sp.alone.map((j) => j.name).join() === "interrupt-matrix,web-sync#0,web-sync#1" && T.aloneSplit(js).packed.length === 4,
      "aloneSplit: the alone jobs (and a split job's units) apart, the rest packed; none named, all packed");
    const lanesAt = src.indexOf("const results = await Promise.all(shards.map("), started = src.indexOf("const aloneRun = cores ? runAlone(cores.alone) : null;"), after = src.indexOf("const again = await Promise.all(retries);");
    ok(started > 0 && started < lanesAt && src.indexOf("cores ? await aloneRun : await runAlone(null)") > after && /const x = await lane\(a, `alone-[^\n]*, pin\)/.test(src) && /y = await lane\(a, `again\$\{\+\+tries\}-[^\n]*, pin\)/.test(src) && /if \(a\.retry && statuses\(\[x\], \[n\]\)\[n\]\.status !== "pass"\) \{/.test(src) && /aloneSplit\(jobs, tiers\.alone\)/.test(src),
      "the alone jobs start with the lanes on their reserved cores (or after every lane and retry without them), one at a time, their retries on the same cores");
    ok(/spawn\("taskset", \["-c", pin, TOOLS_PY, \.\.\.jobArgs/.test(src) && /spawnSync\("taskset", \["-a", "-p", "-c", cores\.packed, String\(process\.pid\)\]/.test(src) && /if \(cores && spawnSync[^\n]*\.status !== 0\) cores = null;/.test(src),
      "the job runs pinned to the alone cores; this process (and so every lane it starts) keeps to the rest, and a failed pin falls back to after the lanes");
    ok([0, 1, 499, 500, 999, 4194303].every((pid) => T.portBase(pid) >= 20000 && T.portBase(pid) < 32768) && /const port = portClaimer\(PORTS, portBase\(process\.pid\)\);/.test(src),
      "the lane ports start below Linux's ephemeral range (32768), by pid, and are claimed");
    {
      // (two runs never take the same port: each is claimed by a file of its own, with the run's pid; a dead run's is
      //  taken over; a port something already listens on is skipped)
      const dir = mkdtempSync(join(tmpdir(), "ports-"));
      const one = T.portClaimer(dir, 22000, { pid: process.pid, free: () => true }), two = T.portClaimer(dir, 22000, { pid: process.ppid, free: () => true });
      const a1 = [one(), one()], b1 = [two(), two()];
      ok(a1.join() === "22000,22001" && b1.join() === "22002,22003", `two concurrent runs from the same start take distinct ports (${a1} and ${b1})`);
      one.release();
      writeFileSync(join(dir, "22004"), "999999999");
      const three = T.portClaimer(dir, 22000, { pid: process.pid, free: (p) => p !== 22001 });
      const c1 = [three(), three(), three()];
      ok(c1.join() === "22000,22004,22005", `released ports are free again, a dead run's claim is taken over, a busy port skipped (${c1})`);
      ok(readFileSync(join(dir, "22005"), "utf8") === `${process.pid}\n` && readdirSync(dir).every((n) => !n.endsWith(".tmp")), "a claim appears with its pid already in it, and leaves no temporary file");
      // (a stale claim another run is already taking over is left to it: skipped, never claimed twice)
      const holding = (t, pid) => { mkdirSync(t); writeFileSync(join(t, String(pid)), ""); };
      writeFileSync(join(dir, "22006"), "999999999"); holding(join(dir, "22006.takeover"), process.ppid);
      const c2 = three();
      ok(c2 === 22007 && readFileSync(join(dir, "22006"), "utf8") === "999999999" && existsSync(join(dir, "22006.takeover", String(process.ppid))), `a stale claim under another run's takeover is skipped (${c2})`);
      // (a takeover its run died holding (#4128): cleared, and the stale claim taken over; one left empty, by a run
      //  killed between its release's two steps, too)
      writeFileSync(join(dir, "22008"), "999999999"); holding(join(dir, "22008.takeover"), 999999998);
      writeFileSync(join(dir, "22010"), "999999999"); mkdirSync(join(dir, "22010.takeover"));
      const four = T.portClaimer(dir, 22008, { pid: process.pid, free: (p) => p === 22008 || p === 22010 });
      const c3 = [four(), four()];
      ok(c3.join() === "22008,22010" && !existsSync(join(dir, "22008.takeover")) && !existsSync(join(dir, "22010.takeover")) && readFileSync(join(dir, "22008"), "utf8") === `${process.pid}\n`,
        `a dead run's takeover, or an empty one, is cleared and its port taken over (${c3})`);
      // (an older version's takeover, a file: left, its port skipped (it may be a live run's, its pid not yet in it))
      writeFileSync(join(dir, "22012"), "999999999"); writeFileSync(join(dir, "22012.takeover"), "");
      const five = T.portClaimer(dir, 22012, { pid: process.pid, free: () => true });
      ok(five() === 22013 && existsSync(join(dir, "22012.takeover")), "an older version's takeover file is left, its port skipped");
      ok(/const held = owner !== null && !alive\(owner\) \? holdTakeover\(`\$\{f\}\.takeover`, pid\) : null;\n\s*if \(held\) \{\n\s*try \{ if \(readOwner\(f\) === owner\)/.test(src), "a takeover is exclusive and re-checks the claim's owner while held");
      // (the interleaving that made clearing a stale takeover unsafe: two runs both read it as the dead run's; one
      //  clears it and takes a fresh one; the other, clearing after, must not lose that fresh one)
      const t = join(dir, "22014.takeover");
      holding(t, 999999998);
      let fresh = null;
      const late = T.holdTakeover(t, process.pid, { onStale: (pids) => { if (pids.join() === "999999998") fresh = T.holdTakeover(t, process.ppid); } });
      ok(late === null && typeof fresh === "function" && readdirSync(t).length === 1 && readdirSync(t)[0].startsWith(`${process.ppid}.`), "a run clearing a stale takeover after another cleared it and took a fresh one leaves the fresh one, and doesn't get it");
      fresh();
      ok(!existsSync(t) && readdirSync(dir).every((n) => !n.endsWith(".tmp")), "a takeover's release removes it, and leaves no temporary file");
      // (the same, the fresh one's run having the dead run's pid, reused: its file is still a name of its own, never lost)
      const u = join(dir, "22016.takeover");
      holding(u, 999999998);
      let reused = null;
      const later = T.holdTakeover(u, process.pid, { onStale: (pids) => { if (pids.join() === "999999998") reused = T.holdTakeover(u, 999999998); } });
      ok(later === null && typeof reused === "function" && readdirSync(u).length === 1 && readdirSync(u)[0].startsWith("999999998."), "a fresh takeover by a run with the dead holder's pid is never cleared as the dead one's");
      reused();
      // (and an older version's takeover file made where the stale directory was, meanwhile: left, never an error)
      const v = join(dir, "22018.takeover");
      holding(v, 999999998);
      let raced = "unset", err = null;
      try { raced = T.holdTakeover(v, process.pid, { onStale: () => { rmSync(v, { recursive: true }); writeFileSync(v, ""); } }); } catch (e) { err = e; }
      ok(err === null && raced === null && readFileSync(v, "utf8") === "", `a stale takeover replaced by an older version's file meanwhile is left to it, without an error (${err?.code ?? "no error"})`);
      rmSync(v);
      // (what runs killed in a takeover left goes when the next run starts: the takeover of one killed after it removed
      //  the stale claim, before making its own; staging files (one a link to a published claim) and directories. A
      //  live run's staging file and an older version's takeover file are left)
      const sw = mkdtempSync(join(tmpdir(), "ports-sweep-")), D = 999999995;
      writeFileSync(join(sw, "22050"), `${D}\n`); fs.linkSync(join(sw, "22050"), join(sw, `22050.${D}.ab12.tmp`));
      holding(join(sw, "22052.takeover"), `${D}.cd34`);
      holding(join(sw, `22054.takeover.${D}.ef56.tmp`), `${D}.ef56`);
      writeFileSync(join(sw, `22056.${process.ppid}.ab12.tmp`), ""); writeFileSync(join(sw, "22058.takeover"), "");
      const six = T.portClaimer(sw, 22050, { pid: process.pid, free: () => true });
      const c6 = [six(), six()];
      six.release();
      ok(c6.join() === "22050,22051" && readdirSync(sw).sort().join() === `22056.${process.ppid}.ab12.tmp,22058.takeover`, `a dead run's takeover and staging files are cleared when the next run starts (${readdirSync(sw)})`);
      rmSync(sw, { recursive: true, force: true });
      // (a claim appears whole: a run killed between making its file and writing its pid leaves no claim, empty or not;
      //  every write in the directory fails right after creating its file. No write opens a file already there (a
      //  leftover link to a published claim, its pid reused, would be truncated))
      const kill = mkdtempSync(join(tmpdir(), "ports-kill-")), real = fs.writeFileSync;
      writeFileSync(join(kill, "22030"), `${process.pid}\n`); fs.linkSync(join(kill, "22030"), join(kill, `22030.${process.pid}.tmp`));
      let into = 0, died = false;
      fs.writeFileSync = (f, data, o) => { if (String(f).startsWith(`${kill}/`) && existsSync(f)) into++; return real(f, data, o); };
      syncBuiltinESMExports();
      try {
        const reuse = T.portClaimer(kill, 22030, { pid: process.pid, free: () => true });
        ok(reuse() === 22031 && into === 0 && readFileSync(join(kill, "22030"), "utf8") === `${process.pid}\n`, `a run with a killed run's pid, reused, writes into no file already there, its leftover link included (${into})`);
        reuse.release();
        for (const n of readdirSync(kill)) rmSync(join(kill, n));
        fs.writeFileSync = (f, data, o) => { if (!String(f).startsWith(`${kill}/`)) return real(f, data, o); real(f, "", o); throw new Error("killed"); };
        syncBuiltinESMExports();
        died = throws(() => T.portClaimer(kill, 22030, { pid: 999999997, free: () => true })());
      } finally {
        fs.writeFileSync = real;
        syncBuiltinESMExports();
      }
      ok(died && !existsSync(join(kill, "22030")) && T.portClaimer(kill, 22030, { free: () => true })() === 22030, "a run killed while making its claim leaves no claim (never an empty one), and the port stays free");
      rmSync(kill, { recursive: true, force: true });
      // (separate processes racing for one stale claim under a dead run's takeover, the only port free: exactly one
      //  gets it, each round; every run stays alive until all have tried, so none's claim is stale to the others: until
      //  its stdin ends, which this test's own end (or death) also does)
      const race = mkdtempSync(join(tmpdir(), "ports-race-"));
      const child = `const T = await import(${JSON.stringify(new URL("./test.mjs", import.meta.url).href)});
const { existsSync } = await import("node:fs"); const [dir, go] = process.argv.slice(1);
process.stdin.on("end", () => process.exit(0)); process.stdin.resume();
while (!existsSync(go)) await new Promise((r) => setTimeout(r, 2));
let got; try { got = T.portClaimer(dir, 22100, { free: (p) => p === 22100 })(); } catch { got = 0; }
console.log(got);`;
      const wins = [];
      for (let round = 0; round < 5; round++) {
        const ports = join(race, `r${round}`), go = join(race, `go${round}`);
        mkdirSync(ports, { mode: 0o700 });
        writeFileSync(join(ports, "22100"), "999999999"); holding(join(ports, "22100.takeover"), 999999998);
        const kids = Array.from({ length: 8 }, () => spawn(process.execPath, ["--input-type=module", "-e", child, ports, go], { stdio: ["pipe", "pipe", "inherit"] }));
        const said = kids.map((k) => new Promise((r) => { let out = ""; k.stdout.on("data", (b) => { out += b; if (out.includes("\n")) r(Number(out)); }); k.on("exit", () => r(Number(out) || -1)); }));
        const exited = kids.map((k) => new Promise((r) => k.on("exit", r)));
        writeFileSync(go, "");
        const got = await Promise.all(said);
        for (const k of kids) k.stdin.end();
        await Promise.all(exited);
        wins.push(got.filter((p) => p === 22100).length + (got.every((p) => p === 22100 || p === 0) ? 0 : 100));
      }
      ok(wins.every((n) => n === 1), `racing processes: exactly one takes the stale port each round (${wins})`);
      rmSync(race, { recursive: true, force: true });
      // (the directory is this account's own and private: a link, or another account's, is refused)
      const target = mkdtempSync(join(tmpdir(), "ports-target-")), link = join(tmpdir(), `ports-link-${process.pid}`);
      rmSync(link, { force: true }); symlinkSync(target, link);
      ok(throws(() => T.portClaimer(link, 22000, { free: () => true })) && readdirSync(target).length === 0, "a ports directory that is a link is refused, nothing written through it");
      const theirs = mkdtempSync(join(tmpdir(), "ports-theirs-"));
      ok(throws(() => T.portClaimer(theirs, 22000, { free: () => true, uid: (process.getuid?.() ?? 0) + 1 })), "a ports directory of another account is refused");
      const loose = mkdtempSync(join(tmpdir(), "ports-loose-")); chmodSync(loose, 0o755);
      T.portClaimer(loose, 22000, { free: () => true });
      ok((statSync(loose).mode & 0o077) === 0, "the ports directory is made private (0700)");
      ok(T.PORTS === `/tmp/sagebrush-make-test-ports-${process.getuid?.() ?? "user"}` && !/TMPDIR|XDG_RUNTIME_DIR|tmpdir\(\)/.test(src.slice(src.indexOf("export const PORTS"), src.indexOf("\n", src.indexOf("export const PORTS")))), `the ports directory is per account (${T.PORTS})`);
      for (const d of [target, theirs, loose]) rmSync(d, { recursive: true, force: true });
      rmSync(link, { force: true });
      rmSync(dir, { recursive: true, force: true });
    }
    ok(T.cpuList("0-3,8,10-11").join() === "0,1,2,3,8,10,11" && T.cpuList("5").join() === "5" && T.cpuList("3-1") === null && T.cpuList("a") === null && T.cpuList("") === null,
      "cpuList reads Linux's lists; a malformed one is null");
    const r32 = T.reserveCores(T.cpuList("0-31"));
    ok(r32.alone === "28,29,30,31" && r32.packed === T.cpuList("0-27").join() && T.reserveCores(T.cpuList("0-6")) === null && T.reserveCores(T.cpuList("0-7")).alone === "4,5,6,7" && T.reserveCores(null) === null,
      "reserveCores: the last 4 for the alone jobs, the rest the lanes'; none under 8 cores");
    // (whole cores: on 32 vCPUs where CPU i and i+16 share a core, the last 4 CPUs' cores are 12-15 and 28-31, all 8
    //  theirs; a core this process can't use whole is skipped, and too few whole cores give no reservation)
    const ht = (c) => [c % 16, (c % 16) + 16];
    const r = T.reserveCores(T.cpuList("0-31"), 4, ht);
    ok(r.alone === "14,15,30,31" && r.packed.split(",").length === 28 && !r.packed.split(",").some((c) => ["14", "15", "30", "31"].includes(c)),
      `reserveCores takes whole cores, no lane on a reserved CPU's sibling (${r.alone})`);
    ok(T.reserveCores(T.cpuList("0-15"), 4, ht) === null && T.reserveCores(T.cpuList("0-7"), 4, (c) => [c, c + 8]) === null, "no core wholly this process's gives no reservation (then after the lanes)");
    // (#4107: taskset -c 0-3,16-19,31 -> 31's sibling 15 isn't this process's: skip that core, take 3+19 and 2+18)
    const part = T.reserveCores(T.cpuList("0-3,16-19,31"), 4, ht);
    ok(part?.alone === "2,3,18,19" && part?.packed === "0,1,16,17,31", `a core not wholly this process's is skipped, the next whole ones reserved (${JSON.stringify(part)})`);
    ok(T.reserveCores(T.cpuList("0,16,26-31"), 4, ht) === null && T.reserveCores(T.cpuList("0-7"), 4, (c) => (c === 7 ? null : c === 6 ? [5] : [c])).alone === "2,3,4,5",
      "too few whole cores after the skipped ones give no reservation; a malformed core is skipped too");
    ok(/if \(alone\.length && a\.lanes >= 2 && process\.platform === "linux"\)/.test(src) && /const width = cores \? a\.lanes - 1 : a\.lanes;/.test(src) && /planUnits\(packed, width\)/.test(src) && /const slot = limiter\(width\);/.test(src),
      "the alone job takes one of the --lanes slots: the packed lanes and their retries share the other --lanes - 1, and --lanes 1 never reserves (then after the lanes)");
    ok(/reserveCores\(cpuList\([^\n]*\), 4, siblingsOf\)/.test(src) && /thread_siblings_list/.test(src), "the run reserves by /sys's thread siblings");
    // (an alone job's result is folded in like a lane's: a failing alone job fails the run)
    ok(/for \(const \[n, x, y\] of cores \? await aloneRun : await runAlone\(null\)\) \{\n    shards\.push\(\{ jobs: \[n\] \}\); results\.push\(x\);/.test(src) && src.indexOf("const names = shards.flatMap((s) => s.jobs);") > src.indexOf("shards.push({ jobs: [n] }); results.push(x);"),
      "each alone job's result joins the lanes' before the run's statuses are read");
    const tf = JSON.parse(readFileSync(join(ROOT, "ci/test-tiers.json"), "utf8")), lg = readFileSync(join(ROOT, "ci/test-ledger.md"), "utf8");
    ok(tf.alone?.includes("interrupt-matrix") && tf.alone.every((n) => lg.includes(`job \`${n}\``) && lg.includes("`alone`")), "interrupt-matrix runs alone, with its line in ci/test-ledger.md");
  }
  ok(/again\$\{\+\+tries\}-\$\{n\.replace\("#", "-"\)\}/.test(src) && /setupPython\?\.has\(baseOf\(job\)\)/.test(src) && /tailOf\(logs\[n\], baseOf\(n\)/.test(src),
    "a unit's retry lane is numbered (sample#0 and a job sample-0 never share one) and named so the cleanup finds it; its venv and its failure tail go by its job");
  ok(/if \(baseOf\(job\) === "engine-wasm"\) step\("the pinned engine/.test(src), "an engine-wasm unit builds over the pinned engine, as the whole job does");
  ok(/const ar = planTree\(ROOT, snap\.commit, planDir/.test(src) && /spawnSync\("python3", listArgs\(a\.tier\), \{ cwd: planDir/.test(src) && src.indexOf("const snap = snapshot(ROOT);") < src.indexOf("const planDir"),
    "the plan is the snapshot's own (ci-local run in the snapshot's tree): an edit after the snapshot never changes the units");
  {
    // (the plan's tree is every tracked file of the commit, export-ignore'd ones included; the repository's own index
    //  and work tree untouched)
    const repo = mkdtempSync(join(tmpdir(), "plantree-")), out = mkdtempSync(join(tmpdir(), "plantree-out-"));
    const g = (...args) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: repo, encoding: "utf8" });
    g("init", "-q"); mkdirSync(join(repo, ".github", "workflows"), { recursive: true });
    writeFileSync(join(repo, ".github", "workflows", "ci.yml"), "jobs: {}\n"); writeFileSync(join(repo, ".gitattributes"), ".github/workflows/ci.yml export-ignore\n");
    g("add", "-A"); g("commit", "-qm", "c");
    const commit = g("rev-parse", "HEAD").stdout.trim();
    writeFileSync(join(repo, ".github", "workflows", "ci.yml"), "edited after\n");
    // (and, after the commit, a smudge filter set on the workflow in the work tree: a checkout would run it)
    writeFileSync(join(repo, ".gitattributes"), ".github/workflows/ci.yml export-ignore filter=drop\n");
    g("config", "filter.drop.smudge", "sed s/jobs/gone/"); g("config", "filter.drop.required", "true");
    const r = T.planTree(repo, commit, out);
    const wf = join(out, ".github", "workflows", "ci.yml");
    ok(r.status === 0 && existsSync(wf) && readFileSync(wf, "utf8") === "jobs: {}\n" && g("status", "--porcelain").stdout.split("\n").filter(Boolean).map((l) => l.trim()).sort().join() === "M .gitattributes,M .github/workflows/ci.yml",
      "planTree writes the commit's tree as committed: an export-ignore'd workflow included, no filter the work tree set after it run; the repository untouched");
    for (const d of [repo, out]) rmSync(d, { recursive: true, force: true });
  }
  {
    // (paths kept as their bytes: two names differing in a non-UTF-8 byte stay two files, and a link to one reads it;
    //  an executable stays executable)
    const repo = mkdtempSync(join(tmpdir(), "plantree-b-")), out = mkdtempSync(join(tmpdir(), "plantree-bo-"));
    const g = (...args) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: repo, encoding: "utf8" });
    g("init", "-q");
    const fe = Buffer.concat([Buffer.from(repo + "/a"), Buffer.from([0xfe])]), ff = Buffer.concat([Buffer.from(repo + "/a"), Buffer.from([0xff])]);
    writeFileSync(fe, "first\n"); writeFileSync(ff, "second\n"); symlinkSync(Buffer.from([0x61, 0xfe]), join(repo, "link"));
    writeFileSync(join(repo, "run.sh"), "#!/bin/sh\n"); chmodSync(join(repo, "run.sh"), 0o755);
    g("add", "-A"); g("commit", "-qm", "c");
    const r = T.planTree(repo, g("rev-parse", "HEAD").stdout.trim(), out);
    ok(r.status === 0 && readFileSync(join(out, "link"), "utf8") === "first\n" && readFileSync(Buffer.concat([Buffer.from(out + "/a"), Buffer.from([0xff])]), "utf8") === "second\n" && (statSync(join(out, "run.sh")).mode & 0o111) !== 0,
      "planTree keeps paths as bytes (a\\xfe and a\\xff two files, the link reads the first) and the exec bit");
    for (const d of [repo, out]) rmSync(d, { recursive: true, force: true });
  }
  {
    // (a job named like an Object property; seconds summed, then rounded once)
    const st = T.statuses([{ jobs: [{ name: "constructor#0", ok: true, seconds: 2 }, { name: "constructor#1", ok: true, seconds: 1 }] }], ["constructor#0", "constructor#1"]);
    const jobs = T.rounded(T.byJob(st));
    ok(jobs.constructor?.status === "pass" && jobs.constructor.seconds === 3 && Object.keys(jobs).join() === "constructor" && /pass\s+0\.1 min\s+constructor/.test(T.summary({ tier: "fast", outcome: "pass", minutes: 1, lanes: 1, engine: "pinned", commit: "c".repeat(40), dirty: false, jobs, units: T.rounded(st), left: [], tails: {}, logs: {} })),
      "a job named constructor: its status and seconds, and the summary");
    const five = T.statuses([{ jobs: [0, 1, 2, 3, 4].map((i) => ({ name: `s#${i}`, ok: true, seconds: 0.29 })) }], [0, 1, 2, 3, 4].map((i) => `s#${i}`));
    ok(T.rounded(T.byJob(five)).s.seconds === 1, `a job's seconds are its units' summed, then rounded (5 x 0.29 s -> ${T.rounded(T.byJob(five)).s.seconds})`);
    const pu = T.planUnits(T.splitUnits([{ name: "sample", runs: 2, timeout_minutes: 8 }], true), 2);
    ok(pu.every((l) => !l.runs || Object.keys(l.runs).every((k) => l.jobs.includes(k))), `a lane's runs are keyed by its units' names (${JSON.stringify(pu.map((l) => l.runs))})`);
  }
  ok(/splitUnits\(whole, planned\.units === true\)/.test(src) && /planUnits\(packed, width\)/.test(src) && /jobs: rounded\(byJob\(st\)\), units: rounded\(st\)/.test(src) && /unitRows\(job, jobRows\(job, rep, code\)\)/.test(src),
    "the run splits the plan into units when ci-local takes them, packs them, names their rows, and folds them into the report");
}
for (const bad of [["--tmp"], ["--tier", "slow"], ["--lanes", "0"], ["--lanes", "17"], ["--only", "Bad_Job"], ["--only", "a,,b"], ["--frobnicate"], ["--work"]])
  ok(throws(() => T.parseArgs(bad, 32)), `refused: ${bad.join(" ")}`);

// ---- the tier's plan
const plan = { jobs: [
  { name: "checks", runs: 1, timeout_minutes: 30 }, { name: "web-browser", runs: 1, timeout_minutes: 60 },
  { name: "engine-wasm", runs: 1, timeout_minutes: 20 }, { name: "examples-census", runs: 1, timeout_minutes: 10 },
  { name: "node-tests", runs: 2, timeout_minutes: 40 },
] };
const tiers = { full_only: ["web-browser"], minutes: { checks: 3.6, "node-tests": 13.8 } };
const fast = T.tierPlan(plan, tiers, { tier: "fast", only: null, engine: "pinned" });
ok(fast.jobs.map((j) => j.name).join() === "checks,node-tests", `fast, pinned engine: no full_only job, no engine-wasm, no job that can't run alone (${fast.jobs.map((j) => j.name)})`);
ok(fast.left.join() === "web-browser,engine-wasm,examples-census", "the jobs left out are named");
ok(fast.jobs[0].timeout_minutes === 3.6 && fast.jobs[1].timeout_minutes === 13.8, "measured minutes weigh the lanes");
const full = T.tierPlan(plan, tiers, { tier: "full", only: null, engine: "rebuilt" });
ok(full.jobs.map((j) => j.name).join() === "checks,web-browser,engine-wasm,node-tests", "full, engine rebuilt: every job, engine-wasm included");
ok(T.tierPlan(plan, tiers, { tier: "full", only: null, engine: "pinned", elsewhere: ["checks"] }).jobs.every((j) => j.name !== "checks"), "a job of another platform's runner isn't planned");
const labels = { "engine-nd-neon": "macos-15", "windows-smoke": "windows-latest" };
ok(T.otherPlatform(labels, "linux").join() === "engine-nd-neon,windows-smoke" && T.otherPlatform(labels, "darwin").join() === "windows-smoke", "macos-* jobs run only on macOS, windows-* never");
ok(T.tierPlan(plan, tiers, { tier: "fast", only: ["web-browser"], engine: "pinned" }).jobs.map((j) => j.name).join() === "web-browser", "--only picks a job of any tier");
{
  // (an --only name that won't run is refused, naming it and why: never a run of no job, which crashed on its lanes'
  //  results, or of fewer jobs than named)
  const refusal = (opts) => { try { T.tierPlan(plan, tiers, opts); return null; } catch (e) { return e.message; } };
  const none = refusal({ tier: "fast", only: ["nonexistent"], engine: "pinned" });
  ok(none === "--only: nonexistent: no such job in ci.yml's fast plan", `an unknown job: refused (${none})`);
  ok(refusal({ tier: "full", only: ["nonexistent"], engine: "rebuilt" }) === "--only: nonexistent: no such job in ci.yml's full plan", "an unknown job of the full tier: refused");
  const some = refusal({ tier: "fast", only: ["checks", "nonexistent", "nonexistent"], engine: "pinned" });
  ok(some === "--only: nonexistent: no such job in ci.yml's fast plan", `a known job beside an unknown one: refused, the unknown one named once (${some})`);
  {
    // (a job ci-local's plan skips, as --list-json gives it (in skipped, never in jobs): refused with ci-local's own
    //  reason, in either tier; a long-tier job in the fast tier points at --tier full)
    const skipping = { ...plan, skipped: [
      { name: "examples-census", why: "the census of the examples jobs' runs: their artifacts, which only CI passes between jobs" },
      { name: "export-controls", why: "the long tier's: the export's controls, scale test and campaign check (run with --long)" },
    ] };
    skipping.jobs = plan.jobs.filter((j) => j.name !== "examples-census");
    const skip = (opts) => { try { T.tierPlan(skipping, tiers, opts); return null; } catch (e) { return e.message; } };
    for (const [tier, engine] of [["fast", "pinned"], ["full", "rebuilt"]]) {
      const m = skip({ tier, only: ["examples-census"], engine });
      ok(m === "--only: examples-census: ci-local skips it: the census of the examples jobs' runs: their artifacts, which only CI passes between jobs", `a job ci-local skips, ${tier} tier: refused with its reason (${m})`);
    }
    const long = skip({ tier: "fast", only: ["export-controls"], engine: "pinned" });
    ok(/^--only: export-controls: ci-local skips it: the long tier's: .*\(run with --tier full\)$/.test(long ?? ""), `a long-tier job in the fast tier: refused, pointing at --tier full (${long})`);
  }
  ok(/examples-census: it reads another job's artifacts/.test(refusal({ tier: "full", only: ["examples-census"], engine: "rebuilt" }) ?? ""), "a job that can't run alone: refused, saying why");
  ok(/checks: it runs only on another platform's runner/.test(refusal({ tier: "full", only: ["checks"], engine: "rebuilt", elsewhere: ["checks"] }) ?? ""), "a job of another platform: refused, saying why");
  const pinned = refusal({ tier: "fast", only: ["engine-wasm", "checks"], engine: "pinned" });
  ok(/^--only: engine-wasm: the engine is the pinned one/.test(pinned ?? ""), `engine-wasm with the pinned engine: refused, saying why (${pinned})`);
  ok(T.tierPlan(plan, tiers, { tier: "full", only: ["engine-wasm"], engine: "rebuilt" }).jobs.map((j) => j.name).join() === "engine-wasm", "engine-wasm with the engine rebuilt: planned");
  ok(refusal({ tier: "fast", only: null, engine: "pinned" }) === null, "the fast tier with jobs: no refusal");
  ok(throws(() => T.tierPlan({ jobs: [] }, tiers, { tier: "fast", only: null, engine: "pinned" })), "a plan of no job at all: refused");
  ok(throws(() => T.tierPlan({ jobs: [{ name: "web-browser", runs: 1, timeout_minutes: 60 }] }, tiers, { tier: "fast", only: null, engine: "pinned" })), "a tier whose every job is left out: refused");
  ok(/results\.length && results\.every\(/.test(readFileSync(join(ROOT, "scripts/test.mjs"), "utf8")), "no lane at all is never read as every lane's setup error");
}

// ---- per-job statuses: a failed run fails its job, a job with no run is missing
const st = T.statuses([{ jobs: [{ name: "a", ok: true, seconds: 5 }, { name: "b", ok: true, seconds: 1 }, { name: "b", ok: false, seconds: 2 }] }, { jobs: [] }], ["a", "b", "c"]);
ok(st.a.status === "pass" && st.b.status === "fail" && st.b.seconds === 3 && st.c.status === "missing", "pass, fail (one matrix run failed), missing");
ok(T.statuses([null], ["a"]).a.status === "missing", "a lane with no result: its jobs are missing");

// ---- the snapshot: the working tree as a commit, your index untouched
const dir = mkdtempSync(join(tmpdir(), "make-test-"));
try {
  const g = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@invalid" } });
  g("init", "-q"); writeFileSync(join(dir, "a.txt"), "1\n"); writeFileSync(join(dir, ".gitignore"), "ignored.txt\n");
  g("add", "."); g("commit", "-q", "-m", "one");
  const head = g("rev-parse", "HEAD").stdout.trim();
  const clean = T.snapshot(dir);
  ok(clean.commit === head && !clean.dirty, "a clean tree: HEAD itself");
  writeFileSync(join(dir, "a.txt"), "2\n"); writeFileSync(join(dir, "new.txt"), "n\n"); writeFileSync(join(dir, "ignored.txt"), "i\n");
  g("add", "a.txt");
  const indexBefore = g("diff", "--cached", "--name-only").stdout;
  const s = T.snapshot(dir);
  ok(s.dirty && s.commit !== head && g("rev-parse", `${s.commit}^`).stdout.trim() === head, "a changed tree: a new commit whose parent is HEAD");
  ok(g("show", `${s.commit}:a.txt`).stdout === "2\n" && g("show", `${s.commit}:new.txt`).stdout === "n\n", "changed and untracked files are in it");
  ok(g("cat-file", "-e", `${s.commit}:ignored.txt`).status !== 0, "ignored files are not");
  ok(g("diff", "--cached", "--name-only").stdout === indexBefore && g("status", "--porcelain").stdout.includes("?? new.txt"), "your index and working tree are untouched");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// ---- the pins agree with ci.yml, engine/rust-toolchain.toml and the bake
const pins = Object.fromEntries(readFileSync(join(ROOT, "ci/toolchain.env"), "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split("=")));
const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
ok(readFileSync(join(ROOT, ".node-version"), "utf8") === `${pins.NODE_VERSION}\n` && ci.includes("node-version-file: .node-version") && !ci.includes("node-version:"), `node ${pins.NODE_VERSION} is ci.yml's (the repository's .node-version)`);
ok(ci.includes(`bun-version: "${pins.BUN_VERSION}"`), `bun ${pins.BUN_VERSION} is ci.yml's`);
ok(ci.includes(`python-version: "${pins.PYTHON_VERSION}"`), `python ${pins.PYTHON_VERSION} is ci.yml's`);
ok(ci.includes(`PLAYWRIGHT_VERSION: "${pins.PLAYWRIGHT_VERSION}"`), `playwright ${pins.PLAYWRIGHT_VERSION} is ci.yml's`);
ok(ci.includes(`toolchain: "${pins.RUST_TOOLCHAIN}"`) && readFileSync(join(ROOT, "engine/rust-toolchain.toml"), "utf8").includes(`channel = "${pins.RUST_TOOLCHAIN}"`), `rust ${pins.RUST_TOOLCHAIN} is ci.yml's and engine/rust-toolchain.toml's`);
ok(/^version: 11$/m.test(ci.replace(/^ +/gm, "")) && pins.PNPM_VERSION.startsWith("11."), `pnpm ${pins.PNPM_VERSION} is in ci.yml's major (11)`);
const tierFile = JSON.parse(readFileSync(join(ROOT, "ci/test-tiers.json"), "utf8"));
const ledger = readFileSync(join(ROOT, "ci/test-ledger.md"), "utf8");
ok(tierFile.full_only.every((n) => ledger.includes(`job \`${n}\``)), "every full_only job has its line in ci/test-ledger.md");

// ---- ci-local's macOS mode (no subreaper): a step's leftover, orphaned to init as on macOS, is still found by its
// step's process group and ended at the job's end (run here on Linux with that mode forced)
const weak = spawnSync("python3", ["-I", "-c", `
import importlib.util, os, sys, time
spec = importlib.util.spec_from_file_location("cl", sys.argv[1]); cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
cl.WEAK = True
code, _ = cl.run_step("sleep 300 > /dev/null 2>&1 & echo $! > " + sys.argv[2], "/", dict(os.environ), 30)
left = int(open(sys.argv[2]).read())
time.sleep(0.3)
seen = left in cl.descendants()
found, still = cl.end_descendants(grace=2)
time.sleep(0.2)
alive = os.path.exists(f"/proc/{left}") and open(f"/proc/{left}/stat").read().split(") ")[1][0] != "Z"
print(code, seen, found >= 1, still == [], alive, len(cl.STEP_GROUPS))
`, join(ROOT, "scripts/ci-local.py"), join(tmpdir(), `make-test-weak-${process.pid}`)], { encoding: "utf8" });
ok(weak.stdout.trim() === "0 True True True False 1", `macOS mode: an orphaned leftover is found by its step's group and ended (${weak.stdout.trim()} ${weak.stderr.trim().split("\n").pop()})`);
rmSync(join(tmpdir(), `make-test-weak-${process.pid}`), { force: true });

// ---- ci-local's steps start as on CI: SIGINT and SIGQUIT at their defaults (this run's SIGINT ignored, as under
// `make test &`), umask 022; and a lane's port replaces ci.yml's fixed 8765, only as a whole number
const asci = spawnSync("python3", ["-I", "-c", `
import importlib.util, os, signal, sys
spec = importlib.util.spec_from_file_location("cl", sys.argv[1]); cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
signal.signal(signal.SIGINT, signal.SIG_IGN); os.umask(0o002)
out = sys.argv[2]
code, _ = cl.run_step("umask > " + out + "; awk '/^SigIgn/ {print $2}' /proc/self/status >> " + out, "/", dict(os.environ), 30)
um, ign = open(out).read().split()
os.environ["CI_LOCAL_PORT"] = "20001"
p = cl.lane_port("python3 web/serve.py 8765 & node scripts/wait-for-port.mjs 8765; SB_URL=http://127.0.0.1:8765/ x18765 87650")
os.environ["CI_LOCAL_PORT"] = "bad"
q = cl.lane_port("8765")
print(code, um, int(ign, 16) & 0b110 == 0, p, q, sep="|")
`, join(ROOT, "scripts/ci-local.py"), join(tmpdir(), `make-test-asci-${process.pid}`)], { encoding: "utf8" });
const [code, um, sigs, ported, bad] = asci.stdout.trim().split("|");
ok(code === "0" && um === "0022" && sigs === "True", `a step starts with umask 022 and SIGINT/SIGQUIT not ignored, whatever ci-local inherited (${asci.stdout.trim()} ${asci.stderr.trim().split("\n").pop()})`);
ok(ported === "python3 web/serve.py 20001 & node scripts/wait-for-port.mjs 20001; SB_URL=http://127.0.0.1:20001/ x18765 87650" && bad === "8765", "the lane's port replaces 8765 as a whole number only; a malformed CI_LOCAL_PORT changes nothing");
rmSync(join(tmpdir(), `make-test-asci-${process.pid}`), { force: true });
// (a suite header's own env=SB_URL=...:8765 gets the lane's port too: scripts/web-tests.mjs, interrupt-matrix's header)
const wtPlan = (port) => spawnSync("node", [join(ROOT, "scripts/web-tests.mjs"), "plan", "interrupt-matrix"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CI_LOCAL_PORT: port } }).stdout;
ok(wtPlan("20123").includes("SB_URL=http://127.0.0.1:20123/") && wtPlan("").includes("SB_URL=http://127.0.0.1:8765/"), "web-tests.mjs: a header's SB_URL takes the lane's port, and CI's 8765 without one");

// ---- a step's if:, as GitHub decides at its turn: the evaluator over what this run knows, the status functions, an
// implicit success() without one; a context only CI has skips, named
const cond = spawnSync("python3", ["-I", "-c", `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("cl", sys.argv[1]); cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
cl._CHANGES[cl.LONG] = {"web": "true", "engine": "false"}
ctx = {"matrix": {"g": "a"}, "temp": "/t", "sha": "0" * 40, "steps": {"s": {"x": "1"}}}
rows = [("", False), ("", True), ("always()", True), ("failure()", True), ("failure()", False), ("success()", True),
        ("cancelled()", False), ("needs.changes.outputs.web == 'true'", False), ("needs.changes.outputs.engine == 'true'", False),
        ("needs.changes.outputs.web == 'true'", True), ("always() && needs.changes.outputs.web == 'true'", True),
        ("steps.s.outputs.x == '1'", False), ("matrix.g != 'a'", False), ("github.event_name == 'local'", False),
        ("vars.SB_CI_RUNNER != ''", False), ("always() && needs.other.result == 'success'", False),
        ("\${{ !cancelled() && matrix.g == 'a' }}", True)]
print(json.dumps([list(cl.step_condition({"if": c}, ctx, f)) for c, f in rows]))
`, join(ROOT, "scripts/ci-local.py")], { encoding: "utf8" });
let got = null;
try { got = JSON.parse(cond.stdout); } catch { /* (below) */ }
const want = [[true, ""], [false, ""], [true, ""], [true, ""], [false, "its if: is false here (failure())"], [false, "its if: is false here (success())"],
  [false, "its if: is false here (cancelled())"], [true, ""], [false, "its if: is false here (needs.changes.outputs.engine == 'true')"],
  [false, ""], [true, ""], [true, ""], [false, "its if: is false here (matrix.g != 'a')"], [true, ""],
  [false, "a CI-only condition: vars.SB_CI_RUNNER != ''"], [false, "a CI-only condition: always() && needs.other.result == 'success'"], [true, ""]];
ok(JSON.stringify(got) === JSON.stringify(want), `a step's if: evaluated as on GitHub (${cond.stdout.trim().slice(0, 300) || cond.stderr.trim().split("\n").pop()})`);

// ---- GitHub's shells on Linux: none named is bash -e (no pipefail), `shell: bash` (step, job or workflow defaults) is
// bash --noprofile --norc -eo pipefail
const sh = spawnSync("python3", ["-I", "-c", `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("cl", sys.argv[1]); cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
r = [cl.step_shell({}, {}, {}), cl.step_shell({"shell": "bash"}, {}, {}), cl.step_shell({}, {"defaults": {"run": {"shell": "bash"}}}, {}),
     cl.step_shell({}, {}, {"defaults": {"run": {"shell": "bash"}}})]
try:
    cl.step_shell({"shell": "pwsh"}, {}, {}); r.append("accepted")
except cl.Unsupported:
    r.append("refused")
code, _ = cl.run_step("false | true", "/", {}, 10, shell=cl.step_shell({}, {}, {}))
r.append(code)
print(json.dumps(r))
`, join(ROOT, "scripts/ci-local.py")], { encoding: "utf8" });
const shr = JSON.parse(sh.stdout.trim().split("\n").pop() || "null");
const pf = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"];
ok(JSON.stringify(shr) === JSON.stringify([["bash", "-e", "-c"], pf, pf, pf, "refused", 0]), `steps get GitHub's shells; without one, a pipe's early failure doesn't fail the step (${sh.stdout.trim()} ${sh.stderr.trim().split("\n").pop()})`);

// ---- bootstrap.sh: --env and --check run without installing anything, and a bad argument is refused
const bs = (args, env = {}) => spawnSync("bash", [join(ROOT, "scripts/bootstrap.sh"), ...args], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_SYSTEM_CHECK: "warn", ...env } });
const empty = mkdtempSync(join(tmpdir(), "make-test-tools-"));
try {
  ok(bs(["--env"], { SAGEBRUSH_TOOLS: empty }).stdout.trim() === join(empty, "env.sh"), "--env names $SAGEBRUSH_TOOLS/env.sh");
  const c = bs(["--check"], { SAGEBRUSH_TOOLS: empty, SAGEBRUSH_NEED_GB: "0" });
  ok(c.status === 1 && /to install into .*: node bun deno uv python rust pnpm pydeps chrome/.test(c.stdout), `--check on an empty tools dir: everything to install, nothing installed (${c.stdout.trim()})`);
  ok(bs(["--check"], { SAGEBRUSH_TOOLS: empty, SAGEBRUSH_NEED_GB: "999999" }).stderr.includes("GB free"), "too little disk is said before anything is installed");
  ok(bs(["--frob"]).status === 2, "a bad argument is refused");
  // (`make`'s bootstrap: only what a build of the CLI needs, and rustup's check of another Rust on PATH skipped)
  const b2 = bs(["--build", "--check"], { SAGEBRUSH_TOOLS: empty, SAGEBRUSH_NEED_GB: "0" });
  ok(/to install into .*: node bun rust pnpm$/m.test(b2.stdout), `--build installs only node, bun, rust and pnpm (${b2.stdout.trim()} ${b2.stderr.trim().split("\n").pop()})`);
  const bsSrc = readFileSync(join(ROOT, "scripts/bootstrap.sh"), "utf8");
  ok(/&& \(\(BUILD == 0\)\); then/.test(bsSrc) && /env\.sh\.tmp\.\$\$/.test(bsSrc), "a build's bootstrap skips the browser's library check; env.sh is written through a temporary file of its own (make -j)");
  ok(bsSrc.includes('RUSTUP_INIT_SKIP_PATH_CHECK=yes RUSTUP_HOME="$T/rustup"') && bsSrc.includes("> rustup-init.log 2>&1; then"), "rustup-init runs with its PATH check skipped and its output in a log (no warning wall over a system Rust, no cc-rs echo)");
  // (`make` is the build: its launcher's native engine is loaded only with the sha256 of the addon just built)
  const mk = readFileSync(join(ROOT, "Makefile"), "utf8"), bld = readFileSync(join(ROOT, "scripts/build.sh"), "utf8");
  ok(/^\.DEFAULT_GOAL := build$/m.test(mk) && /^build: bootstrap-build$/m.test(mk) && /^all: bootstrap\n\t@\$\(ENV\) && scripts\/build-all\.sh && scripts\/build\.sh$/m.test(mk) && /^help:$/m.test(mk), "make's default target is the build; make all and make help exist");
  ok(/SAGEBRUSH_ADDON=%q SAGEBRUSH_ADDON_SHA256=%s/.test(bld) && /createHash\("sha256"\)/.test(bld) && /running on WebAssembly/.test(bld), "the launcher sets the addon's path and sha256, or says it runs on WebAssembly");
  // (CI's CPython build by the host's glibc: Debian 12's 2.36 takes 22.04's, which needs 2.35; 2.39 and newer 24.04's)
  const pick = (g) => bs(["--python-build", g]).stdout.trim();
  ok(pick("2.36") === "22.04" && pick("2.35") === "22.04" && pick("2.39") === "24.04" && pick("2.43") === "24.04" && pick("2.34") === "" && pick("x") === "", "CI's CPython build is chosen by the host's glibc; too old a glibc falls back to uv's");
  // (CI's CPython has a shared libpython: its library path is set as soon as it's unpacked, before anything runs it or
  //  the venv made from it, and from the start when it already is)
  const bsText = readFileSync(join(ROOT, "scripts/bootstrap.sh"), "utf8");
  const unpack = bsText.indexOf('tar -xzf "$f" -C "$T/python-ci"'), set = bsText.indexOf("ci_python_lib\n", unpack);
  const firstRun = bsText.indexOf('--python "$T/python-ci/bin/python3"');
  ok(unpack > 0 && set > unpack && set < firstRun && /\[ ! -d "\$T\/python-ci\/lib" \] \|\| ci_python_lib/.test(bsText), "bootstrap sets LD_LIBRARY_PATH for CI's CPython before its first run, and at the start when it's already unpacked");
  // (every download is checked against its own pin in ci/toolchain.env, for each of the four platforms, not only against
  //  a sums file fetched live from the same origin; maturin is pinned)
  const envText = readFileSync(join(ROOT, "ci/toolchain.env"), "utf8");
  const fetches = [...bsText.matchAll(/^\s*fetch "[^\n]*$/gm)].map((m) => m[0]);
  const pinVar = (l) => (/"([A-Z]+_SHA256_)\$\(echo "\$([A-Z_]+)" \| tr - _\)"\s*$/.exec(l) ?? []).slice(1);
  const plat = { NODE_OS: ["linux_x64", "linux_arm64", "darwin_arm64", "darwin_x64"], BUN_OS: ["linux_x64", "linux_aarch64", "darwin_aarch64", "darwin_x64"],
    TRIPLE: ["x86_64_unknown_linux_gnu", "aarch64_unknown_linux_gnu", "aarch64_apple_darwin", "x86_64_apple_darwin"] };
  const missing = fetches.flatMap((l) => { const [pre, v] = pinVar(l); return !pre ? [l.trim().slice(0, 60)] : plat[v].filter((p) => !new RegExp(`^${pre}${p}=[0-9a-f]{64}$`, "m").test(envText)).map((p) => pre + p); });
  ok(fetches.length >= 5 && missing.length === 0, `every download bootstrap fetches has a sha256 pin for each platform in ci/toolchain.env (${fetches.length} fetches; missing: ${missing.join(" ") || "none"})`);
  ok(/local pin=\$\{!4:-\}/.test(bsText) && /\[ "\$\(sha256 "\$3"\)" = "\$pin" \]/.test(bsText), "fetch checks the download against its pin, before the origin's sums file");
  ok(/"maturin==\$MATURIN_VERSION"/.test(bsText) && /^MATURIN_VERSION=[0-9.]+$/m.test(envText) && /rustup\/archive\/\$RUSTUP_VERSION\//.test(bsText), "maturin and rustup-init are pinned to a version");
  // (macOS: actions/python-versions' asset there is an installer (.pkg + setup.sh) with no bin/ to unpack: uv's CPython)
  const pyCase = bsText.slice(bsText.indexOf("    python)"), bsText.indexOf("    rust)"));
  ok(!/CI_PYTHON_SHA256_darwin/.test(readFileSync(join(ROOT, "ci/toolchain.env"), "utf8")) && /want=\n\s+if \[ "\$os" = Linux \]; then[\s\S]*?want=\$\{!var:-\}\n\s+fi/.test(pyCase),
    "CI's CPython build is taken on Linux only; macOS gets uv's (its CI asset is an installer, not a tree)");
  // (env.sh with spaces in every path, as macOS's browser path has: every tool already at its pin, so nothing installs)
  const spaced = join(empty, "my tools");
  const chrome = join(spaced, "chrome", "chrome-linux64", "chrome");
  mkdirSync(join(chrome, ".."), { recursive: true });
  writeFileSync(chrome, "#!/bin/sh\n", { mode: 0o755 });
  const sum = createHash("sha256").update(readFileSync(join(ROOT, ".github/requirements-ci.txt"))).digest("hex");
  const at = { node: pins.NODE_VERSION, bun: pins.BUN_VERSION, deno: pins.DENO_VERSION, uv: pins.UV_VERSION, python: pins.PYTHON_VERSION + "+rpath", rust: pins.RUST_TOOLCHAIN, pnpm: pins.PNPM_VERSION, pydeps: `${sum}+maturin-${pins.MATURIN_VERSION}`, chrome: process.arch === "x64" && process.platform === "linux" ? "google-chrome-stable" : "cft-" + pins.CHROME_VERSION };
  for (const [k, v] of Object.entries(at)) writeFileSync(join(spaced, `.stamp-${k}`), v + "\n");
  const r = bs([], { SAGEBRUSH_TOOLS: spaced, SAGEBRUSH_NEED_GB: "0" });
  const env = spawnSync("bash", ["-c", 'set -u; . "$1" && printf "%s\\n%s\\n%s" "$SAGEBRUSH_TOOLS" "$CHROME" "${PATH%%:*}"', "-", join(spaced, "env.sh")], { encoding: "utf8" });
  const shim = spawnSync("bash", ["-c", '. "$1" && command -v google-chrome && cat "$(command -v google-chrome)"', "-", join(spaced, "env.sh")], { encoding: "utf8" });
  ok(shim.status === 0 && shim.stdout.startsWith(join(spaced, "bin", "google-chrome")) && shim.stdout.includes("exec "), "google-chrome on PATH is the tools' Chromium (ci.yml's browser jobs name it)");
  const ran = spawnSync(join(spaced, "bin", "google-chrome"), ["--version"], { encoding: "utf8" });
  ok(ran.status === 0, `the google-chrome shim runs the Chromium at a path with spaces (${ran.stderr.trim()})`);
  // (env.sh exports no name the tree reads for something else: each exported name is the tools' own, a tool's, or one
  //  the tree reads for exactly this; SAGEBRUSH_PYTHON, "a Python with sagebrush" to run_calculus.py, never)
  const names = [...readFileSync(join(spaced, "env.sh"), "utf8").matchAll(/^export ([A-Za-z_][A-Za-z0-9_]*)=/gm)].map((m) => m[1]);
  const MEANT = ["PATH", "LD_LIBRARY_PATH", "VIRTUAL_ENV", "CHROME", "SAGEBRUSH_WASM_CACHE"];
  const ours = (n) => /^SAGEBRUSH_TOOLS/.test(n);
  const readers = names.filter((n) => !MEANT.includes(n) && !ours(n)).filter((n) => spawnSync("git", ["grep", "-l", "-E", `(env(iron)?(\\.get\\(|\\[)|env\\.)["']?${n}\\b`, "--", ":!scripts/bootstrap.sh", ":!scripts/test.mjs", ":!scripts/test-make-test.mjs"], { cwd: ROOT, encoding: "utf8" }).stdout.trim() && !/^(RUSTUP_HOME|CARGO_HOME|PNPM_HOME|NPM_CONFIG_|npm_config_|UV_|PLAYWRIGHT_BROWSERS_PATH)/.test(n));
  ok(!names.includes("SAGEBRUSH_PYTHON") && readers.length === 0, `env.sh exports no name the tree reads for something else (${readers.join(", ") || "none"}; ${names.join(" ")})`);
  ok(r.status === 0 && env.status === 0 && env.stdout === `${spaced}\n${chrome}\n${join(spaced, "py/bin")}`, `env.sh with spaces in its paths sources and reads back exactly (${env.stderr.trim() || r.stderr.trim().split("\n").pop()})`);
} finally {
  rmSync(empty, { recursive: true, force: true });
}

// ---- make's build (scripts/build.sh), run for real on a stubbed tree: with the native addon it builds a launcher on the
// native engine; when the addon fails to build, it still builds a launcher, on WebAssembly with its notice, and passes
// its own check run (the build's tools are stubs: pnpm, the engine and the CLI builds, the addon, the CLI bundle)
const buildRun = (addonOk) => {
  // (a checkout path with a non-ASCII letter, built in the C locale: the launcher must still find its files)
  const t = mkdtempSync(join(tmpdir(), "make-build-café-"));
  try {
    for (const d of ["scripts", "packages/sagebrush/bin", "engine/node", "stub"]) mkdirSync(join(t, d), { recursive: true });
    writeFileSync(join(t, "scripts/build.sh"), readFileSync(join(ROOT, "scripts/build.sh")), { mode: 0o755 });
    for (const f of ["scripts/build-engine.mjs", "packages/sagebrush/bin/native-choice.cjs"]) writeFileSync(join(t, f), "");
    writeFileSync(join(t, "scripts/build-cli.mjs"), 'import { mkdirSync } from "node:fs"; mkdirSync("build/cli", { recursive: true });\n');
    writeFileSync(join(t, "packages/sagebrush/bin/sagebrush.cjs"), `const a = process.argv.slice(2).join(" ");
if (a.includes("print(2**100)")) console.log("1267650600228229401496703205376");
else if (a.includes("engine_info")) console.log(process.env.SAGEBRUSH_ADDON ? "native" : "WebAssembly: none");\n`);
    writeFileSync(join(t, "engine/node/build.sh"), addonOk ? "#!/bin/sh\nprintf addon > \"$(dirname \"$0\")/sagebrush.node\"\n" : "#!/bin/sh\necho 'cc: error: the compiler failed' >&2\nexit 7\n", { mode: 0o755 });
    writeFileSync(join(t, "stub/pnpm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const r = spawnSync("bash", [join(t, "scripts/build.sh")], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", PATH: `${join(t, "stub")}:${dirname(process.execPath)}:/usr/bin:/bin` } });
    const run = spawnSync(join(t, "build/bin/sagebrush"), ["-c", "print(2**100)"], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
    return { status: r.status, out: r.stdout, err: r.stderr, launcher: existsSync(join(t, "build/bin/sagebrush")) ? readFileSync(join(t, "build/bin/sagebrush"), "utf8") : "", run };
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
};
const nat = buildRun(true), wasm = buildRun(false);
ok(nat.status === 0 && /SAGEBRUSH_ADDON_SHA256=[0-9a-f]{64}/.test(nat.launcher) && /engine: native/.test(nat.out) && /Run it: build\/bin\/sagebrush/.test(nat.out) && nat.run.stdout.trim() === "1267650600228229401496703205376",
  `make's build with the native addon: a launcher on it, with its sha256, and how to run it (${nat.status} ${nat.err.trim().split("\n").pop()})`);
ok(wasm.status === 0 && !/SAGEBRUSH_ADDON/.test(wasm.launcher.replace(/SAGEBRUSH_NATIVE_WHY/, "")) && /native engine.*failed/.test(wasm.out) && /the CLI will run on WebAssembly/.test(wasm.out) && /compiler failed/.test(wasm.err)
  && /Run it: build\/bin\/sagebrush/.test(wasm.out) && wasm.run.stdout.trim() === "1267650600228229401496703205376" && /running on WebAssembly/.test(wasm.run.stderr),
  `make's build when the addon fails: still a launcher, on WebAssembly with its notice, its failure's log shown, the build passing (${wasm.status} ${wasm.err.trim().split("\n").pop()})`);

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
