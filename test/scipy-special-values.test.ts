import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scipy.special and Student's t's entropy against 60-digit values (mpmath 1.3.0, of the binary64 arguments), where
// SciPy 1.18.1 loses digits or is wrong, so that scipy-tests/test_special_values.py can't hold the two to each other.
// Each value is within the stated number of units in the last place.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import math
from math import inf, nan
from scipy import special as sc, stats
def close(name, got, right, ulps):
    got = float(got)
    if not (got == right or math.isfinite(got) and math.isfinite(right) and abs(got - right) <= ulps * math.ulp(right)):
        print(name, got, right)
${code}
print("done")`], { encoding: "utf8" });

test("scipy.special.poch: orders that are not integers keep their digits (SciPy: up to 1e-10 off, or inf or nan)", () => {
  assert.equal(py(`
for a, m, v in (
    (1e4, 0.5, 99.99875000781299), (150.0, -2.5, 3.7370082059585368e-06), (170.0, 0.5, 13.028821285648132),
    (5000.0, 1.25, 42046.13461817012), (1e15, 0.5, 31622776.601683788), (1e300, -0.9, 9.999999999999847e-271),
    (1e5, 40.5, 3.18766996115675e+202), (-200.5, 300.25, -inf), (100.0, -300.5, 0.0),
    # (SciPy: inf, -inf; and nan where a + m only rounds to a pole)
    (1e-300, 200.5, 5.5731689448013794e+73), (-1e-300, 270.25, -9.998581718778807e+238),
    (-52260240925733.6, -8.39507275642334, 6.142809533271161e-114),
    # (next to poles: at -3, at -341 and at -332, where the quotient of Gammas is below the normal doubles)
    (-210.4, -130.59999999999994, 2.7543978110146516e-306), (-200.08837612240643, -131.91162387759363, 6.231118995550684e-308),
    (0.1, -3.1, 210395565735126.28),
    # (subnormal a and a + m: a / (a + m))
    (-5e-321, 4.7e-321, 1012 / 61),
    # (1/Gamma(a) is 0: SciPy's nan)
    (-3.0, 1e-20, 0.0), (-1e300, 0.5, 0.0)):
    close("poch(%r, %r)" % (a, m), sc.poch(a, m), v, 120 if v < 1e-305 else 16)
# (infinite orders: 0 where 1/Gamma(a) is 0, SciPy's nan from |a| = 1e13; else Gamma(a)'s sign, which SciPy loses from
# 1e10, and its nan for subnormal a)
print([float(sc.poch(a, m)) for a in (-3.0, -1e13, -17592186044416.0, -1e300) for m in (inf, -inf)])
print([float(sc.poch(a, inf)) for a in (-0.5, -1.5, -10000000000.5, -10000000001.5, 1e-310, -1e-310, 0.5, 1e300)])
# (still a pole where a + m is exactly one)
print(sc.poch(1.5, -1.5), sc.poch(2.5, -4.5), sc.poch(-0.5, 0.5))
# (the recurrence (a)_(m+1) = (a + m) (a)_m, across the methods' borders)
for i in range(400):
    a, m = 0.3 + 1.71875 * i, 0.375 + (i % 37) * 9.25 - 170
    if a + m == math.floor(a + m) or (m > 0 and a > 300):
        continue
    p, q = float(sc.poch(a, m)), float(sc.poch(a, m + 1))
    if 1e-290 < min(abs(p), abs(q)) and max(abs(p), abs(q)) < 1e290:
        s = math.fsum((a, m))
        if abs(q - s * p) > 5e-14 * abs(q):
            print("recurrence", a, m, q, s * p)
`), "[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]\n[-inf, inf, -inf, inf, inf, -inf, inf, inf]\ninf inf inf\ndone\n");
});

test("scipy.special.zetac keeps its relative accuracy where zeta(x) rounds to 1 (SciPy: 0 from x = 127 up)", () => {
  assert.equal(py(`
for x, v in ((30.0, 9.313274324196682e-10), (60.0, 8.673617380119933e-19), (130.0, 7.346839692639297e-40),
             (992.0004829837627, 2.3883551587598804e-299), (1.000000001, 999999916.8368515), (0.5, -2.4603545088095866),
             (-3.5, -0.9955589886645205), (1e300, 0.0)):
    close("zetac(%r)" % x, sc.zetac(x), v, 8)
# (near a zero at negative x: a few units in the last place of zeta itself, which is near 1)
for x, v in ((-18.06775073175031, 3.485491664217209e-14), (-18.06775, -1.1552786626610951e-05)):
    if abs(sc.zetac(x) - v) > 4 * math.ulp(1.0):
        print("zetac(%r)" % x, sc.zetac(x), v)
`), "done\n");
});

test("scipy.stats.t.entropy on both sides of its series' border, to the normal's at df = inf", () => {
  assert.equal(py(`
for df, v in ((1e-3, 1004.454699616561), (0.5, 3.6667274161038543), (1.0, 2.5310242469692907), (2.5, 1.8477600705759216),
              (19.999, 1.469544574676921), (20.0, 1.4695420153045369), (33.0, 1.4494663966003087), (100.0, 1.4289633653182439),
              (1e5, 1.4189485332296725), (1e10, 1.4189385333046727), (1.1e-308, 1 / 1.1e-308), (inf, 1.4189385332046727)):
    close("t.entropy(%r)" % df, stats.t.entropy(df), v, 12)
# (every distribution refuses what is not real, truncnorm's bounds too, whose imaginary parts SciPy drops)
for f in (lambda: stats.chi2.entropy(3 + 1j), lambda: stats.gamma.entropy("2"), lambda: stats.expon.entropy(scale=2 + 1j),
          lambda: stats.binom.entropy(5, 0.3 + 0j), lambda: stats.truncnorm.entropy(-1, 2 + 1j)):
    try:
        print("not refused:", f())
    except TypeError:
        pass
`), "done\n");
});

test("scipy.special.jv: large orders at small x, and half-integer orders (SciPy: 0.0, and 4e-15 off)", () => {
  assert.equal(py(`
for v, x, r in ((80.5, 0.01, 9.094633182301688e-306), (80.0, 0.01, 1.155772855333673e-303), (0.5, 22.0, -0.0015056923282148614)):
    close("jv(%r, %r)" % (v, x), sc.jv(v, x), r, 8)
`), "done\n");
});
