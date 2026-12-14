// ci: checks.3 order=99
// A master push of the commit the merge queue tested runs no test again (scripts/ci-queue-tested.mjs, scripts/ci-paths.mjs
// CI_QUEUE_TESTED; the CI capacity ruling's second cut, Nov 22 2026).
// 1. The lookup: only a successful merge_group run of ci.yml on this exact commit, in this repository, counts; any
//    doubt (another event or ref, no token, an error, a timeout, a non-200 answer, a run that differs in anything) is
//    a full run.
// 2. ci.yml's own job conditions, evaluated on ci-paths' outputs (as GitHub does: a job whose `if` has no status
//    function is skipped when a job it needs didn't succeed): a queue-tested push runs exactly the jobs a push alone
//    needs, plus web-sync narrowed to the DEV deploy's seven required shards (deploy_gate); an untested push runs what it ran before; and everything an untested push runs, the merge_group run on
//    the same commit runs too (bar wasm-publish, a push's own), with every output at least as wide, so the skipped
//    push repeats nothing the queue didn't already run.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { queueTested, WORKFLOW } from "./ci-queue-tested.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;

// ---- 1. the lookup
const SHA = "a".repeat(40), REPO = "sagemathinc/sagebrush";
const ENV = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master", GITHUB_REPOSITORY: REPO, GITHUB_SHA: SHA, GH_TOKEN: "t" };
const RUN = { id: 7, head_sha: SHA, event: "merge_group", status: "completed", conclusion: "success", path: WORKFLOW, repository: { full_name: REPO }, head_repository: { full_name: REPO } };
const answer = (runs, status = 200) => async (url, init) => {
  answer.seen = [url, init];
  return new Response(JSON.stringify({ total_count: runs.length, workflow_runs: runs }), { status });
};
const tested = async (env, fetch) => (await queueTested({ env, fetch, sleep: async () => {} })).tested;
assert.equal(await tested(ENV, answer([RUN])), true, "a successful merge_group run of ci.yml on this commit");
assert.match(answer.seen[0], new RegExp(`/repos/${REPO}/actions/workflows/ci\\.yml/runs\\?head_sha=${SHA}&event=merge_group&per_page=100$`));
assert.equal(answer.seen[1].headers.authorization, "Bearer t");
n += 3;
for (const [what, run] of [
  ["another commit", { ...RUN, head_sha: "b".repeat(40) }], ["another event", { ...RUN, event: "push" }],
  ["a failure", { ...RUN, conclusion: "failure" }], ["not completed", { ...RUN, status: "in_progress" }],
  ["another workflow", { ...RUN, path: ".github/workflows/app.yml" }], ["another repository", { ...RUN, repository: { full_name: "x/y" } }],
  ["another head repository", { ...RUN, head_repository: { full_name: "x/y" } }],
]) {
  assert.equal(await tested(ENV, answer([run])), false, what);
  n++;
}
for (const [what, env] of [
  ["a pull request", { ...ENV, GITHUB_EVENT_NAME: "pull_request" }], ["a merge_group run", { ...ENV, GITHUB_EVENT_NAME: "merge_group" }],
  ["a track push", { ...ENV, GITHUB_REF: "refs/heads/track/math" }], ["no token", { ...ENV, GH_TOKEN: "" }], ["a bad commit", { ...ENV, GITHUB_SHA: "HEAD" }],
]) {
  let called = false;
  assert.equal(await tested(env, async () => ((called = true), new Response("{}"))), false, what);
  assert.equal(called, false, `${what}: no lookup`);
  n++;
}
assert.equal(await tested(ENV, answer([], 200)), false, "no runs");
// (a matching run still in progress is asked again: it passes, or the lookups run out, or it fails)
{
  const seq = (...states) => { let i = 0; const f = async () => { f.calls = ++i; const s = states[Math.min(i, states.length) - 1]; return new Response(JSON.stringify({ workflow_runs: [{ ...RUN, ...s }] })); }; return f; };
  const slept = [];
  const later = seq({ status: "in_progress", conclusion: null }, { status: "in_progress", conclusion: null }, {});
  assert.equal((await queueTested({ env: ENV, fetch: later, sleep: async (ms) => slept.push(ms) })).tested, true, "completes on the third lookup");
  assert.deepEqual([later.calls, slept], [3, [30000, 30000]]);
  const never = seq({ status: "in_progress", conclusion: null });
  const r = await queueTested({ env: ENV, fetch: never, sleep: async () => {}, tries: 7 });
  assert.deepEqual([r.tested, never.calls], [false, 7], "gives up after 7 lookups");
  const fails = seq({ status: "in_progress", conclusion: null }, { conclusion: "failure" });
  assert.deepEqual([await tested(ENV, fails), fails.calls], [false, 2], "a run that then fails");
  // (an in-progress run of another commit, event or workflow isn't waited for)
  const other = seq({ status: "in_progress", conclusion: null, head_sha: "b".repeat(40) });
  assert.deepEqual([await tested(ENV, other), other.calls], [false, 1]);
  n += 4;
}
assert.equal(await tested(ENV, answer([RUN], 403)), false, "403");
assert.equal(await tested(ENV, async () => { throw new TypeError("fetch failed"); }), false, "a network error");
assert.equal(await tested(ENV, async () => new Response("not json")), false, "not JSON");
assert.equal(await tested(ENV, async () => new Response(JSON.stringify({ workflow_runs: "x" }))), false, "not a list");
n += 5;
// (the command line prints the output line; any doubt is false)
const cli = spawnSync(process.execPath, [join(root, "scripts", "ci-queue-tested.mjs")], { encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: "pull_request" } });
assert.equal(cli.status, 0);
assert.equal(cli.stdout, "queue_tested=false\n");
n++;

