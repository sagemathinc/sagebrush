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

test("number field polynomials with RR: refused, equality by rational coefficients; with AA as Sage", () => {
  assert.deepEqual(sage(`
N = QuadraticField(2, 's')['x,z']; s = N.base_ring().gen()
for B in (RR, AA):
    A = B['x,z']
    for f in (lambda: N.gen(0) + A.gen(0), lambda: N.gen(0)*B(2), lambda: s*N.gen(0) == A.gen(0)):
        try: print(f())
        except (TypeError, NotImplementedError) as e: print(type(e).__name__)
    print(N.gen(0) == A.gen(0), N.gen(0) == A.gen(1), N(3) == B(3))
`), ["TypeError", "TypeError", "NotImplementedError", "True False True", "2*x", "2*x", "False", "True False True"]);
});

test("a truncated Groebner basis is refused; a unit scalar divides over Z/14; variables meet by name over RR", () => {
  assert.deepEqual(sage(`
R.<x,y> = QQ[]
try: R.ideal(x^2 + y, x*y - 1).groebner_basis(deg_bound=1)
except NotImplementedError: print("refused")
print(Zmod(14)['x,z'].gen(0)/Mod(3, 14))
A = RR['x,z']; B = ZZ['z,x']
print(A.gen(0) == B.gen(0), A.gen(0) == B.gen(1))
print((QQ['a,b'].gen(0) + ZZ['b,a,c'].gen(2)).parent())
`), ["refused", "5*x", "False True", "Multivariate Polynomial Ring in b, a, c over Rational Field"]);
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

test("the order of a joined ring, a univariate denominator, the gcd over a number field", () => {
  assert.deepEqual(sage(`
A = PolynomialRing(QQ, "x,y", order="lex"); B = PolynomialRing(ZZ, "x,y,z", order="lex")
print((A.gen(0) + B.gen(2)).parent().term_order())
y = QQ["x,y"].gen(1); r = y/QQ["x"].gen(); print(r, r.parent())
try: y/GF(7)["x"].gen()
except TypeError: print("TypeError")
f = QuadraticField(2, "s")["x,y"].gen()*2 + 1; print(f.gcd(f), f.gcd(f)*f.lcm(f) == f*f)
`), ["Lexicographic term order", "y/x Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field", "TypeError", "x + 1/2 True"]);
});

test("order: a number keeps the polynomial's term order; two coefficients outside the prime field have none", () => {
  assert.deepEqual(sage(`
x = PolynomialRing(ZZ, "x,y", order="neglex").gen(); print(x < 1, x < 1/2, x - 1 < x)
R = GF(9, "z")["x,y"]; z = R.base_ring().gen(); x = R.gen()
try: z*x < (z + 1)*x
except TypeError: print("TypeError")
print(2*x < z*x, 2*x < R(1), R(1) < z*x)
`), ["True True True", "TypeError", "True True True"]);
});

test("local bases with a leading coefficient that is no unit, or inhomogeneous over ZZ, and inexact division: refused", () => {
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
T(lambda: x.divides(RDF(2))); T(lambda: x.lcm(RDF(2))); T(lambda: x.quo_rem(RDF(2))); T(lambda: x // RR(2))
`), [...Array(9).fill("ZeroDivisionError"), "NotImplementedError", "NotImplementedError", "TypeError", "TypeError", "TypeError", "0.500000000000000*x"]);
});
