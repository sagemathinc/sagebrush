# a @= b and np.matmul(a, b, out=a) as NumPy's: the product written into a's own buffer, so a is kept and every view
# of a sees it (#14708, found by the NumPy differential fuzzer, #14608); an operand sharing a's memory read whole before
# a is written; refused before anything is written where NumPy refuses, in its order and words (read-only, no loop,
# same_kind casting, too few dimensions, a 1-D right operand of @=, core dimensions, then the loop dimensions)
import numpy as np


def show(label, f):
    try:
        r = f()
        res = "ok " + repr(r)
    except Exception as e:
        res = "%s (TypeError: %s): %s" % (type(e).__name__, isinstance(e, TypeError), e)
    print(label, "->", res)


def seq(shape, dt=np.int64):
    return (np.arange(int(np.prod(shape))) % 7 + 1).astype(dt).reshape(shape)


def imatmul(a, b):
    # (a @= b, reporting whether a was kept, a's values and dtype and a view's values)
    a0, v = a, a.T
    a @= b
    return (a is a0, a.dtype.name, a.tolist(), v.tolist())


def into(a, b):
    # (np.matmul(a, b, out=a), reporting whether out came back, and a's values)
    r = np.matmul(a, b, out=a)
    return (r is a, a.dtype.name, a.tolist())


def snap(f, a):
    # (an error's text, and a after it: untouched)
    show("  ", f)
    print("     a after:", a.tolist())


print("== the fuzzer's witness: a view of a sees a @= m")
a = np.array([[1, 2], [3, 4]])
b = a.T
a0 = a
a @= np.array([[0, 1], [1, 0]])
print(b.tolist(), a.tolist(), a is a0)

print("== views of every kind see it")
base = seq((4, 3))
a = base[:2]
a @= seq((3, 3))
print("rows view:", base.tolist())
base = seq((4, 3))
a = base[::2]
a @= seq((3, 3))
print("strided rows:", base.tolist())
base = seq((2, 2))
a = base[:, ::-1]
a @= seq((2, 2))
print("reversed columns:", base.tolist())
base = seq((3, 3), float)
a = base.T
a @= seq((3, 3), float) / 2
print("transposed:", base.tolist())
base = seq((2, 3, 3))
a = base[1]
a @= seq((3, 3))
print("one batch:", base.tolist())
flat = np.zeros(8)
a = flat.reshape(2, 2, 2)
a[...] = seq((2, 2, 2))
a @= seq((2, 2), float)
print("reshaped buffer:", flat.tolist())

print("== an operand sharing a's memory: read whole first")
for label, f in [
    ("a @= a", lambda a: a.__imatmul__(a)),
    ("a @= a.T", lambda a: a.__imatmul__(a.T)),
    ("a @= a[::-1]", lambda a: a.__imatmul__(a[::-1])),
    ("a @= a[:, ::-1]", lambda a: a.__imatmul__(a[:, ::-1])),
    ("matmul(a, a, out=a)", lambda a: np.matmul(a, a, out=a)),
    ("matmul(a.T, a, out=a)", lambda a: np.matmul(a.T, a, out=a)),
    ("matmul(a, a.T, out=a.T)", lambda a: np.matmul(a, a.T, out=a.T)),
]:
    for dt in (np.int64, np.float64, np.complex128):
        a = seq((3, 3), dt) * (1 if dt != np.complex128 else 1 + 1j)
        r = f(a)
        print(label, np.dtype(dt).name, r is a or r.base is a, a.tolist())
base = seq((3, 3), float)
a = base[:2]
a @= base
print("rows of a's base:", base.tolist())

print("== shapes: the result's must be a's")
for sa, sb in [((2, 3), (3, 3)), ((3, 2), (2, 2)), ((2, 3), (3, 2)), ((2, 2), (2, 3)), ((2, 3), (2, 2)), ((2, 2), (3, 3)),
               ((1, 1), (1, 1)), ((2, 1), (1, 1)), ((0, 2), (2, 2)), ((2, 0), (0, 0)), ((2, 0), (3, 0)), ((2, 3), (3, 0))]:
    show("%s @= %s" % (sa, sb), lambda: imatmul(seq(sa), seq(sb)))

