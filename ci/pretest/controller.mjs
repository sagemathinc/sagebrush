#!/usr/bin/env node
// The pretest controller, step 1 of the rollout (design: the pretest service, §1 and §6): measure a given list of
// PRs, one run each, sharded across fresh worker VMs, and append one measurement line per PR to a JSONL file.
// Step 1 posts nothing to GitHub and holds no GitHub credential: the repository is public, read anonymously.
//
//   node ci/pretest/controller.mjs --prs 3701,3702 --bare DIR --master-checkout DIR --out runs.jsonl
//       [--shards K] [--vm ci/pretest/vm.mjs] [--repo URL] [--long] [--post --app-id N] [--ledger FILE]
//   ... --base REF|SHA   each PR merged onto that branch or exact commit instead of master (record only: never posted)
//   node ci/pretest/controller.mjs --pins LIST.jsonl --bare DIR --master-checkout DIR --out runs.jsonl ...
//       (a replay: each {"pr", "head", "base"} measured at that head against that base, record only, never posted)
//
// With --post, each measured head also gets a neutral `pretest` check run with the measurement (ci/pretest/github.mjs);
// the line is written first, and a post that fails changes nothing else.
//
// Before anything else it runs the §4 preflight (ci/pretest/preflight.mjs), and starts no run unless it passes.
//
// It never runs PR content (C3):
//   - M is `git merge-tree --write-tree master head` in a bare repo: no checkout, filters, hooks or LFS;
//   - the plan (the jobs, their runs and timeouts) is master's own `ci-local.py --list-json`, run in a checkout of
//     master that this controller owns, never the PR's copy.
// Everything that touches GCP or SSH is vm.mjs's pretestVm() (create, check, exec, fetch, destroy); this file never
// sees a credential.  What binds a result is the controller's own choice: the head and master it chose and merged, and the
// job names from its own plan (C4).  A worker's result.json is believed only about its own shard's jobs, by name
// from that shard's list; anything else in it is ignored, and a result that doesn't parse is an infrastructure
// failure, never a red.
import { spawn, spawnSync } from "node:child_process";
import { Worker } from "node:worker_threads";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { CHECK_ITEMS, clean } from "./vm.mjs";
import { boundTail, ENGINE_USERS, redact, redactLine, tailBounds, TAIL_JOBS, TAIL_ALL_MAX } from "./worker-run.mjs";

export const REPO = "https://github.com/sagemathinc/sagebrush";
// (the worker's result: written by worker-run as the PR uid, read by vm.fetch by its bare name in /var/lib/pretest)
export const RESULT = "/var/lib/pretest/result.json";
export const RESULT_NAME = "result.json";
// (vm.mjs's limit on each argv word: a long job list is split across repeated --jobs)
const ARG_MAX = 200;
export const MAX_RESULT = 1024 * 1024;
// (worker-run.mjs's ERRORS: where a worker's run stopped before its jobs)
export const WORKER_ERRORS = ["bad_args", "env", "fetch", "merge", "conflict", "tree_mismatch", "checkout", "wasm_fetch", "no_plan", "no_report"];
// (the engine jobs run in this order in one shard: engine-wasm rebuilds the engine that the ones after it test)
export const ENGINE_ORDER = ["engine-rust", "engine-unsafe-sweep", "engine-wasm", "node-tests", "language-node", "engine-modes", "engine-cpython"];
// (CI's, not pretest's: wasm-pins runs only on master's push, with the pins App)
// (jobs never run by a pretest: master's own writes, which commit, push, open PRs or hold publishing secrets)
// (nightly-red: GitHub runs it only on the schedule, after ci itself failed; run here it fails every time)
export const EXCLUDE = ["wasm-pins", "wasm-publish", "core-api-stamp", "nightly-red"];
// (a job's weight in the packing: its runs times GitHub's own median minutes per run (durations.json, from
//  scripts/pretest-durations.mjs, never edited by hand); a job without one weighs its timeout, capped, since a timeout
//  is a bound and not a duration)
const WEIGHT_CAP = 45;
// (how far above a job's slowest green run its timeout may be raised and still be room for a slow machine, not a longer
//  job: one GitHub machine can take about twice as long as another for the same job)
export const ROOM = 1.6;
export const DURATIONS = (() => {
  try { return JSON.parse(readFileSync(new URL("./durations.json", import.meta.url), "utf8")); } catch { return { minutes: {} }; }
})();
// (a job split into parts after durations.json's window: its median there is the whole job's, so each part weighs its
//  share of it and not all of it again.  Per part, in ci.yml's matrix order: its seconds on the slower machines, Dec 24
//  2026, the setup included; whole: the job's before the split.  It holds only for medians recorded before `since`, for
//  as many parts, and for a timeout no longer than the one here: after a refresh, or for a part added or a timeout
//  raised, each part weighs as any other job's combination does.  runs: how many parts the job had before, when it
//  was split already: its median is then one part's, and whole is all of them together)
// (web-hosts: the suites' medians in 23 runs of Dec 28 2026, two at a time, and 86 s of setup in each part)
// (web-artifacts: the same, in 18 runs, with 130 s of setup and builds in each.  language-node: three shards' medians of
//  that day, 60 s of setup in each, in four.  engine-modes: the medians of 20 runs, 53 s of setup in each; the .sage
//  files in three parts for two)
// (web-sync: the parts' medians in five green master runs of Dec 29 2026, about 110 s of setup in each; hosted-long took two
//  suites, 13 and 8 minutes, from hosted-sync and hosted-ui, and my-files on Dec 30 six from lti-b,
//  whose median was 16 minutes by then: both by their suites' times that day)
// (long: the seconds of the long tier's parts where they aren't the short tier's: a part it adds after the others, or one it
//  gives more to do; timeout_minutes_long: its timeout, where it is another.  From the nightly runs of Dec 26 to 30 2026:
//  share-dialog-2 grew from 531 to 729 s, its last; of web-artifacts, split since Dec 28, part 1 took
//  1673 s on Dec 30, a whole run with one red row, and part 2 1899 s.  A refresh of durations.json gives these rows new
//  seconds and a new since in the same commit: without them the long parts weigh the short tier's median, too little)
// (web-runner: master's run of Dec 30 2026, 06:40, three suites at a time and 108 s of setup in each part)
export const SPLITS = {
  "engine-modes": { since: "2026-12-28T06:30", timeout_minutes: 35, runs: 3, whole: 3998, parts: { "sage-1": 1081, "sage-2": 1081, "sage-3": 1081, "magma, matlab": 802 } },
  "language-node": { since: "2026-12-28T06:30", timeout_minutes: 30, runs: 3, whole: 3924, parts: { 1: 996, 2: 996, 3: 996, 4: 996 } },
  "web-artifacts": { since: "2026-12-28T06:30", timeout_minutes: 20, whole: 1060, parts: { 1: 633, 2: 594 }, timeout_minutes_long: 40, long: { 1: 1673, 2: 1899 } },
  "web-hosts": { since: "2026-12-28T06:30", timeout_minutes: 20, whole: 1163, parts: { 1: 643, 2: 621 } },
  "web-runner": { since: "2026-12-30T06:40", timeout_minutes: 40, whole: 2040, parts: { "1/2": 1102, "2/2": 1113 } },
  "web-sync": { since: "2026-12-29T19:00", timeout_minutes: 40, runs: 11, whole: 11161, parts: { core: 730, "core-b": 498, client: 396, pwa: 951, lti: 933, "lti-b": 500, "my-files": 700, "hosted-sync": 990, "hosted-site": 1054, "hosted-ui": 1470, "hosted-tiered": 1384, "hosted-long": 1410, "hosted-portable": 734 }, long: { "share-dialog-2": 729 } },
};
// (a job newer than durations.json's window: it has no median, so until the next refresh it weighs these minutes, an
//  estimate, instead of its timeout.  from: what they are.  It holds only without a median of its own, for medians
//  recorded before `since`, for as many runs, and for a timeout no longer than the one here; else the job weighs its
//  timeout, as any without a median, and the row can go)
// (the long tier's two controls: the window of Dec 28 2026 has no run of that tier.  The medians of its nightly runs of
//  Dec 26 to 30: 1946 to 2248 s and 1655 to 2113 s)
export const ESTIMATES = {
  "export-controls": { since: "2026-12-31", timeout_minutes: 60, runs: 1, minutes: 34 },
  "lookalike-controls": { since: "2026-12-31", timeout_minutes: 45, runs: 1, minutes: 30.7 },
};
export function estimated(j, { durations = DURATIONS, estimates = ESTIMATES } = {}) {
  const x = Object.hasOwn(estimates, j.name) ? estimates[j.name] : null, last = durations?.window?.last;
  if (!x || Number.isFinite(Number(durations?.minutes?.[j.name]))) return null;
  return typeof last === "string" && last < x.since && j.runs === x.runs && j.timeout_minutes <= x.timeout_minutes ? x.minutes : null;
}
// (worker-run's ENGINE_USERS, the jobs that test the engine engine-wasm builds: with engineBuild, a shard holding any of
//  them builds M's modules itself first (--engine-build), and engine-wasm's own job runs in a shard with none)
export { ENGINE_USERS };
const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;
// (a unit: a job, or one matrix combination of it, name.i, or name.i+ for the i-th and every one after (ci-local's
//  job#i and job#i+): the last unit of a split job is i+, so a combination a PR adds still runs)
export const UNIT = /^[a-z0-9][a-z0-9-]*(\.[0-9]{1,4}\+?)?$/;
export const unitJob = (u) => String(u).split(".")[0];

