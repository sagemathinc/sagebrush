import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// str.join over a generator expression as CPython 3.14.10: an exact str joins an eager list (its join makes the
// argument a list first), anything else gets the generator; errors and order unchanged. test/genexp_join_cases.py; its .out is
// CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/genexp_join_cases.py");
const OUT = join(ROOT, "test/genexp_join_cases.out");

test("str.join over a generator expression: CPython 3.14.10's output", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
