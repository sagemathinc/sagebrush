"""Data, colours, limits, categories and bins of plots: printed the same way by
Matplotlib 3.11.1 (python3 test/mpl_audit_1227_cases.py > test/mpl_audit_1227_cases.out) and by Sagebrush (test/mpl-audit-1227.test.ts).
"""
import io
import warnings
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def show(name, f):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            r = f()
        except Exception as e:
            r = type(e).__name__ + ": " + str(e)[:80]
    print(name, r)
    plt.close("all")


def L(v):
    return np.round(np.asarray(v, float), 5).tolist()


def ax():
    return plt.subplots()[1]


def d3(**kw):
    return plt.figure().add_subplot(projection="3d", **kw)


def lines(ls):
    return [(L(l.get_xdata()), L(l.get_ydata()), l.get_label(), l.get_color(), l.get_marker()) for l in ls]


def cats(f, x="x"):
    def g():
        a = ax()
        f(a)
        return [t.get_text() for t in getattr(a, "get_%sticklabels" % x)()], L(getattr(a, "get_%slim" % x)())
    return g


TWO = matplotlib.colors.TwoSlopeNorm
Z = [[1, 2], [3, 4]]
D = {"a": [1, 2, 3], "b": [4, 5, 7], "r": [3, 4], "g": [7, 8, 9]}

# plot(data=), the labels of a table's lines, visible=
for args in (("a", "b"), ("a",), ("a", "b", "g"), ("a", "b", "ro"), ([1, 2], "r"), ("a", "g"), ("b", "x"), ("zz",)):
    show("data %s" % (args,), lambda: lines(ax().plot(*args, data=D)))
for lab in (["A", "B"], ("A", "B"), "A", [1, None], ["A", "B", "C"]):
    show("labels %s" % (lab,), lambda: [l.get_label() for l in ax().plot(Z, label=lab)])
    show("labels steps %s" % (lab,), lambda: [l.get_label() for l in ax().plot(Z, label=lab, ds="steps-post")])
show("labels one", lambda: ax().plot([1, 2], label=["A", "B"])[0].get_label())
for ds in ("default", "steps-post"):
    show("visible " + ds, lambda: [ax().plot([0, 1], visible=v, ds=ds)[0].get_visible() for v in (True, False)])
for ds in ("steps-mid", "steps-pre", "steps-post", "default"):
    def gap():
        a = ax()
        a.plot([1, None, 2], ds=ds)
        plt.gcf().canvas.draw()
        return L(a.get_ylim())
    show("None " + ds, gap)

# clim=, norms, contourf's colours
show("imshow clim", lambda: ax().imshow(Z, clim=(0, 10)).get_clim())
show("imshow clim vmin", lambda: ax().imshow(Z, clim=(0, 10), vmin=2).get_clim())
show("scatter clim", lambda: ax().scatter([1, 2], [1, 2], c=[1, 2], clim=(0, 10)).get_clim())
show("contourf clim", lambda: ax().contourf(Z, clim=(0, 10)).get_clim())
show("imshow visible", lambda: ax().imshow(Z, visible=False).get_visible())
show("imshow origin", lambda: ax().imshow(Z, origin="bad"))
for norm in ("symlog", "asinh"):
    def scaled():
        c = ax().contourf([[0, 100]] * 2, levels=[0, 10, 100], norm=norm, cmap="gray")
        return [np.round(q, 2).tolist() for q in c.get_facecolor()], L(c.get_clim())
    show("contourf " + norm, scaled)


def two(*clim):
    f, a = plt.subplots()
    i = a.imshow([[-1, 3]], norm=TWO(0))
    c = f.colorbar(i)
    first = L(c.ax.get_ylim())
    i.set_clim(*clim)
    return first, L(i.get_clim()), L(c.ax.get_ylim())


show("two slopes", lambda: two(1, 5))
show("two slopes 2", lambda: two(-9, 1))

# the current image is each Axes' own
def current():
    f, (a, b) = plt.subplots(1, 2)
    plt.sca(a)
    i = plt.imshow(Z)
    plt.sca(b)
    j = plt.imshow(Z)
    plt.sca(a)
    r = plt.gci() is i, plt.colorbar().mappable is i
    plt.sca(b)
    return r + (plt.gci() is j,)


def later():
    f, (a, b) = plt.subplots(1, 2)
    s = a.scatter([1], [1])
    s.set_array(np.array([1.0]))
    return L(f.colorbar(s).ax.get_position().bounds)


