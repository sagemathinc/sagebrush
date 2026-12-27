import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/graphics_geo.py: geographic axes. Expected values are the documentation's rules, or computed here from the Web
// Mercator formula y = asinh(tan(lat)).
const CLI = __dirname + "/../src/cli.js";
const run = (code: string[]) => {
  const d = mkdtempSync(join(tmpdir(), "sb-geo-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "--matlab", "-c", code.join("\n")], { cwd: d, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    let svg = "";
    try { svg = readFileSync(join(d, "m.svg"), "utf8"); } catch { /* (no picture printed) */ }
    const out = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l && !/^(Plot: |Figure with |Saved |\(figures )/.test(l));
    return { out, svg, err: r.stderr };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (each statement's error message, or "none")
const errors = (stmts: string[], before = "") => run([before, ...stmts.map((s) => `try, ${s}; disp('none'), catch e, disp(e.message), end`)]).out;
const texts = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'"));

test("geoplot: lines for vectors and matrices, LineSpec, properties, hold, and what takes the current axes' place", () => {
  assert.deepEqual(run([
    "h = geoplot([10 20 NaN 30], [1;2;3;4], 'r--s', 'LineWidth', 2);",
    "disp(class(h)); disp(h.LatitudeData); disp(h.LongitudeData); disp(h.Color); disp([h.LineStyle ' ' h.Marker]); disp(h.LineWidth)",
    "disp(class(gca)); disp(get(gca, 'Type'))",
    // (a vector goes with the dimension of its length, a square matrix by its columns)
    "h = geoplot([12 24 36], [5 15 25; 6 17 28]); disp(numel(h)); disp(h(2).LongitudeData)",
    "h = geoplot([1 2], [4 5; 7 8]); disp(h(1).LongitudeData)",
    "h = geoplot([4 5; 7 8], [1 2]); disp(h(2).LatitudeData); disp(h(2).LongitudeData)",
    "h = geoplot([4 5; 7 8], [1 2; 3 6]); disp(h(2).LongitudeData)",
    "h = geoplot(1:2, 1:2, 'o', 3:4, 3:4); disp(numel(h)); disp(h(1).LineStyle); disp(isequal(h(2).Color, [0.85 0.325 0.098]))",
    // (hold off replaces, hold on adds; the base map stays, cla reset takes it back)
    "geobasemap darkwater; geoplot(single(1), 2); disp(numel(get(gca, 'Children'))); disp(geobasemap)",
    "hold on; geoplot(3, 4); disp(numel(get(gca, 'Children'))); cla reset; disp(geobasemap)",
    // (empty Cartesian axes, and with hold off a Cartesian plot, give their place)
    "figure; ax = subplot(1, 2, 2); p = ax.Position; geoplot(1, 2); disp(isvalid(ax)); disp(isequal(get(gca, 'Position'), p)); disp(numel(get(gcf, 'Children')))",
    "figure; tiledlayout(1, 2); nexttile; geoplot(1, 2); a = gca; nexttile; plot(1:3); disp(isequal(nexttile(1), a))",
    "gx = geoaxes; figure; geoplot(gx, [1 2], [3 4]); disp(numel(gx.Children)); geoplot(1, 2, 'Parent', gx); disp(numel(gx.Children))",
  ]).out.map((l) => l.replace(/ +/g, " ")), [
    "matlab.graphics.chart.primitive.Line", "10 20 NaN 30", "1 2 3 4", "1 0 0", "-- s", "2",
    "matlab.graphics.axis.GeographicAxes", "geoaxes",
    "2", "6 17 28", "4 7", "5 8", "1 2", "2 6", "2", "none", "1",
    "1", "darkwater", "2", "streets-light", "0", "1", "1", "1", "1", "1",
  ]);
});

test("geoscatter: sizes, colors, markers, 'filled', and a set for each column", () => {
  assert.deepEqual(run([
    "s = geoscatter([1 2 3], [4 5 6]); disp(s.SizeData); disp(s.Marker); disp(s.MarkerFaceColor)",
    "s = geoscatter([1 2 3], [4 5 6], [], [7; 8; 9], 'filled', 'd'); disp(s.CData'); disp(s.SizeData); disp([s.Marker ' ' s.MarkerFaceColor ' ' s.MarkerEdgeColor])",
    "s = geoscatter([1 2 3], [4 5 6], [10 20 30], [0 0 1]); disp(s.SizeData); disp(s.CData); disp([s.MarkerFaceColor ' ' s.MarkerEdgeColor])",
    "s = geoscatter([1 2], [4 5], 'm', 'd'); disp(s.CData); disp(s.Marker)",
    "s = geoscatter([1 2], [4 5], 50, 'MarkerEdgeColor', 'k', 'Marker', '^'); disp(s.MarkerEdgeColor); disp(s.Marker)",
    "s = geoscatter([1 2 3; 4 5 6], [7 8], [1 2 3; 4 5 6], [1 0 0; 0 1 0; 0 0 1]); disp(numel(s)); disp(s(3).LatitudeData); disp(s(3).SizeData); disp(s(3).CData)",
  ]).out.map((l) => l.replace(/ +/g, " ")), [
    "36", "o", "none", "7 8 9", "36", "d flat none", "10 20 30", "0 0 1", "flat flat", "1 0 1", "d", "0 0 0", "^", "3", "3 6", "3 6", "0 0 1",
  ]);
});

test("a map is drawn in the Web Mercator projection, with its labels, grid, colors and the note on base maps", () => {
  // (lat = atan(sinh(1)) lies as far north of the equator as 1 radian of longitude lies east of Greenwich)
  const lat = Math.atan(Math.sinh(1)) * 180 / Math.PI, lon = 180 / Math.PI;
  const { svg, err } = run([
    `geoscatter([0 ${lat} 90], [0 ${lon} 10], 100, [1 0 0; 0 1 0; 0 0 1], 'filled'); hold on; geoplot([0 10], [0 0], '-o', 'MarkerFaceColor', [0 1 1])`,
    "text(5, 6, 'here'); title('Map'); print('m.svg')",
  ]);
  const at = [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="[\d.]+" fill="#(ff0000|00ff00|0000ff)"/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(at.length, 2);  // (the pole is infinitely far)
  assert.ok(Math.abs((at[1][0] - at[0][0]) - (at[0][1] - at[1][1])) < 0.05 && at[1][0] - at[0][0] > 100, JSON.stringify(at));
  assert.match(svg, /fill="#00ffff"/);
  for (const t of ["Map", "here", "Latitude", "Longitude", "0°"]) assert.ok(texts(svg).includes(t), t);
  assert.doesNotMatch(svg.match(/<title>.*<\/title>/)![0], / from /);
  assert.equal(err.match(/does not draw base maps/g)?.length, 1);
});

test("geotickformat: six formats, exact labels; geolimits puts its limits in the picture", () => {
  // (a tick at a whole number of thousandths, minutes or seconds, with the digits its step needs)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "from fractions import Fraction as F",
    "import _matlab, _matlab_fn.graphics_geo as g",
    "print([g._label(F(-95, 4), F(1, 100), f, True) for f in ('dd', '-dd')], [g._label(F(200), F(10), f, False) for f in ('dd', '-dms')])",
    "print([g._label(F(-1015, 60), F(5, 60), f, True) for f in ('dm', '-dm', 'dms', '-dms')])",
    "print([g._label(F(7 * 3600 + 4 * 60, 3600) + F(65, 36000), F(5, 36000), f, False) for f in ('dms', '-dms')], g._label(F(1, 1200), F(1, 1200), '-dm', False))",
    "print([g._label(F(v), F(30), 'dms', False) for v in (0, 30, -30, 180, -180, 210)], g._label(F(-12), F(1), 'dms', True))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout.replace(/\\'/g, "'").replace(/', '/g, " ").replace(/', "/g, " ").replace(/", '/g, " ").replace(/", "/g, " "), [
    "['23.75°S -23.75°'] ['160°W -160°']",
    "[\"16°55'S -16°55' 16°55'S -16°55'\"]",
    "['7°04'06.5\"E 7°04'06.5\"'] 0°00.05'",
    "['0° 30°E 30°W 180° 180° 150°W'] 12°S",
    "",
  ].join("\n"), r.stderr);
  const labels = (fmt: string, lims: string) => texts(run([`geolimits(${lims}); geotickformat ${fmt}`, "hold on; geoplot(0, 0); geobasemap none; print('m.svg')"]).svg);
  const has = (l: string[], ...want: string[]) => { for (const t of want) assert.ok(l.includes(t), `${t} in ${l}`); };
  has(labels("dms", "[10 10.01], [-20.01 -20]"), "10°00'30\"N", "20°00'30\"W");
  assert.deepEqual(run(["geotickformat('-dm'); disp(geotickformat); gx = gca; gx.TickLabelFormat = 'dd'; disp(geotickformat(gx))"]).out, ["-dm", "dd"]);
  // (a meridian past 180 has its label from the other side)
  has(labels("dd", "[-10 10], [150 210]"), "150°E", "150°W", "180°");
});

test("the axes' own functions: grid, labels, legend, colorbar, a maximized map, geolimits auto and manual", () => {
  const { out, svg } = run([
    "gx = geoaxes('Basemap', 'none', MapLayout=\"maximized\"); disp(gx.Position); hold on; geoscatter(1:2, 3:4, 'filled'); title('hidden'); print('m.svg')",
    "gx.MapLayout = 'normal'; grid off; disp(gx.Grid); grid on; disp(char(gx.Grid))",
    "disp(gx.LatitudeLabel.String); gx.LongitudeLabel.String = 'East'; disp(gx.LongitudeLabel.String)",
    "geolimits manual; geolimits auto; legend('a'); colorbar; geoaxes(gx); disp(isequal(gca, gx))",
  ]);
  assert.deepEqual(out.map((l) => l.replace(/ +/g, " ")), ["0 0 1 1", "off", "on", "Latitude", "East", "1"]);
  assert.deepEqual(texts(svg), []);
});

test("what is refused, in words, with the axes left as they were", () => {
  const e = errors([
    "geoplot(91, 0)", "geoplot(1:3, 1:2)", "geoplot(int8(1), 2)", "geoplot(1i, 2)", "geoplot([], [])", "geoplot(1, Inf)", "geoplot(1)", "geoplot",
    "geoplot(1:2, ones(3))", "geoplot(1, 2, 'LineWidth')", "geoplot(1, 2, 'Color', 'nocolor')",
    "geoscatter(1, 2, -1)", "geoscatter(1:3, 1:3, [1 2])", "geoscatter(1:3, 1:3, 5, [1 2])", "geoscatter(1:3, 1:3, 5, [2 0 0])",
    "geobasemap nowhere", "geotickformat xyz", "geolimits([2 1], [0 1])", "geolimits([0 91], [0 1])", "[a, b] = geolimits", "a = gx.ZoomLevel", "gx.LatitudeLimits = [0 1]",
    "plot(1:3)", "line(1:2, 1:2)", "xlim([0 1])", "xlabel('x')", "axis equal", "view(3)", "geoplot(axes, 1, 2)",
  ], "gx = geoaxes; hold on; geoplot(7, 8);");
  assert.equal(e.length, 29);
  assert.ok(!e.includes("none"), JSON.stringify(e));
  assert.match(e[0], /-90 to 90/);
  assert.match(e[1], /same length/);
  assert.match(e[19], /not supported in Sagebrush/);
  assert.match(e[22], /geographic/);
  assert.deepEqual(run(["gx = geoaxes; hold on; geoplot(7, 8);", "try, plot(1:3), catch, end", "try, geoplot(1, 2, 'Color', 'nocolor'), catch, end", "disp(numel(gx.Children))"]).out, ["1"]);
  // (a Cartesian plot is not taken away by a setting, nor one that hold keeps by a map)
  assert.deepEqual(errors(["geobasemap none", "hold on; geoplot(1, 2)"], "h = plot(1:3);").length, 2);
  assert.deepEqual(run(["h = plot(1:3); try, geobasemap none, catch, end", "hold on; try, geoplot(1, 2), catch, end", "disp(isvalid(h))"]).out, ["1"]);
});

test("command syntax: geotickformat takes a format that starts with a minus sign", () => {
  assert.deepEqual(run(["geotickformat -dms", "disp(geotickformat)"]).out, ["-dms"]);
});

test("longitudes a whole turn away are drawn where the limits show them", () => {
  // (the same places as 175 and 185, 170 to 190)
  const draw = (plot: string) => run([plot, "geolimits([-10 10], [150 210]); geobasemap none; saveas(gcf, 'm.svg')"]).svg;
  for (const [a, b] of [
    ["geoscatter([0 0], [175 -175], 100, [1 0 0; 0 1 0], 'filled')", "geoscatter([0 0], [175 185], 100, [1 0 0; 0 1 0], 'filled')"],
    ["geoscatter([0 0], [535 -545], 100, 'filled')", "geoscatter([0 0], [175 175], 100, 'filled')"],
    ["geoplot([0 5], [-175 -165], 'LineWidth', 2)", "geoplot([0 5], [185 195], 'LineWidth', 2)"],
    ["geoplot(0, 180); hold on; text(1, -170, 'here')", "geoplot(0, 180); hold on; text(1, 190, 'here')"],
  ]) {
    assert.ok(/<(path|circle|use|text)/.test(draw(b)));
    assert.equal(draw(a), draw(b), a);
  }
  // (what the limits leave out stays out, and a point in the picture stays where it is)
  assert.equal(run(["s = geoscatter(0, -175); geolimits([-10 10], [150 210]); disp(s.LongitudeData)"]).out[0], "-175");
});

// (each plot's picture, without the numbers of its clip paths)
const PICTURE = "function s = pic(varargin), clf; geoplot(varargin{:}); geolimits([-2 2], [190 200]); s = svg(); end\n"
  + "function s = svg(), geobasemap none; saveas(gcf, 'p.svg'); s = regexprep(fileread('p.svg'), 'sbclip\\d+', ''); end";

test("a line whose points are all outside the picture is drawn where it crosses it", () => {
  assert.deepEqual(run([
    "a = pic([0 0], [185 205], 'r'); n = pic([0 0], [100 150], 'r'); disp(strcmp(a, n))",
    "disp([strcmp(pic([0 0], [-175 -155], 'r'), a) strcmp(pic([0 0], [545 565], 'r'), a) strcmp(pic([0 0], [-155 -175], 'r'), pic([0 0], [205 185], 'r'))])",
    PICTURE]).out, ["0", "1   1   1"]);
  // (only where the line is: not between points that a NaN parts, nor for markers alone; a long one once)
  const r = spawnSync(process.execPath, [CLI, "-c", ["import _matlab_fn.graphics_geo as g", "n = float('nan')",
    "for x, line in (([-175.0, -155.0], True), ([-175.0, n, -155.0], True), ([-175.0, -155.0], False), ([-165.0, -155.0], False), ([-9000.0, 9000.0], True), ([170.0, 195.0, 220.0], True)):",
    "    print(g._turns(x, line, (190.0, 200.0)))"].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout, "[360.0]\n[0.0]\n[0.0]\n[360.0]\n[0.0]\n[0.0]\n", r.stderr);
});

test("geoscatter: the outlines have the alpha data's opacity, as the faces do", () => {
  assert.deepEqual(run([
    "disp(seen()), h = made(); alpha(h, [0 1]); a = svg(); disp(seen(a)), made('MarkerEdgeAlpha', 'flat', 'AlphaData', [0 1], 'AlphaDataMapping', 'none'); disp(strcmp(svg(), a))",
    "made('MarkerEdgeAlpha', 0.5); disp(seen(svg()))",
    "function h = made(varargin), clf; h = geoscatter([1 2], [1 2], 100, varargin{:}); end",
    "function s = seen(t), if ~nargin, made(); t = svg(); end; t = regexp(t, '<circle[^>]*>', 'match'); s = 'seen:'; for k = 1:numel(t), c = regexp(t{k}, 'stroke=\"([^\"]*)\"', 'tokens'); if isempty(c), c = {{'none'}}; end; s = [s ' ' c{1}{1}]; end, end",
    PICTURE]).out, ["seen: #0072bd #0072bd", "seen: none #0072bd", "1", "seen: rgba(0, 114, 189, 0.501961) rgba(0, 114, 189, 0.501961)"]);
});
