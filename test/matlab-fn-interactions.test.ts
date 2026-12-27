import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/graphics_interactions.py: interaction objects, axes toolbars, data tips, the brush and data cursor modes.
// The expected values are the rules of the functions' documentation pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const matlab = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // (without the lines about the figures drawn)
  return r.stdout.split("\n").filter((l) => l !== "" && !/^(Plot|Saved|Figure|\(figures)/.test(l)).map((l) => l.trim());
};
/** the message of the error that each piece of code stops with, or "none" */
const errors = (setup: string, codes: string[]) =>
  matlab([setup, ...codes.map((c) => `try, ${c}; disp('none'), catch e, disp(e.message), end`)]);
const allMatch = (got: string[], want: RegExp[]) => {
  assert.equal(got.length, want.length, got.join("\n"));
  want.forEach((w, i) => assert.match(got[i], w));
};

test("interaction objects: properties, arrays in Interactions, and what is refused", () => {
  assert.deepEqual(matlab([
    "p = panInteraction; disp(p.Dimensions)",
    "z = zoomInteraction(Dimensions='YZ'); disp(z.Dimensions)",
    "r = rulerPanInteraction('Dimensions', \"z\"); disp(class(r.Dimensions)), disp(r.Dimensions)",
    "d = dataTipInteraction; disp(d.SnapToDataVertex)",
    "plot([4 2 6]); ax = gca; ax.Interactions = [p z rotateInteraction];",
    "disp(size(ax.Interactions)); p.Dimensions = 'x'; disp(ax.Interactions(1).Dimensions)",
    "disableDefaultInteractivity(ax); enableDefaultInteractivity(ax); disp(numel(ax.Interactions))",
    "ax.Interactions = []; disp(isempty(ax.Interactions))",
    "h = title('a'); h.Interactions = editInteraction; disp(isvalid(h.Interactions))",
  ]), ["xyz", "yz", "char", "z", "on", "1     3", "x", "3", "1", "1"]);
  allMatch(errors("plot([4 2 6]); ax = gca;", [
    "panInteraction('Dimensions', 'zx')", "panInteraction('Dimensions')", "zoomInteraction('Speed', 2)", "rotateInteraction(1)",
    "dataTipInteraction('SnapToDataVertex', NaN)", "ax.Interactions = 3", "ax.Interactions = ax", "ax.Interactions",
    "disableDefaultInteractivity(gcf)", "enableDefaultInteractivity()", "addToolbarExplorationButtons(ax)",
    "removeToolbarExplorationButtons([])", "addToolbarExplorationButtons([gcf gcf])",
  ]), [/must be one of/, /followed by its value/, /Unrecognized property/, /at most 0/, /must be one of/, /array of interaction/, /array of interaction/,
    /default set can't be read/, /must be an axes/, /Not enough input/, /must be a figure/, /must be a figure/, /^none$/]);
});

test("axtoolbar: the target's Toolbar, the buttons, moving and removing it", () => {
  assert.deepEqual(matlab([
    "plot([4 2 6]); ax = gca; disp(ax.Toolbar.Visible); ax.Toolbar.Visible = 'off'; disp(ax.Toolbar.Visible); disp(numel(ax.Toolbar.Children))",
    "[tb, b] = axtoolbar({'restoreview', 'export', 'restoreview'}, 'Expanded', true);",
    "disp(tb == ax.Toolbar); disp(tb.Expanded); disp(numel(b)); disp(b(1).Type); disp(b(2).Type); disp(tb.Type); disp(tb.Parent == gcf)",
    "tb = axtoolbar; disp(numel(tb.Children))",
    "[tb, b] = axtoolbar('default'); n = numel(b); view(3); [tb, b] = axtoolbar(ax, 'default'); disp([n numel(b)])",
    "t = tiledlayout(1, 2); a = nexttile; tb = axtoolbar(t, [\"pan\" \"zoom\"], Visible=\"off\"); disp(tb == t.Toolbar)",
    "a.Toolbar = tb; disp([isempty(t.Toolbar) a.Toolbar == tb]); a.Toolbar = []; disp(isempty(a.Toolbar))",
    "tb = axtoolbar(a); delete(tb); disp([isvalid(tb) isempty(a.Toolbar)]); tb = axtoolbar(a); close; disp(isvalid(tb))",
  ]), ["on", "off", "0", "1", "on", "2", "toolbardropdown", "toolbarpushbutton", "axestoolbar", "1", "0", "6     7", "1", "1   1", "1", "0   1", "0"]);
  allMatch(errors("t = tiledlayout(1, 1); a = nexttile; [tb, b] = axtoolbar('pan');", [
    "axtoolbar('pn')", "axtoolbar([\"pan\" \"pn\"])", "axtoolbar(7)", "axtoolbar(gcf, 'pan')", "axtoolbar(t, 'default')", "axtoolbar('pan', 'Visible', 2)",
    "a.Toolbar = 4", "tb.Parent = gcf", "b.Tooltip", "b.Tooltip = 'move'",
  ]), [/no button 'pn'/, /no button 'pn'/, /string array or a cell/, /target must be/, /'default' is for an axes/, /./, /made by axtoolbar/, /read-only/, /not available/, /^none$/]);
});

test("brush and datacursormode: one object for each figure, sharing the command's state", () => {
  assert.deepEqual(matlab([
    "plot([4 2 6]); b = brush; disp(b.Enable); disp(b.Color); brush on; disp(b.Enable); disp(b.UseLegacyExplorationModes)",
    "brush; disp(b.Enable); brush([0 0.25 1]); disp(b.Color); brush m; disp(b.Color); disp(b.Enable)",
    "b.Enable = true; disp(b.Enable); disp(b.UseLegacyExplorationModes)",
    "brush(gca, 'on'); f = figure(4); c = brush(f); disp(c.FigureHandle.Number); disp(c.Enable); disp(c == brush)",
    "d = datacursormode; disp(d.Enable); disp(d.SnapToDataVertex); disp(d.DisplayStyle); disp(d.Interpreter); disp(d.Figure == f)",
    "datacursormode; disp(d.Enable); datacursormode toggle; disp(d.Enable); datacursormode(f, 'on'); disp(d.Enable)",
    "d.UpdateFcn = @(~, i) 'x'; disp(c.UseLegacyExplorationModes); d.DisplayStyle = 'window'; disp(c.UseLegacyExplorationModes)",
    "close(f); disp([isvalid(c) isvalid(d) isvalid(b)])",
  ]), ["off", "1     0     0", "on", "off", "off", "0    0.2500    1.0000", "1     0     1", "off", "on", "on", "4", "off", "1",
    "off", "on", "datatip", "tex", "1", "on", "off", "on", "off", "on", "0   0   1"]);
  allMatch(errors("b = brush; d = datacursormode;", [
    "brush([0 0 2])", "brush([0; 0; 1])", "brush([1 2])", "brush('none')", "brush(NaN(1, 3))", "x = brush('on')", "x = brush(gca)", "b.FigureHandle = gcf",
    "b.UseLegacyExplorationModes = 'on'; b.UseLegacyExplorationModes = 'off'", "b.ActionPreCallback = 3", "datacursormode maybe",
    "d.Interpreter = 'html'", "d.UpdateFcn = 'f'", "d.UpdateFcn = []",
  ]), [/0 to 1/, /RGB triplet/, /RGB triplet/, /must be a color/, /0 to 1/, /only without arguments/, /only without arguments/, /read-only/, /can't be set back/,
    /function handle/, /must be one of/, /must be one of/, /function handle/, /^none$/]);
});

test("datatip: the data point it goes on", () => {
  assert.deepEqual(matlab([
    "p = plot([NaN 20 30 40], [1 9 27 81]); d = datatip(p); disp([d.DataIndex d.X d.Y])",
    "d = datatip(p, single(39), int8(80)); disp([d.DataIndex d.X d.Y])",
    "d = datatip(p, DataIndex=3); disp(d.Y); p.YData = [1 2 3 4]; disp(d.Y); d.DataIndex = 4; disp(d.Y)",
    "d = datatip(p, 32.5, 3.25, SnapToDataVertex='off'); disp([d.DataIndex d.InterpolationFactor d.X])",
    "d.InterpolationFactor = 0.5; disp([d.X d.Y])",
    "disp(numel(p.Children)); disp(numel(findobj(gcf, 'Type', 'datatip'))); disp(d.Parent == p)",
    "d.Location = 'southwest'; disp(d.Location); disp(d.LocationMode)",
    "p.DataTipTemplate.FontSize = 13; disp(d.FontSize); d.FontSize = 7; disp(d.FontSize); disp(d.FontSizeMode); disp(p.DataTipTemplate.FontSize)",
    "delete(p); disp(isvalid(d))",
    "s = scatter3([1 2 3], [5 5 5], [9 7 8]); d = datatip(s, 2.1, 5, 7); disp([d.DataIndex d.Z])",
    "b = bar([3 6 5]); d = datatip(b, 2, 6); disp(d.DataIndex)",
    "p = loglog([1 10 100], [1 10 100]); d = datatip(p, 12, 9); disp(d.X)",
  ]), ["2    20     9", "4    40    81", "27", "3", "4", "3.0000    0.2500   32.5000", "35.0000    3.5000", "4", "4", "1", "southwest", "manual", "13", "7", "manual", "13",
    "0", "2     7", "2", "10"]);
  allMatch(errors("p = plot(1:4, 1e6*(1:4)); s = surf(peaks(5)); f = fplot(@sin); p = plot(1:4, 1e6*(1:4)); hold on; b = bar(5:7);", [
    "datatip(3)", "datatip(p, 2)", "datatip(p, 2, 2, 2)", "datatip(p, Inf, 2)", "datatip(p, 2i, 2)", "datatip(p, DataIndex=5)", "datatip(p, DataIndex=1.5)",
    // (nearest in the coordinates' units, but not on the picture; and half way)
    "datatip(p, 1.1, 2.6e6)", "datatip(p, 1.5, 1.5e6)", "datatip(b, 2.1, 6)",
    "datatip(p, 2, 3e6, SnapToDataVertex='off')", "datatip(p, DataIndex=4, SnapToDataVertex='off', InterpolationFactor=0.5)",
    "datatip(p, DataIndex=1, InterpolationFactor=0.5)", "datatip(p, Location='up')", "numel(p.Children) == 0 || error('left')",
    "d = datatip(p); d.Content", "d.Location", "d.X = 3",
  ]), [/one chart/, /2 coordinates/, /2 coordinates/, /finite/, /real scalar/, /number of data points, 4/, /whole number/, /not clear which/, /not clear which/, /this kind of chart/,
    /not on the line/, /no data point after/, /needs SnapToDataVertex/, /must be one of/, /^none$/, /not available/, /not available/, /can't be set/]);
  allMatch(errors("", ["datatip(surf(peaks(5)))", "datatip(fplot(@sin), 0, 0)", "datatip(barh([1 2]))", "datatip(plot(NaN))"]),
    [/not supported/, /not supported/, /not supported/, /no data points/]);
});

test("dataTipTextRow and a chart's DataTipRows", () => {
  assert.deepEqual(matlab([
    "p = plot3([1 2], [3 4], [5 6]); r = p.DataTipTemplate.DataTipRows; disp(numel(r)); disp(r(3).Label); disp(r(3).Value); disp(r(3).Format)",
    "p = plot([4 2 6]); p.DataTipTemplate.DataTipRows(end+1) = dataTipTextRow('W', [7 8 9], '%d');",
    "p.DataTipTemplate.DataTipRows(end+1:end+2) = [dataTipTextRow(\"n\", {'a', 'b', 'c'}) dataTipTextRow('f', @(x) x + 1)];",
    "p.DataTipTemplate.DataTipRows(1).Label = 'Time'; r = p.DataTipTemplate.DataTipRows; disp(numel(r)); disp(r(1).Label); disp(r(3).Value); disp(r(5).Value(2))",
    "p.DataTipTemplate.DataTipRows(2) = []; disp(numel(p.DataTipTemplate.DataTipRows))",
  ]), ["3", "Z", "ZData", "auto", "5", "Time", "7     8     9", "3", "4"]);
  allMatch(errors("p = plot([4 2 6]);", [
    "dataTipTextRow('a')", "dataTipTextRow(4, 1:3)", "dataTipTextRow('a', eye(2))", "dataTipTextRow('a', [])", "dataTipTextRow('a', 1:3, 5)",
    "p.DataTipTemplate.DataTipRows = 4", "p.DataTipTemplate = 4", "q = bar([1 2]); q.DataTipTemplate.DataTipRows", "q = scatter(1:3, 1:3, [9 25 49]); q.DataTipTemplate.DataTipRows",
  ]), [/Not enough input/, /Label must be/, /a vector/, /a vector/, /Format must be/, /array of rows/, /can't be replaced/, /not available/, /not available/]);
});

test("arrays of graphics objects grow; an element that isn't assigned is a placeholder, which is no row of a data tip", () => {
  assert.deepEqual(matlab([
    "h = plot(magic(3)); g = plot([1 2]); k = g; k(end+1) = g; disp(size(k)); k(3:4) = [g g]; disp(size(k)); h(end+1) = g; disp(size(h)); disp(h(4) == g)",
    "k(7) = g; disp(size(k)); disp(isgraphics(k))",
    "try, g.DataTipTemplate.DataTipRows(5) = dataTipTextRow('a', [1 2]); disp('set'), catch e, disp(e.message), end",
  ]), ["1     2", "1     4", "4     1", "1", "1     7", "1   1   1   1   0   0   1", "DataTipRows must be an array of rows made by dataTipTextRow."]);
});

test("datatip: no Z once the line has no heights, and again when it has", () => {
  assert.deepEqual(matlab([
    "p = plot3(1:3,1:3,4:6); d = datatip(p); disp(d.Z); p.ZData = []; d.DataIndex = 2; try, d.Z, catch e, disp(e.message), end",
    "disp([d.X d.Y]); disp(any(strcmp(fieldnames(get(d)),'Z'))); p.ZData = 7:9; disp(d.Z)",
    "t = p.DataTipTemplate; delete(p); disp(isvalid(t))",
  ]), ["4", "Z: the data tip's chart has no such coordinate.", "2     2", "0", "8", "0"]);
});
