import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Sage's numbers in mpmath (issue #28143): mpmath.mpf(1/20) and mpmath.mpc(0.5, 1/20) were TypeErrors in Sage mode.
// The rows are in test/mpmath_sage_numbers_cases.sage, which says how each answer is known to be right.
test("Sage's rational, real, complex and algebraic numbers are taken by mpmath, rounded once at the precision of the call", () => {
  const r = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), "--sage", join(__dirname, "../../test/mpmath_sage_numbers_cases.sage")], { encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, "wrong: 0\n");
});
