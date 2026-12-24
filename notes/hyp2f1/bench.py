"""Array throughput, 200,000 elements, the best of five runs after a warm-up; on Sagebrush's CLI and on SciPy."""
import time
import numpy as np
import scipy.special as sc

n = 200_000
rng = np.random.default_rng(91429)
u = lambda lo, hi: rng.uniform(lo, hi, n)
sets = {}
sets["(-5, 5)^3, |x| < 0.9"] = [u(-5, 5), u(-5, 5), u(-5, 5), u(-0.9, 0.9)]
sets["(-10, 10)^3, |x| < 1"] = [u(-10, 10), u(-10, 10), u(-10, 10), u(-1, 1)]
sets["(-5, 5)^3, x in (0.9, 1)"] = [u(-5, 5), u(-5, 5), u(-5, 5), u(0.9, 1)]
sets["(-5, 5)^3, x in (-50, -1)"] = [u(-5, 5), u(-5, 5), u(-5, 5), u(-50, -1)]
a = np.round(u(-5, 5) * 64) / 64
b = np.round(u(-5, 5) * 64) / 64
sets["c-a-b integer, x in (0.75, 1)"] = [a, b, a + b + rng.integers(-3, 4, n), u(0.75, 1)]
sets["a-b integer, x in (-50, -3)"] = [a, a + rng.integers(-3, 4, n), u(-5, 5), u(-50, -3)]
sets["c-a-b = integer + 1e-6, x in (0.75, 1)"] = [a, b, a + b + rng.integers(-3, 4, n) + 1e-6, u(0.75, 1)]
sets["(1/2, 1/2; 1; x), x in (0, 1)"] = [np.full(n, 0.5), np.full(n, 0.5), np.ones(n), u(0, 1)]
sets["degree 1..20, x in (-1, 1)"] = [-rng.integers(1, 21, n).astype(float), u(-5, 5), u(-5, 5), u(-1, 1)]
sets["degree 100, Legendre"] = [np.full(2000, -100.0), np.full(2000, 101.0), np.ones(2000), u(0, 1)[:2000]]
for name, cols in sets.items():
    times = []
    for trial in range(6):
        t = time.perf_counter()
        sc.hyp2f1(*cols)
        times.append(time.perf_counter() - t)
    print("| %s | %.3g |" % (name, cols[0].size / min(times[1:]) / 1e6), flush=True)
for args in [(1.5, 2.25, 3.1, 0.3), (0.5, 0.5, 1, 0.99), (1.5, 2.3, 3.1, -40.0)]:
    for i in range(500):
        sc.hyp2f1(*args)
    t = time.perf_counter()
    for i in range(3000):
        sc.hyp2f1(*args)
    print("scalar", args, "%.1f us" % ((time.perf_counter() - t) / 3000 * 1e6))
