# plot with a 2-D x or y, as Matplotlib's _plot_args: one line per column, a single column used with each of the
# other's, the color cycle advancing per line, a format string on each; columns that differ (both above one) refused
# before any line is drawn, as are more than two dimensions; an empty two-column array two empty lines; step's lines
# too.
# test/mpl-plot-columns.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
def r(v): return [None if t is None else repr(float(t)) for t in v]
def case(label, f):
    fig, ax = plt.subplots()
    try:
        ls = f(ax)
        out = [(r(l.get_xdata()), r(l.get_ydata()), l.get_color()) for l in ls]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out), [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())])
    plt.close(fig)
case("2-D x, 1-D y", lambda ax: ax.plot(np.array([[0, 10], [1, 11]]), [2, 3]))
case("2-D x list, 1-D y", lambda ax: ax.plot([[0, 10], [1, 20], [2, 30]], [1, 2, 3]))
case("2-D x, 2-D y", lambda ax: ax.plot([[0, 10], [1, 11]], [[1, 2], [3, 4]]))
case("1-column x, 2-D y", lambda ax: ax.plot([[0], [1]], [[1, 2], [3, 4]]))
case("2-D x, 1-column y", lambda ax: ax.plot([[0, 10], [1, 11]], [[5], [6]]))
case("columns differ", lambda ax: ax.plot([[0, 1, 2], [1, 2, 3]], [[1, 2], [3, 4]]))
case("columns differ second group", lambda ax: ax.plot([0, 1], [1, 2], [[0, 1, 2], [1, 2, 3]], [[1, 2], [3, 4]]))
case("empty two columns", lambda ax: ax.plot(np.zeros((0, 2)), np.zeros((0, 2))))
case("empty two columns y only", lambda ax: ax.plot(np.zeros((0, 2))))
case("2-D y only", lambda ax: ax.plot([[1, 2], [3, 4], [5, 6]]))
case("2-D x None in it", lambda ax: ax.plot([[0, 1], [None, 2]], [[1, 2], [3, 4]]))
case("2-D x fmt", lambda ax: ax.plot([[0, 10], [1, 11]], [2, 3], "r--"))
# step's lines too: a 2-D x with a shared y series, a line per x column
case("step 2-D x, 1-D y", lambda ax: ax.step([[0, 10], [1, 20], [2, 30]], [1, 2, 3], where="post"))


# a 2-D series of integers past 2**53, columns kept
big = [[1, 2**60 + 1], [2, 2**61 + 1]]
case("2-D integers past 2**53", lambda ax: ax.plot(big))
case("step 2-D integers past 2**53", lambda ax: ax.step([0, 1], big))
# scalex/scaley False hold the view for each column's line too
case("columns, scalex and scaley False", lambda ax: ax.plot([[10, 100], [20, 200]], [30, 40], scalex=False, scaley=False))
case("step columns, scalex and scaley False", lambda ax: ax.step([[10, 100], [20, 200]], [30, 40], scalex=False, scaley=False))
# step: an all-missing 2-D x keeps a view set; ragged data refused as plot does; more x, y groups each stepped
case("step all-missing 2-D x", lambda ax: (ax.set_xlim(5, 8, auto=True), ax.step([[np.nan, np.nan]] * 2, [[1, 2], [3, 4]]))[1])
case("step ragged x", lambda ax: ax.step([[[0, 1], [10]], [[2, 3], [20]]], [1, 2], where="post"))
case("step two groups", lambda ax: ax.step([[10, 100], [20, 200]], [30, 40], "-", [[10, 100], [20, 200]], [30, 40], where="post"))
# a group refused after a 2-D one: the color cycle past the lines it would have made


def after_refused(ax):
    try:
        ax.plot([[0, 10], [1, 20], [2, 30]], [2, 4, 3], [[0, 1, 2], [3, 4, 5], [6, 7, 8]], [[2, 5], [4, 6], [3, 7]])
    except ValueError as e:
        print("refused:", e)
    return ax.plot([0, 1], [0, 1])


case("color after a refused group", after_refused)
# more than two dimensions refused
case("3-D x", lambda ax: ax.plot(np.ones((3, 2, 2)), [2, 4, 3]))
case("3-D y", lambda ax: ax.plot(np.ones((3, 2, 2))))
# step: arrays with no rows keep their columns
case("step no rows, two columns", lambda ax: ax.step(np.zeros((0, 2)), []))
case("step no rows, columns differ", lambda ax: ax.step(np.zeros((0, 2)), np.zeros((0, 3))))
# step where='mid' (its vertices: test/mpl-plot-columns.test.ts)
case("step mid columns", lambda ax: ax.step([[0, 10], [2, 14], [4, 18]], [2, 4, 3], where="mid"))
# a list of NumPy rows is a 2-D array
case("list of NumPy rows", lambda ax: ax.plot([np.array([0, 10]), np.array([1, 20]), np.array([2, 30])], [2, 4, 3]))
# step's groups checked before any line is drawn, as plot's: a refused or unequal later group draws nothing; a later
# group's x not given is the indices
case("step later group refused", lambda ax: ax.step([0, 1], [2, 3], "-", [[10, 11], [12]], [4, 5]))
case("step later group unequal", lambda ax: ax.step([0, 1], [2, 3], "-", [10, 20, 30], [4, 5]))
case("step later group, x not given", lambda ax: ax.step([0, 1], [2, 3], "-", [2, 3]))
# NumPy rows mixed with rows of integers past 2**53, a 2-D array
mixed = [np.array([0, 1]), [2, 2**60 + 1]]
case("mixed rows", lambda ax: ax.plot(mixed, [3, 4]))
case("step mixed rows", lambda ax: ax.step(mixed, [3, 4]))
# a list of one-value NumPy arrays scatters as numbers, as before


def scatter_rows(ax):
    print("scatter offsets", [[float(v) for v in o] for o in ax.scatter([np.array([1.0]), np.array([2.0])], [3, 5]).get_offsets()])
    return []


case("scatter one-value NumPy rows", scatter_rows)
# step: a later group of one value (x the index 0), a 0-d array too; step's own y is data even when a string; an x
# given as None refused
case("step later group of one value", lambda ax: ax.step([0, 1], [2, 3], "-", 8))
case("step later group, 0-d array", lambda ax: ax.step([0, 1], [2, 3], "-", np.array(8)))
case("step string y", lambda ax: ax.step([0], "0", "-"))
case("step x None", lambda ax: ax.step(None, [1, 2]))
