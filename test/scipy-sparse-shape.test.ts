import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const run = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args],
  { encoding: "utf8" }).trimEnd().split("\n");

test("A.shape = ... reshapes a sparse matrix in every format, and a sparse array refuses it", () => {
  const got = run(__dirname + "/../../test/scipy_sparse_shape.py");
  assert.equal(got.length, 14);
  for (const line of got) assert.match(line, / True$/);
});
