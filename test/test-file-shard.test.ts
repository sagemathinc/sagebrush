import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/test-file-shard.mjs: CI's node-tests split by weight. Every file in exactly one shard, the same split
// every time, the median for a file the table doesn't list.
const root = join(__dirname, "..", "..");
const script = join(root, "scripts", "test-file-shard.mjs");
const committed = join(root, "scripts", "test-file-weights.json");

function weights(seconds: Record<string, number>): string {
  const file = join(mkdtempSync(join(tmpdir(), "test-file-shard-")), "weights.json");
  writeFileSync(file, JSON.stringify({ seconds }));
  return file;
}

function shard(table: string, spec: string, files: string[]) {
  const run = spawnSync(process.execPath, [script, table, spec, ...files], { encoding: "utf8" });
  return { status: run.status, stderr: run.stderr, files: run.stdout.split("\0").filter((name) => name !== "") };
}

function all(table: string, total: number, files: string[]): string[][] {
  return Array.from({ length: total }, (_, index) => {
    const run = shard(table, `${index + 1}/${total}`, files);
    assert.equal(run.status, 0, run.stderr);
    return run.files;
  });
}

// the committed table's own names, as CI lists them, plus names it has never seen
const listed = Object.keys(JSON.parse(readFileSync(committed, "utf8")).seconds)
  .map((name) => `dist/test/${name}.js`)
  .concat(["dist/test/new-one.test.js", "target/new-two.test.js"])
  .sort();

test("the union of the shards is the file list, each file once, in the order given", () => {
  for (const total of [1, 2, 3, 5]) {
    const parts = all(committed, total, listed);
    assert.deepEqual(parts.flat().sort(), listed);
    assert.equal(new Set(parts.flat()).size, listed.length);
    for (const part of parts) assert.deepEqual(part, listed.filter((file) => part.includes(file)));
  }
});

test("the split is the same every run and for any order of the list", () => {
  const first = all(committed, 2, listed);
  assert.deepEqual(all(committed, 2, listed), first);
  const reversed = all(committed, 2, [...listed].reverse());
  assert.deepEqual(reversed.map((part) => [...part].sort()), first);
});

test("heaviest first to the least-loaded shard balances the committed table", () => {
  const { seconds } = JSON.parse(readFileSync(committed, "utf8"));
  const loads = all(committed, 2, listed).map((part) =>
    part.reduce((sum, file) => sum + (seconds[file.replace(/^.*\//, "").replace(/\.js$/, "")] ?? 0), 0),
  );
  const largest = Math.max(...(Object.values(seconds) as number[]));
  assert.ok(Math.abs(loads[0] - loads[1]) <= largest, `${loads}`);
});

test("a file the table doesn't list weighs the median", () => {
  // the median of 1, 2, 3, 6 is 2.5: d (6) takes shard 1, c (3), x (2.5) and b (2) fill shard 2 to 7.5, a (1) joins d.
  // Weighing x as 0 or 1 (the least), 3 (the mean) or 6 (the most) gives another split.
  const table = weights({ "a.test": 1, "b.test": 2, "c.test": 3, "d.test": 6 });
  const files = ["a.test.js", "b.test.js", "c.test.js", "d.test.js", "x.test.js"];
  assert.deepEqual(all(table, 2, files), [
    ["a.test.js", "d.test.js"],
    ["b.test.js", "c.test.js", "x.test.js"],
  ]);
});

test("bad arguments, a file listed twice and an empty shard are errors", () => {
  const table = weights({ "a.test": 1 });
  assert.equal(shard(table, "2", ["a.test.js"]).status, 2);
  assert.equal(shard(table, "1/2", []).status, 2);
  assert.notEqual(shard(table, "3/2", ["a.test.js"]).status, 0);
  assert.notEqual(shard(table, "1/2", ["a.test.js", "a.test.js"]).status, 0);
  assert.match(shard(table, "2/2", ["a.test.js"]).stderr, /shard 2\/2 is empty/);
});
