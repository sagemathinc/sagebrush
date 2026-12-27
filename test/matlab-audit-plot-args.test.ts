import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Classes declared in arguments blocks, histogram's normalizations, and matrices given to scatter, scatter3 and errorbar
// (audits B4348, item 12, and B6080, items 10, 11, 13, 14 and 20). Expected: MathWorks' pages of arguments, Implicit
// Class Conversion, histogram, Histogram Properties, scatter, scatter3 and errorbar, their formulas worked out by hand.

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-plotargs-"));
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
