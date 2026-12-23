# Audit B2084 (P1 #1) against NumPy: in-place a @= b is matmul(a, b, out=a): a itself the result, its dtype and its
# aliases kept, the product cast into it under same_kind casting, NumPy's errors in its order. (P1 #2, complex
# contractions at large magnitudes, is #12525)
import numpy as np


def show(x):
    a = np.asarray(x)
    vals = [repr(complex(v)) if a.dtype.kind == "c" else repr(float(v)) if a.dtype.kind == "f" else repr(v)
            for v in a.ravel().tolist()]
    return "%s %s %s" % (a.dtype, a.shape, vals)


def inplace(label, a, b):
    alias = a
    try:
        a @= b
        print(label, a is alias, show(a), show(alias))
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))


# ---- @= modifies a in place
a = np.array([[2]], dtype=np.int8)
alias = a
a @= np.array([[3]], dtype=np.int64)
print("witness", (a is alias, a.dtype.name, a.tolist(), alias.tolist()))
inplace("i32 @= i64", np.ones((2, 2), np.int32), np.arange(4, dtype=np.int64).reshape(2, 2))
inplace("f32 @= f64", np.ones((2, 2), np.float32), np.full((2, 2), 1 / 3))
inplace("f64 @= f64", np.arange(6.).reshape(3, 2), np.array([[1., -2.], [0.5, 3.]]))
inplace("c128 @= c128", np.array([[1 + 2j, 3j]]), np.array([[1j, 2], [1, 1 - 1j]]))
inplace("c128 @= f64", np.array([[1 + 2j, 3j]]), np.array([[1., 2.], [3., 4.]]))
inplace("c64 @= c128", np.array([[1 + 2j, 3j]], np.complex64), np.array([[1j, 2], [1, 1 - 1j]]))
inplace("bool @= bool", np.array([[True, False], [False, False]]), np.ones((2, 2), bool))
inplace("i64 @= bool", np.ones((2, 2), int), np.ones((2, 2), bool))
inplace("i8 wraps", np.full((2, 2), 100, np.int8), np.full((2, 2), 2, np.int8))
inplace("list", np.ones((2, 2)), [[1, 2], [3, 4]])
inplace("tuple", np.ones((2, 2)), ((1, 2), (3, 4)))
inplace("1-D a", np.array([1., 2.]), np.array([[1., 2.], [3., 4.]]))
inplace("1-D a, batch 1", np.ones(2), np.ones((1, 2, 2)))
inplace("2-D a, batch 1", np.ones((2, 2)), np.ones((1, 1, 2, 2)))
inplace("batched a", np.arange(12.).reshape(3, 2, 2), np.array([[0., 1.], [1., 0.]]))
inplace("batched both", np.ones((4, 3, 2, 2)), np.arange(12.).reshape(3, 2, 2))
inplace("empty rows", np.ones((0, 2)), np.ones((2, 2)))
inplace("empty k", np.ones((2, 0)), np.ones((0, 0)))
x = np.arange(4.).reshape(2, 2)
inplace("a @= a", x, x)
x = np.arange(4.).reshape(2, 2)
inplace("a @= a.T", x, x.T)
v = np.arange(8.).reshape(2, 4)
inplace("strided view", v[:, ::2], np.array([[1., 2.], [3., 4.]]))
print("its base", v.tolist())
x = np.arange(4.).reshape(2, 2)
y = x[::-1]
x @= np.array([[0., 1.], [1., 0.]])
print("view of the target", x.tolist(), y.tolist())

