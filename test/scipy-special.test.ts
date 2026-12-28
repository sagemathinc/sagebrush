import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/scipy/special.py where it is not SciPy (scipy-tests/test_special.py
// compares the rest with SciPy itself): where Sagebrush computes no value it
// raises NotImplementedError, never a plausible answer; and where SciPy's own
// value is inaccurate (Cephes's y1 for large x), Sagebrush's is checked
// against mpmath instead.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("scipy.special: what Sagebrush doesn't compute raises NotImplementedError", () => {
  const out = py(`
import numpy as np
import scipy.special as sc
cases = [
    lambda: sc.jv(1, 1 + 1j),
    lambda: sc.yv(1, np.array([1j])),
    lambda: sc.eval_legendre(2.5, 0.3),
    lambda: sc.lpmv(1, 2.5, 0.3),
    lambda: sc.logsumexp([1 + 1j, 2]),
    lambda: sc.factorial(3, extend="complex"),
    lambda: sc.gamma(2.0, out=None),
    lambda: sc.zeta(2.0, out=np.empty(())),
]
for c in cases:
    try:
        c()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", e)
`);
  assert.equal(out, [
    "NotImplementedError scipy.special.jv: a complex argument is not supported in Sagebrush",
    "NotImplementedError scipy.special.yv: a complex argument is not supported in Sagebrush",
    "NotImplementedError scipy.special.eval_legendre(2.5, 0.3): a non-integer degree",
    "NotImplementedError scipy.special.lpmv(1.0, 2.5, 0.3): a non-integer degree or order",
    "NotImplementedError scipy.special.logsumexp: complex arguments are not supported in Sagebrush",
    "NotImplementedError scipy.special.factorial: extend='complex' is not supported in Sagebrush",
    "NotImplementedError scipy.special.gamma: keyword arguments (out) are not supported in Sagebrush",
    "NotImplementedError scipy.special.zeta: out= is not supported in Sagebrush",
    "",
  ].join("\n"));
});

test("scipy.special: a variable-work path beyond its bound is refused before its loop", () => {
  // (the Hurwitz zeta's head sum for a negative q and the Legendre
  // recurrence: 10**6 terms at most; just past it, and far past it, both
  // refuse at once, without the work; at the bound they compute,
  // scipy-tests/test_special.py)
  const out = py(`
import time
import scipy.special as sc
for f in [lambda: sc.zeta(2, -1000000.5), lambda: sc.zeta(2, -1e12 - 0.5), lambda: sc.eval_legendre(1000001, 0.3),
          lambda: sc.eval_legendre(1e12, 0.3), lambda: sc.eval_legendre(-1000002, 1e-6)]:
    t = time.time()
    try:
        f()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", e, time.time() - t < 0.5)
`);
  assert.equal(out, [
    "NotImplementedError scipy.special.zeta(2.0, -1000000.5): a q at or below -1000000 (its head sum's work) True",
    "NotImplementedError scipy.special.zeta(2.0, -1000000000000.5): a q at or below -1000000 (its head sum's work) True",
    "NotImplementedError scipy.special.eval_legendre(1000001.0, 0.3): a degree above 1000000 (its recurrence's work) True",
    "NotImplementedError scipy.special.eval_legendre(1000000000000.0, 0.3): a degree above 1000000 (its recurrence's work) True",
    "NotImplementedError scipy.special.eval_legendre(-1000002.0, 1e-06): a degree above 1000000 (its recurrence's work) True",
    "",
  ].join("\n"));
});

