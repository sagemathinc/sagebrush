# Setting through an index, as NumPy 2 does it (B74): a Python int checked against an integer dtype (OverflowError,
# the destination kept); one element set by a full integer index packs the value as one scalar (a list into bool is
# its truth, into a number dtype refused); an object element is the value itself; a 0-d boolean index; NumPy's
# errors where a value doesn't fit the index
import warnings

import numpy as np

warnings.simplefilter("ignore")


def show(a):
    return a.tolist() if isinstance(a, np.ndarray) else a


def setp(label, a, k, v):
    try:
        a[k] = v
        print(label, repr(k), repr(v), "->", show(a))
    except Exception as e:
        print(label, repr(k), repr(v), "!!", type(e).__name__, e, show(a))


# (a Python int, alone or in a sequence, out of an integer dtype's range: NumPy's OverflowError, the array kept; a
# NumPy integer cast into an unsigned dtype, checked into a signed one; floats by int())
ints = [-1, 128, 256, 2 ** 31, 2 ** 63, 2 ** 64, -2 ** 63 - 1, 1.5, -1.5, 300.0, True, np.int64(-1), np.int64(300), np.int16(-200),
        np.uint32(2 ** 31), np.float64(300.0), np.float64(-1.0), np.array(300), np.array(-1)]
for dt in ["uint8", "int8", "int16", "uint16", "int32", "uint32", "int64", "uint64", "bool", "float32"]:
    # (uint64 past 2**53 isn't supported: only Python values into it)
    for v in ints if dt != "uint64" else ints[:11]:
        for k in [0, slice(None), [0], np.array([True, False])]:
            setp(dt, np.array([9, 8], dtype=dt), k, v)
for v in [[-1, 2], [1, 300], [300, 1], [300], [-1], [1.5, 300], [2, 300.0], (2, 300), [np.int64(-1), 2], [np.int64(300), 2], [True, 2]]:
    for k in [slice(None), slice(0, 1), [0, 1], np.array([True, True])]:
        setp("u8", np.array([9, 8], dtype="uint8"), k, v)
for k in [slice(None), (slice(None), slice(None)), Ellipsis]:
    for v in [[1, 300], [[1, 2], [3, 300]], [[1], [300]]]:
        setp("u8 2x2", np.zeros((2, 2), dtype="uint8"), k, v)
setp("u8", np.array([9, 8], dtype="uint8"), 5, -1)
setp("u8 0-d", np.array(5, dtype="uint8"), (), -1)
setp("u8 0-d", np.array(5, dtype="uint8"), Ellipsis, -1)
setp("u4", np.zeros(2, dtype="uint32"), 0, 2 ** 63)
setp("i8", np.zeros(2, dtype="int8"), [0], np.int64(300))
setp("i8", np.zeros(2, dtype="int8"), [0], np.float64(300.0))
for v in [-1, 300, [1, -1], np.int64(300)]:
    a = np.zeros(2, dtype="uint8")
    try:
        a.fill(v)
        print("fill", repr(v), a.tolist())
    except Exception as e:
        print("fill", repr(v), type(e).__name__, e, a.tolist())
for v, dt in [(300, "u1"), (-1, "u1"), (2 ** 63, "u4"), (2 ** 40, "i4"), ([1, 300], "u1"), (128, "i1")]:
    try:
        print("full", repr(v), dt, np.full(2, v, dtype=dt).tolist())
    except Exception as e:
        print("full", repr(v), dt, type(e).__name__, e)
for f in [lambda: np.array([1], dtype="u4") + 2 ** 63, lambda: np.uint32(1) + 2 ** 63, lambda: np.array(2 ** 63, dtype="u4")]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# (None and complex into an integer or float dtype: NumPy's TypeError in its words; into bool, the truth)
for dt in ["int8", "uint8", "int64", "float64", "float32", "bool"]:
    for v in [None, 1j, [1j, 2], [None, 1], np.complex128(1 + 2j)]:
        for k in [0, slice(None), [0]]:
            setp(dt, np.zeros(2, dtype=dt), k, v)
