# The three scatter rows #7074's tests found Sagebrush's master getting wrong after #18008 (issue #18010), a line per
# case, read back through PathCollection's getters and the SVG's strokes: (1) two names of one Collection color
# property refused as matplotlib's normalize_kwargs refuses them, the first clashing pair in the keywords' order,
# edgecolors= last; (2) and (3) a (color, alpha) pair as the edges of exactly two points, which matplotlib reads as a
# color per point (the name, and the alpha as a gray level). Each case names the PR and row it comes from.
# test/mpl-scatter-alias-rows.test.ts compares the output with Matplotlib 3.11.1's.
import io
import re
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


# (from #7074's test/mpl_scatter_alias_strokes_cases.py: each marker's stroke as the SVG draws it, Matplotlib's <use>
# elements or our circles, its color as hex and its opacity to 2 places)
def prop(tag, name):
    m = re.search(r'(?:\s%s="|[";\s]%s:\s*)([^;"]+)' % (name, name), tag)
    return m.group(1).strip() if m else None


def strokes(svg):
    out, stack = [], [1.0]
    for tag in re.findall(r"<[^>]+>", svg):
        if tag.startswith("</g"):
            stack.pop()
        elif tag.startswith("<g"):
            op = prop(tag, "stroke-opacity")
            stack.append(stack[-1] * (1.0 if op is None else float(op)))
            if tag.endswith("/>"):
                stack.pop()
        elif tag.startswith(("<use", "<circle")):
            st = prop(tag, "stroke")
            if st is None or st == "none":  # (no stroke: nothing drawn for its edge)
                continue
            op = float(prop(tag, "stroke-opacity") or 1)
            if st.startswith("rgba("):  # (a CSS color with its own alpha: that too)
                r, g, b_, a = [float(v) for v in st[5:-1].split(",")]
                st, op = (r / 255, g / 255, b_ / 255), op * a
            out.append((to_hex(st), round(stack[-1] * op, 2)))
    return out


def drawn(label, x, kw):
    # (the faces and edges read back after drawing, the strokes drawn and the warnings; an error by its type and
    # message)
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = ax.scatter(x, x, **kw)
            b = io.StringIO()
            fig.savefig(b, format="svg")
            out = [rows(s.get_facecolors()), rows(s.get_edgecolors()), strokes(b.getvalue())]
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(m.message) for m in w])


# 1. two names of one color property: the first clashing pair in the keywords' order, edgecolors= last
# from #7074 (test/mpl_scatter_aliases_cases.py line 11)
drawn("ec edgecolor fc facecolor", [1, 2], dict(ec="red", edgecolor="blue", fc="green", facecolor="orange"))
# from #7074 (its neighbours: the face pair first, the pairs interleaved)
drawn("fc facecolor ec edgecolor", [1, 2], dict(fc="green", facecolor="orange", ec="red", edgecolor="blue"))
drawn("ec fc edgecolor facecolor", [1, 2], dict(ec="red", fc="green", edgecolor="blue", facecolor="orange"))
drawn("fc ec facecolor edgecolor", [1, 2], dict(fc="green", ec="red", facecolor="orange", edgecolor="blue"))
# from #7074 (test/mpl_scatter_aliases_cases.py lines 7-8, with a face alias: edgecolors= is checked last)
drawn("edgecolors ec fc", [1, 2], dict(edgecolors="blue", ec="red", fc="green"))
drawn("edgecolors fc facecolors ec", [1, 2], dict(edgecolors="blue", fc="green", facecolors="orange", ec="red"))
drawn("edgecolors facecolor edgecolor fc", [1, 2], dict(edgecolors="blue", facecolor="green", edgecolor="red", fc="k"))

