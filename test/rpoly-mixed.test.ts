import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A polynomial over an inexact field with a polynomial over a number field with an
// embedding: computed in the common polynomial ring, as in Sage; == compares the coefficients;
// evaluating at an element of that field goes through its real embedding;
// and Zmod(1)[u], outside the class families probed in Sage, gets sagebrush's own
// refusal (lib/_sage_rpoly.py _foreign_pair).
const TEST = __dirname + "/../../test/";
test("the inexact polynomials meet an embedded number field in a common ring and refuse Zmod(1) with sagebrush's own error", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "rpoly_mixed_cases.sage"], { encoding: "utf8", timeout: 120000 });
  const RR = "Real Field with 53 bits of precision";
  assert.deepEqual(out.trim().split("\n"), [
    "2.41421356237309*t",
    "True",
    // (t(w): the square root of 2 rounded once; Sage 10.10 prints 1.41421356237309, the double below it:
    // design/sage-deviations/number-fields.md)
    "1.41421356237310",
    "t + 1.00000000000000",
    `TypeError: sagebrush does not divide polynomials over ${RR} and over Ring of integers modulo 1`,
  ]);
});
