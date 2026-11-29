# Log axes and sticky edges as matplotlib 3.11.2's (the Codex audit B36, F5-F6): a nonpositive coordinate dropped
# on its own axis only; LogLocator.nonsingular for a single value or no positive data, margins in log10 space; a
# nonpositive limit on a log axis ignored with matplotlib's warning; a bar's base as a sticky edge the margins
# can't cross (negative, zero-height and custom-bottom bars, barh, hist, shared axes, log axes).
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
