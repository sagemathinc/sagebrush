// Where Sagebrush's multivariate polynomials knowingly differ from Sage 10.10
// (sage-tests/test_mpoly_common_parent.deviations.md has the proofs).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8" }).trim().split("\n");

test("divisibility over Z/n when the leading coefficient is a zero divisor", () => {
  assert.deepEqual(sage(`
R.<x,y> = Zmod(4)[]
u = 2*x + 1
print(u^2, u.divides(R(1)), u.divides(2*x))
S.<x,y> = Zmod(36)[]
for f, q in ((2*x + 3*y, 5*x - 6*y + 1), (4*x + 6*y, x - y + 3)):
    print(f.divides(f*q), f.divides(f*q + 1))
`), ["1 True True", "True False", "True False"]);
});

test("a truncated Groebner basis is refused; a unit scalar divides over Z/14, no other does; variables meet by name over RR", () => {
  assert.deepEqual(sage(`
R.<x,y> = QQ[]
try: R.ideal(x^2 + y, x*y - 1).groebner_basis(deg_bound=1)
except NotImplementedError: print("refused")
x = ZZ['x,z'].gen(0)
print(Zmod(14)['x,z'].gen(0)/Mod(3, 14), x/Mod(3, 14), (x/Mod(1, 4)).parent())
try: x/Mod(2, 14)
except TypeError as e: print("no unit:", e)
A = RR['x,z']; B = ZZ['z,x']
print(A.gen(0) == B.gen(0), A.gen(0) == B.gen(1))
`), ["refused", "5*x 5*x Multivariate Polynomial Ring in x, z over Ring of integers modulo 4", "no unit: self must be an integral domain", "False True"]);
});

// sage-tests/test_mpoly_mixed_rules.deviations.md
test("ideals over ZZ: membership from GF(7), unique residues, the basis tails", () => {
  assert.deepEqual(sage(`
Z.<x,y> = ZZ[]; s = GF(7)["x,y"].gen()
print([k*s in Z.ideal(2*x) for k in range(7)], s in Z.ideal(1))
q = Z.quotient([2*x]); u = q.gen()
print(q(-x) == q(x), hash(q(-x)) == hash(q(x)), -u, Z.ideal(2*x).reduce(-x))
print(Z.ideal(x + 2, x + 5).groebner_basis())
print(QQ["x,y"].gen().reduce(Z.ideal(x + 2, x + 5)))
try: QQ["x,y"].ideal(QQ["x,y"].gen()).groebner_basis(mult_bound=1)
except NotImplementedError: print("refused")
`), ["[True, False, False, False, False, False, False] False", "True True xbar -x", "[x - 1, 3]", "0", "refused"]);
});

test("a univariate denominator, the gcd over a number field", () => {
  assert.deepEqual(sage(`
y = QQ["x,y"].gen(1)
for B in (QQ, GF(7)): r = y/B["x"].gen(); print(r, r.parent())
u, v = QuadraticField(2, "s")["x,y"].gens(); f = 2*u + 1; g = f*(v + 2); print(f.gcd(g), f.gcd(g)*f.lcm(g) == f*g)
`), ["y/x Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field", "y/x Fraction Field of Multivariate Polynomial Ring in x, y over Finite Field of size 7", "2*x + 1 True"]);
});

test("order: a number keeps the polynomial's term order", () => {
  assert.deepEqual(sage(`
x = PolynomialRing(ZZ, "x,y", order="neglex").gen(); print(x < 1, x < 1/2, x - 1 < x)
`), ["True True True"]);
});

test("local bases with a leading coefficient that is no unit: refused; inhomogeneous ones over ZZ as Sage; division by an inexact constant", () => {
  assert.deepEqual(sage(`
def T(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
R.<x,y> = PolynomialRing(Zmod(4), order="neglex")
for g in (R(2), 2*x, 2 + x):
    J = R.ideal(g); T(lambda: J.groebner_basis()); T(lambda: J.is_one()); T(lambda: x in J)
Z.<x,y> = PolynomialRing(ZZ, order="neglex")
T(lambda: Z.ideal(x^2 + y^3, x*y).groebner_basis()); T(lambda: x in Z.ideal(2 + x))
x = QQ["x,y"].gen()
T(lambda: x.divides(RDF(2))); T(lambda: x.lcm(RDF(2))); T(lambda: x.quo_rem(RDF(2))); T(lambda: x % RDF(2)); T(lambda: x // RR(2))
`), [ // (a monomial with a zero divisor for its coefficient, 2 or 2*x over Z/4, is a basis, as in Sage)
    "[2]", "False", "NotImplementedError", "[2*x]", "False", "NotImplementedError",
    ...Array(3).fill("ZeroDivisionError"), "[y^3 + x^2, x*y, x^3]", "False", "False", "2.0*x", "(0.5*x, 0)", "0", "0.500000000000000*x"]);
});
