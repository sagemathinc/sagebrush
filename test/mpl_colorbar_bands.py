# Colorbars: a BoundaryNorm's bands, ticks and extensions, an RGB image's limits, ticks above or left of an Axes given.
# test/mpl_colorbar_bands.out is Matplotlib 3.11.1's output.
import io
import warnings
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.cm import ScalarMappable
from matplotlib.colors import BoundaryNorm, ListedColormap, Normalize
warnings.simplefilter("ignore")
def strip(f, cb):
    # the colors along the bar, at the middle of twelve equal parts
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); a = plt.imread(b)
    p = cb.ax.get_position(); h, w = a.shape[:2]; out = []
    for i in range(12):
        t = (i + .5) / 12
        x, y = (p.x0 + t * p.width, p.y0 + .5 * p.height) if cb.orientation == "horizontal" else (p.x0 + .5 * p.width, p.y0 + t * p.height)
        out.append("#%02x%02x%02x" % tuple(round(float(v) * 255) for v in a[int((1 - y) * h), int(x * w)][:3]))
    return out
def show(name, bounds, n=256, data=None, cmap="viridis", norm={}, **kw):
    f, ax = plt.subplots(); cax = f.add_axes([.85, .1, .05, .8] if kw.get("orientation") != "horizontal" else [.1, .02, .8, .05])
    im = ax.imshow([[bounds[0], bounds[-1]]] if data is None else data, norm=BoundaryNorm(bounds, n, **norm), cmap=cmap)
    cb = f.colorbar(im, cax=cax, **kw); f.canvas.draw()
    a = "x" if cb.orientation == "horizontal" else "y"
    get = lambda s: getattr(cb.ax, "get_" + a + s)()
    print(name, cb.extend, get("scale"), [round(float(v), 4) for v in get("lim")], [t.get_text() for t in get("ticklabels")],
          [round(float(v), 4) for v in get("ticks")], *strip(f, cb))
    plt.close("all")
show("decades", [1, 10, 100, 1000])
show("proportional", [0, 1, 4, 10], spacing="proportional")
show("across", [0, 1, 4, 10], orientation="horizontal")
show("listed", [0, .5, 3, 7], 3, cmap=ListedColormap(["red", "lime", "blue"]))
show("extend", [0, 2, 10], norm={"extend": "both"})
show("extend max", [0, 2, 10], norm={"extend": "max"})
show("extend kw", [0, 2, 10], extend="min")
show("many", [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144])
show("ticks", [0, 1, 4, 10], ticks=[1, 4])
f, ax = plt.subplots(); cb = f.colorbar(ax.imshow(np.array([[[0, 0, 0], [255, 255, 255]]])))
print("rgb", cb.vmin, cb.vmax, cb.ax.get_ylim())
f, ax = plt.subplots(); cb = f.colorbar(ax.imshow(np.array([[[.25, 0, 0], [.5, .75, 0]]])))
print("rgb floats", cb.vmin, cb.vmax)
def dark(f, x0, x1, y0, y1):
    # whether anything is drawn in a box of the figure (fractions, y up)
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); a = plt.imread(b)[:, :, 0]; h, w = a.shape
    return bool((a[int((1 - y1) * h):int((1 - y0) * h), int(x0 * w):int(x1 * w)] < .5).any())
for loc in ("top", "bottom"):
    for kw in ({"location": loc}, {"orientation": "horizontal", "ticklocation": loc}):
        f = plt.figure(); cax = f.add_axes([.2, .5, .6, .04]); m = ScalarMappable(cmap="Reds")
        cb = f.colorbar(m, cax=cax, **kw); cb.set_label("Value"); print(kw, "above", dark(f, .2, .8, .56, .7), "below", dark(f, .2, .8, .3, .48))
for loc in ("left", "right"):
    for kw in ({"location": loc}, {"ticklocation": loc}):
        f = plt.figure(); cax = f.add_axes([.5, .2, .04, .6]); m = ScalarMappable(cmap="Reds")
        cb = f.colorbar(m, cax=cax, **kw); cb.set_label("Value"); print(kw, "left", dark(f, .3, .48, .2, .8), "right", dark(f, .56, .75, .2, .8))

