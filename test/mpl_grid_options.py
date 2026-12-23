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
# (one line for each axis and kind of tick, changed by each call in turn)
def cuts(f, x=None, y=None):
    # how many runs of ink a row or a column of the picture crosses inside the axes, and the color there
    im = np.round(draw(f) * 255).astype(int); cut = im[x, 62:338] if x else im[62:338, y]; on = (cut < 250).any(axis=1)
    return int(on[0]) + int((on[1:] & ~on[:-1]).sum())
def pixel(f, r, c):
    return "#%02x%02x%02x" % tuple(int(v) for v in np.round(draw(f)[r, c] * 255))
def do(name, *steps, get=lines, rc={}, minor=False):
    f, a = axes(rc, minor)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            for s in steps:
                s(a)
            print(name, get(f))
        except Exception as e:
            print(name, type(e).__name__, str(e)[:34])
    plt.close("all")
g = lambda *k, **kw: lambda a: a.grid(*k, **kw)
tp = lambda **kw: lambda a: a.tick_params(**kw)
for name, kw in (("marker None", dict(marker="None", markersize=5)), ("clip_path", dict(clip_path=None)), ("names", dict(aa=True, zorder=9, label="x", snap=True, solid_capstyle="round"))):
    do(name, g(**S, **kw))
do("ms", g(**S), g(ms=3)); do("grid_markersize", g(**S), tp(grid_markersize=5))
do("alpha after", g(**S), g(alpha=.5)); do("grid_alpha after", g(**S), tp(grid_alpha=.5)); do("alpha then color", g(alpha=.5, lw=3), g(color="red"))
for name, kw in (("own alpha", dict(color=(1, 0, 0, .25))), ("alpha 1", dict(color=(1, 0, 0, .25), alpha=1)), ("hex, alpha", dict(color="#ff000040", alpha=.5)), ("pair", dict(color=("red", .5))), ("alpha None", dict(color=(1, 0, 0, .25), alpha=None)), ("no color", dict(color="none")), ("width 0", dict(lw=0, color="red"))):
    do(name, g(**{"lw": 3, **kw}))
for ls in ("--", ":", "-.", (0, (2, 1)), (3, (4, 2))):
    n = lambda f: (cuts(f, y=150), pixel(f, 230, 150))
    only = lambda a: a.set_yticks([])
    do("dash after %s" % (ls,), only, g(**S), g(linestyle=ls), get=lambda f: cuts(f, y=150)); do("dash before %s" % (ls,), only, g(linestyle=ls), g(**S), get=lambda f: cuts(f, y=150))
do("dashes=", lambda a: a.set_yticks([]), g(**S, dashes=(4, 4)), get=lambda f: cuts(f, y=150)); do("no dashes", g(**S, ls="--"), g(dashes=(None, None)))
for off in (0, 5): do("offset %d" % off, lambda a: a.set_yticks([]), g(**S, linestyle=(off, (5, 5))), get=lambda f: pixel(f, 230, 150))
do("none then line", g(**S, ls="none"), g(ls="-")); do("none then width", g(**S, ls="none"), g(lw=2)); do("not visible", g(**S), draw_first := lambda a: a.figure.canvas.draw(), tp(grid_visible=False))
do("reset", g(**S), tp(axis="x", reset=True, grid_color="blue")); do("reset both", g(**S), tp(reset=True))
do("reset, rc", tp(axis="x", reset=True, grid_color="blue"), rc={"axes.grid": True, "grid.color": "red", "grid.linewidth": 3})
for k in ("major", "minor", "both"):
    for x in ("x", "y", "both"):
        do("rc %s %s" % (k, x), rc={"axes.grid": True, "axes.grid.axis": x, "axes.grid.which": k, "grid.color": "red", "grid.linewidth": 3}, minor=True)