for f in [lambda: np.array([1j], dtype=float), lambda: np.array([1j], dtype=int), lambda: np.array([1j], dtype=bool), lambda: np.array([None], dtype=int)]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# (one element by a full integer index: the value one scalar, as ndarray.fill takes it)
vals = [[0], (0,), [], [[0]], [0, 1], np.array([0]), np.array([[0]]), np.array([0, 0]), np.array(0), np.array([], dtype=int),
        [np.array(0)], range(1), range(0), [None], [""], [False]]
for dt in ["bool", "int8", "uint8", "int64", "uint64", "float64", "float32", "complex128"]:
    for v in vals:
        setp(dt, np.ones(2, dtype=dt), 0, v)
for k in [(0, 1), (0,), (0, Ellipsis), -1, np.int64(0), np.array(0), [0]]:
    for v in [[0], (0,), [], [[0]], [0, 1], np.array([0])]:
        setp("bool 2x2", np.ones((2, 2), dtype=bool), k, v)
        setp("int 2x2", np.ones((2, 2), dtype=int), k, v)
for k in [(), Ellipsis]:
    for v in [[0], [], [[0]], [0, 1], np.array([0]), np.array([[0]])]:
        setp("bool 0-d", np.array(True), k, v)
        setp("int 0-d", np.array(5), k, v)

# (an object element is the value itself, a 0-d array too; a 0-d view otherwise takes an array's element)
for k in [0, np.int64(0), -1, (0, Ellipsis), [0]]:
    for v in [np.array(None), np.array(5), np.array(5, dtype=object), np.array([1]), [1], (), np.float64(2)]:
        a = np.array([9, 8], dtype=object)
        try:
            a[k] = v
            print("obj", repr(k), repr(v), type(a[0]).__name__, repr(a[0]), a[0] is v)
        except Exception as e:
            print("obj", repr(k), repr(v), type(e).__name__, e, a.tolist())
for k in [(), Ellipsis]:
    for v in [np.array(None), np.array([[3]], dtype=object), [1]]:
        a = np.array(9, dtype=object)
        a[k] = v
        print("obj 0-d", repr(k), repr(v), type(a[()]).__name__, repr(a[()]), a[()] is v)
v = np.array(None)
o = np.ones((2, 2), dtype=object)
o[0, np.array(1)] = v
print(o[0, 1] is v)
for k, v in [(slice(None), [[1]]), ([0], [[1]]), (np.array([True, False]), [[1]]), (np.array([True, False]), ["p", "q"]), ([0], ["p", "q"])]:
    setp("obj", np.array([None, 1], dtype=object), k, v)

# (strings: an element takes one string)
for k in [0, -1, [0], slice(None), (0, Ellipsis), np.array([True, False])]:
    for v in ["z", ["p", "q"], np.array(["w"]), [[1]]]:
        setp("str", np.array(["a", "bb"]), k, v)

# (a 0-d boolean index: an axis of length 1 if true, else 0)
for k, v in [(np.array(True), 7), (np.array(False), 7), (True, [7, 8]), (np.array(True), [[7, 8]]), (False, []), ((np.array(True), 0), 9),
             (np.True_, 5), (np.False_, 5)]:
    setp("arange", np.arange(2), k, v)
setp("2x2", np.zeros((2, 2), dtype=int), (slice(None), np.array(True)), [[1], [2]])
for k in [np.array(True), np.array(False), True]:
    for v in [3, [6], [[3]], [1, 2]]:
        setp("0-d", np.array(5), k, v)

# (NumPy's errors where a value doesn't fit: a view's broadcast, an advanced index's, one boolean index's, a nested
# list deeper than a view)
for sh, tgt, k in [((2, 3), (3,), slice(None)), ((2,), (3,), slice(None)), ((2, 1, 3), (2, 2, 2), Ellipsis), ((1, 1, 2), (3,), slice(0, 1))]:
    setp("bcast", np.zeros(tgt), k, np.ones(sh))
    setp("bcast", np.zeros(tgt), [0], np.ones(sh))
