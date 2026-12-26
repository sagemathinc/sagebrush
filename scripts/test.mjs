#!/usr/bin/env node
// `make test` and `make test-full`: ci.yml's Linux jobs (scripts/ci-local.py runs each as CI does), in parallel lanes
// on this machine, over your working tree as it is: committed or not, untracked files included (ignored ones not).
// Every job runs to its end, so one run names ALL the failures; each failed job is then run once more, alone, to tell
// a flaky one from a real one. The jobs are CI's own, run by ci-local.py's steps, so dev = CI.
//
//   node scripts/test.mjs [--tier fast|full] [--lanes N] [--only a,b] [--work DIR] [--no-retry] [--keep]
//
// --tier: fast (the default) leaves out ci/test-tiers.json's full_only jobs; full runs every job, as ci-local --long
//         plans them (the long tier's own jobs and its matrix values).
// --only: just these jobs, of either tier; a name that won't run here (no such job, one ci-local skips or that can't run
//         alone, another platform's, engine-wasm with the pinned engine) is refused, saying why.
// One run at a time in a work directory (its lock file): a second is refused, never let delete the first's lanes.
// --lanes: jobs at once, each in its own local clone (default: one per 3 CPUs, at most 12: the browser jobs use
//         well under their share of CPU).
// --work: where the lanes' clones, logs and the report go (default: ~/.cache/sagebrush/test-<this checkout's hash>,
// never the shared temp: whoever owns the work directory owns every lane). It must be a real directory of this
// account's, writable by no one else; it is made 0700.
//         The report: test-report.json and test-report.txt there, with each failed job's failing step's last lines.
// --tmp: where the jobs' TMPDIRs go (default: the system's temp, never under --work).
// --keep: leave the lanes' clones, venvs and temporary files (tens of GB: cargo's targets); by default only the logs
//         and the report stay.
// Exit: 0 every job passed (flaky counts as passed), 1 a job failed or never ran, 2 the run itself couldn't start.
// (Under make, any of these but 0 is make's own 2: the report says which.)
// The engine: when the tree changes engine/ (from its merge base with origin/master), or master's pins don't record
// this tree's engine source yet (pending, between a merge and master's CI committing them), the tree's own engine is
// built once before the lanes and every job tests it; otherwise every job tests the pinned engine.
// It needs the toolchains first on PATH: `make test` does `make bootstrap` and sources its env.sh.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { availableParallelism, homedir, tmpdir } from "node:os";
import { chmodSync, closeSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { planShards } from "../ci/pretest/controller.mjs";
import { NOT_ALONE, tailOf } from "../ci/pretest/oneshot.mjs";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const TOOLS_PY = process.env.SAGEBRUSH_TOOLS && existsSync(join(process.env.SAGEBRUSH_TOOLS, "py", "bin", "python")) ? join(process.env.SAGEBRUSH_TOOLS, "py", "bin", "python") : "python3";
const JOB = /^[a-z0-9][a-z0-9-]*$/;

// The work directory, made if it isn't there: a real directory (not a link) owned by this account and writable by no
// one else, made 0700; anything else is refused, as its owner could swap a lane's checkout under a run
export function privateDir(dir, what, uid = typeof process.getuid === "function" ? process.getuid() : null) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${what} ${dir} isn't a directory of its own (a link?)`);
  if (uid !== null && st.uid !== uid) throw new Error(`${what} ${dir} belongs to another account`);
  chmodSync(dir, 0o700);
  if ((lstatSync(dir).mode & 0o077) !== 0) throw new Error(`${what} ${dir} can't be made private (0700)`);
  return dir;
}
export const ownWorkDir = (dir) => privateDir(dir, "--work");

