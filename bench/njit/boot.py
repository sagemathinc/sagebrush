"""A bootstrap resampling loop of the shape of the power-analysis lab (#4191), for timing @njit.

    sagebrush bench/njit/boot.py [VARIANT] [REPS]     # or: python3 bench/njit/boot.py ...

Each iteration draws two index arrays with np.random.randint, gathers pooled[idx] for both, takes both medians and
stores their difference into a float64 array.  The variants (all with the same seed and the same numbers):

  py-loop       the loop in plain Python, the median an @njit helper returning np.median(x) (the lab's cells)
  py-loop-sort  the same with an @njit median helper written with its own insertion sort
  jit-loop      the whole loop @njit, calling np.median inline
  jit-loop-sort the whole loop @njit, calling the insertion-sort helper (itself @njit)

It prints the variant, the microseconds per iteration (best of the inner runs) and a checksum of the result, which must
be the same under every runtime and with or without the JIT.  `from numba import njit` falls back to a no-op shim, as
the course helper does, when there is no numba (CPython without it, a Sagebrush CLI run without a package set holding
optional/numba: --pkgset); SAGEBRUSH_NJIT=0 turns Sagebrush's compiler off.
"""

import sys
import time

import numpy as np

try:
    from numba import njit
except ImportError:
    def njit(*args, **kwargs):
        if len(args) == 1 and callable(args[0]) and not kwargs:
            return args[0]
        return lambda f: f


@njit(cache=True)
def median_np(x):
    return np.median(x)


@njit
def median_sort(x):
    y = x.copy()
    n = len(y)
    for i in range(1, n):
        v = y[i]
        j = i - 1
        while j >= 0 and y[j] > v:
            y[j + 1] = y[j]
            j -= 1
        y[j + 1] = v
    h = n // 2
    if n % 2 == 1:
        return y[h]
    return (y[h - 1] + y[h]) / 2


def boot_py_loop(pooled, n1, n2, reps, med):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = med(a) - med(b)
    return out


@njit
def boot_jit_loop(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = np.median(a) - np.median(b)
    return out


@njit
def boot_jit_loop_sort(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = median_sort(a) - median_sort(b)
    return out


VARIANTS = {
    "py-loop": lambda p, n1, n2, r: boot_py_loop(p, n1, n2, r, median_np),
    "py-loop-sort": lambda p, n1, n2, r: boot_py_loop(p, n1, n2, r, median_sort),
    "jit-loop": boot_jit_loop,
    "jit-loop-sort": boot_jit_loop_sort,
}


def main():
    variant = sys.argv[1] if len(sys.argv) > 1 else "py-loop"
    reps = int(sys.argv[2]) if len(sys.argv) > 2 else 20000
    rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 5
    np.random.seed(12345)
    # (two groups of a study, pooled under the null hypothesis: 40 and 60 measurements)
    pooled = np.concatenate([np.random.normal(10.0, 2.0, 40), np.random.normal(11.0, 2.5, 60)])
    f = VARIANTS[variant]
    f(pooled, 40, 60, 200)  # (warm-up: the JIT's compile, V8's tiers)
    best = None
    for _ in range(rounds):
        np.random.seed(2026)
        t = time.perf_counter()
        out = f(pooled, 40, 60, reps)
        dt = time.perf_counter() - t
        best = dt if best is None else min(best, dt)
    print("%-14s %8.2f us/iter  checksum %.12g  mean %.12g" % (variant, best / reps * 1e6, float(np.sum(np.abs(out))), float(np.mean(out))))


main()
