# What autoscales an axis, and what leaves its view: autoscaling off, a plot not scaling it, ticks set, tight views.
# First, autoscale(False) after the view was read: plot, a limit read, autoscaling off (both axes, x, y), then more
# data. The view the read resolved is kept on the axes turned off, and the others autoscale to the new data, as Matplotlib's.
# test/mpl-autoscale-off.test.ts compares the output with Matplotlib's.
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

# The limits as Matplotlib keeps them: a view resolved when read, by autoscaling the axes asked to, nothing else moving
# it; each case with x and y swapped where it has one axis' part. (A case prints the limits of its Axes, or the error.)


def state(label, f, mode="data"):
    plt.rcParams["axes.autolimit_mode"] = mode
    try:
        out = f()
        out = [r(a.get_xlim() + a.get_ylim()) for a in out] if isinstance(out, tuple) else out
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    plt.rcParams["axes.autolimit_mode"] = "data"
    print("state,", label, out)
    plt.close("all")


one = lambda: plt.subplots()[1]
for v, w in ("xy", "yx"):
    # (v the axis scaled or read, w the other; at: the data given in that order)
    at = lambda p, q: (p, q) if v == "x" else (q, p)
    get = lambda a, k: getattr(a, "get_%slim" % k)()
    lines = lambda a, k: a.axvline if k == "x" else a.axhline
    fixed = lambda a, k, t: getattr(a, "set_%sticks" % k)(t)
    scale = lambda a, k, s: getattr(a, "set_%sscale" % k)(s)
    no = lambda k: {"scale" + k: False}

    def tight(other):
        a = one()
        a.plot(*at([2, 4], [1, 3]))
        get(a, v)
        a.autoscale_view(tight=True, **no(v), **({} if other else no(w)))
        return a,

    def empty_then():
        a = one()
        a.autoscale()
        a.autoscale_view()
        a.plot(*at([2, 4], [89, 142]), **no(w))
        return a,

    def sticky_off():
        a = one()
        a.contourf(Z)
        a.plot(*at([0, 10], [0, 10]))
        a.autoscale(False, axis=v)
        return a,

    def reference_line():
        a, b = plt.subplots(2, **{"share" + v: True})[1]
        a.plot(*at([2, 4], [1, 3]), **no(v))
        lines(b, v)(.5)
        a.plot(*at([10, 20], [10, 20]), **no(w))
        return a, b

    def fixed_log():
        a = one()
        a.contourf(Z)
        scale(a, v, "log")
        fixed(a, v, [1, 2])
        a.plot(*at([3, 35], [4, 5]))
        return a,

    def unread_off():
        a = one()
        a.plot([0, 5], [0, 5])
        a.autoscale(False, axis=v)
        a.plot([1, 10], [1, 20])
        return a,

    def linear_again():
        a = one()
        a.plot(*at([2, 4], [1, 3]))
        fixed(a, v, [3])
        a.autoscale_view()
        scale(a, v, "linear")
        return a,

    def margin():
        a = one()
        a.plot([2, 4], [1, 3])
        a.margins(.1)
        out = [r(get(a, v))]
        getattr(a, "set_%smargin" % v)(.2)
        return out + [r(get(a, v)), r(get(a, w)), a.margins(), getattr(a, "get_%smargin" % v)()]

    def set_auto():
        a = one()
        getattr(a, "set_%slim" % v)(2, 4, auto=True)
        a.plot([1, 10], [1, 10], **no(v))
        out = [r(get(a, v))]
        a.plot([1, 10], [1, 10])
        return out + [r(get(a, v))]

    def cleared():
        a, b = plt.subplots(2, **{"share" + v: True})[1]
        a.plot([0, 5], [0, 5])
        b.plot([1, 9], [2, 3])
        a.cla()
        return a, b

    def log_cleared(then):
        # (the locator the Axes share is a linear scale's again, the other's scale still logarithmic)
        a, b = plt.subplots(2, **{"share" + v: True})[1]
        a.plot([1, 5], [1, 5])
        scale(a, v, "log")
        a.cla()
        then(b)
        return a, b

    for name, f, mode in (
            ("tight, the other scaled", lambda: tight(True), "round_numbers"),
            ("tight, nothing scaled", lambda: tight(False), "round_numbers"),
            ("autoscaled empty, then data", empty_then, "data"), ("contourf, off unread", sticky_off, "data"),
            ("a reference line on the shared axis", reference_line, "data"), ("log, fixed ticks", fixed_log, "data"),
            ("off unread", unread_off, "data"), ("the linear scale again", linear_again, "round_numbers"),
            ("margins", margin, "data"), ("limits set, auto=True", set_auto, "data"),
            ("a shared Axes cleared", cleared, "data"),
            ("a log one cleared, one value", lambda: log_cleared(lambda b: b.plot([3], [3])), "data"),
            ("a log one cleared, data", lambda: log_cleared(lambda b: b.plot([3, 70], [3, 70])), "data"),
            ("a log one cleared, data, rounded", lambda: log_cleared(lambda b: b.plot([3, 70], [3, 70])),
             "round_numbers")):
        state(v + ", " + name, f, mode)