// A name for this run's own staging and takeover files: its pid (whether its run is alive) and a random part, so no
// two runs' are ever the same name, a pid's reuse included (a reused name could be another run's file, or a link to it)
const ownName = (pid) => `${pid}.${randomBytes(6).toString("hex")}`;
// The pid of a holder's or a staging file's name, or null
const pidOf = (n) => { const m = /^([1-9][0-9]*)(?:\.[0-9a-f]+)?$/.exec(n); return m && Number.isSafeInteger(Number(m[1])) ? Number(m[1]) : null; };
// f(), with these error codes taken as done (true for ENOENT, false for the rest)
const quietly = (f, codes) => { try { f(); return true; } catch (e) { if (["ENOENT", ...codes].includes(e?.code)) return e.code === "ENOENT"; throw e; } };
// A file f made with pid in it, only if the name is free -> whether this run made it. It appears whole, its pid in it:
// written to a new file of this run's own (an exclusive create: never into another's file, or a link to a published
// one), then linked into place, which fails if the name is taken. An exclusive create of f alone has a moment with the
// file there and empty, read as no holder (and left so by a run killed in it, for good)
function createWhole(f, pid) {
  const tmp = `${f}.${ownName(pid)}.tmp`;
  writeFileSync(tmp, `${pid}\n`, { mode: 0o600, flag: "wx" });
  try { linkSync(tmp, f); return true; } catch (e) { if (e?.code === "EEXIST") return false; throw e; } finally { rmSync(tmp, { force: true }); }
}
// A takeover t left by dead runs cleared: each dead holder's file by its own name, then the directory only if empty
// (rmdir). A live run's fresh one has its own file, a name no other run's ever is, so it is never lost, whatever runs
// clear the same stale one at once (a rename or unlink of the stale one by its name could hit a fresh one made under
// that name meanwhile). -> whether t is gone; false while a live run holds it, or it isn't such a directory (a file, an
// older version's takeover, is left alone: it may be a live run's, its pid not yet in it)
function clearTakeover(t, onStale = () => {}) {
  let held;
  try { held = readdirSync(t); } catch (e) { return e?.code === "ENOENT"; }
  // (every holder a pid, and gone: a dead run's; an empty one is a run's between its release's two steps)
  if (!held.every((n) => pidOf(n) !== null && !alive(pidOf(n)))) return false;
  onStale(held.map(pidOf));
  // (t may have become another's meanwhile: a fresh takeover (its holder's file isn't these), or a file (ENOTDIR))
  for (const n of held) quietly(() => rmSync(join(t, n), { force: true }), ["ENOTDIR"]);
  return quietly(() => rmdirSync(t), ["ENOTEMPTY", "EEXIST", "ENOTDIR"]);
}
// A takeover's exclusive hold, t: a directory with one file, its holder's (ownName). It is made whole under a name of
// this run's own and renamed into place, which fails while t is a directory with a file in it, so one run holds it at
// a time, and it is never there without its holder's file. One left by a run killed holding it is cleared
// (clearTakeover) first. onStale(pids): after reading the dead holders, before clearing them. -> release(), or null
// when a live run holds it (or it isn't such a directory)
export function holdTakeover(t, pid = process.pid, { onStale = () => {} } = {}) {
  const me = ownName(pid), tmp = `${t}.${me}.tmp`;
  const take = () => {
    mkdirSync(tmp, { mode: 0o700 });
    writeFileSync(join(tmp, me), "", { mode: 0o600, flag: "wx" });
    try { renameSync(tmp, t); return true; } catch (e) { if (["ENOTEMPTY", "EEXIST", "ENOTDIR"].includes(e?.code)) return false; throw e; } finally { rmSync(tmp, { recursive: true, force: true }); }
  };
  const release = () => { quietly(() => rmSync(join(t, me), { force: true }), ["ENOTDIR"]); quietly(() => rmdirSync(t), ["ENOTEMPTY", "EEXIST", "ENOTDIR"]); };
  if (take()) return release;
  clearTakeover(t, onStale);
  return take() ? release : null;
}
// What runs killed in dir left: their staging files (<name>.<pid>[.<random>].tmp, a dead pid's; one may be a link to
// a published file, and only that name goes) and their takeovers (clearTakeover), of the names mine(name) picks
export function sweepDead(dir, mine = () => true) {
  let names;
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names.filter(mine)) {
    const m = /\.([1-9][0-9]*(?:\.[0-9a-f]+)?)\.tmp$/.exec(n);
    if (m && pidOf(m[1]) !== null && !alive(pidOf(m[1]))) rmSync(join(dir, n), { recursive: true, force: true });
    else if (n.endsWith(".takeover")) clearTakeover(join(dir, n));
  }
}
// The work directory's lock: one run at a time in it (another run's clean would delete this one's live lanes). Taken
// with an exclusive create holding this pid. A lock whose pid is gone is a dead run's, and taken over, but only by
// the one run that holds the takeover (holdTakeover), and only if, holding it, the lock is still that dead run's: so
// two runs that both found it stale never both take it. -> release()
export function lockWork(dir, pid = process.pid, { onStale = () => {} } = {}) {
  const lock = join(dir, "lock"), takeover = join(dir, "lock.takeover");
  sweepDead(dir, (n) => n.startsWith("lock."));
  const create = (f) => createWhole(f, pid);
  const holder = () => { try { return Number(readFileSync(lock, "utf8").trim()); } catch { return null; } };
  const refuse = (held) => new Error(`another make test (pid ${held}) is running in ${dir}: wait for it, or give this one its own --work`);
  const release = () => { if (holder() === pid) rmSync(lock, { force: true }); };
  if (create(lock)) return release;
  const seen = holder();
  // (a holder that isn't a pid (not written by a run of this script) is never taken for dead)
  if (seen !== null && !(Number.isInteger(seen) && seen > 0)) throw refuse(seen);
  if (seen !== null && alive(seen)) throw refuse(seen);
  onStale(seen);
  const held = holdTakeover(takeover, pid);
  if (!held) throw new Error(`another make test is taking over ${dir}'s stale lock (${takeover}; a file there is an older version's: remove it if it died doing so)`);
  try {
    // (holding the takeover: the lock is still the dead run's, or another run took it first)
    const now = holder();
    if (now !== null && now !== seen) throw refuse(now);
    if (now !== null) rmSync(lock, { force: true });
    if (!create(lock)) throw refuse(holder());
  } finally {
    held();
  }
  return release;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };

// A job's rows from its ci-local report and exit: a job passes only when its run ended whole (exit 0, ci-local's own
// failed flag false, nothing interrupted or left behind); a run that didn't, with every row passing (one shard passed,
// the next killed), gets a failing row of its own
export function jobRows(job, rep, code) {
  const rows = Array.isArray(rep?.jobs) ? rep.jobs.map((j) => ({ name: String(j.name), ok: j.ok === true, seconds: Number(j.seconds) || 0 })) : [];
  const whole = code === 0 && rep?.failed === false && rep?.interrupted == null && rep?.unresolved == null;
  if (rows.length && !whole && rows.every((r) => r.ok)) rows.push({ name: job, ok: false, seconds: 0 });
  return rows;
}
// ci-local's arguments: the full tier is ci-local's --long (the long tier's own jobs and its matrix values)
export const listArgs = (tier) => ["scripts/ci-local.py", "--list-json", ...(tier === "full" ? ["--long"] : [])];
export const jobArgs = (tier, job, report) => ["scripts/ci-local.py", "--only", job, "--keep-going", "--report-json", report, ...(tier === "full" ? ["--long"] : [])];

export function parseArgs(argv, cpus = availableParallelism()) {
  const a = { tier: "fast", lanes: Math.max(1, Math.min(12, Math.floor(cpus / 3))), only: null, work: null, retry: true, keep: false, cpus };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--no-retry") a.retry = false;
    else if (k === "--keep") a.keep = true;
    else if (k === "--tier" && (v === "fast" || v === "full")) (a.tier = v), i++;
    else if (k === "--lanes" && /^[1-9][0-9]?$/.test(v ?? "")) (a.lanes = Number(v)), i++;
    else if (k === "--only" && v && v.split(",").every((n) => JOB.test(n))) (a.only = v.split(",")), i++;
    else if (k === "--work" && v) (a.work = resolve(v)), i++;
    else if (k === "--tmp" && v) (a.tmpRoot = resolve(v)), i++;
    else throw new Error(`unknown or bad argument ${JSON.stringify(k)} (see the header of scripts/test.mjs)`);
  }
  if (a.lanes > 16) throw new Error("--lanes is 1 to 16");
  return a;
}

