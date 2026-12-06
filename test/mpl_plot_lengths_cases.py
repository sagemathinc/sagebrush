# Axes.plot and pyplot.plot with x and y of different first dimensions as Matplotlib's: its ValueError and message,
# raised before anything is added to the Axes (the Axes keeps no line, its limits as before), for lists, 2-D arrays,
# several x, y pairs and a format string; equal lengths still draw. test/mpl-plot-lengths.test.ts compares the output
# with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
        out = "lines %d" % len(out)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out), tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()))
    plt.close(fig)


case("lists 3 and 2", lambda ax: ax.plot([1, 2, 3], [1, 2]))
case("lists 2 and 3", lambda ax: ax.plot([1, 2], [1, 2, 3]))
case("format string", lambda ax: ax.plot([1, 2, 3], [1, 2], "r--"))
case("2-D y", lambda ax: ax.plot([1, 2, 3], np.zeros((2, 4))))
case("2-D x", lambda ax: ax.plot(np.zeros((4, 2)), [1, 2, 3]))
case("2-D both", lambda ax: ax.plot(np.zeros((3, 2)), np.zeros((4, 2))))
case("empty and one", lambda ax: ax.plot([], [1]))
case("scalar x", lambda ax: ax.plot(1, [1, 2]))
case("second pair", lambda ax: ax.plot([1, 2], [3, 4], [1, 2, 3], [1, 2]))
case("second pair with formats", lambda ax: ax.plot([1, 2], [3, 4], "g", [1, 2, 3], [1, 2], "b"))
case("equal lengths", lambda ax: ax.plot([1, 2, 3], [1, 2, 3]))
case("2-D columns match", lambda ax: ax.plot([1, 2, 3], np.zeros((3, 2))))
case("y only", lambda ax: ax.plot([1, 2, 3]))

# sized values NumPy reads otherwise: an array.array, a deque, a dict's values or keys, integers past 2**53
import array
from collections import deque
case("array.array x", lambda ax: ax.plot(array.array("i", [1, 2, 3]), [1, 2, 3]))
case("deque x", lambda ax: ax.plot(deque([1, 2, 3]), [1, 4, 9]))
case("dict values and keys", lambda ax: ax.plot({"a": 1, "b": 2}.values(), {1: 0, 2: 0}.keys()))
case("big ints", lambda ax: ax.plot([2 ** 60, 2 ** 60 + 1], [0, 1]))
case("deque lengths differ", lambda ax: ax.plot(deque([1, 2, 3]), [1, 2]))
case("array.array lengths differ", lambda ax: ax.plot(array.array("i", [1, 2]), [1, 2, 3]))


def after_line(ax):
    ax.plot([0, 10], [0, 10])
    try:
        ax.plot([1, 2, 3], [1, 2])
    except ValueError as e:
        return [str(e)]


case("after a line", after_line)
plt.figure()
try:
    plt.plot([1, 2, 3], [1, 2])
except ValueError as e:
    print("pyplot", repr(str(e)), tuple(float(v) for v in plt.gca().get_xlim()))
