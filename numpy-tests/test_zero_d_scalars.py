# What a 0-d array could do, the NumPy scalar an operator on it returns can do; and a 0-d view, a[i, ...], where a
# number is wanted.  Every line is compared with NumPy's.
import operator
import sys
import numpy as np

sys.tracebacklimit = 0


def show(label, f):
    try:
        r = f()
        print(label, type(r).__name__, repr(r))
    except Exception as e:
        print(label, type(e).__name__)


SCALARS = {"f8": np.array(2.0) * 2, "i8": np.array(2) * 2, "f4": np.float32(3), "c16": np.array(1j) * 1,
           "bool": np.array(True) & True}
OPS = ("add", "sub", "truediv", "floordiv", "mod", "pow", "eq", "ne", "lt", "le", "gt", "ge", "and_", "or_", "xor",
       "lshift", "rshift")

# with a sequence, as an array's operation
for name, u in SCALARS.items():
    for op in OPS:
        if name == "c16" and op in ("lt", "le", "gt", "ge", "floordiv", "mod"):
            continue
        for seq in ([1, 2], (3, 1), []):
            if op in ("and_", "or_", "xor", "lshift", "rshift") and (name in ("f8", "f4", "c16") or not seq):
                continue
            if name == "bool" and op == "sub":
                continue
            f = getattr(operator, op)
            show(f"{name} {op} {seq}", lambda: f(u, seq))
            show(f"{name} r{op} {seq}", lambda: f(seq, u))
    show(f"{name} == nested", lambda: (u == [[4], [5]]).tolist())
    show(f"{name} + range", lambda: u + range(3))
for u in (np.int64(3), np.uint8(2)):
    show("repetition", lambda: (u * [1, 2], (1, 2) * u, [0] * u))
for u in (np.float64(2), np.float32(2)):
    show("no repetition", lambda: u * [1, 2])
    show("no repetition", lambda: (1, 2) * u)
show("divmod", lambda: divmod(np.float64(7), [2, 3]))

# methods and attributes
METHODS = {"clip": lambda u: u.clip(0, 1), "clip max": lambda u: u.clip(max=1), "squeeze": lambda u: u.squeeze(),
           "conj": lambda u: u.conj(), "conjugate": lambda u: u.conjugate(), "flat": lambda u: list(u.flat),
           "astype": lambda u: u.astype(complex, copy=False), "astype keyword": lambda u: u.astype(dtype="c16", casting="safe"), "real": lambda u: u.real, "imag": lambda u: u.imag,
           "real of real": lambda u: u.real.sum(), "max initial": lambda u: u.max(initial=9),
           "min initial": lambda u: u.min(initial=0), "prod initial": lambda u: u.prod(initial=2),
           "fill": lambda u: u.fill(1), "setflags": lambda u: u.setflags(write=False), "base": lambda u: u.base,
           "flags": lambda u: (u.flags.c_contiguous, u.flags.writeable), "nonzero": lambda u: u.nonzero(),
           "searchsorted": lambda u: u.searchsorted(1), "swapaxes": lambda u: u.swapaxes(0, 1),
           "trace": lambda u: u.trace(), "sort": lambda u: u.sort()}
for name, u in SCALARS.items():
    for label, f in METHODS.items():
        if name == "c16" and "initial" in label or name == "bool" and label in ("clip", "clip max", "max initial", "min initial"):
            continue
        show(f"{name}.{label}", lambda: f(u))

# reductions where the error state raises: one finite value signals nothing
for kw in ({"all": "raise"}, {"over": "raise"}, {"divide": "raise"}, {"under": "raise"}, {"invalid": "raise"}):
    with np.errstate(**kw):
        for name in ("f8", "i8", "f4", "c16"):
            u = SCALARS[name]
            for m in ("sum", "prod", "mean", "std", "var", "cumsum"):
                show(f"{kw} {name}.{m}", lambda: getattr(u, m)())
            if name != "c16":
                show(f"{kw} {name}.round", lambda: (u.round(), u.round(1), np.float64(2.345).round(2)))
        for x in (np.inf, -np.inf, np.nan):
            show(f"{kw} {x}", lambda: [getattr(np.float64(x), m)() for m in ("sum", "prod", "mean", "round")])
        show(f"{kw} dtype", lambda: (np.float64(1.5).sum(dtype=np.float32), np.int64(3).mean(dtype=np.float32)))


# a class with its own operators
class Quantity:
    __array_priority__ = 1000

    def __array_wrap__(self, a, *rest):
        return a


