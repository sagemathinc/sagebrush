# Where a vertical colorbar's label is drawn: the columns of its ink, in pixels, for tick labels of several widths, minor, turned, math
import io, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np
def show(name, top=1, size=None, change=None, figsize=None, **kw):
    f, a = plt.subplots(figsize=figsize)
    cb = f.colorbar(a.imshow(np.linspace(0, top, 12).reshape(3, 4), cmap="gray"))
    if size: cb.ax.tick_params(labelsize=size)
    if change: change(cb)
    cb.set_label("w", color="red", **kw)
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); p = np.asarray(plt.imread(b))
    k = np.nonzero((np.abs(p[:, :, 0] - 1) + p[:, :, 1] + p[:, :, 2] < .25).any(axis=0))[0]
    print(name, "|", k[0], k[-1]) if len(k) else print(name, "| none")
    plt.close(f)
for top in (.1, 1, 10, 1000, 1e6):
    for size in (6, None, 16): show("top %g size %s" % (top, size), top, size)
for pad in (-5, 0, 15): show("labelpad %s" % pad, labelpad=pad)
for s in (8, 18): show("fontsize %s" % s, fontsize=s)
show("4x3 inches", figsize=(4, 3))
show("no ticks", change=lambda cb: cb.set_ticks([]))
show("tick labels given", 10, change=lambda cb: cb.set_ticks([2, 5], labels=["low", "in the middle"]))
show("two lines", 10, change=lambda cb: cb.set_ticks([2, 5], labels=["low", "in the\nmiddle"]))
show("turned 90", 1000, change=lambda cb: cb.ax.tick_params(labelrotation=90))
show("turned 45", 1000, change=lambda cb: cb.ax.tick_params(labelrotation=45))
show("minor", 10, change=lambda cb: (cb.set_ticks([2, 5]), cb.ax.set_yticks([3], ["minor one"], minor=True)))
show("math", 10, change=lambda cb: cb.set_ticks([2, 5], labels=["$10^{2}$", "$x_1$"]))
show("minor alone", 10, change=lambda cb: (cb.set_ticks([]), cb.ax.set_yticks([3], ["minor one"], minor=True)))
f, a = plt.subplots(); from matplotlib.colors import LogNorm
cb = f.colorbar(a.imshow(np.geomspace(1, 1e6, 12).reshape(3, 4), cmap="gray", norm=LogNorm())); cb.ax.set_ylabel("w", color="red")
b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); p = np.asarray(plt.imread(b))
k = np.nonzero((np.abs(p[:, :, 0] - 1) + p[:, :, 1] + p[:, :, 2] < .25).any(axis=0))[0]; print("log |", k[0], k[-1])