do("edge", lambda a: a.set_xticks([0, 1, 2, 3]), g(axis="x", color="red", linewidth=12), get=lambda f: (pixel(f, 230, 45), pixel(f, 230, 53)))
do("edge, clip_on", lambda a: a.set_xticks([0, 1, 2, 3]), g(axis="x", color="red", linewidth=12, clip_on=True), get=lambda f: pixel(f, 230, 45))
for kw in (dict(alpha=2), dict(linestyle="bogus"), dict(z=1), dict(alpha="0.5"), dict(lw=1, linewidth=3), dict(ls=None), dict(lw="x"), dict(marker="zz"), dict(color="nope"), dict(c="r", color="b")):
    do("bad %s" % kw, g(**kw)); do("bad grid_%s" % kw, tp(**{"grid_" + k: v for k, v in kw.items()}))
# (a log axis's own minor ticks, by its limits, its subs and the ticks set)
def log(*steps, lim=(1, 100), **kw):
    f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_ylim(0, 3); a.set_yticks([]); a.set_xscale("log", **kw); a.set_xlim(*lim)
    a.grid(True, "minor", "x", color="red", lw=1)
    for s in steps: s(a)
    n = cuts(f, x=230); plt.close("all"); return n
print("log", log(), log(lambda a: a.set_xticks([], minor=True)), log(lambda a: a.set_xticks([2, 5, 20, 50])), log(subs=[2, 5]), log(lambda a: a.set_xticks([3, 30], minor=True)))
print("log limits", [log(lim=v) for v in ((1.1, 1.9), (1, 1e8), (1, 1e4), (1, 1e12), (.5, 3), (2, 9), (100, 1), (1.5, 1.6), (20, 5e3))])
# (grid_visible= over the grid's own switch, a reset by other rcParams, dashes scaled when they are set, an alpha over rcParams' color)
RED = {"grid.color": "red", "grid.linewidth": 3}
do("visible", tp(axis="x", grid_visible=True, grid_color="blue", grid_linewidth=3)); do("visible, drawn", draw_first, tp(axis="x", grid_visible=True, grid_color="blue", grid_linewidth=3))
do("visible, then grid", tp(grid_visible=True, grid_color="red", grid_linewidth=3), g()); do("visible, then off", tp(grid_visible=True, grid_color="red", grid_linewidth=3), g(False))
do("hidden, then grid", g(**S), tp(grid_visible=False), g(True)); do("visible minor", tp(which="minor", grid_visible=True, grid_color="red", grid_linewidth=3), minor=True)
def within(rc, *steps):
    def step(a):
        with plt.rc_context(rc):
            for s in steps: s(a)
    return step
do("reset, other rc", g(**S), within({"axes.grid": True, "grid.color": "blue", "grid.linewidth": 3}, tp(axis="x", reset=True)))
do("reset, rc left", tp(reset=True), g(True, axis="x"), g(axis="x", color="red", linewidth=3), rc={"grid.color": "blue", "grid.linewidth": 5})
do("reset, rc alpha", within({"axes.grid": True, "grid.color": "red", "grid.linewidth": 3, "grid.alpha": .5}, tp(reset=True)))
def both(name, lim, *steps, **kw):
    f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_xscale("log"); a.set_xlim(*lim); a.set_yticks([])
    a.grid(**{**dict(visible=True, which="both", axis="x", color="red", linewidth=3, alpha=.5), **kw})
    for s in steps: s(a)
    if not kw.get("linewidth", 3) > 1:  # (lines too close to count)
        print(name, bool((draw(f)[230, 62:338] < .9).any())); plt.close("all"); return
    im = np.round(draw(f)[230, 62:338] * 255).astype(int); on = (im < 250).any(axis=1); at = [i for i in range(276) if on[i] and (i == 0 or not on[i - 1])]
    print(name, len(at), sorted({"#%02x%02x%02x" % tuple(int(v) for v in im[i + 1]) for i in at if i < 274})); plt.close("all")
both("both, no decade", (1.1, 1.9)); both("both, decades", (1, 100))
for size, lim in ((20, (1, 1e5)), (8, (1, 1e7)), (10, (1, 1e5))):
    both("label size %d" % size, lim, tp(axis="x", labelsize=size), which="minor", linewidth=1)
