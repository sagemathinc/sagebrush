import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const file = __dirname + "/../../test/scipy_sparse_linalg";
const cli = __dirname + "/../src/cli.js";
const want = readFileSync(file + ".out", "utf8");

test("sparse linear algebra and ARPACK tutorial, SciPy 1.18.1", () => {
  const got = execFileSync(process.execPath, [cli, file + ".py"], { encoding: "utf8" });
  assert.equal(got, want);
});

test("the shift rows catch a selector ranking the original spectrum", () => {
  const mutant = `
import scipy.sparse.linalg._eigen as eigen
eigen._transform = lambda w, sigma, mode: w
`;
  const got = execFileSync(process.execPath, [cli, "-c", mutant + readFileSync(file + ".py", "utf8")], { encoding: "utf8" });
  const shifted = (output: string) => output.split("\n").filter(line => line.startsWith("shift normal "));
  assert.ok(shifted(want).length > 0);
  assert.match(shifted(got)[0], /array\(/);
  assert.notDeepEqual(shifted(got), shifted(want));
});