# ---- @='s errors, in NumPy's order and words
inplace("i8 @= f64", np.ones((2, 2), np.int8), np.ones((2, 2)))
inplace("i8 @= f64, bad shape", np.ones((2, 2), np.int8), np.ones((2, 3)))
inplace("i8 @= f64, 1-D b", np.ones((2, 2), np.int8), np.ones(2))
inplace("0-d i8 @= f64", np.array(2, np.int8), np.ones((2, 2)))
inplace("i8 @= float", np.ones((2, 2), np.int8), 2.5)
inplace("f32 @= c128", np.ones((2, 2), np.float32), np.ones((2, 2), complex))
inplace("u8 @= i8", np.ones((2, 2), np.uint8), np.ones((2, 2), np.int8))
inplace("u8 @= i64", np.full((1, 1), 3, np.uint8), np.array([[-1]]))
inplace("bool @= i64", np.ones((2, 2), bool), np.ones((2, 2), int))
r = np.ones((2, 2))
r.flags.writeable = False
inplace("read-only", r, np.ones((2, 2)))
inplace("read-only, bad shape", r, np.ones((2, 3)))
inplace("read-only, scalar", r, 2)
r = np.ones((2, 2), np.int8)
r.flags.writeable = False
inplace("read-only, bad cast", r, np.ones((2, 2)))
inplace("scalar b", np.ones((2, 2)), 2)
inplace("0-d a", np.array(2.), np.ones((2, 2)))
inplace("1-D b", np.ones((2, 2)), np.ones(2))
inplace("1-D a, 1-D b", np.ones(2), np.ones(2))
inplace("inputs' core", np.ones((2, 3)), np.ones((2, 2)))
inplace("inputs' core, 1-D a", np.ones(3), np.ones((2, 3)))
inplace("output's core", np.ones((2, 2)), np.ones((2, 3)))
inplace("output's core, 1-D a", np.ones(2), np.ones((2, 3)))
inplace("output's core first", np.ones((2, 2, 3)), np.ones((3, 3, 2)))
inplace("batch, inputs", np.ones((2, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, inputs 4-D", np.ones((5, 2, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, inputs 2", np.ones((2, 4, 3)), np.ones((4, 3, 3, 3)))
inplace("batch, a missing it", np.ones((2, 2)), np.ones((3, 2, 2)))
inplace("batch, a missing one", np.ones((3, 2, 2)), np.ones((4, 3, 2, 2)))
inplace("batch, 1-D a", np.ones(2), np.ones((4, 2, 2)))
inplace("batch, a's 1", np.ones((1, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, a's inner 1", np.ones((2, 1, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, a's 1s", np.ones((1, 1, 3, 2)), np.ones((4, 1, 2, 2)))

# ---- empty and mixed-rank batches (review round 1, item 4): a length 0 is a length, not a 1 to broadcast; a's 1
# against a longer batch is NumPy's non-broadcastable output before any reduction it would need
inplace("empty batch, a's 1", np.ones((1, 0, 2)), np.ones((0, 2, 2)))
inplace("empty batch, a's 1, rows", np.ones((1, 2, 2)), np.ones((0, 2, 2)))
inplace("empty batch, a's 1s", np.ones((1, 1, 2, 2)), np.ones((2, 0, 2, 2)))
inplace("empty batch, a missing it", np.ones((0, 2)), np.ones((0, 2, 2)))
inplace("empty batch, 1-D a", np.ones(2), np.ones((0, 2, 2)))
inplace("empty batch, both", np.ones((0, 2, 2)), np.ones((0, 2, 2)))
inplace("empty batch against 3", np.ones((0, 2, 2)), np.ones((3, 2, 2)))
inplace("mixed rank, a's 1", np.ones((1, 2, 2)), np.ones((3, 4, 2, 2)))
inplace("mixed rank, a's 1, 3 rows", np.ones((1, 3, 2)), np.ones((3, 2, 2, 2)))
inplace("mixed rank, a's 1s", np.ones((1, 1, 2, 2)), np.ones((3, 4, 2, 2)))
inplace("mixed rank, a's inner 1", np.ones((5, 1, 2, 2)), np.ones((4, 2, 2)))
inplace("mixed rank, b's 1", np.ones((1, 2, 2)), np.ones((1, 1, 2, 2)))
inplace("mixed rank, a missing one", np.ones((1, 2, 2)), np.ones((2, 1, 2, 2)))
inplace("mixed rank, a missing one, empty", np.ones((2, 0, 2)), np.ones((3, 1, 2, 2)))

# ---- a ragged b (item 5): its conversion error before a read-only a's
for shape, dt in (((1, 1), float), ((2, 2), float), ((2, 2), np.int8)):
    r = np.ones(shape, dt)
    r.flags.writeable = False
    inplace("read-only, ragged b %s" % (shape,), r, [[1], [2, 3]])
inplace("ragged b", np.ones((2, 2)), [[1], [2, 3]])

# ---- any array-like b converted as np.asarray converts it, never handed back to a @ b (review round 1 at 66141b87,
# claim 5): a 1-D b is the in-place 2-D error, a 0-d one the dimension error, an object one the object loop's cast
# error, with a and its aliases untouched; NumPy defers only to an __array_priority__ above the array's


class TwoByTwo:
    def __array__(self, dtype=None, copy=None):
        return np.array([[1, 0], [0, 2]])


class Higher:
    __array_priority__ = 100

    def __rmatmul__(self, other):
        return "Higher.__rmatmul__"


class Lower:
    __array_priority__ = -5

    def __rmatmul__(self, other):
        return "Lower.__rmatmul__"


class NoUfuncs:
    __array_ufunc__ = None

    def __rmatmul__(self, other):
        return "NoUfuncs.__rmatmul__"


class Plain:
    pass


def like(label, b, dt=int):
    a = np.arange(4).reshape(2, 2).astype(dt)
    alias = a
    try:
        a @= b
        print(label, a is alias, a if isinstance(a, str) else show(a), show(alias))
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e), a is alias, show(alias))


like("range", range(2))
like("range rows", [range(2), range(2)])
like("1-D list", [1, 2])
like("2-D list", [[1, 2], [3, 4]])
like("tuple", ((1, 2), (3, 4)))
like("int", 3)
like("float", 3.5, float)
like("generator", (x for x in [[1, 2], [3, 4]]))
like("memoryview", memoryview(b"\x01\x02"))
like("memoryview, bool target", memoryview(b"\x01\x02"), bool)
like("__array__", TwoByTwo())
like("None", None)
like("plain object", Plain())
like("dict", {1: 2})
like("str", "ab")
like("higher priority", Higher())
like("lower priority", Lower())
like("__array_ufunc__ = None", NoUfuncs())
for name, f in (("a @ Higher", lambda: np.ones((2, 2)) @ Higher()), ("a @ NoUfuncs", lambda: np.ones((2, 2)) @ NoUfuncs())):
    try:
        print(name, f())
    except Exception as e:
        print(name, "%s: %s" % (type(e).__name__, e))

# ---- __array_priority__ read as NumPy's PyArray_GetPriority reads it: an attribute of the object (its own dict, its
# class, a property), as a float; one that raises, or is no number, the default (below an array's): no deferral, b
# converted by its __array__. (__array_ufunc__ on the type only: an instance's own is not looked at)


class Rmatmul:
    def __array__(self, dtype=None, copy=None):
        return np.array([[1, 0], [0, 2]])

    def __rmatmul__(self, other):
        return "%s.__rmatmul__" % type(self).__name__


class InstancePriority(Rmatmul):
    def __init__(self):
        self.__array_priority__ = 100


class PropertyPriority(Rmatmul):
    @property
    def __array_priority__(self):
        return 100


class RaisingPriority(Rmatmul):
    @property
    def __array_priority__(self):
        raise RuntimeError("no priority")


class StrPriority(Rmatmul):
    __array_priority__ = "100"


class NonNumberPriority(Rmatmul):
    __array_priority__ = [100]


class IndexPriority(Rmatmul):
    class _Ten:
        def __index__(self):
            return 10
    __array_priority__ = _Ten()


class BoolPriority(Rmatmul):
    __array_priority__ = True


class ClassPriority(Rmatmul):
    __array_priority__ = 100


class LowPriority(Rmatmul):
    __array_priority__ = -5


class ZeroPriority(Rmatmul):
    __array_priority__ = 0.0


class InstanceUfuncNone(Rmatmul):
    def __init__(self):
        self.__array_ufunc__ = None


for cls in (InstancePriority, PropertyPriority, RaisingPriority, StrPriority, NonNumberPriority, IndexPriority,
            BoolPriority, ClassPriority, LowPriority, ZeroPriority, InstanceUfuncNone):
    for op in ("@", "@="):
        a = np.arange(4).reshape(2, 2)
        alias = a
        try:
            if op == "@":
                r = a @ cls()
            else:
                a @= cls()
                r = a
            print(cls.__name__, op, a is alias, r if isinstance(r, str) else show(r), show(alias))
        except Exception as e:
            print(cls.__name__, op, "%s: %s" % (type(e).__name__, e), a is alias, show(alias))

# ---- a priority past the doubles (PyFloat_AsDouble's OverflowError) and any exception from reading it (SystemExit,
# KeyboardInterrupt raised by the code itself) cleared as NumPy's PyErr_Clear clears it: the default priority, no
# deferral. A float inf, and a __float__ giving inf, are numbers: they defer


class HugePriority(Rmatmul):
    __array_priority__ = 10 ** 400


class HugeNegativePriority(Rmatmul):
    __array_priority__ = -10 ** 400


class HugeIndexPriority(Rmatmul):
    class _Huge:
        def __index__(self):
            return 10 ** 400
    __array_priority__ = _Huge()


class InfPriority(Rmatmul):
    __array_priority__ = float("inf")


class FloatInfPriority(Rmatmul):
    class _Inf:
        def __float__(self):
            return float("inf")
    __array_priority__ = _Inf()


class SystemExitPriority(Rmatmul):
    @property
    def __array_priority__(self):
        raise SystemExit(3)


class KeyboardInterruptPriority(Rmatmul):
    @property
    def __array_priority__(self):
        raise KeyboardInterrupt


class FloatRaisesPriority(Rmatmul):
    class _Bad:
        def __float__(self):
            raise ValueError("no float")
    __array_priority__ = _Bad()


for cls in (HugePriority, HugeNegativePriority, HugeIndexPriority, InfPriority, FloatInfPriority, SystemExitPriority,
            KeyboardInterruptPriority, FloatRaisesPriority):
    for op in ("@", "@="):
        a = np.arange(4).reshape(2, 2)
        alias = a
        try:
            if op == "@":
                r = a @ cls()
            else:
                a @= cls()
                r = a
            print(cls.__name__, op, a is alias, r if isinstance(r, str) else show(r), show(alias))
        except BaseException as e:
            print(cls.__name__, op, "%s: %s" % (type(e).__name__, e), a is alias, show(alias))

# ---- b's attributes read as often as NumPy reads them (review round 2): __array__ once, for @ and @=, and
# __array_priority__ once where it is read
reads = []


class CountedArray:
    @property
    def __array__(self):
        reads.append("__array__")
        return self.convert

    def convert(self, dtype=None, copy=None):
        return np.array([[3]])


class CountedPriority(CountedArray):
    @property
    def __array_priority__(self):
        reads.append("__array_priority__")
        return -1


class CountedRows(CountedArray):
    def convert(self, dtype=None, copy=None):
        return np.array([[3, 0], [0, 3]])


for cls, a0 in ((CountedArray, [[2]]), (CountedPriority, [[2]]), (CountedRows, [[1, 2], [3, 4]])):
    for op in ("@", "@="):
        del reads[:]
        a = np.array(a0)
        alias = a
        if op == "@":
            r = a @ cls()
        else:
            a @= cls()
            r = a
        print(cls.__name__, op, a is alias, show(r), show(alias), sorted(reads), len(reads))


# ---- (final review check) the once-read of b's __array__ is matmul's alone: np.dot reads it as it did, twice, the
# second read's method called
class CountedR:
    n = 0

    @property
    def __array__(self):
        self.n += 1
        return self.convert

    def convert(self, dtype=None, copy=None):
        return np.array([[self.n]], dtype=dtype)


r = CountedR()
print("dot reads", np.dot(np.array([[2]]), r).tolist(), r.n)
for op in ("@", "@="):
    r = CountedR()
    a = np.array([[2]])
    if op == "@":
        a = a @ r
    else:
        a @= r
    print(op, "reads", a.tolist(), r.n)


# ---- (final review check) an __array_priority__ that is an array of one or more dimensions, a list or a tuple: no
# float (NumPy 2's float() takes only a 0-d array), the TypeError cleared, the default priority: no deferral. A 0-d
# array or a NumPy scalar is its number
class ArrayLikePriority:
    def __array__(self, dtype=None, copy=None):
        return np.array([[3]], dtype=dtype)

    def __rmatmul__(self, other):
        return "reflected"


for name, pr in (("0-d", np.array(3)), ("0-d negative", np.array(-3)), ("1-D", np.array([3])),
                 ("1-D size 2", np.array([3, 4])), ("1-D float", np.array([3.5])), ("1-D empty", np.array([], float)),
                 ("2-D", np.array([[3]])), ("list", [3]), ("tuple", (3,)), ("float64", np.float64(3)),
                 ("int64", np.int64(3))):
    cls = type("P", (ArrayLikePriority,), {"__array_priority__": pr})
    a = np.array([[2]])
    alias = a
    a @= cls()
    r = np.array([[2]]) @ cls()
    print("priority", name, a is alias, a if isinstance(a, str) else a.tolist(), alias.tolist(),
          r if isinstance(r, str) else r.tolist())


# ---- (final review check) b converted once, as NumPy's matmul converts it: an __array__ provider nested in b's lists
# and tuples, at any depth, read and called once, for @, @= and the reflected b @ a. The witness: the caller's array
# gets the product of the one read
nested_reads = []


class NestedR:
    @property
    def __array__(self):
        nested_reads.append("__array__")
        return self.convert

    def convert(self, dtype=None, copy=None):
        nested_reads.append("call")
        return np.array([nested_reads.count("__array__")], dtype=dtype)


class NestedList(list):
    @property
    def __array__(self):
        nested_reads.append("__array__")
        return self.convert

    def convert(self, dtype=None, copy=None):
        nested_reads.append("call")
        return np.array([[5]])


def update(a):
    a @= [NestedR()]


del nested_reads[:]
a = np.array([[2]])
update(a)
print("nested witness", a.tolist(), nested_reads)

for name, make in (("R()", lambda: NestedR()), ("[R()]", lambda: [NestedR()]), ("(R(),)", lambda: (NestedR(),)),
                   ("[[R()]]", lambda: [[NestedR()]]), ("[R(), R()]", lambda: [NestedR(), NestedR()]),
                   ("[(R(),)]", lambda: [(NestedR(),)]), ("L()", lambda: NestedList([[1]])),
                   ("[L()]", lambda: [NestedList([1])])):
    for op in ("@", "@=", "b @ a"):
        b = make()
        del nested_reads[:]
        a = np.array([[2]])
        alias = a
        try:
            if op == "@":
                r = a @ b
            elif op == "@=":
                a @= b
                r = a
            else:
                r = b @ a
            out = r.tolist()
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        print("nested", name, op, out, a is alias, alias.tolist(), nested_reads)


# A buffer beside an __array__ provider contributes its own axis, in either order.
class BufferPeer:
    def __array__(self, dtype=None, copy=None):
        nested_reads.append("call")
        return np.array([3, 4], dtype=np.uint8)


for name, b in (("bytearray", [bytearray([1, 2]), BufferPeer()]),
                ("strided", [BufferPeer(), memoryview(b"\x02\x01")[::-1]]),
                ("ragged", [bytearray([1]), BufferPeer()])):
    for op in ("@", "@=", "b @ a"):
        del nested_reads[:]
        a = np.array([[1, 2], [3, 4]], dtype=np.int16)
        alias = a
        try:
            if op == "@=":
                a @= b
                r = a
            else:
                r = a @ b if op == "@" else b @ a
            out = r.tolist()
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        print("buffer", name, op, out, a is alias, alias.tolist(), nested_reads)


# ---- (final review check) b's one pass checks its shape as it goes, as NumPy's discovery: a ragged b is refused where
# its raggedness is met, before a list shared 2**45 times over behind it is walked, and no provider in it is read
shared = [1]
for _ in range(45):
    shared = [shared, shared]
shared_r = [NestedR()]
for _ in range(45):
    shared_r = [shared_r, shared_r]
for name, b in (("ragged shared", [1, [1], shared]), ("ragged shared providers", [1, [1], shared_r])):
    for op in ("@", "@=", "b @ a"):
        del nested_reads[:]
        a = np.array([[2]])
        alias = a
        try:
            if op == "@":
                r = a @ b
            elif op == "@=":
                a @= b
                r = a
            else:
                r = b @ a
            out = r.tolist()
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        print(name, op, out, a is alias, alias.tolist(), nested_reads)


# ---- (final review check) a provider whose array is a string array is called once, its result refused as it is: a
# @= b raises NumPy's UFuncTypeError before any write (a @ b and b @ a raise too; Sagebrush's error there is its own:
# matmul of string arrays is not implemented)
str_calls = []


class StrThenInt:
    def __array__(self, dtype=None, copy=None):
        str_calls.append(1)
        return np.array([["x"]] if len(str_calls) == 1 else [[3]])


for name, make in (("S()", lambda: StrThenInt()), ("[S()]", lambda: [StrThenInt()])):
    for op in ("@", "@=", "b @ a"):
        del str_calls[:]
        a = np.array([[2]])
        alias = a
        try:
            if op == "@":
                a @ make()
            elif op == "@=":
                a @= make()
            else:
                make() @ a
            out = "no error"
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e) if op == "@=" else "raised"
        print("string provider", name, op, out, a is alias, alias.tolist(), len(str_calls))


# ---- (final review check) every array met in b's one pass adds its dimensions before more is walked, a string array a
# provider gave included: [S(), x] is ragged after 1 dimension, refused before x (a list shared 2**30 times over) is
# walked. And the size refused is the complete shape's: an empty b, any dimension 0, passes however large the others
class StrProvider:
    def __array__(self, dtype=None, copy=None):
        return np.array([["x"]])


class EmptyProvider:
    def __array__(self, dtype=None, copy=None):
        return big_empty


shared30 = [1]
for _ in range(30):
    shared30 = [shared30, shared30]
big_empty = np.empty((65537, 65536, 0, 1, 1), dtype=np.int8)
for name, make in (("[S(), x]", lambda: [StrProvider(), shared30]), ("(S(), x)", lambda: (StrProvider(), shared30)),
                   ("[[S()], [x]]", lambda: [[StrProvider()], [shared30]]), ("empty", lambda: big_empty),
                   ("[empty]", lambda: [big_empty]), ("(empty,)", lambda: (big_empty,)),
                   ("E()", lambda: EmptyProvider()), ("[E()]", lambda: [EmptyProvider()])):
    for op in ("@", "@=", "b @ a"):
        a = np.array([[2]])
        alias = a
        try:
            if op == "@":
                r = a @ make()
            elif op == "@=":
                a @= make()
                r = a
            else:
                r = make() @ a
            out = (r.dtype.name, r.shape)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        print("shape first", name, op, out, a is alias, alias.tolist())


# ---- (final review check) every element of b ends its shape where it lies, a scalar at its depth, an array of any
# dtype (a 0-d one included) past its dimensions: [np.array("x"), x], x a list of 0-d arrays shared 2**45 times over,
# is ragged after 1 dimension, refused before x is walked; and arrays beside lists, scalars and other arrays
leaf0 = np.array(1)
for _ in range(45):
    leaf0 = [leaf0, leaf0]
zeros = np.zeros
for name, make in (("[array('x'), x 0-d]", lambda: [np.array("x"), leaf0]),
                   ("[zeros(2), [[1],[2]]]", lambda: [zeros(2), [[1], [2]]]),
                   ("[[1,2], zeros((2,1))]", lambda: [[1, 2], zeros((2, 1))]),
                   ("[zeros(2), 5]", lambda: [zeros(2), 5]), ("[5, zeros(2)]", lambda: [5, zeros(2)]),
                   ("[[[1]], zeros(1)]", lambda: [[[1]], zeros(1)]), ("[zeros(1), [[1]]]", lambda: [zeros(1), [[1]]]),
                   ("[array(1), [1]]", lambda: [np.array(1), [1]]), ("[[1], array(1)]", lambda: [[1], np.array(1)]),
                   ("[array(1), 2]", lambda: [np.array(1), 2]), ("[array('x'), [1]]", lambda: [np.array("x"), [1]]),
                   ("[zeros((2,0)), [[],[]]]", lambda: [zeros((2, 0)), [[], []]]),
                   ("[zeros(2), zeros(3)]", lambda: [zeros(2), zeros(3)]),
                   ("[zeros((1,2)), zeros(2)]", lambda: [zeros((1, 2)), zeros(2)]),
                   ("[zeros(2), zeros((1,2))]", lambda: [zeros(2), zeros((1, 2))]),
                   ("[[zeros(2)], [[1,2]]]", lambda: [[zeros(2)], [[1, 2]]]),
                   ("[[array(1.), 2, array(3)]]", lambda: [[np.array(1.), 2, np.array(3)]])):
    for op in ("@", "@=", "b @ a"):
        a = np.ones((2, 2))
        alias = a
        try:
            if op == "@":
                r = a @ make()
            elif op == "@=":
                a @= make()
                r = a
            else:
                r = make() @ a
            out = (r.dtype.name, r.shape)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
        print("leaf", name, op, out, a is alias, alias.tolist())
