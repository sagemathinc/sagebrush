# Assigning into an object array: the value is read to as many dimensions as the part assigned to has, and what lies
# deeper is an element as it is, a list, an array or a sequence of any other class. A mask over the whole array reads all
# of them.
import array
from collections import UserList, deque

import numpy as np


class A:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v, dtype=dtype)

    def __repr__(self):
        return "A(%r)" % (self.v,)


class Q:
    def __init__(self, *v):
        self.v = v

    def __len__(self):
        return len(self.v)

    def __getitem__(self, i):
        return self.v[i]

    def __repr__(self):
        return "Q%r" % (self.v,)


class NoArray:
    @property
    def __array__(self):
        raise AttributeError("no")

    def __repr__(self):
        return "NoArray()"


items = [[1], (1, 2), [[1, 2], [3, 4]], [], deque([1]), deque([1, 2]), UserList([1, 2]), array.array("i", [1, 2]), bytearray(b"ab"),
         Q(1, 2), Q(7), A([5]), A([1, 2]), A(3), NoArray(), "ab", range(2), np.array([5]), np.array([1, 2]), np.array(4),
         np.array([None, "x"], dtype=object), {1: 2}, None]
keys = {"[:]": np.s_[:], "[...]": np.s_[...], "[::2]": np.s_[::2], "[[0, 1]]": [0, 1], "mask": None, "[0]": 0, "[:, 0]": np.s_[:, 0],
        "[[0, 1], [1, 0]]": ([0, 1], [1, 0])}


def show(v):
    if isinstance(v, np.ndarray):
        return "%s%s[%s]" % (v.dtype, v.shape, " ".join(show(e) for e in v.ravel().tolist()))
    return repr(v)


for shape in ((2,), (2, 2), (3, 1)):
    for name, key in keys.items():
        if isinstance(key, tuple) and len(shape) < 2 or shape == (3, 1) and name == "[[0, 1], [1, 0]]":
            continue
        for item in items:
            for how, value in (("x", item), ("[x]", [item]), ("[x, x]", [item, item]), ("(x, 1)", (item, 1))):
                a = np.empty(shape, dtype=object)
                try:
                    a[np.ones(shape, bool) if name == "mask" else key] = value
                    r = show(a)
                except Exception as e:
                    r = type(e).__name__
                print(shape, name, how, repr(item), "->", r)
a = np.empty(2, dtype=object)
for value in (A([[1, 2], [3, 4]]), np.ones((2, 2))):
    try:
        a[:] = value
    except ValueError as e:
        print(e)
