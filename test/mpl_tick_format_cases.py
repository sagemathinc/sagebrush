# Default tick labels as matplotlib 3.11.2's ScalarFormatter writes them (the Codex audit B36, F7): an offset when
# the ticks share 4 or more leading digits, scientific scaling outside 1e-5..1e6, then as many decimals as the scaled
# ticks need. Tiny spans and large offsets no longer collapse to repeated labels.
# test/mpl-tick-format.test.ts compares the labels with matplotlib's, and checks the offset text drawn at the
# axis's end.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
SPANS = [(0, 1e-10), (1e9, 1e9 + 0.1), (0, 1), (0, 1e6), (0, 1e7), (1e-6, 2e-6), (-1e-6, -2e-6), (12345.6, 12345.9),
         (100000, 100010), (-1e9 - 0.1, -1e9), (0.0001, 0.0002), (3, 3.0001), (1e15, 1e15 + 1000), (-5e-7, 5e-7),
         (2e5, 9e5), (1234567, 1234568), (0.99999, 1.00001), (1e300, 2e300), (5, 5), (-3, 7), (0.1, 0.7)]
for a, b in SPANS:
    fig, ax = plt.subplots()
    ax.plot([a, b], [a, b])
    fig.canvas.draw()
    print((a, b), "x", [t.get_text() for t in ax.get_xticklabels()], "y", [t.get_text() for t in ax.get_yticklabels()])
    plt.close(fig)
# (ticks set, labels from the formatter)
for ticks, lim in [([1e9, 1e9 + 0.05, 1e9 + 0.1], (1e9, 1e9 + 0.1)), ([0, 2e-11, 4e-11], (0, 4e-11)), ([1, 2, 3], (0, 4))]:
    fig, ax = plt.subplots()
    ax.set_xticks(ticks)
    ax.set_xlim(*lim)
    fig.canvas.draw()
    print("set", ticks, [t.get_text() for t in ax.get_xticklabels()])
    plt.close(fig)