both("other axis's size", (1, 1e5), tp(axis="y", labelsize=20), which="minor", linewidth=1)
for scaled in (False, True):
    rc = {"lines.scale_dashes": scaled}
    do("dash, scaled %s" % scaled, lambda a: a.set_yticks([]), within(rc, g(color="red", linewidth=3, linestyle="--")), get=lambda f: cuts(f, y=150))
    do("dash, then width, scaled %s" % scaled, lambda a: a.set_yticks([]), g(color="red", linestyle="--"), within(rc, g(linewidth=3)), get=lambda f: cuts(f, y=150))
    do("rc dash, scaled %s" % scaled, lambda a: a.set_yticks([]), g(True), get=lambda f: cuts(f, y=150), rc={**rc, **RED, "grid.linestyle": "--"})
for alpha in (.5, 1):
    do("alpha %s over rc" % alpha, g(alpha=alpha), rc={"grid.color": "#ff000040", "grid.linewidth": 3}); do("alpha %s over rc pair" % alpha, g(axis="x", lw=3, alpha=alpha), rc={"grid.color": ("red", .25)})
do("rc color's alpha", g(True), rc={"grid.color": "#ff000040", "grid.linewidth": 3}); do("rc color's alpha, color", g(color="blue"), rc={"grid.color": "#ff000040", "grid.linewidth": 3})
do("alpha None after", g(color=(1, 0, 0, .25), lw=3), g(alpha=None))
# (the major labels' size alone sets how many decades fit; a kind's lines shown beside plain ones; no decade in view, no major line)
def fits(name, *steps):
    f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_xscale("log"); a.set_xlim(1, 1e7); a.set_yticks([])
    a.grid(True, which="minor", axis="x", color="red", lw=1)
    for s in steps: s(a)
    print(name, len(a.get_xticklabels()), bool((draw(f)[230, 62:338] < .9).any())); plt.close("all")
fits("fits"); fits("fits, minor size", tp(axis="x", which="minor", labelsize=8)); fits("fits, major size", tp(axis="x", labelsize=8)); fits("fits, both sizes", tp(axis="x", which="both", labelsize=8))
fits("fits, size, reset", tp(axis="x", labelsize=8), tp(axis="x", reset=True)); fits("fits, size, minor reset", tp(axis="x", labelsize=8), tp(axis="x", which="minor", reset=True))
fits("fits, size, y reset", tp(labelsize=8), tp(axis="y", reset=True)); fits("fits, reset with size", tp(axis="x", labelsize=20), tp(axis="x", reset=True, labelsize=8))
fits("fits, major then minor", tp(axis="x", labelsize=8), tp(axis="x", which="minor", labelsize=20)); fits("fits, y size", tp(axis="y", labelsize=8))
BLUE = dict(grid_visible=True, grid_color="blue", grid_linewidth=3)
do("minor beside plain", g(True), tp(axis="x", which="minor", **BLUE), get=lambda f: [pixel(f, 230, 100), pixel(f, 100, 230)], minor=True)
do("both beside plain", g(True), tp(which="both", **BLUE), get=lambda f: [pixel(f, 230, 100), pixel(f, 230, 150), pixel(f, 100, 230)], minor=True)
do("minor beside, hidden", g(True), tp(axis="x", which="minor", **BLUE), tp(which="minor", grid_visible=False), get=lambda f: [pixel(f, 230, 100)], minor=True)
do("minor beside, rc", tp(axis="x", which="minor", **BLUE), get=lambda f: [pixel(f, 230, 100)], minor=True, rc={"axes.grid": True})
kinds = lambda major, minor: (lambda a: a.grid(True, which="major", axis="x", color="blue", lw=3), lambda a: a.grid(True, which="minor", axis="x", color="red", lw=3))[slice(0 if major else 1, 2 if minor else 1)]
for name, lim in (("no decade", (1.1, 1.9)), ("no decade, wide", (2, 9)), ("one decade", (.5, 3)), ("decades", (1, 100)), ("no decade, turned", (1.9, 1.1))):
    both("major and minor, " + name, lim, lambda a: a.grid(False, which="both"), *kinds(True, True), linewidth=3)
    both("major, " + name, lim, lambda a: a.grid(False, which="both"), *kinds(True, False), linewidth=3)
