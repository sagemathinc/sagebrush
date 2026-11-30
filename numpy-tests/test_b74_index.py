# Reading through an index, as NumPy 2 does it (B74): a 0-d boolean index (a Python or NumPy bool too) adds an axis
# of length 1 if true, else 0, as an advanced index; advanced indices separated by a slice, an Ellipsis (even one of
# no axes) or None put their broadcast dimensions first, adjacent ones in place; an empty list is an integer index;
# a full integer index (a 0-d integer array among its integers too) gives a scalar; np.broadcast_arrays gives a
# tuple, an array already of the shape itself
import numpy as np


def g(x, k):
    try:
        r = x[k]
        print(repr(k), "->", type(r).__name__, np.shape(r), np.ravel(r).tolist())
    except Exception as e:
        print(repr(k), "!!", type(e).__name__, e)


a = np.arange(6).reshape(2, 3)
b = np.arange(24).reshape(2, 3, 4)
T, F = np.array(True), np.array(False)
for k in [T, F, (T,), (T, 0), (0, T), (T, [0, 1]), ([0, 1], T), (T, T), (T, F), (F, [0]), (T, Ellipsis), (Ellipsis, T), (None, T), (T, None, 1),
          (slice(None), T), (slice(None), T, [1, 2]), (T, slice(None), [1, 2]), True, False, (True, 0), (0, True), (np.True_,), np.False_,
          (T, np.array([True, False])), (np.array([True, False]), T), ([1], T, [2]), ([[1]], T, 0)]:
    g(a, k)
for k in [(None, [1, 0], Ellipsis, [1, 2]), ([1, 0], Ellipsis, [1, 2]), ([1, 0], [1, 2], Ellipsis), (Ellipsis, [1, 0], [1, 2]), ([1, 0], None, [1, 2]),
          (None, [1, 0], [1, 2]), ([1, 0], [1, 2], None), (0, [1, 2]), (0, Ellipsis, [1, 2]), (0, None, [1, 2]), (Ellipsis, 0, [1, 2]),
          ([0], Ellipsis, 0), ([[0], [1]], Ellipsis, [1, 2]), (None, Ellipsis, [1, 0], [1, 2]), ([1, 0], [1, 2], Ellipsis, None),
          ([1, 0], [[1], [2]], Ellipsis), (np.array([True, False]), Ellipsis, [1, 2]), (np.array([True, False]), [1, 2]),
          (Ellipsis, np.array([[True, False, True], [False, True, True]])), (None, np.array(0), None, [0]), ([1], np.array(1))]:
    g(a, k)
for k in [([0, 1], slice(None), [1, 2]), (slice(None), [0, 1], [1, 2]), ([0, 1], [0, 2], slice(None)), (0, slice(None), 0), (0, Ellipsis, 0),
          ([0], Ellipsis, [0]), (Ellipsis, [0], [0]), (Ellipsis, [0], None, [0]), ([0], 1, 2), (None, 0, [1], None), (slice(None), None, [0], [1]),
          (slice(None), [0], Ellipsis, [0]), (slice(None), [0], Ellipsis, 0), (slice(None), 0, Ellipsis, [0]), (slice(None), 0, Ellipsis, 0),
          (slice(None), T, Ellipsis, [0]), (slice(None), [0, 1], T, [0]), (slice(None), [0], T, Ellipsis, [0]), (T, None, [0]), (None, T)]:
    g(b, k)
x = np.arange(2)
for k in [[], ([],), [[]], np.array([]), np.array([], dtype=int), [[], []], np.array([[]])]:
    g(x, k)
for k in [([], []), ([], 0), [[]]]:
    g(a, k)
# (a full integer index, a 0-d integer array among its integers, gives a scalar)
for k in [np.array(1), (np.array(1), 0), (np.array(1), slice(None)), (np.int64(1), np.int8(2)), (0, np.array(2))]:
    g(a, k)
y = np.array(5)
for k in [T, F, True, (), None, (None, True)]:
    g(y, k)
o = np.array([None, 1, "x"], dtype=object)
s = np.array(["a", "bb"])
for arr in [o, s]:
    for k in [np.array(1), 1, (1,), (1, Ellipsis), T, []]:
        g(arr, k)

# np.broadcast_arrays
p = np.array([1])
q = np.array([[1], [2]])
r = np.broadcast_arrays(p)
print(type(r).__name__, len(r), r[0] is p, r[0].flags.writeable)
r = np.broadcast_arrays(p, q)
print(type(r).__name__, r[0] is p, r[1] is q, r[0].shape, r[1].flags.writeable)
r = np.broadcast_arrays([1, 2], np.array(3))
print(type(r).__name__, [type(t).__name__ for t in r], [t.shape for t in r], r[0].flags.writeable)
c = np.arange(3)
r = np.broadcast_arrays(c, c)
print(r[0] is c, r[1] is c, np.broadcast_arrays())

# (a NumPy bool alone is a 0-d boolean index, not the integer 1 or 0; set through it too)
z = np.arange(3)
for k in [np.True_, np.False_, (np.True_,), (np.False_,), (np.True_, 0), (0, np.False_)]:
    g(z, k)
