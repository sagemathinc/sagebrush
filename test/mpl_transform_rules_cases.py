# (what transform= and clip_on= do beside the plain cases: each figure's limits, and the box of its red ink in pixels)
import io, warnings, matplotlib
matplotlib.use("Agg"); warnings.simplefilter("error")
import numpy as np, matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.patches import Polygon, Rectangle
from matplotlib.text import Text
from matplotlib.transforms import IdentityTransform, blended_transform_factory as blend
Z, R, BOX = [[0, 1], [1, 0]], dict(color="r", lw=5), [.2, .2, .6, .6]


def lims(*axes):
    return " ".join("%.4g" % v for a in axes for v in a.get_xlim() + a.get_ylim())


def ink(f, dpi=100):
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=dpi)
    b.seek(0)
    p = np.asarray(plt.imread(b))
    y, x = np.nonzero((p[:, :, 0] > .8) & (p[:, :, 1] < .3) & (p[:, :, 2] < .3))
    return " ".join(str(int(v)) for v in (x.min(), x.max(), y.min(), y.max())) if len(x) else "none"


def pic(name, draw, dpis=(100,), **kw):
    f = plt.figure(figsize=(4, 4), dpi=100, **kw)
    a = f.add_axes(BOX)
    a.set_xlim(0, 4)
    a.set_ylim(0, 4)
    try:
        draw(a)
    except (AttributeError, TypeError, NotImplementedError) as e:
        print("(refused)", end=" ")
    for dpi in dpis:
        print(name, "|", dpi, "|", ink(f, dpi))
    plt.close("all")


def over(a, x=(0, 4), scale="linear"):
    b = a.figure.add_axes(BOX, facecolor="none")
    b.set_xscale(scale)
    b.set_xlim(*x)
    b.set_ylim(0, 4)
    return b


def limits(name, draw):
    f, a = plt.subplots()
    draw(a)
    print(name, "|", lims(a))
    plt.close("all")


XY = [1, 2], [1, 2], Z
BANDS = [1, 10, 100], [1, 3], [[0, 1, 2], [0, 1, 2]]
RB = dict(levels=[0, 1, 2], colors=["red", "blue"])
for t in ("None", "IdentityTransform()", "a.transData", "a.transAxes"):
    pic("contourf, " + t, lambda a: a.contourf(*XY, colors="r", transform=eval(t)))
pic("contourf refused", lambda a: a.contourf(*XY, colors="r", transform="axes"))
pic("contourf, another's log axis", lambda a: a.contourf(*BANDS, **RB, transform=over(a, (1, 100), "log").transData))
pic("contourf, on a log axis, another's linear", lambda a: (a.set_xlim(1, 100), a.set_xscale("log"), a.contourf(*BANDS, **RB, transform=over(a, (0, 100)).transData)))
pic("contourf, another's log x axis, fractions", lambda a: a.contourf([1, 10, 100], [.2, .6], BANDS[2], **RB, transform=over(a, (1, 100), "log").get_xaxis_transform()))
for on in (False, True):
    pic("contourf.set_clip_on %s" % on, lambda a: a.contourf([-1, 1], [1, 2], Z, colors="r", clip_on=not on).set_clip_on(on))
    pic("bar.set_clip_on %s" % on, lambda a: a.bar([0], [1], color="r", clip_on=not on)[0].set_clip_on(on))
    pic("one bar of two, set_clip_on %s" % on, lambda a: a.bar([0, 4], [1, 1], color="r", clip_on=not on)[0].set_clip_on(on))
    pic("barh.set_clip_on %s" % on, lambda a: a.barh([0], [1], color="r", clip_on=not on)[0].set_clip_on(on))
    pic("hist.set_clip_on %s" % on, lambda a: a.hist([0, 0, .5], bins=[-1, 1], color="r", clip_on=not on)[2][0].set_clip_on(on))
    pic("imshow, log, clip_on %s" % on, lambda a: (a.set_xlim(1, 10), a.set_xscale("log"), a.imshow([[1]], extent=(.5, 5, 1, 3), aspect="auto", cmap="autumn", vmin=1, vmax=2, clip_on=on)))
    pic("imshow, both log, clip_on %s" % on, lambda a: (a.set_xlim(1, 10), a.set_ylim(1, 10), a.set_xscale("log"), a.set_yscale("log"), a.imshow([[1]], extent=(2, 20, .6, 3), aspect="auto", cmap="autumn", vmin=1, vmax=2, clip_on=on)))
    for name in ("axhline", "axvline"):
        pic("%s, clip_on %s" % (name, on), lambda a: getattr(a, name)(2, clip_on=on, color="r", lw=20))
    pic("part of an axhline, clip_on %s" % on, lambda a: a.axhline(2, .2, .6, clip_on=on, color="r", lw=20))
    pic("hlines, clip_on %s" % on, lambda a: a.hlines(2, 0, 4, clip_on=on, color="r", lw=20))
PT = [150], [150], "rs"
for name, t in (("None", None), ("IdentityTransform", IdentityTransform())):
    pic("pixels, " + name, lambda a: a.plot(*PT, ms=10, transform=t, clip_on=False), (50, 100, 150, 200))
