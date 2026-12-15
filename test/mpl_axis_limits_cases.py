# Axes.axis and pyplot.axis as Matplotlib's: the (xmin, xmax, ymin, ymax) limits returned, for no argument, a list
# of four, the keyword form, the string options and a bool; the errors for a list of another length, an unknown
# string and an unknown keyword. test/mpl-axis-limits.test.ts compares the output with Matplotlib's.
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


# the Axes whose autoscaling is off read first: the shared view as it was, not autoscaled yet, for both (#4135)
def shared_off_read_first():
    fig, (a, b) = plt.subplots(2, sharex=True)
    a.plot([0, 2], [0, 4])
    b.plot([1, 5], [1, 5])
    a.autoscale(False, axis="x")
    b.plot([1, 10], [1, 5])
    out = (r(a.get_xlim()), r(b.get_xlim()))
    plt.close(fig)
    return out


print("shared autoscale off read first", shared_off_read_first())


# the stale shared view (#7082 review): reads that work it out (a draw, tick labels, sharex, a tick query through the
# first Axes, an SVG), views set before the data (ticks, an image), autoscaling turned off on both, y off then x,
# a cleared Axes, empty and all-NaN data on the other Axes
def stale(how, read_b=False):
    fig, (a, b) = plt.subplots(2, sharex=True)
    try:
        out = how(fig, a, b)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    out = (out, r(a.get_xlim()), r(b.get_xlim())) if not read_b else (out, r(b.get_xlim()), r(a.get_xlim()))
    plt.close("all")
    return out


def pl(ax, xs):
    ax.plot(xs, xs)


def ticks_svg(how):
    def f(fig, a, b):
        import io
        pl(a, [1, 5])
        a.get_xticks() if how == "ticks" else fig.savefig(io.StringIO(), format="svg")
        pl(b, [2, 10])
        a.autoscale(False, axis="x")
    return f


def joined():
    fig, (a, b) = plt.subplots(2)
    pl(a, [1, 5])
    b.sharex(a)
    a.autoscale(False, axis="x")
    out = (r(a.get_xlim()), r(b.get_xlim()))
    plt.close(fig)
    return out


def held_then(xs):
    def f(fig, a, b):
        pl(a, [1, 5])
        a.autoscale(False, axis="x")
        first = (r(a.get_xlim()), r(b.get_xlim()))
        b.plot(xs, [1] * len(xs))
        return first
    return f


print("stale drawn", stale(lambda fig, a, b: (pl(a, [1, 5]), fig.canvas.draw(), a.autoscale(False, axis="x"))[3:]))
print("stale sharex after data", joined())
print("stale xticks set", stale(lambda fig, a, b: (a.set_xticks([-0.25, 5.25]), a.plot([0, 5], [0, 1]), a.autoscale(False, axis="x"))[3:]))
print("stale image", stale(lambda fig, a, b: (a.imshow([[0, 1], [1, 0]], extent=[1, 5, 1, 5]), pl(b, [1, 5]), a.autoscale(False, axis="x"))[3:]))
print("stale ticklabels", stale(lambda fig, a, b: (pl(a, [1, 5]), a.get_xticklabels(), a.autoscale(False, axis="x"))[3:]))
print("stale ticks through the first", stale(lambda fig, a, b: (pl(a, [1, 5]), pl(b, [2, 10]), b.autoscale(False, axis="x"), tuple(float(v) for v in b.get_xticks()))[3], True))
print("stale ticks then data", stale(ticks_svg("ticks")))
print("stale svg then data", stale(ticks_svg("svg")))
print("stale both off", stale(lambda fig, a, b: (pl(a, [1, 5]), pl(b, [2, 10]), a.autoscale(False, axis="x"), b.autoscale(False, axis="x"))[4:]))
print("stale both off, read between", stale(lambda fig, a, b: (pl(a, [1, 5]), a.autoscale(False, axis="x"), a.get_xlim(), b.get_xlim(), pl(b, [2, 10]), b.autoscale(False, axis="x"))[6:]))
print("stale y off then x", stale(lambda fig, a, b: (pl(a, [1, 5]), a.autoscale(False, axis="y"), a.autoscale(False, axis="x"))[3:]))
print("stale cleared", stale(lambda fig, a, b: (pl(a, [1, 5]), a.get_xlim(), a.clear(), pl(b, [8, 12]), a.autoscale(False, axis="x"))[5:]))
print("stale empty on the other", stale(held_then([])))
print("stale NaN on the other", stale(held_then([float("nan")] * 2)))
# (round 2) the other Axes' autoscaling off: a draw and a minor tick query settle the view autoscaled, by the first
# Axes; a y tick query reads the other Axes' view, and leaves the shared x as it is
print("stale other off, drawn", stale(lambda fig, a, b: (pl(a, [1, 5]), b.autoscale(False, axis="x"), fig.canvas.draw())[3:], True))
print("stale other off, minor ticks", stale(lambda fig, a, b: (pl(a, [1, 5]), b.autoscale(False, axis="x"), list(b.get_xticks(minor=True)))[2], True))
print("stale other off, y ticks", stale(lambda fig, a, b: (pl(a, [1, 5]), b.autoscale(False, axis="x"), b.get_yticks())[3:], True))
print("stale other off, y tick labels", stale(lambda fig, a, b: (pl(a, [1, 5]), b.autoscale(False, axis="x"), b.get_yticklabels())[3:], True))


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


