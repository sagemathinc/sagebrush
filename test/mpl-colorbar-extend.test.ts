import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's extend= (test/mpl_colorbar_extend_cases.py), against what Matplotlib 3.11.1 printed for the same program
// (CPython 3.14.10, NumPy 2.5.1): cb.extend, the colorbar Axes' position once drawn, the error for an unknown value.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "neither ['neither', [0.7838, 0.11, 0.0289, 0.77]]\nboth, LogNorm ['both', [0.7838, 0.145, 0.0289, 0.7]]\nmin ['min', [0.7838, 0.1467, 0.0289, 0.7333]]\nmax ['max', [0.7838, 0.11, 0.0289, 0.7333]]\nmax, horizontal ['max', [0.125, 0.1738, 0.7381, 0.0517]]\nboth, top ['both', [0.1602, 0.7645, 0.7045, 0.0517]]\nboth, left ['both', [0.2124, 0.145, 0.0289, 0.7]]\nunknown \"ValueError: 'bogus' is not a valid value for extend. Supported values are 'neither', 'both', 'min', 'max'\"\ncontourf extend=both ['both', [0.7838, 0.145, 0.0289, 0.7]]\ncontourf extend=min, colorbar extend=neither ['min', [0.7838, 0.1467, 0.0289, 0.7333]]\ncontourf's extend 'max'\n";

test("a colorbar's extend= is Matplotlib's: cb.extend, its Axes shortened for each extension", () => {
  assert.equal(run([TEST + "mpl_colorbar_extend_cases.py"]), expected);
});

test("a colorbar's extension triangles are drawn where Matplotlib draws them, in the colormap's end colors", () => {
  // (Matplotlib's cb._extend_patches: three vertices each, in px from the top left, and the face color)
  const want: Record<string, [number[][], string][]> = {
    "max horizontal": [[[[552.4, 396.6], [576.0, 384.2], [552.4, 371.8]], "#fde725"]],
    "both top": [[[[102.5, 113.0], [80.0, 100.6], [102.5, 88.2]], "#440154"], [[[553.5, 113.0], [576.0, 100.6], [553.5, 88.2]], "#fde725"]],
    "both left": [[[[135.9, 410.4], [145.2, 427.2], [154.4, 410.4]], "#440154"], [[[135.9, 74.4], [145.2, 57.6], [154.4, 74.4]], "#fde725"]],
  };
  const out = run(["-c", `import matplotlib.pyplot as plt, re, json
cases = {"max horizontal": {"extend": "max", "orientation": "horizontal"}, "both top": {"extend": "both", "location": "top"},
         "both left": {"extend": "both", "location": "left"}}
res = {}
for name, kw in cases.items():
    fig, ax = plt.subplots()
    fig.colorbar(ax.imshow([[0, 10]]), **kw)
    res[name] = [[[[float(v) for v in xy.split()] for xy in d.split("L")], c] for d, c in re.findall(r'<path d="M([\\d. ]+L[\\d. ]+L[\\d. ]+)Z" fill="(#[0-9a-f]{6})"/>', fig._svg())]
    plt.close(fig)
print(json.dumps(res))`]);
  const got = JSON.parse(out) as Record<string, [number[][], string][]>;
  for (const [name, tips] of Object.entries(want)) {
    assert.equal(got[name].length, tips.length, name);
    tips.forEach(([pts, color], i) => {
      assert.equal(got[name][i][1], color, name);
      pts.forEach((p, j) => p.forEach((v, k) => assert.ok(Math.abs(got[name][i][0][j][k] - v) <= 0.2, `${name} ${got[name][i][0][j]} vs ${p}`)));
    });
  }
});
