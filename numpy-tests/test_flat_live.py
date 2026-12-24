"""Live flatiter reads and writes against NumPy 2.5.1."""
import operator
import sys
import numpy as np

sys.tracebacklimit = 0
mask = np.array([True, False, False, True, True, False])


def sample(layout, dtype, readonly, values):
    if layout == "T":
        a = np.zeros((3, 2), dtype).T
    elif layout == "reverse":
        a = np.zeros((2, 3), dtype)[:, ::-1]
    elif layout == "stride":
        a = np.zeros((4, 7), dtype)[::-2, 5::-2]
    else:
        a = np.zeros((2, 3), dtype, order=layout)
    alias = a.view()
    if readonly:
        a.flags.writeable = False
    f = a.flat
    alias[:] = np.array(values, dtype).reshape(2, 3)
    return a, alias, f


def run(layout, dtype, readonly, values, delta, op):
    a, alias, f = sample(layout, dtype, readonly, values)
    result = None
    if op == "read":
        result = (str(f[0]), str(f[-1]), f[1:5:2].tolist(), f[mask].tolist(),
                  f[[4, -1, 0, 4]].tolist(), f[...].tolist())
    elif op == "iterate":
        result = [iter(f) is f, len(f), f.index, f.coords, str(next(f)), f.index, f.coords]
        alias[0, 1] = values[0]
        for x in f:
            result.append((str(x), f.index, f.coords))
        result.append((next(f, None), len(f)))
    elif op == "convert":
        next(f)
        arr, copied = np.asarray(f), f.copy()
        alias[0, 0] = values[1]
        result = (f.base is a, arr.tolist(), arr.flags.writeable, arr.flags.owndata,
                  copied.tolist(), copied.flags.writeable, copied.flags.owndata, f.index, f.coords)
    else:
        try:
            if op == "add":
                f[0] += delta
            elif op == "set":
                f[-2] = values[1]
            elif op == "slice":
                f[::-2] = values[:2]
            elif op == "mask":
                f[mask] = values[1]
            elif op == "fancy":
                f.__setitem__([5, 1, 5], values[:3])
            elif op == "all":
                f[...] = values[::-1]
            elif op == "attribute":
                a.flat = values[1:3]
            result = (f.index, f.coords)
        except Exception as e:
            result = (type(e).__name__, str(e))
    print(result, a.tolist(), f[:].tolist())


for layout in ("F", "T", "stride", "C"):
    for dtype, values, delta in (
        ("i8", [10, 20, 30, 40, 50, 60], 1),
        ("f4", [1.5, 2, 3, 4, 5, 6], 0.5),
        ("?", [True, False, True, False, True, False], False),
        ("c16", [1+2j, 3j, 4, 5, 6, 7-1j], 2j),
        ("U3", ["x", "y", "zz", "u", "v", "w"], "!"),
        ("O", [10, "b", None, 4, 5, 6], 1),
    ):
        for readonly in (False, True):
            for op in ("read", "iterate", "convert", "add", "set", "slice", "mask", "fancy", "all", "attribute"):
                print(layout, dtype, readonly, op, end=" ")
                try:
                    run(layout, dtype, readonly, values, delta, op)
                except Exception as e:
                    print(type(e).__name__, str(e))


try:
    a = np.array([[1, 2], [3, 4]], order="F")
    f = a.flat
    a *= 10
    f[0] += 1
    print("augmented", a.tolist(), int(f[0]))
    a[1, 0] = 90
    f[1:3] += 2
    print("slice add", a.tolist(), f[1:3].tolist())
except Exception as e:
    print(type(e).__name__, str(e))


# A flat iterator on a higher-rank view rolls its coordinates over at the end.
try:
    a = np.arange(12).reshape(2, 2, 3).transpose(2, 0, 1)[:, ::-1]
    f = a.flat
    a *= 2
    print("3d", [(int(x), f.index, f.coords) for x in f], a.tolist())
    a[0, 0, 0] = 77
    print("gather", f[np.array([[0, 2], [4, -1]])].tolist(), f.index, f.coords, a.tolist())
    a[0, 0, 0] = 80
    f[::-1] = a
    print("overlap", a.tolist(), f[:].tolist())
except Exception as e:
    print(type(e).__name__, str(e))


for key in ([True, False], np.array([True]), np.array([0.5]), 6, (0, 1), None):
    try:
        a = np.arange(6).reshape(2, 3).T
        f = a.flat
        a *= 10
        next(f)
        try:
            print(f[key])
        except Exception as e:
            print(type(e).__name__, str(e), f.index, f.coords, a.tolist(), int(f[1]))
    except Exception as e:
        print(type(e).__name__, str(e))


