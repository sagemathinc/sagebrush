import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// fill3 (lib/_matlab_fn/graphics_fill3.py). What is expected is what the documentation's page on fill3 says of X, Y, Z
// and C: a Patch for each region, matrices by their columns, a vector shared by the regions, and C a color, a value for
// each region, or a value for each vertex.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\nclose all\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trim().split("\n").map((l) => l.trim());
};
const SHOW = "s = @(p) fprintf('%s|%s|%s|%s\\n', mat2str(p.XData'), mat2str(p.YData'), mat2str(p.ZData'), mat2str(p.CData'));";

test("fill3: a patch for each region; vectors of any orientation, matrices by columns, a shared vector", () => {
  assert.deepEqual(run([
    SHOW,
    "p = fill3([0 5 2], [1; 1; 6], [3 4 8], 'm'); disp(class(p)); disp(mat2str(size(p.XData))); disp(mat2str([p.XData p.YData p.ZData])); disp(mat2str(p.FaceColor)); disp(mat2str(p.EdgeColor)); disp(isempty(p.CData))",
    "disp(mat2str(get(gca, 'View')))",
    "X = [0 4; 3 7; 1 5]; Z = [2 1; 2 3; 6 9];",
    "p = fill3(X, X + 1, Z, [8 9]); disp(numel(p)); disp(p(1).FaceColor); s(p(1)), s(p(2))",
    "p = fill3(X, [1 6 2], Z, [8; 9]); s(p(2))",
    // (the vector's length is the number of columns alone: the rows are the regions)
    "p = fill3(X', [1 6 2], Z', X'); s(p(2)); disp(p(2).FaceColor)",
    // (a square matrix: its columns)
    "p = fill3(magic(3), 1:3, 1:3, [5; 6; 7]); s(p(2))",
  ]), [
    "matlab.graphics.primitive.Patch", "[3 1]", "[0 1 3;5 1 4;2 6 8]", "[1 0 1]", "[0 0 0]", "1", "[-37.5 30]",
    "2", "flat", "[0 3 1]|[1 4 2]|[2 2 6]|8", "[4 7 5]|[5 8 6]|[1 3 9]|9",
    "[4 7 5]|[1 6 2]|[1 3 9]|9",
    "[4 7 5]|[1 6 2]|[1 3 9]|[4 7 5]", "interp",
    "[1 5 9]|[1 2 3]|[1 2 3]|6",
  ]);
});

test("fill3: what C means: an RGB triplet, a value for the region or for each vertex; the color limits", () => {
  assert.deepEqual(run([
    "x = [0 5 2]; y = [1 1 6]; z = [3 4 8];",
    "p = fill3(x, y, z, [0.25 0.5 1]); disp(mat2str(p.FaceColor))",
    "p = fill3(x, y, z, 4); disp(p.FaceColor)",
    "p = fill3(x, y, z, [0.25; 0.5; 1]); disp(p.FaceColor); disp(mat2str(get(gca, 'CLim')))",
    "p = fill3([x; x; x + 1], [y; y + 1; y], [z; z; z], [2 5 11]); disp(p(1).FaceColor); disp(mat2str(get(gca, 'CLim')))",
    "p = fill3(int8(x), single(y), uint16(z), int32([3 4 9])); disp(mat2str(p.CData'))",
  ]), ["[0.25 0.5 1]", "flat", "interp", "[0.25 1]", "flat", "[2 11]", "[3 4 9]"]);
});

test("fill3: several groups, properties, hold, an axes", () => {
  assert.deepEqual(run([
    "x = [0 5 2]; y = [1 1 6]; z = [3 4 8];",
    "p = fill3(x, y, z, 'r', [x; x + 1]', [y; y]', [z; z]', [1 2], FaceAlpha=0.5, LineStyle=':'); disp(numel(p))",
    "fprintf('%g ', [p.FaceAlpha]); fprintf('%s', p.LineStyle); fprintf('\\n')",
    "hold on; view(20, 40); fill3(x, y, z, 'b'); disp(numel(findobj(gca, 'Type', 'patch'))); disp(mat2str(get(gca, 'View')))",
    "hold off; fill3(x, y, z, 'b'); disp(numel(findobj(gca, 'Type', 'patch')))",
    "a = axes; b = axes; q = fill3(a, x, y, z, 'k'); disp(q.Parent == a); q = fill3(x, y, z, 'k', 'Parent', a); disp(q.Parent == a)",
  ]), ["3", "0.5 0.5 0.5 :::", "4", "[20 40]", "1", "1", "1"]);
});

test("fill3: a call that is wrong, or whose C has two meanings, is refused, and the axes keep what they had", () => {
  const bad: [string, RegExp][] = [
    ["", /needed/], ["x, y, z", /needs X, Y, Z and C/], ["x, y, z, 'nocolor'", /Invalid color name/], ["x, y, z, [1 2]", /C must be/],
    ["x, [1 2], z, 'r'", /same length/], ["ones(3, 2), ones(3, 4), z, 'r'", /same size/], ["ones(4, 2), y, z, 'r'", /one of the dimensions/],
    ["magic(3), y, z, [0 1 0.5]", /could be an RGB triplet or a value for each region/], ["[x 1], [y 1], [z 1], [2 0 0]", /from 0 to 1/],
    ["[], [], [], 'r'", /empty/], ["x*1i, y, z, 'r'", /real/], ["x > 0, y, z, 'r'", /numeric/], ["ones(2, 2, 2), y, z, 'r'", /vector or a matrix/],
    ["x, y, z, ones(1, 3, 3)", /vector or a matrix/], ["x, y, z, [1 Inf 2]", /infinite/], ["x, y, z, 'r', 'FaceAlpha'", /each with its value/],
    ["datetime(2020, 1, 1:3), y, z, 'r'", /numeric/],
  ];
  const got = run([
    "x = [0 5 2]; y = [1 1 6]; z = [3 4 8]; fill3(x, y, z, 'g');",
    ...bad.map(([a]) => `try, fill3(${a}); disp('drawn'), catch e, disp(e.message), end`),
    "disp(numel(findobj(gca, 'Type', 'patch')))",
  ]);
  assert.equal(got.length, bad.length + 1, got.join("\n"));
  bad.forEach(([a, re], i) => assert.match(got[i], re, a));
  assert.equal(got[bad.length], "1");
});

test("a patch in a 3-D picture is drawn with its FaceAlpha, LineWidth and LineStyle", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [", FaceAlpha=0.25, LineWidth=3, LineStyle='--')", ")", ", LineStyle='none')"];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: "fill3([0 5 2], [1 1 6], [3 4 8], 'r'" + cells[i], matlab: true });
  const shown = cells.map((_, i) => msgs.find((m) => m.id === i + 1 && m.display).display);
  const path = shown.map((d) => /<path [^>]*fill="#ff0000"[^>]*>/.exec(d["image/svg+xml"])![0]);
  assert.match(path[0], /fill-opacity="0.25"/);
  assert.match(path[0], /stroke-dasharray=/);
  const width = (p: string) => Number(/stroke-width="([^"]*)"/.exec(p)![1]);
  assert.ok(width(path[0]) > 2 * width(path[1]), path[0]);
  assert.doesNotMatch(path[1], /opacity|dasharray/);
  assert.doesNotMatch(path[2], /#000000/);
  // (the interactive view: not for dashed edges, which it can't draw; no edges for 'none')
  const kinds = shown.map((d) => { const t = d["application/vnd.sagebrush.scene3d+json"]; return t && JSON.parse(t).objects.map((o: any) => o.type).join(); });
  assert.deepEqual(kinds, [undefined, "mesh,lines", "mesh"]);
});
