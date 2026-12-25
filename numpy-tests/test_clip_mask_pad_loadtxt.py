# np.clip's where= mask, np.pad's large constants, np.intersect1d of numbers and text, and np.loadtxt's control
# characters and integers out of range.
import numpy as np


def t(label, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__, str(e)
    print(label, r)


class Mask:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v)


MASKS = {"complex list": [1j, 1j, 1j], "complex zeros": [0j, 1j, 0j], "complex array": np.array([1j, 0, 1]), "int list": [1, 0, 1],
         "int array": np.array([1, 0, 1]), "uint8 array": np.array([1, 0, 1], "u1"), "float array": np.array([1.0, 0, 1]),
         "int scalar": np.int64(1), "0-d int": np.array(1), "0-d bool": np.array(False), "with None": [True, None, False], "None": None,
         "0": 0, "text": "x", "texts": ["a", "", "False"], "nan": [float("nan"), 0.0, -0.0], "large": [2**70, 0, 1], "range": range(3),
         "object of bools": Mask([True, False, True]), "object of ints": Mask([1, 0, 1]), "bools": np.array([True, False, True])}
for name, m in MASKS.items():
    for lo, hi in ((2, 7), (2, None), (None, 7)):
        out = np.full(3, 99)
        t(("clip", name, lo, hi), lambda: np.clip([1, 5, 9], lo, hi, out=out, where=m) is out)
        print("  ", out)
    out = np.full(3, 99)
    t(("method", name), lambda: np.array([1, 5, 9]).clip(2, 7, out=out, where=m) is out)
    print("  ", out)
# the mask is refused before anything else, and out is left as it was
bad = np.array([1, 0, 1])
for a, kw in (([1.5, 2, 3], {}), ([1, 2, 3], {"casting": "zz"}), (["a", "b", "c"], {}), ([1, 2], {})):
    out = np.full(3, 99)
    t(("clip first", a, kw), lambda: np.clip(a, 2, 7, out=out, where=bad, **kw))
    print("  ", out)
# a mask with more axes stretches the result; one that doesn't fit is refused
print(np.clip([1, 5, 9], 2, 7, out=None, where=[[True], [True]]).tolist())
for m in ([True, False], [], [[True], [False]]):
    out = np.full(3, 99)
    try:
        np.clip([1, 5, 9], 2, 7, out=out, where=m)
    except ValueError:
        print("refused", out)

BIG = 2**60 + 1
for dt in ("U20", "U3", float, "f4", complex, bool):
    a = np.array(["z"] if dt in ("U20", "U3") else [1], dt)
    for c in (BIG, -BIG, 2**53 + 1, 2**70, np.int64(BIG), np.uint64(2**63 + 1), [BIG, 1], [[1, BIG]], 5):
        if isinstance(c, int) and c == 2**70 and dt not in ("U20", "U3"):
            continue
        t(("pad", np.dtype(dt).kind, c), lambda: (lambda r: (r.tolist(), r.dtype))(np.pad(a, 1, constant_values=c)))
for c in (BIG, 2**63 + 1, 5, True, 1.5, "ab", [BIG, 1], [BIG, True], (np.int64(5), BIG), [[1, 2]], [[BIG], [7]], [2**63 + 1, -1], None, [1, "a"]):
    r = np.pad(np.array([[1], [2]], object), 1, constant_values=c)
    print("object", c, [(str(getattr(x, "dtype", type(x).__name__)), str(x)) for x in r.ravel().tolist()], r.dtype)
print(np.pad(np.ones((2, 2)), ((1, 0), (0, 2)), constant_values=((BIG, 2), (3, 2**61))).tolist())
print(np.pad(np.array(["z"]), 0, constant_values=BIG).tolist())

PAIRS = [([0.0, -0.0], ["-0.0"]), ([-0.0, 0.0], ["-0.0"]), ([0.0, -0.0], ["0.0"]), ([-0.0], ["-0.0"]), ([0.0], ["0.0", "-0.0"]),
         (["-0.0", "0.0"], [-0.0, 0.0]), ([1, 2, 2, 3], ["2", "3"]), ([1.5, 2], ["1.5"]), ([1, 2], [2.0, 3]), ([True, False], ["True"]),
         ([True, False], [1]), ([1j, 2], ["1j", "2+0j"]), ([float("nan")], ["nan"]), ([1, 1], ["1", "1"]), ([10, 9], ["9", "10"]),
         ([[1, 2], [3, 4]], [2, 4]), ([], ["a"]), ([], [1]), (["b", "a"], ["a", "b"])]
for a, b in PAIRS:
    for unique in (False, True):
        t((a, b, unique), lambda: (lambda r: (r.tolist(), r.dtype))(np.intersect1d(a, b, assume_unique=unique)))
        t(("object", a, b, unique), lambda: (lambda r: (r.tolist(), r.dtype))(np.intersect1d(np.array(a, object), b, assume_unique=unique)))


