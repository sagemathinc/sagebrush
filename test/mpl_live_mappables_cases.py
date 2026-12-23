"""Images, scatters and colorbars after their norm, limits, colormap or data change: the colors drawn, the getters and
the colorbar's range and ticks. Run by Matplotlib 3.11.1 for the expected output (mpl_live_mappables_cases.out), and by
Sagebrush, whose drawn colors are read from the SVG it writes."""
import io
import re
import numpy as np
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
from matplotlib.cm import ScalarMappable
from matplotlib.collections import LineCollection
from matplotlib.colors import BoundaryNorm, ListedColormap, LogNorm, Normalize, TwoSlopeNorm

try:
    from _graphics import Image as _Image
except ImportError:
    _Image = None
A = [[0.0, 1.0, 2.0], [3.0, 4.0, 5.0]]


def svg(fig):
    b = io.StringIO()
    fig.savefig(b, format="svg")
    return b.getvalue()


def hexes(rows):
    return " ".join("#%02x%02x%02x" % tuple(int(round(c * 255)) for c in r[:3]) + ("" if r[3] == 1 else "/%.2f" % r[3])
                    for r in rows)


def pixels(im):
    """the image's cells as drawn"""
    fig = im.axes.figure if hasattr(im, "axes") else plt.gcf()
    if _Image is None:
        fig.canvas.draw()
        A_ = im.get_array()
        px = np.asarray(im.to_rgba(A_, bytes=True))
    else:
        import base64
        import _png
        href = re.findall(r'<image href="data:image/png;base64,([^"]*)"', svg(fig))[0]
        px = np.round(np.asarray(_png.read(io.BytesIO(base64.b64decode(href)))) * 255).astype(int)
    return hexes((px.reshape(-1, px.shape[-1]) / 255).tolist())


def points(sc):
    """the scatter's faces as drawn"""
    fig = plt.gcf()
    if _Image is None:
        fig.canvas.draw()
        return hexes(np.asarray(sc.get_facecolors()).tolist())
    out, drawn = [], svg(fig)
    whole = re.findall(r'<g fill-opacity="([^"]*)" stroke-opacity', drawn)  # (one alpha for every point: their group's)
    for c in re.findall(r'<circle [^>]*fill="([^"]*)"(?: fill-opacity="([^"]*)")?', drawn):
        rgba = matplotlib.colors.to_rgba(c[0]) if not c[0].startswith("rgba") else tuple(
            float(v) / (255 if i < 3 else 1) for i, v in enumerate(c[0][5:-1].split(",")))
        out.append(rgba[:3] + (float(c[1]) if c[1] else float(whole[0]) if whole else rgba[3],))
    return hexes(out)


def clean(v):
    return "None" if v is None else "%.6g" % v


def lims(m):
    return " ".join(clean(v) for v in m.get_clim())


def bar(cb):
    ax = cb.ax
    a = "x" if cb.orientation == "horizontal" else "y"
    lim = getattr(ax, "get_%slim" % a)()
    plt.gcf().canvas.draw()
    ticks = [t for t in getattr(ax, "get_%sticks" % a)() if min(lim) * (1 - 1e-9) - 1e-9 <= t <= max(lim) * (1 + 1e-9) + 1e-9]
    return "lim %s  range %s  scale %s  ticks %s" % (" ".join(clean(v) for v in lim), " ".join(clean(v) for v in (cb.vmin, cb.vmax)),
                                          getattr(ax, "get_%sscale" % a)(), " ".join(clean(v) for v in ticks))


def case(f):
    plt.close("all")
    print("==", f.__name__)
    try:
        f()
    except Exception as e:
        print("%s: %s" % (type(e).__name__, str(e).split("\n")[0]))
    return f


@case
def image_set_clim():
    im = plt.imshow(A)
    print(pixels(im))
    im.set_clim(0, 10)
    print(im.get_clim(), pixels(im))
    im.set_clim((2, 4))
    print(im.get_clim(), pixels(im))
    im.set_clim(vmax=20)
    print(im.get_clim(), pixels(im))


