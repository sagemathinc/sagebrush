import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("NumPy 2.5.1 index expressions, grids, iteration, coordinate conversions and block assembly", () => {
  const cases = __dirname + "/../../test/numpy_index_tricks_cases";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", cases + ".py"], { encoding: "utf8" });
  assert.equal(got, readFileSync(cases + ".out", "utf8"));
});
