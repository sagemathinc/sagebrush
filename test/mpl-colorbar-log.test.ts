import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A log norm's colorbar (test/mpl_colorbar_log_cases.py), against what Matplotlib 3.11.1 printed for the same program
// (CPython 3.14.10, NumPy 2.5.1): its long axis log, its ticks and labels at decades, for an image and a 3-D surface.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "LogNorm(1, 1000) ['log', [0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], [1.0, 1000.0], ['$\\\\mathdefault{10^{-1}}$', '$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$', '$\\\\mathdefault{10^{2}}$', '$\\\\mathdefault{10^{3}}$', '$\\\\mathdefault{10^{4}}$']]\nLogNorm autoscaled ['log', [1.0, 10.0, 100.0], [3.0, 50.0], ['$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$', '$\\\\mathdefault{10^{2}}$']]\nnorm='log' ['log', [1.0, 10.0, 100.0], [3.0, 50.0], ['$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$', '$\\\\mathdefault{10^{2}}$']]\nLogNorm(0.01, 5) ['log', [0.001, 0.01, 0.1, 1.0, 10.0], [0.01, 5.0], ['$\\\\mathdefault{10^{-3}}$', '$\\\\mathdefault{10^{-2}}$', '$\\\\mathdefault{10^{-1}}$', '$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$']]\nlinear ['linear', [0.0, 200.0, 400.0, 600.0, 800.0, 1000.0], [1.0, 1000.0], ['0', '200', '400', '600', '800', '1000']]\nthe image's norm 'LogNorm'\n3-D surface LogNorm(1, 1000) ['log', [0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], [1.0, 1000.0], ['$\\\\mathdefault{10^{-1}}$', '$\\\\mathdefault{10^{0}}$', '$\\\\mathdefault{10^{1}}$', '$\\\\mathdefault{10^{2}}$', '$\\\\mathdefault{10^{3}}$', '$\\\\mathdefault{10^{4}}$']]\none value 0.01, saved ['log', [0.009, 0.011]]\none value 10, saved ['log', [9.0, 11.0]]\nno positive value 'ValueError: Invalid vmin or vmax'\nno value 'ValueError: Invalid vmin or vmax'\nboundaries, proportional ['linear', [1.0, 1000.0]]\na log bar's cax reused for a linear one 'linear'\nim.norm replaced [(2.0, 200.0), [2.0, 200.0]]\n3-D surface norm='log' (vmin, vmax dropped) ['log', [105.625, 600.625]]\nan unscaled LogNorm's ScalarMappable 'ValueError: Invalid vmin or vmax'\nhorizontal: log along x, the short axis linear ['log', 'linear', [0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], [1.0, 1000.0], []]\nlocation='top': log along x ['log', 'linear', [0.1, 1.0, 10.0, 100.0, 1000.0, 10000.0], [1.0, 1000.0], []]\n";

test("a log norm's colorbar is log, ticked at decades, as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_colorbar_log_cases.py"]), expected);
});

test("a log norm's colorbar draws its decades equally spaced, 10^0 at the bottom and 10^3 at the top", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
from matplotlib.colors import LogNorm
fig, ax = plt.subplots()
fig.colorbar(ax.imshow(np.array([[1, 10], [100, 1000]]), norm=LogNorm(1, 1000)))
svg = fig._svg()
bar = [float(v) for v in re.findall(r'(?:y|height)="([^"]*)"', re.findall(r"<image[^>]*>", svg)[1])[:2]]
ys = {int(e): float(y) for y, e in re.findall(r'<text x="[^"]*" y="([^"]*)" text-anchor="start"[^>]*>10<tspan[^>]*>(\\d)</tspan>', svg)}
gaps = [round(ys[e] - ys[e + 1], 2) for e in range(3)]
print(sorted(ys), len(set(gaps)) == 1, abs(ys[0] - (bar[0] + bar[1])) < 0.01, abs(ys[3] - bar[0]) < 0.01)`]);
  assert.equal(out, "[0, 1, 2, 3] True True True\n");
});
