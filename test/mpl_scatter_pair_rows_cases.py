# Scatter's (color, alpha) pairs, rows of #18011 where Sagebrush's master differed from Matplotlib 3.11.1, a line per
# case: the faces, the edges and the color limits read back after drawing, the strokes the SVG draws and the warnings;
# an error by its type and message. (1) fc= a pair in a pair, or a Decimal alpha: one face color, as c=; (2) an RGB(A)
# color, a list or an array too, with a Decimal alpha; (3) an array color in a pair in a pair; (4) a Decimal outer
# alpha of a pair in a pair refused, and (5) an outer alpha out of [0, 1]; (6) two edge colors in a tuple under an
# alpha: the first alone; (7) an edge list and an alpha per point of different counts on mapped faces refused. Each
# case names the issue and row it comes from. test/mpl-scatter-pair-rows.test.ts compares the output with Matplotlib
# 3.11.1's.
import io
import re
import warnings
from decimal import Decimal
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


# (from #7074's test/mpl_scatter_alias_strokes_cases.py, as test/mpl_scatter_blocker_rows_cases.py reads them: each
# marker's stroke as the SVG draws it, Matplotlib's <use> elements or our circles, its color as hex and its opacity to
# 2 places)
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


def drawn(label, x, kw, svg=True):
    # (the getters after drawing, and with svg the strokes drawn; svg=False where Sagebrush doesn't yet draw the
    # default face-colored outlines, or Matplotlib draws a stroke per point as paths)
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = ax.scatter(x, x, **kw)
            b = io.StringIO()
            fig.savefig(b, format="svg")
            out = [rows(s.get_facecolors()), rows(s.get_edgecolors()), s.get_clim()] + (
                [strokes(b.getvalue())] if svg else [])
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(label, out, [str(m.message) for m in w])


X3 = [1, 2, 3]

# 1. fc= (facecolor=, facecolors=) a pair in a pair, or a (color, Decimal) pair: one face color, as c= reads it
# from #18011 (comment of 2026-12-18T03:46:52Z, row "fc=('red', Decimal('0.25'))")
drawn("fc Decimal pair", X3, dict(fc=("red", Decimal("0.25"))), svg=False)
# from #18011 (comment of 2026-12-18T03:46:52Z, row "fc=(('red',.25),.5)")
drawn("fc pair in a pair", X3, dict(fc=(("red", .25), .5)), svg=False)
# (its neighbours: the other names, one and two points, an alpha, 'none', an RGB color, edges or color= given)
drawn("facecolors Decimal pair", X3, dict(facecolors=("red", Decimal("0.25"))), svg=False)
drawn("facecolor pair in a pair", X3, dict(facecolor=(("red", .25), .5)), svg=False)
drawn("fc Decimal pair one point", [1], dict(fc=("red", Decimal("0.25"))), svg=False)
drawn("fc Decimal pair two points", [1, 2], dict(fc=("red", Decimal("0.25"))), svg=False)
drawn("fc pair in a pair two points", [1, 2], dict(fc=(("red", .25), .5)), svg=False)
drawn("fc Decimal pair alpha", X3, dict(fc=("red", Decimal("0.25")), alpha=.6), svg=False)
drawn("fc none Decimal pair", X3, dict(fc=("none", Decimal("0.25"))), svg=False)
drawn("fc none pair in a pair", X3, dict(fc=(("none", .25), .5)), svg=False)
drawn("fc rgb Decimal pair alpha list", X3, dict(fc=((1, 0, 0), Decimal(".25")), alpha=[.1, .2, .3]), svg=False)
drawn("fc pair in a pair ec", X3, dict(fc=(("red", .25), .5), ec="k"))
drawn("fc pair in a pair color", X3, dict(fc=(("red", .25), .5), color="b"))
# (refused as c is: an alpha out of range, a NaN Decimal; with c given, never read)
drawn("fc Decimal pair 1.5", X3, dict(fc=("red", Decimal("1.5"))))
drawn("fc Decimal pair NaN", X3, dict(fc=("red", Decimal("nan"))))
drawn("fc pair in a pair 1.5", X3, dict(fc=(("red", .25), 1.5)))
drawn("fc pair in a pair Decimal", X3, dict(fc=(("red", .25), Decimal(".5"))))
drawn("fc Decimal pair, c", X3, dict(fc=("red", Decimal("0.25")), c=X3), svg=False)
drawn("fc pair in a pair 1.5, c", X3, dict(c=X3, fc=(("red", .25), 1.5)), svg=False)