const git = (dir, args) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd: dir, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, maxBuffer: 64 << 20,
  });

// ---- M, in the bare repo
export function fetchPr(bare, repo, pr, pin = null, base = "master") {
  const rev = (ref) => git(bare, ["rev-parse", "--verify", `${ref}^{commit}`]).stdout.trim();
  // (a replay (--pins): the head and the base GitHub tested, each fetched by its own sha, never the PR's or master's
  //  current ref; each must come back exactly as named (the security review's conditions on the replay, Dec 10))
  if (pin) {
    if (!SHA.test(pin.head) || !SHA.test(pin.base)) throw new Error(`the pin of PR ${pr} isn't two full shas`);
    const r = git(bare, ["fetch", "--quiet", "--no-tags", "--force", repo, `${pin.base}:refs/pretest/pin/${pr}/base`, `${pin.head}:refs/pretest/pin/${pr}/head`]);
    if (r.status !== 0) throw new Error(`fetch of PR ${pr}'s pinned head and base failed: ${r.stderr.trim()}`);
    const got = { master: rev(`refs/pretest/pin/${pr}/base`), head: rev(`refs/pretest/pin/${pr}/head`) };
    if (got.master !== pin.base || got.head !== pin.head) throw new Error(`PR ${pr}'s pinned shas came back different`);
    return got;
  }
  // (the base: master by default, or --base: another branch (e.g. ci-test-master) or an exact sha; a sha must come back
  //  as itself (William, Dec 9: "make the master branch a parameter that defaults to master"))
  const src = baseRefspec(base);
  const r = git(bare, ["fetch", "--quiet", "--no-tags", "--force", repo, `${src}:refs/pretest/master`, `refs/pull/${pr}/head:refs/pretest/pr/${pr}`]);
  if (r.status !== 0) throw new Error(`fetch of PR ${pr} failed: ${r.stderr.trim()}`);
  const got = { master: rev("refs/pretest/master"), head: rev(`refs/pretest/pr/${pr}`) };
  if (SHA.test(base) && got.master !== base) throw new Error(`the base ${base} came back as ${got.master}`);
  return got;
}
// A base for fetch: a full sha as itself, else a branch name exactly as git itself accepts one (git check-ref-format
// --branch: feature+ci yes, .hidden no) and not an option or a full ref; anything else is refused (Codex on #9917)
export function baseRefspec(base) {
  if (SHA.test(base)) return base;
  if (typeof base === "string" && base.length <= 200 && !base.startsWith("-") && !base.startsWith("refs/") && base !== "HEAD") {
    const r = spawnSync("git", ["check-ref-format", "--branch", base], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim() === base) return `refs/heads/${base}`;
  }
  throw new Error(`--base ${JSON.stringify(base)} is neither a full sha nor a branch name`);
}
// A replay list (--pins FILE): one JSON object a line, {"pr": N, "head": sha, "base": sha, "tree": sha}, each PR once:
// tree is the tree GitHub actually tested (its merge commit's); the replay's own merge must give exactly that tree, else
// the line is an error, never a measurement (the replay review's receipt 1). Returns the
// pins by PR, in file order, and the file's sha256, which goes on every line measured from it (the list is frozen
// before any result: the security review's condition 2)
export function readPins(path) {
  const raw = readFileSync(path);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const pins = new Map();
  for (const [i, l] of raw.toString("utf8").split("\n").entries()) {
    if (!l.trim()) continue;
    let o;
    try { o = JSON.parse(l); } catch { throw new Error(`--pins line ${i + 1} isn't JSON`); }
    if (!Number.isInteger(o?.pr) || o.pr < 1 || ![o.head, o.base, o.tree].every((x) => SHA.test(String(x)))) throw new Error(`--pins line ${i + 1} isn't {pr, head, base, tree} with full shas`);
    if (pins.has(o.pr)) throw new Error(`--pins names PR ${o.pr} twice`);
    pins.set(o.pr, { head: o.head, base: o.base, tree: o.tree });
  }
  if (!pins.size) throw new Error("--pins is empty");
  return { pins, sha256 };
}

// {tree} for a clean merge, {conflict: true} for a conflicting one; throws on anything else
export function mergeTree(bare, master, head) {
  if (!SHA.test(master) || !SHA.test(head)) throw new Error("master and head must be full shas");
  const r = git(bare, ["merge-tree", "--write-tree", "--no-messages", master, head]);
  if (r.status === 1) return { conflict: true };
  const tree = r.stdout.split("\n")[0].trim();
  if (r.status !== 0 || !SHA.test(tree)) throw new Error(`merge-tree failed: ${r.stderr.trim()}`);
  return { tree };
}

// ---- the plan: master's ci-local.py --list-json, in the controller's own checkout of master
// (ciLocal: a trusted ci-local.py laid over the checkout's, for a master older than the one this needs)
export function masterPlan(checkout, bare, master, long = false, { ciLocal = null } = {}) {
  const f = git(checkout, ["fetch", "--quiet", "--no-tags", bare, master]);
  const co = f.status === 0 ? git(checkout, ["checkout", "--quiet", "--force", "--detach", master]) : f;
  // (nothing left from an earlier checkout can shadow master's own files)
  const c = co.status === 0 ? git(checkout, ["clean", "-ffdxq"]) : co;
  if (c.status !== 0) throw new Error(`master's checkout failed: ${c.stderr.trim()}`);
  if (ciLocal) copyFileSync(ciLocal, join(checkout, "scripts", "ci-local.py"));
  const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json", ...(long ? ["--long"] : [])], { cwd: checkout, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`master's ci-local.py --list-json failed: ${r.stderr.trim().split("\n").pop()}`);
  const plan = JSON.parse(r.stdout);
  // (a job on another platform's runner, macOS or Windows, stays CI's: the workers are Linux)
  const on = spawnSync("python3", ["-I", "-c", RUNS_ON, ".github/workflows/ci.yml"], { cwd: checkout, encoding: "utf8" });
  if (on.status !== 0) throw new Error(`master's ci.yml runs-on couldn't be read: ${on.stderr.trim().split("\n").pop()}`);
  const other = JSON.parse(on.stdout);
  return {
    // (units: the plan's ci-local takes job#i, so planShards may split a job's combinations)
    units: plan.units === true,
    // (the tier: planShards compares its timeouts with the ones durations.json recorded for this tier)
    long: long === true,
    jobs: plan.jobs.filter((j) => !Object.hasOwn(other, j.name)),
    skipped: [...plan.skipped, ...plan.jobs.filter((j) => Object.hasOwn(other, j.name)).map((j) => ({ name: j.name, why: `runs on ${other[j.name]}` }))],
  };
}
// (the jobs whose runs-on is a literal label that isn't Ubuntu's: {name: label})
const RUNS_ON = `import json, sys, yaml
jobs = yaml.safe_load(open(sys.argv[1]))["jobs"]
print(json.dumps({n: j["runs-on"] for n, j in jobs.items() if isinstance(j.get("runs-on"), str) and "\${{" not in j["runs-on"] and not j["runs-on"].startswith("ubuntu-")}))`;