test("scipy.special: a call's total variable work beyond the bound is refused before any element", () => {
  // (the hardening review's R5 ruling: 10**6 terms over the whole broadcast, admitted
  // before any element begins, non-finite entries charging nothing but
  // never letting a finite one through; _work_started counts the elements begun, and
  // each refusal must leave it unchanged and come within 0.5 s)
  const out = py(`
import time
import numpy as np
import scipy.special as sc
for f in [lambda: sc.eval_legendre(np.array([500000, 500001]), 0.3), lambda: sc.zeta(2, np.array([-499999.5, -500000.5])),
          lambda: sc.eval_legendre(np.full(20, 1e6), 0.3), lambda: sc.zeta(2, np.full(20, -999999.5)),
          lambda: sc.eval_legendre(np.array([-500001, -500002]), 0.3),
          lambda: sc.lpmv(0, np.array([500000, 500001]), 1.5),
          lambda: sc.zeta(2, np.array([-np.inf, -1000000.5, np.nan])),
          lambda: sc.eval_legendre(np.array([np.inf, 500000.0, np.nan, 500001.0]), 0.3),
          lambda: sc.zeta(np.array([np.inf, 2.0, 2.0]), np.array([-0.5, -499999.5, -500000.5]))]:
    c = getattr(sc, "_work_started", [0])
    s = c[0]
    t = time.time()
    try:
        f()
        print("no error", c[0] - s)
    except NotImplementedError as e:
        print("NotImplementedError", e, c[0] - s, time.time() - t < 0.5)
`);
  assert.equal(out, [
    "NotImplementedError scipy.special.eval_legendre: the call's variable work, 1000001 terms over its 2 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.zeta: the call's variable work, 1000001 terms over its 2 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.eval_legendre: the call's variable work, 20000000 terms over its 20 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.zeta: the call's variable work, 20000000 terms over its 20 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.eval_legendre: the call's variable work, 1000001 terms over its 2 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.lpmv: the call's variable work, 1000001 terms over its 2 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.zeta(2.0, -1000000.5): a q at or below -1000000 (its head sum's work) 0 True",
    "NotImplementedError scipy.special.eval_legendre: the call's variable work, 1000001 terms over its 4 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.zeta: the call's variable work, 1000001 terms over its 3 values, is above 1000000 0 True",
    "",
  ].join("\n"));
});

test("scipy.special: real log Gamma near both zeros within two ulps of mpmath", () => {
  // mpmath.loggamma at 50 digits, rounded once. SciPy 1.18.1 gives
  // 0.0022673224879090625 at 0.99609375 and loses even the sign just below 2.
  assert.equal(py(`
import math
import scipy.special as sc
for x, ref in [(0.99609375, 0.00226732248790912), (1 - 2**-53, 6.408381213480008e-17),
               (1 + 2**-52, -1.2816762426960008e-16), (1.00390625, -0.0022422226599611503),
               (1.99609375, -0.0016465768332272093), (2 - 2**-52, -9.387698065543117e-17),
               (2 + 2**-51, 1.8775396131086244e-16), (2.00390625, 0.0016564177556961728)]:
    for f in (sc.gammaln, sc.loggamma):
        y = float(f(x))
        if not abs(y - ref) <= 2 * math.ulp(ref):
            print(f.__name__, x, y, ref)
    if x < 1.5:
        y = float(sc.betaln(x, 1))
        if not abs(y + math.log(x)) <= 2 * math.ulp(math.log(x)):
            print("betaln", x, y)
`), "");
});

test("scipy.special.yv at zero (SciPy 1.18.1) and the right-hand sign where Y diverges", () => {
  assert.equal(py(`
import math
import scipy.special as sc
print(sc.yv([-2, -1.5, -1.25, -1, -0.5], 0).tolist(), sc.y0(0), sc.y1(0))
for v in [-3, -2.75, -2, -1.75, -1.25, -1, -0.75, -0.25, 0, 0.5, 1, 2]:
    pole, near = float(sc.yv(v, 0)), float(sc.yv(v, 1e-20))
    if not (math.isinf(pole) and pole * near > 0):
        print("yv", v, pole, near)
`), "[-inf, inf, inf, inf, -inf] -inf -inf\n");
});

test("scipy.special: incomplete gamma limits (SciPy 1.18.1) and complementary finite tails", () => {
  assert.equal(py(`
import math
import scipy.special as sc
print(sc.gammainc(math.inf, math.inf), sc.gammaincc(math.inf, math.inf))
print(sc.gammaincinv(0, 0.99999), sc.gammainccinv(0, 1e-5))
for a in (0, 0.5, 2, 20, math.inf, math.nan):
    for x in (0, 0.25, 1, 20, math.inf, math.nan):
        p, q = float(sc.gammainc(a, x)), float(sc.gammaincc(a, x))
        if math.isfinite(p) and math.isfinite(q) and p + q != 1:
            print(a, x, p, q)
`), "nan nan\n0.0 0.0\n");
});

