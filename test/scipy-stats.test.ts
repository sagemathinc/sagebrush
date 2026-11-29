import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// scipy.stats' distributions where SciPy 1.18's value is wrong, so that
// scipy-tests/test_stats.py (against SciPy) skips them: Sagebrush's against
// mpmath's at 50 digits (test/scipy-stats-mpmath.json, from the comparison's
// differences, each case's truth computed by mpmath: the incomplete beta
// function by 2F1, the quantiles by bisection).  A case with no finite truth
// is a quantile whose root is at least 1e119: its value here was checked by
// mpmath's tail at it (the tail equals the target to 12 digits), or is inf
// where the root is beyond the doubles (about 1e600).
const cases: [string, string | null, number | null][] = JSON.parse(readFileSync(__dirname + "/../../test/scipy-stats-mpmath.json", "utf8"));
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8", maxBuffer: 1 << 24 });

// (the bounds: a log value to 4e-15 absolute of max(1, |log|), where the value itself is near 1 and its log near 0;
// a quantile to 4e-15 relative of max(1, |log q|), the inverse's convergence, a few ulps of the tail's log
// (lib/_special_ibeta.py's _tail_root); any other value to 4e-15 relative)
const qOf = (lab: string) => Number(/\(([^,]+),/.exec(lab)![1]);
const bound = (lab: string, t: number) =>
  /\.log\w+\(/.test(lab) ? 4e-15 * Math.max(1, Math.abs(t))
    : /\.(ppf|isf)\(/.test(lab) ? 4e-15 * Math.max(1, Math.abs(Math.log(qOf(lab)))) * Math.abs(t)
      : 4e-15 * Math.abs(t);

test("scipy.stats where SciPy's value is wrong: Sagebrush's within its bound of mpmath's (or the checked root)", () => {
  const got: (number | string)[] = JSON.parse(py(`
import json, math, sys
import scipy.stats as st
cases = ${JSON.stringify(cases.map((c) => c[0]))}
out = []
for lab in cases:
    name, rest = lab.split("(", 1)
    d, m = name.split(".")
    args = eval("(" + rest)
    if not isinstance(args, tuple):
        args = (args,)
    flat = []
    for a in args:
        flat.extend(a if isinstance(a, tuple) else (a,))
    v = float(getattr(getattr(st, d), m)(*flat))
    out.append(v if math.isfinite(v) else repr(v))
print(json.dumps(out))
`));
  const bad: string[] = [];
  cases.forEach(([lab, truth, root], i) => {
    const v = got[i];
    if (truth !== null) {
      const t = Number(truth);
      const err = Math.abs((v as number) - t);
      if (!(err <= bound(lab, t))) bad.push(`${lab}: ${v} vs mpmath ${truth} (${err} > ${bound(lab, t)})`);
    } else if (root !== null) {
      if (!(Math.abs((v as number) - root) <= 1e-12 * Math.abs(root))) bad.push(`${lab}: ${v} vs the checked root ${root}`);
    } else if (!(v === "inf" || v === "-inf")) bad.push(`${lab}: ${v}, not an infinite root`);
  });
  assert.deepEqual(bad, []);
  assert.equal(cases.length, 48);
});

test("scipy.stats.binom.ppf at an exact cdf value is the least k with cdf(k) >= q, by exact arithmetic (isf too, SciPy's ppf(1 - q)), and a computed cdf's own quantile is its k (SciPy 1.18 is wrong in 38 + 33 of these)", () => {
  // (p = 1/2: each cdf(k) for n <= 40 is a sum of binomial coefficients over 2^n, exact as a double, and so is
  // 1 - cdf(k), the sf; its quantile is k; with the medians of odd n to 201, where cdf((n - 1) / 2) = 1/2
  // exactly.  The round trip: ppf(cdf(k)) with the computed cdf, which may be a few ulps off the exact one, over
  // n to 2000.  And literal q beside exact cdf values, where only a q equal to a computed cdf value may give
  // the computed answer (P(X <= 2) for n = 4, p = 7/8 is 323/4096, and the next double up gives 3).  isf(sf(k))
  // is not yet a round trip: 1 - sf(k) is not the computed cdf(k) to the last bit, #2533)
  const got = py(`
import math
import scipy.stats as st
B = st.binom
ties = [(sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n, n, k) for n in range(2, 41) for k in range(n)]
med = [(0.5, n, (n - 1) // 2) for n in range(3, 202, 2)]
bad = [("ppf", q, n, k) for q, n, k in ties + med if float(B.ppf(q, n, 0.5)) != k]
bad += [("isf", q, n, k) for q, n, k in ties if float(B.isf(1 - q, n, 0.5)) != k]
rt = 0
for n in (5, 50, 200, 1000, 2000):
    for p in (0.5, 0.3, 0.01, 0.5 + 2 ** -40, 1 / 3):
        mu, sd = n * p, math.sqrt(n * p * (1 - p))
        for k in sorted({min(n - 1, max(0, int(mu + z * sd))) for z in (-3, -1, 0, 1, 3)}):
            c = float(B.cdf(k, n, p))
            if 0 < c < 1:
                rt += 1
                if float(B.ppf(c, n, p)) != k:
                    bad.append(("round trip", n, p, k))
# (literal probabilities beside an exact cdf value: the double nearest it and its two neighbours, the least k
# with the exact cdf(k) >= q, for dyadic and other p; a q that is a computed cdf value itself is the round trip,
# the one place the computed cdf decides)
from fractions import Fraction
adj = 0
own = lambda q, n, p: any(q == float(B.cdf(j, n, p)) for j in range(n + 1))
for p in (0.5, 0.875, 0.25, 0.3, 0.123):
    P = Fraction(p)
    for n in (2, 4, 7, 16, 40):
        C, acc = [], Fraction(0)
        for j in range(n + 1):
            acc += math.comb(n, j) * P ** j * (1 - P) ** (n - j)
            C.append(acc)
        for k in range(n):
            d = float(C[k])
            for q in (math.nextafter(d, 0), d, math.nextafter(d, 1)):
                if 0 < q < 1:
                    adj += 1
                    want = next(j for j in range(n + 1) if C[j] >= Fraction(q))
                    if float(B.ppf(q, n, p)) != want and not own(q, n, p):
                        bad.append(("adjacent", q, n, p, want))
bad += [] if float(B.ppf(0.07885742187500001, 4, 0.875)) == 3 else [("323/4096 + ulp", 4, 0.875)]
print(len(ties) + len(med), rt, adj, bad)
`);
  assert.match(got, /^919 \d+ \d+ \[\]\n$/);
  assert.ok(Number(got.split(" ")[1]) >= 90, got);
});

test("scipy.stats: what Sagebrush doesn't compute raises NotImplementedError, never a guess", () => {
  const out = py(`
import scipy.stats as st
for f in (lambda: st.levy_stable.pdf(1.0, 1.5, 0), lambda: st.levy_stable.cdf(1.0, 1.5, 0), lambda: st.genextreme.fit([1.0, 2.0]),
          lambda: st.genpareto.fit([1.0, 2.0]), lambda: st.norm.fit([1.0, 2.0])):
    try:
        f()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
`);
  assert.equal(out, ["levy_stable.pdf", "levy_stable.cdf", "genextreme.fit", "genpareto.fit", "norm.fit"].map((n) => "NotImplementedError scipy.stats." + n + "\n").join(""));
});

test("scipy.stats: the samplers whose numpy.random method Sagebrush lacks raise NotImplementedError, after rvs's own checks (daybreak3's B1)", () => {
  const out = py(`
import scipy.stats as st
for name, args in (("t", (3,)), ("f", (2, 5)), ("chi2", (4,)), ("cauchy", ())):
    try:
        # (the default random_state: NumPy's global stream, daybreak3's R1)
        getattr(st, name).rvs(*args, size=2)
        print(name, "no error")
    except NotImplementedError as e:
        print(name, "NotImplementedError", str(e).split(":")[0])
try:
    st.t.rvs(-1, size=2, random_state=0)
except ValueError as e:
    print("t invalid df: ValueError", str(e).split(".")[0])
`);
  assert.equal(out, [
    "t NotImplementedError scipy.stats.t.rvs is not in Sagebrush yet",
    "f NotImplementedError scipy.stats.f.rvs is not in Sagebrush yet",
    "chi2 NotImplementedError scipy.stats.chi2.rvs is not in Sagebrush yet",
    "cauchy NotImplementedError scipy.stats.cauchy.rvs is not in Sagebrush yet",
    "t invalid df: ValueError Domain error in arguments",
    "",
  ].join("\n"));
});

