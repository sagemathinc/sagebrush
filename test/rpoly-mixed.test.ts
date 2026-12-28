import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A polynomial over an inexact field with a polynomial over a number field with an
// embedding: Sage computes, sagebrush refuses rather than answer (L33), but for ==,
// which compares the coefficients as Sage does; evaluating
// at an element of that field computes, through its real embedding, as Sage does,
// and so does evaluating a polynomial over that field at one over RR;
// and Zmod(1)[u], outside the class families probed in Sage, gets sagebrush's own
// refusal (lib/_sage_rpoly.py _refuse_foreign).
const TEST = __dirname + "/../../test/";
test("the inexact polynomials refuse an embedded number field and Zmod(1) with sagebrush's own errors", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "rpoly_mixed_cases.sage"], { encoding: "utf8", timeout: 120000 });
  const RR = "Real Field with 53 bits of precision";
  const K = "Number Field in w with defining polynomial x^2 - 2 with w = 1.414213562373095?";
  assert.deepEqual(out.trim().split("\n"), [
    `NotImplementedError: arithmetic with Univariate Polynomial Ring in t over ${RR} and Univariate Polynomial Ring in t over ${K} together is not available in sagebrush yet`,
    "True",
    // (t(w): evaluation at an element of the embedded field goes through its real embedding, as in Sage 10.10)
    "1.41421356237309",
    // ((t + 1)(t) with the first t over K: in RR[t], as in Sage 10.10)
    "t + 1.00000000000000",
    `TypeError: sagebrush does not divide polynomials over ${RR} and over Ring of integers modulo 1`,
  ]);
});
