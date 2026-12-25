# hist's colors, styles, shares and log bars, plot's markers and format strings, fill's.  test/mpl_hist_rules.out is
# Matplotlib 3.11.1's output.
import io
import warnings
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex
warnings.simplefilter("ignore")
x, B = [0, 0, 1], [0, 1, 2]
X = [x, [0, 1, 1]]
def show(name, f, *a, **k):
    try:
        print(name, f(*a, **k))
    except Exception as e:
        print(name, type(e).__name__, str(e).split("\n")[0])
    plt.close("all")
def pixels(fig):
    b = io.BytesIO(); fig.savefig(b, format="png"); b.seek(0)
    return plt.imread(b)[:, :, :3]
def nums(v):
    return [round(float(t), 5) for t in v]
def at(img, fx, fy):
    return to_hex(img[int((1 - fy) * img.shape[0]), int(fx * img.shape[1])])
def bars(d=x, bins=B, where=(.3, .7), rc={}, **k):
    # the colors in the middle of the picture's parts, near its foot, and the limits
    with plt.rc_context(rc):
        fig, ax = plt.subplots()
        fig.subplots_adjust(left=0, right=1, bottom=0, top=1)
        ax.hist(d, bins=bins, **k); ax.axis("off")
        img = pixels(fig)
        return [at(img, w, .1) for w in where], nums(ax.get_xlim() + ax.get_ylim())
def polys(d=x, bins=B, **k):
    fig, ax = plt.subplots()
    ps = ax.hist(d, bins=bins, **k)[2]
    ps = [q[0] for q in ps] if isinstance(ps[0], list) else ps
    return [(to_hex(p.get_facecolor(), True), to_hex(p.get_edgecolor(), True), float(p.get_linewidth()),
             p.get_zorder(), p.get_fill()) for p in ps]
def dashes(d=X, **k):
    fig, ax = plt.subplots()
    out = []
    for q in ax.hist(d, bins=B, **k)[2]:
        ls = (q[0] if isinstance(q, list) else q).get_linestyle()
        out.append(ls if isinstance(ls, str) else (float(ls[0]), ls[1] and nums(ls[1])))
    return out
four = (.2, .35, .62, .8)
# colors
for t in ("bar", "stepfilled", "step"):
    for c in ((1, 0, 0, .5), ("r", .5), "none", ["g"], [(0, 0, 1, .5)], np.array([[1, 0, 0]]), "C2", ["r", "g"], "nope", [], 3):
        show("%s color %r" % (t, c), polys if t != "bar" else bars, histtype=t, color=c)
        show("%s color %r alpha" % (t, c), polys if t != "bar" else bars, histtype=t, color=c, alpha=.5)
    for k in ({"facecolor": ["r"]}, {"facecolor": ["r", "g"]}, {"fc": "none"}, {"facecolor": "none", "alpha": .5}, {"facecolor": []},
              {"facecolor": (0, 1, 0, .5), "alpha": 1}, {"color": ["r", "g"], "facecolor": "b"}, {"color": ("r", .5)}, {"facecolor": "nope"},
              {"color": ["r", "g"], "alpha": .25}, {"color": ["r", "g", "b"]}, {"color": "rg"}):
        show("%s two %r" % (t, k), *((bars, X, B, four) if t == "bar" else (polys, X)), histtype=t, **k)
def cycle(d, **k):
    ax = plt.subplots()[1]; ax.hist(d, bins=B, **k)
    return ax.plot(x)[0].get_color()
for d in (x, X):
    for k in ({}, {"facecolor": "r"}, {"color": "r"}, {"histtype": "step", "ec": "r"}):
        show("cycle %d %r" % (len(d), k), cycle, d, **k)
# keywords
show("data", lambda: nums(plt.hist(x, bins=B, data={})[0]))
for name, f in (("plt", plt.hist), ("ax", lambda *a, **k: plt.gca().hist(*a, **k))):
    for k in ({}, {"label": "l"}, {"histtype": "step"}):
        show("data named %s %r" % (name, k), lambda: (nums(f("v", bins=B, weights="w", data={"v": x, "w": [1, 2, 3]}, **k)[0]),
                                                      [t.get_text() for t in plt.legend().get_texts()]))
for t in ("bar", "step"):
    for k in ({"foo": None}, {"foo": 1}, {"antialiaseds": True}, {"aa": True}, {"fc": "r", "facecolor": "r"}, {"lw": 1, "linewidth": 1},
              {"ls": "-", "linestyle": "-"}, {"ec": "r", "edgecolor": "r"}, {"ls": "foo"}, {"ls": ""}, {"ls": ["--", "foo"]}, {"ls": []}, {"lw": [2, "wrong"]},
              {"lw": ["wrong", 2]}, {"lw": []}, {"lw": "3"}, {"ec": []}, {"ec": "nope"}, {"alpha": 2}, {"alpha": [.3, .6]}, {"alpha": "a"},
              {"ls": (0, (1, 2))}, {"zorder": 9}, {"hatch": []}, {"visible": False}, {"clip_on": False}):
        for d in (x, X):
            show("%s %d %r" % (t, len(d), k), lambda: plt.hist(d, bins=B, histtype=t, **k) and "ok")