class Plain(Quantity):
    __array_priority__ = -1


for op in ("eq", "ne", "lt", "le", "gt", "ge", "radd", "rsub", "rmul", "rtruediv", "rfloordiv", "rmod", "rpow",
           "rmatmul", "rand", "ror", "rxor", "rlshift", "rrshift", "rdivmod"):
    setattr(Quantity, f"__{op}__", (lambda op: lambda s, o: op)(op))


class ListQuantity(list):
    __array_priority__ = 3


for a in (np.array([1, 2]), np.array(3), np.array([None, 1], dtype=object), np.array([1.5])[0, ...], np.bool_(True)):
    for op in OPS + ("matmul",) + (("iadd", "isub", "imul", "itruediv", "iand") if isinstance(a, np.ndarray) else ()):
        if op == "matmul" and not isinstance(a, np.ndarray):
            continue
        show(f"{np.shape(a)} {op} Quantity", lambda: getattr(operator, op)(a, Quantity()))
    show("list Quantity", lambda: a.__add__(ListQuantity([1])) if isinstance(a, np.ndarray) else None)
    show("divmod Quantity", lambda: divmod(a, Quantity()))
for op in ("add", "sub", "mul", "truediv", "floordiv", "mod", "pow", "and_", "or_", "xor", "lshift", "rshift"):
    show(f"0-d {op} Plain", lambda: getattr(operator, op)(np.array(3), Plain()))


# .flat of an object array of any layout, written
def written(a, k, v):
    a.flat[k] = v
    return a.tolist()


base = [["a", "b"], ["c", "d"]]
MAKE = {"copy of T": lambda: np.array(np.array(base, dtype=object).T), "T": lambda: np.array(base, dtype=object).T,
        "F": lambda: np.array(np.array(base, dtype=object), order="F"),
        "reversed": lambda: np.array(base, dtype=object)[:, ::-1], "str T": lambda: np.array(base).T}
for name, make in MAKE.items():
    for k, v in ((0, "z"), (1, "z"), (-1, "y"), (slice(1, 3), "z"), (slice(0, 2), ["x", "y"])):
        show(f"{name}.flat[{k}] = {v!r}", lambda: written(make(), k, v))
    show(f"{name}.flat read", lambda: [str(x) for x in make().flat])
o = MAKE["T"]()
f = o.flat
o[0, 0] = "new"
f[1] = "y"
print(o.tolist())
o.flags.writeable = False
show("read-only", lambda: written(o, 0, "z"))

# np.float64 and the other types of a 0-d view: a scalar, never the view
for dt in ("f8", "f4", "i8", "i4", "u1", "c16", "?"):
    for ty in (np.float64, np.float32, np.int64, np.int8, np.complex128, np.bool_):
        if dt == "c16" and ty is not np.complex128:
            continue
        a = np.array([1, 2, 3]).astype(dt)
        s = ty(a[0, ...])
        t = ty(a[..., 1])
        s += ty(1)
        print(dt, ty.__name__, type(s).__name__, type(t).__name__, a.tolist())
a = np.array([1., 2., 3.])
total = np.float64(a[0, ...])
for v in a[1:]:
    total += v
print(total, a)

# a 0-d integer view as an axis, a count or an index
m = np.arange(12.).reshape(3, 4)
for dt in ("i8", "i4", "u1"):
    n = np.array([1, 0, 3]).astype(dt)
    one, zero, three = n[0, ...], n[1, ...], n[2, ...]
    for name in ("sum mean std var max min argmax argmin cumsum cumprod sort argsort any all prod median ptp flip nansum "
                 "nanmean nanmax nanstd average count_nonzero diff gradient trapezoid").split():
        show(f"{dt} {name} axis", lambda: getattr(np, name)(m, axis=one))
        if name in ("sum", "mean", "std", "max", "argmax", "cumsum", "any", "prod", "argsort"):
            show(f"{dt} .{name} axis", lambda: getattr(m, name)(one))
    CALLS = {
        "axes": lambda: m.sum((zero, one)), "swapaxes": lambda: np.swapaxes(m, zero, one),
        ".swapaxes": lambda: m.swapaxes(zero, one), "transpose": lambda: m.transpose(one, zero),
        "eye": lambda: np.eye(three), "eye k": lambda: np.eye(three, three, one), "identity": lambda: np.identity(three),
        "pad": lambda: np.pad([1, 2], one), "pad pair": lambda: np.pad([1, 2], (one, three)),
        "pad pairs": lambda: np.pad([[1, 2]], ((one, zero), (zero, one))),
        "array_split": lambda: np.array_split(np.arange(7), three), "split": lambda: np.split(np.arange(6), three),
        "histogram": lambda: np.histogram([1, 2, 3], three), "bins": lambda: np.histogram([1, 2, 3], bins=three),
        "arange": lambda: np.arange(three), "arange 2": lambda: np.arange(one, three),
        "arange 3": lambda: np.arange(zero, three, one), "insert": lambda: np.insert(m, one, 0, axis=one),
        "bincount": lambda: np.bincount([1], minlength=three), "rot90": lambda: np.rot90(m, one),
        "choice": lambda: np.random.RandomState(0).choice(three), "roll": lambda: np.roll(m, one, axis=one),
        "repeat": lambda: np.repeat(m, three, axis=zero), "tri": lambda: np.tri(three), "zeros": lambda: np.zeros(three),
        "reshape": lambda: m.reshape(three, -1), "linspace": lambda: np.linspace(0, 1, three),
        "diag": lambda: np.diag([1, 2], one), "list": lambda: [1, 2, 3][one]}
    if dt != "u1":
        CALLS["tensordot"] = lambda: np.tensordot(m, m.T, one)
    for label, f in CALLS.items():
        if dt == "u1" and "pad" in label:
            continue
        show(f"{dt} {label}", f)
