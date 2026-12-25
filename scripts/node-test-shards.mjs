// node-test-shards.mjs: which node-tests shards hold the tests a change's paths can trip (test/node-test-paths.json).
// PR CI fast runs node-tests' FAST_SHARDS alone (scripts/ci-paths.mjs), so a change whose test sits in another shard
// boards a train untested: the queue's 17:30Z analysis, Dec 14 2026, found 6 of 14 member-red trains were #7659 and
// #11098, each breaking a shard-3 test its own fast run never ran.  The coordinator's ruling: select the shards by
// path -> test -> shard.  The shard of a test is computed exactly as node-tests' run step plans it (scripts/quarantine.mjs
// shardFiles, the tracked weights, SHARD_SLOTS), over node-tests' file list derived without a build.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARD_SLOTS, WEIGHTS, shardFiles } from "./quarantine.mjs";

export const PATHS = fileURLToPath(new URL("../test/node-test-paths.json", import.meta.url));
export const SHARDS = 8;
// The shards an ordinary pull request under PR CI fast runs whatever it changes.  Two of the eight: they carry a quarter
// of the work, where shard 1 of five was a fifth; scripts/test-quarantine.mjs holds them to at least a fifth of it, and
// of the files, so that new weights can't leave them a few long files.
export const FAST_SHARDS = [1, 2];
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
// outDir "dist"), and target/'s from the weights (the build generates them).  test/node-test-shards.test.ts checks this
// list against the built one, so a drift fails there, deterministically.
const skipped = (b) => b === "magma.test.js" || b === "matlab.test.js" || /^sprig.*\.test\.js$/.test(b);
export function nodeTestFiles(root = ROOT, weights = readWeights()) {
  const dist = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts")).map((f) => `dist/test/${f.slice(0, -3)}.js`);
  const target = Object.keys(weights).filter((k) => /^target\/[^/]+\.test\.js$/.test(k));
  return [...dist, ...target].filter((f) => !skipped(f.split("/").pop())).sort();
}

const shardLists = new WeakMap();
// The shard (1..SHARDS) node-tests runs `test` in, or null if it isn't one of `files`.
export function shardOf(test, files, weights) {
  if (!files.includes(test)) return null;
  // (every shard's list worked out once for a list of files and its weights, not again for each test asked about)
  const had = shardLists.get(files), lists = had?.weights === weights ? had.lists : Array.from({ length: SHARDS }, (_, i) => new Set(shardFiles(files, [i + 1, SHARDS], weights, SHARD_SLOTS)));
  shardLists.set(files, { weights, lists });
  const k = lists.findIndex((l) => l.has(test));
  return k < 0 ? null : k + 1;
}

// The shards a change's paths need, among FAST_SHARDS or not: sorted, without duplicates.  A mapped test that isn't in node-tests'
// list (renamed, deleted) selects every shard: never fewer than the rule meant.
export function pathShards(changed, { rules = readRules(), weights = readWeights(), files = null } = {}) {
  const tests = new Set();
  for (const r of rules) if (changed.some((p) => r.paths.some((re) => re.test(p)))) r.tests.forEach((t) => tests.add(t));
  if (!tests.size) return [];
  const all = files ?? nodeTestFiles(ROOT, weights);
  const out = new Set();
  for (const t of tests) {
    const k = shardOf(t, all, weights);
    if (k === null) return Array.from({ length: SHARDS }, (_, i) => i + 1);
    out.add(k);
  }
  return [...out].sort((a, b) => a - b);
}
