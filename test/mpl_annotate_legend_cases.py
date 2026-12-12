# Legend "best" placement around annotations (a turned text, an arrow), as Matplotlib 3.11.1 places it
# (expected output: test/mpl-annotate-artist.test.ts).
import matplotlib
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
def fig():
    f = plt.figure(figsize=(4, 4), dpi=100)
    return f, f.add_axes([.125, .125, .75, .75])
import re
def where(f, leg):
    if hasattr(f, "_svg"):
        m = re.search(r'<g class="sb-legend"><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', f._svg(background=False))
        cx, cy = float(m.group(1)) + float(m.group(3)) / 2, 400 - float(m.group(2)) - float(m.group(4)) / 2
    else:
        f.canvas.draw(); b = leg.get_window_extent(f.canvas.get_renderer())
        cx, cy = (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2
    return ("upper" if cy > 200 else "lower") + " " + ("right" if cx > 200 else "left")
for rot in (30, 0, 60, 90):
    f, ax = fig()
    ax.plot([0], [0], "o", label="Series")
    ax.annotate("iiii", (.67, .82), xycoords="axes fraction", rotation=rot)
    leg = ax.legend()
    print("2", rot, where(f, leg))
for arrow in (True, False):
    f, ax = fig()
    ax.plot([0, .1], [0, .1], "o", label="Series")
    ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    if arrow:
        ax.annotate("", (.98, .95), xytext=(.5, .5), xycoords="axes fraction", textcoords="axes fraction", arrowprops=dict(arrowstyle="-", shrinkA=0, shrinkB=0))
    leg = ax.legend(loc="best")
    print("3", arrow, where(f, leg))