const git = (cwd, args, env = {}) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env } });
const must = (r, what) => {
  if (r.status !== 0) throw new Error(`${what}: ${String(r.stderr).trim().split("\n").pop()}`);
  return r.stdout.trim();
};

// The working tree as a commit (a temporary index, so yours is untouched): HEAD's parent, every tracked and
// untracked-not-ignored file as it is now
export function snapshot(dir) {
  // (in the repository's own git directory: never a file of the tree it's snapshotting)
  const index = resolve(dir, must(git(dir, ["rev-parse", "--git-path", "make-test.index"]), "rev-parse"));
  rmSync(index, { force: true });
  const env = { GIT_INDEX_FILE: index };
  // (from a copy of the real index, whose stat data lets add skip every unchanged file: a fresh read-tree would hash
  //  the whole tree again, minutes on this repository)
  const real = resolve(dir, must(git(dir, ["rev-parse", "--git-path", "index"]), "rev-parse"));
  if (existsSync(real)) copyFileSync(real, index);
  else must(git(dir, ["read-tree", "HEAD"], env), "read-tree");
  must(git(dir, ["add", "-A", "."], env), "add");
  const tree = must(git(dir, ["write-tree"], env), "write-tree");
  rmSync(index, { force: true });
  const head = must(git(dir, ["rev-parse", "HEAD"]), "rev-parse");
  if (must(git(dir, ["rev-parse", "HEAD^{tree}"]), "rev-parse") === tree) return { commit: head, dirty: false };
  const id = { GIT_AUTHOR_NAME: "make test", GIT_AUTHOR_EMAIL: "test@invalid", GIT_COMMITTER_NAME: "make test", GIT_COMMITTER_EMAIL: "test@invalid" };
  return { commit: must(git(dir, ["commit-tree", tree, "-p", head, "-m", "make test: the working tree"], id), "commit-tree"), dirty: true };
}

// Does the tree change the engine (engine/, or cloud-core/: the browser cloud core's crate, a pinned module too), from
// its merge base with origin/master? (no origin/master: assume it does)
export function touchesEngine(dir, commit) {
  const base = git(dir, ["merge-base", "origin/master", commit]);
  if (base.status !== 0) return true;
  return must(git(dir, ["diff", "--name-only", base.stdout.trim(), commit]), "diff").split("\n").some((p) => p.startsWith("engine/") || p.startsWith("cloud-core/"));
}

// The jobs whose runs-on is a literal label of another platform: {name: label} (ci.yml's matrix of runners stays
// Linux's; a macos-* job runs only on macOS, a windows-* one never here)
const RUNS_ON = `import json, sys, yaml
jobs = yaml.safe_load(open(sys.argv[1]))["jobs"]
print(json.dumps({n: j["runs-on"] for n, j in jobs.items() if isinstance(j.get("runs-on"), str) and "\${{" not in j["runs-on"] and not j["runs-on"].startswith("ubuntu-")}))`;
const SETUP_PYTHON = `import json, sys, yaml
jobs = yaml.safe_load(open(sys.argv[1]))["jobs"]
print(json.dumps(sorted(n for n, j in jobs.items() if any(str(s.get("uses", "")).startswith("actions/setup-python@") for s in j.get("steps", [])))))`;
export function otherPlatform(labels, platform) {
  return Object.keys(labels).filter((n) => !(platform === "darwin" && /^macos-/.test(labels[n])));
}

// The tier's jobs from ci-local's plan, weighed by their measured minutes. An --only name that won't run here is
// refused, each with why (never a run of fewer jobs than named, or of none), and so is a plan of no job at all
export function tierPlan(plan, tiers, { tier, only, engine, elsewhere = [] }) {
  const fullOnly = new Set(tier === "full" ? [] : tiers.full_only ?? []);
  const jobs = plan.jobs
    .filter((j) => JOB.test(j.name) && !NOT_ALONE.includes(j.name) && !elsewhere.includes(j.name) && !(engine === "pinned" && j.name === "engine-wasm"))
    .filter((j) => (only ? only.includes(j.name) : !fullOnly.has(j.name)))
    .map((j) => ({ ...j, timeout_minutes: Number(tiers.minutes?.[j.name]) > 0 ? Number(tiers.minutes[j.name]) : j.timeout_minutes }));
  const unrun = [...new Set(only ?? [])].filter((n) => !jobs.some((j) => j.name === n));
  if (unrun.length) {
    // (a job ci-local skips: its own reason, as --list-json records it; ci-local's --long is make test's --tier full)
    const skipped = new Map((plan.skipped ?? []).map((x) => [x.name, x.why]));
    const why = (n) => (skipped.has(n) ? `ci-local skips it: ${String(skipped.get(n)).replace("run with --long", "run with --tier full")}`
      : !plan.jobs.some((j) => j.name === n) ? `no such job in ci.yml's ${tier} plan`
      : NOT_ALONE.includes(n) ? "it reads another job's artifacts, so it never runs alone"
      : elsewhere.includes(n) ? "it runs only on another platform's runner"
      : engine === "pinned" && n === "engine-wasm" ? "the engine is the pinned one (the tree doesn't change engine/): nothing to build"
      : "not planned");
    throw new Error(`--only: ${unrun.map((n) => `${n}: ${why(n)}`).join("; ")}`);
  }
  if (!jobs.length) throw new Error(`no job to run in the ${tier} tier`);
  return { jobs, left: plan.jobs.filter((j) => !jobs.some((x) => x.name === j.name)).map((j) => j.name) };
}