for k, v in [(([0, 1], [0, 1]), np.ones(3)), (slice(None), [[1, 2, 3]]), (slice(None), [[[1, 2]]]), (0, [[[1, 2]]]), ((0, slice(None)), [[1, 2]]),
             (np.array([[True, False], [False, True]]), [1, 2, 3]), (np.array([[True, False], [False, True]]), [[1, 2]]), ((0, [1]), [[[5]]]),
             (slice(None), np.ones((1, 1, 2))), ([0], np.ones((1, 1, 1, 2)))]:
    setp("2x2", np.zeros((2, 2)), k, v)
for k in [np.array([True, False]), np.array([True, True])]:
    for v in [[7, 8], [[7, 8]], [7], [], np.array([[1], [2]])]:
        setp("mask", np.zeros(2, dtype=int), k, v)

# (a nested sequence deeper than the view anywhere in it, an array inside counting its dimensions: NumPy's error,
# the destination untouched)
for v in [[3, np.array([4])], [3, [4]], [[4], 3], [3, np.array(4)], [3, np.array([[4]])], [[1, 2], [3]], [3, (4,)], [3, np.array([4, 5])]]:
    setp("u8", np.zeros(2, dtype="uint8"), slice(None), v)
    setp("u8", np.zeros(2, dtype="uint8"), [0, 1], v)
for v in [[[1, 2], [3]], [[1, 2], np.array([3, 4])], [[1, 2], [3, np.array([4])]], [[1, 300], [3, [4]]]]:
    setp("u8 2x2", np.zeros((2, 2), dtype="uint8"), slice(None), v)
    setp("f8 2x2", np.zeros((2, 2)), slice(None), v)

# (a list of bools is a boolean index: one of the array's dimensions takes at most a 1-d value)
for mk in [lambda: np.array([None, None], dtype=object), lambda: np.zeros(2), lambda: np.array(["a", "b"])]:
    for k in [[True, True], ([True, True],), [True, False], [[True, False]], [1, 0], np.array([True, True])]:
        for v in [[[1], [2]], [1, 2, 3], [5], [[5]], 7]:
            setp("mask", mk(), k, v)
setp("2x2", np.zeros((2, 2)), [[True, False], [False, True]], [[1, 2]])
setp("2x2", np.zeros((2, 2)), [[True, False], [False, True]], [1, 2])


# (an int subclass is a Python int: checked against the dtype, by its own __int__ if it overrides int's)
class I(int):
    pass


class J(int):
    def __int__(self):
        return 5


class K(int):
    def __index__(self):
        return 7


for dt in ["uint8", "int8", "int64", "uint64", "float64", "bool"]:
    for v in [I(300), I(-1), I(5), J(300), K(300), I(2 ** 63)]:
        for k in [0, slice(None), [0]]:
            setp(dt, np.zeros(2, dtype=dt), k, v)
        setp(dt, np.zeros(2, dtype=dt), slice(None), [v, 1])
        a = np.zeros(2, dtype=dt)
        try:
            a.fill(v)
            print("fill", a.tolist())
        except Exception as e:
            print("fill", type(e).__name__, e)


# (an object with __array__, a list subclass too, is its array; where the view has no dimension left, one of more
# dimensions is too deep)
class ArrayList(list):
    def __array__(self, dtype=None, copy=None):
        return np.array([7, 8], dtype=dtype)


setp("u8", np.zeros(2, dtype="uint8"), slice(None), ArrayList([[1], [2]]))
setp("u8", np.zeros(2, dtype="uint8"), slice(None), [ArrayList([[1], [2]])])
setp("u8 2x2", np.zeros((2, 2), dtype="uint8"), slice(None), [ArrayList([1]), ArrayList([2])])

