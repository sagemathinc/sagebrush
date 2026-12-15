#!/usr/bin/env node
// One PR's whole run on one VM (the one-night run of every ready PR against one pinned master, outside GitHub
// Actions): the in-VM half.  The launcher boots a VM per PR, installs the toolchains, and runs this as the
// unprivileged user, then prints the result line on the serial console and powers off.
//
//   node ci/pretest/oneshot.mjs --pr N --head SHA --master SHA --out FILE [--work DIR] [--lanes 8] [--cpus 32]
//       [--repo URL] [--env FILE] [--budget-min 150] [--ci-local FILE]
//
// --ci-local FILE: a trusted scripts/ci-local.py (fetched at this script's own sha) laid over master's and every
// merge's, for the plan and the lanes: tonight's master predates the --list-json and --report-json they need.
//
// 1. a whole clone (the lanes clone it locally, which a partial clone couldn't serve) with master and the head;
//    M = `git merge-tree --write-tree` of the two (a conflict is the result, and nothing runs);
// 2. the plan is MASTER's: its ci-local --list-json and its ci.yml's runners (the controller's masterPlan): Linux
//    jobs only, CI's own and other platforms' jobs left out;
// 3. the engine: rebuilt when the PR changes engine/ or master's pins are pending (they record an older engine): M's
//    five modules are built once, in a clone of M of their own, and every lane and every retry lays them in, so every
//    job tests M's engine (CI's own jobs build or install them the same way); engine-wasm, which builds them itself
//    from the pinned start, has a lane of its own, started at once.  Otherwise every job tests the engine M's pins
//    name, and engine-wasm isn't run;
// 4. --lanes lanes at once (planShards), each in its own local clone (sharing objects, writing nothing to another's
//    repository), its own TMPDIR and cpus/lanes CPUs, each one worker-run.mjs over its jobs;
// 5. every job that failed is run once more, alone, in a fresh clone, after the lanes, while the budget lasts:
//    failed twice is "fail", failed then passed is "flaky";
// 6. the result, one JSON object of at most 4 KB, to --out (whole, then renamed) and on stdout as
//    `sb-result {json}`:
//      {v, pr, head, master, tree, outcome: pass|fail|conflict|infra, why, engine, lanes, fail, flaky, missing,
//       jobs: {name: [status, seconds]}, minutes}
//    and before it, for each failed or missing job, the last lines of its lane's log as `sb-log <job> <line>` (each
//    lane's ci-local output goes to its own log file), so a failure says why on the console.
// --pr 0 is the CONTROL: master itself (--head must be --master), run the same way, so the table can tell a job that
// fails on master too (the environment) from one the PR broke.
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { masterPlan, mergeTree, planShards } from "./controller.mjs";
import { imageEnv } from "./worker-run.mjs";

export const REPO = "https://github.com/sagemathinc/sagebrush";
const WORKER = new URL("./worker-run.mjs", import.meta.url).pathname;
const SHA = /^[0-9a-f]{40}$/;
const MAX_LINE = 4000;
// (jobs ci-local can't run alone: examples-census reads the examples job's artifacts, which only CI passes between jobs)
export const NOT_ALONE = ["examples-census"];

export function parseArgs(argv) {
  const a = { work: "/var/lib/oneshot", lanes: 8, cpus: 32, repo: REPO, budgetMin: 150 };
  const keys = { "--pr": "pr", "--head": "head", "--master": "master", "--out": "out", "--work": "work", "--lanes": "lanes", "--cpus": "cpus", "--repo": "repo", "--env": "env", "--budget-min": "budgetMin", "--ci-local": "ciLocal" };
  for (let i = 0; i < argv.length; i++) {
    if (!keys[argv[i]] || i + 1 >= argv.length) throw new Error(`unknown argument ${JSON.stringify(argv[i])}`);
    a[keys[argv[i]]] = argv[++i];
  }
  for (const k of ["pr", "head", "master", "out"]) if (!a[k]) throw new Error(`--${k} is required`);
  for (const k of ["pr", "lanes", "cpus", "budgetMin"]) a[k] = Number(a[k]);
  if (!Number.isInteger(a.pr) || a.pr < 0) throw new Error("--pr is a PR number, or 0 for the master control");
  if (!SHA.test(a.head) || !SHA.test(a.master)) throw new Error("--head and --master are full shas");
  if (a.pr === 0 && a.head !== a.master) throw new Error("the control (--pr 0) runs master itself: --head is --master");
  if (!Number.isInteger(a.lanes) || a.lanes < 1 || a.lanes > 16) throw new Error("--lanes is 1 to 16");
  if (!Number.isInteger(a.cpus) || a.cpus < 1) throw new Error("--cpus is a count");
  return a;
}

