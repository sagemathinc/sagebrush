# Axes.axis and pyplot.axis as Matplotlib's: the (xmin, xmax, ymin, ymax) limits returned, for no argument, a list
# of four, the keyword form, the string options and a bool; the errors for a list of another length, an unknown
# string, an unknown keyword and arg= (positional-only). test/mpl-axis-limits.test.ts compares the output with
# Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def r(v):
    return tuple(round(float(x), 6) for x in v) if isinstance(v, tuple) else v


def case(label, f):
    fig, ax = plt.subplots()
    ax.plot([0, 2], [0, 4])
    try:
        out = r(f(ax))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out), r(ax.get_xlim() + ax.get_ylim()))
    plt.close(fig)


case("no argument", lambda ax: ax.axis())
case("list", lambda ax: ax.axis([0, 1, 0, 1]))
case("tuple", lambda ax: ax.axis((-1, 3, 0.5, 2.5)))
case("keywords", lambda ax: ax.axis(xmin=-1, ymax=10))
case("keyword xmax only", lambda ax: ax.axis(xmax=5))
case("off", lambda ax: ax.axis("off"))
case("on", lambda ax: ax.axis("on"))
case("False", lambda ax: ax.axis(False))
case("True", lambda ax: ax.axis(True))
case("OFF uppercase", lambda ax: ax.axis("OFF"))
case("tight", lambda ax: ax.axis("tight"))
case("auto", lambda ax: ax.axis("auto"))
case("auto after set_xlim", lambda ax: (ax.set_xlim(5, 10), ax.axis("auto"))[-1])
case("tight after set_xlim", lambda ax: (ax.set_xlim(5, 10), ax.axis("tight"))[-1])
case("equal", lambda ax: ax.axis("equal"))
case("scaled", lambda ax: ax.axis("scaled"))
case("square", lambda ax: ax.axis("square"))
case("image", lambda ax: ax.axis("image"))
case("list of three", lambda ax: ax.axis([0, 1, 2]))
case("unknown string", lambda ax: ax.axis("middle"))
case("unknown keyword", lambda ax: ax.axis(zmin=1))
case("list and keyword", lambda ax: ax.axis([0, 1, 0, 1], xmin=3))
case("arg= a list", lambda ax: ax.axis(arg=[-2, 2, -3, 3]))
case("arg= off", lambda ax: ax.axis(arg="off"))
case("two positional", lambda ax: ax.axis("off", "on"))
case("two positional and emit", lambda ax: ax.axis("off", "on", emit=False))
case("three positional", lambda ax: ax.axis("off", "on", 1))
case("two positional, emit and xmin", lambda ax: ax.axis("off", "on", emit=False, xmin=0))
case("two positional and self", lambda ax: ax.axis("off", "on", self=None))
case("arg keyword", lambda ax: ax.axis(arg=[0, 1, 0, 1]))
case("list and arg keyword", lambda ax: ax.axis([0, 1, 0, 1], arg=None))


def bind_two(ax):
    import inspect
    return inspect.signature(ax.axis).bind("off", "on")


case("signature bind two", bind_two)


def pickle_unbound(ax):
    import pickle
    f = type(ax).axis
    return pickle.loads(pickle.dumps(f)) is f


case("pickle unbound", pickle_unbound)


def tight_then_plot(ax):
    ax.axis("tight")
    ax.plot([0, 5], [0, 1])
    return ax.axis()


case("tight then more data", tight_then_plot)


def list_then_plot(ax):
    ax.axis([0, 1, 0, 1])
    ax.plot([0, 5], [0, 9])
    return ax.axis()


case("list then more data", list_then_plot)


# the limits returned are numpy floats, as get_xlim/get_ylim's (#4140)
def types(f):
    fig, ax = plt.subplots()
    ax.plot([0, 2], [0, 4])
    out = tuple(type(v).__name__ for v in f(ax))
    plt.close(fig)
    return out


print("types", types(lambda ax: ax.axis()), types(lambda ax: ax.axis([0, 1, 0, 1])))


