# matplotlib's color mapping as matplotlib's (the Codex audit B90, items 5-9 and 27-29): scatter's norm= (Normalize,
# LogNorm, BoundaryNorm, 'log') and vmin/vmax, a norm with vmin refused, equal bounds the first color, NaN and
# infinite colors not drawn; rcParams['image.cmap'] as the default colormap; imshow with vmin > vmax refused and an
# empty image; get_cmap(name, lut) and resampled() of matplotlib's listed colormaps.  The scatter colors are read
# from the SVG in Sagebrush and from the facecolors in matplotlib.  test/mpl-oracle.json records what CPython with
# matplotlib prints (test/mpl_oracle_gen.py), which test/mpl-colormapping.test.ts compares Sagebrush's with.
import re, warnings
import numpy as np
import matplotlib
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, Normalize, LogNorm, BoundaryNorm, to_hex
warnings.simplefilter("ignore")
C = ListedColormap(["red", "blue"])
def fills(**kw):
    fig, ax = plt.subplots(); ax.scatter(**kw)
    if hasattr(fig, "_svg"):
        svg = fig._svg()
        out = re.findall(r'<(?:circle|path)[^>]*fill="([^"]+)"[^>]*/>', svg)
        out = [o for o in out if o not in ("none", "white", "#ffffff", "currentColor")]
    else:
        fig.canvas.draw(); fc = ax.collections[0].get_facecolors()
        out = ["rgba(0, 0, 0, 0)" if c[3] == 0 else to_hex(c) for c in fc]
    plt.close(fig)
    return out
def r(label, f):
    try: print(label, f())
    except Exception as e: print(label, type(e).__name__, e)
r("norm", lambda: fills(x=[0, 1], y=[0, 1], c=[1., 2.], norm=Normalize(0, 10), cmap=C))
r("lognorm", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[1., 9., 50.], norm=LogNorm(1, 100), cmap=C))
r("boundarynorm", lambda: fills(x=[0, 1, 2, 3], y=[0, 1, 2, 3], c=[0.5, 1.5, -1., 3.], norm=BoundaryNorm([0, 1, 2], 2), cmap=C))
r("vmin vmax", lambda: fills(x=[0, 1], y=[0, 1], c=[1., 2.], vmin=0, vmax=10, cmap=C))
r("norm and vmin", lambda: fills(x=[0, 1], y=[0, 1], c=[1., 2.], norm=Normalize(0, 10), vmin=0, cmap=C))
r("norm log str", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[1., 9., 50.], norm="log", cmap=C))
r("constant", lambda: fills(x=[0], y=[0], c=[3.0], cmap=C))
r("constant two", lambda: fills(x=[0, 1], y=[0, 1], c=[3.0, 3.0], cmap=C))
r("nan", lambda: fills(x=[0, 1], y=[0, 1], c=[np.nan, 0.], vmin=0, vmax=1, cmap=C))
r("inf", lambda: fills(x=[0, 1], y=[0, 1], c=[np.inf, 0.], vmin=0, vmax=1, cmap=C))
r("viridis default", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[0., 0.5, 1.]))
def rc():
    with matplotlib.rc_context({"image.cmap": "plasma"}):
        return fills(x=[0, 1], y=[0, 1], c=[0., 1.])
r("image.cmap plasma", rc)
def clim():
    fig, ax = plt.subplots(); sc = ax.scatter([0, 1], [0, 1], c=[1., 2.], norm=Normalize(0, 10), cmap=C)
    out = (sc.get_clim(), sc.get_cmap().name); plt.close(fig); return out
r("clim and cmap", clim)
def clim2():
    fig, ax = plt.subplots(); sc = ax.scatter([0, 1], [0, 1], c=[1, 2])
    out = sc.get_clim(); plt.close(fig); return "%r" % (out,)
r("clim ints", clim2)


# the default colormap, imshow's refusals and empty images, resampled listed colormaps
def rc_default():
    with matplotlib.rc_context({"image.cmap": "plasma"}):
        fig, ax = plt.subplots()
        im = ax.imshow([[0., 1.]])
        sc = ax.scatter([0, 1], [0, 1], c=[0., 1.])
        out = (im.get_cmap().name, sc.get_cmap().name, plt.get_cmap().name)
        plt.close(fig)
        return out
r("image.cmap default", rc_default)
def reversed_limits():
    fig, ax = plt.subplots()
    try:
        ax.imshow([[0., 1.]], vmin=1, vmax=0)
        fig.savefig("/dev/null", format="svg")
    finally:
        plt.close(fig)
r("imshow vmin > vmax", reversed_limits)
def empty():
    fig, ax = plt.subplots()
    im = ax.imshow(np.zeros((0, 1)))
    drawn = ("data:image/png" in fig._svg()) if hasattr(fig, "_svg") else bool(ax.get_images()[0].get_array().size)
    out = (tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim()),
           [float(v) for v in im.get_extent()], drawn)
    plt.close(fig)
    return out
r("empty image", empty)
r("get_cmap viridis 1", lambda: tuple(int(v) for v in plt.get_cmap("viridis", 1)(0, bytes=True)))
r("get_cmap viridis 3", lambda: np.asarray(plt.get_cmap("viridis", 3)([0, 1, 2], bytes=True)).tolist())
r("cm.get_cmap plasma 2", lambda: np.asarray(matplotlib.cm.get_cmap("plasma", 2)([0, 1], bytes=True)).tolist() if hasattr(matplotlib.cm, "get_cmap") else np.asarray(matplotlib.colormaps["plasma"].resampled(2)([0, 1], bytes=True)).tolist())
r("resampled viridis 2", lambda: np.asarray(matplotlib.colormaps["viridis"].resampled(2)([0, 1], bytes=True)).tolist())
r("resampled tab10 3", lambda: np.asarray(matplotlib.colormaps["tab10"].resampled(3)([0, 1, 2], bytes=True)).tolist())
r("resampled magma_r 4", lambda: np.asarray(matplotlib.colormaps["magma_r"].resampled(4)([0, 1, 2, 3], bytes=True)).tolist())
r("resampled name", lambda: (matplotlib.colormaps["viridis"].resampled(5).name, matplotlib.colormaps["viridis"].resampled(5).N))
