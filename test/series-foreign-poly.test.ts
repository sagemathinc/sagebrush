import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// A series and a polynomial (or a quotient of two) in another variable have no common parent in Sage 10.10:
// QQ[[u]] + QQ['x'].gen() is a TypeError, and u == x is False. They were converted by their coefficients, so
// x was taken as u (u + x was 2*u; #3771). An explicit conversion R(x) still gives u, as Sage's does, and a
// polynomial in the series variable, or one that coerces into the base (a in QQ['a'][[z]]), still meets the
// series (lib/_sage_series.py Series._foreign_poly).
const CLI = join(__dirname, "..", "src", "cli.js");
const sage = (code: string) => execFileSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8", timeout: 120000 });

// (Sage's message ends before this reason; ours adds it)
const OPEN = "(they leave open which variables are the coefficients; convert one operand first)";

test("a series and a polynomial in another variable do not meet (#3771)", () => {
  const out = sage(`
def t(f):
    try:
        r = f(); print(r, "|", parent(r))
    except Exception as e:
        print(type(e).__name__, e)
R.<u> = PowerSeriesRing(QQ); x = QQ['x'].gen()
L.<w> = LaurentSeriesRing(QQ)
K.<r> = QuadraticField(2); KS.<q> = PowerSeriesRing(K)
F.<f> = PowerSeriesRing(GF(5))
A.<a> = QQ[]; S.<z> = PowerSeriesRing(A)
for g in [lambda: u + x, lambda: x + u, lambda: u - x, lambda: x - u, lambda: u * x, lambda: x * u, lambda: u / x, lambda: x / u]:
    t(g)
print(u == x, x == u, u != x)
t(lambda: R(x))
t(lambda: u + QQ['x'](3))
t(lambda: u.add_bigoh(3) + ZZ['x'].gen())
t(lambda: u + QQ['x,y'].gen(0))
t(lambda: u + 1/(1 + x))
t(lambda: w + x)
t(lambda: q + QQ['x'].gen())
t(lambda: f + GF(5)['x'].gen())
t(lambda: u + QQ['u'].gen())
t(lambda: u + ZZ['u'].gen())
t(lambda: q + K['q'].gen())
t(lambda: z + a)
t(lambda: a + z)
t(lambda: u + 1/2)
`);
  const R = "Power Series Ring in u over Rational Field";
  const X = "Univariate Polynomial Ring in x over Rational Field";
  const K = "Number Field in r with defining polynomial x^2 - 2 with r = 1.414213562373095?";
  const refused = (op: string) => `TypeError unsupported operand parent(s) for ${op}: '${R}' and '${X}'`;
  // (x + u, x - u, x*u, x/u: the polynomial's parent first, as Sage's message; Codex review of #8134)
  const reflected = (op: string) => `TypeError unsupported operand parent(s) for ${op}: '${X}' and '${R}'`;
  assert.deepEqual(out.trim().split("\n"), [
    refused("+"), reflected("+"), refused("-"), reflected("-"), refused("*"), reflected("*"), refused("/"), reflected("/"),
    "False False True",
    `u | ${R}`,
    refused("+"),
    `TypeError unsupported operand parent(s) for +: '${R}' and 'Univariate Polynomial Ring in x over Integer Ring'`,
    // (was an AttributeError: a multivariate polynomial has no list of coefficients)
    `TypeError unsupported operand parent(s) for +: '${R}' and 'Multivariate Polynomial Ring in x, y over Rational Field'`,
    `TypeError unsupported operand parent(s) for +: '${R}' and 'Fraction Field of ${X}' ${OPEN}`,
    `TypeError unsupported operand parent(s) for +: 'Laurent Series Ring in w over Rational Field' and '${X}'`,
    `TypeError unsupported operand parent(s) for +: 'Power Series Ring in q over ${K}' and '${X}'`,
    "TypeError unsupported operand parent(s) for +: 'Power Series Ring in f over Finite Field of size 5' and 'Univariate Polynomial Ring in x over Finite Field of size 5'",
    `2*u | ${R}`,
    `2*u | ${R}`,
    `2*q | Power Series Ring in q over ${K}`,
    "a + z | Power Series Ring in z over Univariate Polynomial Ring in a over Rational Field",
    "a + z | Power Series Ring in z over Univariate Polynomial Ring in a over Rational Field",
    `1/2 + u | ${R}`,
  ]);
});

