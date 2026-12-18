import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's label cleared with set_label(None) (test/mpl_colorbar_label_none_cases.py), against what Matplotlib
// 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): empty, not the text "None".
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "vertical set_label(None) '' ''\nhorizontal set_label(None) '' ''\nlabel=None ''\nset_label(5) '5'\n";

test("a colorbar's set_label(None) clears its label, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_label_none_cases.py"]), expected);
});

test("a colorbar's label cleared with None draws no text 'None'", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt
for orient in ("vertical", "horizontal"):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow([[0, 1], [2, 3]]), orientation=orient)
    cb.set_label("CB-LABEL")
    cb.set_label(None)
    svg = fig._svg()
    print(orient, ">None<" in svg, "CB-LABEL" in svg)
    plt.close(fig)`]);
  assert.equal(out, "vertical False False\nhorizontal False False\n");
});
