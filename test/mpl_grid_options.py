# Axes.grid: which lines, of which axis, in which style.  test/mpl_grid_options.out is Matplotlib 3.11.1's output.
import io, warnings
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
def draw(f):
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); return plt.imread(b)[:, :, :3]
def axes(rc={}, minor=False):
    with plt.rc_context({"axes.axisbelow": True, **rc}):
        f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75])
    a.set_xlim(0, 3); a.set_ylim(0, 3); a.set_xticks([1, 2]); a.set_yticks([1, 2])
    if minor:
        a.set_xticks([.5, 1.5, 2.5], minor=True); a.set_yticks([.5, 1.5, 2.5], minor=True)
    return f, a
def lines(f):
    # what crosses a row and a column of the picture between the major lines: [position, width, color] of each run
    im = np.round(draw(f) * 255).astype(int); out = []
    for cut in (im[230, 60:340], im[60:340, 230]):
        runs, start = [], None
        for i in range(280):
            on = bool((cut[i] < 250).any())
            if on and start is None:
                start = i
            if start is not None and not on:
                runs.append((round((start + i - 1) / 2) + 60, cut[start:i])); start = None
        out.append([(p, round(float((255 - c).max(axis=1).sum()) / 255 * 2) / 2, "#%02x%02x%02x" % tuple(int(v) for v in c[len(c) // 2])) for p, c in runs])
    return out
def show(name, *calls, rc={}, minor=False):
    f, a = axes(rc, minor)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            for args, kw in calls:
                a.grid(*args, **kw)
        except Exception as e:
            print(name, type(e).__name__, str(e)[:39]); plt.close("all"); return
    x, y = lines(f)
    print(name, "x", x, "y", y, [str(v.message)[:60] for v in w]); plt.close("all")
S = dict(color="red", linewidth=3)
c = lambda *a, **k: (a, k)
show("styled", c(**S)); show("True styled", c(True, **S)); show("False styled", c(False, **S)); show("lw", c(color="k", lw=2)); show("c", c(c="blue", lw=3))
show("x", c(axis="x", **S)); show("y", c(axis="y", **S)); show("both", c(axis="both", **S))
show("x then y", c(axis="x", **S), c(axis="y", color="blue", linewidth=2)); show("off x", c(**S), c(False, axis="x"))
show("toggle", c(**S), c()); show("toggle twice", c(**S), c(), c()); show("None", c(**S), c(None)); show("restyle", c(**S), c(True, color="lime"))
show("alpha", c(alpha=.5, **S)); show("minor", c(which="minor", **S), minor=True); show("major", c(which="major", **S), minor=True)
show("both kinds", c(which="both", **S), minor=True); show("minor other", c(which="major", **S), c(which="minor", color="blue", linewidth=1), minor=True)
show("rc", c(True), rc={"grid.color": "red", "grid.linewidth": 3}); show("rc kw", c(color="blue"), rc={"grid.color": "red", "grid.linewidth": 3})
show("axes.grid", rc={"axes.grid": True, "grid.color": "red", "grid.linewidth": 3}); show("axes.grid.axis", rc={"axes.grid": True, "axes.grid.axis": "y", "grid.color": "red", "grid.linewidth": 3})
show("bad axis", c(axis="z")); show("bad which", c(which="all")); show("bad kw", c(foo=1))
def ink(ls):
    f, a = axes(); a.grid(axis="x", color="k", linewidth=3, linestyle=ls); a.set_xticks([1.5]); im = 1 - draw(f)[60:340, 60:340, 0]
    return round(float(im.sum()) / 100) if ls != ":" else None
print("dashes", [ink(ls) for ls in ("-", "--", "-.")])
f, a = axes(); a.tick_params(axis="x", grid_color="red", grid_linewidth=3); a.grid(True, axis="x"); print("tick_params", lines(f)[0])
f, a = axes(); a.grid(axis="y", **S); a.cla(); a.set_xlim(0, 3); a.set_ylim(0, 3); a.grid(axis="x", **S); print("cla", lines(f))
f, a = axes(); a.set_xticks([]); a.set_yticks([]); a.set_xscale("log"); a.set_xlim(1, 100); a.grid(which="both", axis="x", **S); print("log", lines(f)[0])