const git = (cwd, args) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd, encoding: "utf8", maxBuffer: 64 << 20,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
const must = (r, what) => {
  if (r.status !== 0) throw Object.assign(new Error(`${what}: ${String(r.stderr).trim().split("\n").pop()}`), { why: what });
  return r.stdout.trim();
};

// Master's pins against master's own engine source (scripts/wasm-pins.mjs --state, in master's checkout): "current",
// or anything else (pending, or no answer: the engine is then rebuilt, never trusted)
export function pinsState(checkout) {
  const r = spawnSync(process.execPath, ["scripts/wasm-pins.mjs", "--state"], { cwd: checkout, encoding: "utf8", timeout: 120_000 });
  return r.status === 0 && /^[a-z-]{1,20}$/.test(r.stdout.trim()) ? r.stdout.trim() : "unknown";
}

// Does the PR change the engine (anything under engine/, or under cloud-core/, the browser cloud core's crate, one
// of the pinned modules too: design/wasm-artifacts.md section 13 "Adding a module"), from the merge base?
export function touchesEngine(dir, master, head) {
  // (--no-renames: a file moved out of engine/ names its old path too)
  // (-z: paths as they are, never quoted, so a non-ASCII name under engine/ still starts with it)
  const names = must(git(dir, ["diff", "--name-only", "--no-renames", "-z", `${master}...${head}`]), "diff");
  return names.split("\0").some((p) => p.startsWith("engine/") || p.startsWith("cloud-core/"));
}

// One lane: worker-run over its jobs in its own clone; resolves worker-run's result (or null)
function lane(a, base, i, jobs, tree, extraEnv, wasmDir = null) {
  const dir = join(a.work, `lane-${i}`);
  const tmp = join(a.work, `tmp-${i}`);
  const out = join(a.work, `result-${i}.json`);
  const logPath = join(a.work, `lane-${i}.log`);
  rmSync(out, { force: true });
  if (!existsSync(dir)) must(git(a.work, ["clone", "-q", "--shared", "--no-checkout", base, dir]), "clone");
  mkdirSync(tmp, { recursive: true });
  const args = [WORKER, "--repo", base, "--master", a.master, "--head", a.head, "--tree", tree, "--out", out, "--dir", dir, ...jobs.flatMap((j) => ["--jobs", j])];
  if (a.env) args.push("--env", a.env);
  if (a.ciLocal) args.push("--ci-local", a.ciLocal);
  if (wasmDir) args.push("--wasm-dir", wasmDir);
  // (TMPDIR as an argument too: glibc drops it from the environment of a node with file capabilities)
  args.push("--tmp", tmp);
  const env = { ...process.env, TMPDIR: tmp, SAGEBRUSH_CPUS: String(Math.max(1, Math.floor(a.cpus / a.lanes))), ...extraEnv };
  const fd = openSync(logPath, "w");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: a.work, env, stdio: ["ignore", fd, fd] });
    const finish = (r) => { try { closeSync(fd); } catch { /* (closed) */ } resolve(r); };
    child.on("close", () => {
      let r = null;
      try { r = JSON.parse(readFileSync(out, "utf8")); } catch { /* (no result: null) */ }
      finish(r && typeof r === "object" ? { ...r, log: logPath } : { log: logPath, jobs: [] });
    });
    child.on("error", () => finish({ log: logPath, jobs: [] }));
  });
}

