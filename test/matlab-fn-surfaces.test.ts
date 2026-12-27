import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// lib/_matlab_fn/graphics_surfaces.py. The expected values are the reference pages' rules worked out by hand: V(1:Ry:end,
// 1:Rx:end, 1:Rz:end), an ellipsoid's equation at angles whose sines are exact, linear data between grid points, areas.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // (without the lines that describe the figures)
  return r.stdout.split("\n").filter((l) => !/^(Plot: |Figure with |Saved |\(figures )/.test(l)).join("\n").trimEnd();
};
// (one line for each call: the message, or "none" when it isn't refused)
const messages = (calls: string[]) => run(calls.map((c) => `try, ${c}; disp('none'), catch e, disp(e.message), end`)).split("\n");

test("ellipsoid: center, semiaxes, size, class; exact where the sine is", () => {
  assert.equal(run([
    "[X, Y, Z] = ellipsoid(1, 2, 3, 2, 4, 6, 4);",
    // (the equator, longitudes 0, 90, 180, 270, 360 degrees; the poles; the lowest row first)
    "disp(isequal(X(3,:), [3 1 -1 1 3])); disp(isequal(Y(3,:), [2 6 2 -2 2])); disp(isequal(Z(:,1)', [-3, 3-6*sqrt(0.5), 3, 3+6*sqrt(0.5), 9]))",
    "disp(isequal(X([1 5],:), ones(2,5)))",
    "[X, Y, Z] = ellipsoid(0, 0, 0, 1, 1, 1, 12); disp([X(7,3) Y(7,2) Z(9,1)])",
    "[X, Y, Z] = ellipsoid(5, -1, 2, 1.5, 0.5, 3); disp(size(X)); disp(max(max(abs(((X-5)/1.5).^2 + ((Y+1)/0.5).^2 + ((Z-2)/3).^2 - 1))) < 1e-14)",
    "[a, b, c] = sphere(7); [X, Y, Z] = ellipsoid(0, 0, 0, 1, 1, 1, 7); disp(max(max(abs([X-a Y-b Z-c]))) < 1e-15)",
    "x = ellipsoid(single(1), 0, 0, 1, 1, 1, 1); disp(class(x)); disp(size(x))",
  ]), "   1\n   1\n   1\n   1\n    0.5000    0.5000    0.5000\n    21    21\n   1\n   1\nsingle\n     2     2");
});

test("ellipsoid: drawn without an output, as surf draws, in the axes given; refusals", () => {
  assert.equal(run([
    "ellipsoid(0, 0, 0, 1, 2, 3, 6, FaceAlpha=0.25)",
    "h = get(gca, 'Children'); disp(h.FaceAlpha); disp(size(h.ZData)); disp(get(gca, 'View'))",
    "a = subplot(1,2,1); b = subplot(1,2,2); ellipsoid(a, 0, 0, 0, 1, 1, 1); disp([numel(get(a,'Children')) numel(get(b,'Children'))])",
  ]), "    0.2500\n     7     7\n  -37.5000   30.0000\n     1     0");
  assert.deepEqual(messages(["ellipsoid(0,0,0,1,1)", "x = ellipsoid(0,0,0,1,1,1,0)", "x = ellipsoid(0,0,0,1,1,[1 2])", "x = ellipsoid(0,0,0,1,1,1i)", "x = ellipsoid(0,0,0,1,1,1,2,3)"]), [
    "Not enough input arguments.", "ellipsoid: the number of faces must be a positive integer.", "ellipsoid: zr must be a scalar of class double or single.",
    "ellipsoid: zr must be real.", "Too many input arguments."]);
});

