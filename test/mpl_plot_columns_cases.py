# plot with a 2-D x or y, as Matplotlib's _plot_args: one line per column, a single column used with each of the
# other's, the color cycle advancing per line, a format string on each; columns that differ (both above one) refused
# before any line is drawn; an empty two-column array two empty lines; step's lines too.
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
