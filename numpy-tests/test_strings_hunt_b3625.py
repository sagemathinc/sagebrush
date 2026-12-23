# Fixed-width Unicode, including conversions that must precede any string storage.
# Numbers identify the B3625 cases. Compare values, dtypes, exceptions and warnings.
import sys
import warnings
from io import StringIO

import numpy as np

sys.tracebacklimit = 0


def check(case, f):
    try:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            value = f()
        print(case, repr(value), [w.category.__name__ for w in caught])
    except Exception as e:
        print(case, type(e).__name__)


def copies():
    a = np.array(["x", "y"])
    b = np.asarray(a, copy=True)
    b[0] = "z"
    v = np.asarray(a, dtype="U1", copy=False)
    v[1] = "w"
    return b is a, a, b, v is a, np.asarray(a, str) is a, np.asarray(a, copy=False) is a


def layout():
    a = np.array([["a", "b"], ["c", "d"]], order="F")
    b = np.asarray(a, copy=True)
    c = np.asarray(a, order="C")
    return a.strides, a.ravel("K"), b.ravel("K"), c.ravel("K"), c is a


check(1, lambda: np.count_nonzero([""]))
check(1, lambda: np.count_nonzero([["", " "], ["0", "\0"]], axis=1, keepdims=True))
check(2, copies)
check(2, lambda: np.asarray(np.array(["x"]), copy=True).flags.owndata)
check(2, lambda: (lambda a: (np.asarray(a, dtype=a.dtype) is a, np.asarray(a, np.dtype("U1")).base is a))(np.array(["x"])))
check(3, lambda: np.loadtxt(StringIO("001"), dtype=str).item())
check(3, lambda: np.loadtxt(StringIO("a 02\nb 30"), dtype="U2"))
check(3, lambda: np.loadtxt(StringIO(" a , b "), dtype=object, delimiter=","))
check(3, lambda: np.loadtxt(StringIO("  "), dtype=str, delimiter=","))
check(3, lambda: np.loadtxt(StringIO(""), dtype=str))
check(4, lambda: np.array([1, 2]) == "x")
check(4, lambda: ("1" != np.array([1, 2]), np.where(np.array([1, 2]) == "x", 3, 4)))
check(4, lambda: np.array([[1], [2]]) == ["1", "2"])
check(4, lambda: np.array([1, 2]) == None)
check(5, lambda: np.array(["1", 0], bool))
check(5, lambda: np.array([False, "0", "", None, -1], bool))

check(6, lambda: np.concatenate((["x"], [1]), dtype=object))
check(6, lambda: np.concatenate((["01"], [1.5], [False]), axis=None, dtype=object))
check(7, lambda: (np.array([b"x", "y"]), np.array(["y", b"x"])))
check(7, lambda: np.array([b"\xff", "y"]))
check(8, lambda: np.array([b"x", b"abcd"], object).astype(str))
check(8, lambda: np.array([b"xyz"], object).astype("U2"))
check(9, lambda: [np.isin(["1"], np.arange(n)) for n in (9, 10)])
check(9, lambda: np.setdiff1d(["1"], np.arange(10)))
check(9, lambda: np.isin(["1"], np.zeros(10, dtype=int) + 1, invert=True))
check(10, lambda: np.setdiff1d(["b", "a"], ["x"], assume_unique=True))
check(10, lambda: np.setdiff1d(["b", "a", "a"], ["x"]))

check(11, lambda: np.delete(["a", "b"], [True, False]))
check(11, lambda: np.delete([["x", "y"]], [False, True], axis=1))
check(11, lambda: np.delete(["x"], [True, False]))
check(12, lambda: np.take(["a", "b"], [True, False]))
check(12, lambda: np.take(["a", "b"], True))
check(13, lambda: np.pad(["a"], 2, constant_values=("x", "y")))
check(13, lambda: np.pad([["a"]], 1, constant_values=(("x", "y"), ("l", "r"))))
check(14, layout)
check(14, lambda: np.asfortranarray([["a", "b"], ["c", "d"]]).ravel("K"))
check(14, lambda: np.array([["a", "b"], ["c", "d"]], order="F").astype(object).ravel("K"))
check(14, lambda: np.asarray(np.array([["a", "b"], ["c", "d"]], order="F")[:, ::-1], order="A", copy=True).strides)
check(15, lambda: np.apply_along_axis(lambda r: r[0], 1, [["a"], ["bb"]]))
check(15, lambda: np.apply_along_axis(lambda r: [r[0]], 1, [["😀"], ["bc"]]))

