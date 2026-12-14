# matplotlib's axis limits as matplotlib's (the Codex audit B65, items 1, 2, 7 and 8): set_xlim/set_ylim's aliases
# xmin/xmax/ymin/ymax and their errors, unknown keywords, the limits returned; auto=True (autoscaling again from the
# next data, the limits a view until then), auto=None, auto=False and a bare set_xlim(); NaN and infinite limits
# refused; plotted data without a finite point (-0.055 to 0.055, a view set before kept), lines, markers, bars,
# histograms and error bars among them; shared axes and pyplot's xlim/ylim; axhline/axvline autoscaling their axis
# only for a value outside its bounds; autoscale() of an axis without data (kept if set, else -0.055 to 0.055); and
# the cases of the review of this change, with the user warnings.
# test/mpl-oracle.json records what CPython with matplotlib prints (test/mpl_oracle_gen.py), which
# test/mpl-limits.test.ts compares Sagebrush's with.
import warnings
warnings.simplefilter("ignore")
import numpy as np
import matplotlib.pyplot as plt
def t(v): return tuple(round(float(x), 6) for x in v)
def r(label, f):
    fig, ax = plt.subplots()
    try:
        out = f(ax)
        print(label, t(ax.get_xlim()), t(ax.get_ylim()), "" if out is None else (t(out) if isinstance(out, tuple) else out))
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")
nan, inf = float("nan"), float("inf")
# aliases
r("xmin xmax", lambda ax: ax.set_xlim(xmin=2, xmax=4))
r("ymin ymax", lambda ax: ax.set_ylim(ymin=2, ymax=5))
r("xmin only", lambda ax: (ax.plot([0, 10], [0, 1]), ax.set_xlim(xmin=2))[-1])
r("xmax only", lambda ax: (ax.plot([0, 10], [0, 1]), ax.set_xlim(xmax=3))[-1])
r("left and xmin", lambda ax: ax.set_xlim(1, xmin=2))
r("right and xmax", lambda ax: ax.set_xlim(1, 3, xmax=2))
r("bottom and ymin", lambda ax: ax.set_ylim(bottom=1, ymin=2))
r("top and ymax", lambda ax: ax.set_ylim(top=1, ymax=2))
r("bad kw", lambda ax: ax.set_xlim(1, 2, foo=3))
r("emit", lambda ax: ax.set_xlim(1, 2, emit=False))
r("returns", lambda ax: ax.set_xlim(2, 4))
r("returns y", lambda ax: ax.set_ylim(ymin=2, ymax=4))
# auto
r("auto True then plot", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.plot([0, 10], [0, 1]))[0])
r("auto True no plot", lambda ax: ax.set_xlim(2, 4, auto=True))
r("plot then auto True", lambda ax: (ax.plot([0, 10], [0, 1]), ax.set_xlim(2, 4, auto=True))[-1])
r("auto True plot plot", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(2, 4, auto=True), ax.plot([0, 3], [0, 1]))[1])
r("auto None fresh then plot", lambda ax: (ax.set_xlim(2, 4, auto=None), ax.plot([0, 10], [0, 1]))[0])
r("auto None after fixed", lambda ax: (ax.set_xlim(0, 1), ax.set_xlim(2, 4, auto=None), ax.plot([0, 10], [0, 1]))[1])
r("auto False then plot", lambda ax: (ax.set_xlim(2, 4, auto=False), ax.plot([0, 10], [0, 1]))[0])
r("auto True reversed then plot", lambda ax: (ax.set_xlim(4, 2, auto=True), ax.plot([0, 10], [0, 1]))[0])
r("auto True one side then plot", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(left=-3, auto=True), ax.plot([0, 10], [0, 1]))[1])
r("y auto True then plot", lambda ax: (ax.set_ylim(2, 4, auto=True), ax.plot([0, 1], [0, 10]))[0])
r("auto 1 truthy", lambda ax: (ax.set_xlim(2, 4, auto=1), ax.plot([0, 10], [0, 1]))[0])
# nonfinite limits
r("nan right", lambda ax: ax.set_xlim(0, nan))
r("inf left", lambda ax: ax.set_xlim(-inf, 1))
r("nan tuple", lambda ax: ax.set_xlim((nan, 1)))
r("nan y", lambda ax: ax.set_ylim(inf, 1))
r("nan xmin", lambda ax: ax.set_xlim(xmin=nan))
r("np nan", lambda ax: ax.set_xlim(np.float64(nan), 1))
r("np float32 inf", lambda ax: ax.set_xlim(0, np.float32(inf)))
r("nan log", lambda ax: (ax.set_xscale("log"), ax.set_xlim(nan, 10))[-1])
r("nan with None", lambda ax: ax.set_xlim(None, nan))
# nonfinite-only data
r("plot nan", lambda ax: ax.plot([nan], [1]) and None)
r("plot nan both", lambda ax: ax.plot([nan, nan], [nan, 1]) and None)
r("plot inf", lambda ax: ax.plot([inf], [1]) and None)
r("plot nan then finite", lambda ax: (ax.plot([nan], [1]), ax.plot([1, 2], [3, 4]))[0] and None)
r("plot mixed nan", lambda ax: ax.plot([nan, 1, 2], [5, 1, 2]) and None)
r("plot mixed inf", lambda ax: ax.plot([inf, 1, 2], [5, 1, 2]) and None)
r("plot empty", lambda ax: ax.plot([], []) and None)
r("scatter nan", lambda ax: ax.scatter([nan], [1]) and None)
r("scatter mixed nan", lambda ax: ax.scatter([nan, 1, 2], [5, 1, 2]) and None)
r("nothing", lambda ax: None)
r("plot nan logx", lambda ax: (ax.set_xscale("log"), ax.plot([nan], [1]))[0])
r("plot nan tight", lambda ax: (ax.plot([nan], [1]), ax.autoscale(tight=True))[1])
r("bar nan", lambda ax: ax.bar([nan], [1]) and None)
r("plot nan after set_xlim auto", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.plot([nan], [1]))[0])
r("set_xlim bare then plot", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xlim(), ax.plot([0, 10], [0, 1]))[1])
r("set_xlim auto True bare then plot", lambda ax: (ax.set_xlim(2, 4), ax.set_xlim(auto=True), ax.plot([0, 10], [0, 1]))[1])
r("auto True then axhline", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.axhline(5))[0])
r("auto True then text", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.text(10, 10, "t"))[0])
r("auto True log then plot", lambda ax: (ax.set_xscale("log"), ax.set_xlim(2, 4, auto=True), ax.plot([1, 100], [0, 1]))[1])
r("auto True log nonpositive", lambda ax: (ax.set_xscale("log"), ax.plot([1, 100], [0, 1]), ax.set_xlim(-1, 4, auto=True))[2])
r("auto True equal", lambda ax: ax.set_xlim(3, 3, auto=True))
r("np float limits", lambda ax: ax.set_xlim(np.float64(1), np.float32(2)))
r("xmin np nan", lambda ax: ax.set_ylim(ymax=np.float32("nan")))
r("hist nan", lambda ax: ax.hist([np.nan, 1.0, 2.0])[0].tolist())
r("bar nan height", lambda ax: ax.bar([1], [np.nan]) and None)
r("errorbar nan", lambda ax: ax.errorbar([np.nan], [1], yerr=[0.1]) and None)
r("fill_between nan", lambda ax: ax.fill_between([np.nan], [1]) and None)
def shared():
    fig, (a1, a2) = plt.subplots(1, 2, sharex=True)
    a1.set_xlim(2, 4, auto=True); a2.plot([0, 10], [0, 1])
    print("shared auto", t(a1.get_xlim()), t(a2.get_xlim()))
    plt.close("all")