# a subclass whose limit getters return a tuple subclass with its own +: still the four limits (#6830)
class LimitPair(tuple):
    def __add__(self, other):
        return tuple(a + b for a, b in zip(self, other))


class CustomAxes(plt.Axes):
    def get_xlim(self):
        return LimitPair((3.0, 4.0))

    def get_ylim(self):
        return LimitPair((15.0, 18.0))


fig = plt.figure()
print("overridden getters", CustomAxes(fig, [0, 0, 1, 1]).axis())
plt.close(fig)
plt.figure()
plt.plot([1, 3], [2, 6])
print("pyplot", repr(r(plt.axis())), repr(r(plt.axis([0, 4, 0, 8]))), repr(r(plt.axis("tight"))))
plt.close("all")


# shared x: a query, 'scaled', 'tight' and 'image' leave the shared limits shared, autoscaling on with the other Axes
def shared(how):
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 2], [0, 4])
    b.plot([1, 5], [1, 5])
    how(a)
    b.plot([1, 10], [1, 5])
    out = (r(b.get_xlim()), r(a.get_xlim()))
    plt.close(fig)
    return out


print("shared query after autoscale off", shared(lambda a: (a.autoscale(False, axis="x"), a.axis())))
print("shared ymin after autoscale off", shared(lambda a: (a.autoscale(False, axis="x"), a.axis(ymin=-1))))
print("shared all None after autoscale off", shared(lambda a: (a.autoscale(False, axis="x"), a.axis([None] * 4))))


# 'on' after a pie: the pie's ticks stay hidden; after 'off', the ticks come back
def tick_labels(setup):
    import io
    import re
    fig, ax = plt.subplots()
    setup(ax)
    buf = io.StringIO()
    with matplotlib.rc_context({"svg.fonttype": "none"}):
        fig.savefig(buf, format="svg")
    plt.close(fig)
    return len(re.findall(r"<text\b", buf.getvalue()))


print("pie then on", tick_labels(lambda ax: (ax.pie([1, 2]), ax.axis("on"))))
print("pie then True", tick_labels(lambda ax: (ax.pie([1, 2]), ax.axis(True))))
print("off then on", tick_labels(lambda ax: (ax.plot([0, 2], [0, 4]), ax.axis("off"), ax.axis("on"))) > 0,
      tick_labels(lambda ax: (ax.plot([0, 2], [0, 4]), ax.axis("off"))))


# 'scaled', 'tight' and 'image' on one of two Axes sharing x, more data on the other, read from the first: the limits
# as they were (Matplotlib's lazy shared limits depend on which Axes is read first; this is the order read here)
def shared_first(opt):
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 2], [0, 4])
    b.plot([1, 5], [1, 5])
    if isinstance(opt, tuple):
        a.axis(opt[0], emit=opt[1])
    else:
        a.axis(opt)
    b.plot([1, 10], [1, 5])
    out = (r(a.get_xlim()), r(b.get_xlim()))
    plt.close(fig)
    return out


print("shared scaled read first", shared_first("scaled"))
print("shared scaled emit False read first", shared_first(("scaled", False)))


# 'scaled', 'tight' and 'image' on one of two Axes sharing x, more data on the other, then the figure drawn: the
# limits drawn are those kept (read before a draw from the other Axes, Matplotlib's lazy shared limits rescale instead)
def shared_drawn(opt, emit=True):
    import io
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 2], [0, 4])
    b.plot([1, 5], [1, 5])
    a.axis(opt, emit=emit)
    b.plot([1, 10], [1, 5])
    fig.savefig(io.BytesIO(), format="png")
    out = (r(a.get_xlim() + a.get_ylim()), r(b.get_xlim()))
    plt.close(fig)
    return out


for opt in ("scaled", "tight", "image"):
    print("shared", opt, "drawn", shared_drawn(opt), shared_drawn(opt, emit=False))
for opt in ("tight", "image"):
    print("shared", opt, "read first", shared_first(opt))


