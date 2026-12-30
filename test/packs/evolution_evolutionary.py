# The methods of lib/_packs/evolution_evolutionary.py.  The values are those of a second program written from
# engine/algo-evolution-evolutionary/SPEC.md alone, in 40-digit arithmetic, from the same seeds; after them a row for each
# promise that is not a value.
import numpy as np
from _packs import evolution_evolutionary as evo


def show(name, r):
    # the result, and of the table of generations every fifth row
    print(name, *("%.6g" % v for v in r.x), "| %.6g" % r.fun, r.nfev, r.nit, *r.stops)
    for row in r.history[::5]:
        print("   ", *("%.6g" % v for v in row))


quad = lambda x: sum((i + 1) * (x[i] - 0.375 * i) ** 2 for i in range(len(x))) + x[0] * x[-1]
far = lambda x: sum((i + 1) * (x[i] - 7) ** 2 for i in range(len(x)))
hole = lambda x: float("nan") if x[0] > 0.5 else sum((i + 2) * x[i] ** 2 for i in range(len(x)))
trip = lambda p: float(sum((i + 1) * abs(3 * int(p[i]) - 2 * int(p[i + 1])) for i in range(len(p) - 1)))
box = [(-2, 3), (-1.5, 2), (0, 4)]
o = dict(maxiter=12, history=100)

show("cma", evo.cma(quad, [1, 1, 1], 0.5, rng=1, **o))
show("cma, penalty", evo.cma(far, [1, 1, 1], 1.5, box, rng=2, population=9, **o))
show("cma, reflection", evo.cma(far, [1, 1, 1], 1.5, box, rng=3, reflect=True, active=False, **o))
show("cma, diagonal", evo.cma(hole, [0, 1, 1], 0.5, box, rng=4, diagonal=True, scales=[1, 0.5, 2], **o))
for strategy in "ipop", "bipop":
    r = evo.cma(quad, [1, 1, 1], 1, box, rng=5, restarts=3, strategy=strategy, tol_fun=0.5, maxiter=80, history=100)
    show("cma, " + strategy, r)
    print("   ", *((q["population"], "%.6g" % q["sigma0"], q["small"], q["nfev"], q["nit"], "%.6g" % q["fun"]) for q in r.runs))
for neighbors in "all", "ring", "adaptive":
    show("swarm, " + neighbors, evo.particle_swarm(quad, box, rng=6, swarm=12, neighbors=neighbors, x0=[1, 1, 1], **o))
for k, (crossover, mutation, tournament) in enumerate([("sbx", "polynomial", 2), ("blend", "power", 3), ("scattered", "polynomial", None)]):
    show("genetic, " + crossover, evo.genetic(quad, box, rng=7 + k, crossover=crossover, mutation=mutation, tournament=tournament, population=21, **o))
# (no two integer points have the same value: a tie would be decided by the function's own rounding)
show("genetic, integers", evo.genetic(lambda x: quad(x) + 0.1 * x[0] + 0.01 * x[2], box, rng=11, integrality=[True, False, True], population=20, **o))
r = evo.genetic(hole, box, rng=12, constraint=lambda x: 1 - x[1], population=20, **o)
show("genetic, constraint", r)
print("    maxcv %.6g" % r.maxcv)
show("order", evo.genetic_order(trip, 7, rng=13, population=20, **o))
show("order, swap", evo.genetic_order(trip, 7, rng=14, population=20, x0=[6, 5, 4, 3, 2, 1, 0], mutation="swap", tournament=None, **o))
show("annealing", evo.annealing(quad, [1, 1, 1], box, rng=15, maxiter=30, history=100))
show("annealing, boltzmann", evo.annealing(quad, [1, 1, 1], rng=16, schedule="boltzmann", chains=3, temperature=2, **o))

# ---- promises
import _skltree


def row(name, holds):
    print(name, bool(holds))


def raises(cls, f):
    try:
        f()
    except cls as e:
        return type(e) is cls or cls is MemoryError
    return False


