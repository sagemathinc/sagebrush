# Four scatter behaviours other PRs' tests found Sagebrush's master getting wrong, a line per case (two for the
# getters before and after drawing), read back through PathCollection's getters and the SVG's strokes: (1) color= one
# RGBA row whose alpha is NaN, under an alpha (#7081); (2) 'none' entries in an edge list, no stroke drawn (#7081);
# (3) a (color, alpha) pair inside a pair, and a Decimal alpha (#6844); (4) fc= or ec= a ('none', alpha) pair, no
# face or edge (#7074). Each case names the PR and row it comes from. test/mpl-scatter-blocker-rows.test.ts compares
# the output with Matplotlib 3.11.1's.
import io
import re
from decimal import Decimal
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex

nan = float("nan")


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
    # (the faces and edges read back after drawing, and the strokes drawn; an error by its type and message)
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    try:
        s = ax.scatter(x, x, **kw)
        b = io.StringIO()
        fig.savefig(b, format="svg")
        print(label, rows(s.get_facecolors()), rows(s.get_edgecolors()), strokes(b.getvalue()))
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))


# (from #6844's test/mpl_scatter_getters_cases.py: offsets, sizes, mapped values, faces and edges)
def show(label, s):
    try:
        arr = s.get_array()
        out = (np.asarray(s.get_offsets()).dtype.name, rows(s.get_offsets()), np.asarray(s.get_sizes()).tolist(),
               None if arr is None else np.asarray(arr).tolist(), rows(s.get_facecolors()), rows(s.get_edgecolors()))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)


def tryshow(label, args, kw):
    # (#6844's tryshow: the getters before and after drawing, a line each)
    fig, ax = plt.subplots()
    try:
        s = ax.scatter(*args, **kw)
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))
        return
    show(label, s)
    fig.canvas.draw()
    show(label + ", drawn", s)


# (from #6844's test/mpl_scatter_none_pair_svg.py: the markers drawn, less those of the same axes without the scatter)
def markers(n, kw):
    fig, ax = plt.subplots()
    ax.set_xlim(-1, 3)
    ax.set_ylim(-1, 3)
    if kw is not None:
        ax.scatter(list(range(n)), list(range(n)), **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    plt.close(fig)
    return b.getvalue().count("<circle") + b.getvalue().count("<use")


# 1. color= one RGBA row with a NaN alpha, under an alpha
# from #7081 (test/mpl_scatter_color_sequences.py row 'one rgba row nan alpha')
drawn("one rgba row nan alpha", [1, 2], dict(color=np.array([[1, 0, 0, nan]]), alpha=.5, edgecolors="none"))
# from #7081 (its neighbour, row 'edge none under alpha')
drawn("edge none under alpha", [1, 2], dict(color="w", edgecolors=["none", "r"], alpha=.5))

# 2. 'none' in an edge list: transparent black, no stroke drawn without an alpha
# from #7081 (test/mpl_scatter_color_sequences.py row 'drawn': its color=["y", "m"] points, each stroked in its color)
drawn("drawn color list", [1, 2], dict(color=["y", "m"]))
# from #7081 (row 'drawn', its mapped points with an edge list, the middle edge 'none' and its point left out)
drawn("drawn mapped edge list none", [1, 2, 3], dict(c=[1.0, nan, 2.0], cmap="gray", edgecolors=["r", "none", "g"]))
# from #7081 (row 'edge none under alpha', without the alpha)
drawn("edge none", [1, 2], dict(color="w", edgecolors=["none", "r"]))
# from #7081 (row 'alpha per point none edge', without the alpha)
drawn("mapped edge none", [1, 2], dict(c=[0, 1], cmap="gray", edgecolors=["none", "r"]))

# 3. a (color, alpha) pair in a pair, a Decimal alpha
fig, ax = plt.subplots()
# from #6844 (test/mpl_scatter_getters_cases.py row 'c Decimal alpha')
show("c Decimal alpha", ax.scatter([0], [0], c=("red", Decimal("0.25"))))
# from #6844 (test/mpl_scatter_getters_cases.py row 'color Decimal alpha')
show("color Decimal alpha", ax.scatter([0], [0], color=("red", Decimal("0.25"))))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c pair in a pair')
show("c pair in a pair", ax.scatter([0], [0], c=(("red", 0.3), 0.25)))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c pair in a pair two points')
show("c pair in a pair two points", ax.scatter([0, 1], [0, 1], c=(("red", 0.3), 0.25)))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c none pair in a pair alpha')
show("c none pair in a pair alpha", ax.scatter([0], [0], c=(("none", 0.3), 0.25), alpha=0.6))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c none pair in a pair')
show("c none pair in a pair", ax.scatter([0], [0], c=(("none", 0.3), 0.25)))
# from #6844 (test/mpl_scatter_getters_cases.py row 'edgecolors Decimal pair three points')
tryshow("edgecolors Decimal pair three points", ([0, 1, 2], [0, 1, 2]),
        dict(color="lime", edgecolors=("red", Decimal("0.25"))))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c Decimal pair two points')
tryshow("c Decimal pair two points", ([0, 1], [0, 1]), dict(c=("red", Decimal("0.5"))))
# from #6844 (test/mpl_scatter_getters_cases.py row 'c Decimal pair two points alpha')
tryshow("c Decimal pair two points alpha", ([0, 1], [0, 1]), dict(c=("red", Decimal("0.5")), alpha=0.6))
base = markers(0, None)
# from #6844 (test/mpl_scatter_none_pair_svg.py row 'none pair in a pair alpha')
print("none pair in a pair alpha", markers(2, dict(c=(("none", 0.3), 0.25), alpha=0.6)) - base)

# 4. fc= a ('none', alpha) pair: no face
# from #7074 (test/mpl_scatter_alias_strokes_cases.py row ['fc'])
drawn("['fc']", [1, 2], dict(fc=("none", 0.4)))
# from #7074 (test/mpl_scatter_alias_strokes_cases.py row ['ec', 'fc'], the face a none pair)
drawn("['ec', 'fc'] face none pair", [1, 2], dict(fc=("none", 0.4), ec="red"))
# from #7074 (test/mpl_scatter_alias_strokes_cases.py row ['ec', 'fc'], the edge a none pair)
drawn("['ec', 'fc'] edge none pair", [1, 2, 3], dict(ec=("none", 0.4), fc="green"))

# 5. no face colors (an empty selection's) with edge colors as an array: the markers outlined, unfilled
# from #7081 (test/mpl_scatter_color_sequences.py row 'empty color array edges')
drawn("empty color array edges", [1, 2], dict(color=[], edgecolors=np.array(["r", "b"])))

# The ten examples of Codex's HOLD on #18008 (x three points, y two, D = Decimal('0.25')): the getters (the faces'
# strokes left out where Sagebrush doesn't draw matplotlib's default edges yet) or the strokes drawn, the warnings, an
# error by its type and message
import decimal
import warnings
D = Decimal("0.25")
hx, hy = [0, 1, 2], [0, 1]


def held(label, x, kw, svg=False, message=True):
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = ax.scatter(x, x, **kw)
            b = io.StringIO()
            fig.savefig(b, format="svg")
            arr = s.get_array()
            out = [None if arr is None else np.asarray(arr).tolist(), rows(s.get_facecolors()),
                   rows(s.get_edgecolors())] + ([strokes(b.getvalue())] if svg else [])
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e) if message else type(e).__name__
    print(label, out, [str(m.message) for m in w])


