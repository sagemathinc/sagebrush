import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's legends (test/mpl_legend_state_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): a refused legend() call changing nothing, the Legend object, patch handles; and drawn, a
// swatch keeping its artist's color from when the legend was made, and loc='best' avoiding the data.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("legends as matplotlib's: refused calls, the Legend object and its texts, patch handles (test/mpl_legend_state_cases.py)", () => {
  assert.equal(run([TEST + "mpl_legend_state_cases.py"]), oracle["mpl_legend_state_cases.py"]);
});

test("a legend's swatch keeps the color its artist had when the legend was made, as matplotlib's", () => {
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
l, = ax.plot([0, 1], color="blue", label="a")
ax.legend()
l.set_color("red")
s = fig._svg()
print(re.findall(r'<path d="[^"]*h22" stroke="([^"]+)"', s[s.index('class="sb-legend"'):]))`]);
  assert.equal(out, "['blue']\n");
});

test("loc='best' puts the legend where it covers the least data, as matplotlib's", () => {
  // (matplotlib 3.11.2: upper left, upper right, upper left)
  const out = run(["-c", `import re
import matplotlib.pyplot as plt
for xs, ys, lim in (([.85, 1], [.9, 1], True), ([0, 1], [1, 0], False), ([0, 1], [0, 1], False)):
    fig, ax = plt.subplots()
    if lim:
        ax.set_xlim(0, 1); ax.set_ylim(0, 1)
    ax.plot(xs, ys, label="L")
    ax.legend(loc="best")
    s = fig._svg()
    x, y, w, h = (float(v) for v in re.search(r'class="sb-legend"><rect x="([-\\d.]+)" y="([-\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"', s).groups())
    L, T, W, H = (float(v) for v in re.search(r'<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)" fill="none"', s).groups())
    print(("upper" if y < T + H / 3 else "lower" if y + h > T + 2 * H / 3 else "center"), ("left" if x < L + W / 3 else "right" if x + w > L + 2 * W / 3 else "center"))
    plt.close(fig)`]);
  assert.equal(out, "upper left\nupper right\nupper left\n");
});
