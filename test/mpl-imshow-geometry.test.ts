import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// imshow's extent, origin and aspect and their effect on the axes (audit B1508's P1s), against Matplotlib 3.11.1
// (CPython 3.14.10, NumPy 2.5.1): rcParams' image defaults, aspect values, an extent kept as given, a log axis's
// limits, transform=ax.transAxes, adjustable 'datalim' (get_position, an empty image, shared axes), shared views read
// first by an Axes that keeps its limits, tight, sticky edges, axes.xmargin and round_numbers
// (test/mpl_imshow_geometry_cases.py), and the picture on log axes.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "4 (0.891251, 2.0)\n5 2.0\n8 (-0.5, 1.5)\n9 (-0.5, 1.5)\n10 (3.0, 4.0)\n10b !! RuntimeError set_aspect(..., adjustable='datalim') or axis('equal') are n\n11 ((1.0, -1.0), (1.0, -1.0))\n12 (-1.25, 4.0)\n13 (-0.5, 0.5)\n14 (0.5, 1.5)\n15 ((0.0, 2.25), (0.0, 1.2))\naspect after cla [2.0, 1.0, 'auto']\naspect values [2.0, 'ValueError aspect must be finite and positive', 'ValueError aspect must be finite and positive', 'ValueError aspect must be finite and positive', \"ValueError could not convert string to float: 'x'\", 1.0, 2.0]\nextent kept [0, 18014398509481985, 0, 1]\nrc defaults [(-0.5, 0.5), 'auto']\n";

test("imshow's limits and aspect as Matplotlib's (test/mpl_imshow_geometry_cases.py)", () => {
  assert.equal(run([TEST + "mpl_imshow_geometry_cases.py"]), expected);
});

test("an image on log axes is resampled: each drawn pixel the cell its data coordinate falls in", () => {
  // (Matplotlib 3.11.1's Agg pixels of a red/green over blue/black image with extent (1, 100, 1, 100) on two log
  // axes, at axes fractions (.663, .943), (.3, .3), (.9, .9), (.86, .2), (.84, .2): red, blue, green, black, blue;
  // the cells meet at data 50.5, log10(50.5) / 2 = 0.85 of the way, not halfway)
  const out = run(["-c", `import matplotlib.pyplot as plt, re, base64, zlib, struct
fig, ax = plt.subplots()
ax.set_xscale("log")
ax.set_yscale("log")
ax.imshow([[[1., 0, 0], [0, 1., 0]], [[0, 0, 1.], [0, 0, 0]]], interpolation="nearest", origin="upper", extent=(1, 100, 1, 100))
png = base64.b64decode(re.search(r'data:image/png;base64,([^"]*)', fig._svg()).group(1))
w, h = struct.unpack(">II", png[16:24])
i, idat = 8, b""
while i < len(png):
    n, k = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
    idat += png[i + 8:i + 8 + n] if k == b"IDAT" else b""
    i += 12 + n
raw = zlib.decompress(idat)
T = {"r": (255, 0, 0), "g": (0, 255, 0), "b": (0, 0, 255), "k": (0, 0, 0)}
out = ""
for fx, fy in ((.663, .943), (.3, .3), (.9, .9), (.86, .2), (.84, .2)):
    c, r = min(w - 1, int(fx * w)), min(h - 1, int((1 - fy) * h))
    px = tuple(raw[r * (4 * w + 1) + 1 + 4 * c:r * (4 * w + 1) + 1 + 4 * c + 3])
    out += min(T, key=lambda k: sum((a - b) ** 2 for a, b in zip(px, T[k])))
print(out)`]);
  assert.equal(out, "rbgkb\n");
});