@case
def image_norm_bounds():
    im = plt.imshow(A)
    im.norm.vmax = 10
    im.norm.vmin = -10
    print(im.get_clim(), pixels(im))


@case
def image_given_norm():
    n = Normalize(0, 5)
    im = plt.imshow(A, norm=n)
    n.vmax = 50
    print(im.get_clim(), im.norm is n, pixels(im))


@case
def image_colormap():
    im = plt.imshow(A, cmap="gray")
    im.set_cmap("magma")
    print(im.get_cmap().name, im.cmap.name, pixels(im))
    im.set_cmap(ListedColormap(["red", "lime", "blue"]))
    print(pixels(im))
    im.cmap = "plasma"
    print(im.get_cmap().name, pixels(im))
    im.set_cmap(None)
    print(im.get_cmap().name)
    im.set_cmap("nosuch")


@case
def image_set_norm():
    im = plt.imshow([[1, 10], [100, 1000]])
    im.set_norm(LogNorm())
    print(pixels(im), lims(im))
    im.set_norm("linear")
    print(lims(im), pixels(im), lims(im))
    im.norm = LogNorm(1, 1e6)
    print(im.get_clim(), pixels(im))
    im.set_norm(None)
    print(type(im.norm).__name__, pixels(im))
    im.set_norm(3)


@case
def image_set_data():
    im = plt.imshow(A)
    im.set_data([[5, 4, 3], [2, 1, 0]])
    print(im.get_clim(), pixels(im), np.asarray(im.get_array()).tolist())
    im.set_data([[50, 40, 30], [20, 10, 0]])
    print(im.get_clim(), pixels(im))
    im.autoscale()
    print(im.get_clim(), pixels(im))
    im.set_array(np.array([[1.0, np.nan, 3.0]]))
    print(im.get_clim(), pixels(im), im.get_extent())
    print(plt.gca().get_xlim(), plt.gca().get_ylim())


@case
def image_set_data_refused():
    im = plt.imshow(A)
    im.set_data([1, 2, 3])


@case
def image_set_data_strings():
    im = plt.imshow(A)
    im.set_data([["a", "b"]])


@case
def image_data_copied():
    a = np.array(A)
    im = plt.imshow(a)
    a[:] = 0
    im.set_clim(0, 5)
    print(pixels(im))
    im.set_data(a)
    a[:] = 5
    print(pixels(im))


@case
def image_rgb():
    im = plt.imshow(np.array([[[1.0, 0, 0], [0, 1.0, 0]]]))
    print(pixels(im))
    im.set_data(np.array([[[0, 0, 255], [255, 255, 0]]], dtype=np.uint8))
    print(pixels(im))
    im.set_data([[0.0, 1.0]])
    print(pixels(im), im.get_clim())


@case
def image_alpha():
    im = plt.imshow([[0, 1]], alpha=0.5)
    print(im.get_alpha())
    im.set_alpha(None)
    print(im.get_alpha(), pixels(im))


@case
def image_reversed_limits():
    im = plt.imshow(A)
    im.set_clim(5, 0)
    print(pixels(im))


@case
def image_nothing_to_scale():
    m = ScalarMappable()
    m.autoscale()


@case
def bar_follows_limits():
    im = plt.imshow(A)
    cb = plt.colorbar(im)
    print(bar(cb))
    im.set_clim(0, 20)
    print(bar(cb))
    im.norm.vmin = -20
    print(bar(cb))


@case
def bar_follows_log():
    n = LogNorm(1, 100)
    cb = plt.colorbar(plt.imshow([[1, 100]], norm=n))
    print(bar(cb))
    n.vmax = 10000
    print(bar(cb))


@case
def bar_follows_mappable():
    fig, ax = plt.subplots()
    m = ScalarMappable(norm=Normalize(0, 10), cmap="viridis")
    cb = fig.colorbar(m, ax=ax, orientation="horizontal", label="mm")
    m.set_clim(0, 20)
    print(bar(cb), cb.ax.get_xlabel())


