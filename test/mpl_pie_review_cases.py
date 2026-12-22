# Axes.pie: float32 sizes, limits about the center, refused sizes, overflowing sums, the container and its artists, as Matplotlib 3.11.1 (expected output: test/mpl-pie.test.ts).
import matplotlib, io, re
try:
    matplotlib.use("svg")
except Exception:
    pass
import matplotlib.pyplot as plt
import numpy as np
def show(name, f):
    fig, ax = plt.subplots()
    try:
        print(name, f(fig, ax))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
    plt.close(fig)
def texts(r):
    return [[t.get_text() for t in ts] for ts in r.texts]
show("f32 pct", lambda fig, ax: texts(ax.pie(np.array([23, 17], dtype=np.float32), autopct="%.0f%%")))
show("f32 unnorm", lambda fig, ax: [round(float(w.theta2), 4) for w in ax.pie(np.array([.2, .8], dtype=np.float32), normalize=False).wedges])
show("center limits", lambda fig, ax: (ax.pie([1], center=(5, 5)), [float(v) for v in ax.get_xlim()], [float(v) for v in ax.get_ylim()])[1:])
show("inf", lambda fig, ax: ax.pie([1, float("inf")]))
show("nan unnorm", lambda fig, ax: ax.pie([1, float("nan")], normalize=False))
show("zeros unnorm", lambda fig, ax: ax.pie([0, 0], normalize=False))
show("empty unnorm", lambda fig, ax: ax.pie([], normalize=False))
import warnings
warnings.simplefilter("ignore")
show("overflow 2", lambda fig, ax: [float(v) for v in ax.pie([1e308] * 2).fracs])
show("overflow 4", lambda fig, ax: [float(v) for v in ax.pie([1e308] * 4).fracs])
def api(fig, ax):
    r = ax.pie([1], labels=["x"], autopct="%d")
    from matplotlib.container import PieContainer
    from matplotlib.patches import Wedge
    try:
        n = len(r)
    except TypeError:
        n = "TypeError"
    return isinstance(r, PieContainer), isinstance(r.wedges[0], Wedge), r.wedges[0].get_label(), r[2][0].get_text(), n
show("api", api)
def live(fig, ax):
    x = np.array([1., 2.]); r = ax.pie(x); x[0] = 9
    out = [float(v) for v in r.fracs], [float(v) for v in r.values]
    try:
        r.values[0] = 5; w = "writable"
    except ValueError:
        w = "read-only"
    return out, w
show("live", live)
def blank(fig, ax):
    r = ax.pie([1], autopct=lambda _: None); r[2][0].set_text("visible now")
    b = io.StringIO(); fig.savefig(b, format="svg"); s = b.getvalue()
    return "visible now" in s or "<!-- visible now -->" in s
show("blank", blank)
show("str startangle", lambda fig, ax: ax.pie([1], startangle="10"))
show("labels msg", lambda fig, ax: ax.pie([1, 1], labels=["a"]))
show("radius msg", lambda fig, ax: ax.pie([1], radius=0))