# 2. ec= a (color, alpha) pair for two points: an edge per point, the name and the alpha as a gray level
# from #7074 (test/mpl_scatter_aliases_cases.py line 17)
drawn("ec pair two points", [1, 2], dict(ec=("red", 0.4)))
# from #7074 (its neighbours: the other edge names, other alphas, an alpha given, mapped faces, a 'none' pair)
drawn("edgecolors pair two points", [1, 2], dict(edgecolors=("red", 0.4)))
drawn("edgecolor pair two points", [1, 2], dict(edgecolor=("blue", 0.75)))
drawn("ec pair two points alpha", [1, 2], dict(ec=("red", 0.4), alpha=0.5))
drawn("ec pair two points alpha 1", [1, 2], dict(ec=("red", 1)))
drawn("ec pair two points mapped", [1, 2], dict(ec=("red", 0.4), c=[1, 2]))
drawn("ec none pair two points", [1, 2], dict(ec=("none", 0.4)))
# from #7074 (test/mpl_scatter_alias_strokes_cases.py lines 9 and 11: one point, three points, one edge color)
drawn("ec pair one point", [1], dict(ec=("red", 0.4)))
drawn("ec pair three points", [1, 2, 3], dict(ec=("red", 0.4), color="green"))

# 3. color= a (color, alpha) pair for two points, the faces from fc=: its edges an edge per point
# from #7074 (test/mpl_scatter_alias_strokes_cases.py line 5)
drawn("color pair fc two points", [1, 2], dict(fc="orange", color=("red", 0.4)))
# from #7074 (its neighbours: facecolors=, another alpha, color= alone (the faces its pair), three points)
drawn("color pair facecolors two points", [1, 2], dict(facecolors="orange", color=("blue", 0.75)))
drawn("color pair alone two points", [1, 2], dict(color=("red", 0.4)))
drawn("color pair fc three points", [1, 2, 3], dict(fc="orange", color=("red", 0.4)))

def probe(label, x, y, kw, svg=True):
    # (drawn's line for points at x, y; svg=False the getters only, where matplotlib draws a size per point as paths,
    # which strokes() doesn't read)
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = ax.scatter(x, y, **kw)
            b = io.StringIO()
            fig.savefig(b, format="svg")
            out = [rows(s.get_facecolors()), rows(s.get_edgecolors())] + ([strokes(b.getvalue())] if svg else [])
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(m.message) for m in w])


# The examples of Codex's HOLD on #18632 (nan = float('nan')): a pair as the edges of two points is an array to
# matplotlib's _combine_masks, so a point masked there (a nonfinite coordinate, size, width or mapped value) has no
# edge, and its entry is never read; the array is two strings only for a name and a Python or NumPy number
from fractions import Fraction
nan = float("nan")
# Codex HOLD #18632 item 1: a masked point's edge entry is skipped, not validated
drawn("hold 1 c nan, ec nan pair", [1, 2], dict(c=[1, nan], ec=("red", nan)))
drawn("hold 1 x nan, ec nan pair", [1, nan], dict(ec=("red", nan)))
probe("hold 1 s nan, ec nan pair", [1, 2], [1, 2], dict(s=[36, nan], ec=("red", nan)), svg=False)
# Codex HOLD #18632 item 2: a masked point's edge is transparent black
drawn("hold 2 c nan, ec pair", [1, 2], dict(c=[1, nan], ec=("red", .4)))
drawn("hold 2 x nan, color pair fc", [1, nan], dict(color=("red", .4), fc="orange"))
# (its neighbours: under an alpha, a nonfinite width, plotnonfinite's mapped value no mask)
drawn("hold 2 c nan, ec pair alpha", [1, 2], dict(c=[1, nan], ec=("red", .4), alpha=.5))
drawn("hold 2 linewidths nan, ec pair", [1, 2], dict(linewidths=[1, nan], ec=("red", .4)))
# (the getters: Sagebrush doesn't stroke plotnonfinite's nonfinite points yet)
probe("hold 2 plotnonfinite, ec pair", [1, 2], [1, 2], dict(c=[1, nan], ec=("red", .4), plotnonfinite=True),
      svg=False)
