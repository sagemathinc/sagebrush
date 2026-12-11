# Issue #12139's full delay-solver loop: the call pattern of the pure-Python delay-equation solver ddeint (MIT),
# written out here: a history (xs, ys) grown by np.hstack / np.vstack after every step, scipy.interpolate.interp1d
# rebuilt on it, and one ode('dopri5').integrate() step whose right-hand side reads the interpolated past.
# Mackey-Glass y'(t) = b y(t - tau) / (1 + y(t - tau)^p) - g y(t), tau = 2, constant history 0.5, N steps of dt.
# Prints the first run's time and the best of 7, the per-step cost, and y at the end (the same bits everywhere).
#     python3 bench/delay/solver.py
#     node dist/src/cli.js bench/delay/solver.py
import time
import numpy as np
import scipy.integrate, scipy.interpolate

B, G, P, TAU = 0.2, 0.1, 10.0, 2.0
N, DT = 1500, 0.01
REPS = 7


class History:
    def __init__(self, y0, t0):
        self.xs = np.array([t0 - 1.0, t0])
        self.ys = np.array([[y0], [y0]])
        self.rebuild()

    def rebuild(self):
        self.f = scipy.interpolate.interp1d(self.xs, self.ys, kind='linear', bounds_error=False, axis=0,
                                            fill_value='extrapolate')

    def append(self, t, y):
        self.xs = np.hstack([self.xs, [t]])
        self.ys = np.vstack([self.ys, [y]])
        self.rebuild()

    def __call__(self, t):
        return self.f(t)


def solve():
    h = History(0.5, 0.0)

    def rhs(t, y):
        yd = h(t - TAU)[0]
        return [B * yd / (1.0 + yd ** P) - G * y[0]]

    r = scipy.integrate.ode(rhs).set_integrator('dopri5')
    r.set_initial_value(np.array([0.5]), 0.0)
    for i in range(N):
        r.integrate(r.t + DT)
        h.append(r.t, r.y)
    return r


t0 = time.perf_counter()
r = solve()
first = time.perf_counter() - t0
best = 1e9
for _ in range(REPS):
    t0 = time.perf_counter()
    r = solve()
    best = min(best, time.perf_counter() - t0)
print("delay solver N=%d   first %8.1f ms   best-of-%d %8.1f ms   %7.2f us/step" % (N, first * 1e3, REPS, best * 1e3,
                                                                                 best / N * 1e6))
print("check", repr(r.t), repr(float(r.y[0])), r.y.tobytes().hex())