// The Codex review of #8134: a polynomial that coerces into the base (SR, Frac(QQ['x'])) is a constant, not refused
// nor read as the series variable; p-adic polynomials, a quotient over a polynomial base, == over a polynomial base
// and a multivariate quotient (a RecursionError) are refused as Sage 10.10 does; u / x over Zmod(4) is Sage's error.
test("a series meets a polynomial by Sage's coercion: constants of SR and Frac(QQ['x']), p-adic and quotient refusals", () => {
  const out = sage(`
def t(f):
    try:
        r = f(); print(r, "|", parent(r))
    except Exception as e:
        print(type(e).__name__, e)
P = QQ['x']; x = P.gen()
RS = PowerSeriesRing(SR, 'u'); RF = PowerSeriesRing(P.fraction_field(), 'u')
t(lambda: RS.gen() + P(3)); print(RS(3) == P(3))
t(lambda: RF.gen() + P(3)); print(RF(3) == P(3))
t(lambda: RF.gen() + x)
t(lambda: RS(x))
B = Zp(5, 5); Zu = PowerSeriesRing(B, 'u'); ZX = PolynomialRing(B, 'x')
t(lambda: Zu.gen() + ZX.gen())
t(lambda: ZX.gen() * Zu.gen())
print(Zu.gen() == ZX.gen(), ZX.gen() == Zu.gen())
t(lambda: Zu.gen() + PolynomialRing(B, 'u').gen())
Pu = PowerSeriesRing(QQ['x'], 'u', default_prec=5); tt = QQ['t'].gen()
print(Pu.gen() == tt, Pu.gen() == x)
t(lambda: Pu.gen() + 1/(1 + tt))
u = PowerSeriesRing(QQ, 'u').gen(); xz = QQ['x,z'].gen()
t(lambda: u / (1/(1 + xz)))
M = PowerSeriesRing(Zmod(4), 'u')
t(lambda: M.gen() / Zmod(4)['x'].gen())
`);
  const Z = "5-adic Ring with capped relative precision 5";
  const F = "Fraction Field of Univariate Polynomial Ring in x over Rational Field";
  assert.deepEqual(out.trim().split("\n"), [
    "3 + u | Power Series Ring in u over Symbolic Ring", "True",
    `3 + u | Power Series Ring in u over ${F}`, "True",
    `x + u | Power Series Ring in u over ${F}`,
    "x | Power Series Ring in u over Symbolic Ring",
    `TypeError unsupported operand parent(s) for +: 'Power Series Ring in u over ${Z}' and 'Univariate Polynomial Ring in x over ${Z}'`,
    `TypeError unsupported operand parent(s) for *: 'Univariate Polynomial Ring in x over ${Z}' and 'Power Series Ring in u over ${Z}'`,
    "False False",
    `(2 + O(5^5))*u | Power Series Ring in u over ${Z}`,
    "False False",
    "TypeError unsupported operand parent(s) for +: 'Power Series Ring in u over Univariate Polynomial Ring in x over Rational Field' and 'Fraction Field of Univariate Polynomial Ring in t over Rational Field' " + OPEN,
    "TypeError unsupported operand parent(s) for /: 'Power Series Ring in u over Rational Field' and 'Fraction Field of Multivariate Polynomial Ring in x, z over Rational Field' " + OPEN,
    "TypeError self must be an integral domain",
  ]);
});

