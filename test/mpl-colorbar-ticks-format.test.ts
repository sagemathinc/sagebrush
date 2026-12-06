import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's ticks= and format= and its minor tick setters (test/mpl_colorbar_ticks_format_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "ticks=[0,5,10] [[0.0, 5.0, 10.0], ['0', '5', '10']]\nticks + format %.2f horizontal [[1.0, 3.0], ['1.00', '3.00']]\nformat %.1f auto [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0.0', '2.0', '4.0', '6.0', '8.0', '10.0']]\nformat {x:.0f} auto [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0 u', '2 u', '4 u', '6 u', '8 u', '10 u']]\nformat %.1f negative [[-10.0, -7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5, 10.0], ['-10.0', '-7.5', '-5.0', '-2.5', '0.0', '2.5', '5.0', '7.5', '10.0']]\nformat {x:.1f} negative [[-10.0, -7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5, 10.0], ['−10.0', '−7.5', '−5.0', '−2.5', '0.0', '2.5', '5.0', '7.5', '10.0']]\nticks LogNorm [[2.0, 20.0, 200.0], ['', '', '']]\nformat LogNorm [[0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], ['0.1', '1', '10', '100', '1000', '10000']]\nticks=None [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0', '2', '4', '6', '8', '10']]\nformat=None [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0', '2', '4', '6', '8', '10']]\nminor setters [[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], [0.25, 1.25], ['lo', 'hi']]\nformat then set_ticks ['1.0', '2.0']\n";

test("a colorbar's ticks=, format= and minor tick setters are Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_ticks_format_cases.py"]), expected);
});

test("a colorbar draws the labels its ticks= and format= give, and minor labels beside the major ones", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
def svg(data, **kw):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(data), **kw)
    return fig, cb
fig, cb = svg([[0, 10]], ticks=[0, 5, 10])
print(re.findall(r'text-anchor="start"[^>]*>([^<]*)<', fig._svg()))
fig, cb = svg([[-10, 10]], format="{x:.1f}")
print(re.findall(r'text-anchor="start"[^>]*>([^<]*)<', fig._svg()))
fig, cb = svg([[0, 5]])
cb.set_ticks([.25, 1.25], minor=True)
cb.set_ticklabels(["lo", "hi"], minor=True)
s = fig._svg()
print(re.findall(r">(lo|hi)<", s), re.findall(r'text-anchor="start"[^>]*>([0-5])<', s))`]);
  assert.equal(out, "['0', '5', '10']\n['\u221210.0', '\u22127.5', '\u22125.0', '\u22122.5', '0.0', '2.5', '5.0', '7.5', '10.0']\n['lo', 'hi'] ['0', '1', '2', '3', '4', '5']\n");
});