# Codex HOLD #18008 item 1: numbers with a Decimal, as many as the points, are mapped
held("hold 1 c=(0.5, D)", hy, dict(c=(0.5, D)))
# Codex HOLD #18008 item 2: a nested or Decimal pair, one color, takes an alpha per point
held("hold 2 edgecolors nested, alpha list", hx, dict(edgecolors=(("red", .25), .5), alpha=[.2, .6, .8]))
held("hold 2 color Decimal, alpha list", hx, dict(color=("red", D), alpha=[.2, .6, .8]))
held("hold 2 edgecolors Decimal, alpha list", hx, dict(edgecolors=("red", D), alpha=[.2, .6, .8]))
# Codex HOLD #18008 item 3: no faces, NumPy string edges
held("hold 3 fc none pair, ec strings", hx, dict(fc=("none", .25), ec=np.array(["red", "blue", "green"])), svg=True)
# Codex HOLD #18008 item 4: a marker of lines ignores the edges given, with the warning quoting them as given
held("hold 4 marker x, edgecolors bad Decimal pair", hx, dict(marker="x", edgecolors=("badcolor", D)))
held("hold 4 marker x, edgecolors nested", hx, dict(marker="x", edgecolors=(("red", .25), .5)))
# Codex HOLD #18008 item 5: a pair nested twice is refused
held("hold 5 c nested twice", hy, dict(c=((("red", .2), .3), .5)))
# Codex HOLD #18008 item 6: a Decimal alpha checked as a Decimal
held("hold 6 c Decimal above 1", hx, dict(c=("red", Decimal("1.00000000000000001"))))
held("hold 6 c Decimal NaN", hx, dict(c=("red", Decimal("NaN"))))
# Codex HOLD #18008 item 7: a NaN red, green or blue is refused (by Sagebrush when made, by matplotlib when drawn)
held("hold 7 NaN blue", hx, dict(color=np.array([[1., 0., np.nan, .5]]), alpha=.5, edgecolors="none"), message=False)
# Codex HOLD #18008 item 8: an edge from a 'none' pair stays transparent under an alpha
held("hold 8 ec none Decimal pair, alpha", hx, dict(ec=("none", D), alpha=.7), svg=True)
held("hold 8 color none nested pair, alpha", hx, dict(color=(("none", .2), .4), alpha=.7), svg=True)
# Codex HOLD #18008 item 9: edges all 'none', several rows: no stroke
held("hold 9 edgecolors none, none", hy, dict(color="w", edgecolors=["none", "none"]), svg=True)
# Codex HOLD #18008 item 10: 'none' in an edge list not one per point stays transparent under an alpha (one per
# point, matplotlib reads the list as an array: black at the alpha, as 'edge none under alpha' above)
held("hold 10 three points", hx, dict(color="w", edgecolors=["none", "r"], alpha=.6), svg=True)
held("hold 10 two points", hy, dict(color="w", edgecolors=["none", "r"], alpha=.6), svg=True)
