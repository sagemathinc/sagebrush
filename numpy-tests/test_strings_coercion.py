# Values, dtypes and exception classes, compared with the live NumPy oracle.
import sys
from decimal import Decimal
from io import StringIO

import numpy as np

sys.tracebacklimit = 0


def check(case, f):
    try:
        print(case, repr(f()))
    except Exception as e:
        print(case, type(e).__name__)


def cycle():
    a = []
    a.append(a)
    return np.add(a, 1)


def copied(constructor, value, flag):
    a = np.array([value])
    b = constructor(a, copy=flag)
    b[0] = "y" if isinstance(value, str) else 2
    return a is b, a, b


def taken(index):
    a = np.array([["a"], ["b"]])
    b = np.take(a, index, axis=0)
    b[...] = "z"
    return a, b


def layout(dtype):
    a = np.arange(4).reshape(2, 2).astype(dtype).T
    b = np.asarray(a, copy=True)
    return b.strides, b.ravel("K")


def inplace():
    a = np.array(["ab"], dtype="U3")
    b = a
    a += "xy"
    return a is b, a, b


def addition(dtype):
    out = np.empty(1, dtype)
    r = np.add(["x"], ["y"], out=out)
    return out is r, out


def prefilled(x, y, out, **kw):
    r = np.add(x, y, out=out, **kw)
    return out is r, out.tolist()


