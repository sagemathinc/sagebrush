# Log axes and sticky edges as matplotlib 3.11.2's (the Codex audit B36, F5-F6): a nonpositive coordinate dropped
# on its own axis only; LogLocator.nonsingular for a single value or no positive data, margins in log10 space; a
# nonpositive limit on a log axis ignored with matplotlib's warning; a bar's base as a sticky edge the margins
# can't cross (negative, zero-height and custom-bottom bars, barh, hist, shared axes, log axes); and, with the
# warnings matplotlib gives: image extents and reference lines as log data, no sticky edges without a margin, equal
# log limits widened to their decades, margins past the doubles, data with no positive value.
# test/mpl-log-axes.test.ts compares the output with matplotlib's.
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
def r(v):
    return tuple(round(float(x), 9) for x in v)
def case(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
L = lambda ax: (r(ax.get_xlim()), r(ax.get_ylim()))
# F5: a nonpositive log coordinate drops only that coordinate
case("semilogx neg x keeps y", lambda ax: (ax.semilogx([-1, 1, 10], [100, 0, 1]), L(ax))[1])
case("semilogy neg y keeps x", lambda ax: (ax.semilogy([100, 0, 1], [-1, 1, 10]), L(ax))[1])
case("loglog mixed", lambda ax: (ax.loglog([-1, 1, 10, 100], [5, -2, 50, 500]), L(ax))[1])
case("semilogx zero x", lambda ax: (ax.semilogx([0, 1, 10], [7, 0, 1]), L(ax))[1])
case("scatter log neg", lambda ax: (ax.scatter([-1, 1, 10], [100, 0, 1]), ax.set_xscale("log"), L(ax))[2])
# F6: singleton, no positives, nonpositive fixed bound
case("singleton", lambda ax: (ax.semilogx([1], [0]), L(ax))[1])
case("singleton 1000", lambda ax: (ax.semilogx([1000], [0]), L(ax))[1])
case("singleton 0.5", lambda ax: (ax.semilogx([0.5], [0]), L(ax))[1])
case("equal pair", lambda ax: (ax.semilogx([3, 3], [0, 1]), L(ax))[1])
case("all negative", lambda ax: (ax.semilogx([-1, -2], [0, 1]), L(ax))[1])
case("all zero", lambda ax: (ax.semilogx([0, 0], [0, 1]), L(ax))[1])
case("set_xlim left -1", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(left=-1), L(ax))[2])
case("set_xlim right 0", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(right=0), L(ax))[2])
case("set_xlim both bad", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(-1, 0), L(ax))[2])
case("set_xlim good", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(0.1, 100), L(ax))[2])
case("set_ylim bottom 0", lambda ax: (ax.semilogy([0, 1], [1, 10]), ax.set_ylim(bottom=0), L(ax))[2])
case("normal decade", lambda ax: (ax.semilogx([1, 10], [0, 1]), L(ax))[1])
case("wide", lambda ax: (ax.semilogx([0.001, 1e6], [0, 1]), L(ax))[1])
case("empty log axis", lambda ax: (ax.set_xscale("log"), L(ax))[1])
# sticky edges: a bar's base stops the margins (positive, negative, zero-height, custom bottom, barh, hist, log)
case("bar positive", lambda ax: (ax.bar([1, 2], [3, 5]), L(ax))[1])
case("bar negative", lambda ax: (ax.bar([3.0], [-5.0]), L(ax))[1])
case("bar mixed", lambda ax: (ax.bar([1, 2], [-3, 5]), L(ax))[1])
case("bar zero tight", lambda ax: (ax.bar([10.0], [0.0]), ax.autoscale(tight=True), L(ax))[2])
case("bar zero", lambda ax: (ax.bar([10.0], [0.0]), L(ax))[1])
case("bar bottom 2", lambda ax: (ax.bar([1, 2], [3, 5], bottom=2), L(ax))[1])
case("bar bottoms", lambda ax: (ax.bar([1, 2], [3, 5], bottom=[1, -1]), L(ax))[1])
case("barh negative", lambda ax: (ax.barh([1, 2], [-3, -5]), L(ax))[1])
case("barh left 1", lambda ax: (ax.barh([1, 2], [3, 5], left=1), L(ax))[1])
case("hist", lambda ax: (ax.hist([1, 2, 2, 3, 3, 3]), L(ax))[1])
case("bar then line below", lambda ax: (ax.bar([1, 2], [3, 5]), ax.plot([0, 3], [-2, 1]), L(ax))[2])
case("bar log y", lambda ax: (ax.bar([1, 2], [3, 50]), ax.set_yscale("log"), L(ax))[2])
case("bar log y bottom 1", lambda ax: (ax.bar([1, 2], [3, 50], bottom=1), ax.set_yscale("log"), L(ax))[2])
case("bar inverted", lambda ax: (ax.bar([1, 2], [3, 5]), ax.invert_yaxis(), L(ax))[2])
def warned(ax):
    ax.semilogx([1, 10], [0, 1])
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        ax.set_xlim(left=-1)
    return [(x.category.__name__, str(x.message)) for x in w], L(ax)
