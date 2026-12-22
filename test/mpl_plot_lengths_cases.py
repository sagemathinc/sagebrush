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


# a later pair refused: the earlier pairs' lines took the cycle's colors, so the next line is the color after them
def next_color(first_call):
    fig, ax = plt.subplots()
    try:
        first_call(ax)
    except (ValueError, TypeError):
        pass
    ax.plot([0, 10], [0, 10])
    import io
    import re
    buf = io.StringIO()
    fig.savefig(buf, format="svg")
    plt.close(fig)
    # (the cycle's colors the drawing uses: only the new line takes one)
    tab10 = ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#e377c2", "#7f7f7f", "#bcbd22", "#17becf"]
    used = set(re.findall(r"#[0-9a-fA-F]{6}", buf.getvalue().lower()))
    return [c for c in tab10 if c in used]


print("next color after a refused pair", next_color(lambda ax: ax.plot([1, 2], [3, 4], [0, 1, 2], [0, 1])))
print("next color, two before", next_color(lambda ax: ax.plot([1], [3], [2], [4], [0, 1, 2], [0, 1])))
print("next color, 2-D before", next_color(lambda ax: ax.plot([1, 2], np.zeros((2, 3)), [0, 1, 2], [0, 1])))
print("next color, colored before", next_color(lambda ax: ax.plot([1, 2], [3, 4], "r", [0, 1, 2], [0, 1])))
print("next color, color keyword", next_color(lambda ax: ax.plot([1, 2], [3, 4], [0, 1, 2], [0, 1], color="k")))
print("next color, first pair refused", next_color(lambda ax: ax.plot([0, 1, 2], [0, 1])))
print("next color, None group first", next_color(lambda ax: ax.plot(None, "-", [0, 1, 2], [0, 1])))
print("next color, None after a pair", next_color(lambda ax: ax.plot([1, 2], [3, 4], None, "-")))
case("None group", lambda ax: ax.plot(None, "-", [0, 1, 2], [0, 1]))
case("None y in a pair", lambda ax: ax.plot([1], None, [0, 1, 2], [0, 1]))
print("next color, color=None over a format color", next_color(lambda ax: ax.plot([1, 2], [3, 4], "r", None, "-", color=None)))
print("next color, c=None over a format color", next_color(lambda ax: ax.plot([1, 2], [3, 4], "r", [0, 1, 2], [0, 1], c=None)))
print("next color, both color and c", next_color(lambda ax: ax.plot([1, 2], [3, 4], "r", None, "-", color=None, c=None)))
case("both color and c", lambda ax: ax.plot([1, 2], [3, 4], color="r", c="b"))