check(1, cycle)
check(2, lambda: copied(np.array, "x", np.bool_(True)))
check(2, lambda: copied(np.array, 1, 1))
check(2, lambda: copied(np.array, "x", 1))
check(3, lambda: taken(True))
check(3, lambda: taken(np.bool_(False)))
check(4, lambda: np.select([[False], [False]], [[1], np.array([2], np.uint8)], -1))
check(4, lambda: np.select([[False], [False]], [[1], np.array([2], np.int8)], 200))
check(4, lambda: np.select([[False]], [np.array([2], np.uint8)], -1))
check(4, lambda: np.select([[False], [False]], [np.array([2], np.uint8), 1], -1))
check(5, lambda: np.select([[False], [False]], [np.array([1.]), np.array([2], np.float32)], 1.00000001))
check(6, lambda: np.select([[True], [False]], [["x"], [1]]))
check(6, lambda: np.select([[False]], [["x"]], "abc"))
check(7, lambda: np.array([np.str_("\0")], bool))
check(7, lambda: np.array([np.str_("1\0")], float))
check(7, lambda: np.array([np.str_("1j\0")], complex))
check(7, lambda: np.array([np.str_("1\0")], int))
check(8, lambda: np.array(["1", np.array("2")], int))
check(8, lambda: np.array([np.array(""), "1"], bool))
check(8, lambda: np.array([np.array(["1"]), ["2"]], float))
check(8, lambda: np.array(["1", np.array("2", object)], int))
check(9, lambda: np.array([b"\xff", "a", None]))
check(9, lambda: np.array(["a", b"\xff", None]))
check(9, lambda: np.array(["a", b"\xff"]))
check(10, lambda: layout(int))
check(10, lambda: layout(object))
check(10, lambda: np.asarray(np.arange(4).reshape(2, 2).T, order="C", copy=False))
check(10, lambda: np.asarray(np.asfortranarray(np.arange(6.).reshape(2, 1, 3)), np.float32).strides)
check(10, lambda: np.asarray(np.broadcast_to(np.arange(4.), (2, 3, 4)), np.float32).strides)
check(11, lambda: np.array(["a", "b"], ndmin=2).strides)
check(11, lambda: np.array(["a", "b"], ndmin=3, order="F").strides)
check(12, lambda: np.pad(["a"], 1, constant_values=None))
check(12, lambda: np.pad(["a"], 1, constant_values=b"x"))
check(13, lambda: np.loadtxt(StringIO("a b\nc"), dtype=object))
check(13, lambda: np.loadtxt(StringIO("a b\nc"), dtype=object, usecols=[0]))
check(14, lambda: np.loadtxt(StringIO("a\rb"), dtype=str))
check(14, lambda: np.loadtxt(StringIO("a\r\nb"), dtype=str))
check(14, lambda: np.loadtxt(StringIO("a#b\rc"), dtype=str))
check(15, inplace)
check(16, lambda: addition("U1"))
check(16, lambda: addition(object))
check(16, lambda: prefilled(["a", "b"], ["1", "2"], np.full(2, "---")))
check(16, lambda: prefilled(np.array(["a", "🌻b"], "U2"), "1", np.array(["abcd!", "🍏xyz?"])))
check(16, lambda: prefilled("x", "y", np.array(["1234", "abcd"])))
check(16, lambda: prefilled(["a", "b"], "1", np.full(4, "---")[::2]))
check(16, lambda: prefilled(["a", "b"], "1", np.full(2, "---")[::-1]))
check(16, lambda: prefilled(np.full((2, 2), "a").T, "1", np.full((2, 2), "---").T))
check(16, lambda: prefilled(np.full((2, 2), "a").T, "1", np.full((2, 2), "---")))
check(16, lambda: prefilled(["a"], ["1", "2"], np.full(2, "---")))
check(16, lambda: prefilled(["a", "b"], ["1", "2"], np.full(2, "---"), where=[True, False]))
check(16, lambda: prefilled(["a"], ["1"], np.full(1, "---"), casting="safe"))
check(16, lambda: np.add(["x"], ["y"], out=np.empty(1, "U1"), casting="safe"))
check(17, lambda: np.add(np.array([["a", "b"], ["c", "d"]]).T, "x").ravel("K"))
check(17, lambda: np.add(np.array([["a", "b"], ["c", "d"]]).T, "x", order="C").strides)
check(18, lambda: np.array([["a", "b"], ["c", "d"]]).T.tobytes("K")[::4])
check(19, lambda: np.intersect1d(["1"], [1]))
check(20, lambda: np.concatenate((["x"], [b"abc"])))
check(20, lambda: np.where([False], ["x"], b"abc"))
check(20, lambda: np.where([True], [b"abc"], "x"))
check(20, lambda: np.concatenate((["x"], np.array([b"abc"], object))))
check(21, lambda: np.array([1, 2]) == [1, b"x"])
check(21, lambda: np.array([1, 2]) != [1, b"\xff"])
check(21, lambda: np.array([1, 2]) == b"x")
check(22, lambda: np.result_type("U1", [1]))
check(23, lambda: type(np.where([False], None, np.int8(1))[0]).__name__)
check(24, lambda: np.pad(["a"], (0, -1), mode="edge"))
check(25, lambda: np.asarray(1, dtype=str, copy=False))
check(25, lambda: np.asarray(["x"], copy=np.bool_(False)))
check(25, lambda: copied(np.asarray, "x", np.bool_(True)))
check(25, lambda: np.asarray(1, copy=0))
check(26, lambda: np.add([1, "x"], [1, "b"]))
check(27, lambda: np.argwhere(np.array("x")).shape)
check(27, lambda: np.argwhere(np.array("")).shape)
check(28, lambda: np.loadtxt(StringIO("abc\u2028def"), dtype=str, delimiter=",").tolist())
check(29, lambda: np.result_type(np.str_("abc")))
check(29, lambda: np.result_type(np.str_("a\0")))
check(29, lambda: np.result_type(np.str_("")))

# Unicode discovery must keep a buffer row's shape and dtype in either order.
check(30, lambda: np.asarray([bytearray([1, 2]), ["a", "b"]]))
check(30, lambda: np.asarray([["a", "b"], memoryview(b"1234")[1::2]]))
check(30, lambda: np.asarray(bytearray([1, 2]), dtype=str))
check(31, lambda: np.asarray([np.array(["1", "2"]), memoryview(b"34")], dtype=int, order="F").strides)
check(31, lambda: np.asarray([memoryview(b"12"), np.array(["3", "4"])], dtype=int))
check(32, lambda: np.asarray([b"a", "xy", Decimal("2.5")]))
check(33, lambda: np.asarray(bytearray([1, 2]), dtype=str, copy=False))
check(33, lambda: np.array(memoryview(b"ab"), dtype=object, copy=False))