print("== 1-D operands")
for sa, sb in [((2,), (2, 2)), ((2,), (2, 3)), ((3,), (3, 2)), ((2,), (3, 2)), ((2,), (1, 2, 2)), ((2,), (3, 2, 2)),
               ((2, 2), (2,)), ((2,), (2,)), ((2, 2), (3,)), ((0,), (0, 0)), ((3,), (2, 1, 3, 3))]:
    show("%s @= %s" % (sa, sb), lambda: imatmul(seq(sa), seq(sb)))
show("1-D @= list of lists", lambda: imatmul(seq((2,)), [[0, 1], [1, 0]]))
show("2-D @= list", lambda: imatmul(seq((2, 2)), [1, 2]))
show("matmul(2-D, 1-D, out=a)", lambda: into(seq((2, 2)), seq((2,))))
show("matmul(1-D, 1-D, out=a)", lambda: into(seq((3,)), seq((3,))))
show("matmul(3-D, 1-D, out=a)", lambda: into(seq((2, 2, 2)), seq((2,))))
show("matmul(1-D, 2-D, out=a)", lambda: into(seq((2,)), seq((2, 2))))

print("== no dimensions")
show("0-d @= 2-D", lambda: imatmul(np.array(3), seq((2, 2))))
show("0-d @= 1-D", lambda: imatmul(np.array(3), seq((2,))))
show("2-D @= 3", lambda: imatmul(seq((2, 2)), 3))
show("1-D @= 0-d", lambda: imatmul(seq((2,)), np.array(3)))
show("0-d int @= 2-D float", lambda: imatmul(np.array(3), seq((2, 2), float)))

print("== batch dimensions")
for sa, sb in [((2, 2, 2), (2, 2)), ((3, 2, 2), (1, 2, 2)), ((3, 1, 2), (2, 2)), ((2, 3, 2, 2), (3, 2, 2)),
               ((2, 2), (3, 2, 2)), ((2, 2), (1, 1, 2, 2)), ((1, 2, 2), (3, 2, 2)), ((2, 2, 2), (3, 2, 2)),
               ((3, 2, 2), (4, 3, 2, 2)), ((1, 2, 2), (4, 3, 2, 2)), ((2, 1, 2, 2), (3, 2, 2)),
               ((2, 1, 2, 2), (4, 3, 2, 2)), ((4, 1, 2, 3), (2, 3, 3)), ((4, 1, 2, 3), (2, 1, 3, 3)),
               ((5, 1, 1, 2, 2), (3, 4, 2, 2)), ((1, 5, 1, 2, 2), (3, 1, 4, 2, 2)), ((0, 2, 2), (3, 2, 2)),
               ((1, 2, 2), (0, 2, 2)), ((2, 2), (0, 2, 2)), ((0, 2, 2), (1, 2, 2)), ((2, 3), (2, 3, 3)),
               ((2, 2, 2), (2, 3)), ((2, 2, 3), (3, 2))]:
    show("%s @= %s" % (sa, sb), lambda: imatmul(seq(sa), seq(sb)))

print("== np.matmul's out=: broadcast up to out, never out to the loop")
for sx, sy, so in [((2, 2), (2, 2), (3, 2, 2)), ((2, 2), (2,), (3, 2)), ((2,), (2,), (2, 3)), ((2, 2), (2, 2), (2,)),
                   ((2, 2), (2, 2), ()), ((3, 2, 2), (2, 2), (1, 2, 2)), ((3, 2, 2), (4, 2, 2), (2, 2)),
                   ((2,), (4, 2, 2), (3, 2)), ((3, 2, 2), (2,), (2, 2)), ((2, 2), (4, 2, 2), (3, 2, 2)),
                   ((3, 2, 2), (2, 2), (4, 2, 2)), ((2, 2), (2, 2), (4, 3, 2)), ((2, 2), (2, 2), (2, 3)),
                   ((1, 2), (2, 2), (2,)), ((2, 2), (4, 2, 2), (2,))]:
    o = np.zeros(so, np.int64)
    show("matmul %s %s out %s" % (sx, sy, so), lambda: (np.matmul(seq(sx), seq(sy), out=o) is o, o.tolist()))
o = np.zeros((2, 2), np.int64)
show("out a tuple of one", lambda: (np.matmul(seq((2, 2)), seq((2, 2)), out=(o,)) is o, o.tolist()))
show("out a list", lambda: np.matmul(seq((2, 2)), seq((2, 2)), out=[[0, 0], [0, 0]]))