case("nonpositive xlim warning", warned)
def shared(_):
    fig, (a1, a2) = plt.subplots(1, 2, sharey=True)
    a1.bar([1, 2], [3, 5])
    a2.plot([0, 1], [1, 2])
    out = (r(a1.get_ylim()), r(a2.get_ylim()))
    plt.close(fig)
    return out
case("shared y bars", shared)


# with the warnings matplotlib gives
def wcase(label, f):
    fig, ax = plt.subplots()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            f(ax)
            out = (r(ax.get_xlim()), r(ax.get_ylim()))
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, ["%s: %s" % (x.category.__name__, x.message) for x in w])
    plt.close(fig)
img = [[0, 1], [0, 1]]
wcase("log imshow autoscale", lambda ax: (ax.set_xscale("log"), ax.imshow(img, extent=(1, 100, 0, 2)), ax.autoscale()))
wcase("log imshow", lambda ax: (ax.set_xscale("log"), ax.imshow(img, extent=(1, 100, 0, 2))))
wcase("log axvline", lambda ax: (ax.set_xscale("log"), ax.axvline(30)))
wcase("log axhline y", lambda ax: (ax.set_yscale("log"), ax.axhline(30)))
wcase("log axvline + line", lambda ax: (ax.set_xscale("log"), ax.plot([1, 2], [0, 1]), ax.axvline(300)))
wcase("log text", lambda ax: (ax.set_xscale("log"), ax.text(30, 0.5, "t")))
wcase("log scatter + axvline", lambda ax: (ax.set_xscale("log"), ax.scatter([10], [1]), ax.axvline(1000)))
wcase("sticky tight", lambda ax: (ax.bar([1], [1], bottom=1e-6), ax.plot([0, 3], [0, 1]), ax.autoscale(tight=True)))
wcase("sticky tight y only", lambda ax: (ax.bar([1], [1], bottom=1e-6), ax.plot([0, 3], [0, 1]), ax.autoscale(axis="y", tight=True)))
wcase("sticky tight log", lambda ax: (ax.set_yscale("log"), ax.bar([1], [10], bottom=2), ax.plot([0, 3], [1, 100]), ax.autoscale(tight=True)))
wcase("sticky bar tight", lambda ax: (ax.bar([1, 2], [3, 4]), ax.autoscale(tight=True)))
wcase("log set_xlim(0, lo)", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(0, ax.get_xlim()[0])))
wcase("log set_xlim(-1, 0)", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(-1, 0)))
wcase("log set_xlim(5, 5)", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(5, 5)))
wcase("log set_xlim(hi, -1)", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(ax.get_xlim()[1], -1)))
wcase("log set_ylim(0, None)", lambda ax: (ax.semilogy([0, 1], [1, 10]), ax.set_ylim(0)))
wcase("log set_xlim(10, 10)", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(10, 10)))
wcase("log huge span", lambda ax: ax.semilogx([1e-300, 1e300], [0, 1]))
wcase("log huge span y", lambda ax: ax.semilogy([0, 1], [1e-300, 1e300]))
wcase("log 1e-200..1e200", lambda ax: ax.semilogx([1e-200, 1e200], [0, 1]))
wcase("log 1e-290..1e290", lambda ax: ax.semilogx([1e-290, 1e290], [0, 1]))
wcase("log 1e300 single", lambda ax: ax.semilogx([1e300], [0]))
wcase("log 1e-308..1", lambda ax: ax.semilogx([1e-308, 1], [0, 1]))
wcase("log all nonpositive", lambda ax: ax.semilogx([-2, 0], [0, 1]))
wcase("log y all nonpositive", lambda ax: ax.semilogy([0, 1], [-2, 0]))
wcase("log no data", lambda ax: ax.set_xscale("log"))
wcase("log nonpositive then positive", lambda ax: (ax.semilogx([-2, 0], [0, 1]), ax.plot([1, 10], [0, 1])))
wcase("log all nonpositive, both", lambda ax: ax.loglog([-2, 0], [-1, 0]))
# an overflowing margin with a sticky bound, the smallest positive value, a span that rounds to a point, and when the
# no-positive-data warning is given (a shared axis with positive data, fixed limits, autoscale() again)
def wcase2(label, f, n=1, **kw):
    fig, axs = plt.subplots(1, n, **kw)
    axs = [axs] if n == 1 else list(axs)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f(*axs)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, ["%s: %s" % (x.category.__name__, x.message) for x in w])
    plt.close(fig)