// The plan's jobs in K shards: the engine jobs together and in order, the rest packed by weight (largest first,
// each into the lightest shard).  Each shard's jobs keep the plan's order.  With engineTogether false (a run with no
// engine-wasm, testing the pinned engine), the engine jobs are packed like any other.
// With units, a job with several matrix combinations (the plan says units: ci-local takes job#i) is split into one
// unit per combination, packed apart.  With engineBuild (and at least 2 shards), the engine jobs aren't kept together:
// each shard holding an ENGINE_USERS unit builds M's modules first (its `engine`, and the build's weight, engine-wasm's),
// and engine-wasm's own job goes to a shard holding none of them.  Weights: durations' median minutes per run
// (a job whose timeout grew since its median was recorded, past ROOM times its slowest run: at least its timeout, capped; a part of a job split since:
// its share, SPLITS; a job newer than the medians: its estimate, ESTIMATES).
export function planShards(plan, k, { engineTogether = true, units = false, engineBuild = false, durations = DURATIONS, splits = SPLITS, estimates = ESTIMATES } = {}) {
  if (!Number.isInteger(k) || k < 1) throw new Error("the shard count must be a positive integer");
  // (a job id outside the form a worker's arguments can carry is refused, never silently left out of the run)
  const odd = plan.jobs.find((j) => !JOB.test(String(j.name)));
  if (odd) throw new Error(`a job id this can't pass to a worker: ${JSON.stringify(String(odd.name)).slice(0, 80)}`);
  const jobs = plan.jobs.filter((j) => !EXCLUDE.includes(j.name));
  const pos = new Map(jobs.map((j, i) => [j.name, i]));
  const med = (n) => Number(durations?.minutes?.[n]);
  // (a job whose timeout this plan raised past the one its median was recorded under (durations' timeout_minutes) may
  //  now run longer than the median says, which only a refresh after merge can show: it weighs at least its timeout,
  //  capped, so a guard on the shards' weights sees the growth in review)
  // (an own number only: a job may be named "constructor"; the long tier's plan (masterPlan's long) against the long
  //  tier's timeouts, timeout_minutes_long, so a job the long tier gives a longer timeout isn't a raise there)
  // (but a raise to at most ROOM times the job's slowest green run (durations' slowest_seconds) is room for a slow machine: the
  //  job takes no longer, so its median stands.  A job with no slowest run recorded has no such room, and one with no
  //  median weighs its timeout, below, so a new slow job is never weighed as a fast one)
  const rec = plan.long === true ? durations?.timeout_minutes_long : durations?.timeout_minutes;
  const was = (n) => (rec && Object.hasOwn(rec, n) && typeof rec[n] === "number" ? rec[n] : NaN);
  const slow = durations?.slowest_seconds;
  const slowest = (n) => (slow && Object.hasOwn(slow, n) && typeof slow[n] === "number" ? slow[n] : 0);
  const raised = (j) => Number.isFinite(was(j.name)) && j.timeout_minutes > was(j.name) && j.timeout_minutes * 60 > ROOM * slowest(j.name);
  const perRun = (j) => {
    const cap = Math.min(j.timeout_minutes, WEIGHT_CAP);
    if (!(Number.isFinite(med(j.name)) && med(j.name) >= 0)) return Math.min(estimated(j, { durations, estimates }) ?? cap, cap);
    return raised(j) ? Math.max(med(j.name), cap) : med(j.name);
  };
  // (each combination's weight, in the matrix's order)
  const last = durations?.window?.last;
  const perPart = (j) => {
    const x = Object.hasOwn(splits, j.name) ? splits[j.name] : null, parts = x ? Object.values({ ...x.parts, ...(plan.long === true ? x.long : {}) }) : [];
    const holds = x && typeof last === "string" && last < x.since && parts.length === j.runs && j.timeout_minutes <= ((plan.long === true ? x.timeout_minutes_long : null) ?? x.timeout_minutes);
    return Array.from({ length: j.runs }, (_, i) => perRun(j) * (holds ? ((x.runs ?? 1) * parts[i]) / x.whole : 1));
  };
  const w = (j) => perPart(j).reduce((t, x) => t + x, 0);
  const build = engineBuild && k >= 2 && jobs.some((j) => ENGINE_USERS.includes(j.name));
  const together = (j) => !build && engineTogether && ENGINE_ORDER.includes(j.name);
  const byName = new Map(jobs.map((j) => [j.name, j]));
  // (unit: {names: unit ids, weight, user: tests the engine, wasm: engine-wasm's own job})
  const list = [];
  for (const j of jobs.filter((x) => !together(x))) {
    const flags = { user: build && ENGINE_USERS.includes(j.name), wasm: build && j.name === "engine-wasm" };
    if (units && plan.units === true && j.runs > 1) {
      for (let i = 0; i < j.runs; i++) list.push({ names: [`${j.name}.${i}${i === j.runs - 1 ? "+" : ""}`], weight: perPart(j)[i], ...flags });
    } else list.push({ names: [j.name], weight: w(j), ...flags });
  }
  const engine = jobs.filter(together);
  if (engine.length) list.push({ names: engine.map((j) => j.name), weight: engine.reduce((t, j) => t + w(j), 0) });
  const order = (u) => pos.get(unitJob(u.names[0])) * 1e4 + (Number(String(u.names[0]).split(".")[1]?.replace("+", "")) || 0);
  // (engine-wasm's own job is placed first, so a shard without a build is always left for it: the engine-testing units
  //  then avoid its shard, and there's always another one, k >= 2)
  list.sort((a, b) => b.wasm - a.wasm || b.weight - a.weight || order(a) - order(b));
  // (the build is engine-wasm's: its weight and timeout from the plan, or from the plan before a train's Train-Jobs
  //  filtered engine-wasm out (engineWasm), so a partial train's shard still counts its build)
  const wasmJob = byName.get("engine-wasm") ?? plan.engineWasm ?? null;
  const buildW = wasmJob ? perRun(wasmJob) : (Number.isFinite(med("engine-wasm")) ? med("engine-wasm") : 0);
  const shards = Array.from({ length: k }, () => ({ names: [], weight: 0, engine: false, wasm: false }));
  for (const u of list) {
    // (engine-wasm's own job never shares a shard with an engine build, whose modules it would rebuild over)
    const ok = shards.filter((s) => !(u.wasm && s.engine) && !(u.user && s.wasm));
    const cost = (s) => s.weight + u.weight + (u.user && !s.engine ? buildW : 0);
    const s = ok.reduce((m, x) => (cost(x) < cost(m) ? x : m));
    s.weight = cost(s);
    s.names.push(...u.names);
    if (u.user) s.engine = true;
    if (u.wasm) s.wasm = true;
  }
  // (a unit's limit: one combination's timeout; the last, i+, may run combinations a PR added, so it gets the whole
  //  job's (its runs times the timeout), as the job had before it was split)
  const timeout = (u) => byName.get(unitJob(u)).timeout_minutes * (u.includes(".") && !u.endsWith("+") ? 1 : byName.get(unitJob(u)).runs);
  return shards
    .filter((s) => s.names.length)
    .map((s) => {
      const names = s.names.sort((a, b) => order({ names: [a] }) - order({ names: [b] }));
      const buildMin = s.engine && wasmJob ? wasmJob.timeout_minutes : 0;
      return {
        jobs: names,
        runs: Object.fromEntries(names.map((n) => [n, n.includes(".") ? 1 : byName.get(n).runs])),
        minutes: names.reduce((t, n) => t + timeout(n), 0) + buildMin,
        weight: Math.round(s.weight * 10) / 10,
        ...(s.engine ? { engine: true } : {}),
      };
    });
}

