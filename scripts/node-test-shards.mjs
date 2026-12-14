// node-test-shards.mjs: which node-tests shards hold the tests a change's paths can trip (test/node-test-paths.json).
// PR CI fast runs node-tests shard 1 of 5 alone (scripts/ci-paths.mjs), so a change whose test sits in another shard
// boards a train untested: the queue's 17:30Z analysis, Dec 14 2026, found 6 of 14 member-red trains were #7659 and
// #11098, each breaking a shard-3 test its own fast run never ran.  The coordinator's ruling: select the shards by
// path -> test -> shard.  The shard of a test is computed exactly as node-tests' run step plans it (scripts/quarantine.mjs
// shardFiles, the tracked weights, SHARD_SLOTS), over node-tests' file list derived without a build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARD_SLOTS, WEIGHTS, shardFiles } from "./quarantine.mjs";

export const PATHS = fileURLToPath(new URL("../test/node-test-paths.json", import.meta.url));
export const SHARDS = 5;
const ROOT = fileURLToPath(new URL("..", import.meta.url));

export function readWeights(file = WEIGHTS) {
  const w = JSON.parse(readFileSync(file, "utf8"));
  if (w === null || typeof w !== "object" || Array.isArray(w)) throw new Error(`${file}: not a {file: seconds} object`);
  return w;
}

// (the mapping, strictly: rules of {paths: [regex], tests: ["dist/test/X.test.js"], examples: [path]}; anything else throws)
export function readRules(file = PATHS) {
  const d = JSON.parse(readFileSync(file, "utf8"));
  if (!d || !Array.isArray(d.rules)) throw new Error(`${file}: no rules array`);
  return d.rules.map((r, i) => {
    const ok = (a, re) => Array.isArray(a) && a.length > 0 && a.every((s) => typeof s === "string" && (!re || re.test(s)));
    if (!ok(r.paths) || !ok(r.tests, /^dist\/test\/[^/]+\.test\.js$/) || !ok(r.examples)) throw new Error(`${file}: rule ${i} malformed`);
    return { why: r.why ?? "", paths: r.paths.map((p) => new RegExp(p)), tests: r.tests, examples: r.examples };
  });
}

// node-tests' files as its run step finds them (ci.yml: *.test.js at depth 1 of dist/test and target, less magma.test.js,
// matlab.test.js and sprig*.test.js), without a build: dist/test/X.test.js for each test/X.test.ts (tsc: rootDir ".",
// outDir "dist").  target/'s files are the build's own: read from disk when target/ exists (a built tree), else taken from
// the weights' keys (the changes job has no build).  test/node-test-shards.test.ts checks this list against the built one.
const skipped = (b) => b === "magma.test.js" || b === "matlab.test.js" || /^sprig.*\.test\.js$/.test(b);
export function targetFiles(root = ROOT, weights = readWeights()) {
  const dir = join(root, "target");
  if (existsSync(dir)) return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".test.js")).map((e) => `target/${e.name}`);
  return Object.keys(weights).filter((k) => /^target\/[^/]+\.test\.js$/.test(k));
}
export function nodeTestFiles(root = ROOT, weights = readWeights(), target = targetFiles(root, weights)) {
  const dist = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts")).map((f) => `dist/test/${f.slice(0, -3)}.js`);
  return [...dist, ...target].filter((f) => !skipped(f.split("/").pop())).sort();
}

// The shard (1..SHARDS) node-tests runs `test` in, or null if it isn't one of `files`.
export function shardOf(test, files, weights) {
  if (!files.includes(test)) return null;
  for (let k = 1; k <= SHARDS; k++) if (shardFiles(files, [k, SHARDS], weights, SHARD_SLOTS).includes(test)) return k;
  return null;
}

// The shards a change's paths need beyond shard 1: sorted, without duplicates.  A mapped test that isn't in node-tests'
// list (renamed, deleted) selects every shard: never fewer than the rule meant.  Without a build, target/'s files are only
// known from the weights, which can be stale (a weighted file the build no longer makes, or the reverse: Codex on #15521),
// so each test's shard is taken under both lists, with and without them, and both are selected when they differ.
export function pathShards(changed, { rules = readRules(), weights = readWeights(), files = null, root = ROOT } = {}) {
  const tests = new Set();
  for (const r of rules) if (changed.some((p) => r.paths.some((re) => re.test(p)))) r.tests.forEach((t) => tests.add(t));
  if (!tests.size) return [];
  const built = existsSync(join(root, "target"));
  const lists = files ? [files] : built ? [nodeTestFiles(root, weights)] : [nodeTestFiles(root, weights), nodeTestFiles(root, weights, [])];
  const out = new Set();
  for (const t of tests) {
    for (const all of lists) {
      const k = shardOf(t, all, weights);
      if (k === null) return Array.from({ length: SHARDS }, (_, i) => i + 1);
      out.add(k);
    }
  }
  return [...out].sort((a, b) => a - b);
}
