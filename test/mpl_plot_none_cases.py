# plot with None among the coordinates, as Matplotlib (its object array): the line reads back the None as given, and the
# axis limits leave it out, for y, x, a y alone, markers, a NumPy object array, a 2-D y and tuples.
# test/mpl-plot-none.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
def r(v): return [None if t is None else repr(float(t)) for t in v]
def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)
def lim(ax): return [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]
def one(ax, *a, **k):
    ls = ax.plot(*a, **k)
    return [(r(l.get_xdata()), r(l.get_ydata())) for l in ls] + lim(ax)
case("y None inf", lambda ax: one(ax, [0, 1, 2], [0, None, float("inf")]))
case("y None first", lambda ax: one(ax, [0, 1, 2], [None, 1, 2]))
case("y all None", lambda ax: one(ax, [0, 1], [None, None]))
case("x None", lambda ax: one(ax, [0, None, 2], [1, 2, 3]))
case("y only", lambda ax: one(ax, [3, None, 5]))
case("marker only", lambda ax: one(ax, [0, 1, 2], [1, None, 3], "o"))
case("object array", lambda ax: one(ax, np.array([0, 1, 2]), np.array([1, None, 3], dtype=object)))
case("2-D y", lambda ax: one(ax, [0, 1], [[1, None], [2, 3]]))
case("tuple", lambda ax: one(ax, (0, 1, 2), (1, None, 2)))
