#!/usr/bin/env node
// The pretest controller, step 1 of the rollout (design: the pretest service, §1 and §6): measure a given list of
// PRs, one run each, sharded across fresh worker VMs, and append one measurement line per PR to a JSONL file.
// Step 1 posts nothing to GitHub and holds no GitHub credential: the repository is public, read anonymously.
//
//   node ci/pretest/controller.mjs --prs 3701,3702 --bare DIR --master-checkout DIR --out runs.jsonl
//       [--shards K] [--vm ci/pretest/vm.mjs] [--repo URL] [--long] [--post --app-id N] [--ledger FILE]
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
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { clean } from "./vm.mjs";
import { redact } from "./worker-run.mjs";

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
export const EXCLUDE = ["wasm-pins", "wasm-publish", "core-api-stamp"];
// (a job's weight in the packing: its runs times its timeout, capped, since a timeout is a bound and not a duration;
// step 1's measurements replace this)
const WEIGHT_CAP = 45;
const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;

const git = (dir, args) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd: dir, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, maxBuffer: 64 << 20,
  });

// ---- M, in the bare repo
export function fetchPr(bare, repo, pr) {
  const r = git(bare, ["fetch", "--quiet", "--no-tags", "--force", repo, `refs/heads/master:refs/pretest/master`, `refs/pull/${pr}/head:refs/pretest/pr/${pr}`]);
  if (r.status !== 0) throw new Error(`fetch of PR ${pr} failed: ${r.stderr.trim()}`);
  const rev = (ref) => git(bare, ["rev-parse", "--verify", `${ref}^{commit}`]).stdout.trim();
  return { master: rev("refs/pretest/master"), head: rev(`refs/pretest/pr/${pr}`) };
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
export function planShards(plan, k, { engineTogether = true } = {}) {
  if (!Number.isInteger(k) || k < 1) throw new Error("the shard count must be a positive integer");
  // (a job id outside the form a worker's arguments can carry is refused, never silently left out of the run)
  const odd = plan.jobs.find((j) => !JOB.test(String(j.name)));
  if (odd) throw new Error(`a job id this can't pass to a worker: ${JSON.stringify(String(odd.name)).slice(0, 80)}`);
  const jobs = plan.jobs.filter((j) => !EXCLUDE.includes(j.name));
  const pos = new Map(jobs.map((j, i) => [j.name, i]));
  const w = (j) => j.runs * Math.min(j.timeout_minutes, WEIGHT_CAP);
  const together = (j) => engineTogether && ENGINE_ORDER.includes(j.name);
  const engine = jobs.filter(together);
  const units = jobs.filter((j) => !together(j)).map((j) => ({ names: [j.name], weight: w(j) }));
  if (engine.length) units.push({ names: engine.map((j) => j.name), weight: engine.reduce((s, j) => s + w(j), 0) });
  units.sort((a, b) => b.weight - a.weight || pos.get(a.names[0]) - pos.get(b.names[0]));
  const shards = Array.from({ length: k }, () => ({ names: [], weight: 0 }));
  for (const u of units) {
    const s = shards.reduce((m, x) => (x.weight < m.weight ? x : m));
    s.names.push(...u.names);
    s.weight += u.weight;
  }
  const byName = new Map(jobs.map((j) => [j.name, j]));
  return shards
    .filter((s) => s.names.length)
    .map((s) => {
      const names = s.names.sort((a, b) => pos.get(a) - pos.get(b));
      return { jobs: names, runs: Object.fromEntries(names.map((n) => [n, byName.get(n).runs])), minutes: names.reduce((t, n) => t + byName.get(n).runs * byName.get(n).timeout_minutes, 0), weight: s.weight };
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
  for (const n of shard.jobs) {
    // (a PR may change a job's matrix, so its run count is M's, not master's plan's: at least one run, none failed)
    if (jobs[n] !== "fail") jobs[n] = seen[n] >= 1 ? "pass" : "missing";
    seconds[n] = Math.round(seconds[n] ?? 0);
  }
  // (the run itself failed, its cleanup or the restore of the engine, with no job failed: not a pass)
  return { ok: true, jobs, seconds, runFailed: r.failed !== false };
}

// The worker's arguments (vm.exec's forced command adds the sudo to the PR uid and worker-run itself)
export function workerArgv({ repo, master, head, tree, jobs, long }) {
  const chunks = [];
  for (const n of jobs) {
    if (chunks.length && chunks[chunks.length - 1].length + 1 + n.length <= ARG_MAX) chunks[chunks.length - 1] += "," + n;
    else chunks.push(n);
  }
  return ["--repo", repo, "--master", master, "--head", head, "--tree", tree, ...chunks.flatMap((c) => ["--jobs", c]), "--out", RESULT, ...(long ? ["--long"] : [])];
}

// ---- one shard on one fresh VM; retried once on a fresh VM after an infrastructure failure (never red).  A run that
// outlives its timeout on a live VM is the PR's (a hang, as a GitHub job's timeout is): red, final, never retried, so a
// PR can't buy itself another VM's minutes by hanging (sec2 F4).  No
// capacity (vm.mjs's WORKERS or DAY_USD, a quota, or no spot capacity) is waited out with backoff, never a failure of
// the PR under test, and doesn't use up the retry.  A refusal of rights isn't retried: the project isn't as set up, so
// the controller stops.
export const BACKOFF_MIN = [1, 2, 4, 8, 15, 15, 15, 15, 15, 15, 15, 15];
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
export async function runShard(vm, { run, index, shard, repo, master, head, tree, long }, now = Date.now, sleep = sleepMs) {
  const attempts = [];
  let waits = 0;
  for (let attempt = 0; attempt < 2; ) {
    const a = await attemptShard(vm, { run, shard: `${index}${attempt ? "r" : ""}`, jobs: shard, repo, master, head, tree, long }, now);
    attempts.push(a);
    if (a.outcome === "capacity" && waits < BACKOFF_MIN.length) {
      await sleep(BACKOFF_MIN[waits++] * 60_000);
      continue;
    }
    if (a.outcome !== "infra") break;
    attempt++;
  }
  return { index, jobs: shard.jobs, attempts, final: attempts[attempts.length - 1] };
}

async function attemptShard(vm, { run, shard, jobs, repo, master, head, tree, long }, now) {
  const t0 = now();
  let name = null, destroyFailed = false;
  const out = (outcome, extra = {}) => ({ outcome, vm_seconds: name ? Math.round((now() - t0) / 1000) : 0, ...extra });
  const a = await attemptOn(vm, { run, shard, jobs, repo, master, head, tree, long }, (n) => (name = n), out);
  if (name) {
    // (a VM that wasn't deleted is spend: it's recorded, never ignored)
    try { await vm.destroy(name); } catch { destroyFailed = true; }
  }
  return destroyFailed ? { ...a, destroy_failed: name } : a;
}

async function attemptOn(vm, { run, shard, jobs, repo, master, head, tree, long }, setName, out) {
  let name = null;
  try {
    let created;
    try {
      created = await vm.create({ run, shard });
    } catch (e) {
      const code = String(e?.code ?? "create");
      return out(code === "capacity" ? "capacity" : code === "rights" ? "rights" : "infra", { why: code.slice(0, 20), detail: detailOf(e) });
    }
    name = created.name;
    setName(name);
    await created.ready;
    // (SEC D2: the owner drops and the resolver are present, or nothing runs)
    // (a failed or timed-out check runs nothing, and is retried once on a fresh VM, as any infrastructure failure)
    if ((await vm.check(name)) !== true) return out("infra", { why: "check_rules" });
    const timeoutMs = (jobs.minutes + 20) * 60_000;
    const x = await vm.exec(name, workerArgv({ repo, master, head, tree, jobs: jobs.jobs, long }), { timeoutMs });
    if (x.preempted) return out("infra", { why: "preempted" });
    if (x.timedOut) return out("red", { why: "timeout", jobs: Object.fromEntries(jobs.jobs.map((n) => [n, "missing"])), seconds: {} });
    if (x.code == null) return out("infra", { why: "exec" });
    const res = readResult(await vm.fetch(name, RESULT_NAME, MAX_RESULT), { tree, shard: jobs });
    if (!res.ok) return out("infra", { why: res.why, ...(res.workerDetail ? { workerDetail: res.workerDetail } : {}) });
    const red = Object.values(res.jobs).some((s) => s !== "pass");
    if (!red && res.runFailed) return out("infra", { why: "runner_failed", jobs: res.jobs, seconds: res.seconds, exit: x.code });
    return out(red ? "red" : "green", { jobs: res.jobs, seconds: res.seconds, exit: x.code });
  } catch (e) {
    return out("infra", { why: "error", detail: detailOf(e) });
  }
}

// ---- one PR: M, the shards in parallel, one measurement line
// (progress: called with the count of shards done as each one finishes: a train's check run is updated from it)
export async function measurePr(vm, { pr, master, head, tree, shards, repo, long, run, progress = null }, now = Date.now, sleep = sleepMs) {
  const t0 = now();
  let finished = 0;
  const results = await Promise.all(shards.map((shard, index) => runShard(vm, { run, index, shard, repo, master, head, tree, long }, now, sleep)
    .then((r) => { finished++; try { progress?.(finished, shards.length); } catch { /* (a report never costs a result) */ } return r; })));
  const finals = results.map((r) => r.final.outcome);
  const outcome = finals.includes("rights") ? "rights"
    : finals.some((o) => o === "infra" || o === "capacity") ? "infra"
    : finals.includes("red") ? "red" : "green";
  const jobs = {}, seconds = {};
  for (const r of results) Object.assign(jobs, r.final.jobs ?? {}), Object.assign(seconds, r.final.seconds ?? {});
  // (each refused or failed attempt's own words, for the log only: never in the line, which a train's check posts)
  const details = [...new Set(results.flatMap((r) => r.attempts).map((a) => a.detail).filter(Boolean))].slice(0, 5);
  const line = {
    v: 1, run, pr, master, head, tree, outcome, long: !!long,
    wall_seconds: Math.round((now() - t0) / 1000),
    vm_minutes: Math.round(results.flatMap((r) => r.attempts).reduce((t, a) => t + a.vm_seconds, 0) / 6) / 10,
    shards: results.map((r) => ({ jobs: r.jobs, attempts: r.attempts.map((a) => ({ outcome: a.outcome, why: a.why ?? null, vm_seconds: a.vm_seconds, ...(a.destroy_failed ? { destroy_failed: a.destroy_failed } : {}) })) })),
    jobs, seconds,
  };
  if (details.length) Object.defineProperty(line, DETAILS, { value: details, enumerable: false });
  // (the workers' own details: PR-controlled text, so never in the line itself (a train's check posts it whole) nor in
  //  the log; only in the runs.jsonl copy, through recorded())
  const wd = results.flatMap((r, shard) => r.attempts.map((a, attempt) => (a.workerDetail ? { shard, attempt, why: a.why, detail: a.workerDetail } : null))).filter(Boolean).slice(0, 8);
  if (wd.length) Object.defineProperty(line, WORKER_DETAILS, { value: wd, enumerable: false });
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
export const recorded = (line) => (line?.[WORKER_DETAILS] ? { ...line, worker_details: line[WORKER_DETAILS] } : line);

export function parseArgs(argv) {
  const a = { shards: 4, vm: new URL("./vm.mjs", import.meta.url).href, repo: REPO, long: false, post: false, ledger: LEDGER };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--long") a.long = true;
    else if (k === "--post") a.post = true;
    else if (k === "--shadow") a.shadow = true;
    else if (k === "--app-id" && i + 1 < argv.length) a.appId = argv[++i];
    else if (k === "--installation-id" && i + 1 < argv.length) a.installationId = argv[++i];
    else if (k === "--kms-key-version" && i + 1 < argv.length) a.kmsKeyVersion = argv[++i];
    else if (k === "--ledger" && i + 1 < argv.length) a.ledger = argv[++i];
    else if (["--prs", "--bare", "--master-checkout", "--out", "--shards", "--vm", "--repo"].includes(k) && i + 1 < argv.length) a[k.slice(2).replace("-c", "C")] = argv[++i];
    else throw new Error(`unknown argument ${JSON.stringify(k)}`);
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
  return vmModule.pretestVm({ ledger: a.ledger });
}

// ---- the §4 preflight (ci/pretest/preflight.mjs, as pretest-controller), run at every start: true only on exit 0
export function runPreflight(log = console.log) {
  const r = spawnSync(process.execPath, [new URL("./preflight.mjs", import.meta.url).pathname], { encoding: "utf8", timeout: 15 * 60_000 });
  // (600: a check's own text and GCP's message, itself clipped at 200 by vm.mjs clean, both fit)
  for (const l of String(r.stdout ?? "").split("\n")) if (/^(PASS|FAIL|INFO) /.test(l)) log(`preflight: ${l.slice(0, 600)}`);
  return r.status === 0;
}

// ---- step 1: the PRs one after another, each line appended as it's done (and, with post, its check posted)
export async function main(a, vm, log = console.log, now = Date.now, sleep = sleepMs, preflight = runPreflight, post = null) {
  if ((await preflight(log)) !== true) throw new Error("the §4 preflight didn't pass: no run starts (see its lines above)");
  let wrote = 0;
  for (const pr of a.prs) {
    const run = `${pr}-${now().toString(36)}`;
    let line;
    // (what was resolved before a failure stays on the error line, so its check still goes to that head: Codex on #3717)
    let got = {};
    try {
      const { master, head } = (got = fetchPr(a.bare, a.repo, pr));
      // (a head chosen by the service is measured only if the PR still points at it: else nothing is run or posted,
      //  and the next pass picks up the new head)
      if (a.expect?.has(pr) && a.expect.get(pr) !== head) {
        log(`PR ${pr}: its head moved since it was chosen: not measured`);
        continue;
      }
      const m = mergeTree(a.bare, master, head);
      if (m.conflict) {
        line = { v: 1, run, pr, master, head, tree: null, outcome: "conflict" };
      } else {
        const shards = planShards(masterPlan(a.masterCheckout, a.bare, master, a.long), a.shards);
        line = await measurePr(vm, { pr, master, head, tree: m.tree, shards, repo: a.repo, long: a.long, run }, now, sleep);
      }
    } catch (e) {
      // (a head the service chose stays on the line even when its fetch failed, so the try counts against that head's
      //  limit: never posted, as the controller didn't see it)
      const chosen = !got.head && a.expect?.has(pr) ? { head: a.expect.get(pr), chosen: true } : {};
      line = { v: 1, run, pr, ...(got.master ? { master: got.master } : {}), ...(got.head ? { head: got.head } : {}), ...chosen, outcome: "error", detail: String(e?.message ?? e).slice(0, 300) };
    }
    appendFileSync(a.out, JSON.stringify(recorded(line)) + "\n");
    wrote++;
    if (post && line.head && !line.chosen) await post(line);
    log(`PR ${pr}: ${line.outcome}${line.wall_seconds != null ? `, ${Math.round(line.wall_seconds / 60)} min, ${line.vm_minutes} VM-min` : ""}`);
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