test("surface: added to the axes as they are, its view and contents kept", () => {
  assert.equal(run([
    "title('kept'); s = surface([1 4 2; 0 3 5]); disp(get(gca, 'View')); disp(s.Type); disp(s.XData(:)'); disp(s.YData(:)')",
    "disp(isequal(s.CData, s.ZData))",
    "t = surface([1 5], [2 4 6], ones(3,2), [1 2; 3 4; 5 6], FaceAlpha=0.5, EdgeColor='none'); disp(t.FaceAlpha); disp(t.CData(3,1)); disp(t.EdgeColor)",
    "u = surface(magic(3), eye(3)); disp(u.CData(1,:)); disp(numel(get(gca, 'Children'))); disp(get(get(gca, 'Title'), 'String'))",
    "a = subplot(1,2,1); b = subplot(1,2,2); surface(a, magic(3)); surface(magic(3), 'Parent', a); disp([numel(get(a,'Children')) numel(get(b,'Children'))])",
  ]), "     0    90\nsurface\n     1     2     3\n     1     2\n   1\n    0.5000\n     5\nnone\n     1     0     0\n     3\nkept\n     2     0");
});

test("surface: a refused call adds nothing", () => {
  assert.deepEqual(messages(["surface()", "surface(1:3)", "surface(1:3, 1:3, magic(4))", "surface(magic(3), ones(2))", "surface(magic(3), ones(3,3,2))", "surface(magic(3)*1i)",
    "surface(magic(3), 'FaceColor')", "surface(magic(3), 'FaceColor', 'nocolor')"]).map((m) => m.slice(0, 44)), [
    "Not enough input arguments.", "surface: Z must be a matrix with at least tw", "surface: X must be a matrix the size of Z, o", "surface: C must be a matrix the size of Z, o",
    "surface: C must be a matrix the size of Z, o", "surface: Z must be real.", "surface: properties are given as pairs of a ", "Invalid color name 'nocolor'."]);
  assert.equal(run(["try, surface(1:3), catch, end", "disp(isempty(get(groot, 'Children')))", "try, surface(magic(3), 'FaceColor', 'nocolor'), catch, end", "disp(numel(get(gca, 'Children')))"]), "   1\n     0");
});

test("surf2patch: the faces are the surface's quadrilaterals, their first corners the grid's", () => {
  assert.equal(run([
    "Z = [1 2 8; 3 4 9]; C = [7 8 1; 9 10 2]; [f, v, c] = surf2patch([10 20 40], [5; 6], Z, C);",
    "disp(size(f)); disp(isequal(v, [10 5 1; 10 6 3; 20 5 2; 20 6 4; 40 5 8; 40 6 9])); disp(isequal(c, C(:)))",
    "disp(isequal(sortrows(sort(f, 2)), [1 2 3 4; 3 4 5 6])); disp(sort(f(:,1))')",
    // (each face goes round: consecutive corners differ in x or in y, not in both)
    "g = f(:, [2 3 4 1]); dx = v(f,1) ~= v(g,1); dy = v(f,2) ~= v(g,2); disp(all(xor(dx, dy)))",
    "[X, Y] = meshgrid([10 20 40], [5 6]); [f2, v2] = surf2patch(X, Y, Z); disp(isequal(f, f2) && isequal(v, v2))",
    "h = surf([10 20 40], [5 6], Z, C); s = surf2patch(h); disp(isequal(s.faces, f) && isequal(s.vertices, v) && isequal(s.facevertexcdata, c))",
    "s = surf2patch(Z, C); disp(s.vertices(4,:))",
    "[~, ~, c] = surf2patch(Z, cat(3, Z, 2*Z, 3*Z)); disp(c(2,:)); disp(size(c))",
    "p = patch(s); disp(size(p.Faces))",
  ]), "     2     4\n   1\n   1\n   1\n     1     3\n   1\n   1\n   1\n     2     2     4\n     3     6     9\n     6     3\n     2     4");
  assert.deepEqual(messages(["s = surf2patch(magic(3))", "s = surf2patch(magic(3), magic(3), 'triangles')", "s = surf2patch(magic(3), magic(4))", "s = surf2patch(gca)", "s = surf2patch(1:3, 1:3)"]).map((m) => m.slice(0, 40)), [
    "surf2patch: without C, only [f, v] = sur", "surf2patch: 'triangles' is not supported", "surf2patch: C must be a matrix the size ", "surf2patch: the object must be a surface", "surf2patch: Z must be a matrix with at l"]);
});