def twin_log():
    a = one()
    b = a.twinx()
    b.contourf(Z)
    a.set_xscale("log")
    b.plot([2, 4], [89, 142], scaley=False)
    return a, b


def bad_margin():
    one().margins(-.5)


def inverted():
    a = one()
    a.plot([2, 4], [1, 3])
    a.invert_xaxis()
    a.plot([0, 9], [1, 3])
    return a,


def view_of(f, mode="data"):
    def g():
        a = one()
        f(a)
        return a,
    return g


state("a twin's log scale", twin_log)
state("a margin refused", bad_margin)
state("inverted, more data", inverted)
state("no data, autoscaled", view_of(lambda a: a.autoscale_view()))
state("no data, tight", view_of(lambda a: a.axis("tight")), "round_numbers")
state("contourf, plot, tight", view_of(lambda a: (a.contourf(Z), a.plot([0, 10], [0, 10]), a.axis("tight"))))
state("equal without data", view_of(lambda a: a.axis("equal")))


def trans_data():
    a = one()
    a.plot([2, 4], [1, 3])
    return [r(a.transData.transform((0, 0)))]


state("transData, the view not read", trans_data)

# A table reads the view (an autoscale asked for is made), transData does not; neither applies an aspect. The data limits
# take in each artist as it is added: one changed later leaves them.
cells = lambda a: a.table(cellText=[["1", "2"]], loc="bottom")
where = lambda a: r(a.transData.transform((3, 4)))
datalim = lambda a: a.set_aspect("equal", adjustable="datalim")


def after(*steps):
    a = one()
    return [v for v in [f(a) for f in steps] if type(v) is tuple and type(v[0]) is float] + [r(a.axis())]


data = lambda a: a.plot([1, 9], [1, 7])
held = lambda a: a.autoscale(False)
limits_set = lambda a: a.axis([0, 9, 1, 7]) and None
for name, steps in (
        ("table, autoscale(False)", (data, cells, held)), ("transData, autoscale(False)", (data, where, held)),
        ("table, transData", (data, cells, where)),
        ("table, unscaled data", (data, cells, lambda a: a.plot([50], [50], scalex=False, scaley=False))),
        ("datalim, transData", (limits_set, datalim, where)), ("datalim, table", (datalim, cells)),
        ("datalim, table, limits set", (limits_set, datalim, cells)),
        ("axis('equal'), transData", (lambda a: (a.set_xlim(0, 9), a.set_ylim(1, 7), a.axis("equal")) and None, where)),
        ("datalim, data, transData", (data, datalim, where)),
        ("box, transData", (data, lambda a: a.set_aspect("equal"), where)),
        ("box, drawn, transData", (data, lambda a: a.set_aspect("equal"), lambda a: a.figure.canvas.draw(), where))):
    state(name, lambda: after(*steps))


def offsets(a):
    a.scatter([1, 2], [3, 4]).set_offsets([[50, 60], [70, 80]])


def rectangle(a):
    from matplotlib.patches import Rectangle
    a.add_patch(Rectangle((1, 2), 3, 4)).set_width(50)
    a.autoscale_view()


state("points moved", lambda: after(offsets))
state("a line's data set", lambda: after(lambda a: a.plot([1, 2], [3, 4])[0].set_data([50, 60], [70, 80]), lambda a: a.autoscale_view()))
state("a patch widened", lambda: after(rectangle))
state("many update_datalim, log", lambda: after(lambda a: [a.update_datalim([(x, -x)]) for x in (-3, 2, 5, 80)] and None,
                                               lambda a: a.set_xscale("log"), lambda a: a.autoscale_view()))