// ---- a worker's result, believed only about its own shard
// -> {ok: true, jobs: {name: "pass"|"fail"|"missing"}, seconds: {name: n}} or {ok: false, why}
// A job passes with at least one run and none failed, fails with a failed run, and is missing with none.
export function readResult(buf, { tree, shard }) {
  if (buf == null) return { ok: false, why: "no_result" };
  if (buf.length > MAX_RESULT) return { ok: false, why: "too_large" };
  let r;
  try { r = JSON.parse(buf.toString("utf8")); } catch { return { ok: false, why: "not_json" }; }
  if (r === null || typeof r !== "object" || r.v !== 1) return { ok: false, why: "bad_version" };
  // (the controller decided the merge: a worker's own "conflict" is an error like any other. Which one is kept, from
  //  worker-run's own list only, so a run that didn't reach its jobs says where it stopped; anything else is "other")
  //  The worker's detail, PR-controlled text, is redacted and bounded again here, and goes to runs.jsonl only)
  if (r.error != null) {
    const detail = redact(r.detail);
    return { ok: false, why: `worker_error: ${WORKER_ERRORS.includes(r.error) ? r.error : "other"}`, ...(detail ? { workerDetail: detail } : {}) };
  }
  if (r.tree !== tree) return { ok: false, why: "tree_mismatch" };
  if (!Array.isArray(r.jobs)) return { ok: false, why: "bad_jobs" };
  // (no prototype: a job may be named like an Object member, constructor or toString)
  const jobs = Object.create(null), seconds = Object.create(null), seen = Object.create(null);
  for (const x of r.jobs) {
    if (!x || typeof x !== "object" || !Object.hasOwn(shard.runs, x.name)) continue;
    seen[x.name] = (seen[x.name] ?? 0) + 1;
    if (x.ok !== true) jobs[x.name] = "fail";
    const s = Number(x.seconds);
    if (Number.isFinite(s) && s >= 0 && s < 86400) seconds[x.name] = (seconds[x.name] ?? 0) + s;
  }
  // (a unit past M's own combinations, the PR having shrunk the job's matrix: nothing of it to run, as a job's runs are
  //  M's own; only one of this shard's own units, and only a combination unit)
  const beyond = new Set(Array.isArray(r.beyond) ? r.beyond.filter((u) => typeof u === "string" && u.includes(".") && Object.hasOwn(shard.runs, u)) : []);
  // (the shard's engine build, when it was asked for one: believed only in its own form, a string of 64 hex; anything
  //  else is no build, and then the shard's engine-testing units can't have tested M's engine: missing, never pass)
  const e = r.engine;
  const hex = typeof e?.digest === "string" && /^[0-9a-f]{64}$/.test(e.digest);
  const engine = shard.engine ? { ok: e?.ok === true && hex, digest: hex ? e.digest : null } : null;
  for (const n of shard.jobs) {
    // (a PR may change a job's matrix, so its run count is M's, not master's plan's: at least one run, none failed)
    if (jobs[n] !== "fail") jobs[n] = seen[n] >= 1 ? "pass" : beyond.has(n) && !seen[n] ? "pass" : "missing";
    if (engine && !engine.ok && ENGINE_USERS.includes(unitJob(n)) && jobs[n] === "pass") jobs[n] = "missing";
    seconds[n] = Math.round(seconds[n] ?? 0);
  }
  // (the run itself failed, its cleanup or the restore of the engine, with no job failed: not a pass)
  const jobTails = readTails(r.job_tails, shard, new Set(Object.keys(jobs).filter((n) => jobs[n] === "fail")));
  // (ran: the worker reported at least one of the shard's own units as run; a unit passed only as beyond M's matrix, or a
  //  job M dropped (absent), never ran: #6275's over-plan measure counts only a shard whose jobs ran, Codex on #11097)
  return { ok: true, jobs, seconds, ran: Object.keys(seen).length > 0, runFailed: r.failed !== false, ...(engine ? { engine } : {}), ...(jobTails ? { jobTails } : {}) };
}

// The worker's failing jobs' tails (the security review's T2): believed only as an object of this shard's own units to arrays of strings,
// within the bounds; each line redacted again; anything off-shape drops them all.  For runs.jsonl only, never posted
export function readTails(t, shard, failed = null) {
  if (t == null) return null;
  if (typeof t !== "object" || Array.isArray(t)) return null;
  const units = Object.keys(t);
  if (units.length > TAIL_JOBS || !units.every((u) => Object.hasOwn(shard.runs, u))) return null;
  const out = {};
  let all = 0;
  // (the 16 KB total holds for what the worker sent, as each tail's own bound does, before redaction trims it (Codex on
  //  #6514: a sent total of 16 KB + 1 was accepted after a trailing space was trimmed))
  // (every tail an array of strings first: a malformed one drops the tails, never throws (Codex on #6514: an object with
  //  toString: null threw here, and the shard's red became infra))
  if (!units.every((u) => Array.isArray(t[u]) && t[u].every((l) => typeof l === "string"))) return null;
  let sent = 0;
  for (const u of units) sent += Buffer.byteLength(t[u].join("\n"));
  if (sent > TAIL_ALL_MAX) return null;
  for (const u of units) {
    const lines = t[u];
    // (the bounds by the unit, which is the plan's own (checked above): node-tests' units 200 lines / 8 KB, others 40 / 2 KB)
    const b = tailBounds(u);
    if (!Array.isArray(lines) || lines.length > b.lines || !lines.every((l) => typeof l === "string")) return null;
    // (the bounds hold for what the worker sent, before redaction shrinks it; and a tail is for a failing unit only)
    if (Buffer.byteLength(lines.join("\n")) > b.max) return null;
    if (failed && !failed.has(u)) return null;
    // (redacted again, and bounded again as the worker bounds it: a redaction that lengthens a line (password: [ to
    //  password: [redacted]) costs that tail's oldest lines, never every job's tail: Codex on #6379)
    const red = boundTail(lines, u);
    const n = Buffer.byteLength(red.join("\n"));
    all += n;
    out[u] = red;
  }
  return all > TAIL_ALL_MAX ? null : out;
}
// The worker's heartbeat (the security review's closed form): integers only, at most 10 samples; anything else drops it
export const HEARTBEAT_NAME = "heartbeat.json", HEARTBEAT_MAX = 8192, HEARTBEAT_FETCH_MS = 20_000;
export function readHeartbeat(buf) {
  let h;
  try { h = JSON.parse(Buffer.from(buf ?? "").toString("utf8")); } catch { return null; }
  const int = (v) => Number.isSafeInteger(v) && v >= 0;
  if (!h || h.v !== 1 || !int(h.min_avail_kb) || !Array.isArray(h.samples) || h.samples.length > 10) return null;
  const keys = ["t", "avail_kb", "total_kb", "load100", "up_s"];
  const samples = h.samples.map((x) => (x && typeof x === "object" && keys.every((k) => int(x[k])) ? Object.fromEntries(keys.map((k) => [k, x[k]])) : null));
  return samples.every(Boolean) ? { min_avail_kb: h.min_avail_kb, samples } : null;
}

// The worker's arguments (vm.exec's forced command adds the sudo to the PR uid and worker-run itself)
export function workerArgv({ repo, master, head, tree, jobs, long, engine = false }) {
  const chunks = [];
  for (const n of jobs) {
    if (chunks.length && chunks[chunks.length - 1].length + 1 + n.length <= ARG_MAX) chunks[chunks.length - 1] += "," + n;
    else chunks.push(n);
  }
  return ["--repo", repo, "--master", master, "--head", head, "--tree", tree, ...chunks.flatMap((c) => ["--jobs", c]), "--out", RESULT, ...(long ? ["--long"] : []), ...(engine ? ["--engine-build"] : [])];
}