g = lambda v: tuple(float("%.12g" % float(x)) for x in v)
wcase2("overflow with a sticky bound", lambda ax: (ax.barh([1], [-1e300], left=1e300), ax.semilogx([1, 1e300], [0, 1]), g(ax.get_xlim()))[2])
wcase2("smallest positive singleton", lambda ax: (ax.semilogx([5e-324], [0]), g(ax.get_xlim()))[1])
wcase2("tiny pair", lambda ax: (ax.semilogx([5e-324, 1e-320], [0, 1]), g(ax.get_xlim()))[1])
wcase2("span rounding to a point", lambda ax: (ax.semilogx([10, 10 + 2 ** -49], [0, 1]), g(ax.get_xlim()))[1])
wcase2("shared, positive on the sibling", lambda a, b: (a.semilogx([-10, -2], [0, 1]), b.plot([10, 100], [0, 1]), g(a.get_xlim()), g(b.get_xlim()))[2:], 2, sharex=True)
wcase2("no positive data, fixed limits", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1, 10), ax.plot([-2, 0], [0, 1]), g(ax.get_xlim()))[3])
wcase2("no positive data, autoscale() again", lambda ax: (ax.semilogx([-2, 0], [0, 1]), g(ax.get_xlim()), ax.autoscale(), g(ax.get_xlim()))[1:])
# a singleton past the decades, fixed log limits with data past the doubles, one warning for a shared axis and one per
# axis autoscaled, an omitted limit making the limits equal, use_sticky_edges off
wcase2("singleton past the decades", lambda ax: (ax.semilogx([1.5e308], [0]), g(ax.get_xlim()))[1])
wcase2("fixed log limits, data past the doubles", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1, 10), ax.plot([1e-300, 1e300], [0, 1]), g(ax.get_xlim()))[3])
wcase2("no positive data, shared, both read", lambda a, b: (a.semilogx([-2, -1], [0, 1]), g(a.get_xlim()), g(b.get_xlim()))[1:], 2, sharex=True)
wcase2("no positive data, autoscale y between reads", lambda ax: (ax.semilogx([-2, -1], [0, 1]), g(ax.get_xlim()), ax.autoscale(axis="y"), g(ax.get_xlim()))[1:])
wcase2("omitted limit equal to the other", lambda ax: (ax.semilogx([1, 10], [0, 1]), ax.set_xlim(left=ax.get_xlim()[1]), g(ax.get_xlim()))[2])
def nosticky(ax):
    ax.use_sticky_edges = False
    ax.bar([1], [-5])
    return g(ax.get_ylim())
