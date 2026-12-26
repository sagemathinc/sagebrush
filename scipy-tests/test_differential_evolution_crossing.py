# scipy.optimize.differential_evolution: 300 random combinations of init, x0, integrality, constraints, vectorized,
# workers, polish, updating, strategy and bounds: a line each, with the batches func is asked for and the generator's next
# number.  All to the bit, but for x and fun after minimize()'s polishing.  Pinned in
# test/test_differential_evolution_crossing.expected.
import numpy as np, warnings
from scipy.optimize import differential_evolution as de, Bounds, OptimizeResult
R = np.random.default_rng(20261226)
pick = lambda *a: a[int(R.integers(len(a)))]
h = lambda a: hash(tuple(np.asarray(a, dtype=float).ravel().tolist())) % 10**8
for k in range(300):
    n = int(R.integers(1, 4))
    lo = R.integers(-8, 5, n) / 4.0; hi = lo + R.integers(0 if k % 6 == 0 else 1, 24, n) / 4.0; c = R.integers(-16, 17, n) / 8.0
    whole = R.random(n) < pick(0, 0, 0.6, 1); lo[whole] = np.floor(lo[whole]); hi[whole] = np.ceil(hi[whole])
    size, seen = int(R.integers(5, 13)), []
    f = lambda x: sum((x[i] - c[i]) ** 2 for i in range(n)) + x[0] * x[-1] / 4
    def func(x):
        seen.append(x.shape)
        return f(x)
    def w(g, X):
        X = list(X); seen.append((-len(X),))
        return list(map(g, X))
    def pol(g, x, bounds, constraints):
        y = np.clip(np.round(x * 2) / 2, bounds.lb, bounds.ub)
        return OptimizeResult(x=y, fun=g(y), success=True, nfev=2)
    vec, given = bool(R.random() < 0.4), R.integers(-40, 60, (size, n)) / 8.0
    kw = dict(vectorized=vec, updating=pick("immediate", "deferred"), workers=pick(1, 1, map, w), strategy=pick("best1", "best2", "rand1", "currenttobest1", "randtobest1") + pick("bin", "exp"),
              init=pick("latinhypercube", "random", given, given), popsize=pick(1, 3, 5), maxiter=pick(0, 1, 4, 12), tol=pick(0.01, 0.3), mutation=pick(0.7, (0.3, 0.9)))
    if R.random() < 0.4: kw["x0"] = pick(lo, hi, (lo + hi) / 2, lo + (hi - lo) * R.random(n), hi + 0.25)
    if whole.any(): kw["integrality"] = whole
    mid = lo + (hi - lo) * R.integers(0, 5, n) / 4
    if R.random() < 0.4: kw["constraints"] = pick(Bounds(mid - pick(0, 0.5), mid + 1), Bounds(hi + 1, hi + 2), (Bounds(lo, mid), Bounds(mid - 1, hi)))
    kw["polish"] = pick(False, pol) if "constraints" in kw else pick(False, pol, True)
    g = pick(np.random.default_rng, np.random.RandomState)(k)
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            r = de(func, list(zip(lo, hi)), **{pick("rng", "seed"): g}, **kw)
            exact = kw["polish"] is not True or whole.all()
            x, fun = ([float(v).hex() for v in r.x], float(r.fun).hex()) if exact else ([round(v, 4) + 0.0 for v in r.x.tolist()], round(float(r.fun), 6) + 0.0)
            # (how often minimize() asks for f is its own matter)
            calls = seen if exact else [s for s in seen if s not in ((-1,), (n, 1), (n,))]
            print(k, x, fun, r.nit, r.nfev if exact else "-", r.success, r.message[:40], h(r.population), h(r.population_energies[1:]), r.get("maxcv"), h([v for s in calls for v in s]), g.random(), len(ws))
        except (ValueError, RuntimeError) as e:
            # (SciPy has drawn its population by then; here nothing is drawn before the refusal)
            print(k, type(e).__name__, str(e)[:60], len(seen), len(ws))
