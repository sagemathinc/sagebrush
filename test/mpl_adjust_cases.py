"""Figure.subplots_adjust and pyplot.subplots_adjust: where the grid's Axes are
(get_position, rounded to six decimal places) after the subplot parameters
change, before or after the Axes are made, one at a time or together; and
the parameters refused.  Run with CPython and matplotlib
(test/mpl_oracle_gen.py records the output in test/mpl-oracle.json) and with
Sagebrush (test/mpl-adjust.test.ts compares, and checks that each Axes is
drawn there)."""
import matplotlib.pyplot as plt


def show(name, fig):
    print(name)
    for i, ax in enumerate(fig.axes):
        print("  %d %s" % (i, tuple(round(float(v), 6) for v in ax.get_position().bounds)))
    plt.close(fig)


fig, axs = plt.subplots(2, 2)
fig.subplots_adjust(left=0.2, right=0.95, bottom=0.1, top=0.9, wspace=0.4, hspace=0.5)
show("subplots(2, 2), then all six", fig)

fig, axs = plt.subplots(3, 1)
fig.subplots_adjust(hspace=0)
show("subplots(3, 1), hspace=0", fig)

fig, axs = plt.subplots(1, 3)
plt.subplots_adjust(wspace=0.05, left=0.05, right=0.98)
show("plt.subplots_adjust on subplots(1, 3)", fig)

fig = plt.figure()
fig.subplots_adjust(left=0.3, top=0.7)
fig.add_subplot(2, 1, 1)
fig.add_subplot(2, 1, 2)
show("subplots_adjust before add_subplot", fig)

fig, axs = plt.subplots(2, 1)
fig.subplots_adjust(left=0.3)
fig.subplots_adjust(right=0.6)
show("two calls: the first's left stays", fig)

fig, ax = plt.subplots()
fig.subplots_adjust(bottom=0.25)
show("one Axes, bottom=0.25", fig)

# the parameters are the figure's own, from rcParams when it was made, as
# matplotlib's SubplotParams: rcParams changed later move neither its Axes
# nor what subplots_adjust starts from; and one figure's adjust is its own
fig, ax = plt.subplots()
plt.rcParams["figure.subplot.right"] = 0.6
show("rcParams changed after the figure was made", fig)
plt.rcdefaults()
fig, ax = plt.subplots()
plt.rcParams["figure.subplot.right"] = 0.6
fig.subplots_adjust(left=0.2)
show("rcParams changed, then subplots_adjust(left=0.2)", fig)
plt.rcdefaults()
fig2, ax2 = plt.subplots()
fig2.subplots_adjust(left=0.4)
fig3, ax3 = plt.subplots()
show("a second figure's adjust", fig2)
show("a third figure, made after it", fig3)

# the tick locator follows the adjusted size: a narrowed axis gets fewer ticks, a widened one more (matplotlib's
# get_tick_space), a multi-column grid's wspace included
def ticks(name, fig):
    print(name)
    for i, ax in enumerate(fig.axes):
        print("  %d x %s y %s" % (i, [float(v) for v in ax.get_xticks()], [float(v) for v in ax.get_yticks()]))


fig, axs = plt.subplots(1, 3)
for ax in axs:
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 100)
ticks("subplots(1, 3) ticks, the default parameters", fig)
fig.subplots_adjust(wspace=1.5)
ticks("narrowed by wspace=1.5", fig)
fig.subplots_adjust(left=0.02, right=0.98, wspace=0.02)
ticks("widened by left, right and wspace", fig)
plt.close(fig)
fig, ax = plt.subplots()
ax.set_xlim(0, 100)
ax.set_ylim(0, 100)
fig.subplots_adjust(left=0.45, right=0.55, bottom=0.45, top=0.55)
ticks("one Axes squeezed to a tenth each way", fig)
plt.close(fig)

for bad in ({"left": 0.6, "right": 0.5}, {"bottom": 0.9, "top": 0.2}, {"left": 0.5, "right": 0.5}):
    fig, ax = plt.subplots()
    try:
        fig.subplots_adjust(**bad)
        print(bad, "no error")
    except Exception as e:
        print(bad, "%s: %s" % (type(e).__name__, e))
    plt.close(fig)

# a subplot placed with set_position goes back to its grid cell at the next subplots_adjust, as matplotlib's
fig, ax = plt.subplots()
ax.set_position((0.3, 0.3, 0.3, 0.3))
show("set_position, then subplots_adjust(left=0.2)", fig)
fig.subplots_adjust(left=0.2)
show("  after", fig)
plt.close(fig)
# spacing that leaves no room raises in subplots_adjust; the positions stay readable, as they were
fig, axs = plt.subplots(1, 2)
fig.subplots_adjust(wspace=-0.5)
try:
    fig.subplots_adjust(wspace=-2)
    print("wspace=-2 no error")
