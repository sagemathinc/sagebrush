"""==, != and the orders of an array with anything at all: None, strings, bytes, objects, lists of them, both ways round.

NumPy answers for each value, an array of the operands' shape; one False for the whole array makes a mask of
nothing or everything.
"""
import collections
import datetime
import fractions
import operator

import numpy as np


class Plain:
    pass


class OneLike:
    """Equal to 1 alone."""
    __hash__ = None

    def __eq__(self, other):
        return other == 1

    def __ne__(self, other):
        return other != 1


class Raises:
    __hash__ = None

    def __eq__(self, other):
        raise ValueError("no")


class AsArray:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v)


Pair = collections.namedtuple("Pair", "a b")

arrays = {
    "int": np.array([1, 2]), "float": np.array([1.0, np.nan]), "bool": np.array([True, False]),
    "complex": np.array([1, 2j]), "int8 2d": np.array([[1, 2], [3, 1]], dtype=np.int8), "empty": np.zeros((0, 2)),
    "0d": np.array(1), "object": np.array([None, 1], object), "object str": np.array(["x", b"x"], object),
    "object 0d": np.array(None, object), "str": np.array(["1", "x"]), "str 0d": np.array("x"),
    "int64": np.int64(1), "float64": np.float64(1), "bool_": np.True_,
}
others = {
    "None": None, "x": "x", "1": "1", "np.str_": np.str_("x"), "Plain": Plain(), "OneLike": OneLike(),
    "Raises": Raises(), "dict": {1: 2}, "OrderedDict": collections.OrderedDict({1: 2}), "set": {1}, "type": int,
    "function": len, "Ellipsis": ..., "Fraction": fractions.Fraction(1), "date": datetime.date(2020, 1, 1),
    "[None, 1]": [None, 1], "[None, 'x']": [None, "x"], "['1', 'x']": ["1", "x"], "('1',)": ("1",), "[1, 2]": [1, 2],
    "Pair": Pair(1, 2), "range": range(1, 3), "[]": [], "[[1], [2]]": [[1], [2]], "ragged": [[1], [1, 2]],
    "[1, 2, 3]": [1, 2, 3], "None array": np.array([None, 1], object), "str array": np.array(["1", "x"]),
    "AsArray": AsArray([1, 2]), "AsArray 0d": AsArray(1),
    "AsArray object": AsArray([None, 1]), "dtype": np.dtype("U3"),
}


def show(f, *args):
    try:
        r = f(*args)
    except Exception as e:
        # (a ufunc without a loop raises a subclass of TypeError)
        return "TypeError" if isinstance(e, TypeError) else type(e).__name__
    if isinstance(r, np.ndarray):
        return f"{r.dtype} {r.shape} {r.tolist()}"
    return f"{type(r).__name__} {r}"


for an, a in arrays.items():
    for on, o in others.items():
        print(an, "|", on, "|", show(operator.eq, a, o), "|", show(operator.ne, a, o), "|", show(operator.eq, o, a), "|",
              show(operator.ne, o, a))

print("== orders")
for an in ("int", "object", "object str", "str", "empty", "0d", "int64"):
    for on in ("None", "x", "Plain", "[None, 1]", "['1', 'x']", "[]", "AsArray", "dict"):
        print(an, "|", on, "|", *(show(f, arrays[an], others[on]) for f in (operator.lt, operator.ge)),
              *(show(f, others[on], arrays[an]) for f in (operator.le, operator.gt)))

print("== ufuncs")
for an in ("int", "float", "object", "empty", "int64"):
    for on in ("None", "Plain", "OneLike", "[None, 1]", "None array", "set"):
        if an == "int64" and on != "[None, 1]" and on != "None array":
            continue
        print(an, "|", on, "|", show(np.equal, arrays[an], others[on]), show(np.not_equal, others[on], arrays[an]))

print("== masks")
a = np.array([3, 4, 5])
o = np.array([None, 1, "x", None], object)
print(a[a != None], a[(a == None) | (a > 3)], (a == "x").any(), np.count_nonzero(a != None), (a == None).sum())
print(o[o != None], np.where(o == None, 0, 1), o[o == "x"], (o == None).sum(), None in o, None in a, "x" in o)
print(np.array_equal(a, None), np.array_equal(o, [None, 1, "x", None]), np.array_equal(a, ["3", "4", "5"]))
n = np.array([[1, 2], [3, 4]])
print((n == None).shape, (n != None).all(axis=0), (None == n).dtype, (n.T == "a").tolist(), (n[:, ::-1] != b"a").tolist())
b = np.array([1, 2])
r = b == None
r[0] = True
print(r, b == None, type(np.array(1) == 1), type(np.array(1) == np.array(1)), type(np.array(1) == None))
# (np.array(1) == 1 is a scalar, so its any() is the scalar's: no flag to raise)
with np.errstate(all="raise"):
    for v in (np.array(1) == 1, np.float64(np.nan), np.int64(0)):
        print(v.any(), v.all(), v.argmax(), v.argmin())
    print((np.array(1) == 1).sum(), (np.array(1) == 2).max(), (np.array(1) == 2).mean())