// A series over a fraction field and a residue: the common ring is a fraction field too, or there is none.
test("series over Frac(GF(5)['y']) and Frac(ZZ['y']) beside residues, as Sage 10.10", () => {
  const out = sage(`
def t(f):
    try:
        r = f(); print(r, "|", parent(r))
    except Exception as e:
        print(type(e).__name__)
F = PowerSeriesRing(GF(5)['y'].fraction_field(), 't').gen(); Z = PowerSeriesRing(ZZ['y'].fraction_field(), 't').gen()
t(lambda: (1 + F) + GF(7)(2))
t(lambda: (1 + F) + GF(25, 'a').gen())
t(lambda: (1 + F) * GF(5)(3))
t(lambda: (1 + 2*Z) / GF(5)(3))
t(lambda: (1 + Z) + GF(7)(2))
t(lambda: (1 + 2*GF(7)[['t']].gen()) / Z)
t(lambda: PowerSeriesRing(QQ['y'].fraction_field(), 't').gen() + GF(7)(2))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "TypeError",
    "a + 1 + t | Power Series Ring in t over Fraction Field of Univariate Polynomial Ring in y over Finite Field in a of size 5^2",
    "3 + 3*t | Power Series Ring in t over Fraction Field of Univariate Polynomial Ring in y over Finite Field of size 5",
    "2 + 4*t | Power Series Ring in t over Fraction Field of Univariate Polynomial Ring in y over Finite Field of size 5",
    "3 + t | Power Series Ring in t over Fraction Field of Univariate Polynomial Ring in y over Finite Field of size 7",
    "t^-1 + 2 | Laurent Series Ring in t over Fraction Field of Univariate Polynomial Ring in y over Finite Field of size 7",
    "TypeError",
  ]);
});

// Polynomials over a residue ring, and polynomials over polynomials, beside residues and polynomials in the inner variable.
test("series over GF(5)['x'], Zmod(6)['x'] and ZZ['x']['y'] beside residues and polynomials, as Sage 10.10", () => {
  const out = sage(`
def t(f):
    try:
        r = f(); print(r, "|", parent(r))
    except Exception as e:
        print(type(e).__name__)
H = PowerSeriesRing(GF(5)['x'], 't'); K = PowerSeriesRing(Zmod(6)['x'], 't'); G = PowerSeriesRing(GF(25, 'a')['x'], 't')
A = PowerSeriesRing(ZZ['x']['y'], 't'); x = ZZ['x'].gen(); y = A.base_ring().gen(); X, Y = ZZ['x,y'].gens()
print(H(3) == Zmod(35)(8), H(1) == GF(7)(1), K(1) == Zmod(4)(1), G(3) == GF(5)(3), G(1) == GF(125, 'c')(1), PowerSeriesRing(ZZ['x'], 't')(1) == GF(5)(1))
print(A(1) == ZZ['x'](1), A(1) == QQ['x'](1), A(6) == GF(5)['x'](1), A(6) == GF(5)(1), A(8) == Zmod(6)(2), A(8) == Zmod(6)(3))
print(A(x) == x, A(x) == A.gen(), A(1) == Y, A(x*y + 3) == X*Y + 3, A(y) == QQ['x,y'].gen(1), A(y) == QQ['x,y'].gen(1)/2)
t(lambda: G(1) + GF(5)(1))
t(lambda: Zmod(35)(8) - H.gen())
t(lambda: H(1) + Zmod(6)(1))
t(lambda: A.gen() * x)
t(lambda: A.gen() + GF(5)['x'].gen())
t(lambda: A.gen() / GF(5)(2))
t(lambda: PowerSeriesRing(GF(5)['x']['y'], 't').gen() + QQ['x'].gen())
`);
  const T = (k: string) => `Power Series Ring in t over Univariate Polynomial Ring in y over Univariate Polynomial Ring in x over ${k}`;
  assert.deepEqual(out.trim().split("\n"), [
    "True False True True False True",
    "True True True True True False",
    "True False False True True False",
    "2 | Power Series Ring in t over Univariate Polynomial Ring in x over Finite Field in a of size 5^2",
    "3 + 4*t | Power Series Ring in t over Univariate Polynomial Ring in x over Finite Field of size 5",
    "TypeError",
    `x*t | ${T("Integer Ring")}`,
    `x + t | ${T("Finite Field of size 5")}`,
    `3*t | ${T("Finite Field of size 5")}`,
    "TypeError",
  ]);
});

// (the coefficients lie in the ring the series says it is over: t/x was over ZZ['x']['y'] with the coefficient 1/x)
test("quotients of series over ZZ['x']['y'], and the rings of their coefficients, as Sage 10.10", () => {
  const out = sage(`
A = PowerSeriesRing(ZZ['x']['y'], 't'); t = A.gen(); x = ZZ['x'].gen(); y = A.base_ring().gen(); u = LaurentSeriesRing(ZZ['x']['y'], 't').gen()
def go(f):
    try:
        q = f(); print(q, "|", q.base_ring(), "|", parent(q[1]) == q.base_ring())
    except Exception as e:
        print(type(e).__name__, e)
go(lambda: t/x)
go(lambda: t/GF(5)(2))
go(lambda: t/2)
go(lambda: t*(1/2))
go(lambda: t/y)
go(lambda: y*t/(x + y))
go(lambda: t*(1/x) + 1/x)
go(lambda: PowerSeriesRing(QQ['x']['y'], 't').gen()/x)
go(lambda: t/(1 + x*t + O(t^3)))
go(lambda: 1/(x + t))
go(lambda: 1/(y + t))
go(lambda: u/(x*u))
print(t/x in A, t/y in A, t/2 in A, (t/x)*x == t, t/2 == t*(1/2), (t/x).base_ring() == (t*(1/x)).base_ring())
`);
  const U = "Univariate Polynomial Ring in", F = "Fraction Field of";
  assert.deepEqual(out.trim().split("\n"), [
    `1/x*t | ${U} y over ${F} ${U} x over Integer Ring | True`,
    `3*t | ${U} y over ${U} x over Finite Field of size 5 | True`,
    `1/2*t | ${U} y over ${U} x over Rational Field | True`,
    `1/2*t | ${U} y over ${U} x over Rational Field | True`,
    `1/y*t | ${F} ${U} y over ${U} x over Integer Ring | True`,
    `(y/(y + x))*t | ${F} ${U} y over ${U} x over Integer Ring | True`,
    `1/x + 1/x*t | ${U} y over ${F} ${U} x over Integer Ring | True`,
    `1/x*t | ${U} y over ${F} ${U} x over Rational Field | True`,
    `t - x*t^2 + x^2*t^3 + O(t^4) | ${U} y over ${U} x over Integer Ring | True`,
    "ValueError constant term x is not a unit",
    "ValueError constant term y is not a unit",
    "ArithmeticError division not defined",
    "False False False True True True",
  ]);
});

// (one difference: 1 == Frac(ZZ['y,x'])(1), the first value of each line of five, is False in Sage, which finds no common
// ring for these orders of x and y; Sagebrush compares by the names of the variables. See design/sage-deviations.md)
test("series over nested rings beside 1/2 and fractions in several variables, as Sage 10.10", () => {
  const out = sage(`
F = {'QQ': Frac(QQ['x,y']), 'ZZ': Frac(ZZ['x,y']), 'GF(5)': Frac(GF(5)['x,y'])}
for n, B in [("Frac(GF(5)['x'])['y']", Frac(GF(5)['x'])['y']), ("Frac(QQ['x'])['y']", Frac(QQ['x'])['y']), ("ZZ['x']['y']", ZZ['x']['y'])]:
    for S in (PowerSeriesRing(B, 't'), LaurentSeriesRing(B, 't')):
        y = B.gen()
        for a in F:
            u, v = F[a].gens()
            print(n, a, S(1) == F[a](1), F[a](2) == S(1), S(y) == v, S(y) == u, S(1) != F[a](1), S(0) == F[a](0), S(1) + S.gen() == F[a](1), S(1) == u/v)
        print(S(1) == Frac(ZZ['y,x'])(1), S(1) == ZZ['y,x'](1), PowerSeriesRing(QQ['x']['y'], 't')(1) == ZZ['y,x'](1), S(1) == ZZ['x,y'](1), S(1) == Frac(ZZ['x,z'])(1))
S = PowerSeriesRing(Frac(GF(5)['x'])['y'], 't'); t = S.gen()
print(S(1) + 1/2, 1/2 + S(1), 1/2 - t, t*(1/2), S(3) == 1/2, S(3) != 1/2, 1/2 == S(3), (S(1) + 1/2).parent() is S)
S = PowerSeriesRing(GF(5)['x']['y'], 't')
print(S(3) == 1/2, 1/2 != S(3))
for f in (lambda: S(1) + 1/2, lambda: 1/2*S(1)):
    try:
        print(f())
    except TypeError:
        print("TypeError")
`);
  assert.deepEqual(out.trim().split("\n"), [
    "Frac(GF(5)['x'])['y'] QQ False False False False True False False False",
    "Frac(GF(5)['x'])['y'] ZZ True False True False False True False False",
    "Frac(GF(5)['x'])['y'] GF(5) True False True False False True False False",
    "True True True True False",
    "Frac(GF(5)['x'])['y'] QQ False False False False True False False False",
    "Frac(GF(5)['x'])['y'] ZZ True False True False False True False False",
    "Frac(GF(5)['x'])['y'] GF(5) True False True False False True False False",
    "True True True True False",
    "Frac(QQ['x'])['y'] QQ True False True False False True False False",
    "Frac(QQ['x'])['y'] ZZ True False True False False True False False",
    "Frac(QQ['x'])['y'] GF(5) False False False False True False False False",
    "True True True True False",
    "Frac(QQ['x'])['y'] QQ True False True False False True False False",
    "Frac(QQ['x'])['y'] ZZ True False True False False True False False",
    "Frac(QQ['x'])['y'] GF(5) False False False False True False False False",
    "True True True True False",
    "ZZ['x']['y'] QQ True False True False False True False False",
    "ZZ['x']['y'] ZZ True False True False False True False False",
    "ZZ['x']['y'] GF(5) True False True False False True False False",
    "True True True True False",
    "ZZ['x']['y'] QQ True False True False False True False False",
    "ZZ['x']['y'] ZZ True False True False False True False False",
    "ZZ['x']['y'] GF(5) True False True False False True False False",
    "True True True True False",
    "4 4 3 + 4*t 3*t True False True True",
    "False True",
    "TypeError",
    "TypeError",
  ]);
});