@case
def bar_keeps_given_ticks():
    im = plt.imshow(A)
    cb = plt.colorbar(im, ticks=[0, 2, 4])
    im.set_clim(1, 8)
    print(bar(cb))
    im.set_norm(Normalize(0, 100))
    print(bar(cb))


@case
def bar_new_norm():
    im = plt.imshow([[1, 10], [100, 1000]])
    cb = plt.colorbar(im)
    im.set_norm(LogNorm(1, 1000))
    print(bar(cb))
    im.set_norm(BoundaryNorm([0, 10, 100, 1000], 256))
    print(" ".join(clean(v) for v in cb.ax.get_ylim()), " ".join(clean(v) for v in cb.ax.get_yticks()))
    im.set_norm(Normalize(0, 1000))
    print(bar(cb))


@case
def bar_autoscaled():
    im = plt.imshow(A)
    cb = plt.colorbar(im)
    im.set_data([[0, 100, 200]])
    print(bar(cb))
    im.autoscale()
    print(bar(cb))


@case
def bar_of_one_value():
    im = plt.imshow([[5.0, 5.0]])
    print(im.get_clim(), pixels(im))
    cb = plt.colorbar(im)
    print(" ".join(clean(v) for v in im.get_clim()), pixels(im), bar(cb))


@case
def bar_of_zero():
    im = plt.imshow([[0, 0]])
    cb = plt.colorbar(im)
    print(" ".join(clean(v) for v in im.get_clim()), pixels(im), bar(cb))


@case
def bar_unscaled():
    fig, ax = plt.subplots()
    m = ScalarMappable()
    cb = fig.colorbar(m, ax=ax)
    print(m.get_clim(), bar(cb))
    m.set_array([3, 7])
    print(m.get_clim())
    m.autoscale()
    print(m.get_clim(), bar(cb))


@case
def bar_after_line():
    im = plt.imshow(A)
    cb = plt.colorbar(im)
    cb.ax.axhline(3, color="#fe0102")
    before = svg(plt.gcf()).count("#fe0102")
    im.set_clim(0, 9)
    print(before, svg(plt.gcf()).count("#fe0102"), bar(cb))


@case
def two_images_one_norm():
    n = Normalize(0, 5)
    f, (a, b) = plt.subplots(1, 2)
    i, j = a.imshow(A, norm=n), b.imshow(A, norm=n)
    cb = f.colorbar(i, ax=b)
    j.set_clim(0, 10)
    print(i.get_clim(), j.get_clim(), bar(cb))


@case
def scatter_limits():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10])
    print(points(sc))
    sc.set_clim(0, 20)
    print(sc.get_clim(), points(sc))
    sc.norm.vmin = -20
    print(points(sc))
    sc.set_cmap("magma")
    print(sc.get_cmap().name, points(sc))
    sc.set_norm(TwoSlopeNorm(5))
    print(points(sc), sc.get_clim())


@case
def scatter_bar():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10])
    cb = plt.colorbar(sc)
    sc.set_clim(0, 50)
    print(bar(cb), points(sc))


@case
def scatter_new_values():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10], alpha=0.5)
    sc.set_array(np.array([10, 5, 0]))
    print(points(sc), sc.get_array().tolist(), sc.get_clim())
    sc.set_array(np.array([0, 50, 100]))
    print(points(sc))
    sc.autoscale()
    print(points(sc), sc.get_clim())


@case
def scatter_more_points():
    sc = plt.scatter([1, 2], [1, 2], c=[0, 10])
    sc.set_offsets([[1, 1], [1.2, 1.5], [1.7, 1.2], [2, 2]])
    sc.set_array(np.array([0, 2, 8, 10]))
    print(points(sc))


@case
def scatter_colors_then_values():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], color="red")
    print(sc.get_clim(), sc.get_array())
    sc.set_array(np.array([0.0, 1.0, 2.0]))
    sc.set_cmap("plasma")
    print(sc.get_clim(), points(sc))


