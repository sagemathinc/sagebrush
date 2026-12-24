"""Pies, their shadows, wedges and texts, and a patch's dashes: what they keep, draw behind them and refuse. Run by
Matplotlib 3.11.1 for the expected output (mpl_pie_rules.out)."""
import io
import warnings
import numpy as np
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
from matplotlib import rcParams as rc
from matplotlib.patches import Rectangle, Shadow, Wedge

warnings.simplefilter("ignore")


def show(name, f):
    plt.close("all")
    fig, ax = plt.subplots()
    try:
        print(name, f(ax))
    except (TypeError, ValueError, AttributeError, StopIteration) as e:
        print(name, type(e).__name__, e)


def png(fig, dpi=100):
    b = io.BytesIO()
    fig.savefig(b, format="png", dpi=dpi)
    b.seek(0)
    return plt.imread(b)


def at(x, y, dpi=100, **kw):
    """the color of the pixel at (x, y), fractions of a figure a pie fills, as #rrggbb"""
    fig = plt.figure(figsize=(2.5, 2.5))
    ax = fig.add_axes([0, 0, 1, 1])
    kw.setdefault("colors", ["red"])
    after = kw.pop("after", None)
    out = ax.pie([1], **kw)
    if after:
        after(out[0][0])
    a = png(fig, dpi)
    p = a[int(y * a.shape[0]), int(x * a.shape[1])]
    return "#" + "".join("%02x" % round(float(v) * 255) for v in p[:3])


def near(c, d, tol=6):
    return all(abs(int(c[i:i + 2], 16) - int(d[i:i + 2], 16)) <= tol for i in (1, 3, 5))


def wedge(a):
    w = a.pie([1], labels=["a"])[0][0]
    out = [w.get_visible(), w.get_zorder()]
    w.set_visible(False)
    w.set_zorder(4)
    w.set_label("b")
    out += [w.get_visible(), w.get_zorder(), w.get_label(), [t.get_text() for t in a.legend(handles=[w]).get_texts()]]
    w.set_zorder(None)
    return out + [w.get_zorder()]


def renamed(a):
    w = a.pie([1, 2], labels=["_nolegend_", "_x"])[0]
    out = [len(a.legend().get_texts())]
    w[0].set_label("B")
    return out + [[t.get_text() for t in a.legend().get_texts()]]


def props(a):
    w = a.pie([1], wedgeprops=dict(visible=False, zorder=4))[0][0]
    v = Wedge((0, 0), 1, 0, 180, visible=False, zorder=5)
    return w.get_visible(), w.get_zorder(), v.get_visible(), v.get_zorder()


def limits(a):
    a.pie([.25], normalize=False, frame=True, shadow=True)
    return [round(float(v), 4) for v in a.get_xlim() + a.get_ylim()]


def texts(a):
    t = a.pie([1, 1], labels=["hi", "ho"], textprops=dict(text="new", position=(1, 1)))[1]
    out = [(u.get_text(), u.get_position(), round(u.get_fontsize(), 3)) for u in t]
    t[0].set_zorder(None)
    w, t = a.pie([1], labels=["a"], textprops={"fontproperties": {"size": 20, "weight": "bold"}})
    out += [t[0].get_zorder(), t[0].get_fontsize(), t[0].get_fontweight(), t[0].get_transform() is a.transData]
    a.cla()
    return out + [w[0].axes is None]


def shadow(a):
    w = Wedge((0, 0), 1, 0, 90, zorder=4, fc="red", lw=3, visible=False)
    s = Shadow(w, 0.1, 0.1, shade=0.5)
    r = Shadow(w, 0.1, 0.1, color="blue", alpha=0.2, zorder=9, visible=True, label="s")
    return [[round(float(v), 4) for v in (*q.get_facecolor(), *q.get_edgecolor(), q.get_linewidth())] + [
        q.get_visible(), bool(3.9 < q.get_zorder() < 4), bool(q.get_zorder() == 9), q.get_label()] for q in (s, r)]


def styles(a):
    out = []
    for ls in ("-", "--", "dashdot", ":", "none", " ", None):
        r = Rectangle((0, 0), 1, 1, ls=ls)
        out.append(r.get_linestyle())
    r.set_linestyle("--")
    return out + [r.get_linestyle()]