# the side of the ticks, the range, scales, extensions and boundaries given
def tell(name, f):
    try:
        cb = f()
        a = "x" if cb.orientation == "horizontal" else "y"
        get = lambda s: getattr(cb.ax, "get_" + a + s)()
        cb.ax.figure.canvas.draw()
        print(name, cb.orientation, cb.extend, get("scale"), [round(float(v), 4) for v in get("lim")], [round(float(v), 4) for v in cb.get_ticks()])
    except Exception as e:
        print(name, type(e).__name__, e)
    plt.close("all")
def picture(f):
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); return plt.imread(b)[:, :, :3]
def color(f, x, y):
    a = picture(f); return "#%02x%02x%02x" % tuple(round(float(v) * 255) for v in a[int((1 - y) * a.shape[0]), int(x * a.shape[1])])
rgb = np.array([[[10, 20, 30]]], dtype=np.uint8)
for kw in ({"ticklocation": "top"}, {"ticklocation": "left"}, {"location": "top", "ticklocation": "bottom"}, {"location": "left"},
           {"location": "bogus"}, {"orientation": "up"}, {"location": "top", "orientation": "vertical"}, {"extend": "bogus"}):
    tell("beside %s" % kw, lambda: plt.colorbar(plt.imshow([[1, 3]]), **kw))
    def side():
        f, ax = plt.subplots(); cb = f.colorbar(ax.imshow([[1, 3]], cmap="Reds"), **kw)
        f.canvas.draw(); p = cb.ax.get_position()
        return [dark(f, *b) for b in ((p.x0 - .06, p.x0 - .01, p.y0, p.y1), (p.x1 + .01, p.x1 + .06, p.y0, p.y1),
                                      (p.x0, p.x1, p.y1 + .01, p.y1 + .06), (p.x0, p.x1, p.y0 - .06, p.y0 - .01))]
    try:
        print("  left, right, above, below", side())
    except (ValueError, TypeError):
        pass
for kw in ({"ticklocation": "top"}, {"orientation": "vertical", "ticklocation": "top"}, {"ticklocation": "bogus"}, {"location": "bogus"},
           {"orientation": "horizontal", "ticklocation": "left"}, {"location": "top", "orientation": "vertical"}, {"location": "top", "ticklocation": "bottom"},
           {"spacing": "bogus"}):
    tell("given %s" % kw, lambda: plt.colorbar(ScalarMappable(), cax=plt.figure().add_axes([.4, .1, .1, .8]), **kw))
for name, X, kw in (("limits", rgb, {"vmin": 0, "vmax": 1}), ("vmin", rgb, {"vmin": 0}), ("clipped", [[[-.1, .2, 1.3]]], {}),
                    ("clipped ints", [[[-1, 20, 500]]], {}), ("constant", np.full((1, 1, 3), 128, np.uint8), {}), ("zero", np.zeros((1, 1, 3), np.uint8), {}),
                    ("nan", np.full((1, 1, 3), np.nan), {}), ("norm", rgb, {"norm": Normalize(5, 50)}), ("bands", rgb, {"norm": BoundaryNorm([0, 10, 40], 256)}),
                    ("alpha", np.array([[[.1, .2, .3, 1.]]]), {}), ("values", [[5, 5]], {}), ("zeros", [[0, 0]], {}),):
    tell("image " + name, lambda: plt.colorbar(plt.imshow(X, **kw)))
for v in ((5, 0), (3, 1), (2, 2), (-1, -3), (0, float("inf"))):
    tell("limits %s %s" % v, lambda: plt.colorbar(ScalarMappable(norm=Normalize(*v)), ax=plt.gca()))
B = BoundaryNorm([0, 1, 10], 256)
tell("scatter", lambda: plt.colorbar(plt.scatter([0, 1], [0, 1], c=[1, 3], norm=BoundaryNorm([0, 1, 10], 256, extend="min"))))
tell("extend refused", lambda: plt.colorbar(plt.imshow([[1, 3]], norm=BoundaryNorm([0, 1, 10], 256, extend="foo"))))
tell("contour ticks", lambda: plt.colorbar(plt.contourf([[0, 1], [2, 7]], levels=[0, 2, 4, 6, 8, 10], norm=B)))
tell("contour many", lambda: plt.colorbar(plt.contourf([[0, 1], [2, 7]], levels=np.arange(25) - 3)))
tell("contour log", lambda: plt.colorbar(plt.contourf([[1, 10], [20, 700]], levels=[1, 10, 100, 1000], norm="log")))
tell("contour proportional", lambda: plt.colorbar(plt.contourf([[0, 1], [2, 7]], levels=[0, 1, 10]), spacing="proportional"))
tell("contour extend", lambda: plt.colorbar(plt.contourf([[0, 1], [2, 7]], levels=[1, 2, 6], extend="both"), extendfrac="auto"))
for b in ([10, 1, 0], [0, 1, 1, 10], [0, 0, 1], [0, 1, 1]):
    tell("boundaries %s" % b, lambda: plt.colorbar(ScalarMappable(norm=BoundaryNorm(b, 256)), ax=plt.gca()))