# (a sequence, arrays inside too, packed into a view of its shape in order: those before the failing element written,
# each element converted once)
for v in [[np.array([1, 2]), [3, 300]], [[1, 2], np.array([3, 4])], [np.array([1, 2]), np.array([300, 4])], [[1, 2.5], [1j, 4]]]:
    setp("u8 2x2", np.full((2, 2), 9, dtype="uint8"), Ellipsis, v)
    setp("u8 2x2", np.full((2, 2), 9, dtype="uint8"), slice(None), v)


class Counted:
    n = 0

    def __float__(self):
        Counted.n += 1
        return float(Counted.n)


for dt, w in [("float64", 1j), ("float64", 2), ("complex128", None)]:
    Counted.n = 0
    a = np.zeros(2, dtype=dt)
    try:
        a[:] = [Counted(), w]
        print("counted", dt, a.tolist(), Counted.n)
    except Exception as e:
        print("counted", dt, type(e).__name__, e, a.tolist(), Counted.n)


# (np.full: an int subclass by its own __int__, then cast)
class Three(int):
    def __int__(self):
        return 3


for v in [Three(300), I(300), Three(-1)]:
    for dt in ["uint8", "int8", "int64", "float64"]:
        try:
            print("full", type(v).__name__, dt, np.full(2, v, dtype=dt).tolist())
        except Exception as e:
            print("full", type(v).__name__, dt, type(e).__name__, e)

# (object arrays: an array value's broadcast error through an advanced index is that index's, a list's a view's)
for v in [np.array([[1], [2]], dtype=object), np.array([[1], [2]]), [[1], [2]], np.array([1, 2, 3], dtype=object), [1, 2, 3]]:
    for k in [[0, 1], np.array([True, True]), slice(None)]:
        setp("obj", np.array([None, None], dtype=object), k, v)


class Named:
    def __repr__(self):
        return type(self).__name__ + "()"


# (an __array__ inside a sequence is called once, before anything is written; its own failure writes nothing)
class Fails(Named):
    def __array__(self, dtype=None, copy=None):
        return np.array([[1, 2], [3, 300]], dtype="uint8")


setp("u8 2x2", np.full((2, 2), 9, dtype="uint8"), Ellipsis, [Fails(), [4, 5]])


class Twice(Named):
    n = 0

    def __array__(self, dtype=None, copy=None):
        Twice.n += 1
        return np.array([Twice.n, Twice.n])


for v in [[Twice(), [8, 9]], [[8, 9], Twice()]]:
    Twice.n = 0
    setp("u8 2x2", np.zeros((2, 2), dtype="uint8"), slice(None), v)
    print("calls", Twice.n)

# (a sequence into a view of its shape is packed in place, in order: a later element sees the earlier ones, views of
# the destination too)
a = np.zeros(2)


class SeesA(Named):
    def __float__(self):
        return float(a[0])


setp("f8", a, slice(None), [7.0, SeesA()])
for k in [slice(None), Ellipsis, [0, 1]]:
    b = np.arange(4).reshape(2, 2)
    setp("rows", b, k, [b[1], b[0]])
b = np.arange(4).reshape(2, 2)
setp("cols", b, slice(None), [b[:, 1], b[:, 0]])
b = np.arange(3)
setp("scalars", b, slice(None), [b[2], b[0], b[1]])


# (an object with __int__ or __index__ into an integer dtype by int(), not float())
class IntFloat(Named):
    def __int__(self):
        return 300

    def __float__(self):
        return 5.0


class IndexFloat(Named):
    def __index__(self):
        return 7

    def __float__(self):
        return 5.0


from fractions import Fraction

for dt in ["uint8", "int64", "float64", "bool"]:
    for v in [IntFloat(), IndexFloat(), Fraction(7, 2)]:
        for k in [0, slice(None), [0]]:
            setp(dt + " " + type(v).__name__, np.zeros(2, dtype=dt), k, v)


