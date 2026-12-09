# scatter's Collection color aliases (facecolor, facecolors, fc; edgecolor, ec, and edgecolors itself), read back
# through the getters, with the warnings raised and the marker strokes the SVG draws (#4049).
# test/mpl-scatter-getters.test.ts compares the output with Matplotlib's.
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


cases = [
    dict(facecolors="orange"), dict(facecolor="orange"), dict(fc="orange"), dict(edgecolor="orange"), dict(ec="orange"),
    dict(fc="r", facecolor="b"), dict(facecolors="r", fc="b"), dict(ec="r", edgecolor="b"),
    dict(edgecolors="blue", ec="red"), dict(edgecolors="blue", edgecolor="red"),
    dict(ec="red", edgecolor="blue", fc="green", facecolor="orange"),
    dict(ec=["red", "blue"]), dict(ec=[]), dict(ec=np.array([[1, 0, 0, 1], [0, 0, 1, 0.5]])),
    dict(edgecolors=["red", "blue"]), dict(fc=("red", 0.4)), dict(ec=("red", 0.4)),
    dict(fc=(0.2, 0.3, 0.4)), dict(fc=[0.2, 0.3]), dict(fc=["red", "blue"]),
    dict(fc="orange", color="badcolorish", edgecolors="blue"), dict(fc="orange", color="badcolorish", marker="x"),
    dict(fc="orange", color=["blue", "red"]), dict(fc="orange", color="red"), dict(fc="orange", color="red", marker="x"),
    dict(c="green", fc="orange"), dict(ec="orange", marker="x"), dict(fc="none", ec="k"), dict(fc="orange", alpha=0.5),
]
for kw in cases:
    n = 3 if kw.get("fc") == (0.2, 0.3, 0.4) else 2
    plt.close("all")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            s = plt.scatter(list(range(1, n + 1)), list(range(3, n + 3)), **kw)
            b = io.StringIO()
            plt.savefig(b, format="svg")
            # (the marker strokes, where an edge is given: their colors as hex)
            strokes = set()
            for v in re.findall(r'stroke(?::\s*|=")([^;"]+)', b.getvalue()):
                v = v.strip()
                if v.startswith("rgba("):  # (a CSS color with its alpha: its RGB)
                    v = tuple(float(x) / 255 for x in v[5:-1].split(",")[:3])
                try:
                    strokes.add(to_hex(v))
                except ValueError:
                    pass
            edged = {"ec", "edgecolor", "edgecolors"} & set(kw) or "color" in kw
            strokes = sorted(strokes & {"#ff0000", "#0000ff", "#ffa500", "#666666", "#1f77b4"}) if edged else None
            arr = s.get_array()
            out = (rows(s.get_facecolors()), rows(s.get_edgecolors()), None if arr is None else arr.tolist(), strokes)
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    print(sorted(kw), out, [str(w.message) for w in caught])
