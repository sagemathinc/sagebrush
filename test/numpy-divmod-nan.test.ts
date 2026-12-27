import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// (test/numpy_divmod_nan_cases.out is NumPy 2.5.1's on x86-64)
test("//, % and divmod of float arrays: a NaN's sign as NumPy's, and the same on every call", () => {
  const cases = __dirname + "/../../test/numpy_divmod_nan_cases";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", cases + ".py"], { encoding: "utf8" });
  assert.equal(got, readFileSync(cases + ".out", "utf8"));
});
