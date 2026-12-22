# The colorbars of test/mpl_colorbar_geometry_cases.py as drawn: each image's box (x, y from the top, width, height in px; in
# Matplotlib its Axes' window extent, in Sagebrush the SVG's images), and a short bar's tick labels.
# test/mpl-colorbar-right.test.ts compares the output with Matplotlib 3.11.1's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np, re
def boxes(fig, axes):
    if hasattr(fig, "_svg"):
        s = fig._svg()
        return [[round(float(v), 1) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", s)]
    fig.canvas.draw(); H = fig.get_figheight() * 100
    out = []
    for a in axes:
        b = a.get_window_extent(); out.append([round(float(v), 1) for v in (b.x0, H - b.y1, b.width, b.height)])
    return out
def labels(fig, cb):
    if hasattr(fig, "_svg"):
        return re.findall(r'text-anchor="start"[^>]*>([\d.]+)<', fig._svg())
    fig.canvas.draw(); return [t.get_text() for t in cb.ax.get_yticklabels() if t.get_text()]
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]], aspect="auto")); ax.set_position([.2,.2,.5,.5]); print("1a", boxes(fig, [ax, cb.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]])); cb.ax.set_position([.7,.2,.0225,.6]); print("1b", boxes(fig, [ax, cb.ax]))
fig, (a, b) = plt.subplots(1, 2); cb = fig.colorbar(a.imshow([[0,1,2],[3,4,5]], aspect="auto")); b.imshow([[0,1,2],[3,4,5]], aspect="auto"); print("2", boxes(fig, [a, cb.ax, b]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), use_gridspec=False); fig.subplots_adjust(left=.2, right=.8, bottom=.2, top=.8); print("3", boxes(fig, [ax, cb.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,100],[100,0]]), aspect=3, fraction=.05); print("4", labels(fig, cb))
fig, ax = plt.subplots(figsize=(4, 3)); im = ax.imshow(np.arange(8).reshape(8, 1)); c1 = fig.colorbar(im); c2 = fig.colorbar(im, panchor=False); print("5", boxes(fig, [ax, c1.ax, c2.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), extend="both", extendfrac=(.2,.4)); print("6", boxes(fig, [ax, cb.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); im = ax.imshow([[0,1,2],[3,4,5]], aspect="auto"); c1 = fig.colorbar(im); ax.set_position([.2,.2,.5,.5]); c2 = fig.colorbar(im); print("7", boxes(fig, [ax, c1.ax, c2.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]], aspect="auto"), use_gridspec=False); fig.subplots_adjust(left=.125, right=.9, bottom=.11, top=.88); print("8", boxes(fig, [ax, cb.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), extend="both", extendfrac=(.2,.4)); cb.ax.invert_yaxis(); print("9", boxes(fig, [ax, cb.ax]))
fig, ax = plt.subplots(figsize=(4, 3)); cb = fig.colorbar(ax.imshow([[0,1,2],[3,4,5]]), extend="both", extendfrac="auto"); print("10", boxes(fig, [ax, cb.ax]))