# (a tuple or list of bools in the index is a boolean index, its __array__ called once)
class Flip(list):
    n = 0

    def __array__(self, dtype=None, copy=None):
        Flip.n += 1
        return np.array([True, True]) if Flip.n == 1 else np.array([0, 1])


for k in [((True, True),), (True, True), [True, True], ([True, True],), ((True, False),), ((1, 0),)]:
    setp("obj", np.array([None, None], dtype=object), k, [[1], [2]])
    setp("f8", np.zeros(2), k, [[1], [2]])
    setp("f8", np.zeros(2), k, [5, 6])
for mk in [lambda: np.array([None, None], dtype=object), lambda: np.zeros(2)]:
    for v in [[[1], [2]], [3, 4]]:
        Flip.n = 0
        setp("flip", mk(), Flip([1, 1]), v)
        print("calls", Flip.n)


# (a list that contains itself, set through an advanced index or a view: NumPy's ValueError, nothing written)
rec = []
rec.append(rec)
for dt in ["uint8", "float64"]:
    for k in [[0], slice(None), np.array([True, False])]:
        setp("rec " + dt, np.zeros(2, dtype=dt), k, rec)
        setp("rec [rec] " + dt, np.zeros(2, dtype=dt), k, [rec])


# (an object whose __array__ gives a 0-d array, in a sequence: a scalar, packed by the dtype's own conversion of the
# object (int(), float(), its truth), the method called once; one giving a 1-d array is that array)
class Arr0:
    n = 0

    def __repr__(self):
        return type(self).__name__ + "()"

    def __array__(self, dtype=None, copy=None):
        Arr0.n += 1
        return np.array(Arr0.n)


class Arr0Int(Arr0):
    def __int__(self):
        return 42

    def __float__(self):
        return 4.5


class Arr0Index(Arr0):
    def __index__(self):
        return 43


class Arr1(Arr0):
    def __array__(self, dtype=None, copy=None):
        Arr0.n += 1
        return np.array([Arr0.n])


for dt in ["uint8", "int8", "int64", "float64", "bool", "complex128"]:
    for cls in [Arr0, Arr0Int, Arr0Index, Arr1]:
        for k in [slice(None), [0, 1], np.array([True, True])]:
            Arr0.n = 0
            setp(dt + " " + cls.__name__, np.zeros(2, dtype=dt), k, [cls(), 8])
            print("calls", Arr0.n)
        Arr0.n = 0
        try:
            print("array", dt, cls.__name__, np.array([cls(), 8], dtype=dt).tolist())
        except Exception as e:
            print("array", dt, cls.__name__, "!!", type(e).__name__, e)
        print("calls", Arr0.n)
Arr0.n = 0
setp("u8 2x2 Arr0", np.zeros((2, 2), dtype="uint8"), slice(None), [[Arr0(), 8], [9, 9]])
setp("u8 Arr0 alone", np.zeros(2, dtype="uint8"), slice(None), Arr0())


# (an object in a sequence set into an integer dtype by int(): its __int__ or __index__, never its __float__; bytes
# by int() too)
class OnlyFloat:
    def __repr__(self):
        return "OnlyFloat()"

    def __float__(self):
        return 3.5


class OnlyIndex:
    def __repr__(self):
        return "OnlyIndex()"

    def __index__(self):
        return 5


class IntOverFloat:
    def __repr__(self):
        return "IntOverFloat()"

    def __int__(self):
        return 7

    def __float__(self):
        return 3.0


class BigInt:
    def __repr__(self):
        return "BigInt()"

    def __int__(self):
        return 300


for dt in ["uint8", "int8", "int16", "uint32", "int64", "uint64", "float64"]:
    # (bytes into int64, uint64 and float64 aren't supported yet)
    for v in [OnlyFloat(), OnlyIndex(), IntOverFloat(), BigInt(), Fraction(7, 2)] + ([b"7"] if dt in ["uint8", "int8", "int16", "uint32"] else []):
        for k in [slice(None), [0, 1], np.array([True, True])]:
            setp(dt + " " + type(v).__name__, np.zeros(2, dtype=dt), k, [v, 1])
        try:
            print("array", dt, type(v).__name__, np.array([v, 1], dtype=dt).tolist())
        except Exception as e:
            print("array", dt, type(v).__name__, "!!", type(e).__name__, e)


