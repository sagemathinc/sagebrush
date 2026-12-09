# matplotlib's ticks as matplotlib's (the Codex audit B65, items 4, 5, 9 and 10, and B90, items 2-4 and 20): minor
# ticks kept apart from the major ones (get_xticks(minor=True), their labels, those at a major tick left out); labels
# set with ticks following their values when the ticks change; matplotlib's errors for a label count that differs and
# keywords without labels; labels set on the automatic ticks by position, with its warning; empty labels; fixed ticks
# on a log axis labelled by its LogFormatterSciNotation; tick_params' axis checked; and the cases of this change's
# review (log axes' positional labels and minor ticks, shared minor ticks, bar labels, which=, minor rotation).  test/mpl-oracle.json records what
# CPython with matplotlib prints (test/mpl_oracle_gen.py), which test/mpl-ticks.test.ts compares Sagebrush's with.
import warnings
import numpy as np
import matplotlib.pyplot as plt
def L(labels): return [t.get_text() for t in labels]
def T(v): return [round(float(x), 6) for x in v]
def r(label, f):
    fig, ax = plt.subplots()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f(ax)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(x.message)[:60] for x in w])
    plt.close(fig)
# minor ticks
r("minor kept apart", lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], minor=True), T(ax.get_xticks()), T(ax.get_xticks(minor=True)))[2:])
r("minor default", lambda ax: T(ax.get_xticks(minor=True)))
r("minor labels", lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], ["a", "b"], minor=True), L(ax.get_xticklabels(minor=True)), L(ax.get_xticklabels()))[2:])
r("minor no labels", lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], minor=True), L(ax.get_xticklabels(minor=True)))[2])
r("minor overlap major", lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([0.2, 0.3], minor=True), T(ax.get_xticks(minor=True)))[2])
r("minor y", lambda ax: (ax.set_yticks([.1, .9], minor=True), T(ax.get_yticks()), T(ax.get_yticks(minor=True)))[1:])
r("minor widens view", lambda ax: (ax.set_xticks([-1, 2], minor=True), T(ax.get_xlim()))[1])
# labels follow values
r("labels follow values", lambda ax: (ax.set_xticks([0, 1], labels=["zero", "one"]), ax.set_xticks([0, .5, 1]), L(ax.get_xticklabels()))[2])
r("labels follow values B90", lambda ax: (ax.set_xticks([0, 1], labels=["A", "B"]), ax.set_xticks([.5, 1]), L(ax.get_xticklabels()))[2])
r("set_ticklabels after set_ticks", lambda ax: (ax.set_xticks([0, 1]), ax.set_xticklabels(["p", "q"]), ax.set_xticks([1, 2]), L(ax.get_xticklabels()))[3])
r("count mismatch", lambda ax: ax.set_xticks([0, 1], labels=["only one"]))
r("count mismatch set_xticklabels", lambda ax: (ax.set_xticks([0, 1]), ax.set_xticklabels(["a", "b", "c"])))
r("empty labels", lambda ax: (ax.set_xticks([0, 1], labels=[]), L(ax.get_xticklabels()))[1])
r("kw without labels", lambda ax: ax.set_xticks([0, 1], rotation=45))
r("auto then set_xticklabels", lambda ax: (ax.set_xticklabels(["first", "second"]), L(ax.get_xticklabels()), T(ax.get_xticks()))[1:])
r("auto set_xticklabels then plot", lambda ax: (ax.set_xticklabels(["first", "second"]), ax.plot([0, 10], [0, 1]), L(ax.get_xticklabels()), T(ax.get_xticks()))[2:])
r("auto set_xticklabels then set_xticks", lambda ax: (ax.set_xticklabels(["first", "second"]), ax.set_xticks([5, 6, 7]), L(ax.get_xticklabels()))[2])
r("set_xticklabels empty", lambda ax: (ax.set_xticklabels([]), L(ax.get_xticklabels()))[1])
# log fixed ticks
for ticks, lim in (([1, 2, 10, 100], (1, 100)), ([1, 2, 5, 10], (1, 10)), ([2, 3, 4], (1.5, 5)), ([1, 3, 10, 30, 100], (1, 100)), ([0.5, 1, 20], (0.4, 25)), ([1.5, 2.5], (1, 3))):
    r("log fixed %s %s" % (ticks, lim), lambda ax: (ax.set_xscale("log"), ax.set_xticks(ticks), ax.set_xlim(*lim), L(ax.get_xticklabels()))[3])
