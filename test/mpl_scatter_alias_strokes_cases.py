# Each scatter marker's stroke as the SVG draws it, in order (its color as hex and its opacity, a group's opacity
# times its own, to 2 places), with the edge getter, for the edge colors aliases and color= give (#4049): a point left
# out takes its own edge with it, alpha= replaces an edge's own alpha, an array of strings is gray levels, a
# (color, alpha) color= as edges is a name and a gray level, a ('none', alpha) face no color at all.
# test/mpl-scatter-getters.test.ts compares the output with Matplotlib's.
import io
import re
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


def prop(tag, name):
    m = re.search(r'(?:\s%s="|[";\s]%s:\s*)([^;"]+)' % (name, name), tag)
    return m.group(1).strip() if m else None


def strokes(svg):
    # (the stroked markers: matplotlib's <use> elements, or circles; a group's stroke-opacity applies to those inside it)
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


cases = [
    ([1, 2, 3], dict(c=[float("nan"), 0, 1], ec=["red", "blue", "lime"])),
    ([1, 2], dict(ec=[(1, 0, 0, 0.2), (0, 0, 1, 0.4)], alpha=0.5)),
    ([1, 2], dict(ec=(1, 0, 0, 0.2), alpha=0.5)),
    ([1, 2], dict(ec=np.array(["0.1", "0.2", "0.3"]))),
    ([1, 2], dict(fc="orange", color=("red", 0.4))),
    ([1, 2], dict(fc=("none", 0.4))),
    ([1, 2], dict(fc=("none", 0.4), ec="red")),
    # (a (color, alpha) edge is one color with its alpha unless it has one entry per point)
    ([1, 2, 3], dict(edgecolors=("red", 0.4), c="green")),
    ([1, 2, 3], dict(ec=("red", 0.4), color="green")),
    ([1], dict(ec=("red", 0.4))),
    ([1, 2, 3], dict(fc="orange", color=("red", 0.4))),
    ([1, 2, 3], dict(ec=("none", 0.4), fc="green")),
    ([1, 2, 3], dict(fc=("red", 0.4), ec="blue")),
]
for x, kw in cases:
    plt.close("all")
    fig, ax = plt.subplots()
    ax.axis("off")
    s = ax.scatter(x, x, **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    print(sorted(kw), rows(s.get_facecolors()), rows(s.get_edgecolors()), strokes(b.getvalue()))