test("scipy.special.y1 for large x, where SciPy's (Cephes's) loses accuracy: mpmath's values", () => {
  // (mpmath.bessely(1, x) at 400 digits for 1e300, 60 elsewhere; SciPy 1.18's
  // y1 is 1.2e-8 off at the second and gives -6.5e-151 at the first)
  const want: [number, number][] = [
    [1e300, 7.8606730627240933e-151],
    [384105577.33329856, -1.8080110833523897e-5],
    [6558871.802643229, 1.2726715507243322e-5],
    [1954858.9326322945, 0.00029718065597076858],
    [142454.2272800709, -0.001024975121637093],
  ];
  const got = JSON.parse(py(`
import json
import scipy.special as sc
print(json.dumps([float(sc.y1(x)) for x in ${JSON.stringify(want.map((w) => w[0]))}]))
`));
  // (within a few units in the last place, as lib/_special.py's bessely
  // states; SciPy's are 1e-8 off at the second and wrong at the first)
  want.forEach(([x, v], i) => assert.ok(Math.abs(got[i] - v) <= 2e-15 * Math.abs(v), `y1(${x}) = ${got[i]}, mpmath ${v}`));
});

test("scipy.special.rgamma where Gamma overflows but 1/Gamma is a subnormal: mpmath's value, not SciPy's 0", () => {
  // (1/mpmath.gamma(x) of the binary64 argument at 120 digits, rounded once; SciPy 1.18 returns 0 at 171.7 because
  // its Gamma overflows first; past the subnormal range both give 0)
  const want: [number, number][] = [
    [171.7, 3.77039886193425e-309],
    [171.6, 6.30558010362612e-309],
  ];
  const got = JSON.parse(py(`
import json
import scipy.special as sc
print(json.dumps([float(sc.rgamma(x)) for x in ${JSON.stringify(want.map((w) => w[0]))}]))
`));
  // (subnormal results, one rounding of the exact product: mpmath's correctly rounded subnormal exactly)
  want.forEach(([x, v], i) => assert.equal(got[i], v, `rgamma(${x}) = ${got[i]}, mpmath ${v}`));
  assert.equal(JSON.parse(py("import scipy.special as sc; print(float(sc.rgamma(180.0)))")), 0);
});

test("scipy.special: a submodule of scipy, listed by dir()", () => {
  assert.equal(py(`
import scipy
print("special" in dir(scipy), scipy.special.gamma(5.0), type(scipy.special.gamma(5.0)).__name__)
`), "True 24.0 float64\n");
});

test("scipy.special's incomplete beta and the inverses where SciPy's values are wrong: mpmath's (scipy-tests skips them)", () => {
  // (each against mpmath at 50 digits: SciPy 1.18 loses 1.1e-12 in betainc(0.5, 0.5, 1 - 1e-9), where
  // 2/pi asin(sqrt(x)) is exact; returns nan for a root of 2e-121, 2.2e-308 for a root that underflows (0), 0 for y
  // outside [0, 1] at a = 0.001 (nan), 0.49999999999999994 or 6e-13 off where the root's condition is eps/a (ours
  // within it: 1.2e-13 at a = 0.001; 4.5e-15 for the root of 2e-121, whose tail of 1e-300 carries |log| eps), and
  // computes its float32 loop in single precision, 8 ulps off)
  const out = py(`
import numpy as np
import scipy.special as sc
rel = lambda v, r: abs(v - r) / abs(r)
print(rel(float(sc.betainc(0.5, 0.5, 1 - 1e-9)), 0.9999798683154395) <= 2.3e-16,
      rel(float(sc.betaincc(0.5, 0.5, 1 - 1e-9)), 2.013168456046863e-05) <= 4e-16,
      rel(float(sc.betaincinv(2.5, 7, 1e-300)), 2.093718455437426e-121) <= 1e-14,
      rel(float(sc.gammaincinv(0.001, 0.5)), 5.2442064082779784e-302) <= 2.5e-13,
      float(sc.betaincinv(0.05, 0.05, 1e-20)), float(sc.betaincinv(0.5, 30, 1e-300)), float(sc.betaincinv(0.001, 0.001, 0.5)),
      float(sc.gammaincinv(0.001, -0.1)), float(sc.gammainccinv(0.001, 1.1)),
      repr(sc.betainc(np.float32(2.5), np.float32(3.5), np.float32(0.4))) == "np.float32(0.4869042)")
`);
  assert.equal(out.trim(), "True True True True 0.0 0.0 0.5 nan nan True");
});