test("isocolors: data at vertices, for vertices and patches, one color or three", () => {
  assert.equal(run([
    // (linear in x, y and z: exact between the grid's points)
    "[x, y, z] = meshgrid(1:5, 1:4, 1:3); C = 2*x + 3*y - z;",
    "disp(isocolors(C, [1 1 1; 1.5 2 3; 5 4 1.5; 9 1 1; NaN 1 1])')",
    "disp(isocolors(10*x, 2*y, z-1, C, [15 5 1.5]))",
    "disp(isocolors([50 40 30 20 10], 1:4, 1:3, C, [50 1 1]))",
    "disp(isocolors(x, y, z, x, y, z, [1.5 2.25 3]))",
    "p = patch('Faces', [1 2 3], 'Vertices', [1 1 1; 2 1 1; 1 2 1.5]); isocolors(x, y, z, C, p); disp(p.FaceVertexCData')",
    "n = isocolors(x, y, z, p); disp(size(n)); disp(size(p.FaceVertexCData))",
    "disp(size(isocolors(x, y, z, zeros(0,3)))); disp(class(isocolors(single(C), [1 1 1])))",
  ]), "    4.0000    6.0000   20.5000       NaN       NaN\n     8\n     4\n    1.5000    2.2500    3.0000\n    4.0000    6.0000    6.5000\n     3     3\n     3     1\n     0     3\nsingle");
  assert.deepEqual(messages(["isocolors(ones(3), [1 1 1])", "isocolors(ones(3,3,3), [1 1])", "isocolors(ones(3,3,3), ones(3,3,3), ones(2,2,2), [1 1 1])", "isocolors([1 1 2], 1:3, 1:3, ones(3,3,3), [1 1 1])", "isocolors(ones(3,3,3))"]), [
    "isocolors: the color data must be 3-D arrays.", "isocolors: the vertices must be an N-by-3 array.", "isocolors: R, G and B must have the same size.", "isocolors: X must be monotonic.", "Not enough input arguments."]);
});

test("reducevolume: V(1:Ry:end, 1:Rx:end, 1:Rz:end) and its coordinates, in V's class", () => {
  assert.equal(run([
    "V = reshape(1:210, 5, 7, 6); [x, y, z] = meshgrid(10:10:70, 1:5, -1:4);",
    "[a, b, c, d] = reducevolume(x, y, z, V, [3 2 4]);",
    "disp(isequal(d, V(1:2:end, 1:3:end, 1:4:end))); disp(squeeze(a(1,:,1))); disp(b(:,1,1)'); disp(squeeze(c(1,1,:))')",
    "[a, b, c, d] = reducevolume(int8(V > 100), 3); [p, q, r] = meshgrid(1:3:7, 1:3:5, 1:3:6); disp(isequal(a, p) && isequal(b, q) && isequal(c, r)); disp(class(d))",
    "disp(isequal(reducevolume(10:10:70, 1:5, 1:6, V, 2), V(1:2:end, 1:2:end, 1:2:end)))",
    "disp(reducevolume(V, 100)); disp(isequal(reducevolume(V, 1), V)); disp(class(reducevolume(V > 3, 2)))",
  ]), "   1\n    10    40    70\n     1     3     5\n    -1     3\n   1\nint8\n   1\n     1\n   1\nlogical");
  assert.deepEqual(messages(["reducevolume(ones(3,3,3), 1.5)", "reducevolume(ones(3,3,3), [1 2])", "reducevolume(ones(3), 2)", "reducevolume(ones(3,3,3))", "[a, b] = reducevolume(ones(3,3,3), 2)", "[a, b, c, d] = reducevolume(1:3, 1:3, 1:3, ones(3,3,3), 2)"]).map((m) => m.slice(0, 45)), [
    "reducevolume: the reduction must be a positiv", "reducevolume: the reduction must be a positiv", "reducevolume: V must be a 3-D numeric array.", "Not enough input arguments.", "reducevolume: use one output, the volume, or ", "reducevolume: with vectors X, Y and Z, only n"]);
});