r("log fixed with labels", lambda ax: (ax.set_xscale("log"), ax.set_xticks([1, 2, 10], ["a", "b", "c"]), ax.set_xlim(1, 10), L(ax.get_xticklabels()))[3])
# tick_params
r("tick_params z", lambda ax: ax.tick_params(axis="z"))
r("tick_params x ok", lambda ax: ax.tick_params(axis="x", labelsize=8))


# log axes' labels by position and minor ticks, a minor tick at a major one outside the view, shared minor ticks, a
# bar's labels, the view after a label-count error, which=, minor label rotation
def R(labels): return [t.get_rotation() for t in labels]
def r2(label, f, n=1, **kw):
    fig, axs = plt.subplots(1, n, **kw)
    axs = [axs] if n == 1 else list(axs)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f(*axs)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(x.message)[:40] for x in w if issubclass(x.category, UserWarning)])
    plt.close(fig)
r2("log auto labels by position", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1, 100), ax.set_xticklabels(["below", "custom1", "custom10", "custom100", "above"]), L(ax.get_xticklabels()))[3])
r2("log auto empty labels", lambda ax: (ax.set_yscale("log"), ax.set_ylim(1, 100), ax.set_yticklabels([]), L(ax.get_yticklabels()))[3])
r2("log minor fixed", lambda ax: (ax.set_yscale("log"), ax.set_ylim(1.5, 5), ax.set_yticks([2, 3, 4, 5], minor=True), T(ax.get_yticks(minor=True)), L(ax.get_yticklabels(minor=True)))[3:])
r2("log minor with fixed majors", lambda ax: (ax.set_yscale("log"), ax.set_yticks([1, 10]), ax.set_ylim(1.5, 5), ax.set_yticks([2, 3, 4, 5], minor=True), T(ax.get_yticks(minor=True)), L(ax.get_yticklabels(minor=True)))[4:])
r2("minor at a major outside the view", lambda ax: (ax.set_xticks([1.000004]), ax.set_xticks([0.999996], ["minorinside"], minor=True), ax.set_xlim(0, 1), T(ax.get_xticks(minor=True)))[3])
r2("shared minor", lambda a, b: (a.set_xlim(0, 1), a.set_xticks([-0.53, 0.28, 1.53], ["low", "mid", "high"], minor=True), T(b.get_xlim()), T(b.get_xticks(minor=True)), L(b.get_xticklabels(minor=True)))[2:], 2, sharex=True)
r2("bar labels replace formatter", lambda ax: (ax.set_xticks([0, 1], ["old0", "old1"]), ax.bar([1, 2], [1, 1], tick_label=["bar1", "bar2"]), ax.set_xticks([1, 2, 3]), L(ax.get_xticklabels()))[3])
r2("count error installs ticks", lambda ax: (ax.set_xlim(0, 1), (lambda: ax.set_xticks([-1.1, 2.1], ["one"]))(), ))
def ce(ax, minor):
    ax.set_xlim(0, 1)
    try: ax.set_xticks([-1.1, 2.1], ["one"], minor=minor)
    except ValueError as e: pass
    return T(ax.get_xlim()), T(ax.get_xticks(minor=minor))
r2("count error view", lambda ax: ce(ax, False))
r2("count error view minor", lambda ax: ce(ax, True))
def wh(ax):
    ax.set_xticks([0, 1], ["major0", "major1"]); ax.set_xticks([0.25, 0.75], ["minor1", "minor2"], minor=True)
    return L(ax.get_xticklabels(which="both")), L(ax.get_xticklabels(minor=True, which="major")), L(ax.get_xticklabels(which="minor"))
r2("which", wh)
def rot(ax):
    ax.set_xticks([0, 1], ["a", "b"], rotation=15); ax.set_xticks([0.25, 0.75], ["c", "d"], minor=True, rotation=45)
    return R(ax.get_xticklabels()), R(ax.get_xticklabels(minor=True))
r2("minor rotation", rot)
r2("which bad", lambda ax: ax.get_xticklabels(which="mid"))