# the same, read from the other Axes first, before any draw: it autoscales the shared limits to all the data, as
# Matplotlib's lazy shared limits (the issue's Matplotlib 3.11.1 run, #4198)
def shared_other_first(opt):
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 2], [0, 4])
    b.plot([1, 5], [1, 5])
    a.axis(opt)
    b.plot([1, 10], [1, 5])
    bx = r(b.get_xlim())
    out = (bx, r(a.get_xlim()))
    plt.close(fig)
    return out


for opt in ("tight", "image", "scaled"):
    print("shared", opt, "other read first", shared_other_first(opt))


# the review of #4198 (Matplotlib 3.11.1's values, read in the order given): the first Axes to read a shared view
# that more data made stale autoscales it once, with its own flag, margins and sticky edges, and the view itself is
# shared, whichever Axes inverts it, joins it or sets its scale
def lazy(setup, after, read, sharey=False):
    res = []
    for opt in ("tight", "image", "scaled"):
        fig = plt.figure()
        a = fig.add_subplot(3, 1, 1)
        b = fig.add_subplot(3, 1, 2, sharey=a) if sharey else fig.add_subplot(3, 1, 2, sharex=a)
        setup(a, b)
        a.axis(opt)
        c = after(fig, a, b)
        res.append(tuple(r(f()) for f in read(a, b, c)))
        plt.close(fig)
    return res[0] if res[1:] == res[:-1] else res


def pts(a, b, ax=None):
    a.plot([0, 2], [0, 4]) if ax is None else a.plot([1, 2], [0, 4])
    b.plot([1, 5], [1, 5])


def more(ax, **kw):
    ax.plot([1, 10], [1, 10], **kw)


print("lazy scalex False other read first", lazy(pts, lambda f, a, b: more(b, scalex=False),
                                                 lambda a, b, c: (b.get_xlim, a.get_xlim)))
print("lazy scalex False read first", lazy(pts, lambda f, a, b: more(b, scalex=False),
                                           lambda a, b, c: (a.get_xlim, b.get_xlim)))
print("lazy both off", lazy(lambda a, b: (pts(a, b), b.set_xlim(-2, 3)), lambda f, a, b: more(b),
                            lambda a, b, c: (b.get_xlim, a.get_xlim, lambda: "%s %s" % (a.get_autoscalex_on(), b.get_autoscalex_on()))))
print("lazy reader's margins", lazy(lambda a, b: (pts(a, b), b.autoscale(True, tight=True)), lambda f, a, b: more(a),
                                    lambda a, b, c: (b.get_xlim, a.get_xlim)))
print("lazy reader's sticky edges", lazy(lambda a, b: (a.bar([0, 2], [2, 4]), b.bar([1, 5], [1, 5])),
                                         lambda f, a, b: (setattr(a, "use_sticky_edges", False), b.bar([1, 10], [1, 10])),
                                         lambda a, b, c: (b.get_ylim, a.get_ylim), sharey=True))
pts1 = lambda a, b: pts(a, b, 1)
print("lazy other inverted read first", lazy(pts1, lambda f, a, b: (b.invert_xaxis(), more(b)),
                                             lambda a, b, c: (a.get_xlim, b.get_xlim)))
print("lazy other inverted other read first", lazy(pts1, lambda f, a, b: (b.invert_xaxis(), more(b)),
                                                   lambda a, b, c: (b.get_xlim, a.get_xlim)))
print("lazy joining other", lazy(pts1, lambda f, a, b: (f.add_subplot(3, 1, 3, sharex=b), more(b))[0],
                                 lambda a, b, c: (a.get_xlim, b.get_xlim, c.get_xlim)))
print("lazy inverted", lazy(pts1, lambda f, a, b: (a.invert_xaxis(), more(b)), lambda a, b, c: (b.get_xlim, a.get_xlim)))
print("lazy log", lazy(pts1, lambda f, a, b: (a.set_xscale("log"), more(b)), lambda a, b, c: (b.get_xlim, a.get_xlim)))
print("lazy joining", lazy(pts1, lambda f, a, b: (f.add_subplot(3, 1, 3, sharex=a), more(b))[0],
                           lambda a, b, c: (b.get_xlim, a.get_xlim, c.get_xlim)))