# 2. an RGB(A) color with a Decimal alpha: one color
# from #18011 (comment of 2026-12-18T04:21:55Z, row "c=((1.,0.,0.), Decimal('.25')) (also with color= and ec=)")
drawn("c rgb Decimal pair", X3, dict(c=((1., 0., 0.), Decimal(".25"))), svg=False)
drawn("color rgb Decimal pair", X3, dict(color=((1., 0., 0.), Decimal(".25"))), svg=False)
drawn("ec rgb Decimal pair", X3, dict(ec=((1., 0., 0.), Decimal(".25"))), svg=False)
# (its neighbours: one and two points, RGBA, a list or an array, an alpha, out of range)
drawn("c rgb Decimal pair one point", [1], dict(c=((1., 0., 0.), Decimal(".25"))), svg=False)
drawn("c rgb Decimal pair two points", [1, 2], dict(c=((1., 0., 0.), Decimal(".25"))), svg=False)
drawn("ec rgb Decimal pair one point", [1], dict(ec=((1., 0., 0.), Decimal(".25"))), svg=False)
drawn("c rgba Decimal pair", X3, dict(c=((1., 0., 0., .5), Decimal(".25"))), svg=False)
drawn("c rgb list Decimal pair", X3, dict(c=([1., 0., 0.], Decimal(".25"))), svg=False)
drawn("c rgb array Decimal pair", X3, dict(c=(np.array([1., 0., 0.]), Decimal(".25"))), svg=False)
drawn("c int array Decimal pair", X3, dict(c=(np.array([1, 0, 0]), Decimal(".5"))), svg=False)
drawn("c rgb Decimal pair alpha", X3, dict(c=((1., 0., 0.), Decimal(".25")), alpha=.6), svg=False)
drawn("c rgb Decimal pair 1.5", X3, dict(c=((1., 0., 0.), Decimal("1.5"))))
drawn("c rgb Decimal pair -1", X3, dict(c=((1, 0, 0), Decimal("-1"))))
drawn("color rgb Decimal pair 1.5", X3, dict(color=((1., 0., 0.), Decimal("1.5"))))

# 3. an array color in a pair in a pair: the inner color at the outer alpha
# from #18011 (comment of 2026-12-18T04:21:55Z, row "c=((np.array([1.,0.,0.]),.2),.5)")
drawn("c array pair in a pair", X3, dict(c=((np.array([1., 0., 0.]), .2), .5)), svg=False)
# (its neighbours: one point, color= and ec=, RGBA, a row of one, a plain pair)
drawn("c array pair in a pair one point", [1], dict(c=((np.array([1., 0., 0.]), .2), .5)), svg=False)
drawn("color array pair in a pair", X3, dict(color=((np.array([1., 0., 0.]), .2), .5)), svg=False)
drawn("ec array pair in a pair", X3, dict(ec=((np.array([1., 0., 0.]), .2), .5)), svg=False)
drawn("c rgba array pair in a pair", X3, dict(c=((np.array([1., 0., 0., 1.]), .2), .5)), svg=False)
drawn("c row array pair in a pair", X3, dict(c=((np.array([[1., 0., 0.]]), .2), .5)), svg=False)
drawn("c array pair", X3, dict(c=(np.array([1., 0., 0.]), .5)), svg=False)

# 4. a Decimal outer alpha of a pair in a pair: read as a color, refused
# from #18011 (comment of 2026-12-18T03:46:52Z, row "edgecolors=(('red',.25), Decimal('.5'))")
drawn("edgecolors pair in a pair Decimal", X3, dict(edgecolors=(("red", .25), Decimal(".5"))))
# (its neighbours: one point, c= and color=, two points of c=, out of range, NaN, an RGB inner color)
drawn("ec pair in a pair Decimal one point", [1], dict(ec=(("red", .25), Decimal(".5"))))
drawn("c pair in a pair Decimal", X3, dict(c=(("red", .25), Decimal(".5"))))
drawn("color pair in a pair Decimal", X3, dict(color=(("red", .25), Decimal(".5"))))
drawn("c pair in a pair Decimal two points", [1, 2], dict(c=(("red", .25), Decimal(".5"))))
drawn("ec pair in a pair Decimal 1.5", X3, dict(ec=(("red", .25), Decimal("1.5"))))
drawn("c pair in a pair Decimal NaN", X3, dict(c=(("red", .25), Decimal("nan"))))
drawn("c rgb pair in a pair Decimal", X3, dict(c=(((1, 0, 0), .25), Decimal(".5"))))

# 5. the outer alpha of a pair in a pair out of [0, 1], or NaN: refused
# from #18011 (comment of 2026-12-18T04:21:55Z, row "c=(('none',.25),1.5)")
drawn("c none pair in a pair 1.5", X3, dict(c=(("none", .25), 1.5)))
# (its neighbours: a color, below 0, NaN, one point, color= and ec=)
drawn("c pair in a pair 1.5", X3, dict(c=(("red", .25), 1.5)))
drawn("c none pair in a pair -0.5", X3, dict(c=(("none", .25), -.5)))
drawn("c none pair in a pair NaN", X3, dict(c=(("none", .25), float("nan"))))
drawn("c none pair in a pair 1.5 one point", [1], dict(c=(("none", .25), 1.5)))
drawn("color none pair in a pair 1.5", X3, dict(color=(("none", .25), 1.5)))
drawn("ec none pair in a pair 1.5", X3, dict(ec=(("none", .25), 1.5)))

