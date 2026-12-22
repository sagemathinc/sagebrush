# np.diff as NumPy 2.5.1's (numpy/lib/_function_base_impl.py): __array_function__ dispatch on a, prepend and append; the
# prepend/append pads made arrays (asanyarray), broadcast to the input's shape with one along the axis and concatenated
# with it in one call (one result_type over all three); n and axis read as indexes; then not_equal for a bool array,
# subtract otherwise, each a ufunc over the whole slices.  (Codex audit B1440: every finding, with controls.)
import numpy as np
import warnings
from decimal import Decimal


def show(tag, f):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = f()
        ws = sorted({"%s: %s" % (x.category.__name__, x.message) for x in w})
        print(tag, "|", repr(r), "|", getattr(r, "dtype", type(r).__name__), *(["| warns", ws] if ws else []))
    except Exception as e:
        print(tag, "| !!", type(e).__name__, e)


# 1 (P1): three-way promotion, one result_type over a, prepend and append
i8 = np.array([-1], np.int8)
show("1 three-way", lambda: np.diff(i8, prepend=np.uint16(0), append=np.float32(2 ** 24)))
show("1 three-way n=4", lambda: np.diff(i8, n=4, prepend=np.uint16(0), append=np.float32(2 ** 24)))
show("1 three-way arrays", lambda: np.diff(i8, prepend=np.array([0], np.uint16), append=np.array([2 ** 24], np.float32)))
show("1 control two-way", lambda: np.diff(i8, append=np.float32(2 ** 24)))
show("1 control int8 uint8", lambda: np.diff(i8, prepend=np.uint8(200)))
show("1 control python int", lambda: np.diff(i8, prepend=300))
show("1 control python float", lambda: np.diff(np.array([1], np.float32), prepend=0.5))
show("1 control bool pads int", lambda: np.diff([True], prepend=1, append=2))

# 2 (P1): a Decimal pad makes an object array
show("2 decimal append", lambda: np.diff([2 ** 53], append=Decimal(2 ** 53 + 1)))
show("2 decimal prepend", lambda: np.diff([1.5, 2.5], prepend=Decimal("0.5")))
show("2 decimal list", lambda: np.diff([1, 2], append=[Decimal(5)]))

# 3 (P1): object subtraction runs as one ufunc over the slices, in the result's (row-major) order
class T:
    count = 0

    def __sub__(self, other):
        T.count += 1
        return T.count

    def __rsub__(self, other):
        T.count += 1
        return T.count


def counted(f):
    T.count = 0
    return f()


show("3 axis0 prepend", lambda: counted(lambda: np.diff(np.full((2, 2), T(), dtype=object), axis=0, prepend=T())))
show("3 axis0", lambda: counted(lambda: np.diff(np.full((3, 2), T(), dtype=object), axis=0)))
show("3 axis1", lambda: counted(lambda: np.diff(np.full((2, 3), T(), dtype=object), axis=1)))
show("3 axis0 n=2", lambda: counted(lambda: np.diff(np.full((3, 2), T(), dtype=object), axis=0, n=2)))
show("3 3-d axis1", lambda: counted(lambda: np.diff(np.full((2, 2, 2), T(), dtype=object), axis=1)))
show("3 empty", lambda: counted(lambda: np.diff(np.full((0, 2), T(), dtype=object), axis=0)))


# 4 (P1): __array_function__ on a, prepend or append
class D:
    def __array_function__(self, func, types, args, kwargs):
        return 42


class E:
    def __array_function__(self, func, types, args, kwargs):
        return (func is np.diff, [t.__name__ for t in types], len(args), sorted(kwargs))


class N:
    def __array_function__(self, func, types, args, kwargs):
        return NotImplemented


show("4 append D n=0", lambda: np.diff([True], n=0, append=D()))
show("4 prepend D", lambda: np.diff([1, 2], prepend=D()))
show("4 a D", lambda: np.diff(D()))
show("4 E args", lambda: np.diff(E(), 2, prepend=E(), append=0))
show("4 E kwargs", lambda: np.diff([1], n=1, axis=0, append=E()))
show("4 N", lambda: np.diff([1, 2], append=N()))
show("4 N and E", lambda: np.diff(N(), append=E()))
show("4 control list pad", lambda: np.diff([1, 2], append=[D()]))

