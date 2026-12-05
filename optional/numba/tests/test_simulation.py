# A simulation program written for numba: an @njit(parallel=True) statistic
# with a branch on a boolean, a prange loop filling np.zeros with samples drawn
# by np.random.randint indices, np.median and np.mean, and a plain driver.
# Its output is CPython + NumPy's for the same program with the decorators
# removed and prange as range (tests/oracle.py checks that), with the
# RNG seeded: the decorators change nothing.
import numpy as np
from numba import njit, prange


@njit(parallel=True)
def center(values, use_mean):
    if use_mean:
        return values.mean()
    else:
        return np.median(values)


@njit(parallel=True, cache=True, fastmath=True)
def shuffled_gaps(combined, reps, n_a, n_b, use_mean):
    total = len(combined)
    gaps = np.zeros(reps)
    for k in prange(reps):
        left = combined[np.random.randint(0, total, n_a)]
        right = combined[np.random.randint(0, total, n_b)]
        gaps[k] = center(left, use_mean) - center(right, use_mean)
    return gaps


def detect_rate(a, b, n_a, n_b, reps=60, level=0.05, how="median"):
    use_mean = how == "mean"
    a = np.asarray(a)
    b = np.asarray(b)
    pv = np.zeros(reps)
    for i in range(reps):
        draw_a = np.random.choice(a, n_a, replace=True)
        draw_b = np.random.choice(b, n_b, replace=True)
        seen = center(draw_a, use_mean) - center(draw_b, use_mean)
        combined = np.concatenate([draw_a, draw_b])
        gaps = shuffled_gaps(combined, reps, n_a, n_b, use_mean)
        pv[i] = np.mean(np.abs(gaps) >= abs(seen))
    return np.mean(pv < level)


np.random.seed(7)
a = np.round(np.random.normal(10.0, 2.0, 40), 2)
b = np.round(np.random.normal(11.5, 2.0, 35), 2)
print(center(a, True), center(a, False), center(b, True), center(b, False))
np.random.seed(11)
g = shuffled_gaps(np.concatenate([a, b]), 8, 5, 6, False)
print(g.tolist())
print(float(g.sum()), float(np.median(g)))
np.random.seed(2026)
print(detect_rate(a, b, 12, 12, how="median"))
np.random.seed(2026)
print(detect_rate(a, b, 12, 12, how="mean"))
np.random.seed(3)
print(detect_rate([1, 2, 3, 4, 5, 6], [4, 5, 6, 7, 8, 9], 6, 6, reps=40, level=0.1))
