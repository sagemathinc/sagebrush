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
# rcParams["axes.autolimit_mode"] "round_numbers": the autoscaled view out to the locator's ticks around it (a larger
# step where nbins intervals don't reach the data), kept by axis("scaled"); decades on a log axis; limits set kept;
# the ticks listed (issue #4136)
import matplotlib
matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
r("round plot", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), None)[-1])
r("round scaled", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.axis("scaled"))[-1])
r("round larger step", lambda ax: (ax.plot([-3.7, 12.2], [-0.013, 0.047]), tuple(ax.get_xticks()))[-1])
r("round offset", lambda ax: (ax.plot([1000.21, 1000.83], [123456.1, 123459.7]), None)[-1])
r("round bar", lambda ax: (ax.bar([1, 2, 3], [2.3, 4.1, 3.7]), None)[-1])
r("round xlim set", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.set_xlim(left=0.25))[-1])
r("round point", lambda ax: (ax.plot([2.5], [3.5], "o"), None)[-1])
r("round empty", lambda ax: None)
r("round log", lambda ax: (ax.plot([0.21, 0.83], [1.3, 86]), ax.set_yscale("log"), None)[-1])
def round_shared(ax):
    b = ax.figure.add_subplot(1, 2, 2, sharey=ax)
    ax.plot([0, 1], [1.3, 2.2]); b.plot([0, 1], [0.7, 8.6])
    return t(b.get_ylim())
r("round shared", round_shared)
# (review round 1: fixed ticks keep the view; a shared axis rounds with the locator of the Axes the other joined,
# whichever is read first; a view once resolved keeps its rounding through a change of the rcParam or of the figure's
# size; tight views unrounded, until axis("auto") or autoscale(tight=False); limits set kept past the doubles; data
# past the doubles refused as matplotlib refuses it; a log decade below the doubles; autoscale() of empty axes rounded)
r("round fixed ticks", lambda ax: (ax.set_xticks([0, 1]), ax.plot([0.21, 0.83], [1.3, 8.6]), None)[-1])
def round_sharex(ax, first):
    fig = ax.figure; fig.clf()
    a = fig.add_axes([.05, .1, .18, .35]); b = fig.add_axes([.05, .55, .85, .35]); b.sharex(a)
    a.plot([-3.7, 12.2], [1, 2]); b.plot([-2, 11], [1, 2])
    return str((t(b.get_xlim()), t(a.get_xlim())) if first == "b" else (t(a.get_xlim()), t(b.get_xlim())))
r("round sharex a first", lambda ax: round_sharex(ax, "a"))
r("round sharex b first", lambda ax: round_sharex(ax, "b"))
def round_resize(ax):
    ax.plot([-3.7, 12.2], [1, 2]); x = t(ax.get_xlim()); ax.figure.set_size_inches(1, 2)
    return str((x, t(ax.get_xlim()), t(ax.get_xticks())))
r("round resized", round_resize)
def round_mode_later(ax):
    matplotlib.rcParams["axes.autolimit_mode"] = "data"
    ax.plot([0.21, 0.83], [1.3, 8.6]); x = t(ax.get_xlim())
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    out = x, t(ax.get_xlim())
    ax.plot([0.3, 0.5], [2, 3])
    return str(out + (t(ax.get_xlim()),))
r("round mode after read", round_mode_later)
r("round axis tight", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.axis("tight"))[-1])
r("round axis image", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.axis("image"))[-1])
r("round autoscale tight", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.autoscale(tight=True), None)[-1])
r("round tight then auto", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.axis("tight"), ax.axis("auto"))[-1])
r("round tight then not", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), ax.autoscale(tight=True), ax.autoscale(tight=False), None)[-1])
r("round huge data, xlim set", lambda ax: (ax.set_xlim(0, 1), ax.plot([1e308, 1.1e308], [1, 2]), None)[-1])
r("round huge data, log xlim set", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1, 10), ax.plot([1e308, 1.1e308], [1, 2]), None)[-1])
r("round huge span", lambda ax: (ax.plot([0, 1.5e308], [1, 2]), None)[-1])
r("round huge data", lambda ax: (ax.plot([1e308, 1.1e308], [1, 2]), None)[-1])
def round_warns(label, f):
    fig, ax = plt.subplots()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            f(ax)
            out = "%r %s" % (tuple(float(v) for v in ax.get_xlim()), t(ax.get_ylim()))
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, sorted(set(str(x.message)[:50] for x in w)))
    plt.close(fig)
round_warns("round huge data, log", lambda ax: (ax.set_xscale("log"), ax.plot([1e308, 1.1e308], [1, 2])))
round_warns("round subnormal, log", lambda ax: (ax.set_xscale("log"), ax.plot([5e-324, 5e-323], [1, 2])))
r("round autoscale empty", lambda ax: (ax.autoscale(), None)[-1])
r("round autoscale empty x", lambda ax: (ax.autoscale(axis="x"), None)[-1])
r("round autoscale empty tight", lambda ax: (ax.autoscale(tight=True), None)[-1])
# (review round 2: a shared axis autoscaled tight by one Axes, one view for both; the other axis's view, and a view
# whose ticks are then fixed, kept as resolved; a tight view of data spanning the doubles; a log axis whose rounded
# decade underflows keeps the lower limit resolved before; empty axes rounded as first read, with the rcParam then)
def round_shared_tight(ax):
    fig = ax.figure; fig.clf()
    a = fig.add_subplot(2, 1, 1); b = fig.add_subplot(2, 1, 2); b.sharex(a)
    a.plot([0.21, 0.83], [1.3, 8.6]); b.plot([0.3, 0.6], [2, 3])
    x = t(a.get_xlim()); b.autoscale(axis="x", tight=True)
    return str((x, t(a.get_xlim()) == t(b.get_xlim())))
