import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Distinct 64-bit hashes that share a double: the keys go to different buckets, so no __eq__ is called for them.
// test/hash_buckets_cases.py counts the calls; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/hash_buckets_cases.py");
const OUT = join(ROOT, "test/hash_buckets_cases.out");

test("dicts and sets: keys whose 64-bit hashes follow each other are told apart without __eq__", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
