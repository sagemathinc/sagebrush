# Complex power throughput: np.power on 10^5 elements of complex64 and complex128, random bases and random
# non-integer complex exponents (seed 1), best of 5 runs. Runs under Sagebrush or CPython's NumPy alike:
#   node dist/src/cli.js bench/cpow/bench.py      python3 bench/cpow/bench.py
import time
import numpy as np
rng = np.random.default_rng(1)
n = 100000
z = rng.standard_normal(n) * 10 ** rng.uniform(-2, 2, n) + 1j * rng.standard_normal(n) * 10 ** rng.uniform(-2, 2, n)
w = rng.uniform(-4, 4, n) + 1j * rng.uniform(-4, 4, n)
for T in (np.complex64, np.complex128):
    a, b = z.astype(T), w.astype(T)
    best = float("inf")
    for _ in range(5):
        t = time.perf_counter()
        np.power(a, b)
        best = min(best, time.perf_counter() - t)
    print("%-10s %d elements  %.4f s  %.3f us/element" % (T.__name__, n, best, best / n * 1e6))
