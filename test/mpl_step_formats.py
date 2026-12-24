# hist's step outlines, and plot's format strings.  test/mpl_step_formats.out is Matplotlib 3.11.1's output.
import io
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import to_hex
D = [1, 1, 2, 3, 3, 3, 4]
def show(name, f, *a, **k):
    try:
        print(name, f(*a, **k))
    except Exception as e:
        print(name, type(e).__name__, e)
    plt.close("all")
def poly(p):
    return (type(p).__name__, to_hex(p.get_edgecolor(), True), to_hex(p.get_facecolor(), True), float(p.get_linewidth()),
            p.get_fill(), p.get_alpha(), None if str(p.get_label() or "_").startswith("_") else p.get_label(), len(p.get_xy()))
def h(x=D, rc={}, **k):
    with plt.rc_context(rc):
        fig, ax = plt.subplots()
        c, e, p = ax.hist(x, bins=3, **k)
    many = isinstance(p[0], list)
    return [poly(q) for r in (p if many else [p]) for q in r], tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim())
show("step", h, histtype="step")
show("step color", h, histtype="step", color="red", label="a")
show("step edge", h, histtype="step", color="red", edgecolor="blue", linewidth=3, linestyle="--")
show("step alpha", h, histtype="step", color="red", alpha=.5)
show("filled", h, histtype="stepfilled")
show("filled edge", h, histtype="stepfilled", edgecolor="red", linewidth=0)
show("filled dash", h, histtype="stepfilled", edgecolor="red", lw=3, ls="--", alpha=.4)
show("filled fc", h, histtype="stepfilled", facecolor="green", ec="k")
show("force", h, histtype="stepfilled", rc={"patch.force_edgecolor": True, "patch.edgecolor": "red"})
two = [D, [2, 3, 4, 4]]
show("two", h, two, histtype="step", label=["a", "b"])
show("two styled", h, two, histtype="step", color=["r", "g"], linewidth=[1, 4], linestyle=["-", ":"])
show("two filled", h, two, histtype="stepfilled", edgecolor=["k", "w"], stacked=True, alpha=.5)
show("bars", h, histtype="bars")
def ink(ls="-", lw=1, y=0, **k):
    # the outline's ink, whole image
    fig, ax = plt.subplots(); ax.axis("off"); ax.set_xlim(0, 5); ax.set_ylim(0, 4)
    fig.subplots_adjust(left=.1, right=.9, bottom=.1, top=.9)
    ax.hist(D, bins=3, ls=ls, lw=lw, color="k", **k)
    b = io.BytesIO(); fig.savefig(b, format="png"); b.seek(0)
    return round(float((1 - plt.imread(b)[:, :, 0]).sum()), -3)
show("ink", lambda: [ink(ls, 6, histtype="step") for ls in ("-", "--", ":")])
# where the bars and steps are: the limits, the scales, and the ink of the picture, in thousands of pixels
def place(x=D, **k):
    fig, ax = plt.subplots(); fig.subplots_adjust(left=.1, right=.9, bottom=.1, top=.9)
    ax.hist(x, bins=[1, 2, 4], color=["k", "k"][:len(x) if x is not D else 1], **k); ax.axis("off")
    b = io.BytesIO(); fig.savefig(b, format="png"); b.seek(0); a = 1 - plt.imread(b)[:, :, 0]
    # (the ink of the left, right, lower and upper halves)
    parts = [round(float(v.sum()) / 1000, 1) for v in (a[:, :320], a[:, 320:], a[240:], a[:240])]
    return [round(float(v), 4) for v in ax.get_xlim() + ax.get_ylim()], ax.get_xscale(), ax.get_yscale(), parts
for t in ("bar", "stepfilled", "barstacked"):
    for x in (D, two):
        for k in ({}, {"orientation": "horizontal"}, {"align": "left"}, {"align": "right"}, {"rwidth": .5}, {"bottom": 2}, {"bottom": [1, 2]},
                  {"log": True}, {"orientation": "horizontal", "log": True}, {"orientation": "horizontal", "align": "right", "rwidth": .3, "bottom": 1},
                  {"stacked": True, "bottom": 1, "align": "left"}, {"density": True, "cumulative": True}):
            show("%s %d %s" % (t, len(x), k), place, x, histtype=t, **k)
for k in ({"align": "center"}, {"orientation": "h"}, {"foo": 1}, {"histtype": "step", "foo": 1}):
    show(k, place, **k)
def corner(**k):
    # the color in the middle of the first bar
    fig, ax = plt.subplots(); ax.hist(D, bins=1, **k); ax.axis("off")
    b = io.BytesIO(); fig.savefig(b, format="png"); b.seek(0)
    return to_hex(plt.imread(b)[240, 320])
for k in ({}, {"color": ["r"]}, {"facecolor": "g"}, {"fc": "b", "color": "r"}, {"color": ["r", "g"]}, {"color": (1, 0, 0)}):
    show("color %s" % k, corner, **k)
def fmt(f):
    fig, ax = plt.subplots(); l, = ax.plot([0, 1], [0, 1], f)
    return to_hex(l.get_color()), l.get_marker(), l.get_linestyle()
for f in ("", "r", "ro", "r--", "--r", "o:g", "C1", "C12-.", "red", "green", "#00ff00", "0.5", "k^-", "g.", "b*", "sC3", "purple", "1", "r8", "2-",
          "qq", "rq", "r--:", "oo", "ox", "rg", "C", "Cx", "rC1", "C1r", "o-o", "-r-", "foo", "redd", "r o", "R"):
    show(repr(f), fmt, f)
show("fill", lambda: [to_hex(p.get_facecolor()) for f in ("r", "green", "C2") for p in plt.subplots()[1].fill([0, 1, 1], [0, 0, 1], f)])
show("errorbar", lambda: plt.errorbar([1, 2], [1, 2], yerr=.1, fmt="zz") and None)
