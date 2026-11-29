# matplotlib's ticks as matplotlib's (the Codex audit B65, items 4, 5, 9 and 10, and B90, items 2-4 and 20): minor
# ticks kept apart from the major ones (get_xticks(minor=True), their labels, those at a major tick left out); labels
# set with ticks following their values when the ticks change; matplotlib's errors for a label count that differs and
# keywords without labels; labels set on the automatic ticks by position, with its warning; empty labels; fixed ticks
# on a log axis labelled by its LogFormatterSciNotation; tick_params' axis checked.  test/mpl-oracle.json records what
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