shared()
def shared_fixed():
    fig, (a1, a2) = plt.subplots(1, 2, sharex=True)
    a1.set_xlim(xmin=2, xmax=4); a2.plot([0, 10], [0, 1])
    print("shared xmin", t(a1.get_xlim()), t(a2.get_xlim()))
    plt.close("all")
shared_fixed()
def pyplot_xlim():
    plt.figure(); plt.plot([0, 10], [0, 1]); out = plt.xlim(xmin=2); print("plt.xlim xmin", t(out), t(plt.xlim()))
    plt.ylim(ymax=3); print("plt.ylim ymax", t(plt.ylim()))
    try: plt.xlim(0, float("nan"))
    except Exception as e: print("plt.xlim nan", type(e).__name__, e)
    plt.close("all")
pyplot_xlim()
def types():
    fig, ax = plt.subplots()
    lin = ax.set_xlim(2, 4)
    ax.set_yscale("log")
    lg = ax.set_ylim(2, 40)
    print("returned types", [type(v).__name__ for v in lin], [type(v).__name__ for v in lg], lg)
    plt.close("all")
types()
r("bare set_xlim then imshow", lambda ax: (ax.set_xlim(), ax.imshow([[0, 1], [1, 0]]))[0])
r("auto True then imshow", lambda ax: (ax.plot([0, 4], [0, 1]), ax.set_xlim(20, 30, auto=True), ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2)))[1])


