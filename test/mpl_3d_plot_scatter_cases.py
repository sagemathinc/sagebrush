# Axes3D.plot / plot3D (Line3D) and Axes3D.scatter / scatter3D (Path3DCollection) as Matplotlib 3.11.1's: the artists
# returned and their getters (get_data_3d, set_data_3d, _offsets3d, offsets, sizes, colors), the limits autoscaled after
# them (scatter's z margin), zs as one value or keyword, zdir, fmt strings and keywords, the depth shading of a scatter's
# colors once drawn (and before), the order the artists are drawn in with surfaces (their zorder once drawn), legend
# labels, colorbar of a scatter, and three classroom-style figures (a helix with two points, a Lorenz trajectory of
# 10^4 points, a surface with points on it). test/mpl-3d-plot-scatter.test.ts compares the output with Matplotlib's.
import io
import math

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def r(v, k=10):
    if isinstance(v, (list, tuple, np.ndarray)):
        return [r(x, k) for x in (v.tolist() if isinstance(v, np.ndarray) else v)]
    if isinstance(v, (bool, str)) or v is None:
        return v
    if isinstance(v, (int, float, np.integer, np.floating)):
        return round(float(v), k)
    return v


def lims(ax):
    return r([ax.get_xlim(), ax.get_ylim(), ax.get_zlim()])


def case(label, f):
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)
    plt.close("all")


def new():
    return plt.figure().add_subplot(projection="3d")


def data3d(line):
    return [(r(a), np.asarray(a).dtype.name) for a in line.get_data_3d()]


def plot_basic():
    ax = new()
    lines = ax.plot([0, 1, 2], [0, 1, 4], [1, 2, 3])
    ln = lines[0]
    return (len(lines), type(ln).__name__, data3d(ln), lims(ax), ln.get_color(), ln.get_linestyle(), ln.get_label(),
            ax.get_zmargin(), ax.has_data())


case("plot basic", plot_basic)
case("plot3D is plot", lambda: (type(new().plot3D([0, 1], [0, 1], [0, 1])[0]).__name__,
                                 type(plt.figure().add_subplot(projection="3d")).plot3D is
                                 type(plt.figure().add_subplot(projection="3d")).plot))


def zs_forms():
    out = []
    for args, kw in ((([0, 1], [2, 3], 5), {}), (([0, 1], [2, 3]), {"zs": 2}), (([0, 1], [2, 3]), {}),
                     (([0, 1], [2, 3], "r"), {}), (([0.5], [1.5], [0, 1, 2]), {})):
        ax = new()
        ln = ax.plot(*args, **kw)[0]
        out.append((data3d(ln), lims(ax)))
    return out


case("zs forms", zs_forms)


def zdirs():
    out = []
    for zdir in ("x", "y", "z", "-x", "-y"):
        ax = new()
        ln = ax.plot([0, 1], [2, 3], 5, zdir=zdir)[0]
        out.append((zdir, data3d(ln), lims(ax)))
    return out


case("zdir", zdirs)


def styles():
    ax = new()
    a = ax.plot([0, 1], [0, 1], [0, 1], "r--o", label="a")[0]
    b = ax.plot([0, 1], [0, 1], [1, 0], color="g", lw=3, ls=":")[0]
    c = ax.plot([0, 1], [1, 0], [0, 1])[0]
    d = ax.plot([0, 1], [1, 0], [1, 1], "^", markersize=4)[0]
    return [(x.get_color(), x.get_linestyle(), x.get_marker(), x.get_linewidth(), x.get_markersize(), x.get_label())
            for x in (a, b, c, d)]


case("styles", styles)


def set_data():
    ax = new()
    ln = ax.plot([0, 1], [0, 1], [0, 1])[0]
    before = lims(ax)
    ln.set_data_3d([5, 6, 7], [1, 2, 3], [0, 0, 9])
    after = [r(a) for a in ln.get_data_3d()]
    ln.set_data_3d(([1, 2], [3, 4], [5, 6]))
    one = [r(a) for a in ln.get_data_3d()]
    ln.set_3d_properties(zs=4, zdir="y")
    props = [r(a) for a in ln.get_data_3d()]
    return before, after, one, props, lims(ax)


case("set_data_3d", set_data)
case("set_data_3d scalar", lambda: new().plot([0, 1], [0, 1], [0, 1])[0].set_data_3d(1, [2], [3]))
case("zs twice", lambda: new().plot([0, 1], [0, 1], [0, 1], zs=[1, 2]))


def plot_two():
    ax = new()
    ax.plot([0, 1], [0, 1], [0, 1])
    ax.plot([-3, 1], [0, 10], [0, -1])
    return lims(ax)


case("plot twice", plot_two)


