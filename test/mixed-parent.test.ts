import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Mixed-parent + - * / and == (issue 17430): the parents decide, never a conversion of the value.
const TEST = join(__dirname, "..", "..", "test");
const CLI = join(__dirname, "..", "src", "cli.js");
const sage = (file: string) => execFileSync(process.execPath, [CLI, "--sage", file], { encoding: "utf8", timeout: 240000 }).trimEnd().split("\n");

// A number of a field embedded in the complex numbers equals the same number in AA, also where the field isn't real and
// Sage 10.10, which has no common parent for them, says False (design/sage-deviations.md).
const byValue = (row: string) => (/^AA\((Km|K3|Z5) \S+\) ==: \(False, False, True, False, False\)$/.test(row) ? row.replace(/\(False.*$/, "(True, True, False, False, True)") : row);

for (const [what, name] of [
  ["residues, polynomials and fractions of polynomials", "mixed_parent_cases"],
  ["polynomials over ZZ and QQ with residues, vectors, quotient rings and inexact numbers", "mixed_parent_more"],
  ["number fields with their embeddings in AA and QQbar, inexact numbers and dictionary keys", "mixed_parent_embedded"],
])
  test(`${what} meet, or refuse each other, as in Sage 10.10`, () => {
    const got = sage(join(TEST, `${name}.sage`));
    const want = readFileSync(join(TEST, `${name}.out`), "utf8").trimEnd().split("\n").map(byValue);
    const wrong = want.flatMap((w, i) => (w === got[i] ? [] : [`Sage:       ${w}\nSagebrush:  ${got[i]}`]));
    assert.equal(wrong.length, 0, `${wrong.length} of ${want.length} rows differ:\n${wrong.slice(0, 20).join("\n")}`);
    assert.equal(got.length, want.length);
  });

// Sage 10.10 takes the ring of the first modulus that divides, whatever the bases (design/sage-deviations.md).
test("two quotient rings meet over the ring where their bases do, in either order", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-mixed-"));
  try {
    const file = join(dir, "quotients.sage");
    writeFileSync(file, `
K = GF(25, 'b'); b = K.gen()
def quo(B, name='t', c=1):
    y = B['x'].gen()
    return B['x'].quotient(y^2 + c, name).gen()
def told(f):
    try:
        r = f()
        print(r, "|", r.parent().base_ring(), "|", r.parent().modulus())
    except Exception as e:
        print(type(e).__name__, e)
s = quo(ZZ); t = quo(GF(5)); u = quo(Zmod(10)); v = quo(QQ, 'v')
for f in [lambda: s + (s + 1/2), lambda: (s + 1/2) - s, lambda: (s + 1)/(v + 1), lambda: s + v, lambda: v + s]:
    told(f)
for f in [lambda: t + b*t, lambda: b*t - t, lambda: u - t, lambda: t - u, lambda: s*t, lambda: quo(Zmod(10)) + quo(Zmod(15))]:
    told(f)
told(lambda: quo(Zmod(10)) + quo(Zmod(21)))
told(lambda: quo(ZZ, 't', 6) - quo(GF(5)))
print(t + b == b + t, s + 1/2 == s, u == t, t == u, u + 5 == t, quo(ZZ) == quo(QQ, 't', 2))
told(lambda: GF(5)['x'].gen() * vector(QQ, [1/5, 3]))
told(lambda: GF(5)['x'].gen() * vector(GF(7), []))
w = QuadraticField(2, 'w').gen(); x = w.parent()['x'].gen()
print([w*x^2/x == B['x'].gen() for B in (RR, RDF, CC)], w*x/x == RR(2).sqrt(), x^2/x == RR['x'].gen())
`);
    assert.deepEqual(sage(file), [
      "2*t + 1/2 | Rational Field | x^2 + 1", "1/2 | Rational Field | x^2 + 1", "1 | Rational Field | x^2 + 1", "2*t | Rational Field | x^2 + 1", "2*v | Rational Field | x^2 + 1",
      "(b + 1)*t | Finite Field in b of size 5^2 | x^2 + 1", "(b + 4)*t | Finite Field in b of size 5^2 | x^2 + 1", "0 | Finite Field of size 5 | x^2 + 1", "0 | Finite Field of size 5 | x^2 + 1",
      "4 | Finite Field of size 5 | x^2 + 1", "2*t | Ring of integers modulo 5 | x^2 + 1",
      "TypeError unsupported operand parent(s) for +: 'Univariate Quotient Polynomial Ring in t over Ring of integers modulo 10 with modulus x^2 + 1' and 'Univariate Quotient Polynomial Ring in t over Ring of integers modulo 21 with modulus x^2 + 1'",
      "0 | Finite Field of size 5 | x^2 + 1",
      "True False True True True False",
      "ZeroDivisionError inverse of Mod(0, 5) does not exist",
      "TypeError unsupported operand parent(s) for *: 'Univariate Polynomial Ring in x over Finite Field of size 5' and 'Vector space of dimension 0 over Finite Field of size 7'",
      "[False, False, False] True True",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Where Sage 10.10 has no answer, a wrong one, or one in a ring Sagebrush doesn't have (design/sage-deviations.md).
test("fractions and quotient rings: Sagebrush's own answers and refusals", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-mixed-"));
  try {
    const file = join(dir, "own.sage");
    writeFileSync(file, `
x = QQ['x'].gen(); z = ZZ['x'].gen()
# (5 is 0 in characteristic 5: ZeroDivisionError, where Sage 10.10 ends in a segmentation fault over GF(5))
F5 = GF(5)['x'].fraction_field(); F25 = GF(25, 'b')['x'].fraction_field()
for f in [lambda: F5(1) + 1/5, lambda: 1/5 * F25(1), lambda: 1/(5*z) - GF(5)(2)]:
    try:
        print("computed", f())
    except ZeroDivisionError as e:
        print("ZeroDivisionError:", e)
F2 = GF(2)['x'].fraction_field(); K = QuadraticField(2)
for f in [lambda: QQ['x'].quotient(x^2 + 1, 't').gen() * RR(3/2), lambda: F2(3) + K(3)]:
    try:
        print("computed", f())
    except TypeError as e:
        print("TypeError:", e)
t = QQ['x'].quotient(x^2 + 1, 't').gen()
for b in [RDF(3), float(3), CC(3), RDF['x'].gen()]:
    for f in [lambda: t + b, lambda: b * t]:
        try:
            print("computed", f())
        except NotImplementedError as e:
            print("refused" if "together is not available in sagebrush yet" in str(e) else e)
X = QQ['x'].fraction_field().gen(); w = QuadraticField(2, 'w').gen()
print(1/X + w, w - 1/X, w * X, X + w == X, (1/X + w).parent())
K2 = w.parent(); Y = K2['x'].fraction_field().gen(); L.<v> = K2.extension(polygen(K2, 'y')^2 - 3); FL = L['x'].fraction_field(); a = (w*Y + 1)/(Y + 2)
print(1/Y + v, [a + v == FL(a) + FL(v), v - a == FL(v) - FL(a), a * v == FL(a) * FL(v)], parent(a + v) is FL, v * a == a * v)
print([F2(1) == 1/2, 1/2 == F2(1), F2(1) != 1/2, F5(1) == 1/5, F2(3) == K(3), K(3) == F2(3)])
g = 1/QuadraticField(3)['x'].gen()
print([g == w, w == g, g != w])
i = QuadraticField(-1).gen(); r = RR['x'].gen(); p = QQ['x'].quotient(x^2 - 2, 'p').gen()
print(1/r + i, i + 1/r, 1/r*i, t*vector(i.parent(), [1, i]), t + i, (t + i)*(t - i), (p + w)^2 == 4 + 2*w*p)
for f in [lambda: 1/r + NumberField(x^2 + 1, 'j').gen(), lambda: 1/r + NumberField(x^2 - 2, 'j').gen()]:
    try:
        print("computed", f())
    except TypeError as e:
        print("TypeError:", e)
A = AA['x'].gen(); J = SR(I)
print(J*(2/(3*A)), J + A/A, J*(0/A), (J*(2/(3*A))).parent())
X = QQ['x'].gen(); Y = QQbar['x'].gen()
print(I/X, 1/X + I, (1/X + I).parent(), bool(1/X == I), (SR(I)*Y).parent(), SR(I) == Y)
`);
    const zero = "ZeroDivisionError: fraction field element division by zero";
    assert.deepEqual(sage(file), [zero, zero, zero,
      "TypeError: unsupported operand parent(s) for *: 'Univariate Quotient Polynomial Ring in t over Rational Field with modulus x^2 + 1' and 'Real Field with 53 bits of precision'",
      "TypeError: unsupported operand parent(s) for +: 'Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 2 (using GF2X)' and 'Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095?'",
      ...Array(8).fill("refused"), "(w*x + 1)/x (w*x - 1)/x w*x False Fraction Field of Univariate Polynomial Ring in x over Number Field in w with defining polynomial x^2 - 2 with w = 1.414213562373095?",
      "(v*x + 1)/x [True, True, True] True True", "[False, False, True, False, False, False]", "[False, False, True]",
      "(I*x + 1.00000000000000)/x (I*x + 1.00000000000000)/x I/x (t, a*t) t + a 0 True",
      ...[1, -2].map((c) => `TypeError: unsupported operand parent(s) for +: 'Fraction Field of Univariate Polynomial Ring in x over Real Field with 53 bits of precision' and 'Number Field in j with defining polynomial x^2 ${c < 0 ? "-" : "+"} ${Math.abs(c)}'`), "2/3*I/x I + 1 0 Symbolic Ring", "I/x 1/x + I Symbolic Ring False Univariate Polynomial Ring in x over Algebraic Field False"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Sage's conversion of an algebraic number can miss the nearest float, by a different amount on each path (design/sage-deviations.md).
test("an exact fraction equals the nearest float of its value, and equal fractions over QQ and AA are one key", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-mixed-"));
  try {
    const file = join(dir, "rounded.sage");
    writeFileSync(file, `
x = AA['x'].gen(); s = AA(2).sqrt()
for E in (RR, RDF, CC, CDF, RealField(20), RealField(100)):
    y = E['x'].gen()
    print([AA(q)*x/x == E(q) and E(q) == AA(q)*x/x and AA(q)*x^2/x == E(q)*y for q in (1/3, 1/10, 3/10, 1/7)], s*x/x == E(2).sqrt(), s*x/x == E(1.41421))
for K in (QuadraticField(2), QuadraticField(-1), QuadraticField(-3), CyclotomicField(5)):
    x = K['x'].gen(); g = K.gen()
    print([(c*x/x == E(QQbar(c)), E(QQbar(c))*E['x'].gen() == c*x^2/x, c*x/x == E(QQbar(c)) + 1) for E in (CC, CDF) for c in (g, g/3, g + 1/3)])
b = NumberField(polygen(QQ)^2 - 2, 'b').gen(); x = b.parent()['x'].gen(); i = QuadraticField(-1).gen(); z = i.parent()['x'].gen()
print(b*x/x == RR(2).sqrt(), b*x/x == CC(2).sqrt(), 1/3*x/x == RR(1/3), i*z/z == RR(1), i*z/z == complex(0, 1), i*z/z == CC(0, RR('NaN')))
keys = [1/P['x'].gen() for P in (QQ, AA, QQbar, QuadraticField(2))]
print(len(set(keys)), AA(1) + CyclotomicField(2)(1))
w = QuadraticField(2).gen()
print(w == AA(w), AA(w) == w, w == QQbar(w), w != AA(w), w == AA(3).sqrt(), i == AA(1), AA(1) == i)
`);
    const row = "[(True, True, False), (True, True, False), (True, True, False), (True, True, False), (True, True, False), (True, True, False)]";
    assert.deepEqual(sage(file), [
      ...Array(6).fill("[True, True, True, True] True False"), row, row, row, row,
      "False False False False True False", "1 2", "True True True False False False False",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