// ---- 1b. a promotion from next (the coordinator, Dec 13 2026): (A) its batch/promote-<sha8> pull request into master,
// (B) master's push of its merge commit; S needs next's successful dispatch runs of ci.yml and app.yml and every
// required check of master a successful GitHub Actions check run at S in those runs' suites (G2), and the tested
// commit's tree must be S's.  Each condition broken alone is a full run.
{
  const S = "c".repeat(40), M = "d".repeat(40), BEFORE = "e".repeat(40), BASE = "1".repeat(40), TREE = "f".repeat(40), PARENT = "2".repeat(40);
  const CI_SUITE = 101, APP_SUITE = 202;
  const dispatch = (id, path, suite, extra = {}) => ({ id, head_sha: S, event: "workflow_dispatch", head_branch: "next", status: "completed", conclusion: "success", path,
    check_suite_id: suite, repository: { full_name: REPO }, head_repository: { full_name: REPO }, ...extra });
  const checkRun = (name, suite, extra = {}) => ({ name, head_sha: S, status: "completed", conclusion: "success", app: { id: 15368 }, check_suite: { id: suite }, ...extra });
  const base = () => ({
    commits: {
      [M]: { sha: M, tree: { sha: TREE }, parents: [{ sha: BASE }, { sha: S }] },
      [S]: { sha: S, tree: { sha: TREE }, parents: [{ sha: PARENT }] },
    },
    runs: { "ci.yml": [dispatch(500, WORKFLOW, CI_SUITE)], "app.yml": [dispatch(501, ".github/workflows/app.yml", APP_SUITE)] },
    rules: [{ type: "pull_request", parameters: {} }, { type: "required_status_checks", parameters: { required_status_checks: [{ context: "ci" }, { context: "app-ci", integration_id: 15368 }] } }],
    checks: [checkRun("ci", CI_SUITE), checkRun("app-ci", APP_SUITE)],
    // (compare S...heads/next: next's head is a descendant of S)
    compare: { status: "ahead", base_commit: { sha: S } },
    status: {},
  });
  // (a fake API: the routes the lookup reads, each answering from the world `w`; a route not here is a 404)
  const api = (w) => {
    const f = async (url) => {
      const u = new URL(url), p = u.pathname.replace(`/repos/${REPO}/`, "");
      f.paths.push(p);
      const send = (body, status = w.status[p.split("/")[0]] ?? 200) => new Response(JSON.stringify(body), { status });
      let m;
      if ((m = /^git\/commits\/([0-9a-f]{40})$/.exec(p))) return w.commits[m[1]] ? send(w.commits[m[1]]) : send({}, 404);
      if ((m = /^actions\/workflows\/([a-z]+\.yml)\/runs$/.exec(p))) {
        const runs = (w.runs[m[1]] ?? []).filter((r) => r.event === u.searchParams.get("event"));
        return send({ total_count: w.total?.[m[1]] ?? runs.length, workflow_runs: runs });
      }
      if (p === "rules/branches/master") return send(w.rules);
      // (only the branch's full name: a bare "next" could resolve to a tag of that name)
      if (p === `compare/${S}...heads/next`) return send(w.compare);
      if ((m = /^commits\/([0-9a-f]{40})\/check-runs$/.exec(p))) {
        const runs = w.checks.filter((c) => c.name === u.searchParams.get("check_name"));
        return send({ total_count: w.checkTotal ?? runs.length, check_runs: runs });
      }
      return send({}, 404);
    };
    f.paths = [];
    return f;
  };
  const PR_ENV = { GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/9/merge", GITHUB_REPOSITORY: REPO, GITHUB_SHA: M, GH_TOKEN: "t" };
  const prEvent = () => ({ pull_request: { number: 9, base: { ref: "master", repo: { full_name: REPO } }, head: { ref: `batch/promote-${S.slice(0, 8)}`, sha: S, repo: { full_name: REPO } } } });
  const PUSH_ENV = { ...ENV, GITHUB_SHA: M };
  const pushWorld = () => { const w = base(); w.commits[M].parents = [{ sha: BEFORE }, { sha: S }]; return w; };
  const pushEvent = () => ({ before: BEFORE, after: M });
  const promo = async (env, event, w, promotionOnly = false) => (await queueTested({ env, event, fetch: api(w), sleep: async () => {}, promotionOnly })).tested;
  // (positive: A and B, through queueTested and through --promotion alone)
  for (const only of [false, true]) {
    assert.equal(await promo(PR_ENV, prEvent(), base(), only), true, `A: the promotion pull request (promotionOnly ${only})`);
    assert.equal(await promo(PUSH_ENV, pushEvent(), pushWorld(), only), true, `B: master's push of its merge commit (promotionOnly ${only})`);
    n += 2;
  }
  {
    const f = api(base());
    const r = await queueTested({ env: PR_ENV, event: prEvent(), fetch: f });
    assert.match(r.reason, /promoted cccccccccccc: next's dispatch runs 500 and 501 passed/);
    // (it reads the merge ref and S by sha, the dispatch runs on next at S, master's rules and each required check at S)
    assert.deepEqual(f.paths, [`git/commits/${M}`, `git/commits/${S}`, `compare/${S}...heads/next`, "actions/workflows/ci.yml/runs", "actions/workflows/app.yml/runs", "rules/branches/master", `commits/${S}/check-runs`, `commits/${S}/check-runs`]);
    n += 2;
  }
  // (a merge queue's run alone never answers --promotion: app.yml's merge queue runs build no desktop app)
  {
    const w = pushWorld();
    w.runs["ci.yml"].push({ ...RUN, head_sha: M });
    assert.equal(await promo(PUSH_ENV, pushEvent(), w), true, "a merge_group run: tested as before");
    const v = base(); v.runs["ci.yml"] = [{ ...RUN, head_sha: M }];
    assert.equal(await promo(PUSH_ENV, pushEvent(), v, true), false, "a merge_group run doesn't count for --promotion");
    n += 2;
  }
  // (every condition broken alone: a full run, for A and B)
  const broken = [
    ["ci.yml's dispatch run failed", (w) => { w.runs["ci.yml"][0].conclusion = "failure"; }],
    ["app.yml's dispatch run failed", (w) => { w.runs["app.yml"][0].conclusion = "failure"; }],
    ["no ci.yml dispatch run", (w) => { w.runs["ci.yml"] = []; }],
    ["no app.yml dispatch run", (w) => { w.runs["app.yml"] = []; }],
    ["a dispatch run on another branch", (w) => { w.runs["ci.yml"][0].head_branch = "master"; }],
    ["a dispatch run on a branch named like next", (w) => { w.runs["app.yml"][0].head_branch = "next-x"; }],
    ["a dispatch run of another commit", (w) => { w.runs["ci.yml"][0].head_sha = BASE; }],
    ["a run of another event", (w) => { w.runs["ci.yml"][0].event = "push"; }],
    ["ci.yml's run is app.yml's path", (w) => { w.runs["ci.yml"][0].path = ".github/workflows/app.yml"; }],
    ["a dispatch run from another head repository", (w) => { w.runs["app.yml"][0].head_repository = { full_name: "x/sagebrush" }; }],
    ["a dispatch run still in progress", (w) => { Object.assign(w.runs["ci.yml"][0], { status: "in_progress", conclusion: null }); }],
    ["the newest completed dispatch run failed", (w) => { w.runs["ci.yml"].push(dispatch(600, WORKFLOW, 303, { conclusion: "failure" })); }],
    ["a dispatch run without its check suite", (w) => { delete w.runs["app.yml"][0].check_suite_id; }],
    ["more runs than a page", (w) => { w.total = { "ci.yml": 101 }; }],
    ["a check run from another app", (w) => { w.checks[0].app = { id: 1 }; }],
    ["a check run with no app", (w) => { delete w.checks[1].app; }],
    ["a check run in another check suite", (w) => { w.checks[0].check_suite = { id: 999 }; }],
    ["a required check only in a third suite",(w) => { w.checks[1].check_suite = { id: 999 }; w.checks.push(checkRun("app-ci", 999)); }],
    ["a required check failed", (w) => { w.checks[1].conclusion = "failure"; }],
    ["a required check still running", (w) => { Object.assign(w.checks[0], { status: "in_progress", conclusion: null }); }],
    ["a required check missing", (w) => { w.checks = w.checks.filter((c) => c.name !== "app-ci"); }],
    ["a required check of another commit", (w) => { w.checks[0].head_sha = BASE; }],
    ["one success and one failure of a required check in the suites", (w) => { w.checks.push(checkRun("ci", CI_SUITE, { conclusion: "failure" })); }],
    ["a further required check with no run", (w) => { w.rules[1].parameters.required_status_checks.push({ context: "records" }); }],
    ["master requires no check", (w) => { w.rules = w.rules.filter((r) => r.type !== "required_status_checks"); }],
    ["a required check without a name", (w) => { w.rules[1].parameters.required_status_checks.push({}); }],
    ["master's rules unreadable", (w) => { w.status.rules = 403; }],
    ["the check runs unreadable", (w) => { w.status.commits = 500; }],
    ["more check runs than a page", (w) => { w.checkTotal = 101; }],
    ["the runs unreadable", (w) => { w.status.actions = 502; }],
    ["S not on next: diverged", (w) => { w.compare.status = "diverged"; }],
    ["S not on next: next behind it", (w) => { w.compare.status = "behind"; }],
    ["the compare without a status", (w) => { delete w.compare.status; }],
    ["the compare of another base", (w) => { w.compare.base_commit = { sha: BASE }; }],
    ["the compare unreadable", (w) => { w.status.compare = 404; }],
    ["the compare failing", (w) => { w.status.compare = 500; }],
    // (a dispatch on a tag named next: its run reads head_branch "next" like the branch's, and the API gives no ref to
    // tell them apart, so the compare against refs/heads/next is what refuses an S that only the tag holds)
    ["dispatch runs on a tag named next, S not on the branch", (w) => { w.compare = { status: "diverged", base_commit: { sha: S } }; }],
    ["S's tree isn't the tested commit's", (w) => { w.commits[S].tree = { sha: "3".repeat(40) }; }],
    ["S unreadable", (w) => { delete w.commits[S]; }],
    ["the tested commit unreadable", (w) => { w.status.git = 500; }],
    ["the tested commit answers another sha", (w) => { w.commits[M].sha = BASE; }],
  ];
  for (const [what, edit] of broken) {
    const a = base(); edit(a);
    assert.equal(await promo(PR_ENV, prEvent(), a), false, `A: ${what}`);
    const b = pushWorld(); edit(b);
    assert.equal(await promo(PUSH_ENV, pushEvent(), b), false, `B: ${what}`);
    assert.equal(await promo(PUSH_ENV, pushEvent(), b, true), false, `B --promotion: ${what}`);
    n += 3;
  }
  // (and one success among the suites is enough when no other run of that check in them failed; an older failed
  // dispatch run before a newer success doesn't block)
  {
    const w = base(); w.runs["ci.yml"].unshift(dispatch(400, WORKFLOW, 99, { conclusion: "failure" }));
    w.checks.push(checkRun("ci", 99, { conclusion: "failure" }));
    assert.equal(await promo(PR_ENV, prEvent(), w), true, "a failed older dispatch run, then a green one");
    const v = base(); v.checks.push(checkRun("ci", CI_SUITE, { app: { id: 2 }, conclusion: "failure" }));
    assert.equal(await promo(PR_ENV, prEvent(), v), true, "another app's failed check of the same name is ignored, never counted");
    const i = base(); i.compare.status = "identical";
    assert.equal(await promo(PR_ENV, prEvent(), i), true, "S is next's head");
    n += 3;
  }
  // (A only: the pull request itself)
  const prBroken = [
    ["a fork's head", (e) => { e.pull_request.head.repo = { full_name: "someone/sagebrush" }; }],
    ["a deleted fork's head", (e) => { e.pull_request.head.repo = null; }],
    ["another batch branch", (e) => { e.pull_request.head.ref = "batch/auto-1213-0706"; }],
    ["a promote branch naming another commit", (e) => { e.pull_request.head.ref = "batch/promote-abcdef12"; }],
    ["an upper-case promote branch", (e) => { e.pull_request.head.ref = `batch/promote-${S.slice(0, 8).toUpperCase()}`; }],
    ["a longer promote branch", (e) => { e.pull_request.head.ref = `batch/promote-${S.slice(0, 9)}`; }],
    ["a promote branch with a suffix", (e) => { e.pull_request.head.ref = `batch/promote-${S.slice(0, 8)}-x`; }],
    ["a base other than master", (e) => { e.pull_request.base.ref = "track/math"; }],
    ["a base in another repository", (e) => { e.pull_request.base.repo = { full_name: "x/y" }; }],
    ["a head sha that isn't one", (e) => { e.pull_request.head.sha = "HEAD"; }],
    ["no pull request in the payload", (e) => { delete e.pull_request; }],
  ];
  for (const [what, edit] of prBroken) {
    const e = prEvent(); edit(e);
    const f = api(base());
    assert.equal((await queueTested({ env: PR_ENV, event: e, fetch: f })).tested, false, `A: ${what}`);
    assert.deepEqual(f.paths, [], `A: ${what}: no lookup`);
    n += 2;
  }
  for (const [what, env, event, edit] of [
    ["the merge ref isn't a merge of the head", PR_ENV, prEvent(), (w) => { w.commits[M].parents = [{ sha: BASE }, { sha: BEFORE }]; }],
    ["the merge ref has one parent", PR_ENV, prEvent(), (w) => { w.commits[M].parents = [{ sha: S }]; }],
    ["another merge ref", { ...PR_ENV, GITHUB_REF: "refs/pull/8/merge" }, prEvent(), () => {}],
    ["the head ref, not the merge ref, checked out", { ...PR_ENV, GITHUB_SHA: S }, prEvent(), () => {}],
    ["no event payload", PR_ENV, null, () => {}],
    ["no token", { ...PR_ENV, GH_TOKEN: "" }, prEvent(), () => {}],
    ["a pull_request_target run", { ...PR_ENV, GITHUB_EVENT_NAME: "pull_request_target" }, prEvent(), () => {}],
    ["a network error", PR_ENV, prEvent(), (w) => { w.throw = true; }],
  ]) {
    const w = base(); edit(w);
    const f = w.throw ? async () => { throw new TypeError("fetch failed"); } : api(w);
    assert.equal((await queueTested({ env, event, fetch: f, sleep: async () => {} })).tested, false, `A: ${what}`);
    n++;
  }
  // (B only: the push)
  for (const [what, env, event, edit] of [
    ["the first parent isn't the push's before", PUSH_ENV, pushEvent(), (w) => { w.commits[M].parents = [{ sha: BASE }, { sha: S }]; }],
    ["a commit with one parent", PUSH_ENV, pushEvent(), (w) => { w.commits[M].parents = [{ sha: BEFORE }]; }],
    ["an octopus merge", PUSH_ENV, pushEvent(), (w) => { w.commits[M].parents.push({ sha: BASE }); }],
    ["the payload's after isn't this commit", PUSH_ENV, { ...pushEvent(), after: BASE }, () => {}],
    ["the payload's before isn't a sha", PUSH_ENV, { ...pushEvent(), before: "0" }, () => {}],
    ["a track push", { ...PUSH_ENV, GITHUB_REF: "refs/heads/track/math" }, pushEvent(), () => {}],
    ["a push to next", { ...PUSH_ENV, GITHUB_REF: "refs/heads/next" }, pushEvent(), () => {}],
    ["a dispatch on master", { ...PUSH_ENV, GITHUB_EVENT_NAME: "workflow_dispatch" }, pushEvent(), () => {}],
    ["no event payload", PUSH_ENV, null, () => {}],
  ]) {
    const w = pushWorld(); edit(w);
    assert.equal(await promo(env, event, w), false, `B: ${what}`);
    assert.equal(await promo(env, event, w, true), false, `B --promotion: ${what}`);
    n += 2;
  }
  // (the command line reads the payload from GITHUB_EVENT_PATH; with --promotion, a master push the merge queue
  // tested isn't a promotion, and an unreadable payload is no promotion)
  const evDir = mkdtempSync(join(tmpdir(), "ci-queue-tested-event-"));
  writeFileSync(join(evDir, "event.json"), "not json");
  const cli2 = spawnSync(process.execPath, [join(root, "scripts", "ci-queue-tested.mjs"), "--promotion"], { encoding: "utf8",
    env: { PATH: process.env.PATH, ...PR_ENV, GITHUB_API_URL: "http://127.0.0.1:9", GITHUB_EVENT_PATH: join(evDir, "event.json") } });
  assert.deepEqual([cli2.status, cli2.stdout], [0, "queue_tested=false\n"]);
  assert.match(cli2.stderr, /no event payload/);
  rmSync(evDir, { recursive: true, force: true });
  n += 2;
}

// ---- 2. ci.yml's job conditions on ci-paths' outputs
const yml = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
const jobs = new Map();
for (const block of yml.split("\njobs:\n")[1].split(/\n(?=  [a-z][a-z0-9-]*:\n)/)) {
  const name = /^  ([a-z][a-z0-9-]*):\n/.exec(block)?.[1];
  if (!name) continue;
  const cond = /\n    if: (.*)/.exec("\n" + block)?.[1] ?? "";
  let needs = [];
  const inline = /\n    needs: (.*)/.exec("\n" + block)?.[1];
  if (inline !== undefined && inline.trim() !== "") needs = inline.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  else if (/\n    needs:\n/.test("\n" + block)) needs = [...block.split(/\n    needs:\n/)[1].matchAll(/^      - ([a-z][a-z0-9-]*)$/gm)].map((m) => m[1]);
  const matrix = /\n        (?:shard|backend|name|include|groups): \$\{\{ fromJSON\(needs\.changes\.outputs\.([a-z_]+)\) \}\}/.exec(block)?.[1]
    ?? /\n      matrix: \$\{\{ fromJSON\(needs\.changes\.outputs\.([a-z_]+)\) \}\}/.exec(block)?.[1] ?? /fromJSON\(needs\.changes\.outputs\.([a-z_]+)\)/.exec(block.split("\n    steps:")[0].split("\n    strategy:")[1] ?? "")?.[1];
  jobs.set(name, { cond, needs, matrix });
}
assert.ok(jobs.size > 30 && jobs.has("changes") && jobs.has("ci") && jobs.has("wasm-publish"), `ci.yml's jobs read: ${jobs.size}`);
// (the changes job's outputs, as ci.yml wires them to its steps: a job reads needs.changes.outputs.k, which is the
// paths step's output the wiring names, not ci-paths' output k itself; #10121. Read from the parsed YAML, so a comment
// or quoting that leaves the workflow the same leaves the wiring the same)
const wiring = (text) => new Map(Object.entries(JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.stdin.text()).jobs.changes.outputs))"], { input: text, encoding: "utf8" })))
  .map(([k, v]) => [k, /^\$\{\{\s*steps\.paths\.outputs\.([a-z_]+)\s*\}\}$/.exec(String(v).trim())?.[1] ?? v]));
