# Selecting or testing one NumPy scalar signals nothing, whatever the error
# state, and so neither do the functions that reduce one inside.
import numpy as np


def check(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))


def scalars(v):
    return [repr(getattr(v, n)()) for n in ("any", "all", "min", "max", "argmin", "argmax")]


for mode in ("raise", "call"):
    with np.errstate(over=mode):
        for v in (np.float64(2.5), np.float64("nan"), np.float32("inf"), np.int64(3), np.bool_(True)):
            check(mode + " " + repr(v), lambda: scalars(v))
        check(mode + " geomspace", lambda: np.geomspace(1, 1000, 4).tolist())
        check(mode + " percentile", lambda: float(np.percentile([1.0, 2.0, 3.0], 50)))