@case
def scatter_alphas():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10], alpha=[0.2, 0.6, 1.0])
    sc.set_clim(0, 20)
    print(points(sc))


@case
def scatter_one_left_out():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, np.nan, 10])
    sc.set_clim(0, 20)
    plt.gcf().canvas.draw()
    print(sc.get_clim(), hexes(np.asarray(sc.get_facecolors()).tolist()[::2]))


@case
def callbacks():
    n = Normalize(0, 1)
    seen = []
    cid = n.callbacks.connect("changed", lambda: seen.append((n.vmin, n.vmax)))
    n.vmin = -1
    n.vmin = -1
    n.autoscale([3, 4])
    with n.callbacks.blocked():
        n.vmax = 100
    n.callbacks.disconnect(cid)
    n.vmax = 5
    print(seen)
    m = ScalarMappable(norm=n)
    m.callbacks.connect("changed", lambda who: seen.append(who is m))
    m.set_clim(1, 2)
    m.set_clim(1, 2)
    m.set_cmap("gray")
    m.changed()
    print(seen[-3:], len(seen))


@case
def scatter_hollow_and_edges():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10], marker="+")
    sc.set_clim(0, 20)
    plt.gcf().canvas.draw()
    print(hexes(np.asarray(sc.get_edgecolors()).tolist()))
    plt.close("all")
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10], edgecolors="face", linewidths=3)
    sc.set_clim(0, 20)
    print(points(sc), hexes(np.asarray(sc.get_edgecolors()).tolist()))


@case
def scatter_values_with_nan():
    sc = plt.scatter([1, 2, 3], [1, 2, 3], c=[0, 5, 10], edgecolors="k")
    sc.set_array(np.array([0, np.nan, 5.0]))
    plt.gcf().canvas.draw()
    print(sc.get_clim(), hexes(np.asarray(sc.get_facecolors()).tolist()))


@case
def scatter_more_offsets():
    sc = plt.scatter([1, 2], [1, 2], c=["red", "blue"])
    sc.set_offsets([[1, 1], [1.2, 1.5], [1.7, 1.2]])
    plt.gcf().canvas.draw()
    print(sc.get_offsets().tolist())


@case
def explicit_cax_used_twice():
    fig, (a, b, c) = plt.subplots(1, 3)
    i, j = a.imshow(A), b.imshow([[10, 20]])
    fig.colorbar(i, cax=c)
    cb = fig.colorbar(j, cax=c)
    j.set_clim(0, 40)
    print(bar(cb), i.colorbar is cb, j.colorbar is cb)


@case
def norm_copies():
    import copy
    n = LogNorm(1, 10)
    im = plt.imshow([[1, 10]], norm=n)
    m = copy.deepcopy(n)
    m.vmax = 100
    print(im.get_clim(), m.vmin, m.vmax, type(m).__name__)


@case
def bar_updated_by_hand():
    im = plt.imshow(A)
    cb = plt.colorbar(im)
    other = ScalarMappable(norm=Normalize(-3, 3), cmap="gray")
    cb.update_normal(other)
    print(bar(cb), cb.mappable is other, cb.cmap.name, cb.norm is other.norm)


@case
def bar_extended():
    im = plt.imshow(A)
    cb = plt.colorbar(im, extend="both")
    im.set_clim(1, 4)
    print(bar(cb), cb.extend)


@case
def image_beyond_the_ends():
    im = plt.imshow(A, cmap=ListedColormap(["red", "lime", "blue"]).with_extremes(under="black", over="white", bad="cyan"))
    im.set_clim(1, 4)
    print(pixels(im))


@case
def image_empty_then_full():
    im = plt.imshow(np.zeros((0, 3)))
    im.set_data([[1.0, 2.0]])
    im.set_clim(0, 4)
    print(im.get_array().shape, im.get_clim())


@case
def image_float32():
    im = plt.imshow(np.array([[0.1, 0.2, 0.7]], dtype=np.float32))
    im.set_clim(0, 0.9)
    print(pixels(im))


