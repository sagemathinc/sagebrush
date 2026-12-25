# (each drawn in an Axes with limits set after it: its data limits before, and the box of its red ink in pixels)
import io, warnings, matplotlib
matplotlib.use("Agg"); warnings.simplefilter("error")
import numpy as np, matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from matplotlib.patches import Circle, FancyArrowPatch, Polygon, Rectangle
from matplotlib.transforms import IdentityTransform, blended_transform_factory as blend
X, Y, R = [.2, .5], [.3, .5], dict(color="r", lw=6)
KINDS = {
    "plot": lambda a, t: a.plot(X, Y, transform=t, **R), "markers": lambda a, t: a.plot([.5], [.5], "rs", ms=12, transform=t),
    "scatter": lambda a, t: a.scatter(X, Y, s=200, c="r", transform=t), "step": lambda a, t: a.step(X, Y, transform=t, **R),
    "loglog": lambda a, t: a.loglog(X, Y, transform=t, **R), "errorbar": lambda a, t: a.errorbar(X, Y, yerr=.1, transform=t, **R),
    "fill_between": lambda a, t: a.fill_between(X, Y, color="r", transform=t), "fill": lambda a, t: a.fill([.2, .5, .5], [.3, .5, .2], "r", transform=t),
    "bar": lambda a, t: a.bar([.4], [.5], width=.2, color="r", transform=t), "hlines": lambda a, t: a.hlines([.4], .2, .6, transform=t, **R),
    "vlines": lambda a, t: a.vlines([.4], .2, .6, transform=t, **R), "Rectangle": lambda a, t: a.add_patch(Rectangle((.2, .3), .3, .2, color="r", transform=t)),
    "Circle": lambda a, t: a.add_patch(Circle((.5, .5), .1, color="r", transform=t)),
    "text": lambda a, t: a.text(.5, .5, "WWW", color="r", weight="bold", transform=t),
    "collection": lambda a, t: a.add_collection(LineCollection([list(zip(X, Y))], colors="r", linewidths=6, transform=t)),
    "contourf": lambda a, t: a.contourf(X, Y, [[0, 1], [1, 2]], colors="r", transform=t),
    "line.set_transform": lambda a, t: a.plot(X, Y, **R)[0].set_transform(t),
    "patch.set_transform": lambda a, t: a.add_patch(Rectangle((.2, .3), .3, .2, color="r")).set_transform(t),
    "text.set_transform": lambda a, t: a.text(.5, .5, "WWW", color="r", weight="bold").set_transform(t)}
WAYS = {"data": lambda a: a.transData, "axes": lambda a: a.transAxes, "x data": lambda a: a.get_xaxis_transform(),
        "y data": lambda a: a.get_yaxis_transform(), "figure": lambda a: a.figure.transFigure}