const expectedReview = "1a (100.0, 1.0) []\n1b (1.0, 100.0) []\n1c (1.0, 10.0) ['Attempting to set identical low and high']\n2 (0.891251, 11.220185) []\n3a (0.891251, 2.0) ['Attempt to set non-positive xlim on a lo']\n3b (0.891251, 2.0) ['Attempt to set non-positive xlim on a lo']\n3c (2.0, 11.220185) ['Attempt to set non-positive xlim on a lo']\nt6 (0.891251, 10.0) ['Attempt to set non-positive ylim on a lo']\n6 ([0.0, 2.0, 0.0, 1.0], (0.0, 2.0)) []\n8 ((0.0, 2.07), (0.0, 1.07)) []\n9 (1.0, 100.0) []\n10 ylim (10.0, 20.0) []\n10 draw (10.0, 20.0) []\n10 invert (20.0, 10.0) []\n11 autoscale (-1.0, 4.0) []\n11 plot (-1.0, 4.0) []\n11 hide (-0.2, 4.0) []\n11 ticks (-0.2, 4.0) []\n11 rc (-0.2, 4.0) []\n11 tighty (-0.2, 4.0) []\n11 join sharex (-0.2, 4.0) []\n11 join add_subplot (-0.2, 4.0) []\n12 !! RuntimeError set_aspect(..., adjustable='datalim') or axis('equ []\nround [0, 2.05] ((-0.5, 2.5), (-0.2, 1.2)) []\nround [0.13, 9.7] ((-2.0, 12.0), (-10.0, 50.0)) []\nround [0, 7.7] ((-2.0, 10.0), (-0.1, 0.8)) []\nround [-0.4, 0.61] ((-0.6, 0.8), (80.0, 240.0)) []\n10 xlim settles y (10.0, 20.0) []\nscale set again linear ((0.9, 3.1), (0.9, 3.1)) []\nscale set again symlog ((0.9, 3.1), (0.9, 3.1)) []\nreference line on a sharer axvline ((0.9, 3.1), (0.9, 3.1)) []\nreference line on a sharer axhline ((0.9, 3.1), (0.9, 3.1)) []\nr2 datalim satisfied ((0.0, 2.0), (0.0, 2.0)) []\nr2 datalim to move !! RuntimeError set_aspect(..., adjustable='datalim') or axis('equ []\nr2 kept join sharex (-0.2, 4.0) []\nr2 kept join add_subplot (-0.2, 4.0) []\nr2 kept set_xscale linear b (-0.2, 4.0) []\nr2 kept set_xscale linear a (-0.2, 4.0) []\nr2 kept set_xscale log b (1.0, 4.0) []\nr2 tight then scale x linear (0.9, 3.1) []\nr2 tight then scale x symlog (0.9, 3.1) []\nr2 tight then scale x log (1.0, 3.0) []\nr2 tight then scale y linear (0.0, 3.15) []\nr2 invert the other axis (10.0, 20.0) []\nr2 log round (1e+307, 1e+308) tight=True (1e+307, 1e+308) []\nr2 log round (1e+307, 1e+308) tight=False !! ValueError Axis limits cannot be NaN or Inf ['overflow encountered in scalar power']\nr2 log round (5e-324, 1e-321) tight=True (5e-324, 1e-321) []\nr2 log round (1e-320, 1e-300) tight=False (1e-322, 1e-298) []\nr2 log round (1e+300, 1e+306) tight=False (1e+299, 1e+307) []\nr2 log round (1, 1000) tight=False (0.1, 10000.0) []\nr2 bilinear crossing 0, centre (0, 0, 255) ['Attempt to set non-positive xlim on a lo']\nr3 joiner reads add_subplot ((-0.15, 3.15), (-0.15, 3.15)) []\nr3 joiner reads sharex ((-0.15, 3.15), (-0.15, 3.15)) []\nr3 joiner reads pending ((-0.15, 3.15), (-0.15, 3.15)) []\nr3 joiner, data after ((-3.0, 13.0), (-3.0, 13.0)) []\nr3 joiner reads y (0.0, 3.15) []\nr3 log round (1000, 1e5) (100.0, 1000000.0) []\nr3 log round exact decades, no margin (1000.0, 100000.0) []\nr4 three populated joining, x ((0.75, 6.25), (0.75, 6.25), (0.75, 6.25)) []\nr4 three populated joining, y ((0.75, 6.25), (0.75, 6.25), (0.75, 6.25)) []\nr4 three populated joining, a read between ((0.75, 6.25), (0.75, 6.25), (0.75, 6.25)) []\nr4 three populated joining, c read before ((0.85, 4.15), (0.85, 4.15), (0.85, 4.15)) []\nr5 image then an empty sharer, x None ((-0.5, 1.5), (-0.5, 1.5), (-0.5, 1.5)) []\nr5 image then an empty sharer, x (0, 2, 0, 2) ((0.0, 2.0), (0.0, 2.0), (0.0, 2.0)) []\nr5 image then an empty sharer, y None ((1.5, -0.5), (1.5, -0.5), (1.5, -0.5)) []\nr5 image then an empty sharer, y (0, 2, 0, 2) ((0.0, 2.0), (0.0, 2.0), (0.0, 2.0)) []\nr6 image then a empty joiner, x ((-0.5, 1.5), (-0.5, 1.5)) []\nr6 image then a populated joiner, x ((-0.5, 6.325), (-0.5, 6.325)) []\nr6 image extent then a empty joiner, x ((0.0, 2.0), (0.0, 2.0)) []\nr6 image extent then a populated joiner, x ((0.0, 6.3), (0.0, 6.3)) []\nr6 set_lim auto then a empty joiner, x ((0.0, 2.0), (0.0, 2.0)) []\nr6 set_lim auto then a populated joiner, x ((-0.3, 6.3), (-0.3, 6.3)) []\nr6 image then a empty joiner, y ((1.5, -0.5), (1.5, -0.5)) []\nr6 image then a populated joiner, y ((6.325, -0.5), (6.325, -0.5)) []\nr6 image extent then a empty joiner, y ((0.0, 2.0), (0.0, 2.0)) []\nr6 image extent then a populated joiner, y ((0.0, 6.3), (0.0, 6.3)) []\nr6 set_lim auto then a empty joiner, y ((0.0, 2.0), (0.0, 2.0)) []\nr6 set_lim auto then a populated joiner, y ((-0.3, 6.3), (-0.3, 6.3)) []\nr7 image then a populated sharer, x ((-0.5, 10.525), (-0.5, 10.525)) []\nr7 image then a populated sharer, y ((10.525, -0.5), (10.525, -0.5)) []\nr8 an in-range reference line on the joiner, x ((-0.5, 1.5), (-0.5, 1.5)) []\nr8 an in-range reference line on the joiner, y ((1.5, -0.5), (1.5, -0.5)) []\nr9 set_xlim(emit=False, auto=False), then a join ((0.0, 20.0), (0.5, 11.5), (0.0, 20.0)) []\nr9 set_xlim(emit=True, auto=False), then a join ((0.0, 20.0), (0.0, 20.0), (0.0, 20.0)) []\nr9 set_xlim(emit=False, auto=True), then a join ((0.0, 20.0), (0.5, 11.5), (0.0, 20.0)) []\nr9 set_xlim(emit=True, auto=True), then a join ((0.0, 20.0), (0.0, 20.0), (0.0, 20.0)) []\nr10 autoscale other axis, then a join, x ((1.8, 6.2), (1.8, 6.2)) []\nr10 autoscale off, then a join, x ((1.8, 6.2), (1.8, 6.2)) []\nr10 autoscale other axis, then a join, y ((1.8, 6.2), (1.8, 6.2)) []\nr10 autoscale off, then a join, y ((1.8, 6.2), (1.8, 6.2)) []\nr11 a decreasing target view, joined ((2.0, 1.0), (2.0, 1.0)) ['Attempt to set non-positive xlim on a lo']\nr12 a log joiner of a linear target (1.893102, 1.0) ['Attempt to set non-positive xlim on a lo']\nr13 a scale change, autoscale tight, then a join, x ((1.0, 10.0), (1.0, 10.0)) []\nr13 a scale change, autoscale off, then a join, x ((1.0, 10.0), (1.0, 10.0)) []\nr13 a scale change, autoscale tight, then a join, y ((1.0, 10.0), (1.0, 10.0)) []\nr13 a scale change, autoscale off, then a join, y ((1.0, 10.0), (1.0, 10.0)) []\nr14 an empty joiner, autoscale of the other axis, then a join ((10.0, 20.0), (10.0, 20.0)) []\n";