# Codex HOLD #18632 item 3: an alpha numpy keeps as an object is no color
drawn("hold 3 ec Fraction pair", [1, 2], dict(ec=("red", Fraction(1, 1))))
# (its neighbours: the Fraction's point masked, the other point masked)
drawn("hold 3 ec Fraction pair masked", [1, 2], dict(c=[1, nan], ec=("red", Fraction(1, 1))))
drawn("hold 3 ec Fraction pair first masked", [1, 2], dict(c=[nan, 1], ec=("red", Fraction(1, 1))))
drawn("hold 3 ec numpy float32 pair", [1, 2], dict(ec=("red", np.float32(.4))))
drawn("hold 3 ec int pair", [1, 2], dict(ec=("red", 0)))
# Codex HOLD #18632 item 4: an RGB color with an alpha as the edges of two points: its alpha no color
drawn("hold 4 ec rgb pair", [1, 2], dict(ec=((1, 0, 0), .4)))
drawn("hold 4 color rgb pair", [1, 2], dict(color=((1, 0, 0), .4)))
# (the getters: Sagebrush doesn't draw the default face-colored outlines yet)
probe("hold 4 c rgb pair", [1, 2], [1, 2], dict(c=((1, 0, 0), .4)), svg=False)
# (its neighbours: the alpha's point masked, a pair in a pair)
drawn("hold 4 ec rgb pair masked", [1, 2], dict(c=[1, nan], ec=((1, 0, 0), .4)))
drawn("hold 4 ec pair in a pair", [1, 2], dict(ec=(("red", .3), .25)))

# The TESTS reviewer's probes of #18632's HOLD fix
# TESTS probe #18632: a size per point (the getters: matplotlib draws the markers as paths)
probe("probe s per point", [1, 2], [1, 2], dict(ec=("red", .4), s=[1, 2]), svg=False)
# TESTS probe #18632: x alone nonfinite masks its point's edge
probe("probe x nan", [1, nan], [1, 2], dict(ec=("red", .4)))
# TESTS probe #18632: an alpha out of range, NaN or a bool, a name that is no color: NumPy's strings refused
drawn("probe alpha 1.5", [1, 2], dict(ec=("red", 1.5)))
drawn("probe alpha -0.1", [1, 2], dict(ec=("red", -0.1)))
drawn("probe alpha nan", [1, 2], dict(ec=("red", nan)))
drawn("probe alpha True", [1, 2], dict(ec=("red", True)))
drawn("probe name face", [1, 2], dict(ec=("face", .4)))
# TESTS probe #18632: a list of a name and an alpha, as the tuple; an RGB color with an alpha
drawn("probe list", [1, 2], dict(ec=["red", .4]))
drawn("probe list masked", [1, 2], dict(ec=["red", .4], c=[1, nan]))
drawn("probe rgb green pair", [1, 2], dict(ec=((0, 1, 0), .4)))
# TESTS probe #18632: kept as they were: NumPy and tiny alphas, a hex color, a NumPy string name, arrays, no points
drawn("probe alpha float64", [1, 2], dict(ec=("red", np.float64(.4))))
drawn("probe alpha 1e-7", [1, 2], dict(ec=("red", 1e-7)))
drawn("probe hex", [1, 2], dict(ec=("#00ff00", .4)))
drawn("probe np.str_ name", [1, 2], dict(ec=(np.str_("red"), .4)))
probe("probe ndarray x", np.array([1., 2.]), np.array([1., 2.]), dict(ec=("red", .4)))
probe("probe empty", [], [], dict(ec=("red", .4)))
# TESTS probe #18632: kept as they were: c= with a color= pair, no faces, a marker of lines, widths, alias clashes
drawn("probe c and color pair", [1, 2], dict(c=[1, 2], color=("red", .4)))
drawn("probe facecolors none", [1, 2], dict(facecolors="none", ec=("red", .4)))
probe("probe marker x", [1, 2], [1, 2], dict(ec=("red", .4), marker="x"), svg=False)
drawn("probe linewidths", [1, 2], dict(linewidths=[1, 2], ec=("red", .4)))
drawn("probe data clash", [1, 2], dict(ec="e", edgecolor="f", data={"e": ("red", .4), "f": "b"}))
drawn("probe data clash faces", [1, 2], dict(facecolor="e", fc="f", data={"e": ("red", .4), "f": "b"}))

