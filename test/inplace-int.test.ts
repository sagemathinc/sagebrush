import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The in-place operators on ints, bools and floats, big ints among them,
// take the binary operator's fast path (#3445) with CPython's results: an
// int subclass's own __imul__ or __rmul__ first, NotImplemented passed
// over, overflow to a big int. test/inplace_int_cases.py, its output from
// CPython 3.14.10 recorded in test/inplace_int_cases.expected
const TEST = __dirname + "/../../test/";
test("in-place operators on ints, bools and floats as CPython 3.14.10's", () => {
  const want = readFileSync(TEST + "inplace_int_cases.expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "inplace_int_cases.py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `line ${i + 1}`);
});
