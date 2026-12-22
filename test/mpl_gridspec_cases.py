"""Figures by number, add_subplot, subplots and GridSpec: which Axes are made,
where they are (get_position, rounded to six decimal places), the properties
given with them, and what is refused.  Run with CPython and matplotlib
(test/mpl_oracle_gen.py records the output in test/mpl-oracle.json) and with
Sagebrush (test/mpl-gridspec.test.ts compares, and checks where they are
drawn)."""
import warnings

import matplotlib.pyplot as plt
from matplotlib.gridspec import GridSpec, GridSpecFromSubplotSpec


def pos(ax, **kw):
    return tuple(round(float(v), 6) for v in ax.get_position(**kw).bounds)


def show(name, fig):
    print(name)
    for i, ax in enumerate(fig.axes):
        print("  %d %s" % (i, pos(ax)))
    plt.close("all")


def said(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(name, r, [str(x.message) for x in w])


# figures by number and label
a = plt.figure(1)
b = plt.figure(2)
print(plt.figure(1) is a, plt.gcf() is a, plt.get_fignums(), a.number, b.number, plt.fignum_exists(2), plt.fignum_exists(3))
c = plt.figure("data")
print(plt.figure("data") is c, c.number, c.get_label(), plt.get_figlabels(), plt.fignum_exists("data"))
d = plt.figure(7)
print(plt.figure().number, plt.get_fignums())
plt.close(7)
plt.close("data")
plt.close("no such")
print(plt.get_fignums(), plt.gcf().number)
plt.figure(1)
plt.close()
print(plt.get_fignums(), plt.gcf().number)
plt.figure(b)
print(plt.gcf() is b)
said("an existing figure's size", lambda: plt.figure(2, figsize=(1, 1)) is b)
b.add_subplot()
print(len(plt.figure(2, clear=True).axes))
said("subplots(num=2)", lambda: plt.subplots(num=2))
fig, ax = plt.subplots(num=2, clear=True)
print(fig is b, len(b.axes))
said("close(1.5)", lambda: plt.close(1.5))
plt.close("all")
print(plt.get_fignums())

# ratios and a grid's own parameters
for kw in (dict(width_ratios=[3, 1]), dict(height_ratios=[1, 2.5]), dict(gridspec_kw={"width_ratios": [1, 4], "wspace": 0}),
           dict(gridspec_kw=dict(left=0.3, right=0.8, top=0.7, bottom=0.2, hspace=0.6)), dict(sharex=True, width_ratios=(1, 2))):
    fig, axs = plt.subplots(2, 2, **kw)
    show("subplots(2, 2, %r)" % kw, fig)
fig, axs = plt.subplots(1, 2, width_ratios=[3, 1])
fig.subplots_adjust(left=0.3, wspace=0.5)
print(pos(plt.subplot(1, 2, 2)), len(fig.axes))
show("ratios, then subplots_adjust", fig)
fig = plt.figure()
gs = fig.add_gridspec(2, 3, wspace=0.1)
for key in ((0, slice(None)), (1, 0), (1, slice(1, 3)), -1, slice(1, 3), (slice(None), -1)):
    fig.add_subplot(gs[key])
show("a GridSpec's cells and spans", fig)
fig = plt.figure()
fig.add_subplot(GridSpec(2, 1)[0])
fig.add_subplot(GridSpec(2, 1, right=0.5)[1])
fig.subplots_adjust(left=0.4, top=0.7, right=0.95)
show("subplots_adjust on GridSpec Axes", fig)
gs = GridSpec(1, 2)
fig = plt.figure()
fig.add_subplot(gs[0]), fig.add_subplot(gs[1]), fig.add_subplot(2, 2, 1)
gs.update(left=0.55, wspace=0.05)
show("GridSpec.update moves its Axes", fig)
fig = plt.figure()
top = fig.add_gridspec(1, 2, width_ratios=[2, 1])
for sub in (GridSpecFromSubplotSpec(2, 1, top[0], hspace=0), top[1].subgridspec(3, 1, height_ratios=[1, 1, 3])):
    for i in range(sub.nrows):
        fig.add_subplot(sub[i])
fig.subplots_adjust(left=0.2)
show("nested grids", fig)
fig, ax = plt.subplots(width_ratios=[1])
ax.set_position([0.1, 0.2, 0.3, 0.4])
print(pos(ax))
fig.subplots_adjust()
show("a position set, then subplots_adjust", fig)
plt.rcParams["figure.subplot.left"] = 0.3
fig = plt.figure()
fig.add_subplot(GridSpec(1, 2)[1])
plt.rcdefaults()
print(tuple(round(float(v), 6) for v in GridSpec(1, 2)[0].get_position(None).bounds))
show("a GridSpec in a figure made with other rcParams", fig)

# add_subplot
fig = plt.figure()
a = fig.add_subplot(1, 2, 1)
print(fig.add_subplot(1, 2, 1) is a, len(fig.axes), plt.subplot(1, 2, 1) is a, len(fig.axes), plt.subplot(122) is a, len(fig.axes))
print(plt.subplot(121, title="t") is a, plt.subplot(121, title="t") is a, len(fig.axes))
plt.close("all")
fig = plt.figure()
fig.add_subplot(2, 2, (1, 2)), fig.add_subplot(2, 2, 3), fig.add_subplot(2, 2, (2, 4))
show("a pair of indices", fig)
ax = plt.figure().add_subplot(xlim=(2, 3), title="T", xlabel="x", yscale="log", facecolor="red")
print(tuple(map(float, ax.get_xlim())), ax.get_title(), ax.get_xlabel(), ax.get_yscale(), ax.get_facecolor())
fig, axs = plt.subplots(1, 2, subplot_kw=dict(ylim=(0, 5), aspect="equal"))
print([(tuple(map(float, x.get_ylim())), x.get_aspect()) for x in axs])
ax = plt.figure().add_axes([0.1, 0.1, 0.5, 0.5], ylim=(1, 4), ylabel="y")
print(tuple(map(float, ax.get_ylim())), ax.get_ylabel())
fig = plt.figure()
print(type(fig.subplots()).__name__, fig.subplots(2, 3).shape, fig.subplots(1, 3).shape, fig.subplots(1, 1, squeeze=False).shape, len(fig.axes))
fig.clear()
print([bool(row[0].get_position().y1 > 0.5) for row in fig.add_gridspec(3, 2).subplots(sharex=True)])
plt.close("all")

# refused
fig = plt.figure()
for name, f in (("rows", lambda: plt.subplots(0, 1)), ("columns", lambda: GridSpec(1, 1.5)), ("num", lambda: fig.add_subplot(2, 2, 5)),
                ("num 0", lambda: fig.add_subplot(2, 2, 0)), ("four digits", lambda: fig.add_subplot(1234)), ("one", lambda: fig.add_subplot(1.5)),
                ("ratios", lambda: GridSpec(1, 2, width_ratios=[1])), ("ratios", lambda: plt.subplots(3, 1, height_ratios=[1, 2])),
                ("twice", lambda: plt.subplots(1, 2, width_ratios=[1, 2], gridspec_kw={"width_ratios": [1, 2]})),
                ("empty", lambda: GridSpec(2, 2)[1:1]), ("out", lambda: GridSpec(2, 2)[4]), ("out", lambda: GridSpec(2, 2)[0, 2]),
                ("left", lambda: fig.add_subplot(GridSpec(1, 1, left=0.95)[0]))):
    said(name, f)
plt.close("all")

# tight_layout on them: near matplotlib's (its text sizes are measured, not the same ones here)
fig, axs = plt.subplots(2, 2, width_ratios=[3, 1])
fig.tight_layout()
print([round(float(v), 2) for ax in fig.axes for v in ax.get_position().bounds])
fig = plt.figure()
gs = GridSpec(2, 2, figure=fig)
fig.add_subplot(gs[0, :]).set_title("title"), fig.add_subplot(gs[1, 0]).set_xlabel("x"), fig.add_subplot(gs[1, 1])
fig.tight_layout()
print([round(float(v), 2) for ax in fig.axes for v in ax.get_position().bounds])
fig = plt.figure()
fig.add_subplot(GridSpec(1, 1, left=0.3)[0])
said("a grid's own left", fig.tight_layout)
print(pos(fig.axes[0]))