test("the inverses of the incomplete gamma and beta functions and the fractions of E_1 and Gamma(a, x): mpmath's values", () => {
  // (betaincinv for a, b near 0, where I_x rounds to y on a wide stretch of x: the exact root, 1/2, 0.75's neighbour
  // and 1/2 at y = 0.375 for the complement; roots that underflow for tiny a are 0; the smallest a >= 15 far below
  // the mean; then roots ill-conditioned by 1/a, whose allowance is a few eps |log y|/a)
  const out = py(`
import scipy.special as sc, math
import _sage_ec, _special
near = lambda v, r, tol: abs(v - r) <= tol * abs(r) or (v, r, abs(v - r) / abs(r))
print(near(float(sc.betaincinv(3*2**-58, 5*2**-58, 0.625)), 0.5, 5e-16), near(float(sc.betainccinv(3*2**-58, 5*2**-58, 0.375)), 0.5, 5e-16),
      sc.betaincinv(1e-300, 1.0, 0.625) == 0, sc.gammaincinv(1e-300, 0.9) == 0,
      sc.betaincinv(1e-300, 1e-300, 0.3) == 0, sc.betaincinv(1e-300, 1e-300, 0.7) == 1,
      sc.gammaincc(1e305, 3e305) == 0, sc.gammainc(1e305, 3e305) == 1, math.isnan(_sage_ec._e1(math.nan)))
print(near(float(sc.betaincinv(15.848931924611133, 100.0, 1e-300)), 7.403844770614745e-21, 1e-15), near(float(sc.betaincinv(0.0039810717055349734, 15.848931924611133, 0.1)), 2.3762018028919644e-253, 1e-13),
      near(float(sc.gammaincinv(0.0017782794100389228, 0.5)), 2.939993547686327e-170, 2e-13), near(float(sc.gammainccinv(31.622776601683793, 1e-300)), 819.4577772992625, 1e-15))
print(*[near(_sage_ec._e1(x), r, 5e-16) for x, r in [(1.0009765625, 0.21902502768063672), (1.5, 0.10001958240663265),
      (2.75, 0.017978938215454408), (7.25, 8.71483086165607e-05), (33.0, 1.3713843484487465e-16), (130.5, 1.6057173636554764e-59),
      (304.5, 1.8720768340431777e-135), (700.25, 1.0950073987746018e-307)]], _sage_ec._e1(800.0))
print(*[near(_special._gammainc_cf(a, x), r, 1e-15) for a, x, r in [(0.0054794344, 1.7165659, 0.40642060580860195), (0.5, 1.6, 0.511080950422781), (3.0, 4.5, 0.3429355281207133),
      (100.5, 130.25, 0.029938529516345527), (10000.0, 12000.0, 0.0004985125731084918), (1140.7228574242015, 3243.6428681194093, 0.00047518107101440744)]])
`);
  assert.equal(out.trim(), ["True ".repeat(9).trim(), "True True True True", "True ".repeat(8) + "0.0", "True ".repeat(6).trim()].join("\n"));
});