# a refused label count keeping the formatter's labels, sharex() afterwards, minor rotation on one Axes, minor ticks
# at a log decade just outside the view, labels by position after the overlap, a bar's one label, nonpositive minor
# ticks on a log axis, a scale change dropping the minor ticks set
def r3(label, f, n=1, **kw):
    fig, axs = plt.subplots(1, n, **kw)
    axs = [axs] if n == 1 else list(axs)
    try:
        out = f(*axs)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
def bad(ax):
    ax.set_xticks([0, 1], ["zero", "one"])
    try: ax.set_xticks([1, 2, 3], ["bad"])
    except ValueError: pass
    return T(ax.get_xticks()), L(ax.get_xticklabels())
r3("count error keeps formatter", bad)
r3("sharex afterwards", lambda a, b: (a.set_xticks([0.25, 0.75], ["m1", "m2"], minor=True), b.sharex(a), T(b.get_xticks(minor=True)), L(b.get_xticklabels(minor=True)))[2:], 2)
r3("y minor rotation getter", lambda ax: (ax.set_yticks([0, 1]), ax.set_yticks([0.25, 0.75], ["a", "b"], minor=True, rotation=45), R(ax.get_yticklabels(minor=True)))[2])
r3("shared minor rotation", lambda a, b: (a.set_xticks([0.25, 0.75], ["a", "b"], minor=True, rotation=45), R(a.get_xticklabels(minor=True)), R(b.get_xticklabels(minor=True)))[1:], 2, sharex=True)
r3("log near-decade minor", lambda ax: (ax.set_xscale("log"), ax.set_xlim(1.000004, 100), ax.set_xticks([1.000012], ["neardecade"], minor=True), ax.set_xlim(1.000004, 100), T(ax.get_xticks(minor=True)))[4])
r3("positional minor after overlap", lambda ax: (ax.set_xticks([0, 1]), ax.set_xticklabels(["firstminor", "secondminor"], minor=True), ax.set_xticks([0, 0.5, 1], minor=True), T(ax.get_xticks(minor=True)), L(ax.get_xticklabels(minor=True)))[3:])
r3("bar label broadcast", lambda ax: (ax.bar([1, 2], [3, 4], tick_label=["same"]), L(ax.get_xticklabels()))[1])
r3("log nonpositive minor", lambda ax: (ax.set_xscale("log"), ax.set_xticks([0, 1, 10]), ax.set_xticks([-1, 2, 3], minor=True), ax.set_xlim(1, 100), T(ax.get_xticks(minor=True)), L(ax.get_xticklabels(minor=True)))[4:])
r3("scale change drops the minor ticks set", lambda ax: (ax.set_xticks([0.25, 0.75], ["a", "b"], minor=True), ax.set_xscale("log"), ax.set_xlim(1, 100), [v for v in T(ax.get_xticks(minor=True)) if v in (0.25, 0.75)], [x for x in L(ax.get_xticklabels(minor=True)) if x in ("a", "b")])[3:])
# joining a shared axis takes its minor ticks (none, or fixed ones with blank labels); a scale change on one shared
# Axes drops both's minor ticks; nonpositive log minors with no matching major kept; a refused bar label count
# changing nothing
def join_default(A, B):
    B.set_xticks([.25, .75], minor=True); B.set_xticklabels(["stale1", "stale2"], minor=True); B.sharex(A)
    return T(B.get_xticks(minor=True)), L(B.get_xticklabels(minor=True))
r3("joining a shared axis, its minor ticks", join_default, 2)
def join_fixed(A, B):
    A.set_xticks([.25, .75], minor=True); B.set_xticks([.25, .75], minor=True); B.set_xticklabels(["stale1", "stale2"], minor=True); B.sharex(A)
    return T(B.get_xticks(minor=True)), L(B.get_xticklabels(minor=True))
r3("joining a shared axis with fixed minors", join_fixed, 2)
def shared_scale(A, B):
    A.set_xscale("log"); A.set_xticks([.25, .75], minor=True); A.set_xticklabels(["m1", "m2"], minor=True); B.set_xscale("linear"); A.set_xlim(0, 1)
    return T(A.get_xticks(minor=True)), L(A.get_xticklabels(minor=True)), T(B.get_xticks(minor=True))
