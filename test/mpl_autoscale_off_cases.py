# What autoscales an axis, and what leaves its view: autoscaling off, a plot not scaling it, ticks set, tight views.
# First, autoscale(False) after the view was read: plot, a limit read, autoscaling off (both axes, x, y), then more
# data. The view the read resolved is kept on the axes turned off, and the others autoscale to the new data, as Matplotlib's.
# test/mpl-autoscale-off.test.ts compares the output with Matplotlib's. (Turned off with no read since the data came,
# Matplotlib keeps the view last resolved, Sagebrush the data's: design/python-deviations.md, issue #7354.)
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
r = lambda t: tuple(round(float(v), 6) for v in t)
def case(label, read, off, more=lambda ax: ax.plot([1, 10], [1, 20])):
    fig, ax = plt.subplots()
    try:
        ax.plot([0, 5], [0, 5])
        read(ax)
        off(ax)
        more(ax)
        out = [r(ax.get_xlim()), r(ax.get_ylim()), ax.get_autoscalex_on(), ax.get_autoscaley_on()]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close(fig)
reads = {"get_xlim": lambda ax: ax.get_xlim(), "get_ylim": lambda ax: ax.get_ylim(), "axis()": lambda ax: ax.axis()}
offs = {"autoscale(False)": lambda ax: ax.autoscale(False), "axis='both'": lambda ax: ax.autoscale(False, axis="both"),
        "axis='x'": lambda ax: ax.autoscale(False, axis="x"), "axis='y'": lambda ax: ax.autoscale(enable=False, axis="y")}
for rn, read in reads.items():
    for on, off in offs.items():
        case(rn + ", " + on, read, off)
case("x off, scatter", reads["get_xlim"], offs["axis='x'"], lambda ax: ax.scatter([-3, 2], [4, 30]))
case("off, two plots", reads["get_xlim"], offs["autoscale(False)"], lambda ax: (ax.plot([2, 3], [9, 9]), ax.plot([-4, 1])))
case("y off, bar", reads["get_ylim"], offs["axis='y'"], lambda ax: ax.bar([7, 8], [40, 2]))


# plot with scalex=False or scaley=False: that axis isn't asked to autoscale, so a view read before stays, until
# something else asks; with data not read yet, the lines are autoscaled over too.
def limits(label, f, mode="data"):
    old = plt.rcParams["axes.autolimit_mode"]
    plt.rcParams["axes.autolimit_mode"] = mode
    fig, ax = plt.subplots()
    try:
        ax.plot([0, 5], [0, 5])
        out = [r(v) for v in [f(ax)] + [ax.get_xlim(), ax.get_ylim()] if type(v) is tuple]
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.rcParams["axes.autolimit_mode"] = old
    plt.close("all")


def more(ax, *axes, name="plot"):
    getattr(ax, name)([1, 10], [1, 20], **{"scale" + a: False for a in axes})


for axes in ("x", "y", "xy"):
    limits("read, %s not scaled" % axes, lambda ax: (ax.get_xlim(), more(ax, *axes))[1])
    limits("not read, %s not scaled" % axes, lambda ax: more(ax, *axes))
for name in ("step", "semilogx", "semilogy", "loglog"):
    # (the scales set before the read: a scale set asks its axis to autoscale)
    limits("read, %s, y not scaled" % name, lambda ax: (
        ax.cla(), getattr(ax, name)([1, 5], [1, 5]), ax.get_xlim(), more(ax, "y", name=name))[3])
limits("pyplot.plot, x not scaled", lambda ax: (ax.get_xlim(), more(plt, "x"))[1])
limits("a figure drawn, x not scaled", lambda ax: (ax.figure.canvas.draw(), more(ax, "x"))[1])
limits("transData used, x not scaled", lambda ax: (ax.transData.transform((1, 1)), more(ax, "x"))[1])
limits("x not scaled, autoscale(False, axis='x')", lambda ax: (ax.get_xlim(), more(ax, "x"), ax.autoscale(False, axis="x"))[1])
for label, ask in (("a scaled plot", lambda ax: ax.plot([2, 3], [2, 3])), ("autoscale()", lambda ax: ax.autoscale()),
                   ("autoscale_view()", lambda ax: ax.autoscale_view()),
                   ("set_ylim", lambda ax: ax.set_ylim(0, 9) and None),
                   ("autoscale_view(scalex=False)", lambda ax: ax.autoscale_view(scalex=False)),
                   ("a log scale", lambda ax: ax.set_xscale("log")), ("axis('tight')", lambda ax: ax.axis("tight"))):
    limits("x not scaled, then " + label, lambda ax: (ax.get_xlim(), more(ax, "x"), ask(ax))[2])
for a, b in (("x", "y"), ("y", "x")):
    # (only the other axis is still to autoscale after the first plot: it takes the second's data too)
    limits("%s not scaled, then %s" % (a, b), lambda ax: (
        ax.get_xlim(), more(ax, a), ax.plot([-9, 30], [-9, 30], **{"scale" + b: False}))[1])


def shared(label, f):
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 5], [0, 5])
    b.plot([1, 4], [1, 4])
    f(a, b)
    print("shared x,", label, [r(v) for v in (a.get_xlim(), a.get_ylim(), b.get_xlim(), b.get_ylim())])
    plt.close(fig)