# 5 (P2): n and axis are indexes: an index array refused
show("5 axis array", lambda: np.diff([True, False], axis=np.array([0]), append=True))
show("5 n array", lambda: np.diff([True, False], n=np.array([1]), prepend=True))
show("5 n 0-d array", lambda: np.diff([1, 4, 9], n=np.array(1)))
show("5 axis 0-d array", lambda: np.diff([1, 4, 9], axis=np.array(0)))
show("5 n int16", lambda: np.diff([1, 4, 9], n=np.int16(2)))
show("5 n float", lambda: np.diff([1, 4, 9], n=1.0))
show("5 n bool", lambda: np.diff([1, 4, 9], n=True))
show("5 axis out of range", lambda: np.diff([1, 4, 9], axis=1))
show("5 n negative", lambda: np.diff([1, 4, 9], n=-1))
show("5 0-d", lambda: np.diff(np.array(5)))

# 6 (P2): the values of subtract's floating-point errors, quiet.  (Left: NumPy's warnings and errstate's raise; the
# runtime's array ufuncs set no floating-point status yet.)
def quiet(f):
    with np.errstate(all="ignore"):
        return f()


show("6 inf-inf", lambda: quiet(lambda: np.diff([np.inf], append=np.inf)))
show("6 overflow", lambda: quiet(lambda: np.diff(np.array([-3e38, 3e38], np.float32))))
show("6 control finite", lambda: np.diff([1.0, 2.5]))

# 7 (P2): a 0-d object pad is one element
p = np.empty((), dtype=object)
p[()] = np.array([1, 2])
show("7 0-d object pad", lambda: np.diff([5], append=p))
q = np.empty((), dtype=object)
q[()] = [1, 2]
show("7 0-d object list pad", lambda: np.diff(np.array([[1], [2]], dtype=object), append=q))

# 8 (P2): a byte buffer pad is a uint8 array
show("8 bytearray", lambda: np.diff([True], append=bytearray(b"\x02")))
show("8 memoryview", lambda: np.diff([True], append=memoryview(b"\x02")))
show("8 bytearray prepend int", lambda: np.diff([10, 20], prepend=bytearray(b"\x05")))

# 10 (P2): str pads: subtract has no loop for them.  (Left, 9: a bytes pad, which needs the S dtype.)
show("10 str pad", lambda: np.diff([True], append="x"))
show("10 str pad empty", lambda: np.diff(np.empty(0, dtype=bool), n=2, append="x"))
show("10 str arrays", lambda: np.diff(np.array(["a", "b"])))

# 11 (P2): np._NoValue is the omission sentinel
show("11 prepend _NoValue", lambda: np.diff([True], prepend=np._NoValue))
show("11 append _NoValue", lambda: np.diff([1, 3], append=np._NoValue))
show("11 control None", lambda: np.diff([1, 3], append=None))

# 12 (P2): a Fortran-order input's differences.  (Left: their layout, which NumPy's ufunc keeps (order 'K') and the
# runtime's makes C.)
fa = np.asfortranarray([[1, 2, 4], [5, 9, 17]])


def layout(r):
    return r.tolist(), r.dtype


show("12 fortran prepend", lambda: layout(np.diff(fa, prepend=0)))
show("12 fortran", lambda: layout(np.diff(fa)))
show("12 fortran axis0", lambda: layout(np.diff(fa, axis=0, append=0)))
show("12 control C", lambda: layout(np.diff(np.ascontiguousarray(fa), prepend=0)))

# 13 (P3): a complex NaN difference (only its NaN and imaginary part: the real NaN's sign is the platform's)
c = np.diff(np.array([complex(np.nan, 1), complex(-np.nan, 0)], dtype=np.complex64))
print("13 complex nan", np.isnan(c.real).tolist(), c.imag.tolist(), c.dtype)

