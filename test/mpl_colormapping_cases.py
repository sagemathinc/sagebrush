# matplotlib's color mapping as matplotlib's (the Codex audit B90, items 5-9 and 27-29): scatter's norm= (Normalize,
# LogNorm, BoundaryNorm, 'log') and vmin/vmax, a norm with vmin refused, equal bounds the first color, NaN and
# infinite colors not drawn; rcParams['image.cmap'] as the default colormap; imshow with vmin > vmax refused and an
# empty image; get_cmap(name, lut) and resampled() of matplotlib's listed colormaps; scatter's c as matplotlib parses
# it (numbers or colors, counts), points with an invalid value left out, bad norms.  The scatter colors are read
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
    fig, ax = plt.subplots(); sc = ax.scatter(**kw)
    if hasattr(fig, "_svg"):
        svg = fig._svg()
        g = re.findall(r'<(?:circle|rect|path)[^>]*/>', svg)
        out = []
        for e in g:
            m = re.search(r'fill="([^"]+)"', e); st = re.search(r'stroke="([^"]+)"', e)
            if m and m.group(1) not in ("none", "white", "#ffffff", "currentColor"):
                out.append(m.group(1) + ("/" + to_hex(st.group(1)) if st and st.group(1) != "currentColor" else ""))
        clim = sc.get_clim() if hasattr(sc, "get_clim") else None
    else:
        fig.canvas.draw(); col = ax.collections[0]; fc = col.get_facecolors(); ec = col.get_edgecolors()
        offs = col.get_offsets()
        n = len(offs) if not np.ma.is_masked(offs) else int((~np.ma.getmaskarray(offs).any(axis=1)).sum())
        out = []
        for i in range(len(fc) if len(fc) > 1 else n):
            c = fc[i] if len(fc) > 1 else (fc[0] if len(fc) else None)
            if c is None or c[3] == 0:
                continue
            e = ec[i] if len(ec) > 1 else (ec[0] if len(ec) else None)
            out.append(to_hex(c) + ("/" + to_hex(e) if kw.get("edgecolors") not in (None, "face") and e is not None else ""))
        clim = col.get_clim()
    plt.close(fig)
    return out, tuple(None if v is None else float(v) for v in clim) if clim is not None else None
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


# masked colors, scale names with bounds, numeric and color c, wrong counts, a map of no colors, bad norms, empty images
r("nan alpha", lambda: fills(x=[0, 1], y=[0, 1], c=[np.nan, 0.], vmin=0, vmax=1, cmap=C, alpha=.8))
r("nan edge", lambda: fills(x=[0, 1], y=[0, 1], c=[np.nan, 0.], vmin=0, vmax=1, cmap=C, edgecolors="lime"))
r("lognorm zero alpha", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[0., 1., 10.], norm=LogNorm(1, 10), cmap=C, alpha=.8))
r("log str with bounds", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[1., 9., 50.], norm="log", vmin=1, vmax=100, cmap=C))
r("linear str with bounds", lambda: fills(x=[0, 1], y=[0, 1], c=[1., 9.], norm="linear", vmin=0, vmax=100, cmap=C))
r("undrawn point", lambda: fills(x=[np.nan, 1., 2.], y=[0., 1., 2.], c=[100., 1., 2.], cmap=C))
r("all invalid", lambda: fills(x=[0, 1], y=[0, 1], c=[np.nan, np.inf], cmap=C))
r("all invalid vmax", lambda: fills(x=[0, 1], y=[0, 1], c=[np.nan, np.inf], vmax=1, cmap=C))
r("tuple of values", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=(1., 2., 3.), norm=Normalize(0, 10), cmap=C))
r("column values", lambda: fills(x=[0, 1], y=[0, 1], c=np.array([[1.], [2.]]), norm=Normalize(0, 10), cmap=C))
r("one value two points", lambda: fills(x=[0, 1], y=[0, 1], c=[.25], cmap=C))
r("rgb tuple one point", lambda: fills(x=[0], y=[0], c=(1, 0, 0)))
r("rgb tuple two points", lambda: fills(x=[0, 1], y=[0, 1], c=(1, 0, 0)))
r("rgb row", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=np.array([[0, 0, 1]])))
r("rgba out of range", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=[(2, 0, 0)]))
r("color names", lambda: fills(x=[0, 1], y=[0, 1], c=["red", "blue"]))
r("color names wrong count", lambda: fills(x=[0, 1, 2], y=[0, 1, 2], c=["red", "blue"]))
r("bad c", lambda: fills(x=[0, 1], y=[0, 1], c=["red", 3]))
r("zero-entry map boundary", lambda: fills(x=[0, 1], y=[0, 1], c=[.5, 1.5], norm=BoundaryNorm([0, 1, 2], 2), cmap=plt.get_cmap("viridis", 0)))
r("bad norm", lambda: fills(x=[0, 1], y=[0, 1], c=[1., 2.], norm=1))
def empty_img(**kw):
    fig, ax = plt.subplots(); im = ax.imshow(np.zeros((0, 1)), **kw); out = im.get_clim(); plt.close(fig); return out
