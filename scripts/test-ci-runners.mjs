// ci: checks.3 order=146
// Which runner each job takes (William, Nov 22 2026: self-hosted runners labelled sagebrush-ci, the repository variable
// SB_CI_RUNNER their switch; the coordinator's ruling on the correctness review's review of the runner plan).  Every workflow is read as
// GitHub reads it, and every job's runs-on evaluated for every event:
// - with SB_CI_RUNNER set, exactly the jobs scripts/ci-runner-jobs.json names take it, and only for a merge-queue group
//   or a push to master (not a track: track branches have no ruleset, SEC Nov 28 2026); the schedule and a dispatch stay
//   on GitHub's runners; wasm-modules stays there on master's push (wasm-publish publishes its modules);
// - with SB_CI_RUNNER_PR set (a second label, its own pool and budget: William, Dec 1 2026; the coordinator's
//   approval, Dec 3 2026), the same jobs of a pull request whose head is this repository's take it; a fork's, a deleted fork's,
//   and pull_request_target never do;
// - a train's pull request (this repository's, its head branch batch/*) always takes the PR pool's literal label,
//   sagebrush-spot-pr, whatever SB_CI_RUNNER_PR holds (the coordinator, Dec 12 2026), so that variable can send ordinary
//   pull requests to GitHub's runners; a fork's batch/* branch, pull_request_target and a push never do;
// - a pull request (or pull_request_target) whose head is another repository's, a fork's or a deleted fork's, always
//   takes GitHub's literal label, never a variable's, CI_RUNNER included (the coordinator, Dec 12 2026, issue 13154);
// - checks and web-browser take the PR pool for a train's pull request under SB_CI_Q7_SPOT == 'on' (William, Dec 14
//   2026), and for any pull request of this repository's own under SB_CI_Q7_PR_SPOT == 'on' while SB_CI_RUNNER_PR is
//   sagebrush-spot-pr (William, Dec 15 2026); with neither on, their routing is as before.  The hook admits them for any
//   own pull request, whatever the switches say (pr_head_prefix is empty), and for no other;
// - no named job holds a secret, an environment, an OIDC token or a write permission; the jobs not named (wasm-publish,
//   wasm-pins, macOS, Windows) don't move; no other workflow names the variable;
// - with SB_CI_RUNNER unset, every job runs where it ran before (vars.CI_RUNNER, else GitHub's).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARDS } from "./node-test-shards.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = join(root, ".github", "workflows");
const parse = (file) => JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", file], { encoding: "utf8" }));
const spec = JSON.parse(readFileSync(join(root, "scripts", "ci-runner-jobs.json"), "utf8"));
let n = 0;