// A job with a matrix of several combinations, from a ci-local that takes units (job#i), split into one unit per
// combination: they spread across the lanes, and each is retried alone. A job of one run stays whole. A job's
// minutes (ci/test-tiers.json, CI's own timings) are per run: each CI shard of a matrix is a job of its own there, so
// each unit weighs the job's minutes, as the whole job weighed its runs times them.
export function splitUnits(jobs, units) {
  if (!units) return jobs;
  return jobs.flatMap((j) => (j.runs > 1
    ? Array.from({ length: j.runs }, (_, i) => ({ ...j, name: `${j.name}#${i}`, runs: 1 }))
    : [j]));
}
export const baseOf = (unit) => unit.split("#")[0];
// A unit's rows, its one combination's, are the unit's; a whole job's keep their names
export const unitRows = (job, rows) => (job.includes("#") ? rows.map((r) => ({ ...r, name: job })) : rows);
// The lanes for the plan's units (planShards takes job names only: the units are packed under stand-in names)
export function planUnits(jobs, lanes) {
  const ids = jobs.map((j, i) => ({ ...j, name: `u${i}` }));
  const byId = new Map(ids.map((j, i) => [j.name, jobs[i].name]));
  return planShards({ jobs: ids }, lanes, { engineTogether: false }).map((s) => ({
    ...s, jobs: s.jobs.map((n) => byId.get(n)), ...(s.runs ? { runs: Object.fromEntries(Object.entries(s.runs).map(([n, r]) => [byId.get(n), r])) } : {}),
  }));
}
// The jobs that calibrate against the machine's own timing (ci/test-tiers.json's alone), apart from the rest: they run
// one at a time on cores no lane uses (reserveCores), or after every lane and retry, so another lane's load never
// skews them
export function aloneSplit(jobs, alone = []) {
  const set = new Set(alone);
  return { packed: jobs.filter((j) => !set.has(baseOf(j.name))), alone: jobs.filter((j) => set.has(baseOf(j.name))) };
}
// The first port a run tries: 20000 to 29980 by pid, below Linux's ephemeral range at 32768
export const portBase = (pid) => 20000 + (pid % 500) * 20;
// Where this account's runs claim their lane ports: one file per port, the run's pid in it, so two runs never take the
// same one (a pid-derived start alone collides for pids 500 apart). Per account and private, checked as --work is
// (a shared /tmp path another account could own, link or fill: the SEC hold); another account's ports are still
// skipped by the bind probe
//  (one fixed place per account, whatever this run's TMPDIR or XDG_RUNTIME_DIR: two runs with different ones must
//  still see each other's claims)
export const PORTS = join("/tmp", `sagebrush-make-test-ports-${typeof process.getuid === "function" ? process.getuid() : "user"}`);
// Whether nothing on this machine holds the port (a bind on 127.0.0.1 succeeds)
export const portFree = (p) => spawnSync("python3", ["-I", "-c", "import socket, sys\ns = socket.socket()\ntry:\n    s.bind(('127.0.0.1', int(sys.argv[1])))\nexcept OSError:\n    sys.exit(1)", String(p)]).status === 0;
// A run's port claimer: claim() -> the next port from start (wrapping within 20000-32767) that no live run has claimed
// and nothing holds; claim.release() drops this run's claims
export function portClaimer(dir, start, { pid = process.pid, free = portFree, uid } = {}) {
  if (uid === undefined) privateDir(dir, "the lane ports' directory");
  else privateDir(dir, "the lane ports' directory", uid);
  sweepDead(dir);
  const mine = [];
  let next = start;
  const readOwner = (f) => { try { const n = Number(readFileSync(f, "utf8")); return Number.isSafeInteger(n) && n > 0 ? n : null; } catch { return null; } };
  // (a claim appears whole, as the lock: one left empty by a run killed while making it would be held for good)
  const take = (f) => createWhole(f, pid);
  const claim = () => {
    for (let k = 0; k < 12768; k++) {
      const p = next;
      next = next + 1 > 32767 ? 20000 : next + 1;
      const f = join(dir, String(p));
      let ok = take(f);
      // (a claim whose run is gone is taken over, by the one run that holds its takeover (holdTakeover, which clears
      //  one a run killed holding it left), and only if, holding it, the claim is still that dead run's: two runs that
      //  both found it stale never both take it, as lockWork's takeover; a run that can't get the takeover skips the port)
      if (!ok) {
        const owner = readOwner(f);
        const held = owner !== null && !alive(owner) ? holdTakeover(`${f}.takeover`, pid) : null;
        if (held) {
          try { if (readOwner(f) === owner) { rmSync(f, { force: true }); ok = take(f); } } finally { held(); }
        }
      }
      if (!ok) continue;
      if (!free(p)) { rmSync(f, { force: true }); continue; }
      mine.push(f);
      return p;
    }
    throw new Error("no free lane port in 20000-32767");
  };
  claim.release = () => { for (const f of mine.splice(0)) rmSync(f, { force: true }); };
  return claim;
}
// A cpu list as Linux writes it ("0-3,8,10-11") -> [0, 1, 2, 3, 8, 10, 11], or null
export function cpuList(s) {
  const out = [];
  for (const p of String(s ?? "").trim().split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(p);
    if (!m || Number(m[2] ?? m[1]) < Number(m[1])) return null;
    for (let i = Number(m[1]); i <= Number(m[2] ?? m[1]); i++) out.push(i);
  }
  return out;
}
// The alone jobs' own cores: whole physical cores from the end of those this process may use, at least n CPUs, so no
// lane shares a core's hyperthreads with them (siblings(cpu) -> that core's CPUs, Linux's thread_siblings_list; without
// it each CPU is a core); the rest everyone else's -> {packed, alone} as taskset lists, or null with fewer than 2n, or
// fewer than n CPUs in whole cores (the alone jobs then run after the lanes, on the whole machine)
export function reserveCores(allowed, n = 4, siblings = (c) => [c]) {
  if (!Array.isArray(allowed) || allowed.length < 2 * n) return null;
  const mine = new Set();
  for (let k = allowed.length - 1; k >= 0 && mine.size < n; k--) {
    if (mine.has(allowed[k])) continue;
    const core = siblings(allowed[k]);
    // (a core some of whose CPUs this process may not use can't be had whole: none of it, its CPUs stay the lanes',
    //  and the next core is tried)
    if (!Array.isArray(core) || !core.includes(allowed[k]) || !core.every((c) => allowed.includes(c))) continue;
    for (const c of core) mine.add(c);
  }
  if (mine.size < n) return null;
  const packed = allowed.filter((c) => !mine.has(c));
  if (packed.length < n) return null;
  return { packed: packed.join(","), alone: allowed.filter((c) => mine.has(c)).join(",") };
}
// A CPU's core, from /sys: its thread_siblings_list, or the CPU alone when it can't be read
export function siblingsOf(cpu) {
  try { return cpuList(readFileSync(`/sys/devices/system/cpu/cpu${cpu}/topology/thread_siblings_list`, "utf8")) ?? [cpu]; } catch { return [cpu]; }
}
// A commit's whole tree written under dir as its raw blobs: every tracked file, byte for byte as committed, read
// straight from the object store (git ls-tree, cat-file --batch). No attribute applies, the work tree's included:
// git archive would leave out export-ignore paths, and a checkout would run a filter an edit after the snapshot set.
// -> {status, stderr}
export function planTree(repo, commit, dir) {
  const opts = { cwd: repo, maxBuffer: 1 << 30 };
  const ls = spawnSync("git", ["ls-tree", "-r", "-z", "--full-tree", commit], opts);
  if (ls.status !== 0) return { status: ls.status ?? 1, stderr: String(ls.stderr) };
  // (mode, type, sha and path of each entry; the path kept as its bytes, never decoded: two names differing in a byte
  //  that isn't UTF-8 stay two files. A submodule's commit has no blob here and is left out, as on CI's checkout)
  const entries = [];
  for (let at = 0; at < ls.stdout.length;) {
    const end = ls.stdout.indexOf(0, at), tab = ls.stdout.indexOf(9, at);
    if (end < 0 || tab < 0 || tab > end) return { status: 1, stderr: "ls-tree: an entry without its path" };
    const m = /^(\d+) (\w+) ([0-9a-f]+)$/.exec(ls.stdout.subarray(at, tab).toString("latin1"));
    if (!m) return { status: 1, stderr: "ls-tree: an entry not mode, type and sha" };
    if (m[2] === "blob") entries.push({ mode: m[1], sha: m[3], path: ls.stdout.subarray(tab + 1, end) });
    at = end + 1;
  }
  const cat = spawnSync("git", ["cat-file", "--batch"], { ...opts, input: entries.map((e) => e.sha).join("\n") + "\n" });
  if (cat.status !== 0) return { status: cat.status ?? 1, stderr: String(cat.stderr) };
  const out = cat.stdout, base = Buffer.from(dir + "/");
  let at = 0;
  for (const e of entries) {
    const nl = out.indexOf(10, at);
    const [sha, type, size] = out.subarray(at, nl).toString("latin1").split(" ");
    if (sha !== e.sha || type !== "blob") return { status: 1, stderr: "cat-file: an entry not its blob" };
    const body = out.subarray(nl + 1, nl + 1 + Number(size));
    at = nl + 1 + Number(size) + 1;
    // (git refuses tree paths with . or .. parts, so every one is under dir; paths as bytes, which fs takes as given)
    const f = Buffer.concat([base, e.path]);
    const slash = f.lastIndexOf(0x2f);
    mkdirSync(f.subarray(0, slash), { recursive: true });
    if (e.mode === "120000") symlinkSync(body, f);
    else writeFileSync(f, body, { mode: e.mode === "100755" ? 0o755 : 0o644 });
  }
  return { status: 0, stderr: "" };
}
// At most n of the given tasks at once: limiter(n)(task) -> task's promise, started when a slot is free
export function limiter(n) {
  let running = 0;
  const waiting = [];
  const next = () => {
    if (running >= n || !waiting.length) return;
    running++;
    const { task, done } = waiting.shift();
    task().then(done.ok, done.err).finally(() => { running--; next(); });
  };
  return (task) => new Promise((ok, err) => { waiting.push({ task, done: { ok, err } }); next(); });
}
// A job's status from its units': fail before missing before flaky before pass; seconds summed
const RANK = { fail: 3, missing: 2, flaky: 1, pass: 0 };
export function byJob(st) {
  // (no prototype: a job may be named constructor or toString)
  const out = Object.create(null);
  for (const [u, x] of Object.entries(st)) {
    const n = baseOf(u), cur = out[n];
    out[n] = !cur ? { ...x } : { status: RANK[x.status] > RANK[cur.status] ? x.status : cur.status, seconds: cur.seconds + x.seconds };
  }
  return Object.fromEntries(Object.entries(out));
}

