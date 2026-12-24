# Whole-array code under @njit where an early version differed from NumPy: arrays of no elements, means of integers,
# arrays that warn when stored into, slices with an array as a bound, bools of other bytes than 0 and 1. The .out is
# NumPy 2.5.1's, which runs the functions as they are.
import warnings
import numpy as np
try:
    import _njit
    _njit.always(True); njit = _njit.dispatcher
except ImportError: njit = lambda f: f
def show(f, *a):
    g = njit(f)
    for _ in range(3):
        b = [x.copy() if isinstance(x, np.ndarray) and x.size < 9 and x.flags.owndata and x.dtype != bool else x for x in a]
        try: r = g(*b)
        except Exception as e: r = type(e).__name__
        if isinstance(r, np.ndarray) and max(r.shape) > 99: r = r.shape
        print(f.__name__, r.tolist() if isinstance(r, np.ndarray) else r if isinstance(r, (str, tuple)) else float(r), [x.tolist() for x in b if isinstance(x, np.ndarray) and max(x.shape) < 9][:1], end=" | ")
    print()
def huge1(a): return (a + 1.) * 2.
def huge2(a): return np.where(a > 0, a, 0.)
def huge3(a):
    a[:] = 1.
    return a
def huge4(a):
    a += 1.
    return a
e = np.empty((10**12, 0))
def huge6(a, b):
    b[:] = a
    return b
for f in (huge1, huge2, huge3, huge4): show(f, e); show(f, e.T)
show(huge6, e, np.empty((10**12, 0)))
def lost(a):
    a[:] = a + 1
    b = np.empty(0, dtype=np.int64)
    v = a ** -1 + b
    a[:] = 100
    return v
def lost2(a, b, c):
    v = (a + b) + c
    return v
show(lost, np.array([1]))
show(lost2, np.ones(3), np.ones(2), np.empty((0, 1)))
show(lost2, np.ones(3), np.ones(1), np.empty((0, 1)))
def mean(a): return a.mean()
def mean0(a): return (a + 0).mean()
a = np.ones(20000, dtype=np.int64)[::2]; a[0], a[-1] = 2**53-1, 1-2**53
show(mean, a); show(mean0, a); show(mean, a.reshape(100, 100).T); show(mean, np.arange(12).reshape(3, 4)[:, ::-1]); show(mean, np.arange(12).reshape(3, 4).T)
def s1(a):
    a[:] = 7.
    return a[0] + 1.
def s2(a):
    a[a > 0] = 7.
    return a[0] + 1.
def s3(a):
    a += 7.
    return a[0] + 1.
def s4(a):
    a[0] = 7.
    return a[0] + 1.
with warnings.catch_warnings():
    warnings.simplefilter("error", DeprecationWarning)
    for f in (s1, s2, s3, s4):
        a, b = np.broadcast_arrays(np.array([1.]), np.arange(3.))
        show(f, a)
def part(a, m): return a[m:].sum()
def part2(a, m):
    a[m:] = 1.
    return a.sum()
def part3(a, m): return a[:m].sum()
m = np.array([True, False])
for f in (part, part2, part3):
    show(f, np.arange(2.), m); show(f, np.arange(2.), np.array([1, 0])); show(f, np.arange(2.), 1)
def raw(a, m, x):
    a[m] = x
    return a.sum()
show(raw, np.zeros(2), np.ones(2, bool), np.frombuffer(bytearray([3, 4]), dtype=bool))
def least(a): return min(a)
show(least, np.arange(3.))
