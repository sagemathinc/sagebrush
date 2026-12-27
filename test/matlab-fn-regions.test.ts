import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// xregion, yregion, constantplane and rectangle (lib/_matlab_fn/graphics_regions.py): the expected values are the rules
// of the functions' pages, or worked out by hand from the geometry.
const CLI = __dirname + "/../src/cli.js";
const cli = (...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const isPlot = (l: string) => /^(Plot: |Saved |\(figures are removed )/.test(l);
const matlab = (code: string[]) => cli("--matlab", "-c", code.join("\n")).split("\n").map((l) => l.trim()).filter((l) => l && !isPlot(l));
// (each figure's SVG, and the plain list of what is in it, in the order it is drawn)
const drawn = (code: string[], n = 1) => {
  const d = mkdtempSync(join(tmpdir(), "sb-regions-"));
  try {
    const out = cli("--figures", d, "--matlab", "-c", code.join("\n")).split("\n").filter((l) => l.startsWith("Plot: "));
    return out.slice(0, n).map((plot, i) => ({ plot, svg: readFileSync(join(d, `figure-${i + 1}.svg`), "utf8") }));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const refused = (calls: string[]) => matlab(calls.map((c) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`));

test("xregion and yregion: the regions of scalars, vectors and matrices, and their properties", () => {
  assert.deepEqual(matlab([
    "plot(0:9)",
    "a = xregion(2, 6); b = xregion(6, 2); disp([sort(a.Value) sort(b.Value)])",
    "c = yregion([1 4], [2; 7]); disp([c(1).Value c(2).Value]); disp(c(1).InterceptAxis)",
    "d = xregion([1 5 7; 2 6 9]); disp(d(3).Value)",
    // (a 2-by-2 matrix: a region each column; n-by-2: each row)
    "f = xregion(int8([1 5; 2 6])); disp(f(1).Value)",
    "g = xregion([1 2; 5 6; 7 9]); disp([numel(g) g(2).Value])",
    "h = xregion([3 -Inf]); disp(h.Value); disp(numel(xregion([], [])))",
    "disp({a.EdgeColor, a.FaceAlpha, a.EdgeAlpha, a.LineStyle, a.LineWidth}); disp({a.Layer, a.FaceColorMode, a.SeriesIndex, a.Type})",
    // (SeriesIndex: that row of the axes' colors, until a color is set)
    "a.SeriesIndex = 2; o = get(gca, 'ColorOrder'); disp(isequal(a.FaceColor, o(2,:)))",
    "a.FaceColor = '#00FF00'; disp(a.FaceColor); disp(a.FaceColorMode)",
    "a.Value = [4 5]; disp(a.Value)",
    // (the plot stays)
    "disp(numel(findobj(gca, 'Type', 'line')))",
  ]), [
    "2     6     2     6", "1     2     4     7", "y", "7     9", "1     2", "3     5     6", "3  -Inf", "0",
    "{'none'}    {[0.3000]}    {[1]}    {'-'}    {[0.5000]}", "{'bottom'}    {'auto'}    {'none'}    {'constantregion'}",
    "1", "0     1     0", "manual", "4     5", "1",
  ]);
});

test("xregion and yregion: drawn across the axes between their ends, under the plots or over them", () => {
  const [one, two] = drawn([
    "plot([0 10], [0 10]); xregion(2, 5); yregion(9, Inf, 'Layer', 'top'); xregion(NaN, 3); xregion(20, 30)",
    "figure; plot([0 10], [0 10], 'DisplayName', 'p'); r = xregion(1, 2, 'DisplayName', 'q'); lg = legend; assert(isequal(lg.String, {'p', 'q'}))",
  ], 2);
  assert.ok(one.plot.startsWith("Plot: filled region x from 2 to 5, line through 2 points, filled region y from 9 to Inf; x from 0 to 10, y from 0 to 10"), one.plot);
  const box = /<clipPath[^>]*><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/.exec(one.svg)!.slice(1).map(Number);
  const ends = [...one.svg.matchAll(/<path d="([^"]*)" fill="#262626" fill-opacity="0.3"/g)].map((m) => {
    const p = [...m[1].matchAll(/([\d.]+) ([\d.]+)/g)].map((q) => [Number(q[1]), Number(q[2])]);
    const x = p.map((q) => q[0]), y = p.map((q) => q[1]);
    return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
  });
  assert.equal(ends.length, 2, one.svg);
  // (the second is the whole width, and a tenth of the height; the first three tenths of the width, and the height)
  const [w, h] = [ends[1][1] - ends[1][0], ends[0][3] - ends[0][2]];
  assert.ok(Math.abs(w - box[2]) < 9 && Math.abs(h - box[3]) < 9, JSON.stringify([ends, box]));
  assert.ok(Math.abs((ends[0][0] - ends[1][0]) / w - 0.2) < 1e-3 && Math.abs((ends[0][1] - ends[1][0]) / w - 0.5) < 1e-3);
  assert.ok(Math.abs((ends[1][3] - ends[1][2]) / h - 0.1) < 1e-3 && ends[1][2] === ends[0][2]);
  assert.match(two.plot, /legend entry "q"/);
});

test("constantplane: the planes of normals and offsets, and their properties", () => {
  assert.deepEqual(matlab([
    "surf([0 1; 1 2]); l = [xlim ylim zlim];",
    "a = constantplane('y', 7); disp([a.NormalVector a.Offset]); disp(isequal(l, [xlim ylim zlim]))",
    "b = constantplane([\"x\" \"z\"], [3 4]); disp([b(2).NormalVector b(2).Offset])",
    "c = constantplane([1 2 3; 4 5 6], [8 9]); disp([c(2).NormalVector c(2).Offset])",
    "d = constantplane([1 2 3; 4 5 6]', [8 9]); disp([d(2).NormalVector d(2).Offset])",
    // (3-by-3: the columns)
    "f = constantplane([1 2 3; 4 5 6; 7 8 9], [1 1 1]); disp(f(1).NormalVector)",
    "g = constantplane([0; 2; 0], uint8([5 6])); disp([numel(g) g(2).NormalVector g(2).Offset])",
    "disp({a.FaceAlpha, a.FaceColorMode, a.SeriesIndex, a.Type})",
  ]), [
    "0     1     0     7", "1", "0     0     1     4", "4     5     6     9", "4     5     6     9", "1     4     7", "2     0     2     0     6",
    "{[0.3000]}    {'auto'}    {'none'}    {'constantplane'}",
  ]);
});

test("constantplane: the plane's section of the axes' box, and its place among the surfaces", () => {
  // (x + y + z = 3/2 cuts the unit cube in the hexagon of six edges' midpoints; x = 1 is a face of it; x + y + z = 3
  // touches a corner)
  assert.equal(cli("-c", [
    "from _matlab_fn.graphics_regions import _box_section as s",
    "c = [(0.0, 1.0)] * 3",
    "h = s([1, 1, 1], 1.5, c)",
    "print(sorted(h) == [(0, .5, 1), (0, 1, .5), (.5, 0, 1), (.5, 1, 0), (1, 0, .5), (1, .5, 0)])",
    "print({round(sum((a - b) ** 2 for a, b in zip(p, q)), 9) for p, q in zip(h, h[1:] + h[:1])})",
    "print(sorted(s([1, 0, 0], 1, c)), s([1, 1, 1], 3, c), s([1, 0, 0], 2, c), s([0, 0, 1], float('nan'), c))",
    "print(sorted(s([0, 0, 1e200], -8e200, [(0, 50), (0, 50), (-10, 10)])))",
  ].join("\n")), "True\n{0.5}\n[(1.0, 0.0, 0.0), (1.0, 0.0, 1.0), (1.0, 1.0, 0.0), (1.0, 1.0, 1.0)] [] [] []\n"
    + "[(0.0, 0.0, -8.0), (0.0, 50.0, -8.0), (50.0, 0.0, -8.0), (50.0, 50.0, -8.0)]\n");
  // (seen from above the x-y plane: what is lower is drawn first; from below, last.  Two planes that cross: one is cut)
  const at = (plot: string) => plot.replace(/^Plot: line through \d+ points, line through \d+ points, /, "").split(", text")[0];
  const [a, b, c] = drawn([
    "surf(zeros(3)); zlim([-1 1]); constantplane('z', 0.5); constantplane('z', -0.5); constantplane([0 0 0], 1); constantplane('z', 5)",
    "figure; surf(zeros(3)); zlim([-1 1]); constantplane('z', 0.5); constantplane('z', -0.5); view(-37.5, -30)",
    "figure; constantplane('x', 0.5); constantplane('y', 0.5); [az, el] = view; assert(isequal([az el], [-37.5 30]))",
  ], 3);
  assert.equal(at(a.plot), "plane [0 0 1] . (x, y, z) = -0.5, surface of 4 faces, plane [0 0 1] . (x, y, z) = 0.5");
  assert.equal(at(b.plot), "plane [0 0 1] . (x, y, z) = 0.5, surface of 4 faces, plane [0 0 1] . (x, y, z) = -0.5");
  assert.equal(at(c.plot), "plane [0 1 0] . (x, y, z) = 0.5, plane [1 0 0] . (x, y, z) = 0.5, plane [0 1 0] . (x, y, z) = 0.5");
});

test("rectangle: its position, limits, properties and rounded corners", () => {
  assert.deepEqual(matlab([
    "plot([0 1], [0 1])",
    "r = rectangle('Position', [2; 3; 7; 4])",
    // (tick steps of 2 and 1, a fifth of the spans 9 and 7 rounded)
    "disp([xlim ylim]); disp(numel(findobj(gca, 'Type', 'line')))",
    "disp({r.FaceAlpha, r.EdgeColorMode, r.SeriesIndex, r.Type})",
    "r.EdgeColor = 'm'; r.LineWidth = 2; r.Curvature = [0.5 1]; disp(r.EdgeColor); disp(r.EdgeColorMode); disp(r.Curvature)",
    "s = rectangle; disp(s.Position)",
    // (it has no legend entry)
    "l = legend; disp(numel(l.String))",
  ]), [
    "r =", "Rectangle with properties:", "FaceColor: 'none'", "EdgeColor: [0 0 0]", "LineWidth: 0.5000", "LineStyle: '-'", "Curvature: [0 0]", "Position: [2 3 7 4]", "Show all properties",
    "0    10     0     7", "1", "{[1]}    {'auto'}    {'none'}    {'rectangle'}",
    "1     0     1", "manual", "0.5000    1.0000", "0     0     1     1", "1",
  ]);
  // (every point of [1 1]'s outline is on the ellipse; one number 1 rounds the shorter side whole, and leaves 8 - 2 of
  // the longer one straight)
  assert.equal(cli("-c", [
    "import _matlab_plot as p; from _matlab_fn.graphics_regions import Rectangle",
    "def ring(pos, cur):",
    "    r = Rectangle(None); r.set_prop('Position', p._colvec(pos)); r.set_prop('Curvature', p._colvec(cur)); return r.ring()",
    "print(ring([1, 2, 3, 4], [0, 0]))",
    "print(max(abs(((x - 6) / 4) ** 2 + ((y - 3) / 1) ** 2 - 1) for x, y in ring([2, 2, 8, 2], [1, 1])) < 1e-14)",
    "e = ring([2, 2, 8, 2], [1]); print(all(abs((x - (3 if x < 6 else 9)) ** 2 + (y - 3) ** 2 - 1) < 1e-14 for x, y in e))",
  ].join("\n")), "[(1.0, 2.0), (4.0, 2.0), (4.0, 6.0), (1.0, 6.0)]\nTrue\nTrue\n");
  const [f, g] = drawn([
    "rectangle('Position', [0 0 2 1], 'FaceColor', [0 0 1], 'FaceAlpha', 0.25, 'EdgeColor', 'r', 'LineStyle', '--')",
    "figure; surf(ones(3)); hold on; rectangle('Position', [1 1 1 1], 'FaceColor', 'r')",
  ], 2);
  assert.match(f.svg, /<path d="M[^"]*Z" fill="#0000ff" fill-opacity="0.25" stroke="#ff0000"[^>]* stroke-dasharray=/);
  assert.match(g.plot, /rectangle, surface of 4 faces, line through 5 points/);
});

test("xregion, yregion, constantplane and rectangle: what is refused, and leaves nothing behind", () => {
  assert.deepEqual(refused([
    "xregion()", "xregion(3)", "xregion(1, [2 3])", "xregion([1 2 3])", "yregion(1i, 2)", "yregion(true, 2)", "xregion(1, 2, 3)",
    "xregion(1, 2, 'FaceAlpha')", "xregion(1, 2, 'FaceAlpha', 1.5)", "xregion(1, 2, 'Layer', 'middle')", "xregion(datetime(2020,1,1), datetime(2020,1,2))",
  ]), [
    "Not enough input arguments.", "xregion: the matrix of the regions' ends must be 2-by-n or n-by-2.",
    "xregion: the two ends must be scalars, or vectors of equal length.", "xregion: the matrix of the regions' ends must be 2-by-n or n-by-2.",
    "yregion: the regions' ends must be real numbers.", "yregion: the regions' ends must be real numbers.",
    "xregion: the regions are given by one matrix, or by their two ends.", "xregion: properties are given as pairs of a name and a value.",
    "ConstantRegion: FaceAlpha must be a number from 0 to 1.", "ConstantRegion: Layer must be 'bottom' or 'top'.",
    "xregion: datetime values are not supported in Sagebrush yet: use numbers.",
  ]);
  assert.deepEqual(refused([
    "constantplane('x')", "constantplane('w', 1)", "constantplane(eye(2), 1)", "constantplane([1 0 0; 0 1 0], 1)", "constantplane('x', [1 2; 3 4])",
    "rectangle('Position', [1 2 3])", "rectangle('Position', [1 2 -3 4])", "rectangle('Curvature', 2)", "rectangle([1 2 3 4])",
    "surf(ones(2)); xregion(1, 2)", "disp(numel(get(gca, 'Children')))",
  ]), [
    "Not enough input arguments.", "constantplane: a normal given as text must be \"x\", \"y\" or \"z\".",
    "constantplane: the normals must be three-element vectors, or the rows of an n-by-3 or the columns of a 3-by-n matrix.",
    "constantplane: 2 normals need as many offsets; there are 1.", "constantplane: the offset must be a scalar or a vector.",
    "rectangle: Position must be four finite numbers, [x y width height].", "rectangle: a negative width or height is not supported in Sagebrush.",
    "rectangle: Curvature must be one or two numbers from 0 to 1.", "rectangle: properties are given as pairs of a name and a value.",
    "xregion and yregion are not supported in 3-D axes in Sagebrush yet.", "1", "no error",
  ]);
});