def load(label, lines, **kw):
    # (what is left of the iterator says how far it was read)
    it = iter(lines)
    t(label, lambda: (lambda r: (r.tolist(), r.dtype))(np.loadtxt(it, **kw)))
    print("   next", next(it, None))


for c, d in ((",", ","), (b",", ","), (",", b","), ([","], ","), ("#", "#"), ("\t", "\t"), (" ", " "), (" ", None), (" ", ","), ("\n", None),
             ("\r", None), (["\n"], None), ([",", "#"], ","), (None, ","), ("#", ",")):
    load((c, d), ["1,2", "3,4"], comments=c, delimiter=d)
    if d is not None or c != " ":
        load((c, d, "one row"), ["1 2"], comments=c, delimiter=d)
for dt in ("u1", "i1", "u2", "i2", "u4", "i4", "u8", "i8", bool):
    for v in ("300", "-1", "256", "255", "128", "-128", "-129", "65536", "2147483648", "-2147483649", "4294967296", "9223372036854775808",
              "-9223372036854775809", "18446744073709551616", "+5", "1.0"):
        if (dt, v) == ("u8", "9223372036854775808"):
            continue
        load((dt, v), ["1 " + v, "3 4"], dtype=dt)
    load((dt, "last column"), ["1 2", "300000000000000000000 3", "3 4"], dtype=dt, usecols=[-1, 0])
load("both", ["1 300 x", "1 2 3"], dtype="u1")
load("columns", ["1 2", "3 300", "4"], dtype="u1")
for c in ("\t", "\x0b", "\u2003", "x"):
    load(("whitespace", c), ["1 2", "3 4"], comments=c)
# (skiprows and the file are checked before the comment)
t("skiprows", lambda: np.loadtxt(["1 2"], comments=" ", skiprows=-1))
try:
    np.loadtxt("no such file.txt", comments=" ")
except Exception as e:
    print("no file", type(e).__name__)

# objects with NaN, in the order NumPy's sort leaves them
nan = float("nan")
for a, b in (([nan, 2, 3], [2, 3]), ([3, 1, 1, 2], [2, 4, 3, 1, nan, 2]), ([1, nan, 0], [0, nan, 1]), ([2.5, nan, 1], [1, 2.5, nan]),
             (["b", "a"], ["a", "c"]), ([(1, 2), (3,)], [(3,), (1, 2)]), ([2**70, 1], [1, 2**70])):
    x, y = np.empty(len(a), object), np.empty(len(b), object)
    x[:], y[:] = a, b
    for unique in (False, True):
        t(("objects", a, b, unique), lambda: np.intersect1d(x, y, assume_unique=unique).tolist())
# a bool among large constants is an integer; single precision is rounded once
print(np.pad(np.array(["1"], "U30"), 1, constant_values=[BIG, True]).tolist())
for c in (2**60 + 2**36 + 1, 2**60 + 2**36, 2**60 + 3 * 2**36, -2**60 - 2**36 - 1, 2**60 + 2**36 - 1, 2**63 + 2**39 + 1):
    print(np.pad(np.array([1], "f4"), 1, constant_values=c).tolist(), np.pad(np.array([1], "c8"), 1, constant_values=[c, 1]).tolist())
for v in ([[2**60 + 2**36 + 1], [1]], [[2**60 + 2**36 + 1, 1]], [[2**60 + 2**36 + 1, 1], [1, 2]]):
    print(np.pad(np.ones((2, 1), "f4"), 1, constant_values=v).tolist())
for x, y in ((["b", "a", "b", ""], ["c", "b", ""]), ([3, 2**70, 1, 3], [2**70, 3, 5]), ([True, 2], [1, 2]), ([], ["a"])):
    r = np.intersect1d(np.array(x, object), np.array(y, object))
    print(r.tolist(), r.dtype, r.shape)
for x, y in ((["b", "a", "b"], ["c", "b"]), ([3, 1, 3], [1, 3, 5]), ([1, 2], [True, True]), ([], ["a"]), (["a"], []), ([1.0, 2], [1, 2])):
    for r in (np.intersect1d(np.array(x, object), y), np.intersect1d(y, np.array(x, object))):
        print(r.tolist(), r.dtype, r.shape)

# NumPy scalars among large constants: the dtype they have together
for c in ((BIG, np.int64(5)), (np.int64(BIG), np.uint64(7)), (np.uint64(BIG), -1), [np.int64(BIG), True], [np.int64(BIG), 1.5], [np.int64(BIG), np.int32(4)],
          [BIG, np.float32(2)], [np.uint64(2**63 + 1), 3], [[np.int64(BIG)], [np.int64(3)]]):
    for dt in ("U30", float, "f4", complex, bool, object):
        r = np.pad(np.array([["1"], ["2"]] if dt == "U30" else [[1], [2]], dt), 1, constant_values=c)
        print("scalars", c, np.dtype(dt).kind, [str(x) for x in r.ravel().tolist()])
# sequences and arrays inside a mask
from collections import deque
import array


