// ci: web-sync.11 order=41
// The cycle's decision on a fake GitHub API and fake git: pagination (a review's N3), which ci run makes master green,
// the pins, the release n and master's history, the switch, the checkout guard, and the plan job's outputs.
//   node --test web/cloud/auto-dev/test-plan.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "./github.mjs";
import { planCycle, inputsFrom, versionFromLog, REQUIRED_JOBS, CANDIDATE_DEPTH, TOOLING_PATHS, QUEUE_PREFIX } from "./plan.mjs";
import { FLAG } from "./flag.mjs";
import { pinsStateAt, sourceAt } from "./pins.mjs";
import { gitOps } from "./git.mjs";

const REPO = "sagemathinc/sagebrush";
const S = (c) => c.repeat(40);
const M = S("3"), SEED = S("4"), CORE0 = S("5"), OLD = S("7"), DEP = S("8");

// a fake API: GET routes (a list route answers per page); every other request recorded
function fakeApi({ routes = {}, lists = {} } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET";
    calls.push([method, u.pathname + u.search]);
    const reply = (status, data) => ({ status, text: async () => JSON.stringify(data) });
    if (method !== "GET") return reply(201, {});
    const path = u.pathname + u.search;
    const page = Number(u.searchParams.get("page") ?? 0);
    const per = Number(u.searchParams.get("per_page") ?? 100);
    u.searchParams.delete("page"); u.searchParams.delete("per_page");
    const base = u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : "");
    if (page && base in lists) {
      const { items, key, total, big502 } = lists[base];
      // (GitHub's quirk: some runs' jobs answer 502 at 100 a page and 200 at a smaller page)
      if (big502 && per >= 100) return reply(502, { message: "Server Error" });
      const got = items.slice((page - 1) * per, page * per);
      return reply(200, key ? { total_count: total ?? items.length, [key]: got } : got);
    }
    if (path in routes) return reply(200, routes[path]);
    return reply(404, { message: "Not Found" });
  };
  return { gh: makeGitHub({ token: "t".repeat(40), fetch }), calls };
}

test("github: a list is read page by page to its total; a cut-off list says so; stop ends it", async () => {
  const items = Array.from({ length: 250 }, (_, i) => ({ i }));
  const { gh } = fakeApi({ lists: { "/x?a=1": { items, key: "runs" } } });
  assert.deepEqual(await gh.list("/x?a=1", "runs").then((r) => [r.items.length, r.complete]), [250, true]);
  assert.deepEqual(await gh.list("/x?a=1", "runs", { maxPages: 2 }).then((r) => [r.items.length, r.complete]), [200, false]);
  const { gh: g2 } = fakeApi({ lists: { "/x?a=1": { items, key: "runs", total: 999 } } });
  assert.equal((await g2.list("/x?a=1", "runs")).complete, false, "total_count beyond what exists");
});

// fake git: everything descends from everything older in this order, all on master's first-parent line
const ORDER = [CORE0, SEED, OLD, DEP, M];
const PIN_RULE = 'export const SOURCE_PATHS = [\n  "engine",\n];\nh.update("wasm-source v1\\n");\n';
const OWN_PINS = JSON.stringify({ v: 1, source: createHash("sha256").update("wasm-source v1\n").update(`engine ${"e".repeat(40)}\n`).digest("hex"), modules: {} });
const MIG = [{ name: "web/share/migrations/0001_init.sql", sha256: "1".repeat(64) }];
const git = (over = {}) => ({
  has: (r) => ORDER.includes(r),
  isAncestor: (a, b) => ORDER.indexOf(a) <= ORDER.indexOf(b),
  isFirstParentAncestor: (a, b) => ORDER.includes(a) && ORDER.indexOf(a) <= ORDER.indexOf(b),
  firstParents: (rev, max) => ORDER.slice(0, ORDER.indexOf(rev) + 1).reverse().slice(0, max),
  show: (rev, path) => (path === "wasm/pins.json" ? OWN_PINS : path === "scripts/wasm-modules.mjs" ? PIN_RULE : path === FLAG ? '{"enabled": true}\n' : path === "web/cloud/site/src/index.ts" ? "handleVersion(request, BUILD_ID)" : ""),
  revParse: (spec) => (spec.endsWith("^{commit}") ? (ORDER.includes(spec.slice(0, -9)) ? spec.slice(0, -9) : "-") : "e".repeat(40)),
  diffNames: () => [],
  migrations: () => MIG,
  ...over,
});
// (the release n: one per commit on the fake line, the seed's frozen 63 below every derived one)
const N = { [OLD]: 70, [DEP]: 75, [M]: 80 };
const nOf = (m) => { if (!(m in N)) throw new Error(`${m.slice(0, 8)} isn't on master's first-parent line`); return N[m]; };
const run = (o) => ({ id: 50, name: "ci", event: "push", head_branch: "master", head_sha: M, run_attempt: 1, status: "completed", conclusion: "success", ...o });
const JOBS = REQUIRED_JOBS.map((name) => ({ name, conclusion: "success" }));
const SEEDREC = { id: 1, creator: "wstein-agents", payload: { cloud: SEED, core: CORE0, n: 63, seed: true, migrations_applied: MIG }, state: "success" };
// (runs: M's push runs; older: the push runs of commits before M, by commit (none by default, as for a commit whose run
// a newer push replaced); jobsOf: a run's jobs by its id, JOBS by default)
function world({ runs = [run({})], jobs = JOBS, records = [SEEDREC], older = {}, jobsOf = {} } = {}) {
  const routes = { [`/repos/${REPO}/branches/master`]: { commit: { sha: M } } };
  const lists = {
    [`/repos/${REPO}/deployments?environment=dev-site`]: { items: records.map((r) => ({ id: r.id, creator: { login: r.creator }, payload: r.payload })) },
  };
  const at = { ...Object.fromEntries(ORDER.map((c) => [c, []])), ...older, [M]: runs };
  for (const [c, rs] of Object.entries(at)) {
    lists[`/repos/${REPO}/actions/runs?head_sha=${c}`] = { items: rs, key: "workflow_runs" };
    for (const r of rs) lists[`/repos/${REPO}/actions/runs/${r.id}/attempts/${r.run_attempt}/jobs`] = { items: jobsOf[r.id] ?? jobs, key: "jobs" };
  }
  for (const r of records) routes[`/repos/${REPO}/deployments/${r.id}/statuses?per_page=1`] = [{ state: r.state }];
  return { routes, lists };
}
const plan = (w = world(), o = {}) => planCycle({ ...fakeApi(w), git: git(o.git), repo: REPO, nOf: o.nOf ?? nOf, inputs: o.inputs });

test("plan: master green over the seed deploys master's head, with its n; the decision's core is M itself", async () => {
  const d = await plan();
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.lock, d.deploy.main, d.deploy.core, d.deploy.n], [M, M, M, M, 80]);
  assert.deepEqual(d.deploy.baseline, { cloud: SEED, core: CORE0, seed: true, n: 63, worker_version: null, stamp: false });
  assert.equal(d.enabled, true);
});

