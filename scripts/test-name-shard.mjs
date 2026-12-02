#!/usr/bin/env node
// ci: inline (ci.yml)

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// (--list: print the shard's test names, one JSON array, and run nothing)
const [sourceFile, compiledFile, shard, mode] = process.argv.slice(2);
const match = /^(\d+)\/(\d+)$/.exec(shard ?? "");
if (!sourceFile || !compiledFile || !match) {
  console.error("usage: test-name-shard.mjs SOURCE COMPILED I/N [--list]");
  process.exit(2);
}
const index = Number(match[1]);
const total = Number(match[2]);
if (index < 1 || index > total) throw new Error(`bad shard ${shard}`);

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
  // (a test(...) call anywhere else, as in a loop or a function, registers a test no shard's pattern selects: it
  // would run unsharded but never in CI, so it is refused; a subtest, t.test(...), runs inside its parent)
  const all = [...source.matchAll(/(?<![.\w$])test\(/g)].length;
  if (all !== calls) {
    throw new Error(`${file}: ${all - calls} test(...) call(s) not at the top level (in a loop or a function): every test must be a top-level test("literal name", ...) for the shards to select it`);
  }
  names.push(...found);
}
// (a name twice would match in both shards' patterns: each test must be selected by exactly one shard)
const duplicate = names.find((name, position) => names.indexOf(name) !== position);
if (duplicate !== undefined) throw new Error(`${sourceFile}: duplicate test name ${JSON.stringify(duplicate)}`);
const selected = names.filter((_, position) => position % total === index - 1);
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
console.error(`${sourceFile} (+${rowFiles.length} row files): shard ${shard}, ${selected.length}/${names.length} tests`);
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