test("the inverses of the incomplete gamma and beta functions at small shape parameters: mpmath's roots, never decreasing among the subnormals", () => {
  // (I_x(a, b) and Q(a, x) round to one value on a wide stretch of x there, or are subnormal: a residual finds no root.
  // The roots by mpmath at 60 to 720 digits; the last three of the first line are power laws, b = 1.)
  const out = py(`
import scipy.special as sc
near = lambda v, r, tol: abs(float(v) - r) <= tol * abs(r) or (float(v), r)
print(near(sc.betaincinv(95*2**-54, 65*2**-54, 0.40625), 0.50000000000000034, 5e-16), near(sc.betainccinv(95*2**-54, 65*2**-54, 0.59375), 0.50000000000000034, 5e-16),
      near(sc.betainccinv(5e-324, 3*2**-52, 7.416912861690675e-309), 0.33924363123418265, 5e-16), near(sc.betaincinv(3*2**-52, 5e-324, 7.416912861690675e-309), 0.66075636876581735, 5e-16),
      near(sc.betainccinv(3e-323, 2.9786910030024077e-16, 9.952001976906912e-308), 0.4879557435379522, 5e-16), near(sc.gammainccinv(5e-324, 5e-324), 0.26473701045154316, 5e-16),
      near(sc.betainccinv(1e-16, 1.0, 1e-14), 3.720075976018969e-44, 2e-14), near(sc.betainccinv(1e-10, 1.0, 2e-9), 2.0611535812154847e-9, 1e-14), near(sc.betaincinv(1.0, 1.0, 1e-300), 1e-300, 5e-16))
print([float(sc.gammaincinv(0.001, p)) for p in (0.4751, 0.4753, 0.4755)], float(sc.betaincinv(0.001, 1.0, 0.47499)))
low = [f(p) for f in (lambda p: float(sc.gammaincinv(0.002, p)), lambda p: float(sc.betaincinv(0.002, 0.3, p))) for p in [0.2 + 0.0005 * k for k in range(80)]]
print(low[:80] == sorted(low[:80]), low[80:] == sorted(low[80:]), 0 < low[79] < 1e-300)
print([float(v) for v in (sc.gammaincinv(0.00095, 0.499), sc.gammainccinv(0.00095, 0.501), sc.betaincinv(0.00095, 1.0, 0.499), sc.betainccinv(1.0, 0.00095, 0.499),
      sc.betaincinv(5e-324, 5e-324, 0.01), sc.betainccinv(5e-324, 5e-324, 1e-300))])
`);
  assert.equal(out.trim(), ["True ".repeat(9).trim(), "[5e-324, 5e-324, 1e-323] 5e-324", "True True True",
    "[9.13606e-319, 9.13606e-319, 1.625926e-318, 1.0, 0.0, 1.0]"].join("\n"));
});

test("scipy.special.gammaincinv and gammainccinv at the largest finite a: the largest double, as SciPy's, never inf (daybreak3's B1)", () => {
  const out = py(`
import sys
import scipy.special as sc
M = 1.7976931348623157e308  # (the largest double; sys.float_info.max is a float there too)
print([float(sc.gammaincinv(M, y)) == M for y in (1e-300, 0.1, 0.5, 0.9, 1 - 1e-12)],
      [float(sc.gammainccinv(M, y)) == M for y in (1e-300, 0.1, 0.5, 0.9)],
      [float(sc.gammaincinv(1e34, y)) == 1e34 for y in (0.1, 0.5, 0.9)])
`);
  assert.equal(out.trim(), "[True, True, True, True, True] [True, True, True, True] [True, True, True]");
});


test("scipy.special.lpmv with an order below minus the degree: the Ferrers function, not 0 (SciPy 1.18 gives nan); the exact values, correctly rounded", () => {
  // (DLMF 14.3.1's terminating series, exact in rationals and rounded once: P_0^(-1)(x) = sqrt((1 - x)/(1 + x)),
  // so 1 at 0 and 1/sqrt(3) at 1/2; 0 at x = 1, inf at x = -1; an order above the degree stays 0.  The values, each
  // correctly rounded:
  // the series in CPython's fractions, its square root to 400 bits)
  const out = py(`
import scipy.special as sc
rows = [(-1, 0, 0.0), (-1, 0, 0.5), (-2, 1, 0.3), (-5, 2, -0.7), (-4, 3, 0.99), (-3, 0, 0.25), (-6, 5, 1.0),
        (-7, 4, -0.2), (-7, 6, 0.9999), (-3, 2, -0.999), (-2, 0, -1.0), (3, 2, 0.5)]
print([repr(float(sc.lpmv(m, n, x))) for m, n, x in rows])
`);
  assert.equal(out.trim(), "['1.0', '0.5773502691896257', '0.20641025641025643', '0.2270442096800248', '1.0395885715969193e-06', " +
    "'0.07745966692414834', '0.0', '0.0001439274046104499', '1.7535836096361842e-19', '1491.8307163043066', 'inf', '0.0']");
});

