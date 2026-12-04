// ci: checks.6 order=34
// ci/pretest: the worker's run (worker-run.mjs) and the controller's logic (controller.mjs), against a fake vm.mjs
// with the real one's signatures (create, exec, fetch, destroy).  The git rows use scratch repositories; the end-to-end
// rows have the fake VM run the real worker-run.mjs locally, over a scratch repository with a copy of ci-local.py and
// a two-job workflow, so a whole run (fetch, M, the shard's jobs, result.json, the controller's reading of it) is
// tested without GCP or SSH.
//   node scripts/test-pretest.mjs
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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
  let oddThrew = null;
  try { C.planShards({ jobs: [...plan.jobs, { name: "unit_test", runs: 1, timeout_minutes: 5 }], skipped: [] }, 4); } catch (e) { oddThrew = e.message; }
  ok(oddThrew && /unit_test/.test(oddThrew), "a job id a worker can't be given (unit_test) is refused by name, never silently left out");
  // (split: with a ci-local that takes units, a job's matrix combinations are units of their own, the last one #i+)
  for (const k of [3, 8]) {
    const sp = C.planShards(plan, k, { split: true });
    const got = sp.flatMap((s) => s.jobs);
    const want = units.flatMap((j) => (j.runs > 1 && !C.ENGINE_ORDER.includes(j.name) ? Array.from({ length: j.runs }, (_, i) => `${j.name}#${i}${i === j.runs - 1 ? "+" : ""}`) : [j.name]));
    ok(got.length === want.length && new Set(got).size === got.length && want.every((u) => got.includes(u)), `K=${k}, split: every job's every combination is in exactly one shard, the last as #i+, the engine jobs whole`);
    ok(sp.every((s) => s.jobs.every((u) => s.runs[u] === (C.unitOf(u).i === null ? units.find((j) => j.name === u).runs : 1))), `K=${k}, split: a unit is one run`);
  }
  const multi = units.find((j) => j.runs > 2 && !C.ENGINE_ORDER.includes(j.name));
  ok(multi && new Set(C.planShards(plan, 8, { split: true }).filter((s) => s.jobs.some((u) => C.unitOf(u).name === multi.name)).map((s) => s.jobs.join())).size > 1, `split: ${multi?.name}'s ${multi?.runs} combinations are spread over lanes`);
  ok(C.planShards(plan, 8).flatMap((s) => s.jobs).every((u) => C.unitOf(u).i === null), "without split, jobs stay whole (a ci-local that doesn't take units)");
  // (a unit's state from its rows: its own combination's, or for #i+ its own and every later one's)
  const rows = [{ name: "w", index: 0, ok: true }, { name: "w", index: 1, ok: false }, { name: "w", index: 2, ok: true }, { name: "w", index: 3, ok: true }, { name: "v", index: 0, ok: true }];
  ok(C.unitState(rows, "w#0") === "pass" && C.unitState(rows, "w#1") === "fail" && C.unitState(rows, "w#2+") === "pass" && C.unitState(rows, "w#1+") === "fail" && C.unitState(rows, "w") === "fail" && C.unitState(rows, "v") === "pass",
    "a unit is pass or fail from its own combinations' rows: job#i its own, job#i+ its own and every later one's, a whole job all of them");
  ok(C.unitState(rows, "w#7") === "missing" && C.unitState(rows, "w#7", { skipped: ["w#7"], ran: true }) === "none" && C.unitState(rows, "w#7+", { ran: true }) === "none" && C.unitState([], "x") === "missing",
    "no rows: missing, unless the run's own workflow doesn't have that combination (skipped by name) or it's a tail past the end (none)");
  ok(C.unitState([{ name: "w", ok: true }], "w#0") === "missing", "a row without its combination's number never counts for a unit");
  ok(C.unitState([], "w#2+") === "missing" && C.unitState([], "w#7", { skipped: ["w#7"] }) === "missing" && C.jobStates({ "w#0": "pass", "w#1": "pass", "w#2+": C.unitState([], "w#2+", { ran: C.ranToReport({ log: "x", jobs: [] }) }) }).w === "missing",
    "a lane that died, or whose worker gave no result (jobs: []), leaves its units missing, a tail unit too: never none, so never a pass");
  const okRes = { v: 1, error: null, interrupted: null, unresolved: null, jobs: [] };
  ok(C.ranToReport(okRes) && !C.ranToReport({ ...okRes, error: "fetch" }) && !C.ranToReport({ ...okRes, interrupted: "SIGTERM" }) && !C.ranToReport({ ...okRes, unresolved: "1 left" }) && !C.ranToReport({ log: "x", jobs: [] }) && !C.ranToReport(null),
    "a run counts as having run its list only with a result of its own, no error, not interrupted, nothing unresolved");
  ok(C.unitState([{ name: "w", index: 2, ok: true }, { name: "w", index: 3, ok: false }], "w#2+") === "fail" && C.unitState([{ name: "w", index: 2, ok: true }, { name: "w", index: 3, ok: false }], "w#2") === "pass",
    "a tail unit counts every later combination's row (a combination the PR added fails it), an exact one only its own");
  const js = C.jobStates({ "w#0": "pass", "w#1": "flaky", "w#2+": "none", "x#0": "pass", "x#1+": "missing", "y#0": "fail", "y#1+": "missing", z: "pass", "q#0": "none", "q#1+": "none" });
  ok(js.w === "flaky" && js.x === "missing" && js.y === "fail" && js.z === "pass" && js.q === "missing", `a job's state from its units': fail, then missing, then flaky, then pass; none of them ran: missing (${JSON.stringify(js)})`);
  // (the master checkout is cleaned before each plan, so the measurements can't live in it)
  const args = (out, bare = "/tmp/b.git") => ["--prs", "1", "--bare", bare, "--master-checkout", "/var/lib/pretest-ctl/master", "--out", out];
  const refused = (argv) => { try { C.parseArgs(argv); return false; } catch { return true; } };
  ok(refused(args("/var/lib/pretest-ctl/master/runs.jsonl")) && refused(args("/var/lib/pretest-ctl/master/x/../runs.jsonl")) && refused(args("/tmp/o.jsonl", "/var/lib/pretest-ctl/master/b.git")) && !refused(args("/var/lib/pretest-ctl/runs.jsonl")) && !refused(args("/var/lib/pretest-ctl/master2/runs.jsonl")),
    "--out or --bare inside the master checkout is refused (it's cleaned before each plan); a sibling path is fine");
  {
    // (a "..name" entry inside is inside, the checkout itself is refused, and a link into it is seen through)
    const t = mkdtempSync(join(tmpdir(), "pretest-inside-"));
    try {
      const co = join(t, "master");
      mkdirSync(join(co, "..runs"), { recursive: true });
      symlinkSync(co, join(t, "link"));
      const a2 = (out) => ["--prs", "1", "--bare", join(t, "b.git"), "--master-checkout", co, "--out", out];
      ok(refused(a2(join(co, "..runs", "o.jsonl"))) && refused(a2(co)) && refused(a2(join(t, "link", "o.jsonl"))) && !refused(a2(join(t, "o.jsonl"))),
        "a '..name' entry inside the checkout, the checkout itself and a path through a link into it are all refused");
      // (a link inside the checkout to an outside file, a link outside to a file not made yet inside, and a directory
      // link followed by .. that lands inside: git clean would take each, so each is refused. The last path is written
      // as a string: join() would take its ".." lexically, as the guard must not)
      writeFileSync(join(t, "ext.jsonl"), "");
      symlinkSync(join(t, "ext.jsonl"), join(co, "linked.jsonl"));
      symlinkSync(join(co, "future.jsonl"), join(t, "to-future.jsonl"));
      mkdirSync(join(co, "sub"));
      symlinkSync(join(co, "sub"), join(t, "dirlink"));
      ok(refused(a2(join(co, "linked.jsonl"))) && refused(a2(join(t, "to-future.jsonl"))) && refused(a2(`${t}/dirlink/../o.jsonl`)) && !refused(a2(join(t, "ext.jsonl"))),
        "a link inside to a file outside, a link outside to a file not yet made inside, and a link's .. landing inside are refused; the outside file itself is fine");
    } finally {
      rmSync(t, { recursive: true, force: true });
    }
  }
}

