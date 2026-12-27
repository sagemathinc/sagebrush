import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/node-test-shards.mjs and its use in scripts/ci-paths.mjs: under PR CI fast, a change to a path in
// test/node-test-paths.json also runs the node-tests shard holding each test the path can trip (the queue's 17:30Z
// analysis, Dec 14 2026: #7659 and #11098 broke a shard-3 test their own fast runs, shard 1 alone, never ran).
const root = join(__dirname, "..", "..");
const script = join(root, "scripts", "ci-paths.mjs");
for (const name of ["GITHUB_BASE_REF", "GITHUB_HEAD_REF", "GITHUB_REF_NAME"]) delete process.env[name];
const dir = mkdtempSync(join(tmpdir(), "node-test-shards-"));
const fastFile = join(dir, "pr-ci-fast");
writeFileSync(fastFile, "true\n");
const FAST = { CI_PR_FAST_FILE: fastFile, GITHUB_BASE_REF: "master" };

function classify(files: string[], env: Record<string, string> = {}): Record<string, string> {
  const list = join(dir, "files.txt");
  writeFileSync(list, files.join("\n") + "\n");
  const r = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, CI_PATHS_FILES: list, GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: "", CI_PATHS_PINS: "current", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=") as [string, string]));
}

// (the module is ESM; this suite compiles to CommonJS, so it loads it with a dynamic import)
const load = () => import(join(root, "scripts", "node-test-shards.mjs")) as Promise<any>;

test("node-test-paths.json is well formed: every rule's tests exist as test/X.test.ts and every example matches its rule", async () => {
  const m = await load();
  const rules = m.readRules();
  assert.ok(rules.length >= 2);
  for (const r of rules) {
    for (const t of r.tests) assert.ok(existsSync(join(root, "test", t.slice("dist/test/".length).replace(/\.js$/, ".ts"))), t);
    for (const e of r.examples) assert.ok(r.paths.some((re: RegExp) => re.test(e)), `${e} matches no path of its rule`);
  }
});

test("PR CI fast: a mapped path's shard is selected beside the fast shards, for every rule's every example", async () => {
  const m = await load();
  const weights = m.readWeights();
  const files = m.nodeTestFiles(root, weights);
  for (const r of m.readRules()) {
    for (const e of r.examples) {
      const shards = JSON.parse(classify([e], FAST).node_tests_shards);
      assert.ok(m.FAST_SHARDS.every((k: number) => shards.includes(k)), `${e}: the fast shards kept`);
      for (const t of r.tests) {
        const k = m.shardOf(t, files, weights);
        assert.ok(k !== null, `${t} is in node-tests' list`);
        assert.ok(shards.includes(k), `${e} -> ${t} is in shard ${k}, but the fast run selects ${JSON.stringify(shards)}`);
      }
    }
  }
});

test("PR CI fast: an unmapped path keeps shards 1 and 2 alone; a train, a push and full-ci keep all eight", () => {
  assert.equal(classify(["lib/_sage_ec.py"], FAST).node_tests_shards, "[1,2]");
  assert.equal(classify(["lib/matplotlib/pyplot.py"], { ...FAST, GITHUB_HEAD_REF: "batch/train-9" }).node_tests_shards, "[1,2,3,4,5,6,7,8]");
  assert.equal(classify(["lib/matplotlib/pyplot.py"], { GITHUB_BASE_REF: "master" }).node_tests_shards, "[1,2,3,4,5,6,7,8]");
  assert.equal(classify(["lib/matplotlib/pyplot.py"], { ...FAST, CI_PR_LABELS: "full-ci" }).node_tests_shards, "[1,2,3,4,5,6,7,8]");
  assert.equal(classify(["lib/matplotlib/pyplot.py"], { ...FAST, GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master" }).node_tests_shards, "[1,2,3,4,5,6,7,8]");
});

test("fail safe: a mapped test missing from node-tests' list selects every shard", async () => {
  const m = await load();
  const rules = [{ why: "", paths: [/^x\//], tests: ["dist/test/no-such.test.js"], examples: ["x/a"] }];
  assert.deepEqual(m.pathShards(["x/a"], { rules, weights: {}, files: ["dist/test/a.test.js"] }), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(m.pathShards(["y/a"], { rules, weights: {}, files: ["dist/test/a.test.js"] }), []);
});

test("the derived file list is node-tests' own: dist/test and target's *.test.js at depth 1, less magma, matlab and sprig* (built trees only)", async (t) => {
  if (!existsSync(join(root, "dist", "test"))) return t.skip("no build here: dist/test is missing");
  const m = await load();
  const skipped = (b: string) => b === "magma.test.js" || b === "matlab.test.js" || /^sprig.*\.test\.js$/.test(b);
  const found = (d: string) => (existsSync(join(root, d)) ? readdirSync(join(root, d), { withFileTypes: true }) : [])
    .filter((e) => e.isFile() && e.name.endsWith(".test.js") && !skipped(e.name)).map((e) => `${d}/${e.name}`);
  const built = [...found("dist/test"), ...found("target")].sort();
  const derived = m.nodeTestFiles(root, m.readWeights());
  // (target/'s files come from the weights: a built one the weights don't name, or the reverse, is a drift too)
  assert.deepEqual(derived, built);
});
