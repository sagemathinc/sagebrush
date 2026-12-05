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
         ("repeat", (2,)), ("take", (0,)), ("searchsorted", (1,)), ("swapaxes", (0, 0))]
for v in VALUES:
    for name, args in CALLS:
        if isinstance(v, np.complexfloating) and name in ("prod", "cumprod"):
            continue  # (left out: NumPy multiplies by 1+0j, a 0-d array's product here doesn't)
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

# (keywords taken as NumPy's; an integer's real, imag and conjugate exact past 2**53; a negative repeat refused)
def kw(v, name, **k):
    try:
        return show(getattr(v, name)(**k))
    except Exception as e:
        return "!! %s" % type(e).__name__


for v in [np.int64(10), np.float64(2.5), np.float32(1.5), np.uint8(7), np.complex128(1 + 2j)]:
    print(type(v).__name__, "sum keepdims", kw(v, "sum", axis=None, keepdims=True), "sum axis", kw(v, "sum", axis=0),
          "mean dtype", kw(v, "mean", dtype=np.float32), "std ddof", kw(v, "std", ddof=0), "var axis", kw(v, "var", axis=-1),
          "max keepdims", kw(v, "max", keepdims=True), "round decimals", kw(v, "round", decimals=1) if v.dtype.kind != "c" else "",
          "repeat -1", kw(v, "repeat", repeats=-1), "repeat 2", kw(v, "repeat", repeats=2), "take", kw(v, "take", indices=[0, 0]))
for v in [np.int64(2 ** 53 + 1), np.int64(-2 ** 63), np.uint64(2 ** 64 - 1), np.int8(-5), np.bool_(True), np.bool_(False)]:
    print(type(v).__name__, v.item(), show(v.real), show(v.imag), show(v.conjugate()), show(v.conj()))