// One lane: its own clone at the snapshot, a fresh venv per job, its own TMPDIR (under the system's temp, never under --work or HOME)
// and port; ci-local over each of its jobs in turn, each job from a fresh checkout (forced, cleaned of everything but
// the caches: node_modules, the engine's cargo target, the fetched WebAssembly), as each CI job gets a checkout of its
// own. Resolves {jobs: [{name, ok, seconds}], log, error}
// (what a clean keeps: dependency and build caches only, never a generated file a job could read stale)
export const KEEP = ["node_modules", "/engine/target", "/wasm/*.wasm", "/wasm/.installed.json"];
// Environment variables the tests read as a case filter (web/workspace/test-workspace-sync-old.mjs and others).
export const CASE_FILTERS = ["ONLY", "ONLY_TABS", "SKIP", "REPEAT"];
export const withoutCaseFilters = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !CASE_FILTERS.includes(k)));
async function lane(a, key, jobs, commit, port, pin = null) {
  const dir = join(a.work, `lane-${key}`), tmp = join(a.tmp, `tmp-${key}`), venv = join(a.work, `venv-${key}`);
  const log = join(a.work, `lane-${key}.log`);
  mkdirSync(tmp, { recursive: true });
  const fd = openSync(log, "w");
  const say = (s) => writeFileSync(fd, s + "\n");
  const step = (what, cmd, args, opts = {}) => {
    say(`--- make test: ${what}`);
    const r = spawnSync(cmd, args, { stdio: ["ignore", fd, fd], ...opts });
    if (r.status !== 0) throw new Error(`${what} exited ${r.status ?? r.signal}`);
  };
  // A developer's shell may carry a test's case filter (ONLY=..., SKIP=...); CI never sets one, so neither do we.
  const env = {
    ...withoutCaseFilters(process.env), TMPDIR: tmp, VIRTUAL_ENV: venv, PATH: `${join(venv, "bin")}:${process.env.PATH}`,
    SAGEBRUSH_CPUS: String(Math.max(1, Math.floor(a.cpus / a.lanes))), CI_LOCAL_PORT: String(port),
  };
  const fresh = () => {
    step("checkout", "git", ["-c", "core.hooksPath=/dev/null", "checkout", "-q", "--force", "--detach", commit], { cwd: dir });
    step("clean", "git", ["clean", "-ffdxq", ...KEEP.flatMap((k) => ["-e", k])], { cwd: dir });
  };
  const out = [], logs = {};
  try {
    if (!existsSync(join(dir, ".git"))) step("clone", "git", ["clone", "-q", "--shared", "--no-checkout", ROOT, dir]);
    fresh();
    // (--available: pending pins may omit a module just added to MODULES; the tree's own build, a.built, then has it)
    step("the pinned engine", "node", ["scripts/wasm-fetch.mjs", "--force", "--available"], { cwd: dir, env });
    for (const [i, job] of jobs.entries()) {
      if (i) fresh();
      // (a fresh venv per job, with nothing in it but pip, as setup-python gives each CI job: the job's own
      //  `pip install` steps add what it uses, and nothing another job installed (nbclient's tzdata, say) is there)
      rmSync(venv, { recursive: true, force: true });
      step("venv", "uv", ["venv", "-q", "--seed", "--python", process.env.SAGEBRUSH_TOOLS_PYTHON ?? "3.14", venv], { env });
      // (and PyYAML, as CI's runners' Python has: scripts/ci-local.py's own tests, in checks, import it)
      step("PyYAML", "uv", ["pip", "install", "-q", "--python", join(venv, "bin", "python"), "pyyaml==6.0.3"], { env });
      // (the tree's own engine, built once before the lanes, for every job but engine-wasm, which builds it itself
      //  over the pinned one, as on CI)
      if (a.built) {
        if (baseOf(job) === "engine-wasm") step("the pinned engine, for engine-wasm to build over", "node", ["scripts/wasm-fetch.mjs", "--force", "--available"], { cwd: dir, env });
        else for (const m of WASM) copyFileSync(join(a.built, m), join(dir, "wasm", m));
      }
      const report = join(a.work, `lane-${key}.${job}.report.json`);
      rmSync(report, { force: true });
      // (each job's own log: its failing step's tail is read from it alone)
      const jlog = join(a.work, `lane-${key}.${job}.log`);
      logs[job] = jlog;
      say(`--- make test: job ${job} (log: ${jlog})`);
      const jfd = openSync(jlog, "w");
      // (a job with setup-python gets its fresh venv first on PATH; one without gets the tools' Python, as a CI job
      //  without it gets the runner image's python3, PyYAML and all)
      const jenv = a.setupPython?.has(baseOf(job)) ? env : { ...env, VIRTUAL_ENV: process.env.VIRTUAL_ENV ?? "", PATH: process.env.PATH };
      const code = await new Promise((done) => {
        // (ci-local itself on the tools' Python, which has its PyYAML)
        //  (pinned: on the cores reserved for it, taskset exec'ing it, so the pid is the job's)
        const child = pin ? spawn("taskset", ["-c", pin, TOOLS_PY, ...jobArgs(a.tier, job, report)], { cwd: dir, env: jenv, stdio: ["ignore", jfd, jfd] })
          : spawn(TOOLS_PY, jobArgs(a.tier, job, report), { cwd: dir, env: jenv, stdio: ["ignore", jfd, jfd] });
        child.on("close", (c, sig) => done(sig ?? c));
        child.on("error", () => done("error"));
      });
      closeSync(jfd);
      let rep = null;
      try { rep = JSON.parse(readFileSync(report, "utf8")); } catch { /* (no report: the job is missing) */ }
      // (a unit's rows, its one combination's, are the unit's)
      const rows = unitRows(job, jobRows(job, rep, code));
      if (rows.length > (Array.isArray(rep?.jobs) ? rep.jobs.length : 0)) say(`--- make test: job ${job}: its run didn't end whole (exit ${code}${rep?.interrupted ? `, interrupted: ${rep.interrupted}` : ""}): failed`);
      out.push(...rows);
    }
  } catch (e) {
    try { closeSync(fd); } catch { /* (closed) */ }
    return { jobs: out, log, logs, error: e.message };
  }
  try { closeSync(fd); } catch { /* (closed) */ }
  // (no job ran: the lane's own last words, such as ci-local refusing to start)
  let last = "";
  try { last = readFileSync(log, "utf8").trim().split("\n").pop().slice(0, 300); } catch { /* (no log) */ }
  // (the last job's own log when the setup passed: ci-local refusing to start says so there)
  const lastLog = jobs.length ? logs[jobs[jobs.length - 1]] : null;
  try { if (!out.length && lastLog) last = readFileSync(lastLog, "utf8").trim().split("\n").pop().slice(0, 300); } catch { /* (none) */ }
  return { jobs: out, log, logs, error: out.length ? null : last || "no report" };
}

