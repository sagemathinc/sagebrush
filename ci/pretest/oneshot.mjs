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
// 3. the engine: rebuilt (engine-wasm, then the jobs that test it, in one lane) only when the PR changes engine/;
//    otherwise every job tests the engine M's pins name, and the engine jobs are packed like the rest;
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
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ENGINE_ORDER, masterPlan, mergeTree, planShards } from "./controller.mjs";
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

// Does the PR change the engine (anything under engine/, from the merge base)?
export function touchesEngine(dir, master, head) {
  // (--no-renames: a file moved out of engine/ names its old path too)
  // (-z: paths as they are, never quoted, so a non-ASCII name under engine/ still starts with it)
  const names = must(git(dir, ["diff", "--name-only", "--no-renames", "-z", `${master}...${head}`]), "diff");
  return names.split("\0").some((p) => p.startsWith("engine/"));
}

// One lane: worker-run over its jobs in its own clone; resolves worker-run's result (or null)
function lane(a, base, i, jobs, tree, extraEnv) {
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

// Whether a failed job may run again alone: never an engine job when this run rebuilt the engine (alone, it would
// test the pinned engine, and a failure against the rebuilt one would pass as flaky)
export const retryable = (n, engine) => !(engine === "rebuilt" && ENGINE_ORDER.includes(n));
// A retry's state for job n: a retry that didn't run to its report proves nothing (missing: the failure stands)
export const retryState = (x, n) => (laneTrouble(x) ? "missing" : statuses([x], [n]).st[n] ?? "missing");
// The failed jobs to run again, in the plan's order
export const retryList = (all, st, engine) => all.filter((n) => st[n] === "fail" && retryable(n, engine));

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
    plan.jobs = plan.jobs.filter((j) => !NOT_ALONE.includes(j.name) && !(r.engine === "pinned" && j.name === "engine-wasm"));
    const shards = planShards(plan, a.lanes, { engineTogether: r.engine === "rebuilt" });
    const all = shards.flatMap((s) => s.jobs);
    const results = await Promise.all(shards.map((s, i) => lane(a, base, i, s.jobs, m.tree, extraEnv)));
    // (a lane that didn't run its list to its report: an error before its jobs, a cut-short or interrupted run, a process
    //  left behind, or a run that failed with no job failed (the engine's restore, say). Its jobs' results can't be
    //  trusted either way, so the run is infra)
    const broken = results.map((x, i) => [i, laneTrouble(x)]).find(([, t]) => t);
    const logOf = Object.fromEntries(shards.flatMap((s, i) => s.jobs.map((n) => [n, results[i]?.log])));
    const { st, secs } = statuses(results, all);
    // (each failed job once more, alone, in a fresh clone of its own, while the budget lasts; never an engine job when
    //  this run rebuilt the engine: alone, it would test the pinned one)
    const failed = retryList(all, st, r.engine);
    const again = {};
    for (const [k, n] of failed.entries()) {
      if ((now() - t0) / 60_000 > a.budgetMin) break;
      const x = await lane({ ...a, lanes: 1 }, base, `again-${k}`, [n], m.tree, extraEnv);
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
export function tailOf(path, job, n = 12) {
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
  return tail.map((l) => l.replace(/[^\x20-\x7e]/g, "?").slice(0, 200));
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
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