const WIRING = wiring(yml);
assert.ok(WIRING.size > 20, `changes' outputs read: ${WIRING.size}`);
assert.equal(WIRING.get("engine_cpython"), "engine_cpython");
// (a trailing comment, single or double quotes around a binding: the same YAML, the same wiring)
for (const v of ["${{ steps.paths.outputs.engine_cpython }} # Select CPython tests", "'${{ steps.paths.outputs.engine_cpython }}'", '"${{ steps.paths.outputs.engine_cpython }}"']) {
  assert.deepEqual(wiring(yml.replace(/\n      engine_cpython: .*\n/, () => `\n      engine_cpython: ${v}\n`)), WIRING, v);
}
n += 5;
function evaluate(cond, ctx) {
  let e = cond.trim().replace(/^\$\{\{\s*/, "").replace(/\s*\}\}$/, "");
  if (e === "") return true;
  const strings = [];
  e = e.replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'")) - 1}__`);
  e = e.replace(/needs\.changes\.outputs\.([a-z_]+)/g, (_, k) => `o(${JSON.stringify(k)})`)
    // (the newest-* guards (#5763): this run's commit is master's head, as with one push at a time)
    .replace(/needs\.newest-[a-z]+\.outputs\.newest/g, "'true'")
    .replace(/needs\.([a-z][a-z0-9-]*)\.result/g, (_, j) => `r(${JSON.stringify(j)})`)
    .replace(/github\.(event_name|ref|repository)/g, (_, k) => `g(${JSON.stringify(k)})`)
    .replace(/vars\.CI_RUNNER/g, '""')
    // (the pins App unset, as until it is configured: master's pin commit doesn't run, design/wasm-artifacts.md section 13)
    .replace(/vars\.SB_PINS_APP_CLIENT_ID/g, '""')
    .replace(/\balways\(\)/g, "true").replace(/\bcancelled\(\)/g, "false")
    .replace(/\bfromJSON\(/g, "JSON.parse(").replace(/\bcontains\(/g, "has(");
  e = e.replace(/__S(\d+)__/g, (_, i) => JSON.stringify(strings[Number(i)]));
  if (/[a-zA-Z_$][\w$]*\.(?!parse\b)/.test(e.replace(/JSON\.parse/g, ""))) throw new Error(`an expression this evaluator doesn't model: ${cond}`);
  const has = (a, v) => (Array.isArray(a) ? a.includes(v) : String(a).includes(v));
  return Boolean(Function("o", "r", "g", "has", `return (${e});`)(ctx.o, ctx.r, ctx.g, has));
}
const STATUS = /\b(always|cancelled|success|failure)\(\)/;
function runSet(outputs, github) {
  const result = new Map([["changes", "success"]]);
  const order = [...jobs.keys()];
  for (let pass = 0; pass < order.length && result.size < order.length; pass++) {
    for (const name of order) {
      if (result.has(name)) continue;
      const job = jobs.get(name);
      if (!job.needs.every((j) => result.has(j))) continue;
      const o = (k) => { const src = WIRING.get(k); assert.ok(src in outputs, `${name}: changes has no output ${k} wired to a paths output (${src})`); return String(outputs[src]); };
      const ctx = { o, r: (j) => result.get(j), g: (k) => github[k] };
      let runs = evaluate(job.cond, ctx) && (STATUS.test(job.cond) || job.needs.every((j) => result.get(j) === "success"));
      if (runs && job.matrix) runs = JSON.parse(o(job.matrix)).length > 0;
      result.set(name, runs ? "success" : "skipped");
    }
  }
  assert.equal(result.size, order.length, "every job resolved");
  return new Set([...result].filter(([, v]) => v === "success").map(([k]) => k));
}
const dir = mkdtempSync(join(tmpdir(), "ci-queue-tested-"));
function paths(event, files, env = {}) {
  const list = join(dir, "files.txt");
  writeFileSync(list, files.join("\n") + "\n");
  const r = spawnSync(process.execPath, [join(root, "scripts", "ci-paths.mjs")], {
    cwd: root, encoding: "utf8",
    env: { PATH: process.env.PATH, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: event, GITHUB_REF: event === "merge_group" ? "refs/heads/gh-readonly-queue/master/pr-1-x" : "refs/heads/master", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
}
const github = (event_name) => ({ event_name, ref: event_name === "merge_group" ? "refs/heads/gh-readonly-queue/master/pr-1-x" : "refs/heads/master", repository: REPO });
const PUSH_ONLY = new Set(["wasm-publish", "newest-publish"]);
// (web-sync: the deploy gate's seven shards only, the ones the DEV deploy requires of master's own run)
const LIGHT = ["changes", "ci", "newest-publish", "size-gate", "wasm-modules", "wasm-publish", "web-sync"];
const DEPLOY_GATE_SHARDS = ["hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-portable", "lti", "lti-b"];
// (sample pushes: the runtime, web, the engine, a mode suite, prose, the CPython package's Python, a mix)
for (const files of [["src/compile.ts"], ["web/notebook/x.ts"], ["engine/poly/src/lib.rs"], ["magma-tests/x.m"], ["design/x.md"],
  ["engine/py/python/sagebrush/cli.py"], ["src/a.ts", "web/board/b.ts", "engine/mp/src/c.rs", "examples/board/hello/main.board.json"]]) {
  const tested = paths("push", files, { CI_QUEUE_TESTED: "true" }), untested = paths("push", files, { CI_QUEUE_TESTED: "false" });
  const before = paths("push", files), queue = paths("merge_group", files);
  assert.equal(tested.queue_tested, "true", files.join());
  assert.equal(untested.queue_tested, "false", files.join());
  assert.deepEqual([...runSet(tested, github("push"))].sort(), LIGHT, `${files.join()}: a queue-tested push runs only what a push alone needs`);
  assert.deepEqual([tested.deploy_gate, JSON.parse(tested.web_sync_shards)], ["true", DEPLOY_GATE_SHARDS], `${files.join()}: and web-sync only for the deploy gate's shards`);
  const full = runSet(untested, github("push"));
  assert.deepEqual([...full].sort(), [...runSet(before, github("push"))].sort(), `${files.join()}: an untested push runs what it ran before`);
  assert.ok(full.size > 30, `${files.join()}: an untested push runs the full set (${full.size})`);
  const mg = runSet(queue, github("merge_group"));
  for (const job of full) if (!PUSH_ONLY.has(job)) assert.ok(mg.has(job), `${files.join()}: ${job} runs on a push, so the merge_group run must run it too`);
  // (and each of the untested push's outputs is no wider than the merge_group run's: a selection it makes, the queue made)
  for (const [k, v] of Object.entries(untested)) {
    if (k === "files" || k === "queue_tested") continue;
    if (v === "true") assert.equal(queue[k], "true", `${files.join()}: ${k}`);
    else if (v.startsWith("[")) {
      const a = JSON.parse(v).map((x) => JSON.stringify(x)), b = new Set(JSON.parse(queue[k]).map((x) => JSON.stringify(x)));
      for (const x of a) assert.ok(b.has(x), `${files.join()}: ${k} ${x} on a push, not in the merge_group run`);
    }
  }
  n += 7;
}
// ---- PR CI light (CI_PR_LIGHT, the checked-in switch .github/pr-ci-light): a pull request runs checks, the size gate
// with its size-base, the modules' build when it needs one, and its affected examples, web-browser, web-runner,
// web-export, web-lookalike and engine-cpython jobs; queue groups, pushes and a full-ci label are untouched
{
  const pr = (files, env = {}) => paths("pull_request", files, { GITHUB_REF: "refs/pull/1/merge", ...env });
  const PR = { event_name: "pull_request", ref: "refs/pull/1/merge", repository: REPO };
  // (records: source scans only, the generated records gate; every pull request has it, Dec 1 2026)
  const LIGHT = ["changes", "checks", "ci", "records", "size-base", "size-gate"];
  // (each sample's affected jobs, pinned on their own (#5730): the light set below is derived from the run without light,
  // so a job a pull request never runs at all, light or not, would otherwise pass unnoticed)
  const AFFECTED = ["examples", "examples-census", "web-browser", "engine-cpython"];
  for (const [files, pinned] of [[["src/compile.ts"], ["examples", "examples-census", "web-browser"]], [["web/notebook/x.ts"], ["web-browser"]],
    [["src/a.ts", "web/board/b.ts", "magma-tests/x.m"], ["examples", "examples-census", "web-browser"]], [["engine/poly/src/lib.rs"], ["examples", "examples-census", "engine-cpython"]],
    [["engine/mp/src/c.rs", "src/x.ts"], AFFECTED],
    // (#6039: a web-runner suite alone, and the lookalike report's, whose jobs alone run them)
    [["web/notebook/gradescope/test-gradescope-print.mjs"], ["web-browser"]], [["web/workspace/test-workspace-lookalike.mjs"], ["web-browser"]]]) {
    const off = pr(files), on = pr(files, { CI_PR_LIGHT: "true" });
    for (const [mode, o] of [["off", off], ["light", on]]) {
      const run = runSet(o, PR);
      assert.deepEqual(AFFECTED.filter((j) => run.has(j)), pinned, `${files.join()}: ${mode}, a pull request runs its affected examples, web-browser and engine-cpython jobs`);
    }
    assert.equal(on.pr_light, "true", files.join());
    // (checks and size-base where checks would have run anyway; a Rust-only change never ran them and still doesn't: its
    // engine suites are left to the merge_group run, like every other suite)
    const checks = [off.node, off.web, off.size_inputs].includes("true");
    // (and node-tests, with the former engine-node: every pull request, light or not; William, Dec 2 2026; and the
    // census job, in seconds with no build, the same way: @sagebrush, Dec 3 2026)
    // (and, since batch merging, Dec 7 2026, with no merge_group run behind it: the examples and web-browser jobs the
    // pull request selects without light, and engine-cpython on its own paths; never engine-clippy; and web-runner,
    // web-export and web-lookalike the same way, the only jobs of their suites, #6039)
    const offRun = runSet(off, PR);
    const affected = [...["examples", "examples-census", "web-browser", "web-runner", "web-export", "web-lookalike"].filter((j) => offRun.has(j)), ...(on.engine_cpython === "true" ? ["engine-cpython"] : [])];
    const want = [...(checks ? LIGHT : ["changes", "ci", "records", "size-gate"]), ...(off.wasm_build === "true" ? ["wasm-modules"] : []),
      "node-tests", "census", ...affected].sort();
    assert.deepEqual([...runSet(on, PR)].sort(), want, `${files.join()}: light runs checks, the size gate, the modules' build, the node suites and the affected examples, web-browser, web-runner, web-export, web-lookalike and engine-cpython jobs`);
    assert.ok(!runSet(on, PR).has("engine-clippy"), `${files.join()}: light never runs engine-clippy`);
    assert.ok(runSet(off, PR).size > want.length, `${files.join()}: off, the full PR set`);
    // (the switch off, unset or anything but "true": exactly the outputs of no switch)
    for (const v of ["false", "1", "TRUE", ""]) assert.deepEqual(pr(files, { CI_PR_LIGHT: v }), { ...off }, `${files.join()}: CI_PR_LIGHT=${JSON.stringify(v)}`);
    // (full-ci asks for everything: light doesn't apply)
    const label = pr(files, { CI_PR_LIGHT: "true", CI_PR_LABELS: "full-ci" });
    assert.equal(label.pr_light, "false");
    assert.deepEqual(label, pr(files, { CI_PR_LABELS: "full-ci" }));
    n += 7;
  }
  // (a change to the CPython package's own Python only: engine-cpython runs, light or not, whether wasm-modules builds
  // (the pins pending) or is skipped (the pins current, no module to rebuild); #10121)
  for (const [pins, wasm] of [["current", false], ["pending", true]]) {
    for (const light of ["", "true"]) {
      const o = pr(["engine/py/test_remote_fd.py"], { CI_PATHS_PINS: pins, CI_PR_LIGHT: light }), run = runSet(o, PR);
      const what = `engine/py/test_remote_fd.py, pins ${pins}, ${light ? "light" : "off"}`;
      assert.deepEqual([o.wasm_build === "true", run.has("wasm-modules")], [wasm, wasm], `${what}: wasm-modules ${wasm ? "builds" : "skipped"}`);
      assert.deepEqual(AFFECTED.filter((j) => run.has(j)), ["engine-cpython"], `${what}: engine-cpython runs`);
      n += 2;
    }
  }
  // (a change to the LaTeX group's inputs keeps web-artifacts, whose suite checks the group's caps, even when light:
  // #1702, Nov 24 2026; and only that job beyond the light set)
  for (const files of [["web/latex/split.ts"], ["scripts/latex-group.mjs"], ["web/latex/core/x.ts", "src/compile.ts"], ["pnpm-lock.yaml"]]) {
    const on = pr(files, { CI_PR_LIGHT: "true" }), off = pr(files);
    assert.equal(on.latex_budget, "true", files.join());
    assert.ok(runSet(on, PR).has("web-artifacts"), `${files.join()}: light keeps web-artifacts`);
    assert.ok(runSet(off, PR).has("web-artifacts"), `${files.join()}: not light, the full tier runs it as before`);
    const base = pr(files.filter((f) => f === "src/compile.ts").length ? ["src/compile.ts"] : ["design/x.md"], { CI_PR_LIGHT: "true" });
    // (beyond it, only the affected examples, web-browser, web-runner, web-export, web-lookalike and engine-cpython jobs
    // light keeps since batch merging, the ones the change selects without light)
    const kept = (j) => ["examples", "examples-census", "web-browser", "web-runner", "web-export", "web-lookalike", "engine-cpython"].includes(j) && runSet(off, PR).has(j);
    assert.deepEqual([...runSet(on, PR)].filter((j) => !runSet(base, PR).has(j) && j !== "web-artifacts" && j !== "wasm-modules" && !["checks", "size-base", "size-gate"].includes(j) && !kept(j)), [], `${files.join()}: nothing else beyond the light set`);
    n += 4;
  }
  // (and a change outside them doesn't: the light set as before)
  for (const files of [["web/board/x.ts"], ["web/latex/test-latex-units.mjs"], ["src/compile.ts"]]) {
    const on = pr(files, { CI_PR_LIGHT: "true" });
    assert.equal(on.latex_budget, "false", files.join());
    assert.ok(!runSet(on, PR).has("web-artifacts"), `${files.join()}: light, no web-artifacts`);
    n += 2;
  }
  // (latex_budget is a pull request's only: a queue group and a push follow the full tier, as before)
  for (const event of ["merge_group", "push"]) assert.equal(paths(event, ["web/latex/split.ts"]).latex_budget, "false", event);
  n += 2;
  // (a docs-only pull request: light changes nothing it runs)
  assert.deepEqual([...runSet(pr(["design/x.md"], { CI_PR_LIGHT: "true" }), PR)].sort(), [...runSet(pr(["design/x.md"]), PR)].sort());
  // (never a queue group, a push or a track push: the full set, whatever the switch says)
  for (const [event, gh] of [["merge_group", github("merge_group")], ["push", github("push")]]) {
    const o = paths(event, ["src/compile.ts"], { CI_PR_LIGHT: "true" });
    assert.equal(o.pr_light, "false", event);
    assert.deepEqual([...runSet(o, gh)].sort(), [...runSet(paths(event, ["src/compile.ts"]), gh)].sort(), event);
  }
  assert.equal(paths("push", ["src/x.ts"], { CI_PR_LIGHT: "true", GITHUB_REF: "refs/heads/track/math" }).full, "true");
  // (ci.yml passes the checked-in switch's first line to ci-paths, and no repository variable: a fork's pull request
  // gets no `vars`, so the switch must be a file in its checkout)
  assert.equal((yml.match(/PR_CI_LIGHT/g) ?? []).length, 0, "no repository variable");
  assert.equal((yml.match(/pr-ci-light/g) ?? []).length, 2, "the comment and the paths step's run line");
  n += 6;
  // (the paths step's own run line, in bash with ci-paths stubbed: what CI_PR_LIGHT it hands over for each file)
  const line = /\n        run: (CI_PR_LIGHT=.*node scripts\/ci-paths\.mjs >> "\$GITHUB_OUTPUT")\n/.exec(yml)?.[1];
  assert.ok(line, "the paths step's run line");
  for (const [content, want] of [["true\n", "true"], ["true", "true"], [" true \r\n", "true"], ["true\nfalse\n", "true"],
    ["false\n", "false"], ["TRUE\n", "TRUE"], ["", ""], [null, ""], ["# true\n", "#true"]]) {
    const d = mkdtempSync(join(tmpdir(), "pr-ci-light-"));
    spawnSync("mkdir", ["-p", join(d, ".github"), join(d, "bin")]);
    if (content !== null) writeFileSync(join(d, ".github", "pr-ci-light"), content);
    writeFileSync(join(d, "bin", "node"), '#!/bin/sh\nprintf "%s" "$CI_PR_LIGHT" > "$OUT_SEEN"\n', { mode: 0o755 });
    const r = spawnSync("bash", ["-e", "-c", line], { cwd: d, encoding: "utf8",
      env: { PATH: `${join(d, "bin")}:/usr/bin:/bin`, GITHUB_OUTPUT: join(d, "out"), OUT_SEEN: join(d, "seen") } });
    assert.equal(r.status, 0, `${JSON.stringify(content)}: ${r.stderr}`);
    assert.equal(readFileSync(join(d, "seen"), "utf8"), want, `switch file ${JSON.stringify(content)}`);
    rmSync(d, { recursive: true, force: true });
    n += 2;
  }
  // (the repository's switch, as committed, says true or false: a typo would read as off without a word)
  assert.match(readFileSync(join(root, ".github", "pr-ci-light"), "utf8").split("\n")[0].replace(/[ \t\r]/g, ""), /^(?:true|false)$/);
  n += 1;
}
// (a track push, or a dispatch on master, ignores CI_QUEUE_TESTED: the full set)
const track = paths("push", ["src/x.ts"], { CI_QUEUE_TESTED: "true", GITHUB_REF: "refs/heads/track/math" });
assert.equal(track.queue_tested, "false");
assert.equal(track.full, "true");
const dispatch = paths("workflow_dispatch", [], { CI_QUEUE_TESTED: "true" });
assert.equal(dispatch.queue_tested, "false");
assert.equal(paths("pull_request", ["src/x.ts"], { CI_QUEUE_TESTED: "true", GITHUB_BASE_REF: "master" }).queue_tested, "false");
n += 3;
// (ci.yml wires it: changes may read the runs (actions: read), the lookup's output reaches ci-paths)
const changes = yml.split("\n  changes:\n")[1].split(/\n  [a-z][a-z0-9-]*:\n/)[0];
assert.match(changes, /\n    permissions:\n      contents: read\n      actions: read\n/);
assert.match(changes, /- id: queue\n[\s\S]*?run: node scripts\/ci-queue-tested\.mjs >> "\$GITHUB_OUTPUT"/);
assert.match(changes, /CI_QUEUE_TESTED: \$\{\{ steps\.queue\.outputs\.queue_tested \}\}/);
n += 3;
// (size-gate's gate step, run as written with node stubbed: a queue-tested push passes without measuring, as its
// merge_group run measured and passed this commit; 74aee607's push failed closed in the docs-only branch before this)
{
  const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github", "workflows", "ci.yml")], { encoding: "utf8" }));
  const step = ci.jobs["size-gate"].steps.find((x) => x.name === "the gate");
  assert.ok(step && step.env.QUEUE_TESTED === "${{ needs.changes.outputs.queue_tested }}", "the gate reads changes' queue_tested");
  const stub = join(dir, "stub");
  mkdirSync(stub, { recursive: true });
  writeFileSync(join(stub, "node"), '#!/bin/sh\necho "$*" >> "$NODE_CALLS"\nexit "${NODE_EXIT:-0}"\n', { mode: 0o755 });
  const gate = (env) => {
    const calls = join(dir, "calls"), summary = join(dir, "summary");
    writeFileSync(calls, ""); writeFileSync(summary, "");
    const r = spawnSync("bash", ["-e", "-c", step.run], { encoding: "utf8", env: { PATH: `${stub}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: summary, NODE_CALLS: calls,
      CHANGES: "success", CHECKS: "skipped", BASE: "skipped", SIZE_GATE_NODE: "false", SIZE_GATE_WEB: "false", SIZE_INPUTS: "false", TRACK_PULL: "false", ...env } });
    return { status: r.status, calls: readFileSync(calls, "utf8"), summary: readFileSync(summary, "utf8") };
  };
  const tested = gate({ QUEUE_TESTED: "true", NODE_EXIT: "1" });
  assert.equal(tested.status, 0, "a queue-tested push passes the gate");
  assert.equal(tested.calls, "", "and measures nothing");
  assert.match(tested.summary, /passed it in its merge_group run/);
  for (const q of ["false", "", "TRUE"]) {
    const docs = gate({ QUEUE_TESTED: q });
    assert.match(docs.calls, /size-measure\.mjs --gate --docs-only/, `QUEUE_TESTED=${JSON.stringify(q)}: the docs-only gate still runs`);
    assert.equal(gate({ QUEUE_TESTED: q, NODE_EXIT: "1" }).status, 1, `QUEUE_TESTED=${JSON.stringify(q)}: and its failure still fails`);
  }
  // (changes didn't succeed: never excused, whatever queue_tested says)
  assert.equal(gate({ QUEUE_TESTED: "true", CHANGES: "failure" }).status, 1);
  assert.equal(gate({ QUEUE_TESTED: "true", CHANGES: "skipped", CHECKS: "success", BASE: "failure" }).status, 1);
  n += 9;
}
// ---- 3. a promotion's pull request (A) in ci.yml: with the lookup's queue_tested, ci-paths turns every test selection
// off, the pull request's always-on ones too, so it runs only the gates' summaries; without it, or on any other head or
// base, the train's full selection as before.  (B, the master push, is the queue-tested push above.)
{
  const PROMOTE = { GITHUB_REF: "refs/pull/9/merge", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "batch/promote-cccccccc" };
  const PR = { event_name: "pull_request", ref: "refs/pull/9/merge", repository: REPO };
  for (const files of [["src/compile.ts"], ["web/notebook/x.ts"], ["engine/poly/src/lib.rs"], ["web/latex/split.ts"], ["src/a.ts", "web/board/b.ts", "engine/mp/src/c.rs", "magma-tests/x.m"]]) {
    const on = paths("pull_request", files, { ...PROMOTE, CI_QUEUE_TESTED: "true" });
    assert.equal(on.queue_tested, "true", files.join());
    assert.deepEqual([...runSet(on, PR)].sort(), ["changes", "ci", "size-gate"], `${files.join()}: a promotion's pull request runs only the summaries`);
    for (const [what, env] of [["no lookup", { ...PROMOTE, CI_QUEUE_TESTED: "false" }], ["a train", { ...PROMOTE, GITHUB_HEAD_REF: "batch/auto-1213-0706", CI_QUEUE_TESTED: "true" }],
      ["a promote head into a track", { ...PROMOTE, GITHUB_BASE_REF: "track/math", CI_QUEUE_TESTED: "true" }],
      ["a promote head with a suffix", { ...PROMOTE, GITHUB_HEAD_REF: "batch/promote-cccccccc-x", CI_QUEUE_TESTED: "true" }]]) {
      const o = paths("pull_request", files, env);
      assert.equal(o.queue_tested, "false", `${files.join()}: ${what}`);
      assert.deepEqual(o, { ...paths("pull_request", files, { ...env, CI_QUEUE_TESTED: "" }) }, `${files.join()}: ${what}: the selection as before`);
      assert.ok(runSet(o, PR).size > 5, `${files.join()}: ${what}: the full selection`);
    }
    n += 14;
  }
}
// ---- 4. app.yml: wasm-changes runs the promotion lookup (and on a master push too, for it); the modules' build and
// the page (then the app, after the page) skip on a promotion; app-ci passes those three skipped only then
{
  const app = readFileSync(join(root, ".github", "workflows", "app.yml"), "utf8");
  const block = (name) => "\n" + app.split(`\n  ${name}:\n`)[1].split(/\n  [a-z][a-z0-9-]*:\n/)[0];
  assert.match(block("wasm-changes"), /\n    if: .*\|\| \(github\.event_name == 'push' && github\.ref == 'refs\/heads\/master'\)\)\n/);
  assert.match(block("wasm-changes"), /\n      - id: promoted\n[\s\S]*?\n        run: node scripts\/ci-queue-tested\.mjs --promotion >> "\$GITHUB_OUTPUT"\n/);
  assert.match(block("wasm-changes"), /\n      promoted: \$\{\{ steps\.promoted\.outputs\.queue_tested \}\}\n/);
  assert.match(block("wasm-changes"), /\n    permissions:\n      contents: read\n      actions: read\n      checks: read\n/);
  assert.match(block("wasm-modules"), /\n    if: .* && needs\.wasm-changes\.outputs\.promoted != 'true'\n/);
  assert.match(block("page"), /\n    if: .* && needs\.wasm-changes\.outputs\.promoted != 'true' && /);
  assert.match(block("app"), /needs\.page\.result == 'success'/);
  assert.match(block("app-ci"), /\n          PROMOTED: \$\{\{ needs\.wasm-changes\.outputs\.promoted \}\}\n/);
  n += 8;
  const script = /\n        run: \|\n((?:          .*\n|\n)+)/.exec(block("app-ci"))[1].replace(/^          /gm, "");
  const appCi = ([PROMOTED, EVENT, APP_BUILD, WASM_CHANGES, PAGE, APP, WASM]) =>
    spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, PROMOTED, EVENT, APP_BUILD, WASM_CHANGES, PAGE, APP, WASM } }).status === 0;
  for (const [c, want, what] of [
    [["true", "pull_request", "true", "success", "skipped", "skipped", "skipped"], true, "A: all three skipped"],
    [["true", "push", "true", "success", "skipped", "skipped", "skipped"], true, "B: all three skipped"],
    [["true", "pull_request", "true", "success", "success", "success", "skipped"], false, "A, yet the page ran: its if was lost"],
    [["true", "pull_request", "true", "success", "skipped", "skipped", "success"], false, "A, yet the modules were built"],
    [["true", "pull_request", "true", "failure", "skipped", "skipped", "skipped"], false, "wasm-changes failed"],
    [["true", "merge_group", "true", "success", "skipped", "skipped", "skipped"], false, "a merge group is never a promotion"],
    [["true", "schedule", "", "skipped", "skipped", "skipped", "skipped"], false, "nor the schedule"],
    [["false", "pull_request", "true", "success", "skipped", "skipped", "skipped"], false, "not a promotion"],
    [["", "push", "true", "success", "skipped", "skipped", "skipped"], false, "a lookup with no answer"],
    [["TRUE", "push", "true", "success", "skipped", "skipped", "skipped"], false, "exactly true"],
    [["false", "push", "true", "success", "success", "success", "skipped"], true, "an ordinary master push, now with wasm-changes"],
    [["false", "pull_request", "true", "success", "success", "success", "skipped"], true, "an ordinary pull request, green"],
  ]) assert.equal(appCi(c), want, what), n++;
}
rmSync(dir, { recursive: true, force: true });
console.log(`ci queue-tested: ${n} checks pass`);
