import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// What MATLAB's graphics objects answer: isprop, get's defaults, reset, clf, shg, a stem chart's baseline, labels of numbers,
// contourslice on a surface, and a 3-D axes' z limits. The rules are those of MathWorks' pages of these functions and of the
// objects' properties; the numbers are worked out by hand from them.
const run = (code: string[]) => {
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab"], { input: code.join("\n"), encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter((l) => l !== "" && !/^(Saved |\(figures are removed )/.test(l));
};
const HIDE = "set(groot, 'defaultFigureVisible', 'off');";

test("isprop of graphics objects: the documented properties, for each element; only a name as text counts; a name in another case refused", () => {
  assert.deepEqual(run([HIDE,
    "p = plot([4 2 7]); hold on; q = scatter(1:2, 3:4);",
    "disp([isprop(p, 'LineWidth') isprop(p, \"SeriesIndex\") isprop(p, 'SizeData') isprop(gcf, 'PaperSize') isprop(gca, 'XAxis') isprop(groot, 'Color')])",
    "disp(isprop([p; q], 'SizeData')')",
    "disp([isprop(p, 7) isprop(p, [\"Color\" \"Tag\"])])",
    "p.Mine = 1; disp(isprop(p, 'Mine'))",
    "try, isprop(p, 'linewidth'), catch e, disp(contains(e.message, 'not supported')), end",
  ]), ["1 1 0 1 1 0", "0 1", "0 0", "0", "1"]);
});

test("get: the defaults set on an object, the default and the factory value of a property", () => {
  assert.deepEqual(run([
    "disp(numel(fieldnames(get(groot, 'default'))))",
    "set(groot, 'DefaultLinelinewidth', 4); set(groot, 'defaultAxesFontSize', 13); d = get(groot, \"default\");",
    "disp(strjoin(fieldnames(d)', ' ')); disp([d.defaultLineLineWidth d.defaultAxesFontSize])",
    "disp([get(groot, 'defaultLineLineWidth') get(groot, 'factoryLineLineWidth') get(groot, \"factoryLineMarkerSize\")])",
    "set(groot, 'defaultLineLineWidth', 'remove'); disp(numel(fieldnames(get(groot, 'default'))))",
    HIDE, "p = plot(1:3, 'Color', 'g'); disp(get(p, 'defaultLineColor')); disp(get(p, 'Color'))",
    "try, get(groot, 'factory'), catch e, disp(contains(e.message, 'not supported')), end",
  ]), ["0", "defaultLineLineWidth defaultAxesFontSize", "4 13", "4.0000 0.5000 6.0000", "1", "0.1294 0.1294 0.1294", "0 1 0", "1"]);
});

test("reset keeps what figures and axes hold, their places and the window's settings; clf takes an array; no children is a GraphicsPlaceholder", () => {
  assert.deepEqual(run([HIDE,
    "f = figure('Position', [30 40 500 300], 'Color', 'c', 'Name', 'n', 'MenuBar', 'none'); a = axes('Position', [.2 .3 .4 .5]);",
    "plot([2 6 4]); hold on; title('T'); a.YLim = [0 50]; grid on; reset(a)",
    "disp([numel(a.Children) a.YLim ishold(a) isempty(a.Title.String)]); disp(a.Position); disp(a.YGrid)",
    "reset(f); disp(f.Position); disp([isempty(f.Name) isequal(f.Color, [0 1 1]) numel(f.Children)]); disp(f.MenuBar)",
    "try, reset(a.Children), catch e, disp(contains(e.message, 'not supported') || contains(e.message, 'only figures and axes')), end",
    "g = figure; plot(1:2); r = clf([f g]); disp([size(r) numel(f.Children) numel(g.Children)])",
    "g.Children",
    "disp([size(g.Children) isempty(g.Children) isempty(get(groot, 'Parent'))])",
    "s.kids = g.Children",
  ]), ["1 2 6 0 1", "0.2000 0.3000 0.4000 0.5000", "off", "30 40 500 300", "1 0 1", "none", "1", "1 2 0 0",
    "ans =", "0×0 empty GraphicsPlaceholder array.", "0 0 1 1", "s =", "struct with fields:", "kids: [0×0 GraphicsPlaceholder]"]);
});

