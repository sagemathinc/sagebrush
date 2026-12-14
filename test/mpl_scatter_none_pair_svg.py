# scatter's c=('none', alpha) is no color, as matplotlib's to_rgba_array reads it: no marker drawn, with an alpha
# override too (Matplotlib 3.11.1's SVG has none), and so is color=('none', alpha) unless an edge is given; a 'none'
# inside a pair is transparent black, drawn under an alpha override (one marker). test/mpl-scatter-getters.test.ts
# counts the markers drawn: the marker elements (<circle in ours, <use in Matplotlib's) less those of the same axes
# without the scatter (its ticks)
import io
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def markers(n, kw):
    fig, ax = plt.subplots()
    ax.set_xlim(-1, 3)
    ax.set_ylim(-1, 3)
    if kw is not None:
        ax.scatter(list(range(n)), list(range(n)), **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    plt.close(fig)
    return b.getvalue().count("<circle") + b.getvalue().count("<use")


base = markers(0, None)
for label, n, kw in [("red", 2, dict(c="red")), ("none pair alpha", 2, dict(c=("none", 0.25), alpha=0.6)),
                     ("none pair", 2, dict(c=("none", 0.25))),
                     ("none pair in a pair alpha", 2, dict(c=(("none", 0.3), 0.25), alpha=0.6)),
                     ("color none pair", 2, dict(color=("none", 0.25))),
                     ("color none pair alpha", 2, dict(color=("none", 0.25), alpha=0.6)),
                     ("color none pair one point", 1, dict(color=("none", 0.25))),
                     ("color none pair three points", 3, dict(color=("none", 0.25))),
                     ("color none pair edge given", 2, dict(color=("none", 0.25), edgecolors="k"))]:
    print(label, markers(n, kw) - base)