// ---- the list itself
assert.equal(spec.repository, "sagemathinc/sagebrush");
assert.equal(spec.workflow, ".github/workflows/ci.yml");
assert.deepEqual(spec.events, ["merge_group", "push refs/heads/master", "pull_request"]);
assert.deepEqual(spec.not_for, { "wasm-modules": ["push refs/heads/master"] });
assert.deepEqual(spec.github_shards, { "web-sync": ["hosted-portable"] });
// (pr_head_prefix: the hook admits a job listed there for a pull_request only from a head branch with one of its prefixes)
const Q7_SPOT = ["checks", "web-browser"];
// (Dec 15 2026: no job carries a head prefix any more, so the hook admits checks and web-browser for any pull request of
//  this repository's own; ci.yml sends an ordinary one there only under SB_CI_Q7_PR_SPOT == 'on' with SB_CI_RUNNER_PR =
//  sagebrush-spot-pr)
assert.deepEqual(spec.pr_head_prefix, {});
for (const [job, prefixes] of Object.entries(spec.pr_head_prefix)) {
  assert.ok(spec.jobs.includes(job), `pr_head_prefix ${job}: a listed job`);
  assert.ok(Array.isArray(prefixes) && prefixes.length > 0 && prefixes.every((x) => typeof x === "string" && x.length > 1 && x.endsWith("/")), `pr_head_prefix ${job}: non-empty, each a branch prefix ending in /`);
}
// (the runners' hook admits pull_request only for this repository's own pull requests, from the payload; ci.yml routes
// them only under SB_CI_RUNNER_PR)
assert.deepEqual(Object.keys(spec.workflows ?? {}), [".github/workflows/app.yml"], "policy v2: app.yml is the one further workflow");
assert.match(spec._pull_request, /^pull_request: this repository's own pull requests only \(head and base repository this one, head not a fork; the hook checks the payload\), under SB_CI_RUNNER_PR/);
assert.deepEqual(spec.jobs, [...new Set(spec.jobs)].sort(), "the jobs, sorted, once each");
n += 5;

const T = "github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_RUNNER != '' && (github.event_name == 'merge_group' || (github.event_name == 'push' && github.ref == 'refs/heads/master'))";
const TW = "github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_RUNNER != '' && github.event_name == 'merge_group'";
// (wasm-modules: GitHub's runner on this repository's master push before either variable is read, design/wasm-artifacts.md
// section 13: that push's modules are the ones published and pinned)
const MW = "github.repository == 'sagemathinc/sagebrush' && github.event_name == 'push' && github.ref == 'refs/heads/master' && 'ubuntu-24.04'";
// (this repository's own pull request, under the second label; a fork's head repository isn't this one)
const P = "github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_RUNNER_PR != '' && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && vars.SB_CI_RUNNER_PR";
// (a train's pull request, this repository's from a batch/* branch: the PR pool's own label, whatever SB_CI_RUNNER_PR
//  holds, the coordinator, Dec 12 2026)
const TR = "github.repository == 'sagemathinc/sagebrush' && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && startsWith(github.head_ref, 'batch/') && (vars.SB_CI_RUNNER_TRAIN || 'sagebrush-spot-pr')";
// (SB_CI_RUNNER_TRAIN, the coordinator Dec 17 2026: the train pull requests' label when set, so trains can move off the
//  PR pool (to GitHub's runners) while it is down; unset is exactly the PR pool's label as before.  Q7 is untouched)
// (a pull request whose head is another repository's, a fork's or a deleted fork's (null): GitHub's literal label before
//  CI_RUNNER is read, so no variable can put fork code on a self-hosted runner: the coordinator, Dec 12 2026, issue 13154)
const F = "(github.event_name == 'pull_request' || github.event_name == 'pull_request_target') && github.event.pull_request.head.repo.full_name != github.repository && 'ubuntu-24.04'";
// (a job off the runner lists: vars.CI_RUNNER, else GitHub's, but a fork's pull request GitHub's whatever CI_RUNNER says)
const UNROUTED = `\${{ ${F} || vars.CI_RUNNER || 'ubuntu-24.04' }}`;
const RULE = { default: `\${{ ${T} && vars.SB_CI_RUNNER || ${TR} || ${P} || ${F} || vars.CI_RUNNER || 'ubuntu-24.04' }}`, "wasm-modules": `\${{ ${MW} || ${TW} && vars.SB_CI_RUNNER || ${TR} || ${P} || ${F} || vars.CI_RUNNER || 'ubuntu-24.04' }}` };
// (web-sync: the default rule, but its shard hosted-portable is GitHub's before anything else is read, github_shards in
//  ci-runner-jobs.json: the self-hosting suite's disk tests need an ext4 with a journal, and our machines' job disk has none)
RULE["web-sync"] = RULE.default.replace("${{ ", "${{ matrix.shard == 'hosted-portable' && 'ubuntu-24.04' || ");
// (checks and web-browser: a train's pull request under SB_CI_Q7_SPOT == 'on' takes the PR pool's label; everything else
//  where it ran before; SB_CI_RUNNER and SB_CI_RUNNER_PR don't move them)
const Q7 = "github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_Q7_SPOT == 'on' && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && startsWith(github.head_ref, 'batch/') && 'sagebrush-spot-pr'";
// (and this repository's own pull request, whatever its branch, under SB_CI_Q7_PR_SPOT == 'on' while SB_CI_RUNNER_PR is the
//  PR pool's label; a fork's never: its head repository isn't this one)
const Q7PR = "github.repository == 'sagemathinc/sagebrush' && vars.SB_CI_Q7_PR_SPOT == 'on' && vars.SB_CI_RUNNER_PR == 'sagebrush-spot-pr' && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && 'sagebrush-spot-pr'";
const Q7RULE = `\${{ ${Q7} || ${Q7PR} || ${F} || vars.CI_RUNNER || 'ubuntu-24.04' }}`;   // (and the fork clause: #13154)
// (checks on master's push: the main pool's label when SB_CI_RUNNER is set, before the Q7 clause; the hook already admits
//  it there (ci-runner-jobs.json lists checks and the push refs/heads/master event).  Master's hosted queue was the
//  bottleneck, checks about 14-17 hosted minutes a push: the coordinator, Dec 20 2026.  Rollback: clear SB_CI_RUNNER)
const QM = "github.repository == 'sagemathinc/sagebrush' && github.event_name == 'push' && github.ref == 'refs/heads/master' && vars.SB_CI_RUNNER != '' && vars.SB_CI_RUNNER";
const Q7_MASTER = ["checks"];
const Q7RULE_OF = (name) => Q7_MASTER.includes(name) ? `\${{ ${QM} || ${Q7} || ${Q7PR} || ${F} || vars.CI_RUNNER || 'ubuntu-24.04' }}` : Q7RULE;

// ---- an evaluator of exactly these expressions (GitHub's && and || yield an operand, as JavaScript's do)
function runner(expr, ctx) {
  const m = /^\$\{\{\s*([\s\S]*?)\s*\}\}$/.exec(expr);
  if (!m) return expr;
  let e = m[1];
  const strings = [];
  e = e.replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'")) - 1}__`);
  // (matrix.shard: a job's shard, ctx.shard; none given is no shard's name)
  e = e.replace(/\bmatrix\.shard\b/g, "c.shard").replace(/vars\.([A-Z0-9_]+)/g, (_, k) => `v[${JSON.stringify(k)}]`).replace(/github\.event\.pull_request\.head\.repo\.full_name\b/g, "c.head_repo")
    .replace(/github\.(event_name|ref|repository|head_ref)\b/g, (_, k) => `c.${k}`).replace(/\bstartsWith\(/g, "sw(");
  if (/\b(?!v\b|c\b|sw\b)[A-Za-z_]\w*\s*[.(]/.test(e.replace(/\bc\.(event_name|ref|repository|head_repo|head_ref|shard)\b/g, ""))) throw new Error(`an expression this evaluator doesn't model: ${expr}`);
  // (GitHub's ==, != and startsWith compare strings case-insensitively: a head repository differing only in case is the
  //  same one, SB_CI_Q7_SPOT=ON is on, a BATCH/x head is a batch/ head (Codex's backlog item on #15618).  Every
  //  comparison here is between plain operands (a variable, a context field or a literal), so each becomes eq()/!eq();
  //  an operand this doesn't recognise leaves a bare == behind, which throws below)
  e = e.replace(/([\w.\[\]"]+) (==|!=) ([\w.\[\]"]+)/g, (_, a, op, b) => `${op === "!=" ? "!" : ""}eq(${a}, ${b})`);
  if (/[!=]=/.test(e.replace(/__S\d+__/g, ""))) throw new Error(`a comparison this evaluator doesn't model: ${expr}`);
  e = e.replace(/__S(\d+)__/g, (_, i) => JSON.stringify(strings[Number(i)]));
  const sw = (a, b) => String(a ?? "").toLowerCase().startsWith(String(b).toLowerCase());
  const eq = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
  return Function("c", "v", "sw", "eq", `return (${e});`)({ repository: "sagemathinc/sagebrush", head_repo: null, head_ref: "", ...ctx }, { SB_CI_RUNNER: "", SB_CI_RUNNER_PR: "", SB_CI_RUNNER_APP: "", SB_CI_RUNNER_TRAIN: "", CI_RUNNER: "", ...ctx.vars }, sw, eq);
}
// ---- the runners' admission hook, as far as the policy decides it (its own copy is in the runner image): the event is one
// of the workflow's, the job is listed and not excluded for that event, a pull request's head repository is this one (as
// GitHub's API spells it, so exact here but for the case GitHub's own comparison forgives), and a pr_head_prefix holds
function admits(policy, job, ev, workflow = policy.workflow) {
  const sec = workflow === policy.workflow ? policy : policy.workflows?.[workflow];
  const event = ev.event_name === "push" ? `push ${ev.ref}` : ev.event_name;
  if (!sec || !sec.events.includes(event) || !sec.jobs.includes(job) || (sec.not_for?.[job] ?? []).includes(event)) return false;
  if (ev.event_name !== "pull_request") return true;
  if (String(ev.head_repo ?? "").toLowerCase() !== policy.repository) return false;
  const prefixes = sec.pr_head_prefix?.[job];
  return !prefixes || prefixes.some((x) => String(ev.head_ref ?? "").startsWith(x));
}
// ---- could a fork's run take the pool?  A job's if: and runs-on are compiled together and every value they read but
// the event is searched: the repository (any but this one), the ref, every variable (unset is ''), each result and
// output of a need, each status function and input.  The candidates are '' and the expressions' own literals, each also
// with "x" appended (so ==, startsWith and contains each meet a value that satisfies them, and one that doesn't);
// GitHub compares strings case-insensitively, so every string is lowercased.  The search runs a choice tree, branching
// on a value only when it is read (&& and || short-circuit), and returns the first assignment that runs the job on
// anything but ubuntu-latest, or null.  (Codex on #9754: an unset variable, CI_RUNNER set, a fork named in an
// allowlist and a fork's main queue were each missed by the earlier fixed fixture)
function compile(expr, lits) {
  if (expr === undefined || expr === null) return () => true;
  const m = /^\s*\$\{\{([\s\S]*)\}\}\s*$/.exec(String(expr));
  if (!m && /\$\{\{/.test(String(expr))) throw new Error(`an expression this evaluator doesn't model: ${expr}`);
  const strings = [];
  let e = (m ? m[1] : String(expr)).replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'").toLowerCase()) - 1}__`);
  const g = (key) => `g(${JSON.stringify(key)})`;
  e = e.replace(/\bvars\s*\[\s*__S(\d+)__\s*\]/g, (_, i) => g(`var:${strings[Number(i)].toUpperCase()}`)).replace(/\bvars\.(\w+)/g, (_, k) => g(`var:${k.toUpperCase()}`))
    .replace(/\bneeds\.([\w-]+)\.result\b/g, (_, j) => g(`result:${j}`)).replace(/\bneeds\.([\w-]+)\.outputs\.([\w-]+)/g, (_, j, k) => g(`output:${j}.${k}`))
    .replace(/\binputs\.([\w-]+)/g, (_, k) => g(`input:${k}`)).replace(/\b(success|failure|cancelled)\(\s*\)/g, (_, k) => g(`status:${k}`)).replace(/\balways\(\s*\)/g, "true")
    .replace(/\bgithub\.event\.pull_request\.head\.repo\.full_name\b/g, g("head_repo")).replace(/\bgithub\.(event_name|ref|repository)\b(?!\.)/g, (_, k) => g(k))
    .replace(/\bstartsWith\(/g, "sw(").replace(/\bcontains\(/g, "ct(").replace(/\bfromJSON\(/g, "fj(");
  // (anything else, a name or a function, is an expression this evaluator doesn't model: the check fails, never passes)
  if (/\b(?!(?:g|sw|ct|fj|true|false|null|__S\d+__)\b)[A-Za-z_]\w*/.test(e.replace(/g\("[^"]*"\)/g, "g()"))) throw new Error(`an expression this evaluator doesn't model: ${expr}`);
  e = e.replace(/__S(\d+)__/g, (_, i) => JSON.stringify(strings[Number(i)]));
  for (const s of strings) lits.add(s);
  const sw = (a, b) => String(a ?? "").startsWith(String(b ?? ""));
  const ct = (a, x) => Array.isArray(a) ? a.some((y) => String(y) === String(x)) : String(a ?? "").includes(String(x ?? ""));
  const f = Function("g", "sw", "ct", "fj", `return (${e});`);
  return (get) => f(get, sw, ct, JSON.parse);
}
const OWN = "sagemathinc/sagebrush";
function forkPool(cond, on, ev) {
  const lits = new Set([""]);
  const fi = compile(cond, lits), fo = compile(on, lits);
  const cands = [...lits].flatMap((s) => [s, `${s}x`]);
  const domain = (key) => key === "repository" ? ["someone/sagebrush", ...cands].filter((r) => r !== OWN)
    : key === "ref" ? [ev.ref.toLowerCase(), ...cands]
    : key === "event_name" ? [ev.event_name] : key === "head_repo" ? [ev.head_repo?.toLowerCase() ?? null]
    : key.startsWith("result:") ? ["success", "failure", "cancelled", "skipped"]
    : key.startsWith("status:") ? [true, false]
    : key.startsWith("input:") ? [true, false, ...cands]
    : key.startsWith("var:") ? ["sagebrush-spot", ...cands] : cands;
  const path = [];
  for (;;) {
    const vals = new Map();
    let depth = 0;
    const get = (key) => {
      if (vals.has(key)) return vals.get(key);
      if (depth === path.length) path.push({ i: 0, d: domain(key) });
      const x = path[depth].d[path[depth].i];
      depth++;
      vals.set(key, x);
      return x;
    };
    if (fi(get)) {
      const r = fo(get);
      if (String(r ?? "") !== "ubuntu-latest") return { runsOn: r, ...Object.fromEntries(vals) };
    }
    path.length = depth;
    while (path.length && ++path.at(-1).i >= path.at(-1).d.length) path.pop();
    if (!path.length) return null;
  }
}
// (a fork's run of app.yml: a pooled job's runs-on has no repository term for merge_group, so its own if: is what keeps
//  a fork's merge group, with SB_CI_RUNNER_APP set, off the pool: for every event, no fork, ref or variable lets the
//  job run on anything but GitHub's runner)
function forkStaysOff(wf, name, job, on) {
  let k = 0;
  for (const [label, [ev]] of Object.entries(EVENTS)) {
    const hit = forkPool(job.if, on, ev);
    assert.equal(hit, null, `${wf} ${name}, a fork's ${label}: ${JSON.stringify(hit)}; its if: must skip it there`);
    k++;
  }
  return k;
}
const EVENTS = {
  "merge_group": [{ event_name: "merge_group", ref: "refs/heads/gh-readonly-queue/master/pr-1-abc" }, "trusted"],
  "push master": [{ event_name: "push", ref: "refs/heads/master" }, "master"],
  "push track": [{ event_name: "push", ref: "refs/heads/track/math" }, "hosted"],
  "push other branch": [{ event_name: "push", ref: "refs/heads/feature" }, "hosted"],
  "push tag": [{ event_name: "push", ref: "refs/tags/app-v0.9.0" }, "hosted"],
  "push to a batch/ branch": [{ event_name: "push", ref: "refs/heads/batch/x" }, "hosted"],
  "pull_request (this repository)": [{ event_name: "pull_request", ref: "refs/pull/1/merge", head_repo: "sagemathinc/sagebrush", head_ref: "lane/x" }, "own"],
  "pull_request into a track": [{ event_name: "pull_request", ref: "refs/pull/2/merge", head_repo: "sagemathinc/sagebrush", head_ref: "lane/y" }, "own"],
  "pull_request (this repository, its name in other case)": [{ event_name: "pull_request", ref: "refs/pull/6/merge", head_repo: "SageMathInc/Sagebrush", head_ref: "lane/x" }, "own"],
  "pull_request (this repository, a batchy/ branch)": [{ event_name: "pull_request", ref: "refs/pull/8/merge", head_repo: "sagemathinc/sagebrush", head_ref: "batchy/x" }, "own"],
  "pull_request (this repository, an x/batch/ branch)": [{ event_name: "pull_request", ref: "refs/pull/9/merge", head_repo: "sagemathinc/sagebrush", head_ref: "x/batch/y" }, "own"],
  "pull_request (this repository, a train's batch/ branch)": [{ event_name: "pull_request", ref: "refs/pull/10/merge", head_repo: "sagemathinc/sagebrush", head_ref: "batch/auto-1212-0744" }, "train"],
  "pull_request (this repository, a track train's batch/ branch)": [{ event_name: "pull_request", ref: "refs/pull/11/merge", head_repo: "sagemathinc/sagebrush", head_ref: "batch/train-r-6" }, "train"],
  "pull_request from a fork": [{ event_name: "pull_request", ref: "refs/pull/3/merge", head_repo: "someone/sagebrush", head_ref: "feature" }, "hosted"],
  "pull_request from a lookalike fork": [{ event_name: "pull_request", ref: "refs/pull/4/merge", head_repo: "sagemathinc/sagebrush-x", head_ref: "feature" }, "hosted"],
  "pull_request from a deleted fork": [{ event_name: "pull_request", ref: "refs/pull/5/merge", head_repo: null, head_ref: "feature" }, "hosted"],
  "pull_request from a fork, a batch/ branch": [{ event_name: "pull_request", ref: "refs/pull/12/merge", head_repo: "someone/sagebrush", head_ref: "batch/auto-1212-0744" }, "hosted"],
  "pull_request from a lookalike fork, a batch/ branch": [{ event_name: "pull_request", ref: "refs/pull/13/merge", head_repo: "sagemathinc/sagebrush-x", head_ref: "batch/x" }, "hosted"],
  "pull_request from a deleted fork, a batch/ branch": [{ event_name: "pull_request", ref: "refs/pull/14/merge", head_repo: null, head_ref: "batch/x" }, "hosted"],
  "pull_request_target (this repository)": [{ event_name: "pull_request_target", ref: "refs/heads/master", head_repo: "sagemathinc/sagebrush", head_ref: "lane/x" }, "hosted"],
  "pull_request_target (this repository, a batch/ branch)": [{ event_name: "pull_request_target", ref: "refs/heads/master", head_repo: "sagemathinc/sagebrush", head_ref: "batch/x" }, "hosted"],
  "pull_request_target from a fork": [{ event_name: "pull_request_target", ref: "refs/heads/master", head_repo: "someone/sagebrush", head_ref: "feature" }, "hosted"],
  "pull_request_target from a lookalike fork": [{ event_name: "pull_request_target", ref: "refs/heads/master", head_repo: "sagemathinc/sagebrush-x", head_ref: "feature" }, "hosted"],
  "pull_request_target from a deleted fork": [{ event_name: "pull_request_target", ref: "refs/heads/master", head_repo: null, head_ref: "feature" }, "hosted"],
  "schedule": [{ event_name: "schedule", ref: "refs/heads/master" }, "hosted"],
  "workflow_dispatch on master": [{ event_name: "workflow_dispatch", ref: "refs/heads/master" }, "hosted"],
  "workflow_run": [{ event_name: "workflow_run", ref: "refs/heads/master" }, "hosted"],
  "a lookalike ref": [{ event_name: "push", ref: "refs/heads/master-x" }, "hosted"],
  "a lookalike track": [{ event_name: "push", ref: "refs/heads/tracking/x" }, "hosted"],
};

for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
  const text = readFileSync(join(dir, file), "utf8");
  const wf = `.github/workflows/${file}`;
  // (only ci.yml may name the Q7 switch: checked before any workflow's own branch, app.yml's included, so a copy of the
  //  Q7 runs-on into another workflow can't move an unlisted job: Codex round 1 on #15618)
  if (wf !== spec.workflow) assert.ok(!/SB_CI_Q7_(PR_)?SPOT/i.test(text), `${file} doesn't name SB_CI_Q7_SPOT or SB_CI_Q7_PR_SPOT`);
  // (policy v2, batch 2b: a further workflow of spec.workflows routes exactly its listed jobs to SB_CI_RUNNER_APP, a
  //  variable of its own, set once the runner image whose hook admits it is live; only for its events (merge_group, and
  //  this repository's own pull requests under SB_CI_RUNNER_PR, as ci.yml's); its jobs hold no secret, environment,
  //  OIDC token or write permission; it names no other runner variable)
  if (spec.workflows?.[wf]) {
    const sec = spec.workflows[wf];
    assert.deepEqual(sec.events, ["merge_group", "pull_request"], `${wf}: merge_group and own pull requests`);
    assert.deepEqual(sec.jobs, [...new Set(sec.jobs)].sort(), `${wf}: its jobs, sorted, once each`);
    assert.ok(!/SB_CI_RUNNER(?!_APP|_PR|_TRAIN)/.test(text), `${wf} names no runner variable but SB_CI_RUNNER_APP, SB_CI_RUNNER_PR and SB_CI_RUNNER_TRAIN`);
    const w2 = parse(join(dir, file));
    const APP = `\${{ vars.SB_CI_RUNNER_APP != '' && github.event_name == 'merge_group' && vars.SB_CI_RUNNER_APP || ${TR} || ${P} || 'ubuntu-latest' }}`;
    const routed2 = [];
    for (const [name, job] of Object.entries(w2.jobs)) {
      const on = String(job["runs-on"] ?? "");
      // (a job that names either pool variable is inspected, so an unlisted job routed by SB_CI_RUNNER_PR alone fails the
      //  exact-rule and listed-jobs checks below: Codex on #3737)
      // (a pool variable is a vars. reference to SB_CI_RUNNER_APP or SB_CI_RUNNER_PR as a whole name, in any case: GitHub's
      //  variable names aren't case-sensitive; an env key like SB_CI_RUNNER_PROFILE or a display name isn't one;
      //  and the index spelling vars['SB_CI_RUNNER_PR'] counts too, its quote escaped in the JSON the whole-job scan reads;
      //  only inside ${{ }} expressions, where GitHub evaluates vars: the same text in a name or a plain value is just text)
      const POOL = /vars(\.|\[\s*\\?['"])SB_CI_RUNNER_(APP|PR|TRAIN)\b/i;
      // (each ${{ }} span ends at the first }} outside a '...' string literal, '' its escaped quote: a }} inside a
      //  literal, as in fromJSON('{"a":{"b":1}}'), doesn't end it. A literal is text, not a lookup, so it is blanked
      //  before the test, unless it is the index of vars['...']: format('{0}', 'vars.SB_CI_RUNNER_PR') names nothing)
      const spans = (text) => {
        const out = [];
        for (let i = text.indexOf("${{"); i >= 0; i = text.indexOf("${{", i)) {
          let j = i + 3, code = "${{", lit = null;
          for (; j < text.length; j++) {
            const c = text[j];
            if (lit !== null) {
              if (c === "'" && text[j + 1] === "'") { lit += "''"; j++; }
              else if (c === "'") { code += /vars\[\s*$/i.test(code) ? `'${lit}'` : "''"; lit = null; }
              else lit += c;
            } else if (c === "'") lit = "";
            else if (c === "}" && text[j + 1] === "}") break;
            else code += c;
          }
          out.push(code + "}}"); i = j + 2;
        }
        return out;
      };
      const pooled = (text) => spans(text).some((e) => POOL.test(e));
      if (!pooled(on)) {
        assert.ok(!sec.jobs.includes(name), `${wf} ${name}: listed, so it follows SB_CI_RUNNER_APP`);
        // (nor anywhere else in the job: a matrix entry naming a pool variable, picked up by runs-on: matrix.os, review of #3739)
        assert.ok(!pooled(JSON.stringify(job)), `${wf} ${name}: unlisted, yet names a pool variable`);
        continue;
      }
      routed2.push(name);
      assert.equal(on, APP, `${wf} ${name}: its runs-on is the rule, exactly`);
      const json = JSON.stringify(job);
      assert.ok(!json.includes("secrets.") && job.environment === undefined, `${wf} ${name}: holds a secret or an environment`);
      for (const [scope, level] of Object.entries(job.permissions ?? {})) assert.ok(level === "read" && scope !== "id-token", `${wf} ${name}: ${scope}: ${level}`);
      // (a pool job's Rust is the repo's pinned toolchain, which the pool image carries, and restores no cached
      // binaries: "stable" can't install into the image's read-only toolchain directory, Codex on #3635)
      for (const step of job.steps ?? []) {
        if (String(step.uses ?? "").startsWith("dtolnay/rust-toolchain@")) assert.equal(step.with?.toolchain, "1.99.1", `${wf} ${name}: Rust pinned to 1.99.1 on the pool`);
        if (String(step.uses ?? "").startsWith("Swatinem/rust-cache@")) assert.equal(step.with?.["cache-bin"], false, `${wf} ${name}: rust-cache restores no binaries on the pool`);
      }
      n += 1;
      // (a merge group under SB_CI_RUNNER_APP; this repository's own pull request under SB_CI_RUNNER_PR, a fork's never;
      //  each switch alone moves only its own events; a train's pull request takes the PR pool's label whatever the
      //  switches say)
      for (const [label, [ev, kind]] of Object.entries(EVENTS)) {
        const mg = ev.event_name === "merge_group" ? "sagebrush-spot" : null, pr = kind === "own" ? "sagebrush-spot-pr" : null;
        const train = kind === "train" ? "sagebrush-spot-pr" : null;
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_APP: "sagebrush-spot", SB_CI_RUNNER: "x", SB_CI_RUNNER_PR: "sagebrush-spot-pr" } }), mg ?? train ?? pr ?? "ubuntu-latest", `${wf} ${name}, ${label}, both switches on`);
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_APP: "sagebrush-spot", SB_CI_RUNNER: "x" } }), mg ?? train ?? "ubuntu-latest", `${wf} ${name}, ${label}, only SB_CI_RUNNER_APP`);
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "x", SB_CI_RUNNER_PR: "sagebrush-spot-pr" } }), train ?? pr ?? "ubuntu-latest", `${wf} ${name}, ${label}, only SB_CI_RUNNER_PR`);
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "x" } }), train ?? "ubuntu-latest", `${wf} ${name}, ${label}, both off`);
        // (SB_CI_RUNNER_PR set to GitHub's label: ordinary own pull requests go there, a train's stays on the pool)
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "x", SB_CI_RUNNER_PR: "ubuntu-24.04" } }), train ?? (pr && "ubuntu-24.04") ?? "ubuntu-latest", `${wf} ${name}, ${label}, SB_CI_RUNNER_PR GitHub's`);
        // (SB_CI_RUNNER_TRAIN: a train's pull request takes its label, nothing else moves: not a merge group, not an own
        //  or a fork's pull request)
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_TRAIN: "ubuntu-24.04" } }), train ? "ubuntu-24.04" : "ubuntu-latest", `${wf} ${name}, ${label}, SB_CI_RUNNER_TRAIN GitHub's`);
        assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_APP: "sagebrush-spot", SB_CI_RUNNER_PR: "sagebrush-spot-pr", SB_CI_RUNNER_TRAIN: "train-label" } }), mg ?? (train && "train-label") ?? pr ?? "ubuntu-latest", `${wf} ${name}, ${label}, all switches with SB_CI_RUNNER_TRAIN`);
        n += 7;
      }
      n += forkStaysOff(wf, name, job, on);
      // (#5118: the job without its repository term in if: is caught, a fork's merge group then picking the pool)
      const R = /github\.repository == 'sagemathinc\/sagebrush'|'sagemathinc\/sagebrush' == github\.repository/g;
      const unguarded = String(job.if).replace(R, "true");
      assert.notEqual(unguarded, String(job.if), `${wf} ${name}: its if: names this repository`);
      assert.throws(() => forkStaysOff(wf, name, { ...job, if: unguarded }, on), /a fork's merge_group: .*SB_CI_RUNNER_APP/, `${wf} ${name}: a fork's merge group would take the pool without the repository term`);
      assert.throws(() => forkStaysOff(wf, name, { ...job, if: undefined }, on), /a fork's merge_group/);
      // (the repository term widened by what a fork can make true: an unset variable, CI_RUNNER set (to ubuntu-latest,
      //  even), a fork named in an allowlist, a fork's main queue, an event name in other case (Codex on #9754))
      for (const or of ["vars.SKIP_APP_CI == ''", "vars.CI_RUNNER != ''", "vars.CI_RUNNER == 'ubuntu-latest'", "startsWith(github.repository, 'fork-team/')",
        "startsWith(github.ref, 'refs/heads/gh-readonly-queue/main/')", "github.event_name == 'MERGE_GROUP'", "vars['Skip_App_CI'] != 'true'", "contains(github.repository, 'team')"]) {
        assert.throws(() => forkStaysOff(wf, name, { ...job, if: String(job.if).replace(R, (r) => `(${r} || ${or})`) }, on), /a fork's merge_group: /, `${wf} ${name}: ${or} lets a fork's merge group take the pool`);
        n++;
      }
      // (and an equivalent if: still passes: the repository term's operands swapped, or narrowed further)
      for (const same of [(r) => "'sagemathinc/sagebrush' == github.repository", (r) => `(${r} && vars.SKIP_APP_CI != 'true')`]) {
        forkStaysOff(wf, name, { ...job, if: String(job.if).replace(R, same) }, on);
        n++;
      }
      // (an expression the evaluator doesn't model fails the check rather than passing it)
      assert.throws(() => forkStaysOff(wf, name, { ...job, if: String(job.if).replace(R, (r) => `(${r} || endsWith(github.repository, 'x'))`) }, on), /doesn't model/);
      assert.throws(() => forkStaysOff(wf, name, { ...job, if: String(job.if).replace(R, (r) => `(${r} || github.repository_owner == 'someone')`) }, on), /doesn't model/);
      n += 5;
    }
    assert.deepEqual(routed2.sort(), sec.jobs, `${wf}: exactly the listed jobs follow SB_CI_RUNNER_APP`);
    // (the workflow keeps an explicit top-level permissions map, read-only: losing the block would hand its jobs the
    // repository's default token, which may write; read-all/write-all strings aren't a map, #3724)
    const top = w2.permissions;
    assert.ok(top !== null && typeof top === "object" && !Array.isArray(top), `${wf}: an explicit top-level permissions map (read-only), got ${JSON.stringify(top)}`);
    for (const [scope, level] of Object.entries(top)) assert.ok(level === "read" && scope !== "id-token", `${wf} top-level ${scope}: ${level}`);
    n += 4;
    continue;
  }
  if (wf !== spec.workflow) {
    assert.ok(!text.includes("SB_CI_RUNNER"), `${file} doesn't name SB_CI_RUNNER`);
    n++;
    continue;
  }
  const w = parse(join(dir, file));
  const routed = [];
  for (const [name, job] of Object.entries(w.jobs)) {
    const on = String(job["runs-on"]);
    if (Q7_SPOT.includes(name)) {
      routed.push(name);
      assert.ok(spec.jobs.includes(name), `${file} ${name}: a Q7 spot job is on the runner list`);
      const json = JSON.stringify(job);
      assert.ok(!json.includes("secrets.") && job.environment === undefined, `${file} ${name}: holds a secret or an environment`);
      for (const [scope, level] of Object.entries(job.permissions ?? {})) assert.ok(level === "read" && scope !== "id-token", `${file} ${name}: ${scope}: ${level}`);
      assert.equal(on, Q7RULE_OF(name), `${file} ${name}: its runs-on is the Q7 rule, exactly`);
      // (a BATCH/x or Batch/x head: Actions' startsWith is case-insensitive, so the switch routes it to the PR pool, where
      //  the hook admits it as any other pull request of this repository's own since pr_head_prefix is empty (before, its
      //  case-sensitive "batch/" check refused it).  This holds with SB_CI_Q7_PR_SPOT off too: the policy widens admission
      //  whatever the switches say, and only the routing is switched;
      //  a SageMathInc/Sagebrush head repository is this one, as GitHub compares it)
      for (const head_ref of ["BATCH/x", "Batch/auto-1"]) for (const head_repo of ["sagemathinc/sagebrush", "SageMathInc/Sagebrush"]) {
        const ev = { event_name: "pull_request", ref: "refs/pull/1/merge", head_repo, head_ref };
        assert.equal(runner(on, { ...ev, vars: { SB_CI_Q7_SPOT: "ON" } }), "sagebrush-spot-pr", `${name}, ${head_ref} from ${head_repo}, ON`);
        assert.equal(runner(on, { ...ev, vars: { SB_CI_Q7_SPOT: "off" } }), "ubuntu-24.04", `${name}, ${head_ref} from ${head_repo}, off`);
        assert.ok(admits(spec, name, ev), `${name}: the hook admits ${head_ref} from ${head_repo}`);
        n += 3;
      }
      // (a lookalike repository in other case is still not this one)
      assert.equal(runner(on, { event_name: "pull_request", ref: "refs/pull/1/merge", head_repo: "SageMathInc/Sagebrush-x", head_ref: "batch/x", vars: { SB_CI_Q7_SPOT: "on" } }), "ubuntu-24.04");
      n++;
      for (const [label, [ev0, kind]] of Object.entries(EVENTS)) for (const repository of ["sagemathinc/sagebrush", "someone/sagebrush"]) {
        const ev = { ...ev0, repository };
        const train = repository === "sagemathinc/sagebrush" && kind === "train";
        for (const vars of [{}, { CI_RUNNER: "other" }, { SB_CI_RUNNER: "sagebrush-ci", SB_CI_RUNNER_PR: "sagebrush-spot-pr" }, { SB_CI_RUNNER: "sagebrush-ci", SB_CI_RUNNER_PR: "sagebrush-spot-pr", CI_RUNNER: "other" }]) {
          // (Actions compares case-insensitively: ON and On are on too)
          for (const q7 of ["on", "ON", "On", "off", "", "onn"]) for (const q7pr of ["on", "ON", "off", "", "onn"]) for (const prLabel of ["as is", "ubuntu-24.04", "sagebrush-spot"]) {
            // (SB_CI_RUNNER_PR as the set has it, GitHub's label, or another pool's: only the PR pool's own label counts)
            const v = prLabel === "as is" ? vars : { ...vars, SB_CI_RUNNER_PR: prLabel };
            // (a pull request whose head isn't the repository running the workflow takes GitHub's label before CI_RUNNER: #13154)
            const cross = (ev.event_name === "pull_request" || ev.event_name === "pull_request_target") && String(ev.head_repo ?? "").toLowerCase() !== repository.toLowerCase();
            // (checks on this repository's master push: SB_CI_RUNNER's label when set, whatever the Q7 switch says)
            const master = Q7_MASTER.includes(name) && repository === "sagemathinc/sagebrush" && kind === "master" && !!vars.SB_CI_RUNNER;
            const ownPr = repository === "sagemathinc/sagebrush" && ev.event_name === "pull_request" && !cross;
            const prOn = ownPr && q7pr.toLowerCase() === "on" && v.SB_CI_RUNNER_PR === "sagebrush-spot-pr";
            const want = master ? vars.SB_CI_RUNNER : (train && q7.toLowerCase() === "on") || prOn ? "sagebrush-spot-pr" : cross ? "ubuntu-24.04" : vars.CI_RUNNER || "ubuntu-24.04";
            assert.equal(runner(on, { ...ev, vars: { ...v, SB_CI_Q7_SPOT: q7, SB_CI_Q7_PR_SPOT: q7pr } }), want, `${name}, ${label}, ${repository}, ${JSON.stringify(v)}, SB_CI_Q7_SPOT=${q7}, SB_CI_Q7_PR_SPOT=${q7pr}`);
            // (SB_CI_RUNNER_TRAIN doesn't reach the Q7 jobs)
            assert.equal(runner(on, { ...ev, vars: { ...v, SB_CI_Q7_SPOT: q7, SB_CI_Q7_PR_SPOT: q7pr, SB_CI_RUNNER_TRAIN: "train-label" } }), want, `${name}, ${label}, ${repository}, SB_CI_RUNNER_TRAIN set, SB_CI_Q7_SPOT=${q7}, SB_CI_Q7_PR_SPOT=${q7pr}`);
            // (what the PR pool is asked to run, its hook admits, and nothing else is a fork's)
            if (want === "sagebrush-spot-pr") assert.ok(admits(spec, name, ev), `${name}, ${label}: routed to the PR pool, so the hook admits it`);
            n += 2;
          }
        }
      }
      continue;
    }
    if (!on.includes("SB_CI_RUNNER")) {
      assert.ok(!spec.jobs.includes(name), `${file} ${name}: named in ci-runner-jobs.json, so it follows SB_CI_RUNNER`);
      continue;
    }
    routed.push(name);
    assert.ok(spec.jobs.includes(name), `${file} ${name}: not named in ci-runner-jobs.json, so it can't follow SB_CI_RUNNER`);
    // (nothing a named job holds is worth a runner's taking: no secret, environment, OIDC token or write permission)
    const json = JSON.stringify(job);
    assert.ok(!json.includes("secrets.") && job.environment === undefined, `${file} ${name}: holds a secret or an environment`);
    for (const [scope, level] of Object.entries(job.permissions ?? {})) assert.ok(level === "read" && scope !== "id-token", `${file} ${name}: ${scope}: ${level}`);
    assert.equal(on, RULE[name] ?? RULE.default, `${file} ${name}: its runs-on is the rule, exactly`);
    const notFor = spec.not_for[name] ?? [];
    for (const [label, [ev0, kind]] of Object.entries(EVENTS)) for (const repository of ["sagemathinc/sagebrush", "someone/sagebrush"]) {
      const ev = { ...ev0, repository };
      // (a fork running this workflow: every event, either switch set, its own CI_RUNNER or GitHub's, never a spot route)
      const fork = repository !== "sagemathinc/sagebrush";
      const moves = !fork && (kind === "trusted" || (kind === "master" && !notFor.includes("push refs/heads/master")));
      // (a pull request, or pull_request_target, whose head repository isn't the one running the workflow (case aside;
      //  a deleted fork's null head never is): GitHub's literal label, whatever CI_RUNNER says. Where the workflow runs in
      //  a fork, that fork's own pull requests (head someone/sagebrush) aren't such, so they keep its CI_RUNNER as
      //  before, while one from this repository, a lookalike or a deleted fork is, and stays on GitHub's runner)
      const cross = (ev.event_name === "pull_request" || ev.event_name === "pull_request_target") && String(ev.head_repo ?? "").toLowerCase() !== repository.toLowerCase();
      // (a job not for master's push stays on GitHub's runner there, whatever CI_RUNNER says)
      const hosted = cross || (!fork && kind === "master" && notFor.includes("push refs/heads/master"));
      assert.ok(!(cross && (kind === "own" || kind === "train") && !fork), `${label}: an own pull request isn't another repository's`);
      const own = !fork && kind === "own";
      // (a train's pull request, this repository's from a batch/* branch: the PR pool's label whatever the variables say;
      //  in a fork, the same pull request is no train)
      const train = !fork && kind === "train";
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci" } }), moves ? "sagebrush-ci" : train ? "sagebrush-spot-pr" : "ubuntu-24.04", `${name}, ${label}, switch on`);
      assert.equal(runner(on, { ...ev }), train ? "sagebrush-spot-pr" : "ubuntu-24.04", `${name}, ${label}, switch off`);
      assert.equal(runner(on, { ...ev, vars: { CI_RUNNER: "other" } }), train ? "sagebrush-spot-pr" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, CI_RUNNER alone`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci", CI_RUNNER: "other" } }), moves ? "sagebrush-ci" : train ? "sagebrush-spot-pr" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, both`);
      // (the pull-request switch: only this repository's own pull requests take its label; nothing else changes)
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_PR: "sagebrush-spot-pr" } }), own || train ? "sagebrush-spot-pr" : "ubuntu-24.04", `${name}, ${label}, PR switch on`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci", SB_CI_RUNNER_PR: "sagebrush-spot-pr", CI_RUNNER: "other" } }), moves ? "sagebrush-ci" : own || train ? "sagebrush-spot-pr" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, all three`);
      // (SB_CI_RUNNER_PR set to GitHub's label: ordinary own pull requests go there, a train's stays on the pool)
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_PR: "ubuntu-24.04" } }), train ? "sagebrush-spot-pr" : "ubuntu-24.04", `${name}, ${label}, PR switch GitHub's`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci", SB_CI_RUNNER_PR: "ubuntu-24.04", CI_RUNNER: "other" } }), moves ? "sagebrush-ci" : train ? "sagebrush-spot-pr" : own ? "ubuntu-24.04" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, all three, PR switch GitHub's`);
      // (SB_CI_RUNNER_TRAIN: only a train's pull request takes it; a fork's, an ordinary own pull request, master and a
      //  merge group keep what they had)
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_TRAIN: "train-label" } }), train ? "train-label" : "ubuntu-24.04", `${name}, ${label}, train switch alone`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER_TRAIN: "ubuntu-24.04", CI_RUNNER: "other" } }), train ? "ubuntu-24.04" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, train switch GitHub's, CI_RUNNER`);
      assert.equal(runner(on, { ...ev, vars: { SB_CI_RUNNER: "sagebrush-ci", SB_CI_RUNNER_PR: "sagebrush-spot-pr", SB_CI_RUNNER_TRAIN: "train-label", CI_RUNNER: "other" } }), moves ? "sagebrush-ci" : train ? "train-label" : own ? "sagebrush-spot-pr" : hosted ? "ubuntu-24.04" : "other", `${name}, ${label}, all four`);
      n += 5;
    }
  }
  assert.deepEqual(routed.sort(), spec.jobs, `${file}: exactly the named jobs follow the switch`);
  n++;
}
// (the hook's side for every listed job, whatever the variables say: no fork's, lookalike's or deleted fork's pull request
//  is admitted, an own one is, from any branch, and pull_request_target, a schedule or a dispatch never)
for (const job of spec.jobs) for (const [label, [ev]] of Object.entries(EVENTS)) {
  const own = ev.event_name === "pull_request" && String(ev.head_repo ?? "").toLowerCase() === "sagemathinc/sagebrush";
  if (ev.event_name === "pull_request") assert.equal(admits(spec, job, ev), own && !(spec.not_for[job] ?? []).includes("pull_request"), `the hook, ${job}, ${label}`);
  if (/^(pull_request_target|schedule|workflow_dispatch|workflow_run)$/.test(ev.event_name)) assert.ok(!admits(spec, job, ev), `the hook, ${job}, ${label}: refused`);
  n++;
}
// (the publisher and the platforms stay where they are)
const ci = parse(join(dir, "ci.yml"));
// ---- a checkout whose fetch hangs: every job that ci waits for has the one guard, just before its checkout
const STALL_GUARD = "a fetch that hangs is stopped, so that checkout tries again";
{
  const guard = ci.jobs.changes.steps[0], checkout = (s) => /^actions\/checkout@/.test(s.uses ?? "");
  assert.equal(guard.name, STALL_GUARD);
  assert.deepEqual(Object.keys(guard).sort(), ["name", "run", "shell"], "the stall guard has no condition, and its failure isn't let pass");
  // (engine-nd-neon is on macOS, which has no timeout command)
  const jobs = ci.jobs.ci.needs.filter((name) => ci.jobs[name]["runs-on"] !== "macos-15");
  assert.deepEqual(ci.jobs.ci.needs.filter((name) => !jobs.includes(name)), ["engine-nd-neon"]);
  for (const name of jobs) {
    const steps = ci.jobs[name].steps, at = steps.findIndex(checkout);
    assert.ok(at === 1 && steps.filter(checkout).length === 1, `${name}: one checkout, its second step`);
    assert.deepEqual(steps[0], guard, `${name}: write "- *stall-guard" before its checkout`);
  }
  n += 3 + 2 * jobs.length;
  // (the step as it is but for its 150 s, with a git that hangs in its first fetch, fails in its second, then works)
  const d = mkdtempSync(join(tmpdir(), "stall-guard-")), path = join(d, "path");
  try {
    mkdirSync(join(d, "bin"));
    writeFileSync(join(d, "bin", "git"), `#!/bin/sh\nfor a in "$@"; do printf '[%s]' "$a"; done\necho\n[ "$3" = fetch ] || exit 7\necho >> "${d}/n"\ncase $(wc -l < "${d}/n") in *1) sleep 30;; *2) exit 128;; esac\n`, { mode: 0o755 });
    const PATH = `${join(d, "bin")}:${process.env.PATH}`, short = guard.run.replace("timeout -k 10 150", "timeout -k 1 1");
    assert.notEqual(short, guard.run, "the limit is 150 s");
    const step = (env) => spawnSync("bash", ["-e", "-c", short], { env: { PATH, RUNNER_TEMP: d, ...env }, encoding: "utf8", timeout: 20000 });
    assert.ok(step({}).status === 0 && !existsSync(join(d, "stall-guard")), "without GITHUB_PATH (ci-local) git stays as it is");
    writeFileSync(path, "");
    const none = spawnSync("bash", ["-e", "-c", `PATH='${join(d, "bin")}'\n${short}`], { env: { PATH, RUNNER_TEMP: d, GITHUB_PATH: path }, encoding: "utf8", timeout: 20000 });
    assert.ok(none.status === 0 && /git stays as it is/.test(none.stdout) && !existsSync(join(d, "stall-guard")) && readFileSync(path, "utf8") === "", "without a timeout command (macOS) git stays as it is");
    n += 3;
    // (the rest runs the timeout command, which a Mac may not have; GitHub's runners must)
    const timed = spawnSync("sh", ["-c", "command -v timeout"], { env: { PATH } }).status === 0;
    assert.ok(timed || !process.env.GITHUB_ACTIONS, "a CI runner has the timeout command");
    if (timed) {
      assert.equal(step({ GITHUB_PATH: path }).status, 0);
      const first = readFileSync(path, "utf8").trim(), git = (...args) => spawnSync("git", args, { env: { PATH: `${first}:${PATH}` }, encoding: "utf8", timeout: 20000 });
      const fetch = ["-c", "protocol.version=2", "fetch", "a b"], said = "[-c][protocol.version=2][fetch][a b]\n";
      let r = git("log", "a b", "");
      assert.deepEqual([r.status, r.stdout], [7, "[log][a b][]\n"], "any other command: the real git's, with its arguments and its exit status");
      r = git(...fetch);
      assert.deepEqual([r.status, r.stdout, /no end after 150 s, stopped/.test(r.stderr)], [124, said, true], "a fetch that hangs is stopped and fails, so that checkout tries again");
      r = git(...fetch);
      assert.deepEqual([r.status, r.stdout, r.stderr], [128, said, ""], "a fetch that fails keeps its exit status");
      r = git(...fetch);
      assert.deepEqual([r.status, r.stdout], [0, said]);
      assert.equal(readlinkSync(join(first, "git")), join(d, "bin", "git"), "after a fetch that worked, git is the real one");
      n += 7;
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
// (web-sync's shards: hosted-portable on GitHub's runner for every event, in this repository or a fork, whatever the
//  variables say, a train's pull request and master's push included; every other shard exactly where a job under the
//  default rule runs)
{
  const on = String(ci.jobs["web-sync"]["runs-on"]);
  const pinned = spec.github_shards["web-sync"];
  const VALUES = ["", "sagebrush-spot", "sagebrush-spot-pr", "ubuntu-24.04"];
  const other = ["core", "core-b", "client", "pwa", "share-dialog-2", "hosted-sync", "hosted-site", "hosted-ui", "hosted-tiered", "hosted-long", "lti", "lti-b", "my-files", "hosted-portable-2", "portable", ""];
  for (const s of pinned) assert.ok(ci.jobs["web-sync"].steps.some((x) => x.if === `matrix.shard == '${s}'`), `web-sync: ${s} is a shard with a step of its own`);
  for (const [label, [ev0]] of Object.entries(EVENTS)) for (const repository of ["sagemathinc/sagebrush", "someone/sagebrush"]) {
    for (const a of VALUES) for (const b of VALUES) for (const c of VALUES) for (const d of ["", "other"]) {
      const ctx = { ...ev0, repository, vars: { SB_CI_RUNNER: a, SB_CI_RUNNER_PR: b, SB_CI_RUNNER_TRAIN: c, CI_RUNNER: d } };
      for (const shard of pinned) assert.equal(runner(on, { ...ctx, shard }), "ubuntu-24.04", `web-sync (${shard}), ${label}, ${repository}, ${JSON.stringify(ctx.vars)}: GitHub's runner`);
      const want = runner(RULE.default, ctx);
      for (const shard of other) assert.equal(runner(on, { ...ctx, shard }), want, `web-sync (${shard}), ${label}, ${repository}, ${JSON.stringify(ctx.vars)}: the default rule`);
    }
    n++;
  }
}
assert.equal(ci.jobs["wasm-publish"]["runs-on"], "ubuntu-24.04");
assert.equal(ci.jobs["wasm-pins"]["runs-on"], "ubuntu-24.04");
assert.equal(ci.jobs["engine-nd-neon"]["runs-on"], "macos-15");
assert.equal(ci.jobs["windows-smoke"]["runs-on"], "windows-latest");
// (webkit installs its system packages with sudo apt-get, which the runners don't allow: GitHub's runners only)
assert.equal(ci.jobs.webkit["runs-on"], UNROUTED);
// (engine-cpython, for now: under a job container's memory limit the engine's memory guard counts reclaimable page
// cache as live use; back on the list once the guard's ledger fix merges)
assert.equal(ci.jobs["engine-cpython"]["runs-on"], UNROUTED);
// (records reads the pull request's comments for its acceptance, and runs on every pull request: GitHub's runners)
assert.equal(ci.jobs.records["runs-on"], UNROUTED);
// (engine-native, the native addon's CI (scripts/native-ci.sh: two addon builds and the corpora on the native engine):
// GitHub's runners until it has passed a canary on the one-job spot VMs and is on the runner list)
assert.equal(ci.jobs["engine-native"]["runs-on"], UNROUTED);
// (cloud-core, the browser cloud core's native tests, .wasm build and interface checks (sagebrush#14525): GitHub's
// runners until it has passed a canary on the one-job spot VMs and is on the runner list)
assert.equal(ci.jobs["cloud-core"]["runs-on"], UNROUTED);
// (magma-gates, the Magma consistency gates on a pull request touching Magma (the coordinator's ruling (b), Dec 20 2026):
// GitHub's runners, a few minutes on a pull request only; off the runner list)
assert.equal(ci.jobs["magma-gates"]["runs-on"], UNROUTED);
// (the jobs that failed the Q7 canary on the r18.9 image, run 46456216150, or were skipped there: GitHub's runners until
// they pass on the one-job spot VMs; the partial return of the pool, the coordinator's approval, Dec 1 2026. Batch 1, the
// plain node jobs, moved once the one-job VMs gave node GitHub's default heap (the coordinator, Dec 1 2026); checks and
// web-browser: GitHub's runners but for a train's pull request under SB_CI_Q7_SPOT == 'on', the canary switch, Dec 14 2026;
// web-browser's canary passes only with Chrome layout parity shown.)
// (export-controls and lookalike-controls run only on the nightly schedule and long dispatches, which GitHub's runners
// keep: moving them would change nothing a merge group runs, and a merge-group canary couldn't test them)
const Q7_HOSTED = ["export-controls", "lookalike-controls"];
const NEWEST = ["newest-publish", "newest-pins", "newest-stamp"];
for (const name of Q7_HOSTED) {
  assert.equal(ci.jobs[name]["runs-on"], UNROUTED, `${name}: GitHub's runners until it passes Q7`);
  assert.ok(!spec.jobs.includes(name), `${name}: not on the runner list until it passes Q7`);
}
assert.ok(!spec.jobs.includes("wasm-publish") && !spec.jobs.includes("wasm-pins") && !spec.jobs.includes("webkit") && !spec.jobs.includes("engine-cpython") && !spec.jobs.includes("records") && !spec.jobs.includes("engine-native") && !spec.jobs.includes("core-api-surface") && !spec.jobs.includes("core-api-stamp") && !spec.jobs.includes("nightly-red") && !spec.jobs.includes("cloud-core") && !spec.jobs.includes("magma-gates") && !spec.jobs.includes("size-totals") && NEWEST.every((j) => !spec.jobs.includes(j)) && spec.jobs.length === Object.keys(ci.jobs).length - 14 - NEWEST.length - Q7_HOSTED.length);
// (master's Core API stamp, as wasm-modules and wasm-pins on master's push: GitHub's runner, never the pool)
for (const name of ["core-api-surface", "core-api-stamp"]) assert.equal(ci.jobs[name]["runs-on"], "ubuntu-24.04", `${name}: GitHub's runner`);
// (newest-wins on master, #5763: each shared-group stage needs a newest-* guard (GitHub's runner, contents: read, no
// secret) and runs only when it says newest; a non-push event is always newest.  newest-publish and newest-stamp say
// newest when master's head is this commit; newest-pins when it has this commit's wasm source (Dec 9 2026, below))
assert.deepEqual(ci.permissions, { contents: "read" }, "ci.yml: the workflow's explicit contents: read");
n++;
for (const [guard, jobs] of [["newest-publish", ["wasm-publish", "core-api-surface"]], ["newest-pins", ["wasm-pins"]], ["newest-stamp", ["core-api-stamp"]]]) {
  const g = ci.jobs[guard];
  assert.equal(g["runs-on"], "ubuntu-24.04", `${guard}: GitHub's runner`);
  assert.equal(g.permissions, undefined, `${guard}: no token override (the workflow's contents: read)`);
  assert.ok(!/secrets\./.test(JSON.stringify(g)) && !g.environment, `${guard}: no secret, no environment`);
  assert.match(g.steps.at(-1).run, /if \[ "\$EVENT" != push \]; then echo "newest=true"/);
  assert.match(g.steps.at(-1).run, /if ! \[\[ "\$now" =~ \^\[0-9a-f\]\{40\}\$ \]\]; then echo "newest=true" >> "\$GITHUB_OUTPUT"; echo "::warning::/);
  if (guard === "newest-pins") assert.match(g.steps.at(-1).run, /elif node scripts\/master-newest\.mjs same-source "\$now" "\$GITHUB_SHA"; then echo "newest=true" >> "\$GITHUB_OUTPUT"\n\s*else echo "newest=false"/);
  else assert.match(g.steps.at(-1).run, /if \[ "\$now" = "\$GITHUB_SHA" \]; then echo "newest=true" >> "\$GITHUB_OUTPUT"\n\s*else echo "newest=false"/);
  for (const j of jobs) {
    assert.ok([].concat(ci.jobs[j].needs).includes(guard), `${j} needs ${guard}`);
    assert.match(String(ci.jobs[j].if), new RegExp(`needs\\.${guard}\\.outputs\\.newest == 'true'`), `${j} runs only when ${guard} says newest`);
    // (#5763 round 2: the job's group is its run's own, never cancelling: no other run's job can cancel or replace it)
    assert.equal(String(ci.jobs[j].concurrency?.group), `${j}-\${{ github.run_id }}`, `${j}: its run's own group`);
    assert.equal(String(ci.jobs[j].concurrency?.["cancel-in-progress"]), "false", `${j}: never cancelling`);
  }
  // (the guard's script, run against a fake gh: newest only when the head reads as another commit; a failed or odd
  // lookup, as a 503, is newest (publish, as master did); a non-push event is newest)
  if (guard !== "newest-pins") {
    const script = g.steps.at(-1).run;
    const d = mkdtempSync(join(tmpdir(), "newest-guard-"));
    try {
      mkdirSync(join(d, "bin"));
      for (const [what, ghScript, event, want] of [
        ["the head is this commit", `echo ${"a".repeat(40)}`, "push", "newest=true"],
        ["the head is another commit", `echo ${"b".repeat(40)}`, "push", "newest=false"],
        ["a 503 on the lookup", "echo 'HTTP 503: Service Unavailable' >&2; exit 1", "push", "newest=true"],
        ["an odd answer", "echo null", "push", "newest=true"],
        ["a dispatch", "exit 1", "workflow_dispatch", "newest=true"],
      ]) {
        writeFileSync(join(d, "bin/gh"), `#!/bin/bash\n${ghScript}\n`, { mode: 0o755 });
        const out = join(d, "out");
        writeFileSync(out, "");
        const r = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: `${join(d, "bin")}:${process.env.PATH}`, EVENT: event, GITHUB_SHA: "a".repeat(40), GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: out } });
        assert.equal(r.status, 0, `${guard}, ${what}: ${r.stderr}`);
        assert.equal(readFileSync(out, "utf8").trim(), want, `${guard}, ${what}`);
        n++;
      }
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  }
  n += 4;
}
// (newest-pins: this run's commit checked out (the pinned checkout, no credential kept) and node, before the guard; no
// other step.  Its script, run in a scratch repository whose origin is a local bare one, against a fake gh: newest when
// master's head is this commit or another with this commit's wasm source (fetched from origin when missing here), not
// when the head has another source or can't be fetched; a failed or odd lookup is newest (as master did); a non-push
// event is newest)
{
  const g = ci.jobs["newest-pins"];
  assert.equal(g.steps.length, 3, "newest-pins: checkout, node, the guard");
  assert.equal(g.steps[0].uses, "actions/checkout@11d5960a326750d5838078e36cf38b85af677262", "newest-pins: the pinned checkout");
  assert.deepEqual(g.steps[0].with, { ref: "${{ github.sha }}", "fetch-depth": 1, "persist-credentials": false }, "newest-pins: this run's commit, no credential kept");
  assert.equal(g.steps[1].uses, "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020", "newest-pins: the pinned setup-node");
  assert.deepEqual(g.steps[1].with, { "node-version-file": ".node-version" });
  assert.deepEqual(Object.keys(g.steps[2].env).sort(), ["EVENT", "GH_TOKEN"]);
  assert.equal(g.steps[2].env.GH_TOKEN, "${{ github.token }}", "newest-pins: the workflow's own token");
  assert.equal(g.steps[2].id, "head");
  n += 7;
  const script = g.steps[2].run.replace("node scripts/master-newest.mjs", `node ${JSON.stringify(join(root, "scripts", "master-newest.mjs"))}`);
  assert.notEqual(script, g.steps[2].run);
  const d = mkdtempSync(join(tmpdir(), "newest-pins-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  try {
    const R = join(d, "origin.git"), W = join(d, "work"), C = join(d, "checkout");
    const g0 = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env }).trim();
    execFileSync("git", ["init", "-q", "--bare", "-b", "master", R]);
    mkdirSync(join(W, "engine"), { recursive: true });
    mkdirSync(join(W, "wasm"));
    g0(W, "init", "-q", "-b", "master");
    const commit = (file, text, msg) => { writeFileSync(join(W, file), text); g0(W, "add", "-A"); g0(W, "commit", "-qm", msg); g0(W, "push", "-q", R, "HEAD:refs/heads/master"); return g0(W, "rev-parse", "HEAD"); };
    const sha = commit("engine/lib.rs", "fn f() {}\n", "this run's commit");
    const sameSrc = commit("README.md", "outside the source\n", "a merge outside the wasm source");
    const pin = commit("wasm/pins.json", "{}\n", "a pin commit");
    const otherSrc = commit("engine/lib.rs", "fn f() { 1; }\n", "a merge that changes the wasm source");
    // (the checkout: this run's commit, one deep, as actions/checkout leaves it: the later commits aren't here)
    // (fetched by its sha, as GitHub allows and actions/checkout does)
    g0(R, "config", "uploadpack.allowAnySHA1InWant", "true");
    mkdirSync(C);
    g0(C, "init", "-q");
    g0(C, "remote", "add", "origin", `file://${R}`);
    g0(C, "fetch", "-q", "--no-tags", "--depth=1", "origin", sha);
    g0(C, "checkout", "-q", "--detach", sha);
    assert.ok(g0(C, "cat-file", "-t", sha) === "commit" && spawnSync("git", ["-C", C, "cat-file", "-e", `${sameSrc}^{commit}`]).status !== 0, "newest-pins: the scratch checkout lacks master's later commits");
    mkdirSync(join(d, "bin"));
    for (const [what, ghScript, event, want] of [
      ["the head is this commit", `echo ${sha}`, "push", "newest=true"],
      ["the head is another commit with this source (fetched)", `echo ${sameSrc}`, "push", "newest=true"],
      ["the head is a pin commit on this source", `echo ${pin}`, "push", "newest=true"],
      ["the head has another source", `echo ${otherSrc}`, "push", "newest=false"],
      ["the head can't be fetched", `echo ${"b".repeat(40)}`, "push", "newest=false"],
      ["a 503 on the lookup", "echo 'HTTP 503: Service Unavailable' >&2; exit 1", "push", "newest=true"],
      ["an odd answer", "echo null", "push", "newest=true"],
      ["a dispatch", "exit 1", "workflow_dispatch", "newest=true"],
    ]) {
      writeFileSync(join(d, "bin/gh"), `#!/bin/bash\n${ghScript}\n`, { mode: 0o755 });
      const out = join(d, "out");
      writeFileSync(out, "");
      const r = spawnSync("bash", ["-e", "-c", script], { cwd: C, encoding: "utf8", env: { ...env, PATH: `${join(d, "bin")}:${process.env.PATH}`, EVENT: event, GITHUB_SHA: sha, GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: out } });
      assert.equal(r.status, 0, `newest-pins, ${what}: ${r.stderr}`);
      assert.equal(readFileSync(out, "utf8").trim(), want, `newest-pins, ${what}`);
      if (what === "a 503 on the lookup") assert.match(r.stdout, /::warning::master's head can't be read/);
      n++;
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
// (nightly-red writes an issue: GitHub's runner, never the pool)
assert.equal(ci.jobs["nightly-red"]["runs-on"], "ubuntu-24.04");
n += 11 + Q7_HOSTED.length;
// (the pinned bytes are what master's push builds, publishes and commits, so that push never moves those three jobs to
// the pool, whatever the variables: design/wasm-artifacts.md section 13; the SEC review of #2473, P2)
const masterPush = { event_name: "push", ref: "refs/heads/master" };
for (const name of ["wasm-modules", "wasm-publish", "wasm-pins"]) {
  for (const vars of [{ SB_CI_RUNNER: "sagebrush-ci" }, { CI_RUNNER: "self-hosted" }, { SB_CI_RUNNER: "sagebrush-ci", CI_RUNNER: "self-hosted" }]) {
    assert.equal(runner(String(ci.jobs[name]["runs-on"]), { ...masterPush, vars }), "ubuntu-24.04", `${name}: a push to master runs on GitHub's runner, never the pool (${JSON.stringify(vars)})`);
    n++;
  }
}
// (a fork's master push, which publishes nothing, still follows CI_RUNNER, as every job of a fork does)
assert.equal(runner(String(ci.jobs["wasm-modules"]["runs-on"]), { ...masterPush, repository: "someone/sagebrush", vars: { CI_RUNNER: "fork-runner" } }), "fork-runner");
n++;
// (the coordinator's invariant, Dec 12 2026: no batch/* path resolves to a hosted label.  For every routed job of
//  ci.yml and app.yml, every pull request of this repository whose head branch starts with batch/, and every
//  combination of the four runner variables, each empty, a self-hosted label or one of GitHub's: never GitHub's runner;
//  but for a shard named in github_shards, checked above)
{
  const appWf = parse(join(dir, "app.yml"));
  const routedJobs = [
    ...spec.jobs.map((name) => [`ci.yml ${name}`, String(ci.jobs[name]["runs-on"])]),
    ...spec.workflows[".github/workflows/app.yml"].jobs.map((name) => [`app.yml ${name}`, String(appWf.jobs[name]["runs-on"])]),
  ];
  assert.ok(routedJobs.length > spec.jobs.length && routedJobs.every(([, on]) => on.includes("startsWith(github.head_ref, 'batch/')")), "every routed job has the train clause");
  const trains = ["batch/auto-1212-0744", "batch/auto-1212-0744-fast", "batch/train-r-6", "batch/x"].flatMap((head_ref) =>
    ["sagemathinc/sagebrush", "SageMathInc/Sagebrush"].map((head_repo) => ({ event_name: "pull_request", ref: "refs/pull/1/merge", head_repo, head_ref })));
  const VALUES = ["", "sagebrush-spot", "ubuntu-24.04", "ubuntu-latest"];
  for (const [what, on] of routedJobs) for (const ev of trains) {
    for (const a of VALUES) for (const b of VALUES) for (const c of VALUES) for (const d of VALUES) {
      // (checks and web-browser hold the invariant under their switch, SB_CI_Q7_SPOT == 'on'; off, they are GitHub's by design)
      const q7 = Q7_SPOT.some((j) => what === `ci.yml ${j}`) ? { SB_CI_Q7_SPOT: "on" } : {};
      const vars = { SB_CI_RUNNER: a, SB_CI_RUNNER_PR: b, SB_CI_RUNNER_APP: c, CI_RUNNER: d, ...q7 };
      const got = runner(on, { ...ev, vars });
      assert.ok(!/^(ubuntu|windows|macos)-/.test(got), `${what}, ${ev.head_ref} (${ev.head_repo}), ${JSON.stringify(vars)}: a train on GitHub's ${got}`);
      assert.equal(got, "sagebrush-spot-pr", `${what}, ${ev.head_ref}: the PR pool`);
    }
    n++;
  }
}
// (the coordinator's invariant, Dec 12 2026, issue 13154: no fork's pull request reaches a self-hosted runner.  For
//  every routed job of ci.yml and app.yml, and every job of any workflow whose runs-on names vars.CI_RUNNER (routed or
//  not), every pull_request and pull_request_target whose head repository isn't this one (another owner's, a
//  lookalike, a deleted fork's null), and every combination of the four runner variables, each empty, a self-hosted
//  label or GitHub's: exactly GitHub's label, ubuntu-latest for app.yml's routed jobs, ubuntu-24.04 for every other)
// (Codex on #13157, round 1: runs-on read as structure, not String(): a mapping (labels:, group:) or a list stringifies
//  to "[object Object]" or a bare join and hid its expression; and the variable named by index too, vars['CI_RUNNER']
//  or vars["CI_RUNNER"] (escaped inside JSON, as a matrix's strategy is read), any case and spacing)
const runsOnText = (r) => (typeof r === "string" ? r : r == null ? "" : JSON.stringify(r));
const NAMES_CI_RUNNER = /\bvars\s*(?:\.\s*CI_RUNNER\b|\[\s*\\?['"]\s*CI_RUNNER\s*\\?['"]\s*\])/i;
for (const [text, want] of [
  ["${{ vars.CI_RUNNER || 'ubuntu-24.04' }}", true], ["${{ vars['CI_RUNNER'] || 'ubuntu-24.04' }}", true],
  ["${{ vars[\"ci_runner\"] || 'ubuntu-24.04' }}", true], ["${{ vars [ 'CI_RUNNER' ] }}", true],
  [runsOnText({ labels: "${{ vars.CI_RUNNER || 'ubuntu-24.04' }}" }), true], [runsOnText({ group: "x", labels: ["${{ vars['CI_RUNNER'] }}"] }), true],
  [JSON.stringify({ matrix: { os: ["${{ vars[\"CI_RUNNER\"] }}"] } }), true],
  ["${{ vars.CI_RUNNER_X || 'ubuntu-24.04' }}", false], ["${{ vars.SB_CI_RUNNER }}", false], ["${{ vars['SB_CI_RUNNER_PR'] }}", false], ["ubuntu-24.04", false],
]) assert.equal(NAMES_CI_RUNNER.test(text), want, `NAMES_CI_RUNNER on ${text}`);
{
  const appWf = parse(join(dir, "app.yml"));
  const routedJobs = [
    ...spec.jobs.map((name) => [`ci.yml ${name}`, String(ci.jobs[name]["runs-on"]), "ubuntu-24.04"]),
    ...spec.workflows[".github/workflows/app.yml"].jobs.map((name) => [`app.yml ${name}`, String(appWf.jobs[name]["runs-on"]), "ubuntu-latest"]),
  ];
  assert.ok(spec.jobs.every((name) => String(ci.jobs[name]["runs-on"]).includes("github.event.pull_request.head.repo.full_name != github.repository && 'ubuntu-24.04' || vars.CI_RUNNER")), "every routed ci.yml job has the fork clause before CI_RUNNER");
  // (every job of every workflow whose runs-on names vars.CI_RUNNER, in any case: GitHub's variable names aren't
  //  case-sensitive; none may pick its runner from a matrix that names it, where the evaluation below wouldn't see it)
  const seen = new Set(routedJobs.map(([what]) => what));
  let unrouted = 0;
  // (a workflow only a person or the clock starts, workflow_dispatch and schedule, never runs for a fork's event, so its
  //  CI_RUNNER jobs stay as they were: cloud-dev.yml and install-timing.yml.  Pinned here: a further trigger, a pull
  //  request or a workflow_call that would inherit one, puts them back under the clause)
  const PERSON_OR_CLOCK = { "cloud-dev.yml": ["workflow_dispatch"], "install-timing.yml": ["schedule", "workflow_dispatch"] };
  let left = 0, excepted = 0;
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const parsed = parse(join(dir, file));
    const wfJobs = parsed.jobs ?? {};
    const triggers = Object.keys(parsed.on ?? parsed.true ?? {}).sort();
    for (const [name, job] of Object.entries(wfJobs)) {
      const on = runsOnText(job["runs-on"]);
      if (/\bmatrix\b/.test(on)) assert.ok(!NAMES_CI_RUNNER.test(JSON.stringify(job.strategy ?? {})), `${file} ${name}: a matrix runner that names CI_RUNNER`);
      if (!NAMES_CI_RUNNER.test(on) || seen.has(`${file} ${name}`)) continue;
      if (PERSON_OR_CLOCK[file]) {
        assert.deepEqual(triggers, PERSON_OR_CLOCK[file], `${file}: started only by a person or the clock, so ${name} needs no fork clause`);
        assert.equal(on, "${{ vars.CI_RUNNER || 'ubuntu-24.04' }}", `${file} ${name}`);
        left++;
        continue;
      }
      // (no exceptions: every job that names CI_RUNNER in a workflow a pull request can start carries the fork clause,
      //  cloud-selfhost.yml's compare included since #15952)
      assert.equal(on, UNROUTED, `${file} ${name}: names CI_RUNNER, so it carries the fork clause, exactly`);
      routedJobs.push([`${file} ${name}`, on, "ubuntu-24.04"]);
      unrouted++;
    }
  }
  // (ci.yml's 6 off the lists, optional.yml's packages, sync-slowed.yml's job and cloud-selfhost.yml's compare;
  //  checks and web-browser moved to the Q7 rule on master, which carries the fork clause too and is checked above)
  assert.ok(unrouted >= 9 && excepted === 0 && left === 4, `the unrouted CI_RUNNER jobs: ${unrouted}, and ${left} started only by a person or the clock`);
  for (const name of ["webkit", "engine-cpython", "records", "engine-native", ...Q7_HOSTED]) assert.ok(!spec.jobs.includes(name), `${name}: off the runner list`);
  const forks = ["pull_request", "pull_request_target"].flatMap((event_name) =>
    ["someone/sagebrush", "sagemathinc/sagebrush-x", "sagemathinc/sagebrus", "sagemathinc-x/sagebrush", null].flatMap((head_repo) =>
      ["feature", "batch/auto-1212-0744", "lane/x"].map((head_ref) => ({ event_name, ref: event_name === "pull_request" ? "refs/pull/1/merge" : "refs/heads/master", head_repo, head_ref }))));
  const VALUES = ["", "sagebrush-spot", "sagebrush-spot-pr", "ubuntu-24.04"];
  for (const [what, on, hostedLabel] of routedJobs) for (const ev of forks) {
    for (const a of VALUES) for (const b of VALUES) for (const c of VALUES) for (const d of VALUES) {
      const vars = { SB_CI_RUNNER: a, SB_CI_RUNNER_PR: b, SB_CI_RUNNER_APP: c, CI_RUNNER: d, SB_CI_Q7_SPOT: "on", SB_CI_Q7_PR_SPOT: "on" };
      const got = runner(on, { ...ev, vars });
      assert.ok(!/^sagebrush-/.test(got) && /^(ubuntu|windows|macos)-/.test(got), `${what}, ${ev.event_name} from ${ev.head_repo} (${ev.head_ref}), ${JSON.stringify(vars)}: a fork on the non-hosted ${got}`);
      assert.equal(got, hostedLabel, `${what}, ${ev.event_name} from ${ev.head_repo}, ${JSON.stringify(vars)}: GitHub's label`);
    }
    n++;
  }
}
// (the Rust toolchain: every dtolnay/rust-toolchain step in ci.yml names engine/rust-toolchain.toml's channel, so none
//  installs an unpinned "stable" (the runners hold only that toolchain, read-only); and no Swatinem/rust-cache step
//  restores a cached ${CARGO_HOME}/bin onto PATH, SEC Nov 28 2026)
const channel = /^channel = "([^"]+)"$/m.exec(readFileSync(join(root, "engine", "rust-toolchain.toml"), "utf8"))[1];
const steps = Object.values(ci.jobs).flatMap((job) => job.steps ?? []);
const toolchains = steps.filter((s) => String(s.uses ?? "").startsWith("dtolnay/rust-toolchain@"));
const caches = steps.filter((s) => String(s.uses ?? "").startsWith("Swatinem/rust-cache@"));
assert.ok(toolchains.length > 0 && caches.length > 0);
for (const s of toolchains) assert.equal(s.with?.toolchain, channel, `a dtolnay/rust-toolchain step names ${channel}`);
for (const s of caches) assert.equal(s.with?.["cache-bin"], false, "a Swatinem/rust-cache step sets cache-bin: false");
n += toolchains.length + caches.length;
// (size-gate's merge-queue label read fails closed: a missing gh, or a failed labels call, is an error, never "no label")
const labelStep = ci.jobs["size-gate"].steps.find((s) => String(s.run ?? "").includes("issues/$n/labels")).run;
assert.match(labelStep, /command -v gh > \/dev\/null \|\| \{ echo "::error::[^"]*"; exit 1; \}/, "size-gate: no gh is an error");
assert.match(labelStep, /labels=\$\(gh api "repos\/\$GITHUB_REPOSITORY\/issues\/\$n\/labels" --jq '\[\.\[\]\.name\]'\) \|\| \{ echo "::error::[^"]*"; exit 1; \}/, "size-gate: a failed labels call is an error");
assert.ok(!/gh api[^\n]*\| *jq -e/.test(labelStep), "size-gate: gh's output isn't piped straight into the test (a failed call would read as no label)");
n += 3;
// (the concurrency groups of ci.yml and app.yml: GitHub keeps one pending run per group and cancels the older pending
// run whatever cancel-in-progress says, so each push to a track/* branch has a group of its own, named by its run; every
// other event's group is what it was before, and no other event's group can be a track push's)
function group(template, ctx) {
  const c = { event_name: "push", ref: "refs/heads/master", sha: "a".repeat(40), run_id: 1000, pr: undefined, ...ctx };
  return template.replace(/\$\{\{\s*([\s\S]*?)\s*\}\}/g, (_, body) => {
    const strings = [];
    let e = body.replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'")) - 1}__`);
    e = e.replace(/github\.event\.pull_request\.number/g, "c.pr").replace(/github\.(event_name|ref|sha|run_id)\b/g, (_, k) => `c.${k}`).replace(/\bstartsWith\(/g, "sw(").replace(/\bformat\(/g, "fmt(");
    if (/\b(?!c\b|sw\b|fmt\b)[A-Za-z_]\w*\s*[.(]/.test(e.replace(/\bc\.(event_name|ref|sha|run_id|pr)\b/g, ""))) throw new Error(`an expression this evaluator doesn't model: ${body}`);
    e = e.replace(/__S(\d+)__/g, (_, i) => JSON.stringify(strings[Number(i)]));
    const sw = (a, b) => String(a ?? "").toLowerCase().startsWith(String(b).toLowerCase());
    const fmt = (f, ...a) => f.replace(/\{(\d+)\}/g, (_, i) => String(a[Number(i)] ?? ""));
    const v = Function("c", "sw", "fmt", `return (${e});`)(c, sw, fmt);
    return v === undefined || v === null || v === false ? "" : String(v);
  });
}
const app = parse(join(dir, "app.yml"));
const G = { ci: String(ci.concurrency.group), app: String(app.concurrency.group) };
const GROUP_EVENTS = [
  [{ event_name: "pull_request", ref: "refs/pull/7/merge", pr: 7 }, { ci: "ci-7-pr", app: "app-7" }],
  [{ event_name: "merge_group", ref: "refs/heads/gh-readonly-queue/master/pr-7-abc" }, { ci: "ci-refs/heads/gh-readonly-queue/master/pr-7-abc-merge_group", app: "app-refs/heads/gh-readonly-queue/master/pr-7-abc" }],
  [{ event_name: "push", ref: "refs/heads/master", run_id: 4343 }, { ci: "ci-master-push-4343", app: "app-refs/heads/master" }],
  [{ event_name: "push", ref: "refs/heads/feature" }, { ci: "ci-refs/heads/feature-push", app: "app-refs/heads/feature" }],
  [{ event_name: "push", ref: "refs/tags/app-v0.9.0" }, { ci: "ci-refs/tags/app-v0.9.0-push", app: "app-refs/tags/app-v0.9.0" }],
  [{ event_name: "schedule", ref: "refs/heads/master" }, { ci: "ci-refs/heads/master-schedule", app: "app-nightly" }],
  [{ event_name: "workflow_dispatch", ref: "refs/heads/track/r" }, { ci: `ci-refs/heads/track/r-workflow_dispatch-${"a".repeat(40)}`, app: "app-refs/heads/track/r" }],
  [{ event_name: "push", ref: "refs/heads/track/r", run_id: 4242 }, { ci: "ci-track-push-4242", app: "app-track-push-4242" }],
];
for (const [ctx, want] of GROUP_EVENTS) {
  for (const w of ["ci", "app"]) {
    assert.equal(group(G[w], ctx), want[w], `${w}: the group of ${JSON.stringify(ctx)}`);
    // (only a track push's group depends on its run; only a dispatch's on its commit, in ci.yml)
    // (and in ci.yml a master push's: under batch merging every batch's run must finish, Dec 7)
    const track = ctx.event_name === "push" && (ctx.ref.startsWith("refs/heads/track/") || (w === "ci" && ctx.ref === "refs/heads/master"));
    const other = group(G[w], { ...ctx, run_id: 9999, sha: "b".repeat(40) });
    if (track) assert.notEqual(other, want[w], `${w}: two track (or ci.yml master) pushes never share a group`);
    else assert.equal(other === want[w], !(w === "ci" && ctx.event_name === "workflow_dispatch"), `${w}: ${ctx.event_name} groups as before`);
    n += 2;
  }
}
// (the same commit pushed to a track twice, A B A, and a branch named like a track push's group: still apart)
for (const w of ["ci", "app"]) {
  const push = (run_id, sha) => group(G[w], { event_name: "push", ref: "refs/heads/track/r", run_id, sha });
  assert.notEqual(push(1, "a".repeat(40)), push(3, "a".repeat(40)), `${w}: the same commit pushed twice, two groups`);
  for (const event_name of ["workflow_dispatch", "push", "schedule", "merge_group"]) {
    for (const ref of ["refs/heads/track/r-push-1", "refs/heads/track-push-1", "refs/heads/track/r-track-push-1"]) {
      assert.notEqual(group(G[w], { event_name, ref, run_id: 2 }), push(1, "a".repeat(40)), `${w}: ${event_name} on ${ref} never joins a track push's group`);
      n++;
    }
  }
  assert.ok(group(G[w], { event_name: "push", ref: "refs/heads/track/r" }).startsWith(`${w}-track-push-`));
  // (no other event, nor a branch named like it, joins a master push's group in ci.yml)
  if (w === "ci") {
    const mp = group(G.ci, { event_name: "push", ref: "refs/heads/master", run_id: 1 });
    assert.equal(mp, "ci-master-push-1");
    for (const event_name of ["workflow_dispatch", "push", "schedule", "merge_group"]) for (const ref of ["refs/heads/master-push-1", "refs/heads/track/master-push-1", "refs/heads/master"]) {
      if (event_name === "push" && ref === "refs/heads/master") continue;
      assert.notEqual(group(G.ci, { event_name, ref, run_id: 1 }), mp, `ci: ${event_name} on ${ref} never joins a master push's group`);
      n++;
    }
  }
  n += 2;
}
// (cancel-in-progress is unchanged: never on master or a track)
for (const w of ["ci", "app"]) {
  assert.equal(String((w === "ci" ? ci : app).concurrency["cancel-in-progress"]), "${{ github.ref != 'refs/heads/master' && !startsWith(github.ref, 'refs/heads/track/') }}");
  n++;
}
// ---- node-tests' shards, every file in exactly one: the matrix is the changes job's list alone (nothing included or
// excluded), a full run's list is 1..N, and the step's name and its one --shard are over the same N, which is also the
// planner's (scripts/node-test-shards.mjs SHARDS).  Checked here, in checks, not only by a Node test
// (test/ci-paths.test.ts): that is itself one shard's file, so a wrong N (/8) or a short list ([1, 2]) can leave it out
// of the run, among the files it would have missed.
{
  const job = ci.jobs["node-tests"];
  assert.deepEqual(job.strategy.matrix, { shard: "${{ fromJSON(needs.changes.outputs.node_tests_shards) }}" }, "node-tests' matrix is the changes job's shard list alone, with no include or exclude");
  assert.equal(ci.jobs.changes.outputs.node_tests_shards, "${{ steps.paths.outputs.node_tests_shards }}", "the changes job passes ci-paths' shard list on");
  const env = { ...process.env, GITHUB_EVENT_NAME: "merge_group", GITHUB_REF: "refs/heads/gh-readonly-queue/master/pr-1-x", CI_PATHS_FILES: "/dev/null", CI_PATHS_PINS: "current" };
  for (const k of ["CI_PR_LABELS", "CI_PR_FAST_FILE", "GITHUB_BASE_REF", "GITHUB_HEAD_REF", "GITHUB_REF_NAME", "GITHUB_OUTPUT"]) delete env[k];
  const out = execFileSync(process.execPath, [join(root, "scripts", "ci-paths.mjs")], { cwd: root, encoding: "utf8", env, stdio: "pipe" });
  const all = Array.from({ length: SHARDS }, (_, i) => i + 1);
  assert.deepEqual(JSON.parse(/^node_tests_shards=(.*)$/m.exec(out)[1]), all, `a merge group runs node-tests' shards 1..${SHARDS}`);
  const steps = job.steps.filter((s) => /quarantine\.mjs run\b|--(test-)?shard\b/.test(s.run ?? ""));
  assert.deepEqual(steps.map((s) => s.name), [`Node tests, shard \${{ matrix.shard }}/${SHARDS}`], "node-tests has one test step, named over the same N");
  assert.deepEqual([...steps[0].run.matchAll(/--(?:test-)?shard[= ](\$\{\{[^}]*\}\}\S*|\S+)/g)].map((m) => m[1]), [`\${{ matrix.shard }}/${SHARDS}`], "the test step's one --shard is over the same N");
  n += 5;
}
// ---- checks' parts: every command and every suite of the job in exactly one.  (A suite's shard left out, or a step for a
// part the matrix doesn't have, also fails scripts/web-tests.mjs check, in the changes job, which no part's loss can skip)
{
  const job = ci.jobs.checks, parts = job.strategy.matrix.part;
  assert.deepEqual(job.strategy, { "fail-fast": false, matrix: { part: ["host-1", "host-2", "host-3", "site-1", "site-2"] } }, "checks: its parts, nothing included or excluded, none cancelling another");
  assert.ok(job["continue-on-error"] === undefined && job.steps.every((s) => s["continue-on-error"] === undefined), "checks: no part's or step's failure is let pass");
  // (each step is every part's, the setup, or one part's; the schedule's alarm is one part's too)
  const own = job.steps.flatMap((s) => {
    if (s.if === undefined) { assert.ok(s.uses || s.name === STALL_GUARD || ["scripts/ci-cpus.sh", "pnpm install --frozen-lockfile", "pnpm run build"].includes(s.run), `checks: a step for every part is setup: ${s.name ?? s.run}`); return []; }
    const m = /^(?:\$\{\{ !cancelled\(\) && github\.event_name == 'schedule' && )?matrix\.part == '([a-z0-9-]+)'(?: \}\})?$/.exec(s.if);
    assert.ok(m && parts.includes(m[1]), `checks: a step's part: ${s.if}`);
    return [[m[1], s]];
  });
  assert.deepEqual([...new Set(own.map(([p]) => p))].sort(), [...parts].sort(), "checks: every part has a step of its own");
  // (the commands that aren't suites, pinned here and not read from the workflow, so a deleted one is seen: adding, changing
  //  or removing one is a line here too.  The builds, by part: a part without one would leave its suites less to check)
  const COMMANDS = String.raw`
    SAGEBRUSH_HARDENED=0 node scripts/quarantine.mjs run -- node --test --test-timeout=300000 --test-concurrency="$SAGEBRUSH_CPUS" --files dist/test/security.test.js
    node scripts/bench-ff-limits.mjs
    node scripts/check-export-size.mjs
    git diff --exit-code web/js-dependencies.json
    node build/cli/pyjs.cjs --licenses | grep -q "JavaScript packages in the notebook page"
    node scripts/offline-size-gate.mjs --check
    node scripts/third-party-notices.mjs --check
    node scripts/packages.mjs --check
    node scripts/core-api-surface.mjs --check
    git diff --quiet HEAD^1 HEAD -- core-api-surface.json src/pkgset.ts || git fetch -q --no-tags $([ "$(git rev-parse --is-shallow-repository)" = true ] && echo --unshallow) origin +refs/heads/master:refs/remotes/origin/master
    node scripts/core-api-surface.mjs --verify-stamp
    node dist/src/cli.js engine/py/test_matrix_checks.py
    node dist/src/cli.js engine/py/test_sage_colors.py
    node scripts/size-budget.mjs --check
    node scripts/heap-budget.mjs --check
    python3 scripts/sage_names.py --check
    python3 test/sage_shim_index.py
    node scripts/pypi-import.mjs --check
    node scripts/tzdata-import.mjs --check
    node dist/src/cli.js engine/py/test_series_ops.py
    node dist/src/cli.js engine/py/test_poly_mul.py
    scripts/sync-python-package.sh --check
    node scripts/gen-viewer3d.mjs --check
    node cdn/build.mjs --check
    node scripts/check-engine-module.mjs --self-test
    node scripts/check-engine-module.mjs wasm/sagebrush-engine.wasm
    node scripts/board-format-schema.mjs --check
    node scripts/architecture-article.mjs --check
    mermaid_src="$(mktemp -d "$\{RUNNER_TEMP}/sagebrush-mermaid-src.XXXXXX")"
    mermaid_npm="$(mktemp -d "$\{RUNNER_TEMP}/sagebrush-mermaid-npm.XXXXXX")"
    trap 'rm -rf "$mermaid_src" "$mermaid_npm"' EXIT
    git clone -q --depth 1 --branch mermaid@12.1.0 --filter=blob:none --sparse https://github.com/mermaid-js/mermaid.git "$mermaid_src"
    git -C "$mermaid_src" sparse-checkout set e2e packages/mermaid/src/docs/syntax
    (cd "$mermaid_npm" && npm init -y >/dev/null && npm i --no-audit --no-fund mermaid@12.1.0 >/dev/null)
    MIN_SAME=0.97 CHROME=google-chrome node web/board/test-mermaid.mjs "$mermaid_npm" "$mermaid_src/e2e" "$mermaid_src/packages/mermaid/src/docs/syntax/flowchart.md"
    python3 -m pip install nbclient==0.11.0
    python3 bench/notebooks/test_score.py
    git fetch --quiet --unshallow origin master || git fetch --quiet origin master
    node scripts/wasm-pins.mjs --pending-age --max-hours 24
  `.split("\n").map((l) => l.trim().replaceAll("$\\{", "${")).filter(Boolean);
  const CLI = "node scripts/build-cli.mjs", SITE = "bun web/build.ts", APP = "node app/build-frontend.mjs";
  const BUILDS = { "host-1": [CLI, SITE, CLI], "host-2": [CLI], "host-3": [CLI, SITE, CLI], "site-1": [CLI, SITE, CLI, APP], "site-2": [CLI, SITE, CLI, APP] };
  const linesOf = (steps) => steps.flatMap(([, s]) => (s.run ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));
  const isBuild = (l) => [CLI, SITE, APP].includes(l), SUITES = /^node scripts\/web-tests\.mjs run (\S+)(?: --shard ["']?([^\s"']+)["']?)?$/;
  const commandsOf = (steps) => linesOf(steps).filter((l) => !isBuild(l) && !SUITES.test(l));
  // (each pinned command once, and no other: missing, or repeated or unknown)
  const amiss = (steps) => {
    const left = [...COMMANDS], extra = commandsOf(steps).filter((l) => { const i = left.indexOf(l); if (i >= 0) left.splice(i, 1); return i < 0; });
    return { missing: left, extra };
  };
  assert.deepEqual(amiss(own), { missing: [], extra: [] }, "checks: every pinned command in exactly one part, and no other");
  // (controls: one deleted, and one in a second part)
  const EXPORT = "node scripts/check-export-size.mjs";
  assert.deepEqual(amiss(own.map(([p, s]) => [p, { ...s, run: s.run?.replace(`${EXPORT}\n`, "") }])), { missing: [EXPORT], extra: [] }, "control: a deleted command is missing");
  assert.deepEqual(amiss([...own, ["host-2", { run: EXPORT }]]), { missing: [], extra: [EXPORT] }, "control: a command in two parts is refused");
  for (const p of parts) assert.deepEqual(linesOf(own.filter(([q]) => q === p)).filter(isBuild), BUILDS[p], `checks (${p}): its builds, in order`);
  const plan = (...a) => execFileSync(process.execPath, [join(root, "scripts", "web-tests.mjs"), "plan", ...a], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const runs = linesOf(own).map((l) => SUITES.exec(l)).filter(Boolean);
  assert.deepEqual(runs.flatMap(([, t, k]) => plan(t, ...(k ? ["--shard", k] : []))).sort(), plan().filter((l) => l.startsWith("checks.")).sort(), "checks: every suite of its targets, each in one part");
  // (ci: red when a part failed or was cancelled, which is what the matrix's result then is; green only past it)
  assert.ok(ci.jobs.ci.needs.includes("checks") && ci.jobs.ci.if.startsWith("always()"), "ci waits for every part, and always runs");
  const last = ci.jobs.ci.steps.find((s) => s.env?.RESULTS);
  assert.match(last.env.RESULTS, /\$\{\{ needs\.checks\.result \}\}/, "ci reads checks' result");
  for (const [result, code] of [["success", 0], ["failure", 1], ["cancelled", 1]])
    assert.equal(spawnSync("bash", ["-e", "-c", last.run], { env: { PATH: process.env.PATH, CHANGES: "success", RESULTS: last.env.RESULTS.replace(/\$\{\{ needs\.checks\.result \}\}/, result).replace(/\$\{\{[^}]*\}\}/g, "success") } }).status, code, `ci, with checks ${result}: exit ${code}`);
  n += 18;
}
// ---- web-hosts' and web-artifacts' parts: every suite of the job in exactly one
for (const [name, onePart] of [["web-hosts", {}], ["web-artifacts", { "web-artifacts.3": "1", "web-artifacts.2": "2" }]]) {
  const job = ci.jobs[name];
  assert.deepEqual(job.strategy, { "fail-fast": false, matrix: { part: [1, 2] } }, `${name}: its parts, nothing included or excluded, none cancelling another`);
  assert.ok(job["continue-on-error"] === undefined && job.steps.every((s) => s["continue-on-error"] === undefined), `${name}: no part's or step's failure is let pass`);
  // (the halves in a step without a condition; a target of the long tier's whole, in one part's own step)
  const runs = job.steps.flatMap((s) => [...(s.run ?? "").matchAll(/^.*web-tests\.mjs.*$/gm)].map((m) => [m[0].trim(), s.if]));
  assert.deepEqual(runs, [[`node scripts/web-tests.mjs run ${name}.1 --shard \${{ matrix.part }}/2`, undefined],
    ...Object.entries(onePart).map(([t, k]) => [`node scripts/web-tests.mjs run ${t}`, `needs.changes.outputs.long == 'true' && matrix.part == '${k}'`])], `${name}: each part runs its own half of the suites`);
  const plan = (...a) => execFileSync(process.execPath, [join(root, "scripts", "web-tests.mjs"), "plan", ...a], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const halves = job.strategy.matrix.part.map((k) => plan(`${name}.1`, "--shard", `${k}/2`));
  assert.ok(halves.every((h) => h.length > 0), `${name}: no part is empty`);
  assert.deepEqual([...halves.flat(), ...Object.keys(onePart).flatMap((t) => plan(t))].sort(), plan().filter((l) => l.startsWith(`${name}.`)).sort(), `${name}: every suite of the job, each in one part`);
  assert.ok(ci.jobs.ci.needs.includes(name) && ci.jobs.ci.steps.some((s) => s.env?.RESULTS?.includes(`\${{ needs.${name}.result }}`)), `ci waits for ${name}'s parts and reads their result`);
  n += 6;
}
// node-tests (with the former engine-node, #3290) runs on every pull request (William, Dec 2 2026): gated on ci-paths'
// node_tests, which the changes job passes on, and evaluated, not only matched
assert.match(ci.jobs["node-tests"].if, /needs\.changes\.outputs\.node_tests == 'true'/, "node-tests: gated on node_tests");
assert.equal(ci.jobs.changes.outputs.node_tests, "${{ steps.paths.outputs.node_tests }}");
n += 2;
const gate = (job, { outputs, results = {} }) => {
  // (a job name with a hyphen, needs.wasm-modules, read as needs["wasm-modules"])
  const expr = ci.jobs[job].if.replace(/^\$\{\{|\}\}$/g, "").replace(/needs\.([a-z0-9]+(?:-[a-z0-9]+)+)/g, 'needs["$1"]');
  // (an output the changes job doesn't set is "" on GitHub, as plan_skip is with path-aware CI off)
  const needs = { changes: { result: "success", outputs: { plan_skip: "", ...outputs } } };
  for (const [k, v] of Object.entries(results)) needs[k] = { result: v };
  // (the expression syntax these gates use: GitHub's ==/!=, &&, ||, !, and three functions; strings compared as strings)
  const f = new Function("needs", "github", "vars", "cancelled", "contains", "fromJSON", `return (${expr});`);
  return f(needs, { repository: "sagemathinc/sagebrush" }, { CI_RUNNER: "" }, () => false, (a, x) => a.includes(x), JSON.parse);
};
// (a docs-only pull request: node and engine_full off, node_tests on; engine-wasm and wasm-modules skipped)
const docsOnly = { node: "false", engine_full: "false", node_tests: "true" };
const skipped = { "wasm-modules": "skipped", "engine-wasm": "skipped" };
assert.equal(gate("node-tests", { outputs: docsOnly, results: skipped }), true, "node-tests: runs on a docs-only pull request");
assert.equal(gate("node-tests", { outputs: { ...docsOnly, node_tests: "false", node: "true" }, results: skipped }), false, "node-tests: node_tests alone decides");
assert.equal(gate("node-tests", { outputs: docsOnly, results: { ...skipped, "engine-wasm": "success" } }), true, "node-tests: after engine-wasm where it ran");
assert.equal(gate("node-tests", { outputs: docsOnly, results: { ...skipped, "engine-wasm": "failure" } }), false, "node-tests: not after a failed engine-wasm");
// (path-aware CI, live: a mapped pull request's plan that skips node-tests skips it; another job's name doesn't)
assert.equal(gate("node-tests", { outputs: { ...docsOnly, plan_skip: ",web-sync,node-tests,sprig," }, results: skipped }), false, "node-tests: skipped by a plan naming it");
assert.equal(gate("node-tests", { outputs: { ...docsOnly, plan_skip: ",web-sync,node-tests-x,sprig," }, results: skipped }), true, "node-tests: a longer name isn't it");
n += 6;
// (the shared producer's upload, which node-tests and every other reader install where it ran: kept as long as GitHub
// lets a failed job be re-run alone, 30 days)
const produced = ci.jobs["wasm-modules"].steps.find((s) => String(s.uses ?? "").startsWith("actions/upload-artifact@"));
assert.equal(produced.with.name, "wasm-modules-${{ github.sha }}");
assert.ok(produced.with["retention-days"] >= 30, "wasm-modules: kept for its readers' re-runs");
n += 2;
// (one exact Node for every job, issue 13213: the repository's .node-version holds one X.Y.Z line, and every
//  actions/setup-node step of every workflow takes it, naming no version of its own; ci/toolchain.env's NODE_VERSION
//  agrees, scripts/test-make-test.mjs.  Two forms:
//  - node-version-file: .node-version, read from this repository's checkout (a checkout into a directory names it
//    there), for a job whose checkout is the run's own commit or master's head, which always have the file;
//  - node-version: ${{ steps.node.outputs.node }}, right after the Node version step (scripts/node-version-step.mjs),
//    for a job that checks out another commit, which may predate .node-version (an old ref by hand, a CI run's commit
//    from before it): the step reads the checkout's .node-version, else its fallback, .node-version's own content.
//  And every job that runs Node itself (node, npm, npx, pnpm, corepack or yarn as a command, in its run steps or a
//  local composite action's) sets it up first: no job runs the runner image's own Node, but the named exception)
{
  const nodeVersion = readFileSync(join(root, ".node-version"), "utf8");
  assert.match(nodeVersion, /^\d+\.\d+\.\d+\n$/, ".node-version: one exact X.Y.Z line");
  const { NODE_STEP_ID, NODE_STEP_NAME, NODE_STEP_OUTPUT, nodeStepRun } = await import("./node-version-step.mjs");
  // (the one exception, for now: the cloud-*.yml workflows are under code owner review, so their setup-node steps move
  //  to .node-version in a separate code-owner pull request (issue 13213); until then each is pinned exactly as it is,
  //  and that pull request removes this exception)
  const CLOUD_NODE = {
    "cloud-dev-d1-inspect.yml": { d1: "24.21.0" },
    "cloud-dev-rollback.yml": { rollback: "24.21.0", record: "24.21.0" },
    "cloud-dev.yml": { plan: "24.21.0", build: "24.21.0", rehearse: "24.21.0", deploy: "24.21.0", "site-changes": "24.21.0", "keys-dev": "24.21.0", "token-check": "24.21.0", "dev-probe": "24.21.0", "delete-trial": "24.21.0", "delete-trial-refused": "24.21.0", "record-stop": "24.21.0" },
    "cloud-entry.yml": { build: "24.21.0", "deploy-dev": "24.21.0", "deploy-prod": "24.21.0" },
    "cloud-guard.yml": { environments: "24.21.0" },
    "cloud-prod-d1.yml": { d1: "24.21.0" },
    "cloud-prod.yml": { evidence: "24.21.0", deploy: "24.21.0" },
    "cloud-selfhost.yml": { gate: "24.21.0", build: "24.21.0" },
  };
  // (a checkout of these always has .node-version: the run's own commit, master's head, cloud-dev's plan's master head)
  const CURRENT = new Set([undefined, "${{ github.sha }}", "master", "${{ needs.plan.outputs.main }}"]);
  const RESOLVED = {
    "delegate-confine.yml": ["confine"],
    "engine-publish.yml": ["build", "publish"],
    "host-release.yml": ["build"],
  };
  // (Node as a command: a word of its own after a line's start, a blank, ; & | ( ` or $; comment lines aside)
  const NODE_CMD = /(^|[\s;&|(`$])(node|npm|npx|pnpm|corepack|yarn)(?=\s|$)/;
  const nodeLines = (run) => String(run ?? "").split("\n").filter((l) => !/^\s*#/.test(l) && NODE_CMD.test(l)).map((l) => l.trim());
  // (a step's own Node commands, and a local composite action's, through any depth)
  const stepNode = (step, depth = 0) => {
    assert.ok(depth < 6, "local actions nested too deep");
    const out = [...nodeLines(step.run)];
    if (/^node\b/.test(String(step.shell ?? ""))) out.push(`shell: ${step.shell}`);
    const u = String(step.uses ?? "");
    if (u.startsWith("./")) {
      const d = join(root, u.replace(/^\.\//, "").replace(/\/$/, ""));
      const file = ["action.yml", "action.yaml"].map((f) => join(d, f)).find((f) => existsSync(f));
      assert.ok(file, `${u}: an action.yml`);
      for (const s of parse(file).runs?.steps ?? []) out.push(...stepNode(s, depth + 1));
    }
    return out;
  };
  // (the job that runs the runner image's Node, named: the iOS sign job keeps its isolation (no checkout, so no
  //  .node-version, and no action but download-artifact: scripts/test-app-ios-testflight-guard.mjs), and its Node only
  //  decodes base64 into files, these two lines exactly)
  const RUNNER_NODE = {
    "app-ios-testflight.yml": {
      sign: [
        `node -e 'const fs = require("fs"); for (const [v, f] of [["P12_BASE64", "dist.p12"], ["PROFILE_BASE64", "app.mobileprovision"]]) fs.writeFileSync(process.argv[1] + "/" + f, Buffer.from(process.env[v], "base64"), { mode: 0o600 })' "$s"`,
        `node -e 'require("fs").writeFileSync(process.argv[1], Buffer.from(process.env.ASC_KEY, "base64"), { mode: 0o600 })' \\`,
      ],
    },
  };
  const cloudSeen = {}, resolved = {}, runnerSeen = {};
  let steps = 0, nodeJobs = 0, resolverRun;
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const text = readFileSync(join(dir, file), "utf8");
    const jobs = parse(join(dir, file)).jobs ?? {};
    for (const [name, job] of Object.entries(jobs)) {
      let checkout, ref, setUp = false;
      const used = [];
      (job.steps ?? []).forEach((step, k) => {
        const uses = String(step.uses ?? "");
        const cmds = stepNode(step);
        if (cmds.length && !setUp) used.push(...cmds);
        if (/^actions\/checkout@/.test(uses) && step.with?.repository === undefined) { checkout = step.with?.path ?? ""; ref = step.with?.ref; }
        if (step.id === NODE_STEP_ID) assert.equal(String(job.steps[k + 1]?.uses ?? "").split("@")[0], "actions/setup-node", `${file} ${name}: the Node version step comes right before setup-node`);
        if (!/^actions\/setup-node@/.test(uses)) return;
        steps++;
        setUp = true;
        const w = step.with ?? {};
        if (CLOUD_NODE[file]) {
          assert.deepEqual(Object.keys(w), ["node-version"], `${file} ${name}: as it is, until its code-owner pull request`);
          assert.equal(w["node-version"], CLOUD_NODE[file][name], `${file} ${name}: as it is, until its code-owner pull request`);
          (cloudSeen[file] ??= {})[name] = w["node-version"];
          return;
        }
        assert.ok(checkout !== undefined, `${file} ${name}: setup-node after this repository's checkout`);
        if (w["node-version"] === NODE_STEP_OUTPUT) {
          const r = job.steps[k - 1] ?? {};
          assert.ok(!("node-version-file" in w), `${file} ${name}: setup-node names no node-version-file beside the step's output`);
          assert.equal(r.id, NODE_STEP_ID, `${file} ${name}: setup-node right after the Node version step`);
          assert.equal(r.name, NODE_STEP_NAME, `${file} ${name}: the Node version step's name`);
          assert.equal(r.shell, "bash", `${file} ${name}: the Node version step in bash`);
          assert.equal(r["working-directory"], checkout || undefined, `${file} ${name}: the Node version step reads the checkout's .node-version`);
          // (its fallback is .node-version's own content: they can't drift)
          assert.equal(r.run, nodeStepRun(nodeVersion.trim()), `${file} ${name}: the Node version step exactly as reviewed, its fallback .node-version's ${nodeVersion.trim()}`);
          assert.deepEqual(Object.keys(r).sort(), ["id", "name", "run", "shell", ...(checkout ? ["working-directory"] : [])].sort(), `${file} ${name}: nothing else in the Node version step`);
          (resolved[file] ??= []).push(name);
          resolverRun = r.run;
          return;
        }
        const want = checkout ? `${checkout.replace(/\/$/, "")}/.node-version` : ".node-version";
        assert.equal(w["node-version-file"], want, `${file} ${name}: setup-node reads .node-version`);
        assert.ok(!("node-version" in w), `${file} ${name}: setup-node names no node-version of its own`);
        // (a checkout of another commit, which may predate .node-version, needs the Node version step)
        assert.ok(CURRENT.has(ref), `${file} ${name}: checks out ${ref}, which may have no .node-version: the Node version step, then its output`);
      });
      // (Node run before any setup-node: the runner image's own, whatever version it is)
      if (RUNNER_NODE[file]?.[name]) {
        assert.ok(!setUp && checkout === undefined, `${file} ${name}: the named exception, no setup-node and no checkout`);
        assert.deepEqual(used, RUNNER_NODE[file][name], `${file} ${name}: the runner's Node, for exactly these lines`);
        (runnerSeen[file] ??= {})[name] = used;
      } else assert.deepEqual(used, [], `${file} ${name}: runs Node before setting up .node-version's`);
      if (used.length || setUp) nodeJobs++;
    }
    // (nor anywhere else in the file: a node-version in a matrix or a composite's input would be another Node)
    if (!CLOUD_NODE[file]) for (const m of text.matchAll(/^\s*node-version\s*:(.*)$/gm)) assert.equal(m[1].trim(), NODE_STEP_OUTPUT, `${file}: no node-version but the Node version step's output`);
    n++;
  }
  for (const v of Object.values(resolved)) v.sort();
  assert.deepEqual(cloudSeen, CLOUD_NODE, "the cloud-*.yml exception: exactly these setup-node steps");
  assert.deepEqual(resolved, RESOLVED, "the jobs that check out another commit: exactly these take the Node version step's output");
  assert.deepEqual(runnerSeen, RUNNER_NODE, "the runner's Node: exactly the named exception");
  assert.ok(steps >= 82 && nodeJobs >= 82, `setup-node steps: ${steps}; jobs with Node: ${nodeJobs}`);
  n += steps;
  // (the step's own script, as the workflows have it, run where it runs: in a commit from before .node-version (master
  //  206f9dd2, this change's base: no .node-version there) it gives the fallback; in this tree, .node-version's
  //  content; a file that isn't one exact line fails, never reaching setup-node)
  const OLD = "206f9dd29d";
  const resolve = (cwd) => {
    const out = join(cwd, "..", `out-${Math.random().toString(36).slice(2)}`);
    writeFileSync(out, "");
    const r = spawnSync("bash", ["-e", "-c", resolverRun], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_OUTPUT: out } });
    return { status: r.status, out: readFileSync(out, "utf8") };
  };
  const t = mkdtempSync(join(tmpdir(), "node-version-step-"));
  try {
    const old = join(t, "old");
    mkdirSync(old);
    if (spawnSync("git", ["-C", root, "cat-file", "-e", `${OLD}^{commit}`]).status === 0) {
      // (the commit's own tree, as a checkout of it has it)
      execFileSync("bash", ["-c", `git -C "$1" archive "$2" | tar -x -C "$3"`, "-", root, OLD, old]);
      assert.ok(readdirSync(old).includes("package.json") && !readdirSync(old).includes(".node-version"), `${OLD}: a tree from before .node-version`);
    } else console.log(`(the Node version step: ${OLD} isn't in this clone, a shallow one; a tree without .node-version stands in)`);
    assert.deepEqual(resolve(old), { status: 0, out: `node=${nodeVersion.trim()}\n` }, `the Node version step in ${OLD}: the fallback`);
    assert.deepEqual(resolve(root), { status: 0, out: `node=${nodeVersion.trim()}\n` }, "the Node version step here, the head: .node-version");
    for (const [what, body, want] of [["a newer one", "24.23.0\n", { status: 0, out: "node=24.23.0\n" }], ["no newline", "24.23.0", { status: 0, out: "node=24.23.0\n" }], ["a major only", "24\n", null], ["two lines", "24.21.0\n24.22.3\n", null], ["a line that injects", "24.21.0\nnode=1.2.3\n", null], ["empty", "", null]]) {
      const d = join(t, `tree-${what.replace(/\W+/g, "-")}`);
      mkdirSync(d);
      writeFileSync(join(d, ".node-version"), body);
      const got = resolve(d);
      if (want) assert.deepEqual(got, want, `the Node version step, .node-version ${what}`);
      else assert.ok(got.status !== 0 && got.out === "", `the Node version step, .node-version ${what}: fails, writing nothing`);
      n++;
    }
    n += 2;
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
}
console.log(`ci runners: ${n} checks pass`);