// ---- one shard on one fresh VM; retried once on a fresh VM after an infrastructure failure (never red).  A run that
// outlives its timeout on a live VM is the PR's (a hang, as a GitHub job's timeout is): red, final, never retried, so a
// PR can't buy itself another VM's minutes by hanging (the security review F4).  No
// capacity (vm.mjs's WORKERS or DAY_USD, a quota, or no spot capacity) is waited out with backoff, never a failure of
// the PR under test, and doesn't use up the retry.  A refusal of rights isn't retried: the project isn't as set up, so
// the controller stops.
export const BACKOFF_MIN = [1, 2, 4, 8, 15, 15, 15, 15, 15, 15, 15, 15];
// (the run's own budget (the coordinator, Dec 8): a PR's run ends RUN_BUDGET_MIN minutes after its shards start, whatever
//  their own limits; a shard still at work then is stopped and its VM destroyed, as infra with why run_budget (it's the
//  service's limit, not the PR's timeout, so never red), and no new attempt or backoff starts past it.  ctl-1's deploy
//  waits for a run only within this budget, so a run near GitHub's own time isn't cut short by master moving)
export const RUN_BUDGET_MIN = 120;
// (a wait that ends at the budget's end: p's value, or LATE once the budget is spent first, so the shard's cleanup
//  starts then, not when a slow readiness or fetch finally answers; p's own outcome is then ignored)
export const LATE = Symbol("late");
export function untilDeadline(p, deadline, now, sleep = sleepMs) {
  if (!Number.isFinite(deadline)) return p;
  const left = deadline - now();
  if (left <= 0) { Promise.resolve(p).catch(() => {}); return Promise.resolve(LATE); }
  // (the real timer is cleared once p answers, so no wait outlives its attempt; a test's sleep is its own)
  if (sleep === sleepMs) {
    let t;
    const late = new Promise((r) => { t = setTimeout(() => r(LATE), left); });
    return Promise.race([p, late]).finally(() => clearTimeout(t));
  }
  return Promise.race([p, Promise.resolve(sleep(left)).then(() => LATE)]);
}
// (the budget's clock, and only the budget's: wall time as it was at the process's start, advanced by the monotonic
//  clock, whole milliseconds, so a step of the wall clock (NTP) can't lengthen or shorten a run's budget once it started.
//  Run ids, busy-since, the ledger's day and spend stay on the wall clock: Codex on #6305)
export function steadyClock(wall = Date.now, mono = () => performance.now()) {
  const w0 = wall(), m0 = mono();
  return () => w0 + Math.floor(mono() - m0);
}
export const steadyNow = steadyClock();
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
export async function runShard(vm, { run, index, shard, repo, master, head, tree, long, deadline = Infinity }, now = Date.now, sleep = sleepMs) {
  const attempts = [];
  let waits = 0;
  for (let attempt = 0; attempt < 2; ) {
    if (now() >= deadline) { attempts.push({ outcome: "infra", why: "run_budget", vm_seconds: 0 }); break; }
    const a = await attemptShard(vm, { run, shard: `${index}${attempt ? "r" : ""}`, jobs: shard, repo, master, head, tree, long, deadline }, now, sleep);
    attempts.push(a);
    if (a.why === "run_budget") break;
    if (a.outcome === "capacity" && waits < BACKOFF_MIN.length) {
      await sleep(Math.max(0, Math.min(BACKOFF_MIN[waits++] * 60_000, deadline - now())));
      continue;
    }
    if (a.outcome !== "infra") break;
    attempt++;
  }
  return { index, jobs: shard.jobs, attempts, final: attempts[attempts.length - 1] };
}

async function attemptShard(vm, { run, shard, jobs, repo, master, head, tree, long, deadline }, now, sleep = sleepMs) {
  const t0 = now();
  let name = null, destroyFailed = false;
  const out = (outcome, extra = {}) => ({ outcome, vm_seconds: name ? Math.round((now() - t0) / 1000) : 0, ...extra });
  const a = await attemptOn(vm, { run, shard, jobs, repo, master, head, tree, long, deadline }, (n) => (name = n), out, now, sleep);
  if (name) {
    // (a VM that wasn't deleted is spend: it's recorded, never ignored)
    try { await vm.destroy(name); } catch { destroyFailed = true; }
  }
  return destroyFailed ? { ...a, destroy_failed: name } : a;
}

async function attemptOn(vm, { run, shard, jobs, repo, master, head, tree, long, deadline }, setName, out, now, sleep = sleepMs) {
  let name = null;
  try {
    let created;
    try {
      // (the VM layer asks this before every insert, after its credentials are fresh, so none is sent past the budget)
      created = await vm.create({ run, shard, expired: () => now() >= deadline });
    } catch (e) {
      const code = String(e?.code ?? "create");
      return out(code === "capacity" ? "capacity" : code === "rights" ? "rights" : "infra", { why: code.slice(0, 20), detail: detailOf(e) });
    }
    name = created.name;
    setName(name);
    // (waited for only until the budget's end: a VM still not ready then is cleaned up at once, not when it's ready)
    if ((await untilDeadline(created.ready, deadline, now, sleep)) === LATE || now() >= deadline) return out("infra", { why: "run_budget" });
    // (SEC D2: the owner drops and the resolver are present, or nothing runs)
    // (a failed or timed-out check runs nothing, and is retried once on a fresh VM, as any infrastructure failure)
    let failedChecks = [];
    const checked = await untilDeadline(vm.check(name, { onItems: (items) => { failedChecks = items; } }), deadline, now, sleep);
    if (checked === LATE) return out("infra", { why: "run_budget" });
    // (which checks failed, check-rules.sh's fixed names, when the worker said: the record shows the step)
    if (checked !== true) return out("infra", { why: "check_rules", ...(failedChecks.length ? { detail: failedChecks.join("; ") } : {}) });
    // (the shard's own limit, or what's left of the run's budget when that's sooner: then a timeout is the budget's)
    const own = (jobs.minutes + 20) * 60_000;
    const left = deadline - now();
    if (left <= 0) return out("infra", { why: "run_budget" });
    // (a limit that falls exactly at the budget's end is the budget's: infra, never the PR's red)
    const byBudget = left <= own;
    const timeoutMs = Math.floor(byBudget ? left : own);
    const x = await vm.exec(name, workerArgv({ repo, master, head, tree, jobs: jobs.jobs, long, engine: jobs.engine === true }), { timeoutMs });
    if (x.preempted) return out("infra", { why: "preempted" });
    if (x.timedOut && byBudget) return out("infra", { why: "run_budget" });
    if (x.timedOut) return out("red", { why: "timeout", jobs: Object.fromEntries(jobs.jobs.map((n) => [n, "missing"])), seconds: {} });
    // (the worker's heartbeat, when its run ended without a usable result (an exec that died, a worker killed, a result
    //  that's missing): fetched only before the budget's end, within HEARTBEAT_FETCH_MS and the budget; the VM is
    //  destroyed after, whatever the fetch did)
    const diag = async () => {
      let heartbeat = null;
      if (now() < deadline) {
        try {
          const hb = await untilDeadline(untilDeadline(vm.fetch(name, HEARTBEAT_NAME, HEARTBEAT_MAX), now() + HEARTBEAT_FETCH_MS, now, sleep), deadline, now, sleep);
          if (hb !== LATE) heartbeat = readHeartbeat(hb);
        } catch { /* (no heartbeat) */ }
      }
      return { ...(heartbeat ? { heartbeat } : {}), ...(created.type ? { type: String(created.type).slice(0, 40) } : {}) };
    };
    if (x.code == null) return out("infra", { why: "exec", ...(await diag()) });
    if (now() >= deadline) return out("infra", { why: "run_budget" });
    const got = await untilDeadline(vm.fetch(name, RESULT_NAME, MAX_RESULT), deadline, now, sleep);
    if (got === LATE) return out("infra", { why: "run_budget" });
    // (a result that came in only past the budget isn't believed: the run had ended)
    if (now() > deadline) return out("infra", { why: "run_budget" });
    const res = readResult(got, { tree, shard: jobs });
    if (!res.ok) return out("infra", { why: res.why, ...(res.workerDetail ? { workerDetail: res.workerDetail } : {}), ...(res.why === "no_result" ? await diag() : {}) });
    const red = Object.values(res.jobs).some((s) => s !== "pass");
    const eng = res.engine ? { engine: res.engine } : {};
    const tails = res.jobTails ? { jobTails: res.jobTails, ...(created.type ? { type: String(created.type).slice(0, 40) } : {}) } : {};
    if (!red && res.runFailed) return out("infra", { why: "runner_failed", jobs: res.jobs, seconds: res.seconds, exit: x.code, ...eng, ...tails });
    return out(red ? "red" : "green", { jobs: res.jobs, seconds: res.seconds, ran: res.ran, exit: x.code, ...eng, ...tails });
  } catch (e) {
    return out("infra", { why: "error", detail: detailOf(e) });
  }
}