show("current image", current)
show("colorbar beside its own", later)
for kw in ({"c": "red"}, {"color": "red"}, {}, {"c": "red", "edgecolors": "k"}):
    def edges():
        s = ax().scatter([1, 2], [1, 2], **kw)
        s.set_array(np.array([1.0, 2]))
        plt.gcf().canvas.draw()
        return [np.round(q, 2).tolist() for q in (s.get_edgecolor(), s.get_facecolor())]
    show("edges %s" % kw, edges)


def moved():
    s = ax().scatter([0], [0])
    s.set_offsets((1, 2))
    return L(s.get_offsets())


show("offsets", moved)

# bins by rule
for b in ("auto", "sturges", "fd", "scott", "rice", "sqrt", "doane", "bad"):
    for x in ([0, 1], [0, 1, 1, 2, 5, 9, 3], [.5, .25, 3, 8.5, 2, 2.5], [3, 3], [0, 0, 0, 0, 0, 9]):
        show("hist %s %s" % (b, x), lambda: [L(v) for v in ax().hist(x, bins=b)[:2]])
show("hist range", lambda: [L(v) for v in ax().hist([0, 1, 1, 2, 5, 9, 3], bins="auto", range=(0, 5))[:2]])
show("hist weights", lambda: ax().hist([1], bins="auto", weights=[1]))

# strings are categories
show("hist strings", cats(lambda a: a.hist(["3", "1", "3"], bins=[0, 1, 2])))
show("hist strings n", lambda: L(ax().hist(["2"], bins=[0, 1])[0]))
show("bar heights", lambda: L(ax().bar([0, 1], ["5", "2"]).datavalues))
show("bar heights y", cats(lambda a: a.bar(["p", "q"], ["5", "3"]), "y"))
show("bar mixed", lambda: len(ax().bar(["A", 1], [1, 2])))
show("plot", cats(lambda a: (a.plot(["b", "a"], [1, 2]), a.plot(["a", "c"], [1, 2]))))
show("plot digits", cats(lambda a: a.plot(["5", "3"], [1, 2], "ro--")))
show("plot y", cats(lambda a: a.plot([1, 2], ["5", "3"]), "y"))
show("plot steps", cats(lambda a: a.plot(["5", "3"], [1, 2], ds="steps-mid")))
show("scatter", cats(lambda a: a.scatter(["3", "2"], [1, 2])))
show("bar, scatter", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.scatter(["a", "c"], [1, 2]))))
show("bar, ticks, bar", cats(lambda a: (a.bar(["A"], [1]), a.set_xticks([0, 1]), a.bar(["B"], [1]))))
show("bar, labels, scatter", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.set_xticks([0, 1], ["p", "q"]), a.scatter(["a", "c"], [1, 2]))))
show("bar, cla, bar", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.cla(), a.bar(["z"], [1]))))

# limits
for s in ("symlog", "asinh"):
    for d in ([-100, 100], [0, 5], [3, 3], [.1, 1000]):
        def limits():
            a = ax()
            a.set_yscale(s)
            a.plot(d, d)
            return ["%.6g" % v for v in a.get_ylim()]
        show("%s %s" % (s, d), limits)


def nan_bar():
    a = ax()
    a.bar([0, 1], [1, np.nan], angle=90, width=1)
    return L(a.get_xlim())


def shared():
    f, (a, b) = plt.subplots(1, 2, sharex=True)
    a.set_aspect(1, share=True)
    a.set_adjustable("datalim", share=True)
    return b.get_aspect(), b.get_adjustable()


def both():
    a = ax()
    a.set_xticks([1])
    a.tick_params(labeltop=True)
    return len(a.get_xticklabels())


def order(kind):
    a = d3(computed_zorder=False)
    X, Y = np.meshgrid([0.0, 1], [0.0, 1])
    s = getattr(a, kind)(X, Y, X) if "_" in kind else getattr(a, kind)([0, 1], [0, 1], [0, 1])
    s = s[0] if kind == "plot" else s
    s.set_zorder(9)
    plt.gcf().canvas.draw()
    return s.get_zorder()


def turned():
    a = d3()
    a.set_xlim(1, 0)
    return bool(a.xaxis_inverted()), bool(a.yaxis_inverted())


show("bar nan", nan_bar)
show("share", shared)
show("labels both sides", both)
show("3-D inverted", turned)
for kind in ("scatter", "plot", "plot_surface", "plot_wireframe"):
    show("3-D zorder " + kind, lambda: order(kind))