# (an object array set from a list of arrays deeper than the target: each array broadcast into its block, as NumPy
# packs it, NumPy's error where it doesn't fit)
A = np.array
for label, shape, k, v in [("1", (1, 1), slice(None), [A([[7]])]), ("2", (1, 1), [0], [A([[7]])]), ("3", (1,), slice(None), [A([[7]])]),
                           ("4", (2, 1), slice(None), [A([[1]]), A([[2]])]), ("5", (2, 1), slice(None), [A([[1]]), [5]]),
                           ("6", (1, 1), slice(None), [A([[7, 8]])]), ("7", (1, 2), slice(None), [A([[7, 8]])]),
                           ("8", (2, 2), slice(None), [A([[1, 2], [3, 4]])]), ("9", (1, 1, 3), slice(None), [A([[[[1, 2, 3]]]])]),
                           ("10", (1, 1), slice(None), [A([["x"]])]), ("11", (1, 1), slice(None), [A([[7]], dtype=object)]),
                           ("12", (2, 2), (slice(None), 0), [A([[7]]), A([[8]])]), ("13", (2, 3), slice(None), [A([[1, 2, 3], [4, 5, 6]])[::-1, ::-1][:1], A([[7, 8, 9]])]),
                           ("14", (2, 1), [1, 0], [A([[1]]), A([[2]])])]:
    setp("obj deep " + label, np.zeros(shape, dtype=object), k, v)


# (np.full of an int subclass with its own __int__: by __int__ where its value fits int64 or uint64, else an object,
# into a float or complex dtype by its value)
class OwnInt(int):
    def __int__(self):
        return 1


for v in [2 ** 100, 2 ** 64 - 1, -2 ** 63, -2 ** 63 - 1, 5]:
    for dt in ["float64", "float32", "complex128", "int64", "uint64", "int8", "bool", None]:
        try:
            print("full OwnInt", v, dt, np.full(2, OwnInt(v), dtype=dt).tolist())
        except Exception as e:
            print("full OwnInt", v, dt, "!!", type(e).__name__, e)


# (a conversion that writes into the array while a sequence is packed into a view of it: an earlier element's write
# kept, as NumPy packs in place)
a = np.zeros(2)


class Writer:
    def __float__(self):
        a[0] = 9.0
        return 2.0


a[:] = [1.0, Writer()]
print("writer", a.tolist())


# (an object with __array__ set into an array: into one element packed by the dtype's conversion, the method never
# called; into any other index, the method given the array's dtype)
calls = []


class Arr:
    def __init__(self, nd):
        self.nd = nd

    def __repr__(self):
        return "Arr(%d)" % self.nd

    def __array__(self, dtype=None, copy=None):
        calls.append(str(dtype))
        v = 6 if dtype is None else 9
        return np.array(v if self.nd == 0 else [v, v])


class ArrNum(Arr):
    def __repr__(self):
        return "ArrNum(%d)" % self.nd

    def __float__(self):
        return 4.0

    def __int__(self):
        return 3


for dt in ["uint8", "int64", "float64", "complex128", "bool", "float32"]:
    for cls in (Arr, ArrNum):
        for nd in (0, 1):
            for k in [0, slice(None), [0], Ellipsis, [0, 1], np.array([True, False]), np.array(0)]:
                calls.clear()
                setp(dt + " proto", np.zeros(2, dtype=dt), k, cls(nd))
                print("  calls", calls)


