# Texts, titles and labels whose size changes after they are made (the layout, the box's pad, the arrow's head), and where
# an annotation's arrow begins at its box: printed as test/mpl_titles_cases.py prints them. test/mpl_text_size_cases.out is
# what Matplotlib 3.11.1 prints.
import io
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np


def png(f):
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); return np.asarray(plt.imread(b))[:, :, :3]
def box(a, b):
    d = np.abs(a - b).max(axis=2) > .25
    if not d.any():
        return "nothing"
    ys, xs = np.nonzero(d.any(axis=1))[0].tolist(), np.nonzero(d.any(axis=0))[0].tolist()
    c = np.round(a[d] * 255).astype(int); k = c[:, 0] * 65536 + c[:, 1] * 256 + c[:, 2]; v, n = np.unique(k, return_counts=True)
    dark, most = int(k[int(np.argmin(c.sum(axis=1)))]), int(n.max())
    return "%s #%06x #%06x" % ([xs[0], ys[0], xs[-1] + 1, ys[-1] + 1], dark, int(v[int(np.argmax(n))]) if 2 * most > len(k) else dark)
def tog(name, mk):
    try:
        f, ax = plt.subplots(figsize=(4, 4), dpi=100); ax.set_position([.2, .2, .6, .6])
        t = mk(f, ax); a = png(f); t.set_visible(False); r = box(a, png(f))
    except Exception as e:
        r = type(e).__name__ + ": " + str(e)[:150]
    plt.close("all"); print(name, r)
def val(name, fn):
    try:
        r = fn()
    except Exception as e:
        r = type(e).__name__ + ": " + str(e)[:200]
    plt.close("all"); print(name, r)
def rcv(d, fn):
    with plt.rc_context(d): return fn()
A = lambda: plt.subplots()[1]
# (a size changed later: the layout, the box's pad, the arrow's head and an offset in font sizes with it)
def laid(mk):
    f, ax = plt.subplots(figsize=(4, 4), dpi=100); mk(ax); f.tight_layout(); p = ax.get_position(); plt.close("all"); return [round(float(v), 2) + 0. for v in (p.x0, p.y0, p.x1, p.y1)]
for a in "xy":
    for r in (0, 90):
        val("layout size %s %d" % (a, r), lambda: laid(lambda ax: getattr(ax, "set_%slabel" % a)("long text", rotation=r).set_size(20)))
val("layout title size", lambda: laid(lambda ax: ax.set_title("Hxg").set_size(30))); val("layout bold", lambda: laid(lambda ax: ax.set_xlabel("long text", rotation=90).set_weight("bold")))
val("layout size rc", lambda: rcv({"axes.labelsize": 17}, lambda: laid(lambda ax: ax.set_xlabel("Hxg")))); val("layout get", lambda: laid(lambda ax: (ax.set_xlabel("Hxg"), ax.set_ylabel("Hxg", fontsize=22))))
for n, b in (("round", dict(fc="yellow", boxstyle="round,pad=0.5")), ("plain", dict(fc="yellow")), ("pad", dict(fc="yellow", pad=8)), ("circle", dict(fc="yellow", boxstyle="circle"))):
    for m, mk in (("text", lambda f, ax: ax.text(.5, .5, "test", bbox=b)), ("title", lambda f, ax: ax.set_title("test", bbox=b)), ("xlabel", lambda f, ax: ax.set_xlabel("test", bbox=b)), ("sup", lambda f, ax: f.suptitle("test", bbox=b)), ("ann", lambda f, ax: ax.annotate("test", (.5, .5), bbox=b))):
        def go(f, ax): t = mk(f, ax); t.set_fontsize(24); return t
        tog("size box %s %s" % (n, m), go)
for n, ap, tc in (("->", dict(arrowstyle="->", color="red"), "data"), ("ms", dict(arrowstyle="-|>", color="red", mutation_scale=30), "data"), ("simple", dict(arrowstyle="simple", color="black"), "data"), ("ya", dict(color="red", shrink=.05), "data"), ("off", None, "offset fontsize"), ("pts", None, "offset points")):
    def go(f, ax): t = ax.annotate("Hxg", (.2, .2), (.6, .7) if tc == "data" else (4, 3), textcoords=tc, arrowprops=ap); t.set_size(25); return t
    tog("size arrow " + n, go)
# (where the arrow begins: at the box's outline, with half its line's width)
for bs in ("square", "round", "round,rounding_size=1.2,pad=1", "circle", "ellipse", "larrow", "rarrow", "darrow", "round4,pad=1", "sawtooth,pad=.6", "roundtooth,pad=.6"):
    for lw in (1, 4):
        for xy in ((.5, .05), (.05, .1), (.95, .4))[:3 if lw == 1 else 2]:
            for r in (0, 30) if xy[0] == .95 else (0,):
                def start(ec="none"):
                    f, ax = plt.subplots(figsize=(4, 4), dpi=100); ax.set_position([.2, .2, .6, .6]); t = ax.annotate("Sample", xy, xytext=(.5, .7), rotation=r, ha="center", va="center", bbox=dict(boxstyle=bs, fc="none", ec=(0, 0, 1, .02), lw=lw), arrowprops=dict(arrowstyle="-", color="red", lw=2))
                    p = png(f); q = (p[:, :, 0] > .8) & (p[:, :, 1] < .5); y, x = q.nonzero(); plt.close("all"); return "[%d, %d, %d, %d] #000000 #000000" % (x.min(), y.min(), x.max(), y.max())
                val("begins %s %s %s %s" % (bs, lw, xy, r), start)
tog("circle down", lambda f, ax: ax.annotate("Sample", (.5, .05), xytext=(.5, .8), ha="center", va="center", bbox=dict(boxstyle="circle", fc="none", ec="blue"), arrowprops=dict(arrowstyle="->", color="red", lw=2)))
val("np color", lambda: (lambda np: A().text(0, 0, "a", color=np.array([1., 0, 0])).get_color())(__import__("numpy")))
val("patch color", lambda: (lambda p: (p.get_facecolor(), p.get_edgecolor(), p.get_linewidth()))(A().text(0, 0, "a", bbox=dict(color="red")).get_bbox_patch()))
val("patch rc", lambda: rcv({"patch.facecolor": "lime", "patch.linewidth": 3, "patch.edgecolor": "red"}, lambda: (lambda p: (p.get_facecolor(), p.get_edgecolor(), p.get_linewidth()))(A().text(0, 0, "a", bbox={}).get_bbox_patch())))
