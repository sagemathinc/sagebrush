# A 3-D Axes' artists among its titles and its legend: a line by its own zorder, the collections by the one computed from
# their depth (Matplotlib's computed_zorder) or, without that, by their own. Each row says which of the two covers the other,
# in a PNG (the color where both lie, from each one's own picture alone) and in an SVG (the later one), then the zorder the
# artist has once drawn. After them a figure's title and legend at one zorder, zorder = None, and the classes' own.
# Then axes.axisbelow, read as the Axes is made, and what a layout leaves as it is.
# Matplotlib 3.11.1's output is mpl_zorder_3d_cases.out.
import io
import re
import warnings
import matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt
import numpy as np

COLORS = {"red": ((1, 0, 0), "#ff0000"), "blue": ((0, 0, 1), "#0000ff"), "lime": ((0, 1, 0), "#00ff00"), "magenta": ((1, 0, 1), "#ff00ff")}
X, Y = np.meshgrid([0., .5, 1], [0., .5, 1])
Z = np.full((3, 3), .5)


def legend(a, c, on=None, **k):
    line, = plt.figure().add_subplot().plot([], [], color=c, lw=40)
    return (on or a).legend([line], ["M"], loc="center", fontsize=40, **k)


def scatters(n):
    def draw(a, c, **k):
        return [a.scatter([.5], [.5], [.5 + i / 100], s=5000, color=c, depthshade=False, **k) for i in range(n)][-1]
    return draw


SOLID = {
    "plot": lambda a, c, **k: a.plot([0, 1], [.5, .5], [.5, .5], color=c, lw=60, **k)[0],
    "marker": lambda a, c, **k: a.plot([.5], [.5], [.5], "o", color=c, ms=80, **k)[0],
    "scatter": scatters(1),
    "plot_surface": lambda a, c: a.plot_surface(X, Y, Z, color=c, shade=False),
    "plot_wireframe": lambda a, c: a.plot_wireframe(X, Y, Z, color=c, linewidth=40),
    "2 scatters": scatters(2), "3 scatters": scatters(3), "4 scatters": scatters(4),
}
BESIDE = {
    "legend": legend,
    "title": lambda a, c: a.set_title("HHHH", y=.4, pad=0, color=c, fontsize=50, fontweight="bold"),
}
WAYS = {
    "": lambda r: None,
    "set 10": lambda r: r.set_zorder(10),
    "level=4": lambda r: r.set_zorder(level=4),
    "assigned 10": lambda r: setattr(r, "zorder", 10),
    "assigned 5": lambda r: setattr(r, "zorder", 5),
    "assigned 3": lambda r: setattr(r, "zorder", 3),
    "set -1": lambda r: r.set_zorder(-1),
}


def axes(**k):
    a = plt.figure(figsize=(4, 4), dpi=50).add_subplot(projection="3d", **k)
    a.set(xlim=(0, 1), ylim=(0, 1), zlim=(0, 1))
    return a


def picture(f):
    o = io.BytesIO()
    f.savefig(o, format="png")
    o.seek(0)
    return plt.imread(o)[:, :, :3]


def is_(p, c):
    return np.abs(p - np.array(COLORS[c][0])).sum(axis=2) < .05


def covers(f, things, alone):
    """which of the things, {name: color}, is seen where all of them lie"""
    p, both = picture(f), np.logical_and.reduce([alone[n] for n in things])
    if both.sum() < 20:
        return "apart"
    share = {n: is_(p, c)[both].mean() for n, c in things.items()}
    best = max(share, key=share.get)
    return best if share[best] > .9 else "?"


def later(f, things):
    """the things in the order an SVG draws them (each by where its color, that nothing else there has, is last)"""
    o = io.StringIO()
    f.savefig(o, format="svg")
    s = o.getvalue()
    at = {n: [m.start() for m in re.finditer('%s|"%s"' % (COLORS[c][1], c), s)][-1] for n, c in things.items()}
    return sorted(at, key=at.get)


ALONE = {}


