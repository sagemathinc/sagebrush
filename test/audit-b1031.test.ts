import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CASES = join(__dirname, "../../test/audit_b1031_cases.py");
const CLI = join(__dirname, "../src/cli.js");
const reference = readFileSync(CASES.replace(/\.py$/, ".out"), "utf8");

test("B1031 Python P1 and P2 findings match the recorded CPython rows", () => {
  const actual = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" });
  const got = actual.split("\n");
  const want = reference.split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `B1031 row ${want[i]}`);
});

for (const name of ["audit_b1031_operator", "audit_b1031_operator_star"]) {
  test(`B1031 review rounds: _operator imported on its own has its functions, as CPython's (${name})`, () => {
    const file = join(__dirname, `../../test/${name}.py`);
    const actual = execFileSync(process.execPath, [CLI, file], { encoding: "utf8" });
    assert.equal(actual, readFileSync(file.replace(/\.py$/, ".out"), "utf8"));
  });
}

test("B1031 review round: pickle's NEWOBJ_EX passes a dict subclass's keywords as stored, while f(**m) still honours its overrides, as CPython 3.14.10", () => {
  const file = join(__dirname, "../../test/audit_b1031_pickle_kwargs.py");
  const actual = execFileSync(process.execPath, [CLI, file], { encoding: "utf8" });
  assert.equal(actual, readFileSync(file.replace(/\.py$/, ".out"), "utf8"));
});
