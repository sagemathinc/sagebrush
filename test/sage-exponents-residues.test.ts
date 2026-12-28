import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// The deviations of design/sage-deviations.md, "Exponents and residues that Sage fails on by accident": each value is
// checked against the definition that proves it.
test("exponents that Sage 10.10 fails on by accident keep their value", () => {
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
f = ZZ['x']([1, 2])
print(f/Mod(5, 6), f/Mod(5, 6) == f*Mod(5, 6)^-1, f/Mod(5, 6)*Mod(5, 6) == f*Mod(1, 6))
`);
  assert.equal(out, `[7, 10, 15, 22] True
4 True
1 + 1/2*t - 1/8*t^2 + 1/16*t^3 - 5/128*t^4 + O(t^5) True True
True
4 True True
4*x + 5 True True
`);
});

test("decimals and residues that Sage 10.10 refuses", () => {
  const out = sage(`
from decimal import Decimal
print(QQ(Decimal('1.5')), QQ(Decimal('1.5')) == 15/10)
for R in (ZZ, GF(7), Zmod(12)):
    try: print(R(Decimal('1.5')))
    except TypeError: print("TypeError")
g, s, t = xgcd(Mod(3, 17), 20)
print(g, s, t, s*3 + t*20 == g)
print(lcm([Mod(2, 6), Mod(3, 6)]), lcm(Mod(2, 6), Mod(3, 6)))
print([valuation(Mod(6, 12), Mod(2, n)) for n in (4, 6, 24)])
print([valuation(Mod(6, 12), Mod(6, 18)), valuation(Mod(3, 9), Mod(3, 6)), valuation(Mod(2, 4), Mod(2, 6))])
print([valuation(Mod(6, 12), 6), valuation(Mod(4, 8), Mod(2, 8))])
from itertools import permutations
for v, m in (([3, 4, 7], 10), ([2, 2, 3], 6), ([4, 6, 9], 12)):
    print({lcm([Mod(a, m) for a in p]) for p in permutations(v)}, lcm(v))
print({lcm(p) for p in permutations([13, Mod(4, 12), Mod(6, 12)])}, lcm([12, Mod(3, 7)]))
x = polygen(ZZ)
def refused(f):
    try: return f()
    except (TypeError, NotImplementedError, ArithmeticError) as e: return type(e).__name__
print(refused(lambda: gcd(x + 1, Mod(2, 6))), refused(lambda: factor(Mod(4, 7))))
y = polygen(Zmod(6))
print((3*y + 1)*2 == 2, (3*y + 1)*(4*y + 1) == y + 1)
`);
  assert.equal(out, `3/2 True
TypeError
TypeError
TypeError
1 6 0 True
6 6
[1, 1, 1]
[1, 1, 1]
[1, 2]
{84} 84
{6} 6
{36} 36
{156} 12
NotImplementedError TypeError
True True
`);
});

// ZZ(a) and QQ(a) take a constant polynomial, a fraction or a p-adic number.  A function of integers doesn't: 3 is a
// unit of GF(7)[x], and the integer 3 has two divisors.
test("a constant of another ring is not the integer it converts to", () => {
  const out = sage(`
def refused(f):
    try: return f()
    except Exception as e: return type(e).__name__
x = ZZ['x'].gen(); u = GF(7)['x'].gen(); M = QQ['u,v']
print(refused(lambda: divisors(u.parent()(3))), refused(lambda: euler_phi(GF(7)(3))), refused(lambda: is_square(RR['x'](6))))
print(refused(lambda: xgcd(Zp(5)(2), x.parent()(4))), refused(lambda: xgcd(RR['x'](6), x)), refused(lambda: valuation(Mod(8, 12), Zp(5)(2))))
print(gcd(1/2, M(6)), gcd(1/2, M(6)).parent() is M, lcm(1/2, M(6)) == lcm(M(6), 1/2))
f = M.fraction_field()(2)
for S in (PowerSeriesRing(ZZ, 't'), LaurentSeriesRing(QQ, 't')):
    print(f == S(2), refused(lambda: f - S(2)), refused(lambda: S(2)*f), refused(lambda: S(2)/f))
print(refused(lambda: 1/x + Zp(5)(2)), refused(lambda: QQ['x'](Qp(5)(2))), refused(lambda: ZZ['x'].quotient(x^2 + 1)(3)^Zp(5)(2)))
print(refused(lambda: lcm(GF(7)(3), ZZ['x'].fraction_field()(6))), refused(lambda: crt(QQ['x'](6), 2, GF(7)(3), 5)))
`);
  assert.equal(out, `TypeError PariError True
TypeError (1.00000000000000, 0.166666666666667, 0) TypeError
1 True True
False TypeError TypeError TypeError
False TypeError TypeError TypeError
TypeError 2 TypeError
TypeError TypeError
`);
});

// The conversion of a constant of SR into a cyclotomic field goes through the field of its roots of unity: the first
// took 86 s and the last 55 s through its minimal polynomial.
test("constants of SR in cyclotomic fields of a large degree", () => {
  const out = sage(`
K.<z> = CyclotomicField(23)
print(K(e^(2*I*pi/23)), K(cos(2*pi/23)) == (z + 1/z)/2)
print(K(SR(1.125)), SR(0.1) in K)
L = CyclotomicField(84)
print(L(sin(38*pi/21)) == (lambda w: (w - 1/w)/(2*L(I)))(L.gen()^76), e^(27/14*I*pi) + sin(9/7*pi) + sqrt(2)/2 + 2 in L)
`);
  assert.equal(out, `z True
9/8 True
True False
`);
});

test("is_square of a polynomial is decided in its ring, or refused", () => {
  const out = sage(`
R.<s,t> = GF(5)[]
ok, r = is_square(-s^2*t^2, root=True)
print(ok, r^2 == -s^2*t^2, is_square(-(s + 3)^2*t^2), is_square(s*t))
x = RR['x'].gen()
for f in (lambda: is_square(-(x + 1)^4), lambda: is_square(x^2), lambda: is_square(None), lambda: is_square("4")):
    try: print(f())
    except TypeError: print("TypeError")
print(is_square(ZZ['x'].gen()^100000), is_square(CDF['x'](-4), root=True))
`);
  assert.equal(out, `True True True False
TypeError
TypeError
TypeError
TypeError
True (True, 2.0*I)
`);
  // (first in a session: nothing has loaded CDF before)
  assert.equal(sage("print(is_square(complex(-4), root=True))"), "(True, 2.0*I)\n");
  // I as typed is in QQ(I), as in Sage; the infinities are refused, also in SR, where Sage says True
  assert.equal(sage(`
print(is_square(I), is_square(1 + I), is_square(2*I, root=True), is_square(SR(1 + I)))
for z in (oo, -oo, SR(oo), gamma(-1)):
    try: print(is_square(z))
    except NotImplementedError: print("refused")
`), "False False (True, I + 1) True\nrefused\nrefused\nrefused\nrefused\n");
});
