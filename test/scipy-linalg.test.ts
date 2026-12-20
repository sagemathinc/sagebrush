import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// SciPy 1.18.1 and NumPy 2.5.1. Compare labels, types, dimensions, integers
// and exception messages exactly, and allow rounding only on numeric leaves.
function compare(got: unknown, want: unknown, where: string) {
  if (Array.isArray(want)) {
    assert.ok(Array.isArray(got), where);
    assert.equal(got.length, want.length, where);
    want.forEach((x, i) => compare(got[i], x, where + "[" + i + "]"));
  } else if (typeof want === "number") {
    assert.ok(typeof got === "number" && Math.abs(got - want) <= 2e-12 + 2e-11 * Math.abs(want),
      where + " expected " + want + ", got " + got);
  } else {
    assert.equal(got, want, where);
  }
}

test("scipy.linalg tutorial, docstring examples, options and errors", () => {
  const path = __dirname + "/../../test/scipy_linalg_cases";
  const want = readFileSync(path + ".expected", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", path + ".py"],
    { encoding: "utf8" }).trimEnd().split("\n");
  for (let i = 0; i < want.length; i++) {
    const label = want[i].slice(0, want[i].indexOf(" ") + 1);
    assert.equal(got[i]?.slice(0, label.length), label, got[i]);
    compare(JSON.parse(got[i].slice(label.length)), JSON.parse(want[i].slice(label.length)), label.trim());
  }
  assert.equal(got.length, want.length);
});

test("scipy.linalg pivoted QR and RQ, exact factors and permutations", () => {
  const path = __dirname + "/../../test/scipy_qr_cases";
  const want = readFileSync(path + ".expected", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", path + ".py"],
    { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => assert.equal(got[i], line));
});
