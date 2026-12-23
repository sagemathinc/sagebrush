import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Figures, axes, legends, layouts and their properties as the MathWorks pages describe them: findings of issues #2949,
// #2893, #15822 and #15813.
function program(text: string, args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-graphics-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout, svg: args.length ? readFileSync(join(dir, "figs", "figure-1.svg"), "utf8") : "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// each case: statements, run with one new invisible figure open, then a condition that must be true
function check(cases: string[]) {
  // (count: a callback that adds its extra argument, or 1, to the global N)
  const count = "function count(s, e, k)\nglobal N\nif nargin < 3, k = 1; end\nN = N + k;\nend\n";
  const { out } = program(cases.map((c, i) => {
    const [stmts, cond] = c.split(" :: ");
    return `close all force; fig = figure('Visible', 'off'); try, ${stmts}; ok = ${cond}; disp(['${i} ' char('0' + all(ok))]), catch e, disp(['${i} ' e.message]), end`;
  }).join("\n") + "\n" + count);
  assert.deepEqual(out.split("\n").filter((x) => x.trim() !== "").map((x, i) => `${cases[i]} => ${x}`), cases.map((c, i) => `${c} => ${i} 1`));
}
// each case: statements that are refused with this message
function refuse(cases: [string, string][]) {
  const { out } = program(cases.map(([c]) => `close all force; f = figure('Visible', 'off'); try, ${c}; disp('accepted'), catch e, disp(e.message), end`).join("\n") + "\n");
  assert.deepEqual(out.split("\n").filter((x) => x.trim() !== "").map((x, i) => `${cases[i][0]} => ${x}`), cases.map(([c, m]) => `${c} => ${m}`));
}

test("the current figure and axes: after a deletion, set through their properties, plotting into other axes", () => {
  check([
    "a = axes; b = axes; delete(b) :: isequal(gca, a)",
    "f = figure('Visible', 'off'); g = figure('Visible', 'off'); delete(g) :: isequal(gcf, f)",
    "a = axes; b = axes; fig.CurrentAxes = a :: isequal(gca, a)",
    "g = figure('Visible', 'off'); set(groot, 'CurrentFigure', fig) :: isequal(gcf, fig)",
    "a = axes; g = figure('Visible', 'off'); a.Parent = g :: isequal(a.Parent, g) && isempty(fig.Children) && isequal(g.CurrentAxes, a)",
    "g = figure('Visible', 'off'); a = axes('Parent', fig) :: isequal(a.Parent, fig)",
    "a = axes; b = axes; plot(a, 1:2) :: isequal(gca, b) && numel(a.Children) == 1",
    "a = axes; b = axes; plot(1:2, 'Parent', a) :: isequal(gca, b) && numel(a.Children) == 1",
    "a = axes; b = axes; axes(a) :: isequal(fig.Children(1), a) && strcmp(fig.Visible, 'on')",
    "shg :: strcmp(fig.Visible, 'on')",
    "h = plot([1 2; 3 4]); a = gca; a.Children = [h(1); h(2)] :: isequal(a.Children, [h(1); h(2)])",
    "h = plot(1:2); a = gca; g = figure('Visible', 'off'); b = axes; h.Parent = b :: isempty(a.Children) && isequal(b.Children, h)",
    "a = axes; h = plot(1:2); close(fig) :: ~isgraphics(a) && ~isgraphics(h)",
    "a = axes; line(a, [1 2], [3 4], [5 6]); h = a.Children :: isequal(h.ZData, [5 6])",
  ]);
});

test("figures: numbers, close by name, CloseRequestFcn, clf reset, hidden handles", () => {
  check([
    "delete(fig); figure(2); f = figure :: f.Number == 1",
    "fig.IntegerHandle = 'off' :: isempty(fig.Number)",
    "fig.Name = 'probe'; ok = close('probe') :: ok && ~isgraphics(fig)",
    "f = figure(7); close 7 :: ~isgraphics(f)",
    "fig.CloseRequestFcn = @(src, event) 0; ok = close(fig) :: ~ok && isgraphics(fig)",
    "fig.CloseRequestFcn = @(src, event) delete(src); ok = close(fig) :: ok && ~isgraphics(fig)",
    "fig.CloseRequestFcn = @(src, event) 0; close all force :: ~isgraphics(fig)",
    "fig.Tag = 'old'; fig.Color = 'r'; clf(fig, 'reset') :: isempty(fig.Tag) && isequal(fig.Color, [1 1 1])",
    "fig.HandleVisibility = 'off'; close all; g = gcf :: isgraphics(fig) && ~isequal(g, fig)",
    "fig.HandleVisibility = 'off'; close all hidden :: ~isgraphics(fig)",
    "h = plot(1:2); a = gca; h.HandleVisibility = 'off'; cla :: isgraphics(h) && isempty(a.Children) && isempty(findobj(fig, 'Type', 'line'))",
    "h = plot(1:2); h.HandleVisibility = 'off'; cla reset :: ~isgraphics(h)",
    "g = figure('Visible', 'off'); r = groot; set(r, 'CurrentFigure', fig) :: isequal(r.Children, [fig; g])",
  ]);
  refuse([
    ["f.Number = 2", "Unable to set the 'Number' property of class 'Figure' because it is read-only."],
    ["figure(1.25)", "Figure number must be a positive integer."],
    ["close nothing", "The specified figure does not exist."],
    ["f.Visible = 'maybe'", "Visible must be 'on' or 'off'."],
    ["h = plot(1:2); delete(h); get(h, 'Type')", "Invalid or deleted object."],
    ["h = plot(1:2); delete(h); h.LineWidth = 2", "Invalid or deleted object."],
  ]);
});

test("hold, NextPlot and what a new plot resets", () => {
  check([
    "a = axes; g = figure('Visible', 'off'); b = axes; hold(a, 'on') :: isequal(gca, b) && ishold(a) && ~ishold(b)",
    "a = axes; b = axes; hold(b, 'on') :: isequal(ishold([a b]), [false true])",
    "a = axes; b = axes; hold([a b], 'on') :: all(ishold([a b]))",
    "xlabel('keep'); a = gca; a.TickDir = 'out'; a.NextPlot = 'replacechildren'; h = plot(1:2); plot(1:3) :: strcmp(a.XLabel.String, 'keep') && strcmp(a.TickDir, 'out') && ~isgraphics(h)",
    "a = axes('Position', [.2 .2 .3 .3], 'Tag', 't'); a.TickDir = 'out'; plot(1:2) :: strcmp(a.TickDir, 'in') && isempty(a.Tag) && isequal(a.Position, [.2 .2 .3 .3])",
    "h = plot(1:2); a = gca; a.ColorOrder = [1 0 0]; a.LineStyleOrder = '--' :: isequal(h.Color, [1 0 0]) && strcmp(h.LineStyle, '--')",
    "h = plot(1:2, 'b'); colororder(gca, [1 0 0]) :: isequal(h.Color, [0 0 1])",
    "h = plot([1 2; 3 4]); h(1).Color = 'k'; colororder([1 0 0; 0 1 0]) :: isequal([h.Color], [0 0 0 0 1 0])",
    "colororder([1 0 0; 0 1 0]); plot(1:2); h = plot(1:2) :: isequal(h.Color, [1 0 0])",
    "plot(1:2); l = legend('A'); plot(1:3); a = gca :: ~isgraphics(l) && isempty(a.Legend)",
  ]);
  refuse([["hold('maybe')", "hold: unknown option 'maybe'; use 'on' or 'off'."], ["hold(2)", "hold: the state must be 'on', 'off', true or false."]]);
});

test("subplot and tiled layouts: overlaps, options, positions, the next empty tile", () => {
  check([
    "a = subplot(1, 2, 1); subplot(1, 2, 1, 'replace') :: ~isgraphics(a)",
    "a = subplot(1, 2, 1, 'XGrid', 'on') :: strcmp(a.XGrid, 'on')",
    "a = subplot(1, 2, 1); subplot(1, 2, 2); subplot(a) :: isequal(gca, a)",
    "a = subplot(2, 2, 1); subplot(1, 2, 1) :: ~isgraphics(a)",
    "a = subplot(2, 2, 1); b = subplot(2, 2, 2); c = subplot(2, 1, 2) :: all(isgraphics([a b c]))",
    "a = subplot('Position', [.1 .1 .6 .6]); subplot('Position', [.2 .2 .3 .3]) :: ~isgraphics(a)",
    "a = axes('Position', [.7 .7 .1 .1]); b = subplot(1, 2, 1, a) :: isequal(a, b) && numel(fig.Children) == 1",
    "a = subplot(2, 1, 1); p = a.Position; b = subplot(1, 2, 2) :: norm(p - [.13 .5838 .775 .3412]) < 1e-3 && norm(b.Position - [.5703 .11 .3347 .815]) < 1e-3",
    "a = axes; a.InnerPosition = [.1 .1 .5 .5] :: isequal(a.Position, [.1 .1 .5 .5])",
    "a = axes; a.Units = 'pixels' :: norm(a.Position - [73.8 47.2 434 342.3]) < 1e-9",
    "a = axes('Units', 'pixels', 'Position', [57 43 280 210]); a.Units = 'normalized' :: norm(a.Position - [.1 .1 .5 .5]) < 1e-12",
    "tiledlayout(1, 2); a = nexttile(1); b = nexttile :: ~isequal(a, b) && isequal(nexttile(1), a)",
    "tiledlayout(2, 2); a = nexttile([1 2]); b = nexttile; c = nexttile(1) :: isequal(a, c) && norm(b.Position - [.13 .11 .3347 .3412]) < 1e-3",
    "tiledlayout('flow'); for k = 1:5, nexttile; end :: numel(findobj(fig, 'Type', 'axes')) == 5",
    "tiledlayout('vertical'); nexttile; a = nexttile :: abs(a.Position(3) - .775) < 1e-9 && a.Position(4) < .4",
    "t = tiledlayout(1, 2, TileSpacing='compact', Padding='tight'); title(t, 'Big') :: strcmp([t.TileSpacing t.Padding t.Title.String], 'compacttightBig')",
    "s = sgtitle('T') :: strcmp(s.String, 'T')",
  ]);
  refuse([
    ["subplot(1, 1, 0)", "subplot: the numbers of rows, columns and the position must be positive integers."],
    ["subplot(2, 2, 5)", "subplot: the position is not one of the 4 of the grid."],
    ["tiledlayout(1, 1); nexttile; nexttile", "nexttile: there is no empty tile left in the layout."],
  ]);
});

test("legends and colorbars: one object kept, commands, labels, what is added and removed", () => {
  check([
    "plot(1:2); l = legend('A'); legend('off'); a = gca :: ~isgraphics(l) && isempty(a.Legend)",
    "plot(1:2); l = legend('A'); delete(l); a = gca :: isempty(a.Legend)",
    "plot(1:2); l = legend('A'); l.Location = 'south'; k = legend('B') :: isequal(k, l) && strcmp(k.Location, 'south') && strcmp(k.String, 'B')",
    "plot(1:2); l = legend('A'); legend('hide'); v = l.Visible; legend('toggle') :: strcmp(v, 'off') && strcmp(l.Visible, 'on')",
    "plot(1:2); l = legend('A'); legend('boxoff') :: strcmp(l.Box, 'off')",
    "plot(1:2, 'DisplayName', 'A'); l = legend; hold on; plot(1:2, 'DisplayName', 'B'); plot(2:3) :: isequal(l.String, {'A', 'B', 'data3'})",
    "plot(1:2); l = legend('AutoUpdate', 'off'); hold on; plot(2:3) :: isequal(l.String, {'data1'})",
    "h = plot([1 2; 3 4]); l = legend('A', 'B', 'AutoUpdate', 'off'); delete(h(1)) :: isequal(l.String, {'B'})",
    "plot([1 2; 3 4]); l = legend({'', 'B'}) :: isequal(l.String, {'B'})",
    "plot([1 2; 3 4]); l = legend(['aa'; 'b ']) :: isequal(l.String, {'aa', 'b'})",
    "h = plot([1 2; 3 4]); l = legend(h(2), 'only') :: isequal(l.String, {'only'})",
    "plot(1:2); l = legend('Color', 'red'); title(l, 'Key') :: isequal(l.Color, [1 0 0]) && strcmp(l.Title.String, 'Key') && isgraphics(l.Title, 'text')",
    "h = plot([1 2; 3 4]); l = legend; l.String = {'p', 'q'} :: strcmp(h(2).DisplayName, 'q')",
    "surf([0 1; 2 3]); c = colorbar; colorbar('off') :: ~isgraphics(c)",
    "imagesc(magic(3)); c = colorbar('southoutside', Direction='reverse'); c.Label.String = 'u' :: strcmp([c.Location c.Direction c.Label.String], 'southoutsidereverseu') && isequal(c.Limits, [1 9])",
  ]);
});

test("get, set, defaults, limits, aspect modes, isgraphics, quiver, stairs", () => {
  check([
    "a = axes; b = axes('Visible', 'off'); a.Tag = 'one'; b.Tag = 'two' :: isequal(get([a b], {'Tag', 'Visible'}), {'one', 'on'; 'two', 'off'})",
    "h = plot([1 2; 3 4]); s = get(h) :: isequal(size(s), [2 1]) && isequal(s(2).YData, [2 4]) && all(isfield(s, {'Type', 'Parent', 'Children'}))",
    "set(groot, 'DefaultLineLineWidth', 3); h = plot(1:2); w = h.LineWidth; set(groot, 'DefaultLineLineWidth', 'remove'); h = plot(1:2) :: isequal([w h.LineWidth get(groot, 'DefaultLineLineWidth')], [3 .5 .5])",
    "set(fig, 'DefaultAxesFontSize', 14); a = axes; g = figure('Visible', 'off'); b = axes :: isequal([a.FontSize b.FontSize], [14 10])",
    "set(groot, 'defaultTextInterpreter', 'latex'); t = title('x'); v = get(groot, 'defaultTextInterpreter'); set(groot, 'defaultTextInterpreter', 'remove') :: strcmp(v, 'latex')",
    "fig.Color = 'r'; t = xlabel('x', 'Color', '#F80'); fig.Visible = 0 :: isequal(fig.Color, [1 0 0]) && isequal(t.Color, [1 136/255 0]) && strcmp(fig.Visible, 'off')",
    "t = xlabel(12345678) :: strcmp(t.String, '1.23457e+07')",
    "plot(1:2); a = gca; a.XLim = [-Inf 10] :: isequal(a.XLim, [1 10])",
    "plot(1:5); axis([0 6 2 Inf]) :: isequal(axis, [0 6 2 5])",
    "surf([0 1; 2 3]); axis tight :: isequal(axis, [1 2 1 2 0 3])",
    "plot(0:10); axis padded :: norm(axis - [.3 11.7 -.7 10.7]) < 1e-12",
    "plot(0:10); axis([0 5 0 5]); axis('auto x') :: isequal(axis, [0 12 0 5])",
    "imagesc(ones(3)); pbaspect([3 1 1]); axis image; a = gca :: strcmp(a.PlotBoxAspectRatioMode, 'auto')",
    "plot(1:3); axis equal; axis auto; a = gca :: strcmp(a.DataAspectRatioMode, 'manual') && strcmp(a.XLimMode, 'auto')",
    "imagesc([20 10], [8 5], rand(4, 11)); a = axis; imagesc(3, 7, rand(4, 11)) :: isequal([a axis], [9.5 20.5 4.5 8.5 2.5 13.5 6.5 10.5])",
    "imagesc(ones(3)); axis equal; a = gca; m = a.PlotBoxAspectRatioMode; axis normal :: strcmp(m, 'manual') && strcmp(a.PlotBoxAspectRatioMode, 'auto')",
    "a = axes :: isgraphics(fig, 'figure') && ~isgraphics(fig, 'axes') && isequal(isgraphics([a fig], 'axes'), [true false])",
    "f = figure(9) :: isequal(ishandle([9 999]), [true false])",
    "h = quiver([1 2], [0 0], [1 2], [2 1]) :: isequal([h.UData; h.VData], [1 2; 2 1])",
    "[x, y] = stairs([1 2 5], [3 4 6]) :: isequal([x(:) y(:)], [1 3; 2 3; 2 4; 5 4; 5 6])",
  ]);
  refuse([
    ["plot(1:3); axis bogus", "axis: unknown option 'bogus'."],
    ["plot(1:3); axis([1 2])", "axis: the limits are a vector of 4, 6 or 8 elements."],
    ["plot(1:2, 'Color', 'nosuch')", "Invalid color name 'nosuch'."],
  ]);
});

test("drawn: a legend without its box and with a title, a colorbar's label, an axes moved", () => {
  const code = "plot([1 2; 3 4]); l = legend('one', 'two'); l.Title.String = 'Key';";
  const boxed = program(code, ["--figures", "figs"]).svg;
  const plain = program(code + " legend('boxoff')", ["--figures", "figs"]).svg;
  assert.match(boxed, /class="sb-legend"><rect/);
  assert.match(boxed, />Key</);
  assert.match(plain, /class="sb-legend"><text/);
  assert.match(plain, />two</);
  assert.match(program("imagesc(magic(3)); c = colorbar; c.Label.String = 'units';", ["--figures", "figs"]).svg, />units</);
  const at = (s: string) => program(`plot(1:3); a = gca; ${s}`, ["--figures", "figs"]).svg;
  assert.notEqual(at(""), at("p = a.Position; p(3) = p(3)/2; a.Position = p;"));
});

test("labels, ticks, units, zoom and callbacks (#22257, #22259)", () => {
  check([
    "h = xline(1, '--', 'a'); g = yline(1, 'Label', 'b') :: strcmp([h.Label g.Label], 'ab')",
    "h = xline(4, 'r', 'end', 'LineWidth', 2) :: strcmp(h.Label, 'end') && isequal(h.Color, [1 0 0]) && h.LineWidth == 2",
    "h = xline([1 2], '-', {'a', 'b'}) :: strcmp([h.Label], 'ab')",
    "imagesc(magic(3)); c = colorbar; t = c.Ticks; c.Ticks = [2 5]; c.TickLabels = {'low', 'mid'} :: isequal(t, 2:2:8) && isequal(c.TickLabels(:)', {'low', 'mid'})",
    "bar([5 6 7]); xticklabels({'a', 'b', 'c'}); a = gca :: isequal(xticks, 1:3) && strcmp(a.XTickMode, 'manual')",
    "semilogy([1 1000]) :: isequal(yticks, [1 10 100 1000]) && isequal(yticklabels, {'10^{0}'; '10^{1}'; '10^{2}'; '10^{3}'})",
    "plot(1:3); xticks([1 3]); n = numel(xticks); xticks('auto') :: n == 2 && numel(xticks) > 2 && strcmp(xticks('mode'), 'auto')",
    "plot(0:8); xlim([0 8]); zoom(2); x = xlim; zoom out :: isequal([x xlim], [2 6 0 8])",
    "plot(0:8); xlim([0 8]); zoom reset; zoom(0.5); x = xlim; zoom out :: isequal([x xlim], [-4 12 0 8])",
    "f = figure('Visible', 'off', 'Units', 'normalized', 'Position', [0 0 .5 .5]); p = f.Position; f.Units = 'pixels' :: isequal([p f.Position], [0 0 .5 .5 1 1 960 540])",
    "global N; N = 0; h = plot(1:2, 'DeleteFcn', @count); cla :: N == 1 && ~isgraphics(h)",
    "global N; N = 0; fig.DeleteFcn = {@count, 5}; close(fig) :: N == 5",
    "global N; N = 0; f = figure('Visible', 'off', 'CreateFcn', @count) :: N == 1",
    "h = plot(1:2, 'DeleteFcn', @(s, e) delete(s)); delete(h) :: ~isgraphics(h)",
    "a = axes; b = axes; h = [a b] :: isequal([a == b, a == a, a ~= b, h == a], [false true true true false])",
    "C = contour(peaks(20), [1 1]); h = clabel(C) :: size(C, 1) == 2 && C(1) == 1 && isgraphics(h(1), 'line') && strcmp(h(2).String, '1')",
    "[C, h] = contour(peaks(20), [1 2 3]); clabel(C, h, [1 3]) :: isequal(h.TextList, [1 3]) && strcmp(h.ShowText, 'on')",
  ]);
  const drawn = (s: string) => program(s, ["--figures", "figs"]).svg;
  const lines = drawn("plot(1:3); xline(2, '--', 'limit'); yline(1.5, 'Label', 'low');");
  assert.match(lines, />limit</);
  assert.match(lines, />low</);
  // (over an image, whose y axis points down, a yline is on the axes at its value)
  assert.match(drawn("imagesc(magic(4)); yline(2, '-', 'here'); xline(3, 'r', 'end', 'LabelVerticalAlignment', 'bottom');"), />here<[^]*>end<|>end<[^]*>here</);
  const bars = drawn("bar([1 2], 'Labels', {'one', 'two'}); yticklabels({'p', 'q'});");
  for (const t of ["one", "two", "p", "q"]) assert.ok(bars.includes(`>${t}<`), t);
  const cb = drawn("imagesc(magic(3)); c = colorbar; c.Ticks = [2 5]; c.TickLabels = {'low', 'mid'};");
  assert.match(cb, />low</);
  assert.match(cb, />mid</);
});
