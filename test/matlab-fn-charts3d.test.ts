import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/graphics_charts3d.py: bar3, bar3h, pie3, pareto, feather, ribbon, waterfall, meshz, surfc, meshc and
// surfl, by their documentation pages; and what they needed of lib/_matlab_plot.py and lib/_matlab.py.
const run = (code: string[], figures: string[] = []) => {
  const d = mkdtempSync(join(tmpdir(), "sb-charts3d-"));
  try {
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "--figures", join(d, "f"), "-c", code.join("\n")],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    try {
      for (const f of readdirSync(join(d, "f")).filter((f) => f.endsWith(".svg")).sort()) figures.push(readFileSync(join(d, "f", f), "utf8"));
    } catch {}
    return out.split("\n").map((l) => l.trim().replace(/\s+/g, " "))
      .filter((l) => l !== "" && !/^(Plot: |Figure with |Saved |\(figures are removed )/.test(l));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const message = (call: string) => `try, ${call}; disp('no error'), catch e, disp(e.message), end`;
const fills = (svg: string) => [...svg.matchAll(/<path d="[^"]*" fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);

test("bar3 and bar3h: a surface a column, the bars' places, widths and heights in each style", () => {
  const span = (v: string) => `disp([min(${v}(:)) max(${v}(:))])`;
  assert.deepEqual(run([
    "b = bar3([4 2; 3 5; 1 7]); disp([numel(b) isa(b(1).ZData, 'double')])",
    span("b(2).XData"), span("b(2).YData"), span("b(2).ZData"),
    "disp(get(gca, 'YDir')); disp(ylim); disp(xticks); disp(get(gca, 'View'))",
    // (a location for each bar, in any order; the width a part of the smallest step)
    "b = bar3([30 10 20], [5 6 8], 0.5);", span("b.YData"), "disp(ylim); disp(yticks)",
    "b = bar3([1 2; 3 4], 0.6, 'stacked');", span("b(2).ZData"), span("b(2).XData"), "disp(isempty(xticks))",
    "b = bar3([1 2; 3 4], 1, 'grouped', 'g'); disp(b(2).FaceColor)",
    "disp(abs(max(b(1).YData(1:6, :), [], 'all') - min(b(2).YData(1:6, :), [], 'all')) < 1e-12)",
    // (integers, single, a missing value)
    "b = bar3(int8([1 NaN 3])); disp(max(b.ZData(:))); b = bar3(single([1 NaN 3])); disp(size(b.ZData)); disp(all(isnan(b.ZData(7:12, :)), 'all'))",
    "h = bar3h([4 2; 3 5; 1 7]);", span("h(2).YData"), span("h(2).ZData"), "disp(zlim)",
  ]), [
    "2 1", "1.6000 2.4000", "0.6000 3.4000", "0 7", "reverse", "0 4", "1 2", "-37.5000 30.0000",
    "7.5000 32.5000", "0 40", "10 20 30", "1 7", "0.7000 1.3000", "1", "0 1 0", "1",
    "3", "18 4", "1", "0 7", "0.6000 3.4000", "0 4",
  ]);
});

test("bar3: a bar hides what stands behind it, whatever the heights; one series has the colormap's first color", () => {
  const svg: string[] = [];
  run(["bar3([9 1; 9 1; 9 1])", "figure; bar3([1 2 3])"], svg);
  // (columns stand from the front, x = 1, to the back, y from the back, 1, to the front, 3: the lower column's bars
  // are drawn before the higher one's in each row)
  const c = fills(svg[0]);
  assert.equal(new Set(c).size, 2);
  assert.equal(c.length, 36);
  assert.equal(c[c.length - 1], "#3e26a8");
  // (each bar's six faces follow each other)
  for (let i = 0; i < 36; i += 6) assert.equal(new Set(c.slice(i, i + 6)).size, 1, c.join(" "));
  assert.deepEqual([...new Set(fills(svg[1]))], ["#3e26a8"]);
});

test("bar3 and bar3h refuse what they can't draw or don't know", () => {
  const out = run([
    "bar3()", "bar3([])", "bar3([1 Inf])", "bar3([1 2i])", "bar3(ones(2,2,2))", "bar3([1 2], 'purple')", "bar3([1 1], [2 3])",
    "bar3([1 2 3], [2 3])", "bar3(1, 2)", "bar3([1 2], 0)", "bar3([1 -2], [3 4], 1, 1)", "bar3([1 -2; 3 4], 'stacked')", "bar3h({1})",
    "bar3(datetime(2020,1,1:2), [1 2])",
  ].map(message));
  assert.equal(out.length, 14);
  for (const [i, m] of ["Not enough", "empty", "infinite", "real", "vector or a matrix", "neither a style", "different", "a location for each", "two scalars", "width", "Too many", "not supported", "not supported", "not supported"].entries())
    assert.ok(out[i].includes(m), `${i}: ${out[i]}`);
});

test("pie3: four objects a slice, percentages or labels, a partial pie, an offset slice; the axes hidden", () => {
  const svg: string[] = [];
  assert.deepEqual(run([
    "p = pie3([1 0 3]); disp(size(p)); disp({p(4).String, p(8).String, p(12).String})",
    "p = pie3([2 6], {'a', 'b'}); p'",
    "disp([get(gca, 'Visible') ' ' p(2).Type ' ' p(3).Type]); h = legend({'one', 'two'}); disp(h.String)",
    // (counterclockwise from the top: a first quarter has x from -1 to 0 and y from 0 to 1)
    "p = pie3([0.25 0.25]); q = p(3); disp(round([min(q.XData) max(q.XData) min(q.YData) max(q.YData)], 9) + 0)",
    "p = pie3([1 1], [0 1]); disp(max(abs(p(3).XData)) < 1.05 && max(abs(p(7).XData)) > 1.05)",
    "p = pie3([1 2; 3 4], logical([0 0; 0 1])); disp(numel(p)); disp(p(8).String)",
  ], svg), [
    "1 12", "{'25%'} {'0%'} {'75%'}", "ans =", "8×1 graphics array:", "Patch", "Surface (a)", "Patch", "Text (a)", "Patch", "Surface (b)", "Patch", "Text (b)",
    "off surface patch", "{'one'} {'two'}", "-1 0 0 1", "1", "16", "30%",
  ]);
  // (only the last figure is shown: no box and no ticks, the upper faces drawn last)
  assert.equal(svg.length, 1);
  assert.ok(!svg[0].includes('stroke="#262626"'));
  const out = run(["pie3([])", "pie3([1 -1])", "pie3([1 NaN])", "pie3([0 0])", "pie3([1 2], {'a'})", "pie3([1 2 3], [1 0])", "pie3([1 2], {'a','b'}, [0 1])"].map(message));
  assert.ok(out.every((m) => m.startsWith("pie3: ")), out.join("\n"));
});

test("pareto: the bars that pass the threshold, at most 10, labelled; the cumulative line and the axis at the right", () => {
  assert.deepEqual(run([
    "c = pareto([5 60 35 0.5]); disp(c(1).YData); disp(c(2).YData); disp(strjoin(xticklabels'))",
    // (exactly the threshold: one more)
    "c = pareto([50 45 3 2]); disp(numel(c(1).YData))",
    "c = pareto([50 45 3 2], 0.4); disp(numel(c(1).YData)); c = pareto([50 45 3 2], 0.5); disp(numel(c(1).YData))",
    "c = pareto(1:12, 1); disp(numel(c(1).YData)); c = pareto([3 2 1], 1); disp(numel(c(1).YData))",
    "[c, ax] = pareto([10 30 40], [\"p\" \"q\" \"r\"]); disp({c(1).Type c(2).Type}); disp(ax(1) == gca); disp(ylim); disp(strjoin(xticklabels'))",
    "disp(ax(2).YTickLabel{1}); disp(isequal(ax(2).YTick, ax(1).YTick)); disp(ax(2).YTickLabel{end})",
    "pareto([1 2], datetime(2024, 3, 5:6)); disp(strjoin(xticklabels'))",
    // (another plot in its axes: the axis at the right goes)
    "plot(1:3); disp(isvalid(ax(2)))",
  ]), [
    "60 35 5", "60.0000 95.0000 100.0000 100.5000", "2 3 1", "3", "1", "2", "10", "3",
    "{'bar'} {'line'}", "1", "0 80", "r q p", "0%", "1", "100%", "06-Mar-2024 05-Mar-2024", "0",
  ]);
  const out = run(["pareto([1 -1])", "pareto([])", "pareto([1 2; 3 4])", "pareto([1 NaN])", "pareto([0 0])", "pareto([1 2], 2)", "pareto(5, 0.5)", "pareto([1 2], [1 2 3])"].map(message));
  assert.ok(out.every((m) => m.startsWith("pareto: ")), out.join("\n"));
});

test("pareto's picture: percentages at the right, in the colors of the two axes", () => {
  const svg: string[] = [];
  run(["[c, ax] = pareto([10 30 40]); ax(1).YColor = [1 0 0]; ax(2).YColor = [0 0 1]; ylabel(ax(2), 'share')"], svg);
  assert.match(svg[0], />100%</);
  assert.match(svg[0], />share</);
  assert.match(svg[0], /#ff0000/);
  assert.match(svg[0], /#0000ff/);
});

test("feather: an arrow from each point of the x-axis and a line along it", () => {
  assert.deepEqual(run([
    "f = feather([5 0 -5], [0 10 5]); disp(numel(f)); disp(f(2).XData); disp(f(2).YData); disp(f(4).YData)",
    "f = feather([3+4i; 1i; NaN], '--r'); disp([f(1).XData(2) f(1).YData(2)]); disp(f(2).LineStyle); disp(f(3).Color)",
    "f = feather(2, 3, 'o', 'LineWidth', 2); disp({f(1).LineStyle, f(1).Marker}); disp(f(2).LineWidth); f = feather([1 2; 3 4], ones(2)); disp(f(2).XData(2))",
    message("feather([1 2], [1 2 3])"), message("feather(1i, 1)"), message("feather([1 Inf], [1 1])"),
  ]), [
    "4", "2.0000 2.0000 1.2000 2.0000 2.8000", "0 10 8 10 8", "0 0", "4 4", "--", "1 0 0", "{'none'} {'o'}", "2", "5",
    "feather: U and V must have the same size.", "feather: U and V must be real; feather(Z) takes complex numbers.", "feather: infinite values can't be drawn.",
  ]);
});

test("ribbon: a surface for each column, its place, width and color number", () => {
  assert.deepEqual(run([
    "s = ribbon([1 2; 3 4; 5 6])", "disp(s(2).XData); disp(s(2).ZData(:, 1)'); disp(unique(s(2).CData)')",
    "s = ribbon([4 5 6], [1 2 3], 1); disp(s.XData(1, :)); disp(s.YData(:, 2)')",
    "s = ribbon([1 2; 3 4; 5 7], ones(3, 2)); disp(s(2).YData(:, 1)')",
    message("ribbon([1 2], magic(3))"), message("ribbon([])"), message("ribbon(1:3, 1:3, -1)"),
  ]), [
    "s =", "2×1 Surface array:", "Surface", "Surface", "1.6250 2.3750", "1.6250 2.3750", "1.6250 2.3750", "2 4 6", "2", "0.5000 1.5000", "4 5 6", "2 4 7",
    "ribbon: Y must have the size of Z, or be a vector with an element for each row of Z.", "ribbon: Z must not be empty.", "ribbon: the width must be a positive number.",
  ]);
});

test("meshz and waterfall: the curtain down to the lowest value, and the objects' displays", () => {
  assert.deepEqual(run([
    "s = meshz([5 6 7; 8 2 9])", "disp(unique(s.ZData([1 2 end], :))'); disp(s.XData(3, :))",
    "p = waterfall([5 6 7; 8 2 9], [1 2 3; 4 5 6])", "disp(p.Vertices(3:5, :)); disp(min(p.Vertices)); disp(isequal(p.FaceVertexCData(11:13)', 4:6))",
    message("meshz(1:3)"), message("waterfall(1:2, 1:3, ones(2))"), message("meshz(magic(3), 'MeshStyle', 'row')"), message("waterfall(magic(3), ones(2))"),
  ]), [
    "s =", "Surface (meshz) with properties:", "EdgeColor: 'flat'", "LineStyle: '-'", "FaceColor: [1 1 1]", "FaceLighting: 'none'", "FaceAlpha: 1",
    "XData: [6×7 double]", "YData: [6×7 double]", "ZData: [6×7 double]", "CData: [6×7 double]", "Show all properties", "2", "1 1 1 2 3 3 3",
    "p =", "Patch with properties:", "FaceColor: [1 1 1]", "FaceAlpha: 1", "EdgeColor: 'flat'", "LineStyle: '-'", "Faces: [2×8 double]", "Vertices: [16×3 double]", "Show all properties",
    "1 1 5", "2 1 6", "3 1 7", "1 1 2", "1",
    "meshz: Z must be a matrix with at least 2 rows and 2 columns.", "waterfall: Y must have the size of Z, or be a vector with an element for each row of Z.",
    "meshz: MeshStyle other than 'both' is not supported in Sagebrush.", "waterfall: C must have the size of Z.",
  ]);
});

test("surfc and meshc: the surface and a contour at the end of the z-axis; a limit set by its index is kept", () => {
  const svg: string[] = [];
  assert.deepEqual(run([
    "sc = surfc(magic(4), 'FaceColor', 'b'); disp({sc(1).Type sc(2).Type sc(2).ZLocation}); disp(sc(1).FaceColor); disp(zlim)",
    "sc(2).EdgeColor = 'r'; disp(sc(2).LineColor); sc(2).ZLocation = 40; disp(zlim)",
    "ax = gca; ax.ZLim(2) = 50; disp(zlim); sc(2).ZLocation = 'zmax'; disp(sc(2).ZLocation)",
    message("sc(2).ZLocation = 'top'"),
    "figure; sc = meshc(1:4, 1:3, [1 2 3 4; 2 3 4 5; 3 9 5 6], ones(3, 4)); disp(sc(1).EdgeColor); disp(size(sc(1).CData))",
    message("meshc(magic(3), ones(3, 3, 3))"),
  ], svg), [
    "{'surface'} {'contour'} {'zmin'}", "0 0 1", "1 16", "1 0 0", "1 40", "1 50", "zmax", "ZLocation must be 'zmin', 'zmax' or a finite number.",
    "flat", "3 4", "meshc: colors given as RGB triplets are not supported in Sagebrush: give a matrix of values for the colormap.",
  ]);
  assert.match(svg[0], /fill="none" stroke="#ff0000"/);
});

test("surfl: brighter toward the light, or a light object; the values of an undocumented formula aren't given out", () => {
  const svg: string[] = [];
  assert.deepEqual(run([
    "[X, Y] = meshgrid(-2:2); s = surfl(X, Y, 4 - X.^2, [1 0 0.2]); colormap gray; disp(s.Type)", message("s.CData"), "disp(caxis)",
    "figure; h = surfl(magic(4), 'light'); disp({h(1).Type h(2).Type}); disp([h(1).AmbientStrength h(1).DiffuseStrength])",
    message("surfl(ones(2))"), message("surfl(magic(3), [1 2 3 4])"), message("surfl(magic(3), [1 0 1], [1 2])"),
  ], svg), [
    "surface", "surfl: the values of CData are not available in Sagebrush: MATLAB's formula for them isn't documented. The surface is drawn with Phong's.", "0 1",
    "{'surface'} {'light'}", "0.5500 0.6000", "surfl: Z must be a matrix with at least 3 rows and 3 columns.",
    "surfl: s must be a direction, [x y z] or [azimuth elevation].", "surfl: k must be [ka kd ks shine], numbers that aren't negative.",
  ]);
  // (a ridge along y, lit from +x: the side away from the light has the ambient part alone)
  const g = fills(svg[0]).map((c) => parseInt(c.slice(1, 3), 16));
  assert.equal(g.length, 16);
  const dark = Math.min(...g);
  assert.ok(Math.abs(dark / 255 - 0.55 / 1.55) < 0.01, String(dark));
  assert.ok(Math.max(...g) > dark + 60 && g.filter((v) => v === dark).length === 8, g.join(" "));
});

test("a 3-D axes: a reversed axis runs the other way, axis off hides the box, LineWidth widens a surface's edges", () => {
  const svg: string[] = [];
  run(["s = surf([1 2; 3 4]); s.LineWidth = 4; axis off", "figure; surf([1 1; 5 5])", "figure; surf([1 1; 5 5]); set(gca, 'YDir', 'reverse')", "figure; surf([5 5; 1 1])"], svg);
  assert.match(svg[0], /stroke-width="4.1"/);
  assert.ok(!svg[0].includes('stroke="#262626"'));
  const face = (s: string) => /<path d="([^"]*)" fill="#/.exec(s)![1].match(/[-\d.]+ [-\d.]+/g)!.sort().join(" ");
  assert.notEqual(face(svg[1]), face(svg[2]));
  assert.equal(face(svg[2]), face(svg[3]));
});

test("the interactive view: a reversed axis, a contour and a waterfall are in the scene, a hidden box isn't", () => {
  const scene = (code: string) => JSON.parse(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", [
    "import json, _matlab as m, _matlab_plot as p, numpy as np",
    `m._B["${code}"].call(0, [np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 9.0], [7.0, 1.0, 2.0]])])`,
    "s = p.figure_scene(p.gcf()); print('S' + json.dumps(s)); p._state['figs'].clear()",
  ].join("\n")], { encoding: "utf8" }).split("\n").find((l) => l.startsWith("S"))!.slice(1));
  const bars = scene("bar3");
  assert.deepEqual([bars.lo[1], bars.hi[1]], [-4, 0]);
  assert.deepEqual(bars.box.ticks[1], [-1, -2, -3]);
  assert.deepEqual(bars.box.ticklabels[1], ["1", "2", "3"]);
  assert.ok(bars.objects.every((o: any) => o.pos.every((v: number, i: number) => i % 3 !== 1 || v <= 0)));
  assert.ok(scene("surfc").objects.filter((o: any) => o.type === "lines").length > 1);
  assert.deepEqual([...new Set(scene("waterfall").objects.map((o: any) => o.type))].sort(), ["lines", "mesh"]);
  assert.equal(scene("pie3").box, null);
});
