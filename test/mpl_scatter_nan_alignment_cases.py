# Scatter with points left out (a missing x or y, a mapped value or a size that isn't finite): each point drawn takes
# the face color, edge color, edge width, alpha and size at its own index, every per-point sequence cycled over the
# points as given, as matplotlib masks those points. Read from the SVG: each marker drawn, left to right, as
# (point index, face color@opacity, edge color@opacity, edge width in points, size s in points squared).
# test/mpl-scatter-getters.test.ts compares the output with Matplotlib's (both SVG forms are read: Matplotlib's paths
# or <use> marks, Sagebrush's circles, in units of 1/100 inch).
import io
import re
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

warnings.simplefilter("ignore")
nan = float("nan")
X0 = [1.0, 2.0, 3.0, 4.0, 5.0]
Y0 = [4.0, 5.0, 6.0, 7.0, 8.0]
NAMES = {"red": "#ff0000", "blue": "#0000ff", "black": "#000000", "lime": "#00ff00", "green": "#008000"}


def paint(css, opacity):
    a = 1.0
    m = re.match(r"rgba?\(([^)]*)\)", css)
    if m:
        v = [float(t) for t in m.group(1).split(",")]
        css = "#%02x%02x%02x" % tuple(round(t) for t in v[:3])
        a = v[3] if len(v) > 3 else 1.0
    a *= opacity
    return "none" if css == "none" or a == 0 else "%s@%.2f" % (NAMES.get(css, css), a)


def drawn(fig):
    b = io.StringIO()
    fig.savefig(b, format="svg")
    s = b.getvalue()
    out = []
    if 'id="PathCollection_1"' in s:  # (Matplotlib's: a path, or a <use> of one, per marker, with its style)
        g = s[s.index('id="PathCollection_1"'):]
        g = g[:g.index('</g>\n   <g id=')]
        radius = {}
        for pid, d in re.findall(r'<path id="([^"]*)" d="([^"]*)"', g):
            ys = [float(t) for t in re.findall(r"-?[\d.]+", d)][1::2]
            radius[pid] = (max(ys) - min(ys)) / 2
        marks = [(float(x), radius[pid], st) for pid, x, st in
                 re.findall(r'<use xlink:href="#([^"]*)" x="([^"]*)" y="[^"]*" style="([^"]*)"', g)]
        for d, st in re.findall(r'<path d="([^"]*)"[^>]*style="([^"]*)"', g):
            v = [float(t) for t in re.findall(r"-?[\d.]+", d)]
            marks.append(((max(v[0::2]) + min(v[0::2])) / 2, (max(v[1::2]) - min(v[1::2])) / 2, st))
        for x, r, st in marks:
            sty = dict(kv.split(": ") for kv in st.split("; "))
            e = paint(sty.get("stroke", "none"), float(sty.get("stroke-opacity", 1)))
            out.append((x, paint(sty.get("fill", "black"), float(sty.get("fill-opacity", 1))), e,
                        float(sty.get("stroke-width", 1)) if e != "none" else 0, (2 * r) ** 2))
    else:  # (Sagebrush's: a circle per marker, in a group that may carry the opacity)
        for g, body in re.findall(r"<g([^>]*)>((?:<circle [^>]*/>)+)</g>", s):
            fo = re.search(r'fill-opacity="([^"]*)"', g)
            so = re.search(r'stroke-opacity="([^"]*)"', g)
            for c in re.findall(r"<circle [^>]*/>", body):
                at = dict(re.findall(r'([\w-]+)="([^"]*)"', c))
                e = paint(at.get("stroke", "none"), float(so.group(1)) if so else 1)
                out.append((float(at["cx"]), paint(at.get("fill", "black"), float(fo.group(1)) if fo else 1), e,
                            float(at.get("stroke-width", 0)) if e != "none" else 0, (2 * float(at["r"]) * 0.72) ** 2))
    out.sort()
    return [(f, e, round(w, 2), round(sz)) for _, f, e, w, sz in out]


def case(label, xs, ys, gone=(), **kw):
    fig, ax = plt.subplots()
    try:
        ax.scatter(xs, ys, **kw)
        rows = drawn(fig)
    except Exception as ex:
        rows = type(ex).__name__
    plt.close(fig)
    idx = [i for i, (x, y) in enumerate(zip(xs, ys)) if x == x and y == y and i not in gone]
    print(label, [(i,) + r for i, r in zip(idx, rows)] if len(idx) == len(rows) else ("drawn", rows))


# (the review's witness: the red edge on (3, 6), the third point, not the fourth)
case("witness", [1, 2, 3, 4], [4, nan, 6, 7], c=[10, 20, 30, 40], edgecolors=["none", "none", "red", "none"],
     s=150, linewidths=3)
case("witness colors", [1, 2, 3, 4], [4, nan, 6, 7], c=["blue"] * 4, edgecolors=["none", "none", "red", "none"],
     s=150, linewidths=3)
for where, hole in {"none": [], "first": [0], "middle": [2], "last": [4], "two": [1, 3]}.items():
    for axis in ("x", "y") if hole else ("x",):
        xs = [nan if i in hole and axis == "x" else v for i, v in enumerate(X0)]
        ys = [nan if i in hole and axis == "y" else v for i, v in enumerate(Y0)]
        t = "%s %s" % (where, axis)
        case(t + " mapped", xs, ys, c=[1, 2, 3, 4, 5], edgecolors=["red", "lime", "blue", "black", "green"],
             s=[100, 200, 300, 400, 500], linewidths=[1, 2, 3, 4, 5], alpha=[0.1, 0.3, 0.5, 0.7, 0.9])
        case(t + " colors cycled", xs, ys, color="blue", edgecolors=["red", "lime", "black"], linewidths=[1, 2])
        if where in ("middle", "two"):
            case(t + " mapped cycled", xs, ys, c=[1, 2, 3, 4, 5], edgecolors=["red", "lime"], linewidths=[1, 2, 3])
            case(t + " colors", xs, ys, c=["red", "lime", "blue", "black", "green"],
                 edgecolors=["blue", "red", "lime", "green", "black"], s=[100, 200, 300, 400, 500],
                 linewidths=[1, 2, 3, 4, 5], alpha=[0.1, 0.3, 0.5, 0.7, 0.9])
# (a mapped value or a size that isn't finite leaves its point out, the others in their places)
case("nan c", X0, Y0, gone=[1], c=[1, nan, 3, 4, 5], edgecolors=["red", "lime", "blue", "black", "green"], linewidths=2)
case("nan s", X0, Y0, gone=[1], c=[1, 2, 3, 4, 5], s=[100, nan, 300, 400, 500],
     edgecolors=["red", "lime", "blue", "black", "green"], linewidths=2)
