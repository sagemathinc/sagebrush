import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// L-functions of elliptic curves past 53 bits (lib/_sage_ec.py
// lseries_number): s reaches the evaluator exactly, the values are elements of
// RealField(prec) or ComplexField(prec) made from the exact endpoints, and
// Dokchitser's check runs again when the coefficients change.
test("dokchitser(prec): exact s, prec-bit values, changed coefficients refused", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", __dirname + "/../../test/lseries_precision_cases.sage"], { encoding: "utf8" });
  assert.equal(out, "ok\n");
});
