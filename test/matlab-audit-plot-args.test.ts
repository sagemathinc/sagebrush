import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Classes declared in arguments blocks, histogram's normalizations, and matrices given to scatter, scatter3 and errorbar
// (audits B4348, item 12, and B6080, items 10, 11, 13, 14 and 20). Expected: MathWorks' pages of arguments, Implicit
// Class Conversion, histogram, Histogram Properties, scatter, scatter3 and errorbar, their formulas worked out by hand.

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], files: Record<string, string> = {}, dir = mkdtempSync(join(tmpdir(), "sb-plotargs-"))) {
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim().split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter((l) => !/^Plot:|^Saved |^\(figures/.test(l));
}

const declared = (name: string, cls: string, body = "r = x;") => `function r = ${name}(x)\narguments\n x ${cls}\nend\n${body}\nend`;
const attempt = (code: string) => `try, ${code} catch q, disp(q.message), end`;

test("a class declared in an arguments block converts the value or refuses it", () => {
  const files = {
    "CA.m": "classdef CA\n properties\n  v = 0\n end\n methods\n  function o = CA(x)\n   if ischar(x), error('no text'), end\n"
      + "   if isa(x, 'CB'), o.v = x.w; else, o.v = x; end\n  end\n end\nend\n",
    "CB.m": "classdef CB\n properties\n  w\n end\n methods\n  function o = CB(x), o.w = x; end\n end\nend\n",
  };
  assert.deepEqual(run([
    "a = CA(5); r = fa(a); disp(r.v), r = fa(CB(3)); disp(class(r)), disp(r.v), r = fa(7); disp(class(r)), disp(r.v)",
    attempt("fa('x');"),
    "disp(fd(\"123\") + 1), disp(class(fs([\"1.5\" \"2\"]))), disp(class(ft(\"2020-01-02\"))), disp(class(ft(datetime(2020, 1, 2))))",
    attempt("fm(3);"),
    declared("fa", "CA"), declared("fd", "double"), declared("fs", "single"), declared("ft", "datetime"), declared("fm", "NoSuchClass"),
  ], files), [
    "5", "CA", "3", "CA", "7", "Invalid argument at position 1. Value must be of type CA or be convertible to CA.",
    "124", "single", "datetime", "datetime", "Unrecognized function or variable 'NoSuchClass'.",
  ]);
});

test("histogram's and histcounts' normalizations, and the values after a change of the histogram", () => {
  // counts 1, 5, 1 of 8 values (one NaN), in bins 2, 2 and 4 wide
  const wanted: [string, number[]][] = [
    ["count", [1, 5, 1]], ["probability", [1 / 8, 5 / 8, 1 / 8]], ["percentage", [12.5, 62.5, 12.5]], ["countdensity", [0.5, 2.5, 0.25]],
    ["cumcount", [1, 6, 7]], ["pdf", [1 / 16, 5 / 16, 1 / 32]], ["cdf", [1 / 8, 6 / 8, 7 / 8]],
  ];
  const out = run([
    "x = [1 2 2 3 3 3 7 NaN]; e = [0 2 4 8];",
    ...wanted.map(([n]) => `hold off, g = histogram(x, e); hold on, h = histogram(x, e, 'Normalization', '${n}'); g.Normalization = '${n}'; `
      + `fprintf('%.17g ', h.Values, histcounts(x, e, 'Normalization', '${n}'), g.Values); fprintf('\\n')`),
    "h = histogram(x, e); h.Data = [1 1 5]; disp(h.Values), h.NumBins = 4; disp(h.BinEdges), disp(h.Values)",
    "h.BinWidth = 4; disp(h.Values), h.BinEdges = [0 5 6]; disp(h.Values), disp([h.NumBins h.BinWidth])",
    "h = histogram(x, 'BinLimits', [0 8], 'NumBins', 4); disp(h.Values)",
    attempt("h.Values = [1 2];"), attempt("histogram(x, e, 'Normalization', 'pct');"), attempt("h.Normalization = 'pct';"),
  ]);
  wanted.forEach(([, v], k) => assert.deepEqual(out[k].split(" ").map(Number), [...v, ...v, ...v]));
  assert.deepEqual(out.slice(wanted.length), [
    "2 0 1", "0 2 4 6 8", "2 0 1 0", "2 1", "2 1", "2 5", "1 5 0 1",
    "Unable to set the 'Values' property of class 'Histogram' because it is read-only.",
    "Invalid 'Normalization' value 'pct'.", "Invalid 'Normalization' value 'pct'.",
  ]);
});

test("scatter, scatter3 and errorbar draw a series for each column of a matrix", () => {
  const show = (...p: string[]) => "disp(numel(s)), " + p.map((q) => `disp(s(2).${q})`).join(", ");
  assert.deepEqual(run([
    "y = [1 6; 3 8; 2 7; 4 9]; s = scatter(1:4, y); " + show("XData", "YData"),
    "s = scatter(y', 1:4); " + show("XData", "YData"),
    "s = scatter(1:4, y, [80 150 50 700]); " + show("SizeData"),
    "s = scatter(1:4, y, 10 * y, [1 0 0; 0.5 0 1]); " + show("SizeData", "CData"),
    "s = scatter(1:4, [1 3 2 4], 10 * y); " + show("YData", "SizeData"),
    "s = scatter(magic(3), magic(3)'); " + show("XData", "YData"),
    "s = scatter(1:4, y, 100, 'r', 'x'); " + show("SizeData", "CData", "Marker"),
    attempt("scatter(1:4, y, [], 1:4)"), attempt("scatter(1:4, 1:3)"),
    "s = scatter3(1:4, [4 5 6 7; 8 9 10 11], [10 11 12 13; 14 15 16 17]); " + show("XData", "YData", "ZData"),
  ]), [
    "2", "1 2 3 4", "6 8 7 9", "2", "6 8 7 9", "1 2 3 4", "2", "80 150 50 700", "2", "60 80 70 90", "0.5000 0 1.0000",
    "2", "1 3 2 4", "60 80 70 90", "3", "1 5 9", "3 5 7", "2", "100", "1 0 0", "x",
    "The color of several sets of points must be a color name, an RGB triplet, or a matrix with an RGB triplet for each set.",
    "Vectors must be the same length.", "2", "1 2 3 4", "8 9 10 11", "14 15 16 17",
  ]);
  assert.deepEqual(run([
    "y = [1 2 3; 6 7 8]; s = errorbar(0:2, y, [0.5 1 2]); " + show("XData", "YData", "YNegativeDelta", "YPositiveDelta"),
    "s = errorbar(y, y / 2); " + show("XData", "YData", "YPositiveDelta"),
    "s = errorbar(0:2, y, [0.5 1 2]', [], 'horizontal', 'LineWidth', 2); " + show("XNegativeDelta") + ", disp([numel(s(2).XPositiveDelta) numel(s(2).YNegativeDelta) s(2).LineWidth])",
    "s = errorbar(1:3, 4:6, 1:3, 's', 'both'); disp(numel(s)), disp(s.Marker), disp(s.XNegativeDelta), disp(s.YNegativeDelta)",
    attempt("errorbar(1:3, 4:6, 1:2)"),
  ]), [
    "2", "0 1 2", "6 7 8", "0.5000 1.0000 2.0000", "0.5000 1.0000 2.0000", "3", "1 2", "2 7", "1.0000 3.5000",
    "2", "0.5000 1.0000 2.0000", "0 0 2", "1", "s", "1 2 3", "1 2 3", "Vectors must be the same length.",
  ]);
});

test("errorbar uses a scalar length at every point of every series, including the axis limits", () => {
  assert.deepEqual(run([
    "s = errorbar(1:3, [2 4 3], 0.5); axis tight; disp(2*ylim), disp(2*s.YNegativeDelta), disp(2*s.YPositiveDelta)",
    "y = [1 2 3; 6 7 8]; s = errorbar(1:3, y, 2, [3 4 5]); disp(numel(s)), disp(s(2).YNegativeDelta), disp(s(2).YPositiveDelta)",
    "s = errorbar(1:3, y, 2, 3, 'horizontal'); axis tight; disp(xlim), disp(s(1).XNegativeDelta), disp(s(2).XPositiveDelta)",
    "s = errorbar(1:3, y, 1, 2, 3, 4); disp([s(2).YNegativeDelta s(2).YPositiveDelta s(2).XNegativeDelta s(2).XPositiveDelta])",
    "s = errorbar(y, 2); disp(numel(s)), disp(s(3).XData), disp(s(3).YPositiveDelta)",
  ]), ["3 9", "1", "1", "2", "2", "3 4 5", "-1 6", "2", "3", "1 2 3 4", "3", "1 2", "2"]);
});

test("a histogram's properties: what is refused changes nothing, a part assigned sets the whole, the last bin option counts", () => {
  const h = "h = histogram(1:3, [0 2 4]);";
  const all = "disp(h.Data), disp(h.BinEdges), disp(h.Values), disp(h.Normalization)";
  assert.deepEqual(run([
    `${h} h.Data(1) = 3; disp(h.Values), ${h} h.BinEdges(2) = 3; disp(h.Values), d = h.Data; d(1) = 9; disp(h.Data)`,
    h, ...["h.Values(2) = 99;", "h.Data = {1, 2};", "h.Data(1) = 1i;", "h.Normalization = 'bad';", "h.BinEdges = [0 2; 1 4];", "h.BinEdges(1) = 9;",
      "h.BinWidth = [1 2];", "h.BinWidth = 1e-9;", "h.NumBins = 1.5;", "h.BinMethod = 'auto';", "h.BinLimits = [0 1];", "h.Wrong(2) = 1;"].map((c) => `try, ${c} disp('taken'), catch, end`), all,
    "disp(h.BinLimits), disp(h.BinMethod), disp(h.BinCounts)",
    "h = histogram(1:3, 'BinLimits', [0 4], 'NumBins', 4, 'BinWidth', 1, 'NumBins', 2); disp(h.Values), disp(h.BinLimits)",
    "h = histogram(1:3, 'BinMethod', 'integers'); disp(h.BinMethod), h.NumBins = 3; disp(h.BinMethod), disp(h.BinEdges)",
    "h = histogram(1:3, [-Inf 2 Inf]); disp(h.Values)", "try, h.NumBins = 3; catch, end, try, h.BinWidth = 1; catch, end, disp(h.BinEdges)",
    "set(groot, 'DefaultHistogramNormalization', 'count'); h = histogram([0 1 2 3], [0 2 4]); disp(h.Values)",
    "set(groot, 'DefaultHistogramNormalization', 'probability'); h = histogram([0 1 2 3], [0 2 4]); disp(h.Values)",
    "h = histogram([0 1 2 3], [0 2 4], 'Normalization', 'count'); disp(h.Values)",
  ]), ["0 3", "2 1", "1 2 3", "1 2 3", "0 2 4", "1 2", "count", "0 4", "manual", "1 2", "1 2", "0 4", "integers", "manual", "0.5000 1.5000 2.5000 3.5000",
    "1 2", "-Inf 2 Inf", "2 2", "0.5000 0.5000", "2 2"]);
});

test("empty scatter, scatter3 and errorbar are one object, and scatter's color and marker come before names and values", () => {
  assert.deepEqual(run([
    "h = scatter([], []); h.LineWidth = 2; disp([numel(h) numel(h.XData) h.LineWidth]), h = scatter3([], [], []); disp(numel(h)), h = errorbar([], []); disp(numel(h))",
    "y = [1 4; 2 5; 3 6]; s = scatter(1:3, y, 20, 'red', 'LineWidth', 2); disp(numel(s)), disp(s(2).CData), disp(s(1).LineWidth)",
    "s(1).CData(3) = 1; disp(s(1).CData), disp(s(2).CData)",
    "c = [0 1 0]; s = scatter(1:3, y, 20, 'MarkerEdgeColor', c, 'UserData', c); s(1).MarkerEdgeColor(1) = 1; s(1).UserData(1) = 5; disp(s(2).MarkerEdgeColor), disp(s(2).UserData), disp(c)",
    "p = plot(1:3, y, 'Color', c, 'UserData', c); p(1).Color(1) = 1; p(1).UserData(1) = 5; disp(p(2).Color), disp(p(2).UserData), disp(c)",
    "s = scatter(1:3, 1:3, 'x'); disp(s.Marker), s = scatter(1:3, 1:3, 30, 'g', 'd', 'filled'); disp(s.Marker), disp(s.CData)",
    "s = scatter(1:3, 1:3, 30, '#ff0000', 'MarkerEdgeColor', 'b'); disp(s.CData), disp(s.MarkerEdgeColor)", attempt("scatter(1:3, 1:3, 30, 'reddish')"),
  ]), ["1 0 2", "1", "1", "2", "1 0 0", "2", "1 0 1", "1 0 0", ...Array(6).fill("0 1 0"), "x", "d", "0 1 0", "1 0 0", "0 0 1", "Name-value arguments must come in pairs."]);
});

test("the pictures: a bar as wide as its bin, error bars as thick as LineWidth says", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-plotargs-"));
  run(["histogram([.5 1.5 2.5], [0 1 3], 'Normalization', 'countdensity'); print('d.svg')", "figure, errorbar(1:3, 1:3, [1 1 1]); print('a.svg')",
    "figure, errorbar(1:3, 1:3, [1 1 1], 'LineWidth', 4); print('b.svg')"], {}, dir);
  const svg = (f: string) => readFileSync(join(dir, f), "utf8");
  // (rectangles with a black edge: the bars; the second starts where the first ends)
  const bars = [...svg("d.svg").matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"[^>]*stroke="#000000"/g)].map((m) => m.slice(1).map(Number));
  assert.equal(bars.length, 2);
  assert.ok(Math.abs(bars[1][1] - 2 * bars[0][1]) < 0.05 && Math.abs(bars[0][0] + bars[0][1] - bars[1][0]) < 0.05 && bars[0][2] === bars[1][2], JSON.stringify(bars));
  const widths = (f: string) => [...svg(f).matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1])).sort((a, b) => b - a).slice(0, 2);
  const [thin, thick] = [widths("a.svg"), widths("b.svg")];
  assert.ok(thin[0] < 1.6 && thick[1] - 1.2 >= 3.4, JSON.stringify([thin, thick]));
});