for k in ({}, {"zorder": 9}, {"zorder": None}, {"lw": [1, 4]}, {"lw": [None, 4]}, {"lw": np.array([2, 3])}, {"ec": ["r", "none"]}, {"fill": True},
          {"histtype": "stepfilled", "fill": False}, {"ec": "k", "alpha": .5}, {"histtype": "stepfilled", "zorder": 3}):
    show("props %r" % k, polys, X, **{"histtype": "step", **k})
for ls in (["--", ":"], np.array(["--", ":"]), "--", "none", (0, (1, 2)), [(0, (1, 2)), "-."]):
    show("dashes %r" % (ls,), dashes, histtype="step", ls=ls)
    show("dashes bar %r" % (ls,), lambda: plt.hist(X, bins=B, ls=ls) and "ok")
# the bars' shares of their bins
for r in ([.5, 1, .25], 0, -1, 2, [1], [1, 2], np.array([.5, 0, 1]), .5):
    for t in ("bar", "step", "barstacked"):
        for d in (x, X):
            show("rwidth %r %s %d" % (r, t, len(d)), lambda: nums(plt.hist(d, bins=[0, 1, 2, 3], rwidth=r, histtype=t) and plt.xlim() + plt.ylim()))
show("empty bins", lambda: nums(plt.hist(x, bins=[0, 1, 2, 3, 4]) and plt.xlim()))
# bars from below 0 on a log axis, their edges off the picture
for k in ({"color": "k"}, {"color": "w", "edgecolor": "r", "lw": 40}):
    for o in ("vertical", "horizontal"):
        def log():
            fig, ax = plt.subplots(); fig.subplots_adjust(left=0, right=1, bottom=0, top=1)
            ax.hist(x, bins=B, log=True, bottom=[2, 1], weights=[-1, -1, 1], orientation=o, **k); ax.axis("off")
            img = pixels(fig)
            return nums(ax.get_xlim() + ax.get_ylim()), [at(img, a, b) for a, b in ((.25, .25), (.75, .25), (.25, .75), (.75, .75), (.25, .01), (.01, .25))]
        show("log %s %r" % (o, k), log)
def edges(**k):
    fig, ax = plt.subplots(); fig.subplots_adjust(left=.1, right=.9, bottom=.1, top=.9)
    ax.hist(x, bins=B, color="w", ec="k", lw=8, **k); ax.axis("off")
    return round(float((1 - pixels(fig)[:, :, 0]).sum()) / 1000, 1)
show("edge ink", lambda: [edges(**k) for k in ({}, {"ls": "--"}, {"ls": ":"}, {"visible": False}, {"fill": False}, {"alpha": .5})])
# markers: the ink of each quarter of the picture
def mark(f, **k):
    fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes((0, 0, 1, 1)); ax.axis("off")
    ax.set_xlim(-1, 1); ax.set_ylim(-1, 1)
    ax.plot([0], [0], f, markersize=224, markeredgewidth=20, **k)
    a = 1 - pixels(fig)[:, :, 0]
    return [round(float(v.sum()) / 1000, 1) for v in (a[:200, :200], a[:200, 200:], a[200:, :200], a[200:, 200:])]
for m in "12348+xphHPX ":
    show("marker %r" % m, mark, "k" + m)
def fmt(f, rc={}, **k):
    with plt.rc_context(rc):
        l, = plt.plot([0, 1], [0, 1], f, **k)
        return to_hex(l.get_color()), l.get_marker(), l.get_linestyle()
for f in ("b-", "b", "o", "C1", ":", "b ", ""):
    show("rc marker %r" % f, fmt, f, {"lines.marker": "s"})
show("rc marker given", fmt, "b-", {"lines.marker": "s"}, marker="o")
def after(*a, **k):
    ax = plt.subplots()[1]
    try:
        ax.plot(*a, **k)
    except ValueError as e:
        print(" ", e, end=" ")
    return nums(ax.get_ylim()), to_hex(ax.plot([1])[0].get_color())
show("refused later", after, [1, 2], [2, 3], "r", [1, 2], [4, 5], "qq")
show("refused later, a color taken", after, [1, 2], [2, 3], [1, 2], [4, 5], "qq")
show("refused before its data", after, [1, 2], [2, 3, 4], "qq")
show("refused with a color", after, [1, 2], [2, 3], "qq", color="r")
for f in ("qq", "", "r", "g--", "o"):
    show("fill %r" % f, lambda: [to_hex(p.get_facecolor()) for p in plt.fill([1, 2, 3], [1, 2, 1], f, color="g") + plt.fill([1, 2, 3], [1, 2, 1], f)])
