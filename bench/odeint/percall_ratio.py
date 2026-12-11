# odeint's cost per right-hand side call against the right-hand side's own cost (#4276), by hand, not in CI:
#
#     node build/cli/pyjs.cjs bench/odeint/percall_ratio.py      # Sagebrush
#     python3 bench/odeint/percall_ratio.py                      # CPython with SciPy, for comparison
#
# A Lorenz solve (rtol 1e-9, atol 1e-11) is timed, best of 7, and its RHS calls counted; the same RHS is then called
# that many times on an ndarray, best of 7. Prints the calls, both times per call and their ratio. On numlead2
# (Dec 11): master with the Python LSODA port 15.3 us against 1.10 us per call (about 14x); the native core 1.43
# against 0.81 (about 1.8x); CPython 3.14 with SciPy 1.18.1 1.98 against 1.12 (about 1.8x).
import time
import numpy as np
from scipy.integrate import odeint

calls = [0]


def lorenz(X, t, s, r, b):
    calls[0] += 1
    x, y, z = X
    return [s*(y - x), x*(r - z) - y, x*y - b*z]


t = np.linspace(0, 200, 2001)
best = 1e9
for _ in range(7):
    calls[0] = 0
    t0 = time.perf_counter()
    odeint(lorenz, [1.0, 1.0, 1.0], t, args=(10.0, 28.0, 8/3), rtol=1e-9, atol=1e-11, mxstep=50000)
    best = min(best, time.perf_counter() - t0)
n = calls[0]
X = np.array([1.0, 2.0, 3.0])
body = 1e9
for _ in range(7):
    t0 = time.perf_counter()
    for _i in range(n):
        lorenz(X, 0.0, 10.0, 28.0, 8/3)
    body = min(body, time.perf_counter() - t0)
print("calls %d  odeint %.2f us/call (%.0f round trips/s)  RHS alone %.2f us/call  ratio %.2f"
      % (n, best / n * 1e6, n / best, body / n * 1e6, best / body))