check(16, lambda: (np.unique(["x", 1]).dtype.str, np.unique([1, "x"])))
check(17, lambda: np.array([False, np.uint8(1), "x"]))
check(17, lambda: np.array(["x", False, np.uint8(1)]))
check(17, lambda: np.array([np.int8(-1), np.uint8(1), "x"]))
check(18, lambda: np.array([np.int8(1)], object).astype(str))
check(18, lambda: np.array([1, np.float32(0.1)], object).astype(str))
check(19, lambda: np.array(["x"])[np.array(0)])
check(19, lambda: np.array(["x"])[np.array(-1)].upper())
check(19, lambda: np.array(["x"])[np.array(0), ...])
check(20, lambda: np.array(["\0"], bool))
check(20, lambda: np.array(["1\0"], int))
check(20, lambda: np.array(["1\0"], float))
check(20, lambda: np.array(["1\0"]).astype(int))
check(20, lambda: np.array(["\0", "", "0"]).astype(bool))

check(23, lambda: np.array(["x"]) + "y")
check(23, lambda: np.add(["x"], ["y"]))
check(23, lambda: "!" + np.array(["xx", "y"]))
check(24, lambda: np.concatenate((["x"], [None])))
check(25, lambda: np.where(True, "x", None))
check(25, lambda: np.where([True, False], None, [1]))
check(25, lambda: np.where([True, False], ["a"], [1]))
check(25, lambda: np.where([True, False], [0, 1], [1, "x"]))
check(25, lambda: np.where(True, "x", 1))
check(26, lambda: (np.result_type("U1", "U2"), np.promote_types("U1", "U2")))
check(26, lambda: np.result_type(np.array(["a"]), np.uint8))
check(26, lambda: np.result_type("U2", 1))
check(27, lambda: (np.any(["x"]), np.all(["", "x"]), np.nonzero(["", "x"]), np.argmax(["x"])))
check(27, lambda: np.argmin([["😀", "\ue000"], ["a", "a"]], axis=1))
check(27, lambda: np.nonzero(np.array("x")))

check(28, lambda: np.array(["ab"]).astype("U1", casting="safe"))
check(28, lambda: np.array(["ab"]).astype("U1", casting="same_kind"))
check(28, lambda: np.array(["1"]).astype(int, casting="same_kind"))
check(28, lambda: np.can_cast(int, "U1", casting="same_kind"))
check(29, lambda: np.asarray(["x"], copy=False))
check(29, lambda: np.asarray(np.array(["x"]), dtype="U2", copy=False))
check(29, lambda: np.array(["x"], copy=False))
check(29, lambda: np.asarray(np.array(["x"], object), str, copy=False))
check(30, lambda: np.array(["1", 1.5], int))
check(30, lambda: np.array(["1.5", 0, None], float))
check(30, lambda: np.array(["1e300"], np.float32))
check(30, lambda: np.array(["1e300"], object).astype(np.float32))
check(30, lambda: np.array(["1e300"]).astype(np.float32))
check(31, lambda: np.dtypes.StrDType(-1).itemsize)
check(32, lambda: np.delete(["x"], 1))
check(32, lambda: np.insert(["x"], -2, "y"))
check(33, lambda: np.argsort(np.array("x")))
check(33, lambda: (np.argsort(["x"] * 17), np.argsort(["x"] * 17, stable=True)))
check(34, lambda: np.array(["x", "😀"], dtype="U2")[::-1].tobytes())
