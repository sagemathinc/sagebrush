import numpy as np
from numpy.exceptions import AxisError

# np.take_along_axis: arr's values at indices along one axis, the indices broadcasting against arr on every other
# axis; axis None takes from arr flattened; NumPy's refusals


def show(name, f):
    try:
        r = f()
        print(name, "->", repr(r), r.dtype, r.shape)
    except AxisError as e:
        print(name, "AxisError", str(e))
    except (ValueError, IndexError, TypeError, AttributeError, OverflowError, RuntimeError) as e:
        print(name, type(e).__name__, str(e))


def show_shape(name, f):
    try:
        r = f()
        print(name, "->", r.dtype, r.shape)
    except (IndexError, RuntimeError) as e:
        print(name, type(e).__name__, str(e))


a = np.array([[10, 30, 20], [60, 40, 50]])
b = np.arange(24.0).reshape(2, 3, 4) * np.array([1.0, -1.0, 0.5, 2.0])
show("sort rows", lambda: np.take_along_axis(a, np.argsort(a, axis=1), axis=1))
show("sort columns", lambda: np.take_along_axis(a, np.argsort(a, axis=0), axis=0))
show("default axis -1", lambda: np.take_along_axis(a, np.argsort(a)))
show("max keepdims", lambda: np.take_along_axis(a, np.argmax(a, axis=1, keepdims=True), axis=1))
show("min and max", lambda: np.take_along_axis(a, np.concatenate([np.argmin(a, axis=1, keepdims=True), np.argmax(a, axis=1, keepdims=True)], axis=1), axis=1))
show("negative axis", lambda: np.take_along_axis(a, np.array([[2], [0]]), axis=-1))
show("negative indices", lambda: np.take_along_axis(a, np.array([[-1, -3], [-2, 0]]), axis=1))
show("indices broadcast on axis 0", lambda: np.take_along_axis(a, np.array([[2, 0, 1, 1]]), axis=1))
show("arr broadcast", lambda: np.take_along_axis(np.array([[1, 2, 3]]), np.array([[0], [2], [1]]), axis=1))
for ax in (0, 1, 2, -1, -3):
    show(f"3-d sort axis {ax}", lambda: np.take_along_axis(b, np.argsort(b, axis=ax), axis=ax))
show("3-d gather", lambda: np.take_along_axis(b, np.array([[[3, 0]], [[1, 2]]]), axis=2))
show("1-d", lambda: np.take_along_axis(np.array([5.0, 6.0, 7.0]), np.array([2, 2, 0, 1]), axis=0))
show("axis None", lambda: np.take_along_axis(a, np.array([5, 0, 3]), axis=None))
show("axis None view", lambda: np.take_along_axis(a.T, np.array([1, 4]), axis=None))
show("int8 indices", lambda: np.take_along_axis(a, np.array([[1], [2]], dtype=np.int8), axis=1))
show("uint indices", lambda: np.take_along_axis(a, np.array([[1], [2]], dtype=np.uint32), axis=1))
show("empty indices", lambda: np.take_along_axis(a, np.zeros((2, 0), dtype=np.int64), axis=1))
show("float arr", lambda: np.take_along_axis(np.array([[1.5, -0.0, np.nan]]), np.array([[2, 1, 0]]), axis=1))
show("complex arr", lambda: np.take_along_axis(np.array([[1 + 2j, 3j]]), np.array([[1, 0]]), axis=1))
show("bool arr", lambda: np.take_along_axis(np.array([[True, False]]), np.array([[1, 1]]), axis=1))
show("string arr", lambda: np.take_along_axis(np.array([["b", "a", "c"]]), np.argsort(np.array([["b", "a", "c"]])), axis=1))
r = np.take_along_axis(a, np.argsort(a, axis=1), axis=1)
r[0, 0] = 99
print("a copy:", a[0].tolist())

# refusals
show("axis out of range", lambda: np.take_along_axis(a, np.array([[0], [1]]), axis=2))
show("axis -3", lambda: np.take_along_axis(a, np.array([[0], [1]]), axis=-3))
show("float indices", lambda: np.take_along_axis(a, np.array([[0.0], [1.0]]), axis=1))
show("bool indices", lambda: np.take_along_axis(a, np.array([[True], [False]]), axis=1))
show("fewer dims", lambda: np.take_along_axis(a, np.array([0, 1]), axis=1))
show("more dims", lambda: np.take_along_axis(a, np.zeros((2, 1, 1), dtype=int), axis=1))
show("axis None, 2-d indices", lambda: np.take_along_axis(a, np.array([[0]]), axis=None))
show("index out of bounds", lambda: np.take_along_axis(a, np.array([[3], [0]]), axis=1))
show("index too negative", lambda: np.take_along_axis(a, np.array([[0], [-4]]), axis=1))
show("shapes don't broadcast", lambda: np.take_along_axis(a, np.zeros((3, 1), dtype=int), axis=1))
show("list arr", lambda: np.take_along_axis([[1, 2]], np.array([[0]]), axis=1))

# an advanced index's arrays that don't broadcast together: NumPy's IndexError, in its words (any fancy index)
m = np.zeros((2, 3))
show("fancy index shapes", lambda: m[np.zeros((2, 1), dtype=int), np.zeros((3, 1), dtype=int)])
show("fancy index lists", lambda: m[[0, 1], [0, 1, 2]])
show("fancy index 3 arrays", lambda: np.zeros((2, 2, 2))[[0], [0, 1], [0, 1, 1]])
show("fancy index broadcast ok", lambda: m[np.array([[0], [1]]), np.array([0, 2])])
show("operands still ValueError", lambda: np.ones(3) + np.ones(2))