test("shrinkfaces: each face sf of its area, about its corners' mean, with vertices of its own", () => {
  assert.equal(run([
    // (sf 1/4 halves the lengths)
    "[f, v] = shrinkfaces([1 2 3; 2 4 3], [0 0; 6 0; 0 6; 6 6], 0.25);",
    "disp(isequal(v(f(1,:),:), [1 1; 4 1; 1 4])); disp(isequal(v(f(2,:),:), [5 2; 5 5; 2 5])); disp(size(v))",
    "area = @(v) norm(cross(v(2,:) - v(1,:), v(3,:) - v(1,:)))/2;",
    "s = struct('faces', [1 2 3], 'vertices', [1 0 0; 0 2 0; 0 0 3]); r = shrinkfaces(s); disp(abs(area(r.vertices)/area(s.vertices) - 0.3) < 1e-14); disp(max(abs(mean(r.vertices) - [1/3 2/3 1])) < 1e-15)",
    // (a face with fewer corners, padded with NaN; the mean of its own three corners)
    "[f, v] = shrinkfaces([1 2 3 4; 1 2 3 NaN], [0 0; 6 0; 6 6; 0 6], 0.25); disp(isnan(f)); disp(isequal(v(f(1,:),:), [1.5 1.5; 4.5 1.5; 4.5 4.5; 1.5 4.5])); disp(isequal(v(f(2,1:3),:), [2 1; 5 1; 5 4]))",
    "[f, v] = shrinkfaces([3 1 2], [0.1 0.7; 0.3 0.2; 0.9 0.4], 1); disp(isequal(v(f,:), [0.9 0.4; 0.1 0.7; 0.3 0.2]))",
    "p = patch('Faces', [1 2 3; 2 4 3], 'Vertices', [0 0; 6 0; 0 6; 6 6]); r = shrinkfaces(p, 0.25); disp(size(p.Vertices)); shrinkfaces(p, 0.25); disp(isequal(p.Vertices, r.vertices) && isequal(p.Faces, r.faces))",
  ]), "   1\n   1\n     6     2\n   1\n   1\n   0   0   0   0\n   0   0   0   1\n   1\n   1\n   1\n     4     2\n   1");
  assert.deepEqual(messages(["shrinkfaces([1 2 3], eye(3))", "shrinkfaces([1 2 4], eye(3), 1)", "shrinkfaces([1 2 3], eye(3), -1)", "shrinkfaces(struct('a', 1))",
    "p = patch([0 1 0], [0 0 1], [1 2 3]); shrinkfaces(p)"]).map((m) => m.slice(0, 50)), [
    "Not enough input arguments.", "shrinkfaces: the faces must be row numbers of the ", "shrinkfaces: the shrink factor must not be negativ", "shrinkfaces: the structure must have the fields fa", "shrinkfaces: changing a patch with colors for each"]);
});

/** the colors in the exported pictures of the figures the calls draw, without the page's white and the labels' gray */
const colors = (calls: string[]) => run([
  "d = tempname; mkdir(d); f = fullfile(d, 'o.svg');",
  ...calls.map((c) => `figure; ${c}; axis off; print('-dsvg', f); x = regexp(fileread(f), '#[0-9a-f]{6}', 'match'); disp(strjoin(setdiff(x, {'#ffffff','#262626'}), ' ')); close`),
  "rmdir(d, 's')",
]).split("\n").map((l) => l.trim());

test("surf, mesh, surface: RGB triplets are the colors, whatever the colormap", () => {
  const C = "C = cat(3, ones(2), zeros(2), zeros(2))";
  assert.deepEqual(colors([
    `${C}; surf(zeros(2), C, 'EdgeColor', 'none'); colormap(gray(2))`, `${C}; mesh(zeros(2), C); colormap(gray(2))`, `${C}; surface(zeros(2), C, 'EdgeColor', 'none'); view(3)`,
    `${C}; s = surf(zeros(2), 'EdgeColor', 'none'); s.CData = uint8(255*C)`,
    // (the mean of the corners: red and blue)
    "surf(zeros(2), cat(3, [1 0; 1 0], zeros(2), [0 1; 0 1]), 'FaceColor', 'interp', 'EdgeColor', 'none')",
  ]), ["#ff0000", "#ff0000", "#ff0000", "#ff0000", "#800080"]);
  // (a mesh's lines have their first vertices' colors, and the edges' colors don't change the faces')
  const D = "C = cat(3, [1 0; 0 0], [0 1; 0 0], [0 0; 1 1])";
  assert.deepEqual(colors([
    `${D}; mesh(zeros(2), C)`, `${D}; mesh(zeros(2), C, 'LineWidth', 2); view(2)`,
    `${D}; surf(zeros(2), C, 'FaceColor', 'flat', 'EdgeColor', 'interp'); view(3)`, `${D}; surf(zeros(2), C, 'FaceColor', 'interp', 'EdgeColor', 'flat')`,
  ]), ["#0000ff #00ff00 #ff0000", "#0000ff #00ff00 #ff0000", "#0000ff #008080 #800080 #808000 #ff0000", "#0000ff #00ff00 #404080 #ff0000"]);
  assert.equal(run(["surf([1 5; 2 3], rand(2,2,3)); disp(clim)"]), "     0     1");
  assert.match(messages(["surf(zeros(2), ones(3))"])[0], /^surf: C must have the size of Z/);
});

