# scatter's c=('none', alpha) is no color, as matplotlib's to_rgba_array reads it: no marker drawn, with an alpha
# override too (Matplotlib 3.11.1's SVG has none); a 'none' inside a pair is transparent black, drawn under an
# alpha override (one marker); test/mpl-scatter-getters.test.ts counts the markers drawn
import io
import matplotlib.pyplot as plt

for label, kw in [("red", dict(c="red")), ("none pair alpha", dict(c=("none", 0.25), alpha=0.6)),
                  ("none pair", dict(c=("none", 0.25))),
                  ("none pair in a pair alpha", dict(c=(("none", 0.3), 0.25), alpha=0.6))]:
    fig, ax = plt.subplots()
    ax.scatter([0, 1], [0, 1], **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    print(label, b.getvalue().count("<circle"))
    plt.close(fig)