# The examples of Codex's second HOLD on #18632, and the backlog items the same mask covers
# Codex HOLD #18632 r2 item 1: a nonfinite width given as lw masks its point
drawn("hold r2 1 lw nan, ec list", [1, 2], dict(ec=["red", .4], lw=[1, nan]))
# (its neighbours: the tuple, linewidth=)
drawn("hold r2 1 lw nan, ec pair", [1, 2], dict(ec=("red", .4), lw=[1, nan]))
drawn("hold r2 1 linewidth nan, ec list", [1, 2], dict(ec=["red", .4], linewidth=[1, nan]))
# Codex HOLD #18632 r2 item 2: a None mapped value is NaN, its point masked
drawn("hold r2 2 c None, ec list", [1, 2], dict(c=[1, None], ec=["red", .4]))
drawn("hold r2 2 c None first, ec pair", [1, 2], dict(c=[None, 1], ec=("red", .4)))
# Codex HOLD #18632 r2 backlog: mapped values as a column, and with a bool
drawn("hold r2 backlog c column nan, ec pair", [1, 2], dict(c=np.array([[1.], [nan]]), ec=("red", .4)))
drawn("hold r2 backlog c bool nan, ec pair", [1, 2], dict(c=[True, nan], ec=("red", .4)))
# (its neighbour: a column with nothing missing, no mask)
drawn("hold r2 backlog c column, ec pair", [1, 2], dict(c=np.array([[1.], [2.]]), ec=("red", .4)))


def fills(svg):
    # (each marker's fill as the SVG draws it, in order: a marker per point drawn)
    out = []
    for tag in re.findall(r"<[^>]+>", svg):
        if tag.startswith(("<use", "<circle")):
            f = prop(tag, "fill")
            out.append(None if f is None or f == "none" else to_hex(f))
    return out


def marked(label, kw):
    # (two points, at (1, 1) and (2, 3): the faces, edges, clim (None unmapped), the axes' limits, and the markers'
    # fills and strokes drawn)
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    try:
        s = ax.scatter([1, 2], [1, 3], **kw)
        b = io.StringIO()
        fig.savefig(b, format="svg")
        svg = b.getvalue()
        clim = None if s.get_array() is None else [float(v) for v in s.get_clim()]
        lims = [round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()]
        print(label, [rows(s.get_facecolors()), rows(s.get_edgecolors()), clim, lims, fills(svg), strokes(svg)])
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))


# The example of the coordinator's Codex narrow review of #18632: a point masked by its width is not drawn, nor in the
# data limits, nor in the norm
# Codex narrow #18632: the example, a nonfinite width as lw=
marked("narrow lw nan, ec list", dict(ec=["red", .4], lw=[1, nan]))
# Codex narrow #18632: the first point masked, the tuple
marked("narrow lw nan first, ec list", dict(ec=["red", .4], lw=[nan, 1]))
marked("narrow lw nan, ec pair", dict(ec=("red", .4), lw=[1, nan]))
# Codex narrow #18632: mapped, the masked point's value out of the norm
marked("narrow mapped lw nan, ec list", dict(c=[1, 2], ec=["red", .4], lw=[1, nan]))
marked("narrow mapped lw nan first, ec list", dict(c=[1, 2], ec=["red", .4], lw=[nan, 1]))
# Codex narrow #18632: the linewidths= and linewidth= aliases
marked("narrow linewidths nan, ec list", dict(ec=["red", .4], linewidths=[1, nan]))
marked("narrow linewidth nan, ec list", dict(ec=["red", .4], linewidth=[1, nan]))
marked("narrow mapped linewidths nan first, ec pair", dict(c=[1, 2], ec=("red", .4), linewidths=[nan, 1]))
marked("narrow mapped linewidth nan, ec pair", dict(c=[1, 2], ec=("red", .4), linewidth=[1, nan]))
# Codex narrow #18632: plotnonfinite: the masked point not drawn, its value still in the norm
marked("narrow mapped lw nan first plotnonfinite", dict(c=[1, 2], ec=["red", .4], lw=[nan, 1], plotnonfinite=True))


