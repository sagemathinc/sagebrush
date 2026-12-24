import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) => execFileSync(process.execPath,
  [__dirname + "/../src/cli.js", "--sage", "-c", "import _sage_qqbar as qb\n" + src], { encoding: "utf8" });

test("QQbar selects the certified factor after cancellation, in either factor order", () => {
  // Sage 10.10 pins the polynomial and the embedding in test_qqbar_select.sage.
  // M magnifies the error of the 45-significant-digit approximation of
  // sqrt(2) to almost exactly 1. The other quadratic has roots near both
  // 1 and 0. Taking the midpoint alone selected that factor at 30 digits.
  assert.equal(sage(`
import math
M = 216307325945858258942629914044898578076315179
for k in (305, 320):
    D = 10**k
    q = QQ(math.isqrt(2*(M*D)**2))/D
    a = AA(2).sqrt()*M - q
    f = a._minpoly_coeffs()
    fs = [([1, -D, D], 1), (f, 2)]
    print(qb._select(fs, a._ball) == f, qb._select(fs[::-1], a._ball) == f)
`), "True True\nTrue True\n");
});

test("QQbar refuses indeterminate factor and root disks, including tangency", () => {
  assert.equal(sage(`
from fractions import Fraction as F
def wide(d):
    return F(0), F(0), F(1)
for select in (lambda: qb._select([([0, 1], 1), ([-1, 1], 1)], wide),
               lambda: qb._identify([-2, 0, 1], lambda d: (F(0), F(0), F(2)))):
    try:
        select()
    except ArithmeticError:
        print("refused")
`), "refused\nrefused\n");
});

test("disjoint root disks can still overlap in real projection", () => {
  // On the unit circle the two upper fifth roots have real parts about
  // 1.118 apart and distance about 1.176. Widen their certified disks
  // indefinitely to diameter 1.14. No precision proves the ordering.
  assert.equal(sage(`
from fractions import Fraction as F
roots = qb._roots
def wide(f, d):
    if len(f) == 5:
        return [(x, y, F(57, 100)) for x, y, r in roots(f, 40)]
    return roots(f, d)
qb._roots = wide
try:
    qb._root_near(qb._factor([-1, 0, 0, 0, 0, 1]), qb.AlgebraicNumber)
except ArithmeticError:
    print("refused")
# A root of unity has a known place and is not looked for among the roots.
# Of the fifth roots only e^(2 pi i/5) is in the open first quadrant.
z = qb._root_of_unity(5)
qb._roots = roots
print(z^5 == 1, z != 1, z.real() > 0, z.imag() > 0)
`), "refused\nTrue True True True\n");
});