test("plan: a push run of ci counts only as master's own, read from the API: a pull request's, another branch's, another workflow's or another commit's isn't one", async () => {
  for (const o of [{ event: "pull_request" }, { head_branch: "feature" }, { name: "app" }, { head_sha: OLD }]) {
    const d = await plan(world({ runs: [run(o)] }));
    assert.equal(d.deploy.action, "skip", JSON.stringify(o));
    assert.match(d.deploy.reason, /no push or merge-queue run of ci/);
  }
});
test("plan: a run repeated more than once, a run still going, a red run, or a required job missing or red: no deploy", async () => {
  for (const run_attempt of [3, 0, "2", undefined]) assert.match((await plan(world({ runs: [run({ run_attempt })] }))).deploy.reason, /re-run more than once/, String(run_attempt));
  assert.match((await plan(world({ runs: [run({ status: "in_progress", conclusion: null })] }))).deploy.reason, /in_progress/);
  assert.match((await plan(world({ runs: [run({ conclusion: "failure" })] }))).deploy.reason, /concluded failure/);
  assert.match((await plan(world({ jobs: JOBS.slice(1) }))).deploy.reason, new RegExp(`job ${REQUIRED_JOBS[0].replace(/[()]/g, "\\$&")} x0`));
  assert.match((await plan(world({ jobs: JOBS.map((j, i) => (i === 2 ? { ...j, conclusion: "failure" } : j)) }))).deploy.reason, /failure/);
});
test("plan: a run repeated once counts by its second attempt: green with every required job deploys; still going, red, or a required job red in it doesn't", async () => {
  const second = (o) => run({ run_attempt: 2, ...o }), first = `/repos/${REPO}/actions/runs/50/attempts/1/jobs`;
  const w = world({ runs: [second({})] });
  // (the first attempt's jobs are never what decides)
  w.lists[first] = { items: JOBS.map((j) => ({ ...j, conclusion: "failure" })), key: "jobs" };
  const d = await plan(w);
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.candidate.behind], [M, 0]);
  const red = world({ runs: [second({})], jobs: JOBS.map((j, i) => (i === 2 ? { ...j, conclusion: "failure" } : j)) });
  red.lists[first] = { items: JOBS, key: "jobs" };
  assert.match((await plan(red)).deploy.reason, /run 50: job .* failure/);
  assert.match((await plan(world({ runs: [second({ status: "in_progress", conclusion: null })] }))).deploy.reason, /in_progress/);
  assert.match((await plan(world({ runs: [second({ conclusion: "failure" })] }))).deploy.reason, /concluded failure/);
});
test("plan: a second attempt whose jobs answer 502 at 100 a page is read at 30 and still deploys; a 100-a-page job list is refused", async () => {
  // (GitHub 502s the jobs of this re-run at 100 a page; the plan reads 30, as flake-quarantine does, and deploys)
  const w = world({ runs: [run({ run_attempt: 2 })] });
  w.lists[`/repos/${REPO}/actions/runs/50/attempts/2/jobs`] = { items: JOBS, key: "jobs", big502: true };
  const api = fakeApi(w);
  const d = await planCycle({ ...api, git: git(), repo: REPO, nOf });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.ok(api.calls.some(([m, p]) => m === "GET" && p.includes("/attempts/2/jobs") && p.includes("per_page=30")), "the second attempt's jobs are read at 30 a page");
  assert.ok(!api.calls.some(([m, p]) => m === "GET" && p.includes("/attempts/2/jobs") && p.includes("per_page=100")), "100 a page isn't used for the second attempt");
  // a first attempt keeps 100 a page
  const a1 = fakeApi(world({ runs: [run({})] }));
  await planCycle({ ...a1, git: git(), repo: REPO, nOf });
  assert.ok(a1.calls.some(([m, p]) => m === "GET" && p.includes("/attempts/1/jobs") && p.includes("per_page=100")), "the first attempt's jobs are read at 100 a page");
});
test("plan: a second attempt with 82 jobs that 502 at 100 is read at 30 a page (three pages: 30+30+22) and deploys", async () => {
  // (a real re-run can carry far more than one page of jobs; at 30 a page that's pages 1, 2 and 3)
  const many = [...JOBS, ...Array.from({ length: 82 - JOBS.length }, (_, i) => ({ name: `extra-${i}`, conclusion: "success" }))];
  assert.equal(many.length, 82);
  const w = world({ runs: [run({ run_attempt: 2 })] });
  w.lists[`/repos/${REPO}/actions/runs/50/attempts/2/jobs`] = { items: many, key: "jobs", big502: true };
  const api = fakeApi(w);
  const d = await planCycle({ ...api, git: git(), repo: REPO, nOf });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  const jobPages = api.calls.filter(([m, p]) => m === "GET" && p.includes("/attempts/2/jobs") && p.includes("per_page=30")).map(([, p]) => new URL("https://x" + p).searchParams.get("page"));
  assert.deepEqual(jobPages, ["1", "2", "3"], "all three 30-a-page job pages are read");
});
test("plan: a GitHub read that fails for one commit makes that commit wait, not the whole plan fail", async () => {
  // M's runs list 502s at every page; candidateOf falls back to the older green DEP, the plan doesn't throw
  const w = world({ runs: [], older: { [DEP]: [run({ id: 61, head_sha: DEP, run_attempt: 1 })] } });
  w.lists[`/repos/${REPO}/actions/runs?head_sha=${M}`] = { items: [], key: "workflow_runs", big502: true };
  const d = await planCycle({ ...fakeApi(w), git: git(), repo: REPO, nOf });
  assert.equal(d.main, DEP, "an older green commit is taken when M's read fails");
  assert.ok(d.candidate.skipped.some((s) => s.commit === M && /couldn't be read/.test(s.reason)), "M is passed over with the read's reason");
});
// (the merge queue's run of ci at a commit: GitHub's own branch for the group, in this repository)
const mq = (o) => run({ id: 70, event: "merge_group", path: ".github/workflows/ci.yml", head_branch: `${QUEUE_PREFIX}pr-4731-${S("9")}`, head_repository: { full_name: REPO }, ...o });
test("plan: the merge queue's green run at M counts as M's ci, M's push run pending or absent (the queue's tip, before its push run)", async () => {
  for (const runs of [[mq({})], [run({ status: "pending", conclusion: null }), mq({})], [mq({}), run({ id: 51, status: "queued", conclusion: null })]]) {
    const d = await plan(world({ runs }));
    assert.equal(d.deploy.action, "deploy", `${JSON.stringify(runs.map((r) => [r.event, r.status]))}: ${d.deploy.reason}`);
    assert.deepEqual([d.main, d.candidate.behind], [M, 0]);
  }
});
test("plan: a merge-queue run counts only as GitHub's own group in this repository, of ci, at that commit", async () => {
  for (const o of [{ head_branch: "gh-readonly-queue/other/pr-1-x" }, { head_branch: "master" }, { head_repository: { full_name: "someone/sagebrush" } }, { head_repository: undefined }, { name: "app" }, { path: ".github/workflows/experimental.yml" }, { head_sha: OLD }]) {
    const d = await plan(world({ runs: [mq(o)] }));
    assert.equal(d.deploy.action, "skip", JSON.stringify(o));
    assert.match(d.deploy.reason, /no push or merge-queue run of ci at 33333333/, JSON.stringify(o));
  }
});
test("plan: a merge-queue run cancelled (a superseded group) is no answer; red, repeated more than once or a required job red is red, over a green run too", async () => {
  const c = await plan(world({ runs: [mq({ conclusion: "cancelled" })] }));
  assert.equal(c.deploy.action, "skip");
  assert.match(c.deploy.reason, /cancelled \(a superseded merge group\)/);
  assert.equal((await plan(world({ runs: [mq({ conclusion: "cancelled" }), run({})] }))).deploy.action, "deploy");
  // (a push run cancelled, replaced by a newer push, is no answer either: the queue's green run at M decides)
  const p = await plan(world({ runs: [run({ conclusion: "cancelled" })] }));
  assert.equal(p.deploy.action, "skip");
  assert.match(p.deploy.reason, /cancelled \(replaced by a newer push\)/);
  assert.equal((await plan(world({ runs: [run({ conclusion: "cancelled" }), mq({})] }))).deploy.action, "deploy");
  // (a merge group's run red on a job outside the deploy's still lands the commit: no answer, and a green push decides)
  const q = await plan(world({ runs: [mq({ conclusion: "failure" })] }));
  assert.equal(q.deploy.action, "skip");
  assert.match(q.deploy.reason, /\(merge queue\) concluded failure: only a green merge-queue run counts/);
  for (const runs of [[run({}), mq({ conclusion: "failure" })], [mq({ conclusion: "failure" }), run({})]]) assert.equal((await plan(world({ runs }))).deploy.action, "deploy", JSON.stringify(runs.map((r) => r.event)));
  for (const [runs, re] of [[[mq({}), run({ conclusion: "failure" })], /concluded failure/], [[mq({ run_attempt: 3 })], /re-run more than once/]]) {
    const d = await plan(world({ runs }));
    assert.notEqual(d.deploy.action, "deploy", JSON.stringify(runs));
    assert.match(d.deploy.reason, re);
  }
  const j = await plan(world({ runs: [mq({})], jobsOf: { 70: JOBS.map((x, i) => (i === 1 ? { ...x, conclusion: "failure" } : x)) } }));
  assert.notEqual(j.deploy.action, "deploy");
  assert.match(j.deploy.reason, /run 70: job .* failure/);
  // (a merge group's run without a required job, its change not affecting it: no answer; with M's push run green, M)
  const k = await plan(world({ runs: [mq({})], jobsOf: { 70: JOBS.slice(1) } }));
  assert.equal(k.deploy.action, "skip");
  assert.match(k.deploy.reason, /\(merge queue\) didn't run job/);
  assert.equal((await plan(world({ runs: [mq({}), run({})], jobsOf: { 70: JOBS.slice(1) } }))).deploy.action, "deploy");
  // (a merge group's run with a required job skipped: no answer, the green push decides)
  const sk = { 70: JOBS.map((x, i) => (i === 0 ? { ...x, conclusion: "skipped" } : x)) };
  assert.match((await plan(world({ runs: [mq({})], jobsOf: sk }))).deploy.reason, /\(merge queue\) didn't run job/);
  assert.equal((await plan(world({ runs: [mq({}), run({})], jobsOf: sk }))).deploy.action, "deploy");
  // (a merge group's run with a required job twice is red, not no answer)
  assert.match((await plan(world({ runs: [mq({}), run({})], jobsOf: { 70: [...JOBS, JOBS[0]] } }))).deploy.reason, /run 70: job .* x2/);
  // (a push run without one is red, as before)
  assert.match((await plan(world({ runs: [mq({}), run({})], jobsOf: { 50: JOBS.slice(1) } }))).deploy.reason, /run 50: job .* x0/);
});
test("plan, the candidate: M's pins pending and no green run before it but the queue's: the newest commit with its own pins and a green merge-queue run is deployed", async () => {
  const stale = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const d = await plan(world({ runs: [mq({})], older: { [DEP]: [mq({ id: 71, head_sha: DEP, conclusion: "cancelled" })], [OLD]: [mq({ id: 72, head_sha: OLD }), run({ id: 62, head_sha: OLD, status: "pending", conclusion: null })] } }), {
    git: { show: (rev, path) => (path === "wasm/pins.json" && rev !== OLD ? stale : git().show(rev, path)) },
  });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.deploy.n, d.candidate.behind], [OLD, 70, 2]);
  assert.match(d.candidate.skipped[0].reason, /wasm pins at 33333333 are pending/);
  assert.match(d.candidate.skipped[1].reason, /superseded merge group/);
});
test("plan: master's runs not all read (N3) waits", async () => {
  const w = world({ runs: Array.from({ length: 1001 }, (_, i) => run({ id: 100 + i, name: "other" })) });
  assert.match((await plan(w)).deploy.reason, /weren't all read/);
});

test("plan, the candidate: M's run still going, the commit before it green: that commit is deployed, built and recorded, with its own n", async () => {
  const d = await plan(world({ runs: [run({ status: "in_progress", conclusion: null })], older: { [DEP]: [run({ id: 61, head_sha: DEP })] } }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.head, d.main, d.lock, d.deploy.main, d.deploy.core, d.deploy.n], [M, DEP, DEP, DEP, DEP, 75]);
  assert.equal(d.candidate.behind, 1);
  assert.equal(d.candidate.skipped[0].commit, M);
  assert.match(d.candidate.skipped[0].reason, /in_progress/);
  // (M green: M itself, nothing skipped)
  const m = await plan(world({ older: { [DEP]: [run({ id: 61, head_sha: DEP })] } }));
  assert.deepEqual([m.main, m.candidate.behind, m.candidate.skipped.length, m.deploy.n], [M, 0, 0, 80]);
});

test("plan, the candidate: past a red run and a commit with no run (its pending run replaced); each older commit judged by the same rules", async () => {
  const d = await plan(world({ runs: [], older: { [DEP]: [run({ id: 61, head_sha: DEP, conclusion: "failure" })], [OLD]: [run({ id: 62, head_sha: OLD })] } }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.deploy.n, d.candidate.behind], [OLD, 70, 2]);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M, DEP]);
  // (an older commit's run repeated once and green makes it one as well)
  assert.equal((await plan(world({ runs: [], older: { [DEP]: [run({ id: 61, head_sha: DEP, run_attempt: 2 })] } }))).main, DEP);
  // (repeated more often, or without a required job, first or second attempt: not)
  for (const older of [{ [DEP]: [run({ id: 61, head_sha: DEP, run_attempt: 3 })] }, { [DEP]: [run({ id: 61, head_sha: DEP })] }, { [DEP]: [run({ id: 61, head_sha: DEP, run_attempt: 2 })] }]) {
    const e = await plan(world({ runs: [], older, jobsOf: { 61: JOBS.slice(1) } }));
    assert.equal(e.main, M, JSON.stringify(older));
    assert.equal(e.deploy.action, "skip");
    assert.match(e.deploy.reason, /no push or merge-queue run of ci at 33333333/);
  }
});

test("plan, the candidate: never the baseline's commit or anything older; none ready: M itself, with M's own reason", async () => {
  // (DEV runs DEP: OLD is green but older, so nothing is new to deploy)
  const rec = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  const d = await plan(world({ runs: [run({ status: "queued", conclusion: null })], records: [rec, SEEDREC], older: { [OLD]: [run({ id: 62, head_sha: OLD })] } }));
  assert.equal(d.deploy.action, "skip");
  assert.equal(d.main, M);
  assert.match(d.deploy.reason, /queued/);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M]);
  assert.equal(d.candidate.behind, 0);
});