// M's five modules, built once (CI's wasm-modules job, or its composite action on pending pins: build-engine, then
// check-fresh-wasm) in a clone of M of their own, within engine-wasm's own time bound (runSteps): -> {ok, dir (its
// wasm/), log, why}
export const BUILD_STEPS = [["scripts/build-engine.mjs"], ["scripts/check-fresh-wasm.mjs"]];
export const BUILD_MINUTES = 60;
export async function buildModules(a, base, tree, { steps = BUILD_STEPS, timeoutMs = BUILD_MINUTES * 60_000 } = {}) {
  const dir = join(a.work, "engine-build");
  const log = join(a.work, "engine-build.log");
  rmSync(dir, { recursive: true, force: true });
  must(git(a.work, ["clone", "-q", "--shared", "--no-checkout", base, dir]), "clone");
  const c = git(dir, ["-c", "user.name=pretest", "-c", "user.email=pretest@invalid", "commit-tree", tree, "-p", a.master, "-p", a.head, "-m", "pretest"]);
  const commit = must(c, "commit-tree");
  must(git(dir, ["checkout", "-q", "--force", "--detach", commit]), "checkout");
  const fd = openSync(log, "w");
  try {
    const x = await runSteps(steps, { cwd: dir, env: { ...process.env, SAGEBRUSH_CPUS: String(a.cpus) }, fd, timeoutMs });
    if (x.timedOut) {
      writeFileSync(fd, `--- oneshot: the build passed its bound (${Math.round(timeoutMs / 60_000)} min) and was killed\n`);
      return { ok: false, dir: null, log, why: "M's engine build timed out" };
    }
    if (x.code !== 0) return { ok: false, dir: null, log, why: "M's engine didn't build" };
  } finally {
    closeSync(fd);
  }
  return { ok: true, dir: join(dir, "wasm"), log };
}
// The build's steps, one after another, under a Python that is the subreaper of everything they start (Linux's
// PR_SET_CHILD_SUBREAPER, as ci-local.py is for a job's steps): what a step leaves runs on into the next step, and
// at the end, or when the bound sends TERM, every process left under it, by ancestry (a helper in a session or group
// of its own, or with an environment of its own, too), is killed and reaped; one that exits meanwhile is reaped at once
export const STEPS_RUNNER = `import ctypes, json, os, signal, subprocess, sys, time
if ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) != 0:
    sys.exit("can't become the subreaper of the build's processes")
def descendants():
    kids = {}
    for p in os.listdir("/proc"):
        if p.isdigit():
            try:
                with open(f"/proc/{p}/stat") as f:
                    ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            except (OSError, ValueError, IndexError):
                continue
            kids.setdefault(ppid, []).append(int(p))
    out, todo = [], [os.getpid()]
    while todo:
        for c in kids.get(todo.pop(), []):
            out.append(c)
            todo.append(c)
    return out
def sweep():
    for _ in range(20):
        left = descendants()
        if not left:
            return
        for p in left:
            try:
                os.kill(p, signal.SIGKILL)
            except ProcessLookupError:
                pass
        while True:
            try:
                if os.waitpid(-1, os.WNOHANG) == (0, 0):
                    break
            except ChildProcessError:
                break
        time.sleep(0.05)
def term(*_):
    sweep()
    os._exit(124)
signal.signal(signal.SIGTERM, term)
# (each step waited for by waiting for ANY child: what a step left and then exits is reaped at once, never left a
#  zombie that a later step would still see)
code = 0
for step in json.loads(sys.argv[1]):
    p = subprocess.Popen(step)
    while True:
        pid, status = os.waitpid(-1, 0)
        if pid == p.pid:
            code = os.waitstatus_to_exitcode(status)
            p.returncode = code
            break
    if code != 0:
        code = code if code > 0 else 128 - code
        break
sweep()
sys.exit(code)`;
function runSteps(steps, { cwd, env, fd, timeoutMs }) {
  return new Promise((done) => {
    const child = spawn("python3", ["-I", "-c", STEPS_RUNNER, JSON.stringify(steps.map((s) => [process.execPath, ...s]))], { cwd, env, stdio: ["ignore", fd, fd], detached: true });
    let timedOut = false, hard = null;
    const t = setTimeout(() => {
      timedOut = true;
      try { process.kill(child.pid, "SIGTERM"); } catch { /* (gone) */ }
      // (the runner ends what's under it on TERM; its own group is killed if it doesn't end)
      hard = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* (gone) */ } }, 30_000);
    }, timeoutMs);
    child.on("close", (code, sig) => { clearTimeout(t); clearTimeout(hard); done({ code: sig ?? code, timedOut }); });
    child.on("error", () => { clearTimeout(t); clearTimeout(hard); done({ code: "error", timedOut }); });
  });
}

