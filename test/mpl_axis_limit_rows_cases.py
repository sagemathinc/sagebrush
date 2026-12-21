# Two axis-limit behaviours Sagebrush's master got wrong, a line per case: (1) a 3-D Axes' axis(), which takes and
# returns six limits, z's too, as numpy floats (#6859); (2) an empty axis inverted and then made logarithmic, whose
# view the inversion set and the scale keeps (#14767). Each case names its issue, or the review item it answers.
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


# Codex HOLD #19326 item 1 (with autoscale(False) as on master): autoscale_view() applied before autoscaling goes off
def item1():
    _, a = plt.subplots()
    a.plot([0, 5], [0, 5])
    a.autoscale_view()
    a.autoscale(False)
    return lims(a.axis())
show("HOLD item 1", item1)
# Codex HOLD #19326 item 2: a scatter after a plot, then autoscaling off
def item2():
    _, a = plt.subplots()
    a.plot([0, 5], [0, 5])
    a.scatter([2, 4], [2, 4])
    a.autoscale(False)
    return lims(a.axis())
show("HOLD item 2", item2)
# Codex HOLD #19326 item 3: Axes.axis, which a 3-D Axes inherits, pickles
import pickle
from mpl_toolkits.mplot3d import Axes3D
show("HOLD item 3 3-D", lambda: pickle.loads(pickle.dumps(Axes3D.axis)) is Axes3D.axis)
show("HOLD item 3 2-D", lambda: pickle.loads(pickle.dumps(plt.Axes.axis)) is plt.Axes.axis)
# Codex HOLD #19326 item 9: empty plotted data is not the untouched view
def item9(a_="x", s="log", data=([], [])):
    _, a = plt.subplots()
    a.plot(*data)
    getattr(a, "invert_%saxis" % a_)()
    getattr(a, "set_%sscale" % a_)(s)
    return lims(getattr(a, "get_%slim" % a_)())
show("HOLD item 9", item9)
show("HOLD item 9 y", lambda: item9("y"))
show("HOLD item 9 logit", lambda: item9(s="logit"))
show("HOLD item 9 nan data", lambda: item9(data=([float("nan")], [1.0])))
def item9b():
    _, a = plt.subplots()
    a.plot([], [])
    a.invert_xaxis()
    a.set_xscale("log")
    a.plot([1, 100], [1, 100])
    return lims(a.get_xlim())
show("HOLD item 9 then data", item9b)
# Codex HOLD #19326 item 10: 3-D 'auto' and 'tight' keep a decreasing axis decreasing
for s in ("auto", "tight"):
    show("HOLD item 10 z %s" % s, lambda: (lambda a: (a.set_zlim(7, 6), lims(a.axis(s)))[-1])(ax3()))
    show("HOLD item 10 x data %s" % s, lambda: (lambda a: (a.set_xlim(1, 0), lims(a.axis(s)), a.get_autoscalex_on())[1:])(ax3(True)))
# Codex HOLD #19326 item 11: 3-D 'auto' and 'tight' with limit keywords refused
for s in ("auto", "tight"):
    show("HOLD item 11 %s zmax" % s, lambda: lims(ax3().axis(s, zmax=7)))
    show("HOLD item 11 %s xmin" % s, lambda: lims(ax3().axis(s, xmin=7)))
show("HOLD item 11 2-D tight ymax", lambda: lims(plt.subplots()[1].axis("tight", ymax=7)))
# Codex HOLD #19326 item 12: text limits refused, a (6, 1) array taken
show("HOLD item 12 zmin text", lambda: lims(ax3().axis(zmin="3", zmax="6")))
show("HOLD item 12 list text", lambda: lims(ax3().axis(["0", "1", "2", "3", "4", "5"])))
show("HOLD item 12 set_zlim text", lambda: lims(ax3().set_zlim("3", "6")))
show("HOLD item 12 (6, 1)", lambda: lims(ax3().axis(np.arange(6).reshape(6, 1))))
show("HOLD item 12 (2, 3)", lambda: lims(ax3().axis(np.arange(6).reshape(2, 3))))
show("HOLD item 12 set_zlim arrays", lambda: lims(ax3().set_zlim(np.array([3]), np.array([6]))))
# Codex HOLD #19326 item 13: Axes.axis called on a 3-D Axes
show("HOLD item 13", lambda: lims(plt.Axes.axis(ax3(), range(6))))
show("HOLD item 13 no argument", lambda: lims(plt.Axes.axis(ax3())))
# Codex HOLD #19326 item 14: 3-D autoscaling with axes.autolimit_mode 'round_numbers'
def item14(how):
    with matplotlib.rc_context({"axes.autolimit_mode": "round_numbers"}):
        a = ax3()
        a.auto_scale_xyz([0, 3], [1, 6], [1.1, 2.3])
        if how == "auto":
            return lims(a.axis("auto"))
        if how == "tight":
            return lims(a.axis("tight"))
        return [round(float(v), 6) for v in a.get_w_lims()]
show("HOLD item 14 auto", lambda: item14("auto"))
show("HOLD item 14 auto_scale_xyz", lambda: item14(None))
show("HOLD item 14 tight", lambda: item14("tight"))


# Codex HOLD #19326 r2: 'round_numbers' rounds only to the ticks the axis locates itself; ticks set round nothing
def r2(axis="x", ticks=(0, 1, 2, 3), how="view", clear=False, z=None):
    with matplotlib.rc_context({"axes.autolimit_mode": "round_numbers"}):
        a = ax3()
        X, Y = np.meshgrid([0.0, 3.0], [1.0, 6.0])
        a.plot_surface(X, Y, X + 1 if z is None else z(X))
        getattr(a, "set_%sticks" % axis)(list(ticks))
        if clear:
            from matplotlib.ticker import AutoLocator
            getattr(a, "%saxis" % axis).set_major_locator(AutoLocator())
        if how == "view":
            a.autoscale_view()
            return lims(a.axis())
        return lims(a.axis("auto"))
show("HOLD r2 example", lambda: r2())
show("HOLD r2 axis auto", lambda: r2(how="auto"))
show("HOLD r2 y", lambda: r2("y", (1, 2, 4, 6)))
show("HOLD r2 y auto", lambda: r2("y", (1, 2, 4, 6), "auto"))
show("HOLD r2 z", lambda: r2("z", (1, 2.5, 4)))
show("HOLD r2 z auto", lambda: r2("z", (1, 2.5, 4), "auto"))
show("HOLD r2 wider ticks", lambda: r2("x", (-5, 0, 10)))
show("HOLD r2 wider ticks auto", lambda: r2("x", (-5, 0, 10), "auto"))
show("HOLD r2 z rounded data", lambda: r2("z", (1.1, 1.5, 2.3), z=lambda X: 1.1 + 0.4 * X))
show("HOLD r2 z rounded data auto", lambda: r2("z", (1.1, 1.5, 2.3), "auto", z=lambda X: 1.1 + 0.4 * X))
show("HOLD r2 x ticks, z rounded data", lambda: r2("x", (0, 1, 2, 3), z=lambda X: 1.1 + 0.4 * X))
