import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Figure.subplots_adjust and pyplot.subplots_adjust: the grid's Axes where
// matplotlib puts them (test/mpl_adjust_cases.py, against what CPython with
// matplotlib printed: test/mpl-oracle.json), and drawn there: each Axes'
// plot area, its clip box in the SVG, is its position times the figure's size.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("subplots_adjust moves the grid's Axes as matplotlib's: all six parameters, one at a time, before the Axes, twice; the parameters refused (test/mpl_adjust_cases.py)", () => {
  assert.equal(run([TEST + "mpl_adjust_cases.py"]), oracle["mpl_adjust_cases.py"]);
});

test("after subplots_adjust each Axes' plot area is drawn at its position, whatever its labels' widths, a figure title's too, in a saved figure and an animation's frame", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for title in (None, "A figure title"):
    fig, axs = plt.subplots(2, 2, figsize=(6.4, 4.8))
    for k, ax in enumerate(axs.flat):
        ax.plot([0, 1], [0, 10 ** (3 * k)])
        ax.set_title("t%d" % k)
        ax.set_ylabel("y")
    if title:
        fig.suptitle(title)
    fig.subplots_adjust(left=0.2, right=0.95, bottom=0.1, top=0.9, wspace=0.4, hspace=0.5)
    for s in (fig._svg(background=False), fig._frame()[0]):
        clips = re.findall(r'<clipPath id="[^"]*"><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', s)
        ok = len(clips) == 4
        for ax, c in zip(fig.axes, clips):
            b = ax.get_position()
            want = (b.x0 * 640, (1 - b.y1) * 480, b.width * 640, b.height * 480)
            ok = ok and all(abs(float(a) - w) < 0.01 for a, w in zip(c, want))
        print(title, ok)
    plt.close(fig)
`]);
  assert.deepEqual(out.trim().split("\n"), ["None True", "None True", "A figure title True", "A figure title True"]);
});

test("after subplots_adjust a narrow grid's plot areas keep their widths: wspace=0 panels touch, never overlap", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 2, figsize=(3, 2))
for ax in axs:
    ax.plot([0, 1], [0, 1])
fig.subplots_adjust(left=0.60, right=0.70, wspace=0, bottom=0.25, top=0.75)
s = fig._svg(background=False)
clips = re.findall(r'<clipPath id="[^"]*"><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', s)
print(" ".join("%.2f+%.2f" % (float(c[0]), float(c[2])) for c in clips))
`]);
  // (each panel 0.05 of the 300-unit-wide figure: 15 wide, at 180 and 195)
  assert.equal(out.trim(), "180.00+15.00 195.00+15.00");
});

test("negative spacing: each panel is drawn over its box's span, as matplotlib's clip box is (wspace=-3 on a 1x2 grid)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 2)
for ax in axs:
    ax.plot([0, 1], [0, 1])
fig.subplots_adjust(wspace=-3)
s = fig._svg(background=False)
clips = re.findall(r'<clipPath id="[^"]*"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([-0-9.]+)" height="([-0-9.]+)"', s)
print(" ".join("%.2f+%.2f" % (float(c[0]), float(c[2])) for c in clips))
`]);
  // (each 0.775 of the 640-unit-wide figure, 496 wide: from 0.125 - 0.775 and from 1.675 - 0.775, as matplotlib's)
  assert.equal(out.trim(), "-416.00+496.00 576.00+496.00");
});

test("negative spacing keeps each axis's data direction: a line's endpoints where matplotlib draws them (wspace=-3, hspace=-3)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for spec, shape in (({"left": 0.8, "right": 0.9, "wspace": -3}, (1, 2)), ({"bottom": 0.8, "top": 0.9, "hspace": -3}, (2, 1))):
    fig, axs = plt.subplots(*shape, figsize=(6.4, 4.8))
    for ax in axs:
        ax.plot([0, 1], [0, 1], color="#123456")
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
    fig.subplots_adjust(**spec)
    s = fig._svg(background=False)
    print(" | ".join(" ".join(m) for m in re.findall(r'<path d="M([-0-9.]+) ([-0-9.]+)L([-0-9.]+) ([-0-9.]+)" fill="none" stroke="#123456"', s)))
    plt.close(fig)
`]);
  // (matplotlib 3.11.2's SVG, scaled to the 640 x 480 figure: each line runs from its data (0, 0) to (1, 1) the other
  // way along the axis whose box is negative)
  assert.deepEqual(out.trim().split("\n"), ["512 427.2 448 57.6 | 640 427.2 576 57.6", "80 0 576 48 | 80 96 576 144"]);
});

