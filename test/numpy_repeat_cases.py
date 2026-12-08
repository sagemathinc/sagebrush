# np.repeat's counts as NumPy's: one count broadcasts to every element along the axis; another length must be the
# axis's; negative counts, too-deep counts and unconvertible counts refused in NumPy's words; counts truncated
import collections
import array
import warnings
import numpy as np
def show(i, f):
    # (the result or the error, and the warnings' categories)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f(); out = "%s %s %s" % (r.dtype, r.shape, r.tolist())
        except Exception as e:
            out = "%s %s" % (type(e).__name__, e)
    print(i, out, [x.category.__name__ for x in w])
a = np.array([1, 2, 3], dtype=np.float32)
m = np.arange(6).reshape(2, 3)
cases = [
 lambda: np.repeat(a, [2]), lambda: np.repeat(a, (2,)), lambda: np.repeat(a, np.array([2])),
 lambda: np.repeat(a, np.array(2)), lambda: np.repeat(a, np.int64(2)), lambda: np.repeat(a, [1, 0, 2]),
 lambda: np.repeat(a, [1, 2]), lambda: np.repeat(a, [-1]), lambda: np.repeat(a, -1), lambda: np.repeat(a, [1, -1, 2]),
 lambda: np.repeat(m, [2], axis=1), lambda: np.repeat(m, [1, 2], axis=0), lambda: np.repeat(m, [3], axis=0),
 lambda: np.repeat(m, [2]), lambda: a.repeat([2]), lambda: m.repeat(2, axis=1), lambda: np.repeat(a, [[2]]),
 lambda: np.repeat(np.array([], np.float32), [2]), lambda: np.repeat(a, []), lambda: np.repeat(a, [2.0]),
 lambda: np.repeat(5, [3]), lambda: np.repeat(a, True),
]
for i, f in enumerate(cases):
    show(i, f)
b = np.array([1, 2, 3])
for i, r in enumerate(([2.5], 2.5, [True, False, True], ['2'], None, np.array([2], np.uint8), [np.nan], [1.9, 0.2, 2.7], np.array([[2]]), [[1, 2, 3]], 2**70, -0.5)):
    show(100 + i, lambda: np.repeat(b, r))
for ax in (1, -2, 2):
    show(200 + ax, lambda: np.repeat(m, [2], axis=ax))
show(300, lambda: np.repeat(np.float32(2), [3])); show(301, lambda: np.repeat(b, 0))
show(302, lambda: np.repeat(np.zeros((2, 0)), [2], axis=1)); show(303, lambda: np.repeat(np.zeros((2, 0)), 3, axis=0))
for i, r in enumerate((['2.5'], '2', ['x'], [' 3 '], ['1e1'])):
    show(400 + i, lambda: np.repeat(np.array([1]), r))
# counts as any sequence (bytearray, range, array.array, memoryview, deque, UserList), 0-d arrays among them, a
# negative count on an empty axis, an array's safe cast, NumPy scalars cast as C casts them, a 0-d input with an
# axis, depth across elements, and the counts read before the axis is checked
b = [10, 20, 30]
cases = [
 lambda: np.repeat([7, 8], bytearray(b"12")), lambda: np.repeat(b, range(3)), lambda: np.repeat(b, array.array('i', [0, 1, 2])),
 lambda: np.repeat(b, memoryview(bytes([0, 1, 2]))), lambda: np.repeat(b, collections.deque([0, 1, 2])), lambda: np.repeat(b, collections.UserList([0, 1, 2])),
 lambda: np.repeat(b, [np.array(2), np.array(0), np.array(1)]), lambda: np.repeat(b, (np.array(2), 0, 1)),
 lambda: np.repeat(np.zeros((2, 0), dtype=int), -1, axis=1), lambda: np.repeat(np.zeros((2, 0), dtype=int), [-1], axis=1),
 lambda: np.repeat(b, np.array([2.9], dtype=np.float32)), lambda: np.repeat(b, np.array(2.0)), lambda: np.repeat(b, np.array([1], np.uint64)),
 lambda: np.repeat(b, np.array(['2'])), lambda: np.repeat(b, np.array([2], dtype=object)),
 lambda: np.repeat([10], np.complex128(2+1j)), lambda: np.repeat([], np.uint64(2**63)), lambda: np.repeat([], np.float64(2.0**63)),
 lambda: np.array(5).repeat([3], axis=-1), lambda: np.array(5).repeat([3], axis=0), lambda: np.repeat(np.array(5), [3], axis=1),
 lambda: np.repeat([7, 8], [memoryview(b"2")]), lambda: np.repeat([7, 8], ['bad', [1]]),
 lambda: np.repeat(np.zeros((2, 3)), "bad", axis=2), lambda: np.repeat(np.zeros((2, 3)), [[1]], axis=2),
 lambda: np.repeat(b, np.array([True, False, True])), lambda: np.repeat(b, np.int8(2)), lambda: np.repeat(b, np.uint8(1)),
 lambda: np.repeat(b, [np.uint64(1), 2, 0]), lambda: np.repeat(b, 2.7), lambda: np.repeat([], 2**70),
]
for i, f in enumerate(cases):
    show(500 + i, f)
# Python and NumPy complex, float and unsigned counts, alone and in a list (a NumPy scalar alone cast as C casts it)
for i, r in enumerate((2 + 1j, [2 + 1j], 1e30, [1e30], -1e30, np.float64(1e30), [np.float64(1e30)], np.uint64(2**64 - 1),
                       [np.uint64(2**64 - 1)], np.complex128(2 + 1j), [np.complex128(2 + 1j)], float("inf"), np.float32(1e30),
                       np.float64("nan"), np.float64(-1e30), np.float64(2.9), np.complex128(complex("nan")), [np.complex128(1e30)])):
    show(600 + 2 * i, lambda: np.repeat([], r))
    show(601 + 2 * i, lambda: np.repeat([10], r))