r3("a shared scale change, the minor ticks", shared_scale, 2, sharex=True)
r3("log nonpositive minors without a major", lambda ax: (ax.set_xscale("log"), ax.set_xticks([1, 10]), ax.set_xticks([-1, 0, 2], minor=True), ax.set_xticklabels(["neg", "zero", "two"], minor=True), ax.set_xlim(1, 100), T(ax.get_xticks(minor=True)), L(ax.get_xticklabels(minor=True)))[5:])
def bar_refused(ax):
    ax.set_xlim(0, 1); ax.set_xticks([0, 1]); ax.set_xticklabels(["old0", "old1"])
    try:
        ax.bar([3, 4], [1, 1], tick_label=["x", "y", "z"])
    except ValueError as e:
        print("  error:", e)
    return T(ax.get_xlim()), T(ax.get_xticks()), L(ax.get_xticklabels())
r3("a refused bar label count", bar_refused)
# one x broadcast over two heights with labels; refused labels for categories keep the labels there were; an invalid
# which changes nothing; a shared scale change keeps each Axes' minor label rotation
r3("one x, two heights, labels", lambda ax: (ax.bar(3, [1, 2], tick_label=["u", "v"]), T(ax.get_xticks()), L(ax.get_xticklabels()))[1:])
def cats_refused(ax):
    ax.set_xlim(0, 1); ax.set_xticks([0, 1]); ax.set_xticklabels(["OldZero", "OldOne"])
    try:
        ax.bar(["cat1", "cat2"], [1, 1], tick_label=["u", "v", "w"])
    except ValueError:
        pass
    return L(ax.get_xticklabels())
r3("refused labels for categories", cats_refused)
def bad_which(ax):
    ax.set_xticks([0, 1], ["a", "b"])
    try:
        ax.tick_params(axis="x", which="bad", labelrotation=45)
    except ValueError as e:
        print("  error:", e)
    return [t.get_rotation() for t in ax.get_xticklabels()]
r3("an invalid which", bad_which)
def keep_rotation(A, B):
    A.set_yticks([.25, .75], ["a1", "a2"], minor=True, rotation=20); B.set_yticks([.25, .75], ["b1", "b2"], minor=True, rotation=40)
    B.set_yscale("log"); B.set_yscale("linear"); A.set_ylim(0, 1); A.set_yticks([.25, .75], ["c1", "c2"], minor=True)
    return [t.get_rotation() for t in A.get_yticklabels(minor=True)], [t.get_rotation() for t in B.get_yticklabels(minor=True)]
def keep_rotation_column():
    # (one above the other, so both keep their tick labels shown)
    fig, (A, B) = plt.subplots(2, sharey=True); print("a shared scale change keeps the rotations", keep_rotation(A, B)); plt.close(fig)
keep_rotation_column()
# one category for two heights; a singleton bottom broadcast; a category repeated
r3("one category, two heights, labels", lambda ax: (ax.bar("cat", [1, 2], tick_label=["u", "v"]), T(ax.get_xticks()), L(ax.get_xticklabels()), T(ax.get_ylim()))[1:])
r3("a singleton bottom, two heights", lambda ax: (ax.bar(3, [1, 2], bottom=[0], tick_label=["u", "v"]), T(ax.get_xticks()), L(ax.get_xticklabels()), T(ax.get_ylim()))[1:])
r3("a category repeated", lambda ax: (ax.bar(["a", "b", "a"], [1, 2, 3]), T(ax.get_xticks()), L(ax.get_xticklabels()), T(ax.get_ylim()))[1:])
# an empty bar call changes nothing; x, heights and bottoms that can't broadcast refused as numpy refuses them
r3("an empty bar call", lambda ax: (ax.plot([0, 1], [.01, 1]), ax.bar([], []), T(ax.get_ylim()))[2])
r3("heights and bottoms that can't broadcast", lambda ax: (ax.bar(3, [1, 2], bottom=[0, 10, 20], tick_label=["u", "v", "w"]), T(ax.get_xticks()))[1])
r3("x and heights that can't broadcast", lambda ax: (ax.bar([1, 2, 3], [1, 2]), T(ax.get_xticks()))[1])
# empty categorical bar calls still register their category
r3("an empty categorical bar call", lambda ax: (ax.bar("cat", []), T(ax.get_xticks()), L(ax.get_xticklabels()))[1:])
r3("a category with an empty bottom", lambda ax: (ax.bar("cat", 1, bottom=[]), T(ax.get_xticks()), L(ax.get_xticklabels()))[1:])
# minor ticks that widened a shared view: a log scale autoscales it again; the same scale set again keeps it
def shared_log(a, b):
    a.plot([0, 1], [1, 4]); a.set_yticks([.2, 10], minor=True); b.set_yscale("log")
    return T(a.get_ylim()), T(b.get_ylim())
