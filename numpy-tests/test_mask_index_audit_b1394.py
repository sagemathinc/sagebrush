# Audit B1394: boolean mask indexing with zero-length axes, and the order of NumPy's index errors
# (each entry classified first, then too many indices, then each boolean array's shape, then integer
# bounds and slice steps), the mismatch diagnostic's exact axis length, and the value checks of an
# assignment through a mask or an index array.
import numpy as np


def show(label, f):
    try:
        r = f()
        if isinstance(r, np.ndarray):
            r = ("array", r.shape, r.dtype.str, r.tolist())
        print(label, repr(r))
    except Exception as e:
        print(label, type(e).__name__, e)


def setv(shape, key, v, dtype=float):
    def f():
        a = np.zeros(shape, dtype=dtype)
        a[key] = v
        return a
    return f


# P1: a nested boolean list takes as many axes as its rank, so the ellipsis expands to fewer
show("nested list, ellipsis", lambda: np.empty((1, 1, 0))[[[True]], ...].shape)
show("nested array, ellipsis (control)", lambda: np.empty((1, 1, 0))[np.array([[True]]), ...].shape)
show("nested list (1,2), ellipsis", lambda: np.empty((1, 2, 0))[[[True, False]], ...].shape)
show("nested list, values", lambda: np.arange(6.0).reshape(1, 2, 3)[[[True, False]], ...])
show("nested tuple after ellipsis", lambda: np.arange(4).reshape(2, 2)[..., ((True, False), (False, True))])
show("nested list after ellipsis, mismatch", lambda: np.arange(6).reshape(2, 3)[..., [[True, False, True]]])
show("nested list and an integer: too many", lambda: np.zeros((2, 3))[[[True]], 9])
show("nested list and an integer", lambda: np.arange(6).reshape(1, 2, 3)[[[True, False]], 1])
show("ellipsis, nested tuple (1,2) on (0,1,2)", lambda: np.zeros((0, 1, 2), np.int8)[..., ((False, False),)])
show("nested list 3-d on 4-d", lambda: np.zeros((2, 3, 4))[[[True, False, True]], ...].shape)

# P2: an empty mask does not hide a 0-d integer array's bounds
show("empty mask, 0-d index out of bounds", lambda: np.empty((0, 0))[np.empty(0, bool), np.array(0)].shape)
show("empty mask, 1-d index (control)", lambda: np.empty((0, 0))[np.empty(0, bool), np.array([0])].shape)
show("empty mask, 0-d -1", lambda: np.zeros((0, 0))[np.empty(0, bool), np.array(-1)].shape)
show("empty mask, 0-d uint8", lambda: np.zeros((0, 0))[np.empty(0, bool), np.array(0, np.uint8)].shape)
show("0-d index, then empty mask", lambda: np.zeros((2, 0))[np.array(5), np.empty(0, bool)].shape)
show("empty mask, int out of bounds", lambda: np.empty((0, 3))[np.empty(0, bool), 5].shape)
show("empty mask, 0-d uint64 past int64", lambda: np.zeros((0, 0))[np.empty(0, bool), np.array(2**63, np.uint64)].shape)
show("0-d index in bounds", lambda: np.arange(6).reshape(2, 3)[np.array(1), np.array([True, False, True])])

# P2: a boolean array's shape is checked before slice steps and integer bounds
show("zero step, mismatched mask", lambda: np.empty((1, 0))[::0, np.array([False])])
show("zero step, empty mask (control)", lambda: np.empty((1, 0))[::0, np.empty(0, bool)])
show("zero step after mismatched mask", lambda: np.zeros((2, 3))[np.array([True]), ::0])
show("zero step after matching mask", lambda: np.zeros((2, 3))[np.array([True, True]), ::0])
show("int out of bounds, mismatched mask", lambda: np.zeros((2, 3))[5, np.array([True])])
show("mismatched mask, int out of bounds", lambda: np.zeros((2, 3))[np.array([True]), 5])
show("zero step, index list", lambda: np.zeros((2, 3))[::0, [5]])

# entries classified before too many indices and the mask shapes
show("float array, too many", lambda: np.zeros((2, 3))[np.array(1.0), 0, 0])
show("float, too many", lambda: np.zeros((2, 3))[0, 0, 1.0])
show("float between two ellipses", lambda: np.zeros((2, 3))[..., 1.0, ...])
show("mismatched mask, float array", lambda: np.zeros((2, 3))[np.array([True]), np.array([1.0])])
show("mismatched mask, float", lambda: np.zeros((2, 3))[np.array([True]), 1.5])
show("mismatched mask, string array", lambda: np.zeros((2, 3))[np.array([True]), np.array(["a"])])
show("string array", lambda: np.zeros((2, 3))[np.array(["a"])])
show("mask, too many", lambda: np.zeros((2, 3))[np.array([True]), 0, 0])

