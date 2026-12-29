// Where Sagebrush's power series knowingly differ from Sage 10.10
// (sage-tests/test_series_common_parent.deviations.md has the proofs).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8" }).trim().split("\n");

test("the square root over ZZ with constant term 4, checked by squaring", () => {
  assert.deepEqual(sage(`
R.<x> = PowerSeriesRing(ZZ)
f = 4 + x + O(x^4); g = f.sqrt()
print(g, '|', g.parent()); print(g^2)
`), ["2 + 1/4*x - 1/64*x^2 + 1/512*x^3 + O(x^4) | Power Series Ring in x over Rational Field", "4 + x + O(x^4)"]);
});

test("a series over QQ['a'] composed with one over QQ", () => {
  assert.deepEqual(sage(`
R = PowerSeriesRing(QQ['a'], 'x'); a = QQ['a'].gen(); z = PowerSeriesRing(QQ, 'z').gen()
f = (1 + a*R.gen())(z + z^2); print(f, '|', f.parent())
`), ["1 + a*z + a*z^2 | Power Series Ring in z over Univariate Polynomial Ring in a over Rational Field"]);
});

// (a series over Frac(QQ['a']) beside one over RR: Sage 10.10 prints the same three values)
// (sqrt(2) is the nearest number of RR and CC here: ...310, where Sage prints ...309 and == is False over RR)
// (and s*x == sqrt(2)*y over AA, by the names of the variables: True, as Sage 10.10; x and y are both named x)
test("values under a real embedding are converted, others refused", () => {
  assert.deepEqual(sage(`
K = QuadraticField(2, 's')
for A, B in ((K, RR), (K, CC), (K, AA), (QQ['a'].fraction_field(), RR)):
    x = PowerSeriesRing(A, 'x').gen(); y = PowerSeriesRing(B, 'x').gen()
    for f in (lambda: A.gen()*x + y, lambda: y + A.gen()*x, lambda: A.gen()*x*y, lambda: K.gen()*PowerSeriesRing(K, 'x').gen() == B(sqrt(2))*y):
        try: print(f())
        except NotImplementedError: pass
x = PowerSeriesRing(QQ, 'x').gen()
for f in (lambda: x*QQ['x,y'].gen(1), lambda: x + QQ['x,y'].gen(0)):
    try: print(f())
    except NotImplementedError: pass
print("done")
`), ["2.41421356237309*x", "2.41421356237309*x", "1.41421356237310*x^2", "True",
  "2.41421356237309*x", "2.41421356237309*x", "1.41421356237310*x^2", "True",
  "True", "(a + 1.00000000000000)*x", "(a + 1.00000000000000)*x", "a*x^2", "True", "done"]);
});

test("a constant with a precision composes into the argument's ring", () => {
  assert.deepEqual(sage(`
x = PowerSeriesRing(QQ, 'x').gen(); y = PowerSeriesRing(RR, 'y').gen()
f = (2 + O(x^3))(y); print(f, '|', f.parent(), '|', f == (2 + x + O(x^3))(y) - y); print((2 + O(x^3))(y^2))
`), ["2.00000000000000 + O(y^3) | Power Series Ring in y over Real Field with 53 bits of precision | True", "2.00000000000000 + O(y^6)"]);
});

test("the precision of a 2-adic square root, checked on every constant term 1 + 64 t", () => {
  assert.deepEqual(sage(`
for A in (Zp(2, 6), Qp(2, 6)):
    x = PowerSeriesRing(A, 'x').gen(); f = 1 + x + O(x^4); g = f.sqrt(); print(g[0], '|', g[1], '|', g^2 == f)
print(set(min((r % 32, -r % 32), key=lambda s: s % 4 != 1) for t in range(64) for r in range(1, 4096, 2) if (r^2 - 1 - 64*t) % 4096 == 0))
`), ["1 + O(2^5) | 2^-1 + O(2^4) | True", "1 + O(2^5) | 2^-1 + O(2^4) | True", "{1}"]);
});

test("2/p for p in QQ['x'] is 2*x^-1 beside a series over QQ['a']", () => {
  assert.deepEqual(sage(`
x = PowerSeriesRing(QQ['a'], 'x').gen(); print(x*(2/QQ['x'].gen()))
`), ["2"]);
});

test("a power series and an element of Frac(QQ['u']) meet in the Laurent series ring, as in Sage 10.10", () => {
  assert.deepEqual(sage(`
u = PowerSeriesRing(QQ, 'u').gen(); p = QQ['u'].gen()
for r in (u + 1/(1 + p) + O(u^3), 1/(1 + p) + u + O(u^3), u + 1/p): print(r, '|', r.parent())
`), ["1 + u^2 + O(u^3)", "1 + u^2 + O(u^3)", "u^-1 + u"].map((r) => r + " | Laurent Series Ring in u over Rational Field"));
});

test("a composition does not claim a coefficient that the unknown terms can change", () => {
  // (6*x is 0 over GF(2); with x^6 added to f, its value has another coefficient of y^6)
  assert.deepEqual(sage(`
x = PowerSeriesRing(ZZ, 'x').gen(); y = PowerSeriesRing(GF(2), 'y').gen()
f = 5 + 6*x + 3*x^2 + x^3 + x^4; g = y + y^4
print((f + O(x^6))(g + O(y^9)), '|', f(g)[6], (f + x^6)(g)[6])
`), ["1 + y^2 + y^3 + y^4 + O(y^6) | 1 0"]);
});
