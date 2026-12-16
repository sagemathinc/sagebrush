# A line's set_xdata and set_ydata given rows or columns that matplotlib's recache can't convert (rows of different
# lengths, x and y that don't broadcast): the setter takes them; the processed getter and a draw raise NumPy's error,
# not draw part of the data. test/mpl-setter-given.test.ts compares the output with Matplotlib's.
import io
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def attempt(f):
    try:
        f()
        return "ok"
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


for name, axis, vs in (
    ("column of 2 against 3", "x", np.array([[0], [1]])),
    ("row of 2 against 3", "y", np.array([[0, 1]])),
    ("ragged column", "x", [[0], [1, 2]]),
    ("ragged rows", "y", [[0, 1], [2]]),
    ("a value beside a row", "x", [0, [1, 2]]),
    ("column of 3", "x", np.array([[0], [1], [2]])),
):
    plt.figure()
    (line,) = plt.plot([0, 1, 2], [0, 1, 2])
    print(name, "set", attempt(lambda: getattr(line, "set_" + axis + "data")(vs)))
    print(name, "processed", attempt(lambda: line.get_xdata(orig=False)))
    for fmt in ("svg", "png"):
        print(name, fmt, attempt(lambda: plt.savefig(io.BytesIO(), format=fmt)))
    plt.close("all")
