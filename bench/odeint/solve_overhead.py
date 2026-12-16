# F17: the fixed cost of one short odeint solve (y' = -y over [0, 0.1]), 2,000 times. Runs under both engines.
import time
import numpy as np
from scipy.integrate import odeint

calls = [0]


def f(y, t):
    calls[0] += 1
    return [-y[0]]


N = 2000
w0 = time.perf_counter()
for i in range(N):
    odeint(f, [1.0], [0.0, 0.1])
w = time.perf_counter() - w0
n_calls = calls[0]
y = np.array([1.0])
w1 = time.perf_counter()
for i in range(n_calls):
    f(y, 0.0)
r = time.perf_counter() - w1
print("short solves: %d solves, %.1f calls/solve, %.1f us/solve wall, of which the RHS alone %.1f us/solve" % (
    N, n_calls / N, w / N * 1e6, r / N * 1e6))