state("update_datalim, none positive", lambda: after(lambda a: a.update_datalim([(-1, 0)]), lambda a: a.update_datalim([(0, -2)]),
                                                    lambda a: a.autoscale_view()))


def saved(v):
    # (the other Axes keeps its view from 0 when the shared scale turns logarithmic: drawn, the limit at 0 clipped)
    import io
    fig, (a, b) = plt.subplots(2, **{"share" + v: True})
    getattr(b, "set_%slim" % v)(3, emit=False)
    getattr(b, "set_%sscale" % v)("log")
    fig.savefig(io.BytesIO(), format="svg")
    return a, b


for v in "xy":
    state(v + ", saved, a log axis with a view from 0", lambda: saved(v))


# Artists in Axes coordinates are not in the data limits; the scale set again after a shared Axes was cleared autoscales
# a log axis; an aspect, and the other axis's labels, with a log axis whose view starts at 0.
from matplotlib.transforms import IdentityTransform
grid = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]]
for name, first, call in (
        ("plot", None, lambda a, t: a.plot([0], [34], transform=t)),
        ("contourf, plot", lambda a: a.contourf(grid), lambda a, t: a.plot([0, 1], [0, 34], transform=t)),
        ("contourf, scatter", lambda a: a.contourf(grid), lambda a, t: a.scatter([20], [34], transform=t)),
        ("contourf, fill", lambda a: a.contourf(grid), lambda a, t: a.fill([5, 60, 7], [7, 8, 3], transform=t)),
        ("contourf, transform=None", lambda a: a.contourf(grid), lambda a, t: a.plot([10, 300], [10, 200], transform=None)),
        ("imshow, plot", lambda a: a.imshow(grid), lambda a, t: a.plot([0, 34], [0, 34], transform=t)),
        ("cleared, plot", lambda a: (a.plot([5, 6], [7, 8]), a.cla()), lambda a, t: a.plot([0], [34], transform=t)),
        ("bar", None, lambda a, t: a.bar([1], [5], transform=t)),
        ("fill_between", None, lambda a, t: a.fill_between([5, 6], [7, 8], transform=t)),
        ("errorbar", None, lambda a, t: a.errorbar([5, 6], [7, 8], [1, 1], transform=t)),
        ("step", None, lambda a, t: a.step([5, 6], [7, 8], transform=t)),
        ("errorbar, transform=None", None, lambda a, t: a.errorbar([5, 30], [7, 60], yerr=2, transform=None)),
        ("contourf, another Axes' data", lambda a: a.contourf(grid), lambda a, t: a.plot([0, 1], [0, 34], transform=one().transData)),
        ("scatter, an identity", None, lambda a, t: a.scatter([5, 30], [7, 60], transform=IdentityTransform())),
        ("transData", None, lambda a, t: a.plot([5, 6], [7, 8], transform=a.transData))):
    state("Axes coordinates, " + name, lambda: after(lambda a: first and first(a) and None, lambda a: call(a, a.transAxes) and None))


def rescaled(scale):
    import io
    fig, (a, b) = plt.subplots(1, 2, sharey=True)
    b.set_yscale("log")
    b.plot([1, 2], [3, 4])
    a.clear()
    b.set_yscale(scale)
    fig.savefig(io.BytesIO(), format="svg")
    return a, b


def from_zero(*steps):
    import io
    a = one()
    a.plot([1, 9], [1, 7])
    a.autoscale(False)
    a.set_yscale("log")
    for f in steps:
        f(a)
    a.figure.savefig(io.BytesIO(), format="svg")
    return (a,)


def labels(a):
    a.set_xticks([1, 50])
    a.set_xscale("log")
    a.get_yticklabels()


state("log again", lambda: rescaled("log"))
state("linear again", lambda: rescaled("linear"))
state("log from 0, aspect", lambda: from_zero(lambda a: a.set_aspect("equal")))
state("log from 0, imshow", lambda: from_zero(lambda a: a.imshow(grid)))
state("log from 0, the box", lambda: after(lambda a: a.set_autoscale_on(False), lambda a: a.set_yscale("log"), lambda a: a.set_aspect("equal"),
                                           lambda a: r(a.get_position().bounds)))
state("log, the other axis's labels", lambda: after(labels))


def twins(*steps):
    a = one()
    c = a.twinx()
    for f in steps:
        f(a, c)
    return a, c


