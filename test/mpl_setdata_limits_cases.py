# A line's set_xdata, set_ydata and set_data change what is drawn but not the Axes' data limits, as Matplotlib's:
# the autoscaled limits stay those of the data the line was plotted with, until new data is plotted (which
# autoscales from the limits held), for pyplot, set limits and shared axes too.
# test/mpl-setdata-limits.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def r(t):
    return tuple(round(float(v), 6) for v in t)


def case(label, f):
    fig, ax = plt.subplots()
    try:
        f(ax)
        out = (r(ax.get_xlim()), r(ax.get_ylim()))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def first(ax, *a):
    return ax.plot(*a)[0]


case("set_ydata", lambda ax: first(ax, [0, 1, 10], [0, 1, 0.5]).set_ydata([0, 1, 100]))
case("set_xdata", lambda ax: first(ax, [0, 1, 2], [0, 1, 2]).set_xdata([0, 50, 100]))
case("set_data", lambda ax: first(ax, [0, 1], [0, 1]).set_data([5, 6], [7, 8]))
case("set_data one pair", lambda ax: first(ax, [0, 1], [0, 1]).set_data(([5, 6], [7, 8])))
case("read before set", lambda ax: (lambda l: (ax.get_xlim(), l.set_ydata([0, 100])))(first(ax, [0, 1], [0, 1])))


def then_plot(ax):
    l = first(ax, [0, 1], [0, 1])
    l.set_ydata([0, 100])
    ax.plot([2, 3], [2, 3])


case("set then more data", then_plot)


def two_lines(ax):
    l = first(ax, [0, 1], [0, 1])
    ax.plot([0, 2], [0, 2])
    l.set_data([10, 20], [10, 20])


case("two lines, first changed", two_lines)
case("after set_ylim", lambda ax: (lambda l: (ax.set_ylim(0, 5), l.set_ydata([0, 100])))(first(ax, [0, 1], [0, 1])))


def shared(ax):
    fig = ax.figure
    a2 = fig.add_subplot(2, 1, 2, sharex=ax)
    l = first(a2, [0, 1], [0, 1])
    l.set_xdata([0, 100])


case("shared x", shared)
plt.figure()
(l,) = plt.plot([0, 1], [0, 1])
l.set_ydata([0, 100])
print("pyplot", repr((r(plt.xlim()), r(plt.ylim()))))
