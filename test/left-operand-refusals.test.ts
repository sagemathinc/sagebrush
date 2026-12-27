import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A number on the left of "/". An inexact number over a polynomial over QQ is
// in the fraction field of the polynomials over the number's field, as in Sage;
// a Python float or complex is refused, as in Sage.
const TEST = __dirname + "/../../test/";
test("an inexact number over a polynomial is a fraction; a Python float or complex is refused", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "left_operand_refusals.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trim().split("\n"), [
    "1.50000000000000/t",
    "1.5/t",
    "(1.00000000000000 + 2.00000000000000*I)/t",
    "(1.0 + 2.0*I)/t",
    "TypeError: unsupported operand type(s) for /: 'float' and 'Polynomial'",
    "TypeError: unsupported operand type(s) for /: 'complex' and 'Polynomial'",
    "TypeError: unsupported operand type(s) for /: 'complex' and 'FFMatrix'",
  ]);
});