# axhline/axvline, and autoscale() of an axis without data
def run(label, f):
    fig, ax = plt.subplots()
    f(ax)
    print(label, t(ax.get_xlim()), t(ax.get_ylim()))
    plt.close(fig)
run("axhline inside", lambda ax: ax.axhline(0.5))
run("axhline outside", lambda ax: ax.axhline(5))
run("axvline inside", lambda ax: ax.axvline(0.3))
run("axvline outside", lambda ax: ax.axvline(-2))
run("plot then axhline inside", lambda ax: (ax.plot([0, 10], [0, 10]), ax.axhline(3)))
run("plot then axhline outside", lambda ax: (ax.plot([0, 10], [0, 10]), ax.axhline(20)))
run("axhline inside then plot", lambda ax: (ax.axhline(0.5), ax.plot([2, 3], [2, 3])))
run("axhline inside then plot below", lambda ax: (ax.axhline(0.5), ax.plot([2, 3], [2, 3]), ax.plot([0, 1], [5, 6])))
run("axhline then autoscale", lambda ax: (ax.axhline(0.5), ax.autoscale()))
run("axhline on fixed", lambda ax: (ax.set_ylim(0, 2), ax.axhline(5)))
run("two axhlines inside", lambda ax: (ax.axhline(0.2), ax.axhline(0.8)))
run("axhline inside, set_xlim auto", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.axvline(3), ax.plot([0, 10], [0, 1])))
run("axhline edge", lambda ax: ax.axhline(1.0))
run("inverted then axhline inside", lambda ax: (ax.invert_yaxis(), ax.axhline(0.5)))
run("empty autoscale", lambda ax: ax.autoscale())
run("set (0,1) then autoscale", lambda ax: (ax.set_xlim(0, 1), ax.autoscale(axis="x")))
run("text then autoscale", lambda ax: (ax.text(.5, .5, "t"), ax.autoscale()))
run("empty autoscale tight", lambda ax: ax.autoscale(tight=True))
run("set (10, 5) then autoscale", lambda ax: (ax.set_xlim(10, 5), ax.autoscale(axis="x")))
run("set (1, 0) then autoscale", lambda ax: (ax.set_xlim(1, 0), ax.autoscale(axis="x")))
run("empty autoscale then plot", lambda ax: (ax.autoscale(), ax.plot([2, 3], [2, 3])))