# P3: the mismatch names an axis longer than 2**53 exactly
show("long axis 0", lambda: np.empty((2**62, 0), dtype=np.int8)[np.array([True])])
show("long axis 1", lambda: np.empty((0, 2**55), dtype=np.int8)[np.zeros((0, 1), bool)])
show("long axis 1, slice", lambda: np.empty((0, 2**55), dtype=np.int8)[:, np.array([True])])

# controls: masks with zero-length axes
show("empty mask (0,)", lambda: np.arange(6).reshape(2, 3)[np.array([], dtype=bool)])
show("empty mask (2,0)", lambda: np.zeros((2, 3))[np.zeros((2, 0), bool)])
show("empty mask (1,0)", lambda: np.zeros((2, 3))[np.zeros((1, 0), bool)])
show("empty mask (0,4)", lambda: np.zeros((2, 3))[np.zeros((0, 4), bool)])
show("full mask", lambda: np.arange(6).reshape(2, 3)[np.array([[True, False, True], [False, True, False]])])
show("row mask", lambda: np.arange(6).reshape(2, 3)[[True, False]])
show("mask, newaxis", lambda: np.arange(6).reshape(2, 3)[None, np.array([True, False]), 0])
show("int list, mask", lambda: np.arange(6).reshape(2, 3)[np.array([0]), np.array([True, False, True])])

# assignment through a single boolean array of the array's rank: a value of at most one dimension,
# one element or one per True
show("mask set (1,2)", setv((4,), np.array([1, 1, 0, 0], bool), np.ones((1, 2))))
show("mask set (1,)", setv((4,), np.array([1, 1, 0, 0], bool), np.ones((1,))))
show("mask set (2,1)", setv((4,), np.array([1, 1, 0, 0], bool), np.ones((2, 1))))
show("mask set nested list", setv((4,), np.array([1, 1, 0, 0], bool), [[1, 2]]))
show("mask set 3 into 2", setv((4,), np.array([1, 1, 0, 0], bool), np.ones(3)))
show("mask set 0 into 2", setv((4,), np.array([1, 1, 0, 0], bool), np.ones(0)))
show("mask set 2 into 0", setv((4,), np.zeros(4, bool), np.ones(2)))
show("mask set 1 into 0", setv((4,), np.zeros(4, bool), np.ones(1)))
show("mask set (0,0) into 0", setv((4,), np.zeros(4, bool), np.ones((0, 0))))
show("2-d mask set 3", setv((2, 2), np.array([[1, 0], [1, 1]], bool), np.arange(3.0)))
show("2-d mask set (1,3)", setv((2, 2), np.array([[1, 0], [1, 1]], bool), np.ones((1, 3))))
show("2-d mask set 2", setv((2, 2), np.array([[1, 0], [1, 1]], bool), np.ones(2)))
show("tuple mask set (1,2)", setv((4,), (np.array([1, 1, 0, 0], bool),), np.ones((1, 2))))
show("mask, ellipsis set (1,2)", setv((4,), (np.array([1, 1, 0, 0], bool), Ellipsis), np.ones((1, 2))))
show("list mask set (1,1)", setv((2,), [True, False], np.ones((1, 1))))
show("0-d mask on 0-d set (1,2)", setv((), np.array(True), np.ones((1, 2))))
show("object mask set (1,2)", setv((2,), np.array([True, True]), np.ones((1, 2)), object))
show("string mask set (1,2)", setv((2,), np.array([True, True]), np.full((1, 2), "b"), "U2"))
show("row mask set (1,1,2)", setv((2, 2), np.array([1, 0], bool), np.ones((1, 1, 2))))