r("empty image reversed", lambda: empty_img(vmin=1, vmax=0))
r("empty image", lambda: empty_img())
r("empty image vmin", lambda: empty_img(vmin=2))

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


# drawn markers with their edges: a color the norm masks or 'none' unfilled, its edge still drawn; c='none' under alpha;
# all values left out through TwoSlopeNorm and with vmin > vmax; get_cmap() with colors given; empty images
from matplotlib.colors import TwoSlopeNorm
def marks(**kw):
    fig, ax = plt.subplots(); sc = ax.scatter(**kw)
    if hasattr(fig, "_svg"):
        out = []
        for e in re.findall(r'<(?:circle|rect|path)[^>]*/>', fig._svg()):
            f = re.search(r'fill="([^"]+)"', e); st = re.search(r'stroke="([^"]+)"', e)
            if f and f.group(1) in ("white", "#ffffff", "currentColor"):
                continue
            face = f.group(1) if f else None
            edge = to_hex(st.group(1)) if st and st.group(1) != "currentColor" else None
            if face in (None, "none") and edge is None:
                continue
            out.append(("none" if face in (None, "none") else face) + ("/" + edge if edge else ""))
        clim = sc.get_clim()
    else:
        fig.canvas.draw(); col = ax.collections[0]; fc = col.get_facecolors(); ec = col.get_edgecolors(); n = len(col.get_offsets())
        out = []
        for i in range(n):
            c = fc[i % len(fc)] if len(fc) else None; e = ec[i % len(ec)] if len(ec) else None
            face = "none" if c is None or c[3] == 0 else to_hex(c)
            edge = None if e is None or e[3] == 0 or kw.get("edgecolors") in (None, "face") else to_hex(e)
            if face == "none" and edge is None:
                continue
            out.append(face + ("/" + edge if edge else ""))
        clim = col.get_clim()
    plt.close(fig)
    return out, tuple(None if v is None else float(v) for v in clim)
r("lognorm masked with edge", lambda: marks(x=[0, 1, 2], y=[0, 1, 2], c=[0., 1., 10.], norm=LogNorm(1, 10), cmap=C, edgecolors="lime"))
r("none color with edge", lambda: marks(x=[0, 1], y=[0, 1], c=[0., 1.], cmap=ListedColormap(["none", "red"]), edgecolors="lime"))
r("lognorm masked alpha", lambda: marks(x=[0, 1, 2], y=[0, 1, 2], c=[0., 1., 10.], norm=LogNorm(1, 10), cmap=C, alpha=.8))
r("c none alpha edge", lambda: marks(x=[0, 1], y=[0, 1], c="none", alpha=.8, edgecolors="lime"))
r("all invalid twoslope", lambda: marks(x=[0, 1], y=[0, 1], c=[np.nan, np.inf], norm=TwoSlopeNorm(1), cmap=C))
r("all invalid vmin>vmax", lambda: marks(x=[0, 1], y=[0, 1], c=[np.nan, np.inf], vmin=1, vmax=0, cmap=C))
def gc():
    with matplotlib.rc_context({"image.cmap": "plasma"}):
        fig, ax = plt.subplots(); n = ax.scatter([0, 1], [0, 1], c="red").get_cmap().name; plt.close(fig); return n
