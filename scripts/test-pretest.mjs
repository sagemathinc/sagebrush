// ci: checks.6 order=34
// ci/pretest: the worker's run (worker-run.mjs) and the controller's logic (controller.mjs), against a fake vm.mjs
// with the real one's signatures (create, exec, fetch, destroy).  The git rows use scratch repositories; the end-to-end
// rows have the fake VM run the real worker-run.mjs locally, over a scratch repository with a copy of ci-local.py and
// a two-job workflow, so a whole run (fetch, M, the shard's jobs, result.json, the controller's reading of it) is
// tested without GCP or SSH.
//   node scripts/test-pretest.mjs
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as C from "../ci/pretest/controller.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workerPath = join(root, "ci", "pretest", "worker-run.mjs");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const sh = (cwd, cmd, args) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const git = (cwd, ...args) => sh(cwd, "git", args);

// ---- planShards, on this repository's own plan
{
  const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json"], { cwd: root, encoding: "utf8" });
  const plan = JSON.parse(r.stdout);
  const names = plan.jobs.map((j) => j.name).filter((n) => !C.EXCLUDE.includes(n));
  for (const k of [1, 3, 4, 8]) {
    const shards = C.planShards(plan, k);
    const all = shards.flatMap((s) => s.jobs);
    ok(shards.length <= k && all.length === names.length && new Set(all).size === all.length && names.every((n) => all.includes(n)), `K=${k}: every planned job is in exactly one of ${shards.length} shards, wasm-pins in none`);
    const eng = shards.find((s) => s.jobs.includes("engine-wasm"));
    ok(eng && C.ENGINE_ORDER.filter((n) => names.includes(n)).join(",") === eng.jobs.filter((n) => C.ENGINE_ORDER.includes(n)).join(","), `K=${k}: the engine jobs are in one shard, in their order`);
    ok(shards.every((s) => s.jobs.join(",") === names.filter((n) => s.jobs.includes(n)).join(",")), `K=${k}: each shard keeps the plan's order`);
    ok(shards.every((s) => s.jobs.every((n) => s.runs[n] === plan.jobs.find((j) => j.name === n).runs)), `K=${k}: each shard carries its jobs' planned runs`);
  }
  const four = C.planShards(plan, 4).map((s) => s.weight);
  const units = plan.jobs.filter((j) => !C.EXCLUDE.includes(j.name));
  const heaviest = Math.max(...units.filter((j) => !C.ENGINE_ORDER.includes(j.name)).map((j) => j.runs * Math.min(j.timeout_minutes, 45)),
    units.filter((j) => C.ENGINE_ORDER.includes(j.name)).reduce((t, j) => t + j.runs * Math.min(j.timeout_minutes, 45), 0));
  ok(Math.max(...four) - Math.min(...four) <= heaviest, `K=4: the shards' weights are within one unit of each other (${four.join(", ")})`);
  let threw = false;
  try { C.planShards(plan, 0); } catch { threw = true; }
  ok(threw, "a shard count below 1 is refused");
}

// ---- readResult: a worker's result is believed only about its own shard
{
  const shard = { jobs: ["a", "b", "c"], runs: { a: 1, b: 2, c: 1 } };
  const tree = "1".repeat(40);
  const res = (o) => Buffer.from(JSON.stringify({ v: 1, tree, error: null, jobs: [], ...o }));
  const good = C.readResult(res({ jobs: [{ name: "a", ok: true, seconds: 10 }, { name: "b", ok: true, seconds: 5 }, { name: "b", ok: true, seconds: 6 }, { name: "c", ok: true, seconds: 1 }] }), { tree, shard });
  ok(good.ok && good.jobs.a === "pass" && good.jobs.b === "pass" && good.jobs.c === "pass" && good.seconds.b === 11, "every run passed: each job passes, its runs' seconds summed");
  const mixed = C.readResult(res({ jobs: [{ name: "a", ok: false, seconds: 1 }, { name: "b", ok: true, seconds: 1 }, { name: "zz", ok: true, seconds: 1 }, { name: "__proto__", ok: true }] }), { tree, shard });
  ok(mixed.ok && mixed.jobs.a === "fail" && mixed.jobs.b === "missing" && mixed.jobs.c === "missing" && !("zz" in mixed.jobs) && Object.keys(mixed.jobs).length === 3, "a failed run fails its job; fewer runs than planned, or none, is missing; names not in the shard are ignored");
  ok(C.readResult(res({ tree: "2".repeat(40) }), { tree, shard }).why === "tree_mismatch", "a result for another tree is refused");
  ok(C.readResult(Buffer.from("{\"v\":1,"), { tree, shard }).why === "not_json", "a result that doesn't parse is refused");
  ok(C.readResult(Buffer.alloc(C.MAX_RESULT + 1, 32), { tree, shard }).why === "too_large", "a result over 1 MB is refused unread");
  ok(C.readResult(null, { tree, shard }).why === "no_result" && C.readResult(res({ v: 2 }), { tree, shard }).why === "bad_version", "no result, or another version, is refused");
  ok(C.readResult(res({ error: "fetch" }), { tree, shard }).why === "worker_error" && C.readResult(res({ error: "conflict" }), { tree, shard }).why === "conflict", "a worker that didn't reach its jobs says so");
}