# (#7082 review 3: what reads the view (an inversion or a scale change of the other axis, tick labels set, the bounds a
# reference line reads) leaves no stale view behind, so autoscale(False) then keeps the view the data gave)
def kept_after(share, op):
    fig, (a, b) = plt.subplots(2, **{share: True})
    a.plot([1, 5], [1, 5])
    exec(op)
    ax = "x" if share == "sharex" else "y"
    a.autoscale(False, axis=ax)
    fig.canvas.draw()
    g = (lambda q: q.get_xlim()) if ax == "x" else (lambda q: q.get_ylim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for share, op in (("sharex", "a.invert_yaxis()"), ("sharex", "a.set_yscale('log')"), ("sharey", "a.invert_xaxis()"),
                  ("sharey", "a.set_xscale('log')"), ("sharex", "a.set_yticklabels([])"),
                  ("sharex", "a.set_xticklabels([])"), ("sharey", "b.set_yticklabels([])"),
                  ("sharex", "a.get_xlim(); a.axvline(10)"), ("sharex", "b.get_xlim(); b.axvline(10)"),
                  ("sharey", "a.get_ylim(); a.axhline(10)")):
    print("kept after", share, op, kept_after(share, op))


# (#7082 review 4: set_yticklabels reads the view only through an automatic major locator; labels on fixed ticks
# (set_yticks) leave a pending shared view to its next reader, which autoscales it; minor labels always read it)
def labels_after(first_plot, ticks, labels):
    fig, (a, b) = plt.subplots(2, sharex=True)
    if first_plot:
        b.plot([1, 5], [0, 1])
    if ticks:
        exec(ticks)
    b.autoscale(False, axis="x")
    a.plot([2, 10], [2, 10])
    exec(labels)
    fig.canvas.draw()
    out = (r(a.get_xlim()), r(b.get_xlim()))
    plt.close(fig)
    return out


for first_plot in (True, False):
    for ticks, labels in (("b.set_yticks([0, 1])", "b.set_yticklabels(['off', 'on'])"),
                          (None, "b.set_yticklabels(['off', 'on'])"),
                          ("b.set_xticks([2, 4])", "b.set_xticklabels(['p', 'q'])"),
                          (None, "b.set_xticklabels([])"),
                          ("b.set_yticks([0.5], minor=True)", "b.set_yticklabels(['m'], minor=True)")):
        print("labels after", first_plot, ticks, labels, labels_after(first_plot, ticks, labels))


# (#7082 review 5: with sharex and sharey both set, a tick query reads the view through the tick axis's first Axes,
# both its dimensions: the other axis's limits set apart with emit=False stay, an Axes whose autoscaling is off on
# the other axis takes the first one's autoscaled view)
def both_shared_apart(read, y_apart=False):
    fig, (a, b) = plt.subplots(2, sharex=True, sharey=True)
    a.plot([1, 5], [1, 5])
    fig.canvas.draw()
    if y_apart:
        a.set_ylim(1, 2, emit=False)
    else:
        a.set_xlim(1, 2, emit=False)
    b.plot([1, 5], [5, 1])
    exec(read)
    fig.canvas.draw()
    g = (lambda q: q.get_ylim()) if y_apart else (lambda q: q.get_xlim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for read in ("b.get_yticks()", "b.get_yticks(minor=True)", "b.get_yticklabels()", "b.get_yticklabels(minor=True)",
             "None"):
    print("both shared apart x", read, both_shared_apart(read))
for read in ("b.get_xticks()", "b.get_xticks(minor=True)", "b.get_xticklabels()", "b.get_xticklabels(minor=True)"):
    print("both shared apart y", read, both_shared_apart(read, True))


def both_shared_off(read, ax="x"):
    fig, (a, b) = plt.subplots(2, sharex=True, sharey=True)
    a.plot([2, 10], [2, 10])
    b.autoscale(False, axis=ax)
    exec(read)
    fig.canvas.draw()
    g = (lambda q: q.get_xlim()) if ax == "x" else (lambda q: q.get_ylim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for read in ("b.get_yticks()", "b.get_yticklabels()", "b.get_yticks(minor=True)"):
    print("both shared off x", read, both_shared_off(read))
print("both shared off y b.get_xticks()", both_shared_off("b.get_xticks()", "y"))


# (#7082 tests4 s0173: a stale shared axis read with no finite data in the group keeps its view, as matplotlib's
# autoscale_view returning early; autoscale(False) after then keeps it, on both Axes)
def no_data_kept(invert, share="sharey"):
    fig, (a, b) = plt.subplots(1, 2, **{share: True})
    y = share == "sharey"
    (b.set_xlim if y else b.set_ylim)(-3, 11)
    a.autoscale(True, axis="y" if y else "x")
    if invert:
        (a.invert_yaxis if y else a.invert_xaxis)()
    (b.set_ylim if y else b.set_xlim)(4, 12, emit=True)
    _ = (a.get_yticklabels if y else a.get_xticklabels)()
    a.autoscale(True, axis="both")
    (a.axhline if y else a.axvline)(7)
    a.autoscale(False, axis="y" if y else "x")
    g = (lambda q: q.get_ylim()) if y else (lambda q: q.get_xlim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for share in ("sharey", "sharex"):
    for invert in (True, False):
        print("no data kept", share, invert, no_data_kept(invert, share))


# (#7082 review 6: the first Axes' view is read for a tick query only through an automatic locator or formatter;
# fixed ticks with fixed labels (set_yticks(..., labels=...)) read this Axes' own view, which autoscales)
def fixed_ticks_read(ticks, read, ax="y"):
    o = "x" if ax == "y" else "y"
    fig, (a, b) = plt.subplots(2, sharex=True, sharey=True)
    a.plot(*(([1, 5], [0, 1]) if ax == "y" else ([0, 1], [1, 5])))
    if ticks:
        exec(ticks.replace("A", ax))
    a.autoscale(False, axis=o)
    b.plot(*(([6, 10], [1, 0]) if ax == "y" else ([1, 0], [6, 10])))
    exec(read.replace("A", ax))
    fig.canvas.draw()
    g = (lambda q: q.get_xlim()) if o == "x" else (lambda q: q.get_ylim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for ax in ("y", "x"):
    for ticks in ("b.set_Aticks([0, 1], labels=['off', 'on'])", "b.set_Aticks([0, 1])", None):
        for read in ("b.get_Aticklabels()", "b.get_Aticks(minor=True)", "b.get_Aticklabels(minor=True)"):
            print("fixed ticks read", ax, ticks, read, fixed_ticks_read(ticks, read, ax))


# (#7082 tests4 s0255: a shared axis autoscaled with no finite data from a view never set is -0.055 to 0.055 on
# every Axes sharing it, one set apart with emit=False too, as matplotlib's autoscale_view of the group)
def no_data_never_set(share, reads):
    fig, (a, b) = plt.subplots(1, 2, **{share: True})
    x = share == "sharex"
    (a.set_ylim if x else a.set_xlim)(1, 21)
    if reads:
        (a.get_xticks if x else a.get_yticks)(); (b.get_xlim if x else b.get_ylim)()
        (b.get_xticklabels if x else b.get_yticklabels)()
    (b.set_xlim if x else b.set_ylim)(4, 14, emit=False)
    if reads:
        (a.get_xticks if x else a.get_yticks)()
    a.autoscale(True, axis="both" if reads else ("x" if x else "y"))
    g = (lambda q: q.get_xlim()) if x else (lambda q: q.get_ylim())
    out = (r(g(a)), r(g(b)))
    plt.close(fig)
    return out


for share in ("sharex", "sharey"):
    for reads in (True, False):
        print("no data never set", share, reads, no_data_never_set(share, reads))


# (#7082 review 7: an empty shared axis inverted, or given a scale with its own default limits (log, logit), has a
# view set: an autoscale with no data keeps it (its direction, the scale's default limits), as matplotlib's
# autoscale_view returning early; symlog shares linear's, so it autoscales from nothing as a linear axis does)
def empty_configured(share, ops, draw_plot):
    import io
    fig, (a, b) = plt.subplots(1, 2, **{share: True})
    y = share == "sharey"
    for op in ops:
        exec(op.replace("A", "y" if y else "x"))
    b.autoscale(False)
    a.autoscale()
    g = (lambda q: q.get_ylim()) if y else (lambda q: q.get_xlim())
    if draw_plot:
        fig.canvas.draw()
        a.plot(*(([1, 2], [2, 10]) if y else ([2, 10], [1, 2])))
        fig.canvas.draw()
    # (inverted, then log: matplotlib keeps (1, 0), which its savefig refuses with an OverflowError (Sagebrush's
    # error there is a ValueError): the limits only)
    saved = None
    if ops[:2] != ("a.invert_Aaxis()", "a.set_Ascale('log')"):
        try:
            fig.savefig(io.StringIO(), format="svg")
            saved = "saved"
        except Exception as e:
            saved = type(e).__name__
    out = (r(g(a)), r(g(b)), saved)
    plt.close(fig)
    return out


for share in ("sharey", "sharex"):
    for ops, plots in ((("a.invert_Aaxis()",), (True, False)), (("a.set_Ascale('log')",), (True, False)),
                       (("a.set_Ascale('symlog')",), (False,)), (("a.set_Ascale('logit')",), (False,)),
                       (("a.invert_Aaxis()", "a.set_Ascale('log')"), (False,)),
                       (("a.set_Ascale('log')", "a.invert_Aaxis()"), (False,))):
        for draw_plot in plots:
            print("empty configured", share, ops, draw_plot, empty_configured(share, ops, draw_plot))