test("scipy.special.poch: an integer order is the exact product, correctly rounded, even past the largest double on the way (SciPy 1.18 overflows to -inf); infinite arguments return; lpmv's square root correctly rounded", () => {
  // (the exact products in Python's integers, rounded once, over a in -40..40 and m in 1..60 and the 172 factors
  // past 1e308; infinite and NaN arguments return at once with SciPy's (Cephes's) values (poch(1, inf) and
  // poch(inf, 1e300) never returned at one head); and lpmv(-1, 0, x) = sqrt((1 - x)/(1 + x)) correctly rounded where a 70-bit root rounded once was 1 ulp
  // off)
  const t0 = Date.now();
  const out = py(`
import json, math
from fractions import Fraction
from scipy.special import poch, lpmv
bad = []
for a in range(-40, 41):
    for m in range(1, 61):
        p = math.prod(a + i for i in range(m))
        if float(poch(float(a), float(m))) != float(p):
            bad.append((a, m))
for a in (-0.01, -0.001, -0.1, -0.2, -0.3):
    p = math.prod(Fraction(a) + i for i in range(172))
    if float(poch(a, 172.0)) != float(p):
        bad.append((a, 172))
print(json.dumps(bad))
inf, nan = float("inf"), float("nan")
print(float(poch(1.0, inf)), float(poch(inf, 1e300)), float(poch(1e300, 1e300)), float(poch(-200.0, 171.0)),
      float(poch(inf, 1.0)), float(poch(-inf, 2.0)), float(poch(nan, 1.0)), float(poch(1.0, nan)), float(poch(1.0, -inf)))
print(lpmv(-1, 0, float.fromhex("0x1.364c207753cd6p-1")).hex())
`).trim().split("\n");
  assert.deepEqual(JSON.parse(out[0]), []);
  assert.equal(out[1], "inf nan inf -inf inf nan nan nan nan");
  assert.equal(out[2], "0x1.fb27da0bc0c5fp-2");
  assert.ok(Date.now() - t0 < 60000);
});

test("scipy.special.expit and logit: SciPy's NaN signs (x86-64), expit's flipped from x's and logit's at +-inf negative", () => {
  // (xsf's expit, 1 / (1 + exp(-x)), carries -x's NaN through; its logit's inf / -inf at +-inf is x86's default NaN, sign
  // bit set; signbit reads the result's bits, where tolist may lose a NaN's sign, #5545)
  const out = py(`
import numpy as np
from scipy.special import expit, logit
nan, inf = float("nan"), float("inf")
print(np.signbit(expit(np.array([nan, -nan, 0.0]))).tolist(), bool(np.signbit(expit(nan))), bool(np.signbit(expit(-nan))))
print(np.signbit(logit(np.array([inf, -inf, nan, 0.5]))).tolist(), bool(np.signbit(logit(inf))), bool(np.signbit(logit(-inf))))
print(expit(np.array([0.0, 1.0])).tolist(), logit(np.array([0.25, 1.0])).tolist())
`);
  assert.equal(out, [
    "[True, False, False] True False",
    "[True, True, False, False] True True",
    "[0.5, 0.7310585786300049] [-1.0986122886681098, inf]",
    "",
  ].join("\n"));
});

test("scipy.special.expit of a NaN: x's payload, sign bit flipped and quiet bit set, in any call order (SciPy, x86-64)", () => {
  // (xsf's exp(-x) carries -x's NaN through, quieted: a signaling NaN comes back quiet with its payload; scalar calls
  // first, as a NaN carried as a JavaScript number may lose its sign or payload)
  const out = py(`
import struct
import numpy as np
from scipy.special import expit
h = lambda v: struct.pack(">d", float(v)).hex()
d = lambda s: struct.unpack(">d", bytes.fromhex(s))[0]
n = float("nan")
print([h(expit(x)) for x in [n, -n, n, -n]])
xs = ["fff0000000001234", "7ff0000000001234", "fff8000000001234", "7ff8000000001234"]
print([h(expit(d(s))) for s in xs])
print(expit(np.array([d(s) for s in xs])).tobytes().hex())
print(expit(np.array([n, -n, 0.0], dtype=np.float32)).tobytes().hex())
`);
  assert.equal(out, [
    "['fff8000000000000', '7ff8000000000000', 'fff8000000000000', '7ff8000000000000']",
    "['7ff8000000001234', 'fff8000000001234', '7ff8000000001234', 'fff8000000001234']",
    "341200000000f87f341200000000f8ff341200000000f87f341200000000f8ff",
    "0000c0ff0000c07f0000003f",
    "",
  ].join("\n"));
});

