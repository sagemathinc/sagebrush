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
function evaluate(cond, ctx) {
  let e = cond.trim().replace(/^\$\{\{\s*/, "").replace(/\s*\}\}$/, "");
  if (e === "") return true;
  const strings = [];
  e = e.replace(/'((?:[^']|'')*)'/g, (_, s) => `__S${strings.push(s.replace(/''/g, "'")) - 1}__`);
  e = e.replace(/needs\.changes\.outputs\.([a-z_]+)/g, (_, k) => `o(${JSON.stringify(k)})`)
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
      const ctx = { o: (k) => { assert.ok(k in outputs, `${name}: no output ${k}`); return String(outputs[k]); }, r: (j) => result.get(j), g: (k) => github[k] };
      let runs = evaluate(job.cond, ctx) && (STATUS.test(job.cond) || job.needs.every((j) => result.get(j) === "success"));
      if (runs && job.matrix) runs = JSON.parse(outputs[job.matrix]).length > 0;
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
// (a push always builds the modules, to publish them; a merge group builds them only when its changes rebuild the
// engine, as a pull request does, affected-only since Dec 1 2026: otherwise every suite of both runs the published pins)
const PUSH_ONLY = new Set(["wasm-publish", "wasm-modules"]);
const PUSH_ONLY_OUTPUTS = new Set(["files", "queue_tested", "wasm_build"]);
// (and the engine's full passes, the Node, language and mode suites again on the engine this run built: a push always
// runs them; a group whose changes don't rebuild the engine has no engine of its own to run them on)
const ENGINE_PASSES = new Set(["engine-node", "engine-language", "engine-modes"]);
// (web-sync: the deploy gate's seven shards only, the ones the DEV deploy requires of master's own run)
const LIGHT = ["changes", "ci", "size-gate", "wasm-modules", "wasm-publish", "web-sync"];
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
  const pushOnly = (job) => PUSH_ONLY.has(job) || (queue.wasm_build !== "true" && ENGINE_PASSES.has(job));
  for (const job of full) if (!pushOnly(job)) assert.ok(mg.has(job), `${files.join()}: ${job} runs on a push, so the merge_group run must run it too`);
  // (and each of the untested push's outputs is no wider than the merge_group run's: a selection it makes, the queue made)
  for (const [k, v] of Object.entries(untested)) {
    if (PUSH_ONLY_OUTPUTS.has(k) || (k === "engine_full" && queue.wasm_build !== "true")) continue;
    if (v === "true") assert.equal(queue[k], "true", `${files.join()}: ${k}`);
    else if (v.startsWith("[")) {
      const a = JSON.parse(v).map((x) => JSON.stringify(x)), b = new Set(JSON.parse(queue[k]).map((x) => JSON.stringify(x)));
      for (const x of a) assert.ok(b.has(x), `${files.join()}: ${k} ${x} on a push, not in the merge_group run`);
    }
  }
  n += 7;
}
// ---- PR CI light (CI_PR_LIGHT, the checked-in switch .github/pr-ci-light): a pull request runs only checks, the size gate
// with its size-base, and the modules' build when it needs one; queue groups, pushes and a full-ci label are untouched
{
  const pr = (files, env = {}) => paths("pull_request", files, { GITHUB_REF: "refs/pull/1/merge", ...env });
  const PR = { event_name: "pull_request", ref: "refs/pull/1/merge", repository: REPO };
  const LIGHT = ["changes", "checks", "ci", "size-base", "size-gate"];
  for (const files of [["src/compile.ts"], ["web/notebook/x.ts"], ["src/a.ts", "web/board/b.ts", "magma-tests/x.m"], ["engine/poly/src/lib.rs"], ["engine/mp/src/c.rs", "src/x.ts"]]) {
    const off = pr(files), on = pr(files, { CI_PR_LIGHT: "true" });
    assert.equal(on.pr_light, "true", files.join());
    // (checks and size-base where checks would have run anyway; a Rust-only change never ran them and still doesn't: its
    // engine suites are left to the merge_group run, like every other suite)
    const checks = [off.node, off.web, off.size_inputs].includes("true");
    // (and node-tests, with the former engine-node: every pull request, light or not; William, Dec 2 2026)
    const want = [...(checks ? LIGHT : ["changes", "ci", "size-gate"]), ...(off.wasm_build === "true" ? ["wasm-modules"] : []),
      "node-tests"].sort();
    assert.deepEqual([...runSet(on, PR)].sort(), want, `${files.join()}: light runs only checks, the size gate, the modules' build and the node suites`);
    assert.ok(runSet(off, PR).size > want.length, `${files.join()}: off, the full PR set`);
    // (the switch off, unset or anything but "true": exactly the outputs of no switch)
    for (const v of ["false", "1", "TRUE", ""]) assert.deepEqual(pr(files, { CI_PR_LIGHT: v }), { ...off }, `${files.join()}: CI_PR_LIGHT=${JSON.stringify(v)}`);
    // (full-ci asks for everything: light doesn't apply)
    const label = pr(files, { CI_PR_LIGHT: "true", CI_PR_LABELS: "full-ci" });
    assert.equal(label.pr_light, "false");
    assert.deepEqual(label, pr(files, { CI_PR_LABELS: "full-ci" }));
    n += 5;
  }
  // (a change to the LaTeX group's inputs keeps web-artifacts, whose suite checks the group's caps, even when light:
  // #1702, Nov 24 2026; and only that job beyond the light set)
  for (const files of [["web/latex/split.ts"], ["scripts/latex-group.mjs"], ["web/latex/core/x.ts", "src/compile.ts"], ["pnpm-lock.yaml"]]) {
    const on = pr(files, { CI_PR_LIGHT: "true" }), off = pr(files);
    assert.equal(on.latex_budget, "true", files.join());
    assert.ok(runSet(on, PR).has("web-artifacts"), `${files.join()}: light keeps web-artifacts`);
    assert.ok(runSet(off, PR).has("web-artifacts"), `${files.join()}: not light, the full tier runs it as before`);
    const base = pr(files.filter((f) => f === "src/compile.ts").length ? ["src/compile.ts"] : ["design/x.md"], { CI_PR_LIGHT: "true" });
    assert.deepEqual([...runSet(on, PR)].filter((j) => !runSet(base, PR).has(j) && j !== "web-artifacts" && j !== "wasm-modules" && !["checks", "size-base", "size-gate"].includes(j)), [], `${files.join()}: nothing else beyond the light set`);
    n += 4;
  }
  // (and a change outside them doesn't: the light set as before)
  for (const files of [["web/board/x.ts"], ["web/latex/test-latex-units.mjs"], ["src/compile.ts"]]) {
    const on = pr(files, { CI_PR_LIGHT: "true" });
    assert.equal(on.latex_budget, "false", files.join());
    assert.ok(!runSet(on, PR).has("web-artifacts"), `${files.join()}: light, no web-artifacts`);
    n += 2;
  }
  // (latex_budget: a pull request's and a queue group's, which classifies its changes as a pull request does since Dec 1
  // 2026; a push follows the full tier, as before)
  assert.equal(paths("merge_group", ["web/latex/split.ts"], { CI_QUEUE_FULL_CI: "false" }).latex_budget, "true", "merge_group");
  assert.equal(paths("push", ["web/latex/split.ts"]).latex_budget, "false", "push");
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
// ---- 3. the merge queue, affected-only (Dec 1 2026): a group classifies its changes as a pull request does
// (scripts/ci-paths.mjs; CI_QUEUE_FULL_CI from scripts/ci-queue-labels.mjs).  Replayed on the last merged pull requests'
// own file lists (test/fixtures/ci-queue-replay.json, Nov 29 to Dec 1 2026), alone and stacked four at a time as the
// queue builds them: the group runs every job and makes every selection the same files make on a pull request (PR CI
// light off), and a lookup that didn't say "false" is the full tier, at least as wide again.
{
  const replay = JSON.parse(readFileSync(join(root, "test", "fixtures", "ci-queue-replay.json"), "utf8"));
  assert.ok(replay.length >= 90 && replay.every((r) => Number.isInteger(r.pr) && r.files.length > 0), "the replay fixture");
  const PR = { event_name: "pull_request", ref: "refs/pull/1/merge", repository: REPO };
  const pr = (files) => paths("pull_request", files, { GITHUB_REF: "refs/pull/1/merge" });
  const group = (files, env = { CI_QUEUE_FULL_CI: "false" }) => paths("merge_group", files, env);
  // (outputs only a pull request makes, or that differ by event alone: the light switch, the app's light build, the
  // file count; and the three that say what may be skipped, not what runs: a full tier is never docs-only)
  const EVENT_ONLY = new Set(["files", "pr_light", "app_build", "queue_tested", "pin_commit", "pin_group", "docs_only", "app_only", "optional_only"]);
  const wider = (a, b, what) => {
    for (const [k, v] of Object.entries(a)) {
      if (EVENT_ONLY.has(k)) continue;
      if (v === "true") assert.equal(b[k], "true", `${what}: ${k}`);
      else if (v.startsWith("[")) {
        // (web_matrix's jobs pack their groups: compared group by group)
        const items = (t) => JSON.parse(t).flatMap((x) => (x && typeof x === "object" && "groups" in x ? x.groups.split(" ").map((g) => `${x.name}/${g}`) : [JSON.stringify(x)]));
        const have = new Set(items(b[k]));
        for (const x of items(v)) assert.ok(have.has(x), `${what}: ${k} ${x}`);
      }
    }
  };
  const cases = [...replay.map((r) => [`#${r.pr}`, r.files]),
    ...replay.slice(0, -3).filter((_, i) => i % 3 === 0).map((_, i) => replay.slice(3 * i, 3 * i + 4)).map((rs) => [rs.map((r) => `#${r.pr}`).join("+"), [...new Set(rs.flatMap((r) => r.files))]])];
  let narrower = 0;
  for (const [what, files] of cases) {
    const p = pr(files), g = group(files), unread = group(files, {});
    const pj = runSet(p, PR), gj = runSet(g, github("merge_group"));
    // (the pin's own group, master's pin commit queued: no test again by design, its build checked against the pins;
    // the test above covers it)
    if (g.pin_group === "true") { assert.ok(gj.has("wasm-modules"), `${what}: the pin group builds`); n++; continue; }
    for (const job of pj) assert.ok(gj.has(job), `${what}: ${job} runs on the pull request, so the group runs it too`);
    wider(p, g, `${what} (pull request vs group)`);
    assert.equal(unread.full, "true", `${what}: no label answer is the full tier`);
    wider(g, unread, `${what} (group vs unread labels)`);
    if (g.full !== "true") narrower++;
    n += 4;
  }
  // (and it is affected-only: most of these groups don't run the full tier)
  assert.ok(narrower > cases.length / 3, `affected-only: ${narrower} of ${cases.length} below the full tier`);
  // (the label: full-ci on any queued pull request is the full tier)
  assert.equal(group(["lib/x.py"], { CI_QUEUE_FULL_CI: "true" }).full, "true");
  assert.equal(group(["lib/x.py"]).full, "false");
  // (what CI is, how the bundles are built, the runtime every page loads: everything)
  for (const f of [".github/workflows/app.yml", ".github/actions/wasm-modules/action.yml", "scripts/ci-queue-labels.mjs", "scripts/build-cli.mjs",
    "web/build.ts", "src/runtime/engine.ts", "web/worker.ts", "web/shims/x.ts", "package.json"]) {
    // (and everything means everything: the modules' build, the engine's full passes, the share dialog; Codex on #3313)
    const o = group([f]);
    assert.deepEqual([o.full, o.wasm_build, o.engine_full, o.web_share], ["true", "true", "true", "true"], f);
  }
  // (a pull request with those files keeps its own tiering: the queue's net is the queue's)
  assert.equal(pr(["scripts/build-cli.mjs"]).full, "false");
  n += 12;
}
// ---- a group changing a job's own driver runs that job (Codex on #3313: a group changing only scripts/native-ci.sh
// skipped engine-native, which master's full groups ran): every scripts/, sage-tests/, magma-tests/ or matlab-tests/ file
// a job's steps run, changed alone in a group with current pins, runs each job naming it that a full group runs
{
  const DRIVER = /(?:^|[\s"'=(])(?:\.\.?\/|\$GITHUB_WORKSPACE\/|\$\{GITHUB_WORKSPACE\}\/|\$\{\{ *github\.workspace *\}\}\/)*((?:scripts|sage-tests|magma-tests|matlab-tests)\/[A-Za-z0-9_./-]+\.(?:sh|mjs|cjs|js|py|ts))\b/g;
  const drivers = new Map();
  for (const block of yml.split("\njobs:\n")[1].split(/\n(?=  [a-z][a-z0-9-]*:\n)/)) {
    const name = /^  ([a-z][a-z0-9-]*):\n/.exec(block)?.[1];
    if (!name) continue;
    // (the steps, comment lines left out: a comment runs nothing)
    const steps = (block.split("\n    steps:\n")[1] ?? "").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    for (const m of steps.matchAll(DRIVER)) (drivers.get(m[1]) ?? drivers.set(m[1], new Set()).get(m[1])).add(name);
  }
  assert.ok(drivers.get("scripts/native-ci.sh")?.has("engine-native") && drivers.size > 40, `drivers read: ${drivers.size}`);
  // (and the drivers a step reaches through ../ or $GITHUB_WORKSPACE/: Codex on #3313 at 91d3ad92)
  for (const [file, job] of [["scripts/clippy/clippy-summary.py", "engine-clippy"], ["scripts/wasm-fetch-or-build.mjs", "size-base"], ["scripts/quarantine.mjs", "engine-rust"]])
    assert.ok(drivers.get(file)?.has(job), `driver read: ${file} in ${job} (${[...(drivers.get(file) ?? [])].join(", ")})`);
  const MG = github("merge_group"), PINS = { CI_PATHS_PINS: "current" };
  const missed = [];
  for (const [file, named] of drivers) {
    const g = runSet(paths("merge_group", [file], { CI_QUEUE_FULL_CI: "false", ...PINS }), MG);
    const all = runSet(paths("merge_group", [file], PINS), MG);
    for (const job of named) if (all.has(job) && !g.has(job)) missed.push(`${file}: ${job}`);
    n++;
  }
  assert.deepEqual(missed, [], "a group changing a job's driver runs the job");
}
// ---- the driver scan reads every spelling of a driver's path, not only the root-relative one (Codex on #3313 at
// 91d3ad92: ../scripts/ and $GITHUB_WORKSPACE/scripts/ were missed, and ./scripts/ would be): a fixture workflow whose one
// job runs a driver through each, and names one more only in a comment
{
  const root = join(dir, "spellings");
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  const spelled = { "scripts/zz-root.mjs": "node scripts/zz-root.mjs", "scripts/zz-dot.mjs": "node ./scripts/zz-dot.mjs",
    "scripts/zz-up.py": "python3 -I ../scripts/zz-up.py", "scripts/zz-ws.mjs": 'node "$GITHUB_WORKSPACE/scripts/zz-ws.mjs"',
    "scripts/zz-ws2.sh": "bash ${GITHUB_WORKSPACE}/scripts/zz-ws2.sh", "sage-tests/zz-expr.py": "python3 ${{ github.workspace }}/sage-tests/zz-expr.py" };
  writeFileSync(join(root, ".github", "workflows", "ci.yml"), "jobs:\n  fixture:\n    steps:\n" +
    Object.values(spelled).map((cmd) => `      - run: ${cmd}\n`).join("") + "      # - run: node scripts/zz-comment.mjs\n");
  const PINS = { CI_QUEUE_FULL_CI: "false", CI_PATHS_PINS: "current", CI_PATHS_ROOT: root };
  for (const [file, cmd] of Object.entries(spelled)) {
    const out = paths("merge_group", [file], PINS);
    assert.deepEqual([out.engine_full, out.wasm_build], ["true", "true"], `${cmd}: a group changing ${file} alone runs everything`);
    n++;
  }
  const out = paths("merge_group", ["scripts/zz-comment.mjs"], PINS);
  assert.deepEqual([out.engine_full, out.wasm_build], ["false", "false"], "a driver named only in a comment runs nothing more");
  n++;
}
rmSync(dir, { recursive: true, force: true });
console.log(`ci queue-tested: ${n} checks pass`);
