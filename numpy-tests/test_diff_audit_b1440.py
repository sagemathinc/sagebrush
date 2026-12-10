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