# with the user warnings: data asking to autoscale without a finite value, scalex/scaley, inverting a held view, emit,
# limits as any pair, an image's extent as a view with sticky edges, log bars, one-sided equal limits, reference lines
# (infinite, NaN spans, invisible), and autoscale() on axes without data, tight
def runw(label, f, n=1, **kw):
    fig, axs = plt.subplots(1, n, **kw)
    axs = [axs] if n == 1 else list(axs)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            f(*axs)
            out = " ".join("%s %s" % (t(a.get_xlim()), t(a.get_ylim())) for a in axs)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(x.message)[:50] for x in w if issubclass(x.category, UserWarning)])
    plt.close(fig)
runw("empty plot after auto view", lambda ax: (ax.plot([0, 10], [1, 6]), ax.set_xlim(2, 4, auto=True), ax.plot([], [])))
runw("nan plot after auto view", lambda ax: (ax.plot([0, 10], [1, 6]), ax.set_xlim(2, 4, auto=True), ax.plot([nan], [1])))
runw("axhline then empty plot", lambda ax: (ax.axhline(0.5), ax.plot([], [])))
runw("scalex False", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.plot([0, 10], [0, 1], scalex=False)))
runw("scaley False", lambda ax: (ax.plot([0, 1], [0, 1]), ax.plot([0, 10], [0, 10], scaley=False)))
runw("scalex False fresh", lambda ax: ax.plot([0, 10], [0, 1], scalex=False))
runw("invert reversed auto view", lambda ax: (ax.set_xlim(4, 2, auto=True), ax.invert_xaxis()))
runw("invert auto view", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.invert_xaxis()))
runw("emit False shared", lambda a, b: a.set_xlim(2, 4, emit=False), 2, sharex=True)
runw("emit True shared", lambda a, b: a.set_xlim(2, 4), 2, sharex=True)
runw("array pair", lambda ax: ax.set_xlim(np.array([2, 4])))
runw("array pair nan", lambda ax: ax.set_xlim(np.array([nan, 4])))
runw("range pair", lambda ax: ax.set_xlim(range(2, 4)))
runw("generator pair", lambda ax: ax.set_xlim(v for v in (2, 4)))
runw("y array pair", lambda ax: ax.set_ylim(np.array([1, 3])))
runw("bare auto then empty plot", lambda ax: (ax.set_xlim(auto=True), ax.plot([], [])))
runw("auto image then plot", lambda ax: (ax.set_xlim(20, 30, auto=True), ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2)), ax.plot([0, 10], [0, 1])))
runw("image then plot", lambda ax: (ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2)), ax.plot([0, 10], [0, 1])))
runw("image then plot inside", lambda ax: (ax.imshow([[0, 1], [1, 0]]), ax.plot([0, 1], [0, 1])))
runw("plot then image", lambda ax: (ax.plot([0, 10], [0, 10]), ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2))))
runw("image then autoscale", lambda ax: (ax.imshow([[0, 1], [1, 0]], extent=(1, 3, 0, 2)), ax.autoscale()))
runw("log bar inf", lambda ax: (ax.set_xscale("log"), ax.bar([2, 100], [1, inf])))
runw("one-sided equal", lambda ax: ax.set_xlim(right=0))
runw("one-sided equal left", lambda ax: ax.set_xlim(left=1))
runw("axhline inf after inside", lambda ax: (ax.axhline(0.5), ax.axhline(inf)))
runw("axvline inf", lambda ax: ax.axvline(inf))
runw("axvline nan", lambda ax: ax.axvline(nan))
runw("axhline nan span", lambda ax: ax.axhline(2, xmin=nan, xmax=nan))
runw("axhline invisible", lambda ax: ax.axhline(2, visible=False))
runw("plot invisible", lambda ax: ax.plot([0, 10], [0, 10], visible=False))
runw("autoscale twice tight", lambda ax: (ax.autoscale(), ax.autoscale(tight=True)))
runw("log autoscale tight", lambda ax: (ax.set_xscale("log"), ax.autoscale(tight=True)))
runw("log autoscale", lambda ax: (ax.set_xscale("log"), ax.autoscale()))
# held views kept by data without a finite value (an infinite reference line, a NaN span, an inverted view), one
# finite end of a span, reads ending a view only autoscaling made, emit=False with a reference line inside, a 0-d limit
runw("inf line keeps set view", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.axvline(inf), t(ax.get_xlim()))[2])
runw("nan span keeps set view", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.axvline(7, ymin=nan, ymax=nan), t(ax.get_xlim()))[2])
runw("half nan span", lambda ax: (ax.axhline(2, xmin=nan), t(ax.get_ylim()))[1])
runw("inverted then autoscale", lambda ax: (ax.invert_xaxis(), ax.autoscale(), t(ax.get_xlim()))[2])
runw("inverted then empty plot", lambda ax: (ax.invert_xaxis(), ax.plot([], []), t(ax.get_xlim()))[2])
runw("autoscale, read, tight", lambda ax: (ax.autoscale(), t(ax.get_xlim()), ax.autoscale(tight=True), t(ax.get_xlim()), t(ax.get_ylim()))[3:])
runw("autoscale, tight, no read", lambda ax: (ax.autoscale(), ax.autoscale(tight=True), t(ax.get_xlim()))[2])
runw("emit False then line inside", lambda a, b: (a.set_xlim(2, 4, auto=True, emit=False), a.axvline(3), t(a.get_xlim()), t(b.get_xlim()))[2:], 2, sharex=True)
runw("0-d array", lambda ax: (ax.set_xlim(np.array(2)), t(ax.get_xlim()))[1])
runw("inside then inf", lambda ax: (ax.axhline(0.5), ax.axhline(inf), t(ax.get_ylim()))[2])
runw("inf alone", lambda ax: (ax.axvline(inf), t(ax.get_xlim()))[1])
# scalex=False beside a view one shared Axes holds of its own (set with emit=False); tight after an inverted empty view;
# an object of the old sequence protocol as the pair; the types of log endpoints widened
runw("scalex False beside an emit False view", lambda a, b: (a.set_xlim(2, 4, auto=True, emit=False), b.plot([0, 10], [0, 1], scalex=False), t(a.get_xlim()), t(b.get_xlim()))[2:], 2, sharex=True)
def inv_tight():
    # (the x view only: the y view's tight margins after a read of the other axis are a known gap)
    fig, ax = plt.subplots(); ax.autoscale(); ax.invert_xaxis(); ax.autoscale(tight=True); print("autoscale, invert, tight", t(ax.get_xlim())); plt.close(fig)
