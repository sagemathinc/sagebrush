# NumPy scalars have the ndarray methods (np.int64(10).sum() was an AttributeError, #4153): as a 0-d array of their
# value, a 0-d result the scalar. Compared with CPython's NumPy (test/numpy-scalar-methods.test.ts).
import sys
import warnings

import numpy as np

sys.tracebacklimit = 0
warnings.simplefilter("ignore")

# (a statistics course's helper: a chi-square statistic as table.sum(axis=0).sum(), then .sum() on that scalar)
t = np.array([[1, 2], [3, 4]])
v = t.sum(axis=0).sum()
print(type(v).__name__, v.sum(), type(v.sum()).__name__, ((t - t.mean()) ** 2 / t.mean()).sum().sum())


def show(r):
    if isinstance(r, np.ndarray):
        return "ndarray %s %r" % (r.dtype, r.tolist())
    return "%s %r" % (type(r).__name__, r.item() if isinstance(r, np.generic) else r)


for label, f in [("sum initial", lambda: np.int64(5).sum(initial=1)),
                 ("complex128 prod", lambda: np.complex128(1 + 2j).prod()),
                 ("complex64 prod", lambda: np.complex64(1 + 2j).prod())]:
    try:
        print(label, show(f()))
    except Exception as e:
        print(label, type(e).__name__, str(e))


VALUES = [np.int64(10), np.float64(2.5), np.float32(1.5), np.int32(-3), np.uint8(7), np.bool_(True), np.int8(5),
          np.complex128(1 + 2j), np.array([1.5, 2.5]).mean(), np.array([1, 2]).max(), np.float64(-0.5), np.float64(np.nan)]
CALLS = [("sum", ()), ("mean", ()), ("max", ()), ("min", ()), ("prod", ()), ("std", ()), ("var", ()), ("any", ()),
         ("all", ()), ("argmax", ()), ("argmin", ()), ("astype", ("float32",)), ("astype", ("int8",)), ("item", ()),
         ("tolist", ()), ("sum", (None,)), ("mean", (None, np.float32)), ("max", (0,)), ("argmin", (-1,))]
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


# (dtype as a str, type or dtype resolved once and passed on resolved; an object with a .dtype is refused by name
# here, as NumPy reads it once or twice by the method)
for v, dts in [(np.float64(np.inf), ("float64", "complex64")), (np.float64(2.5), ("int32", "float64")),
               (np.int64(7), ("float32", "int8"))]:
    for name in ["prod", "sum", "mean", "std", "var"]:
        for d in [dts[0], np.dtype(dts[0]), getattr(np, dts[0])]:
            print(type(v).__name__, repr(v.item()), name, repr(d), "->", show(getattr(v, name)(dtype=d)), show(getattr(v, name)(None, d)))
    for d in [float, int, bool]:
        print(type(v).__name__, repr(v.item()), repr(d), [show(getattr(v, n)(dtype=d)) for n in ["prod", "sum", "mean", "std", "var"]])


# (under np.errstate 'raise', where NumPy raises a FloatingPointError, Sagebrush refuses by name: either raises, never
# a silent inf or nan; an argument's __index__ switching the state counts too)
class _Decimals:
    def __index__(self):
        np.seterr(over="raise")
        return 2


for label, f in [("sum f32 overflow", lambda: np.float64(1e300).sum(dtype=np.float32)),
                 ("std of inf", lambda: np.float64(np.inf).std(dtype=float)),
                 ("round via __index__", lambda: np.float64(1e308).round(_Decimals()))]:
    old = np.geterr()
    try:
        with np.errstate(over="raise", invalid="raise") if label != "round via __index__" else np.errstate(over="warn"):
            f()
        print(label, "-> no error")
    except (FloatingPointError, NotImplementedError):
        print(label, "-> raises")
    finally:
        np.seterr(**old)


# (np.errstate(over='call') with no handler registered: NumPy raises a NameError on the float32 overflow, Sagebrush
# refuses by name; either raises, never a silent inf. An ordinary sum under 'call' is either 10 or refused)
for label, f in [("call: sum f32 overflow", lambda: np.float64(1e300).sum(dtype=np.float32)),
                 ("call: mean f32 overflow", lambda: np.float64(1e300).mean(dtype=np.float32)),
                 ("call: prod f32 overflow", lambda: np.float64(1e300).prod(dtype=np.float32))]:
    try:
        with np.errstate(over="call"):
            r = f()
        print(label, "-> no error", show(r))
    except (NameError, NotImplementedError):
        print(label, "-> raises")
try:
    with np.errstate(over="call"):
        r = np.int64(10).sum()
    print("call: ordinary sum ->", "int64 10 or refused" if show(r) == "int64 10" else show(r))
except NotImplementedError:
    print("call: ordinary sum -> int64 10 or refused")

# (a NumPy integer ddof is taken as its int: a float32's std and var stay float32, as NumPy's)
for d in [np.int64(0), np.int8(1), np.uint8(0), np.int32(0)]:
    for v in [np.float32(1.5), np.float64(2.5), np.int64(7)]:
        print(type(v).__name__, "ddof", type(d).__name__, int(d), show(v.var(ddof=d)), show(v.std(ddof=d)))