state("twins, the other's data", lambda: twins(lambda a, c: a.plot([1, 20], [3, 4], transform=c.transData)))
state("twins, the other's data, read", lambda: twins(lambda a, c: (a.plot([1, 2], [3, 4]), c.plot([1, 2], [30, 40]), a.axis(), c.axis()),
                                                    lambda a, c: c.plot([1, 20], [35, 50], transform=a.transData)))
state("twins, the other's data, unread", lambda: twins(lambda a, c: (a.plot([1, 2], [3, 4]), c.plot([1, 2], [30, 40])),
                                                      lambda a, c: c.scatter([1, 20], [35, 50], transform=a.transData)))
state("twins, the other's data, log", lambda: twins(lambda a, c: (a.set_xscale("log"), a.contourf(grid), c.set_ylim(0, 2)),
                                                   lambda a, c: a.plot([5, 30], [7, 60], transform=c.transData)))
state("another figure's data", lambda: after(lambda a: a.contourf(grid) and None, lambda a: a.plot(
    [5, 30], [7, 60], transform=plt.subplots(figsize=(3, 3))[1].transData) and None))


# What works out the view, so that the axes turned off next keep it: a drawing, a collection added, empty tick labels.
def settled(*steps):
    a = one()
    a.plot([2, 4], [6, 8])
    for f in steps:
        f(a)
    a.autoscale(False)
    return a,


def segments(a, **kw):
    from matplotlib.collections import LineCollection
    a.add_collection(LineCollection([[(2, 8), (4, 16)]]), **kw)


for name, f in (("plt.draw()", lambda a: plt.draw()), ("a collection", segments), ("a collection, autolim=False", lambda a: segments(a, autolim=False)),
                ("set_xticklabels([])", lambda a: a.set_xticklabels([])), ("set_yticklabels([]), minor", lambda a: a.set_yticklabels([], minor=True)),
                ("set_xticks([1, 2])", lambda a: a.set_xticks([1, 2])),
                ("xticks([], [])", lambda a: a.set_xticks([], labels=[])), ("grid()", lambda a: a.grid()), ("legend()", lambda a: a.legend(["q"])),
                ("a scatter", lambda a: a.scatter([20], [30])), ("a line", lambda a: a.plot([20], [30])), ("a patch", lambda a: a.axvline(3))):
    state("off after " + name, lambda: settled(f))
state("another figure's data, another dpi", lambda: after(lambda a: a.plot([5, 30], [7, 60], transform=plt.subplots(dpi=200)[1].transData) and None))
state("a width not finite in an object array", lambda: after(lambda a: a.scatter([1, 5], [1, 5], lw=np.array([np.nan, 3], dtype=object), edgecolors=["r", "b"]) and None))
a = plt.figure().add_subplot(projection="3d")
print("3-D margins", float(a.get_xmargin()), float(a.get_ymargin()))


# A log axis whose limits reach 0 or below: its ticks, drawn and read, begin at the smallest positive value of its data.
def log_ticks(k, data, lims, more=lambda a: None, labels=None):
    a = one()
    getattr(a, "plot" if k == "y" else "bar")(*data)
    more(a)
    getattr(a, "set_%slim" % k)(*lims)
    getattr(a, "set_%sscale" % k)("log")
    if labels is not None:
        getattr(a, "set_%sticklabels" % k)(labels)
    a.figure.savefig(io.BytesIO(), format="svg")
    lo, hi = sorted(getattr(a, "get_%slim" % k)())
    print("log ticks", k, data, lims, (lo, hi), [float("%.6g" % t) for t in getattr(a, "get_%sticks" % k)() if lo <= t <= hi])
    print("   ", [t.get_text() for t in getattr(a, "get_%sticklabels" % k)()])


import io
for data, lims in ((([1, 9],), (0, 9)), (([1, 9],), (-1, 9)), (([.003, 9000],), (0, 9000)), (([20, 90],), (0, 9)), (([1, 1e30],), (0, 1e30)),
                   (([.5, .7],), (0, .8)), (([0, 1, 9],), (0, 9)), (([1e-3, 5],), (0, 2000))):
    log_ticks("y", data, lims)
log_ticks("x", ([1, 5, 9], [3, 5, 2]), (0, 9))
log_ticks("y", ([1, 9],), (0, 9), lambda a: a.autoscale(False))
for labels in ([], ["p", "q", "r"], ["p"]):
    log_ticks("y", ([1, 9],), (0, 9), labels=labels)
