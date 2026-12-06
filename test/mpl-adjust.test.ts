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

test("a shared axis's ticks are counted in the box of the Axes the others joined, as matplotlib's one shared locator: mixed grids, with and without negative spacing", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
for a, b, axis, lim, adjust in ((211, 224, "x", 7, None), (121, 224, "y", 7, None), (211, 224, "x", 100, {"left": .35, "right": .65, "wspace": -3}), (224, 211, "x", 7, None)):
    fig = plt.figure(figsize=(6.4, 4.8))
    lead, other = fig.add_subplot(a), fig.add_subplot(b)
    getattr(other, "share" + axis)(lead)
    for ax in (lead, other):
        ax.plot([0, lim], [0, lim])
        ax.set_xlim(0, lim)
        ax.set_ylim(0, lim)
    if adjust:
        fig.subplots_adjust(**adjust)
    g = "get_%sticks" % axis
    print([int(t) for t in getattr(lead, g)()], [int(t) for t in getattr(other, g)()])
    plt.close(fig)
`]);
  // (matplotlib 3.11.2: both Axes get the ticks of the one the other joined, its size deciding how many)
  assert.deepEqual(out.trim().split("\n"), [
    "[0, 1, 2, 3, 4, 5, 6, 7] [0, 1, 2, 3, 4, 5, 6, 7]",
    "[0, 1, 2, 3, 4, 5, 6, 7] [0, 1, 2, 3, 4, 5, 6, 7]",
    "[0, 25, 50, 75, 100] [0, 25, 50, 75, 100]",
    "[0, 2, 4, 6, 8] [0, 2, 4, 6, 8]",
  ]);
});

test("a shared axis's tick space is the one its locator came from when it joined: crossed sharing, a later join, the lead's label size, a log axis", () => {
  const out = run(["-c", `
import math, matplotlib.pyplot as plt
T = lambda v: [round(float(t), 6) for t in v]
fig, (a, b) = plt.subplots(1, 2)
a.sharex(b)
b.sharey(a)
print("cross", T(a.get_xticks()), T(b.get_yticks()))
plt.close(fig)
fig = plt.figure(figsize=(6.4, 4.8))
a, b, c = fig.add_subplot(221), fig.add_subplot(224), fig.add_subplot(212)
a.sharex(b)
b.sharex(c)
c.set_xlim(0, 7)
print("later", T(a.get_xticks()), T(b.get_xticks()), T(c.get_xticks()))
plt.close(fig)
fig, (a, b) = plt.subplots(2, 1)
b.sharex(a)
a.set_xlim(0, 7)
a.tick_params(axis="y", labelsize=36)
print("labelsize", T(b.get_xticks()))
plt.close(fig)
fig = plt.figure(figsize=(6.4, 4.8))
a, b = fig.add_subplot(211), fig.add_subplot(224)
b.sharex(a)
b.set_xscale("log")
b.set_xlim(1, 1e12)
print("log", [round(math.log10(t)) for t in a.get_xticks()], [round(math.log10(t)) for t in b.get_xticks()])
plt.close(fig)
`]);
  // (matplotlib 3.11.2: a joins b's locator, which b keeps after b joins c; the follower's labels' size is its own)
  assert.deepEqual(out.trim().split("\n"), [
    "cross [0.0, 0.2, 0.4, 0.6, 0.8, 1.0] [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]",
    "later [0.0, 2.0, 4.0, 6.0, 8.0] [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0] [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]",
    "labelsize [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]",
    "log [-2, 0, 2, 4, 6, 8, 10, 12, 14] [-2, 0, 2, 4, 6, 8, 10, 12, 14]",
  ]);
});
