# Colorbars: a BoundaryNorm's bands, ticks and extensions, an RGB image's limits, ticks above or left of an Axes given.
# test/mpl_colorbar_bands.out is Matplotlib 3.11.1's output.
import io
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.cm import ScalarMappable
from matplotlib.colors import BoundaryNorm, ListedColormap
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