test("imshow review: log extents as set_xlim sets them, round_numbers (linear, log, tight), first-reader shared views and their refreshes (test/mpl_imshow_review_cases.py)", () => {
  assert.equal(run([TEST + "mpl_imshow_review_cases.py"]), expectedReview);
});

// (Sagebrush's own refusals, by name: matplotlib draws an image with another Axes' transform, and keeps the view
// before an autoscale whose round_numbers decade underflows, which this one doesn't keep)
const expectedRefusals = "transform of another Axes !! NotImplementedError: imshow(transform=...): only ax.transData and ax.transAxes are supported by Sagebrush's matplotlib\nround_numbers decade below the doubles !! NotImplementedError: axes.autolimit_mode 'round_numbers' on a log x axis whose data reach below 1e-323 (the decade below rounds to 0) is not supported by Sagebrush's matplotlib\n";

test("imshow and log round_numbers refusals by name (test/mpl_imshow_refusals.py)", () => {
  assert.equal(run([TEST + "mpl_imshow_refusals.py"]), expectedRefusals);
});

test("shared-axis joins, every combination, as Matplotlib 3.11.1's (test/mpl_share_join_cases.py), line for line", () => {
  // (5400 cases: x or y, the constructor or the method, data or join first, a read, a draw or neither before the join,
  // and on each side nothing, a line, an image with or without extent or limits set with auto=True, each with no
  // reference line, one inside or one outside its bounds. Every case is Matplotlib's, line for line, since #13451 (a
  // join with nothing pending gives the joiner the view the target showed); a known difference would be listed in
  // test/mpl_share_join_cases.known)
  const want = readFileSync(TEST + "mpl_share_join_cases.expected", "utf8").split("\n");
  const known = new Set(readFileSync(TEST + "mpl_share_join_cases.known", "utf8").split("\n").filter((l) => l && !l.startsWith("#")));
  const got = run([TEST + "mpl_share_join_cases.py"]).split("\n");
  assert.equal(got.length, want.length);
  const wrong: string[] = [], fixed: string[] = [];
  for (let i = 0; i < want.length; i++) {
    const key = want[i].slice(0, want[i].lastIndexOf(" | "));
    if (known.has(key)) {
      if (got[i] === want[i]) fixed.push(key);
    } else if (got[i] !== want[i]) {
      wrong.push(`want ${want[i]}\n got ${got[i]}`);
    }
  }
  assert.deepEqual(wrong, [], "cases differing from Matplotlib");
  assert.deepEqual(fixed, [], "known cases now Matplotlib's: take them off test/mpl_share_join_cases.known");
});
