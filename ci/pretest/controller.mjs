#!/usr/bin/env node
// The pretest controller, step 1 of the rollout (design: the pretest service, §1 and §6): measure a given list of
// PRs, one run each, sharded across fresh worker VMs, and append one measurement line per PR to a JSONL file.
// Step 1 posts nothing to GitHub and holds no GitHub credential: the repository is public, read anonymously.
//
//   node ci/pretest/controller.mjs --prs 3701,3702 --bare DIR --master-checkout DIR --out runs.jsonl
//       [--shards K] [--vm ci/pretest/vm.mjs] [--repo URL] [--long]
//
// It never runs PR content (C3):
//   - M is `git merge-tree --write-tree master head` in a bare repo: no checkout, filters, hooks or LFS;
//   - the plan (the jobs, their runs and timeouts) is master's own `ci-local.py --list-json`, run in a checkout of
//     master that this controller owns, never the PR's copy.
// Everything that touches GCP or SSH is vm.mjs's (create, exec, fetch, destroy, capacity); this file never sees a
// credential.  What binds a result is the controller's own choice: the head and master it chose and merged, and the
// job names from its own plan (C4).  A worker's result.json is believed only about its own shard's jobs, by name
// from that shard's list; anything else in it is ignored, and a result that doesn't parse is an infrastructure
// failure, never a red.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const REPO = "https://github.com/sagemathinc/sagebrush";
export const WORKER = "/opt/pretest/worker-run.mjs";
export const RESULT = "/var/lib/pretest/result.json";
export const CHECK_RULES = "/opt/pretest/check-rules.sh";
export const MAX_RESULT = 1024 * 1024;
// (the engine jobs run in this order in one shard: engine-wasm rebuilds the engine that the ones after it test)
export const ENGINE_ORDER = ["engine-rust", "engine-unsafe-sweep", "engine-wasm", "node-tests", "language-node", "engine-modes", "engine-cpython"];
// (CI's, not pretest's: wasm-pins runs only on master's push, with the pins App)
export const EXCLUDE = ["wasm-pins"];
// (a job's weight in the packing: its runs times its timeout, capped, since a timeout is a bound and not a duration;
// step 1's measurements replace this)
const WEIGHT_CAP = 45;
const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;

const git = (dir, args) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd: dir, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1" }, maxBuffer: 64 << 20,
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
export function masterPlan(checkout, bare, master, long = false) {
  const f = git(checkout, ["fetch", "--quiet", "--no-tags", bare, master]);
  const c = f.status === 0 ? git(checkout, ["checkout", "--quiet", "--force", "--detach", master]) : f;
  if (c.status !== 0) throw new Error(`master's checkout failed: ${c.stderr.trim()}`);
  const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json", ...(long ? ["--long"] : [])], { cwd: checkout, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`master's ci-local.py --list-json failed: ${r.stderr.trim().split("\n").pop()}`);
  return JSON.parse(r.stdout);
}

// The plan's jobs in K shards: the engine jobs together and in order, the rest packed by weight (largest first,
// each into the lightest shard).  Each shard's jobs keep the plan's order.
export function planShards(plan, k) {
  if (!Number.isInteger(k) || k < 1) throw new Error("the shard count must be a positive integer");
  const jobs = plan.jobs.filter((j) => JOB.test(j.name) && !EXCLUDE.includes(j.name));
  const pos = new Map(jobs.map((j, i) => [j.name, i]));
  const w = (j) => j.runs * Math.min(j.timeout_minutes, WEIGHT_CAP);
  const engine = jobs.filter((j) => ENGINE_ORDER.includes(j.name));
  const units = jobs.filter((j) => !ENGINE_ORDER.includes(j.name)).map((j) => ({ names: [j.name], weight: w(j) }));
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
export function readResult(buf, { tree, shard }) {
  if (buf == null) return { ok: false, why: "no_result" };
  if (buf.length > MAX_RESULT) return { ok: false, why: "too_large" };
  let r;
  try { r = JSON.parse(buf.toString("utf8")); } catch { return { ok: false, why: "not_json" }; }
  if (r === null || typeof r !== "object" || r.v !== 1) return { ok: false, why: "bad_version" };
  if (r.error === "conflict") return { ok: false, why: "conflict" };
  if (r.error != null) return { ok: false, why: "worker_error" };
  if (r.tree !== tree) return { ok: false, why: "tree_mismatch" };
  if (!Array.isArray(r.jobs)) return { ok: false, why: "bad_jobs" };
  const jobs = {}, seconds = {}, seen = {};
  for (const x of r.jobs) {
    if (!x || typeof x !== "object" || !Object.hasOwn(shard.runs, x.name)) continue;
    seen[x.name] = (seen[x.name] ?? 0) + 1;
    if (x.ok !== true) jobs[x.name] = "fail";
    const s = Number(x.seconds);
    if (Number.isFinite(s) && s >= 0 && s < 86400) seconds[x.name] = (seconds[x.name] ?? 0) + s;
  }
  for (const n of shard.jobs) {
    if (jobs[n] !== "fail") jobs[n] = seen[n] === shard.runs[n] ? "pass" : "missing";
    seconds[n] = Math.round(seconds[n] ?? 0);
  }
  return { ok: true, jobs, seconds };
}

// ---- one shard on one fresh VM; retried once on a fresh VM after an infrastructure failure (never red)
export async function runShard(vm, { run, index, shard, repo, master, head, tree, long }, now = Date.now) {
  const attempts = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await attemptShard(vm, { run, shard: `${index}${attempt ? "r" : ""}`, jobs: shard, repo, master, head, tree, long }, now);
    attempts.push(a);
    if (a.outcome !== "infra") break;
  }
  return { index, jobs: shard.jobs, attempts, final: attempts[attempts.length - 1] };
}

