"""pandas' times for examples/bench.rs: milliseconds, best of 7."""
import time, warnings, numpy as np, pandas as pd
warnings.simplefilter("ignore")
def best(f):
    b = 9e9
    for _ in range(7): t = time.perf_counter(); f(); b = min(b, time.perf_counter() - t)
    return b * 1e3
for n in (10**5, 10**6):
    r = np.random.default_rng(1); v = np.round(r.uniform(-100, 100, n), 4); m = r.random(n) < .3; v[m] = np.nan; x = np.cumsum(r.integers(1, 10**9, n))
    s = pd.Series(v); si = pd.Series(v, index=x); sf = pd.Series(v, index=x / 1e9); sh = pd.Series(v, index=r.permutation(x)); g = s.groupby(r.integers(0, 1000, n)); g.ffill()
    d = pd.Series(pd.to_datetime(x[::-1])); d[m] = pd.NaT
    print("n =", n)
    for k, f in {"ffill": s.ffill, "ffill limit 1": lambda: s.ffill(limit=1), "ffill 1000 groups": g.ffill, "nearest i64": lambda: si.interpolate(method="nearest"), "linear": s.interpolate,
                 "index i64": lambda: si.interpolate(method="index"), "index f64": lambda: sf.interpolate(method="index"), "index i64 shuffled": lambda: sh.interpolate(method="index"),
                 "linear, 1000 groups (transform)": lambda: g.transform(lambda q: q.interpolate()), "datetime": d.interpolate}.items(): print(f"{k:32}{best(f):9.2f}")
