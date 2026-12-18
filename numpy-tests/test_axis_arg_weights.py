import numpy as np
from numpy.exceptions import AxisError

# np.take's and np.concatenate's axis as NumPy's C functions read it: None as given, a bool refused, an array only
# as an integer scalar, anything else through __index__ into a C long and then a C int; and np.average refusing a
# weight sum of 0


def show(name, f):
    try:
        r = f()
        print(name, "->", repr(r), r.dtype, r.shape)
    except AxisError as e:
        print(name, "AxisError", str(e))
    except (ValueError, TypeError, OverflowError, ZeroDivisionError) as e:
        print(name, type(e).__name__, str(e))


a = np.arange(6.0).reshape(2, 3)
axes = [
    ("True", True), ("False", False), ("np.True_", np.True_), ("0-d True", np.array(True)),
    ("1", 1), ("-1", -1), ("np.int64(1)", np.int64(1)), ("np.int8(-1)", np.int8(-1)), ("np.uint64(1)", np.uint64(1)),
    ("0-d int", np.array(1)), ("0-d uint8", np.array(1, dtype=np.uint8)), ("0-d float", np.array(1.0)),
    ("1-element array", np.array([1])), ("1.0", 1.0), ("np.float64(1.0)", np.float64(1.0)), ("'1'", "1"),
    ("3", 3), ("-3", -3), ("2**31 - 1", 2**31 - 1), ("2**31", 2**31), ("-2**31 - 1", -2**31 - 1),
    ("2**40", 2**40), ("-2**40", -2**40), ("2**63", 2**63), ("None", None),
]
for label, ax in axes:
    show(f"take axis={label}", lambda: np.take(a, [0], axis=ax))
    show(f"concatenate axis={label}", lambda: np.concatenate([a, a], axis=ax))
show("take scalar index, axis=np.int64(0)", lambda: np.take(a, 1, axis=np.int64(0)))
show("concatenate 1-d, axis=0-d 0", lambda: np.concatenate([np.arange(2), np.arange(3)], axis=np.array(0)))

# a weight sum of 0 anywhere is refused, before the division
w = [1, -1, 0]
show("average zero sum, axis=1", lambda: np.average(a, axis=1, weights=w))
show("average zero sum, returned", lambda: np.average(a, axis=1, weights=w, returned=True))
show("average zero sum, keepdims", lambda: np.average(a, axis=1, weights=w, keepdims=True))
show("average all-zero weights", lambda: np.average(a, axis=1, weights=[0, 0, 0]))
show("average float zero sum", lambda: np.average(a, axis=1, weights=[0.5, -0.5, 0.0]))
show("average one row of two", lambda: np.average(a, axis=1, weights=np.array([[1, -1, 0], [1, 1, 1]])))
show("average no axis", lambda: np.average([1.0, 2.0], weights=[1, -1]))
show("average full-shape zeros", lambda: np.average(a, weights=np.zeros((2, 3))))
show("average complex zero sum", lambda: np.average([1, 2], weights=[1j, -1j]))
show("average int zero sum", lambda: np.average([1, 2], weights=[2, -2]))
show("average 0-d zero weight", lambda: np.average(np.float64(1.0), weights=np.float64(0.0)))
show("average empty", lambda: np.average(np.zeros((0,)), weights=np.zeros((0,))))
show("average nan weight", lambda: np.average([1.0, 2.0], weights=[np.nan, 1.0]))
show("average nonzero sum", lambda: np.average(a, axis=1, weights=[1, 2, -1]))
show("average nonzero, returned", lambda: np.average(a, axis=0, weights=[3, -1], returned=True)[1])