def alone(n, c, draw, **k):
    if (n, c) not in ALONE:
        a = axes(**k)
        draw(a, c)
        ALONE[n, c] = is_(picture(a.figure), c)
        plt.close("all")
    return ALONE[n, c]


def row(n, way, other, change=None, computed=True, keyword=None):
    a = axes(computed_zorder=computed)
    r = SOLID[n](a, "red", **({} if keyword is None else {"zorder": keyword}))
    b = BESIDE[other](a, "blue")
    WAYS[way](r)
    if change is not None:
        b.zorder = change
    things = {n: "red", other: "blue"}
    seen = covers(a.figure, things, {n: alone(n, "red", SOLID[n]), other: alone(other, "blue", BESIDE[other])})
    print("%s %s| %s%s%s| PNG %s, SVG %s, %g" % (
        n, way + " " if way else "zorder=%s " % keyword if keyword is not None else "", other,
        "" if change is None else " at %s" % change, " " if computed else ", computed_zorder=False ", seen, later(a.figure, things)[-1], r.get_zorder()))
    plt.close("all")


for n in SOLID:
    print(n)
    for other in BESIDE:
        for way in WAYS:
            if n[0] not in "234" or way in ("", "set 10"):
                row(n, way, other)
        if n in ("plot", "marker", "scatter"):
            row(n, "", other, keyword=10)
            row(n, "", other, keyword=10, computed=False)
        for way in ("", "set 10", "assigned 5"):
            row(n, way, other, computed=False)
        row(n, "", other, change=1)
        row(n, "set 10", other, change=12)
        row(n, "", other, change=1.5, computed=False)
        row(n, "set -1", other, change=-.5, computed=False)

print("all of them, and drawn again")
a = axes()
line = SOLID["plot"](a, "red")
points = a.scatter([.5], [.5], [.5], s=9000, color="lime", depthshade=False)
legend(a, "blue")
title = BESIDE["title"](a, "magenta")
things = {"line": "red", "scatter": "lime", "legend": "blue", "title": "magenta"}
print(*later(a.figure, things))
for do in (lambda: line.set_zorder(level=10), lambda: points.set_zorder(10), lambda: setattr(a, "computed_zorder", False),
           lambda: points.set_zorder(10), lambda: line.set_zorder(None), lambda: title.set_zorder(11), lambda: points.set_zorder(None)):
    do()
    print(*later(a.figure, things), "| line %g scatter %g" % (line.zorder, points.zorder))
line.set_visible(False)
points.zorder = 7
a.set_axis_off()
print(*later(a.figure, {k: v for k, v in things.items() if k != "line"}))
plt.close("all")

print("the zorder computed when the canvas is drawn, not by a layout")
a = axes()
points = [SOLID["scatter"](a, "red"), a.scatter([0], [1], [0]), a.scatter([1], [0], [1])]
a.set_title("T")
print(*("%g" % p.get_zorder() for p in points))
a.figure.tight_layout()
print(*("%g" % p.get_zorder() for p in points))
a.figure.canvas.draw()
print(*("%g" % p.get_zorder() for p in points))
points[0].set_zorder(9)
print(*("%g" % p.get_zorder() for p in points))
a.figure.canvas.draw()
print(*("%g" % p.get_zorder() for p in points))
plt.close("all")

print("a figure's title and legend")
for z, l in ((None, None), (5, None), (6, None), (4, None), (5, 5), (3, 3), (None, 3), (None, 2)):
    def sup(a, c):
        return a.figure.suptitle("HHHH", y=.62, color=c, fontsize=50, fontweight="bold", **({} if z is None else {"zorder": z}))
    f = plt.figure(figsize=(4, 4), dpi=50)
    a = f.add_axes([.1, .1, .8, .8])
    leg = legend(a, "blue", f)
    sup(a, "red")
    if l is not None:
        leg.set_zorder(l)
    masks = {}
    for n, c, draw in (("title", "red", sup), ("legend", "blue", lambda a, c: legend(a, c, a.figure))):
        g = plt.figure(figsize=(4, 4), dpi=50)
        draw(g.add_axes([.1, .1, .8, .8]), c)
        masks[n] = is_(picture(g), c)
    things = {"title": "red", "legend": "blue"}
    print(z, l, "| PNG", covers(f, things, masks), "SVG", later(f, things)[-1])
    plt.close("all")

