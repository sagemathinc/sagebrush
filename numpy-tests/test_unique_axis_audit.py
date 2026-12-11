"""np.unique with axis= on 2-D and 3-D arrays, equal_nan and the inverse's shape, as NumPy 2.5.1's.

Each result is printed with its dtype and shape; each error with its type and text.
"""
import numpy as np


def show(label, f):
    try:
        r = f()
    except Exception as e:
        print(label, "->", type(e).__name__, e)
        return
    if not isinstance(r, tuple):
        r = (r,)
    parts = []
    for x in r:
        x = np.asarray(x)
        parts.append("%s %s %s" % (x.dtype, x.shape, x.tolist()))
    print(label, "->", " | ".join(parts))


ALL = dict(return_index=True, return_inverse=True, return_counts=True)

# 2-D and 3-D arrays along each axis, every return flag, ints, floats and bools
rng = np.random.default_rng(1373)
arrays = {
    "int 2d": rng.integers(0, 3, (6, 3)),
    "int 3d": rng.integers(0, 2, (4, 3, 2)),
    "float 2d": rng.integers(-2, 2, (5, 4)).astype(float) / 2,
    "float 3d": rng.integers(0, 2, (3, 2, 4)).astype(np.float32),
    "bool 2d": rng.integers(0, 2, (7, 2)).astype(bool),
    "uint8 3d": rng.integers(0, 2, (2, 3, 3)).astype(np.uint8),
}
for name, a in arrays.items():
    for ax in range(-a.ndim, a.ndim):
        show("%s axis=%d" % (name, ax), lambda: np.unique(a, axis=ax))
        show("%s axis=%d all" % (name, ax), lambda: np.unique(a, axis=ax, **ALL))
        u, inv = np.unique(a, axis=ax, return_inverse=True)
        print(name, ax, "reconstructs:", np.array_equal(np.take(u, inv, axis=ax), a))

# empty axes, a single row, all rows equal
show("empty rows", lambda: np.unique(np.zeros((0, 3)), axis=0, **ALL))
show("empty columns", lambda: np.unique(np.zeros((3, 0)), axis=0, **ALL))
show("empty along 1", lambda: np.unique(np.zeros((2, 0, 2)), axis=1, **ALL))
show("one row", lambda: np.unique([[5, 6]], axis=0, **ALL))
show("equal rows", lambda: np.unique(np.ones((4, 2), int), axis=0, **ALL))
show("equal columns", lambda: np.unique(np.ones((2, 4), int), axis=1, **ALL))

# bools stored as raw bytes other than 0 and 1 compare by truth: two True rows are one
raw = np.frombuffer(b"\x01\x02\x00\x03", dtype=bool)
show("raw bool rows", lambda: np.unique(raw.reshape(4, 1), axis=0, **ALL))
show("raw bool 2x2 rows", lambda: np.unique(raw.reshape(2, 2), axis=0, **ALL))
show("raw bool columns", lambda: np.unique(raw.reshape(1, 4), axis=1, **ALL))
show("raw bool 1-d", lambda: np.unique(raw, **ALL))
show("raw bool 1-d inverse", lambda: np.unique(raw, return_inverse=True))

# NaN rows: never equal along an axis, whatever equal_nan; equal_nan merges NaNs only without an axis
nan_rows = np.array([[1.0, np.nan], [1.0, np.nan], [0.0, 2.0], [0.0, 2.0]])
for en in (True, False):
    show("nan rows equal_nan=%s" % en, lambda: np.unique(nan_rows, axis=0, equal_nan=en, **ALL))
    show("nan flat equal_nan=%s" % en, lambda: np.unique(nan_rows, equal_nan=en, **ALL))
    show("nan 1-d axis=0 equal_nan=%s" % en, lambda: np.unique(np.array([np.nan, 1, np.nan]), axis=0, equal_nan=en, **ALL))

# equal_nan's truth is read: an ambiguous array refused, a one-element array or a number taken
for en in (np.array([True, False]), np.array([1]), 0, "yes"):
    show("equal_nan=%r axis" % (en,), lambda: np.unique([[1.0], [np.nan]], axis=0, equal_nan=en))
    show("equal_nan=%r flat" % (en,), lambda: np.unique([1, 2, 2], equal_nan=en))
    show("equal_nan=%r inverse" % (en,), lambda: np.unique([1.0, np.nan, np.nan], return_inverse=True, equal_nan=en))

# the inverse's shape: the input's without an axis (1-D, 2-D and 3-D), 1-D with one
for shape in ((4,), (2, 3), (2, 2, 2), (1, 4), (4, 1)):
    a = np.arange(int(np.prod(shape))).reshape(shape) % 3
    show("inverse shape %s" % (shape,), lambda: np.unique(a, return_inverse=True))
    show("inverse shape %s counts" % (shape,), lambda: np.unique(a, return_inverse=True, return_counts=True))
    for ax in range(a.ndim):
        show("inverse shape %s axis=%d" % (shape, ax), lambda: np.unique(a, axis=ax, return_inverse=True))

# the input converted once: an __array__ answering differently a second time is asked once


class Shifty:
    def __init__(self):
        self.calls = 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array([[2, 1]]) if self.calls == 1 else np.array([[2], [1]])


for kw in ({}, {"return_inverse": True}, {"return_counts": True}, ALL):
    s = Shifty()
    show("__array__ once %s" % sorted(kw), lambda: np.unique(s, **kw))
    print("calls", s.calls)
s = Shifty()
show("__array__ once axis=1", lambda: np.unique(s, axis=1, return_inverse=True))
print("calls", s.calls)

# axis arguments: integers, integer-likes, and the errors of tuples, lists, floats and out-of-range axes
a2 = np.array([[1, 2], [1, 2], [0, 0]])
for ax in ((), (0,), [1], 1.0, np.int64(1), True, -1, -3, 2, np.array(0)):
    show("2-d axis=%r" % (ax,), lambda: np.unique(a2, axis=ax, return_inverse=True))
for ax in ((), (0,), 1.0, True, 1, -2):
    show("1-d axis=%r" % (ax,), lambda: np.unique([3, 1, 3], axis=ax))
show("0-d axis=0", lambda: np.unique(np.array(5), axis=0))

# object arrays: refused along an axis, an empty row in its own words
show("object rows", lambda: np.unique(np.array([[1, 2], [1, 2]], dtype=object), axis=0))
show("object empty rows", lambda: np.unique(np.empty((1, 0), dtype=object), axis=0))
show("object no rows", lambda: np.unique(np.empty((0, 0), dtype=object), axis=0))
show("object 1-d axis", lambda: np.unique(np.array([2, 1, 2], dtype=object), axis=0))
