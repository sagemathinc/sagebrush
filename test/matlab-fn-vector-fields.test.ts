import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// lib/_matlab_fn/graphics_vector_fields.py. The numbers are worked out by hand from the rules in the catalog's entries
// (catalog/matlab/vectorfields.json), or are properties that any right answer has.
const CLI = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], figures = false): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-vec-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--figures", "figs", "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    if (figures) return readdirSync(join(dir, "figs")).sort().map((f) => readFileSync(join(dir, "figs", f), "utf8")).join("\n");
    return r.stdout.split("\n").filter((l) => !/^(Plot|Saved)/.test(l)).join("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const NEAR = "near = @(a, b) isequal(size(a), size(b)) && all(abs(a(:) - b(:)) < 1e-12);";

test("stream2, stream3: steps of so many cells along the faster axis, in the direction at the step's start; where lines end", () => {
  assert.equal(run([NEAR,
    // (cells 2 by 0.5, so the field (2, -1) crosses one cell and two: y leads, and half a step in x is 0.5)
    "[x, y] = meshgrid(0:2:6, -2:0.5:1);",
    "c = stream2(x, y, 2 + 0*x, -1 + 0*x, 0, 0, 0.5); k = (0:8)'; disp(near(c{1}, [k/2, -k/4]))",
    // (u = 1, v = x: Euler's (0,0), (1/2,0), (1,1/4), (3/2,3/4), then v leads: (3/2 + 1/3, 5/4))
    "[x, y] = meshgrid(0:4); c = stream2(x, y, 1 + 0*x, x, 0, 0, [0.5 5]);",
    "disp(near(c{1}, [0 0; 0.5 0; 1 0.25; 1.5 0.75; 1.5 + 1/3, 1.25]))",
    // (the default step reaches the edge itself, whatever its rounding; a grid that runs backwards is the same grid)
    "c = stream2(x, y, 1 + 0*x, 0*x, [0 9], 2); disp([size(c{1}), c{1}(end, :), size(c{2})])",
    "d = stream2(fliplr(x), flipud(y), 1 + 0*x, 0*x, 0, 2); disp(near(c{1}, d{1}))",
    // (the last vertex is the one where the field is NaN)
    "u = 1 + 0*x; u(:, 4) = NaN; c = stream2(x, y, u, 0*x, 0, 2, 1); disp(c{1}(end, :))",
    "c = stream2(x, y, 0*x, 0*x, 1, 1); disp(c{1})",
    "o = ones(3, 4, 2); c = stream3(0*o, 0*o, o, [1 4], [2 3], [1 1], 0.5); disp(size(c)); disp(c{2})",
  ]), "   1\n   1\n    41     2     4     2     0     2\n   1\n     3     2\n     1     1\n     1     2\n    4.0000    3.0000    1.0000\n    4.0000    3.0000    1.5000\n    4.0000    3.0000    2.0000\n");
});

test("streamslice: the lines follow the field and keep apart; density, planes and arrows", () => {
  assert.equal(run([
    "[x, y] = meshgrid(-5:5); [v, a] = streamslice(x, y, -y, x); w = 0; c = 0;",
    "for k = 1:numel(v), r = hypot(v{k}(:,1), v{k}(:,2)); s = v{k}(2:end,:) - v{k}(1:end-1,:);",
    // (a rotation's lines are circles; the field interpolated is exact, the midpoint rule nearly)
    "  w = max(w, max(r) - min(r)); m = v{k}(1:end-1,:); c = c + sum(m(:,1).*s(:,2) - m(:,2).*s(:,1) <= 0); end",
    "disp([w < 0.01, c, numel(v) == numel(a), all(cellfun(@(q) isequal(size(q), [3 2]), a))])",
    // (no two lines nearer than half the spacing, 1/20 of the box)
    "d = Inf; for i = 1:numel(v), for j = i+1:numel(v), p = v{i}; q = v{j}(1:3:end,:);",
    "  d = min(d, min(min((p(:,1) - q(:,1)').^2 + (p(:,2) - q(:,2)').^2))); end, end, disp(sqrt(d) >= 0.25 - 1e-9)",
    "n = @(s) numel(streamslice(x, y, 1 + 0*x, 0*x, s, 'noarrows')); r = n(2)/n(1); close all; disp(r > 1.5 && r < 2.5)",
    "[X, Y, Z] = meshgrid(-2:2, -1:1, 0:3); [v, a] = streamslice(X, Y, Z, 1 + 0*X, 0*X, X, [], 0.5, [0 2.5]);",
    "p = cellfun(@(q) [q(1,2) q(1,3)], v, 'UniformOutput', false); p = cat(1, p{:}); t = cellfun(@(q) size(q, 2), a);",
    "disp([any(p(:,1) == 0.5), any(p(:,2) == 0), any(p(:,2) == 2.5), all(p(:,1) == 0.5 | p(:,2) == 0 | p(:,2) == 2.5), all(t == 3)])",
  ]), "     1     0     1     1\n   1\n   1\n   1   1   1   1   1\n");
});

test("interpstreamspeed: each vertex sf times the speed from the one before, along the line, round its corners", () => {
  assert.equal(run([NEAR,
    "[x, y] = meshgrid(0:4); c = interpstreamspeed(x, y, 0*x + 3, 0*x + 4, {[0 0; 1 0; 1 4], zeros(0, 2)}, 0.15);",
    // (speed 5: 0.75 at a time)
    "k = 0.75*(0:6)'; disp([near(c{1}, [min(k, 1), max(k - 1, 0)]), size(c{2})])",
    "c = interpstreamspeed(y + 1, {[2 1; 2 5]}, 0.5); disp(near(c{1}, [2 1; 2 1.5; 2 2.25; 2 3.375]))",
    "[X, Y, Z] = meshgrid(1:4); c = interpstreamspeed(X, Y, Z, 0*X, 0*X, -Z, {[2 2 4; 2 2 1]}, 0.5); disp(near(c{1}, [2 2 4; 2 2 2; 2 2 1]))",
  ]), "     1     0     2\n   1\n   1\n");
});

test("streamline and streamparticles: one color, nothing cleared, the numbers of particles", () => {
  assert.equal(run([
    "v = {[1:9; 2:10]', [1:5; 1:5]'}; h = streamline(v, 'LineWidth', 2); g = streamline(v);",
    "disp([numel(h), h(1).LineWidth, isequal(h(1).Color, h(2).Color), isequal(h(1).Color, g(1).Color), numel(get(gca, 'Children'))])",
    "p = streamparticles(v); disp([numel(p.XData), numel(get(gca, 'Children'))]); disp([p.LineStyle p.Marker])",
    "p = streamparticles(v, 0.5); disp(p.XData)",
    "p = streamparticles(v, 3, ParticleAlignment='on', Marker='*', MarkerEdgeColor=[0 0.5 0], Animate=2, FrameRate=10); disp(p.XData); disp(p.Color(:)')",
    "n = numel(get(gca, 'Children')); q = streamparticles(h(1), v, 2); disp([q == h(1), numel(get(gca, 'Children')) == n, h(1).XData])",
  ]), "     2     2     1     0     4\n    14     5\nnoneo\n     1     3     5     7     9     2     4\n     1     4     7     1     4\n         0    0.5000         0\n     1     1     1     8\n");
});

test("streamtube and streamribbon: the width, across the line, at every vertex; the twist is the turn on the way", () => {
  assert.equal(run([NEAR,
    "t = (0:0.2:4)'; v = [cos(t) sin(t) t/3]; w = 0.1 + t/20; h = streamtube({v}, {w}, [2 7]); s = size(h.XData);",
    // (scale 2: the radius is w)
    "r = sqrt((h.XData - v(:,1)).^2 + (h.YData - v(:,2)).^2 + (h.ZData - v(:,3)).^2); disp([s, near(r, repmat(w, 1, 8))])",
    "a = {t}; h = streamribbon({v}, a, 0.4); d = [diff(h.XData, 1, 2) diff(h.YData, 1, 2) diff(h.ZData, 1, 2)];",
    "disp([size(h.XData), near(sqrt(sum(d.^2, 2)), 0.4 + 0*t), near(mean(h.XData, 2), v(:,1))])",
    // (a turning, rising flow: on its axis the curl's half is 1 and the speed 1, so the angle is the height risen)
    "[X, Y, Z] = meshgrid(-1:1, -1:1, 0:4); h = streamribbon(X, Y, Z, -Y, X, 1 + 0*X, 0, 0, 0, 2); z = h.ZData(:,1);",
    "disp([z(end) == 4, near(h.XData(:,2), cos(z)), near(h.YData(:,2), sin(z))])",
    "g = streamribbon({[0 0 0; 0 0 4]}, X, Y, Z, 0*X + 1, 0*X + 2, 2); disp(near(g.XData(2,2), cos(2)))",
    // (the tube is wider where the flow spreads; one for each start, empty for one outside)
    "h = streamtube(X, Y, Z, X, Y, 1 + Z.^2, [0 7], [0 0], [0 0]); w = max(h(1).XData, [], 2); disp([numel(h), all(diff(w) > -1e-12), w(end) > w(1), numel(h(2).XData)])",
  ]), "    21     8     1\n    21     2     1     1\n   1   1   1\n   1\n     2     1     1     0\n");
});

test("coneplot: cones closed and pointing out, their bases at the points, their tips a vector away", () => {
  assert.equal(run([NEAR,
    "[X, Y, Z] = meshgrid(0:2); p = coneplot(X, Y, Z, X, 2 + 0*X, 0*X, [0.5 9 1], [1 1 0], 1, Z + X, 0); V = p.Vertices; F = p.Faces;",
    // (12 around, the base's center, the tip; the point outside has none)
    "disp([size(V), size(F)]); disp(near(V([13 14 27 28], :), [0.5 1 1; 1 3 1; 1 0 1; 2 2 1])); disp(unique(p.FaceVertexCData)')",
    "a = V(F(:,1),:); b = V(F(:,2),:); c = V(F(:,3),:); L = [hypot(0.5, 2) hypot(1, 2)];",
    // (a pyramid on a regular 12-gon of radius 0.15 L: its base 3 r^2)
    "disp(near(sum(dot(a, cross(b, c, 2), 2))/6, sum(3*(0.15*L).^2.*L/3)))",
    "p = coneplot(X, Y, Z, 0*X, 0*X, 1 + 0*X, X(:), Y(:), Z(:)); q = coneplot(X, Y, Z, 0*X, 0*X, 1 + 0*X, X(:), Y(:), Z(:), 0.5);",
    // (the diagonal 2 sqrt(3) over the cube root of 27)
    "l = @(p) p.Vertices(14,3) - p.Vertices(13,3); disp(near([l(p) l(q)], [2 1]/sqrt(3)))",
    "q = coneplot(X, Y, Z, X, Y, Z, 1, 1, 1, 'quiver', 0); disp([class(q) ' ' q.AutoScale]); disp([q.UData q.ScaleFactor])",
    "p = coneplot(X, Y, Z, X, Y, Z, 'nointerp'); disp(size(p.Faces, 1)/24)",
  ]), "    28     3    48     3\n   1\n    1.5000    2.0000\n   1\n   1\nmatlab.graphics.chart.primitive.Quiver off\n     1     1\n    26\n");
});

test("quiver3: its forms, the scale, LineSpec and properties", () => {
  assert.equal(run([NEAR,
    "o = ones(2, 3); q = quiver3(1:3, [5 7], o, o, o, 0*o); disp(q.XData); disp(q.YData); v = get(gca, 'View'); disp(v(:)')",
    // (the box 2 by 2 by 0, six arrows of length sqrt(2))
    "disp(near(q.ScaleFactor, 0.9*sqrt(8)/sqrt(6)/sqrt(2)))",
    "q.AutoScaleFactor = 1.8; a = q.ScaleFactor; q.AutoScale = 'off'; disp([near(a, 1.8*sqrt(8/12)), q.ScaleFactor])",
    "q = quiver3([4 5 6], [1 0 0], [0 1 0], [0 0 1], 'off', '--sr', 'filled', 'LineWidth', 2); disp([q.XData; q.YData])",
    "disp([q.AutoScale ' ' q.ShowArrowHead ' ' q.LineStyle ' ' q.Marker]); disp([q.Color(:)' q.LineWidth])",
    "q = quiver3(0, 0, 0, 1, 2, 3); disp(q.ScaleFactor); q = quiver3(1:3, 1:3, 1:3, [0 0 0], [0 0 0], [0 NaN 0]); q = quiver3([], [], [], [], [], []);",
    "try, q.ScaleFactor = 2; catch e, disp(e.message), end",
    "try, quiver3(1:3, 1:2, ones(3, 2), o, o, o), catch e, disp(e.message(1:8)), end",
  ]), "     1     2     3\n     1     2     3\n     5     5     5\n     7     7     7\n  -37.5000   30.0000\n   1\n     1     1\n     1     2     3\n     1     1     1\noff off -- s\n     1     0     0     2\n    0.9000\nThe 'ScaleFactor' property is read-only.\nquiver3:\n");
});

test("the pictures: arrows, cones and lines are in the SVG, in space and seen from above", () => {
  const svg = run([
    "q = quiver3(0:1, 0:1, 0:1, [1 1], [0 1], [0 0], 'Color', [1 0 0]);",
    "figure; quiver3(0:1, 0:1, 0:1, [1 1], [0 1], [0 0], 'Color', [0 1 0]); view(2)",
    "figure; [X, Y, Z] = meshgrid(0:2); p = coneplot(X, Y, Z, X, Y, Z, 1, 1, 1); p.FaceColor = [0 0 1]; view(3)",
    "figure; h = streamribbon({[0 0 0; 1 1 1; 2 1 2]}, {[0 1 2]}); h.FaceColor = [0 1 1]; view(3)",
    "figure; streamparticles({[1 2; 3 4]});",
  ], true);
  assert.equal(svg.split("</svg>").length - 1, 5);
  for (const c of ["#ff0000", "#00ff00", "#0000ff", "#00ffff"]) assert.ok(svg.includes(c), c);
});

test("what is refused, in words", () => {
  const out = run([
    "[x, y] = meshgrid(1:3); [X, Y, Z] = meshgrid(1:3); v = {[1 1 1; 2 2 2]};",
    "t = {@() stream2(x, y, x, 1i*y, 1, 1), @() stream2(x, y, x, y, 1, 1, 0), @() stream2(x, y, x, y, [1 2], [1 2 3]), @() stream2(x', y', x, y, 1, 1), ...",
    "  @() streamline(), @() streamslice(x, y, x, y, 'cubic'), @() streamslice(x, y, x, y, 0), @() streamparticles(v, 1, 'Animate', Inf), @() streamtube({[1 1]}), ...",
    "  @() streamtube(X, Y, Z, X, Y, Z, 1, 1, 1, [0 20]), @() streamribbon(v, {1}), @() coneplot(X, Y, Z, X, Y, Z, 1, 1, 1, X, 'quiver'), @() coneplot(X, Y, Z, X, Y, Z, 1, 1, 1, 'makima'), ...",
    "  @() quiver3(1, 2, 3), @() quiver3(1, 2, 3, 4, 5, 6, -1), @() interpstreamspeed(x, y, x, y)};",
    "for k = 1:numel(t), try, t{k}(); fprintf('%d answered\\n', k), catch e, fprintf('%d|%s\\n', k, e.message), end, end",
  ]).trim().split("\n");
  assert.equal(out.length, 16);
  for (const l of out) assert.match(l, /^\d+\|\S.{15,}/);
});

test("quiver3: MarkerFaceColor 'auto' fills the markers with the figure's color, and 'filled' with the arrows'", () => {
  const fills = (code: string) => [...run([code], true).matchAll(/<(?:circle|path|rect|polygon)[^>]*fill="(#[0-9a-f]{6})"[^>]*stroke="#ff0000"/g)].map((m) => m[1]);
  assert.deepEqual(fills("figure('Color', 'g'); quiver3(0, 0, 0, 1, 0, 0, 'or', 'MarkerFaceColor', 'auto')"), ["#00ff00"]);
  assert.deepEqual(fills("figure('Color', 'g'); quiver3(0, 0, 0, 1, 0, 0, 'or', 'filled')"), ["#ff0000"]);
  assert.deepEqual(fills("figure('Color', 'g'); quiver3(0, 0, 0, 1, 0, 0, 'or', 'filled', 'MarkerFaceColor', 'auto')"), ["#00ff00"]);
});