# 4. the edge width under each of its names (lw, linewidth, linewidths): the stroke widths as the SVG gives them; two
# names of one Collection property refused, linewidths= last, after edgecolors=
def widths(label, x, **kw):
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    out = []
    try:
        ax.scatter(x, x, **kw)
        b = io.StringIO()
        fig.savefig(b, format="svg")
        at = [1.0]
        for tag in re.findall(r"<[^>]+>", b.getvalue()):
            if tag.startswith("</g"):
                at.pop()
            elif tag.startswith(("<g", "<use", "<circle")):
                w = prop(tag, "stroke-width")
                w = at[-1] if w is None else float(w)
                if tag.startswith("<g") and not tag.endswith("/>"):
                    at.append(w)
                elif not tag.startswith("<g") and prop(tag, "stroke") not in (None, "none"):
                    out.append(round(w, 2))
        out = [w for w in out if w]  # (a width of 0 draws no stroke)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)


for name in ("lw", "linewidth", "linewidths"):
    for w in (0, 0.5, 3, [1, 2, 4]):
        widths("%s=%r" % (name, w), [1, 2, 3], ec="k", **{name: w})
    widths("%s=3, no edge color" % name, [1, 2, 3], **{name: 3})
    widths("%s=3, mapped, a value not finite" % name, [1, 2, 3], c=[1, np.nan, 3], ec="k", **{name: [1, 2, 4]})


def svg(**kw):
    plt.close("all")
    fig, ax = plt.subplots()
    ax.scatter([1, 2, 3], [1, 2, 3], **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    # (without the time in Matplotlib's, and Sagebrush's running number of clip paths)
    return re.sub(r"<metadata>.*?</metadata>|(?<=sbclip)\d+", "", b.getvalue(), flags=re.S)


# (against no recorded value: the three names draw the same)
plt.rcParams["svg.hashsalt"] = "same"
for kw in ({"ec": "k"}, {}, {"marker": "x"}, {"c": [1, 2, 3], "ec": "r"}, {"fc": "none", "ec": "b"}, {"alpha": 0.5}):
    for w in (0, 3, [1, 2, 4]):
        a = [svg(**{name: w}, **kw) for name in ("lw", "linewidth", "linewidths")]
        print("same drawing", kw, w, a[0] == a[1] == a[2])
for kw in ({"lw": 1, "linewidth": 2}, {"linewidth": 1, "lw": 2}, {"lw": 1, "linewidths": 2}, {"linewidths": 1, "lw": 2},
           {"linewidths": 1, "linewidth": 2}, {"linewidths": 1, "lw": None}, {"linewidths": None, "lw": 2},
           {"lw": 1, "linewidths": 2, "ec": "r", "edgecolors": "k"}, {"linewidths": 2, "lw": 1, "fc": "r", "facecolor": "k"},
           {"ls": ":", "linestyle": "--"}, {"linestyles": ":", "ls": "--"}, {"dashes": ":", "ls": "--"},
           {"aa": True, "antialiased": False}, {"antialiaseds": True, "aa": False}):
    widths(", ".join("%s=%r" % i for i in kw.items()), [1, 2, 3], **{**({} if "ec" in kw else {"ec": "k"}), **kw})

# 5. edge names one per point, the faces given as colors: the row of a point left out (a position, size or width not
# finite) transparent, an alpha its alpha; not for 3 or 4 points, one edge, RGB edges or a marker of lines
for n in (1, 2, 3, 5):
    c = ["r", "b", "g", "k", "m"][:n]
    x = [np.nan] + list(range(1, n))
    drawn("position, %d points" % n, x, {"c": c, "edgecolors": c})
    drawn("position, %d points, alpha" % n, x, {"c": c, "edgecolors": c, "alpha": 0.5})
    s = plt.scatter(range(n), range(n), c="g", ec=np.array(c), s=[np.nan] + [9.0] * (n - 1))
    print("size, %d points" % n, rows(s.get_edgecolors()))
    s = plt.scatter(range(n), range(n), c=c, ec=c, linewidths=[np.nan] + [2.0] * (n - 1))
    print("width, %d points" % n, rows(s.get_edgecolors()))
    drawn("color=, %d points" % n, x, {"color": c})
drawn("an alpha each", [np.nan, 1], {"c": ["r", "b"], "edgecolors": ["r", "b"], "alpha": [0.2, 0.4]})
drawn("one edge", [np.nan, 1], {"c": ["r", "b"], "edgecolors": "r"})
drawn("RGB edges", [np.nan, 1], {"c": ["r", "b"], "edgecolors": [(1, 0, 0), (0, 0, 1)]})
drawn("no faces", [np.nan, 1], {"facecolors": "none", "edgecolors": ["r", "b"]})
drawn("marker x", [np.nan, 1], {"c": ["r", "b"], "marker": "x"})

# 6. a marker of lines alone stroked in the edges' width, one or one per point (nothing for 0), by each of its names; a
# point whose size or width isn't finite in neither the drawing nor the limits; the edges' names an array of objects; a
# position None as nan
import math


def strokes(fig):
    """(color, width) of each marker's stroke in the SVG, the default width 1 left out by Matplotlib read as 1"""
    b = io.StringIO()
    fig.savefig(b, format="svg")
    t = b.getvalue()
    if "PathCollection_1" in t:  # (Matplotlib's: a style each marker)
        t = t[t.index("PathCollection_1"):t.index("matplotlib.axis_1")]
        t = re.sub(r"<defs>.*?</defs>", "", t, flags=re.S)
        marks = [dict(p.split(": ") for p in m.split("; ")) for m in re.findall(r'style="([^"]*)"', t)]
        out = [(m["stroke"], float(m.get("stroke-width", 1))) for m in marks if "stroke" in m]
    else:  # (Sagebrush's: attributes)
        t = t[t.index("clip-path"):]
        marks = [dict(re.findall(r'([\w-]+)="([^"]*)"', m)) for m in re.findall(r"<(?:path|circle) [^>]*>", t)]
        out = [(m["stroke"], float(m["stroke-width"])) for m in marks if "stroke" in m and "fill" in m]
    # (a width of 0 no stroke, a negative one its size)
    return [(c, abs(w)) for c, w in out if w and math.isfinite(w)]


def scattered(label, x, **kw):
    fig, ax = plt.subplots()
    try:
        ax.scatter(x, x, **kw)
        print(label, [round(float(v), 6) for v in ax.get_xlim()], strokes(fig))
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))
    plt.close(fig)