// ---- one PR: M, the shards in parallel, one measurement line
// (progress: called with the count of shards done as each one finishes: a train's check run is updated from it)
// (alarm: called once for each shard still at work ALARM_MIN after the run's start, so a straggler shows in the log
//  before any limit ends it (the coordinator, Dec 8); timer: setTimeout, a parameter for the tests)
export const ALARM_MIN = 60;
// (the alarm's log line: the run's label (PR n, train id), the shard, its jobs and weight)
export const shardAlarm = (log, label) => (i, s) => log(`${label}: shard ${i} still running at ${ALARM_MIN} min (${s.jobs.length} jobs, weight ${s.weight} GitHub-min${s.engine ? ", engine build" : ""}): ${s.jobs.join(" ").slice(0, 300)}`);
// (a shard's measured minutes against its planned weight (#6275): the weights are durations.json's medians, so a job that
//  grew since they were taken passes the review-time guards (test-pretest's 70/80) unseen; the run itself shows it.  A
//  shard whose final attempt ran its jobs (green or red) for more than OVER_FACTOR times its weight plus OVER_SLACK_MIN
//  (the VM's boot and check, and a median's ordinary spread) is over its plan: in the line (over_weight), the log and
//  the check's summary)
export const OVER_FACTOR = 1.25, OVER_SLACK_MIN = 10;
export const overWeight = (weight, minutes) => Number.isFinite(weight) && Number.isFinite(minutes) && minutes > weight * OVER_FACTOR + OVER_SLACK_MIN;
export const overLines = (line, label) => (Array.isArray(line?.over_weight) ? line.over_weight : []).map((o) => `${label}: shard ${o.shard} ran ${o.minutes} min, over its planned weight of ${o.weight} GitHub-min (durations.json may be out of date): ${(line.shards?.[o.shard]?.jobs ?? []).join(" ").slice(0, 300)}`);
// (started: when the run began, the service's busy-since (its preflight and plan included), so the controller's budget and
//  the deploy's wait count from the same moment; without it, the shards' start)
// (budgetNow: the budget's own clock (steadyNow in the service); now stays the wall clock for the line's times. The run's
//  start (wall, busy-since's) is carried over as the time already spent, so both clocks agree on the budget's origin)
// (budgetStart: the run's start read on budgetNow's own clock, when the caller has it (the service does): the origin then
//  never passes through the wall clock, so a wall-clock step during preflight can't move the deadline: Codex on #6305)
export async function measurePr(vm, { pr, master, head, tree, shards, repo, long, run, progress = null, alarm = null, timer = setTimeout, started = null, budgetNow = null, budgetStart = null }, now = Date.now, sleep = sleepMs) {
  const t0 = now();
  const bnow = budgetNow ?? now;
  const b0 = bnow();
  const spent = budgetNow && Number.isFinite(budgetStart) ? Math.max(0, b0 - budgetStart) : Number.isFinite(started) && started <= t0 ? t0 - started : 0;
  const deadline = b0 - spent + RUN_BUDGET_MIN * 60_000;
  let finished = 0;
  const pending = new Set(shards.map((_, i) => i));
  const clock = alarm ? timer(() => { for (const i of pending) { try { alarm(i, shards[i]); } catch { /* (a log line never costs a result) */ } } }, ALARM_MIN * 60_000) : null;
  clock?.unref?.();
  let results;
  try {
    results = await Promise.all(shards.map((shard, index) => runShard(vm, { run, index, shard, repo, master, head, tree, long, deadline }, bnow, sleep)
      .then((r) => { pending.delete(index); finished++; try { progress?.(finished, shards.length); } catch { /* (a report never costs a result) */ } return r; })));
  } finally {
    if (clock != null) clearTimeout(clock);
  }
  const finals = results.map((r) => r.final.outcome);
  // (every shard that built M's engine must have built the same modules, as GitHub's single build: two digests is red)
  const engines = results.map((r, shard) => (r.final.engine ? { shard, ok: r.final.engine.ok, digest: r.final.engine.digest } : null)).filter(Boolean);
  const digests = new Set(engines.filter((e) => e.ok).map((e) => e.digest));
  // (two different engines, each from a build that succeeded, is red whatever else happened: a shard lost to infra
  //  can't make it right)
  const outcome = finals.includes("rights") ? "rights"
    : digests.size > 1 ? "red"
    : finals.some((o) => o === "infra" || o === "capacity") ? "infra"
    : finals.includes("red") ? "red" : "green";
  const jobs = {}, seconds = {};
  for (const r of results) Object.assign(jobs, r.final.jobs ?? {}), Object.assign(seconds, r.final.seconds ?? {});
  // (each refused or failed attempt's own words, for the log only: never in the line, which a train's check posts)
  const details = [...new Set(results.flatMap((r) => r.attempts).map((a) => a.detail).filter(Boolean))].slice(0, 5);
  // (each shard's planned weight, and the minutes its final attempt took when that attempt ran the shard's jobs: red by
  //  its own timeout, or green or red with at least one of its units reported as run by the worker; a shard none of whose
  //  units ran (its setup or engine build failed, or its units are all beyond M's matrix or dropped by M) isn't measured.  The bound is checked on the unrounded minutes,
  //  so the line's one-decimal rounding never moves a shard across it: Codex on #11097)
  const exact = (r) => {
    const f = r.final;
    const jobsRan = (f.outcome === "red" && f.why === "timeout") || ((f.outcome === "green" || f.outcome === "red") && f.ran === true);
    return jobsRan && Number.isFinite(f.vm_seconds) ? f.vm_seconds / 60 : null;
  };
  const ran = (r) => (exact(r) == null ? null : Math.round(exact(r) * 10) / 10);
  const over = results.map((r, shard) => ({ shard, weight: shards[shard].weight, minutes: ran(r), exact: exact(r) })).filter((o) => overWeight(o.weight, o.exact)).map(({ exact: _, ...o }) => o);
  const line = {
    v: 1, run, pr, master, head, tree, outcome, long: !!long,
    wall_seconds: Math.round((now() - t0) / 1000),
    vm_minutes: Math.round(results.flatMap((r) => r.attempts).reduce((t, a) => t + a.vm_seconds, 0) / 6) / 10,
    shards: results.map((r, i) => ({ jobs: r.jobs, ...(Number.isFinite(shards[i].weight) ? { weight: shards[i].weight } : {}), ...(ran(r) != null ? { minutes: ran(r) } : {}), attempts: r.attempts.map((a) => ({ outcome: a.outcome, why: a.why ?? null, vm_seconds: a.vm_seconds, ...(a.destroy_failed ? { destroy_failed: a.destroy_failed } : {}),
      // (which rule checks failed: check-rules.sh's own fixed names, allowlisted twice, so they go in the record (Codex on #6509))
      ...(a.why === "check_rules" && typeof a.detail === "string" && a.detail ? { checks_failed: a.detail.split("; ").filter((x) => CHECK_ITEMS.includes(x)) } : {}) })) })),
    jobs, seconds,
    // (a run its budget stopped says so, with the budget: the reap and its reason in runs.jsonl)
    ...(results.some((r) => r.final.why === "run_budget") ? { why: "run_budget", budget_minutes: RUN_BUDGET_MIN } : {}),
    ...(over.length ? { over_weight: over } : {}),
    ...(engines.length ? { engine_digests: engines } : {}),
    ...(digests.size > 1 ? { why: "engine_digest_mismatch" } : {}),
  };
  if (details.length) Object.defineProperty(line, DETAILS, { value: details, enumerable: false });
  // (the workers' own details: PR-controlled text, so never in the line itself (a train's check posts it whole) nor in
  //  the log; only in the runs.jsonl copy, through recorded())
  const wd = results.flatMap((r, shard) => r.attempts.map((a, attempt) => (a.workerDetail ? { shard, attempt, why: a.why, detail: a.workerDetail } : null))).filter(Boolean).slice(0, 8);
  if (wd.length) Object.defineProperty(line, WORKER_DETAILS, { value: wd, enumerable: false });
  // (the failing jobs' tails and the heartbeats of execs that died, with the machine type: runs.jsonl only, as the details)
  const diag = results.flatMap((r, shard) => r.attempts.map((a, attempt) => (a.jobTails || a.heartbeat ? { shard, attempt, why: a.why ?? null, ...(a.type ? { type: a.type } : {}), ...(a.jobTails ? { job_tails: a.jobTails } : {}), ...(a.heartbeat ? { heartbeat: a.heartbeat } : {}) } : null))).filter(Boolean);
  if (diag.length) Object.defineProperty(line, WORKER_DIAG, { value: diag, enumerable: false });
  return line;
}
// (an error's words for the log: a VmError's (code set), which are the controller's own and gcpWhy's allowlist; of any
//  other error only its class, as its message may quote anything)
const detailOf = (e) => (typeof e?.code === "string" ? clean(e.message, 300) : clean(e?.name ?? "error", 60));
// (a line's attempts' own words: a symbol, never serialized; empty for a line without them)
const DETAILS = Symbol("details");
export const detailsOf = (line) => line?.[DETAILS] ?? [];
// (the line as runs.jsonl keeps it: with the workers' redacted details, which nothing posted ever carries)
const WORKER_DETAILS = Symbol("worker details");
const WORKER_DIAG = Symbol("worker diagnostics");
export const recorded = (line) => ({ ...line, ...(line?.[WORKER_DETAILS] ? { worker_details: line[WORKER_DETAILS] } : {}), ...(line?.[WORKER_DIAG] ? { worker_diag: line[WORKER_DIAG] } : {}) });