test("CDataMapping direct: the colors' own numbers, not places between the color limits", () => {
  const at = (f: string, v: string) => `${f}(zeros(2), ${v}*ones(2), 'CDataMapping', 'direct'${f === "mesh" ? "" : ", 'EdgeColor', 'none'"}); view(3); colormap(eye(3)); clim([0 10])`;
  assert.deepEqual(colors([
    at("surface", "2"), at("surf", "2"), at("mesh", "2"), at("surf", "2.9"), at("surf", "-4"), at("surf", "Inf"),
    // (without 'direct': 2 of [0 10] is in the first third)
    "surf(zeros(2), 2*ones(2), 'EdgeColor', 'none'); colormap(eye(3)); clim([0 10])",
    // (integers count from 0)
    ...["surf", "mesh", "surface"].flatMap((f) => [at(f, "uint8(1)").replace("*ones(2)", "*uint8(ones(2))"), at(f, "int8(5)").replace("*ones(2)", "*int8(ones(2))")]),
    ...["2", "uint8(2)"].map((v) => `patch([0 1 1], [0 0 1], [0 0 0], 'FaceVertexCData', ${v}, 'FaceColor', 'flat', 'EdgeColor', 'none', 'CDataMapping', 'direct'); colormap(eye(3)); view(3)`),
  ]), ["#00ff00", "#00ff00", "#00ff00", "#00ff00", "#ff0000", "#0000ff", "#ff0000", ...Array(3).fill(["#00ff00", "#0000ff"]).flat(), "#00ff00", "#0000ff"]);
  assert.deepEqual(messages(["surf(zeros(2), 'CDataMapping', 'no')"]), ["CDataMapping must be 'scaled' or 'direct'."]);
});

test("a surface's automatic colors follow its heights until CData is set", () => {
  assert.equal(run([
    "s = surface(zeros(2)); s.ZData = ones(2); disp(s.CDataMode); disp(s.CData(1)); s.ZData(2) = 7; disp(s.CData(2)); s.CData(1) = 4; disp(s.CDataMode); s.ZData = zeros(2); disp(s.CData(:)')",
    "s.CDataMode = 'auto'; disp(any(s.CData(:)))",
    "s = surface(zeros(2), ones(2)); disp(s.CDataMode); s = surface(zeros(2), 'CData', ones(2)); disp(s.CDataMode)",
    // (the heights themselves given as colors are given colors)
    "Z = [1 2; 3 4]; s = surface(Z, Z); s.ZData = -Z; disp([s.CDataMode ' ' mat2str(s.CData)]); s = surface(1:2, 1:2, Z, Z); s.ZData = -Z; disp([s.CDataMode ' ' mat2str(s.CData)]); s = surfc(Z, Z); s(1).ZData = -Z; disp([s(1).CDataMode ' ' mat2str(s(1).CData)]); s = mesh(Z, Z); s.ZData = -Z; disp([s.CDataMode ' ' mat2str(s.CData)])",
    "s = surfc(magic(3)); s(1).ZData = 2*magic(3); disp(s(1).CData(1)); s = mesh(magic(3)); s.ZData = zeros(3); disp(s.CData(1))",
  ]), "auto\n     1\n     7\nmanual\n     4     7     1     1\n   0\nmanual\nmanual\n" + "manual [1 2;3 4]\n".repeat(4) + "    16\n     0");
});