test("shg shows the figure once, when the program ends, with what was added after it", () => {
  const out = run(["f = figure('Visible', 'off'); plot([1 5 2]); shg", "disp(f.Visible)", "xlim([0 8])"]);
  assert.equal(out[0], "on");
  assert.equal(out.length, 2, out.join("\n"));
  assert.match(out[1], /^Plot: .*x from 0 to 8/);
});

test("stem: BaseLine shares its Visible and BaseValue with the chart, and is drawn, the stems from it, unless hidden", () => {
  assert.deepEqual(run([HIDE,
    "h = stem([3 6 4], 'BaseValue', 2); b = h.BaseLine; disp([b.BaseValue b.Parent == gca numel(get(gca, 'Children')) isequal(b, h.BaseLine)])",
    "b.Visible = 'off'; disp(h.ShowBaseLine); h.ShowBaseLine = 'on'; disp(b.Visible); b.BaseValue = -1; disp(h.BaseValue)",
    "try, h.BaseLine = 1; catch e, disp(contains(e.message, 'read-only')), end",
    "delete(h); disp(isvalid(b))",
  ]), ["2 1 1 1", "off", "on", "-1", "1", "0"]);
  assert.match(run(["stem([3 6 4], 'BaseValue', 4);"]).join("\n"), /horizontal line at y = 4/);
  assert.doesNotMatch(run(["h = stem([3 6 4], 'BaseValue', 4); h.BaseLine.Visible = 'off';"]).join("\n"), /horizontal line/);
});

test("labels: numbers among a label's lines, written as %g writes them", () => {
  // (the text as drawn: the figure's SVG)
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab"], { encoding: "utf8", timeout: 120000,
    input: "plot(1:3); ylabel({1987; 'rain'; 0.123456789}); xlabel(NaN); print('-dsvg', [tempdir 'mgq_label.svg']); disp(fileread([tempdir 'mgq_label.svg'])); delete([tempdir 'mgq_label.svg'])" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const t of ["1987", "rain", "0.123457", "NaN"]) assert.ok(r.stdout.includes(">" + t + "<"), t);
});

test("contourslice on a surface given by matrices: every corner on the surface at its level; other shapes refused", () => {
  // (V = x + 2y + 10z, linear, so interpolated exactly; the surface z = xy/8 is linear along each grid line, where the corners are)
  assert.deepEqual(run([HIDE,
    "[X, Y, Z] = meshgrid(-3:3, -2:2, -1:1); V = X + 2*Y + 10*Z; [a, b] = meshgrid(-2:0.5:2, -1.5:0.5:1.5); c = a.*b/8;",
    "h = contourslice(X, Y, Z, V, a, b, c, [-1 0.3 2]); lv = 0; off = 0; far = 0;",
    "for k = 1:numel(h), l = h(k); x = l.XData(1:end-1); y = l.YData(1:end-1); z = l.ZData(1:end-1);",
    "  lv = max(lv, max(abs(x + 2*y + 10*z - l.CData(1)))); off = max(off, max(abs(z - x.*y/8))); far = max(far, max(abs(x))); end",
    "disp([numel(h) >= 3 lv < 1e-12 off < 1e-12 far <= 2])",
    "disp(numel(contourslice(X, Y, Z, V, a + 40, b, c, 2)))",
    "try, contourslice(X, Y, Z, V, a, b, 0), catch e, disp(contains(e.message, 'three matrices')), end",
    "try, contourslice(X, Y, Z, V, a, b, c'), catch e, disp(contains(e.message, 'the same size')), end",
  ]), ["1 1 1 1", "0", "1", "1"]);
});

test("a surface within 0.43 of 0 has z limits of [-0.5 0.5], and daspect the ratio of the spans", () => {
  // (spans 6, 6 and 1)
  assert.deepEqual(run([HIDE, "[x, y] = meshgrid(-3:0.5:3); surf(x, y, 0.42*sin(x*pi/2)); disp(zlim); disp(daspect)"]), ["-0.5000 0.5000", "6 6 1"]);
});
