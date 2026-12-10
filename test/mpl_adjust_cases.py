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


# a refused call keeps the parameters, as matplotlib's: the subplots before the one that raised are moved, it and
# those after it stay where they were, until a call that leaves room moves them all
def refused(name, fig, **kw):
    try:
        fig.subplots_adjust(**kw)
        print(name, "no error")
    except Exception as e:
        print(name, type(e).__name__)
    for i, ax in enumerate(fig.axes):
        print("  %d %s" % (i, tuple(round(float(v), 6) for v in ax.get_position().bounds)))


fig = plt.figure()
fig.add_subplot(1, 1, 1).set_position([0.3, 0.3, 0.2, 0.2])
fig.add_subplot(1, 2, 1)
fig.add_subplot(1, 2, 2)
refused("1x1 moved, then 1x2: wspace=-2", fig, wspace=-2)
fig.subplots_adjust(wspace=0.5)
refused("  left=0.3, wspace=-2", fig, left=0.3, wspace=-2)
refused("  left=0.2 (wspace still -2)", fig, left=0.2)
try:
    fig.add_subplot(2, 2, 4)
    print("  add_subplot(2, 2, 4) no error")
except Exception as e:
    print("  add_subplot(2, 2, 4)", type(e).__name__)
refused("  wspace=0.1", fig, wspace=0.1)
plt.close(fig)
fig = plt.figure()
fig.add_subplot(2, 1, 1).set_position([0.3, 0.3, 0.2, 0.2])
fig.add_subplot(2, 1, 2)
fig.add_subplot(1, 1, 1).set_position([0.4, 0.4, 0.2, 0.2])
refused("2x1 first, then 1x1 moved: hspace=-2, bottom=0.3", fig, hspace=-2, bottom=0.3)
refused("  hspace=0.3", fig, hspace=0.3)
plt.close(fig)
for gs in (True, False):
    fig, axs = plt.subplots(1, 2)
    fig.colorbar(axs[0].imshow([[1, 2], [3, 4]]), ax=axs[0], use_gridspec=gs)
    refused("a colorbar, use_gridspec=%s: left=0.2, wspace=-2" % gs, fig, left=0.2, wspace=-2)
    refused("  wspace=0.3", fig, wspace=0.3)
    plt.close(fig)
fig = plt.figure()
ax = fig.add_subplot(1, 1, 1)
ax.set_xlim(0, 100)
fig.add_subplot(1, 2, 1).set_xlim(0, 100)
refused("ticks after a refused left=0.45, right=0.55, wspace=-2", fig, left=0.45, right=0.55, wspace=-2)
print("  x ticks", [[float(v) for v in a.get_xticks()] for a in fig.axes])
plt.close(fig)
# a colorbar after the subplot that raised stays where it was, its parent moved
fig = plt.figure()
ax = fig.add_subplot(111)
fig.add_subplot(121)
fig.colorbar(ax.imshow([[1, 2], [3, 4]]), ax=ax)
refused("111 with a colorbar, then 121: left=.3, bottom=.25, wspace=-2", fig, left=.3, bottom=.25, wspace=-2)
plt.close(fig)
# GridSpec subplots follow the figure's parameters (those their GridSpec doesn't set), refused ones included
fig = plt.figure()
gs = fig.add_gridspec(1, 2)
fig.add_subplot(gs[0])
fig.add_subplot(gs[1])
fig.subplots_adjust(left=.3, wspace=.5)
show("a GridSpec's subplots, then left=.3, wspace=.5", fig)
fig = plt.figure()
fig.subplots_adjust(left=.3)
fig.add_subplot(fig.add_gridspec(1, 2)[0])
fig.add_subplot(fig.add_gridspec(1, 2, left=.05)[1])
fig.subplots_adjust(right=.6)
show("a GridSpec made after left=.3, and one with left=.05; then right=.6", fig)
fig = plt.figure()
fig.add_subplot(fig.add_gridspec(1, 2)[0])
fig.add_subplot(111).set_position((.4, .4, .2, .2))
fig.add_subplot(221)
refused("a 1x2 GridSpec's subplot first, then a moved 111, 221: left=.3, wspace=-2", fig, left=.3, wspace=-2)
plt.close(fig)
fig = plt.figure()
fig.add_subplot(fig.add_gridspec(1, 1)[0]).set_position((.4, .4, .2, .2))
fig.add_subplot(121)
refused("a moved 1x1 GridSpec's subplot, then 121: left=.3, wspace=-2", fig, left=.3, wspace=-2)
plt.close(fig)
# after a refused call: add_subplot on the grid with no room raises, adding nothing; plt.subplot selects the one there
fig, axs = plt.subplots(1, 2)
refused("subplots(1, 2): wspace=-2", fig, wspace=-2)
for spec in ((1, 2, 1), (fig.add_gridspec(1, 2)[1],)):
    try:
        fig.add_subplot(*spec)
        print("  add_subplot no error")
    except Exception as e:
        print("  add_subplot", type(e).__name__)
    print("  axes", len(fig.axes))
plt.close(fig)
fig = plt.figure()
ax = fig.add_subplot(121)
ax.set_position((.4, .4, .2, .2))
refused("a moved 121: left=.3, wspace=-2", fig, left=.3, wspace=-2)
print("  plt.subplot(121) is it", plt.subplot(121) is ax, len(fig.axes))
plt.close(fig)
# a drawn 3-D subplot moved: its square box in the new place at once
fig = plt.figure()
ax = fig.add_subplot(111, projection="3d")
fig.add_subplot(121)
fig.canvas.draw()
refused("a drawn 3-D 111, then 121: left=.3, wspace=-2", fig, left=.3, wspace=-2)
plt.close(fig)
fig = plt.figure()
ax = fig.add_subplot(111, projection="3d")
fig.canvas.draw()
fig.subplots_adjust(left=.3)
show("a drawn 3-D 111: left=.3", fig)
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
