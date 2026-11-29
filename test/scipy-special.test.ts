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
    lambda: sc.jv(0, 1 + 1j),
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
  // (daybreak3's R5 ruling: 10**6 terms over the whole broadcast, admitted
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
    "NotImplementedError scipy.special.zeta(2.0, -1000000.5): a q at or below -1000000 (its head sum's work) 0 True",
    "NotImplementedError scipy.special.eval_legendre: the call's variable work, 1000001 terms over its 4 values, is above 1000000 0 True",
    "NotImplementedError scipy.special.zeta: the call's variable work, 1000001 terms over its 3 values, is above 1000000 0 True",
    "",
  ].join("\n"));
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

test("scipy.special.poch: a product that passes the largest double on its way to a finite value stays finite (SciPy 1.18 overflows to -inf); lpmv's square root correctly rounded", () => {
  // (the exact products of the 172 factors, in CPython's fractions, rounded: within 1e-13 relative, the
  // recurrence's own rounding; and lpmv(-1, 0, x) = sqrt((1 - x)/(1 + x)) correctly rounded where a 70-bit root
  // rounded once was 1 ulp off)
  const out = py(`
import json
from scipy.special import poch, lpmv
print(json.dumps([float(poch(a, 172.0)) for a in (-0.01, -0.001, -0.1, -0.2, -0.3)]))
print(lpmv(-1, 0, float.fromhex("0x1.364c207753cd6p-1")).hex())
`).trim().split("\n");
  const want = [-1.1719062600725885e307, -1.2339364769760322e306, -6.942844856222163e307, -7.620213508086309e307, -6.129721645455282e307];
  const got: number[] = JSON.parse(out[0]);
  got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) <= 1e-13 * Math.abs(want[i]), `${g} vs ${want[i]}`));
  assert.equal(out[1], "0x1.fb27da0bc0c5fp-2");
});