async function attemptShard(vm, { run, shard, jobs, repo, master, head, tree, long }, now) {
  const t0 = now();
  let name = null;
  const out = (outcome, extra = {}) => ({ outcome, vm_seconds: name ? Math.round((now() - t0) / 1000) : 0, ...extra });
  try {
    let created;
    try {
      created = await vm.create({ run, shard });
    } catch (e) {
      return out(e?.message === "capacity" ? "capacity" : "infra", { why: "create" });
    }
    name = created.name;
    await created.ready;
    // (SEC D2: the owner drops and the resolver are present, or nothing runs)
    const rules = await vm.exec(name, ["sudo", "-n", CHECK_RULES], { timeoutMs: 60_000 });
    if (rules.code !== 0) return out(rules.code == null ? "infra" : "refused", { why: "check_rules" });
    const timeoutMs = (jobs.minutes + 20) * 60_000;
    const argv = ["sudo", "-n", "-u", "pr", "--", "/usr/bin/node", WORKER, "--repo", repo, "--master", master, "--head", head, "--tree", tree, "--jobs", jobs.jobs.join(","), "--out", RESULT, ...(long ? ["--long"] : [])];
    const x = await vm.exec(name, argv, { timeoutMs });
    if (x.preempted) return out("infra", { why: "preempted" });
    if (x.timedOut) return out("infra", { why: "timeout" });
    if (x.code == null) return out("infra", { why: "exec" });
    const res = readResult(await vm.fetch(name, RESULT, MAX_RESULT), { tree, shard: jobs });
    if (!res.ok) return out(res.why === "conflict" ? "conflict" : "infra", { why: res.why });
    const red = Object.values(res.jobs).some((s) => s !== "pass");
    return out(red ? "red" : "green", { jobs: res.jobs, seconds: res.seconds, exit: x.code });
  } catch (e) {
    return out("infra", { why: "error", detail: String(e?.message ?? e).slice(0, 200) });
  } finally {
    if (name) await vm.destroy(name).catch(() => {});
  }
}

// ---- one PR: M, the shards in parallel, one measurement line
export async function measurePr(vm, { pr, master, head, tree, shards, repo, long, run }, now = Date.now) {
  const t0 = now();
  const results = await Promise.all(shards.map((shard, index) => runShard(vm, { run, index, shard, repo, master, head, tree, long }, now)));
  const finals = results.map((r) => r.final.outcome);
  const outcome = finals.includes("conflict") ? "conflict"
    : finals.some((o) => o === "infra" || o === "capacity" || o === "refused") ? "infra"
    : finals.includes("red") ? "red" : "green";
  const jobs = {}, seconds = {};
  for (const r of results) Object.assign(jobs, r.final.jobs ?? {}), Object.assign(seconds, r.final.seconds ?? {});
  return {
    v: 1, run, pr, master, head, tree, outcome, long: !!long,
    wall_seconds: Math.round((now() - t0) / 1000),
    vm_minutes: Math.round(results.flatMap((r) => r.attempts).reduce((t, a) => t + a.vm_seconds, 0) / 6) / 10,
    shards: results.map((r) => ({ jobs: r.jobs, attempts: r.attempts.map((a) => ({ outcome: a.outcome, why: a.why ?? null, vm_seconds: a.vm_seconds })) })),
    jobs, seconds,
  };
}

export function parseArgs(argv) {
  const a = { shards: 4, vm: new URL("./vm.mjs", import.meta.url).href, repo: REPO, long: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--long") a.long = true;
    else if (["--prs", "--bare", "--master-checkout", "--out", "--shards", "--vm", "--repo"].includes(k) && i + 1 < argv.length) a[k.slice(2).replace("-c", "C")] = argv[++i];
    else throw new Error(`unknown argument ${JSON.stringify(k)}`);
  }
  for (const k of ["prs", "bare", "masterCheckout", "out"]) if (!a[k]) throw new Error(`--${k.replace("C", "-c")} is required`);
  a.prs = a.prs.split(",").map(Number);
  if (!a.prs.every((n) => Number.isInteger(n) && n > 0)) throw new Error("--prs isn't a list of PR numbers");
  a.shards = Number(a.shards);
  if (!Number.isInteger(a.shards) || a.shards < 1 || a.shards > 16) throw new Error("--shards is 1 to 16");
  return a;
}

// ---- step 1: the PRs one after another, each line appended as it's done
export async function main(a, vm, log = console.log, now = Date.now) {
  for (const pr of a.prs) {
    const run = `${pr}-${now().toString(36)}`;
    let line;
    try {
      const { master, head } = fetchPr(a.bare, a.repo, pr);
      const m = mergeTree(a.bare, master, head);
      if (m.conflict) {
        line = { v: 1, run, pr, master, head, tree: null, outcome: "conflict" };
      } else {
        const shards = planShards(masterPlan(a.masterCheckout, a.bare, master, a.long), a.shards);
        line = await measurePr(vm, { pr, master, head, tree: m.tree, shards, repo: a.repo, long: a.long, run }, now);
      }
    } catch (e) {
      line = { v: 1, run, pr, outcome: "error", detail: String(e?.message ?? e).slice(0, 300) };
    }
    appendFileSync(a.out, JSON.stringify(line) + "\n");
    log(`PR ${pr}: ${line.outcome}${line.wall_seconds != null ? `, ${Math.round(line.wall_seconds / 60)} min, ${line.vm_minutes} VM-min` : ""}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`controller: ${e.message}`);
    process.exit(2);
  }
  const vm = await import(a.vm);
  await main(a, vm);
}
