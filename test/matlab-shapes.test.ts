import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

/** the bars (fill, stroke, stroke-width, stroke-dasharray) of the exported picture */
/** the bars and texts drawn: [x, y, width, height] and {text: [x, y]} */
const places = (code: string) => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-bars-"));
  try {
    run(["figure;", code, `print('-dsvg', '${join(dir, "a.svg")}')`]);
    const svg = readFileSync(join(dir, "a.svg"), "utf8");
    return { bars: [...svg.matchAll(/<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)" fill="#/g)].map((m) => m.slice(1, 5).map(Number)),
      texts: Object.fromEntries([...svg.matchAll(/<text x="([^"]*)" y="([^"]*)"[^>]*>([^<]*)/g)].map((m) => [m[3], [Number(m[1]), Number(m[2])]])) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const drawn = (code: string) => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-bars-"));
  try {
    run(["figure;", code, `print('-dsvg', '${join(dir, "a.svg")}')`]);
    const svg = readFileSync(join(dir, "a.svg"), "utf8");
    // (the axes' own rectangles have fill none and currentColor, or no fill)
    return [...svg.matchAll(/<rect [^>]*>/g)].map((m) => m[0]).filter((r) => / fill="/.test(r) && !/currentColor|width="100%"/.test(r)).map((r) => {
      const a = (n: string) => new RegExp(` ${n}="([^"]*)"`).exec(r)?.[1] ?? "";
      return [a("fill"), a("stroke"), a("stroke") ? Number(a("stroke-width")).toFixed(2) : "", a("stroke-dasharray") ? "dashed" : ""].join("|");
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

test("bar and barh: the picture has the face, the outline, their transparency, width and style", () => {
  // (Bar Properties; the width is in points, 1/72 inch, and the picture has 100 units to the inch)
  for (const f of ["bar", "barh"]) for (const style of ["grouped", "stacked"]) {
    assert.deepEqual(drawn(`${f}([1 2; 3 4], '${style}', 'EdgeColor', 'r', 'FaceAlpha', .5, 'EdgeAlpha', .25, 'LineWidth', 1.44, 'LineStyle', '--');`),
      [...Array(2).fill("rgba(0, 114, 189, 0.5)|rgba(255, 0, 0, 0.25)|2.00|dashed"), ...Array(2).fill("rgba(217, 83, 25, 0.5)|rgba(255, 0, 0, 0.25)|2.00|dashed")], f + " " + style);
    // (the documented defaults: black, solid, 0.5 points)
    assert.deepEqual(drawn(`${f}([1 2; 3 4], '${style}');`), [...Array(2).fill("#0072bd|#000000|0.69|"), ...Array(2).fill("#d95319|#000000|0.69|")]);
  }
  assert.deepEqual(drawn("b = bar([1 2]); b.FaceColor = 'none'; b.EdgeColor = [0 1 0];"), Array(2).fill("none|#00ff00|0.69|"));
  assert.deepEqual(drawn("a = axes; b = barh(a, [1 2], 'k'); b.LineStyle = 'none';"), Array(2).fill("#000000|||"));
  assert.deepEqual(drawn("b = bar([1 2 3], 'FaceColor', 'flat'); b.CData(2, :) = [0 .8 .8];").map((r) => r.split("|")[0]), ["#0072bd", "#00cccc", "#0072bd"]);
  assert.equal(drawn("bar(1:151);")[0], "#0072bd|||");
  assert.equal(drawn("bar(1:150);")[0], "#0072bd|#000000|0.69|");
  holds(["lastwarn(''); bar([1 2], 'GroupWidth', .5); w = lastwarn; b = bar([1 2]); lastwarn(''); b.LabelLocation = 'end-inside'; v = lastwarn;"],
    ["contains(w, 'GroupWidth') && contains(w, 'not drawn')", "contains(v, 'LabelLocation') && contains(v, 'not drawn')"]);
});

test("bar and barh: the color argument, names of bars, the tips, and one width for a group", () => {
  assert.deepEqual(drawn("bar([1 2], 'r');"), Array(2).fill("#ff0000|#000000|0.69|"));
  assert.deepEqual(drawn("barh(1:2, [1 2; 3 4], .5, 'magenta', 'stacked');"), Array(4).fill("#ff00ff|#000000|0.69|"));
  holds(["c = 'rgbcmykw'; n = {'red', 'green', 'blue', 'cyan', 'magenta', 'yellow', 'black', 'white'}; ok = true;",
    "for k = 1:8, a = bar([1 2], c(k)); p = a.FaceColor; b = barh([1 2], n{k}); ok = ok && isequal(p, b.FaceColor); end",
    "a = bar([1 2], 'r', 'EdgeColor', 'g'); q = [a.FaceColor; a.EdgeColor];",
    // (barh's page: the tips' places in the picture are YEndPoints across and XEndPoints up)
    "h = barh([10 20], [3 4]); t = [h.XEndPoints(:) h.YEndPoints(:)];",
    "b = bar([1 2; 3 4]); b(1).BarWidth = .5; w = b(2).BarWidth; b(2).BarLayout = 'stacked'; y = b(2).YEndPoints;"], [
    "ok", "isequal(q, [1 0 0; 0 1 0])", "isequal(t, [10 3; 20 4])", "w == .5", "strcmp(b(1).BarLayout, 'stacked') && isequal(y(:)', [3 7])"]);
  refuses([["bar([1 2 3], 'foo')", /not a style or a color/], ["bar([1 2 3], 'r--')", /not a style or a color/], ["bar([1 2 3], 'orange', 3)", /Unrecognized property/],
    ["bar({'A', 'A', 'B'}, [1 2 3])", /unique/], ["barh([\"a\" \"a\"], [1 2])", /unique/], ["bar({'A', 'B'}, [1 2 3])", /same length/]]);
});

test("bar and barh: a value that isn't allowed is refused before anything is drawn or changed", () => {
  const bad = ["'BarWidth', -1", "'BarWidth', 1.5", "'BarWidth', [.5 .6]", "'FaceAlpha', 2", "'EdgeAlpha', -1", "'LineWidth', 0", "'LineStyle', 'x'", "'EdgeColor', [1 2 3]", "'FaceColor', 'nocolor'",
    "'BarLayout', 'x'", "'Labels', {'a'}", "'CData', 2", "'XEndPoints', 1", "'NoSuchName', 1", "'Visible', 'maybe'"];
  // (the line drawn before is still there, alone, and the bars have the values they had)
  const out = run(["plot(1:2);", ...["bar", "barh"].flatMap((f) => bad.map((p) => `try, ${f}([1 2; 3 4], 'stacked', 'FaceColor', 'r', ${p}); disp('no error'), catch, disp(strcmp(get(get(gca, 'Children'), 'Type'), 'line')), end`)),
    "clf; b = bar([1 2; 3 4]); old = get(b(1));", ...bad.map((p) => `try, set(b, 'FaceColor', 'r', ${p}); disp('no error'), catch, disp(isequal(b(1).FaceColor, old.FaceColor) && b(2).BarWidth == .8), end`),
    "try, b(1).BarWidth = 1.5; disp('no error'), catch, disp(b(1).BarWidth == .8 && b(2).BarWidth == .8), end",
    "try, b(1).XData = [1 1]; disp('no error'), catch, disp(isequal(b(1).XData(:)', [1 2])), end"]);
  assert.deepEqual(out, Array(3 * bad.length + 2).fill("   1"));
  refuses([["bar([1 2], [3 4], 1.5)", /width/], ["barh([1 2], -1)", /width/], ["bar([1 2], 'hist', 'EdgeColor', 'r')", /only with the styles/], ["bar([1 2] + 1i)", /real/],
    ["bar([1 2; 3 4], 'BarLayout', 'stacked', 'BaseValue', 1)", /not supported/]]);
});

test("bar and barh: x as a matrix of Y's size with equal columns is the vector's chart", () => {
  for (const style of ["grouped", "stacked"]) {
    const chart = (x: string) => run([`b = bar(${x}, [2 6 9; 11 22 32], '${style}'); fprintf('%.17g ', numel(b), b.XData, b.YData, b.XEndPoints, b.YEndPoints, xlim, ylim); disp(' ')`]);
    assert.deepEqual(chart("[1980 1980 1980; 1990 1990 1990]"), chart("[1980 1990]"), style);
  }
  refuses([["bar([1 2; 2 1], [1 2; 3 4])", /columns differ/], ["barh([1 2; 1 2], [1 2; 3 4])", /within a column of x must be unique/], ["bar([1 1; 2 2; 3 3], [1 2 3; 4 5 6])", /size of Y/],
    ["bar([1 1; 2 2], [1 2])", /size of Y/], ["bar([1980 1980 1980], [2 6 9])", /unique/], ["bar([1 NaN], [1 2])", /finite/], ["bar([-1.7e308 1.7e308], [1 2])", /too far apart/]]);
});

test("bar and barh: the automatic limits hold every bar whole, and what else is in the axes", () => {
  // (bar_limits' own rule: the bars' extent and 1/20 of it on each side; along the values the limits of every axes)
  const limits = (codes: string[]) => run(codes.flatMap((c) => ["clf;", c, "fprintf('%.4f ', xlim, ylim); fprintf('\\n');"])).map((l) => l.trim().split(" ").map(Number));
  const cases: [string, number[]][] = [["bar([1 2 3])", [.46, 3.54, 0, 3]], ["bar([1 2 3], [1 2 3], 1, 'hist')", [.35, 3.65, 0, 3]], ["bar([1 2 3], [1 2 3], 1, 'histc')", [.85, 4.15, 0, 3]],
    ["bar([1980 1990 2000], [15 20 -5; 10 -17 21; -10 5 15], 'stacked')", [1974.6, 2005.4, -20, 40]], ["bar([1 NaN 3 NaN])", [.41, 4.59, 0, 3]], ["bar([6 7], 'BaseValue', 5)", [.51, 2.49, 5, 7]],
    ["b = bar([1 2 3]); b.BarWidth = 1", [.35, 3.65, 0, 3]], ["bar([1 2 3], 1); axis tight", [.5, 3.5, 0, 3]],
    // (a line beyond the bars, and one within them; limits set by hand)
    ["bar([1 2 3]); hold on; plot([-1 10], [0 3])", [-1, 10, 0, 3]], ["bar([1 2 3]); hold on; plot(1:3, 1:3)", [.46, 3.54, 0, 3]], ["bar([1 2 3]); hold on; bar(5, 1)", [.36, 5.64, 0, 3]],
    ["b = bar([1 2 3]); xlim([0 9]); b.BarWidth = 1", [0, 9, 0, 3]]];
  const flat = cases.slice(0, 7).map(([c, w]): [string, number[]] => [c.replace("bar(", "barh("), [w[2], w[3], w[0], w[1]]]);
  const all = [...cases, ...flat], got = limits(all.map(([c]) => c + ";"));
  assert.deepEqual(all.map(([c], i) => [c, got[i]]), all);
});

test("bar 'histc': the last bar is whole in the picture", () => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-bars-"));
  try {
    run(["figure; bar([1 2 3], [1 2 3], 1, 'histc');", `print('-dsvg', '${join(dir, "a.svg")}')`]);
    const box = (r: string) => ["x", "width"].map((n) => Number(new RegExp(` ${n}="([^"]*)"`).exec(r)![1]));
    const rects = [...readFileSync(join(dir, "a.svg"), "utf8").matchAll(/<rect x=[^>]*>/g)].map((m) => m[0]);
    const [x, w] = box(rects.find((r) => r.includes("currentColor"))!), bars = rects.filter((r) => r.includes("#0072bd")).map(box);
    assert.equal(bars.length, 3);
    assert.ok(bars.every(([a, b]) => Math.abs(b - bars[0][1]) < .02 && a > x && a + b < x + w), JSON.stringify([x, w, bars]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("bar: limits and end points follow every change made after a limits query or a drawing", () => {
  // (the series of a group share their geometry within one query: nothing of it may stay for the next)
  const state = "q = @() [xlim ylim b(1).XEndPoints(:)' b(2).XEndPoints(:)' b(1).YEndPoints(:)' b(2).YEndPoints(:)'];";
  const o = "o = .85/1.8/2;"; // half the distance of two series' centers
  holds([o, "b = bar([1 2 3], [1 2; 3 4; 5 6]);", state, "s0 = q(); f = [tempname '.svg']; print(f, '-dsvg');",
    "b(1).XData = [1 2 4]; x1 = q(); b(2).XData = [1 2 4]; s1 = q(); print(f, '-dsvg'); b(2).YData = [2 -4 60]; s2 = q(); b(1).BarWidth = .4; s3 = q();",
    "b(1).BarLayout = 'stacked'; s4 = q(); b(2).YData = [2 4 6]; s5 = q(); b(2).YData = [2 -4 60]; b(2).BarLayout = 'grouped'; b(1).BaseValue = -20; s6 = q();",
    "b(1).Horizontal = 'on'; b(2).Horizontal = 'on'; s7 = q(); b(1).BaseValue = 0; b(1).BarLayout = 'stacked'; s8 = q();",
    "a1 = gca; figure; a2 = axes; b(1).Parent = a2; m1 = [xlim(a1) ylim(a1)]; m2 = [xlim(a2) ylim(a2)]; e1 = b(1).YEndPoints(:)'; e2 = b(2).YEndPoints(:)';",
    "b(1).Parent = a1; m3 = [xlim(a1) ylim(a1)]; e3 = b(2).YEndPoints(:)'; delete(b(1)); m4 = [xlim(a1) ylim(a1)]; e4 = b(2).YEndPoints(:)';",
    // (the limits along the places: the bars' outer sides and 1/20 of their extent)
    "side = @(w, c, x) [x(1)-c-w/2 x(2)+c+w/2] + [-1 1]*(x(2)-x(1)+2*c+w)/20; w = .85/1.8; near = @(u, v) isequal(size(u), size(v)) && max(abs(u - v)) < 1e-12;"], [
    "near(s0, [side(.8*w, o, [1 3]) 0 6 [1 2 3]-o [1 2 3]+o 1 3 5 2 4 6])", "near(x1(5:10), [[1 2 4]-o [1 2 3]+o])",
    "near(s1, [side(.8*w, o, [1 4]) 0 6 [1 2 4]-o [1 2 4]+o 1 3 5 2 4 6])", "near(s2, [side(.8*w, o, [1 4]) -10 60 [1 2 4]-o [1 2 4]+o 1 3 5 2 -4 60])",
    "near(s3, [side(.4*w, o, [1 4]) -10 60 [1 2 4]-o [1 2 4]+o 1 3 5 2 -4 60])", "near(s4, [side(.4, 0, [1 4]) -10 70 1 2 4 1 2 4 1 3 5 3 -4 65])",
    "near(s5(11:16), [1 3 5 3 7 11]) && s5(4) < 70", "near(s6, [side(.4*w, o, [1 4]) -20 60 [1 2 4]-o [1 2 4]+o 1 3 5 2 -4 60])",
    "near(s7(1:4), [-20 60 side(.4*w, o, [1 4])])", "near(s8(1:4), [-10 70 side(.4, 0, [1 4])]) && near(s8(11:16), [1 3 5 3 -4 65])",
    "near(m1, [-10 60 side(.4, 0, [1 4])]) && near(m2, [0 5 side(.4, 0, [1 4])]) && near(e1, [1 3 5]) && near(e2, [2 -4 60])",
    "near(m3, [-10 70 side(.4, 0, [1 4])]) && near(e4, [2 -4 60])", "near(m4, [-10 60 side(.4, 0, [1 4])])"]);
});

test("the picture: negative bars hang from the base, uneven x sets one width, and pie turns counterclockwise from the top", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.05, `${a} ${b}`);
  // [1 -2; 3 -4] stacked: 1 and 3 up from 0, -2 and -4 down from 0, not from the ends of the others (y counts downward)
  const [a, b, c, d] = places("bar([1 -2; 3 -4], 'stacked');").bars, unit = a[3];
  near(b[3], 3 * unit); near(c[3], 2 * unit); near(d[3], 4 * unit);
  near(a[1] + a[3], c[1]); near(b[1] + b[3], d[1]); near(c[1], d[1]); near(a[0], c[0]);
  // x = 1, 2, 5: the smallest distance is 1, and a bar 0.8 of it
  const [p, q, r] = places("bar([1 2 5], [1 2 3]);").bars, one = q[0] - p[0];
  near(p[2], 0.8 * one); near(q[2], 0.8 * one); near(r[2], 0.8 * one); near(r[0] - q[0], 3 * one);
  // pie([1 2 3]): the slices' middles at 1/12, 1/3 and 3/4 of a turn from the top: upper left, lower left, right
  const t = places("pie([1 2 3]);").texts;
  assert.ok(t["17%"][0] < 286 && t["33%"][0] < 286 && t["50%"][0] > 286, JSON.stringify(t)); // (the picture is 560 wide, the pie in its middle)
  assert.ok(t["17%"][1] < t["50%"][1] && t["50%"][1] < t["33%"][1], JSON.stringify(t));
  // a range of 9.5 has steps of 2 (a fifth, 1.9, is between the geometric means of 1, 2 and 5)
  holds(["bar([-3 6.5]); l = ylim;"], ["isequal(l, [-4 8])"]);
});

test("bar: set with cell arrays changes every bar or none", () => {
  holds(["b = bar([1 2; 3 4]); c = {b.FaceColor}; n = 0;",
    "try, set(b(1), {'FaceColor', 'BarWidth'}, {'r', -1}); catch, n = n + 1; end, k1 = isequal(b(1).FaceColor, c{1});",
    "try, set(b, {'FaceColor', 'BarWidth'}, {'r', .5; 'g', -1}); catch, n = n + 1; end, k2 = isequal({b.FaceColor}, c) && b(1).BarWidth == .8;",
    // (values refused only together: a base value for one series and a stacked layout from the other)
    "try, set(b, {'FaceColor', 'BaseValue', 'BarLayout'}, {'k', -1, 'grouped'; 'k', 0, 'stacked'}); catch, n = n + 1; end",
    "k3 = isequal({b.FaceColor}, c) && b(1).BaseValue == 0 && strcmp(b(2).BarLayout, 'grouped');",
    "set(b, {'FaceColor', 'BarWidth'}, {'r', .5; 'g', .6});"], [
    "n == 3", "k1", "k2", "k3", "isequal([b.FaceColor], [1 0 0 0 1 0]) && b(1).BarWidth == .6"]);
});

test("bar: XData that wasn't given follows YData's length; given XData needs as many values", () => {
  // Bar Properties, XDataMode: "auto", "The indices of the values in YData"; "manual", "does not update automatically"
  holds(["b = bar([1 2 3]); b.YData = [2 3 4 5]; e1 = b.YEndPoints(:)'; x1 = b.XData(:)'; l1 = xlim; b.YData = [7 8]; e2 = b.YEndPoints(:)'; x2 = b.XData(:)'; m = b.XDataMode;",
    "c = bar([1 2 4], [1 2 3]); w = ''; try, c.YData = [2 3 4 5]; catch e, w = e.message; end, y3 = c.YData(:)';",
    "set(c, 'YData', [2 3 4 5], 'XData', 1:4); e4 = c.YEndPoints(:)';",
    // (in two steps, XData first: no bars in between)
    "c.XData = 1:5; e5 = c.YEndPoints; lastwarn(''); print([tempname '.svg'], '-dsvg'); s5 = lastwarn; c.YData = 5:-1:1; e6 = c.YEndPoints(:)';",
    "c.XDataMode = 'auto'; c.YData = [3 4]; x7 = c.XData(:)';",
    // (a stack: the place a shorter series doesn't have counts as 0)
    "s = bar([1 2; 3 4; 5 6], 'stacked'); s(1).YData = 1:4; s(2).YData = 1:5; e8 = s(2).YEndPoints(:)';"], [
    "isequal(e1, [2 3 4 5]) && isequal(x1, 1:4) && l1(2) > 4.4", "isequal(e2, [7 8]) && isequal(x2, [1 2]) && strcmp(m, 'auto')",
    "contains(w, 'as many values as XData, 3') && isequal(y3, [1 2 3])", "isequal(e4, [2 3 4 5])",
    "isempty(e5) && contains(s5, 'not drawn')", "isequal(e6, 5:-1:1)", "isequal(x7, [1 2])", "isequal(e8, [2 4 6 8 5])"]);
});

test("sphere and cylinder: sizes, exact poles and seams, rows upwards, columns from the positive x axis", () => {
  holds(["[x, y, z] = sphere(8); [u, v, w] = cylinder([1 2 0], 4); [p, q, r] = cylinder; [a, b, c] = sphere;"], [
    "isequal(size(a), [21 21]) && isequal(size(p), [2 21])", "abs(x.^2 + y.^2 + z.^2 - 1) < 1e-15", "isequal(x(:, 1), x(:, end)) && isequal(y(:, 1), y(:, end))",
    "isequal(z(1, :), -ones(1, 9)) && isequal(z(end, :), ones(1, 9))", "all(x([1 end], :) == 0) & all(y([1 end], :) == 0)", "x(5, 1) == 1 && y(5, 3) == 1",
    "isequal(u, [1 0 -1 0 1; 2 0 -2 0 2; 0 0 0 0 0])", "isequal(v, [0 1 0 -1 0; 0 2 0 -2 0; 0 0 0 0 0])", "isequal(w(:, 1), [0; 0.5; 1])", "isequal(r(:, 1), [0; 1])"]);
  // (one output is X alone, two are X and Y)
  holds(["x = sphere(4); [a, b] = sphere(4); [p, q, r] = sphere(4); u = cylinder([1 2 0]); [c, d] = cylinder([1 2 0]); [v, w, z] = cylinder([1 2 0]);"], [
    "isnumeric(x) && isequal(size(x), [5 5]) && isequal(x, p)", "isequal(a, p) && isequal(b, q)", "isnumeric(u) && isequal(size(u), [3 21]) && isequal(u, v)",
    "isequal(c, v) && isequal(d, w)"]);
  // (a negative radius: x = r cos t and y = r sin t for either sign, Sagebrush's own rule; sin(2*pi) is below 0 by rounding)
  holds(["r = sin(0:pi/4:2*pi); [x, y, z] = cylinder(r); [p, q] = cylinder(abs(r)); [u, v] = cylinder([1 -1], 4);"], [
    "isequal(size(x), [9 21])", "abs(x.^2 + y.^2 - (r').^2) < 1e-15", "isequal(x(:, 1), r')", "isequal(x(1:4, :), p(1:4, :))",
    "isequal(x(6:8, :), -p(6:8, :)) && isequal(y(6:8, :), -q(6:8, :))", "abs(x(9, :)) < 1e-15", "abs(z(:, 1) - (0:8)'/8) < 1e-15",
    "isequal(u, [1 0 -1 0 1; -1 0 1 0 -1]) && isequal(v, [0 1 0 -1 0; 0 -1 0 1 0])"]);
  refuses([["sphere(0)", /positive whole/], ["sphere(2.5)", /positive whole/], ["cylinder([1 NaN])", /finite/], ["cylinder([1 Inf])", /finite/], ["cylinder(1, 0)", /positive whole/], ["sphere('a')", /numeric/]]);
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