# (a read by one Axes sharing x takes the other's pending y autoscale too, as its limits are set on the other)
shared("read by a, b's y not scaled", lambda a, b: (a.get_xlim(), more(b, "y")))
shared("read by a, b's x not scaled", lambda a, b: (a.get_xlim(), more(b, "x")))
shared("not read, b not scaled", lambda a, b: more(b, "x", "y"))
shared("x limits of a set, b's y not scaled", lambda a, b: (a.set_xlim(0, 3), more(b, "y")))
# (an Axes whose x autoscaling is off: its plots scaling nothing leave the other's view too)
shared("b's x off, b not scaled", lambda a, b: (
    a.get_xlim(), b.autoscale(False, axis="x"), more(b, "x", "y"), a.get_xlim(), a.autoscale(False), b.get_xlim(),
    a.autoscale(tight=True)))
shared("a's x off, its data pending, b not scaled, then scaled", lambda a, b: (
    a.get_xlim(), a.autoscale(False, axis="x"), more(a, "y"), b.plot([5, 6], [0, 3], scalex=False, scaley=False),
    b.plot([-3, 5], [1, 5])))
# (against no recorded value: the limits after a plot scaling neither axis are those without it)
for label, first in (("plot", lambda ax: None), ("bar", lambda ax: ax.bar([7, 8], [40, 2])),
                     ("scatter", lambda ax: ax.scatter([-3, 2], [4, 30])),
                     ("fill_between", lambda ax: ax.fill_between([-1, 2], [4, 30], -2)),
                     ("imshow", lambda ax: ax.imshow([[1, 2]])),
                     ("inverted", lambda ax: ax.invert_xaxis()), ("log", lambda ax: ax.set_xscale("log"))):
    views = []
    for again in (False, True):
        fig, ax = plt.subplots()
        ax.plot([1, 5], [1, 5])
        first(ax)
        ax.get_xlim()
        if again:
            more(ax, "x", "y")
        views.append(r(ax.axis()))
        plt.close(fig)
    print("as without the plot,", label, views[0] == views[1])

# rcParams' axes.autolimit_mode 'round_numbers': an autoscaled view rounded out to the automatic ticks, not with ticks
# set (a view rounded before they were stays, until autoscaled again), nor when autoscaled with tight=True.
for label, f in (
        ("plot", lambda ax: None),
        ("ticks set", lambda ax: ax.set_xticks([0, 1, 2, 3])),
        ("ticks set, autoscale_view()", lambda ax: (ax.set_xticks([0, 1, 2, 3]), ax.autoscale_view(), ax.axis())[2]),
        ("ticks set, more data", lambda ax: (ax.set_yticks([0, 1]), ax.plot([1, 2], [1, 7.3]))[0]),
        ("no ticks, not read", lambda ax: ax.set_xticks([])),
        ("no ticks, read", lambda ax: (ax.get_xlim(), ax.set_xticks([]))[1]),
        ("log, ticks set", lambda ax: (
            ax.set_xscale("log"), ax.plot([3, 50], [1, 2]), ax.set_xticks([10]), ax.autoscale_view())[3]),
        ("bar's labels", lambda ax: ax.bar([1, 2], [3, 4], tick_label=["a", "b"]) and None),
        ("axis('tight')", lambda ax: (ax.autoscale_view(), ax.axis("tight"))[1]),
        ("axis('image')", lambda ax: ax.axis("image")),
        ("axis('auto')", lambda ax: ax.axis("auto")),
        ("axis('tight'), then autoscale() and data", lambda ax: (
            ax.axis("tight"), ax.autoscale(), ax.plot([1, 2], [1, 7.3]))[1]),
        ("axis('tight'), then 'auto'", lambda ax: (ax.axis("tight"), ax.axis("auto"))[1]),
        ("autoscale_view(tight=True)", lambda ax: ax.autoscale_view(tight=True)),
        ("autoscale_view(tight=True), then False", lambda ax: (
            ax.autoscale_view(tight=True), ax.autoscale_view(tight=False))[1])):
    limits("round_numbers, " + label, f, "round_numbers")

# contourf's grid edges are sticky and its view is autoscaled at once, for every Axes sharing it; data after it widens the
# limits. A view autoscaled without data is read with the Axes sharing it.
Z = np.arange(12).reshape(3, 4)
for label, f in (
        ("imshow, contourf", lambda a, b: (a.imshow(Z), b.contourf(Z))),
        ("bar, contourf", lambda a, b: (a.bar([0, 10], [5, 10]), b.contourf(Z))),
        ("plot, contourf", lambda a, b: (a.plot([0, 10], [0, 10]), b.contourf(Z))),
        ("contourf, plot", lambda a, b: (a.contourf(Z), b.plot([0, 10], [0, 10]))),
        ("autoscale(tight=True), contourf", lambda a, b: (a.bar([0, 10], [5, 10]), a.autoscale(tight=True), b.contourf(Z))),
        ("two contourf", lambda a, b: (a.contourf(Z), b.contourf(np.arange(30).reshape(5, 6)))),
        ("autoscale(), read, y not scaled", lambda a, b: (b.autoscale(), a.get_xlim(), b.plot([11], [66], scaley=False))),
        ("autoscale(), autoscale_view(), x not scaled", lambda a, b: (
            a.autoscale(), b.autoscale_view(scalex=False), b.plot([34], [60], scalex=False)))):
    for share in ({"sharex": True}, {"sharex": True, "sharey": True}):
        fig, (a, b) = plt.subplots(1, 2, **share)
        f(a, b)
        print(label, *share, [r(g()) for g in (a.get_xlim, a.get_ylim, b.get_xlim, b.get_ylim)])
        plt.close(fig)
fig, ax = plt.subplots()
ax.plot([0, 10], [0, 10])
ax.contourf(Z)
ax.autoscale_view()
print("one Axes, plot, contourf, autoscale_view()", r(ax.get_xlim()), r(ax.get_ylim()))
