# imshow review cases: log extents as set_xlim sets them, round_numbers (linear, log, tight), first-reader shared views and what refreshes them, both-shared datalim, as Matplotlib 3.11.1 (expected output: test/mpl-imshow-geometry.test.ts).
import matplotlib, warnings, io
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
import numpy as np
def r(v):
    return tuple(round(float(x), 6) for x in v)
def case(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f()
        except Exception as e:
            out = "!! %s %s" % (type(e).__name__, str(e)[:50])
    print(name, out, sorted(set(str(x.message)[:40] for x in w)))
    plt.close("all"); matplotlib.rcdefaults()
A = [[1]]
def logx(ext, pre=None):
    fig, ax = plt.subplots(); ax.set_xscale("log")
    if pre: ax.plot(*pre)
    ax.imshow(A, extent=ext); return r(ax.get_xlim())
case("1a", lambda: logx((100, 1, 0, 1)))
case("1b", lambda: logx((1, 100, 0, 1), pre=([.01, 1000], [0, 1])))
case("1c", lambda: logx((2, 2, 0, 1)))
def c2():
    fig, ax = plt.subplots(); ax.imshow(A, extent=(-1, 2, 0, 1)); ax.set_xscale("log"); return r(ax.get_xlim())
case("2", c2)
case("3a", lambda: logx((-1, 2, 0, 1)))
case("3b", lambda: logx((0, 2, 0, 1)))
case("3c", lambda: logx((2, -1, 0, 1)))
def logy():
    fig, ax = plt.subplots(); ax.set_yscale("log"); ax.imshow(A, extent=(0, 1, 0, 10)); return r(ax.get_ylim())
case("t6", logy)
def c6():
    fig, ax = plt.subplots(); e = [0, 2, 0, 1]; im = ax.imshow(A, extent=e); e[1] = 10; return [float(v) for v in im.get_extent()], r(ax.get_xlim())
case("6", c6)
def c8():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    fig, ax = plt.subplots(); ax.imshow(A, extent=(0, 2, 0, 1)); ax.plot([.13, 2.07], [.12, 1.07]); ax.autoscale(tight=True); return r(ax.get_xlim()), r(ax.get_ylim())
case("8", c8)
def c9():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    fig, ax = plt.subplots(); ax.set_xscale("log"); ax.imshow(A, extent=(2, 8, 0, 1)); ax.plot([3, 12], [0, 1]); return r(ax.get_xlim())
case("9", c9)
def c10(op):
    def f():
        fig, (a, b) = plt.subplots(1, 2, sharex=True); a.imshow(A, extent=(1, 4, 0, 1)); a.set_xlim(10, 20); b.autoscale(axis="x")
        if op == "ylim": a.get_ylim()
        if op == "draw": fig.canvas.draw() if hasattr(fig, "canvas") and hasattr(fig.canvas, "draw") else fig._svg()
        if op == "invert": a.invert_xaxis()
        return r(b.get_xlim())
    return f
for op in ("ylim", "draw", "invert"):
    case("10 " + op, c10(op))
def c11(op):
    def f():
        matplotlib.rcParams["axes.xmargin"] = .05; fig = plt.figure(); a = fig.add_subplot(121)
        matplotlib.rcParams["axes.xmargin"] = .25; b = fig.add_subplot(122, sharex=a); matplotlib.rcParams["axes.xmargin"] = .05
        im = a.imshow(A, extent=(1, 4, 0, 1)); a.plot([0, 3], [0, 1]); a.get_xlim()
        if op == "autoscale": b.autoscale(axis="x")
        if op == "plot": b.plot([], [])
        if op == "hide": im.set_visible(False)
        if op == "ticks": b.set_xticks([1, 2])
        if op == "rc": matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        if op == "tighty": b.autoscale(axis="y", tight=True)
        return r(b.get_xlim())
    return f
for op in ("autoscale", "plot", "hide", "ticks", "rc", "tighty"):
    case("11 " + op, c11(op))
def c11join(how):
    def f():
        matplotlib.rcParams["axes.xmargin"] = .05; fig = plt.figure(); a = fig.add_subplot(131)
        matplotlib.rcParams["axes.xmargin"] = .25; b = fig.add_subplot(132, sharex=a); matplotlib.rcParams["axes.xmargin"] = .05
        a.imshow(A, extent=(1, 4, 0, 1)); a.plot([0, 3], [0, 1]); a.get_xlim()
        if how == "sharex":
            fig.add_subplot(133).sharex(a)
        else:
            fig.add_subplot(133, sharex=a)
        return r(b.get_xlim())
    return f
for how in ("sharex", "add_subplot"):
    case("11 join " + how, c11join(how))
def c12():
    fig = plt.figure(figsize=(4, 4)); a = fig.add_axes([.1, .1, .35, .35]); b = fig.add_axes([.55, .55, .35, .35], sharex=a, sharey=a)
    a.set_xlim(0, 2); a.set_ylim(0, 1); a.set_aspect("equal", adjustable="datalim"); a.get_position(); return r(a.get_xlim())
case("12", c12)
def rnd(xs, ys):
    def f():
        matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        fig, ax = plt.subplots(); ax.plot(xs, ys); return r(ax.get_xlim()), r(ax.get_ylim())
    return f
for xs, ys in (([0, 2.05], [0, 1.05]), ([0.13, 9.7], [-3.3, 41]), ([0, 7.7], [0, 0.73]), ([-0.4, 0.61], [100, 233])):
    case("round %s" % (xs,), rnd(xs, ys))
