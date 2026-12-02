// A KNOWN DEVIATION (design/integer.md, M1b):
// at the same valuation and unequal absolute precisions, Sage 10.10 answers a p-adic
// comparison by operand order, the left operand being the greater.  Python sends
// ZZ(26) < a and a > 26 to the same a.__gt__(26), and in Sagebrush's runtime Sage's
// Integer is Python's int itself, so an Integer on the left answers as the p-adic-left
// form does: (True, True, False, False) where Sage gives (False, False, True, True).
// (A Rational on the left follows Sage: sage-tests/test_padic_compare.sage.)
// Integer is now a type of its own, but its comparisons with a non-int operand are the
// runtime's (src/runtime/integer.ts): a Python-level __lt__ on it would slow every Integer
// operation, so the fix waits for a comparison hook in the runtime, as "coerce" is for
// arithmetic.  Then expect Sage's answers here and drop "KNOWN".
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("KNOWN (M1b): an Integer on the left of a p-adic comparison at unequal precisions", () => {
  const out = cli("--sage", "-c", `
a = Zp(5, 6)(2, absprec=2)
n = ZZ(26)
print(type(n) is int)
print((n < a, n <= a, n > a, n >= a), (a > n, a >= n, a < n, a <= n))
m = QQ(7)/2
print((m < a, m <= a, m > a, m >= a))
`);
  const [isInt, integerLeft, rationalLeft] = out.trim().split("\n");
  assert.equal(isInt, "False");
  // the deviation: Sage 10.10 gives (False, False, True, True) for n on the left, so once
  // M1b lands this row is "(False, False, True, True) (True, True, False, False)"
  // (design/integer.md's five: (ZZ(26) < a, ZZ(26) > a, a < ZZ(26), a > ZZ(26), ZZ(26) == a)
  // is (False, True, False, True, False) in Sage 10.10)
  assert.equal(integerLeft, "(True, True, False, False) (True, True, False, False)");
  // a Rational on the left already follows Sage
  assert.equal(rationalLeft, "(False, False, True, True)");
});