test("plan, the candidate: looked for at most CANDIDATE_DEPTH commits back; a green commit whose wasm pins aren't its own build is passed over", async () => {
  let asked = null;
  await plan(world(), { git: { firstParents: (rev, max) => ((asked = max), git().firstParents(rev, max)) } });
  assert.equal(asked, CANDIDATE_DEPTH);
  const stale = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const d = await plan(world({ older: { [DEP]: [run({ id: 61, head_sha: DEP })], [OLD]: [run({ id: 62, head_sha: OLD })] } }), {
    git: { show: (rev, path) => (path === "wasm/pins.json" && rev !== OLD ? stale : git().show(rev, path)) },
  });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.candidate.behind], [OLD, 2]);
  assert.match(d.candidate.skipped[1].reason, /wasm pins/);
});

test("plan, the candidate: an older commit whose deploy tooling isn't M's is passed over, green or not (N1)", async () => {
  const seen = [];
  const diffNames = (a, b, paths) => {
    if (paths === TOOLING_PATHS) seen.push(a);
    return paths === TOOLING_PATHS && a === DEP && b === M ? ["web/cloud/deploy/gates.mjs"] : [];
  };
  const w = world({ runs: [run({ status: "in_progress", conclusion: null })], older: { [DEP]: [run({ id: 61, head_sha: DEP })], [OLD]: [run({ id: 62, head_sha: OLD })] } });
  const d = await plan(w, { git: { diffNames } });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.deploy.n, d.candidate.behind], [OLD, 70, 2]);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M, DEP]);
  assert.match(d.candidate.skipped[1].reason, /deploy tooling differs from master's \(web\/cloud\/deploy\/gates\.mjs\)/);
  // (M's own tooling is never diffed against itself; each older commit is, against M)
  assert.deepEqual(seen, [DEP, OLD]);
  assert.deepEqual(TOOLING_PATHS.slice(0, 3), ["web/cloud/deploy", "web/cloud/auto-dev", ".github/workflows/cloud-dev.yml"]);
  // (the same tooling: DEP is the candidate)
  assert.equal((await plan(w)).main, DEP);
});

test("plan, the candidate: of .github/workflows only cloud-dev.yml is deploy tooling; ci.yml or another workflow changed at M doesn't pass an older commit over", () => {
  const covered = (f) => TOOLING_PATHS.some((p) => f === p || f.startsWith(p + "/"));
  assert.ok(covered(".github/workflows/cloud-dev.yml"));
  for (const f of [".github/workflows/ci.yml", ".github/workflows/app.yml", ".github/workflows/cloud-prod.yml"]) assert.ok(!covered(f), f);
});

