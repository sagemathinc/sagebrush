# scipy.optimize's Powell, COBYLA and COBYQA over the kernels of engine/algo-descent-derivative-free.
# The first part prints the same under SciPy 1.18.1 with NumPy 2.5.1, where descent_derivative_free.expected was made.
# The second part, after the line "beyond SciPy", is what SciPy gets wrong or doesn't have: its values are known exactly.
import sys
import warnings

import numpy as np
from scipy.optimize import Bounds, fmin_cobyla, fmin_powell, minimize

warnings.simplefilter("error")


def q(x):
    return float((x[0] - 1) ** 2 + (x[1] + 0.5) ** 2 + x[0] * x[1])


def show(tag, r, digits=3):
    # (+ 0.0: no -0.0)
    print(tag, r.success, r.status, (np.round(r.x, digits) + 0.0).tolist(), round(float(r.fun), digits) + 0.0)


def refused(tag, f):
    try:
        f()
    except Exception as e:
        print(tag, type(e).__name__, e)
    else:
        print(tag, "no error")


# Powell takes SciPy's steps: the same numbers of values and rounds, the same directions, points and types
r = minimize(q, [0, 0], method="Powell", options=dict(return_all=True))
show("powell", r, 6)
print(r.nfev, r.nit, r.message, r.direc.round(5).tolist(), [v.round(5).tolist() for v in r.allvecs])
print({k: type(v).__name__ for k, v in sorted(r.items())})
r = minimize(q, [0, 0], method="Powell", options=dict(maxiter=1))
show("powell maxiter", r)
print(r.nfev, r.message)
r = minimize(q, [0, 0], method="Powell", options=dict(maxfev=10))
print("powell maxfev", r.success, r.status, r.message)
r = minimize(q, [0, 0], method="Powell", options=dict(direc=[[1, 1], [1, -1]]), tol=1e-8)
show("powell direc", r, 5)
seen = []
minimize(q, np.array([0, 0], np.float32), method="Powell", callback=lambda x: seen.append(x.round(4).tolist()))
print("powell callback", seen)


def halt(intermediate_result):
    raise StopIteration


r = minimize(q, (0, 0), method="Powell", callback=halt)
print("powell halted", r.success, r.status, r.nfev, r.message)
r = minimize(q, (0, 0), method="COBYLA", callback=halt)
print("cobyla halted", r.success, r.status, int(r.nfev), r.message)
print("fmin_powell", *[np.round(v, 5).tolist() for v in fmin_powell(q, [0, 0], full_output=1, disp=0)])
fmin_powell(lambda x: (x[0] - 2) ** 2, 0.0)
refused("powell tolerance", lambda: minimize(q, [0, 0], method="Powell", options=dict(xtol=-1)))
refused("powell values", lambda: minimize(lambda x: x, [0, 0], method="Powell"))
refused("powell crossed", lambda: minimize(q, [0, 0], method="Powell", bounds=[(1, 0), (0, 1)]))
refused("powell option", lambda: minimize(q, [0, 0], method="Powell", options=dict(other=1)))

# COBYLA and COBYQA: the same minimum, to the tolerance
ball = {"type": "ineq", "fun": lambda x, r: r * r - float(x @ x), "args": (1.0,)}
sphere = {"type": "eq", "fun": lambda x: float(x @ x) - 1}
half = {"type": "ineq", "fun": lambda x: 0.25 - x}
for method in ("COBYLA", "COBYQA"):
    show(method, minimize(q, [0, 0], method=method, tol=1e-7), 4)
    show(method + " box", minimize(q, [0, 0], method=method, tol=1e-7, bounds=[(-1, 0.5), (None, 3)]), 4)
    show(method + " outside", minimize(q, [5, 5], method=method, tol=1e-7, bounds=Bounds([-1, -9], [0.5, 3])), 4)