print("lazy other log", lazy(pts1, lambda f, a, b: (b.set_xscale("log"), more(b)), lambda a, b, c: (a.get_xlim, b.get_xlim)))


# the final review of #4198 (Matplotlib 3.11.1's values): both Axes' autoscaling off keeps the limits shared; setting
# the scale an axis has reads nothing; an Axes joining with data not yet read autoscales the view again; set_xlim(auto=
# True) autoscales the Axes sharing it again; clearing an Axes takes the flag of the one it joined
def pts2(a, b):
    a.plot([1, 2], [1, 2])
    b.plot([1, 5], [1, 5])


both = lambda a, b: (pts2(a, b), b.set_xlim(1, 4))
ba = lambda a, b, c: (b.get_xlim, a.get_xlim)
print("lazy both off inverted", lazy(both, lambda f, a, b: a.invert_xaxis(), ba))
print("lazy both off ticks", lazy(both, lambda f, a, b: a.set_xticks([1, 8]), ba))
print("lazy both off log", lazy(both, lambda f, a, b: a.set_xscale("log"), ba))
print("lazy both off joining", lazy(both, lambda f, a, b: (f.add_subplot(3, 1, 3, sharex=a), b.plot([1, 20], [1, 20]))[0],
                                    lambda a, b, c: (b.get_xlim, a.get_xlim, c.get_xlim)))
print("lazy same scale", lazy(pts2, lambda f, a, b: (more(b), b.set_xscale("linear"), b.plot([1, 20], [1, 20])),
                              lambda a, b, c: (a.get_xlim, b.get_xlim)))


def join(f, a, b, off=False):
    c = f.add_subplot(3, 1, 3)
    c.plot([1, 25], [1, 25])
    if off:
        c.autoscale(False, axis="x")
    c.sharex(b)
    if off:
        b.plot([1, 20], [1, 20])
    return c


bac = lambda a, b, c: (b.get_xlim, a.get_xlim, c.get_xlim)
print("lazy joined with data", lazy(pts2, join, bac))
print("lazy joined with data off", lazy(pts2, lambda f, a, b: join(f, a, b, True), bac))
print("lazy set_xlim auto", lazy(pts2, lambda f, a, b: (b.set_xlim(1, 8, auto=True), b.plot([1, 20], [1, 20])),
                                 lambda a, b, c: (a.get_xlim, b.get_xlim)))
print("lazy other cleared", lazy(pts2, lambda f, a, b: (b.clear(), b.plot([1, 20], [1, 20])),
                                 lambda a, b, c: (b.get_xlim, a.get_xlim)))


def drawn_inverted(off, axis="x"):
    # (Codex on #7085's master merge: the Axes still autoscaling a shared view another holds (axis('tight') or
    # autoscale off) inverts it after its own data came: Matplotlib's set_inverted reads the view first, so it is
    # autoscaled with that data and then turned, for both)
    f, (a, b) = plt.subplots(2, sharex=axis == "x", sharey=axis == "y")
    a.plot([1, 5], [1, 5])
    a.axis("tight") if off == "tight" else a.autoscale(False)
    b.plot([1, 10], [1, 10])
    b.invert_xaxis() if axis == "x" else b.invert_yaxis()
    f.canvas.draw()
    lim = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
    return tuple(tuple(round(float(v), 6) for v in lim(ax)) for ax in (a, b))


print("lazy tight other inverted drawn", drawn_inverted("tight"))
print("lazy tight other inverted drawn y", drawn_inverted("tight", "y"))
print("lazy off other inverted drawn", drawn_inverted("off"))