print("== dtypes: the loop's, cast into a's under same_kind")
dts = [np.bool_, np.int8, np.int32, np.int64, np.uint8, np.uint64, np.float32, np.float64, np.complex64, np.complex128]
for da in dts:
    for db in dts:
        a = seq((2, 2), da)
        b = seq((2, 2), db)
        show("%s @= %s" % (np.dtype(da).name, np.dtype(db).name), lambda: imatmul(a, b))
show("int8 wraps", lambda: imatmul(np.full((2, 2), 100, np.int8), np.full((2, 2), 100, np.int8)))
show("int8 @= int16: int16's sums, cast", lambda: imatmul(np.full((2, 2), 100, np.int8), np.full((2, 2), 100, np.int16)))
show("float @= complex list", lambda: imatmul(seq((2, 2), float), [[1j, 0], [0, 1]]))
show("int @= float list", lambda: imatmul(seq((2, 2)), [[0.5, 0], [0, 1]]))
show("int8 @= int list", lambda: imatmul(seq((2, 2), np.int8), [[0, 1], [1, 0]]))
show("nan and inf", lambda: imatmul(np.array([[np.nan, 1.0], [2.0, np.inf]]), np.array([[0.0, 1.0], [1.0, 0.0]])))
show("int @= str", lambda: imatmul(seq((2, 2)), np.array([["ab", "c"], ["d", "e"]])))
show("int @= object", lambda: imatmul(seq((2, 2)), np.array([[1, 2], [3, None]], dtype=object)))
show("str 1-D", lambda: imatmul(seq((2, 2)), np.array(["a", "b"])))
show("int @= None", lambda: imatmul(seq((2, 2)), None))
show("matmul out int <- float", lambda: np.matmul(seq((2, 2), float), seq((2, 2)), out=seq((2, 2))))

print("== layouts of a: F order, strided, reversed, transposed")
for label, mk in [("C", lambda s: seq(s, float)), ("F", lambda s: np.asfortranarray(seq(s, float))),
                  ("strided", lambda s: np.zeros((s[0] * 2,) + s[1:])[::2]),
                  ("reversed", lambda s: seq(s, float)[::-1, ::-1]),
                  ("transposed", lambda s: np.ascontiguousarray(seq(s[::-1], float)).T)]:
    for sa, sb in [((3, 2), (2, 2)), ((2, 3), (3, 3))]:
        a = mk(sa)
        a[...] = seq(sa, float)
        f = (a.flags.c_contiguous, a.flags.f_contiguous)
        r = imatmul(a, seq(sb, float) + 0.5)
        print(label, sa, sb, r, (a.flags.c_contiguous, a.flags.f_contiguous) == f)
for label, mk in [("F", lambda s: np.asfortranarray(seq(s))), ("transposed", lambda s: seq(s[::-1]).transpose(2, 1, 0))]:
    a = mk((2, 3, 3))
    a[...] = seq((2, 3, 3))
    print(label, "batch", imatmul(a, seq((3, 3))))

print("== refused before anything is written, in NumPy's order")
a = seq((2, 2))
a.setflags(write=False)
snap(lambda: a.__imatmul__(seq((2, 2), float)), a)
snap(lambda: a.__imatmul__(seq((3, 3))), a)
snap(lambda: np.matmul(seq((2, 2)), seq((2, 2)), out=a), a)
a = seq((2, 3))
snap(lambda: a.__imatmul__(seq((3, 2), float)), a)
snap(lambda: a.__imatmul__(seq((2, 2), float)), a)
snap(lambda: a.__imatmul__(seq((3,), float)), a)
snap(lambda: a.__imatmul__(seq((3, 2))), a)
snap(lambda: a.__imatmul__(seq((2, 2))), a)
snap(lambda: a.__imatmul__(seq((4, 3, 3))), a)
a = seq((2, 2), np.uint8)
snap(lambda: a.__imatmul__(seq((2, 2))), a)
a = seq((2, 2, 2))
snap(lambda: a.__imatmul__(seq((3, 2, 2))), a)

