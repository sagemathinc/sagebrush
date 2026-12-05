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
         ("tolist", ()), ("sum", (None,)), ("mean", (None, np.float32)), ("max", (0,)), ("argmin", (-1,))]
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
    for a in ["T", "nbytes", "itemsize", "shape", "ndim", "size"] + (["real", "imag"] if isinstance(v, (np.integer, np.bool_)) else []):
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
          "max keepdims", kw(v, "max", keepdims=True), "round decimals", kw(v, "round", decimals=1) if v.dtype.kind != "c" else "")
for v in [np.int64(2 ** 53 + 1), np.int64(-2 ** 63), np.uint64(2 ** 64 - 1), np.int8(-5), np.bool_(True), np.bool_(False)]:
    print(type(v).__name__, v.item(), show(v.real), show(v.imag), show(v.conjugate()), show(v.conj()))


# (a dtype argument resolved once, as NumPy does: an object whose .dtype changes on each read)
class Spec:
    def __init__(self, *dts):
        self.dts, self.reads = list(dts), 0

    @property
    def dtype(self):
        self.reads += 1
        return np.dtype(self.dts[min(self.reads, len(self.dts)) - 1])


for v, dts in [(np.float64(np.inf), ("float64", "complex64")), (np.float64(2.5), ("int32", "float64")),
               (np.int64(7), ("float32", "int8"))]:
    for name in ["prod", "sum", "mean"]:
        for pos in [False, True]:
            s = Spec(*dts)
            try:
                out = show(getattr(v, name)(None, s) if pos else getattr(v, name)(dtype=s))
            except Exception as e:
                out = "!! %s" % type(e).__name__
            print(type(v).__name__, repr(v.item()), name, dts, "positional" if pos else "keyword", "->", out, s.reads)