def bands(cs):
    """a filled contour's band colors, as drawn"""
    if _Image is None:
        plt.gcf().canvas.draw()
        return hexes(np.asarray(cs.get_facecolors()).tolist())
    import base64
    import _png
    href = re.findall(r'<image href="data:image/png;base64,([^"]*)"', svg(plt.gcf()))[0]
    seen = []
    # (from the bottom row up, along it: the values rise)
    for row in np.asarray(_png.read(io.BytesIO(base64.b64decode(href)))).tolist()[::-1]:
        for c in row:
            if c not in seen and (len(c) == 3 or c[3]):
                seen.append(c)
    return hexes([(list(c) + [1.0])[:4] for c in seen])


@case
def contour_norm():
    n = Normalize(0, 4)
    cs = plt.contourf([[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]], levels=[0, 1, 2, 3, 4], norm=n)
    cb = plt.colorbar(cs)
    print(bands(cs))
    n.vmax = 8
    print(bands(cs), cs.get_clim())
    cs.set_cmap("magma")
    print(bands(cs), cs.get_cmap().name, " ".join(clean(v) for v in cb.ax.get_ylim()))


@case
def contour_without_norm():
    cs = plt.contourf([[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]], levels=[0, 1, 2, 3, 4])
    print(cs.get_clim(), bands(cs))
    cs.set_clim(-4, 4)
    print(cs.get_clim(), bands(cs))
    cs.set_clim(1, 3)
    print(bands(cs))


@case
def contour_given_colors():
    cs = plt.contourf([[0, 1, 2], [0, 1, 2]], levels=[0, 1, 2], colors=["red", "blue"])
    cs.set_clim(0, 100)
    print(bands(cs))


@case
def contour_named_colors():
    for c in (["red", "blue"], ["C1", "0.5"], [(1, 0, 0), (0, 0, 1, 0.6)], "green", ["red", "none"]):
        plt.close("all")
        got = bands(plt.contourf([[0, 1, 2], [0, 1, 2]], levels=[0, 1, 2], colors=c))
        # (a band of one color for all is one color in the reference's list too; one of no color isn't drawn)
        print(c, " ".join(dict.fromkeys(v for v in got.split() if not v.endswith("/0.00"))))
    plt.close("all")
    print(bands(plt.contourf([[0, 1, 2], [0, 1, 2]], levels=[0, 1, 2], colors=["red", (0, 0, 1, 0.2)], alpha=0.4)))


@case
def image_made_with_reversed_limits():
    im = plt.imshow(A, vmin=5, vmax=0)
    print(im.get_clim())
    try:
        svg(plt.gcf())
    except ValueError as e:
        print(e)
    im.set_clim(0, 5)
    print(pixels(im))


@case
def line_collection_colorbars():
    # (a LineCollection has no norm in Sagebrush: it keeps its limits, and those of every colorbar of it, itself)
    segments = [[(0, 0), (1, 1)], [(0, 1), (1, 0)], [(0, .5), (1, .5)]]
    for values in ([1., 2., 5.], [3., 3., 3.], [0., 0., 0.]):
        for o in ("vertical", "horizontal"):
            plt.close("all")
            fig, ax = plt.subplots()
            lc = ax.add_collection(LineCollection(segments, array=np.array(values)))
            cb = fig.colorbar(lc, ax=ax, orientation=o)
            view = cb.ax.get_ylim if o == "vertical" else cb.ax.get_xlim
            show = lambda: [round(float(v), 6) for v in (*lc.get_clim(), *view(), cb.vmin, cb.vmax)]
            print(values, o, show())
            lc.set_clim(0, 10)
            print(show())
            lc.set_clim(4, 4)
            print(show())
            lc.autoscale()
            fig.canvas.draw()
            print(show(), lc.get_colors().round(6).tolist())
            second = fig.colorbar(lc, ax=ax)
            lc.set_clim(-1, 1)
            print(show(), [round(float(v), 6) for v in second.ax.get_ylim()])