except Exception as e:
    print("wspace=-2 %s" % type(e).__name__)
show("  after the refused call", fig)
plt.close(fig)
# a fixed aspect shrinks the box the ticks are counted in, after subplots_adjust too, once the figure is drawn
# (Sagebrush's figure is always as drawn)
fig, axs = plt.subplots(1, 6, figsize=(6.4, 4.8))
axs[0].set_xlim(0, 1)
axs[0].set_ylim(0, 100)
axs[0].set_aspect(0.1)
fig.subplots_adjust(left=0.01, right=0.99, bottom=0.15, top=0.85, wspace=0.02)
fig.canvas.draw()  # (drawn, as shown: the aspect applied)
print("aspect 0.1 in a 1x6 grid, drawn: x ticks", [float(v) for v in axs[0].get_xticks()])
plt.close(fig)
# negative spacing: boxes of negative width, as matplotlib computes them
fig, axs = plt.subplots(1, 2)
fig.subplots_adjust(wspace=-3)
show("wspace=-3 on 1x2", fig)
# negative spacing: a box of negative width or height leaves one tick interval, once drawn
for spec, shape, a in (({"wspace": -3}, (1, 2), "x"), ({"hspace": -3}, (2, 1), "y")):
    fig, axs = plt.subplots(*shape, figsize=(6.4, 4.8))
    for ax in axs:
        ax.plot([0, 100], [0, 100])
        ax.set_xlim(0, 100)
        ax.set_ylim(0, 100)
    fig.subplots_adjust(**spec)
    fig.canvas.draw()
    print(spec, a, "ticks", [float(v) for v in getattr(axs[0], "get_%sticks" % a)()])
    plt.close(fig)

