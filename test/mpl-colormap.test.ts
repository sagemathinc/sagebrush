import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's custom colormaps (test/mpl_colormap_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): ListedColormap and LinearSegmentedColormap.from_list from named, hex and RGBA colors, their
// table's lookup (floats, integer indices, out of range, NaN), bytes, alpha, the colors' own alpha and the input's
// shape, N and gamma; and a plot drawn with one.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("custom colormaps as matplotlib's: named colors, table lookup, bytes, alpha, shape, N, gamma (test/mpl_colormap_cases.py)", () => {
  assert.equal(run([TEST + "mpl_colormap_cases.py"]), oracle["mpl_colormap_cases.py"]);
});

test("colormap extremes as matplotlib's: with_extremes, set_bad/under/over, the constructors' bad/under/over, get_* (test/mpl_cmap_extremes_cases.py)", () => {
  assert.equal(run([TEST + "mpl_cmap_extremes_cases.py"]), oracle["mpl_cmap_extremes_cases.py"]);
});

test("colormap extremes kept as matplotlib's table: empty maps, getters past an overridden __call__, the base class, the constructor and re-initialization, a color pair with alpha (#6852 review)", () => {
  // (the expected values are what matplotlib 3.11.1 gave the review of #6852 for each input)
  const out = run(["-c", `import numpy as np
from matplotlib.colors import ListedColormap, Colormap
def s(f):
    try:
        print(np.round(np.asarray(f(), dtype=float), 6).tolist())
    except Exception as e:
        print(type(e).__name__)
s(lambda: ListedColormap([], over="cyan").get_over())
c = ListedColormap([], bad="red"); c(0); c.set_under("yellow"); s(lambda: c(0))
class K(ListedColormap):
    def __call__(self, x, alpha=None, bytes=False):
        return super().__call__(np.clip(x, 0, 1), alpha, bytes)
k = K(["red", "blue"], under="yellow", over="cyan"); s(lambda: [k.get_under(), k.get_over()])
s(lambda: Colormap("custom", 2, bad="magenta").get_bad())
class B(ListedColormap):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.bad_writes = 0
    def set_bad(self, *a, **kw):
        self.bad_writes += 1
        super().set_bad(*a, **kw)
print(B(["red"], bad="magenta").bad_writes)
c = ListedColormap(["red"]); c.set_bad("magenta"); c.__init__(["blue"]); s(lambda: c(float("nan")))
for m in ("set_bad", "set_under", "set_over"):
    s(lambda: getattr(ListedColormap(["red"]), m)(("blue", 0.2), alpha=0.6))`]);
  assert.equal(out, [
    "[0.0, 1.0, 1.0, 1.0]",
    "[1.0, 0.0, 0.0, 1.0]",
    "[[1.0, 1.0, 0.0, 1.0], [0.0, 1.0, 1.0, 1.0]]",
    "NotImplementedError",
    "0",
    "[0.0, 0.0, 0.0, 0.0]",
    "ValueError", "ValueError", "ValueError", ""].join("\n"));
});

test("colormap extremes: a shallow copy's own table, and set_gamma remaking the table at once (#6852 review round 2)", () => {
  // (the expected values are what matplotlib 3.11.1 gave the review of #6852 for each input)
  const out = run(["-c", `import numpy as np
from copy import copy
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, LinearSegmentedColormap
def s(v):
    print(np.round(np.asarray(v, dtype=float), 6).tolist())
nan = float("nan")
for c in (ListedColormap(["red"], bad="magenta"), LinearSegmentedColormap.from_list("m", ["red", "blue"], bad="magenta"),
          plt.get_cmap("viridis").with_extremes(bad="magenta")):
    c(nan)
    d = copy(c)
    d.set_bad("blue")
    s([c(nan), d(nan)])
channels = dict.fromkeys(("red", "green", "blue"), lambda x: x)
c = LinearSegmentedColormap("empty", channels, N=0, bad="red")
c(0)
c.set_gamma(2)
c.set_bad("magenta")
s([c.get_over(), c(0)])`]);
  assert.equal(out, [
    "[[1.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]",
    "[[1.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]",
    "[[1.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]",
    "[[1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 0.0, 1.0]]", ""].join("\n"));
});

test("points drawn with a custom colormap of named colors take its table's colors", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap, LinearSegmentedColormap
import re
for cm in (ListedColormap(['red', 'blue']), LinearSegmentedColormap.from_list('m', ['red', 'blue'], N=3)):
    fig, ax = plt.subplots()
    ax.scatter([0, 1, 2], [0, 1, 2], c=[0.0, 0.5, 1.0], cmap=cm)
    print(sorted(set(c.lower() for c in re.findall(r'#[0-9a-fA-F]{6}', fig._svg()))))`]);
  // (0.5 is entry floor(0.5 N): the second of two colors; the middle of three, (0.5, 0, 0.5) as a byte each)
  assert.equal(out, "['#0000ff', '#ff0000']\n['#0000ff', '#800080', '#ff0000']\n");
});

test("points drawn with a custom colormap keep its colors' alpha", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
import re
fig, ax = plt.subplots()
ax.scatter([0, 1], [0, 1], c=[0.0, 1.0], cmap=ListedColormap([(1.0, 0.0, 0.0, 0.0), (0.0, 0.0, 1.0, 0.5)]))
print(sorted(set(re.findall(r'fill="(rgba[^"]*)"', fig._svg()))))`]);
  // (a transparent red and a half-transparent blue, not opaque)
  assert.equal(out, "['rgba(0, 0, 255, 0.5)', 'rgba(255, 0, 0, 0)']\n");
});

test("points drawn with a colormap of segment data take its segments' colors, not viridis'", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
import re
cd = {'red': [(0, 0, 0), (0.5, 1, 1), (1, 1, 1)], 'green': [(0, 0, 0), (0.25, 0, 0), (0.75, 1, 1), (1, 1, 1)],
      'blue': [(0, 0, 0), (0.5, 0, 1), (1, 0.5, 0.5)]}
fig, ax = plt.subplots()
ax.scatter([0, 1, 2], [0, 1, 2], c=[0.0, 0.5, 1.0], cmap=LinearSegmentedColormap('s', cd))
print(sorted(set(c.lower() for c in re.findall(r'fill="(#[0-9a-fA-F]{6})"', fig._svg()))))`]);
  // (matplotlib's to_hex of the map at 0, 0.5 and 1: blue's jump at 0.5 taken)
  assert.equal(out, "['#000000', '#ff80fe', '#ffff80']\n");
});