// (11 shards since Dec 28 2026: with the medians of that day the jobs are about 970 GitHub-minutes, 122 a shard at 8, past the
//  guard of 96 (scripts/test-pretest.mjs); at 11 the heaviest is 90.  8 before (the coordinator, Dec 8), for ~440.  vm.mjs
//  caps workers at 32 by default (the 128 spot-vCPU quota / 4; app.json's "workers" overrides it): a run uses 11; a replay
//  runs at most floor(workers / 11) heads at once)
export const SHARDS = 11;
export function parseArgs(argv) {
  const a = { shards: SHARDS, vm: new URL("./vm.mjs", import.meta.url).href, repo: REPO, long: false, post: false, ledger: LEDGER };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--long") a.long = true;
    else if (k === "--post") a.post = true;
    else if (k === "--shadow") a.shadow = true;
    else if (k === "--app-id" && i + 1 < argv.length) a.appId = argv[++i];
    else if (k === "--installation-id" && i + 1 < argv.length) a.installationId = argv[++i];
    else if (k === "--kms-key-version" && i + 1 < argv.length) a.kmsKeyVersion = argv[++i];
    else if (k === "--ledger" && i + 1 < argv.length) a.ledger = argv[++i];
    else if (["--prs", "--bare", "--master-checkout", "--out", "--shards", "--vm", "--repo", "--pins", "--base"].includes(k) && i + 1 < argv.length) a[k.slice(2).replace("-c", "C")] = argv[++i];
    else throw new Error(`unknown argument ${JSON.stringify(k)}`);
  }
  // (--base: what each PR is merged onto, master by default; checked now, so a bad one never reaches a fetch)
  a.base = a.base ?? "master";
  baseRefspec(a.base);
  if (a.base !== "master" && a.post) throw new Error("--base other than master is record only: no --post with it");
  if (a.pins != null && a.base !== "master") throw new Error("--pins names each PR's base: no --base with it");
  // (--pins: a replay, record only: the PRs are the list's, and nothing is posted (the security review's condition 3))
  if (a.pins != null) {
    if (a.prs) throw new Error("--pins names its own PRs: no --prs with it");
    if (a.post) throw new Error("--pins is record only: no --post with it");
    const { pins, sha256 } = readPins(a.pins);
    a.pinned = pins;
    a.pinsSha256 = sha256;
    a.prs = [...pins.keys()].join(",");
  }
  for (const k of ["prs", "bare", "masterCheckout", "out"]) if (!a[k]) throw new Error(`--${k.replace("C", "-c")} is required`);
  a.prs = a.prs.split(",").map(Number);
  if (!a.prs.every((n) => Number.isInteger(n) && n > 0)) throw new Error("--prs isn't a list of PR numbers");
  a.shards = Number(a.shards);
  if (!Number.isInteger(a.shards) || a.shards < 1 || a.shards > 16) throw new Error("--shards is 1 to 16");
  // (the master checkout is cleaned with git clean -ffdx before each plan: nothing of the controller's may live in it)
  // (by real paths, so a link can't hide it, and only ".." or "../..." is outside: a "..name" entry is inside)
  // (every form the path can take counts: as written, with links followed, and, when it is itself a link, its target
  // (made or not); one form inside the checkout in either of its forms is enough to refuse)
  // (from the path as given, not resolve()d: resolve() takes "link/.." lexically, where the file system follows the link)
  // (realpathSync.native: libc's, which follows a link before its "..", where node's own normalizes the path first)
  const real = (p) => { const r = isAbsolute(p) ? p : process.cwd() + sep + p; try { return realpathSync.native(r); } catch { try { return join(realpathSync.native(dirname(r)), basename(r)); } catch { return resolve(r); } } };
  const forms = (p) => {
    const out = [resolve(p), real(p)];
    try { if (lstatSync(p).isSymbolicLink()) { const t = resolve(dirname(resolve(p)), readlinkSync(p)); out.push(t, real(t)); } } catch { /* (no such path yet) */ }
    return out;
  };
  const under = (a, b) => { const r = relative(b, a); return r === "" || (r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r)); };
  const inside = (p, dir) => forms(p).some((f) => [resolve(dir), real(dir)].some((d) => under(f, d)));
  for (const k of ["out", "bare"]) if (inside(a[k], a.masterCheckout)) throw new Error(`--${k} is inside --master-checkout, which is cleaned before each plan`);
  if (a.post && !/^[1-9][0-9]{0,11}$/.test(String(a.appId ?? ""))) throw new Error("--post needs --app-id, the App's number");
  if (a.installationId != null && !/^[1-9][0-9]{0,11}$/.test(String(a.installationId))) throw new Error("--installation-id is the installation's number");
  if (a.kmsKeyVersion != null && !/^[1-9][0-9]{0,3}$/.test(String(a.kmsKeyVersion))) throw new Error("--kms-key-version is 1 to 9999");
  return a;
}

// ---- the VMs: vm.mjs's pretestVm, with the day's VM-minute ledger in the controller's state directory (DAY_USD is
// counted from it; vm.mjs refuses to start without one, and an unreadable ledger is no capacity)
export const LEDGER = "/var/lib/pretest-ctl/ledger.jsonl";
export function makeVm(vmModule, a) {
  if (typeof a.ledger !== "string" || !a.ledger.startsWith("/")) throw new Error("--ledger is an absolute path");
  // (on the budget's steady clock, so vm.create's deadline check and the budget agree even after a wall-clock step: the security review)
  // (a replay's pinned worker image: every worker must boot exactly that one, else no VM is made (the replay review's receipt 3))
  // (the workers' cap: app.json's "workers" when set (the service's), else vm.mjs's default)
  return vmModule.pretestVm({ ledger: a.ledger, ...(a.pinImage ? { pinImage: a.pinImage } : {}), ...(Number.isInteger(a.workers) ? { workers: a.workers } : {}) });
}

// ---- the §4 preflight (ci/pretest/preflight.mjs, as pretest-controller), run at every start: true only on exit 0
// (a child process, awaited, never spawnSync: with lanes, another lane's deadlines and cleanup keep running while it does:
//  Codex on #6430; its 15-minute bound and its PASS/FAIL/INFO lines as before)
export function runPreflight(log = console.log, { file = new URL("./preflight.mjs", import.meta.url).pathname, timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolveP) => {
    let out = "", done = false;
    const child = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "ignore"] });
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      // (600: a check's own text and GCP's message, itself clipped at 200 by vm.mjs clean, both fit)
      for (const l of out.split("\n")) if (/^(PASS|FAIL|INFO) /.test(l)) log(`preflight: ${l.slice(0, 600)}`);
      resolveP(ok);
    };
    const t = setTimeout(() => { child.kill("SIGTERM"); finish(false); }, timeoutMs);
    child.stdout.setEncoding("utf8");
    // (its output kept to 1 MB: the lines that matter are short)
    child.stdout.on("data", (d) => { if (out.length < 1 << 20) out += d; });
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

