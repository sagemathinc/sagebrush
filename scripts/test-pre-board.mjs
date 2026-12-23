// ci: checks.3 order=147
// The pre-board run (.github/workflows/pre-board.yml) stays what it says it is:
// - it starts only by a push to pre-board/**, and no other workflow starts on such a push;
// - it can only read: contents: read at the top, no job asks for more, no secret, no variable, no environment, and
//   every job is on GitHub's own runner by its literal label (the branch may hold any pull request's code);
// - its jobs' conditions and steps are ci.yml's, but for the few differences listed here, so a change to a job in ci.yml that isn't
//   made here fails;
// - it tests the head its branch names, on a recent master, and reads master's quarantine list, not the pull request's;
// - it asks scripts/ci-paths.mjs as a train's pull request does, and gets that answer from a pushed merge commit;
// - its one result is a failure when any job failed, was cancelled or timed out.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = join(root, ".github", "workflows");
const parse = (file) => JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(dir, file)], { encoding: "utf8" }));
const text = readFileSync(join(dir, "pre-board.yml"), "utf8");
const w = parse("pre-board.yml"), ci = parse("ci.yml");
/** what differs from ci.yml on purpose: how many machines share a job, and what it waits for */
const SHARDS = { "node-tests": 8, "web-runner": 2 };
const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

// ---- what starts it, and that nothing else starts with it
assert.deepEqual(w.on, { push: { branches: ["pre-board/**"] } });
/** does a branch pattern of a workflow match a pre-board branch? (GitHub's globs: * within a segment, ** across) */
const glob = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*|\*/g, (s) => (s === "**" ? ".*" : "[^/]*"))}$`);
const BRANCH = "pre-board/123-0123456789ab";
for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f) && f !== "pre-board.yml")) {
  const on = parse(file).on;
  const push = typeof on === "string" ? (on === "push" ? {} : undefined) : Array.isArray(on) ? (on.includes("push") ? {} : undefined) : on && "push" in on ? on.push ?? {} : undefined;
  if (push === undefined) continue;
  // (tags alone: no branch starts it)
  const starts = push.branches ? push.branches.some((p) => glob(p).test(BRANCH)) : push["branches-ignore"] ? !push["branches-ignore"].some((p) => glob(p).test(BRANCH)) : !push.tags;
  assert.ok(!starts, `${file}: starts on a push to ${BRANCH}`);
}

// ---- read only, on GitHub's runners
assert.deepEqual(w.permissions, { contents: "read" });
assert.ok(!/\bsecrets\b|\bvars\b|github\.token|GITHUB_TOKEN|id-token/.test(code), "pre-board.yml names no secret, variable or token");
for (const [name, job] of Object.entries(w.jobs)) {
  assert.equal(job["runs-on"], "ubuntu-24.04", `${name}: GitHub's runner, by its literal label`);
  for (const k of ["permissions", "environment", "uses", "secrets", "container", "services"]) assert.equal(job[k], undefined, `${name}: no ${k}`);
  assert.ok(job["timeout-minutes"] > 0, `${name}: a time limit`);
}