pic("pixels, text", lambda a: a.text(150, 150, "TEST", color="r", weight="bold", transform=None), (100, 150))
pic("pixels, set_transform", lambda a: a.plot([1, 2], [1, 2], **R)[0].set_transform(None), (100,))
pic("pixels, a patch", lambda a: a.add_patch(Rectangle((100, 100), 50, 50, color="r", transform=None)), (100, 150))
pic("pixels, after set_dpi", lambda a: (a.plot(*PT, ms=10, transform=None, clip_on=False), setattr(a.figure, "dpi", 200)), (100, 150))
pic("another figure's data", lambda a: a.plot([1, 2], [1, 2], transform=plt.figure(figsize=(3, 3), dpi=100).add_axes([.2, .2, .6, .6], xlim=(0, 4), ylim=(0, 4)).transData, clip_on=False, **R), (100, 150))
for ms in ("(150, 150)", "(.5, .5)"):
    pic("Text(%s), transform=None" % ms, lambda a: a.add_artist(Text(*eval(ms), "TEST", color="r", weight="bold", transform=None)))
pic("Text, no transform", lambda a: a.add_artist(Text(2, 2, "TEST", color="r", weight="bold")))
for kw in ({}, dict(clip_on=False), dict(clip_on=True)):
    pic("Text at the edge, %s" % kw, lambda a: a.add_artist(Text(0, 2, "TEST", ha="center", color="r", weight="bold", **kw)))
pic("Text.set_transform", lambda a: a.add_artist(Text(.5, .5, "TEST", color="r", weight="bold", transform=a.transAxes)).set_transform(a.transData))
pic("Text.set_transform to fractions", lambda a: a.add_artist(Text(.5, .5, "TEST", color="r", weight="bold")).set_transform(a.transAxes))


def before(a):
    t = Text(.5, .5, "TEST", color="r", weight="bold")
    t.set_transform(a.transAxes)
    a.add_artist(t)


pic("Text.set_transform before it is added", before)
EB = dict(yerr=.2, color="r", lw=5)
pic("errorbar bars, set_transform", lambda a: a.errorbar([.2, .8], [.4, .5], **EB)[2][0].set_transform(a.transAxes))
pic("errorbar bars, set_clip_on", lambda a: a.errorbar([0, 4], [0, 4], fmt="none", **EB)[2][0].set_clip_on(False))
# (another Axes' limits not settled yet: as they were for one drawn before it, settled for one drawn after)
f = plt.figure(figsize=(4, 4), dpi=100)
a, b = f.add_axes(BOX, xlim=(0, 4), ylim=(0, 4)), f.add_axes(BOX, facecolor="none")
b.plot([10, 30], [10, 30], color="blue")
a.plot([15, 25], [25, 15], transform=b.transData, **R)
print("pending, drawn before |", ink(f), "|", ink(f))
f = plt.figure(figsize=(4, 4), dpi=100)
a, b = f.add_axes(BOX), f.add_axes(BOX, xlim=(0, 4), ylim=(0, 4), facecolor="none")
a.plot([10, 30], [10, 30], color="blue")
b.plot([15, 25], [25, 15], transform=a.transData, **R)
print("pending, drawn after |", ink(f), "|", ink(f))
f = plt.figure(figsize=(4, 4), dpi=100)
a, b = f.add_axes(BOX, xlim=(0, 4), ylim=(0, 4), zorder=2, facecolor="none"), f.add_axes(BOX)
b.plot([10, 30], [10, 30], color="blue")
a.plot([15, 25], [25, 15], transform=b.transData, **R)
print("pending, by zorder |", ink(f), "|", ink(f))
plt.close("all")
# (unclipped, each still in its place in the order: covered by the later line)
for name, draw in (("fill", lambda a: a.fill([1, 2, 2, 1], [1, 1, 2, 2], "r", clip_on=False)), ("Rectangle", lambda a: a.add_patch(Rectangle((1, 1), 1, 1, color="r", clip_on=False))),
                   ("hist", lambda a: a.hist([1.5], bins=[1, 2], color="r", clip_on=False))):
    pic("covered, " + name, lambda a: (draw(a), a.plot([1.5, 1.5], [0, 2.2], "b", lw=70)))


def first(draw):
    def both(a):
        a.plot([1, 3], [10, 20])
        a.get_ylim()
        draw(a)
    return both


KINDS = {
    "contourf": lambda a, t: a.contourf([2, 5], [.3, .7], [[0, 1], [1, 2]], transform=t),
    "scatter": lambda a, t: a.scatter([2, 5], [.3, .7], transform=t),
    "plot": lambda a, t: a.plot([2, 5], [.3, .7], transform=t),
    "bar": lambda a, t: a.bar([2, 5], [.3, .7], transform=t),
    "hlines": lambda a, t: a.hlines([.3, .7], 2, 5, transform=t),
    "fill_between": lambda a, t: a.fill_between([2, 5], [.3, .7], transform=t),
    "collection": lambda a, t: a.add_collection(LineCollection([[(2, .3), (5, .7)]], transform=t)),
    "patch": lambda a, t: a.add_patch(Polygon([(2, .3), (5, .7), (5, .3)], transform=t))}
TS = {"x data": "a.get_xaxis_transform()", "y data": "a.get_yaxis_transform()", "data, data": "blend(a.transData, a.transData)",
      "blends blended": "blend(a.get_xaxis_transform(), a.get_yaxis_transform())", "data, blend": "blend(a.transData, a.get_yaxis_transform())",
      "None": "None", "fractions": "a.transAxes"}
for kind, draw in KINDS.items():
    for t, make in TS.items():
        limits("%s, %s" % (kind, t), lambda a: draw(a, eval(make, globals(), {"a": a})))
        limits("%s, %s, after data" % (kind, t), first(lambda a: draw(a, eval(make, globals(), {"a": a}))))
