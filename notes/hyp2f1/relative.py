"""Plain relative errors of NAME.SUFFIX.npy against NAME.arb.npy at the exact input doubles: no conditioning."""
import math
import sys
from fractions import Fraction
import numpy as np


def error(y, ref):
    hi = ref[0]
    if math.isinf(hi) or hi == 0 or not math.isfinite(y):
        return 0.0 if y == hi else math.inf
    d = abs(sum(map(Fraction, ref), -Fraction(y)))
    if abs(hi) < 2.0**-1022:  # (a subnormal has fewer digits: half a unit of its last place is exact)
        d = max(Fraction(0), d - Fraction(2) ** -1075)
    try:
        return float(d / abs(Fraction(hi)))
    except OverflowError:
        return math.inf


print("| Family | values | refused | overflow | median | p99 | max | above 1e-13 | above 1e-10 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|")
for name in sys.argv[2:]:
    if name == "-v":
        continue
    ref, x = np.load(name + ".arb.npy"), np.load(name + ".npy").T
    y = np.load(name + "." + sys.argv[1] + ".npy")[:len(ref)]
    known = ~np.isnan(ref[:, 0])
    rows = np.flatnonzero(known & ~np.isnan(y))
    e = np.array([error(float(y[i]), ref[i].tolist()) for i in rows])
    s = np.sort(e)
    print("| %s | %d | %d | %d | %.1e | %.1e | %.1e | %d | %d |" % (
        name, len(rows), np.sum(known & np.isnan(y)), np.isinf(ref[rows, 0]).sum(), s[len(s) // 2], s[len(s) * 99 // 100], s[-1],
        np.sum(e > 1e-13), np.sum(e > 1e-10)))
    if "-v" in sys.argv:
        for i in np.argsort(-e)[:3]:
            print("    ", x[rows[i]].tolist(), y[rows[i]], ref[rows[i], 0], e[i])