r = minimize(q, [0, 0], method="COBYLA")
print(r.message, {k: type(v).__name__ for k, v in sorted(r.items())})
r = minimize(q, [0, 0], method="COBYQA")
print(r.message, {k: type(v).__name__ for k, v in sorted(r.items())})
show("ball", minimize(q, [0, 0], method="COBYLA", constraints=ball, tol=1e-7), 4)
show("sphere", minimize(q, [1, 0], method="COBYLA", constraints=[sphere], tol=1e-7), 4)
show("two kinds", minimize(q, [1, 0], method="COBYLA", constraints=[sphere, half], tol=1e-7), 4)
r = minimize(q, [0, 0], method="COBYLA", constraints=[{"type": "ineq", "fun": lambda x: -1 - x @ x}])
print("no feasible point", r.success, r.message, round(r.maxcv, 3))
print("fmin_cobyla", (fmin_cobyla(lambda x: x[0] * x[1], np.array([0.0, 0.1]), [lambda x: 1 - x @ x, lambda x: x[1]], rhoend=1e-7, catol=1e-9).round(4) + 0.0).tolist())
r = minimize(q, [0, 0], method="COBYLA", options=dict(maxiter=10))
print("cobyla maxiter", r.success, r.status, int(r.nfev), r.message)
r = minimize(q, [0, 0], method="COBYQA", options=dict(maxfev=10))
print("cobyqa maxfev", r.success, r.status, r.nfev, r.message)
r = minimize(q, [0, 0], method="COBYQA", options=dict(f_target=-1.0))
print("cobyqa target", r.success, r.status, r.message)
# (a method of a list has no signature that Python knows)
seen = []
r = minimize(q, [0, 0], method="COBYQA", callback=seen.append)
print("cobyqa callback", len(seen) > 3, all(type(x) is np.ndarray for x in seen), np.round(seen[-1], 4).tolist())
refused("cobyqa radius", lambda: minimize(q, [0, 0], method="COBYQA", options=dict(initial_tr_radius=0)))
refused("cobyla type", lambda: minimize(q, [0, 0], method="COBYLA", constraints={"type": "zz", "fun": q}))
refused("an error in the function", lambda: minimize(lambda x: 1 // 0, [0, 0], method="COBYQA"))

if "SciPy only" in sys.argv:
    sys.exit()
print("beyond SciPy")


def fractions(k):
    v = np.sin(np.arange(1.0, 40.0) * k) * 1e4
    return v - np.trunc(v)


# In a box with success, Powell's end is a minimum.  (Under SciPy 130 of 240 such runs end above it by more than 1e-4 of the value.)
bad = 0
for i in range(24):
    v = fractions(i + 1)
    n = 2 + i % 3
    A = v[: n * n].reshape(n, n)
    H, c, lo = A @ A.T + 0.05 * np.eye(n), 3 * v[20 : 20 + n], -np.abs(v[30 : 30 + n])
    r = minimize(lambda x: float(0.5 * x @ H @ x - c @ x), lo + 0.5, method="Powell", bounds=[(l, l + 1) for l in lo])
    x = lo + 0.5
    for _ in range(300):
        for j in range(n):
            x[j] = min(lo[j] + 1, max(lo[j], x[j] - (H[j] @ x - c[j]) / H[j, j]))
    bad += not r.success or r.fun - (0.5 * x @ H @ x - c @ x) > 1e-3 * max(1, abs(r.fun))
print("powell in boxes, not at the minimum:", bad)
# (SciPy says success at 2e20)
show("powell from afar", minimize(lambda x: float((x[0] - 1) ** 2 + (x[1] - 1) ** 2), [1e10, 1e10], method="Powell", bounds=[(0, None)] * 2))
show("powell from afar, below", minimize(lambda x: float((x[0] + 1) ** 2 + (x[1] + 1) ** 2), [-1e10, -1e10], method="Powell", bounds=[(None, 0)] * 2))
# (SciPy says success at -inf)
r = minimize(lambda x: float(-x[0]), [1.0], method="Powell")
print("powell without a minimum", r.success, r.message)
r = minimize(lambda x: float(x[0] - x[1]), [1.0, 0.0], method="Powell")
print("powell beyond the numbers", r.success, r.message)
# A curved constraint is broken by the last step's square, more than catol at the default tolerance: the search goes on
bad = 0
for i in range(24):
    v = fractions(i + 1)
    c = 3 * v[: 2 + i % 4]
    r = minimize(lambda x: float(c @ x), 0.3 * v[10 : 12 + i % 4], method="COBYLA", constraints=ball)
    bad += not r.success or r.fun + np.linalg.norm(c) > 1e-3 or r.maxcv > 2e-8
print("cobyla in a ball, not at the minimum:", bad)
# The equations may come first (exact: x = (2, 2), violated on neither side)
r = minimize(lambda x: float(x @ x), [0, 0], method="COBYLA", constraints=[{"type": "eq", "fun": lambda x: x[0] - x[1]}, {"type": "ineq", "fun": lambda x: [x[0] - 2, 5 - x[1]]}])
show("equation first", r)
for method in ("Powell", "COBYLA", "COBYQA"):
    r = minimize(lambda x: float("nan"), [1, 0], method=method)
    print("nan", method, r.success, r.status, r.nfev, r.x.tolist())
    refused("complex " + method, lambda: minimize(lambda x: 1j, [1, 0], method=method))
refused("cobyqa constraints", lambda: minimize(q, [0, 0], method="COBYQA", constraints=ball))
