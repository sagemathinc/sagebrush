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


# log axes: the positive data limits are those of the data plotted, the scale set before or after the setter
def log_case(label, axis, before):
    fig, ax = plt.subplots()
    (l,) = ax.plot([1, 10], [1, 10])
    setscale = (lambda: ax.set_xscale("log")) if axis == "x" else (lambda: ax.set_yscale("log"))
    if before:
        setscale()
    (l.set_xdata if axis == "x" else l.set_ydata)([100, 1000])
    if not before:
        setscale()
    lim = ax.get_xlim() if axis == "x" else ax.get_ylim()
    print(label, repr(r(lim)))
    plt.close(fig)


log_case("log x, scale first", "x", True)
log_case("log x, scale after", "x", False)
log_case("log y, scale first", "y", True)
log_case("log y, scale after", "y", False)


# the data does change, read back and drawn, while the limits stay. "Drawn" compares the SVG's path geometry (every
# path's d), not the whole text: the clip-path ids differ between two saves of the same figure, so the whole text
# would differ even if the line were drawn where it was. The changed figure must draw what a fresh plot of the new data
# under the same limits draws, so a stale coordinate or a missing line fails too.
def paths(fig):
    import io
    import re
    out = io.StringIO()
    fig.savefig(out, format="svg")
    return sorted(re.findall(r'\sd="([^"]*)"', out.getvalue()))


def changed(label, setter, x, y):
    fig, ax = plt.subplots()
    (l,) = ax.plot([0, 1], [0, 1])
    before = paths(fig)
    setter(l)
    after = paths(fig)
    assert paths(fig) == after, "an unchanged figure's paths should not change"
    fresh_fig, fresh = plt.subplots()
    fresh.plot(x, y)
    fresh.set_xlim(ax.get_xlim())
    fresh.set_ylim(ax.get_ylim())
    drawn = paths(fresh_fig) == after
    plt.close(fresh_fig)
    print(label, repr((list(map(float, l.get_xdata())), list(map(float, l.get_ydata())), r(ax.get_xlim()),
                       r(ax.get_ylim()), before != after and drawn)))
    plt.close(fig)


changed("set_xdata data and drawing", lambda l: l.set_xdata([0.25, 0.75]), [0.25, 0.75], [0, 1])
changed("set_ydata data and drawing", lambda l: l.set_ydata([0.75, 0.25]), [0, 1], [0.75, 0.25])
changed("set_data data and drawing", lambda l: l.set_data([0.25, 0.75], [0.75, 0.25]), [0.25, 0.75], [0.75, 0.25])
