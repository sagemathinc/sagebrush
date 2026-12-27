import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("scipy.linalg.solve and inv warn of a nearly singular matrix, and a triangular matrix with a 0 on its diagonal is singular", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/scipy_solve_rcond.py"], { encoding: "utf8" });
  assert.equal(got.trim(), "ok 444");
});