def tight_after(opt, axis, then, more=""):
    # (Codex on #7085 at its master merge: a held by axis(opt), b then tightened after inverting (both keep one
    # direction), or tightened and autoscaling again (new data, by b, a third Axes, after fixed ticks or a log scale,
    # autoscales the view again); Matplotlib 3.11.1's values)
    fig = plt.figure()
    a = fig.add_subplot(3, 1, 1)
    kw = {"share" + axis: a}
    b = fig.add_subplot(3, 1, 2, **kw)
    lim = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
    a.plot([1, 5], [1, 5])
    a.axis(opt)
    b.plot([1, 10], [1, 10])
    if then == "inverted":
        b.invert_xaxis() if axis == "x" else b.invert_yaxis()
        b.axis("tight")
        fig.canvas.draw()
        out = (r(lim(a)), r(lim(b)))
    else:
        b.axis("tight")
        b.autoscale(True)
        fig.canvas.draw()
        if more == "sibling":
            fig.add_subplot(3, 1, 3, **kw).plot([1, 20], [1, 20])
        else:
            if more == "ticks":
                (b.set_xticks if axis == "x" else b.set_yticks)([1, 8])
            elif more == "log":
                (b.set_xscale if axis == "x" else b.set_yscale)("log")
            b.plot([1, 20], [1, 20])
        out = (r(lim(b)), r(lim(a)))
    plt.close(fig)
    return out


for then, more in (("inverted", ""), ("autoscaled", ""), ("autoscaled", "sibling"), ("autoscaled", "ticks"),
                   ("autoscaled", "log")):
    for axis in ("x", "y"):
        res = [tight_after(opt, axis, then, more) for opt in ("tight", "image", "scaled")]
        print("tight after", then, more or "-", "share" + axis, res[0] if res[1:] == res[:-1] else res)


def set_then_autoscale(axis, how, order, emit=True):
    # (Codex on #7085: limits set on a (set_xlim, with or without emit, or axis('square')), then b autoscaling again
    # and plotted through 20: the view stays until an Axes autoscaling reads it, as Matplotlib's; drawn or read by a
    # first, the set limits stay, read by b first, both autoscale; Matplotlib 3.11.1's values and flags)
    fig = plt.figure()
    a = fig.add_subplot(3, 1, 1)
    b = fig.add_subplot(3, 1, 2, **{"share" + axis: a})
    lim = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
    a.plot([1, 5], [1, 5])
    if how == "set":
        (a.set_xlim if axis == "x" else a.set_ylim)(0, 12, emit=emit)
    else:
        a.axis("square")
    b.autoscale(True)
    b.plot([1, 20], [1, 20])
    if order == "drawn":
        fig.canvas.draw()
    first, second = (b, a) if order == "b first" else (a, b)
    out = (r(lim(first)), r(lim(second)))
    flags = tuple(ax.get_autoscalex_on() if axis == "x" else ax.get_autoscaley_on() for ax in (a, b))
    plt.close(fig)
    return out, flags


for how in ("set", "square"):
    for order in ("drawn", "a first", "b first"):
        for axis in ("x", "y"):
            print("autoscale after", how, order, "share" + axis, *set_then_autoscale(axis, how, order))
for order in ("drawn", "a first", "b first"):
    print("autoscale after set emit False", order, *set_then_autoscale("x", "set", order, False))