for f in (wedge, renamed, props, limits, texts, shadow, styles):
    show(f.__name__, f)
show("palette", lambda a: [w.get_facecolor() for w in a.pie("v", colors="p", data=dict(v=[1, 2], p=np.array(["r", "g"])))[0]])
show("colors", lambda a: [w.get_facecolor() for w in a.pie([1, 1, 1], colors=iter(["r", "b"]))[0]])
show("numbers", lambda a: [w.get_label() for w in a.pie([1, 2], labels=[1, 2.5])[0]])
show("numpy dashes", lambda a: a.add_patch(Rectangle((0, 0), 1, 1, ec="r", ls=(0, np.array([3., 1.])))) is not None)
for name, kw in (("sizes", dict(textprops=dict(size=12, fontsize=18), labels=["a"])), ("text alpha", dict(textprops=dict(alpha=2), labels=["a"])),
                 ("text alpha type", dict(textprops=dict(alpha="x"), labels=["a"])), ("shadow alpha", dict(shadow=dict(alpha=2))),
                 ("shadow name", dict(shadow=dict(bad=True))), ("shade", dict(shadow=dict(shade=2))), ("style", dict(wedgeprops=dict(ls="bad"))),
                 ("wedge name", dict(wedgeprops=dict(foo=1))), ("wedge both", dict(wedgeprops=dict(lw=1, linewidth=2))),
                 ("no colors", dict(colors=[]))):
    show(name, lambda a: a.pie([1], **kw) and None)
for ls in ("bad", 3, (None, (1, 1))):
    show("linestyle", lambda a: Rectangle((0, 0), 1, 1, ls=ls))
show("a wedge alone", lambda a: a.legend([a.pie([1])[0][0]]))
show("a wedge's name", lambda a: Wedge((0, 0), 1, 0, 9, foo=2))
# (the drawing: a disc without a radius; the shadow of a hidden, an unfilled, a low, a cut wedge; its color; at a dpi)
for name, want, c in (
        ("disc", "#ff0000", at(.7, .5, wedgeprops=dict(edgecolor="k", linewidth=4))),
        ("hidden", "#ffffff", at(.4, .4, shadow=True, wedgeprops=dict(visible=False))),
        ("unfilled", "#ffffff", at(.4, .4, shadow=True, wedgeprops=dict(fill=False))),
        ("low", "#ff0000", at(.4, .4, shadow=True, wedgeprops=dict(zorder=0))),
        ("cut", "#ffffff", at(.5, .5, shadow=True, after=lambda w: w.set_width(.4))),
        ("color", "#7f7fff", at(.4985, .909, shadow=dict(color="blue", oy=-.1))),
        ("dpi", "#a57f7f", at(.0859, .5, 200, shadow=True, startangle=20))):
    print(name, near(c, want) or c)
a = plt.figure(figsize=(2.5, 2.5)).add_axes([0, 0, 1, 1])
a.pie([1], colors=["w"], labels=["HI"], labeldistance=0, textprops=dict(ha="center", fontsize=60, color="#ff000080", alpha=1))
p = png(a.figure)
print("text alpha", int((p[:, :, 1] < 0.02).sum()) > 100)


def dashes(made, drawn=None, restyle=None):
    """the dash lengths, in points, of a rectangle's outline in the SVG Matplotlib writes, or Sagebrush"""
    import re
    fig, ax = plt.subplots()
    old = {k: rc[k] for k in ("lines.scale_dashes", "lines.dashed_pattern")}
    rc.update(made)
    r = Rectangle((0, 0), 1, 1, fill=False, ls="--", lw=4, label="r", ec="r")
    rc.update(old)
    ax.add_patch(r)
    if restyle:
        ax.legend().legend_handles[0].set_facecolor("green")
    b = io.StringIO()
    fig.savefig(b, format="svg")
    s = b.getvalue()
    k = 1 if "Matplotlib v" in s else 0.72
    return [tuple(round(float(v) * k, 1) for v in re.split("[, ]+", d)) for d in re.findall(r"stroke-dasharray[:=] ?\"?([0-9., ]+)", s)]


print("dashes", dashes({}), dashes({"lines.scale_dashes": False}), dashes({"lines.dashed_pattern": [8, 2]}), dashes({}, restyle=True))
