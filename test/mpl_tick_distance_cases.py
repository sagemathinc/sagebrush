# How far tick labels and axis labels are from the plot area, and where a part of an axhline ends: the box (x from, to,
# y from, to; pixels) of the ink of one color each.  Matplotlib 3.11.1's output is mpl_tick_distance_cases.out.
import io
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

BLUE, RED, GREEN, PINK = (0, 0, 1), (1, 0, 0), (0, 1, 0), (1, 0, 1)


def show(name, f, *colors):
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    p = np.asarray(plt.imread(b)).astype(float)[:, :, :3]
    out = []
    for c in colors:
        y, x = np.nonzero(np.abs(p - np.array(c)).sum(axis=2) < .7)
        out.append(" ".join(str(int(v)) for v in (x.min(), x.max(), y.min(), y.max())) if len(x) else "none")
    print(name, "|", " | ".join(out))
    plt.close(f)


def labels(name, change):
    # (x tick labels, y tick labels, x label, y label)
    f = plt.figure()
    a = f.add_axes([.3, .3, .5, .5])
    a.plot([0, 1], [0, 1], color="0.5")
    a.set_xlabel("HEH", color=GREEN)
    a.set_ylabel("HEH", color=PINK)
    change(a)
    a.tick_params(axis="x", labelcolor=BLUE)
    a.tick_params(axis="y", labelcolor=RED)
    show(name, f, BLUE, RED, GREEN, PINK)


labels("plain", lambda a: None)
for size in (6, 8, 12, 16):
    labels("labelsize=%d" % size, lambda a: a.tick_params(labelsize=size))
labels("labelbottom=False", lambda a: a.tick_params(labelbottom=False))
labels("labelleft=False", lambda a: a.tick_params(labelleft=False))
labels("no marks", lambda a: a.tick_params(bottom=False, left=False))
labels("no marks, no labels", lambda a: a.tick_params(bottom=False, left=False, labelbottom=False, labelleft=False))
labels("no ticks", lambda a: (a.set_xticks([]), a.set_yticks([])))
labels("wide", lambda a: a.set_ylim(0, 123456))
labels("turned", lambda a: a.tick_params(axis="x", labelrotation=45, labelsize=14))
labels("twinx", lambda a: a.twinx().set_ylim(0, 5))
labels("labeltop", lambda a: a.tick_params(top=True, labeltop=True, labelbottom=False))
labels("labeltop, labelsize=16", lambda a: a.tick_params(top=True, labeltop=True, labelbottom=False, labelsize=16))
labels("pad=10", lambda a: a.tick_params(pad=10))
labels("fontsize=18", lambda a: (a.set_xlabel("HEH", color=GREEN, fontsize=18), a.set_ylabel("HEH", color=PINK, fontsize=18)))

for place in ("top", "bottom", "left", "right"):
    for size in (10, 16):
        f, a = plt.subplots()
        im = a.imshow([[0, 1], [1, 0]], cmap="gray")
        a.set_xticks([])
        a.set_yticks([])
        bar = f.colorbar(im, ax=a, location=place)
        bar.ax.tick_params(labelcolor=BLUE, labelsize=size)
        bar.set_label("HEH", color=RED)
        show("colorbar %s %d" % (place, size), f, BLUE, RED)


def line(name, draw):
    f = plt.figure()
    a = f.add_axes([.3, .3, .5, .5])
    draw(a)
    a.set_xlim(0, 1)
    a.set_ylim(0, 1)
    show(name, f, RED)


R = dict(color=RED, lw=8)
line("axhline part", lambda a: a.axhline(.5, .2, .6, **R))
line("axvline part", lambda a: a.axvline(.5, .2, .6, **R))
line("axhline", lambda a: a.axhline(.5, **R))
line("axhline from the left", lambda a: a.axhline(.5, 0, .6, **R))
line("axhline dashed", lambda a: a.axhline(.5, .2, .6, ls="--", **R))
line("axhline, clip_on=False", lambda a: a.axhline(.5, clip_on=False, **R))
