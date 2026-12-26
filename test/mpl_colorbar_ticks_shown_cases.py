# Whether a vertical colorbar's tick labels and marks are drawn: ink beside its bar.
import io, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np
def show(name, change=None, before=None, own=False, **kw):
    f = plt.figure(); a = f.add_axes([.1, .3, .5, .4]) if own else f.add_subplot(); im = a.imshow(np.arange(12.).reshape(3, 4), cmap="gray")
    if own:
        kw["cax"] = c = f.add_axes([.92, .2, .03, .6])
        if before: before(c)
    cb = f.colorbar(im, **kw)
    if change: change(cb)
    b = io.BytesIO(); f.savefig(b, format="png", dpi=100); b.seek(0); p = np.asarray(plt.imread(b))[:, :, :3].sum(axis=2)
    box = cb.ax.get_position()
    ink = lambda m, n: bool((p[:, slice(int(box.x1 * 640) + m, int(box.x1 * 640) + n) if kw.get("location") != "left"
                                else slice(int(box.x0 * 640) - n, int(box.x0 * 640) - m)] < 2).any())
    print(name, "| labels", ink(10, 20), "marks", ink(2, 4)); plt.close(f)
T = lambda **k: lambda cb: (cb.ax if hasattr(cb, "ax") else cb).tick_params(**k)
show("plain")
for k in (dict(labelright=False), dict(labelleft=False), dict(right=False), dict(left=False), dict(labelright=False, right=False), dict(axis="y", labelright=False), dict(axis="x", labelright=False), dict(which="minor", labelright=False), dict(axis="both", which="both", labelright=False)):
    show(" ".join("%s=%s" % i for i in k.items()), T(**k))
show("off, on", lambda cb: (T(labelright=False)(cb), T(labelright=True)(cb)))
show("off, reset", lambda cb: (T(labelright=False, right=False)(cb), T(reset=True)(cb)))
show("off, set_ticks", lambda cb: (T(labelright=False)(cb), cb.set_ticks([2, 5])))
show("own", own=True)
for k in (dict(labelleft=False), dict(left=False), dict(labelleft=False, left=False), dict(labelright=False)):
    show("own, before " + " ".join(k), before=T(**k), own=True)
show("own, off after", T(labelright=False), own=True)
show("own, before right", before=T(right=False), own=True)
show("left, off", T(labelleft=False), location="left")
show("left, labelright", T(labelright=False), location="left")
show("read back off", lambda cb: (T(labelright=False)(cb), print(len(cb.ax.get_yticklabels()))))
