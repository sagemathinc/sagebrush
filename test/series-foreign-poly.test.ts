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
t(lambda: u + 1/(1 + QQ['u'].gen()) + O(u^3))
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
    `TypeError unsupported operand parent(s) for +: '${R}' and 'Fraction Field of ${X}'`,
    `TypeError unsupported operand parent(s) for +: 'Laurent Series Ring in w over Rational Field' and '${X}'`,
    `TypeError unsupported operand parent(s) for +: 'Power Series Ring in q over ${K}' and '${X}'`,
    "TypeError unsupported operand parent(s) for +: 'Power Series Ring in f over Finite Field of size 5' and 'Univariate Polynomial Ring in x over Finite Field of size 5'",
    `2*u | ${R}`,
    `2*u | ${R}`,
    `1 + u^2 + O(u^3) | ${R}`,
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
    "TypeError unsupported operand parent(s) for +: 'Power Series Ring in u over Univariate Polynomial Ring in x over Rational Field' and 'Fraction Field of Univariate Polynomial Ring in t over Rational Field'",
    "TypeError unsupported operand parent(s) for /: 'Power Series Ring in u over Rational Field' and 'Fraction Field of Multivariate Polynomial Ring in x, z over Rational Field'",
    "TypeError self must be an integral domain",
  ]);
});
