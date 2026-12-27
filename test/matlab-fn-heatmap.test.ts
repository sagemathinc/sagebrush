import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// heatmap (lib/_matlab_fn/graphics_heatmap.py). The expected values follow from the rules of the public pages of heatmap and
// of HeatmapChart's properties, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
function run(code: string[], figure = false): { out: string[]; svg: string } {
  const d = mkdtempSync(join(tmpdir(), "sb-heatmap-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "--figures", d, "--matlab", "-c", code.join("\n")], { cwd: d, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l && !/^(Plot: |Figure with |Saved |\(figures are )/.test(l));
    return { out, svg: figure ? readFileSync(join(d, "figure-1.svg"), "utf8") : "" };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
const err = (s: string) => `try, ${s}; disp('no error'), catch e, disp(e.message), end`;

test("heatmap: the values, their order, labels and limits", () => {
  const { out } = run([
    "h = heatmap({'a','b','c'}, [\"u\" \"v\"], int16([3 8 6; 12 5 7]), Title=\"T\");",
    "disp(class(h)); disp(class(h.ColorData)); disp(class(h.ColorDisplayData)); disp(isequal(gca, h)); disp(char(h.Title))",
    "h.XDisplayData = {'c','new','a'}; h.XDisplayLabels = {'C','N','A'};",
    "disp(mat2str(h.ColorDisplayData)); disp(h.ColorLimits)",
    "h.XDisplayData = {'a','c'}; disp(strjoin(h.XDisplayLabels', ',')); disp(size(h.XDisplayLabels)); disp(strjoin(h.XLimits, ','))",
    "h.YLimits = [\"v\" \"v\"]; disp(h.YLimits(1)); title(h, 'By title'); disp(h.Title)",
    "k = heatmap(5); disp(isvalid(h)); disp(k.XData)",
  ]);
  assert.deepEqual(out, ["matlab.graphics.chart.HeatmapChart", "int16", "double", "1", "T", "[6 NaN 3;7 NaN 12]", "3    12",
    "A,C", "2     1", "a,c", "v", "By title", "0", "{'1'}"]);
});

test("heatmap: ColorScaling's limits, without NaN and Inf", () => {
  const { out } = run([
    "h = heatmap([1 NaN Inf; 9 4 -Inf]); disp(h.ColorLimits)",
    "h.ColorScaling = 'scaledcolumns'; disp(h.ColorLimits); h.ColorScaling = 'scaledrows'; disp(h.ColorLimits)",
    // (negative values are missing; when every one is negative, -log(-v))
    "h = heatmap([-5 1 exp(2)], 'ColorScaling', 'log'); disp(h.ColorLimits)",
    "h = heatmap(-[1 exp(3)], 'ColorScaling', 'log'); disp(h.ColorLimits)",
    "h.ColorLimits = [-2 5]; disp(h.ColorLimits)",
  ]);
  assert.deepEqual(out, ["1     9", "0     1", "0     1", "0     2", "-3     0", "-2     5"]);
});

test("heatmap: the picture: a value in each cell, the first row on top, labels, title, colorbar and missing data", () => {
  const code = "h = heatmap({'left','right'}, {'top','bottom'}, [1.5 NaN; 2.25 1e6], 'Colormap', [1 0 0; 0 0 1], 'MissingDataColor', 'g', 'MissingDataLabel', 'gone', 'Title', 'Cells', 'XLabel', 'across', 'YLabel', 'down');";
  const on = run([code], true).svg;
  const y = (s: string, t: string) => Number(new RegExp(`<text[^>]* y="([-\\d.]+)"[^>]*>(?:<[^>]*>)*${t}<`).exec(s)?.[1]);
  for (const t of ["left", "right", "top", "bottom", "1.5", "2.25", "1e\\+06", "gone", "Cells", "across", "down"]) assert.match(on, new RegExp(`>${t}<`), t);
  assert.ok(y(on, "1.5") < y(on, "2.25"));
  const off = run([code, "h.ColorbarVisible = 'off'; h.CellLabelColor = 'none'; h.YLimits = {'top','top'};"], true).svg;
  for (const t of ["gone", "1.5", "2.25", "bottom"]) assert.doesNotMatch(off, new RegExp(`>${t}<`), t);
});

test("heatmap: the colors: at or beyond a limit the first or last one, a constant column the middle one, NaN MissingDataColor", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import numpy as np, _matlab as m, _matlab_plot as p, _matlab_fn.graphics_heatmap as g, _graphics",
    "import matplotlib.pyplot as plt",
    "seen = []; plt._png_url = lambda px, *a: seen.append(px[:, :, :3].tolist()) or 'data:,'",
    "def show(M, **kw):",
    "    h = g.heatmap_(1, m._unmat(np.array(M, dtype=float)), *[x for k, v in kw.items() for x in (m.Char(k), v)])",
    "    p.render(h.figure()); print([[''.join('%x' % (c // 17) for c in q) for q in row] for row in seen.pop()])",
    "rgb = m._unmat(np.array([[1., 0, 0], [0, 1, 0], [0, 0, 1]]))",
    "nan, inf = float('nan'), float('inf')",
    "show([[0, 1, 2, 3], [nan, inf, -inf, 1.4]], Colormap=rgb, MissingDataColor=m.Char('w'))",
    "show([[0, 1, 2, 3]], Colormap=rgb, ColorLimits=m._unmat(np.array([[1., 1.5]])))",
    "show([[5, 1, 0], [5, 3, 100]], Colormap=rgb, ColorScaling=m.Char('scaledcolumns'))",
    "show([[1, 10, 100, 0, -4]], Colormap=rgb, ColorScaling=m.Char('log'), MissingDataColor=m.Char('k'))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), [
    "[['f00', '0f0', '00f', '00f'], ['fff', '00f', 'f00', '0f0']]",
    "[['f00', 'f00', '00f', '00f']]",
    "[['0f0', 'f00', 'f00'], ['0f0', '00f', '00f']]",
    "[['f00', '0f0', '00f', 'f00', '000']]",
  ]);
});

