"""Pixels: contourf's bands of a coarse grid (one digit for each 10 pixels, 0-7 for the colour), and where tick labels
are or put the axis label, rows of the picture: printed the same way by
Matplotlib 3.11.1 (python3 test/mpl_audit_1227_pixels.py > test/mpl_audit_1227_pixels.out) and by Sagebrush (test/mpl-audit-1227.test.ts).
"""
import io
import warnings
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import TwoSlopeNorm

warnings.simplefilter("ignore")


def noise(n, s):
    out = []
    for _ in range(n):
        s = (s * 1103515245 + 12345) % 2 ** 31
        out.append((s >> 8) % 13 - 6)
    return out


for k in (0, 1, 3, 5, 8, 10, 13):
    ny, nx = (2, 2) if k < 5 else (3, 4) if k < 11 else (6, 7)
    Z = np.array(noise(nx * ny, k * 7919 + 3), float).reshape(ny, nx)
    if k == 13:
        Z[2, 3] = np.nan
    f = plt.figure(figsize=(3, 3))
    a = f.add_axes([0, 0, 1, 1])
    a.axis("off")
    a.contourf(Z, levels=[-7, -3, 0, .5, 2, 4, 7], colors=["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff"])
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    d = np.asarray(plt.imread(b))[5:295:10, 5:295:10, :3]
    plt.close(f)
    print("contourf", k, "".join(str(int(v)) for v in ((d > .5) * np.array([1, 2, 4])).sum(axis=2).ravel()))


def rows(im, blue):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    y = np.where((((b > .6) & (g < .4) if blue else (g > .6) & (b < .4)) & (r < .4)).any(axis=1))[0]
    return "%d %d" % (y[0], y[-1]) if len(y) else "none"


def go(name, label="October", tight=False, params=(), blue=False, **kw):
    f = plt.figure()
    a = f.add_subplot() if tight else f.add_axes([.2, .5, .6, .4])
    try:
        a.set_xticks([.5], [label], **kw)
        a.set_xlabel("xx", color="lime")
        for p in params:
            a.tick_params(axis="x", **p)
        if tight:
            f.tight_layout()
        b = io.BytesIO()
        f.savefig(b, format="png", dpi=100)
        b.seek(0)
        im = np.asarray(plt.imread(b))
        print("rows", name, "|", rows(im, False), rows(im, True) if blue else "")
    except Exception as e:
        print("error", name, "|", type(e).__name__, str(e)[:60])
    plt.close("all")


go("plain", rotation=90)
go("size 40, tight", "July", True, [dict(labelsize=40)], rotation=90)
go("top, tight", tight=True, params=[dict(labeltop=True, labelbottom=False, labelcolor="blue")], blue=True, rotation=-45)
go("tick_params rotation", params=[dict(rotation=90)])
go("tick_params both", params=[dict(rotation=30, labelrotation=90)])
go("tick_params vertical", params=[dict(labelrotation=("default", "vertical"))])
go("tick_params '45'", params=[dict(labelrotation=("default", "45"))])
go("minor size", params=[dict(which="minor", labelsize=20)], rotation=90)
go("invisible", rotation=90, visible=False)
go("fontsize", rotation=90, fontsize=20, color="blue", blue=True)
go("fontdict", fontdict=dict(rotation=90, fontsize=20), color="blue", blue=True)
go("anchor", rotation=90, rotation_mode="anchor")
go("anchor right", rotation=45, rotation_mode="anchor", ha="right")
go("None", None, rotation=90)
go("size 0", rotation=90, params=[dict(labelsize=0)])
go("top, size", params=[dict(labeltop=True, labelbottom=False, labelcolor="blue")], blue=True, fontsize=25)
go("minor, size", minor=True, fontsize=20, color="blue", blue=True)
go("rotation bad", rotation="bad")
go("rotation_mode bad", rotation_mode="bad")
for t in (r"$\frac{1}{2}$", r"$\frac{10}{2}$", r"$\alpha$", r"$\sin x$"):
    f, a = plt.subplots()
    a.set_xticks([.5], [t], rotation=90)
    f.tight_layout()
    print("tight", t, "|", round(a.get_position().y0 * 480, 1))


# (the review of PR #25667: tick_params(reset=True) after set_xticks' own size and place, a two-slope colorbar whose limits
# change, a saddle in one wide cell of a fine grid)
def image(f):
    b = io.BytesIO()
    f.savefig(b, dpi=100, format="png")
    b.seek(0)
    im = (np.asarray(plt.imread(b))[:, :, :3] * 255).round().astype(int)
    plt.close("all")
    return im


for k in range(4):
    f, a = plt.subplots()
    a.set_xticks([.5], ["Word"], fontsize=30, ha="left", color="red")
    a.set_xticks([.25], ["Minor"], minor=True, fontsize=20, color="red")
    if k:
        a.tick_params(axis="x", which="both", labelsize=15)
    a.tick_params(axis="x", reset=True, labelcolor="red", which=["major", "minor", "both", "major"][k])
    im = image(f)
    y, x = np.where((im[:, :, 0] > 150) & (im[:, :, 1] < 100))
    print("reset", k, "|", np.ptp(x) if k < 2 else np.ptp(x[x > 260]), np.ptp(y) if k < 2 else np.ptp(y[x > 260]))  # (the size drawn)
f = plt.figure(figsize=(4, 4), dpi=100)
a, cax = f.add_axes([.1, .1, .5, .8]), f.add_axes([.7, .1, .05, .8])
im = a.imshow([[-1, 3]], norm=TwoSlopeNorm(0))
f.colorbar(im, cax=cax, ticks=[0])
im.set_clim(-9, 1)
r = np.where(image(f)[:, 307:].min(axis=(1, 2)) < 128)[0]
print("two slopes |", r.min(), r.max())
f = plt.figure(figsize=(3, 3), dpi=100)
f.add_axes([0, 0, 1, 1]).contourf([0] + list(range(120, 240)), [0, 1], [[1] + [0] * 120, [0] + [1] * 120], levels=[0, .5, 1],
                                  colors=["red", "blue"])
print("wide saddle |", round(100 * float((image(f)[:, :, 2] > 128).mean())))
