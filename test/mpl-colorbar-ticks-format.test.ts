import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's ticks= and format= and its minor tick setters (test/mpl_colorbar_ticks_format_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "ticks=[0,5,10] [[0.0, 5.0, 10.0], ['0', '5', '10']]\nticks + format %.2f horizontal [[1.0, 3.0], ['1.00', '3.00']]\nformat %.1f auto [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0.0', '2.0', '4.0', '6.0', '8.0', '10.0']]\nformat {x:.0f} auto [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0 u', '2 u', '4 u', '6 u', '8 u', '10 u']]\nformat %.1f negative [[-10.0, -7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5, 10.0], ['-10.0', '-7.5', '-5.0', '-2.5', '0.0', '2.5', '5.0', '7.5', '10.0']]\nformat {x:.1f} negative [[-10.0, -7.5, -5.0, -2.5, 0.0, 2.5, 5.0, 7.5, 10.0], ['−10.0', '−7.5', '−5.0', '−2.5', '0.0', '2.5', '5.0', '7.5', '10.0']]\nticks LogNorm [[2.0, 20.0, 200.0], ['', '', '']]\nformat LogNorm [[0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], ['0.1', '1', '10', '100', '1000', '10000']]\nticks=None [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0', '2', '4', '6', '8', '10']]\nformat=None [[0.0, 2.0, 4.0, 6.0, 8.0, 10.0], ['0', '2', '4', '6', '8', '10']]\nminor setters [[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], [0.25, 1.25], ['lo', 'hi']]\nformat then set_ticks ['1.0', '2.0']\nticks beyond the limits, format T%g [[0.0, 10.0], [-5.0, 5.0, 15.0], ['T-5', 'T5', 'T15']]\nLogNorm ticks with 0, saved [[1.0, 100.0], [0.0, 1.0, 10.0, 100.0], ['$\\\\mathdefault{0}$', '$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$', '$\\\\mathdefault{10^{2}}$']]\ninteger ticks, format {x:d} [[0.0, 5.0, 10.0], ['0', '5', '10']]\ninteger ticks, format %s [[0.0, 5.0, 10.0], ['0', '5', '10']]\nformat {x:d} then set_ticks ['0', '5', '10']\nLogNorm format T{pos}:{x:g} [[0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], ['T0:0.1', 'T1:1', 'T2:10', 'T3:100', 'T4:1000', 'T5:10000']]\naxes.unicode_minus False, format T{x:.1f} ['T-2.0', 'T2.0']\ncax reused, format=None ['0', '2', '4', '6', '8', '10']\ncax with labels A B C, ticks and format T%g ['T0', 'T5', 'T10']\nsharey: the other Axes' labels ['T0.0', 'T5.0', 'T10.0']\n2-D ticks \"ValueError: 'locs' must be 1D with shape (N,), but your input has shape (2, 1)\"\nset_ticks after the constructor widens the view [[-5.0, 20.0], ['−5', '5', '20']]\nset_ticks after the constructor widens the view, horizontal [[-5.0, 20.0], ['−5', '5', '20']]\nexplicit labels kept when the ticks move ['mid', '', 'lo']\ncax reused after fixed ticks and a format [['0', '2', '4', '6', '8', '10'], ['U0', 'U2', 'U4', 'U6', 'U8', 'U10']]\n";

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

test("a colorbar draws the labels Matplotlib draws: ticks beyond its limits left out, log decades formatted by position", () => {
  // (Matplotlib 3.11.1's tick labels inside the bar's limits once drawn, the same programs)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
from matplotlib.colors import LogNorm
def drawn(data, figsize=None, **kw):
    fig, ax = plt.subplots(figsize=figsize)
    cb = fig.colorbar(ax.imshow(data, norm=kw.pop("norm", None)), **kw)
    svg = fig._svg()
    x = cb.ax.get_position().x1 * fig.get_figwidth() * 100  # (once drawn: the bar's box as drawn)
    texts = re.findall(r'<text x="([^"]*)" y="[^"]*" text-anchor="start"[^>]*>([^<]*)<', svg)
    plt.close(fig)
    return [t for xx, t in texts if float(xx) > x]
print(drawn([[0, 10]], ticks=[-5, 5, 15], format="T%g"))
print(drawn([[1, 100]], norm=LogNorm(1, 100), ticks=[0, 1, 10, 100], format="T%g"))
print(drawn([[1, 1000]], norm=LogNorm(1, 1000), format="T{pos}:{x:g}"))
print(drawn([[0.9, 2]], norm=LogNorm(0.9, 2), format="T%g"))
print(drawn([[1e-5, 1e5]], figsize=(4, 2), norm=LogNorm(1e-5, 1e5), format="T%g"))
print(drawn([[0, 10]], ticks=[0, 5, 10], format="%.1f"))`]);
  assert.equal(out, [
    "['T5']",
    "['T1', 'T10', 'T100']",
    "['T1:1', 'T2:10', 'T3:100', 'T4:1000']",
    "['T1']",
    "['T0.0001', 'T0.01', 'T1', 'T100', 'T10000']",
    "['0.0', '5.0', '10.0']",
  ].join("\n") + "\n");
});
