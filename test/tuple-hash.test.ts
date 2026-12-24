import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Tuple hashes as CPython 3.14.10's: tuplehash values for fixed-hash elements, the hash cached on the tuple (an
// element's __hash__ called once), unhashable elements refused every time. test/tuple_hash_cases.py; its .out is
// CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/tuple_hash_cases.py");
const OUT = join(ROOT, "test/tuple_hash_cases.out");

test("tuple hashes: CPython 3.14's values, cached after the first hash", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