// ---- the jobs are ci.yml's
const JOBS = ["wasm-modules", "engine-wasm", "node-tests", "examples", "web-runner"];
assert.deepEqual(Object.keys(w.jobs), ["changes", ...JOBS, "pre-board"]);
/** a script without its comment lines (ci.yml's explain themselves there; here they aren't repeated) */
const bare = (steps) => steps.map((s) => (s.run ? { ...s, run: s.run.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n") } : s));
/** ci.yml's steps with the differences meant here */
const meant = (name) => bare(structuredClone(ci.jobs[name].steps)).map((s) => {
  // (no cache is written from a branch that is deleted when its run is read)
  if (s.uses?.startsWith("Swatinem/rust-cache@")) s.with["save-if"] = "false";
  // (the parity scope: here the commit is always the merge ci.yml has on a pull request only)
  if (name === "node-tests" && s.if === "github.event_name == 'pull_request'") delete s.if;
  // (more shards than ci.yml's five, and web-runner's two)
  if (name === "node-tests") for (const k of ["name", "run"]) s[k] = s[k]?.replaceAll("${{ matrix.shard }}/5", `\${{ matrix.shard }}/${SHARDS[name]}`);
  if (name === "web-runner") s.run = s.run?.replace(/(node scripts\/web-tests\.mjs run web-runner)$/m, `$1 --shard \${{ matrix.shard }}/${SHARDS[name]}`);
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined));
});
// ---- ci.yml's own split of the two jobs, before it is replaced here: a shard's command there without all the shards that
// go with it would leave suites unrun in ordinary CI, and look the same as the split meant here
const command = (name, at) => ci.jobs[name].steps.flatMap((s) => (s.run ?? "").split("\n")).filter((l) => l.includes(at)).map((l) => l.trim());
assert.equal(ci.jobs["web-runner"].strategy, undefined, "ci.yml's web-runner is one job");
assert.deepEqual(command("web-runner", "web-tests.mjs"), ["node scripts/web-tests.mjs run web-runner"], "ci.yml's web-runner runs every suite");
assert.deepEqual(ci.jobs["node-tests"].strategy, { "fail-fast": false, matrix: { shard: "${{ fromJSON(needs.changes.outputs.node_tests_shards) }}" } }, "ci.yml's node-tests: the shards scripts/ci-paths.mjs picks");
assert.deepEqual(command("node-tests", "--shard").map((l) => l.match(/--shard (.*?) -- /)?.[1]), ["${{ matrix.shard }}/5"], "ci.yml's node-tests: K of 5");
/** the jobs that read the quarantine list, which first take it from the merge's first parent */
const QUARANTINE = "master's quarantine list", READS_LIST = /quarantine\.mjs run|web-tests\.mjs run/;
const readsList = JOBS.filter((name) => ci.jobs[name].steps.some((s) => READS_LIST.test(s.run ?? "")));
assert.deepEqual(readsList, ["engine-wasm", "node-tests", "web-runner"]);
/** a job's condition as its clauses, without what only ci.yml has: other repositories, and a plan's skips */
const clauses = (x) => x.replace(/^\$\{\{|\}\}$/g, "").replace("(github.repository == 'sagemathinc/sagebrush' || vars.CI_RUNNER != '')", "true").replace(/!contains\(needs\.changes\.outputs\.plan_skip, '[^']*'\)/, "true")
  .split("&&").map((c) => c.trim()).map((c) => { while (c.startsWith("(")) c = c.slice(1); while ((c.match(/\)/g) ?? []).length > (c.match(/\(/g) ?? []).length) c = c.slice(0, -1); return c; }).filter((c) => c !== "true").sort();
for (const name of JOBS) {
  const steps = bare(w.jobs[name].steps), want = meant(name);
  if (readsList.includes(name)) {
    assert.deepEqual([steps[0].uses, steps[0].with?.["fetch-depth"], steps[1].name], [want[0].uses, 2, QUARANTINE], `${name}: master's list is read first, from a checkout that has the first parent`);
    steps.splice(1, 1);
    want[0].with = { ...want[0].with, "fetch-depth": 2 };
  }
  // (wasm-modules needs changes alone and has the usual condition of a job that does)
  const extra = name === "wasm-modules" ? ["!cancelled()", "needs.changes.result == 'success'"] : [];
  // (node-tests doesn't wait for engine-wasm here: it uses nothing of it, and ci.yml waits only to save runners)
  const waits = (c) => name !== "node-tests" || !c.includes("engine-wasm");
  assert.deepEqual(clauses(w.jobs[name].if), [...clauses(ci.jobs[name].if).filter((c) => waits(c)), ...extra].sort(), `${name}: it runs when ci.yml's does`);
  assert.deepEqual(steps, want, `${name}: its steps are ci.yml's; make the same change in pre-board.yml`);
  assert.deepEqual([w.jobs[name].needs].flat(), [ci.jobs[name].needs].flat().filter((c) => waits(c)), `${name}: ci.yml's needs`);
  // (every other key of the job, its time limit, env, defaults, continue-on-error and strategy among them)
  const rest = ({ steps: _s, if: _i, needs: _n, "runs-on": _r, ...x }) => x, theirs = rest(structuredClone(ci.jobs[name]));
  if (SHARDS[name]) theirs.strategy = { "fail-fast": false, ...theirs.strategy, matrix: { shard: Array.from({ length: SHARDS[name] }, (_, i) => i + 1) } };
  assert.deepEqual(rest(w.jobs[name]), theirs, `${name}: the job's other keys are ci.yml's; make the same change in pre-board.yml`);
  for (const m of JSON.stringify(w.jobs[name]).matchAll(/needs\.changes\.outputs\.(\w+)/g)) assert.ok(m[1] in w.jobs.changes.outputs, `${name} reads changes' output ${m[1]}`);
}
// (each shard of a job is run, and counted in the command as many times as there are)
for (const [name, n] of Object.entries(SHARDS)) {
  assert.deepEqual(w.jobs[name].strategy.matrix.shard, Array.from({ length: n }, (_, i) => i + 1));
  assert.equal(JSON.stringify(w.jobs[name].steps).match(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)/)?.[1], String(n), `${name}: K of ${n}`);
}
// ---- the workflow's own keys: ci.yml's env, but for the runners' CPU count (a repository variable, for other machines) and
// the gains, which ci.yml reports on a train; and nothing else at the top of either file (defaults, say)
const { SAGEBRUSH_CPUS_OVERRIDE: _, ...env } = ci.env;
assert.deepEqual(w.env, { ...env, NUMERIC_CORPUS_GAINS: "report" }, "ci.yml's env; make the same change in pre-board.yml");
for (const [file, x] of [["pre-board.yml", w], ["ci.yml", ci]]) assert.deepEqual(Object.keys(x).sort(), ["concurrency", "env", "jobs", "name", "on", "permissions"], `${file}: its top-level keys; add a new one here and compare it`);
for (const [k, v] of Object.entries(w.jobs.changes.outputs)) assert.equal(v, `\${{ steps.paths.outputs.${k} }}`);

// ---- the selection: a train's, from a merge commit that was pushed
const select = w.jobs.changes.steps.find((s) => s.id === "paths").run;
assert.match(select, /^GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=master GITHUB_HEAD_REF=batch\/pre-board node scripts\/ci-paths\.mjs >> "\$GITHUB_OUTPUT"$/);
const check = w.jobs.changes.steps.find((s) => s.name === "the commit is a merge onto master").run;
const tmp = mkdtempSync(join(tmpdir(), "pre-board-"));
try {
  const git = (...a) => execFileSync("git", ["-C", tmp, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" }).trim();
  const run = (script, at, env) => { git("checkout", "-q", "--detach", at); return spawnSync("bash", ["-e", "-c", script], { cwd: tmp, env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }); };
  const named = (rev) => `pre-board/12-${git("rev-parse", rev).slice(0, 12)}`;
  const verify = (at, branch = named("pr")) => run(check, at, { GITHUB_STEP_SUMMARY: "/dev/null", GITHUB_REF_NAME: branch });
  git("init", "-q", "-b", "master");
  git("commit", "-q", "--allow-empty", "-m", "a");
  git("branch", "pr");
  git("commit", "-q", "--allow-empty", "-m", "b");
  git("update-ref", "refs/remotes/origin/master", "master");
  git("checkout", "-q", "pr");
  git("commit", "-q", "--allow-empty", "-m", "c");
  const tree = git("rev-parse", "master^{tree}");
  const good = git("commit-tree", tree, "-p", "master", "-p", "pr", "-m", "merge");
  const swapped = git("commit-tree", tree, "-p", "pr", "-p", "master", "-m", "merge");
  const r = verify(good);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stdout.includes(git("rev-parse", "master")) && r.stdout.includes(git("rev-parse", "pr")), "it says which two commits it tests");
  // (files that aren't the merge's: a tree of someone's own, or a merge that has conflicts)
  const forged = () => { git("checkout", "-q", "--detach", "master"); writeFileSync(join(tmp, "own"), "x"); git("add", "-A"); const t = git("write-tree"); git("reset", "-q", "--hard"); return git("commit-tree", t, "-p", "master", "-p", "pr", "-m", "merge"); };
  assert.match(verify(forged()).stdout, /aren't those of the merge/, "a commit with other files than the merge of its parents is refused");
  assert.notEqual(verify(swapped).status, 0, "a merge of master into the pull request is refused");
  assert.notEqual(verify("pr").status, 0, "a commit that is no merge is refused");
  for (const other of [named("master"), "pre-board/12", `pre-board/x-${git("rev-parse", "pr").slice(0, 12)}`, `${named("pr")}0`]) assert.notEqual(verify(good, other).status, 0, `a branch named ${other}, which isn't this head, is refused`);
  // (master moves on: still taken a few merges later, not after 20)
  const on = (n) => { for (let i = 0, at = git("rev-parse", "origin/master"); i < n; i++) { at = git("commit-tree", tree, "-p", at, "-m", "later"); git("update-ref", "refs/remotes/origin/master", at); } };
  on(19);
  assert.equal(verify(good).status, 0, "a master 19 merges old");
  on(1);
  assert.notEqual(verify(good).status, 0, "a master 20 merges old is refused");

  // (the quarantine list a job reads is the first parent's, whatever the pull request's says)
  const list = (rev, text) => { git("checkout", "-q", "--detach", rev); mkdirSync(join(tmp, "test"), { recursive: true }); writeFileSync(join(tmp, "test", "quarantine.json"), text); git("add", "-A"); git("commit", "-q", "-m", "list"); return git("rev-parse", "HEAD"); };
  const base = list("master", "[]\n"), own = list("pr", '["mine"]\n'), env = join(tmp, "env");
  const merge = git("commit-tree", `${own}^{tree}`, "-p", base, "-p", own, "-m", "merge");
  for (const name of readsList) {
    writeFileSync(env, "");
    const q = run(w.jobs[name].steps[1].run, merge, { RUNNER_TEMP: tmp, GITHUB_ENV: env });
    assert.equal(q.status, 0, q.stderr);
    const [, file] = /^SB_QUARANTINE_LIST=(.+)$/m.exec(readFileSync(env, "utf8"));
    assert.equal(readFileSync(file, "utf8"), "[]\n", `${name}: master's list`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// ---- the two jobs that are this file's own: a step that fails fails its job
for (const name of ["changes", "pre-board"]) for (const x of [w.jobs[name], ...w.jobs[name].steps]) {
  assert.equal(x["continue-on-error"], undefined, `${name}: no failure is passed over`);
  if (x !== w.jobs[name]) assert.equal(x.if, undefined, `${name}: every step runs`);
}

// ---- the result
const last = w.jobs["pre-board"];
assert.deepEqual(last.needs, ["changes", ...JOBS]);
assert.match(last.if, /always\(\)/);
const verdict = last.steps[0].run;
const result = (changes, rest) => spawnSync("bash", ["-e", "-c", verdict], { env: { PATH: process.env.PATH, CHANGES: changes, RESULTS: [changes, ...rest].join(" ") } }).status;
assert.equal(result("success", ["success", "skipped", "success", "skipped", "success"]), 0);
assert.equal(result("success", ["skipped", "skipped", "skipped", "skipped", "skipped"]), 0);
for (const bad of ["failure", "cancelled", ""]) assert.notEqual(result(bad, ["skipped", "skipped", "skipped", "skipped", "skipped"]), 0, `changes ${bad || "without a result"}`);
for (const bad of ["failure", "cancelled", "timed_out"]) for (let i = 0; i < JOBS.length; i++) assert.notEqual(result("success", JOBS.map((_, j) => (j === i ? bad : "success"))), 0, `${JOBS[i]} ${bad}`);
console.log("pre-board: ok");