// ---- the fake vm.mjs: the real one's signatures, scripted per call
function fakeVm(script = {}) {
  const calls = [];
  let n = 0;
  const live = new Set();
  return {
    calls, live,
    async create({ run, shard }) {
      calls.push(["create", run, shard]);
      if (script.create) await script.create({ run, shard });
      const name = `pretest-w-${run}-${shard}`;
      live.add(name);
      n++;
      return { name, ready: Promise.resolve() };
    },
    async exec(name, argv, opts) {
      calls.push(["exec", name, argv, opts]);
      return script.exec ? script.exec(name, argv, opts, n) : { code: 0 };
    },
    async fetch(name, path, max) {
      calls.push(["fetch", name, path, max]);
      return script.fetch ? script.fetch(name, path, max) : null;
    },
    async destroy(name) {
      calls.push(["destroy", name]);
      live.delete(name);
    },
  };
}
const M = "a".repeat(40), H = "b".repeat(40), T = "c".repeat(40);
const shard = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 30, weight: 30 };
const greenResult = Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, jobs: [{ name: "x", ok: true, seconds: 60 }, { name: "y", ok: true, seconds: 30 }] }));
const base = { run: "7-r", index: 0, shard, repo: C.REPO, master: M, head: H, tree: T, long: false };

{
  const vm = fakeVm({ fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const execs = vm.calls.filter((c) => c[0] === "exec");
  ok(r.final.outcome === "green" && r.attempts.length === 1 && r.final.jobs.x === "pass", "a green shard: one attempt, its jobs pass");
  ok(execs[0][2].join(" ") === `sudo -n ${C.CHECK_RULES}`, "the rules check runs first, before any PR code");
  ok(JSON.stringify(execs[1][2]) === JSON.stringify(["sudo", "-n", "-u", "pr", "--", "/usr/bin/node", C.WORKER, "--repo", C.REPO, "--master", M, "--head", H, "--tree", T, "--jobs", "x,y", "--out", C.RESULT]),
    "the worker runs as the PR uid, as an argv vector, with the controller's own shas, tree and jobs");
  ok(execs[1][3].timeoutMs === (30 + 20) * 60_000, "the worker's time limit is the shard's job timeouts plus 20 minutes");
  ok(vm.calls.some((c) => c[0] === "create" && c[1] === "7-r" && c[2] === "0") && vm.live.size === 0, "the VM is created for its run and shard, and destroyed after");
}
{
  // preempted once: retried on a fresh VM, and the retry's result counts
  let k = 0;
  const vm = fakeVm({ exec: (name, argv) => (argv[2] === "-u" && k++ === 0 ? { code: null, preempted: true } : { code: 0 }), fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const creates = vm.calls.filter((c) => c[0] === "create").map((c) => c[2]);
  ok(r.attempts.length === 2 && r.attempts[0].outcome === "infra" && r.attempts[0].why === "preempted" && r.final.outcome === "green" && creates.join() === "0,0r" && vm.live.size === 0,
    "a preempted shard is retried once on a fresh VM, and both VMs are destroyed");
}
{
  const vm = fakeVm({ exec: (name, argv) => (argv[2] === "-u" ? { code: null, timedOut: false, infra: true } : { code: 0 }) });
  const r = await C.runShard(vm, base);
  ok(r.attempts.length === 2 && r.final.outcome === "infra" && vm.live.size === 0, "an infrastructure failure twice is infra, never red, and not retried a third time");
}
{
  const vm = fakeVm({ exec: (name, argv) => (argv[2] === "-u" ? { code: 0 } : { code: 1 }) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "refused" && !vm.calls.some((c) => c[0] === "exec" && c[2][2] === "-u") && vm.live.size === 0, "a VM whose rules check fails runs no PR code, and is destroyed");
}
{
  const vm = fakeVm({ create: () => { throw new Error("capacity"); } });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "capacity" && !vm.calls.some((c) => c[0] === "destroy"), "no capacity: no VM, nothing to destroy");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, jobs: [{ name: "x", ok: true, seconds: 1 }, { name: "y", ok: false, seconds: 1 }] })) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "red" && r.attempts.length === 1 && r.final.jobs.y === "fail", "a failing job is red, and red isn't retried");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from("not json") });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && r.attempts.length === 2, "an unreadable result is infra, never red (a worker can't make itself red or green by garbling it)");
}
{
  const vm = fakeVm({ exec: (name, argv) => { if (argv[2] === "-u") throw new Error("boom"); return { code: 0 }; } });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && vm.live.size === 0, "an exception mid-run still destroys the VM");
}
{
  let t = 0;
  const now = () => (t += 60_000);
  const vm = fakeVm({ fetch: (name) => (name.endsWith("-1") ? Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, jobs: [{ name: "z", ok: false, seconds: 3 }] })) : greenResult) });
  const line = await C.measurePr(vm, { pr: 7, master: M, head: H, tree: T, shards: [shard, { jobs: ["z"], runs: { z: 1 }, minutes: 10, weight: 10 }], repo: C.REPO, long: false, run: "7-r" }, now);
  ok(line.outcome === "red" && line.jobs.x === "pass" && line.jobs.z === "fail" && line.shards.length === 2 && line.vm_minutes > 0 && line.wall_seconds > 0 && line.master === M && line.head === H && line.tree === T,
    "a PR's line: the shards' jobs together, red if any is, with its wall time, VM-minutes and the controller's own shas");
}