// The five modules build-engine.mjs writes, as wasm/pins.json names them
export const WASM = ["sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-nd.wasm", "sagebrush-skltree.wasm", "sagebrush-algos.wasm", "sagebrush-cloud-core.wasm"];

// The tree's own engine, once: build-engine.mjs in a clone of its own at the snapshot, the modules kept in
// <work>/engine-build (a failure is the run's: the tree's engine doesn't build)
function buildEngine(a, commit) {
  const dir = join(a.work, "lane-engine"), out = join(a.work, "engine-build"), log = join(a.work, "engine-build.log");
  const env = { ...process.env, TMPDIR: join(a.tmp, "engine") };
  mkdirSync(env.TMPDIR, { recursive: true });
  const fd = openSync(log, "w");
  const run = (what, cmd, args, opts = {}) => {
    writeFileSync(fd, `--- make test: ${what}\n`);
    const r = spawnSync(cmd, args, { stdio: ["ignore", fd, fd], env, ...opts });
    if (r.status !== 0) { closeSync(fd); throw new Error(`the tree's engine: ${what} exited ${r.status ?? r.signal} (log: ${log})`); }
  };
  console.log("make test: building the tree's own engine once (its pins are pending, or it changes engine/)");
  if (!existsSync(join(dir, ".git"))) run("clone", "git", ["clone", "-q", "--shared", "--no-checkout", ROOT, dir]);
  run("checkout", "git", ["-c", "core.hooksPath=/dev/null", "checkout", "-q", "--force", "--detach", commit], { cwd: dir });
  run("clean", "git", ["clean", "-ffdxq", "-e", "/engine/target"], { cwd: dir });
  run("dependencies", "pnpm", ["install", "--frozen-lockfile", "--silent"], { cwd: dir });
  run("build-engine.mjs", "node", ["scripts/build-engine.mjs"], { cwd: dir });
  closeSync(fd);
  mkdirSync(out, { recursive: true });
  for (const m of WASM) copyFileSync(join(dir, "wasm", m), join(out, m));
  return out;
}

