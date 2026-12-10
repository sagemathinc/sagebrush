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

test("negative spacing with a fixed aspect: the signed box shrunk to the data's shape as matplotlib's apply_aspect does, its transAxes text and lines where matplotlib draws them (#4589)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
for ws, hs in ((-3, -3), (-3, .2), (.2, -3)):
    fig, axs = plt.subplots(2, 2, figsize=(6.4, 4.8))
    ax = axs[0][0]
    ax.set_xlim(0, 2)
    ax.set_ylim(0, 1)
    ax.set_aspect("equal")
    ax.plot([0, 2], [0, .5], color="#123456")
    ax.text(.25, .75, "T", transform=ax.transAxes)
    fig.subplots_adjust(left=.35, bottom=.35, right=.65, top=.65, wspace=ws, hspace=hs)
    s = fig._svg(background=False)
    line = re.findall(r'<path d="M([-0-9.]+) ([-0-9.]+)L([-0-9.]+) ([-0-9.]+)" fill="none" stroke="#123456"', s)
    text = re.findall(r'<text x="([-0-9.]+)" y="([-0-9.]+)"[^>]*>T</text>', s)
    print(" ".join("%.1f" % float(v) for v in line[0]), "|", " ".join("%.1f" % float(v) for v in text[0]))
    plt.close(fig)
`]);
  // (matplotlib 3.11.2, transData and transAxes in the 640 x 480 figure, y from the top; the box's negative width
  // or height kept, and the other side grown or shrunk by the signed shrink, not the span's)
  assert.deepEqual(out.trim().split("\n"), [
    "272.0 24.0 -16.0 96.0 | 200.0 132.0",
    "224.0 152.7 32.0 200.7 | 176.0 224.7",
    "411.6 24.0 123.6 96.0 | 339.6 132.0",
  ]);
});

test("a line with an end far off the canvas, as a negative box's signed aspect can put it, keeps its direction: clipped to the drawing's limits, not each coordinate clamped (#4589)", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, axs = plt.subplots(1, 2, figsize=(6.4, 4.8))
ax = axs[0]
ax.set_xlim(0, 1)
ax.set_ylim(0, 1600)
ax.set_aspect("equal")
ax.plot([0, .6], [0, 960], color="#123456")
fig.subplots_adjust(left=.35, bottom=.35, right=.65, top=.65, wspace=-3)
s = fig._svg(background=False)
print(re.findall(r'<path d="([^"]*)" fill="none" stroke="#123456"', s)[0])
`]);
  // (matplotlib 3.11.2's transData puts the line's ends at (224, -153360) and (108.8, 30960) px from the top-left; the
  // segment where it crosses y = -100000 starts at x 190.65, and it crosses the figure's middle row, y 240, at x 128)
  assert.equal(out.trim(), "M190.65 -100000L108.8 30960");
});