bowl = lambda x: float(((x - 0.3) ** 2).sum())
same = lambda a, b: a.x.tolist() == b.x.tolist() and a.fun == b.fun and a.nfev == b.nfev and a.stops == b.stops
sides = [(-1, 1)] * 2
r = evo.genetic(bowl, sides, rng=1)
row("the types are Python's and NumPy's:", (type(r.fun), type(r.nfev), type(r.nit), type(r.success), r.x.dtype) == (float, int, int, bool, float))
row("a rule of the method is a success:", r.success and r.stops == ["Stall"] and "history" not in r)
r = evo.particle_swarm(bowl, sides, rng=1, maxiter=3)
row("a limit is none:", not r.success and r.message == "The maximum number of iterations is reached.")
r = evo.annealing(lambda x: np.nan, [0, 0], sides, rng=1, maxiter=3)
row("nor is a function without a finite value:", not r.success and r.fun == np.inf)
r = evo.genetic(bowl, sides, rng=1, constraint=lambda x: 1.0, maxiter=3)
row("nor a constraint that nothing satisfies:", not r.success and r.fun == np.inf and r.maxcv == 1 and r.nfev == 0)
row("vectorized gives the same run:", same(evo.cma(bowl, [1, 1], 1, rng=1), evo.cma(lambda X: ((X - 0.3) ** 2).sum(axis=0), [1, 1], 1, rng=1, vectorized=True)))
x0 = np.array([[1, 9], [1, 9]], dtype=np.float32)[:, 0]
x0.flags.writeable = False
row("x0 may be float32, read-only and strided:", same(evo.cma(bowl, [1, 1], 1, rng=1), evo.cma(bowl, x0, 1, rng=1)))
row("the polish improves:", evo.annealing(bowl, [1, 1], sides, rng=1, maxiter=50, polish=True).fun < 1e-15)
row("the target ends it:", evo.cma(bowl, [1, 1], 1, rng=1, target=1e-3).stops == ["Target"])
row("an exception comes back as it is:", raises(ZeroDivisionError, lambda: evo.cma(lambda x: 1 / 0, [1], 1)))
row("a function without return is refused:", raises(TypeError, lambda: evo.cma(lambda x: None, [1], 1)))
row("a complex value too:", raises(TypeError, lambda: evo.cma(lambda x: 1j, [1], 1)))
row("NaN in the bounds:", raises(ValueError, lambda: evo.genetic(bowl, [(0, np.nan)])))
row("infinite bounds where they must be finite:", raises(ValueError, lambda: evo.particle_swarm(bowl, [(0, np.inf)])))
row("no variables:", raises(ValueError, lambda: evo.genetic(bowl, [])))
row("a population that isn't an integer:", raises(TypeError, lambda: evo.particle_swarm(bowl, sides, swarm=3.5)))
row("a run in a run:", evo.annealing(lambda x: evo.particle_swarm(lambda y: float((y[0] - x[0]) ** 2), [(-1, 1)], rng=1, swarm=5, maxiter=3).fun, [5.0], rng=1, maxiter=5).nfev == 26)
flat = lambda X: np.ones(X.shape[1])
row("a swarm of 70000:", evo.particle_swarm(flat, sides, rng=1, swarm=70000, maxiter=1, vectorized=True).nfev == 70000)
row("120000 variables:", evo.cma(flat, np.zeros(120000), 1, rng=1, population=4, maxiter=1, vectorized=True).nfev == 5)
row("a table without a limit:", len(evo.annealing(flat, [0.0], rng=1, history=10 ** 9, stall=np.inf, maxiter=2000, vectorized=True).history) == 2000)

row("annealing finds the bottom of a round bowl, with every default:", all(evo.annealing(lambda X: (X ** 2).sum(axis=0), [1, 1], rng=k, vectorized=True).fun < 1e-5 for k in range(60)))


def ends(calls):
    """a function whose value is 1, and 0 from that call on"""
    seen = []
    return lambda X: np.full(X.shape[1], float(seen.append(1) or len(seen) < calls))


# (stall=inf keeps nothing, however long the run)
r = evo.annealing(ends(140000), [0.0], rng=1, reanneal=0, stall=np.inf, maxfun=np.inf, target=0, vectorized=True)
row("annealing without a limit on stall:", r.stops == ["Target"] and r.nit == 139998)
r = evo.particle_swarm(ends(140000), [(0, 1)], rng=1, swarm=2, stall=np.inf, maxiter=np.inf, maxfun=np.inf, target=0, vectorized=True)
row("a swarm without one:", r.stops == ["Target"] and r.nit == 140000)


# a call that the memory's bound lets start is never refused halfway: at the least bound that does, restarts and all
class Started(Exception):
    pass


calls, probe = [0], [False]


def rising(X):
    calls[0] += 1
    if probe[0]:
        raise Started
    return np.random.default_rng(calls[0]).normal(size=X.shape[1])


def restarted(n, population, restarts):
    calls[0] = 0
    return evo.cma(rising, np.zeros(n), 0.5, rng=1, population=population, diagonal=True, restarts=restarts, tol_x=1e9,
                   maxfun=population * (2 ** (restarts + 1) + 2), vectorized=True)


unasked = whole = True
for case in (30, 705, 3), (34, 1154, 4), (37, 1454, 4):
    low, high = 1 << 20, 1 << 28
    probe[0] = True
    while high - low > 1 << 15:
        middle = (low + high) // 2
        _skltree._test_bound(middle)
        try:
            restarted(*case)
        except Started:
            high = middle
        except MemoryError:
            unasked = unasked and calls[0] == 0
            low = middle
    probe[0] = False
    _skltree._test_bound(high)
    whole = whole and not raises(MemoryError, lambda: restarted(*case)) and calls[0] == case[2] + 2
    _skltree._test_bound(None)
row("a refusal comes before the function is called:", unasked)
row("and never after:", whole)
