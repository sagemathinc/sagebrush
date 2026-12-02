import test from "node:test";
import assert from "node:assert/strict";

// scripts/test-name-shard.mjs: the shards of X.test.ts and its row files under X/ partition the names, each test
// in exactly one shard; a row file added keeps every earlier test in its shard; a duplicate name is refused
test("test-name-shard: the shards of a test file and its row directory partition its names, stably", () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const script = join(__dirname, "..", "..", "scripts", "test-name-shard.mjs");
  const dir = mkdtempSync(join(tmpdir(), "shard-"));
  try {
    const main = join(dir, "x.test.ts");
    writeFileSync(main, 'test("a", () => {});\ntest("b", () => {});\ntest("c \\"q\\"", () => {});\n');
    mkdirSync(join(dir, "x"));
    writeFileSync(join(dir, "x", "_shared.ts"), 'test("not a row", () => {});\n');
    writeFileSync(join(dir, "x", "m.ts"), 'test("m1", () => {});\ntest("m2", () => {});\n');
    const list = (i: number) => {
      const r = spawnSync(process.execPath, [script, main, "unused.js", `${i}/2`, "--list"], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout) as string[];
    };
    const before = [list(1), list(2)];
    assert.deepEqual([...before[0], ...before[1]].sort(), ["a", "b", 'c "q"', "m1", "m2"].sort());
    assert.deepEqual(before[0].filter((n) => before[1].includes(n)), []);
    // (a row file added after the others: no earlier test changes shard)
    writeFileSync(join(dir, "x", "z.ts"), 'test("z1", () => {});\n');
    const after = [list(1), list(2)];
    for (const k of [0, 1]) for (const n of before[k]) assert.ok(after[k].includes(n), `${n} moved shard`);
    // (a test registered in a loop, which no shard's pattern would select, is refused)
    writeFileSync(join(dir, "x", "loop.ts"), 'for (const k of [1, 2]) {\n  test(`row ${k}`, () => {});\n}\n');
    const loop = spawnSync(process.execPath, [script, main, "unused.js", "1/2", "--list"], { encoding: "utf8" });
    assert.notEqual(loop.status, 0);
    assert.match(loop.stderr, /not at the top level/);
    rmSync(join(dir, "x", "loop.ts"));
    // (a duplicate name, in two files, is refused)
    writeFileSync(join(dir, "x", "dup.ts"), 'test("a", () => {});\n');
    const r = spawnSync(process.execPath, [script, main, "unused.js", "1/2", "--list"], { encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /duplicate test name "a"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
