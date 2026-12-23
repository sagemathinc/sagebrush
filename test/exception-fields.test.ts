import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// An exception's C fields (args, OSError's errno, SyntaxError's lineno, ...) are descriptors, never entries of its
// __dict__, and it pickles as CPython's (src/runtime/types.ts excFields). The .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/exception_fields_cases.py");
const OUT = join(ROOT, "test/exception_fields_cases.out");

test("exceptions' fields, instance dicts and pickles are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("exception_fields_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