# (a list that contains itself and an object with __array__: the method called once, where NumPy's discovery meets
# it, then NumPy's inhomogeneous-shape error; raggedness found before depth)
calls.clear()
x = [Arr(0)]
x.append(x)
setp("self proto", np.zeros(2, dtype="uint8"), [0], x)
setp("self proto view", np.zeros(2, dtype="uint8"), slice(None), x)
print("  calls", calls)
for shape, v in [((2, 2), [[1], 2, [[[3]]]]), ((2,), [1, [[2]]]), ((2, 2), [[1], [[[[2]]]]]), ((2,), [[1], [2, 3]])]:
    for k in [slice(None), [0, 1]]:
        setp("ragged", np.zeros(shape), k, v)


# (np.full with a dtype checks its shape before converting the value; an int subclass's own __int__ into a C long,
# NumPy's OverflowError past one, else cast)
def full(*args, **kw):
    try:
        print("full", repr(np.full(*args, **kw)))
    except Exception as e:
        print("full", type(e).__name__, e)


def own_int(v):
    class OwnInt(int):
        def __int__(self):
            return v

    return OwnInt(1)


full((1.5,), 300, dtype="uint8")
full((1.5,), 2 ** 100, dtype="uint8")
full((1.5,), own_int(2 ** 100), dtype="uint8")
for v in [300, -1, 2 ** 63, 2 ** 64, 2 ** 100, -2 ** 63 - 1]:
    for dt in ["uint8", "int8", "uint32", "int64", "float64", None]:
        full(2, own_int(v), dtype=dt)


# (a list or tuple subclass, or a complex subclass, with its own conversion, set as one element: packed by that
# conversion, as NumPy packs it; one without it refused)
class ListInt(list):
    def __int__(self):
        return 9

    def __float__(self):
        return 2.5


class TupleInt(tuple):
    def __int__(self):
        return 9


class ListIndex(list):
    def __index__(self):
        return 9


class ListComplex(list):
    def __complex__(self):
        return 1 + 2j


class ComplexOwn(complex):
    def __int__(self):
        return 1

    def __float__(self):
        return 1.5


class ComplexBig(complex):
    def __int__(self):
        return 300


class ComplexIndex(complex):
    def __index__(self):
        return 4


for v in [ListInt([7]), ListInt([1, 2]), ListInt([]), TupleInt((7,)), ListIndex([7]), ListComplex([7]), ComplexOwn(1, 2), ComplexBig(1, 2), ComplexIndex(1, 2),
          [ComplexOwn(1, 2)], [ComplexIndex(3, 0)]]:
    for dt in ["uint8", "int64", "uint64", "float64", "float32", "complex128", "bool"]:
        for k in [0, slice(None), [0]]:
            setp(dt + " own", np.zeros(2, dtype=dt), k, v)


# (an object with __array__ set into an object array through any index but a full integer one: the method's array,
# given the object dtype)
for r in [np.array(5), np.array([1, 2]), np.array([[1, 2]]), np.array([1, 2, 3])]:
    for k in [np.array(True), np.array(False), slice(None), Ellipsis, [0, 1], 0, np.array([True, False]), (None, np.array(True))]:
        calls.clear()

        class ObjArr:
            def __repr__(self):
                return "ObjArr"

            def __array__(self, dtype=None, copy=None):
                calls.append(str(dtype))
                return r

        setp("object proto", np.zeros(2, dtype=object), k, ObjArr())
        print("  calls", calls)


# (an array in the data that doesn't fit its block, set into an object view: the values before it written, as NumPy
# packs them in place; through an advanced index nothing)
for shape, k, v in [((2, 2), slice(None), [[5, 6], np.array([[1, 2], [3, 4]])]), ((2, 2), Ellipsis, [[5, 6], np.array([[1, 2], [3, 4]])]),
                    ((2, 2), [0, 1], [[5, 6], np.array([[1, 2], [3, 4]])]), ((2, 2), slice(None, None, -1), [[5, 6], np.array([[1, 2], [3, 4]])]),
                    ((2, 2, 2), slice(None), [[[5, 6], [7, 8]], [np.array([1, 2]), np.array([[1, 2], [3, 4]])]])]:
    setp("object partial", np.zeros(shape, dtype=object), k, v)