r("round shared tight", round_shared_tight)
def round_tight_other(ax):
    ax.plot([0.21, 0.83], [1.3, 8.6]); y = t(ax.get_ylim()); ax.autoscale(axis="x", tight=True)
    return str((y, t(ax.get_ylim())))
r("round tight other axis kept", round_tight_other)
def round_ticks_after(ax):
    ax.plot([0.21, 0.83], [1.3, 8.6]); x = t(ax.get_xlim()); ax.set_xticks([0.3, 0.6])
    return str((x, t(ax.get_xlim())))
r("round ticks after read", round_ticks_after)
r("round huge span tight", lambda ax: (ax.plot([0, 1.5e308], [1, 2]), ax.autoscale(tight=True), None)[-1])
def round_huge_then_tight(ax):
    ax.plot([0, 1.5e308], [1, 2])
    try:
        ax.get_xlim()
    except ValueError as e:
        print("round huge span read:", e)
    ax.autoscale(tight=True)
r("round huge span read then tight", round_huge_then_tight)
round_warns("round subnormal after read, log", lambda ax: (ax.set_xscale("log"), ax.plot([1e-8, 1e-6], [1, 2]),
            ax.get_xlim(), ax.plot([5e-324, 5e-323], [1, 2])))
def round_empty_mode(ax):
    ax.autoscale(); matplotlib.rcParams["axes.autolimit_mode"] = "data"
    out = str((t(ax.get_xlim()), t(ax.get_ylim())))
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    return out
r("round autoscale empty, mode changed", round_empty_mode)
# (review round 3: autoscale of one axis with tight=True reads both views first, as Sagebrush resolves them; the
# other axis, not read before, still rounds as matplotlib's lazy view does, with the tight flag set, so not rounded)
r("round tight x, y not read", lambda ax: (ax.plot([0, 1], [1, 2]), ax.autoscale(axis="x", tight=True), None)[-1])
r("round tight y, x not read", lambda ax: (ax.plot([0, 1], [1, 2]), ax.autoscale(axis="y", tight=True), None)[-1])
r("round tight x, y read before", lambda ax: (ax.plot([0, 1], [1, 2]), ax.get_ylim(),
                                              ax.autoscale(axis="x", tight=True), None)[-1])
r("round tight y, x read before", lambda ax: (ax.plot([0, 1], [1, 2]), ax.get_xlim(),
                                              ax.autoscale(axis="y", tight=True), None)[-1])
# (review round 4: a shared view resolves with the tight flag of the Axes that reads or draws it first, and setting
# it on the others resolves their other axis too, as matplotlib's lazy autoscale_view and Axis._set_lim)
def round_shared_order(first, caller, axis, pre=None):
    def f(ax):
        fig = ax.figure; fig.clf()
        a = fig.add_subplot(2, 1, 1); b = fig.add_subplot(2, 1, 2); b.sharex(a)
        a.plot([0, 1], [1, 2]); b.plot([0, 1], [4, 3]); axes = {"a": a, "b": b}
        if pre:
            axes[pre].get_xlim()
        axes[caller].autoscale(axis=axis, tight=True)
        if first == "svg":
            import io
            fig.savefig(io.BytesIO(), format="svg"); first_ = "a"
        else:
            first_ = first
        got = {k: (t(axes[k].get_xlim()), t(axes[k].get_ylim())) for k in (first_, "b" if first_ == "a" else "a")}
        return str((got["a"], got["b"]))
    return f
for first in ("a", "b", "svg"):
    r("round sharex, b tight y, %s first" % first, round_shared_order(first, "b", "y"))
r("round sharex, b read, a tight x", round_shared_order("a", "a", "x", pre="b"))
r("round sharex, a read, b tight x", round_shared_order("b", "b", "x", pre="a"))
# (review round 5: autoscale resolves no view of the Axes sharing one, so a loop over subplots, or the rcParam changed
# before the first read, rounds as matplotlib's lazy views do)
def round_shared_loop(share, axis, mode=None):
    def f(ax):
        fig = ax.figure; fig.clf()
        a = fig.add_subplot(2, 1, 1); b = fig.add_subplot(2, 1, 2); (b.sharex if share == "x" else b.sharey)(a)
        a.plot([0, 1], [1, 2]); b.plot([0, 1], [4, 3])
        if mode is None:
            for g in (a, b):
                g.autoscale(axis=axis, tight=True)
        else:
            b.autoscale(axis=axis, tight=True); matplotlib.rcParams["axes.autolimit_mode"] = mode
        out = str(((t(a.get_xlim()), t(a.get_ylim())), (t(b.get_xlim()), t(b.get_ylim()))))
        matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        return out
    return f
r("round sharex loop, tight x", round_shared_loop("x", "x"))
r("round sharey loop, tight y", round_shared_loop("y", "y"))
r("round sharex, b tight y, mode data before read", round_shared_loop("x", "y", "data"))
matplotlib.rcParams["axes.autolimit_mode"] = "data"
r("data again", lambda ax: (ax.plot([0.21, 0.83], [1.3, 8.6]), None)[-1])