def one_bound(bound, axis, mode=None, order="drawn", auto=False):
    # (Codex on #7085: one bound set (left=/right=, bottom=/top=) takes the other from the view autoscaled first with
    # the data plotted since, as Matplotlib's _set_lim reads viewLim; data plotted after it doesn't move either bound.
    # Unshared, and shared with a held by axis('tight'/'image'/'scaled') or set limits, drawn or read in either order;
    # and set_xlim(auto=True/None) passing on, or not, its flag to an Axes sharing the axis whose limits were set;
    # Matplotlib 3.11.1's values)
    setlim = (lambda ax: ax.set_xlim) if axis == "x" else (lambda ax: ax.set_ylim)
    lim = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
    kw = {("left" if axis == "x" else "bottom") if bound == "low" else ("right" if axis == "x" else "top"):
          0 if bound == "low" else 25}
    fig = plt.figure()
    a = fig.add_subplot(2, 1, 1)
    if mode is None:
        a.plot([1, 5], [1, 5])
        a.plot([1, 10], [1, 10])
        setlim(a)(**kw)
        a.plot([1, 20], [1, 20])
        out = r(lim(a))
    else:
        b = fig.add_subplot(2, 1, 2, **{"share" + axis: a})
        a.plot([1, 5], [1, 5])
        a.axis(mode) if mode != "set" else setlim(a)(0, 12)
        if order != "plot after":
            b.plot([1, 20], [1, 20])
        if auto is not False:
            setlim(b)(**kw, auto=auto)
            b.plot([1, 30], [1, 30])
        else:
            setlim(b)(**kw)
        if order == "plot after":
            b.plot([1, 20], [1, 20])
        if order in ("drawn", "plot after"):
            fig.canvas.draw()
        first, second = (b, a) if order == "b first" else (a, b)
        out = (r(lim(first)), r(lim(second)))
    plt.close(fig)
    return out


for axis in ("x", "y"):
    for bound in ("low", "high"):
        print("one bound", bound, "unshared", axis, one_bound(bound, axis))
        for mode in ("tight", "image", "scaled", "set"):
            for order in ("drawn", "a first", "b first", "plot after"):
                print("one bound", bound, mode, order, "share" + axis, one_bound(bound, axis, mode, order))
    for mode in ("tight", "set"):
        for auto in (True, None):
            print("one bound auto", auto, mode, "share" + axis, one_bound("low", axis, mode, "a first", auto))

# ticks set on a pie are drawn (its frame still off), whether or not 'off' and 'on' come before or after (#4176)
def custom_labels(*calls):
    import io
    fig, ax = plt.subplots()
    ax.pie([1, 2])
    for c in calls:
        c(ax)
    buf = io.StringIO()
    with matplotlib.rc_context({"svg.fonttype": "none"}):
        fig.savefig(buf, format="svg")
    plt.close(fig)
    return buf.getvalue().count(">custom<")


xt = lambda ax: ax.set_xticks([0], ["custom"])
print("pie set_xticks", custom_labels(xt))
print("pie off set_xticks on", custom_labels(lambda ax: ax.axis("off"), xt, lambda ax: ax.axis("on")))
print("pie set_xticks off on", custom_labels(xt, lambda ax: ax.axis("off"), lambda ax: ax.axis("on")))


# a pie after axis('off') stays off until 'on'
off = lambda ax: ax.axis("off")
on = lambda ax: ax.axis("on")
xt0 = lambda ax: ax.set_xticks([0], ["custom"])


def custom_after(before, *calls, frame=False, size=None, text=">custom<"):
    import io
    fig, ax = plt.subplots(figsize=size)
    for c in before:
        c(ax)
    ax.pie([1, 2], frame=frame)
    for c in calls:
        c(ax)
    buf = io.StringIO()
    with matplotlib.rc_context({"svg.fonttype": "none", "svg.hashsalt": "pie"}):
        fig.savefig(buf, format="svg")
    plt.close(fig)
    return buf.getvalue() if text is None else buf.getvalue().count(text)


print("off pie set_xticks", custom_after([off], xt0))
print("off pie set_xticks on", custom_after([off], xt0, on))
# frame=True keeps the ticks set before, the limits autoscaled
fig, ax = plt.subplots()
ax.set_xticks([0])
ax.set_yticks([0.5])
ax.pie([1, 2], frame=True)
# (the limits to 3 places: the wedges here are polygons, reaching y = +-1 within 1e-5)
print("pie frame=True", [float(t) for t in ax.get_xticks()], [float(t) for t in ax.get_yticks()],
      tuple(round(float(v), 3) for v in ax.axis()))