// The fetch, merge and plan of one PR, in a worker thread (the same functions, synchronous there): -> { got, m, shards }
// or { got, moved: true } (the head isn't the one chosen) or { got, error }
const PREP_THREAD = `const { parentPort, workerData: w } = require("node:worker_threads");
import(w.url).then((C) => {
  let got = {};
  try {
    got = C.fetchPr(w.bare, w.repo, w.pr, w.pin ?? null, w.base ?? "master");
    if (w.expect && w.expect !== got.head) { parentPort.postMessage({ got, moved: true }); return; }
    const m = C.mergeTree(w.bare, got.master, got.head);
    if (w.pin && (m.conflict || m.tree !== w.pin.tree)) throw new Error("the replay's merge isn't the tree GitHub tested: not measured");
    const shards = m.conflict ? null : C.planShards(C.masterPlan(w.masterCheckout, w.bare, got.master, w.long), w.shards ?? undefined, { units: true, engineBuild: true });
    parentPort.postMessage({ got, m, shards });
  } catch (e) { parentPort.postMessage({ got, error: String(e && e.message ? e.message : e) }); }
}, (e) => parentPort.postMessage({ got: {}, error: "the prep thread couldn't load the controller: " + String(e && e.message) }));`;
export function prepareInThread(work) {
  return new Promise((resolveP) => {
    const t = new Worker(PREP_THREAD, { eval: true, workerData: { ...work, url: import.meta.url } });
    let done = false;
    const end = (r) => { if (!done) { done = true; resolveP(r); t.terminate().catch(() => {}); } };
    t.on("message", end);
    t.on("error", (e) => end({ got: {}, error: `the prep thread failed: ${String(e?.message ?? e)}` }));
    t.on("exit", () => end({ got: {}, error: "the prep thread ended without an answer" }));
  });
}

// ---- step 1: the PRs one after another, each line appended as it's done (and, with post, its check posted)
// (a.prep: the service's lock when it runs several PRs at once (lanes): the preflight, and each PR's fetch, merge and
//  plan, which share the bare repository, master's checkout and the preflight's VM name, run one lane at a time; only
//  the shards' measurement runs side by side. Without it, as before)
export async function main(a, vm, log = console.log, now = Date.now, sleep = sleepMs, preflight = runPreflight, post = null) {
  const prep = typeof a.prep === "function" ? a.prep : (fn) => fn();
  if ((await prep(() => preflight(log))) !== true) throw new Error("the §4 preflight didn't pass: no run starts (see its lines above)");
  let wrote = 0;
  for (const pr of a.prs) {
    const run = `${pr}-${now().toString(36)}`;
    let line;
    // (what was resolved before a failure stays on the error line, so its check still goes to that head: Codex on #3717)
    let got = {};
    try {
      // (with the service's lanes (a.prep given) the fetch, merge and plan run in a worker thread: their git and python
      //  are synchronous, and on this thread they'd hold up another lane's deadlines and cleanup (Codex on #6431))
      const prepared = await prep(async () => {
        if (typeof a.prep === "function") {
          const r = await prepareInThread({ bare: a.bare, repo: a.repo, masterCheckout: a.masterCheckout, long: a.long === true, shards: a.shards ?? null, pr, expect: a.expect?.get(pr) ?? null, pin: a.pinned?.get(pr) ?? null, base: a.base ?? "master" });
          got = r.got ?? {};
          if (r.error) throw new Error(r.error);
          return r.moved ? null : { master: got.master, head: got.head, m: r.m, shards: r.shards };
        }
        const { master, head } = (got = fetchPr(a.bare, a.repo, pr, a.pinned?.get(pr) ?? null, a.base ?? "master"));
        // (a head chosen by the service is measured only if the PR still points at it: else nothing is run or posted,
        //  and the next pass picks up the new head)
        if (a.expect?.has(pr) && a.expect.get(pr) !== head) return null;
        const m = mergeTree(a.bare, master, head);
        const pin = a.pinned?.get(pr);
        if (pin && (m.conflict || m.tree !== pin.tree)) throw new Error("the replay's merge isn't the tree GitHub tested: not measured");
        const shards = m.conflict ? null : planShards(masterPlan(a.masterCheckout, a.bare, master, a.long), a.shards, { units: true, engineBuild: true });
        return { master, head, m, shards };
      });
      if (prepared == null) {
        log(`PR ${pr}: its head moved since it was chosen: not measured`);
        continue;
      }
      const { master, head, m, shards } = prepared;
      if (m.conflict) {
        line = { v: 1, run, pr, master, head, tree: null, outcome: "conflict" };
      } else {
        line = await measurePr(vm, { pr, master, head, tree: m.tree, shards, repo: a.repo, long: a.long, run, alarm: shardAlarm(log, `PR ${pr}`), started: a.runStarted, budgetNow: a.budgetNow, budgetStart: a.budgetStart }, now, sleep);
      }
    } catch (e) {
      // (a head the service chose stays on the line even when its fetch failed, so the try counts against that head's
      //  limit: never posted, as the controller didn't see it)
      const chosen = !got.head && a.expect?.has(pr) ? { head: a.expect.get(pr), chosen: true } : {};
      line = { v: 1, run, pr, ...(got.master ? { master: got.master } : {}), ...(got.head ? { head: got.head } : {}), ...chosen, outcome: "error", detail: String(e?.message ?? e).slice(0, 300) };
    }
    // (a replayed line says so, with its list's sha256, so the tally can tell it from a live one)
    // (set on the line itself: its non-enumerable details stay with it)
    if (a.pinned) line.replay = { pins_sha256: a.pinsSha256 };
    if (a.base && a.base !== "master") line.base_ref = a.base;
    appendFileSync(a.out, JSON.stringify(recorded(line)) + "\n");
    wrote++;
    if (post && line.head && !line.chosen && !a.pinned && (a.base ?? "master") === "master") await post(line);
    log(`PR ${pr}: ${line.outcome}${line.wall_seconds != null ? `, ${Math.round(line.wall_seconds / 60)} min, ${line.vm_minutes} VM-min` : ""}`);
    for (const o of overLines(line, `PR ${pr}`)) log(o);
    for (const d of detailsOf(line)) log(`PR ${pr}: ${d}`);
    // (a refusal of rights means the project isn't as set up: stop, for a person to look, with GCP's words when it said any)
    if (line.outcome === "rights") throw new Error(`GCP refused a right the controller should have (PR ${pr}): stopped${detailsOf(line).length ? `: ${detailsOf(line)[0]}` : ""}`);
  }
  return wrote;
}

// The VMs and the poster, as the arguments ask: shared with the service (service.mjs).  (the VM module and fetch are
// parameters so a test can see what the arguments reach)
export async function wire(a, { vmModule = null, fetch: f = fetch } = {}) {
  vmModule ??= await import(a.vm);
  const vm = makeVm(vmModule, a);
  let post = null, check = null;
  if (a.post) {
    const { checkRun, kmsKey, kmsSigner, postCheck } = await import("./github.mjs");
    const sign = kmsSigner({ token: vmModule.metadataToken, key: kmsKey(Number(a.kmsKeyVersion ?? 1)), fetch: f });
    const installationId = a.installationId ?? null;
    post = (line) => postCheck(line, { appId: a.appId, installationId, shadow: a.shadow === true, sign, fetch: f });
    // (a train's check run: created, then updated: train.mjs)
    check = (id, body) => checkRun(id, body, { appId: a.appId, installationId, sign, fetch: f, what: "train check" });
  }
  return { vm, post, check };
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
if (isMain() && process.argv.length <= 2) {
  // (no arguments: the controller VM's unit, as installed, runs the service: passes forever, ci/pretest/service.mjs.
  //  Never a top-level await here: service.mjs imports this module, which must finish evaluating first, or the two
  //  wait on each other and node exits 13)
  import("./service.mjs").then((S) => S.unit({ sleep: sleepMs })).catch((e) => {
    console.error(`controller: ${e.message}`);
    process.exit(1);
  });
} else if (isMain()) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`controller: ${e.message}`);
    process.exit(2);
  }
  let vm, post;
  try {
    ({ vm, post } = await wire(a));
  } catch (e) {
    console.error(`controller: ${e.message}`);
    process.exit(1);
  }
  try {
    await main(a, vm, console.log, Date.now, sleepMs, runPreflight, post);
  } catch (e) {
    console.error(`controller: ${e.message}`);
    process.exit(1);
  }
}
