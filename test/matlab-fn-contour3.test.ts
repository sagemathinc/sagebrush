import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// contour3 (lib/_matlab_fn/graphics_contour3.py), and contourslice on a surface (lib/_matlab_plot.py). The expected
// numbers are derived here: a plane z = a x + b y has straight contour lines, whose crossings with the grid are exact.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trimEnd().split("\n");
};
const HIDDEN = "set(groot, 'DefaultFigureVisible', 'off'); ";

test("contour3: the contour matrix, the levels, and the axes around them", () => {
  assert.deepEqual(run([
    HIDDEN + "[x, y] = meshgrid(0:2, 0:1); z = 4*x + 2*y;",
    // (4x + 2y = 4 meets the grid at (1, 0) and (0.5, 1), the higher values on the left)
    "[M, c] = contour3(x, y, z, [4 4]); disp(mat2str(M)); disp(c.Type); disp(isequal(M, c.ContourMatrix))",
    "disp(mat2str([xlim ylim zlim])); [a, e] = view; disp(mat2str([a e]))",
    // (one level: the color limits a unit to each side; several: from the lowest to the highest, not Z's range)
    "disp(mat2str(clim)); contour3(x, y, z, [2 3 7]); disp(mat2str(clim))",
    // (vectors and the default column and row numbers; 3 levels inside 0 to 10)
    "disp(isequal(contour3(0:2, [0 1]', z, [4 4]), M)); N = contour3(z, [4 4]); disp(isequal(N(:, 2:3), M(:, 2:3) + 1))",
    "[~, c] = contour3(z, 3); disp(mat2str(c.LevelList)); c.ZData = 2*z; disp(mat2str(c.LevelList))",
    "[~, c] = contour3(z, [1 2]); c.ZData = 2*z; disp(mat2str(c.LevelList))",
    "disp(isequal(contour3(int8(z), 3), contour3(single(z), 3), contour3(z, uint8(3))))",
    "h = contour3(gca, z, [4 4]); disp(isequal(h, N))",
  ]), [
    "[4 0.5 1;2 1 0]", "contour", "   1", "[0 2 0 1 0 10]", "[-37.5 30]", "[3 5]", "[2 7]",
    "   1", "   1", "[2.5 5 7.5]", "[5 10 15]", "[1 2]", "   1", "   1",
  ]);
});

test("contour3: LineSpec, names and values, hold", () => {
  assert.deepEqual(run([
    HIDDEN + "z = magic(4); s = @(c) disp([mat2str(c.LineColor) ' ' c.LineStyle ' ' num2str(c.LineWidth) ' ' c.ShowText]);",
    "[~, c] = contour3(z); s(c)",
    "[~, c] = contour3(z, '--g'); s(c); [~, c] = contour3(z, 3, 'o:'); s(c); [~, c] = contour3(z, \"red\", LineWidth=2, ShowText=true); s(c)",
    "[~, c] = contour3(z, 'EdgeColor', 'b'); s(c); c.LineWidth = 3; s(c); disp(mat2str(c.EdgeColor))",
    "plot(1:3); hold on; contour3(z); disp(mat2str(get(gca, 'View'))); disp(numel(get(gca, 'Children')))",
  ]), [
    "'flat' - 0.5 off", "[0 1 0] -- 0.5 off", "'flat' : 0.5 off", "[1 0 0] - 2 on", "[0 0 1] - 0.5 off", "[0 0 1] - 3 off", "[0 0 1]",
    "[0 90]", "2",
  ].map((l) => (l === "2" ? "     2" : l)));
});

test("contour3: NaN corners cut the lines; what isn't documented or isn't supported is refused", () => {
  const out = run([
    HIDDEN + "z = [0 1 2; 0 1 2; 0 1 NaN];",
    "disp(mat2str(contour3(z, [0.5 0.5]))); disp(mat2str(contour3(z, [1.5 1.5])))",
    "p = plot(1:3); f = {@() contour3(), @() contour3([1 2 3]), @() contour3(ones(3)), @() contour3([1 2; 3 Inf]), @() contour3([1 2; 3 4i]), ...",
    "  @() contour3(magic(3) > 4), @() contour3(NaN(3)), @() contour3([1 2], 1:3, magic(3)), @() contour3([1 3 2], 1:3, magic(3)), ...",
    "  @() contour3(magic(3), 0), @() contour3(magic(3), 2.5), @() contour3(magic(3), [3 2]), @() contour3(magic(3), []), ...",
    "  @() contour3(magic(3), 'nonsense'), @() contour3(magic(3), 'LevelStep', 2), @() contour3(magic(3), 'LineWidth', 0), @() contour3(1, 2, 3, 4, 5)};",
    "for k = 1:numel(f) - 4, try, f{k}(); disp('no error'), catch e, disp(e.message), end, end, disp(isvalid(p))",
    "for k = numel(f) - 3:numel(f), try, f{k}(); disp('no error'), catch e, disp(e.message), end, end",
  ]);
  // (between columns 1 and 2, and 2 and 3, with the higher values, on the right, on the left of a line going up the
  // matrix; the last cell has a NaN corner, and the second line ends at the row above it)
  assert.deepEqual(out.slice(0, 2), ["[0.5 1.5 1.5 1.5;3 3 2 1]", "[1.5 2.5 2.5;2 2 1]"]);
  const want = [
    /^Not enough input/, /at least 2 rows/, /two different values/, /infinite/, /must be real/, /not logical/, /two different values/, /length 3/,
    /strictly increasing/, /whole number/, /whole number/, /must be increasing/, /finite levels/, /^   1$/, /color\/linetype/, /LevelStep/, /positive/, /^Too many input/,
  ];
  assert.equal(out.length - 2, want.length, out.join("\n"));
  want.forEach((w, k) => assert.match(out[k + 2], w));
});

