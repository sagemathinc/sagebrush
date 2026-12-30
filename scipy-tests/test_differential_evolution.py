# scipy.optimize.differential_evolution: each strategy with both ways of updating, the options, callbacks, errors, the
# generator's state after a run, and a function that itself minimizes. Pinned in test/test_differential_evolution.expected.
import numpy as np, warnings
from scipy.optimize import differential_evolution as de, rosen, Bounds, OptimizeResult
warnings.simplefilter("ignore")
def h(v): return float(v).hex()
def show(tag, r):
    print(tag, [h(v) for v in r.x], h(r.fun), int(r.nit), int(r.nfev), bool(r.success), r.message, h(np.sum(r.population_energies)), h(np.sum(r.population)))
def quad(x): return float((x[0] - 1.5) ** 2 + (x[1] + 0.25) ** 2 + x[0] * x[1] / 8)
b2 = [(-5, 5), (-3, 4)]
for s in [a + c for a in ("best1", "best2", "rand1", "rand2", "currenttobest1", "randtobest1") for c in ("bin", "exp")]:
    for up in ("immediate", "deferred"):
        show(s + up, de(quad, b2, strategy=s, rng=7, updating=up, polish=False, maxiter=40, popsize=6))
for kw in [dict(rng=1), dict(seed=1), dict(seed=np.random.RandomState(5)), dict(rng=np.random.default_rng(11))]:
    show(str(sorted(kw)[0]), de(quad, b2, polish=False, **kw))
show("pos", de(quad, b2, (), "best1bin", 1000, 15, 0.01, (0.5, 1), 0.7, 3, None, False, False))
np.random.seed(4); show("glob", de(quad, b2, polish=False))
show("rand", de(quad, b2, init="random", rng=2, polish=False))
show("arr", de(quad, b2, init=np.arange(20.0).reshape(10, 2) / 7 - 1, rng=2, polish=False))
show("x0", de(quad, b2, x0=[1, 0], rng=2, polish=False))
show("const", de(quad, b2, mutation=0.6, recombination=0.3, rng=2, polish=False))
show("dith", de(quad, b2, mutation=(0.9, 0.4), rng=2, polish=False))
show("same", de(quad, b2, mutation=(0.5, 0.5), rng=2, polish=False))
show("int", de(quad, b2, integrality=[True, False], rng=2, polish=False))
show("intall", de(quad, [(-5, 5), (-3, 4)], integrality=True, rng=2))
# (points given for integers: rounded, and the run after them is SciPy's; an x0 beside the bounds is refused)
g8 = np.array([[0, -2.6], [0.2, 1.3], [1, 0.5], [1.2, 2.49], [2, -1.5], [2.3, 3.9], [3, 0], [4, -3]])
print("given", *(de(lambda x: 1.0, [(0, 4)], init=g8[:, :1], integrality=True, rng=0, polish=False, maxiter=0).population.tolist()))
for kw in [dict(integrality=True), dict(integrality=[False, True]), dict(integrality=True, polish=True), dict(integrality=[True, False], x0=[3.6, 2.5])]:
    show("given", de(quad, [(0, 4), (-3.4, 4.7)], init=g8, rng=2, **{"polish": False, **kw}))
