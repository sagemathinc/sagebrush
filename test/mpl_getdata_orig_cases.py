# Line2D.get_xdata/get_ydata with the orig keyword, as Matplotlib's: orig=True the data as plotted or set, orig=False
# the same values (no unit conversion here), positional and keyword, after plot and after the setters, NaN and
# infinities kept. test/mpl-getdata-orig.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def vals(v):
    return [repr(float(x)) for x in v]


def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def both(l):
    return (vals(l.get_xdata(orig=True)), vals(l.get_ydata(orig=True)), vals(l.get_xdata(orig=False)),
            vals(l.get_ydata(orig=False)), vals(l.get_xdata(True)), vals(l.get_ydata(False)))


case("nonfinite y", lambda ax: both(ax.plot([0, 1], [float("nan"), float("inf")])[0]))
case("plain", lambda ax: both(ax.plot([1, 2, 3], [4, 5, 6])[0]))
case("y only", lambda ax: both(ax.plot([7, 8])[0]))
case("after set_ydata", lambda ax: (lambda l: (l.set_ydata([float("-inf"), 2]), both(l))[1])(ax.plot([0, 1], [0, 1])[0]))
case("after set_data", lambda ax: (lambda l: (l.set_data([5, 6], [7, float("nan")]), both(l))[1])(ax.plot([0, 1], [0, 1])[0]))
case("default unchanged", lambda ax: (lambda l: (vals(l.get_xdata()), vals(l.get_ydata())))(ax.plot([0, 1], [2, 3])[0]))
case("axhline orig", lambda ax: (lambda l: (vals(l.get_xdata(orig=True)), vals(l.get_ydata(orig=False))))(ax.axhline(0.5)))