print("== a sweep: a @= b against a @ b, shapes, dtypes and layouts")
rng = np.random.default_rng(14708)
count = 0
for sa, sb in [((2, 2), (2, 2)), ((3, 2), (2, 2)), ((2, 4), (4, 4)), ((2, 3, 3), (3, 3)), ((2, 2, 3), (1, 3, 3)),
               ((4,), (4, 4)), ((1, 3), (3, 3)), ((3, 1), (1, 1))]:
    for dt in (np.int64, np.int32, np.float64, np.float32, np.complex128):
        for lay in ("C", "F", "T"):
            x = rng.integers(-5, 6, sa).astype(dt)
            if dt == np.complex128:
                x = x + 1j * rng.integers(-5, 6, sa)
            y = rng.integers(-5, 6, sb).astype(dt)
            a = x.copy() if lay == "C" else np.asfortranarray(x) if lay == "F" else np.ascontiguousarray(x.T).T
            v = a[...]
            want = x @ y
            a @= y
            ok = a.dtype == x.dtype and np.array_equal(a, want.astype(x.dtype)) and np.array_equal(v, a)
            count += ok
            if not ok:
                print("differs:", sa, sb, np.dtype(dt).name, lay, a.tolist(), want.tolist())
print("agreed:", count)

print("== Codex review of da4d4aac: an operand of higher __array_priority__ is deferred to, a rebinding a @ b")


class Reflected(list):
    __array_priority__ = 100

    def __rmatmul__(self, left):
        return left @ np.asarray(self)


def rebound(x, a=None):
    # (a @= x: a's values, the original's, and whether a was kept)
    a = v = np.array([[2]]) if a is None else a
    a @= x
    return (a.tolist(), v.tolist(), a is v)


show("priority 100, __rmatmul__", lambda: rebound(Reflected([[3]])))
show("priority 0.5", lambda: rebound(type("P", (Reflected,), {"__array_priority__": 0.5})([[3]])))
show("priority 0: written in place", lambda: rebound(type("P", (Reflected,), {"__array_priority__": 0})([[3]])))
show("priority -1: written in place", lambda: rebound(type("P", (Reflected,), {"__array_priority__": -1})([[3]])))
show("priority a str: written in place", lambda: rebound(type("P", (Reflected,), {"__array_priority__": "x"})([[3]])))
ro = np.array([[2]])
ro.setflags(write=False)
show("priority 100, read-only a: deferred first", lambda: rebound(Reflected([[3]]), ro))


class NoUfunc(list):
    __array_ufunc__ = None


show("__array_ufunc__ = None", lambda: rebound(NoUfunc([[3]])))
show("__array_ufunc__ = None, priority 100, __rmatmul__",
     lambda: rebound(type("N", (Reflected,), {"__array_ufunc__": None})([[3]])))
show("__array_ufunc__ = None, mismatched shape", lambda: rebound(NoUfunc([1, 2, 3])))
ro = np.array([[2]])
ro.setflags(write=False)
show("__array_ufunc__ = None, read-only a", lambda: rebound(NoUfunc([[3]]), ro))
inst = list.__new__(type("I", (list,), {}))
inst.extend([[3]])
inst.__array_ufunc__ = None
show("__array_ufunc__ = None on the instance only: written in place", lambda: rebound(inst))

print("== Codex review of da4d4aac: a positional out tuple refused, nothing written")
o = np.zeros((1, 1), np.int64)
show("matmul(x, y, (o,))", lambda: np.matmul([[2]], [[2]], (o,)))
print("     o after:", o.tolist())
show("matmul(x, y, (None,))", lambda: np.matmul([[2]], [[2]], (None,)))
show("matmul(x, y, (o, o))", lambda: np.matmul([[2]], [[2]], (o, o)))
show("matmul(x, y, None)", lambda: np.matmul([[2]], [[2]], None).tolist())
show("matmul(x, y, out=(o,))", lambda: (np.matmul([[2]], [[2]], out=(o,)) is o, o.tolist()))

print("== Codex review of da4d4aac: floating-point errors under errstate, raised before a is written")


def fpe(f, a, **state):
    v = a
    with np.errstate(**state):
        show("  ", lambda: f(a))
    print("     a after:", v.tolist())