// The modules a retry of job n lays in: the run's own build when it rebuilt the engine (engine-wasm builds its own)
export const retryWasm = (n, engine, built) => (engine === "rebuilt" && n !== "engine-wasm" ? built : null);
// A retry's state for job n: a retry that didn't run to its report proves nothing (missing: the failure stands)
export const retryState = (x, n) => (laneTrouble(x) ? "missing" : statuses([x], [n]).st[n] ?? "missing");
// The failed jobs to run again, in the plan's order
export const retryList = (all, st) => all.filter((n) => st[n] === "fail");

// Why a lane's result can't be trusted, or null: it ran its list to ci-local's report, nothing interrupted or left
export function laneTrouble(x) {
  if (!x || x.v !== 1 || !Array.isArray(x.jobs)) return "no result";
  if (x.error != null) return `${x.error}`.replace(/[^a-z_]/g, "").slice(0, 20) || "error";
  if (x.interrupted != null) return "interrupted";
  if (x.unresolved != null) return "processes left";
  if (x.failed === true && !x.jobs.some((j) => j?.ok !== true)) return "run failed with no job failed";
  return null;
}

// The lanes' results, per job: "pass" (all runs passed), "fail", or absent
function statuses(results, jobs) {
  const st = {}, secs = {};
  for (const r of results) {
    for (const j of r?.jobs ?? []) {
      if (!jobs.includes(j.name)) continue;
      st[j.name] = st[j.name] === "fail" || j.ok !== true ? "fail" : "pass";
      secs[j.name] = (secs[j.name] ?? 0) + (Number(j.seconds) || 0);
    }
  }
  return { st, secs };
}