inv_tight()
class LegacyPair:
    def __getitem__(self, i):
        return (2, 4)[i]
runw("old sequence protocol pair", lambda ax: (ax.set_xlim(LegacyPair()), t(ax.get_xlim()))[1])
def log_types():
    fig, ax = plt.subplots(); ax.set_xscale("log")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        a = ax.set_xlim(10, 10, auto=True); b = ax.set_xlim(10, 10)
    print("log equal limits widened, types", [type(v).__name__ for v in a + b], t(a), t(b)); plt.close(fig)
log_types()
# an old-protocol sequence of more than two items, one endless, refused after the third item as Python unpacks
class EndlessPair:
    def __getitem__(self, i):
        return i + 1
class FailingThird:
    def __getitem__(self, i):
        if i >= 5:
            raise IndexError
        return 1 / (i - 3)
runw("endless old sequence protocol", lambda ax: (ax.set_xlim(EndlessPair()), t(ax.get_xlim()))[1])
runw("old sequence protocol, a fourth item failing", lambda ax: (ax.set_xlim(FailingThird()), t(ax.get_xlim()))[1])
runw("three-item tuple", lambda ax: (ax.set_xlim((1, 2, 3)), t(ax.get_xlim()))[1])
# a huge range and a three-value array: refused without a count, as Python unpacks them
runw("huge range", lambda ax: (ax.set_xlim(range(10 ** 1000)), t(ax.get_xlim()))[1])
runw("three-value array", lambda ax: (ax.set_xlim(np.array([2, 4, 6])), t(ax.get_xlim()))[1])
# the count in the refusal for an exact dict (as for a list or tuple), not for a named tuple
from collections import namedtuple
runw("three-key dict", lambda ax: (ax.set_xlim({2: None, 4: None, 6: None}), t(ax.get_xlim()))[1])
runw("three-field named tuple", lambda ax: (ax.set_xlim(namedtuple("Bounds", "low high extra")(2, 4, 6)), t(ax.get_xlim()))[1])
# a scale set after set_xlim(auto=True) keeps that view (linear and log)
runw("auto True view, linear scale set", lambda ax: (ax.set_xlim(2, 4, auto=True), ax.set_xscale("linear"), t(ax.get_xlim()))[2])
runw("auto True view, log scale set", lambda ax: (ax.set_ylim(2, 4, auto=True), ax.set_yscale("log"), t(ax.get_ylim()))[2])
# a log scale set after a reference line or scalex=False data (the view autoscaled again from them); shared explicit
# limits kept by the same scale set again; set_xlim(auto=True) over data, then a log scale (autoscaled again)
runw("axvline, then a log scale", lambda ax: (ax.axvline(0.5), ax.set_xscale("log"), t(ax.get_xlim()))[2])
runw("scalex False data, then a log scale", lambda ax: (ax.plot([1, 10], [1, 10], scalex=False), ax.set_xscale("log"), t(ax.get_xlim()))[2])
runw("auto True over data, then a log scale", lambda ax: (ax.plot([1, 10], [1, 10]), ax.set_xlim(2, 4, auto=True), ax.set_xscale("log"), t(ax.get_xlim()))[3])
def shared_relinear(a, b):
    a.use_sticky_edges = False
    a.bar([1], [5])
    a.get_ylim()
    a.set_ylim(2, 4, auto=True)
    b.set_yscale("linear")
    return t(a.get_ylim()), t(b.get_ylim())