// Per job: pass (every run passed), fail, or missing (never ran)
export function statuses(results, names) {
  const st = Object.create(null), secs = Object.create(null);
  for (const r of results) for (const j of r?.jobs ?? []) {
    if (!names.includes(j.name)) continue;
    st[j.name] = st[j.name] === "fail" || !j.ok ? "fail" : "pass";
    secs[j.name] = (secs[j.name] ?? 0) + j.seconds;
  }
  // (seconds unrounded: a job's are its units' summed, then rounded once, in the report)
  return Object.fromEntries(names.map((n) => [n, { status: st[n] ?? "missing", seconds: secs[n] ?? 0 }]));
}
// Seconds rounded for the report, once, after any sum
export const rounded = (m) => Object.fromEntries(Object.entries(m).map(([n, x]) => [n, { ...x, seconds: Math.round(x.seconds) }]));

export function summary(r) {
  const lines = [`make test (${r.tier}): ${r.outcome.toUpperCase()} in ${r.minutes} min, ${r.lanes} lanes, engine ${r.engine}, commit ${r.commit.slice(0, 12)}${r.dirty ? " (the working tree)" : ""}`];
  for (const [n, j] of Object.entries(r.jobs)) lines.push(`  ${j.status.padEnd(7)} ${(j.seconds / 60).toFixed(1).padStart(6)} min  ${n}`);
  // (a split job's units that didn't pass, by number)
  for (const [u, x] of Object.entries(r.units ?? {})) if (u.includes("#") && x.status !== "pass") lines.push(`    ${x.status.padEnd(7)} ${u}`);
  if (r.left.length) lines.push(`  not in this tier: ${r.left.join(", ")}`);
  for (const [n, tail] of Object.entries(r.tails)) lines.push("", `==== ${n}: the failing step's last lines (log: ${r.logs[n]})`, ...tail);
  return lines.join("\n") + "\n";
}

export async function main(a, now = Date.now) {
  const t0 = now();
  a.work ??= join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "sagebrush", `test-${createHash("sha256").update(ROOT).digest("hex").slice(0, 12)}`);
  ownWorkDir(a.work);
  const release = lockWork(a.work);
  try {
    return await run(a, now, t0);
  } finally {
    release();
  }
}