export async function run(a, now = Date.now, extraEnv = {}) {
  const t0 = now();
  const r = { v: 1, pr: a.pr, head: a.head, master: a.master, tree: null, outcome: "infra", why: null, engine: null, pins: null, lanes: a.lanes, fail: [], flaky: [], missing: [], jobs: {}, minutes: 0 };
  const done = () => ((r.minutes = Math.round((now() - t0) / 60_000)), r);
  try {
    // (the toolchains' environment for this run's own steps too, master's plan included: sudo reset it)
    try {
      Object.assign(process.env, imageEnv(a.env));
    } catch (e) {
      throw Object.assign(e, { why: "env" });
    }
    mkdirSync(a.work, { recursive: true });
    const base = join(a.work, "base");
    if (!existsSync(join(base, ".git"))) must(git(a.work, ["clone", "-q", "--no-checkout", a.repo, base]), "clone");
    must(git(base, ["fetch", "-q", "--no-tags", "origin", a.master, a.head]), "fetch");
    const m = mergeTree(base, a.master, a.head);
    if (m.conflict) return (r.outcome = "conflict"), done();
    r.tree = m.tree;
    if (a.ciLocal && !existsSync(a.ciLocal)) throw Object.assign(new Error(`no ${a.ciLocal}`), { why: "ci-local" });
    const plan = masterPlan(base, base, a.master, false, { ciLocal: a.ciLocal ?? null });
    // (the engine the jobs test, as make test decides it: the merge's own, rebuilt, when the PR changes engine/ or when
    //  master's pins don't record master's own engine source (pending: the pinned modules are an older engine's, and
    //  master's own tests fail on them); else the pinned one. base is master's checkout here, after its plan)
    r.pins = pinsState(base);
    r.engine = touchesEngine(base, a.master, a.head) || r.pins !== "current" ? "rebuilt" : "pinned";
    const rebuilt = r.engine === "rebuilt";
    const wasmPlan = plan.jobs.find((j) => j.name === "engine-wasm");
    const wasmJob = rebuilt && !!wasmPlan;
    plan.jobs = plan.jobs.filter((j) => !NOT_ALONE.includes(j.name) && j.name !== "engine-wasm");
    // (engine-wasm's own lane, at once: it starts from the pins and builds the modules itself, as CI's does)
    const engineLane = wasmJob ? lane(a, base, "engine", ["engine-wasm"], m.tree, extraEnv) : null;
    let built = null;
    if (rebuilt) {
      // (within engine-wasm's own bound, as CI's; a step that throws still waits for engine-wasm's lane to end)
      let b;
      try {
        b = await buildModules(a, base, m.tree, { timeoutMs: (Number(wasmPlan?.timeout_minutes) > 0 ? Number(wasmPlan.timeout_minutes) : BUILD_MINUTES) * 60_000 });
      } catch (e) {
        if (engineLane) await engineLane;
        throw e;
      }
      if (!b.ok) {
        // (M's engine doesn't build: nothing else can test it; engine-wasm's own lane says why too)
        const x = engineLane ? await engineLane : null;
        if (x) r.jobs["engine-wasm"] = [statuses([x], ["engine-wasm"]).st["engine-wasm"] ?? "missing", 0];
        r.outcome = "fail";
        r.why = `${b.why}: no job ran on it`;
        r.fail = r.jobs["engine-wasm"]?.[0] === "fail" ? ["engine-wasm"] : [];
        r.diag = tailOf(b.log, "engine-build").map((l) => `engine-build ${l}`);
        return done();
      }
      built = b.dir;
    }
    const shards = planShards(plan, wasmJob ? Math.max(1, a.lanes - 1) : a.lanes, { engineTogether: false });
    const lanes = shards.map((s, i) => lane(a, base, i, s.jobs, m.tree, extraEnv, built));
    if (engineLane) shards.push({ jobs: ["engine-wasm"] }), lanes.push(engineLane);
    const all = shards.flatMap((s) => s.jobs);
    const results = await Promise.all(lanes);
    // (a lane that didn't run its list to its report: an error before its jobs, a cut-short or interrupted run, a process
    //  left behind, or a run that failed with no job failed (the engine's restore, say). Its jobs' results can't be
    //  trusted either way, so the run is infra)
    const broken = results.map((x, i) => [i, laneTrouble(x)]).find(([, t]) => t);
    const logOf = Object.fromEntries(shards.flatMap((s, i) => s.jobs.map((n) => [n, results[i]?.log])));
    const { st, secs } = statuses(results, all);
    // (each failed job once more, alone, in a fresh clone of its own, while the budget lasts, on the same engine)
    const failed = retryList(all, st);
    const again = {};
    for (const [k, n] of failed.entries()) {
      if ((now() - t0) / 60_000 > a.budgetMin) break;
      const x = await lane({ ...a, lanes: 1 }, base, `again-${k}`, [n], m.tree, extraEnv, retryWasm(n, r.engine, built));
      // (a retry that didn't run to its report proves nothing: the failure stands)
      again[n] = retryState(x, n);
    }
    for (const n of all) {
      const s = st[n] === "pass" ? "pass" : st[n] === "fail" ? (again[n] === "pass" ? "flaky" : "fail") : "missing";
      r.jobs[n] = [s, Math.round(secs[n] ?? 0)];
      if (s !== "pass") r[s].push(n);
    }
    r.outcome = r.fail.length || r.missing.length ? "fail" : "pass";
    r.diag = [...r.fail, ...r.missing].flatMap((n) => tailOf(logOf[n], n).map((l) => `${n} ${l}`)).slice(0, 120);
    if (r.missing.length === all.length) (r.outcome = "infra"), (r.why ??= "no job ran");
    if (broken) (r.outcome = "infra"), (r.why = `lane ${broken[0]}: ${broken[1]}`);
  } catch (e) {
    r.outcome = "infra";
    // (what failed, in a few plain words: the step, then the error's own first words)
    r.why = `${e?.why ?? "error"}: ${String(e?.message ?? e)}`.replace(/[^A-Za-z0-9 ._:\/=,+-]/g, " ").slice(0, 160);
  }
  return done();
}

