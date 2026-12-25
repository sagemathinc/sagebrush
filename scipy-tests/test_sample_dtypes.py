"""scipy.integrate's sample rules and solve_ivp's events on mixed dtypes, axes and NaN, against SciPy
(scipy-tests/run.py).  Integer samples whose sums overflow their dtype aren't here: SciPy's trapezoid adds int8 and bool
neighbours in their own dtype (trapezoid(np.int8([127, 127])) is -1.0), where Sagebrush gives the rule's value, 127."""
import math
import warnings
import numpy as np

from scipy.integrate import cumulative_trapezoid, simpson, solve_ivp, trapezoid

warnings.simplefilter("ignore")


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    for a in (v if isinstance(v, tuple) else (v,)):
        a = np.asarray(a)
        print(label, a.dtype, list(a.shape), repr(a.tolist()))


# 1. simpson takes y, x and dx in their common type before any difference
Y = np.array([0, 0, 5, -12, 3, 8], dtype="int64")
for n in (2, 3, 4, 5, 6):
    for yt in ("int64", "int16", "float32", "float64"):
        for xt in ("int64", "float32", "float64"):
            y, x = Y[:n].astype(yt), (np.arange(n) * 3 % 7 + np.arange(n) * 7).astype(xt)
            out("simpson %d %s %s" % (n, yt, xt), lambda: simpson(y, x=x))
out("simpson scaled", lambda: simpson(Y[:4] * 2 ** 40, x=np.arange(4, dtype="float32")))
for dx in (1.0, 0.5, 2, np.float32(0.1), np.float64(0.1)):
    out("simpson float32 dx %r" % type(dx).__name__, lambda: simpson(np.float32([1, 2, 4, 9]), dx=dx))
M = np.arange(12.0).reshape(3, 4) ** 2
for axis in (0, 1, -1, -2):
    out("simpson axis %d" % axis, lambda: simpson(M, axis=axis))
    out("simpson x axis %d" % axis, lambda: simpson(M, x=np.float32([0, 1, 3, 4])[:M.shape[axis]], axis=axis))

# 2. trapezoid's result has y's floating type
for yt in ("float32", "float64", "int32"):
    for x in (None, [0.0, 1.0, 3.0], np.float32([0, 1, 3]), [0, 1, 3]):
        out("trapezoid %s" % yt, lambda: trapezoid(np.array([1, 2, 4], dtype=yt), x=x))
    out("trapezoid %s dx" % yt, lambda: trapezoid(np.array([1, 2, 4], dtype=yt), dx=np.float64(0.25)))
out("trapezoid complex", lambda: trapezoid([1j, 2.0, 3 + 1j], x=[0.0, 1.0, 3.0]))

# 3. an axis y doesn't have is an IndexError
for f in (trapezoid, simpson, cumulative_trapezoid):
    for y in ([1.0, 1.0], M):
        for axis in (-3, -2, 1, 2):
            out("%s ndim %d axis %d" % (f.__name__, np.ndim(y), axis), lambda: f(y, axis=axis))


# 4. an event that is NaN where its zero is looked for: an error, not a zero
def event(bad):
    def g(t, y):
        return math.nan if t == bad else t - 0.5
    g.terminal = True
    return g


for bad in (0.5, 0.25, None):
    out("nan event %r" % bad, lambda: solve_ivp(lambda t, y: 0 * y, (0, 1), [0.0], first_step=1, events=event(bad)).t_events[0])