for name in ("lw", "linewidth", "linewidths"):
    for marker in "x+|_o14":
        for w in (0, 3, -2, [1, 2], [0, 2], [np.nan, 2], [np.inf, 2], np.array([2.0, np.nan]), [3]):
            scattered("%s=%s, marker %s" % (name, w, marker), [1, 5], c=["#ff0000", "#0000ff"], marker=marker, **{name: w})
for n in (1, 2, 3):
    for bad in (np.nan, np.inf):
        w = [bad, 2, 3][:n]
        scattered("%d points, width %s" % (n, bad), [1, 5, 6][:n], c="#00ff00", ec="#ff0000", lw=w)
        if n > 1:
            scattered("%d points, size %s" % (n, bad), [1, 5, 6][:n], c="#00ff00", ec="#ff0000", lw=2, s=[bad, 20, 30][:n])
scattered("widths not one per point", [1, 5, 6], c="#00ff00", ec="#ff0000", lw=[np.nan, 2])
scattered("positions None", [1, None, 5], c="#00ff00", ec="#ff0000", lw=2)
for names in (["#ff0000", "#0000ff"], np.array(["#ff0000", "#0000ff"]), np.array(["#ff0000", "#0000ff"], dtype=object)):
    s = plt.scatter([np.nan, 5], [np.nan, 5], c="g", edgecolors=names)
    print("edge names", type(names).__name__, rows(s.get_edgecolors()))
scattered("linewidths a name in data", [1, 5], c="#00ff00", ec="#ff0000", data={"w": [3, 5]}, linewidths="w")
