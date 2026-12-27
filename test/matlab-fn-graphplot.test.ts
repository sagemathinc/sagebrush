import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/graphs_plot.py: plot of a graph, layout, highlight, labelnode and labeledge.  The coordinates are
// Sagebrush's own, so the tests ask for what the documentation says of them (layers, the circle, lengths), and the other
// expected values follow by hand from the functions' documentation.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), "graphplot-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "--matlab", "--figures", dir], { input: code.join("\n") + "\n", encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = r.stdout.split("\n").filter((l) => !/^(Plot|Figure|Saved|\(figures)\b/.test(l) && !l.startsWith("Saved ")).join("\n");
    return { out, svg: () => readFileSync(join(dir, "figure-1.svg"), "utf8") };
  } finally {
    process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  }
};
const lines = (code: string[]) => run(code).out.trim().split("\n").map((l) => l.trim().replace(/\s+/g, " "));

test("graph plots: the defaults of the documentation, also for more than 100 nodes and for names", () => {
  assert.deepEqual(lines([
    "h = plot(graph([1 2 3], [2 3 1])); disp(class(h)); disp(h.Type)",
    "fprintf('%g ', h.MarkerSize, h.LineWidth, h.ArrowSize, h.ArrowPosition, h.EdgeAlpha); disp([h.Marker ' ' h.LineStyle ' ' h.ShowArrows])",
    "disp(strjoin(h.NodeLabel, ',')); disp(numel(h.EdgeLabel)); disp(isempty(xticks))",
    "h = plot(digraph({'up' 'mid'}, {'mid' 'low'})); disp(strjoin(h.NodeLabel, ',')); disp(h.ShowArrows)",
    "h = plot(digraph(1:100, 2:101)); fprintf('%g ', h.MarkerSize, h.ArrowSize, numel(h.NodeLabel)); disp(h.NodeLabelMode)",
    "h.NodeLabelMode = 'auto'; disp(numel(h.NodeLabel))",
    "h = plot(graph); disp(size(h.XData, 2))",
  ]), ["matlab.graphics.chart.primitive.GraphPlot", "graphplot", "4 0.5 7 0.5 0.5 o - off", "1,2,3", "0", "1", "up,mid,low", "on", "2 4 0 manual", "101", "0"]);
});

test("graph plots: the layouts keep what is documented of them", () => {
  assert.deepEqual(lines([
    "G = graph([1 1 1 1 2], [2 3 4 5 3]); h = plot(G, 'Layout', 'circle', 'Center', 1);",
    "disp([h.XData; h.YData])",
    "D = digraph([1 1 2 3 5], [2 3 4 4 4]);",
    "h = plot(D); disp(all(h.YData([1 1 2 3 5]) > h.YData([2 3 4 4 4])))",
    "layout(h, 'layered', 'Direction', 'right', 'AssignLayers', 'asap'); disp(h.XData)",
    "layout(h, 'layered', 'Direction', 'right', 'AssignLayers', 'alap'); disp(h.XData)",
    "layout(h, 'layered', 'Direction', 'left', 'AssignLayers', 'asap'); disp(h.XData)",
    // (a cycle: the sources first and the sinks last all the same, 3 above 2 and 4, those above 1)
    "h = plot(digraph([1 2 3 4], [2 3 4 1]), 'Layout', 'layered', 'Direction', 'up', 'Sources', 3, 'Sinks', 1); disp(h.YData)",
    // (weights 1 and 4 at two edges that nothing else holds: longer or shorter)
    "W = graph([1 3], [2 4], [1 4]); d = @(h) hypot(h.XData([1 3]) - h.XData([2 4]), h.YData([1 3]) - h.YData([2 4]));",
    "h = plot(W, 'Layout', 'force', 'WeightEffect', 'direct', 'Iterations', 300); r = d(h); disp(abs(r(2)/r(1) - 4) < 0.1)",
    "layout(h, 'force', 'WeightEffect', 'inverse', 'Iterations', 300); r = d(h); disp(abs(r(1)/r(2) - 4) < 0.1)",
    "layout(h, 'force3'); disp(numel(h.ZData)); layout(h, 'subspace'); disp(any(h.ZData))",
    "h = plot(G, 'Layout', 'force'); x = h.XData; layout(h, 'force'); disp(isequal(x, h.XData)); disp(all(isfinite([x h.YData])))",
  ]), [
    "0 1 0 -1 0", "0 0 1 0 -1", "1", "1 2 2 3 1", "1 2 2 3 2", "3 2 2 1 3", "3 2 1 2", "1", "1", "4", "0", "1", "1"]);
});