wcase2("use_sticky_edges off, bar", nosticky)
# use_sticky_edges off on one of shared Axes, the other read too; the overflow warning once over two reads; a
# horizontal line on a sibling not repeating the x warning
def nosticky_shared(a, b):
    a.use_sticky_edges = False
    a.bar([1], [-5])
    return g(a.get_ylim()), g(b.get_ylim())
wcase2("use_sticky_edges off on one shared Axes", nosticky_shared, 2, sharey=True)
wcase2("singleton past the decades, read twice", lambda ax: (ax.semilogx([1.5e308], [0]), g(ax.get_xlim()), g(ax.get_xlim()))[1:])
wcase2("no positive data, axhline on the sibling", lambda a, b: (a.semilogx([-2, -1], [0, 1]), g(a.get_xlim()), b.axhline(3), g(a.get_xlim()))[1::2], 2, sharex=True)
# the view the first reading realized, held: through a vertical line on the other, a toggled setting, an inversion; a
# new scale autoscales it again
def held(f):
    def h(a, b):
        a.use_sticky_edges = False
        a.bar([1], [-5])
        a.get_ylim()
        f(a, b)
        return g(b.get_ylim()), g(a.get_ylim())
    return h
wcase2("held view, axvline on the other", held(lambda a, b: b.axvline(3)), 2, sharey=True)
def toggled3(a, b, c):
    a.use_sticky_edges = False
    c.use_sticky_edges = False
    a.bar([1], [-5])
    a.get_ylim()
    a.use_sticky_edges = True
    return g(a.get_ylim()), g(b.get_ylim()), g(c.get_ylim())
wcase2("setting toggled on one of three", toggled3, 3, sharey=True)
wcase2("held view, inverted", held(lambda a, b: a.invert_yaxis()), 2, sharey=True)
def held_scale(a, b):
    a.use_sticky_edges = False
    a.plot([0, 1], [1, 10])
    a.get_ylim()
    b.set_yscale("log")
    return g(a.get_ylim()), g(b.get_ylim())
wcase2("held view, a log scale set", held_scale, 2, sharey=True)
# a linear scale set again keeps a view ticks widened; an Axes joining after the held view autoscales it again
wcase2("ticks-widened view, linear scale set again", lambda ax: (ax.plot([1, 2], [1, 2]), ax.set_xticks([1, 10]), ax.set_xscale("linear"), g(ax.get_xlim()))[3])
def joining(a, b, c):
    b.sharey(a)
    a.use_sticky_edges = False
    a.bar([1], [-5])
    c.plot([0, 1], [-10, 10])
    a.get_ylim()
    c.sharey(a)
    return g(a.get_ylim()), g(b.get_ylim()), g(c.get_ylim())
wcase2("held view, a third Axes joining", joining, 3)
# an empty Axes joining after a read; ticks set before joining
def joining_empty(a, b, c):
    b.sharey(a)
    a.use_sticky_edges = False
    a.bar([1], [-5])
    a.get_ylim()
    c.sharey(a)
    return g(c.get_ylim()), g(a.get_ylim()), g(b.get_ylim())
wcase2("held view, an empty Axes joining", joining_empty, 3)
def joining_ticks(a, b, c):
    b.sharey(a)
    a.use_sticky_edges = False
    a.bar([1], [-5])
    a.get_ylim()
    a.set_yticks([1, 10])
    c.sharey(a)
    return g(a.get_ylim()), g(b.get_ylim()), g(c.get_ylim())
