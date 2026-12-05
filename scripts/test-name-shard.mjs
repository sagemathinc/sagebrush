#!/usr/bin/env node
// ci: inline (ci.yml)

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

// (--list: print the shard's test names, one JSON array, and run nothing.  --weigh: print the seconds each of SOURCE's
//  tests took in the given logs of node --test's spec reporter, CI's job logs, as X.weights.json, below, holds them)
const argv = process.argv.slice(2);
const weigh = argv[1] === "--weigh";
const [sourceFile, compiledFile, shard, mode] = argv;
const match = /^(\d+)\/(\d+)$/.exec(shard ?? "");
if (!sourceFile || !compiledFile || (!weigh && !match)) {
  console.error("usage: test-name-shard.mjs SOURCE COMPILED I/N [--list]\n       test-name-shard.mjs SOURCE --weigh LOG...");
  process.exit(2);
}
const index = Number(match?.[1]);
const total = Number(match?.[2]);
if (!weigh && (index < 1 || index > total)) throw new Error(`bad shard ${shard}`);

// the names of X.test.ts's top-level tests, then those of each row file in the sibling directory X/ (sorted, a file
// starting with "_" being shared code), in the order X.test.ts's loader registers them (test/magma.test.ts)
const rowDir = sourceFile.endsWith(".test.ts") ? sourceFile.slice(0, -".test.ts".length) : null;
const rowFiles = rowDir && existsSync(rowDir)
  ? readdirSync(rowDir).filter((f) => f.endsWith(".ts") && !f.startsWith("_")).sort().map((f) => join(rowDir, f))
  : [];
const names = [];
for (const file of [sourceFile, ...rowFiles]) {
  const source = readFileSync(file, "utf8");
  const calls = [...source.matchAll(/^test\(/gm)].length;
  const found = [...source.matchAll(/^test\("((?:\\.|[^"\\])*)"/gm)]
    .map((item) => JSON.parse(`"${item[1]}"`));
  if (found.length !== calls) {
    throw new Error(`${file}: all ${calls} top-level test names must be string literals (${found.length} are)`);
  }
  names.push(...found);
}
// (a name twice would match in both shards' patterns: each test must be selected by exactly one shard)
const duplicate = names.find((name, position) => names.indexOf(name) !== position);
if (duplicate !== undefined) throw new Error(`${sourceFile}: duplicate test name ${JSON.stringify(duplicate)}`);
// (a test's key in X.weights.json: its name's SHA-256, 16 hex digits, not the name itself, so the file copies no test
//  name's text (scripts/public-text.mjs checks every tracked file); two names with one key are refused)
const key = (name) => createHash("sha256").update(name).digest("hex").slice(0, 16);
const keys = names.map(key);
const clash = keys.find((k, position) => keys.indexOf(k) !== position);
if (clash !== undefined) throw new Error(`${sourceFile}: two test names have the key ${clash}`);
if (weigh) {
  // (a passed or failed test's line: "✔ NAME (12.3ms)", after the log's timestamp if it has one)
  const known = new Set(names), seconds = {};
  for (const log of argv.slice(2)) {
    for (const line of readFileSync(log, "utf8").split("\n")) {
      const m = /^(?:\S+Z )?[✔✖] (.*) \(([0-9.]+)ms\)\r?$/.exec(line);
      if (m && known.has(m[1])) seconds[m[1]] = Math.round(Number(m[2]) / 100) / 10;
    }
  }
  console.log(JSON.stringify({ seconds: Object.fromEntries(names.filter((n) => n in seconds).map((n) => [key(n), seconds[n]])) }, null, 1));
  process.exit(0);
}
// (the shards' times: X.weights.json beside X.test.ts, the seconds its tests took (--weigh), packs the tests it names
//  (by key, below) heaviest first, each into the shard with the least time so far, so that the shards take about as long; without
//  it, or for a test it doesn't name (one added since), the I-th of those goes to shard I mod N.  So a test added
//  moves no other between shards, and a name it has that is gone (renamed or removed) is ignored)
const weightsFile = sourceFile.endsWith(".test.ts") ? sourceFile.slice(0, -".test.ts".length) + ".weights.json" : null;
const weights = weightsFile && existsSync(weightsFile) ? JSON.parse(readFileSync(weightsFile, "utf8")).seconds : {};
for (const [name, s] of Object.entries(weights)) {
  if (!(typeof s === "number" && s >= 0)) throw new Error(`${weightsFile}: ${JSON.stringify(name)}: not a number of seconds`);
}
const shardOf = new Map(), load = Array(total).fill(0);
const weight = (n) => weights[key(n)];
const weighed = names.filter((n) => Object.hasOwn(weights, key(n)));
// (heaviest first, ties in the file's order; into the least-loaded shard, ties to the lowest)
for (const n of [...weighed].sort((a, b) => weight(b) - weight(a) || names.indexOf(a) - names.indexOf(b))) {
  const k = load.indexOf(Math.min(...load));
  shardOf.set(n, k);
  load[k] += weight(n);
}
names.filter((n) => !shardOf.has(n)).forEach((n, position) => shardOf.set(n, position % total));
const selected = names.filter((n) => shardOf.get(n) === index - 1);
if (selected.length === 0) throw new Error(`${sourceFile}: shard ${shard} is empty`);
if (mode === "--list") {
  console.log(JSON.stringify(selected));
  process.exit(0);
}
const escape = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const pattern = `^(?:${selected.map(escape).join("|")})$`;
const concurrency = process.env.SAGEBRUSH_CPUS;
if (concurrency && !/^[1-9]\d*$/.test(concurrency)) {
  throw new Error(`bad SAGEBRUSH_CPUS ${JSON.stringify(concurrency)}`);
}
console.error(`${sourceFile} (+${rowFiles.length} row files): shard ${shard}, ${selected.length}/${names.length} tests` +
  (weighed.length ? `, ${Math.round(load[index - 1])} s of ${weighed.length} weighed` : ""));
const result = spawnSync(process.execPath, [
  "--test",
  ...(concurrency ? [`--test-concurrency=${concurrency}`] : []),
  `--test-name-pattern=${pattern}`,
  compiledFile,
], {
  env: process.env,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