# 6. two edge colors in a tuple, the second no number, under an alpha: each checked, then the first alone
# from #18011 (comment of 2026-12-18T04:21:55Z, row "ec=('none','r'), alpha=.6")
drawn("ec none r alpha", X3, dict(ec=("none", "r"), alpha=.6), svg=False)
# from #18011 (comment of 2026-12-18T03:46:52Z, row "edgecolors=('none','r') as a tuple with an alpha"): the getters
# (one point, four points, an alpha per point, mapped faces, 'None')
drawn("ec none r alpha one point", [1], dict(ec=("none", "r"), alpha=.6), svg=False)
drawn("ec none r alpha four points", [1, 2, 3, 4], dict(ec=("none", "r"), alpha=.6), svg=False)
drawn("ec none r alpha list", X3, dict(ec=("none", "r"), alpha=[.1, .2, .3]), svg=False)
drawn("ec none r alpha mapped", X3, dict(c=X3, ec=("none", "r"), alpha=.6), svg=False)
drawn("ec None r alpha", X3, dict(ec=("None", "r"), alpha=.6), svg=False)
# (its neighbours: two names, a name and an RGB color, edgecolor=, no faces, an alpha per point, mapped faces)
drawn("ec red blue alpha", X3, dict(ec=("red", "blue"), alpha=.6))
drawn("ec red blue alpha one point", [1], dict(ec=("red", "blue"), alpha=.6))
drawn("ec red rgb alpha", X3, dict(ec=("red", (0, 0, 1)), alpha=.6))
drawn("ec rgb rgb alpha", X3, dict(ec=((1, 0, 0), (0, 0, 1)), alpha=.6))
drawn("edgecolor red blue alpha", X3, dict(edgecolor=("red", "blue"), alpha=.6))
drawn("ec red blue alpha fc none", X3, dict(fc="none", ec=("red", "blue"), alpha=.6))
drawn("fc green ec red blue alpha", X3, dict(fc="g", ec=("red", "blue"), alpha=.6))
drawn("ec red blue alpha list", X3, dict(ec=("red", "blue"), alpha=[.1, .2, .3]), svg=False)
drawn("ec red blue alpha list mapped", X3, dict(c=X3, ec=("red", "blue"), alpha=[.1, .2, .3]), svg=False)
# (kept as they were: no alpha, both read; a second no color refused; a marker of lines, the face color)
drawn("ec none r", X3, dict(ec=("none", "r")), svg=False)
drawn("ec red blue", X3, dict(ec=("red", "blue")))
drawn("ec r x alpha", X3, dict(ec=("r", "x"), alpha=.6))
drawn("ec x r alpha", X3, dict(ec=("x", "r"), alpha=.6))
drawn("ec none r alpha marker x", X3, dict(ec=("none", "r"), alpha=.6, marker="x"), svg=False)

# 7. an edge list and an alpha per point of different counts, mapped faces: NumPy's broadcast error
# from #18011 (comment of 2026-12-18T04:21:55Z, row "c=[1,2,3], ec=['none','r'], alpha=[.1,.2,.3]")
drawn("mapped ec list alpha list", X3, dict(c=X3, ec=["none", "r"], alpha=[.1, .2, .3]))
# (its neighbours: one edge in a list, four; colors given)
drawn("mapped ec list of one alpha list", X3, dict(c=X3, ec=["r"], alpha=[.1, .2, .3]))
drawn("mapped ec list of four alpha list", X3, dict(c=X3, ec=["r", "b", "g", "k"], alpha=[.1, .2, .3]))
drawn("color ec list alpha list", X3, dict(color="g", ec=["none", "r"], alpha=[.1, .2, .3]))
# (an array of rows: its own error)
drawn("mapped ec rows alpha list", X3, dict(c=X3, ec=np.array([[1, 0, 0], [0, 0, 1]]), alpha=[.1, .2, .3]))
# (kept: one per point, none at all, one RGB color as a list or a tuple, a pair, two points; a marker of lines)
drawn("mapped ec list of three alpha list", X3, dict(c=X3, ec=["r", "b", "g"], alpha=[.1, .2, .3]))
drawn("mapped ec empty alpha list", X3, dict(c=X3, ec=[], alpha=[.1, .2, .3]))
drawn("color ec empty alpha list", X3, dict(color="g", ec=[], alpha=[.1, .2, .3]), svg=False)
drawn("mapped ec rgb list alpha list", [1, 2, 3, 4], dict(c=[1, 2, 3, 4], ec=[1, 0, 0], alpha=[.1, .2, .3, .4]))
drawn("mapped ec rgb tuple alpha list", [1, 2, 3, 4], dict(c=[1, 2, 3, 4], ec=(1, 0, 0), alpha=[.1, .2, .3, .4]))
drawn("mapped ec pair alpha list", X3, dict(c=X3, ec=("red", .5), alpha=[.1, .2, .3]))
drawn("mapped ec list two points", [1, 2], dict(c=[1, 2], ec=["r", "b"], alpha=[.1, .2]))
drawn("mapped ec list alpha list marker x", X3, dict(c=X3, ec=["r", "b"], alpha=[.1, .2, .3], marker="x"),
      svg=False)