runw("shared auto True limits, the same scale set again", shared_relinear, 2, sharey=True)
# log data, auto=True limits, ticks set, then a linear scale: the view ticks widened kept
runw("log, auto True, ticks, linear scale", lambda ax: (ax.set_xscale("log"), ax.plot([1, 10], [1, 10]), ax.set_xlim(2, 4, auto=True), ax.set_xticks([1, 5]), ax.set_xscale("linear"), t(ax.get_xlim()))[5])
# ticks hidden on one shared Axes, then the other set linear; ticks, log, a reference line, then linear
def shared_hidden_ticks(a, b):
    a.set_xscale("log"); a.plot([1, 10], [1, 10]); a.set_xlim(2, 4, auto=True); a.set_xticks([]); b.set_xscale("linear")
    return t(a.get_xlim()), t(b.get_xlim())
runw("shared, ticks hidden, sibling linear", shared_hidden_ticks, 2, sharex=True)
runw("ticks, log, axvline, linear", lambda ax: (ax.set_xticks([1]), ax.set_xscale("log"), ax.axvline(2), ax.set_xscale("linear"), t(ax.get_xlim()))[4])
# an inverted auto=True view kept by a log switch with no data; an empty axis autoscaled, then log (the scale's default)
runw("inverted auto view, log, one limit", lambda ax: (ax.set_xlim(1, 0, auto=True), ax.set_xscale("log"), ax.set_xlim(right=0.5), t(ax.get_xlim()))[3])
runw("empty autoscaled, then log", lambda ax: (ax.autoscale(axis="x"), ax.set_xscale("log"), t(ax.get_xlim()))[2])
runw("empty autoscaled tight, then log", lambda ax: (ax.autoscale(axis="x", tight=True), ax.set_xscale("log"), t(ax.get_xlim()))[2])
# an empty shared axis autoscaled, then switched to log (the scale's default, the SVG saves); a NaN-only bar is no data
def shared_empty_log(a, b):
    import io
    a.autoscale(axis="x"); a.set_xscale("log"); s = io.StringIO(); a.figure.savefig(s, format="svg")
    return t(a.get_xlim()), t(b.get_xlim())