// ---- git: M in a bare repo, and the whole run end to end (the fake VM runs the real worker-run.mjs locally)
const dir = mkdtempSync(join(tmpdir(), "pretest-"));
try {
  const origin = join(dir, "origin");
  mkdirSync(join(origin, "scripts"), { recursive: true });
  mkdirSync(join(origin, ".github", "workflows"), { recursive: true });
  copyFileSync(join(root, "scripts", "ci-local.py"), join(origin, "scripts", "ci-local.py"));
  writeFileSync(join(origin, ".github", "workflows", "ci.yml"),
    "name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -f a.txt && test -f b.txt\n  bad:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"false\"\n  wasm-pins:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"false\"\n");
  writeFileSync(join(origin, "a.txt"), "base\n");
  writeFileSync(join(origin, "c.txt"), "base\n");
  git(origin, "init", "-q", "-b", "master");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "base");
  git(origin, "checkout", "-q", "-b", "pr");
  writeFileSync(join(origin, "b.txt"), "pr\n");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "pr");
  const head = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "-b", "conflicting", "master");
  writeFileSync(join(origin, "c.txt"), "theirs\n");
  git(origin, "commit", "-q", "-am", "c theirs");
  const conflicting = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-q", "master");
  writeFileSync(join(origin, "c.txt"), "ours\n");
  git(origin, "commit", "-q", "-am", "c ours");
  const master = git(origin, "rev-parse", "HEAD");
  git(origin, "update-ref", "refs/pull/7/head", head);
  git(origin, "update-ref", "refs/pull/8/head", conflicting);

  const bare = join(dir, "bare.git");
  git(dir, "init", "-q", "--bare", bare);
  const f = C.fetchPr(bare, origin, 7);
  ok(f.master === master && f.head === head, "the bare repo fetches master and the PR's head by the PR's ref");
  const m = C.mergeTree(bare, master, head);
  const files = git(bare, "ls-tree", "--name-only", m.tree ?? "HEAD").split("\n");
  ok(m.tree && files.includes("a.txt") && files.includes("b.txt") && git(bare, "show", `${m.tree}:c.txt`) === "ours", "M is master plus the PR's change, as a tree, with nothing checked out");
  const f8 = C.fetchPr(bare, origin, 8);
  ok(C.mergeTree(bare, f8.master, f8.head).conflict === true, "a conflicting PR is a conflict, not an error");
  let threw = false;
  try { C.mergeTree(bare, "master", head); } catch { threw = true; }
  ok(threw, "M is computed only from full shas");

  // the warm clone a worker's image has, at an older master, with an untracked file in it; each fake VM gets its own
  // copy of it, and its own result.json (VMs share nothing), and runs worker-run here
  const image = join(dir, "image");
  git(dir, "clone", "-q", origin, image);
  git(image, "checkout", "-q", "--detach", `${master}~1`);
  writeFileSync(join(image, "stray.txt"), "left by the image\n");
  const disk = (name) => join(dir, "vms", name);
  const localVm = () => fakeVm({
    exec: (name, argv) => {
      if (!existsSync(disk(name))) {
        mkdirSync(disk(name), { recursive: true });
        spawnSync("cp", ["-a", image, join(disk(name), "repo")]);
      }
      if (argv[2] !== "-u") return { code: 0 };
      const args = argv.slice(argv.indexOf(C.WORKER) + 1).map((x) => (x === C.RESULT ? join(disk(name), "result.json") : x));
      return { code: spawnSync("node", [workerPath, ...args, "--dir", join(disk(name), "repo")], { encoding: "utf8" }).status };
    },
    fetch: (name) => (existsSync(join(disk(name), "result.json")) ? readFileSync(join(disk(name), "result.json")) : null),
  });

  const out = join(dir, "runs.jsonl");
  const checkout = join(dir, "master-checkout");
  git(dir, "clone", "-q", origin, checkout);
  const vm = localVm();
  await C.main({ prs: [7, 8], bare, masterCheckout: checkout, out, shards: 2, repo: origin, long: false }, vm, () => {});
  const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const l7 = lines[0];
  ok(lines.length === 2 && l7.pr === 7 && l7.master === master && l7.head === head && l7.tree === m.tree, "a line per PR, with the master and head it chose and the tree it merged");
  ok(l7.outcome === "red" && l7.jobs.good === "pass" && l7.jobs.bad === "fail" && !("wasm-pins" in l7.jobs) && l7.shards.length === 2,
    "end to end: the worker built M and ran each shard's jobs; M's file from the PR is there (good passes), bad fails, wasm-pins isn't run");
  ok(lines[1].pr === 8 && lines[1].outcome === "conflict" && !vm.calls.some((c) => c[0] === "create" && String(c[1]).startsWith("8-")), "a conflicting PR is recorded as a conflict, and no VM is made for it");
  ok(vm.live.size === 0, "every VM made is destroyed");
  const vm0 = vm.calls.find((c) => c[0] === "create" && c[2] === "0");
  const warm = join(disk(`pretest-w-${vm0[1]}-0`), "repo");
  const result = join(disk(`pretest-w-${vm0[1]}-0`), "result.json");
  const w = JSON.parse(readFileSync(result, "utf8"));
  const parents = git(warm, "log", "-1", "--format=%P", w.commit);
  ok(w.v === 1 && w.tree === m.tree && parents === `${master} ${head}` && git(warm, "rev-parse", "HEAD") === w.commit && !existsSync(join(warm, "stray.txt")), "the worker checked out M as a commit of master and head, over the warm clone, untracked files gone");
  ok((statSync(result).mode & 0o777) === 0o644 && !existsSync(result + ".tmp"), "result.json is 0644 and written whole (no temporary file left)");

  // the worker's own checks
  const runWorker = (args) => spawnSync("node", [workerPath, ...args], { encoding: "utf8" });
  rmSync(result, { force: true });
  const bad = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", "f".repeat(40), "--jobs", "good", "--out", result, "--dir", warm]);
  const wb = JSON.parse(readFileSync(result, "utf8"));
  ok(bad.status === 1 && wb.error === "tree_mismatch" && wb.tree === m.tree && wb.jobs.length === 0, "a worker whose M isn't the controller's tree runs nothing, and says so");
  const cf = runWorker(["--repo", origin, "--master", master, "--head", conflicting, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm]);
  ok(cf.status === 1 && JSON.parse(readFileSync(result, "utf8")).error === "conflict", "a worker given a conflicting pair reports a conflict");
  const ba = runWorker(["--repo", origin, "--master", "main", "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm]);
  ok(ba.status === 2 && JSON.parse(readFileSync(result, "utf8")).error === "bad_args", "a worker given a branch name rather than a sha refuses, and says so");
  const bj = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good;rm -rf /", "--out", result, "--dir", warm]);
  ok(bj.status === 2, "a worker given a job list that isn't names refuses");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