def plot_nan():
    ax = new()
    ln = ax.plot([0, np.nan, 2, 3], [0, 1, np.inf, 3], [1, 2, 3, 4])[0]
    ax.figure.canvas.draw()
    return lims(ax), data3d(ln)


case("plot nan", plot_nan)


def scatter_basic():
    ax = new()
    sc = ax.scatter([0, 1, 2], [0, 1, 4], [3, 1, 2])
    pre = (type(sc).__name__, r(sc.get_offsets()), [(r(a), np.asarray(a).dtype.name) for a in sc._offsets3d],
           r(sc.get_sizes()), r(sc.get_facecolor()), sc.get_depthshade(), ax.get_zmargin(), lims(ax), sc.get_label())
    ax.figure.canvas.draw()
    post = (r(sc.get_facecolor()), r(sc.get_edgecolor()), r(sc.get_offsets()), r(sc.get_sizes()))
    return pre, post


case("scatter basic", scatter_basic)
case("scatter3D is scatter", lambda: type(new().scatter3D([0, 1], [0, 1], [0, 1])).__name__)


def scatter_sizes():
    ax = new()
    sc = ax.scatter([0, 1, 2, 3], [0, 1, 0, 1], [0, 0, 1, 1], s=[10, 20, 30, 40], c=["r", "g", "b", "k"])
    pre = (r(sc.get_sizes()), r(sc.get_facecolor()))
    ax.figure.canvas.draw()
    return pre, r(sc.get_sizes()), r(sc.get_facecolor())


case("scatter sizes and colors", scatter_sizes)


def scatter_mapped():
    rng = np.random.default_rng(42)
    x, y, z = rng.standard_normal((3, 30))
    fig = plt.figure()
    ax = fig.add_subplot(projection="3d")
    sc = ax.scatter(x, y, z, c=z, cmap="viridis")
    cb = fig.colorbar(sc)
    fig.canvas.draw()
    fc = sc.get_facecolor()
    return (lims(ax), r(sc.get_clim()), r(sc.get_array()[:4]), len(fc), r(fc[:3], 8), r(fc.sum(axis=0), 8),
            r([cb.vmin, cb.vmax]))


case("scatter mapped", scatter_mapped)


def scatter_vmin():
    ax = new()
    sc = ax.scatter([0, 1, 2], [0, 1, 2], [0, 1, 2], c=[0, 5, 10], cmap="plasma", vmin=2, vmax=8, depthshade=False)
    ax.figure.canvas.draw()
    return r(sc.get_clim()), r(sc.get_facecolor(), 8)


case("scatter vmin vmax", scatter_vmin)


def scatter_options():
    out = []
    for kw in ({"depthshade": False}, {"alpha": 0.5}, {"alpha": 0.5, "depthshade": False}, {"color": "red", "s": 40},
               {"depthshade_minalpha": 0.6}, {"marker": "^", "c": "k"}):
        ax = new()
        sc = ax.scatter([0, 1, 2], [0, 2, 1], [1, 0, 2], **kw)
        ax.figure.canvas.draw()
        out.append((sorted(kw.items()), r(sc.get_facecolor(), 8)))
    return out


case("scatter options", scatter_options)


def scatter_zdir():
    out = []
    for zdir in ("x", "y", "z"):
        ax = new()
        sc = ax.scatter([0, 1], [2, 3], [4, 5], zdir=zdir)
        out.append((zdir, [r(a) for a in sc._offsets3d], r(sc.get_offsets()), lims(ax)))
    ax = new()
    sc = ax.scatter([0, 1, 2], [2, 3, 4], 7)
    out.append(("scalar zs", [r(a) for a in sc._offsets3d], lims(ax)))
    return out


case("scatter zdir", scatter_zdir)


def scatter_nonfinite():
    ax = new()
    sc = ax.scatter([0, np.nan, 2, 3], [0, 1, 2, 3], [0, 1, np.inf, 3], c=[1, 2, 3, 4])
    return r(sc.get_offsets()), [r(a) for a in sc._offsets3d], r(sc.get_array()), lims(ax)


case("scatter nonfinite", scatter_nonfinite)


def scatter_then_cla():
    ax = new()
    ax.scatter([0, 1], [0, 1], [0, 1])
    m = ax.get_zmargin()
    ax.cla()
    return m, ax.get_zmargin(), lims(ax)


case("scatter then cla", scatter_then_cla)


def offsets3d_set():
    ax = new()
    sc = ax.scatter([0, 1, 2], [0, 1, 2], [0, 1, 2])
    sc._offsets3d = ([2, 1, 0], [0, 0, 0], [1, 1, 1])
    ax.figure.canvas.draw()
    return r(sc.get_offsets(), 8), lims(ax)


