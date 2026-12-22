import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// PEP 479 for generator expressions a consumer runs eagerly (tuple, sum, any, sorted, str.join, ...): a StopIteration
// inside becomes RuntimeError with it as __cause__, as CPython 3.14.10. test/genexp_pep479_cases.py; its .out is
// CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/genexp_pep479_cases.py");
const OUT = join(ROOT, "test/genexp_pep479_cases.out");

test("eager generator expressions: PEP 479, CPython 3.14.10's output", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