# 14 (P3): a float32 axis in NumPy's words
show("14 float32 axis", lambda: np.diff([True], axis=np.float32(0), append=True))
show("14 float axis", lambda: np.diff([1, 2], axis=0.0))
show("14 str axis", lambda: np.diff([1, 2], axis="0"))

# 15 (P3): the qualified operand name in the object subtraction's TypeError
pd = np.empty((), dtype=object)
pd[()] = Decimal("1.5")
show("15 decimal name", lambda: np.diff([0.0], prepend=pd))
show("15 fraction name", lambda: np.diff(np.array([1.5], dtype=object), prepend=__import__("fractions").Fraction(1, 2)))
show("15 control decimal ok", lambda: np.diff(np.array([Decimal(1)], dtype=object), prepend=pd))

# controls: ordinary diffs
show("c bool", lambda: np.diff([True, False, False, True]))
show("c bool n=2", lambda: np.diff([True, False, True], n=2))
show("c n=0 list", lambda: np.diff([1, 2], n=0))
show("c n over", lambda: np.diff([1, 2, 3], n=5))
show("c 2-d axis0", lambda: np.diff([[1, 2], [4, 8]], axis=0))
show("c uint8 wrap", lambda: np.diff(np.array([5, 3], np.uint8)))
show("c prepend list 2-d", lambda: np.diff([[1, 2], [4, 8]], axis=0, prepend=[[0, 0]]))
show("c prepend wrong shape", lambda: np.diff([[1, 2], [4, 8]], axis=0, prepend=[0, 0, 0]))

# the pieces under them
import operator
show("r result_type 3", lambda: np.result_type(i8, np.array([0], np.uint16), np.array([1], np.float32)))
show("r result_type 3 order", lambda: np.result_type(np.float32, np.int8, np.uint16))
show("r result_type pairwise", lambda: np.result_type(np.int8, np.uint16))
show("r result_type 4", lambda: np.result_type(np.uint64, np.int8, np.float32, np.int16))
show("r result_type weak", lambda: np.result_type(np.int8, np.uint16, np.float32, 1.5))
show("r concatenate 3", lambda: np.concatenate([np.array([1], np.int16), np.array([2], np.uint32), np.array([3], np.complex64)]))
show("r concatenate 2", lambda: np.concatenate([np.array([1], np.int8), np.array([2], np.uint8)]))
show("r asarray decimal", lambda: np.asarray(Decimal("1.5")))
show("r array decimals", lambda: np.array([Decimal(1), Decimal(2)]))
show("r array fraction", lambda: np.array(__import__("fractions").Fraction(1, 3)))
show("r asarray decimal float", lambda: np.asarray(Decimal("1.5"), dtype=float))
show("r asarray bytearray", lambda: np.asarray(bytearray(b"\x01\xff")))
show("r asarray bytearray int8", lambda: np.asarray(bytearray(b"\x01\xff"), dtype=np.int8))
show("r asarray memoryview", lambda: np.asarray(memoryview(bytearray(b"\x01\x02\x03\x04")).cast("h")))
show("r index 1-d", lambda: operator.index(np.array([0])))
show("r index 0-d", lambda: operator.index(np.array(3)))
show("r index 2-d", lambda: operator.index(np.array([[1]])))
show("r float - decimal", lambda: 1.5 - Decimal(1))
show("r decimal attr", lambda: Decimal(1).nope)
show("r broadcast_to object", lambda: np.broadcast_to(p, (2,)))
show("r subtract str", lambda: np.subtract(np.array(["a"]), np.array(["b"])))
show("r maximum str int", lambda: np.maximum(np.array(["a"]), np.array([1])))
show("r 4 ndarray and E", lambda: np.diff(np.array([1, 2]), append=E()))

# Codex review, round 1 (each finding, with its neighbours)
# R1: an object subtract visits the elements in memory order (NumPy's iterator, order 'K'), a concatenated array's as
# np.concatenate lays it out
def ticks(a, **kw):
    T.count = 0
    return np.diff(a, **kw).tolist()


