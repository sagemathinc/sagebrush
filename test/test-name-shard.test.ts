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
    // (a duplicate name, in two files, is refused)
    writeFileSync(join(dir, "x", "dup.ts"), 'test("a", () => {});\n');
    const r = spawnSync(process.execPath, [script, main, "unused.js", "1/2", "--list"], { encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /duplicate test name "a"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// X.weights.json beside X.test.ts: the tests it weighs are packed heaviest first into the least-loaded shard, a test
// it doesn't name goes by its position among those (so one added moves no other), a name it has that is gone is
// ignored, and a weight that isn't a number of seconds is refused; --weigh records them from a spec reporter's log
test("test-name-shard: X.weights.json packs the shards by the tests' seconds; new tests go by position", () => {
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { spawnSync } = require("node:child_process");
  const script = join(__dirname, "..", "..", "scripts", "test-name-shard.mjs");
  const dir = mkdtempSync(join(tmpdir(), "shard-"));
  try {
    const main = join(dir, "x.test.ts");
    const weights = join(dir, "x.weights.json");
    // (keyed by the name's SHA-256, 16 hex digits)
    const { createHash } = require("node:crypto");
    const key = (n: string) => createHash("sha256").update(n).digest("hex").slice(0, 16);
    const keyed = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([n, s]) => [key(n), s]));
    writeFileSync(main, ["a", "b", "c", "d", "e"].map((n) => `test("${n}", () => {});\n`).join(""));
    const list = (i: number, n = 2) => {
      const r = spawnSync(process.execPath, [script, main, "unused.js", `${i}/${n}`, "--list"], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout) as string[];
    };
    // (by position, without weights: a c e | b d)
    assert.deepEqual([list(1), list(2)], [["a", "c", "e"], ["b", "d"]]);
    // (a 10 s, e 9 s, the rest 1 s, and a gone name: heaviest first, each into the least-loaded shard, ties to the
    // lower shard and in the file's order: a, e, then b to 2 (9), c to 1 (10 = 10), d to 2)
    writeFileSync(weights, JSON.stringify({ seconds: keyed({ a: 10, b: 1, c: 1, d: 1, e: 9, gone: 50 }) }));
    assert.deepEqual([list(1), list(2)], [["a", "c"], ["b", "d", "e"]]);
    assert.deepEqual([list(1, 3), list(2, 3), list(3, 3)], [["a"], ["e"], ["b", "c", "d"]]);
    // (two tests added, not weighed: by their own positions, the weighed ones staying where they were)
    writeFileSync(main, ["a", "b", "new1", "c", "d", "e", "new2"].map((n) => `test("${n}", () => {});\n`).join(""));
    assert.deepEqual([list(1), list(2)], [["a", "new1", "c"], ["b", "d", "e", "new2"]]);
    // (a weight that isn't seconds is refused)
    writeFileSync(weights, JSON.stringify({ seconds: keyed({ a: "10" }) }));
    const bad = spawnSync(process.execPath, [script, main, "unused.js", "1/2", "--list"], { encoding: "utf8" });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /not a number of seconds/);
    // (--weigh: the file's tests' seconds from a log, timestamped or not, passed or failed; other names left out)
    const log = join(dir, "job.log");
    writeFileSync(log, "2026-12-04T12:18:33.2279198Z ✔ a (7015.4ms)\n✖ c (1250ms)\n✔ elsewhere (5ms)\n");
    const w = spawnSync(process.execPath, [script, main, "--weigh", log], { encoding: "utf8" });
    assert.equal(w.status, 0, w.stderr);
    assert.deepEqual(JSON.parse(w.stdout), { seconds: keyed({ a: 7, c: 1.3 }) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