show("x0int", de(quad, [(0, 4), (-3, 4)], x0=[4, -3], integrality=True, rng=2, polish=False, maxiter=1))
show("fix", de(quad, [(-5, 5), (2, 2)], rng=2, polish=False))
show("bounds", de(quad, Bounds([-5, -3], [5, 4]), rng=2, polish=False))
show("rev", de(quad, [(5, -5), (-3, 4)], rng=2, polish=False))
show("con", de(quad, b2, constraints=Bounds([-1, 0], [1, 2]), rng=2, polish=False))
show("vec", de(lambda x: (x[0] - 1.5) ** 2 + (x[1] + 0.25) ** 2, b2, vectorized=True, updating="deferred", rng=2, polish=False))
show("args", de(lambda x, a, b: float((x[0] - a) ** 2 + b), [(0, 3)], args=(1, 2), rng=2, polish=False))
show("max", de(quad, b2, maxiter=3, rng=2, polish=False)); show("zero", de(quad, b2, maxiter=0, rng=2, polish=False))
show("map", de(quad, b2, workers=map, rng=2, polish=False))
seen = []
def cb(intermediate_result): ir = intermediate_result; seen.append((h(ir.fun), int(ir.nit), int(ir.nfev), h(ir.convergence))); return len(seen) == 4
r = de(quad, b2, rng=2, polish=False, callback=cb); show("cb", r); print(seen)
seen = []
r = de(quad, b2, rng=2, polish=False, callback=lambda x, convergence: seen.append(h(convergence)) or len(seen) > 2); show("cb2", r); print(seen)
r = de(rosen, [(0, 2)] * 4, rng=3); print("polish", [round(v, 5) for v in r.x.tolist()], r.fun < 1e-10, r.success, int(r.nit), "jac" in r, h(np.sum(r.population)))
de(quad, b2, rng=2, polish=False, maxiter=2, disp=True)
# (a Generator and a RandomState draw a whole number in different ways, each over any bit generator)
R = np.random
for kind in (R.Generator, R.RandomState):
    for bits in (R.MT19937, R.PCG64, R.Philox):
        for name in ("rng", "seed"):
            g = kind(bits(5)); show(f"{kind.__name__} {bits.__name__} {name}", de(quad, b2, polish=False, maxiter=5, popsize=4, **{name: g})); print(h(g.random()))
g = np.random.default_rng(5); de(quad, b2, rng=g, polish=False, maxiter=5); print("after", h(g.random()))
g = np.random.RandomState(5); de(quad, b2, seed=g, polish=False, maxiter=5); print("after", h(g.random_sample()))
def bad(x): raise KeyError("mine")
def t(f):
    try: f(); print("no error")
    except BaseException as e: print(type(e).__name__, str(e)[:140])
t(lambda: de(bad, b2)); t(lambda: de(lambda x: x, b2)); t(lambda: de(quad, b2, strategy="no")); t(lambda: de(quad, b2, mutation=2))
t(lambda: de(quad, [(0, np.inf)])); t(lambda: de(quad, b2, x0=[9, 9])); t(lambda: de(quad, b2, init=np.zeros((3, 2)))); t(lambda: de(quad, [(0.2, 0.4)], integrality=True))
for v in (4.4, -0.3, 4.000001): t(lambda: de(quad, [(0, 4), (-3, 4)], x0=[v, 0], integrality=True, rng=0))
t(lambda: de(quad, b2, rng=1, seed=2)); t(lambda: de(quad, b2, init="no")); t(lambda: de(quad, b2, seed="a"))
n = [0]
def late(x):
    n[0] += 1
    if n[0] == 50: raise KeyError("late")
    return float(x[0])
t(lambda: de(late, b2, rng=1))
def cbad(x, convergence): raise OSError("cb")
t(lambda: de(quad, b2, rng=1, callback=cbad))
# a function that itself minimizes
def nested(x):
    r = de(lambda y: float((y[0] - x[0]) ** 2), [(-1, 1)], rng=1, polish=False, maxiter=2, popsize=5)
    return float(r.fun + x[0] ** 2)
show("nested", de(nested, [(-2, 2)], rng=1, polish=False, maxiter=3, popsize=5))
# a function that polishes, with constraints: one that finds a better point, and one from an infeasible point
def pol(f, x, bounds, constraints):
    y = np.clip(np.round(x, 1), bounds.lb, bounds.ub)
    return OptimizeResult(x=y, fun=f(y) - 1, success=True, nfev=1, jac=None)
r = de(quad, b2, constraints=Bounds([-1, 0], [1, 2]), rng=2, polish=pol); show("cpol", r); print([v.tolist() for v in r.constr], r.maxcv)
with warnings.catch_warnings(record=True) as ws:
    warnings.simplefilter("always")
    r = de(quad, b2, constraints=Bounds([8, 8], [9, 9]), rng=2, polish=pol, maxiter=2)
show("infeasible", r); print(r.maxcv, [(w.category.__name__, str(w.message)) for w in ws])
# the types of what it gives
for kw in ({}, dict(polish=False), dict(maxiter=1, polish=False), dict(constraints=Bounds([-1, 0], [1, 2]), polish=False), dict(callback=lambda x, convergence: True)):
    r = de(quad, b2, rng=1, **kw); print(sorted((k, type(v).__name__) for k, v in r.items()), repr(r.success))