# (only when the data's shape is the target's: else nothing written; each array in the data read when its turn comes,
# so one that views the target sees the writes before it, and read whole, so one that overlaps its own block is
# copied first)
for shape, k, v in [((1, 2), slice(None), [[5, 6], np.array([[1, 2], [3, 4]])]), ((3, 2), slice(None), [[5, 6], [7, 8], np.array([[1, 2], [3, 4]])]),
                    ((3, 2), slice(None), [[1, np.array(5)], range(2), np.array([[1, 2], [3, 4]])])]:
    setp("object partial shape", np.zeros(shape, dtype=object), k, v)
a = np.arange(6).reshape(3, 2).astype(object)
setp("object partial alias", a, slice(None), [a[1], a[0], np.array([[1, 2], [3, 4]])])
a = np.arange(6).reshape(3, 2).astype(object)
setp("object partial overlap", a, slice(None), [a[0, ::-1], [7, 8], np.array([[1, 2], [3, 4]])])
a = np.arange(8).reshape(2, 2, 2).astype(object)
setp("object partial nested", a, slice(None), [a[1], [a[0, 0], np.array([[1, 2], [3, 4]])]])


# (np.full with a dtype: the shape and the dtype checked before the value is converted, as NumPy's empty then copyto)
class HugeInt(int):
    def __int__(self):
        calls.append("int")
        return 2 ** 100


for shape, v, dt in [((1,) * 65, 300, "uint8"), ((1,) * 65, HugeInt(1), "uint8"), (2, HugeInt(1), "bogus"), (2, 300, "bogus"), ((1.5,), HugeInt(1), "int64")]:
    calls.clear()
    try:
        print("full order", np.full(shape, v, dtype=dt))
    except Exception as e:
        print("full order !!", type(e).__name__, e, calls)


# (__array__ looked up once, its result stored)
class ArrayProp:
    count = 0

    def __repr__(self):
        return "ArrayProp"

    @property
    def __array__(self):
        ArrayProp.count += 1
        n = ArrayProp.count
        return lambda dtype=None, copy=None: np.array(n, dtype=object)


for k in [slice(None), Ellipsis, [0, 1]]:
    ArrayProp.count = 0
    setp("object prop", np.zeros(2, dtype=object), k, ArrayProp())
    print("  lookups", ArrayProp.count)


# (a value packed by its own __float__ keeps the sign of -0.0)
class ListNegZero(list):
    def __float__(self):
        return -0.0


class ComplexNegZero(complex):
    def __float__(self):
        return -0.0


for v in [ListNegZero([1]), ComplexNegZero(1, 2)]:
    for dt in ["float64", "float32"]:
        a = np.ones(2, dtype=dt)
        setp("negzero", a, 0, v)
        print("  signbit", bool(np.signbit(a[0])))


# (np.full reads its dtype argument once: a spec whose dtype property changes after its first read)
class DtypeSpec:
    reads = 0

    @property
    def dtype(self):
        DtypeSpec.reads += 1
        return np.dtype("uint8") if DtypeSpec.reads <= 1 else np.dtype("uint64")


full(2, [-1, 2], dtype=DtypeSpec())
print("  dtype reads", DtypeSpec.reads)


# (np.full calls a fill value's __array__ with no dtype, as copyto converts it, also into int64 after a dtype spec's
# one read)
class FillHook:
    def __array__(self, dtype=None, copy=None):
        return np.array([3, 4]) if dtype is None else np.array([7, 8], dtype="int64")


class WideSpec:
    reads = 0

    @property
    def dtype(self):
        WideSpec.reads += 1
        return np.dtype("int64") if WideSpec.reads <= 1 else np.dtype("float64")


full(2, FillHook(), dtype=WideSpec())
full(2, FillHook(), dtype="int64")
