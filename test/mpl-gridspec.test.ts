import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Figures by number, add_subplot, subplots and GridSpec, as matplotlib 3.11.1's
// (test/mpl_gridspec_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json), and each Axes drawn at its position.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("plt.figure(num) finds an open figure, add_subplot makes a new Axes with its properties, and width_ratios, gridspec_kw, spans and nested grids place Axes as matplotlib's (test/mpl_gridspec_cases.py)", () => {
  assert.equal(run([TEST + "mpl_gridspec_cases.py"]), oracle["mpl_gridspec_cases.py"]);
});

test("Axes of a grid with ratios, a span and a plain subplot beside them are drawn at their positions, with a colorbar and after subplots_adjust too", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
def check(name, fig):
    s = fig._svg(background=False)
    clips = re.findall(r'<clipPath id="[^"]*"><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"', s)
    ok = len(clips) == len(fig.axes)
    for ax, c in zip(fig.axes, clips):
        b = ax.get_position()
        want = (b.x0 * 640, (1 - b.y1) * 480, b.width * 640, b.height * 480)
        ok = ok and all(abs(float(a) - w) < 0.01 for a, w in zip(c, want))
    print(name, len(clips), ok)
fig, axs = plt.subplots(2, 2, width_ratios=[3, 1], height_ratios=[1, 2])
for ax in axs.flat:
    ax.plot([0, 1], [0, 1000])
    ax.set_ylabel("y")
check("ratios", fig)
fig.subplots_adjust(left=0.3, hspace=0.6)
check("adjusted", fig)
fig = plt.figure()
for i in (3, 4, (1, 2)):
    fig.add_subplot(2, 2, i).plot([0, 1], [0, 1])
check("span", fig)
fig, axs = plt.subplots(1, 2, gridspec_kw={"width_ratios": [2, 1]})
im = axs[0].imshow([[0, 1], [2, 3]], aspect="auto")
axs[1].plot([0, 1])
fig.colorbar(im, ax=axs[0])
check("colorbar", fig)
`]);
  assert.deepEqual(out.trim().split("\n"), ["ratios 4 True", "adjusted 4 True", "span 3 True", "colorbar 3 True"]);
});