# assignment through an index: the value broadcast to the result, in NumPy's words, before the index
# arrays are bounded
show("row mask set (3,2)", setv((2, 2), np.array([1, 0], bool), np.ones((3, 2))))
show("mask, int set (3,)", setv((2, 2), (np.array([1, 0], bool), 0), np.ones(3)))
show("list set (3,2)", setv((2, 2), ([0, 1], slice(None)), np.ones((3, 2))))
show("list set (2,1,3)", setv((2, 3), [1], np.ones((2, 1, 3))))
show("list set (1,1,3)", setv((2, 3), [1], np.ones((1, 1, 3))))
show("out-of-bounds list, bad value", setv((0,), [0], np.ones(2)))
show("out-of-bounds list, good value", setv((0,), [0], np.ones(1)))
show("int then out-of-bounds list", setv((0, 3), (0, [0]), np.ones(5)))
show("out-of-bounds list then int", setv((0, 3), ([0], 0), np.ones(5)))
show("list, out-of-bounds list, bad value", setv((2, 3), ([0], [7]), np.ones(5)))
show("list, out-of-bounds list", setv((2, 3), ([0], [7]), np.ones(1)))
show("broadcast lists, bad value", setv((2, 3), ([[0]], [7, 0]), np.ones(3)))
show("string list set (2,2)", setv((2,), [0, 1], np.full((2, 2), "b"), "U2"))
show("object list set (2,2)", setv((2,), [0, 1], np.ones((2, 2)), object))

# an empty result takes an empty value with more leading axes
show("empty result, (2,1,0)", lambda: setv((2, 0), np.array([True, True]), np.empty((2, 1, 0)))().shape)
show("empty result, (3,2,0)", lambda: setv((2, 0), [0, 1], np.empty((3, 2, 0)))().shape)
show("empty result, (5,0,3)", lambda: setv((2, 3), np.array([False, False]), np.empty((5, 0, 3)))().shape)
show("empty result, (5,1,3)", lambda: setv((2, 3), np.array([False, False]), np.empty((5, 1, 3)))().shape)
show("empty result, (5,2,1)", lambda: setv((2, 0), [0, 1], np.empty((5, 2, 1)))().shape)
show("empty result, (5,0)", lambda: setv((2, 0), [0, 1], np.empty((5, 0)))().shape)
show("result, (0,2,3)", lambda: setv((2, 3), [0, 1], np.empty((0, 2, 3)))().shape)

# a mask read from bytes other than 0 and 1 selects where the byte is nonzero
m = np.frombuffer(bytes([0, 2, 1, 255]), dtype=bool)
show("bytes mask", lambda: np.arange(4)[m])
show("bytes mask 2-d", lambda: np.arange(8).reshape(4, 2)[m])


# an object's __index__ read as operator.index reads it: a result that is no int (None, Ellipsis, a slice, a
# float), an error raised in it, or a result past int64 makes the index invalid, nothing assigned; True is 1
class Idx:
    def __init__(self, f):
        self.f = f

    def __index__(self):
        return self.f()


def boom():
    raise ValueError("boom")


for name, f in [("None", lambda: None), ("Ellipsis", lambda: ...), ("slice", lambda: slice(None)), ("float", lambda: 1.5),
                ("list", lambda: [0]), ("2**70", lambda: 2**70), ("raises", boom), ("1", lambda: 1), ("-1", lambda: -1)]:
    show(f"__index__ {name}, read", lambda: np.arange(3)[Idx(f)])
    show(f"__index__ {name}, set", setv((3,), Idx(f), 77, int))
    show(f"__index__ {name}, row set", setv((2, 3), (0, Idx(f)), 77, int))
    show(f"__index__ {name}, string set", setv((3,), Idx(f), "z", "U1"))
    show(f"__index__ {name}, object set", setv((3,), Idx(f), 9, object))
    show(f"__index__ {name}, mismatched mask", lambda: np.zeros((2, 2))[np.array([True]), Idx(f)])
import warnings
with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    show("__index__ True, read", lambda: np.arange(3)[Idx(lambda: True)])
    show("__index__ True, set", setv((3,), Idx(lambda: True), 77, int))
    show("__index__ True, string set", setv((3,), Idx(lambda: True), "z", "U1"))

# integers past int64: a Python int or a uint64 below 2**64 overflows, any other is no valid index
show("2**63", lambda: np.zeros(2)[2**63])
show("2**63 set", setv((2,), 2**63, 1))
show("2**64", lambda: np.zeros(2)[2**64])
show("-2**63", lambda: np.zeros(2)[-2**63])
show("-2**63-1", lambda: np.zeros(2)[-2**63 - 1])
show("uint64 2**63", lambda: np.zeros(2)[np.uint64(2**63)])
show("mismatched mask, 2**63", lambda: np.zeros((2, 2))[np.array([True]), 2**63])
show("mismatched mask, 2**64", lambda: np.zeros((2, 2))[np.array([True]), 2**64])

