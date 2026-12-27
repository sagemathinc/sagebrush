import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_shapes.py: bar, sphere, cylinder and pie. The labels are those of pie's page, the stacked bars those of the
// picture of bar's example with negative data; the rest is geometry. How wide a group of bars is, is Sagebrush's rule.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "" && !/^(Plot: |Figure |Saved |\(figures are )/.test(l));
};
/** each line of MATLAB code is true */
const holds = (setup: string[], conditions: string[]) =>
  assert.deepEqual(run([...setup, ...conditions.map((c) => `disp(all(${c}, 'all'))`)]).map((l, i) => (l === "   1" ? "" : `${conditions[i]}: ${l}`)), conditions.map(() => ""));
/** each call is an error whose message matches */
const refuses = (cases: [string, RegExp][]) => {
  const out = run(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`));
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

test("bar: groups centred at x, stacked values up and down from the base, equal widths for uneven x, gaps for NaN", () => {
  holds(["b = bar([1 2 3], [2 3 6; 11 23 26]); figure; c = bar([1980 1990 2000], [15 20 -5; 10 -17 21; -10 5 15], 'stacked'); y = ylim;",
    "figure; h = barh([4 5; 6 7]);", "figure; one = bar(2020, [1 2 3]);"], [
    "numel(b) == 2 && isequal(b(1).YData(:)', [2 3 6])", "abs((b(1).XEndPoints + b(2).XEndPoints)/2 - [1 2 3]) < 1e-12", "isequal(b(2).YEndPoints(:)', [11 23 26])",
    // (0.1 + 0.1/2 of the spacing is blank, and the two bars take 0.8 of equal slots)
    "abs(b(2).XEndPoints - b(1).XEndPoints - 0.85/1.8) < 1e-12",
    "isequal(c(1).YEndPoints(:)', [15 10 -10]) && isequal(c(2).YEndPoints(:)', [35 -17 5]) && isequal(c(3).YEndPoints(:)', [-5 31 20])",
    "y(1) <= -17 && y(2) >= 35", "numel(h) == 2", "numel(one) == 3 && abs(one(2).XEndPoints - 2020) < 1e-9"]);
  // (the layout's word before name-value pairs, which were lost together with their values)
  holds(["b = bar([1 2; 3 4], 'stacked', 'FaceColor', 'r', 'BarWidth', .6);"], ["isequal(b(2).YEndPoints(:)', [3 7])", "isequal(b(1).FaceColor, [1 0 0]) && b(2).BarWidth == .6"]);
  refuses([["bar([1 1], [2 3])", /unique/], ["bar([1 2], 1.5)", /width/], ["bar([1 Inf 3])", /finite/], ["bar([1 2; 3 4], 'stacked', 'BaseValue', 1)", /not supported/]]);
});

test("sphere and cylinder: sizes, exact poles and seams, rows upwards, columns from the positive x axis", () => {
  holds(["[x, y, z] = sphere(8); [u, v, w] = cylinder([1 2 0], 4); [p, q, r] = cylinder; [a, b, c] = sphere;"], [
    "isequal(size(a), [21 21]) && isequal(size(p), [2 21])", "abs(x.^2 + y.^2 + z.^2 - 1) < 1e-15", "isequal(x(:, 1), x(:, end)) && isequal(y(:, 1), y(:, end))",
    "isequal(z(1, :), -ones(1, 9)) && isequal(z(end, :), ones(1, 9))", "all(x([1 end], :) == 0) & all(y([1 end], :) == 0)", "x(5, 1) == 1 && y(5, 3) == 1",
    "isequal(u, [1 0 -1 0 1; 2 0 -2 0 2; 0 0 0 0 0])", "isequal(v, [0 1 0 -1 0; 0 2 0 -2 0; 0 0 0 0 0])", "isequal(w(:, 1), [0; 0.5; 1])", "isequal(r(:, 1), [0; 1])"]);
  refuses([["sphere(0)", /positive whole/], ["sphere(2.5)", /positive whole/], ["cylinder([1 -1])", /negative radii/], ["cylinder(1, 0)", /positive whole/], ["sphere('a')", /numeric/]]);
});

test("pie: the page's labels, a partial pie, offset slices, formats and names", () => {
  const labels = (call: string) => `figure; ${call}; t = findobj(gca, 'Type', 'text'); s = arrayfun(@(k) t(k).String, numel(t):-1:1, 'UniformOutput', false); disp(strjoin(s, ' '))`;
  assert.deepEqual(run([labels("pie([.19 .22 .41])"), labels("pie([1 3 .5 2.5 2], [0 1 0 1 0])"), "p = findobj(gca, 'Type', 'patch'); disp([max(abs(p(end-1).XData)) > 1, max(abs(p(end).XData)) <= 1])",
    labels("pie([1/3 2/3], '%.3f%%')"), labels("pie([1 2 3], {'Taxes', 'Expenses', 'Profit'})"), labels("pie([1 2; 3 4])"), labels("pie([0 2 0 2 0])"), labels("pie(5)")]),
    ["19% 22% 41%", "11% 33% 6% 28% 22%", "   1   1", "33.333% 66.667%", "Taxes Expenses Profit", "10% 30% 20% 40%", "0% 50% 0% 50% 0%", "100%"]);
  refuses([["pie([1 -1])", /negative/], ["pie([1 NaN])", /finite/], ["pie([])", /empty/], ["pie([1 2], {'a'})", /as many labels/], ["pie([1 2], [1 0 0])", /size/]]);
});

test("hist: a matrix's columns side by side, one series without gaps", () => {
  holds(["hist([1 1; 2 3; 3 3]); b = findobj(gca, 'Type', 'bar'); figure; hist([1 2 2 3 3 3], 3); c = findobj(gca, 'Type', 'bar');"], [
    "numel(b) == 2 && b(1).XEndPoints(1) ~= b(2).XEndPoints(1)", "numel(c) == 1 && c.BarWidth == 1"]);
});