r("explicit colors get_cmap", gc)
def em(d, **kw):
    fig, ax = plt.subplots(); im = ax.imshow(d, **kw); out = im.get_clim(); plt.close(fig); return out
r("empty linear vmin>vmax", lambda: em(np.zeros((0, 1)), norm="linear", vmin=1, vmax=0))
r("empty rgba", lambda: em(np.zeros((0, 2, 4))))


# alpha over a transparent entry of the map (black at that alpha); numeric-looking strings as gray levels; the default
# colormap kept from when colors were given; a norm's bounds read as they are now; c=[] painting nothing; an empty
# image made visible drawing nothing
r("none color alpha", lambda: marks(x=[0, 1], y=[0, 1], c=[0., 1.], cmap=ListedColormap(["none", "red"]), alpha=.8))
r("string gray levels", lambda: marks(x=[0, 1], y=[0, 1], c=np.array(["0.0", "0.5"])))
r("string gray levels list", lambda: marks(x=[0, 1], y=[0, 1], c=["0.25", "red"]))
def gc2():
    with matplotlib.rc_context({"image.cmap": "plasma"}):
        fig, ax = plt.subplots(); a = ax.scatter([0, 1], [0, 1], c="red"); b = ax.scatter([0, 1], [0, 1], c="red", cmap="inferno")
    out = a.get_cmap().name, b.get_cmap().name; plt.close(fig); return out
r("explicit colors get_cmap after the context", gc2)
def live():
    n = Normalize(0, 10); fig, ax = plt.subplots(); sc = ax.scatter([0, 1], [0, 1], c=[1, 2], norm=n); n.vmax = 20
    out = sc.get_clim(); plt.close(fig); return tuple(float(v) for v in out)
r("scatter clim live", live)
r("empty c", lambda: marks(x=[0, 1], y=[0, 1], c=[]))
def vis():
    import io
    fig, ax = plt.subplots(); im = ax.imshow(np.zeros((0, 1)), extent=(0, 1, 0, 1)); im.set_visible(True)
    b = io.StringIO(); fig.savefig(b, format="svg"); plt.close(fig); return b.getvalue().count("<image")
r("empty image made visible", vis)
# no colors with an edge color (unfilled outlines); a 0-d string array for two points
r("empty c with edge", lambda: marks(x=[0, 1], y=[0, 1], c=[], edgecolors="lime"))
r("0-d string c", lambda: marks(x=[0, 1], y=[0, 1], c=np.array("0.25")))
# alpha arrays refused: one value for two points, a value past 1
r("alpha array too short", lambda: marks(x=[0, 1], y=[0, 1], c=[0., 1.], alpha=[.2]))
r("alpha array past 1", lambda: marks(x=[0, 1], y=[0, 1], c=[0., 1.], alpha=[.2, 1.8]))
# a NaN alpha refused; a refused scatter leaving a shared norm unset
r("alpha array with NaN", lambda: marks(x=[0, 1], y=[0, 1], c=[0., 1.], cmap=C, alpha=[np.nan, .8]))
def refused_norm():
    n = Normalize(); fig, ax = plt.subplots()
    try:
        ax.scatter([0, 1], [0, 1], c=[0., 1.], norm=n, alpha=[.2, 1.8])
    except ValueError:
        pass
    plt.close(fig)
    return marks(x=[0, 1], y=[0, 1], c=[10., 20.], norm=n, cmap=C)
r("a refused scatter, the norm reused", refused_norm)
