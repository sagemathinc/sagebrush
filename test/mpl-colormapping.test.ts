import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's color mapping (test/mpl_colormapping_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): scatter's norm= and vmin/vmax, equal bounds, NaN colors not drawn, rcParams['image.cmap'] as
// the default, imshow's vmin > vmax refused and empty images, get_cmap(name, lut) and resampled listed colormaps.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("color mapping as matplotlib's: scatter norms, masked colors, the default colormap, resampled maps (test/mpl_colormapping_cases.py)", () => {
  assert.equal(run([TEST + "mpl_colormapping_cases.py"]), oracle["mpl_colormapping_cases.py"]);
});

test("imshow with rcParams['image.cmap'] = 'plasma' draws plasma's colors, as matplotlib's", () => {
  // (matplotlib 3.11.2 embeds (12, 7, 134) and (239, 248, 33), plasma's ends, not viridis')
  const out = run(["-c", `import base64, re, struct, zlib
import matplotlib.pyplot as plt
plt.rcParams["image.cmap"] = "plasma"
fig, ax = plt.subplots()
ax.imshow([[0., 1.]])
png = base64.b64decode(re.search(r"data:image/png;base64,([A-Za-z0-9+/=]+)", fig._svg()).group(1))
i, idat = 8, b""
while i < len(png):
    n = struct.unpack(">I", png[i:i + 4])[0]
    if png[i + 4:i + 8] == b"IDAT":
        idat += png[i + 8:i + 8 + n]
    i += 12 + n
row = zlib.decompress(idat)[1:9]
print(list(row[:3]), list(row[4:7]))`]);
  assert.equal(out, "[12, 7, 134] [239, 248, 33]\n");
});

test("an alpha per point over mapped colors: each marker at its own opacity, a transparent entry black, as matplotlib's", () => {
  // (matplotlib 3.11.2: black at 0.2 and red at 0.8)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
fig, ax = plt.subplots(); ax.scatter([0, 1], [0, 1], c=[0., 1.], cmap=ListedColormap(["none", "red"]), alpha=[.2, .8])
print(re.findall(r'<circle [^>]*fill="([^"]+)"', fig._svg()))`]);
  assert.equal(out, "['rgba(0, 0, 0, 0.2)', 'rgba(255, 0, 0, 0.8)']\n");
});