test("heatmap: its place: tiles, the axes it replaces, and what replaces it", () => {
  const { out } = run([
    "tiledlayout(2,1); nexttile; a = heatmap(magic(3)); nexttile; b = heatmap(magic(4), Colormap=gray(2)); disp([isvalid(a) isvalid(b) size(b.Colormap)])",
    "nexttile(1); p = plot(1:3); disp([isvalid(a) isvalid(b)]); disp(class(gca)); disp(numel(findobj('Type','line')))",
    "f = figure; plot(1:3); hold on", err("heatmap(1:3)"), "disp(class(gca))",
    "g = figure; h = heatmap(f.Number * [1 2]);", err("hold on"), err("plot(h, 1:3)"), err("text(1, 1, 'x')"), "z = peaks(5); disp(isvalid(h)); close(g); disp(isvalid(h))",
  ]);
  assert.deepEqual(out, ["1     1     2     3", "0   1", "matlab.graphics.axis.Axes", "1",
    "heatmap: the current axes has hold on, and a heatmap chart can't be combined with other graphics.", "matlab.graphics.axis.Axes",
    "hold is not supported by a heatmap chart.", "plot: a heatmap chart can't be combined with other graphics.", "text: a heatmap chart can't be combined with other graphics.", "1", "0"]);
});

test("heatmap: refused in words, the axes before it kept", () => {
  const { out } = run([
    "p = plot(1:3);",
    ...["heatmap()", "heatmap([])", "heatmap([1 2; 3 4] > 2)", "heatmap(1i)", "heatmap(ones(2,2,2))", "heatmap(1, [4 5])", "heatmap({'a'}, 1, [4 5])",
      "heatmap({'a','a'}, 1, [4 5])", "heatmap(1:2, 'Colour', 1)", "heatmap(1:2, 'ColorLimits', [2 1])", "heatmap(1:2, 'XDisplayLabels', {'a\\zz','b'})",
      "heatmap(1:2, 'ColorDisplayData', 1:2)", "heatmap(1:2, 'ColorMethod', 'mean')", "heatmap(1:2, 'XLimits', {'2','1'})"].map(err),
    "disp(isvalid(p))",
  ]);
  assert.equal(out.length, 15);
  assert.ok(!out.includes("no error"), out.join("\n"));
  assert.equal(out[14], "1");
});
