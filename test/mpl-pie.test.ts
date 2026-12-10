import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.pie (test/mpl_pie_cases.py) against what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10,
// NumPy 2.5.1): wedge angles, centers and radii, the percentage texts drawn, the errors, the PieContainer.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "partial pie [(0.0, 90.0, (0.0, 0.0), 1.0)]\nunnormalized over 1 'ValueError: Cannot plot an unnormalized pie with sum(x) > 1'\nclockwise [(-90.0, 0.0, (0.0, 0.0), 1.0), (-360.0, -90.0, (0.0, 0.0), 1.0)]\nexploded [(0.0, 180.0, (0.0, 0.25), 1.0), (180.0, 360.0, (0.0, 0.0), 1.0)]\ntiny weights [(0.0, 180.0, (0.0, 0.0), 1.0), (180.0, 360.0, (0.0, 0.0), 1.0)]\nhuge weight [(0.0, 360.0, (0.0, 0.0), 1.0)]\nhuge start angle [(-1e+16, -9999999999999640.0, (0.0, 0.0), 1.0)]\nradius and center [(0.0, 180.0, (1.0, 1.0), 2.0), (180.0, 360.0, (1.0, 1.0), 2.0)]\nnegative \"ValueError: Wedge sizes 'x' must be non negative values\"\nall zero 'ValueError: All wedge sizes are zero'\n2-D 'ValueError: x must be 1D'\npercentages rounded ['57%', '42%']\npartial percentage ['25%']\nliteral autopct ['fixed']\nblank autopct []\nlabels ['a', 'b']\nPieContainer ['PieContainer', 2, 2, [0.3333333333333333, 0.6666666666666666], 2, 2, 2]\n";

test("Axes.pie is Matplotlib's: partial, clockwise and exploded pies, extreme weights and angles, percentages, errors", () => {
  assert.equal(run([TEST + "mpl_pie_cases.py"]), expected);
});

test("a pie's wedges are drawn as Matplotlib's: a huge start angle a whole disc, a clockwise first wedge below its center", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
def paths(fig):
    return [[tuple(float(v) for v in p.split()) for p in d.split("L")] for d in re.findall(r'<path d="M([^"Z]*)Z" fill="#[0-9a-f]{6}"', fig._svg())]
fig, ax = plt.subplots()
ax.pie([1], startangle=-1e16)
pts = paths(fig)[0][1:]
print(abs(pts[0][0] - pts[-1][0]) < 0.01 and abs(pts[0][1] - pts[-1][1]) < 0.01, len(pts) > 100)
fig, ax = plt.subplots()
ax.pie([1, 3], counterclock=False)
first = paths(fig)[0]
cy = first[0][1]
print(all(y >= cy - 0.01 for _, y in first[1:]))`]);
  // (the SVG's y grows downward: below the center is y >= the center's)
  assert.equal(out, "True True\nTrue\n");
});