# a list of anything but integers and booleans is no valid index, before too many indices
show("string list, too many", lambda: np.zeros((1, 0))[[["a"]], 0, 0])
show("string list", lambda: np.zeros(1)[["a"]])
show("float list", lambda: np.zeros(3)[[1.0]])
show("None list", lambda: np.zeros(3)[[None]])
show("int and float list", lambda: np.zeros(3)[[0, 1.5]])
show("row, float list", lambda: np.zeros((3, 3))[0, [1.5]])
show("float array (control)", lambda: np.zeros(3)[np.array([1.5])])
show("int and bool list", lambda: np.zeros(3)[[0, True]])

# a 0-d integer array is an integer: a basic index, a scalar read, a view assigned
show("0-d read", lambda: np.arange(3)[np.array(1)])
show("0-d read, int", lambda: np.arange(6).reshape(2, 3)[np.array(1), 2])
show("0-d read, string", lambda: np.array(["a", "b"])[np.array(1)])
show("0-d read, object", lambda: np.array([1, "b"], dtype=object)[np.array(1)])
show("0-d set, empty row (2,0)", setv((2, 0), np.array(0), np.empty((2, 0))))
show("0-d set, empty row (1,0)", setv((2, 0), np.array(0), np.empty((1, 0))))
show("0-d set, (2,0,3)", setv((2, 0, 3), np.array(0), np.empty((2, 0, 3))))
show("0-d and list set", setv((2, 0), (np.array(0), [0]), np.empty((2,))))
show("0-d out of bounds set", setv((2, 0), np.array(5), np.empty((0,))))


def obj_identity():
    a = np.empty(2, dtype=object)
    v = [1]
    a[np.array(0)] = v
    return a[0] is v


show("0-d object set keeps the value", obj_identity)

# the result's rank is checked before each mask's shape
show("mismatched mask, 64 newaxes", lambda: np.zeros(2)[(np.array([True]),) + (None,) * 64])
show("mismatched mask, 63 newaxes", lambda: np.zeros(2)[(np.array([True]),) + (None,) * 63])
show("two masks, 64 newaxes", lambda: np.zeros(2)[(np.array([True]), np.array([True])) + (None,) * 64])

# a mask of another shape than the array's (an empty one too) takes the broadcast rules, not the full mask's
show("empty mask set (1,0)", setv((2,), np.empty(0, bool), np.empty((1, 0))))
show("empty mask on (1,) set (1,1)", setv((1,), np.array([], bool), np.array([[1.0]])))
show("empty mask on (1,) set (1,1,1)", setv((1,), np.array([], bool), np.ones((1, 1, 1))))
show("empty mask on (2,) set (1,1)", setv((2,), np.array([], bool), np.array([[1.0]])))
show("empty mask on (2,) set (1,2)", setv((2,), np.array([], bool), np.ones((1, 2))))
show("empty mask on (1,) set (2,)", setv((1,), np.array([], bool), np.ones(2)))
show("empty mask on (1,) set (2,2)", setv((1,), np.array([], bool), np.ones((2, 2))))
show("empty mask (0,1) on (1,1) set (1,1,1)", setv((1, 1), np.zeros((0, 1), bool), np.ones((1, 1, 1))))
show("empty mask (0,1) on (2,1) set (2,2)", setv((2, 1), np.zeros((0, 1), bool), np.ones((2, 2))))
show("empty mask (0,2) on (2,2) set (3,)", setv((2, 2), np.zeros((0, 2), bool), np.ones(3)))
show("False mask on (1,) set (1,1)", setv((1,), np.array([False]), np.array([[1.0]])))
show("all-False mask set (1,0)", setv((3,), np.zeros(3, bool), np.ones((1, 0))))
show("empty mask, string set (1,0)", setv((2,), np.empty(0, bool), np.empty((1, 0), "U1"), "U1"))
show("empty mask, object set (1,0)", setv((2,), np.empty(0, bool), np.empty((1, 0), object), object))

