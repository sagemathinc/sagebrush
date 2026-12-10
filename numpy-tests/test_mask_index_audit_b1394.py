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