for k, v in [(np.True_, [7, 8, 9]), (np.False_, 5), (np.True_, 4), ((np.True_,), [[1, 2, 3]])]:
    z = np.arange(3)
    try:
        z[k] = v
        print("set", repr(k), repr(v), z.tolist())
    except Exception as e:
        print("set", repr(k), repr(v), type(e).__name__, e, z.tolist())
# (index arrays that don't broadcast together: NumPy's IndexError, reading and setting)
c = np.arange(6).reshape(3, 2)
for x, k in [(c, (np.array(False), [0, 1])), (c, ([0, 1, 2], [0, 1])), (c, ([[0], [1]], [0, 1, 1])), (b, ([0, 1], [0, 1, 2], slice(None))),
             (b, ([0], [[0, 1]], [0, 1, 2])), (c, (np.array([True, False, True]), [0, 1, 1])), (c, (np.array(True), [0, 1])),
             (b, (np.array([[True, False, True], [False, True, True]]), [0, 1]))]:
    g(x, k)
    try:
        x.copy()[k] = 1
        print("set ok")
    except Exception as e:
        print("set", type(e).__name__, e)
# (a 0-d integer array is bounded as an integer is, though the broadcast selects nothing; other index arrays aren't)
for x, k in [(np.empty((3, 0, 2)), (-1, np.False_, np.array(0))), (np.empty((3, 0, 2)), (-1, np.array(False), [0])), (np.empty((3, 2)), (np.array(False), [5])),
             (np.empty((3, 2)), ([], [5])), (np.empty((3, 2)), (np.zeros((0, 1), int), [5])), (np.empty((3, 2)), (np.array(True), [5])),
             (np.empty((3, 2)), (np.array(False), [-3])), (np.empty((3, 2)), (np.array(False), np.array(7)))]:
    try:
        print(x[k].shape)
    except Exception as e:
        print(type(e).__name__, e)
# (a 0-d integer array is bounded before the index arrays' broadcast is checked)
for x, k in [(np.empty((3, 0, 2)), ([0, 0], np.array(-1), np.False_)), (np.empty((3, 2)), ([0, 0], np.array(5), [1, 2, 3])), (np.empty((3, 2)), (np.array(3), np.array(False)))]:
    try:
        print(x[k].shape)
    except Exception as e:
        print(type(e).__name__, e)
# (a boolean index's axis of length 0 matches any, reading and setting)
c = np.arange(6).reshape(3, 2)
for k in [np.array([], bool), np.zeros((0, 2), bool), np.zeros((0, 0), bool), np.zeros((3, 0), bool), (slice(None), np.array([], bool)),
          (np.array([], bool), np.array([], bool)), (np.array([], bool), 0), np.zeros((0, 1), bool), np.zeros((0, 3), bool), np.zeros(3, bool),
          (np.array([], bool), [1])]:
    g(c, k)
    for v in [9, [1, 2]]:
        d = c.copy()
        try:
            d[k] = v
            print("set", d.tolist())
        except Exception as e:
            print("set", type(e).__name__, e)
g(np.arange(2), np.array([], bool))
# (an integer, or a 0-d integer array, bounded only after every boolean index's shape is checked, as NumPy's)
for a in [np.empty((2, 0)), np.arange(6).reshape(2, 3)]:
    for k in [(np.array(5), [True, False]), (5, [True, False]), (5, np.array([True, True])), (-3, [True, False]), (5, [0]), (-1, [True, False, True]),
              (0, np.array([], bool)), ([0], 5), (5, [[0, 1], [0, 1, 2]])]:
        g(a, k)
        d = a.copy()
        try:
            d[k] = 7
            print("set", d.tolist())
        except Exception as e:
            print("set", type(e).__name__, e)
# (a zero slice step and an integer, or a 0-d integer array, out of bounds: whichever comes first in the key raises,
# as NumPy resolves them left to right; index arrays bounded after both)
b = np.arange(8).reshape(2, 2, 2)
for k in [(5, slice(None, None, 0), [0]), (slice(None, None, 0), 5, [0]), ([0], 5, slice(None, None, 0)), ([0], slice(None, None, 0), 5),
          (np.array(5), slice(None, None, 0), [0]), ([5], slice(None, None, 0), [0]), (5, None, slice(None, None, 0), [0]),
          (5, slice(None, None, 0), True), (0, slice(None, None, 0), [5]), (9, slice(None, None, 0), [[0]])]:
    g(b, k)
    d = b.copy()
    try:
        d[k] = 7
        print("set", d.tolist())
    except Exception as e:
        print("set", type(e).__name__, e)
# (index arrays that don't broadcast: NumPy's IndexError lists their shapes, not an integer's, nor a 0-d integer array's)
c = np.arange(24).reshape(2, 3, 4)
for k in [(0, np.False_, [0, 1]), (np.array(0), np.False_, [0, 1]), (np.int64(0), [0, 1], [0, 1, 2]), ([0, 1], 1, [0, 1, 2]), (np.True_, [0, 1], [0, 1, 2])]:
    g(c, k)
    d = c.copy()
    try:
        d[k] = 7
        print("set", d.tolist())
    except Exception as e:
        print("set", type(e).__name__, e)
