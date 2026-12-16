import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The in-place operators' errors (#3473): a TypeError names the in-place
// symbol, "+=" or "**=", and zero to a negative power is "zero to a
// negative power". test/inplace_errors_cases.py, its output from CPython
// 3.14.10 recorded in test/inplace_errors_cases.expected
const TEST = __dirname + "/../../test/";
test("in-place operators' errors as CPython 3.14.10's", () => {
  const want = readFileSync(TEST + "inplace_errors_cases.expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "inplace_errors_cases.py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `line ${i + 1}`);
});