def tfull(s):
    return np.full(s, T(), dtype=object)


show("R1 fortran axis0", lambda: ticks(tfull((3, 3)).T, axis=0))
show("R1 fortran axis1", lambda: ticks(tfull((3, 3)).T, axis=1))
show("R1 fortran prepend", lambda: ticks(tfull((3, 3)).T, axis=0, prepend=T()))
show("R1 fortran prepend axis1", lambda: ticks(tfull((3, 3)).T, axis=1, prepend=T()))
show("R1 C prepend", lambda: ticks(tfull((2, 3)), axis=0, prepend=T()))
show("R1 fortran append array", lambda: ticks(tfull((3, 3)).T, axis=0, append=tfull((1, 3))))
show("R1 fortran append C", lambda: ticks(tfull((2, 2)).T, axis=0, append=tfull((2, 2))))
show("R1 C append fortran", lambda: ticks(tfull((2, 2)), axis=0, append=tfull((2, 2)).T))
show("R1 transposed 3-d", lambda: ticks(tfull((2, 3, 4)).transpose(2, 0, 1), axis=1))
show("R1 fortran 3-d prepend", lambda: ticks(tfull((2, 3, 4)).T, axis=2, prepend=T()))
show("R1 fortran n=2", lambda: ticks(tfull((4, 3)).T, axis=1, n=2))
show("R1 reversed", lambda: ticks(tfull((3, 3)).T[::-1], axis=1))
show("R1 reversed 1-d", lambda: ticks(tfull(5)[::-1]))
show("R1 strided", lambda: ticks(tfull((4, 6))[:, ::2], axis=0))
show("R1 broadcast", lambda: ticks(np.broadcast_to(tfull((3, 1)), (3, 3)), axis=1))

# R2: a large buffer converted from its bytes, never through a list
show("R2 large memoryview", lambda: np.asarray(memoryview(bytes(8 * 1024 * 1024))).shape)
show("R2 large bytearray", lambda: np.asarray(bytearray(4 * 1024 * 1024))[-3:])
show("R2 strided memoryview", lambda: np.asarray(memoryview(bytes(range(10)))[1::3]))
show("R2 int16 strided", lambda: np.asarray(memoryview(bytearray(range(12))).cast("h")[::2]))
show("R2 int8", lambda: np.asarray(memoryview(bytes([1, 255, 128])).cast("b")))
show("R2 bool", lambda: np.asarray(memoryview(bytes([0, 1, 0])).cast("?")))
show("R2 float32", lambda: np.asarray(memoryview(bytearray(b"\x00\x00\xc0\x3f")).cast("f")))
show("R2 float64 to int32", lambda: np.asarray(memoryview(bytearray(b"\x00" * 6 + b"\xf8\x3f")).cast("d"), dtype=np.int32))


# R3: a 0-d array kept among Decimals, and ndarray's operators with a Decimal or Fraction: NumPy's object loop
from fractions import Fraction


class DD(Decimal):
    pass