// ---- readResult: a worker's result is believed only about its own shard
{
  const shard = { jobs: ["a", "b", "c"], runs: { a: 1, b: 2, c: 1 } };
  const tree = "1".repeat(40);
  const res = (o) => Buffer.from(JSON.stringify({ v: 1, tree, error: null, failed: false, jobs: [], ...o }));
  const good = C.readResult(res({ jobs: [{ name: "a", ok: true, seconds: 10 }, { name: "b", ok: true, seconds: 5 }, { name: "b", ok: true, seconds: 6 }, { name: "c", ok: true, seconds: 1 }] }), { tree, shard });
  ok(good.ok && good.jobs.a === "pass" && good.jobs.b === "pass" && good.jobs.c === "pass" && good.seconds.b === 11, "every run passed: each job passes, its runs' seconds summed");
  const mixed = C.readResult(res({ jobs: [{ name: "a", ok: false, seconds: 1 }, { name: "b", ok: true, seconds: 1 }, { name: "zz", ok: true, seconds: 1 }, { name: "__proto__", ok: true }] }), { tree, shard });
  ok(mixed.ok && mixed.jobs.a === "fail" && mixed.jobs.b === "pass" && mixed.jobs.c === "missing" && !("zz" in mixed.jobs) && Object.keys(mixed.jobs).length === 3,
    "a failed run fails its job; a job with runs, none failed, passes (a PR may change its matrix); none is missing; names not in the shard are ignored");
  // (a worker can't fail another shard's job: measurePr merges the shards' jobs, so a foreign name would land there)
  const foreign = C.readResult(res({ jobs: [{ name: "a", ok: true, seconds: 1 }, { name: "b", ok: true }, { name: "c", ok: true }, { name: "other-shard-job", ok: false }, { name: "constructor", ok: false }] }), { tree, shard });
  ok(foreign.ok && Object.keys(foreign.jobs).sort().join() === "a,b,c" && Object.values(foreign.jobs).every((v) => v === "pass"), "a failing job named outside the shard is ignored: a worker can't make another shard red");
  // (a job named like an Object member counts like any other)
  const oddNames = { jobs: ["constructor", "toString"], runs: { constructor: 1, toString: 1 } };
  const named = C.readResult(Buffer.from(JSON.stringify({ v: 1, tree, error: null, failed: false, jobs: [{ name: "constructor", ok: true, seconds: 3 }, { name: "toString", ok: true, seconds: 4 }] })), { tree, shard: oddNames });
  ok(named.ok && named.jobs.constructor === "pass" && named.jobs.toString === "pass" && named.seconds.constructor === 3, "jobs named constructor or toString pass like any other, with their seconds");
  ok(C.readResult(res({ tree: "2".repeat(40) }), { tree, shard }).why === "tree_mismatch", "a result for another tree is refused");
  ok(C.readResult(Buffer.from("{\"v\":1,"), { tree, shard }).why === "not_json", "a result that doesn't parse is refused");
  ok(C.readResult(Buffer.alloc(C.MAX_RESULT + 1, 32), { tree, shard }).why === "too_large", "a result over 1 MB is refused unread");
  ok(C.readResult(null, { tree, shard }).why === "no_result" && C.readResult(res({ v: 2 }), { tree, shard }).why === "bad_version", "no result, or another version, is refused");
  ok(C.readResult(res({ error: "fetch" }), { tree, shard }).why === "worker_error", "a worker that didn't reach its jobs says so");
  // (the controller decided the merge is clean; a worker's "conflict" is an error, not the PR's outcome)
  ok(C.readResult(res({ error: "conflict" }), { tree, shard }).why === "worker_error", "a worker's own conflict against the controller's clean merge is an error, not a conflict");
  // (a row with no boolean ok is a failure, never a pass)
  const odd = C.readResult(res({ jobs: [{ name: "a", ok: "yes", seconds: 1 }, { name: "b", seconds: 1 }, { name: "c", ok: true, seconds: 1 }] }), { tree, shard });
  ok(odd.jobs.a === "fail" && odd.jobs.b === "fail" && odd.jobs.c === "pass", "a report row whose ok isn't true is a failure");
  ok(C.readResult(res({ failed: true, jobs: [{ name: "a", ok: true }, { name: "b", ok: true }, { name: "c", ok: true }] }), { tree, shard }).runFailed === true && good.runFailed === false && C.readResult(res({ failed: undefined }), { tree, shard }).runFailed === true,
    "the run's own failure is read (failed must be exactly false for none)");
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
    async check(name) {
      calls.push(["check", name]);
      return script.check ? script.check(name) : true;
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
const vmError = (code) => Object.assign(new Error(`${code}: x`), { code });
const M = "a".repeat(40), H = "b".repeat(40), T = "c".repeat(40);
const shard = { jobs: ["x", "y"], runs: { x: 1, y: 1 }, minutes: 30, weight: 30 };
const greenResult = Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: false, jobs: [{ name: "x", ok: true, seconds: 60 }, { name: "y", ok: true, seconds: 30 }] }));
const base = { run: "7-r", index: 0, shard, repo: C.REPO, master: M, head: H, tree: T, long: false };