case("_offsets3d set", offsets3d_set)


def legend_labels():
    ax = new()
    X, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])
    ax.plot_surface(X, Y, X * Y, label="surface")
    ax.plot([0, 1], [0, 1], [0, 1], label="line")
    ax.plot([0, 1], [1, 0], [0, 1])
    ax.scatter([0, 1], [0, 1], [1, 1], label="points")
    ax.plot([0, 1], [1, 0], [1, 0], label="_hidden")
    leg = ax.legend()
    return [t.get_text() for t in leg.get_texts()]


case("legend", legend_labels)


def zorders():
    ax = new()
    X, Y = np.meshgrid(np.linspace(-1, 1, 5), np.linspace(-1, 1, 5))
    surf = ax.plot_surface(X, Y, X ** 2 + Y ** 2, cmap="viridis", alpha=0.6)
    sc = ax.scatter([0, 0.5], [0, 0.5], [2, 0.5], color="k")
    sc2 = ax.scatter([-1], [-1], [-1])
    ln = ax.plot([-1, 1], [-1, 1], [0, 2], "r")[0]
    w = ax.plot_wireframe(X, Y, X + 3, color="g")
    before = [a.get_zorder() for a in (surf, sc, sc2, ln, w)]
    ax.figure.canvas.draw()
    return before, [a.get_zorder() for a in (surf, sc, sc2, ln, w)], lims(ax)


case("zorder", zorders)


# the classroom's figures
def helix():
    t = np.linspace(0, 10, 500)
    ax = new()
    sc = ax.scatter([0, 1.5708], [0, 1.5708], [1, 1], color="red", s=40)
    lines = ax.plot(np.cos(t), np.sin(t), t)
    ax.figure.canvas.draw()
    return (type(sc).__name__, [type(x).__name__ for x in lines], lims(ax), r(sc.get_facecolor(), 8),
            r(sc.get_sizes()), r(sc.get_offsets(), 8))


case("lab helix", helix)


def lorenz():
    n, dt = 10000, 0.005
    xs, ys, zs = np.empty(n + 1), np.empty(n + 1), np.empty(n + 1)
    xs[0], ys[0], zs[0] = 0.0, 1.0, 1.05
    for i in range(n):
        x, y, z = xs[i], ys[i], zs[i]
        xs[i + 1] = x + 10 * (y - x) * dt
        ys[i + 1] = y + (x * (28 - z) - y) * dt
        zs[i + 1] = z + (x * y - 8 / 3 * z) * dt
    ax = new()
    ln = ax.plot(xs, ys, zs, lw=0.5)[0]
    ax.set_xlabel("X Axis")
    ax.set_title("Lorenz Attractor")
    buf = io.StringIO()
    ax.figure.savefig(buf, format="svg")
    return lims(ax), ln.get_linewidth(), len(ln.get_data_3d()[0]), r([xs[-1], ys[-1], zs[-1]], 8), len(buf.getvalue()) > 1000


case("lab lorenz", lorenz)


def surface_scatter():
    rng = np.random.default_rng(0)
    X, Y = np.meshgrid(np.linspace(-2, 2, 21), np.linspace(-2, 2, 21))
    Z = np.exp(-(X ** 2 + Y ** 2))
    fig = plt.figure()
    ax = fig.add_subplot(projection="3d")
    surf = ax.plot_surface(X, Y, Z, cmap="viridis", alpha=0.7)
    px, py = rng.uniform(-2, 2, (2, 15))
    sc = ax.scatter(px, py, np.exp(-(px ** 2 + py ** 2)) + 0.05, c="r", s=15)
    fig.canvas.draw()
    return (lims(ax), surf.get_zorder(), sc.get_zorder(), len(sc.get_facecolor()), r(sc.get_facecolor()[:3], 8),
            r(sorted(sc.get_facecolor()[:, 3].tolist()), 8))


case("lab surface and scatter", surface_scatter)


# review round 1: further lines of one call, the 2-D data after set_data and after a drawing, inputs copied, zorder
# and visible given, computed_zorder=False, a color per point, a 0-d value, c with color, alpha's range, get_alpha,
# data of different lengths drawn
X, Y, Z = [0, 1, 2], [0, 2, 1], [1, 0, 2]


def r6(v):
    return r(v, 6)


def more_lines():
    ls = new().plot(X, Y, Z, "r", Y, Z, "k")
    return len(ls), [r6(a) for a in ls[1].get_data_3d()]


case("further lines", more_lines)


