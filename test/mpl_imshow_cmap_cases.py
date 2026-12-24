# imshow with a colormap object (the Codex audit's follow-up of the colormap PRs): its pixels, decoded from the PNG
# the SVG embeds, as matplotlib's cmap(norm(A), bytes=True): a custom map's own N colors with their alpha, matplotlib's
# own maps' exact tables, NaN transparent.  test/mpl-imshow-cmap.test.ts compares them with matplotlib's.
import base64, re, struct, zlib
import numpy as np
import matplotlib
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, LinearSegmentedColormap


def pixels(fig):
    png = base64.b64decode(re.search(r"data:image/png;base64,([A-Za-z0-9+/=]+)", fig._svg()).group(1))
    i, idat, w, h = 8, b"", 0, 0
    while i < len(png):
        n = struct.unpack(">I", png[i:i + 4])[0]
        t, d = png[i + 4:i + 8], png[i + 8:i + 8 + n]
        if t == b"IHDR":
            w, h = struct.unpack(">II", d[:8])
        elif t == b"IDAT":
            idat += d
        i += 12 + n
    raw = zlib.decompress(idat)
    rows = [raw[r * (4 * w + 1) + 1:(r + 1) * (4 * w + 1)] for r in range(h)]
    return [[list(row[4 * c:4 * c + 4]) for c in range(w)] for row in rows]


A = np.array([[0.0, 0.5, np.nan], [1.0, 0.25, 0.8]])
B = np.array([[0.0, np.inf, 1.0], [-np.inf, 0.5, np.nan]])
maps = [("listed translucent", ListedColormap(["red", (0, 1, 0, 0.5), "blue"])),
        ("from_list rgba N=5", LinearSegmentedColormap.from_list("f", [(1, 0, 0, 0.2), (0, 0, 1, 1)], N=5)),
        ("segments", LinearSegmentedColormap("s", {"red": [(0, 0, 0), (0.5, 1, 1), (1, 1, 1)], "green": [(0, 0, 0), (1, 1, 1)],
                                                   "blue": [(0, 0, 0), (0.5, 0, 1), (1, 0.5, 0.5)]}, 7)),
        ("viridis object", matplotlib.colormaps["viridis"]), ("jet object", matplotlib.colormaps["jet"])]
for label, m in maps:
    fig, ax = plt.subplots()
    ax.imshow(A, cmap=m)
    print(label, pixels(fig))
# (infinities: masked by imshow as NaN is, the "bad" color, transparent; with a named map too; the color limits from
# the finite values)
fig, ax = plt.subplots()
ax.imshow(B, cmap=ListedColormap(["red", (0, 1, 0, 0.5), "blue"]), vmin=0.0, vmax=1.0)
print("infinities", pixels(fig))
fig, ax = plt.subplots()
ax.imshow(B, cmap="viridis")
print("infinities viridis", pixels(fig))
# (equal color limits, a constant array or vmin == vmax: matplotlib's Normalize gives 0, the first color)
for label, X, kw in [("constant viridis", np.full((2, 2), 2.0), {"cmap": "viridis"}),
                     ("constant listed", np.full((2, 2), 2.0), {"cmap": ListedColormap(["red", (0, 1, 0, 0.5), "blue"])}),
                     ("one finite", np.array([[np.inf, -np.inf, 1.0]]), {"cmap": "viridis"}),
                     ("equal vmin vmax", np.array([[0.0, 1.0, 2.0]]), {"cmap": "viridis", "vmin": 1.0, "vmax": 1.0})]:
    fig, ax = plt.subplots()
    ax.imshow(X, **kw)
    print(label, pixels(fig))
