import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// The deviations of design/sage-deviations.md, "Exponents and entries that Sage fails on by accident": each value is
// checked against the definition that proves it.
test("exponents and entries that Sage 10.10 fails on by accident keep their value", () => {
  const out = sage(`
from fractions import Fraction
M = matrix(QQ, [[1, 2], [3, 4]])
print((M^SR(2)).list(), M^SR(2) == M*M)
print(AA(2)^AA(2), AA(2)^AA(2) == AA(2)*AA(2))
R.<t> = PowerSeriesRing(QQ, default_prec=5)
r = (1 + t)^Fraction(1r, 2r)
print(r, r == (1 + t)^(1/2), r^2 == 1 + t)
print(Zp(5)(2)^QQ(3) == Zp(5)(2)^3)
K = GF(49, 'a')
print(K('1/2'), 2*K('1/2') == 1, K('1/2') == K(1/2))
A = matrix(ZZ, [[1, 2]]).augment(vector([1/2]))
print(A.list(), A.base_ring())
A = matrix(ZZ, [[1, 2]]).augment(matrix(QQ, [[1/2]]))
print(A.list(), A.base_ring())
A = matrix(ZZ, [[1, 2]]).augment(matrix(RR, [[1.5]]))
print(A.list(), A.base_ring() is RR)
A = matrix(ZZ, [[1, 2]]).augment(matrix(SR, [[x]]))
print(A.list(), A.base_ring() is SR)
K.<a> = GF(4)
A = matrix(GF(2), [[1]]).augment(matrix(K, [[a]]))
print(A.list(), A.base_ring(), A.transpose() == matrix(GF(2), [[1]]).stack(matrix(K, [[a]])))
A = matrix(QQ, [[1, 2], [3, 4]])*GF(2)(1)
print(A.list(), A.base_ring(), A == matrix(GF(2), [[1, 2], [3, 4]]))
f = ZZ['x']([1, 2])
print(f/Mod(5, 6), f/Mod(5, 6) == f*Mod(5, 6)^-1, f/Mod(5, 6)*Mod(5, 6) == f*Mod(1, 6))
`);
  assert.equal(out, `[7, 10, 15, 22] True
4 True
1 + 1/2*t - 1/8*t^2 + 1/16*t^3 - 5/128*t^4 + O(t^5) True True
True
4 True True
[1, 2, 1/2] Rational Field
[1, 2, 1/2] Rational Field
[1.00000000000000, 2.00000000000000, 1.50000000000000] True
[1, 2, x] True
[1, a] Finite Field in a of size 2^2 True
[1, 0, 1, 0] Finite Field of size 2 True
4*x + 5 True True
`);
});

test("modular, decimal and constant values that Sage 10.10 refuses, and equations over Z/n", () => {
  const out = sage(`
from decimal import Decimal
print(power_mod(2.5, 3, 7), 2.5^3 - 14, power_mod(RR(3), 50, 7), power_mod(3, 50, 7))
print(QQ(Decimal('1.5')), QQ(Decimal('1.5')) == 15/10)
for R in (ZZ, GF(7), Zmod(12)):
    try: print(R(Decimal('1.5')))
    except TypeError: print("TypeError")
g, s, t = xgcd(Mod(3, 17), 20)
print(g, s, t, s*3 + t*20 == g)
print(lcm([Mod(2, 6), Mod(3, 6)]), lcm(Mod(2, 6), Mod(3, 6)))
A = matrix(Zmod(12), [[1, 2]])/Mod(5, 12)
print(A.list(), (5*A).list())
V = (QQ^2).subspace([[1, 2]])
print([vector(QQ[v], c) in V for v in ('x', 'x,y') for c in ([1, 2], [1, 3])])
print([valuation(Mod(6, 12), Mod(2, n)) for n in (4, 6, 24)])
print([vector(R, [1, 2]) in V for R in (SR, QQbar, RDF)], vector(SR, [1, 3]) in V, vector(SR, [1, 2]) in QQ^2)
K.<a> = QuadraticField(2); t = QQ['t'].gen(); M = matrix([[a, 1], [1, a]])
print((M/t).list(), M/t == M*(1/t))
L.<b> = NumberField(x^3 - x - 1)
try: print(matrix([[b, 1], [1, b]])*pi)
except TypeError: print("TypeError")
print([valuation(Mod(6, 12), Mod(6, 18)), valuation(Mod(3, 9), Mod(3, 6)), valuation(Mod(2, 4), Mod(2, 6))])
`);
  assert.equal(out, `1.62500000000000 1.62500000000000 2.00000000000000 2
3/2 True
TypeError
TypeError
TypeError
1 6 0 True
6 6
[5, 10] [1, 2]
[True, False, True, False]
[1, 1, 1]
[True, True, True] False True
[a/t, 1/t, 1/t, a/t] True
TypeError
[1, 1, 1]
`);
});

// Every equation A x = b with small A over Z/n: solved exactly when a search of all x finds a solution, and solved right.
test("solve_right over Z/n finds a solution whenever there is one", () => {
  const out = sage(`
from itertools import product
bad = count = none = 0
for n in (4, 6, 8, 12):
    R = Zmod(n)
    for k in range(60):
        r, c = 1 + k % 2, 1 + k % 3 % 2
        A = matrix(R, r, c, [(7*k*k + 5*k*i + 3*i + k // 7) % n for i in range(r*c)])
        images = {tuple(A*vector(R, x)) for x in product(range(n), repeat=c)}
        for b in product(range(n), repeat=r):
            b = vector(R, b); count += 1
            try: ok = A*A.solve_right(b) == b
            except ValueError: ok = tuple(b) not in images; none += 1
            bad += not ok
print(bad, count, none > 1000)
`);
  assert.equal(out, "0 8700 True\n");
});