# Axes made from a GridSpec cell (add_subplot(gs[i, j])) move with subplots_adjust as matplotlib's: the grid's
# parameters not given are the figure's, a set_position undone; its own stay; GridSpec.update moves them too (#3695)
from matplotlib.gridspec import GridSpecFromSubplotSpec
fig = plt.figure()
gs = fig.add_gridspec(1, 1)
fig.add_subplot(gs[0, 0])
print("add_gridspec(1, 1) parameters", (gs.left, gs.bottom, gs.right, gs.top, gs.wspace, gs.hspace))
fig.subplots_adjust(left=0.2)
show("add_gridspec(1, 1), subplots_adjust(left=0.2)", fig)
fig = plt.figure()
gs = fig.add_gridspec(2, 2, left=0.05, hspace=0.5)
for i in range(4):
    fig.add_subplot(gs[i // 2, i % 2])
fig.subplots_adjust(left=0.3, right=0.8, wspace=0.1, hspace=0.0, top=0.7)
show("add_gridspec(2, 2, left=0.05, hspace=0.5): its own two kept", fig)
fig = plt.figure()
fig.subplots_adjust(left=0.3, wspace=0.5)
gs = fig.add_gridspec(1, 2, width_ratios=[1, 3])
fig.add_subplot(gs[0, 0])
fig.add_subplot(gs[0, 1])
show("subplots_adjust before add_gridspec(1, 2, width_ratios=[1, 3])", fig)
fig = plt.figure()
gs = plt.GridSpec(2, 2)
fig.add_subplot(gs[:, 1])
fig.add_subplot(gs[2])
fig.subplots_adjust(right=0.6, top=0.7, hspace=0.3)
show("plt.GridSpec(2, 2) (no figure), gs[:, 1] and gs[2]", fig)
fig = plt.figure()
gs = fig.add_gridspec(2, 1)
ax = fig.add_subplot(gs[0, 0])
ax.set_position([0.1, 0.1, 0.2, 0.2])
fig.subplots_adjust(bottom=0.3)
show("GridSpec Axes, set_position, then subplots_adjust(bottom=0.3)", fig)
fig, axs = plt.subplots(1, 2)
fig.add_subplot(fig.add_gridspec(1, 1, left=0.5)[0])
fig.subplots_adjust(bottom=0.4)
show("subplots(1, 2) and add_gridspec(1, 1, left=0.5)", fig)
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
sub = GridSpecFromSubplotSpec(2, 1, subplot_spec=gs[0, 1])
fig.add_subplot(gs[0, 0])
fig.add_subplot(sub[0, 0])
fig.add_subplot(sub[1, 0])
fig.subplots_adjust(left=0.2, right=0.7, hspace=0.6, wspace=0.3)
show("GridSpecFromSubplotSpec(2, 1) in gs[0, 1], subplots_adjust", fig)
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
sub = GridSpecFromSubplotSpec(1, 2, subplot_spec=gs[0, 1])
fig.add_subplot(gs[0, 0])
fig.add_subplot(sub[0, 0])
fig.add_subplot(sub[0, 1])
gs.update(right=0.7, wspace=0.6)
print("update(right=0.7, wspace=0.6) parameters", (gs.left, gs.right, gs.wspace))
show("GridSpec.update(right=0.7, wspace=0.6), a nested grid in it", fig)
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
fig.add_subplot(gs[0, 0])
fig.add_subplot(gs[0, 1])
gs.update(left=0.3, wspace=0.0)
gs.update(left=None)
print("update(left=None) parameters", (gs.left, gs.wspace))
show("GridSpec.update(left=0.3, wspace=0.0), then update(left=None)", fig)
try:
    gs.update(foo=1)
except Exception as e:
    print("update(foo=1) %s: %s" % (type(e).__name__, e))
fig = plt.figure()
gs = fig.add_gridspec(1, 1, left=0.5)
fig.add_subplot(gs[0])
try:
    fig.subplots_adjust(right=0.4)
    print("add_gridspec(left=0.5), subplots_adjust(right=0.4) no error")
except Exception as e:
    print("add_gridspec(left=0.5), subplots_adjust(right=0.4) %s: %s" % (type(e).__name__, e))
fig = plt.figure()
gs = fig.add_gridspec(2, 1)
fig.add_subplot(gs[1, 0])
try:
    fig.subplots_adjust(hspace=-2)
    print("GridSpec Axes, hspace=-2 no error")
except Exception as e:
    print("GridSpec Axes, hspace=-2 %s" % type(e).__name__)
plt.close("all")

# (review of #8410) a GridSpec Axes spanning the whole figure is not the add_subplot(111) of the figure's grid
for how in ("subplots_adjust", "update"):
    fig = plt.figure()
    gs = fig.add_gridspec(1, 1)
    ax = fig.add_subplot(gs[0])
    full = dict(left=0, bottom=0, right=1, top=1)
    fig.subplots_adjust(**full) if how == "subplots_adjust" else gs.update(**full)
    print("full-figure GridSpec Axes after %s, then add_subplot(111): same Axes %s, %d Axes"
          % (how, fig.add_subplot(111) is ax, len(fig.axes)))
    plt.close(fig)
# a span's outer edges, where negative spacing makes its cells overlap
fig = plt.figure()
gs = fig.add_gridspec(1, 2, width_ratios=[1, 3])
fig.add_subplot(gs[0, :])
gs.update(wspace=-1)
show("gs[0, :] of 1x2 width_ratios=[1, 3], update(wspace=-1)", fig)
fig = plt.figure()
gs = fig.add_gridspec(2, 2, width_ratios=[1, 3], height_ratios=[3, 1])
fig.add_subplot(gs[:, :])
fig.subplots_adjust(wspace=-1, hspace=-1)
show("gs[:, :] of 2x2 with ratios, subplots_adjust(wspace=-1, hspace=-1)", fig)
# a nested grid in a parent cell turned inside out is refused, its Axes left where it was
for shape, kw in (((1, 2), {"wspace": -3}), ((2, 1), {"hspace": -3})):
    fig = plt.figure()
    gs = fig.add_gridspec(*shape)
    fig.add_subplot(GridSpecFromSubplotSpec(1, 1, subplot_spec=gs[0])[0])
    try:
        gs.update(**kw) if shape == (1, 2) else fig.subplots_adjust(**kw)
        print("nested grid, parent %s %s no error" % (shape, kw))
    except Exception as e:
        print("nested grid, parent %s %s %s: %s" % (shape, kw, type(e).__name__, e))
    show("  after", fig)
# a drawn 3-D Axes' position follows at once (its square box made again), on a GridSpec cell and on the grid
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
fig.add_subplot(gs[0], projection="3d")
fig.add_subplot(1, 2, 2, projection="3d")
fig.canvas.draw()
fig.subplots_adjust(left=0.3)
show("drawn 3-D Axes (GridSpec cell, grid), subplots_adjust(left=0.3)", fig)
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
fig.add_subplot(gs[0], projection="3d")
fig.canvas.draw()
gs.update(top=0.65)
show("drawn 3-D Axes on a GridSpec cell, update(top=0.65)", fig)