test("negative spacing mirrors the axes' fractions with the data: axhline/axvline spans and transAxes text where matplotlib draws them (wspace=-3, hspace=-3)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for spec, shape, vert in (({"left": .8, "right": .9, "wspace": -3}, (1, 2), False), ({"bottom": .8, "top": .9, "hspace": -3}, (2, 1), True)):
    fig, axs = plt.subplots(*shape, figsize=(6.4, 4.8))
    ax = axs[0]
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    if vert:
        ax.axvline(.5, ymin=.25, ymax=.5, color="#123456")
    else:
        ax.axhline(.5, xmin=.25, xmax=.5, color="#123456")
    ax.text(.25, .75, "T", transform=ax.transAxes)
    fig.subplots_adjust(**spec)
    s = fig._svg(background=False)
    line = re.findall(r'<path d="M([-0-9.]+) ([-0-9.]+)[HV]([-0-9.]+)" stroke="#123456"', s)
    text = re.findall(r'<text x="([-0-9.]+)" y="([-0-9.]+)"[^>]*>T</text>', s)
    print(" ".join(line[0]), "|", " ".join(text[0]))
    plt.close(fig)
`]);
  // (matplotlib 3.11.2, scaled to the 640 x 480 figure: the axhline from (496, 242.4) to (480, 242.4), the axvline
  // from (328, 12) to (328, 24); the text's anchor at (496, 150) and (204, 36))
  assert.deepEqual(out.trim().split("\n"), ["496 242.4 480 | 496 150", "328 12 24 | 204 36"]);
});

test("negative spacing: a legend is placed from the box's own first corner, as matplotlib's (loc tuples, bbox_to_anchor, named locs; wspace=-3, hspace=-3)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
W = ({"left": .5, "right": .75, "bottom": .25, "top": .75, "wspace": -3}, (1, 2))
H = ({"left": .25, "right": .75, "bottom": .5, "top": .75, "hspace": -3}, (2, 1))
for (spec, shape), kw, edge in ((W, {"loc": (.1, .1)}, "lower left"), (W, {"loc": (.1, .1), "bbox_to_anchor": (.2, .2, .5, .5)}, "lower left"),
                                (W, {"loc": "upper right", "bbox_to_anchor": (.1, .9)}, "upper right"), (W, {"loc": "center"}, "center"),
                                (W, {"loc": "upper right"}, "upper right"), (H, {"loc": (.1, .1)}, "lower left")):
    fig, axs = plt.subplots(*shape, figsize=(6.4, 4.8))
    ax = axs[0]
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.plot([0, 1], [0, 1], label="lab")
    fig.subplots_adjust(**spec)
    ax.legend(**kw)
    s = fig._svg(background=False)
    x, y, w, h = map(float, re.search(r'sb-legend"><rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', s).groups())
    print("%.1f %.1f" % {"lower left": (x, y + h), "upper right": (x + w, y), "center": (x + w / 2, y + h / 2)}[edge])
    plt.close(fig)
`]);
  // (matplotlib 3.11.2, legend.get_window_extent() in the 640 x 480 figure, y from the top: the corner its loc names,
  // as the legend's own size differs. A loc tuple's lower left corner at x 320 + 0.1 * -160 = 304 (not 176, from the
  // box's left side); bbox_to_anchor's box made positive again, as matplotlib's TransformedBbox (216, 300); the
  // point (0.1, 0.9)'s upper right corner inside borderaxespad (297.1, 150.9); "center" at the middle; "upper right"
  // beyond the box's visual left side, as matplotlib's padded box of negative width puts it (its right side at 153.1
  // there, borderaxespad's 6.94 from 160; Sagebrush's own pad without bbox_to_anchor is 8); with hspace (192, 12))
  assert.deepEqual(out.trim().split("\n"), ["304.0 336.0", "216.0 300.0", "297.1 150.9", "240.0 240.0", "152.0 128.0", "192.0 12.0"]);
});

