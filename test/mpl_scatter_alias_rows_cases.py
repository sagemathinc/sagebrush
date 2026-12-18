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
