import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/_sage_ecpoint.py alone, with small fields and curves of the test's own: every triple of coordinates over GF(2)
// to GF(9) against the projective equation, one zero of any ring, points over QQ with p in a denominator, points over Integers(n), what is refused,
// and E(K) for a ring K. What E(...) prints next to Sage 10.10 is in sage-tests/test_ec_ff_point_input.sage.
test("a point of an elliptic curve over a finite field from its coordinates", () => {
  const cases = __dirname + "/../../test/ec_point_input_cases.py";
  assert.match(execFileSync(process.execPath, [__dirname + "/../src/cli.js", cases], { encoding: "utf8" }), /^13769 checks, 0 FAIL\n$/);
});