test("plan, the candidate: TOOLING_PATHS holds every script cloud-dev.yml runs from a checkout, and what each imports", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const yml = readFileSync(join(root, ".github/workflows/cloud-dev.yml"), "utf8");
  const covered = (f) => TOOLING_PATHS.some((p) => f === p || f.startsWith(p + "/"));
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    assert.ok(existsSync(join(root, f)), `${f} is in the repository`);
    // (a module's relative imports; a shell script's node -e runs from the checkout's root, the build's own business)
    if (!/\.(m?[jt]s)$/.test(f)) return;
    for (const [, rel] of readFileSync(join(root, f), "utf8").matchAll(/(?:from|import\()\s*"(\.{1,2}\/[^"]+)"/g)) visit(normalize(join(dirname(f), rel)));
  };
  for (const [, f] of yml.matchAll(/\b(?:node|bash)\s+((?:web|scripts)\/[^\s"']+)/g)) visit(f);
  // (a directory the workflow installs npm packages in: its manifest and lockfile pick what then runs, npx cf deploy)
  for (const [, d] of yml.matchAll(/\bcd\s+((?:web|scripts)\/[^\s&;"']+)\s*&&\s*npm\s+ci\b/g)) for (const f of ["package.json", "package-lock.json"]) visit(`${d}/${f}`);
  // (a local action or reusable workflow, `uses: ./...`, runs from the candidate's checkout too: it must be covered)
  for (const [, p] of yml.matchAll(/\buses:\s*\.\/([^\s@"']+)/g)) assert.ok(covered(p), `uses: ./${p} isn't in TOOLING_PATHS`);
  assert.ok(seen.has("web/cloud/site/package-lock.json"), [...seen].join(" "));
  for (const p of TOOLING_PATHS) assert.ok(existsSync(join(root, p)), `${p} is in the repository`);
  assert.ok(seen.has("web/cloud/sync/dev-purge-canary.mjs") && seen.has("web/cloud/auto-dev/plan.mjs"), [...seen].join(" "));
  assert.deepEqual([...seen].filter((f) => !covered(f)), []);
});

test("plan: wasm pins that aren't M's own source's build: no deploy (the release build would refuse them)", async () => {
  const pins = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const d = await plan(world(), { git: { show: (rev, path) => (path === "wasm/pins.json" ? pins : git().show(rev, path)) } });
  assert.equal(d.deploy.action, "skip");
  assert.match(d.deploy.reason, /wasm pins at 33333333 are pending/);
});

test("plan: the release order: an n at or below the last deploy's stops; a commit with no n stops", async () => {
  const dep = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  assert.equal((await plan(world({ records: [dep, SEEDREC] }))).deploy.action, "deploy");
  const low = await plan(world({ records: [dep, SEEDREC] }), { nOf: (m) => (m === M ? 74 : nOf(m)) });
  assert.equal(low.deploy.action, "stop");
  assert.match(low.deploy.reason, /isn't above DEV's n 75/);
  const none = await plan(world(), { nOf: () => { throw new Error("the clone is shallow"); } });
  assert.equal(none.deploy.action, "stop");
  assert.match(none.nRefused, /shallow/);
});
test("plan: master's history must hold the baseline: on M's first-parent line, and its recorded n still its own", async () => {
  const dep = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  const off = await plan(world({ records: [dep, SEEDREC] }), { git: { isFirstParentAncestor: (a) => a !== DEP } });
  assert.equal(off.deploy.action, "stop");
  assert.match(off.deploy.reason, /isn't on 33333333's first-parent line/);
  const moved = await plan(world({ records: [dep, SEEDREC] }), { nOf: (m) => (m === DEP ? 76 : nOf(m)) });
  assert.equal(moved.deploy.action, "stop");
  assert.match(moved.deploy.reason, /recorded n 75, and derives 76 now/);
  // (the seed's n is the frozen registry's, never derived)
  assert.equal((await plan(world(), { nOf: (m) => (m === SEED ? 1 : nOf(m)) })).deploy.action, "deploy");
});

test("plan: the switch at M: off, the schedule skips; a person's dispatch deploys", async () => {
  const off = { show: (rev, path) => (path === FLAG ? '{"enabled": false}\n' : git().show(rev, path)) };
  const d = await plan(world(), { git: off });
  assert.equal(d.enabled, false);
  assert.match(d.deploy.reason, /automatic deploy is off/);
  assert.equal((await plan(world(), { git: off, inputs: { event: "workflow_dispatch", ack: null, ackDrift: null, ackSync: null, resume: false } })).deploy.action, "deploy");
});
test("plan: the sync gate diffs from the baseline's core (the core DEV really ran), drift from its cloud", async () => {
  const seen = [];
  const d = await plan(world(), { git: { diffNames: (a, b, paths) => { seen.push([a, b, paths.length]); return paths.length ? ["web/sync-protocol/p.ts"] : []; } } });
  assert.deepEqual(seen, [[SEED, M, 0], [CORE0, M, 2]]);
  assert.equal(d.deploy.action, "stop");
  assert.match(d.deploy.reason, /the sync protocol changed web\/sync-protocol\/p\.ts/);
});

// (a deploy job's log as GitHub serves it: each line after its timestamp; cf's boxed output; dev-state.mjs's after line)
const V1 = "0800eb97-4bd2-4b00-9217-b35d9181a857", V2 = "22222222-2222-4222-8222-222222222222";
const jobLog = (o = {}) => [
  "2026-12-05T16:27:07.7608067Z prior: version 16fe8a04-3040-4694-bfc4-738e19cad3f5, served n63, stamp core 177d860e: the baseline's",
  "2026-12-05T16:27:25.3883313Z │  Uploaded sagebrush-site-dev (14.19 sec)",
  "2026-12-05T16:27:25.3884327Z │  Deployed sagebrush-site-dev triggers (0.45 sec)",
  `2026-12-05T16:27:25.3886168Z │  Current Version ID: ${o.cf ?? V1}`,
  "2026-12-05T16:27:25.3887104Z ◆  Deploy complete",
  ...(o.afters ?? [`after: ours ${V1}, live ${V1}, deployed true`]).map((l) => `2026-12-05T16:27:25.7374515Z ${l}`),
  "2026-12-05T16:27:34.0380320Z recover: rollback failed (POST sagebrush-site-dev/deployments: 400); the automation halts until a person clears it",
].join("\n") + "\n";
test("plan, adopt_run: versionFromLog: exactly one after line, ours live and deployed, and cf's one Current Version ID the same", () => {
  assert.equal(versionFromLog(jobLog()), V1);
  assert.equal(versionFromLog(jobLog().replace(/\n/g, "\r\n")), V1);
  for (const [o, re] of [[{ afters: [] }, /0 "after: \.\.\. deployed true" lines/], [{ afters: [`after: ours ${V1}, live ${V1}, deployed true`, `after: ours ${V1}, live ${V1}, deployed true`] }, /2 "after/],
    [{ afters: [`after: ours ${V1}, live ${V2}, deployed unknown`] }, /0 "after/], [{ afters: [`after: ours ${V1}, live ${V2}, deployed true`] }, /names two versions/], [{ cf: V2 }, /cf deploy reported 2222.*, not 0800/],
    [{ afters: [`x after: ours ${V1}, live ${V1}, deployed true`] }, /0 "after/]]) assert.throws(() => versionFromLog(jobLog(o)), re, JSON.stringify(o));
  assert.throws(() => versionFromLog(jobLog() + jobLog().split("\n")[3] + "\n"), /reported no single version/);
});

test("plan, adopt_run: the adopted run's live deploy, for the prior-state check only; every gate from the real baseline; the schedule never adopts", async () => {
  const BOT = "github-actions[bot]", RUN = "47541768323", MSG = `auto-dev run ${RUN} attempt 1`;
  const at = { id: 3, creator: BOT, payload: { attempt: true, cloud: OLD, core: OLD, run_id: RUN, run_attempt: "1", message: MSG, prior_version: "16fe8a04-3040-4694-bfc4-738e19cad3f5" }, state: "failure" };
  const fail = { id: 4, creator: BOT, payload: { cloud: OLD, core: OLD, run_id: RUN, deployed: "true", halt: true, outcome: "rollback failed", step: "post-deploy-checks" }, state: "failure" };
  // (the run: this repository's cloud-dev.yml, dispatched on master at DEP, on M's first-parent line in the fake git)
  const RUNINFO = { id: Number(RUN), path: ".github/workflows/cloud-dev.yml", repository: { full_name: REPO }, head_repository: { full_name: REPO }, head_branch: "master", head_sha: DEP, event: "workflow_dispatch" };
  const w = (o = {}) => {
    const x = world({ records: o.records ?? [fail, at, SEEDREC] });
    x.routes[`/repos/${REPO}/actions/runs/${RUN}`] = { ...RUNINFO, ...o.run };
    x.lists[`/repos/${REPO}/actions/runs/${RUN}/attempts/1/jobs`] = { items: o.jobs ?? [{ id: 901, name: "plan" }, { id: 902, name: "deploy" }], key: "jobs" };
    x.routes[`/repos/${REPO}/actions/jobs/902/logs`] = o.log ?? jobLog();
    return x;
  };
  const person = { event: "workflow_dispatch", mode: "deploy", resume: true, ack: null, ackDrift: null, ackSync: null, adoptRun: RUN };
  const seen = [];
  const diffNames = (a, b, paths) => { seen.push([a, b, paths.length]); return []; };
  // (an older failure record, before deployed_version: the version from the run's own deploy job log)
  const d = await plan(w(), { git: { diffNames }, inputs: person });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.match(d.deploy.reason, new RegExp(`over the baseline 44444444 \\(the seed\\), adopting run ${RUN}'s live deploy \\(${V1}, its rollback failed\\) for the prior-state check`));
  assert.deepEqual(d.deploy.adoption, { run_id: RUN, run_attempt: "1", message: MSG, cloud: OLD, core: OLD, outcome: "rollback failed", n: 70, version: V1, version_from: "log", migrations_applied: MIG });
  assert.deepEqual(d.deploy.baseline, { cloud: SEED, core: CORE0, seed: true, n: 63, worker_version: null, stamp: false }, "the real baseline");
  assert.deepEqual(seen.filter(([, , l]) => l !== TOOLING_PATHS.length), [[SEED, M, 0], [CORE0, M, 2]], "drift and the sync gate from the real baseline");
  // (final review, finding 2: a failure record with deployed_version gets the same proof from the run itself: this
  // repository's cloud-dev.yml on master, one deploy job, its one after line and cf's version, equal to the record's)
  const withV = (v) => [{ ...fail, payload: { ...fail.payload, deployed_version: v } }, at, SEEDREC];
  const r = await plan(w({ records: withV(V1) }), { inputs: person });
  assert.deepEqual([r.deploy.action, r.deploy.adoption.version, r.deploy.adoption.version_from], ["deploy", V1, "record and log"]);
  for (const [o, re] of [[{ run: { path: ".github/workflows/ci.yml" } }, /can't be identified: run 47541768323 isn't this repository's \.github\/workflows\/cloud-dev\.yml on master/],
    [{ run: { id: 1 } }, /isn't this repository's/], [{ log: "nothing" }, /can't be identified: the deploy job's log has 0 "after/], [{ log: jobLog({ afters: [] }) }, /0 "after/],
    [{ log: jobLog({ afters: [`after: ours ${V2}, live ${V2}, deployed true`], cf: V2 }) }, new RegExp(`its failure record's deployed_version ${V1} isn't ${V2}, the version its deploy job's log names`)]]) {
    const x = await plan(w({ records: withV(V1), ...o }), { inputs: person });
    assert.equal(x.deploy.action, "stop", JSON.stringify(o));
    assert.match(x.deploy.reason, /^adopt_run "47541768323": /);
    assert.match(x.deploy.reason, re);
    assert.equal(x.deploy.adoption, null);
  }
  assert.match((await plan(w({ records: withV(V2) }), { inputs: person })).deploy.reason, /deployed_version 2222.* isn't 0800eb97-4bd2-4b00-9217-b35d9181a857/);
  // (an unknown outcome that names its version (recover: the prior version was live, but this run's version existed; run
  // 48350159035, Dec 9): its one after line may say deployed unknown; cf's version and the record's must both be it)
  {
    const unk = (v, extra = {}) => [{ ...fail, payload: { ...fail.payload, outcome: "unknown", step: "post-deploy-checks", ...(v ? { deployed_version: v } : {}), ...extra } }, at, SEEDREC];
    const lateLog = jobLog({ afters: [`after: ours ${V1}, live ${V2}, deployed unknown (the live version was still ${V2}, not this run's ${V1}, after 20 s of re-reads)`] });
    const u = await plan(w({ records: unk(V1), log: lateLog }), { inputs: person });
    assert.equal(u.deploy.action, "deploy", u.deploy.reason);
    assert.deepEqual([u.deploy.adoption.outcome, u.deploy.adoption.version, u.deploy.adoption.version_from], ["unknown", V1, "record and log"]);
    assert.match(u.deploy.reason, new RegExp(`adopting run ${RUN}'s live deploy \\(${V1}, its outcome unknown when it ran\\)`));
    // (its after line deployed true, ours live: the same)
    assert.equal((await plan(w({ records: unk(V1) }), { inputs: person })).deploy.action, "deploy");
    for (const [o, re] of [
      // (no version in the record: never adoptable, whatever the log says)
      [{ records: unk(null), log: lateLog }, /no failure record of the run after its attempt .*\(unknown without version\)/],
      // (the record's version isn't the log's)
      [{ records: unk(V2), log: lateLog }, /its failure record's deployed_version 2222.* isn't 0800eb97/],
      // (cf deploy reported another version, or none; the after line names no version of ours; two after lines)
      [{ records: unk(V1), log: jobLog({ afters: [`after: ours ${V1}, live ${V2}, deployed unknown`], cf: V2 }) }, /cf deploy reported 2222.*, not 0800/],
      [{ records: unk(V1), log: jobLog({ afters: [`after: ours none identified, live ${V2}, deployed unknown`] }) }, /after line doesn't name this run's version/],
      [{ records: unk(V1), log: jobLog({ afters: [`after: ours ${V1}, live ${V2}, deployed unknown`, `after: ours ${V1}, live ${V1}, deployed true`] }) }, /2 "after:" lines, not one/],
      [{ records: unk(V1), log: jobLog({ afters: [`after: ours ${V1}, live ${V2}, deployed true`] }) }, /names two versions/],
      // (the record's deployed unknown: not adoptable)
      [{ records: unk(V1, { deployed: "unknown" }), log: lateLog }, /no failure record/],
    ]) {
      const x = await plan(w(o), { inputs: person });
      assert.equal(x.deploy.action, "stop", JSON.stringify(o));
      assert.match(x.deploy.reason, /^adopt_run "47541768323": /);
      assert.match(x.deploy.reason, re);
      assert.equal(x.deploy.adoption, null);
    }
    // (a rollback-failed record still needs the deployed true after line: the unknown form is only for an unknown outcome)
    assert.match((await plan(w({ records: withV(V1), log: lateLog }), { inputs: person })).deploy.reason, /can't be identified: the deploy job's log has 0 "after: \.\.\. deployed true" lines/);
  }
  // (final review, finding 1: the operator applied 0002 and acknowledged it on the adopted run's dispatch (the files at
  // its commit), and the newer candidate removed it: DEV's D1 still has it, so it is gone and the cycle stops)
  const M2 = { name: "web/share/migrations/0002.sql", sha256: "2".repeat(64) };
  const migs = (atM) => ({ migrations: (rev) => (rev === OLD ? [...MIG, M2] : rev === M ? atM : MIG) });
  const g = await plan(w(), { git: migs(MIG), inputs: person });
  assert.equal(g.deploy.action, "stop", g.deploy.reason);
  assert.match(g.deploy.reason, /^D1: migration files differ from the baseline's \(with run 47541768323's acknowledged files\) \(new or changed: none; gone: web\/share\/migrations\/0002\.sql/);
  // (kept: deployed with no acknowledgment again, and the success record's inventory, the decision's, holds 0002)
  const k = await plan(w(), { git: migs([...MIG, M2]), inputs: person });
  assert.equal(k.deploy.action, "deploy", k.deploy.reason);
  assert.deepEqual([k.deploy.adoption.migrations_applied, k.deploy.migrations], [[...MIG, M2], [...MIG, M2]]);
  // (the adopted commit's files lack the baseline's: it can't have passed the D1 gate; its commit not in the clone)
  assert.match((await plan(w(), { git: { migrations: (rev) => (rev === OLD ? [] : MIG) }, inputs: person })).deploy.reason, /^adopt_run "47541768323": the migration files at its commit lack the baseline's web\/share\/migrations\/0001_init\.sql 1{64}: its deploy can't have passed the D1 gate/);
  assert.match((await plan(w(), { git: { has: (rev) => rev !== OLD && ORDER.includes(rev) }, inputs: person })).deploy.reason, /^adopt_run "47541768323": its commit 77777777 isn't in the clone/);
  // (finding 2: the sync change since the real baseline's core still stops for the probe, with adopt_run)
  const sy = await plan(w(), { git: { diffNames: (a, b, paths) => (paths.length === 2 ? ["web/sync-protocol/p.ts"] : []) }, inputs: person });
  assert.equal(sy.deploy.action, "stop");
  assert.match(sy.deploy.reason, /the DEV size probe and purge canary are needed/);
  // (the version can't be identified: stopped, no adoption in the decision)
  for (const [o, re] of [[{ run: { path: ".github/workflows/other.yml" } }, /isn't this repository's \.github\/workflows\/cloud-dev\.yml on master/], [{ run: { head_branch: "feature" } }, /on master/],
    [{ run: { head_repository: { full_name: "x/fork" } } }, /on master/], [{ jobs: [{ id: 901, name: "plan" }] }, /hasn't exactly one deploy job/], [{ jobs: [{ id: 902, name: "deploy" }, { id: 903, name: "deploy" }] }, /exactly one deploy job/],
    [{ log: jobLog({ cf: V2 }) }, /cf deploy reported/], [{ log: jobLog({ afters: [] }) }, /0 "after/]]) {
    const x = await plan(w(o), { inputs: person });
    assert.equal(x.deploy.action, "stop", JSON.stringify(o));
    assert.match(x.deploy.reason, /^adopt_run "47541768323": the version it deployed can't be identified: /);
    assert.match(x.deploy.reason, re);
    assert.equal(x.deploy.adoption, null);
  }
  // (SEC H1: head_branch is only a ref name: a tag named master reports it too.  The run's commit must be on master's
  // first-parent line, and its event a dispatch or the schedule)
  const SIDE = S("6"), TAG = S("a");
  const sideGit = { has: (r) => ORDER.includes(r) || r === SIDE || r === TAG, isAncestor: (a, b) => a === SIDE || (ORDER.includes(a) && ORDER.indexOf(a) <= ORDER.indexOf(b)) };
  for (const [o, g, re] of [
    [{ run: { head_sha: TAG } }, {}, /its commit aaaaaaaa isn't on master's first-parent line/],
    [{ run: { head_sha: TAG } }, sideGit, /its commit aaaaaaaa isn't on master's first-parent line/],
    [{ run: { head_sha: SIDE } }, sideGit, /its commit 66666666 isn't on master's first-parent line/],
    [{ run: { head_sha: null } }, {}, /its commit null isn't on master's first-parent line/],
    [{ run: { event: "push" } }, {}, /its event is "push", not workflow_dispatch or schedule/],
    [{ run: { event: "pull_request_target" } }, {}, /its event is "pull_request_target"/],
    [{ run: { event: undefined } }, {}, /its event is null/],
  ]) for (const records of [undefined, withV(V1)]) {
    const x = await plan(w({ ...o, records }), { git: g, inputs: person });
    assert.equal(x.deploy.action, "stop", JSON.stringify(o));
    assert.match(x.deploy.reason, /^adopt_run "47541768323": the version it deployed can't be identified: run 47541768323 isn't this repository's \.github\/workflows\/cloud-dev\.yml on master: /);
    assert.match(x.deploy.reason, re);
    assert.equal(x.deploy.adoption, null);
  }
  // (the schedule's run, at master's head itself: accepted, as the dispatch at DEP above)
  assert.equal((await plan(w({ run: { event: "schedule", head_sha: M } }), { inputs: person })).deploy.action, "deploy");
  // (Codex, the recorded commit pinned to the one DEV serves: X derives OLD's n 70 and only it (and M) carry 0002.sql,
  // never applied nor acknowledged; X is in the clone, an ancestor of M but off its first-parent line (a merged side
  // branch), so its n doesn't name one commit: refused before its inventory is read, and the D1 gate never sees 0002)
  {
    const X = S("b"), M2 = { name: "web/share/migrations/0002.sql", sha256: "2".repeat(64) };
    const xGit = { has: (r) => ORDER.includes(r) || r === X, isAncestor: (a2, b2) => a2 === X || (ORDER.includes(a2) && ORDER.indexOf(a2) <= ORDER.indexOf(b2)), migrations: (rev) => (rev === X || rev === M ? [...MIG, M2] : MIG) };
    const xNOf = (m) => (m === X ? 70 : nOf(m));
    for (const core of [OLD, X]) {
      const recs = [{ ...fail, payload: { ...fail.payload, cloud: X, core } }, { ...at, payload: { ...at.payload, cloud: X, core } }, SEEDREC];
      const x = await plan(w({ records: recs }), { git: xGit, nOf: xNOf, inputs: person });
      assert.equal(x.deploy.action, "stop", x.deploy.reason);
      assert.match(x.deploy.reason, core === X ? /^adopt_run "47541768323": its commit bbbbbbbb isn't on master's first-parent line: its n doesn't name one commit/ : /^adopt_run "47541768323": its records' core 77777777 isn't their cloud bbbbbbbb/);
      assert.equal(x.deploy.adoption, null);
    }
    // (without adopt_run, the same candidate's 0002 is new and needs its acknowledgment, as the base gate answers)
    assert.match((await plan(w(), { git: xGit, nOf: xNOf, inputs: { ...person, adoptRun: null } })).deploy.reason, /^D1: migration files differ from the baseline's \(new or changed: web\/share\/migrations\/0002\.sql/);
  }
  // (the recorded commit after the run's own: a run deploys a candidate at or before its head)
  assert.match((await plan(w({ run: { head_sha: SEED } }), { inputs: person })).deploy.reason, /^adopt_run "47541768323": its commit 77777777 isn't the run's own 44444444 or a first-parent ancestor of it/);
  assert.equal((await plan(w({ run: { head_sha: OLD } }), { inputs: person })).deploy.action, "deploy", "the run's own commit");
  // (the attempt and failure records naming different commits: refused (gates.mjs adoptionOf))
  for (const p2 of [{ cloud: DEP }, { core: DEP }]) assert.match((await plan(w({ records: [{ ...fail, payload: { ...fail.payload, ...p2 } }, at, SEEDREC] }), { inputs: person })).deploy.reason, /^adopt_run "47541768323": its failure record's commits aren't its attempt's/);
  // (its n must derive)
  assert.match((await plan(w(), { inputs: person, nOf: (m) => (m === OLD ? (() => { throw new Error("off the line"); })() : nOf(m)) })).deploy.reason, /^adopt_run "47541768323": no release n for 77777777: off the line/);
  // (the schedule, plan-only or a dispatch without resume never adopts)
  for (const o of [{ event: "schedule" }, { mode: "plan-only" }, { resume: false }]) {
    const x = await plan(w(), { inputs: { ...person, ...o } });
    assert.equal(x.deploy.action, "stop", JSON.stringify(o));
    assert.match(x.deploy.reason, /adopt_run is only for a person's dispatch in mode deploy with resume/);
  }
  // (a record of the run by anyone but the workflow: refused; without the input, no adoption key at all)
  const forged = await plan(w({ records: [{ ...fail, creator: "wstein-agents" }, at, SEEDREC] }), { inputs: person });
  assert.match(forged.deploy.reason, /written by wstein-agents, not github-actions\[bot\]/);
  assert.equal("adoption" in (await plan(w(), { inputs: { ...person, adoptRun: null } })).deploy, false);
  // (the inputs, from the environment: a schedule event's are empty)
  assert.deepEqual([inputsFrom({ EVENT: "workflow_dispatch", MODE: "deploy", ADOPT_RUN: ` ${RUN} ` }).adoptRun, inputsFrom({ MODE: "deploy" }).mode], [RUN, "deploy"]);
  assert.deepEqual([inputsFrom({ EVENT: "schedule", MODE: "", ADOPT_RUN: "" }).adoptRun, inputsFrom({}).mode], [null, null]);
});

test("plan, ack_version: a person's exact id reaches the decision (deploy.ack_version) for the prior-state check; padded, never trimmed: stopped; without it, no key", async () => {
  const V = "7c023c7d-3944-499c-95b5-398637d088a3";
  const person = { event: "workflow_dispatch", mode: "deploy", ack: null, ackDrift: null, ackSync: null, resume: false };
  const d = await plan(world(), { inputs: { ...person, ackVersion: V } });
  assert.deepEqual([d.deploy.action, d.deploy.ack_version], ["deploy", V]);
  assert.equal("ack_version" in (await plan(world(), { inputs: { ...person, ackVersion: null } })).deploy, false);
  // (from ACK_VERSION as given: padding reaches the gate, which refuses it; empty is none, as a schedule event's always is)
  assert.deepEqual([inputsFrom({ ACK_VERSION: ` ${V} ` }).ackVersion, inputsFrom({ ACK_VERSION: "" }).ackVersion, inputsFrom({}).ackVersion], [` ${V} `, null, null]);
  const padded = await plan(world(), { inputs: { ...person, ackVersion: inputsFrom({ ACK_VERSION: ` ${V} ` }).ackVersion } });
  assert.equal(padded.deploy.action, "stop");
  assert.match(padded.deploy.reason, /ack_version isn't a full version id/);
});

test("plan: decides only for the commit its scripts came from", async () => {
  await assert.rejects(planCycle({ ...fakeApi(world()), git: git(), repo: REPO, nOf, checkoutHead: OLD }), /master moved during this cycle/);
  assert.equal((await planCycle({ ...fakeApi(world()), git: git(), repo: REPO, nOf, checkoutHead: M })).main, M);
  // (master moves after the first read, while the records and CI are read: the decision is refused, not returned)
  const api = fakeApi(world());
  let reads = 0;
  const get = api.gh.get.bind(api.gh);
  const gh = Object.assign(Object.create(api.gh), { get: async (path, ...rest) => (path === `/repos/${REPO}/branches/master` && ++reads > 1 ? { commit: { sha: OLD } } : get(path, ...rest)) });
  await assert.rejects(planCycle({ ...api, gh, git: git(), repo: REPO, nOf, checkoutHead: M }), /master was 33333333 and is 77777777: master moved during this cycle/);
  assert.equal(reads, 2);
});
test("plan CLI: CHECKOUT_HEAD is required", () => {
  const p = fileURLToPath(new URL("./plan.mjs", import.meta.url));
  for (const extra of [{}, { CHECKOUT_HEAD: "" }, { CHECKOUT_HEAD: "abc" }]) {
    const r = spawnSync(process.execPath, [p, "/nonexistent"], { env: { PATH: process.env.PATH, REPO, ...extra }, encoding: "utf8" });
    assert.equal(r.status, 1, JSON.stringify(extra));
    assert.match(r.stderr, /CHECKOUT_HEAD must be the checkout's commit/);
  }
});

test("outputs: probe only for a deploy that acknowledges a sync change; main and core one commit; an unknown action refused", () => {
  const SY = ["web/sync-protocol/protocol.ts"];
  assert.deepEqual(inputsFrom({ EVENT: "workflow_dispatch", ACK_SYNC: JSON.stringify(SY) }).ackSync, SY);
  for (const v of [undefined, "", "  "]) assert.equal(inputsFrom({ ACK_SYNC: v }).ackSync, null, JSON.stringify(v));
  assert.equal(inputsFrom({ ACK_SYNC: "[" }).ackSync, "unparseable");
  const dir = mkdtempSync(join(tmpdir(), "outputs-"));
  const outputs = (deploy, d = {}) => {
    const f = join(dir, "d.json");
    writeFileSync(f, JSON.stringify({ main: M, lock: M, deploy, ...d }));
    return spawnSync(process.execPath, [fileURLToPath(new URL("./outputs.mjs", import.meta.url)), f], { encoding: "utf8" });
  };
  const ok = (deploy) => { const r = outputs(deploy); assert.equal(r.status, 0, r.stderr); return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("="))); };
  assert.equal(ok({ action: "deploy", probe: true, sync: SY }).probe, "yes");
  assert.equal(ok({ action: "deploy" }).probe, "no");
  assert.equal(ok({ action: "stop", sync: SY }).probe, "no");
  assert.equal(ok({ action: "skip", probe: true }).probe, "no");
  assert.equal(ok({ action: "deploy", probe: "true" }).probe, "no");
  assert.deepEqual(Object.keys(ok({ action: "deploy" })).sort(), ["core", "deploy_action", "main", "probe"]);
  assert.match(outputs({ action: "deploy" }, { lock: OLD }).stderr, /main and core differ/);
  assert.match(outputs({ action: "merge" }).stderr, /unknown action/);
});

test("master's own push run carries every required job: ci-paths' DEV deploy gate runs exactly these web-sync shards", () => {
  // (a master push the merge queue already tested, or one changing no web path, turns the rest of web-sync off; the gate
  // (scripts/ci-paths.mjs deploy_gate) keeps these shards, or no master commit would ever be a candidate)
  const files = join(mkdtempSync(join(tmpdir(), "plan-gate-")), "files.txt");
  writeFileSync(files, "src/compile.ts\n");
  // (a file path, not the URL's percent-encoded pathname: a checkout whose path has a space)
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("../../../scripts/ci-paths.mjs", import.meta.url))], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, CI_PATHS_FILES: files, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master", CI_QUEUE_TESTED: "true" },
  });
  assert.equal(r.status, 0, r.stderr);
  const out = Object.fromEntries(r.stdout.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  assert.equal(out.deploy_gate, "true");
  assert.deepEqual(JSON.parse(out.web_sync_shards).map((s) => `web-sync (${s})`).sort(), [...REQUIRED_JOBS].sort());
});

// (#16029: since #13115 core's rule is "wasm-source v2" or later, which only core's own code computes: for a commit whose
//  scripts/wasm-modules.mjs is the checkout's own, its sourceOf runs, in a child without secrets (the SEC lane's conditions);
//  any other rule past v1 is pending; v1 commits keep the data reader)
const CHECKOUT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const RULE_FILE = join(CHECKOUT, "scripts", "wasm-modules.mjs");
// (a small real repository whose rule is this checkout's file, its engine with sagebrush-py under it, pins recorded as
//  core's own sourceOf computes them at the first commit)
async function v2Repo() {
  const d = mkdtempSync(join(tmpdir(), "pins-v2-"));
  const g = (...a) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  const put = (p, text) => { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), text); };
  const commit = (m) => { g("add", "-A"); g("commit", "-q", "-m", m); return g("rev-parse", "HEAD").stdout.trim(); };
  g("init", "-q");
  put("scripts/wasm-modules.mjs", readFileSync(RULE_FILE, "utf8"));
  put("engine/Cargo.toml", "[workspace]\n"); put("engine/src/lib.rs", "pub fn f() {}\n");
  put("engine/py/Cargo.toml", "[package]\n"); put("engine/py/x.py", "x = 1\n");
  put("Cargo.lock", "# lock\n");
  commit("source");
  const { sourceOf, MODULES } = await import(RULE_FILE);
  const source = sourceOf(d, "HEAD");
  // (every module of core's MODULES pinned, as master's pin commit writes them; `omit` leaves some out)
  const pins = (omit = []) => JSON.stringify({ v: 1, source, modules: Object.fromEntries(MODULES.filter((n) => !omit.includes(n)).map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }])) });
  put("wasm/pins.json", pins());
  return { d, put, commit, pins, MODULES };
}

test("pins (#16029): a real v2 commit with its own source's pins is current; a change only inside engine/py stays current; one elsewhere in engine is pending", async () => {
  const r = await v2Repo();
  const ops = gitOps(r.d);
  const c1 = r.commit("pins");
  assert.deepEqual(pinsStateAt(ops, c1), { state: "current" });
  r.put("engine/py/x.py", "x = 2\n");
  assert.deepEqual(pinsStateAt(ops, r.commit("py only")), { state: "current" });
  r.put("engine/src/lib.rs", "pub fn g() {}\n");
  assert.match(pinsStateAt(ops, r.commit("engine")).reason, /records another source's build/);
});

// (an explicitly empty tree is one no index can hold and no recursive listing shows: a reader that tells a directory
//  from its listing gives it another id than core does, so current pins read pending)
test("pins: core and this reader give one source for trees git holds empty: .cargo, a crate's tests/, all of engine/; under core's own rule, and a v1 rule read as data", async () => {
  const { sourceOf, sourceRulesOf } = await import(RULE_FILE);
  const v1 = 'export const MODULES = ["sagebrush-engine.wasm"];\nexport const SOURCE_PATHS = [\n  "engine",\n  ".cargo",\n];\nconst h = createHash("sha256").update("wasm-source v1\\n");\n';
  const r = await v2Repo();
  const git = (args, input) => { const p = spawnSync("git", ["-C", r.d, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", input }); assert.equal(p.status, 0, p.stderr); return p.stdout.trim(); };
  const mktree = (lines) => git(["mktree", "-z"], lines.map((l) => l + "\0").join(""));
  const entries = (t) => git(["ls-tree", "-z", t]).split("\0").filter(Boolean);
  const withEntry = (t, name, id, kind = "040000 tree") => mktree([...entries(t).filter((l) => !l.endsWith(`\t${name}`)), `${kind} ${id}\t${name}`]);
  const EMPTY = mktree([]), blob = (text) => git(["hash-object", "-w", "--stdin"], text);
  const commitOf = (tree) => git(["commit-tree", "-m", "x", tree]);
  r.put("engine/src/tests/a.rs", "// t\n");
  r.commit("source");
  const ops = gitOps(r.d), base = git(["rev-parse", "HEAD^{tree}"]), engine = git(["rev-parse", "HEAD:engine"]);
  const crate = withEntry(EMPTY, "tests", git(["rev-parse", "HEAD:engine/src/tests"]));
  const sources = {};
  for (const [name, tree] of Object.entries({
    base,
    cargo: withEntry(base, ".cargo", EMPTY),
    tests: withEntry(base, "engine", withEntry(engine, "foo", withEntry(EMPTY, "tests", EMPTY))),
    only: withEntry(base, "engine", withEntry(EMPTY, "foo", crate)),
    engine: withEntry(base, "engine", EMPTY),
  })) for (const rule of ["own", "v1"]) {
    const at = rule === "own" ? tree : withEntry(tree, "scripts", withEntry(EMPTY, "wasm-modules.mjs", blob(v1), "100644 blob"));
    const rules = rule === "own" ? undefined : sourceRulesOf(v1);
    const want = sourceOf(r.d, commitOf(at), rules);
    const pins = JSON.stringify({ ...JSON.parse(r.pins()), source: want });
    const c = commitOf(withEntry(at, "wasm", withEntry(EMPTY, "pins.json", blob(pins), "100644 blob")));
    assert.equal(sourceAt(ops, c, pins).source, want, `${name}, ${rule}: the same source`);
    assert.deepEqual(pinsStateAt(ops, c), { state: "current" }, `${name}, ${rule}: core's source recorded, so current`);
    sources[`${name} ${rule}`] = want;
  }
  assert.equal(sources["tests own"], sources["base own"], "a crate directory with only an empty tests/: the same source");
  assert.equal(sources["only own"], sources["engine own"], "engine/ left empty by the exclusion is engine/ empty");
  assert.notEqual(sources["cargo own"], sources["base own"], "an empty .cargo isn't an absent one");
  assert.notEqual(sources["engine own"], sources["base own"]);
});

test("pins: a change only inside a crate's own tests/ stays current; one in a tests/ inside its src/ is pending", async () => {
  const r = await v2Repo();
  const ops = gitOps(r.d);
  assert.deepEqual(pinsStateAt(ops, r.commit("pins")), { state: "current" });
  r.put("engine/foo/tests/t.rs", "// t\n");
  assert.deepEqual(pinsStateAt(ops, r.commit("a crate's test")), { state: "current" });
  r.put("engine/foo/src/tests/t.rs", "// t\n");
  assert.match(pinsStateAt(ops, r.commit("src/tests")).reason, /records another source's build/);
});

test("pins (SEC #16034): a commit whose rule isn't the checkout's own blob is pending (v2 is never parsed); a v1 rule is read as data; a v1 line in a later rule isn't", () => {
  const OTHER = "a".repeat(40), MINE = "b".repeat(40);
  const v2 = 'export const SOURCE_PATHS = [\n  "engine",\n];\nh.update("wasm-source v2\\n");\n';
  let ran = 0;
  const fake = (rule) => git({ ruleBlob: () => MINE, coreSource: () => { ran++; return "c".repeat(64); }, revParse: (spec) => (spec.endsWith("^{commit}") ? M : spec.endsWith(":scripts/wasm-modules.mjs") ? OTHER : "e".repeat(40)), show: (rev, path) => (path === "scripts/wasm-modules.mjs" ? rule : git().show(rev, path)) });
  assert.match(pinsStateAt(fake(v2), M).reason, /isn't this checkout's/);
  assert.match(pinsStateAt(fake(PIN_RULE + v2), M).reason, /isn't this checkout's/, "#13115 itself: a v1 line and a v2 one");
  assert.deepEqual(pinsStateAt(fake(PIN_RULE), M), { state: "current" }, "a v1 rule, as every commit before #13115 has it");
  assert.equal(ran, 0, "core's code never runs for a rule that isn't the checkout's");
});

test("pins (SEC #16034): the child's answer is exactly core's state and the source on one line, else pending: other output, a hang, a non-zero exit", async () => {
  const r = await v2Repo();
  const c1 = r.commit("pins");
  assert.deepEqual(pinsStateAt(gitOps(r.d), c1), { state: "current" });
  const stub = (body) => { const f = join(mkdtempSync(join(tmpdir(), "pins-stub-")), "stub.mjs"); writeFileSync(f, body); return f; };
  for (const [what, body] of [
    ["not hex", 'process.stdout.write("z".repeat(64) + "\\n");'],
    ["no newline", 'process.stdout.write("0".repeat(64));'],
    ["more than one line", 'process.stdout.write("0".repeat(64) + "\\n0\\n");'],
    ["a non-zero exit", 'process.stdout.write("0".repeat(64) + "\\n"); process.exit(3);'],
    ["a hang", "setInterval(() => {}, 1000);"],
    ["a signal", 'process.kill(process.pid, "SIGKILL");'],
  ]) {
    const t0 = Date.now();
    assert.match(pinsStateAt(gitOps(r.d, { coreScript: stub(body), coreTimeoutMs: 1500 }), c1).reason ?? "", /gave no answer/, what);
    assert.ok(Date.now() - t0 < 10_000, `${what}: ended in time`);
  }
  // (and its environment has none of the parent's: only PATH and HOME)
  const envOut = join(mkdtempSync(join(tmpdir(), "pins-env-")), "env.json");
  process.env.PINS_TEST_SECRET = "s";
  pinsStateAt(gitOps(r.d, { coreScript: stub(`import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(envOut)}, JSON.stringify(Object.keys(process.env).sort()));`) }), c1);
  delete process.env.PINS_TEST_SECRET;
  assert.deepEqual(JSON.parse(readFileSync(envOut, "utf8")).filter((k) => !["HOME", "PATH"].includes(k) && !/^(NODE_|__CF|LANG|LC_)/.test(k)), []);
});

test("pins (#16029): this reader and core's own sourceOf agree on this checkout's real commit (so the two can't drift apart silently)", async () => {
  const core = await import(RULE_FILE);
  const ops = gitOps(CHECKOUT), head = ops.revParse("HEAD");
  const got = sourceAt(ops, head, ops.show(head, "wasm/pins.json"));
  assert.ok(got.source, got.reason);
  assert.equal(got.source, core.sourceOf(CHECKOUT, "HEAD"));
});

test("pins (#16163's rule): pins of the commit's own source that omit a module of core's MODULES are pending, as core's readPins has them", async () => {
  const r = await v2Repo();
  const ops = gitOps(r.d);
  assert.deepEqual(pinsStateAt(ops, r.commit("pins")), { state: "current" });
  r.put("wasm/pins.json", r.pins([r.MODULES.at(-1)]));
  const st = pinsStateAt(ops, r.commit("a module left out"));
  assert.equal(st.state, "pending");
  // (core's parser says so: a core with partial pins names the module; a stricter one refuses the set)
  assert.match(st.reason, new RegExp(`omits ${r.MODULES.at(-1).replace(/\./g, "\\.")}|pins refused by core's parser`));
});

test("pins (#16163's rule): core's own pending verdict is pending, naming the modules it omits; a malformed answer is pending too", async () => {
  const r = await v2Repo();
  const c1 = r.commit("pins");
  const stub = (body) => { const f = join(mkdtempSync(join(tmpdir(), "pins-stub-")), "stub.mjs"); writeFileSync(f, body); return f; };
  const src = JSON.parse(r.pins()).source;
  assert.match(pinsStateAt(gitOps(r.d, { coreScript: stub(`process.stdout.write("pending ${src} sagebrush-new.wasm,other.wasm\\n");`) }), c1).reason, /omits sagebrush-new\.wasm, other\.wasm/);
  assert.match(pinsStateAt(gitOps(r.d, { coreScript: stub(`process.stdout.write("pending ${src}\\n");`) }), c1).reason, /core's own pinsState says pending/, "core's own verdict wins even when the source matches");
  for (const out of ["unpinned x.wasm\\n", `current ${src}`, `pending ${src} a b\\n`, `current ${src.slice(1)}\\n`]) assert.match(pinsStateAt(gitOps(r.d, { coreScript: stub(`process.stdout.write(${JSON.stringify(out)});`) }), c1).reason, /gave no answer/, out);
  // (the child reads the commit's pins on its stdin: data, as the commit has it)
  const seen = join(mkdtempSync(join(tmpdir(), "pins-in-")), "in.txt");
  pinsStateAt(gitOps(r.d, { coreScript: stub(`import { readFileSync, writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(seen)}, readFileSync(0, "utf8"));`) }), c1);
  assert.equal(readFileSync(seen, "utf8"), r.pins());
});

test("pins (Codex #16164): a \"current\" reply naming modules contradicts itself: pending; the child leaves no temporary folder, refused or not; pins past 1 MiB are read as core reads them", async () => {
  const r = await v2Repo();
  const c1 = r.commit("pins");
  const src = JSON.parse(r.pins()).source;
  const stub = (body) => { const f = join(mkdtempSync(join(tmpdir(), "pins-stub-")), "stub.mjs"); writeFileSync(f, body); return f; };
  assert.match(pinsStateAt(gitOps(r.d, { coreScript: stub(`process.stdout.write("current ${src} ${r.MODULES.at(-1)}\\n");`) }), c1).reason, /gave no answer/);
  // (the child's temporary folders are /tmp/pins-at-*: its environment has no TMPDIR)
  const ours = () => readdirSync("/tmp").filter((n) => n.startsWith("pins-at-")).length;
  const before = ours();
  const ops = gitOps(r.d);
  r.put("wasm/pins.json", r.pins([r.MODULES.at(-1)]));
  const refused = r.commit("a module left out");
  r.put("wasm/pins.json", JSON.stringify({ ...JSON.parse(r.pins()), extra: 1 }));
  const unknownKey = r.commit("an unknown key");
  for (const c of [refused, refused, unknownKey, c1]) pinsStateAt(ops, c);
  assert.equal(ours(), before, "no pins-at-* folder left behind");
  // (valid pins padded past 1 MiB: JSON whitespace; core reads them, so does this)
  r.put("wasm/pins.json", r.pins().padEnd((1 << 20) + 1));
  assert.deepEqual(pinsStateAt(ops, r.commit("big")), { state: "current" });
});

// (#5701: the dev-site records past readRecords' two pages: the newest read back to a baseline the workflow wrote decide,
//  as the whole list would; without one among them, or with only a seed at the cut, it waits)
const BOT = "github-actions[bot]";
const baseRec = (id) => ({ id, creator: BOT, payload: { cloud: OLD, core: OLD, n: 70, migrations_applied: MIG, run_id: "7" }, state: "success" });
const failRec = (id) => ({ id, creator: BOT, payload: { cloud: DEP, core: DEP, run_id: String(1000 + id), reason: "a stop" }, state: "failure" });
test("plan (#5701): 200 records, two full pages, the workflow's baseline newest: decided, not 'weren't all read'", async () => {
  const records = [baseRec(5000), ...Array.from({ length: 199 }, (_, i) => failRec(4999 - i))];
  const d = await plan(world({ records }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.equal(d.deploy.baseline.cloud, OLD);
});
test("plan (#5701): 250 records, the workflow's baseline among the newest 200: decided over it", async () => {
  const records = [...Array.from({ length: 10 }, (_, i) => failRec(6000 - i)), baseRec(5000), ...Array.from({ length: 239 }, (_, i) => failRec(4999 - i))];
  const d = await plan(world({ records }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.equal(d.deploy.baseline.cloud, OLD);
});
test("plan (#5701): no baseline the workflow wrote among the newest 200, or only a seed at the cut: waits", async () => {
  const deep = [...Array.from({ length: 220 }, (_, i) => failRec(6000 - i)), baseRec(5000), SEEDREC];
  assert.match((await plan(world({ records: deep }))).deploy.reason, /weren't all read, and no baseline the workflow wrote/);
  // (a seed qualifies only as the oldest record of all: at the cut of a list that goes on, it can't be told)
  const seedAtCut = [...Array.from({ length: 199 }, (_, i) => failRec(6000 - i)), { ...SEEDREC, id: 3 }, baseRec(2)];
  assert.match((await plan(world({ records: seedAtCut }))).deploy.reason, /weren't all read/);
});
test("plan (#5701): a halt newer than the baseline still halts a list cut short", async () => {
  const halted = { ...failRec(7000), payload: { ...failRec(7000).payload, halt: true, outcome: "rollback failed" } };
  const records = [halted, baseRec(5000), ...Array.from({ length: 220 }, (_, i) => failRec(4999 - i))];
  const d = await plan(world({ records }));
  assert.equal(d.deploy.action, "skip");
  assert.match(d.deploy.reason, /halted since run/);
});
