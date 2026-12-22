"""Patches (rotation_point, color=, open polygons), ScalarMappable, legends' arguments, an Axes' anchor, a figure's
saved size and colorbars of one value, as matplotlib 3.11.1's: run under CPython with matplotlib and under Sagebrush
(test/mpl-patch-colorbar.test.ts)."""
import io
import struct
import warnings
import numpy as np
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
from matplotlib.cm import ScalarMappable
from matplotlib.colors import to_hex, LogNorm
from matplotlib.patches import Rectangle, Polygon, Circle


def r(x):
    return (np.round(np.asarray(x, dtype=float), 6) + 0.0).tolist()


def show(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            v = f()
        except Exception as e:
            v = "%s: %s" % (type(e).__name__, e)
    print(name, v, [str(x.message) for x in w])


for p in ("xy", "center", (1, 0), (3.5, -2)):
    for angle in (0, 30, 90, -200):
        show("rotation %s %s" % (p, angle),
             lambda: r(Rectangle((1, 2), 3, 1, angle=angle, rotation_point=p).get_verts()[:4]))
for p in ("middle", None, (1, 2, 3), ("a", 1), [1, 0]):
    show("rotation_point %r" % (p,), lambda: Rectangle((0, 0), 1, 1, rotation_point=p))


def colours(**kw):
    p = Rectangle((0, 0), 1, 1, **kw)
    return to_hex(p.get_facecolor()), to_hex(p.get_edgecolor())


for kw in ({"color": "red"}, {"color": "red", "facecolor": "blue"}, {"color": "red", "edgecolor": "blue"},
           {"color": "red", "fc": "blue"}, {"color": "red", "ec": "blue"},
           {"color": "red", "facecolor": "blue", "ec": "lime"}, {"facecolor": "blue", "edgecolor": "lime"}):
    show("colour %s" % kw, lambda: colours(**kw))
show("circle colour", lambda: to_hex(Circle((0, 0), 1, color="red", facecolor="blue").get_facecolor()))

for pts in ([(0, 0), (1, 0), (0, 0)], [(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 0), (1, 1), (0, 0)], [(2, 2)],
            [(2, 2), (2, 2)]):
    for closed in (True, False):
        show("polygon %s %s" % (pts, closed), lambda: r(Polygon(pts, closed=closed).get_xy()))

m = ScalarMappable()
for x in (np.array([[[1.0, 0.0, 0.0]]]), np.array([[[1.0, 0.5, 0.0, 0.25]]]), np.array([[[255, 51, 0]]], dtype=np.uint8),
          np.array([[[np.nan, 0.5, 0.0]]]), np.array([[[2.0, 0.0, 0.0]]]), np.zeros((1, 1, 2)), np.zeros((1, 1, 3), dtype=int)):
    show("to_rgba %s" % x.dtype, lambda: r(m.to_rgba(x)))
    show("to_rgba bytes", lambda: r(m.to_rgba(x, bytes=True)))
show("to_rgba alpha", lambda: r(m.to_rgba(np.zeros((1, 1, 3)), alpha=0.5)))
m = ScalarMappable(cmap="gray")
show("to_rgba 2-D", lambda: r(m.to_rgba(np.array([[0.0, 1.0]]), alpha=0.5)))
show("to_rgba norm=False", lambda: r(m.to_rgba([0.0, 1.0], norm=False)))
a = np.array([1.0, 2.0])
m.set_array(a)
a[0] = 9
show("set_array", lambda: (m.get_array().tolist(), m.get_clim()))

fig, ax = plt.subplots()
line, = ax.plot([1, 2], label="")
texts = lambda leg: [t.get_text() for t in leg.get_texts()]
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print("legend ''", texts(ax.legend()))
show("legend mixed", lambda: ax.legend(["L"], handles=[line]) and None)
show("legend mixed 2", lambda: ax.legend([line], labels=["L"]) and None)
show("legend keywords", lambda: texts(ax.legend(handles=[line], labels=["L"])))
show("plot alpha", lambda: ax.plot([1], alpha=2) and None)
show("plot alpha", lambda: ax.plot([1], alpha="x") and None)

f1, (a1, a2) = plt.subplots(1, 2)
f2, b = plt.subplots()
p = a1.add_patch(Rectangle((0, 0), 1, 1))
show("add_patch other figure", lambda: b.add_patch(p) and None)
show("add_patch other Axes", lambda: a2.add_patch(p) and None)
a1.cla()
show("add_patch cleared", lambda: b.add_patch(p) is p)

for anchor in ("C", "E", "W", "NW", (0.2, 0.7), None, "middle"):
    f, ax = plt.subplots()
    ax.set(xlim=(0, 1), ylim=(0, 1))
    show("anchor %s" % (anchor,), lambda: ax.set_aspect("equal", anchor=anchor))
    print(r(ax.get_position().bounds), ax.get_anchor())
f, ax = plt.subplots()
ax.set_anchor("W")
ax.set_position([0.2, 0.3, 0.4, 0.5], which="active")
print(r(ax.get_position().bounds), r(ax.get_position(original=True).bounds))
ax.set_aspect(1)
print(r(ax.get_position().bounds))
im = ax.imshow([[1, 2], [3, 4]])
f.colorbar(im)
print(ax.get_anchor(), r(ax.get_position().bounds))
plt.close("all")


def saved(fig, **kw):
    b = io.BytesIO()
    fig.savefig(b, format="png", **kw)
    return struct.unpack(">II", b.getvalue()[16:24])


f = plt.figure(figsize=(1, 1), dpi=80)
f.dpi = 120
print(saved(f), saved(f, dpi="figure"), saved(f, dpi=50), f.canvas.get_width_height())
for w in (1.019, 1.015, 2.3, 8.2):
    f = plt.figure(figsize=(w, 1), dpi=100)
    print(w, f.canvas.get_width_height(), saved(f))

for v in (0, 5, -2.0, 1e-3):
    f, ax = plt.subplots()
    im = ax.imshow([[v, v]])
    before = r(im.get_clim())
    cb = f.colorbar(im)
    print("one value", v, before, r(im.get_clim()), r(cb.ax.get_ylim()), r([cb.vmin, cb.vmax]))
f, ax = plt.subplots()
sc = ax.scatter([0, 1], [0, 1], c=[3.0, 3.0], cmap="gray")
cb = f.colorbar(sc)
f.canvas.draw()
print(r(sc.get_clim()), r(cb.ax.get_ylim()), r(sc.get_facecolors()))
im = ax.imshow([[10.0, 10.0]], norm=LogNorm())
cb = f.colorbar(im)
print(r(im.get_clim()), r(cb.ax.get_ylim()))

f1, a1 = plt.subplots()
f2, a2 = plt.subplots()
im = a2.imshow([[1, 2]])
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    cb = f1.colorbar(im)
print(cb.ax.figure is f2, len(f1.axes), len(f2.axes), plt.gcf() is f2, f2.gca() is a2)
show("colorbar location", lambda: f2.colorbar(im, location="bad"))
show("colorbar no Axes", lambda: f1.colorbar(ScalarMappable()))
show("colorbar ax", lambda: f1.colorbar(ScalarMappable(), ax=a1).ax.figure is f1)