test("negative spacing: a quiver's shaft widths are the box's signed width, as matplotlib's: an xy arrow is a dot, a uv one is mirrored through its point (wspace=-3)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for kw in ({"angles": "xy", "scale_units": "xy", "scale": 1}, {"scale": 2}):
    fig, axs = plt.subplots(1, 2, figsize=(6.4, 4.8))
    ax = axs[0]
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.quiver([.5], [.5], [.25], [.1], width=.02, **kw)
    fig.subplots_adjust(left=.5, right=.75, bottom=.25, top=.75, wspace=-3)
    s = fig._svg(background=False)
    pts = [(float(a), float(b)) for a, b in re.findall(r'([-0-9.]+) ([-0-9.]+)', re.search(r'<g><path d="([^"]*)" fill="#000000"', s).group(1))]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    tip = "%.1f %.1f" % pts[3] if len(pts) == 7 else "dot"  # (an arrow's 4th vertex is its tip)
    print(len(pts), "%.1f %.1f %.1f %.1f" % (min(xs), max(xs), min(ys), max(ys)), tip)
    plt.close(fig)
`]);
  // (matplotlib 3.11.2, the PolyCollection's vertices in the 640 x 480 figure, y from the top: a hexagonal dot 3.2
  // wide (minlength 1 shaft width, 0.02 * 160) about (240, 240); the "uv" arrow 6.73 shaft widths long, its tip at
  // (220, 248), opposite the vector (0.25, 0.1) (Sagebrush drew a 40-unit arrow and one pointing along the vector))
  assert.deepEqual(out.trim().split("\n"), ["6 238.6 241.4 238.4 241.6 dot", "7 220.0 240.6 237.6 248.0 220.0 248.0"]);
});

test("quiver with scale=0 or -0.0 and scale_units='xy': a length divided by a signed zero, as matplotlib's (an infinite arrow, or a dot where the length or the zero is negative)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for wspace in (-3, .2):
    for scale in (0, -0.0):
        fig, axs = plt.subplots(1, 2, figsize=(6.4, 4.8))
        ax = axs[0]
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
        ax.quiver([.5], [.5], [.25], [.1], angles="xy", scale_units="xy", width=.02, scale=scale)
        fig.subplots_adjust(left=.5, right=.75, bottom=.25, top=.75, wspace=wspace)
        m = re.search(r'<g><path d="([^"]*)" fill="#000000"', fig._svg(background=False))
        pts = [(float(a), float(b)) for a, b in re.findall(r'([-0-9.]+) ([-0-9.]+)', m.group(1))] if m else []
        print(wspace, scale, len(pts), "dot" if len(pts) == 6 else "%.0f %.0f" % (max(p[0] for p in pts), min(p[1] for p in pts)) if pts else "none")
        plt.close(fig)
`]);
  // (matplotlib 3.11.2's PolyCollection, y from the top: in the mirrored box scale=0 makes the negative "xy" length
  // -inf, a dot at (240, 240), and scale=-0.0 makes it +inf, an arrow capped far off to the lower right; in a positive
  // box the other way round, the arrow capped far off to the upper right. Sagebrush drew nothing in the mirrored box)
  assert.deepEqual(out.trim().split("\n"), ["-3 0 6 dot", "-3 -0.0 7 180069 239", "0.2 0 7 57919 -75743", "0.2 -0.0 6 dot"]);
});
