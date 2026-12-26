import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Polar axes and their functions (lib/_matlab_fn/graphics_polar.py), as MathWorks' documentation describes them. The
// expected values are worked out by hand from it.
function program(text: string, args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-polar-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout, svg: args.length ? readFileSync(join(dir, "figs", "figure-1.svg"), "utf8") : "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const lines = (s: string) => s.split("\n").filter((x) => x.trim() !== "");

// each case: statements, run in a new invisible figure, then a condition that must be true
function check(cases: string[]) {
  const { out } = program("near = @(a, b) isequal(size(a), size(b)) && all(abs(a(:) - b(:)) < 1e-9);\n" + cases.map((c, i) => {
    const [stmts, cond] = c.split(" :: ");
    return `close all force; fig = figure('Visible', 'off'); try, ${stmts}; ok = ${cond}; disp(['${i} ' char('0' + all(ok))]), catch e, disp(['${i} ' e.message]), end`;
  }).join("\n") + "\n");
  assert.deepEqual(lines(out).map((x, i) => `${cases[i]} => ${x}`), cases.map((c, i) => `${c} => ${i} 1`));
}
// each case: statements that are refused, and a part of the message
function refuse(cases: [string, string][]) {
  const { out } = program(cases.map(([c]) => `close all force; f = figure('Visible', 'off'); try, ${c}; drawnow; disp('accepted'), catch e, disp(e.message), end`).join("\n") + "\n");
  const got = lines(out);
  assert.equal(got.length, cases.length, out);
  cases.forEach(([c, m], i) => assert.ok(got[i].includes(m), `${c} => ${got[i]}, not ${m}`));
}

test("polarplot: angles and radii, radii alone, complex numbers, matrices, line specifications", () => {
  check([
    "p = polarplot([0 1 2], [5 6 9]) :: isequal(p.ThetaData, [0 1 2]) && isequal(p.RData, [5 6 9]) && strcmp(class(gca), 'matlab.graphics.axis.PolarAxes')",
    "p = polarplot([7 8 9 7 8]) :: near(p.ThetaData, [0 pi/2 pi 3*pi/2 2*pi])",
    "p = polarplot([5+12i; -2]) :: near(p.RData, [13 2]) && near(p.ThetaData, [atan2(12, 5) pi])",
    "p = polarplot([1 2 3], [1 2 3; 4 5 6]) :: numel(p) == 2 && isequal(p(2).RData, [4 5 6])",
    "p = polarplot([1 2; 3 4; 5 6]) :: numel(p) == 2 && isequal(p(2).RData, [2 4 6])",
    "p = polarplot([1 2], [3 4], 'g--', [1 2], [5 6], 'kx', 'LineWidth', 3) :: isequal(p(1).Color, [0 1 0]) && strcmp(p(1).LineStyle, '--') && strcmp(p(2).Marker, 'x') && p(2).LineWidth == 3",
    "p = polarplot(int8([1 2]), single([3 NaN])) :: isa(p.RData, 'double') && isnan(p.RData(2))",
    "polarplot([]) :: isequal(rlim, [0 1])",
    "p = polarplot([1 2]); hold on; q = polarplot([3 4]); a = gca :: numel(a.Children) == 2 && ~isequal(p.Color, q.Color)",
    "p = polarplot([1 2]); p.SeriesIndex = 2; a = gca :: isequal(p.Color, a.ColorOrder(2, :))",
  ]);
  refuse([
    ["polarplot([1 2 3], [1 2])", "same length"],
    ["polarplot([1i 2], [1 2])", "must be real"],
    ["polarplot({1})", "must be numeric"],
    ["polarplot", "Not enough input arguments."],
    ["polarplot([1 2], 'qq')", "Error in color/linetype argument."],
  ]);
});

test("polar axes and Cartesian ones: each replaced by the other with hold off, refused with hold on", () => {
  check([
    "plot(1:3); polarplot([1 2]) :: isa(gca, 'matlab.graphics.axis.PolarAxes') && numel(fig.Children) == 1",
    "polarplot([1 2]); bar(1:3) :: isa(gca, 'matlab.graphics.axis.Axes') && numel(fig.Children) == 1",
    "subplot(1, 2, 2); a = gca; w = a.Position; polarplot([1 2]); b = gca :: near(b.Position, w)",
    "a = polaraxes; b = axes; polarplot(a, [1 2]) :: isequal(gca, b) && numel(a.Children) == 1",
    "t = tiledlayout(1, 3); a = polaraxes(t); a.Layout.Tile = 3 :: a.Layout.Tile == 3",
    "polarplot([1 2]); grid off; axis off; a = gca :: strcmp(a.RGrid, 'off') && strcmp(a.ThetaGrid, 'off') && strcmp(a.Visible, 'off')",
  ]);
  refuse([
    ["plot(1:3); hold on; polarplot([1 2])", "the current axes are Cartesian"],
    ["polarplot([1 2]); hold on; plot(1:3)", "plot needs Cartesian axes"],
    ["polarplot([1 2]); xlabel('x')", "xlabel needs Cartesian axes"],
    ["a = axes; polarplot(a, [1 2])", "must be polar axes"],
    ["a = polaraxes; plot(a, 1:3)", "plot needs Cartesian axes"],
    ["plot(1:3); thetaregion(0, 1)", "the current axes are Cartesian"],
    ["plot(1:3); rlim([2 8])", "must be polar axes"],
  ]);
});

test("the r- and theta-axis: limits, ticks, labels, their modes and formats", () => {
  check([
    "polarplot([2 3]); rlim([-1 Inf]) :: isequal(rlim, [-1 3]) && strcmp(rlim('mode'), 'manual')",
    "polarplot([2 3]); d = rlim; rlim([1 9]); rlim auto :: isequal(rlim, d) && strcmp(rlim('mode'), 'auto')",
    "polaraxes; thetalim([-60 60]) :: isequal(thetalim, [-60 60])",
    "polaraxes :: isequal(thetaticks, 0:30:360) && strcmp(thetaticks('mode'), 'auto')",
    "polaraxes; thetaticks([10 70]); l = thetaticklabels :: isequal(l, {['10' char(176)]; ['70' char(176)]})",
    "a = polaraxes; a.ThetaLim = [0 90]; a.ThetaAxisUnits = 'radians'; l = thetaticklabels :: near(a.ThetaLim, [0 pi/2]) && strcmp(l{end}, '\\pi/2')",
    "polaraxes; rticks([0.2 0.4 0.6]); rticklabels({'p', 'q'}); l = rticklabels :: isequal(l, {'p'; 'q'; ''}) && strcmp(rticklabels('mode'), 'manual')",
    "polaraxes; thetaticklabels({}) :: isempty(thetaticklabels) && strcmp(thetaticks('mode'), 'manual')",
    "polaraxes; rtickangle(15); a = gca :: rtickangle == 15 && a.RTickLabelRotation == 15",
    "a = polaraxes; b = polaraxes; rlim([a b], [2 6]) :: isequal(a.RLim, [2 6]) && isequal(b.RLim, [2 6])",
    "a = polaraxes; a.RAxis.Color = 'r'; a.RAxis.Limits = [0 7] :: isequal(a.RColor, [1 0 0]) && isequal(rlim, [0 7])",
  ]);
  const formats: [string, string, string][] = [
    ["%.1f km", "[0.75 3]", "0.8 km|3.0 km"], ["%g", "[0.5 12]", "0.5|12"], ["%.2g", "[0.376 1.5]", "0.38|1.5"],
    ["%+d", "[-4 7]", "-4|+7"], ["%04d", "[-4 7]", "-004|0007"], ["%,.0f", "[1234567 9999999]", "1,234,567|9,999,999"],
    ["percentage", "[5 50]", "5%|50%"], ["usd", "[5 1500]", "$5.00|$1,500.00"], ["%.1e", "[2 3500]", "2.0\u00d710^{0}|3.5\u00d710^{3}"],
    ["%g''", "[5 6]", "5'|6'"],
  ];
  const { out } = program(formats.map(([f, t]) => `close all force; figure('Visible', 'off'); polaraxes; rticks(${t}); rtickformat("${f}"); disp(strjoin(rticklabels', '|'))`).join("\n") + "\n");
  assert.deepEqual(lines(out), formats.map((f) => f[2]));
  refuse([
    ["polaraxes; rlim([4 2])", "increasing"],
    ["polaraxes; thetalim([0 361])", "full circle"],
    ["polaraxes; rticks([3 1])", "increasing"],
    ["polaraxes; rtickformat('%s')", "Invalid tick label format"],
    ["polaraxes; rtickformat('%g %g')", "Invalid tick label format"],
    ["polaraxes; rticks(0.5); rtickformat('%d'); l = rticklabels", "not an integer"],
    ["polaraxes('ThetaDir', 'left')", "ThetaDir must be"],
  ]);
});

test("polarscatter, compassplot and fpolarplot", () => {
  check([
    "s = polarscatter([1 2 4], [3 4 5], [10 20 30], 'r', 's', 'filled') :: isequal(s.SizeData, [10 20 30]) && isequal(s.CData, [1 0 0]) && strcmp(s.Marker, 's') && strcmp(s.MarkerFaceColor, 'flat')",
    "s = polarscatter([1 2], [3 4], [], [5; 9]) :: s.SizeData == 36 && isequal(caxis, [5 9])",
    "s = polarscatter([1 2 3], [1 2 3; 4 5 6]) :: numel(s) == 2",
    "c = compassplot([8+6i 1i]) :: near(c.RData, [10 1]) && near(c.ThetaData, [atan2(6, 8) pi/2])",
    "c = compassplot([1 2; 3 4], [1 2; 3 5]) :: numel(c) == 2 && isequal(c(2).RData, [2 5])",
    "f = fpolarplot(@(t) t.^2, [1 3], 'r:') :: f.ThetaData(1) == 1 && f.ThetaData(end) == 3 && near(f.RData, f.ThetaData.^2) && strcmp(f.LineStyle, ':')",
    "f = fpolarplot(@(t) 4) :: all(f.RData == 4)",
  ]);
  refuse([
    ["polarscatter([1 2 4], [3 4 5], [10 20])", "marker sizes"],
    ["polarscatter([1 2 4], [3 4 5], 9, [7 8 9])", "as a column"],
    ["compassplot([1 2], [1 2], 'r')", "pairs"],
    ["fpolarplot('cos(t)')", "function handle"],
    ["fpolarplot(@cos, [2 1])", "increasing"],
  ]);
});

test("polarhistogram: bins around the circle, normalizations, what is refused", () => {
  check([
    "h = polarhistogram([0.5 2 2.5 4 NaN Inf], 4) :: isequal(h.Values, [1 2 1 0]) && near(h.BinEdges, (0:4)*pi/2)",
    "h = polarhistogram([-0.5 2 2.5], 2) :: isequal(h.Values, [1 2]) && near(h.BinEdges, [-pi 0 pi])",
    "h = polarhistogram([0.5 0.5+2*pi 0.5-4*pi 3], [0 1 2]) :: isequal(h.Values, [3 0])",
    "h = polarhistogram([0.5 1.5 1.7 1.8], [0 1 3], 'Normalization', 'pdf') :: near(h.Values, [0.25 0.375])",
    "h = polarhistogram([0.5 1.5 1.7 1.8], [0 1 3]); h.Normalization = 'cumcount' :: isequal(h.Values, [1 4])",
    "h = polarhistogram('BinEdges', [0 2 3], 'BinCounts', [6 2], 'Normalization', 'probability') :: near(h.Values, [0.75 0.25])",
    "h = polarhistogram([0.5 1.5], 'BinLimits', [0 2], 'BinWidth', 0.5) :: h.NumBins == 4 && isequal(h.Values, [0 1 0 1])",
  ]);
  refuse([
    ["polarhistogram([1 2 3])", "automatic bin"],
    ["polarhistogram([-3 6], 5)", "pass the bin edges"],
    ["polarhistogram([1 2], [0 7])", "more than 2*pi"],
    ["polarhistogram([1 2], [2 1 0])", "increasing"],
    ["polarhistogram([1 2], 2.5)", "positive integer"],
  ]);
});

test("polarregion, thetaregion and radiusregion", () => {
  check([
    "r = thetaregion([0 1], [0.5 1.5]) :: numel(r) == 2 && isequal(r(2).ThetaSpan, [1 1.5])",
    "r = radiusregion([1 4; 2 9]) :: numel(r) == 2 && isequal(r(2).RadiusSpan, [4 9])",
    "r = polarregion([0 1; 2 3; 4 5], [1 2; 3 4; 5 6]) :: numel(r) == 3 && isequal(r(3).ThetaSpan, [4 5]) && isequal(r(3).RadiusSpan, [5 6])",
    "polarplot([1 2]); radiusregion(1, 2, 'FaceAlpha', 0.8); a = gca :: numel(a.Children) == 2 && a.Children(1).FaceAlpha == 0.8",
    "r = polarregion([0 1], [1 2], 'SeriesIndex', 3); a = gca :: isequal(r.FaceColor, a.ColorOrder(3, :))",
  ]);
  refuse([
    ["thetaregion([0 1 2], [1 2])", "same length"],
    ["polarregion([0 1 2], [1 2 3])", "two-element vector"],
    ["polarregion([0 1])", "Not enough input arguments."],
  ]);
});

test("polar, compass and ezpolar draw in Cartesian axes", () => {
  check([
    "p = polar([0 pi/2 pi], [2 3 4], 'r:') :: near(p.XData, [2 0 -4]) && near(p.YData, [0 3 0]) && isequal(p.Color, [1 0 0]) && isa(gca, 'matlab.graphics.axis.Axes')",
    "polar([1 2], [3 4]); a = gca :: numel(a.Children) == 1",
    "c = compass([3 0; 1 2], [4 5; 1 0]) :: numel(c) == 4 && c(1).XData(2) == 3 && c(1).YData(2) == 4 && isequal(c(1).Color, c(4).Color)",
    "c = compass([2+5i 7]) :: c(1).YData(2) == 5 && c(2).YData(2) == 0",
    "p = ezpolar('3 - 2^2*x + x*x', [0 1]) :: near([p.XData(1) p.YData(1)], [3 0]) && near([p.XData(end) p.YData(end)], [0 0])",
    "p = ezpolar('-cos(q)^2') :: near(p.XData(1), -1)",
    "p = ezpolar(@(t) 5*sin(t), [pi/2 pi]) :: near(p.YData(1), 5)",
  ]);
  refuse([
    ["polar([1 2 3], [1 2])", "same size"],
    ["polar(polaraxes, 1, 2)", "must be Cartesian axes"],
    ["ezpolar('x + y')", "one variable"],
    ["ezpolar('x > 1')", "one variable"],
    ["compass([1 2], [1 2 3])", "same size"],
  ]);
});

test("the drawing: labels around the circle, the limits, objects cut at them, the display of the axes", () => {
  const draw = (s: string) => program(s + "\n", ["--figures", "figs"]);
  const full = draw("polarplot([0 1 2], [1 2 3]); title('one plot'); legend('a line');");
  for (const t of ["0\u00b0", "90\u00b0", "330\u00b0", "one plot", "a line"]) assert.ok(full.svg.includes(`>${t}<`), t);
  assert.ok(!full.svg.includes(">360\u00b0<"));
  const part = draw("polarplot([0 1 2], [1 2 3]); thetalim([0 90]); rticks([1 3]); rticklabels({'in', 'out'});");
  assert.ok(part.svg.includes(">90\u00b0<") && part.svg.includes(">in<") && !part.svg.includes(">180\u00b0<"));
  // (from radius 1 at 0 to radius 3 at pi, cut at the circle of radius 2: one piece, ending on it)
  const cut = draw("polarplot([0 pi], [1 3]); rlim([0 2]);");
  assert.match(cut.out, /line through 2 points/);
  const { out } = program("a = polaraxes('RLim', [0 4])\n");
  assert.match(out, /PolarAxes with properties:/);
  assert.match(out, /RLim: \[0 4\]/);
  assert.match(out, /ThetaLim: \[0 360\]/);
});