test("scipy.special.expit with NaNs: a writeable result, in time linear in the NaNs", () => {
  // (the NaN results are written from the input's bytes: the array is a copy, not frombuffer's read-only view, and
  // the bytes are joined once, not copied per NaN)
  const out = py(`
import time
import numpy as np
from scipy.special import expit
r = expit(np.array([float("nan"), 0.0]))
r[0] = 1.0
print(r.flags.writeable, r.tolist())
t = time.time()
y = expit(np.full(100000, float("nan")))
print(y.shape, bool(np.isnan(y).all()), bool(np.signbit(y).all()), time.time() - t < 5)
`);
  assert.equal(out, "True [1.0, 0.5]\n(100000,) True True True\n");
});

test("scipy.special.expit: the subnormal tail below -709.78 is exp(x), where SciPy's 1 / (1 + inf) flushes it to 0", () => {
  // (the correctly rounded value there: 1 + exp(x) rounds to 1, so expit(x) = exp(x) / (1 + exp(x)) = exp(x) exactly)
  const out = py(`
import math
import numpy as np
from scipy.special import expit
t = [-709.79, -710.0, -720.0, -740.0, -745.0, -745.13, -745.14, -1000.0]
print([bool(expit(x) == math.exp(x)) for x in t], expit(np.array(t)).tolist()[:2], bool(expit(-745.0) > 0))
`);
  assert.equal(out, "[True, True, True, True, True, True, True, True] [5.522296106702186e-309, 4.47628622567513e-309] True\n");
});

test("scipy.special: unsupported loops, keywords and recurrence work are refused by name", () => {
  const out = py(`
import numpy as np
import scipy.special as sc

def refused(name, *args, **kw):
    try:
        getattr(sc, name)(*args, **kw)
    except NotImplementedError as e:
        assert "scipy.special." + name in str(e), str(e)
        return
    raise AssertionError(name)

for name in ("airy", "airye", "fresnel"):
    refused(name, 1+2j)
    refused(name, 1., out=None)
for name in ("iv", "ive", "kv", "kve", "hankel1", "hankel2"):
    refused(name, [4, 4.5, 5], 1+2j)
for name in ("eval_chebyt", "eval_laguerre"):
    refused(name, 2, 1j)
    refused(name, 2.5, 1.)
refused("eval_jacobi", 2, .5, .5, 1j)
refused("eval_jacobi", 2, -1, 1, .25)
refused("assoc_legendre_p", 2, 1, 1j)
refused("legendre_p", [1, 2], [0., .5, 1.])
refused("assoc_legendre_p", [1, 2], 1, [0., .5, 1.])
refused("sph_harm_y", [1, 2], 1, [0., .5, 1.], 0.)
refused("assoc_legendre_p", 2, 1, .25, branch_cut=3)
refused("sph_harm_y", 2, 1, 1., .5, diff_n=1)
refused("spherical_jn", 3, 2j)
refused("spherical_jn", 0, 1e-10+1e-10j)
refused("spherical_yn", 0, 1e-10j, True)
refused("hankel1", 100, 1.)
refused("hankel2", 100, 1.)
refused("spherical_yn", 1, np.float32(.2))
refused("struve", 0, 100.)
refused("expn", 2**32, 1.)
refused("ellipj", 1, .5, None)
refused("eval_chebyt", [1, 10**9], 1.)
refused("jn_zeros", 1, 10**9)
# (no limit on the size of a rule but memory)
for f in (sc.roots_hermitenorm, sc.roots_hermite):
    try:
        f(10**9)
    except MemoryError:
        continue
    raise AssertionError(f.__name__)
print("ok")
`);
  assert.equal(out, "ok\n");
});