# a full mask given as a tuple of booleans, or a boolean scalar on a 0-d array, takes the full mask's rules
show("tuple of bools set (1,1)", setv((2,), ((True, False),), np.ones((1, 1))))
show("nested list mask set (1,2)", setv((2, 2), [[True, False], [False, True]], np.ones((1, 2))))
show("True on 0-d set (1,1)", setv((), True, np.ones((1, 1))))
show("False on 0-d set (1,1)", setv((), False, np.ones((1, 1))))
show("np.True_ on 0-d set (1,1)", setv((), np.True_, np.ones((1, 1))))
show("(True,) on 0-d set (1,1)", setv((), (True,), np.ones((1, 1))))
show("True on 0-d set (2,)", setv((), True, np.ones(2)))
show("True on 0-d set (1,)", setv((), True, np.ones(1)))
show("(True, True) on 0-d set (1,1)", setv((), (True, True), np.ones((1, 1))))
show("True on 1-d set (1,1)", setv((2,), True, np.ones((1, 1))))

# a value of more dimensions than the result is reshaped to its trailing ones: its size must not change
show("empty list set (0,1)", setv((2,), [], np.empty((0, 1))))
show("empty list set (0,)", setv((2,), [], np.empty((0,))))
show("empty list set (5,0)", setv((2,), [], np.empty((5, 0))))
show("empty list set (0,0,1)", setv((2,), [], np.empty((0, 0, 1))))
show("empty list on (2,3) set (0,2)", setv((2, 3), [], np.empty((0, 2))))
show("empty list on (2,3) set (4,0,3)", setv((2, 3), [], np.empty((4, 0, 3))))
show("empty list on (2,3) set (4,0,2)", setv((2, 3), [], np.empty((4, 0, 2))))

# an array value is cast as it is stored, after the indices are bounded; a list is converted first
show("string value, out-of-bounds list", setv((2,), [5], np.array(["1"])))
show("object value, out-of-bounds list", setv((2,), [5], np.array([1], dtype=object)))
show("string value (2,), out-of-bounds list", setv((2,), [5], np.array(["1", "2"])))
show("string value, mismatched mask", setv((2,), np.array([True, True, False]), np.array(["1"])))
show("string value, out-of-bounds int", setv((2,), 5, np.array("1")))
show("NaN list into int32, out-of-bounds list", setv((2,), [8], [np.nan], np.int32))
show("NaN into int32, out-of-bounds list", setv((2,), [8], np.nan, np.int32))
show("NaN array into int32, out-of-bounds list", setv((2,), [8], np.array([np.nan]), np.int32))
show("1.5 list into int32, out-of-bounds list", setv((2,), [8], [1.5], np.int32))
show("2**40 list into int32, out-of-bounds list", setv((2,), [8], [2**40], np.int32))
show("NaN list into int32, out-of-bounds int", setv((2,), 8, [np.nan], np.int32))
show("NaN list into int32", setv((2,), [0], [np.nan], np.int32))
show("NaN list into int32, slice", setv((2,), slice(0, 1), [np.nan], np.int32))
show("NaN list into int32, mask", setv((2,), np.array([True, False]), [np.nan], np.int32))
show("2**40 list into int32", setv((2,), [0], [2**40], np.int32))
show("inf list into int64, out-of-bounds list", setv((2,), [8], [np.inf], np.int64))

# the mismatch names a long mask axis exactly
show("long mask axis", lambda: np.empty((2**61, 0), np.int8)[np.empty((2**60, 0), bool)])

# a value that does not broadcast to a view is refused in NumPy's words
show("slice set (2,2) into (2,)", setv((3,), slice(0, 2), np.ones((2, 2))))
show("row set (3,1) into (3,)", setv((2, 3), 0, np.ones((3, 1))))
show("slice set (1,1,2) into (2,)", setv((3,), slice(0, 2), np.ones((1, 1, 2))))
show("list into slice, too long", setv((3,), slice(None), [1, 2]))
show("string slice set (3,) into (2,)", setv((2,), slice(None), np.array(["a", "b", "c"]), "U1"))


# a 0-d integer array index reads a copy, never a view of the array (NumPy's HAS_SCALAR_ARRAY): writes to the result
# leave the source; with an ellipsis the result is a 0-d array, without one a full integer index an element
def write_through(dtype, key, fill):
    def f():
        a = np.arange(6).reshape(2, 3).astype(dtype)
        b = a[key]
        b[...] = fill
        return a.tolist(), type(b).__name__, b.tolist()
    return f


