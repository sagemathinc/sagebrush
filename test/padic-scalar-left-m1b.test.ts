// At the same valuation and unequal absolute precisions, Sage 10.10 answers a p-adic comparison by operand
// order, the left operand being the greater.  Python sends ZZ(26) < a and a > 26 to the same a.__gt__(26) once
// the left operand declines, so the native Integer asks the p-adic with itself on the left, through the
// runtime's comparison hook (lib/sage_all.py, _integer_compare), as Rational does: (False, False, True, True),
// as in Sage.  (A Rational on the left: sage-tests/test_padic_compare.sage.)
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("an Integer on the left of a p-adic comparison at unequal precisions answers by operand order, as in Sage", () => {
  const out = cli("--sage", "-c", `
a = Zp(5, 6)(2, absprec=2)
n = ZZ(26)
print(type(n) is int)
print((n < a, n <= a, n > a, n >= a), (a > n, a >= n, a < n, a <= n))
m = QQ(7)/2
print((m < a, m <= a, m > a, m >= a))
print((ZZ(26) < a, ZZ(26) > a, a < ZZ(26), a > ZZ(26), ZZ(26) == a))
print((n < 27, n > 25.5, n <= QQ(26)))
`);
  const [isInt, integerLeft, rationalLeft, five, plain] = out.trim().split("\n");
  assert.equal(isInt, "False");
  assert.equal(integerLeft, "(False, False, True, True) (True, True, False, False)");
  assert.equal(rationalLeft, "(False, False, True, True)");
  // (design/integer.md's five, as Sage 10.10 gives them)
  assert.equal(five, "(False, True, False, True, False)");
  // (other operands compare as before)
  assert.equal(plain, "(True, True, True)");
});