runw("shared empty autoscaled, then log", shared_empty_log, 2, sharex=True)
runw("NaN-only bar, auto True view, log", lambda ax: (ax.bar([3], [float("nan")]), ax.set_xlim(2, 4, auto=True), ax.set_xscale("log"), t(ax.get_xlim()))[3])
# a sibling's data autoscaling a shared axis gives its new limits to an Axes whose limits set_xlim(emit=False) set apart,
# at the next read of the autoscaling Axes' limits, that Axes' own autoscale flag kept (#4134)
def emit_false_then_sibling(lo=1, hi=2):
    def f(a, b):
        a.plot([0, 2], [0, 12]); b.plot([1, 5], [1, 5]); a.set_xlim(lo, hi, emit=False); b.plot([1, 10], [1, 5])
        return t(b.get_xlim()), t(a.get_xlim()), a.get_autoscalex_on(), b.get_autoscalex_on()
    return f
runw("emit False, sibling autoscales, read b", lambda a, b: print(*emit_false_then_sibling()(a, b)), 2, sharex=True)
runw("emit False inverted, sibling autoscales", lambda a, b: print(*emit_false_then_sibling(2, 1)(a, b), a.xaxis_inverted()), 2, sharex=True)
def emit_false_three(a, b, c):
    a.plot([0, 2], [0, 12]); b.plot([1, 5], [1, 5]); a.set_xlim(1, 2, emit=False); c.plot([1, 10], [1, 5])
    print(t(c.get_xlim()), t(b.get_xlim()), t(a.get_xlim()))
runw("emit False, third Axes autoscales", emit_false_three, 3, sharex=True)
def emit_false_then_own_plot(a, b):
    a.plot([0, 2], [0, 12]); b.plot([1, 5], [1, 5]); a.set_ylim(1, 2, emit=False); b.plot([1, 5], [1, 10])
    print(t(b.get_ylim()), t(a.get_ylim())); a.plot([0, 1], [0, 30]); print(t(b.get_ylim()), t(a.get_ylim()))
runw("emit False ylim, sibling then own plot", emit_false_then_own_plot, 2, sharey=True)
# (the review of #4134's fix: only a read of the view that autoscales uses the request up and sets the limits apart;
# a read that doesn't autoscale (the detached Axes', a tick read through the first Axes', the first Axes' in a draw,
# one whose autoscaling was turned off) uses it up and leaves them; add_patch and an axvline inside the view ask
# nothing; an empty or all-NaN line asks; a direction set apart is the autoscaled one's again.  Only the values
# Sagebrush has as matplotlib's printed: the plotting Axes' own view after a request used up elsewhere isn't)
def apart(label, f, first_b=False):
    from matplotlib.patches import Rectangle
    fig, axs = plt.subplots(2, sharex=True)
    a, b = axs[::-1] if first_b else axs
    a.plot([0, 2], [0, 2]); b.plot([1, 5], [1, 5]); a.set_xlim(1, 2, emit=False)
    try:
        print(label, *f(a, b, Rectangle))
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close(fig)
apart("apart, axvline inside", lambda a, b, R: (b.get_xlim(), a.axvline(1.5), t(b.get_xlim()), t(a.get_xlim()))[2:])
apart("apart, add_patch", lambda a, b, R: (b.get_xlim(), b.add_patch(R((3, 0), 1, 1)), t(b.get_xlim()), t(a.get_xlim()))[2:])
apart("apart, other axis read", lambda a, b, R: (b.plot([1, 10], [1, 5]), a.get_ylim(), t(a.get_xlim()))[2:])
apart("apart, tick read", lambda a, b, R: (b.plot([1, 10], [1, 5]), b.get_xticks(), t(a.get_xlim()))[2:])
apart("apart, sibling's other axis read", lambda a, b, R: (b.plot([1, 10], [1, 5]), b.get_ylim(), t(a.get_xlim()), t(b.get_xlim()))[2:])
apart("apart, draw", lambda a, b, R: (b.plot([1, 10], [1, 5]), a.figure.canvas.draw(), t(a.get_xlim()))[2:])
def apart_svg(a, b, R):
    import io
    b.plot([1, 10], [1, 5]); a.figure.savefig(io.StringIO(), format="svg")
    return (t(a.get_xlim()),)
