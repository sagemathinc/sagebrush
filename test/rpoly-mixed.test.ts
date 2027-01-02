import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A polynomial over an inexact field with a polynomial over a number field with an
// embedding: computed by that embedding, as Sage does (L33); == compares the coefficients;
// evaluating at an element of that field computes at the nearest number of its real embedding,
// and so does evaluating a polynomial over that field at one over RR;
// and Zmod(1)[u], outside the class families probed in Sage, gets sagebrush's own
// refusal (lib/_sage_rpoly.py _refuse_foreign).
const TEST = __dirname + "/../../test/";
test("the inexact polynomials meet an embedded number field, and refuse Zmod(1) with sagebrush's own error", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "rpoly_mixed_cases.sage"], { encoding: "utf8", timeout: 120000 });
  const RR = "Real Field with 53 bits of precision";
  assert.deepEqual(out.trim().split("\n"), [
    "2.41421356237309*t",
    "True",
    // (t(w): the square root of 2 rounded once; Sage 10.10 prints 1.41421356237309, the double below it:
    // design/sage-deviations/number-fields.md)
    "1.41421356237310",
    // ((t + 1)(t) with the first t over K: in RR[t], as in Sage 10.10)
    "t + 1.00000000000000",
    `TypeError: sagebrush does not divide polynomials over ${RR} and over Ring of integers modulo 1`,
  ]);
});
