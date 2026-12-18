# Issue #12139's generic repro (the per-step call pattern of the pure-Python delay-equation solver ddeint):
# an np.hstack/np.vstack append onto a growing history, interp1d rebuilt on it, one ode('dopri5') step.
# Prints per-step microseconds: the first call in the process, and the best of 7 repetitions of N steps.
#     python3 bench/delay/steps.py            # CPython + NumPy/SciPy
#     node dist/src/cli.js bench/delay/steps.py
import time
import numpy as np
import scipy.integrate, scipy.interpolate

N = 1500
REPS = 7


def appends():
    xs = np.array([-1.0, 0.0]); ys = np.array([[0.0], [0.0]])
    for i in range(N):
        xs = np.hstack([xs, [i * 0.01 + 0.01]]); ys = np.vstack([ys, [[0.1 * i]]])
    return xs, ys


xs = np.array([-1.0, 0.0]); ys = np.array([[0.0], [0.0]])
t0 = time.perf_counter()
xs = np.hstack([xs, [0.01]]); ys = np.vstack([ys, [[0.0]]])
first_append = time.perf_counter() - t0
best = 1e9
for _ in range(REPS):
    t0 = time.perf_counter(); xs, ys = appends(); best = min(best, time.perf_counter() - t0)
rows = [("np.hstack + np.vstack append", first_append, best / N)]

t0 = time.perf_counter()
f = scipy.interpolate.interp1d(xs[:3], ys[:3], kind='linear', bounds_error=False, axis=0, fill_value='extrapolate')
first_interp = time.perf_counter() - t0
best = 1e9
for _ in range(REPS):
    t0 = time.perf_counter()
    for i in range(N):
        f = scipy.interpolate.interp1d(xs[:i + 3], ys[:i + 3], kind='linear', bounds_error=False, axis=0, fill_value='extrapolate')
    best = min(best, time.perf_counter() - t0)
rows.append(("interp1d(...) construction", first_interp, best / N))

t0 = time.perf_counter(); v = f(-0.2); first_call = time.perf_counter() - t0
best = 1e9
for _ in range(REPS):
    t0 = time.perf_counter()
    for i in range(N):
        v = f(i * 0.01 - 0.2)
    best = min(best, time.perf_counter() - t0)
rows.append(("interp1d call (one point)", first_call, best / N))

r = scipy.integrate.ode(lambda t, y: -y).set_integrator('dopri5'); r.set_initial_value(np.array([1.0]), 0)
t0 = time.perf_counter(); r.integrate(r.t + 0.01); first_ode = time.perf_counter() - t0
best = 1e9
for _ in range(REPS):
    r = scipy.integrate.ode(lambda t, y: -y).set_integrator('dopri5'); r.set_initial_value(np.array([1.0]), 0)
    t0 = time.perf_counter()
    for i in range(N):
        r.integrate(r.t + 0.01)
    best = min(best, time.perf_counter() - t0)
rows.append(("ode('dopri5').integrate one step", first_ode, best / N))

for name, first, per in rows:
    print("%-36s first %9.1f us   best-of-%d %8.2f us/step" % (name, first * 1e6, REPS, per * 1e6))
print("check", repr(xs[-1]), repr(ys[-1, 0]), repr(float(v[0])), repr(float(r.y[0])), repr(r.t))