print("zorder = None: what it has then, whether it is drawn, set_zorder(None) after it")
for n, make in {
    "line": lambda a: a.plot([0, 1])[0], "scatter": lambda a: a.scatter([0], [0]), "image": lambda a: a.imshow([[0, 1]]),
    "Rectangle": lambda a: a.bar([0], [1])[0], "text": lambda a: a.text(0, 0, "T"), "title": lambda a: a.set_title("T"),
    "legend": lambda a: (a.plot([0, 1], label="L"), a.legend())[1], "contourf": lambda a: a.contourf([[0, 1], [1, 2]]),
    "3-D line": lambda a: a.plot([0, 1], [0, 1], [0, 1])[0],
}.items():
    a = axes() if n[0] == "3" else plt.figure().add_subplot()
    r = make(a)
    r.zorder = None
    said = [r.zorder, r.get_zorder()]
    try:
        a.figure.savefig(io.BytesIO(), format="png")
        said.append("drawn")
    except Exception as e:
        said.append(type(e).__name__)
    r.set_zorder(None)
    a.figure.savefig(io.BytesIO(), format="png")
    print(n, *said, "%g" % r.get_zorder())
    plt.close("all")

print("the classes' own")
from matplotlib.collections import LineCollection, PathCollection
from matplotlib.legend import Legend
from matplotlib.lines import Line2D
from matplotlib.patches import Circle, FancyArrowPatch, Rectangle
from matplotlib.table import Table
from matplotlib.text import Text
from mpl_toolkits.mplot3d.art3d import Line3D, Line3DCollection, Path3DCollection, Poly3DCollection
print(*("%s %s" % (c.__name__, c.zorder) for c in (Line2D, Rectangle, Circle, FancyArrowPatch, Text, LineCollection, PathCollection, Legend, Table,
                                                 Line3D, Line3DCollection, Path3DCollection, Poly3DCollection)))

print("axes.axisbelow as the 3-D Axes was made, whatever it is when the figure is saved")
for made in (True, "line", False):
    for saved in (True, "line", False):
        for n in ("scatter", "4 scatters", "plot_surface"):
            with plt.rc_context({"axes.axisbelow": made}):
                a = axes()
                r = SOLID[n](a, "red")
                b = legend(a, "blue")
            things = {n: "red", "legend": "blue"}
            masks = {n: alone(n, "red", SOLID[n]), "legend": alone("legend", "blue", legend)}
            with plt.rc_context({"axes.axisbelow": saved}):
                print(made, saved, n, "PNG", covers(a.figure, things, masks), "SVG", later(a.figure, things)[-1], "%g" % r.get_zorder(), end=" ")
                a.clear()
                r = a.scatter([0], [0], [0])
                picture(a.figure)
            print("cleared %g" % r.get_zorder(), a.get_axisbelow())
            plt.close("all")
with plt.style.context("ggplot"):
    f = plt.figure(figsize=(4, 4), dpi=100)
    a = f.add_subplot(projection="3d")
    for x, y, z, c in [(0, 1, 0, "blue"), (.3, .7, 1, "green"), (0, 0, .1, "orange"), (1, .6, .7, "red")]:
        p = a.scatter([x], [y], [z], s=160, color=c, label=c)
    leg = a.legend(loc="center right")
picture(f)
print("ggplot", p.get_zorder(), leg.get_zorder())

print("a 3-D scatter's points, sizes, colors and zorder: as given until it is drawn, a layout is no drawing")
for title in ("", "T"):
    for how, do in {"nothing": lambda f: None, "tight_layout": lambda f: f.tight_layout(), "canvas.draw": lambda f: f.canvas.draw(),
                    "savefig": picture, "tight_layout, savefig": lambda f: (f.tight_layout(), picture(f))}.items():
        a = plt.figure().add_subplot(projection="3d")
        r = a.scatter([1, 2, 1.5], [1, 2, 1], [3, 1, 2], s=[40, 80, 60], c=["red", "blue", "lime"])
        a.set_title(title)
        do(a.figure)
        print(title, how, (np.round(r.get_offsets(), 2) + 0.).tolist(), r.get_sizes().tolist(), np.round(r.get_facecolor(), 1).tolist(), r.get_zorder())
        plt.close("all")

