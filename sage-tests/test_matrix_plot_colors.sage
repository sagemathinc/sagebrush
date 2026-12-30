# rewritten from public sources: Sage reference manual, plotting pages, and Sage 10.10's printed answers.
# The colors of matrix_plot's cells and its colorbar: lists of colors,
# colormap objects with their colors for numbers outside the range and for
# missing entries, norms and limits.
import sys, base64, zlib, warnings
sys.tracebacklimit = 0
warnings.filterwarnings("ignore")
import numpy as np
from matplotlib.colors import ListedColormap, LinearSegmentedColormap, Normalize, LogNorm, TwoSlopeNorm, BoundaryNorm

def cells(g):
    """The RGBA bytes of the matrix's cells, row by row."""
    if hasattr(g[0], "_inner"):
        png = base64.b64decode(g[0]._inner.href.split(",")[1])
        w, h = int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")
        i, data = 8, b""
        while i < len(png):
            n, t = int.from_bytes(png[i:i + 4], "big"), png[i + 4:i + 8]
            if t == b"IDAT":
                data += png[i + 8:i + 8 + n]
            i += 12 + n
        raw = zlib.decompress(data)
        return [list(raw[r*(4*w + 1) + 1 + 4*c:r*(4*w + 1) + 5 + 4*c]) for r in range(h) for c in range(w)]
    im = g.matplotlib().axes[0].images[0]
    # (what the picture shows of a cell without a color doesn't matter)
    return [[int(b) for b in p] for row in im.to_rgba(im.get_array(), bytes=True) for p in row]

def bar(g):
    """The numbers at the colorbar's ends, its ticks (place, label), the
    places of its small ticks, and its colors where there are only a few."""
    at = [0.04, 0.21, 0.29, 0.45, 0.55, 0.71, 0.79, 0.96]
    few = not isinstance(g[0].options()["cmap"], (str, type(None)))
    if hasattr(g[0], "_inner"):
        b = g._panels()[0][1][0]
        lo, hi, marks, small = b.scale.lo, b.scale.hi, b.marks, [t for t, _ in b.small]
        paint = [list(b.palette.paint([[c for u, v, c in b.fields if u <= t <= v][-1]])[:3]) for t in at] if few else ""
        import re
        def text(s):
            s = re.sub(r'<tspan font-size="70%" dy="-0.55em">([^<]*)</tspan>.*', r"^\1", s)
            return re.sub("<[^>]*>", "", s)
    else:
        f = g.matplotlib()
        from matplotlib.backends.backend_agg import FigureCanvasAgg
        canvas = FigureCanvasAgg(f)
        canvas.draw()
        ax = f.axes[1]
        wide = ax.get_position().width > ax.get_position().height
        a = ax.xaxis if wide else ax.yaxis
        lo, hi = ax.get_xlim() if wide else ax.get_ylim()
        def place(v):
            p = ax.transAxes.inverted().transform(ax.transData.transform((v, 0) if wide else (0, v)))
            return p[0] if wide else p[1]
        marks = [(place(t.get_loc()), t.label1.get_text() or t.label2.get_text()) for t in a.get_major_ticks()]
        small = [place(v) for v in a.get_minorticklocs()]
        pixels = np.asarray(canvas.buffer_rgba())
        h, w = pixels.shape[:2]
        q = ax.get_position()
        paint = [[int(c) for c in pixels[int(h*(1 - q.y0 - q.height*(0.5 if wide else t))), int(w*(q.x0 + q.width*(t if wide else 0.5)))][:3]]
                 for t in at] if few else ""
        def text(s):
            return s.replace("$\\mathdefault{", "").replace("}}$", "").replace("{", "").replace("-", "−") if "$" in s else s
    inside = lambda t: -1e-6 <= t <= 1 + 1e-6
    r = lambda t: abs(float(round(float(t), 3)))
    return ("%.4g %.4g" % (lo, hi), [(r(t), text(s)) for t, s in marks if inside(t)], sorted(r(t) for t in small if inside(t)), paint)

def look(name, make):
    try:
        g = make()
        if g[0].options()["colorbar"]:
            print(name, "|", cells(g), bar(g))
        else:
            print(name, "|", cells(g))
    except Exception as e:
        print(name, "|", type(e).__name__, str(e).split("\n")[0])

nan, inf = float("nan"), float("inf")
L = ["red", "green", "blue"]

