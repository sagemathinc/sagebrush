import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// matplotlib.colors' map of color names (issue #6598): ColorConverter.colors, colorConverter and
// get_named_colors_mapping, as matplotlib's documentation describes them, and to_rgba reading names from that map.
const run = (code: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("colorConverter.colors is the map of names: CSS ones in upper-case hex, Tableau, one-letter", () => {
  const out = run(`import matplotlib.colors as c
from matplotlib.colors import ColorConverter, colorConverter as cc, get_named_colors_mapping
print(cc.colors["red"], c.CSS4_COLORS["aliceblue"], cc.colors["tab:blue"], cc.colors["tab:grey"], cc.colors["r"])
print(cc.colors is get_named_colors_mapping(), ColorConverter.colors is cc.colors, isinstance(cc, ColorConverter))
print(len(c.CSS4_COLORS), len(c.TABLEAU_COLORS), "tab:grey" in c.TABLEAU_COLORS, "xkcd:red" in cc.colors)`);
  assert.equal(out, "#FF0000 #F0F8FF #1f77b4 #7f7f7f (1, 0, 0)\nTrue True True\n148 10 False False\n");
});

test("ColorConverter's conversions are the module's functions", () => {
  const out = run(`from matplotlib.colors import ColorConverter, colorConverter as cc
print(cc.to_rgba("red", 0.5), ColorConverter.to_rgb("Tab:Blue") == cc.to_rgb("#1f77b4"), cc.to_rgb("g"))
print(cc.to_rgba_array(["r", "none"]).tolist(), cc.to_rgba_array("none").shape, cc.to_rgba_array("red").tolist())
print(cc.to_rgba_array([(1, 0, 0), (0, 1, 0)], alpha=0.5).tolist())`);
  assert.equal(
    out,
    "(1.0, 0.0, 0.0, 0.5) True (0.0, 0.5, 0.0)\n" +
      "[[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0]] (0, 4) [[1.0, 0.0, 0.0, 1.0]]\n" +
      "[[1.0, 0.0, 0.0, 0.5], [0.0, 1.0, 0.0, 0.5]]\n",
  );
});

test("to_rgba reads names from the map: a name added or changed there is that color, in any case", () => {
  const out = run(`import matplotlib.colors as c
c.get_named_colors_mapping()["mycolor"] = "#00ff00"
print(c.to_hex("mycolor"), c.to_hex("MyColor"))
c.colorConverter.colors["red"] = (0, 0, 1)
print(c.to_rgba("red"), c.to_rgba("RED", 0.25))
for bad in ["R", "notacolor"]:
    try:
        c.to_rgba(bad)
    except ValueError as e:
        print(e)`);
  assert.equal(
    out,
    "#00ff00 #00ff00\n(0.0, 0.0, 1.0, 1) (0.0, 0.0, 1.0, 0.25)\n" +
      "Invalid RGBA argument: 'R'\nInvalid RGBA argument: 'notacolor'\n",
  );
});

test("a built-in name given another color in the map is drawn in that color (review of #11109)", () => {
  const out = run(`import re
import matplotlib.pyplot as plt
import matplotlib.colors as c
c.get_named_colors_mapping()["red"] = "#0000ff"
c.get_named_colors_mapping()["r"] = (0, 1, 0)
for f in [lambda ax: ax.plot([0, 1], [0, 1], color="red"), lambda ax: ax.plot([0, 1], [0, 1], "r-"),
          lambda ax: ax.bar([0], [1], color="Red"), lambda ax: ax.scatter([0], [1], c="red")]:
    fig, ax = plt.subplots()
    f(ax)
    s = fig._svg()
    print(sorted(set(x for x in re.findall(r'(?:stroke|fill)="([^"]*)"', s) if x in ("red", "#ff0000", "#0000ff", "#00ff00"))))`);
  assert.equal(out, "['#0000ff']\n['#00ff00']\n['#0000ff']\n['#0000ff']\n");
});

test("an entry of the map is a color, not a (color, alpha) pair; boolean arrays are no colors (review of #11109)", () => {
  const out = run(`import numpy as np
import matplotlib.colors as c
c.get_named_colors_mapping()["spruce"] = ("blue", .25)
for f in [lambda: c.to_rgba("spruce"), lambda: c.to_rgba(np.array([True, False, False])),
          lambda: c.to_rgba_array(np.array([[True, False, False], [False, True, False]]))]:
    try:
        print(f())
    except ValueError as e:
        print(e)`);
  assert.equal(
    out,
    "RGBA sequence should have length 3 or 4\n" +
      "Invalid RGBA argument: array([ True, False, False])\nInvalid RGBA argument: array([ True, False, False])\n",
  );
});

test("to_rgba_array keeps an array's or RGBA rows' dtype, and one color with no alphas is no rows (review of #11109)", () => {
  const out = run(`import numpy as np
import matplotlib.colors as c
r = c.to_rgba_array([(1, 0, 0, 1), (0, 1, 0, 0)], alpha=[.25, .75])
print(r.dtype, r.tolist())
r = c.to_rgba_array(np.array([[1, 0, 0, 1], [0, 1, 0, .5]], dtype=np.float32), alpha=.5)
print(r.dtype, r.tolist())
r = c.to_rgba_array("red", alpha=[])
print(r.shape, r.dtype)
print(c.to_rgba_array("red", alpha=[.2, .4]).tolist(), c.to_rgba_array(["r", "none"], alpha=.5).tolist())
print(c.to_rgba_array(np.array([[1, 0, 0]]), alpha=[.1, .2]).tolist(), c.to_rgba_array(("red", .3)).tolist())`);
  assert.equal(
    out,
    "int64 [[1, 0, 0, 0], [0, 1, 0, 0]]\n" +
      "float32 [[1.0, 0.0, 0.0, 0.5], [0.0, 1.0, 0.0, 0.5]]\n" +
      "(0,) float64\n" +
      "[[1.0, 0.0, 0.0, 0.2], [1.0, 0.0, 0.0, 0.4]] [[1.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.0]]\n" +
      "[[1.0, 0.0, 0.0, 0.1], [1.0, 0.0, 0.0, 0.2]] [[1.0, 0.0, 0.0, 0.3]]\n",
  );
});

test("to_rgba_array of a tuple of two colors with an alpha is its first color at that alpha (review of #11109)", () => {
  const out = run(`import matplotlib.colors as c
for a in (0.5, [.2, .4], None):
    r = c.to_rgba_array(((1, 0, 0, 1), (0, 1, 0, 0)), alpha=a)
    print(r.dtype, r.tolist())
print(c.to_rgba_array(("red", "blue"), alpha=0.5).tolist())`);
  assert.equal(
    out,
    "float64 [[1.0, 0.0, 0.0, 0.5]]\n" +
      "float64 [[1.0, 0.0, 0.0, 0.2], [1.0, 0.0, 0.0, 0.4]]\n" +
      "int64 [[1, 0, 0, 1], [0, 1, 0, 0]]\n" +
      "[[1.0, 0.0, 0.0, 0.5]]\n",
  );
});
