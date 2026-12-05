# The common-case fast paths of #4191 (operator.index of an exact int, a reduction's single int axis or axis=None, a
# float64 mean's quotient) give what the general paths give: compared with CPython's NumPy
# (test/numpy-loop-fast-paths.test.ts). The course's resampling loop, seeded, first.
import operator
import warnings

import numpy as np

warnings.simplefilter("ignore")

pop = np.array([0] * 50 + [1] * 50)
x = np.array([3.5, -1.25, 2.0, 7.75, 0.5])
m = np.arange(12.0).reshape(3, 4)


def show(f):
    try:
        r = f()
    except Exception as e:
        return "!! %s: %s" % (type(e).__name__, e)
    if isinstance(r, np.ndarray):
        return "ndarray %s %r" % (r.dtype, r.tolist())
    return "%s %r" % (type(r).__name__, r)


print(show(lambda: [float(np.mean(s) - np.median(s)) for s in [pop[:7], pop[40:61], x]]))
for name, f in [("mean", np.mean), ("median", np.median), ("sum", np.sum), ("std", np.std), ("var", np.var),
                ("max", np.max), ("min", np.min), ("prod", np.prod), ("any", np.any), ("argmax", np.argmax)]:
    for a in [x, m, pop, np.array([], dtype=float), np.array(2.5), np.array([1, 2, 3], dtype=np.int32),
              np.array([1.5, np.nan]), np.array([True, False])]:
        for axis in [None, 0, -1, 1, 2, -3, True, False, 1.0, (0,), (0, 1), np.int64(0)]:
            print(name, a.shape, a.dtype, repr(axis), show(lambda: f(a, axis=axis)))
for v in [0, -7, 2 ** 70, True, False, np.int64(3), np.uint8(200), np.bool_(True), 1.5, "1", None]:
    print("index", repr(v), show(lambda: operator.index(v)))


class I(int):
    pass


print("index", "int subclass", show(lambda: operator.index(I(5))), type(operator.index(I(5))).__name__)
print("mean float64", show(lambda: np.mean(np.array([0.1] * 3))), show(lambda: np.array([1e308, 1e308]).mean()))
print("mean float32", show(lambda: np.array([0.1, 0.2], dtype=np.float32).mean()))
print("mean int", show(lambda: np.array([1, 2], dtype=np.int8).mean()), show(lambda: np.array([2 ** 62, 2 ** 62]).mean()))
print("mean empty", show(lambda: np.array([]).mean()))
print("choice", show(lambda: np.random.default_rng(0).choice(pop, 5)), show(lambda: np.random.default_rng(0).choice(10, 3, replace=False).shape))
# (the mean's quotient feeds var, std, nanvar and nanstd too, with any ddof or correction: the values compared, a
# 0-d array of an array ddof as NumPy's scalar)
def val(f):
    try:
        return repr(np.asarray(f()).tolist())
    except Exception as e:
        return "!! %s" % type(e).__name__


for name, f in [("var", np.var), ("std", np.std), ("nanvar", np.nanvar), ("nanstd", np.nanstd)]:
    for a in [np.array([1., 2.]), np.array([1., 2., np.nan]), np.array([[1., 2.], [3., 5.]]), np.array([1, 2], dtype=np.int32)]:
        for kw in [{}, {"ddof": 1}, {"ddof": np.array(0)}, {"ddof": 1.5}, {"ddof": np.int64(1)}, {"correction": np.array(0)},
                   {"axis": 0, "ddof": np.array([0, 1])}, {"dtype": np.float64, "ddof": np.array(0)}, {"dtype": np.float32},
                   {"axis": -1, "ddof": True}]:
            print(name, a.tolist(), sorted(kw), val(lambda: f(a, **kw)))