print("== maps")
extremes = ListedColormap(L)
extremes.set_under("yellow"); extremes.set_over("cyan"); extremes.set_bad("magenta")
look("list", lambda: matrix_plot([[0, 1]], cmap=["red", "blue"]))
look("list, three values", lambda: matrix_plot([[0, 1, 2, 3, 4, 5, 6]], cmap=L))
look("tuple of kinds", lambda: matrix_plot([[0, 1, 2]], cmap=("red", (0, 1, 0), "#0000ff")))
look("with alpha", lambda: matrix_plot([[0, 1]], cmap=[(1, 0, 0, 0.5), (0, 0, 1, 0.25)]))
look("one color", lambda: matrix_plot([[0, 1]], cmap=["red"]))
look("short names", lambda: matrix_plot([[0, 1, 2, 3]], cmap=["r", "tab:blue", "0.5", "C1"]))
look("list and bar", lambda: matrix_plot([[0, 1]], cmap=["red", "blue"], colorbar=True))
look("under and over", lambda: matrix_plot([[-1, 0, 1, 2, 3]], cmap=extremes, vmin=0, vmax=2))
look("bad", lambda: matrix_plot([[nan, 0, 1]], cmap=extremes))
look("all three", lambda: matrix_plot([[nan, 0, 1, 2]], cmap=extremes, vmin=0.5, vmax=1.5))
look("extremes and bar", lambda: matrix_plot([[-1, 0, 1, 2, 3]], cmap=extremes, vmin=0, vmax=2, colorbar=True))
look("segments", lambda: matrix_plot([[0, 1, 2]], cmap=LinearSegmentedColormap.from_list("two", ["white", "navy"])))
look("None", lambda: matrix_plot([[0, 1, 2]], cmap=None))
look("None and bar", lambda: matrix_plot([[0, 1, 2]], cmap=None, colorbar=True))
look("colormaps", lambda: matrix_plot([[0, 1]], cmap=colormaps.viridis))

print("== norms and limits")
V = [[0.5, 1, 2, 3, 5]]
norms = [("None", lambda: None), ("value", lambda: "value"), ("log", lambda: "log"), ("linear", lambda: "linear"),
         ("Normalize", lambda: Normalize()), ("Normalize(1, 4)", lambda: Normalize(1, 4)),
         ("LogNorm", lambda: LogNorm()), ("LogNorm(1, 4)", lambda: LogNorm(1, 4)),
         ("TwoSlopeNorm(2)", lambda: TwoSlopeNorm(2)), ("TwoSlopeNorm(2, 1, 4)", lambda: TwoSlopeNorm(2, 1, 4)),
         ("BoundaryNorm", lambda: BoundaryNorm([0, 1, 2, 3], int(3))),
         ("BoundaryNorm, 256 colors", lambda: BoundaryNorm([0, 1, 4], int(256)))]
for name, norm in norms:
    for shown in (False, True):
        look("%s %s" % (name, "with bar" if shown else ""), lambda: matrix_plot(V, cmap=L, norm=norm(), colorbar=shown))
    look(name + " in viridis", lambda: matrix_plot(V, cmap="viridis", norm=norm()))
    for lim in (dict(vmin=1), dict(vmax=4), dict(vmin=1, vmax=4), dict(vmin=2, vmax=2)):
        look("%s %s" % (name, sorted(lim.items())), lambda: matrix_plot(V, cmap=L, norm=norm(), colorbar=True, **lim))
for name, norm in norms[:3]:
    look(name + " upside down", lambda: matrix_plot(V, cmap=L, norm=norm(), vmin=4, vmax=1))

print("== overlays keep the bar")
for name, norm in (("None", None), ("log", "log"), ("BoundaryNorm", BoundaryNorm([0, 1, 2, 3], int(3)))):
    look(name, lambda: matrix_plot(V, cmap=L, norm=norm, colorbar=True))
    look(name + " + point", lambda: matrix_plot(V, cmap=L, norm=norm, colorbar=True) + point((2, 0), color="red"))
    look(name + " + line", lambda: matrix_plot(V, cmap=L, norm=norm, colorbar=True) + line([(-3, -3), (30, 30)]))

print("== numbers on the bar")
B = [[-3, 0.5, 2]]
for form in ("{x:.2f}", "%.1f", "%d", "{x:.1f}", "{x} at {pos}", "%", "%%", "plain", "{x:.0%}", "%.1f%%", lambda v, i: "v%.1f" % v):
    look(form if isinstance(form, str) else "function", lambda: matrix_plot(B, cmap=L, colorbar=True, colorbar_format=form))
look("wide", lambda: matrix_plot(B, cmap=L, colorbar=True, colorbar_format="{x:.2f}", colorbar_orientation="horizontal"))
look("log", lambda: matrix_plot([[1, 20, 300]], cmap=L, norm="log", colorbar=True, colorbar_format="{x:.1f}"))
look("large", lambda: matrix_plot([[1, 1e12]], norm="log", colorbar=True))

print("== entries")
look("numpy.matrix", lambda: matrix_plot(np.matrix([[1, 2], [3, 4]]), cmap=L))
look("None", lambda: matrix_plot([[None, 1], [2, 3]], cmap=extremes))
look("infinities", lambda: matrix_plot([[1, inf, 2, -inf]], cmap=L))
look("infinities, extremes", lambda: matrix_plot([[1, inf, 2, -inf]], cmap=extremes))