both("plain, no decade", (1.1, 1.9), lambda a: a.cla(), lambda a: (a.set_xscale("log"), a.set_xlim(1.1, 1.9), a.set_yticks([])), lambda a: a.grid(True, lw=3, color="red"))
both("set ticks, no decade", (1.1, 1.9), lambda a: a.set_xticks([1.3, 1.6]), lambda a: a.grid(False, which="both"), *kinds(True, True))
f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_xscale("log"); a.set_xlim(1.1, 1.9); a.set_yticks([]); a.grid(True); print("plain", bool((draw(f)[230, 62:338] < .95).any()))
for alpha in (.5, None): do("rc none, alpha %s" % alpha, g(alpha=alpha, lw=3), rc={"grid.color": "none"})
f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_xscale("log"); a.set_xlim(.5, 3); a.set_yticks([]); a.grid(True); print("plain, one decade", cuts(f, x=230))
f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_yscale("log"); a.set_ylim(1, 1000); a.set_xticks([]); a.grid(True); print("plain, y", cuts(f, y=150))
f = plt.figure(figsize=(4, 4)); a = f.add_axes([.125, .125, .75, .75]); a.set_xscale("log"); a.set_xlim(3, 70); a.set_yticks([]); a.grid(True, axis="x", color="red", lw=3); print("one decade in view", cuts(f, x=230), pixel(f, 230, 159))
do("reset, the other kind's lines", g(True, which="both", lw=3), tp(which="major", reset=True), get=lambda f: [pixel(f, 230, 100) == "#00ff00", pixel(f, 230, 150) == "#ffffff"], minor=True, rc={"grid.color": "lime"})
do("reset, the other kind's color", g(True, which="both", lw=3, color="red"), tp(which="major", reset=True), get=lambda f: [pixel(f, 230, 100), pixel(f, 230, 150)], minor=True, rc={"grid.color": "lime"})
# (many decades, a label on each here: a line on each label)
f = plt.figure(figsize=(4, 4)); a = f.add_axes([.2, .2, .6, .6]); a.semilogy(range(63), 10. ** np.linspace(0, -10.4, 63)); a.grid(True); print("many decades", cuts(f, y=300) >= 5)
# (minor ticks set by hand on a log axis: only a decade takes one's place)
def fixed(lim, ticks, which, a="x", major=None):
    f = plt.figure(figsize=(4, 4)); ax = f.add_axes([.125, .125, .75, .75]); getattr(ax, "set_%sscale" % a)("log"); getattr(ax, "set_%slim" % a)(*lim)
    getattr(ax, "set_%sticks" % ("y" if a == "x" else "x"))([])
    getattr(ax, "set_%sticks" % a)(ticks, minor=True)
    if major: getattr(ax, "set_%sticks" % a)(major)
    ax.grid(True, which=which, axis=a, color="red", lw=3)
    im = np.round(draw(f) * 255).astype(int); cut = im[230, 53:347] if a == "x" else im[53:347, 230]; on = (cut < 250).any(axis=1)
    print("minor set", lim, ticks, which, a, major, int(on[0]) + int((on[1:] & ~on[:-1]).sum())); plt.close("all")
for lim, ticks in (((2, 8), [3, 4, 5, 6, 7]), ((1.1, 1.9), [1.5]), ((1.01, 4), [2, 3]), ((1.01, 1.7), [1.2, 1.5]), ((.05, .45), [.1, .15]), ((8, 2), [3, 4, 5]), ((3, 70), [10, 20, 100])):
    for which in ("both", "minor"): fixed(lim, ticks, which)
    fixed(lim, ticks, "both", "y")
fixed((2, 8), [3, 4, 5], "both", major=[4]); fixed((2, 8), [3, 4, 5], "minor", major=[4])
fixed((1, 4), [2, 3], "minor"); fixed((1, 1.7), [1.2, 1.5], "minor")
