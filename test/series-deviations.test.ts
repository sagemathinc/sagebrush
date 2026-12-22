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

test("a series over QQ['a'] composed with one over QQ; QQ[[x]] with Laurent series over ZZ['a']", () => {
  assert.deepEqual(sage(`
R = PowerSeriesRing(QQ['a'], 'x'); a = QQ['a'].gen(); z = PowerSeriesRing(QQ, 'z').gen()
f = (1 + a*R.gen())(z + z^2); print(f, '|', f.parent())
g = PowerSeriesRing(QQ, 'x').gen()/2 + LaurentSeriesRing(ZZ['a'], 'x').gen()^-1; print(g, '|', g.parent())
`), ["1 + a*z + a*z^2 | Power Series Ring in z over Univariate Polynomial Ring in a over Rational Field",
     "x^-1 + 1/2*x | Laurent Series Ring in x over Univariate Polynomial Ring in a over Rational Field"]);
});

test("coefficient rings without a common one here are refused, not converted", () => {
  assert.deepEqual(sage(`
K = QuadraticField(2, 's')
for A, B in ((K, RR), (K, CC), (K, AA), (AA, RR), (QQbar, CC), (QQ['a'].fraction_field(), RR)):
    x = PowerSeriesRing(A, 'x').gen(); y = PowerSeriesRing(B, 'x').gen()
    for f in (lambda: x + y, lambda: y + x, lambda: x*y):
        try: print(f(), f().parent())
        except (TypeError, NotImplementedError): pass
print("done")
`), ["done"]);
});

test("a power series and an element of Frac(QQ['u']) meet in the Laurent series ring, as in Sage 10.10", () => {
  assert.deepEqual(sage(`
u = PowerSeriesRing(QQ, 'u').gen(); p = QQ['u'].gen()
for r in (u + 1/(1 + p) + O(u^3), 1/(1 + p) + u + O(u^3), u + 1/p): print(r, '|', r.parent())
`), ["1 + u^2 + O(u^3)", "1 + u^2 + O(u^3)", "u^-1 + u"].map((r) => r + " | Laurent Series Ring in u over Rational Field"));
});