P, Q = [100, 300], [100, 200]
MORE = {
    "pixels, plot": lambda a: a.plot(P, Q, transform=None, **R), "pixels, IdentityTransform": lambda a: a.plot(P, Q, transform=IdentityTransform(), **R),
    "pixels, scatter": lambda a: a.scatter(P, Q, s=200, c="r", transform=None), "pixels, text": lambda a: a.text(100, 100, "WWW", color="r", weight="bold", transform=None),
    "pixels, Rectangle": lambda a: a.add_patch(Rectangle((100, 100), 100, 50, color="r", transform=None)),
    "pixels, bar": lambda a: a.bar([100], [100], width=50, color="r", transform=None),
    "data x, figure y": lambda a: a.plot(X, Y, transform=blend(a.transData, a.figure.transFigure), **R),
    "axes x, figure y": lambda a: a.text(.2, .5, "WWW", color="r", weight="bold", transform=blend(a.transAxes, a.figure.transFigure)),
    "axes x, pixel y": lambda a: a.plot(X, Q, transform=blend(a.transAxes, IdentityTransform()), **R),
    "data x, data y": lambda a: a.plot(X, Y, transform=blend(a.transData, a.transData), **R),
    "set before it is added": lambda a: (lambda r: (r.set_transform(a.transAxes), a.add_patch(r)))(Rectangle((.2, .3), .3, .2, color="r")),
    "a twin's, the first Axes'": lambda a: a.twinx().plot(X, Y, transform=a.transAxes, **R),
    "a log x axis, x data": lambda a: (a.set_xscale("log"), a.plot([2, 5], Y, transform=a.get_xaxis_transform(), **R)),
    "a log x axis, y data": lambda a: (a.set_xscale("log"), a.bar([.4], [.5], width=.2, color="r", transform=a.get_yaxis_transform())),
    "a log x axis, contourf": lambda a: (a.set_xscale("log"), a.contourf(X, Y, [[0, 1], [1, 2]], colors="r", transform=a.transAxes)),
    "after data": lambda a: (a.plot([1, 2], [3, 9], "b"), a.plot([4, 5], Y, transform=a.get_xaxis_transform(), **R)),
    "after cla": lambda a: (a.plot([1, 2], [3, 9], "b"), a.cla(), a.plot([4, 5], Y, transform=a.get_xaxis_transform(), **R)),
    "a NaN": lambda a: a.plot([4, 5, 6], [.3, .5, np.nan], transform=a.get_xaxis_transform(), **R),
    "a later Axes', by the first's data": lambda a: (a.set_xlim(0, 20), a.figure.add_axes([.5, .5, .3, .3], facecolor="none").plot([1, 4], [.2, .8], transform=a.transData, clip_on=False, **R)),
    "a later Axes', by the first's x axis": lambda a: a.figure.add_axes([.5, .5, .3, .3], facecolor="none").plot([1, 4], [.2, .8], transform=a.get_xaxis_transform(), clip_on=False, **R),
    "a later Axes', by the first's fractions": lambda a: a.figure.add_axes([.5, .5, .3, .3], facecolor="none").text(.2, .8, "WWW", color="r", weight="bold", transform=a.transAxes),
    "a twin's, the first's data, on a log axis": lambda a: (a.set_yscale("log"), a.set_xlim(0, 5), a.twinx().plot([1, 4], [.2, 3], transform=a.transData, **R)),
    "another figure's data": lambda a: a.plot([.1, .4], [.2, .8], transform=plt.figure(figsize=(3, 3), dpi=150).add_axes([.1, .1, .8, .8]).transData, clip_on=False, **R),
    "arrow": lambda a: a.add_patch(FancyArrowPatch((.2, .3), (.6, .3), arrowstyle="-", color="r", lw=6, shrinkA=0, shrinkB=0, transform=a.transAxes)),
    "legend, best, clear of a line across the top": lambda a: (a.plot([2, 2.1], [2, 2], "r", label="l"), a.plot([0, 1], [.95, .95], "b", transform=a.transAxes), a.legend(loc="best")),
    "which": lambda a: a.get_xaxis_transform(which="foo"), "axvline": lambda a: a.axvline(.5, transform=a.transAxes)}


def show(name, draw):
    f = plt.figure()
    a = f.add_axes([.125, .11, .775, .77])
    try:
        draw(a)
    except Exception as e:
        print(name, "|", type(e).__name__, e)
        plt.close("all")
        return
    lim = " ".join("%.3g" % v for v in a.get_xlim() + a.get_ylim())
    a.set_xlim(.1 if a.get_xscale() == "log" else 0, 5)
    a.set_ylim(*(.1, 4) if a.get_yscale() == "log" else (4, 0))
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    p = np.asarray(plt.imread(b))
    y, x = np.nonzero((p[:, :, 0] > .8) & (p[:, :, 1] < .3) & (p[:, :, 2] < .3))
    print(name, "|", lim, "|", *([int(v) for v in (x.min(), x.max(), y.min(), y.max())] if len(x) else ["none"]))
    plt.close("all")


for kind, draw in KINDS.items():
    for way, t in WAYS.items():
        show(kind + ", " + way, lambda a: draw(a, t(a)))
for name, draw in MORE.items():
    show(name, draw)