class Row:
    def __init__(self, *v):
        self.v = v

    def __len__(self):
        return len(self.v)

    def __getitem__(self, i):
        return self.v[i]


F = np.array([False, True, False])
for name, m in (("flat", [F.flat]), ("deque", deque([False, True, False])), ("deque in a list", [deque([0, 1, 0])]), ("sequence", Row(0, 1, 0)),
                ("sequences", [Row(0, 1, 0)]), ("texts", deque(["a", "", "0"])), ("buffer", [array.array("i", [0, 1, 0])]), ("array", [F, F][:1]),
                ("dict", {0: 1}), ("set", set())):
    out = np.full((1, 3), 99)
    print(name, np.clip([1, 5, 9], 2, 7, out=out, where=m).tolist())
    t(("sum", name), lambda: np.add.reduce(np.ones((1, 3)), axis=None, where=m))
for d in ("U1", object, float):
    print(np.clip([1, 5, 9], 2, 7, where=[np.empty((0, 3), d)]).shape)

# single values that look like sequences, and sequences that look like mappings
import enum
import types


class I(enum.IntEnum):
    Z = 0
    O = 1


class G(enum.Flag):
    A = 1
    B = 2


class Num(int):
    def __len__(self):
        return 3

    def __getitem__(self, i):
        return [1, 1, 1][i]


class Map:
    def __len__(self):
        return 3

    def __getitem__(self, i):
        raise KeyError(i)


class Zero:
    def __array__(self, dtype=None, copy=None):
        return np.array(0)


class Neg(Row):
    def __len__(self):
        return -1


def objects(*v):
    a = np.empty(len(v), object)
    for i, x in enumerate(v):
        a[i] = x
    return a


ONES = np.array([[1.0, 2.0, 4.0]])
for name, m in (("IntEnum", [I.Z, I.O, I.O]), ("Flag", [G.A, G(0), G.B]), ("int subclass", Num(0)), ("int subclasses", [Num(0), Num(1), 0]),
                ("objects", [objects(deque([1]), deque([0]), deque())]), ("objects flat", [objects(deque([1]), deque(), [0]).flat]),
                ("mappingproxy", types.MappingProxyType({0: 0, 1: 1})), ("mappingproxies", [types.MappingProxyType({0: 0}), types.MappingProxyType({}), 1]),
                ("KeyError", Map()), ("0-d __array__", [Zero(), 0, 1]), ("texts", [np.array(["a", "", "b"])]), ("dicts", [{}, {1: 2}, {}])):
    t(("sum", name), lambda: np.add.reduce(ONES, axis=None, where=m))
    out = np.full((1, 3), 99.0)
    t(("clip", name), lambda: np.clip(ONES, 2, 3, out=out, where=m).tolist())
try:
    np.add.reduce(ONES, axis=None, where=Neg(1, 0, 1))
except ValueError:
    print("negative length refused")
try:
    np.clip(ONES, 2, 3, out=np.zeros((1, 3)), where=I)
except ValueError:
    print("an Enum class is a sequence of its two members")
import array as arrays
for c in "bHld":
    for f in (lambda: np.clip(ONES, 2, 3, out=np.zeros((1, 3)), where=arrays.array(c, [1, 0, 1])),
              lambda: np.add.reduce(ONES, axis=None, where=arrays.array(c, [1, 0, 1]))):
        try:
            f()
        except TypeError as e:
            print(c, e)
    t(("array.array in a list", c), lambda: np.add.reduce(ONES, axis=None, where=[arrays.array(c, [1, 0, 1])]))


class Odd:
    """a sequence by its methods, whose length can't be had: one value, by its own truth"""

    def __init__(self, n, truth):
        self.n = n
        self.truth = truth

    def __bool__(self):
        return self.truth

    def __getitem__(self, i):
        return [1, 0, 1][i]

    def __len__(self):
        if isinstance(self.n, type):
            raise self.n("no length")
        return self.n


for n in (TypeError, ValueError, RuntimeError, NotImplementedError, AttributeError, KeyError, 10**30, -1, 2.5, None):
    t(("no length", str(n)), lambda: np.add.reduce(ONES, axis=None, where=[Odd(n, True), Odd(n, False), True]))
    out = np.full((1, 3), 99.0)
    t(("clip, no length", str(n)), lambda: np.clip(ONES, 2, 3, out=out, where=[Odd(n, False), Odd(n, True), True]).tolist())
loop = deque([1, 0])
loop.append(loop)
try:
    np.add.reduce(ONES, axis=None, where=loop)
except ValueError:
    print("a deque that holds itself refused")


class Sub(arrays.array):
    pass


t("a subclass of array.array", lambda: np.add.reduce(ONES, axis=None, where=Sub("b", [1, 0, 1])))


class NoArray:
    def __array__(self, dtype=None, copy=None):
        raise NotImplementedError("no array")


t("an __array__ that raises", lambda: np.add.reduce(ONES, axis=None, where=NoArray()))