apart("apart, savefig", apart_svg)
apart("apart, draw, autoscaling Axes first", lambda a, b, R: (b.plot([1, 10], [1, 5]), a.figure.canvas.draw(), t(a.get_xlim()), t(b.get_xlim()))[2:], True)
apart("apart, autoscale off", lambda a, b, R: (b.plot([1, 10], [1, 5]), b.autoscale(False, axis="x"), t(a.get_xlim()))[2:])
def apart_twice(a, b, R):
    b.plot([1, 10], [1, 5]); b.get_xlim(); b.plot([1, 20], [1, 5])
    return t(a.get_xlim()), a.get_autoscalex_on()
apart("apart, given limits then read first", apart_twice)
apart("apart, empty line", lambda a, b, R: (b.get_xlim(), b.plot([], []), t(b.get_xlim()), t(a.get_xlim()))[2:])
apart("apart, NaN line", lambda a, b, R: (b.get_xlim(), b.plot([nan], [nan]), t(b.get_xlim()), t(a.get_xlim()))[2:])
def apart_reversed(a, b, R):
    b.get_xlim(); a.set_xlim(2, 1, emit=False, auto=True); b.plot([1, 10], [1, 5])
    return t(b.get_xlim()), t(a.get_xlim()), a.xaxis_inverted()
apart("apart, reversed autoscaling view", apart_reversed)
# (the review's round 2: a view the autoscaling Axes holds with no finite data in the group stays, the one set apart
# too; the reads a tick label, minor tick or inversion makes use the request up as a limits read does)
def held_no_data(label, y):
    fig, (a, b) = plt.subplots(2, sharex=True)
    b.set_xlim(3, 4, auto=True, emit=False); a.set_xlim(1, 2, emit=False)
    b.plot([y], [y]) if y is not None else b.plot([], [])
    print(label, t(b.get_xlim()), t(a.get_xlim()))
    plt.close(fig)
held_no_data("apart, held view, empty line", None)
held_no_data("apart, held view, NaN line", nan)
for _read in ("b.get_xticks(minor=True)", "b.get_xticklabels()", "b.get_xticklabels(minor=True)", "a.get_yticklabels()",
              "b.get_yticklabels()", "a.invert_yaxis()", "b.invert_yaxis()"):
    def _f(a, b, R, _read=_read):
        b.get_xlim(); b.plot([1, 10], [1, 5]); eval(_read); b.get_ylim()
        return (t(a.get_xlim()),)
    apart("apart, %s then sibling's y read" % _read, _f)
# (errorbar reads the axis's direction only for limits given (lolims, xlolims), as matplotlib's: without them the
# view set apart with emit=False stays, with them the read autoscales it)
for _kw in ("yerr=0.2", "xerr=0.2", "yerr=0.2, lolims=True", "xerr=0.2, xlolims=True"):
    for _read in ("draw", "a first", "b first"):
        fig, (a, b) = plt.subplots(2, sharex=True)
        a.plot([0, 10], [0, 1]); b.plot([0, 10], [1, 3]); a.set_xlim(1, 2, emit=False)
        eval("b.errorbar([1, 2], [1, 3], %s)" % _kw)
        if _read == "draw":
            fig.canvas.draw()
        _first = t((a if _read != "b first" else b).get_xlim())
        print("apart, errorbar %s, %s" % (_kw, _read), _first, t((b if _read != "b first" else a).get_xlim()))
        plt.close(fig)