fpe(lambda a: a.__imatmul__(a), np.array([[1e200]]), over="raise")
fpe(lambda a: a.__imatmul__(np.array([[1e200]])), np.array([[1e200]]), over="raise")
fpe(lambda a: a.__imatmul__(a.T), np.array([[1e200, 1.0], [1.0, 1.0]]), over="raise")
fpe(lambda a: a.__imatmul__(a), np.array([[3e38]], np.float32), over="raise")
fpe(lambda a: a.__imatmul__(a), np.array([[1e200 + 1e200j]]), over="raise")
fpe(lambda a: a.__imatmul__(a), np.array([[1e200 + 1e200j]]), over="ignore", invalid="raise")
fpe(lambda a: a.__imatmul__(np.full((2, 2), 1e200)),
    np.array([[1e200, -1e200]]), over="ignore", invalid="raise")
fpe(lambda a: np.matmul(a, a, out=a), np.array([[1e200]]), over="raise")
fpe(lambda a: a.__imatmul__(a), np.array([[1e200]]), over="ignore")
fpe(lambda a: a.__imatmul__(a), np.array([[1e100]]), over="raise")
fpe(lambda a: a.__imatmul__(np.array([[2.0]])), np.array([[np.inf]]), all="raise")
fpe(lambda a: a.__imatmul__(a), np.array([[2 ** 62]]), all="raise")
import warnings
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    a = v = np.array([[1e200]])
    a @= a
    print("warned:", [str(w.message) for w in caught], a is v, v.tolist())

print("== Codex review of da4d4aac: __imatmul__'s operand positional only")
a = np.array([[2]])
show("a.__imatmul__(other=a)", lambda: a.__imatmul__(other=a))
show("a.__imatmul__(a, x=1)", lambda: a.__imatmul__(a, x=1))
show("a.__imatmul__()", lambda: a.__imatmul__())
show("a.__imatmul__(a, a)", lambda: a.__imatmul__(a, a))
print("     a after:", a.tolist())

print("== one a @= b path: rows on which the runtime's __imatmul__ and a lib-level override (#14735's) disagree")


class Counted:
    # (an __array__ object counting its conversions: NumPy converts @='s operand once)
    def __init__(self, v):
        self.v, self.calls = v, 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array(self.v)


c = Counted([[1, 2], [3, 4]])
show("Counted @=: converted once", lambda: (imatmul(seq((2, 2)), c), c.calls))
c = Counted([[3]])
show("Counted 1x1 @=: converted once", lambda: (imatmul(np.array([[2]]), c), c.calls))


class StrPriority(list):
    # (__array_priority__ a string: not a number, so no deference: written in place)
    __array_priority__ = "9"

    def __rmatmul__(self, left):
        return "rmatmul"


show("priority '9' (a str), __rmatmul__", lambda: rebound(StrPriority([[3]])))


class PriorityNoArray:
    # (priority 100 and __rmatmul__, not a sequence and no __array__: NumPy defers to __rmatmul__)
    __array_priority__ = 100

    def __rmatmul__(self, left):
        return np.array([[7]])


show("priority 100, not convertible, __rmatmul__", lambda: rebound(PriorityNoArray()))
show("memoryview of bytes (1-D uint8)", lambda: imatmul(seq((2, 2)), memoryview(b"\x01\x02")))
show("memoryview of bytes, bool a: uint8 not same_kind", lambda: imatmul(np.ones((2, 2), bool), memoryview(b"\x01\x02")))
show("str a @= str: no loop", lambda: imatmul(np.array([["a"]]), np.array([["b"]])))


# Matmul overrides win over both priority and conversion, including on a list subclass.
class Override:
    __array_priority__ = 100

    def __array__(self, dtype=None, copy=None):
        raise AssertionError("converted before override")

    def __array_ufunc__(self, uf, method, *xs, **kw):
        return (uf is np.matmul, method, xs[0] is self, sorted(kw), kw.get("axes"),
                kw.get("out", (None,))[0] is xs[0])


class OverrideList(list, Override):
    pass


def overridden(a, b):
    alias = a
    a @= b
    return a, alias.tolist()


for cls in (Override, OverrideList):
    show(cls.__name__ + " @", lambda: np.array([[2]]) @ cls())
    show(cls.__name__ + " reflected", lambda: cls() @ np.array([[2]]))
    show(cls.__name__ + " vector @=", lambda: overridden(np.array([2]), cls()))
    show(cls.__name__ + " matrix @=", lambda: overridden(np.array([[2]]), cls()))

show("priority list slot", lambda: np.array([[2]]).__matmul__(Reflected([[3]])) is NotImplemented)
show("0-d left", lambda: np.array(2) @ [[3]])
show("0-d right", lambda: [[3]] @ np.array(2))
