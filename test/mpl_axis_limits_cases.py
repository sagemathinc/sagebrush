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