def scale(b, s):
    cb = plt.colorbar(ScalarMappable(norm=BoundaryNorm(b, 256)), ax=plt.gca()); cb.ax.set_yscale(s); return cb
tell("scale linear", lambda: scale([0, 1, 10], "linear"))
tell("scale log", lambda: scale([1, 10, 100], "log"))
def drawn(name, m, box=(.4, .1, .1, .8), **kw):
    f = plt.figure(figsize=(4, 4)); cax = f.add_axes(box); cb = f.colorbar(m() if callable(m) else m, cax=cax, **kw)
    a = picture(f)[:, int((box[0] + box[2] / 2) * 400)]
    runs = []
    for i in range(399, -1, -1):
        c = "#%02x%02x%02x" % tuple(round(float(v) * 255) for v in a[i])
        if not runs or runs[-1][0] != c:
            runs.append([c, 0])
        runs[-1][1] += 1
    p = cb.ax.get_position()
    # (the runs of one color up the middle of the bar, longer than ten pixels; two of one color a single one)
    long = []
    for c, n in runs:
        if n > 10 and long and long[-1][0] == c:
            long[-1][1] += n
        elif n > 10:
            long.append([c, n])
    print(name, cb.extend, [round(float(v), 3) for v in (p.y0, p.y1)], long, [round(float(v), 4) for v in cb.get_ticks()],
          cb.ax.get_yscale())
    plt.close("all")
def bn(b=(0, 1, 10), n=256, cmap=None, **kw):
    return ScalarMappable(norm=BoundaryNorm(b, n, **kw), cmap=cmap)
four = ListedColormap(["black", "red", "lime", "blue"])
drawn("proportional ends", bn(n=4, cmap=four, extend="both"), spacing="proportional", extendfrac="auto")
drawn("uniform ends", bn(n=4, cmap=four, extend="both"), extendfrac="auto")
drawn("own ends", bn(n=4, cmap=four.with_extremes(under="yellow", over="magenta"), extend="both"), extendfrac=.2)
drawn("ends of viridis", bn(n=4, extend="both"), extendfrac=.2)
drawn("asked for", bn(n=4, cmap=four.with_extremes(over="magenta")), extend="max", extendfrac=.2)
drawn("twice", bn((0, 1, 1, 10)))
drawn("decreasing", bn((10, 1, 0)))
drawn("log", bn((1, 10, 1000)))
plain = lambda **k: ScalarMappable(norm=Normalize(0, 10), cmap=ListedColormap(["black", "red", "lime", "blue"], **k))
drawn("over boundaries", bn(), boundaries=[0, 1, 10])
drawn("boundaries given", plain(), boundaries=[0, 1, 4, 10])
drawn("boundaries, proportional", plain(), boundaries=[0, 1, 4, 10], spacing="proportional")
drawn("boundaries, ends", plain(), boundaries=[0, 1, 4, 10], extend="both", extendfrac="auto")
drawn("boundaries and values", plain(), boundaries=[0, 1, 4, 10], values=[9, 4, 1])
drawn("values given", plain(), values=[1, 4, 9])
drawn("contours", lambda: plt.figure().add_subplot().contourf([[0, 1], [2, 7]], levels=[0, 1, 10], norm=B))
drawn("contours, plain", lambda: plt.figure().add_subplot().contourf([[0, 1], [2, 7]], levels=[0, 1, 4, 10], colors=["r", "g", "b"]))
def tips(**k):
    f = plt.figure(figsize=(4, 4)); cax = f.add_axes([.4, .1, .1, .8])
    f.colorbar(ScalarMappable(norm=k.pop("norm", None), cmap=plt.get_cmap("Reds").with_extremes(under="yellow", over="magenta")), cax=cax, extend="both", extendfrac=.2, **k)
    out = color(f, .45, .2), color(f, .45, .8); plt.close("all"); return out
