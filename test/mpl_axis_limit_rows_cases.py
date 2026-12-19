# Three axis-limit behaviours Sagebrush's master got wrong, a line per case: (1) a 3-D Axes' axis(), which takes and
# returns six limits, z's too, as numpy floats (#6859); (2) autoscale(False), which keeps the view as it was last read,
# not with the data whose autoscale request is still pending (#7354); (3) an empty axis inverted and then made
# logarithmic, whose view the inversion set and the scale keeps (#14767). Each case names its issue.
# test/mpl-axis-limit-rows.test.ts compares the output with Matplotlib 3.11.1's.
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

warnings.simplefilter("ignore")


def lims(t):
    return "(%s) %s" % (", ".join(repr(round(float(v), 6)) for v in t), sorted({type(v).__name__ for v in t}))


def show(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


def ax3(data=False):
    ax = plt.figure().add_subplot(projection="3d")
    if data:
        X, Y = np.meshgrid([0.0, 2.0], [1.0, 5.0])
        ax.plot_surface(X, Y, 3 + X / 2)
    return ax


# #6859: axis() with no arguments, six limits as numpy floats
show("6859 axis()", lambda: lims(ax3().axis()))
show("6859 axis() data", lambda: lims(ax3(True).axis()))
# #6859: a 6-list sets all three axes, autoscaling off
def six():
    ax = ax3()
    r = ax.axis([2, 3, 4, 5, 6, 7])
    return lims(r), [round(float(v), 6) for v in ax.get_zlim()], ax.get_autoscalex_on(), ax.get_autoscalez_on()
show("6859 axis(6-list)", six)
# #6859: a tuple and an array of six
show("6859 axis(tuple)", lambda: lims(ax3(True).axis((0, 1, 0, 1, 0, 1))))
show("6859 axis(array)", lambda: lims(ax3(True).axis(np.arange(6.0))))
# #6859: xmin= and zmax= keywords
show("6859 axis(xmin, zmax)", lambda: lims(ax3(True).axis(xmin=1, zmax=9)))
# #6859: a 4-list refused with Matplotlib's error
show("6859 axis(4-list)", lambda: lims(ax3().axis([1, 2, 3, 4])))
show("6859 axis(wmin)", lambda: lims(ax3().axis(wmin=1)))
# #6859: the strings and bools Matplotlib takes on a 3-D Axes
for arg in ("off", "on", "tight", "auto", True, False):
    show("6859 axis(%r)" % (arg,), lambda: lims(ax3(True).axis(arg)))
# #6859: 'tight' turns autoscaling off, 'auto' on again; then more data
def tight_then_data():
    ax = ax3(True)
    ax.axis("tight")
    off = (ax.get_autoscalex_on(), ax.get_autoscaley_on(), ax.get_autoscalez_on())
    X, Y = np.meshgrid([0.0, 4.0], [0.0, 1.0])
    ax.plot_surface(X, Y, X)
    kept = lims(ax.axis())
    ax.axis("auto")
    return off, kept, lims(ax.axis()), ax.get_autoscalez_on()
show("6859 axis('tight') then data, 'auto'", tight_then_data)
# #6859: a 2-D Axes still four
show("6859 2-D axis()", lambda: lims(plt.subplots()[1].axis()))
show("6859 2-D axis(6-list)", lambda: lims(plt.subplots()[1].axis([1, 2, 3, 4, 5, 6])))


# #7354: the issue's example, x shared, one Axes' limits set apart (emit=False), then data, then autoscale(False)
def shared(axis="x", read=True):
    _, (a, b) = plt.subplots(2, sharex=True)
    b.plot([0, 5], [0, 5])
    if read:
        b.get_xlim()
    a.set_xlim(1, 2, emit=False)
    b.plot([1, 10], [1, 5])
    b.autoscale(False, axis=axis)
    return lims(b.get_xlim()), lims(b.get_ylim()), lims(a.get_xlim())
show("7354 issue", shared)
show("7354 shared y off", lambda: shared("y"))
show("7354 shared both off", lambda: shared("both"))
show("7354 shared never read", lambda: shared("x", False))


# #7354: no sharing; the autoscale pending (data since the last read) or already applied (read after the data)
def single(axis, read_before, read_after):
    _, ax = plt.subplots()
    ax.plot([0, 5], [0, 5])
    if read_before:
        ax.get_xlim()
    ax.plot([1, 10], [1, 10])
    if read_after:
        ax.get_ylim()
    ax.autoscale(False, axis=axis)
    ax.plot([-20, 20], [-20, 20])
    return lims(ax.get_xlim()), lims(ax.get_ylim())
for axis in ("x", "y", "both"):
    show("7354 pending %s" % axis, lambda: single(axis, True, False))
    show("7354 applied %s" % axis, lambda: single(axis, True, True))
    show("7354 never read %s" % axis, lambda: single(axis, False, False))
# #7354: sharey, the other Axes plotting the pending data
def sharey():
    _, (a, b) = plt.subplots(1, 2, sharey=True)
    a.plot([0, 1], [0, 1])
    a.get_ylim()
    b.plot([0, 1], [0, 8])
    a.autoscale(False, axis="y")
    return lims(a.get_ylim()), lims(b.get_ylim())
show("7354 sharey other's data", sharey)


# #14767: the issue's example, and its neighbours
def scale(first, a="x", s="log", data=False):
    _, b = plt.subplots()
    if data:
        b.plot([1, 100], [1, 100])
    for step in first:
        if step == "invert":
            getattr(b, "invert_%saxis" % a)()
        elif step == "read":
            b.get_xlim()
        else:
            getattr(b, "set_%sscale" % a)(s)
    return lims(b.get_xlim()), lims(b.get_ylim()), bool(b.xaxis_inverted()), bool(b.yaxis_inverted())
show("14767 issue", lambda: tuple(round(float(x), 4) for x in (lambda b: (b.invert_xaxis(), b.set_xscale("log"), b.get_xlim())[2])(plt.subplots()[1])))
show("14767 invert log", lambda: scale(["invert", "scale"]))
show("14767 log invert", lambda: scale(["scale", "invert"]))
show("14767 invert read log", lambda: scale(["invert", "read", "scale"]))
show("14767 y invert log", lambda: scale(["invert", "scale"], "y"))
show("14767 y log invert", lambda: scale(["scale", "invert"], "y"))
show("14767 invert symlog", lambda: scale(["invert", "scale"], s="symlog"))
show("14767 invert logit", lambda: scale(["invert", "scale"], s="logit"))
show("14767 data invert log", lambda: scale(["invert", "scale"], data=True))
show("14767 data log invert", lambda: scale(["scale", "invert"], data=True))
def later():
    _, b = plt.subplots()
    b.invert_xaxis()
    b.set_xscale("log")
    b.plot([1, 100], [1, 100])
    return lims(b.get_xlim())
show("14767 invert log then data", later)
