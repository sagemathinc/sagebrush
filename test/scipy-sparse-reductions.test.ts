import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** the lines a recorded program gives here, against those SciPy 1.18.1 gave */
function same(name: string): void {
  const rows = __dirname + "/../../test/" + name;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", rows + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(rows + ".out", "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  assert.deepEqual(got.filter((line, i) => line !== want[i]), []);
}

test("max, min, argmax and argmin add a matrix's repeated entries up in it only where SciPy does", () => same("scipy_sparse_reductions"));

test("sum and mean into a matrix or an array, as in SciPy", () => same("scipy_sparse_out"));

test("norms of matrices with repeated entries, as in SciPy", () => same("scipy_sparse_norm"));
