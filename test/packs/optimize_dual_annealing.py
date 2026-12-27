# scipy.optimize.dual_annealing and basinhopping against SciPy 1.18.1, whose output is optimize_dual_annealing.expected
# (but for the last part, where the two differ on purpose).  The function is made of + - * alone and the local search
# ends on a grid, so that rounding in the random steps doesn't reach what is printed.
import numpy as np
from scipy.optimize import Bounds, OptimizeResult, basinhopping, dual_annealing


def wells(x):
    return sum((v * v - 1.0) ** 2 * (1.0 + 0.25 * v) + 0.125 * v for v in x.tolist())


def grid(f, x, args=(), **k):
    x = np.clip(np.round(np.asarray(x) * 4) / 4, -2, 3)
    e, n, go = f(x), 1, True
    while go and n < 60:
        go = False
        for i in range(x.size):
            for d in (.25, -.25):
                y = x.copy()
                y[i] += d
                g = f(y)
                n += 1
                if g < e:
                    x, e, go = y, g, True
    return OptimizeResult(x=x, fun=e, success=bool(n % 5), nfev=n, njev=1)


def outcome(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__, str(e)


local = {"method": grid}
print("dual_annealing")
for s in range(1, 19):
    r = np.random.default_rng(s)
    n, o, told = int(r.integers(1, 5)), {}, []
    if r.random() < .4: o["visit"] = float(r.uniform(1.45, 2.9))
    if r.random() < .4: o["accept"] = float(-10 ** r.uniform(-1, 3))
    if r.random() < .3: o["initial_temp"] = float(10 ** r.uniform(-1, 4.6))
    if r.random() < .3: o["maxfun"] = int(r.integers(5, 300))
    if r.random() < .4: o["x0"] = r.uniform(-2, 3, n)
    gen, stop = np.random.default_rng(s) if s % 2 else np.random.RandomState(s), int(r.integers(1, 8))
    q = dual_annealing(wells, [(-2, 3)] * n, maxiter=int(r.integers(1, 40)), minimizer_kwargs=local, seed=gen,
                       callback=lambda x, f, c: told.append((round(f, 4), c)) or len(told) > stop, **o)
    print(s, (q.x.round(4) + 0.0).tolist(), round(q.fun, 4), q.nit, q.nfev, q.njev, q.success, q.message, told[-3:],
          float(gen.uniform()))
# nothing to improve: after 1000 iterations a search from the chain's point, and then one each n
for limit in (1e7, 2007, 6):
    q = dual_annealing(lambda x: 0.0, [(-2, 3)], maxiter=1020, minimizer_kwargs=local, rng=25, maxfun=limit)
    print(q.fun, q.nit, q.nfev, q.njev, q.message)
q = dual_annealing(lambda x: float(x @ x), [(-1, 1)] * 2, maxiter=30, rng=1)  # (L-BFGS-B)
print((q.x.round(5) + 0.0).tolist(), q.nit, q.nfev, q.njev, q.nhev, q.status)
for box in ([(-2, 3)] * 2, ((-2, 3), (-2, 3)), np.array([[-2, 3]] * 2, np.float32), np.arange(4)[:, None] % 2 * [0, 1] + [[-2, 3]],
            Bounds([-2, -2], [3, 3]), [], [(3, -2)], [(0, np.inf)], [(0, np.nan)]):
    print(outcome(lambda: dual_annealing(wells, box, maxiter=2, minimizer_kwargs=local, rng=1).nfev))
B = [(-2, 3)] * 2
for o in (dict(x0=[1]), dict(x0=[1, 1]), dict(x0=np.arange(4, dtype=np.float32)[::3] / 3), dict(restart_temp_ratio=0),
          dict(restart_temp_ratio=1.0), dict(restart_temp_ratio=.5), dict(maxiter=2.5), dict(maxfun=20.5), dict(maxfun=np.inf),
          dict(no_local_search=True), dict(callback=lambda x, f, c: True), dict(callback=lambda x, f, c: c == 1), dict(seed=1)):
    print(sorted(o), outcome(lambda: (lambda q: (q.nit, q.nfev, q.message))(
        dual_annealing(wells, B, **{"maxiter": 4, "minimizer_kwargs": local, "rng": 1, **o}))))
for f in (lambda x: None, lambda x: float("nan"), lambda x: float("inf"), lambda x: 1 // 0):
    print(outcome(lambda: dual_annealing(f, B, rng=1)))
for f in (lambda x: 3, lambda x: np.float32(3), lambda x: np.array([3.0])):
    print(type(dual_annealing(f, B, rng=1, maxiter=2).fun).__name__)
print(dual_annealing(lambda x, a, b: a * wells(x) + b, B, args=(2, 1), rng=1, maxiter=4, minimizer_kwargs=local).fun)

print("basinhopping")
for s in range(30):
    r = np.random.default_rng(s)
    n, o, told = int(r.integers(1, 4)), {}, []
    if r.random() < .5: o["interval"] = int(r.integers(1, 6))
    if r.random() < .3: o["niter_success"] = int(r.integers(0, 6))
    if r.random() < .3: o["target_accept_rate"], o["stepwise_factor"] = float(r.uniform(.1, .9)), float(r.uniform(.2, .95))
    if s % 5 == 1: o["accept_test"] = lambda **k: bool(k["f_new"] < k["f_old"] + 1)
    if s % 5 == 2: o["accept_test"] = lambda *, res_new, res_old: "force accept" if res_new.fun > res_old.fun + .1 else res_new.nfev % 3 > 0
    if s % 7 == 3:
        class Step:
            stepsize = .7
            def __call__(self, x):
                told.append(round(self.stepsize, 6))
                x[0] += self.stepsize
                x[-1] *= -.5
                return x
        o["take_step"] = Step()
    if s % 7 == 4:
        class Step:
            def __call__(self, x):
                return x + 1 / (1 + len(told))
            def report(self, accept, f_new, x_new, f_old, x_old):
                told.append((accept, f_new, f_old, x_new.tolist(), x_old.tolist()))
        o["take_step"] = Step()
    if s % 7 == 5: o["stepsize"] = np.linspace(.5, 2, n)
    gen, stop = np.random.default_rng(s) if s % 2 else np.random.RandomState(s), int(r.integers(5, 60))
    q = basinhopping(wells, r.uniform(-2, 2, n), int(r.integers(1, 40)), float(r.choice([0, .1, 1, np.inf])), seed=gen,
                     **{"stepsize": 1.3, **o}, minimizer_kwargs=local, disp=s == 8,
                     callback=lambda x, f, a: told.append((x.tolist(), f, a)) or len(told) > stop)
    print(s, q.x.tolist(), q.fun, q.nit, q.nfev, q.njev, q.success, q.minimization_failures, q.message,
          q.lowest_optimization_result.nfev, len(told), told[-1], float(gen.uniform()))
for o in (dict(target_accept_rate=0), dict(stepwise_factor=1.0), dict(take_step=5), dict(accept_test=5), dict(niter=2.5),
          dict(accept_test=lambda **k: None), dict(callback=lambda x, f, a: True), dict(callback=lambda x, f, a: 1 // 0), dict(seed=1)):
    print(sorted(o), outcome(lambda: basinhopping(wells, [1.0], **{"niter": 4, "minimizer_kwargs": local, "rng": 1, **o}).message))
# the precision of the start
types = []
basinhopping(lambda x: float(x[0] ** 2), np.array([2.0], np.float32), rng=4, niter=3, minimizer_kwargs={"method": "Nelder-Mead"},
             callback=lambda x, f, a: types.append(str(x.dtype)))
print(types)

print("not as SciPy")
# (steps where SciPy's are NaN; a first value that is NaN; a restart that is the best point; a limit met by a start)
print(dual_annealing(wells, [(-2, 3)], visit=1.3, rng=1, maxiter=20, minimizer_kwargs=local).fun)
print(dual_annealing(lambda x: wells(x) if x[0] > .5 else float("nan"), B, rng=1, maxiter=20, no_local_search=True).fun < 1)
runs = [[], None]
runs[1] = dual_annealing(lambda x: runs[0].append(wells(x)) or runs[0][-1], B, restart_temp_ratio=.9, rng=5, maxiter=20, no_local_search=True)
print(runs[1].fun == min(runs[0]), dual_annealing(wells, B, maxfun=1, rng=1).nfev, dual_annealing(wells, B, maxiter=0, rng=1).nit)
for o in (dict(visit=1), dict(visit=3), dict(accept=1), dict(initial_temp=0), dict(x0=[4, 0]), dict(maxiter=-1), dict(bounds=[(-1.5e308, 1.5e308)]), dict(bounds=[(None, 1)])):
    print(sorted(o), outcome(lambda: dual_annealing(wells, **{"bounds": B, **o})))
for o in (dict(T=-1), dict(stepsize=np.inf), dict(x0=[np.nan]), dict(x0=[]), dict(interval=0)):
    print(sorted(o), outcome(lambda: basinhopping(wells, **{"x0": [1.0], "minimizer_kwargs": local, **o})))
q = basinhopping(wells, [1.0], niter=0, minimizer_kwargs=local)
print(q.nit, basinhopping(lambda x: float("nan"), [1.0], niter=3, minimizer_kwargs={"method": lambda f, x, args, **k: OptimizeResult(x=x, fun=f(x), success=True, nfev=1)}).success)