def column(label, f):
    fig, (a, b) = plt.subplots(2, sharey=True)
    try:
        print(label, f(a, b))
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close(fig)
column("minor ticks widened a shared view, a log scale set", shared_log)
def shared_relinear(a, b):
    b.use_sticky_edges = False; a.bar([0], [3], bottom=[1]); a.get_ylim(); a.set_yticks([.2, 10], minor=True); a.set_yscale("linear")
    return T(a.get_ylim()), T(b.get_ylim())
column("minor ticks widened a shared view, the same scale set again", shared_relinear)
# a scale change drops the fixed ticks and labels (matplotlib's default locators and formatters again); minor ticks
# that widened a view kept through the same log scale set again
r3("fixed labels, a scale set again", lambda ax: (ax.plot([0, 1], [0, 1]), ax.set_xticks([0, 1], ["a", "b"]), ax.set_xscale("linear"), L(ax.get_xticklabels())[:3])[3])
r3("minor ticks widened a log view, log set again", lambda ax: (ax.semilogx([1, 2], [1, 2]), ax.set_xticks([0.1, 10], minor=True), ax.set_xscale("log"), T(ax.get_xlim()))[3])
# labels by position on automatic ticks, then a scale set again: matplotlib's default formatter's labels
r3("positional labels, a scale set again", lambda ax: (ax.set_xticklabels(["FirstCustom", "SecondCustom"]), ax.set_xscale("linear"), L(ax.get_xticklabels()))[2])
r3("no labels, a scale set again", lambda ax: (ax.set_xticklabels([]), ax.set_xscale("linear"), L(ax.get_xticklabels()))[2])
# labelrotation by which (the major labels', the minor ones', both), one angle mod 360 (1e20 is 280, nan and inf nan),
# matplotlib's modes ('default', 'auto', (mode, angle)) and its error for another
def by_which(which, axis="y"):
    def f(ax):
        getattr(ax, "set_%sticks" % axis)([.2], ["M"]); getattr(ax, "set_%sticks" % axis)([.5], ["m"], minor=True)
        ax.tick_params(axis=axis, which=which, labelrotation=45)
        return [R(getattr(ax, "get_%sticklabels" % axis)(minor=m)) for m in (False, True)]
    return f
for w in ("major", "minor", "both"):
    r3("labelrotation which=%s" % w, by_which(w))
    r3("x labelrotation which=%s" % w, by_which(w, "x"))
def angle(v):
    def f(ax):
        ax.set_yticks([.5], ["L"], rotation=45); ax.tick_params(axis="y", labelrotation=v)
        return R(ax.get_yticklabels())
    return f
for v in (1e20, 280, -30, 720.5, float("nan"), float("inf"), "default", "auto", ("default", 400), ("auto", -10), "sideways", ("up", 3)):
    r3("labelrotation %r" % (v,), angle(v))
# a second tick_params call after labelrotation: reset=True (matplotlib remakes the ticks of both kinds from their kept
# parameters, which='s cleared: a set_yticks(rotation=) lost, another kind's labelrotation kept) or labelrotation=None
# (upright, as Text.set_rotation takes it), by which, on either axis, after tick_params' rotation or set_yticks'
def again(first, which, second, axis="y"):
    def f(ax):
        st = getattr(ax, "set_%sticks" % axis)
        rot = {} if first == "tick_params" else {"rotation": 45}
        st([.2], ["M"], **rot); st([.5], ["m"], minor=True, **rot)
        if first == "tick_params":
            ax.tick_params(axis=axis, which="both", labelrotation=45)
        ax.tick_params(axis=axis, which=which, **second)
        return [R(getattr(ax, "get_%sticklabels" % axis)(minor=m)) for m in (False, True)]
    return f
for first in ("tick_params", "set_ticks"):
    for which in ("minor", "major", "both"):
        for second in ({"reset": True}, {"labelrotation": None}, {"reset": True, "labelrotation": 30}):
            for axis in ("y", "x"):
                r3("%s, %s %s %r" % (first, axis, which, second), again(first, which, second, axis))
r3("labelrotation ('default', None)", angle(("default", None)))
