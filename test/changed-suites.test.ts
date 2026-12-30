import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// scripts/changed-suites.mjs: a pull request under PR CI fast runs the browser suites it changes, whatever job they
// belong to, in the web-runner job; and every node-tests shard once it is labelled reviews-complete.
const root = join(__dirname, "..", "..");
const load = (f: string) => (new Function("p", "return import(p)") as (p: string) => Promise<any>)(join(root, "scripts", f));
const dir = mkdtempSync(join(tmpdir(), "changed-suites-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const sw = join(dir, "pr-ci-fast"), event = join(dir, "event.json");
writeFileSync(sw, "true\n");

function classify(files: string[], env: Record<string, string> = {}): Record<string, string> {
  const list = join(dir, "files.txt");
  writeFileSync(list, files.join("\n") + "\n");
  const r = spawnSync(process.execPath, [join(root, "scripts", "ci-paths.mjs")], {
    encoding: "utf8", cwd: root,
    env: { ...process.env, GITHUB_HEAD_REF: "a-branch", GITHUB_EVENT_PATH: event, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", GITHUB_BASE_REF: "master", CI_PR_LABELS: "", CI_PATHS_PINS: "current", CI_PR_FAST_FILE: sw, CI_PR_LIGHT: "true", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
}
writeFileSync(event, JSON.stringify({ action: "synchronize" }));

test("every target a suite names is run for a pull request that changes the suite, or left out for a reason", async () => {
  const { headers, suites } = await load("web-tests.mjs"), { ran, leftOut, TARGETS, LEFT_OUT } = await load("changed-suites.mjs");
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const all = suites().flatMap((f: string) => headers(f, readFileSync(f, "utf8"))), targets = new Set<string>(all.filter((h: any) => h.kind === "run").map((h: any) => h.target));
    if (all.some((h: any) => h.kind === "inline")) targets.add("inline");
    for (const t of targets) assert.ok(ran(t) !== !!leftOut(t), `${t}: exactly one of GROUND and LEFT_OUT (scripts/changed-suites.mjs)`);
    for (const t of TARGETS) assert.ok(targets.has(t), `${t}: no suite names it`);
    for (const t of Object.keys(LEFT_OUT)) assert.ok([...targets].some((x) => x === t || x.split(/[./]/)[0] === t), `${t}: no suite names it`);
  } finally { process.chdir(cwd); }
});

test("a fast pull request that changes a browser suite has the web-runner job, and no other suite's", () => {
  for (const f of ["web/agents/test-agents-smoke.mjs", "web/workspace/hostlink/test-hostlink-page.mjs", "web/board/test-idb-left.mjs"]) {
    const o = classify([f]);
    assert.deepEqual([o.pr_fast, o.web_runner, o.web, o.full, o.web_matrix], ["true", "true", "false", "false", "[]"], f);
    assert.equal(o.web_runner_shards, '["1/1"]', `${f}: one job`);
  }
  // (a source alone, a suite every pull request runs, one that is gone, one a workflow's own step runs, one of the long tier alone)
  for (const f of ["web/agents/page.ts", "host/test/test-load.mjs", "web/agents/test-agents-gone.mjs", "web/share/test-runner-engines.mjs", "web/agents/test-spoken.mjs"]) assert.equal(classify([f]).web_runner, "false", f);
  assert.equal(classify(["web/agents/page.ts", "web/agents/test-agents-smoke.mjs"], { CI_PR_FAST_FILE: join(dir, "none"), CI_PR_LIGHT: "false" }).full, "true", "without the switch: as before");
});

test("reviews-complete: every node-tests shard, in the run the label starts and not after a push", () => {
  const all = "[1,2,3,4,5,6,7,8]", some = classify(["README.md"]).node_tests_shards;
  assert.notEqual(some, all);
  const at = (action: string, label = "", labels = "reviews-complete") => { writeFileSync(event, JSON.stringify({ action, ...(label ? { label: { name: label } } : {}) })); return classify(["README.md"], { CI_PR_LABELS: labels }).node_tests_shards; };
  assert.equal(at("labeled", "reviews-complete"), all);
  assert.equal(at("labeled", "reviews-complete", "other,reviews-complete"), all);
  // (the label there already, and the run begun by something else)
  for (const [action, label] of [["labeled", "other"], ["unlabeled", "other"], ["synchronize"], ["reopened"], ["ready_for_review"]]) assert.equal(at(action, label), some, `${action} ${label ?? ""}`);
  assert.equal(at("labeled", "other", "other"), some);
  // (with the path-aware plan on: what these gates chose isn't in what the plan skips)
  const skips = (files: string[], label: string) => { writeFileSync(event, JSON.stringify({ action: "labeled", label: { name: label } })); return classify(files, { CI_PR_LABELS: label, CI_PATH_AWARE: "true" }).plan_skip; };
  assert.match(skips(["web/latex/test-latex-app.mjs"], "other"), /,node-tests,/);
  assert.doesNotMatch(skips(["web/latex/test-latex-app.mjs"], "other"), /,web-runner,/);
  assert.doesNotMatch(skips(["web/latex/test-latex-app.mjs"], "reviews-complete"), /,(?:web-runner|node-tests),/);
});

test("in the job: the merge's own changes, the changed runs alone, each target's builds before it", async () => {
  const { runChanged } = await load("changed-suites.mjs");
  const run = (target: string, file: string) => ({ kind: "run", target, file, env: [], args: [] });
  const said: string[] = [];
  const go = (runs: any[], fail = "", code = 3) => { said.length = 0; return runChanged(runs, async (its: any[], t: string) => { said.push(`${t}: ${its.map((r) => r.file).join(" ")}`); return t === fail ? code : 0; }, (argv: string[], env: Record<string, string>) => { said.push([...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...argv].join(" ")); return 0; }); };
  assert.equal(await go([run("web-artifacts.1", "c"), run("web-sync.2", "b"), run("web-runner", "a"), run("web-sync.1", "d"), run("web-artifacts.1", "e")]), 0);
  assert.deepEqual(said, ["web-runner: a", "scripts/ci-npm-ci.sh web/site", "scripts/ci-npm-ci.sh web/test-workers", "web-sync.1: d", "web-sync.2: b", "SAGEBRUSH_AGENTS=1 bun web/build.ts", "web-artifacts.1: c e"]);
  // (one that fails doesn't keep the others from running)
  assert.equal(await go([run("web-runner", "a"), run("web-sync-ops", "b")], "web-runner"), 3);
  assert.deepEqual(said, ["web-runner: a", "web-sync-ops: b"]);
  assert.equal(await go([]), 1);
  // (cancelled in one: nothing more is started)
  for (const code of [143, 130]) {
    assert.equal(await go([run("web-runner", "a"), run("web-sync.1", "b"), run("web-artifacts.1", "c")], "web-runner", code), code);
    assert.deepEqual(said, ["web-runner: a"]);
  }
  // (the browser and the settings of its own job's step; a header's own value wins)
  const envs: Record<string, any> = {};
  await runChanged([{ ...run("web-browser/preload", "a"), env: ["PORT=1"] }, { ...run("web-browser/board-a", "b"), env: ["CHROME=chromium"] }, run("web-runner", "c")], async (its: any[], t: string) => { envs[t] = Object.fromEntries(its[0].env.map((e: string) => e.split("="))); return 0; }, () => 0);
  assert.deepEqual(envs, { "web-browser/preload": { CHROME: "google-chrome", PORT: "1" }, "web-browser/board-a": { CHROME: "chromium", BOARD_PAINT_GATE: "0" }, "web-runner": {} });
});

test("in the job: a shallow checkout of the merge finds what the pull request changes, and only a fast one", () => {
  const up = join(dir, "up"), here = join(dir, "here");
  const git = (cwd: string, ...a: string[]) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const write = (f: string, text: string) => { mkdirSync(dirname(join(up, f)), { recursive: true }); writeFileSync(join(up, f), text); };
  mkdirSync(up);
  git(up, "init", "-q", "-b", "master");
  const suite = (t: string, what: string) => `// ci: ${t} order=1\nconsole.log(${JSON.stringify(what)});\n`;
  write(".github/pr-ci-fast", "true\n");
  write("web/test-old.mjs", suite("web-runner", "old suite")); write("web/test-gone.mjs", suite("web-runner", "gone"));
  write("test/quarantine.json", readFileSync(join(root, "test", "quarantine.json"), "utf8"));
  git(up, "add", "."); git(up, "commit", "-qm", "base");
  git(up, "checkout", "-qb", "pr");
  write("web/test-new.mjs", suite("web-sync-ops", "new suite")); git(up, "rm", "-q", "web/test-gone.mjs"); git(up, "add", "."); git(up, "commit", "-qm", "pr");
  git(up, "checkout", "-q", "master"); write("web/test-theirs.mjs", suite("web-runner", "master's own")); git(up, "add", "."); git(up, "commit", "-qm", "later");
  git(up, "checkout", "-qb", "merge"); git(up, "merge", "-q", "--no-ff", "-m", "merge", "pr");
  git(up, "config", "uploadpack.allowAnySHA1InWant", "true");
  const sha = git(up, "rev-parse", "HEAD");
  git(dir, "clone", "-q", "--depth=1", "-b", "merge", `file://${up}`, here);
  const env = { ...process.env, GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "pr", GITHUB_SHA: sha, GITHUB_EVENT_PATH: event };
  const run = (e: Record<string, string> = {}, labels: string[] = [], shard: string[] = ["--shard", "1/1"]) => {
    writeFileSync(event, JSON.stringify({ action: "opened", pull_request: { labels: labels.map((name) => ({ name })) } }));
    const r = spawnSync(process.execPath, [join(root, "scripts", "web-tests.mjs"), "run", "web-runner", ...shard], { cwd: here, encoding: "utf8", env: { ...env, ...e } });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const fast = run();
  assert.equal(fast.status, 0, fast.out);
  assert.match(fast.out, /new suite/);
  assert.doesNotMatch(fast.out, /old suite|gone|master's own/);
  // (a train's, and one labelled full-ci: the job's own list)
  for (const r of [run({ GITHUB_HEAD_REF: "batch/x" }), run({}, ["full-ci"])]) {
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /old suite/);
    assert.doesNotMatch(r.out, /new suite/);
  }
  // (one of several shards is never the changed suites': they'd be run by none, or by each)
  const halves = ["1/2", "2/2"].map((k) => run({}, [], ["--shard", k]).out);
  assert.doesNotMatch(halves.join(""), /new suite/);
  assert.equal(halves.join("").match(/^old suite$/gm)?.length, 1);
});