print("a surface's and a wireframe's zorder= and visible=: get_zorder() before and after the drawing, what covers what")
FACE = {"plot_surface": lambda a, c, **k: a.plot_surface(X, Y, Z, color=c, shade=False, **k),
        "plot_wireframe": lambda a, c, **k: a.plot_wireframe(X, Y, Z, color=c, linewidth=40, **k)}
KEYS = ({}, dict(zorder=None), dict(zorder=-1), dict(zorder=4), dict(zorder=5), dict(zorder=10), dict(zorder=2.5))
for n, draw in FACE.items():
    for computed in (True, False):
        for k in KEYS:
            for other in BESIDE:
                a = axes(computed_zorder=computed)
                r = draw(a, "red", **k)
                BESIDE[other](a, "blue")
                z, things = r.get_zorder(), {n: "red", other: "blue"}
                seen = covers(a.figure, things, {n: alone(n, "red", SOLID[n]), other: alone(other, "blue", BESIDE[other])})
                print(n, computed, k, "%g" % z, other, "| PNG", seen, "SVG", later(a.figure, things)[-1], "%g" % r.get_zorder())
                plt.close("all")
        for k in ({}, dict(zorder=1), dict(zorder=2), dict(zorder=3)):
            # (two at one height, and a line, whose zorder is 2)
            for m, second in {**FACE, "plot": SOLID["plot"], "scatter": SOLID["scatter"]}.items():
                a = axes(computed_zorder=computed)
                r, things = draw(a, "red", **k), {n: "red", m + " 2": "blue"}
                q = second(a, "blue", **(dict(zorder=2) if m in FACE else {}))
                seen = covers(a.figure, things, {n: alone(n, "red", SOLID[n]), m + " 2": alone(m, "blue", SOLID[m])})
                print(n, computed, k, "then", m, "| PNG", seen, "SVG", later(a.figure, things)[-1], "%g %g" % (r.get_zorder(), q.get_zorder()))
                plt.close("all")
for n, draw in FACE.items():
    for way, k, sets in (("shown", {}, ()), ("visible=False", dict(visible=False), ()), ("visible=True", dict(visible=True), ()),
                         ("set_visible(False)", {}, (False,)), ("set_visible(False), then True", {}, (False, True)),
                         ("visible=False, then set_visible(True)", dict(visible=False), (True,))):
        for computed in (True, False):
            a = axes(computed_zorder=computed)
            r = draw(a, "red", label="L", zorder=4, **k)
            s = a.scatter([.5], [.5], [.2], s=500, color="blue", depthshade=False)
            for b in sets:
                r.set_visible(b)
            red = is_(picture(a.figure), "red").sum() > 100
            print(n, way, computed, r.get_visible(), "seen" if red else "not seen", "%g %g" % (r.get_zorder(), s.get_zorder()),
                  *("%.3g %.3g" % tuple(getattr(a, "get_%slim" % v)()) for v in "xyz"), [t.get_text() for t in a.legend().get_texts()])
            before = is_(picture(a.figure), "red").sum()
            r.set_visible(False)
            after = is_(picture(a.figure), "red").sum()
            print("  hidden after a drawing:", "%g" % r.get_zorder(), "fewer red" if after < before else "as before", "the legend's swatch",
                  "red" if after else "not red")
            plt.close("all")
print(Poly3DCollection([[(0, 0, 0), (1, 0, 0), (1, 1, 0)]], zorder=7, visible=False).get_zorder(),
      Poly3DCollection([[(0, 0, 0), (1, 0, 0), (1, 1, 0)]], zorder=7, visible=False).get_visible(),
      Line3DCollection([[(0, 0, 0), (1, 0, 0)]], zorder=None, visible=False).get_zorder(),
      Line3DCollection([[(0, 0, 0), (1, 0, 0)]], zorder=None, visible=False).get_visible())