plt.close(fig)
# clearing a pie on a shared x axis: the sibling's ticks automatic again, as after clearing ticks set
for lead in (True, False):
    fig, (a, b) = plt.subplots(1, 2, sharex=True)
    x, y = (a, b) if lead else (b, a)
    x.pie([1, 2])
    x.cla()
    x.set_xlim(-1, 1)
    print("shared pie cla", "lead" if lead else "follower", [float(t) for t in y.get_xticks()])
    plt.close(fig)
# minor ticks set on a pie are drawn
print("pie minor labels", custom_after([], lambda ax: ax.set_xticks([0.25], ["minorX"], minor=True),
                                       lambda ax: ax.set_yticks([0.75], ["minorY"], minor=True), text=None).count(">minor"))
# a tick set outside the view leaves the pie as it was
import re
# (the paths drawn: an empty one draws nothing)
paths = lambda *calls: [d for d in re.findall(r' d="([^"]*)"', custom_after(
    [], *calls, lambda ax: ax.set_xlim(-1, 1), size=(4, 3), text=None)) if d]
print("pie tick outside the view", paths() == paths(lambda ax: ax.set_xticks([2], ["custom"])))
# tight_layout counts the minor labels drawn, a pie's or a plot's
for pie in (True, False):
    fig, ax = plt.subplots(figsize=(3, 2))
    ax.pie([1, 2]) if pie else ax.plot([0, 1])
    ax.set_xticks([0], ["layoutX"], rotation=90)
    ax.set_yticks([0.6], ["layoutY" * 3], minor=True)
    fig.tight_layout()
    print("tight_layout minor", "pie" if pie else "plot", round(ax.get_position(original=True).x0, 4))
    plt.close(fig)
# pies on shared subplots: each pie's limits 1.25 either side of its center, set on every Axes sharing the axis, as
# matplotlib's (a later pie's ticks emptied without dropping an earlier pie's limits)
lims = lambda axs: " ".join("%s%s" % (tuple(round(float(v), 3) for v in ax.get_xlim()),
                                       tuple(round(float(v), 3) for v in ax.get_ylim())) for axs_ in [axs] for ax in axs_)
for share in ({"sharex": True}, {"sharey": True}, {"sharex": True, "sharey": True}):
    for shape in ((1, 2), (2, 2)):
        for center in ((0, 0), (2, -1), (3, 0)):
            fig, axs = plt.subplots(*shape, **share)
            axs = list(getattr(axs, "flat", axs))
            for ax in axs:
                ax.pie([1, 1], center=center)
            print("shared pies", ",".join(sorted(share)), "%dx%d" % shape, center, lims(axs))
            plt.close(fig)
for share in ({"sharex": True}, {"sharey": True}):
    # a pie on only one subplot, the other plotted on, before or after
    for first in (True, False):
        fig, (a, b) = plt.subplots(1, 2, **share)
        if first:
            a.pie([1, 2])
            b.plot([0, 3], [0, 3])
        else:
            b.plot([0, 3], [0, 3])
            a.pie([1, 2])
        print("shared one pie", ",".join(sorted(share)), "pie first" if first else "plot first", lims([a, b]))
        plt.close(fig)
    # frame=True on shared pies: the limits autoscaled over both
    fig, (a, b) = plt.subplots(1, 2, **share)
    a.pie([1, 1], frame=True)
    b.pie([1, 1], frame=True, center=(2, 2))
    print("shared pies frame=True", ",".join(sorted(share)), lims([a, b]))
    plt.close(fig)
# a pie's limits stop autoscaling, frame=True's don't
for frame in (False, True):
    fig, ax = plt.subplots()
    ax.pie([1, 2], frame=frame)
    print("pie autoscale on", "frame=True" if frame else "frame=False", ax.get_autoscalex_on(), ax.get_autoscaley_on())
    plt.close(fig)
# frame=True leaves the axes on: its automatic tick labels drawn, and a tick set after it
print("pie frame=True axes on", tick_labels(lambda ax: ax.pie([1, 2], frame=True)) > 0,
      custom_after([], xt0, frame=True), tick_labels(lambda ax: ax.pie([1, 2])))
