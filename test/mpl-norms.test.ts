import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib.colors' norms (test/mpl_norms_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// Normalize's inverse, autoscale, autoscale_None, scaled and process_value; LogNorm (nonpositive values, clip, autoscaling,
// inverse, errors, integer and float32 data), TwoSlopeNorm (asymmetric slopes, autoscaling, ordering errors, inverse) and
// BoundaryNorm (fewer and more colors than regions, clip, extend, NaN, errors, not invertible).
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("Normalize's methods, LogNorm, TwoSlopeNorm and BoundaryNorm as matplotlib's (test/mpl_norms_cases.py)", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "mpl_norms_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_norms_cases.py"]);
});

test("imshow draws through its norm: a LogNorm's map (nonpositive values transparent), a BoundaryNorm's indices", () => {
  // (matplotlib 3.11.2's im.to_rgba(im.get_array(), bytes=True) for the same images)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import base64, re, struct, zlib
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm, BoundaryNorm, ListedColormap
def pixels(fig):
    png = base64.b64decode(re.search(r"data:image/png;base64,([A-Za-z0-9+/=]+)", fig._svg()).group(1))
    i, idat, w = 8, b"", 0
    while i < len(png):
        n = struct.unpack(">I", png[i:i + 4])[0]
        t, d = png[i + 4:i + 8], png[i + 8:i + 8 + n]
        if t == b"IHDR":
            w = struct.unpack(">I", d[:4])[0]
        elif t == b"IDAT":
            idat += d
        i += 12 + n
    row = zlib.decompress(idat)[1:1 + 4 * w]
    return [list(row[4 * c:4 * c + 4]) for c in range(w)]
C = ListedColormap(["red", "blue"])
import numpy as np
from matplotlib.colors import TwoSlopeNorm
for norm, data, cm in ((LogNorm(1, 100), [[1., 9., 11., 100., -1.]], C), (BoundaryNorm([0, 1, 2], 2), [[0.5, 1.5, -1., 3.]], C),
                       (BoundaryNorm([0, 0.5, 0.7], 4), np.array([[0.7]], dtype=np.float32), ListedColormap(["red", "green", "blue", "yellow", "black"])),
                       (TwoSlopeNorm(0, -1, 1), [[-2., 2.]], "gray")):
    fig, ax = plt.subplots()
    ax.imshow(data, norm=norm, cmap=cm)
    print(pixels(fig))
    plt.close(fig)`], { encoding: "utf8" });
  // (a float32 value at BoundaryNorm's last boundary: black, the color above; TwoSlopeNorm's values past either end
  // through a named map: its first and last colors)
  assert.equal(out, "[[255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255], [0, 0, 0, 0]]\n"
    + "[[255, 0, 0, 255], [0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 255, 255]]\n"
    + "[[0, 0, 0, 255]]\n[[0, 0, 0, 255], [255, 255, 255, 255]]\n");
});
