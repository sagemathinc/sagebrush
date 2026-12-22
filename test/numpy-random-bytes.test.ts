import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// numpy.random.bytes, the global RandomState's (#6641), and RandomState.bytes / Generator.bytes (lib/numpy/random.py
// _bytes), as NumPy 2.5.1's: ((length - 1) / 4 + 1) 32-bit words in C's division, each 4 bytes little-endian, cut
// to [:length], so a seeded stream gives NumPy's bytes and leaves the generator where NumPy's does.
// test/numpy_random_bytes_cases.py's .out is NumPy 2.5.1's (its python -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/numpy_random_bytes_cases.py");
const OUT = join(ROOT, "test/numpy_random_bytes_cases.out");

test("numpy.random.bytes, RandomState.bytes and Generator.bytes are NumPy 2.5.1's (lengths, edge lengths, refusals)", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 50, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `numpy_random_bytes_cases.py line ${i + 1}`);
});