print("tips", tips(), tips(norm=Normalize(0, 1, clip=True)))
f = plt.figure(figsize=(4, 4)); cax = f.add_axes([.6, .1, .1, .8]); f.colorbar(ScalarMappable(norm=BoundaryNorm([0, 1, 2, 10], 256)), cax=cax)
t = cax.transData
print([[round(float(v), 3) for v in t.transform((.5, y))] for y in (0, .5, 1, 5, 10, 11)], np.round(t.inverted().transform([(260, 40), (250, 200), (260, 360)]), 4).tolist())
f, ax = plt.subplots(); cb = f.colorbar(ax.imshow([[0, 50]], norm=BoundaryNorm(np.arange(25), 256)))
print("minor", list(map(float, cb.ax.get_yticks())), list(map(float, cb.ax.get_yticks(minor=True))), cb.spacing, cb.ticklocation)
# contours on a log scale, values= under a norm without limits or a BoundaryNorm, one value under boundaries=
from matplotlib.colors import LogNorm
def limits(name, make, **kw):
    # (the bar drawn, and its norm's limits after)
    made = []
    def m():
        made.append(make()); return made[0]
    drawn(name, m, **kw)
    print("  limits", [round(float(v), 4) for v in made[0].get_clim()])
rgb3 = ListedColormap(["red", "lime", "blue"]).with_extremes(under="yellow", over="magenta")
logs = lambda L, **k: lambda: plt.figure().add_subplot().contourf([[1, 10], [20, 700]], levels=L, norm=LogNorm(), extend="both", **k)
drawn("log contours, ends", logs([1, 10, 100, 1000]), extendfrac="auto")
drawn("log contours, uneven ends", logs([1, 10, 1000]), extendfrac="auto")
drawn("log contours, proportional ends", logs([1, 10, 1000]), extendfrac="auto", spacing="proportional")
unscaled = lambda **k: lambda: ScalarMappable(cmap=rgb3, **k)
limits("values", unscaled(), values=[10, 20, 30])
limits("values, uneven", unscaled(), values=[10, 20, 40])
limits("values, ends", unscaled(), values=[10, 20, 30, 40, 50], extend="both", extendfrac="auto")
limits("values, uneven ends", unscaled(), values=[10, 20, 30, 60, 100], extend="both", extendfrac="auto", ticks=[20, 40])
limits("values and boundaries", unscaled(), values=[10, 20, 30], boundaries=[5, 15, 25, 35])
limits("values and boundaries, ends", unscaled(), values=[0, 10, 20, 30, 40], boundaries=[-5, 5, 15, 25, 35, 45], extend="both")
limits("values and boundaries, upper end", unscaled(), values=[10, 20, 30, 40], boundaries=[5, 15, 25, 35, 45], extend="max")
limits("values, one limit", unscaled(norm=Normalize(vmin=0)), values=[10, 20, 30])
limits("values, limits", unscaled(norm=Normalize(0, 30)), values=[10, 20, 30])
limits("values, log ends", unscaled(norm=LogNorm(1, 1e4)), values=[1, 10, 100, 1000, 10000], extend="both", extendfrac="auto")
four2 = ListedColormap(["red", "lime", "blue", "black"])
steps = lambda **k: lambda: ScalarMappable(norm=BoundaryNorm([0, 2, 4, 8, 12], 4), cmap=four2)
limits("steps, values", steps(), values=[1, 3, 5, 11])
limits("steps, values, proportional", steps(), values=[1, 3, 5, 11], spacing="proportional")
limits("steps, values, ends", steps(), values=[1, 3, 5, 11], extend="both", extendfrac="auto")
dots = lambda c, **k: lambda: plt.figure().add_subplot().scatter([0, 1], [0, 1], c=c, cmap=rgb3, **k)
limits("one value", dots([5, 5]), boundaries=[0, 4, 6, 10])
limits("one value, 0", dots([0, 0]), boundaries=[-1, -.05, .05, 1])
limits("two values", dots([2, 8]), boundaries=[0, 4, 6, 10])
limits("one value, image", lambda: plt.figure().add_subplot().imshow([[5, 5]], cmap=rgb3), boundaries=[0, 4, 6, 10])
limits("one value, values", dots([5, 5]), boundaries=[0, 4, 6, 10], values=[4, 5, 6])
limits("limits turned round", unscaled(norm=Normalize(6, 5)), boundaries=[0, 5.2, 5.8, 10])
limits("boundaries, no values", unscaled(), boundaries=[0, .3, .6, 1])
# the limits a colorbar widens are those of what is plotted: the points' and the images' colors
def spots(name, make, **kw):
    f = plt.figure(figsize=(4, 4)); ax = f.add_axes([.1, .1, .6, .8]); ax.set_axis_off()
    m = make(ax); f.colorbar(m, cax=f.add_axes([.8, .1, .1, .8]), **kw)
    print(name, color(f, .25, .3), color(f, .55, .7), [round(float(v), 4) for v in m.get_clim()]); plt.close("all")