def animate():
    ax = new()
    ln = ax.plot([], [], [])[0]
    ln.set_data(X, Y)
    ln.set_3d_properties(Z)
    a = [r6(v) for v in ln.get_data_3d()]
    m = ax.plot([5, 6, 7], [5, 6, 7], [5, 6, 7])[0]
    m.set_data(X, Y)
    m.set_3d_properties(Z, zdir="y")
    return a, [r6(v) for v in m.get_data_3d()]


case("set_data then set_3d_properties", animate)


def drawn_2d():
    ax = new()
    ln = ax.plot(X, Y, Z)[0]
    ax.figure.canvas.draw()
    a, b = r6(ln.get_xdata()), r6(ln.get_ydata())
    ln.set_data_3d([1], [2], [3])
    ax.figure.canvas.draw()
    return a, b, len(ln.get_xdata())


case("2-D data once drawn", drawn_2d)


def copied():
    ax = new()
    u = np.array([0.0, 1.0, 2.0])
    ln = ax.plot(u, Y, Z)[0]
    sc = ax.scatter(X, Y, u)
    u[0] = 8
    return float(ln.get_data_3d()[0][0]), float(sc._offsets3d[2][0])


case("inputs copied", copied)


def zorder_given():
    ax = new()
    sc = ax.scatter(X, Y, Z, color="b")
    ln = ax.plot(X, Y, Z, color="red", zorder=10)[0]
    ax.figure.canvas.draw()
    a = (ln.get_zorder(), sc.get_zorder())
    ax = new()
    ax.computed_zorder = False
    sc = ax.scatter(X, Y, Z, zorder=7)
    b = sc.get_zorder()
    ax.figure.canvas.draw()
    return a, b, sc.get_zorder()


case("zorder given", zorder_given)


def hidden():
    ax = new()
    sc = ax.scatter(X, Y, Z, visible=False)
    ln = ax.plot(X, Y, Z, visible=False)[0]
    a = (sc.get_visible(), ln.get_visible())
    ax = new()
    s1 = ax.scatter([0], [0], [0])
    s1.set_visible(False)
    s2 = ax.scatter([0], [0], [2])
    ax.figure.canvas.draw()
    return a, [s1.get_zorder(), s2.get_zorder()]


case("hidden", hidden)


def color_each():
    ax = new()
    sc = ax.scatter(X, Y, Z, color=["r", "g", "b"])
    ax.figure.canvas.draw()
    a = r6(sc.get_facecolor())
    ax = new()
    sc = ax.scatter(X, Y, Z, color=np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1.0]]))
    ax.figure.canvas.draw()
    return a, r6(sc.get_facecolor())


case("a color per point", color_each)
case("0-d c", lambda: r6(new().scatter([0], [1], [2], c=np.array(3.0)).get_array()))
case("c and color", lambda: new().scatter(X, Y, Z, c=X, color="red"))
case("alpha out of range", lambda: new().scatter(X, Y, Z, alpha=1.1))
case("get_alpha", lambda: new().scatter(X, Y, Z, alpha=0.5).get_alpha())


def lengths(i):
    ax = new()
    ln = ax.plot(X, Y, Z)[0]
    ln.set_data_3d(*[[1] if k == i else v for k, v in enumerate((X, Y, Z))])
    ax.figure.canvas.draw()
    return "drawn"


case("set_data_3d lengths z", lambda: lengths(2))
case("set_data_3d lengths y", lambda: lengths(1))


# review round 2: lists of colors (grey levels, names, hex strings) via color= and c=, and clip_on
def color_lists():
    out = []
    for kw in ({"color": ["0.2", "0.5", "0.9"]}, {"color": ["red", "green", "blue"]},
               {"color": ["#ff0000", "#00ff0080", "#0000ff"]}, {"c": ["0.2", "0.5", "0.9"]},
               {"c": ["red", "green", "blue"]}, {"color": (0.2, 0.5, 0.9)}, {"color": [0.2, 0.5, 0.9, 0.5]}):
        ax = new()
        sc = ax.scatter(X, Y, Z, **kw)
        pre = r6(sc.get_facecolor())
        ax.figure.canvas.draw()
        out.append((sorted(kw.items()), pre, r6(sc.get_facecolor())))
    return out


case("color lists", color_lists)


def clip_on():
    ax = new()
    a = ax.scatter([2], [0], [0], color="red", clip_on=False)
    b = ax.scatter([2], [0], [0])
    b.set_clip_on(False)
    ln = ax.plot([-3, 3], [0, 0], [0, 0], clip_on=False)[0]
    ln.set_data_3d([-3, 3], [1, 1], [0, 0])
    m = ax.plot([0, 1], [0, 1], [0, 1])[0]
    return a.get_clip_on(), b.get_clip_on(), ln.get_clip_on(), m.get_clip_on(), ax.scatter([0], [0], [0]).get_clip_on()


case("clip_on", clip_on)