// The last lines of the job's FAILING STEP from its lane log: ci-local heads each step `--- <job>[ combo]: <label>`
// and names the step that failed in its closing report (`FAIL ... <job>`, then `FAILED (<code>): <label>`). Without a
// named step, the job's last step; without any, the whole log. ci-local's closing report is never the tail (it's the
// skip list). Plain printable text, each line cut, so the console shows why.
export function tailOf(path, job, n = 12, width = 200) {
  let text;
  try { text = readFileSync(path, "utf8"); } catch { return ["(no log)"]; }
  const all = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/\r?\n/).filter((l) => l.trim());
  const rep = all.findLastIndex((l) => l === "==== ci-local report");
  const lines = rep < 0 ? all : all.slice(0, rep);
  const ofJob = (l) => l.startsWith(`--- ${job}`) && /[ :]/.test(l[4 + job.length] ?? " ");
  // (the report's failed step of this job: the FAILED line under its FAIL line, the last such)
  let failed = null;
  if (rep >= 0) {
    for (let i = rep + 1; i < all.length; i++) {
      const m = /^FAIL\s+[\d.]+ min {2}(\S+)/.exec(all[i]);
      if (!m || m[1] !== job) continue;
      for (let j = i + 1; j < all.length && /^\s/.test(all[j]); j++) if (/^\s+FAILED \(/.test(all[j])) failed = all[j].trim();
    }
  }
  const label = failed?.replace(/^FAILED \([^)]*\): /, "");
  let start = -1;
  for (let i = lines.length - 1; i >= 0 && start < 0; i--) if (ofJob(lines[i]) && label && lines[i].endsWith(`: ${label}`)) start = i;
  for (let i = lines.length - 1; i >= 0 && start < 0; i--) if (ofJob(lines[i])) start = i;
  let section = lines;
  if (start >= 0) {
    const next = lines.findIndex((l, i) => i > start && l.startsWith("--- "));
    section = lines.slice(start, next < 0 ? undefined : next);
  }
  const tail = failed ? [failed, ...section.slice(-(n - 1))] : section.slice(-n);
  return tail.map((l) => l.replace(/[^\x20-\x7e]/g, "?").slice(0, width));
}

// The line, at most 4 KB and always whole JSON: the per-job map goes first if it must, then the name lists are cut,
// then only the outcome and the SHAs are left
export function resultLine(r) {
  const { diag: _diag, ...rest } = r;
  const cut = (l) => (Array.isArray(l) ? l.slice(0, 20) : l);
  const tries = [
    rest,
    { ...rest, jobs: {}, truncated: true },
    { ...rest, jobs: {}, fail: cut(rest.fail), flaky: cut(rest.flaky), missing: cut(rest.missing), truncated: true },
    { v: rest.v, pr: rest.pr, head: rest.head, master: rest.master, outcome: rest.outcome, fail: [], flaky: [], missing: [], truncated: true },
  ];
  for (const t of tries) {
    const text = JSON.stringify(t);
    if (text.length <= MAX_LINE) return text;
  }
  return JSON.stringify({ v: 1, outcome: "infra", why: "result line too long", truncated: true });
}

export function writeOut(out, r) {
  const text = resultLine(r);
  writeFileSync(out + ".tmp", text + "\n", { mode: 0o644 });
  renameSync(out + ".tmp", out);
  return text;
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); ctl-1 runs ci/pretest
//  through /opt/pretest-ctl/current, a link that a deploy may swap while it starts)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`oneshot: ${e.message}`);
    process.exit(2);
  }
  const r = await run(a);
  // (the result line first, and no process.exit: a pipe that's slow to drain still gets every line, then the exit)
  const text = writeOut(a.out, r);
  console.log(`sb-result ${text}`);
  for (const l of r.diag ?? []) console.log(`sb-log ${a.pr} ${l}`);
  process.exitCode = r.outcome === "pass" ? 0 : 1;
}