wcase2("held view, ticks set, an Axes joining", joining_ticks, 3)
# a scale change autoscales as matplotlib's does, when the major locator's default limits change: ticks set then
# linear keeps the view; ticks set then log autoscales from data; with no data the view stays
wcase2("log data, ticks set, linear scale", lambda ax: (ax.semilogx([1, 2], [1, 2]), ax.set_xticks([0.1, 10]), ax.set_xscale("linear"), g(ax.get_xlim()))[3])
wcase2("no data, ticks set, log scale", lambda ax: (ax.set_xticks([1, 10]), ax.set_xscale("log"), g(ax.get_xlim()))[2])
wcase2("data, ticks set, log scale", lambda ax: (ax.plot([1, 10], [1, 10]), ax.set_xticks([0.2, 20]), ax.set_xscale("log"), g(ax.get_xlim()))[3])
wcase2("linear data, ticks set, linear scale", lambda ax: (ax.plot([1, 2], [1, 2]), ax.set_xticks([0.1, 10]), ax.set_xscale("linear"), g(ax.get_xlim()))[3])
# a cleared shared axis switched to log (the scale's default view); a NaN bar is no data; fixed ticks on a shared
# sibling count; the fixed ticks the first scale change dropped
def cleared_shared_log(a, b):
    a.clear()
    a.set_xscale("log")
    return g(a.get_xlim()), g(b.get_xlim())
wcase2("cleared shared axis, log scale", cleared_shared_log, 2, sharex=True)
wcase2("NaN bar, ticks set, log scale", lambda ax: (ax.bar([float("nan")], [2]), ax.set_xticks([1, 10]), ax.set_xscale("log"), g(ax.get_xlim()))[3])
def sibling_ticks(a, b):
    a.set_xscale("log"); a.plot([1, 10], [1, 10]); a.set_xlim(2, 4, auto=True); a.set_xticks([]); b.set_xscale("linear")
    return g(a.get_xlim()), g(b.get_xlim())
wcase2("ticks hidden on one shared Axes, the other linear", sibling_ticks, 2, sharex=True)
wcase2("ticks, log, axvline, linear", lambda ax: (ax.set_xticks([1]), ax.set_xscale("log"), ax.axvline(2), ax.set_xscale("linear"), g(ax.get_xlim()))[4])
# a log axis's ticks read after the fixed ones were dropped (matplotlib's LogLocator over a few decades); valid bars
# beside a NaN one autoscale the log switch
wcase2("ticks read after a log switch", lambda ax: (ax.set_xticks([0.1, 1, 10, 100]), ax.set_xlim(1, 10), ax.set_xscale("log"), [float(v) for v in ax.get_xticks()])[3])
wcase2("log axis ticks over five decades", lambda ax: (ax.set_xscale("log"), ax.set_xlim(0.01, 100), [float(v) for v in ax.get_xticks()])[2])
wcase2("valid bars beside a NaN one, log switch", lambda ax: (ax.bar([float("nan"), 2, 4], [2, 2, 2]), ax.set_xticks([1, 10]), ax.set_xscale("log"), g(ax.get_xlim()))[3])
# a log axis's ticks as matplotlib's LogLocator strides them by the axis's tick space (a wide view; a small figure);
# past the doubles inf with numpy's warning; bars with a NaN coordinate add nothing
wcase2("log ticks over six decades", lambda ax: (ax.set_xticks([10.0 ** i for i in range(-4, 5)]), ax.set_xlim(0.001, 1000), ax.set_xscale("log"), [float(v) for v in ax.get_xticks()])[3])
def small_log_ticks():
    fig, ax = plt.subplots(figsize=(2, 2)); ax.set_xscale("log"); ax.set_xlim(0.01, 1000)
    out = [float(v) for v in ax.get_xticks()]
    plt.close(fig); return out
print("log ticks on a small figure", small_log_ticks())
wcase2("log ticks past the doubles", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1e307, 1e308), [float(v) for v in ax.get_xticks()])[2])
wcase2("bars with NaN coordinates, ticks set, log", lambda ax: (ax.bar([float("nan"), 2], [2, float("nan")]), ax.set_xticks([1, 10]), ax.set_xscale("log"), g(ax.get_xlim()))[3])