async function run(a, now, t0) {
  // (CI's umask, whatever this shell's is: a test checks the modes of the files it writes)
  process.umask(0o022);
  // (--tmp: where the jobs' TMPDIRs go, default the system's temp; browser tests' profiles live there, and Chrome's
  //  storage quota is a share of that volume's free space)
  mkdirSync(a.tmpRoot ?? tmpdir(), { recursive: true });
  a.tmp = mkdtempSync(join(a.tmpRoot ?? tmpdir(), "sagebrush-test-tmp-"));
  // (each lane's own port for ci.yml's fixed 8765: ci-local rewrites it, CI_LOCAL_PORT. Below Linux's ephemeral range
  //  (32768 and up): a port there can be held by any outgoing connection, and a lane's server then can't bind it, as
  //  interrupt-matrix's couldn't on 36410 in a 16-lane run)
  //  (each claimed, so two runs at once never share one: portClaimer)
  const port = portClaimer(PORTS, portBase(process.pid));
  process.once("exit", () => port.release());
  const snap = snapshot(ROOT);
  // (the engine the jobs test: the tree's own, built here once, unless master's pins record this tree's own engine
  //  source and the tree doesn't change engine/; with pending pins, the pinned modules are an older engine's)
  const pinsState = spawnSync("node", ["scripts/wasm-pins.mjs", "--state"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const engine = touchesEngine(ROOT, snap.commit) || pinsState !== "current" ? "rebuilt" : "pinned";
  // (the plan is the snapshot's own, the commit every lane runs: an edit to the tree after the snapshot, a matrix
  //  value removed say, never changes what the units are)
  const planDir = join(a.tmp, "plan");
  mkdirSync(planDir, { recursive: true });
  //  (checked out through an index of its own, every tracked file: git archive would leave out export-ignore paths)
  const ar = planTree(ROOT, snap.commit, planDir);
  if (ar.status !== 0) throw new Error(`the snapshot's tree for the plan: ${String(ar.stderr).trim().split("\n").pop()}`);
  const pl = spawnSync("python3", listArgs(a.tier), { cwd: planDir, encoding: "utf8" });
  rmSync(planDir, { recursive: true, force: true });
  if (pl.status !== 0) throw new Error(`ci-local.py --list-json: ${String(pl.stderr).trim().split("\n").pop()}`);
  const tiers = JSON.parse(readFileSync(join(ROOT, "ci", "test-tiers.json"), "utf8"));
  const on = spawnSync("python3", ["-I", "-c", RUNS_ON, ".github/workflows/ci.yml"], { cwd: ROOT, encoding: "utf8" });
  if (on.status !== 0) throw new Error(`ci.yml's runs-on: ${String(on.stderr).trim().split("\n").pop()}`);
  // (and on macOS, the jobs that read Linux's /proc: ci/test-tiers.json's linux_only)
  // (the jobs with an actions/setup-python step: each gets a fresh venv; the rest the tools' Python)
  const sp = spawnSync("python3", ["-I", "-c", SETUP_PYTHON, ".github/workflows/ci.yml"], { cwd: ROOT, encoding: "utf8" });
  if (sp.status !== 0) throw new Error(`ci.yml's setup-python jobs: ${String(sp.stderr).trim().split("\n").pop()}`);
  a.setupPython = new Set(JSON.parse(sp.stdout));
  const elsewhere = [...otherPlatform(JSON.parse(on.stdout), process.platform), ...(process.platform === "darwin" ? tiers.linux_only ?? [] : [])];
  const planned = JSON.parse(pl.stdout);
  // (refused before any lane or engine build: its temporary directory goes with it)
  let tp;
  try { tp = tierPlan(planned, tiers, { tier: a.tier, only: a.only, engine, elsewhere }); } catch (e) { rmSync(a.tmp, { recursive: true, force: true }); throw e; }
  const { jobs: whole, left } = tp;
  const jobs = splitUnits(whole, planned.units === true);
  if (engine === "rebuilt") a.built = buildEngine(a, snap.commit);
  // (every lane has the same engine, so the engine jobs pack like any other)
  const { packed, alone } = aloneSplit(jobs, tiers.alone);
  // (the alone jobs, on Linux with the cores to spare and --lanes 2 or more: one of the --lanes slots is theirs, on
  //  whole cores of their own, from the start, beside the other lanes, which with this process and every child they
  //  start keep to the other cores; else after the lanes, on the whole machine)
  let cores = null;
  if (alone.length && a.lanes >= 2 && process.platform === "linux") {
    cores = reserveCores(cpuList(/^Cpus_allowed_list:\s*(.*)$/m.exec(readFileSync("/proc/self/status", "utf8"))?.[1]), 4, siblingsOf);
    if (cores && spawnSync("taskset", ["-a", "-p", "-c", cores.packed, String(process.pid)], { stdio: "ignore" }).status !== 0) cores = null;
  }
  const width = cores ? a.lanes - 1 : a.lanes;
  const shards = planUnits(packed, width);
  console.log(`make test: ${whole.length} jobs (${jobs.length} units) in ${shards.length} lanes${alone.length ? `, ${alone.map((j) => j.name).join(", ")} alone` : ""} (${a.work})`);
  // (each failed job or unit runs once more, alone, as soon as its lane is done, while the other lanes still run: the
  //  retries share the machine with the tail instead of waiting for it)
  //  (at most --lanes retries at once, so a mass failure never runs them all together)
  //  (the lanes and the retries share --lanes slots: never more than --lanes jobs at once)
  //  (a job or unit that didn't pass, failed or missing, an interrupted combination say, is retried)
  //  (each retry has a lane of its own, numbered: sample#0 and a job sample-0 never share a checkout)
  const retries = [];
  const slot = limiter(width);
  let tries = 0;
  const runAlone = async (pin) => {
    const out = [];
    for (const { name: n } of alone) {
      const x = await lane(a, `alone-${n.replace("#", "-")}`, [n], snap.commit, port(), pin);
      let y = null;
      if (a.retry && statuses([x], [n])[n].status !== "pass") {
        console.log(`make test: ${n} didn't pass; once more, alone`);
        y = await lane(a, `again${++tries}-${n.replace("#", "-")}`, [n], snap.commit, port(), pin);
      }
      out.push([n, x, y]);
    }
    return out;
  };
  const aloneRun = cores ? runAlone(cores.alone) : null;
  // (held: its error is the run's, when the lanes are done)
  aloneRun?.catch(() => {});
  if (alone.length) console.log(cores ? `make test: ${alone.map((j) => j.name).join(", ")} on cores ${cores.alone}, the lanes on ${cores.packed}` : "make test: the alone jobs after the lanes");
  const results = await Promise.all(shards.map((s, i) => slot(() => lane(a, i, s.jobs, snap.commit, port())).then((x) => {
    if (a.retry) for (const n of s.jobs) if (statuses([x], [n])[n].status !== "pass") {
      console.log(`make test: ${n} didn't pass; once more, alone`);
      const p = slot(() => lane(a, `again${++tries}-${n.replace("#", "-")}`, [n], snap.commit, port())).then((y) => [n, y]);
      // (a retry's setup error is the run's error, when the lanes are done: never an unhandled rejection meanwhile)
      p.catch(() => {});
      retries.push(p);
    }
    return x;
  })));
  const again = await Promise.all(retries);
  for (const [n, x, y] of cores ? await aloneRun : await runAlone(null)) {
    shards.push({ jobs: [n] }); results.push(x);
    if (y) again.push([n, y]);
  }
  // (a setup refusal, the same in every lane, is one error, not a row of missing jobs)
  if (results.length && results.every((x) => !x.jobs.length && x.error)) throw new Error(`no lane ran a job: ${results[0].error} (log: ${results[0].log})`);
  const names = shards.flatMap((s) => s.jobs);
  const logs = Object.fromEntries(shards.flatMap((s, i) => s.jobs.map((n) => [n, results[i].logs?.[n] ?? results[i].log])));
  const st = statuses(results, names);
  for (const [i, x] of results.entries()) if (x.error) console.log(`make test: lane ${i}: ${x.error} (log: ${x.log})`);
  // (failed twice is a failure; failed, then passed alone, is flaky)
  for (const [n, y] of again) if (st[n].status !== "pass" && statuses([y], [n])[n].status === "pass") st[n].status = "flaky";
  const bad = names.filter((n) => st[n].status === "fail" || st[n].status === "missing");
  const r = {
    v: 1, tier: a.tier, outcome: bad.length ? "fail" : "pass", commit: snap.commit, dirty: snap.dirty, engine, lanes: shards.length - alone.length,
    minutes: Math.round((now() - t0) / 60_000), jobs: rounded(byJob(st)), units: rounded(st), left, logs,
    tails: Object.fromEntries(bad.map((n) => [n, tailOf(logs[n], baseOf(n), 30, 4000)])),
  };
  writeFileSync(join(a.work, "test-report.json"), JSON.stringify(r, null, 1));
  // (the clones, venvs and temporary files go; the logs and the report stay)
  if (!a.keep) {
    for (const n of readdirSync(a.work)) if (/^(lane|venv)-[a-z0-9-]+$/.test(n) || n === "engine-build") rmSync(join(a.work, n), { recursive: true, force: true });
    rmSync(a.tmp, { recursive: true, force: true });
  }
  const text = summary(r);
  writeFileSync(join(a.work, "test-report.txt"), text);
  process.stdout.write("\n" + text + `\nmake test: the report is ${join(a.work, "test-report.txt")}\n`);
  return r;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`make test: ${e.message}`); process.exit(2); }
  main(a).then((r) => process.exit(r.outcome === "pass" ? 0 : 1), (e) => { console.error(`make test: ${e.message}`); process.exit(2); });
}