test("contour3 drawn: in the interactive view each line at its level's height, colored from the lowest level to the highest; dashes in the SVG alone", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const show = async (id: number, code: string) => {
    await s.handle({ id, code, matlab: true });
    return msgs.find((m) => m.id === id && m.display)?.display;
  };
  const Z = "[x, y] = meshgrid(0:2, 0:1); z = 4*x + 2*y;\n";
  const shown = await show(1, Z + "contour3(x, y, z, [3 7], 'ShowText', 'on')");
  const scene = JSON.parse(shown["application/vnd.sagebrush.scene3d+json"]);
  const lines = scene.objects.filter((o: any) => o.type === "lines");
  const heights = lines.map((o: any) => [...new Set(o.pos.filter((_: number, k: number) => k % 3 === 2))]);
  assert.deepEqual(heights, [[3], [7]]);
  for (const o of lines) for (let k = 0; k < o.pos.length; k += 3) assert.equal(4 * o.pos[k] + 2 * o.pos[k + 1], o.pos[k + 2]);
  // (viridis's first and last colors)
  assert.deepEqual(lines.map((o: any) => o.color), ["#440154", "#fde725"]);
  assert.deepEqual(scene.objects.filter((o: any) => o.type === "text").map((o: any) => [o.text, o.pos[2]]), [["3", 3], ["7", 7]]);
  for (const c of ["#440154", "#fde725"]) assert.ok(shown["image/svg+xml"].includes(`stroke="${c}"`), c);
  const dashed = await show(2, Z + "contour3(x, y, z, [3 7], 'r--')");
  assert.equal(dashed["application/vnd.sagebrush.scene3d+json"], undefined);
  assert.match(dashed["image/svg+xml"], /<path [^>]*stroke="#ff0000"[^>]*stroke-dasharray|<path [^>]*stroke-dasharray[^>]*stroke="#ff0000"/);
});

test("contourslice on a surface: the lines lie on it at their levels, a flat one as the plane, nothing outside the volume", () => {
  assert.deepEqual(run([
    HIDDEN + "[X, Y, Z] = meshgrid(-2:0.5:2); V = X + 2*Y + 3*Z; [u, v] = meshgrid(-1:0.5:1, -1.5:0.5:1.5); w = u.*v/2;",
    // (V is linear, so V's level holds exactly on the segments of the surface's grid, and so does w on each)
    "h = contourslice(X, Y, Z, V, u, v, w, [-1 0 2]); e = 0; f = 0;",
    "for k = 1:numel(h), p = [h(k).XData h(k).YData h(k).ZData]; c = h(k).CData(1); disp(isnan(p(end, 1))); p = p(1:end-1, :);",
    "  e = max(e, max(abs(p*[1; 2; 3] - c))); f = max(f, max(abs(p(:, 1).*p(:, 2)/2 - p(:, 3)))); end",
    "disp(e < 1e-14); disp(f < 1e-14); disp(mat2str(unique(arrayfun(@(k) h(k).CData(1), 1:numel(h)))))",
    // (a closed line may start elsewhere: the points compared as a set)
    "[a, b] = meshgrid(-2:0.5:2); q = @(h) unique(round(rmmissing([vertcat(h.XData) vertcat(h.YData) vertcat(h.ZData)]), 12), 'rows');",
    "s = q(contourslice(X, Y, Z, X.^2 + Y.^2 + Z, a, b, 0*a + 1, [2 3])); t = q(contourslice(X, Y, Z, X.^2 + Y.^2 + Z, [], [], 1, [2 3]));",
    "disp(size(s, 1) > 10 && isequal(s, t))",
    "disp(numel(contourslice(X, Y, Z, V, a, b, 0*a + 5, 3)))",
    "try, contourslice(X, Y, Z, V, a, b, w), catch e, disp(e.message), end",
    "try, contourslice(X, Y, Z, V, a, b, a*1i), catch e, disp(e.message), end",
    "try, contourslice(X, Y, Z, V, a, 1, 2), catch e, disp(e.message), end",
  ]).map((l) => l.trim()), [
    "1", "1", "1", "1", "1", "[-1 0 2]", "1", "0", "contourslice: the matrices of a surface must have the same size.",
    "contourslice: the matrices of a surface must be real.",
    "contourslice: the planes' positions must be vectors, or all three matrices, which make one surface.",
  ]);
});