test("highlight: larger without options, the looks given with them; nodes, pairs, paths, graphs and 'Edges'", () => {
  assert.deepEqual(lines([
    // (the edges: 1-2 1-4 2-3 2-4 3-4)
    "G = graph([1 2 3 4 2], [2 3 4 1 4]); h = plot(G);",
    "highlight(h, [1 3]); disp(h.MarkerSize > 4); disp(isscalar(h.LineWidth))",
    "highlight(h, [1 2], [4 3]); disp(h.LineWidth > 0.5)",
    "h = plot(G); highlight(h, 'Edges', logical([0 0 0 1 1])); disp(h.LineWidth > 0.5)",
    "h = plot(G); highlight(h, graph(2, 3, [], 4)); disp(h.LineWidth > 0.5); disp(h.MarkerSize > 4)",
    "h = plot(G); highlight(h, [2 3 4], 'EdgeColor', 'r', 'NodeColor', [0 1 0]);",
    "disp(ismember(h.EdgeColor, [1 0 0], 'rows')'); disp(ismember(h.NodeColor, [0 1 0], 'rows')'); disp(h.MarkerSize)",
    "h = plot(G); highlight(h, 'Edges', 5, 'NodeColor', 'k', 'LineStyle', '--'); disp(strjoin(h.LineStyle)); disp(ismember(h.NodeColor, [0 0 0], 'rows')')",
    "h = plot(graph([1 1 1], [2 2 3])); highlight(h, 1, 2, 'LineWidth', 4); disp(h.LineWidth(1:2) == 4); disp(h.LineWidth(3))",
    "h = plot(digraph([1 2], [2 1])); highlight(h, [1 2], 'LineWidth', 4); disp(h.LineWidth == 4)",
    "h = plot(graph({'a' 'b'}, {'b' 'c'})); highlight(h, 'b', 'Marker', 's'); disp(strjoin(h.Marker))",
  ]), [
    "1 0 1 0", "1", "0 1 1 0 0", "0 0 0 1 1", "0 0 1 0 0", "0 1 1 0", "0 0 1 0 1", "0 1 1 1", "4",
    "- - - - --", "0 0 1 1", "1 1", "0.5000", "1 0", "o square o"]);
});

test("labelnode and labeledge", () => {
  assert.deepEqual(lines([
    "h = plot(graph([1 1 1 2], [2 2 3 3], [5 6 7 8]));",
    "labelnode(h, [1 3], {'p' 'q'}); disp(strjoin(h.NodeLabel, ',')); disp(h.NodeLabelMode)",
    "labelnode(h, logical([0 1 1]), \"z\"); disp(strjoin(h.NodeLabel, ','))",
    "labeledge(h, 2, [1 3], {'s' 't'}); disp(strjoin(h.EdgeLabel, ','))",
    "labeledge(h, 3:4, [1.5 20]); disp(strjoin(h.EdgeLabel, ','))",
    "h.EdgeLabelMode = 'auto'; disp(h.EdgeLabel)",
  ]), ["p,2,q", "manual", "p,z,z", "s,s,,t", "s,s,1.5,20", "5 6 7 8"]);
});

test("graph plots: the picture has every edge, arrow, node and label, in the colors given", () => {
  const { svg } = run([
    "plot(digraph([1 2 2 3], [2 3 2 1]), '--sr', 'NodeLabel', {'x_1' 'left' 'right'}, 'EdgeLabel', 11:14, 'XData', [0 1 2], 'YData', [0 2 1]);",
  ]);
  const s = svg();
  assert.equal(s.match(/<path [^>]*stroke="#ff0000"[^>]*stroke-dasharray/g)?.length, 4);
  assert.equal(s.match(/<path d="M[^"]*Z" fill="#ff0000"\/>/g)?.length, 4);
  assert.equal(s.match(/<rect [^>]*fill="#ff0000"/g)?.length, 3);
  for (const t of ["left", "right", "11", "12", "13", "14"]) assert.ok(s.includes(`>${t}</text>`), t);
});

test("graph plots: what is refused says why, and leaves the picture as it was", () => {
  const out = lines([
    "G = graph([1 1 2 3], [2 3 3 4]); h = plot(G); D = plot(digraph([1 2], [2 3])); h = plot(G);",
    "c = {@() highlight(D, 1), @() highlight(h, 1, 4), @() highlight(h, 7), @() highlight(h, [1 3 2 4], 'EdgeColor', 'r'), @() highlight(h, 1, 'NodeColor', 'flat'), ...",
    "  @() layout(h, 'force', 'Center', 1), @() layout(h, 'layered', 'Sources', 1, 'Sinks', 1), @() layout(h, 'subspace', 'Dimension', 4), @() layout(h, 'force', 'WeightEffect', 'direct'), ...",
    "  @() plot(G, 'XData', 1:4), @() plot(G, 'MarkrSize', 3), @() plot(G, 'EdgeLabel', 1:3), @() labelnode(h, [1 2 3], {'a' 'b'}), @() labeledge(h, 2, 4, 'x')};",
    "for k = 1:numel(c), try, c{k}(); disp('no error'); catch e, disp(e.message); end, end",
    "disp(isvalid(h) && isequal(h.MarkerSize, 4))",
  ]);
  const want = [/deleted/, /no edge between nodes 1 and 4/, /no node 7/, /not supported/, /flat/, /'Center' goes with/, /both/, /less than the number of nodes, 4/, /edge weights/,
    /together/, /MarkrSize/, /4 elements/, /one label/, /no edge between nodes 2 and 4/, /1/];
  assert.equal(out.length, want.length, out.join("\n"));
  want.forEach((w, i) => assert.match(out[i]!, w));
});