# a uint64 index is cast to intp, as NumPy's: one past int64 wraps to a negative index
show("uint64 index wraps", lambda: np.take_along_axis(np.arange(2049), np.array([2**64 - 2048], dtype=np.uint64)))
show("uint64 index wraps, 2-d", lambda: np.take_along_axis(np.arange(6).reshape(2, 3), np.array([[2**64 - 2048], [1]], dtype=np.uint64), axis=1))
show("uint64 fancy index", lambda: np.arange(2049)[np.array([2**64 - 2048, 3], dtype=np.uint64)])
show("uint64 index 2**63", lambda: np.arange(5)[np.array([2**63], dtype=np.uint64)])
show("np.take uint64", lambda: np.take(np.arange(2049), np.array([2**64 - 2048], dtype=np.uint64)))

# the index arrays' limits: 63 arrays when no axis is left to slice (a boolean one counted once, integers not), and
# axis None's flat iterator, at most 32 dimensions
one = np.ones((1,) * 64)
z = np.zeros(1, dtype=int)
show_shape("64 index arrays", lambda: np.take_along_axis(one, np.zeros((1,) * 64, dtype=int)))
show_shape("64 fancy arrays", lambda: one[(z,) * 64])
show_shape("63 arrays and a slice", lambda: one[(z,) * 63 + (slice(None),)])
show_shape("63 integers and an array", lambda: one[(0,) * 63 + (z,)])
show_shape("63 0-d arrays and an array", lambda: one[(np.array(0),) * 63 + (z,)])
show_shape("64 0-d arrays", lambda: one[(np.array(0),) * 64])
show_shape("a 64-d boolean", lambda: one[np.ones((1,) * 64, dtype=bool)])
show_shape("63 arrays and True", lambda: np.ones((1,) * 63)[(z,) * 63 + (True,)])
show_shape("axis None, 33 dims", lambda: np.take_along_axis(np.ones((1,) * 33), np.array([0]), axis=None))
show_shape("axis None, 32 dims", lambda: np.take_along_axis(np.ones((1,) * 32), np.array([0]), axis=None))
show_shape("flat, 33 dims", lambda: np.array(np.ones((1,) * 33).flat))
show("axis past a C int", lambda: np.take_along_axis(np.zeros((2, 3)), np.zeros((2, 1), dtype=int), axis=2**32 + 1))

# a shape mismatch lists the index arrays, not an integer's
c = np.zeros((2, 3, 4))
show("mismatch with an integer", lambda: c[0, [0, 1, 2], [0, 1]])
show("mismatch with a 0-d array", lambda: c[np.array(0), [0, 1, 2], [0, 1]])
show("mismatch with np.int64", lambda: c[np.int64(0), [0, 1, 2], [0, 1]])
show("mismatch with a 1-element array", lambda: c[np.array([0]), [0, 1, 2], [0, 1]])
show("mismatch past a slice", lambda: np.zeros((2, 2, 3, 4))[0, :, [0, 1, 2], [0, 1]])
show("mismatch in an assignment", lambda: c.copy().__setitem__((0, [0, 1, 2], [0, 1]), 1))

# an empty list or tuple is an integer index, an empty boolean matches any axis, and a boolean scalar is a new axis
# of length 1 indexed by [0] (True) or [] (False)
show("[] and a list", lambda: m[[], [0, 1]])
show("[] alone", lambda: m[[]])
show("[] and a slice", lambda: m[[], :])
show("[] and an integer", lambda: m[[], 1])
show("[[]]", lambda: m[[[]]])
show("[[]] and a list", lambda: m[[[]], [0, 1]])
show("() as an index", lambda: m[(),])
show("an empty float array", lambda: m[np.array([])])
show("empty boolean and a list", lambda: m[np.array([], dtype=bool), [0, 1]])
show("empty boolean alone", lambda: m[np.array([], dtype=bool)])
show("empty boolean and an integer", lambda: m[np.array([], dtype=bool), 0])
show("empty 2-d boolean", lambda: m[np.zeros((0, 0), dtype=bool)])
for s in [(0, 3), (2, 0), (0, 2), (1, 0), (3, 0), (0, 4)]:
    show(f"empty boolean {s}", lambda: m[np.zeros(s, dtype=bool)])
show("empty boolean (0, 2) in an assignment", lambda: m.copy().__setitem__(np.zeros((0, 2), dtype=bool), 1))
show("empty boolean (0, 2) after an integer", lambda: c[0, np.zeros((0, 2), dtype=bool)])
show("empty boolean (2, 0) after an integer", lambda: c[0, np.zeros((2, 0), dtype=bool)])
show("empty boolean (2, 0) and a list", lambda: c[np.zeros((2, 0), dtype=bool), [0]])
show("short boolean and a list", lambda: m[np.array([True]), [0, 1]])
show("False and a list", lambda: m[False, [0, 1]])
show("np.False_ and a list", lambda: m[np.False_, [0, 1]])
show("0-d False and a list", lambda: m[np.array(False), [0, 1]])
show("True and a list", lambda: m[True, [0, 1]])
show("True alone", lambda: m[True])
show("np.True_ alone", lambda: m[np.True_])
show("False alone", lambda: m[False])
show("False and an integer", lambda: m[False, 0])
show("True, slice, integer", lambda: m[True, :, 0])
show("integer, True", lambda: m[0, True])
show("True, True", lambda: m[True, True])
show("ellipsis, True", lambda: m[..., True])
show("True, two lists", lambda: m[True, [0, 1], [0]])
show("False in an assignment", lambda: m.copy().__setitem__((False, [0, 1]), 1))
t = m.copy()
t[True] = 5
print("True assignment:", t.tolist())