def two(c, **k):
    def make(ax):
        ax.set_xlim(0, 4); ax.set_ylim(0, 4)
        return ax.scatter([1, 3], [1, 3], c=c, cmap=rgb3, s=900, **k)
    return make
ends = dict(boundaries=[0, 4, 6, 10])
spots("points", two([5, 5]), **ends)
spots("points, 0", two([0, 0]), boundaries=[-1, -.05, .05, 1])
spots("points, two values", two([2, 8]), **ends)
spots("points, a norm", two([5, 5], norm=Normalize()), **ends)
spots("points, limits given", two([4, 8], vmin=5, vmax=5), **ends)
spots("points, one left out", two([float("nan"), 5]), **ends)
spots("points, alpha", two([5, 5], alpha=.5), **ends)
spots("points, alphas", two([5, 5], alpha=[1, .5]), **ends)
spots("points, alpha array", two([5, 5], alpha=np.array([1, .5])), **ends)
spots("points, edges of their color", two([5, 5], edgecolors="face", linewidths=30), **ends)
spots("points, edges", two([5, 5], edgecolors="blue", linewidths=3), **ends)
pic = lambda X, **k: lambda ax: ax.imshow(X, cmap=rgb3, aspect="auto", **k)
spots("image", pic([[5, 5], [5, 5]]), **ends)
spots("image, a norm", pic([[5, 5], [5, 5]], norm=Normalize()), **ends)
spots("image, missing", pic([[5, float("nan")], [5, 5]]), **ends)
spots("image, alpha", pic([[5, 5], [5, 5]], alpha=.5), **ends)
spots("image, limits given", pic([[4, 9], [5, 5]], vmin=5, vmax=5), **ends)
# (the colors a colormap has for missing values, and for those below and above the limits, kept)
nan, inf = float("nan"), float("inf")
all3 = ListedColormap(["blue", "white", "red"], bad="black", under="lime", over="orange")
def pair(kind, u, v, **k):
    # (u at the lower left and v at the upper right, as an image's cells or as points)
    def make(ax):
        if kind == "image":
            return ax.imshow([[0, v], [u, 0]], cmap=all3, aspect="auto", **k)
        ax.set_xlim(0, 4); ax.set_ylim(0, 4)
        return ax.scatter([1, 3, 9], [1, 3, 9], c=[u, v, 0], cmap=all3, s=900, plotnonfinite=True, **k)
    return make
near = dict(boundaries=[-1, -.05, .05, 1])
for kind in ("image", "points"):
    for name, u, v, k in (("missing", 0, nan, {}), ("infinite", -inf, inf, {}), ("below and above", -3, 3, dict(vmin=0, vmax=0)),
                          ("missing, below", nan, -3, dict(vmin=0, vmax=0)), ("missing, a norm", nan, 0, dict(norm=Normalize())),
                          ("missing, alpha", 0, nan, dict(alpha=.5)), ("above, alpha", nan, 3, dict(vmin=0, vmax=0, alpha=.2)),
                          ("limits kept", nan, 1, {}), ("missing, steps", nan, 3, dict(norm=BoundaryNorm([-1, 0, 1, 2], 3)))):
        spots("%s, %s" % (kind, name), pair(kind, u, v, **k), **({} if name == "missing, steps" else near))
def named(ax):
    return ax.imshow([[0, nan], [0, 0]], cmap="viridis", aspect="auto")
spots("image, a colormap's name", named, **near)
spots("points, all missing", lambda ax: (ax.set_xlim(0, 4), ax.set_ylim(0, 4), ax.scatter([1, 3], [1, 3], c=[nan, nan], cmap=all3, s=900, plotnonfinite=True))[2], **near)
