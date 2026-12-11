# imshow extent, origin, aspect and their axes limits, shared and log axes, autoscale settings, as Matplotlib 3.11.1 (expected output: test/mpl-imshow-geometry.test.ts).
import matplotlib, warnings
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
import numpy as np
warnings.simplefilter("ignore")
A = [[1]]
def r(v):
    return tuple(round(float(x), 6) for x in v)
def case(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, "!!", type(e).__name__, str(e)[:60])
    plt.close("all")
def c4():
    fig, ax = plt.subplots(); ax.set_xscale("log"); ax.imshow(A, extent=(-1, 2, 0, 1)); return r(ax.get_xlim())
def c5():
    fig, ax = plt.subplots(); ax.set_aspect(2); ax.imshow(A, transform=ax.transAxes); return ax.get_aspect()
def c8():
    fig = plt.figure(figsize=(4, 4)); ax = fig.add_axes([.1, .1, .8, .8]); ax.set_adjustable("datalim"); ax.imshow(A, extent=(0, 2, 0, 1)); ax.get_position(); return r(ax.get_ylim())
def c9():
    fig = plt.figure(figsize=(4, 4)); ax = fig.add_axes([.1, .1, .8, .8]); ax.set_adjustable("datalim"); ax.imshow(np.zeros((0, 1)), extent=(0, 2, 0, 1)); fig.canvas.draw() if hasattr(fig, "canvas") else fig._svg(); return r(ax.get_ylim())
def c10():
    fig, (a, b) = plt.subplots(1, 2, sharey=True); a.set_adjustable("datalim"); a.imshow(A, extent=(1, 2, 3, 4)); fig.canvas.draw() if hasattr(fig, "canvas") else fig._svg(); return r(a.get_ylim())
def c10b():
    fig, (a, b) = plt.subplots(1, 2, sharex=True, sharey=True); a.set_adjustable("datalim"); a.imshow(A, extent=(1, 2, 3, 4)); fig.canvas.draw() if hasattr(fig, "canvas") else fig._svg(); return r(a.get_ylim())
def c11():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); b.set_xlim(1, -1); a.imshow(A); b.autoscale(); return r(a.get_xlim()), r(b.get_xlim())
def c12():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); b.plot([-1], [0]); a.imshow(A, extent=(1, 4, 0, 1)); b.autoscale(tight=True, axis="x"); return r(a.get_xlim())
def c13():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); b.use_sticky_edges = False; a.imshow(A); a.plot([0], [0]); return r(a.get_xlim())
def c14():
    matplotlib.rcParams["axes.xmargin"] = -0.25; fig, ax = plt.subplots(); ax.imshow(A, extent=(0, 2, 0, 1)); ax.autoscale(); out = r(ax.get_xlim()); matplotlib.rcdefaults(); return out
def c15():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"; fig, ax = plt.subplots(); ax.imshow(A, extent=(0, 2, 0, 1)); ax.plot([2.05], [1.05]); out = r(ax.get_xlim()), r(ax.get_ylim()); matplotlib.rcdefaults(); return out
for n, f in (("4", c4), ("5", c5), ("8", c8), ("9", c9), ("10", c10), ("10b", c10b), ("11", c11), ("12", c12), ("13", c13), ("14", c14), ("15", c15)):
    case(n, f)
def b1():
    out = []
    for kw in (dict(aspect=2), dict(), dict(aspect="auto")):
        fig, ax = plt.subplots(); ax.imshow(A, **kw); ax.cla(); out.append(ax.get_aspect())
    return out
def b2():
    out = []
    for asp in ("2", 0, -1, float("inf"), "x", "equal", 2):
        fig, ax = plt.subplots()
        try:
            ax.imshow(A, aspect=asp); out.append(ax.get_aspect())
        except ValueError as e:
            out.append("ValueError " + str(e).strip())
    return out
def b7():
    fig, ax = plt.subplots(); return [int(v) for v in ax.imshow(A, extent=(0, 2**54 + 1, 0, 1)).get_extent()]
def b16():
    out = []
    matplotlib.rcParams["image.origin"] = "lower"; fig, ax = plt.subplots(); ax.imshow(A); out.append(r(ax.get_ylim()))
    matplotlib.rcParams["image.aspect"] = "auto"; fig, ax = plt.subplots(); ax.imshow(A); out.append(ax.get_aspect())
    matplotlib.rcdefaults()
    return out
for n, f in (("aspect after cla", b1), ("aspect values", b2), ("extent kept", b7), ("rc defaults", b16)):
    case(n, f)