for dt in ["i8", "f8", "c16", "?", "U3", "O"]:
    show("0-d index row write, " + dt, write_through(dt, np.array(0), 5))
    show("0-d index, slice write, " + dt, write_through(dt, (np.array(1), slice(1, None)), 0))
    show("0-d index, ellipsis write, " + dt, write_through(dt, (np.array(1), np.array(2), Ellipsis), 0))
    show("integer row write (control), " + dt, write_through(dt, 0, 5))
    show("0-d index, ellipsis, type " + dt, lambda dt=dt: type(np.arange(3).astype(dt)[np.array(0), ...]).__name__)
    show("0-d index, full, type " + dt, lambda dt=dt: type(np.arange(3).astype(dt)[np.array(0)]).__name__)
show("0-d index, new axis", lambda: np.arange(3)[np.array(1), None])
show("0-d index result owns its data", lambda: np.arange(6).reshape(2, 3)[np.array(0)].base is None)
show("0-d index on a read-only array, writeable copy", lambda: np.frombuffer(bytes(6), np.int8).reshape(2, 3)[np.array(0)].flags.writeable)
show("0-d index assignment still writes", setv((2, 3), np.array(1), 7))

# NumPy complex scalars in a list into a real array: their real parts
for dt in [np.int32, np.int16, np.uint8, np.float64, np.bool_]:
    show("complex64 list, slice, " + np.dtype(dt).str, setv((2,), slice(None), [np.complex64(1 + 2j), np.complex64(3 + 4j)], dt))
    show("complex128 list, index array, " + np.dtype(dt).str, setv((2,), [0, 1], [np.complex128(1 + 2j), np.complex128(3 + 4j)], dt))
    show("complex64 list, full mask, " + np.dtype(dt).str, setv((2,), np.array([True, True]), [np.complex64(5 + 2j), np.complex64(3 + 4j)], dt))
show("complex64 and int list into int32", setv((2,), slice(None), [np.complex64(1 + 2j), 2], np.int32))
show("complex64 tuple into int32", setv((2,), slice(None), (np.complex64(1 + 2j), np.complex64(3 + 4j)), np.int32))
show("nested complex64 lists into int32", setv((2, 2), slice(None), [[np.complex64(1 + 2j)] * 2] * 2, np.int32))

# that copy keeps the plane's memory order (NumPy's order 'K'): its strides, contiguity and a reduction's order
def layout(label, a, key, reduce=True):
    def f():
        b = a[key]
        f_ = b.flags
        r = (b.strides, f_.c_contiguous, f_.f_contiguous, f_.writeable, b.base is None)
        if reduce:
            r += (b.sum().item() if b.dtype != object else b.sum(), b.cumsum(axis=-1).tolist() if b.ndim else None)
        return r + (b.tolist(),)
    show(label, f)


big = np.array([[[2.**54, -2.**54, 1.], [1., 1., 1.]]])
layout("transposed plane, float64 sum order", big.transpose(0, 2, 1), np.array(0))
layout("transposed plane, float64 sum order, ellipsis", big.transpose(0, 2, 1), (np.array(0), Ellipsis))
cube = np.arange(24.0).reshape(2, 3, 4)
for dt in ["f8", "i4", "U4", "O"]:
    c = cube.astype(dt)
    num = dt in ("f8", "i4")
    layout("3-d transpose (2,1,0), " + dt, c.transpose(2, 1, 0), np.array(1), num)
    layout("3-d transpose (0,2,1), " + dt, c.transpose(0, 2, 1), np.array(1), num)
    layout("3-d transpose (1,0,2), " + dt, c.transpose(1, 0, 2), np.array(2), num)
    layout("reversed plane, " + dt, c[:, ::-1, ::-1], np.array(1), num)
    layout("reversed, transposed, " + dt, c[:, ::-1].transpose(0, 2, 1), np.array(0), num)
    layout("stepped plane, " + dt, c[:, ::2, ::3], np.array(1), num)
    layout("stepped, transposed, " + dt, c[:, :, ::2].transpose(0, 2, 1), np.array(0), num)
    layout("transposed, ellipsis, " + dt, c.transpose(2, 0, 1), (np.array(3), Ellipsis), num)
    layout("transposed, slice after, " + dt, c.transpose(2, 0, 1), (np.array(3), slice(None, None, -1)), num)
    layout("leading axis kept, 0-d later, " + dt, c.transpose(2, 1, 0), (slice(None), np.array(1)), num)
    layout("C plane (control), " + dt, c, np.array(1), num)
layout("F-ordered 4-d, 0-d index", np.asfortranarray(np.arange(48.0).reshape(2, 3, 4, 2)), np.array(1))
layout("length-1 axes, transposed", np.arange(6.0).reshape(1, 2, 3, 1).transpose(3, 2, 1, 0), np.array(0))
