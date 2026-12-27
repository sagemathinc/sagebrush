"""The numbers quoted in SPEC.md, section 4 (needs scipy)."""
import warnings; warnings.simplefilter("ignore")
import numpy as np, pandas as pd
from fractions import Fraction as F
n = np.nan; r = np.random.default_rng(1)
I = lambda v, ix, **k: pd.Series(v, index=ix).interpolate(**k).to_numpy()
wrong = 0; worst = 0; T = 40000
for _ in range(T // 4):
    a, b = r.standard_normal(2) * 10.0 ** r.integers(-3, 4, 2); x = np.sort(r.random(6) * 10); o = I([a, n, n, n, n, b], x, method="index"); X = [F(float(q)) for q in x]
    for i in range(1, 5):
        e = (F(float(a)) * (X[5] - X[i]) + F(float(b)) * (X[i] - X[0])) / (X[5] - X[0]); c = float(e); wrong += c != o[i]; worst = max(worst, abs(F(float(o[i])) - e) / F(float(np.spacing(abs(c)))))
print("1. not correctly rounded:", wrong, "of", T, "worst, ulp:", float(worst))
print("2.", I([-1.7e308, n, 1.7e308], range(3))); print("3.", I([0, n, 10], [2**62, 2**62 + 1, 2**62 + 2], method="index"))
N = 2000; ix = np.sort(r.integers(0, 50, N)); v = np.arange(N) * 1.0; v[r.random(N) < .3] = n; k = ~np.isnan(v)
for name, q in (("sorted", ix), ("shuffled", ix[r.permutation(N)])):
    la = {q[i]: v[i] for i in range(N) if k[i]}; o = I(v, q, method="index", limit_direction="both"); print("4.", name, "last wins:", sum(o[i] == la[q[i]] for i in range(N) if not k[i]), "of", int((~k).sum()))
c = 0; ex = None
for _ in range(20000):
    a, d = r.random(2); x = a + d / 2 * (1 + r.integers(-2, 3) * 2.0**-52); b = a + d
    if not a < x < b: continue
    o = I([0, n, 1], [a, x, b], method="nearest")[1]; e = F(float(x)) - F(float(a)) > F(float(b)) - F(float(x))
    if o != e: c += 1; ex = ex or (float(a), float(x), float(b), float(o), int(e))
print("5. nearest, near-ties decided differently:", c, "of 20000, e.g.", ex)
B = 1_700_000_000_000_000_000; off = []; T = 0
for _ in range(3000):
    y = B + np.cumsum(r.integers(1, 10**14, 8)); m = r.random(8) < .5; m[[0, 7]] = False; s = pd.Series(y.astype("datetime64[ns]")); s[m] = pd.NaT; o = s.interpolate().astype("int64").to_numpy(); k = np.flatnonzero(~m)
    for i in np.flatnonzero(m):
        a, b = k[k < i][-1], k[k > i][0]; off.append(abs(int(o[i]) - (int(y[a]) + (int(y[b]) - int(y[a])) * int(i - a) // int(b - a))))
print("3. datetime64[ns] near 2023: differ from the exact floor:", sum(q > 0 for q in off), "of", len(off), "by up to", max(off), "ns")
q = np.random.default_rng(5); T = 0; c = 0; top = 0
for _ in range(20):
    n_ = 200000; y = B + np.cumsum(q.integers(1, 10**12, n_)); m = q.random(n_) < .5; m[[0, -1]] = False; s = pd.Series(y.astype("datetime64[ns]")); s[m] = pd.NaT; o = s.interpolate().astype("int64").to_numpy()
    k = np.flatnonzero(~m); i = np.flatnonzero(m); j = np.searchsorted(k, i); a, b = k[j - 1], k[j]; e = np.abs(o[i] - (y[a] + (y[b] - y[a]) * (i - a) // (b - a))); T += len(i); c += int((e > 0).sum()); top = max(top, int(e.max()))
print("   larger sample:", c, "of", T, "by up to", top, "ns")
print("   held end:", 1700627100203617088, "->", pd.Series(pd.to_datetime([1700627100203617088, None], unit="ns")).interpolate().astype("int64").tolist()[1])
print("one known:", I([n, 3, n], range(3), method="nearest"), I([n, 3, n], range(3), method="zero"))
print("8. slinear, a missing row at a known row's x beside an infinite value:", I([1, 1.5, n, -np.inf], [0.0, 1, 1, 2], method="slinear"), "index:", I([1, 1.5, n, -np.inf], [0.0, 1, 1, 2], method="index"))
print("section 7, repeated index:", I([0, n, 5, 9], [1, 2, 2, 2], method="index"), I([0, 5, n, 9], [1, 1, 1, 2], method="index"))
