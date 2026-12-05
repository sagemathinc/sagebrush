# NumPy scalars have the ndarray methods (np.int64(10).sum() was an AttributeError, #4153): as a 0-d array of their
# value, a 0-d result the scalar. Compared with CPython's NumPy (test/numpy-scalar-methods.test.ts).
import warnings

import numpy as np

warnings.simplefilter("ignore")

# (a statistics course's helper: a chi-square statistic as table.sum(axis=0).sum(), then .sum() on that scalar)
t = np.array([[1, 2], [3, 4]])
v = t.sum(axis=0).sum()
print(type(v).__name__, v.sum(), type(v.sum()).__name__, ((t - t.mean()) ** 2 / t.mean()).sum().sum())


def show(r):
    if isinstance(r, np.ndarray):
        return "ndarray %s %r" % (r.dtype, r.tolist())
    return "%s %r" % (type(r).__name__, r.item() if isinstance(r, np.generic) else r)


VALUES = [np.int64(10), np.float64(2.5), np.float32(1.5), np.int32(-3), np.uint8(7), np.bool_(True), np.int8(5),
          np.complex128(1 + 2j), np.array([1.5, 2.5]).mean(), np.array([1, 2]).max(), np.float64(-0.5), np.float64(np.nan)]
CALLS = [("sum", ()), ("mean", ()), ("max", ()), ("min", ()), ("prod", ()), ("std", ()), ("var", ()), ("any", ()),
         ("all", ()), ("argmax", ()), ("argmin", ()), ("astype", ("float32",)), ("astype", ("int8",)), ("item", ()),
         ("tolist", ()), ("copy", ()), ("cumsum", ()), ("cumprod", ()), ("ravel", ()), ("flatten", ()), ("reshape", (1,)),
         ("reshape", (1, 1)), ("squeeze", ()), ("transpose", ()), ("clip", (0, 2)), ("conj", ()), ("conjugate", ()),
         ("repeat", (2,)), ("take", (0,)), ("searchsorted", (1,)), ("swapaxes", (0, 0)), ("sum", (None, None, None, True))]
for v in VALUES:
    for name, args in CALLS:
        try:
            out = show(getattr(v, name)(*args))
        except Exception as e:
            out = "!! %s" % type(e).__name__
        print(type(v).__name__, repr(v.item()), name, args, "->", out)
    if not isinstance(v, (np.bool_, np.complexfloating)):
        for args in [(), (1,), (-1,)]:
            print(type(v).__name__, repr(v.item()), "round", args, "->", show(v.round(*args)))
    for a in ["T", "real", "imag", "nbytes", "itemsize", "shape", "ndim", "size"]:
        print(type(v).__name__, repr(v.item()), "." + a, "->", show(getattr(v, a)))
