import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The set methods that take an iterable, with items whose 64-bit hash a double doesn't hold (issubset of a list of
// tuples looked them up by a rounded hash and found none). The .out file is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/set_iterable_cases.py");
const OUT = join(ROOT, "test/set_iterable_cases.out");

test("set methods with an iterable: tuples, frozensets, fractions, floats, large ints and own hashes", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