f = np.array([1., 3.])
for label, g in {"axis": lambda: m.sum(f[0, ...]), "eye": lambda: np.eye(f[1, ...]), "arange": lambda: np.arange(f[1, ...]),
                 "bool axis": lambda: np.eye(np.array([1.5])[0, ...])}.items():
    show(f"float {label}", g)

# a 0-d integer view or array as a seed or a rate: the integer it holds
n = np.array([5, 6])
for v in (n[0, ...], np.array(5), np.array(5, dtype="u1")):
    print(np.random.RandomState(v).rand(2), np.random.RandomState(v).poisson(v), np.random.RandomState(1).poisson(v, 4))
    print(np.random.default_rng(1).poisson(v), np.random.default_rng(1).poisson(v, 4))
    np.random.seed(v)
    print(np.random.rand(2), np.random.poisson(v, 3))

# a subclass of a floating scalar built from a 0-d array is of the subclass
class Tagged(np.float64):
    def __new__(cls, x, tag=1):
        o = super().__new__(cls, x)
        o.tag = tag
        return o


class Single(np.float32):
    pass


for v in (np.array(2.5), np.array([2.5, 3])[0, ...], np.array(2), 2.5):
    print(type(Tagged(v, 7)).__name__, Tagged(v, 7).tag, float(Tagged(v, 7)), type(Single(v)).__name__, float(Single(v)))
print(type(Tagged.__mro__[1]([1, 2])).__name__)

# 64-bit integers past 2**53 in a 0-d view, and unsigned wraparound
for dt, x in (("i8", 2**62), ("u8", 2**62), ("u8", 1)):
    w = np.array([x, 1], dtype=dt)[0, ...]
    for label, f in {"+1": lambda: w + 1, "1+": lambda: 1 + w, "-3": lambda: w - np.array(3, dtype=dt), "0-": lambda: 0 - w,
                     "//3": lambda: w // 3, "|5": lambda: w | 5, "*5": lambda: w * 5, "/2": lambda: w / 2}.items():
        show(f"{dt} {x} {label}", f)
n = np.int64(2**53 + 1)
print(n.T, n.nbytes, n.itemsize, n.flags.writeable, n.flags.c_contiguous)

# the square of booleans is an int8
b = np.array([[True, False], [False, True]])
for x in (b, b[0, 0, ...], np.array(True), np.asfortranarray(b)):
    show("bool squared", lambda: x**2)

# scalar methods under a raising error state: a quiet one answers
with np.errstate(all="raise"):
    print(np.float64(1.5).round(25), np.float32(1.25).round(1), np.float64(1e300).sum(initial=1e300))
    print(np.float64(0.0).prod(initial=5.0), np.float32(2).cumsum(), np.float64(2).cumprod(dtype="f4"))
    for f in (lambda: np.float64(1e308).sum(initial=1e308), lambda: np.float32(3e38).round(1),
              lambda: np.float64(1e308).cumsum(dtype="f4"), lambda: np.float64(1e200).prod(initial=1e200)):
        try:
            print(f())
        except (FloatingPointError, NotImplementedError):
            print("no answer")

print(np.float64(2) * range(3), range(3) * np.float64(2), np.int64(2) * range(3), np.int64(2) * [1, 2])
