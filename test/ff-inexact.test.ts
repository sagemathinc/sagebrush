import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// An inexact number with a number field that has an embedding: elements and polynomials over the field are
// computed as in Sage; and Zmod(1), outside the class
// families probed in Sage, gets sagebrush's own refusal (lib/_sage_ff.py
// refuse_inexact; L34).
const TEST = __dirname + "/../../test/";
test("inexact numbers with polynomials over an embedded number field are computed, Zmod(1) is refused with sagebrush's own errors, and a refusal never factors", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "ff_inexact_cases.sage"], { encoding: "utf8", timeout: 120000 });
  const Q = "sage.rings.number_field.number_field_element_quadratic.NumberFieldElement_quadratic";
  assert.deepEqual(out.trim().split("\n"), [
    "3.41421356237309", // (this and the next four are Sage 10.10's answers)
    "2.00000000000000*t",
    "False",
    "3.5",
    "-1.36602540378444 + 0.366025403784439*I",
    "TypeError: sagebrush does not compute + with Ring of integers modulo 1 and a Python float",
    "TypeError: sagebrush does not compute * with Univariate Polynomial Ring in u over Ring of integers modulo 1 and a Python float",
    // (with the factor backends made to fail: a refusal's class is chosen without factorization, REFUSAL-WORK-1)
    ...[Q + "_sqrt", Q + "_sqrt", Q, Q, Q + "_sqrt", Q + "_sqrt", Q + "_sqrt", Q + "_sqrt"].map((c) => `TypeError: unsupported operand type(s) for +: '${c}' and 'float'`),
  ]);
});