for dtype in ("i8", "?", "U2", "O"):
    try:
        a = np.zeros((2, 2), dtype, order="F")
        f = a.flat
        a[0, 1] = 1
        try:
            f[1] = [2]
        except Exception as e:
            print(type(e).__name__, str(e))
        print("single", str(f[1]), a.tolist())
    except Exception as e:
        print(type(e).__name__, str(e))


# Each comparison sees the whole live iterator, even after next(). Use
# the mask for assignment before inspecting it to catch scalar fallbacks.
for layout in ("C", "F", "T", "reverse", "stride"):
    for dtype, values in (
        ("i8", [2, 1, 2, 3, 0, 4]),
        ("f4", [1.5, 2, -1, 4, 1.5, 0]),
        ("?", [True, False, True, False, False, True]),
        ("c16", [1+2j, 1+1j, 1+3j, 4, 1+2j, -1j]),
        ("U3", ["b", "a", "bc", "c", "b", "aa"]),
        ("O", [2, 1, 2, 3, 0, 4]),
    ):
        for op in (operator.eq, operator.ne, operator.lt, operator.le, operator.gt, operator.ge):
            for kind in ("scalar", "list", "array", "flat"):
                print(layout, dtype, op.__name__, kind, end=" ")
                try:
                    a, alias, f = sample(layout, dtype, False, values)
                    next(f)
                    other = values[0]
                    if kind == "list":
                        other = values[::-1]
                    elif kind == "array":
                        other = np.array(values[::-1], dtype)
                    elif kind == "flat":
                        other = alias[:, ::-1].flat
                        next(other)
                    m = op(f, other)
                    a.flat[m] = values[1]
                    print(m.tolist(), a.tolist(), f.index, other.index if kind == "flat" else None)
                except Exception as e:
                    print(type(e).__name__, str(e))


try:
    a = np.array([2, 1, 2, 3])
    a.flat[a.flat != 2] = 0
    print("ne", a.tolist())
    a = np.array([2, 1, 2, 3])
    a.flat[a.flat == 2] = 9
    print("eq", a.tolist(), (np.arange(3).flat > 1).tolist())
    f = np.arange(3).flat
    print("reflected", (1 < f).tolist(), ([1, 1, 1] < f).tolist(),
          (np.array([[1], [2]]) < f).tolist(), (f == f).tolist())
    print("mixed", operator.eq(f, None).tolist(), (f == {}).tolist(), np.equal(f, None).tolist(), (f != [None, 1, 2]).tolist(),
          (np.array(["a", "b"]) == np.array(["b", "b"]).flat).tolist())
    print("empty", (np.arange(0).flat >= 0).tolist(), (np.array(2).flat == 2).tolist())
    print("objects", operator.eq(np.array([1, None, "x"], "O").flat, None).tolist())
    print("complex", (np.array([0.1+0.1j], "c8").flat == 0.1+0.1j).tolist(),
          (np.array([complex(0, np.nan)]).flat < 1).tolist())
except Exception as e:
    print(type(e).__name__, str(e))


try:
    f = np.arange(4)[::-1].flat
    f[[2]] = 9
    print("seek", f.index, f.coords, int(next(f)), f.coords, f[:].tolist(), f.coords)
    a = np.arange(6)
    f = a.flat
    next(f)
    a.shape = (2, 3)
    print("shape", int(next(f)), f.coords)
except Exception as e:
    print(type(e).__name__, str(e))


try:
    f = np.arange(4).reshape(2, 2).T.flat
    print("protocol", bool(f), bool(np.arange(0).flat), bool(np.arange(1).flat),
          2 in f, f.index, repr(f).split(" at ")[0], f.__hash__ is None)
    print("dtype", f.__array__(np.float32, False).dtype, np.asarray(f, dtype=np.float32).dtype)
    print("arithmetic", (f + np.int64(2)).tolist(), (np.float64(2) - f).tolist(),
          (f + np.arange(4)).tolist(), np.add(f, 1).tolist(), f.index)
    print("divmod", [x.tolist() for x in divmod(f, np.array([1, 2, 3, 4]))])
    for call in (hash, reversed, lambda f: f + 1, lambda f: np.asarray(f, dtype=float, copy=False)):
        try:
            print(call(f))
        except Exception as e:
            print(type(e).__name__, str(e))
except Exception as e:
    print(type(e).__name__, str(e))


# An imaginary NaN only signals invalid when the real parts tie.
try:
    with np.errstate(invalid="raise"):
        f = np.array([complex(1, np.nan), 2j]).flat
        print("ordered", (f < 2).tolist(),
              np.less(f, 1, where=np.array([False, True]), out=np.zeros(2, bool)).tolist())
        print(f < 1)
except Exception as e:
    print(type(e).__name__, str(e))
