# Edges of patches at several widths and linestyles: how much ink is drawn. test/mpl_patch_edges.out is Matplotlib 3.11.1's output.
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Circle, Wedge, Ellipse, Polygon, Patch
import io, sys
def show(name, f):
    f.subplots_adjust(left=0, right=1, bottom=0, top=1); b = io.BytesIO(); f.savefig(b, format="png")
    im = 1 - plt.imread(io.BytesIO(b.getvalue()))[:, :, 0]
    # the ink on rows and columns through the shape, and all of it
    r, c, tot = [im[y].sum() for y in (100, 150)], [im[:, x].sum() for x in (100, 200)], im.sum()
    r, c, tot = [round(float(v), 1) for v in r], [round(float(v), 1) for v in c], round(float(tot))
    print(name, r, c, tot); plt.close(f)
def ax():
    f, a = plt.subplots(figsize=(4, 3)); a.axis("off"); a.set_xlim(0, 4); a.set_ylim(0, 3); return f, a
for ls in ("-", "--", ":", "-.", (0, (3, 1)), (2, (4, 2)), "none"):
    for lw in (1, 2.5, 6):
        f, a = ax(); p = a.add_patch(Rectangle((1, .5), 2, 2, fc="w", ec="k", lw=lw, ls=ls)); show("rect %s %s" % (ls, lw), f)
        assert p.get_linewidth() == lw and a.patches[0].get_linewidth() == lw
for n, p in (("circle", Circle((2, 1.5), 1, fc="w", ec="k", lw=4)), ("wedge", Wedge((2, 1.5), 1, 0, 270, width=.4, fc="w", ec="k", lw=4)),
             ("ellipse", Ellipse((2, 1.5), 2, 1, fc="w", ec="k", lw=4)), ("polygon", Polygon([(1, 1), (3, 1), (2, 2)], fc="w", ec="k", lw=4)),
             ("default", Rectangle((1, .5), 2, 2, fc="w", ec="k")), ("set", Rectangle((1, .5), 2, 2, fc="w", ec="k"))):
    f, a = ax(); a.add_patch(p)
    if n == "set": p.set_linewidth(5)
    show(n, f)