{
  const vm = fakeVm({ fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const execs = vm.calls.filter((c) => c[0] === "exec");
  const order = vm.calls.map((c) => c[0]).join(",");
  ok(r.final.outcome === "green" && r.attempts.length === 1 && r.final.jobs.x === "pass", "a green shard: one attempt, its jobs pass");
  ok(order === "create,check,exec,fetch,destroy", `the rules check runs first, before any PR code (${order})`);
  ok(JSON.stringify(execs[0][2]) === JSON.stringify(["--repo", C.REPO, "--master", M, "--head", H, "--tree", T, "--jobs", "x,y", "--out", C.RESULT]),
    "the worker's arguments only (vm.mjs's forced command adds the sudo), with the controller's own shas, tree and jobs");
  ok(execs[0][3].timeoutMs === (30 + 20) * 60_000, "the worker's time limit is the shard's job timeouts plus 20 minutes");
  ok(vm.calls.find((c) => c[0] === "fetch")[2] === "result.json" && vm.calls.find((c) => c[0] === "fetch")[3] === C.MAX_RESULT, "the result is fetched by its bare name, capped at 1 MB");
  // (vm.mjs's limit: each word at most 200 characters, at most 64 words)
  const many = Array.from({ length: 40 }, (_, i) => `a-rather-long-job-name-${i}`);
  const argv = C.workerArgv({ repo: C.REPO, master: M, head: H, tree: T, jobs: many, long: true });
  const lists = argv.filter((w, i) => argv[i - 1] === "--jobs");
  ok(argv.every((w) => /^[A-Za-z0-9._:\/=,@+-]{1,200}$/.test(w)) && argv.length <= 64 && lists.join(",") === many.join(",") && lists.length > 1 && argv.at(-1) === "--long",
    `a long job list is split across repeated --jobs, each word within vm.mjs's form (${lists.length} lists)`);
  ok(vm.calls.some((c) => c[0] === "create" && c[1] === "7-r" && c[2] === "0") && vm.live.size === 0, "the VM is created for its run and shard, and destroyed after");
}
{
  // preempted once: retried on a fresh VM, and the retry's result counts
  let k = 0;
  const vm = fakeVm({ exec: () => (k++ === 0 ? { code: null, preempted: true } : { code: 0 }), fetch: () => greenResult });
  const r = await C.runShard(vm, base);
  const creates = vm.calls.filter((c) => c[0] === "create").map((c) => c[2]);
  ok(r.attempts.length === 2 && r.attempts[0].outcome === "infra" && r.attempts[0].why === "preempted" && r.final.outcome === "green" && creates.join() === "0,0r" && vm.live.size === 0,
    "a preempted shard is retried once on a fresh VM, and both VMs are destroyed");
}
{
  const vm = fakeVm({ exec: () => ({ code: null, timedOut: false, infra: true }) });
  const r = await C.runShard(vm, base);
  ok(r.attempts.length === 2 && r.final.outcome === "infra" && vm.live.size === 0, "an infrastructure failure twice is infra, never red, and not retried a third time");
}
{
  for (const [what, v] of [["false (failed or timed out)", false], ["anything but true", "yes"]]) {
    const vm = fakeVm({ check: () => v });
    const r = await C.runShard(vm, base);
    ok(r.final.outcome === "infra" && r.attempts.length === 2 && r.attempts.every((a) => a.why === "check_rules") && !vm.calls.some((c) => c[0] === "exec") && vm.live.size === 0,
      `a VM whose rules check is ${what} runs no PR code, is destroyed, and is retried once on a fresh VM`);
  }
  {
    // (ci-local's own failure, its cleanup or the engine's restore, with every job passed: never green)
    const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "x", ok: true, seconds: 1 }, { name: "y", ok: true, seconds: 1 }] })) });
    const r = await C.runShard(vm, base);
    ok(r.final.outcome === "infra" && r.final.why === "runner_failed" && r.attempts.length === 2, "a run that failed with every job passed is infra (retried once), never green");
  }
}
{
  // no capacity, or a quota: waited out with backoff, not a failure, and the retry isn't used up
  const slept = [];
  const sleep = async (ms) => { slept.push(ms / 60_000); };
  let k = 0;
  const vm = fakeVm({ create: () => { if (k++ < 3) throw vmError("capacity"); }, fetch: () => greenResult });
  const r = await C.runShard(vm, base, Date.now, sleep);
  ok(r.final.outcome === "green" && slept.join() === "1,2,4" && r.attempts.filter((a) => a.outcome === "capacity").length === 3 && vm.calls.filter((c) => c[0] === "create").every((c) => c[2] === "0"),
    "no capacity (workers, budget, quota or spot) is waited out with backoff (1, 2, 4 min), then the shard runs, its retry unused");
  const slept2 = [];
  const never = fakeVm({ create: () => { throw vmError("capacity"); } });
  const r2 = await C.runShard(never, base, Date.now, async (ms) => { slept2.push(ms); });
  ok(r2.final.outcome === "capacity" && slept2.length === C.BACKOFF_MIN.length && !never.calls.some((c) => c[0] === "destroy"), "capacity that never comes ends as capacity (infra for the PR) after the backoff, with no VM to destroy");
}
{
  // a refusal of rights: not retried, not waited out
  const slept = [];
  const vm = fakeVm({ create: () => { throw vmError("rights"); } });
  const r = await C.runShard(vm, base, Date.now, async (ms) => { slept.push(ms); });
  ok(r.final.outcome === "rights" && r.attempts.length === 1 && slept.length === 0, "a refusal of rights is neither retried nor waited out");
  const m = fakeVm({ create: () => { throw vmError("mismatch"); } });
  const r2 = await C.runShard(m, base);
  ok(r2.final.outcome === "infra" && r2.attempts.length === 2 && r2.attempts[0].why === "mismatch", "a VM that wasn't as asked (vm.mjs deleted it) is infra, retried once");
}
{
  // (a planned job the worker didn't report is red, never green)
  const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: false, jobs: [{ name: "x", ok: true, seconds: 1 }] })) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "red" && r.final.jobs.x === "pass" && r.final.jobs.y === "missing", "a planned job missing from the report makes the shard red");
}
{
  const vm = fakeVm({ fetch: () => greenResult });
  vm.destroy = async () => { throw new Error("gone wrong"); };
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "green" && r.final.destroy_failed === "pretest-w-7-r-0", "a VM that couldn't be destroyed is recorded by name, never ignored");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "x", ok: true, seconds: 1 }, { name: "y", ok: false, seconds: 1 }] })) });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "red" && r.attempts.length === 1 && r.final.jobs.y === "fail", "a failing job is red, and red isn't retried");
}
{
  const vm = fakeVm({ fetch: () => Buffer.from("not json") });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && r.attempts.length === 2, "an unreadable result is infra, never red (a worker can't make itself red or green by garbling it)");
}
{
  const vm = fakeVm({ exec: () => { throw new Error("boom"); } });
  const r = await C.runShard(vm, base);
  ok(r.final.outcome === "infra" && vm.live.size === 0, "an exception mid-run still destroys the VM");
}
{
  let t = 0;
  const now = () => (t += 60_000);
  const vm = fakeVm({ fetch: (name) => (name.endsWith("-1") ? Buffer.from(JSON.stringify({ v: 1, tree: T, error: null, failed: true, jobs: [{ name: "z", ok: false, seconds: 3 }] })) : greenResult) });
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
  // (M's own wasm-fetch: here it records that it ran, with --force, in M's checkout)
  writeFileSync(join(origin, "scripts", "wasm-fetch.mjs"), "import { writeFileSync } from 'node:fs';\nif (process.env.PRETEST_WASM_FAIL) process.exit(3);\nwriteFileSync('fetched.txt', process.argv.slice(2).join(' '));\n");
  writeFileSync(join(origin, ".github", "workflows", "ci.yml"),
    "name: t\non: push\njobs:\n  good:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: test -f a.txt && test -f b.txt && test \"$PRETEST_MARK\" = from-image\n  bad:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps:\n      - run: \"false\"\n  mac:\n    runs-on: macos-15\n    steps:\n      - run: \"false\"\n  gone:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"true\"\n  wasm-pins:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: \"false\"\n");
  writeFileSync(join(origin, "a.txt"), "base\n");
  writeFileSync(join(origin, "c.txt"), "base\n");
  git(origin, "init", "-q", "-b", "master");
  git(origin, "add", ".");
  git(origin, "commit", "-q", "-m", "base");
  git(origin, "checkout", "-q", "-b", "pr");
  writeFileSync(join(origin, "b.txt"), "pr\n");
  // (the PR removes a job master's plan has: it's missing in the result, not an error)
  const wfPath = join(origin, ".github", "workflows", "ci.yml");
  writeFileSync(wfPath, readFileSync(wfPath, "utf8").replace(/  gone:\n(    .*\n|      .*\n)*/, ""));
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
  const envFile = join(dir, "env.json");
  writeFileSync(envFile, JSON.stringify({ PRETEST_MARK: "from-image" }));
  const localVm = () => fakeVm({
    exec: (name, argv) => {
      if (!existsSync(disk(name))) {
        mkdirSync(disk(name), { recursive: true });
        spawnSync("cp", ["-a", image, join(disk(name), "repo")]);
      }
      const args = argv.map((x) => (x === C.RESULT ? join(disk(name), "result.json") : x));
      return { code: spawnSync("node", [workerPath, ...args, "--dir", join(disk(name), "repo"), "--env", envFile], { encoding: "utf8" }).status };
    },
    fetch: (name, file) => (existsSync(join(disk(name), file)) ? readFileSync(join(disk(name), file)) : null),
  });

  const out = join(dir, "runs.jsonl");

  const checkout = join(dir, "master-checkout");
  git(dir, "clone", "-q", origin, checkout);
  writeFileSync(join(checkout, "stray.py"), "# left from an earlier checkout\n");
  const vm = localVm();
  const args = { prs: [7, 8], bare, masterCheckout: checkout, out, shards: 2, repo: origin, long: false };
  for (const [what, pf] of [["a failed preflight", () => false], ["a preflight that answers anything but true", () => 1], ["a preflight that throws", () => { throw new Error("x"); }]]) {
    let refused = false;
    try { await C.main(args, vm, () => {}, Date.now, undefined, pf); } catch { refused = true; }
    ok(refused && vm.calls.length === 0 && !existsSync(out), `${what}: the controller refuses to start, and no VM is made`);
  }
  let preflights = 0;
  await C.main(args, vm, () => {}, Date.now, undefined, () => (preflights++, true));
  ok(preflights === 1, "the preflight runs once, at the start");
  {
    const out2 = join(dir, "runs-rights.jsonl");
    const rv = fakeVm({ create: () => { throw vmError("rights"); } });
    let stopped = false;
    try { await C.main({ ...args, prs: [7, 7], out: out2 }, rv, () => {}, Date.now, undefined, () => true); } catch { stopped = true; }
    const ls = readFileSync(out2, "utf8").trim().split("\n");
    ok(stopped && ls.length === 1 && JSON.parse(ls[0]).outcome === "rights", "a refusal of rights is recorded, and the controller stops before the next PR");
  }
  {
    const out3 = join(dir, "runs-moved.jsonl");
    const mv = localVm();
    const posted = [];
    await C.main({ ...args, prs: [7], out: out3, expect: new Map([[7, "0".repeat(40)]]) }, mv, () => {}, Date.now, undefined, () => true, async (l) => posted.push(l));
    ok(!existsSync(out3) && mv.calls.length === 0 && posted.length === 0, "a head the service chose that the PR no longer points at: nothing run, written or posted");
  }
  const lines = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const l7 = lines[0];
  ok(lines.length === 2 && l7.pr === 7 && l7.master === master && l7.head === head && l7.tree === m.tree, "a line per PR, with the master and head it chose and the tree it merged");
  ok(l7.outcome === "red" && l7.jobs.good === "pass" && l7.jobs.bad === "fail" && !("wasm-pins" in l7.jobs) && l7.shards.length === 2,
    "end to end: the worker built M and ran each shard's jobs with the image's environment; M's file from the PR is there (good passes), bad fails, wasm-pins isn't run");
  ok(l7.jobs.gone === "missing" && !("mac" in l7.jobs), "a job the PR removed is missing (red), and a job on another platform's runner (macOS) isn't planned");
  ok(!existsSync(join(checkout, "stray.py")), "the controller's master checkout is cleaned: nothing left from before can shadow master's files");
  ok(lines[1].pr === 8 && lines[1].outcome === "conflict" && !vm.calls.some((c) => c[0] === "create" && String(c[1]).startsWith("8-")), "a conflicting PR is recorded as a conflict, and no VM is made for it");
  ok(vm.live.size === 0, "every VM made is destroyed");
  const vm0 = vm.calls.find((c) => c[0] === "create" && c[2] === "0");
  const warm = join(disk(`pretest-w-${vm0[1]}-0`), "repo");
  const result = join(disk(`pretest-w-${vm0[1]}-0`), "result.json");
  const w = JSON.parse(readFileSync(result, "utf8"));
  const parents = git(warm, "log", "-1", "--format=%P", w.commit);
  ok(w.v === 1 && w.tree === m.tree && parents === `${master} ${head}` && git(warm, "rev-parse", "HEAD") === w.commit && !existsSync(join(warm, "stray.txt")), "the worker checked out M as a commit of master and head, over the warm clone, untracked files gone");
  ok(readFileSync(join(warm, "fetched.txt"), "utf8") === "--force", "the worker fetched the modules M's own pins name (wasm-fetch --force, in M)");
  ok(Array.isArray(w.absent), "the result names the jobs M's workflow no longer has");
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
  const two = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--jobs", "bad", "--out", result, "--dir", warm, "--env", envFile]);
  const wt = JSON.parse(readFileSync(result, "utf8"));
  ok(two.status === 1 && wt.jobs.map((j) => `${j.name}:${j.ok}`).join() === "good:true,bad:false", "repeated --jobs are one list, in order");
  for (const [what, text] of [["a number", '{"PATH": 1}'], ["a lowercase name", '{"path": "/bin"}'], ["an array", '["PATH"]'], ["not JSON", "{"]]) {
    writeFileSync(join(dir, "bad-env.json"), text);
    const be = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm, "--env", join(dir, "bad-env.json")]);
    ok(be.status === 1 && JSON.parse(readFileSync(result, "utf8")).error === "env", `an image environment with ${what} is refused before anything runs, and said so`);
  }
  writeFileSync(join(dir, "fail-env.json"), JSON.stringify({ PRETEST_WASM_FAIL: "1" }));
  const wfail = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good", "--out", result, "--dir", warm, "--env", join(dir, "fail-env.json")]);
  const wfr = JSON.parse(readFileSync(result, "utf8"));
  ok(wfail.status === 1 && wfr.error === "wasm_fetch" && wfr.jobs.length === 0, "a worker whose module fetch fails runs no job, and says so (infra for the controller)");
  const bj = runWorker(["--repo", origin, "--master", master, "--head", head, "--tree", m.tree, "--jobs", "good;rm -rf /", "--out", result, "--dir", warm]);
  ok(bj.status === 2, "a worker given a job list that isn't names refuses");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