show("R3 decimal and 0-d", lambda: np.diff([Decimal(3), np.array(7)]))
show("R3 0-d and decimal", lambda: np.diff([np.array(7), Decimal(3)]))
show("R3 asarray", lambda: [type(v).__name__ for v in np.asarray([Decimal(3), np.array(7)])])
show("R3 0-d minus", lambda: np.array(7) - Decimal(3))
show("R3 reflected", lambda: Decimal(3) - np.array(7))
show("R3 1-d", lambda: np.array([7, 8]) - Decimal(3))
show("R3 2-d transposed", lambda: np.arange(4).reshape(2, 2).T - Decimal(1))
show("R3 float fraction", lambda: np.array([7.5]) * Fraction(1, 2))
show("R3 bool", lambda: np.array([True]) + Decimal(1))
show("R3 complex", lambda: np.array([1 + 2j]) + Fraction(1, 2))
show("R3 float32", lambda: np.array([1.5], np.float32) + Fraction(1, 2))
show("R3 pow", lambda: np.array([2]) ** Decimal(3))
show("R3 mod", lambda: np.array([7]) % Decimal(3))
show("R3 truediv", lambda: np.array([7]) / Decimal(2))
show("R3 rfloordiv", lambda: Decimal(7) // np.array([2]))
show("R3 and", lambda: np.array([7]) & Fraction(3))
show("R3 subclass", lambda: np.array([7]) - DD(3))
show("R3 empty", lambda: np.zeros((0,)) - Decimal(3))
show("R3 eq", lambda: np.array([1, 2]) == Decimal(1))
show("R3 lt 0-d", lambda: np.array(7) < Decimal(3))
show("R3 ge fraction", lambda: np.array([1, 2]) >= Fraction(3, 2))


# R4: a released memoryview is one object
def released():
    v = memoryview(b"ab")
    v.release()
    return v


show("R4 released append", lambda: np.diff([True], append=released()))
show("R4 released asarray", lambda: (np.asarray(released()).dtype, np.asarray(released()).shape))
show("R4 released nested", lambda: (np.asarray([released(), released()]).dtype, np.asarray([released(), released()]).shape))

# R5: copy=False of a buffer that needs a cast is NumPy's ValueError; copy=True copies
show("R5 cast copy=False", lambda: np.asarray(bytearray([1, 2]), dtype=np.int16, copy=False))
show("R5 array cast copy=False", lambda: np.array(memoryview(bytearray([1, 2])), dtype=float, copy=False))


def copied():
    b = bytearray([1, 2])
    a = np.array(b)
    b[0] = 7
    return a


show("R5 array copies", copied)

# R6: a 64-bit integer buffer past 2**53 cast to a dtype, from its integers
def wide(fmt, *vals):
    v = memoryview(bytearray(8 * len(vals))).cast(fmt)
    for i, x in enumerate(vals):
        v[i] = x
    return v


show("R6 int64 to float", lambda: layout(np.asarray(wide("q", 2 ** 53 + 1, 2 ** 53 + 2), dtype=float)))
show("R6 uint64 to float", lambda: layout(np.asarray(wide("Q", 2 ** 53 + 1, 2 ** 64 - 1), dtype=float)))
show("R6 to float32 rounded once", lambda: layout(np.asarray(wide("q", (1 << 62) + (1 << 38) + 1, 2 ** 53 + 2), dtype=np.float32)))
show("R6 to complex", lambda: layout(np.asarray(wide("q", 2 ** 53 + 1, -2 ** 63), dtype=complex)))
show("R6 to complex64", lambda: layout(np.asarray(wide("q", 2 ** 53 + 1), dtype=np.complex64)))
show("R6 to int32", lambda: layout(np.asarray(wide("q", 2 ** 53 + 1, -2 ** 63), dtype=np.int32)))
show("R6 to uint8", lambda: layout(np.asarray(wide("Q", 2 ** 64 - 1, 2 ** 63), dtype=np.uint8)))
show("R6 to int8", lambda: layout(np.asarray(wide("Q", 2 ** 64 - 1, 2 ** 63), dtype=np.int8)))
show("R6 to bool", lambda: layout(np.asarray(wide("q", 2 ** 53 + 1, 0), dtype=bool)))
show("R6 uint64 to int64", lambda: layout(np.asarray(wide("Q", 2 ** 64 - 1, 2 ** 63), dtype=np.int64)))
show("R6 held exactly", lambda: layout(np.asarray(wide("q", 2 ** 53 + 2, -5))))
show("R6 small", lambda: layout(np.diff(wide("q", 3, 10))))

# R7: a buffer nested in a list is a sequence of its items
show("R7 nested pad", lambda: np.diff([[True, False]], axis=0, append=[bytearray([2, 3])]))
show("R7 nested memoryview", lambda: np.diff([memoryview(b"\x02\x03")]))
show("R7 two bytearrays", lambda: np.asarray([bytearray([2, 3]), bytearray([4, 5])]))
show("R7 bytearray and list", lambda: np.asarray([bytearray([2, 3]), [4, 5]]))
show("R7 bytearray and floats", lambda: np.asarray([bytearray(b"ab"), [1.5, 2]]))
show("R7 int16 view and list", lambda: np.asarray([memoryview(b"\x01\x02").cast("h"), [1]]))
show("R7 with dtype", lambda: np.asarray([bytearray(b"ab")], dtype=float))
show("R7 empty", lambda: np.asarray([bytearray(b"")]))
show("R7 nested twice", lambda: np.array([[bytearray(b"a")], [bytearray(b"b")]]))
show("R7 inhomogeneous decimal", lambda: np.asarray([bytearray(b"ab"), Decimal(1)]))
show("R7 inhomogeneous str", lambda: np.asarray([bytearray(b"ab"), "xy"]))


# R8: __array_function__ read from the type: a staticmethod or classmethod gets the operand too, a property is no callable
class S4:
    @staticmethod
    def __array_function__(func, types, args, kwargs):
        return 7


class S5:
    @staticmethod
    def __array_function__(self, func, types, args, kwargs):
        return 8


class C5:
    @classmethod
    def __array_function__(cls, func, types, args, kwargs):
        return 7


class C6:
    @classmethod
    def __array_function__(cls, self, func, types, args, kwargs):
        return (cls.__name__, type(self).__name__)


class P:
    @property
    def __array_function__(self):
        return lambda func, types, args, kwargs: 7


show("R8 staticmethod four", lambda: np.diff(S4()))
show("R8 staticmethod five", lambda: np.diff(S5()))
show("R8 classmethod", lambda: np.diff(C5()))
show("R8 classmethod six", lambda: np.diff(C6()))
show("R8 property", lambda: np.diff(P()))


# R9: the public function's __wrapped__ is the implementation
class W:
    def __array_function__(self, func, types, args, kwargs):
        return func.__wrapped__([1, 4])


show("R9 wrapped", lambda: np.diff(W()))
show("R9 names", lambda: (np.diff.__name__, np.diff.__wrapped__.__name__))
show("R9 wrapped call", lambda: np.diff.__wrapped__([[1, 3], [2, 7]], axis=0))

# R10: a string array with an object array: the object loop
us, ob = np.array(["a"]), np.array(["b"], dtype=object)
show("R10 maximum", lambda: np.maximum(us, ob))
show("R10 minimum", lambda: np.minimum(us, ob))
show("R10 fmax", lambda: np.fmax(ob, us))
show("R10 fmin", lambda: np.fmin(us, ob))
show("R10 subtract", lambda: np.subtract(us, ob))
show("R10 subtract reflected", lambda: np.subtract(ob, us))
show("R10 maximum int object", lambda: np.maximum(us, np.array([1], dtype=object)))
show("R10 broadcast", lambda: np.maximum(np.array(["a", "c"]), np.array("b", dtype=object)))
show("R10 control no object", lambda: np.maximum(us, np.array(["b"])))
show("R10 control int", lambda: np.subtract(us, 1))


# R11: an object with __array__ among Decimals is kept itself
class A7:
    def __array__(self, dtype=None, copy=None):
        return np.array(7)


show("R11 first", lambda: [type(v).__name__ for v in np.asarray([A7(), Decimal(3)])])
show("R11 last", lambda: [type(v).__name__ for v in np.asarray([Decimal(3), A7()])])
show("R11 with str", lambda: [type(v).__name__ for v in np.asarray([A7(), "x", Decimal(3)])])
show("R11 nested", lambda: [[type(v).__name__ for v in r] for r in np.asarray([[A7(), Decimal(3)], [1, 2]])])


# F1-F3 (final round): the object loops visit elements in NumPy's iterator order (the operands' memory order), and a
# type's __array_function__ is read once
from fractions import Fraction


def ticks(base=object):
    c = iter(range(1, 100))

    class T(base):
        def __rsub__(self, o):
            return next(c)

        def __sub__(self, o):
            return next(c)

        def __radd__(self, o):
            return next(c)

        def __gt__(self, o):
            return next(c) % 2 == 0

    return T


def ticks_d():
    c = iter(range(1, 100))

    class TD(Decimal):
        def __rmul__(self, o):
            return next(c)

    return TD


s23 = np.array([["a", "b", "c"], ["d", "e", "f"]])
s3 = np.array([str(i) for i in range(24)]).reshape(2, 3, 4)
show("F1 transposed", lambda: np.subtract(s23.T, np.array(ticks()(), dtype=object)).tolist())
show("F1 reversed", lambda: np.subtract(s23[:, ::-1], np.array(ticks()(), dtype=object)).tolist())
show("F1 reversed transposed", lambda: np.subtract(s23[::-1].T, np.array(ticks()(), dtype=object)).tolist())
show("F1 object first", lambda: np.subtract(np.array(ticks()(), dtype=object), s23.T).tolist())
show("F1 3-d", lambda: np.subtract(s3.transpose(1, 2, 0), np.array(ticks()(), dtype=object)).tolist())
show("F1 3-d stepped", lambda: np.subtract(s3[:, ::2, ::-1].transpose(2, 0, 1), np.array(ticks()(), dtype=object)).tolist())
show("F1 operands disagree", lambda: np.subtract(s23.T, np.array([[ticks()()] * 2] * 3, dtype=object)).tolist())
show("F1 maximum transposed", lambda: np.maximum(s23.T, np.array("c", dtype=object)).tolist())
a23 = np.arange(6).reshape(2, 3)
a3 = np.arange(24).reshape(2, 3, 4)
show("F2 transposed", lambda: (a23.T - ticks(Fraction)(1)).tolist())
show("F2 reflected", lambda: ticks(Fraction)(1) - a23.T)
show("F2 add", lambda: (a23.T + ticks(Fraction)(1)).tolist())
show("F2 reversed", lambda: (a23[:, ::-1] - ticks(Fraction)(1)).tolist())
show("F2 reversed transposed", lambda: (a23[::-1].T - ticks(Fraction)(1)).tolist())
show("F2 compare", lambda: (a23.T < ticks(Fraction)(1)).tolist())
show("F2 Decimal", lambda: (a23.T * ticks_d()(1)).tolist())
show("F2 3-d", lambda: (a3.transpose(2, 0, 1) - ticks(Fraction)(1)).tolist())
show("F2 3-d stepped", lambda: (a3[:, ::2, ::-1].transpose(1, 2, 0) - ticks(Fraction)(1)).tolist())
show("F2 Fortran", lambda: (np.asfortranarray(a23) - ticks(Fraction)(1)).tolist())
show("F2 broadcast", lambda: (np.broadcast_to(np.arange(3), (2, 3)).T - ticks(Fraction)(1)).tolist())
calls = []


class Once:
    def __get__(self, instance, owner):
        calls.append(owner.__name__)
        return lambda *args: len(calls)


class AO:
    __array_function__ = Once()


class BO(AO):
    pass


def af(**kw):
    calls.clear()
    return np.diff(AO(), **kw), list(calls)


show("F3 two of a type", lambda: af(append=AO()))
show("F3 three of a type", lambda: af(prepend=AO(), append=AO()))
show("F3 a subclass", lambda: af(append=BO()))
show("F3 one", lambda: af())

# F4: ragged data with a float where Sage mode's rational sits (sage-tests/test_numpy_sage_numbers.sage gives the
# rational the same rows): NumPy's ValueError, the float a scalar at its depth
show("F4 float then list", lambda: np.array([0.5, [3, 4]]))
show("F4 float then empty list", lambda: np.array([0.5, []]))
show("F4 list then float", lambda: np.array([[3, 4], 0.5]))
show("F4 nested float then float", lambda: np.array([[0.5], 0.5]))
show("F4 float beside a deeper list", lambda: np.array([[0.5, [3]]]))
show("F4 integral float then list", lambda: np.array([3.0, [3, 4]]))
show("F4 float with a dtype", lambda: np.array([0.5, [3, 4]], dtype=float))
show("F4 float then list as objects", lambda: np.array([0.5, [3, 4]], dtype=object))
