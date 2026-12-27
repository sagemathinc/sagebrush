import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/graphics_ticks.py: axis scales, tick angles and formats, secondary labels, datetick, tightPosition.
const CLI = __dirname + "/../src/cli.js";
const go = (code: string[], dir: string) => {
  const r = spawnSync(process.execPath, [CLI, "--figures", dir, "--matlab"], { input: code.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const withDir = <T>(f: (dir: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "sb-ticks-"));
  try { return f(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
// (what a program prints; its figure closed, so that nothing is said about it)
const run = (code: string[]) => withDir((dir) => go([...code, "close all"], dir));
const svg = (code: string[]) => withDir((dir) => { go(code, dir); return readFileSync(join(dir, "figure-1.svg"), "utf8"); });
const errors = (calls: string[]) => calls.map((c) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`);

test("xscale, yscale, zscale: set, asked, one axes; in 3-D only positive data counts for a log axis", () => {
  assert.equal(run([
    "plot([2 3 40], [0.05 0.02 7]); a = gca; disp(xscale)",
    "xscale log; disp(xlim); yscale(a, \"log\"); disp([xscale ' ' yscale(a) ' ' a.ZScale]); disp(log10(ylim))",
    "yscale(\"linear\"); disp(yscale); s = xscale",
    "surf([0 2; 5 500]); zscale log; disp(log10(zlim))",
  ]), "linear\n     1   100\nlog log linear\n    -2     1\nlinear\n\ns =\n\n    'log'\n\n     0     3\n");
  assert.equal(run(["plot(1:3)", ...errors(["xscale cubic", "xscale(3)", "xscale(gca, 'log', 1)", "xscale(gcf, 'log')", "q = yscale('log')"]), "disp(xscale)"]), [
    "xscale: the scale must be \"linear\" or \"log\".", "xscale: the scale must be \"linear\" or \"log\".", "xscale: too many input arguments.",
    "xscale: the target must be one axes object.", "yscale: too many output arguments.", "linear", ""].join("\n"));
});

test("zscale log is drawn by decades, and a surface's zeros are left out", () => {
  // (z = 1, 10, 100 seen from the side: equal steps on the screen; the face with a zero corner isn't drawn)
  const s = svg(["plot3([1 2 3], [1 1 1], [1 10 100]); view(0, 0); zlim([1 100]); zscale log"]);
  const line = [...s.matchAll(/(?:points|d)="([^"]*)"/g)].map((m) => (m[1].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)).filter((v) => v.length === 6).pop();
  assert.ok(line, s);
  assert.ok(Math.abs((line[1] - line[3]) - (line[3] - line[5])) < 0.5 && line[1] - line[3] > 10, String(line));
  assert.match(withDir((dir) => go(["surf([0 2 3; 4 5 6; 7 8 9]); zscale log"], dir)), /surface of 3 faces/);
});

test("xtickangle, ytickangle, ztickangle: the axes' TickLabelRotation, reset by a new plot, and drawn", () => {
  assert.equal(run([
    "plot(1:3); a = gca; disp(xtickangle); xtickangle(int8(25)); ytickangle(a, -10.5); a.ZTickLabelRotation = 7;",
    "disp([xtickangle(a) a.YTickLabelRotation ztickangle]); disp(class(xtickangle)); plot(1:3); disp(xtickangle)",
    ...errors(["xtickangle(NaN)", "xtickangle([1 2])", "xtickangle('up')", "xtickangle(2i)", "xtickangle([])"]),
  ]), "     0\n   25.0000  -10.5000    7.0000\ndouble\n     0\n" + "XTickLabelRotation must be a finite real number of degrees.\n".repeat(5));
  assert.match(svg(["plot(1:3); xtickangle(35)"]), /rotate\(-35 /);
  assert.match(svg(["surf(peaks(5)); ztickangle(35)"]), /rotate\(-35 /);
});

test("xtickformat and the others: the named formats, operators, and the answer", () => {
  const show = (f: string) => `xtickformat(${f}); c = xticklabels; fprintf('%s|%s|%s   %s\\n', c{:}, xtickformat)`;
  assert.equal(run([
    "plot([0 1], [0 1]); xticks([-2500 0.5 1234567]);",
    ...["'usd'", "\"eur\"", "'gbp'", "'jpy'", "'%.3g%%'", "'%+,.1f m'", "'%12.2f'", "'%-6.1fkm'", "'%.1e'"].map(show),
    "xticks([-2500 0 1234567]);", ...["'jpy'", "'%d'"].map(show),
    "xticks([1 2.5]); xtickformat('degrees'); disp(xticklabels'); xtickformat('percentage'); disp(xticklabels'); xtickformat('auto'); disp(xticklabels'); disp(xtickformat)",
    "a = gca; ytickformat(a, '%.1f s'); disp(ytickformat(a)); disp(ztickformat); plot(1:3); disp(ytickformat)",
  ]), [
    "$-2,500.00|$0.50|$1,234,567.00   $%,.2f",
    "€-2,500.00|€0.50|€1,234,567.00   \\x20AC%,.2f",
    "£-2,500.00|£0.50|£1,234,567.00   \\x00A3%,.2f",
    "¥-2,500|¥5.000000e-01|¥1,234,567   \\x00A5%,d",
    "-2.5e+03%|0.5%|1.23e+06%   %.3g%%",
    "-2,500.0 m|+0.5 m|+1,234,567.0 m   %+,.1f m",
    "    -2500.00|        0.50|  1234567.00   %12.2f",
    "-2500.0km|0.5   km|1234567.0km   %-6.1fkm",
    "-2.5e+03|5.0e-01|1.2e+06   %.1e",
    "¥-2,500|¥0|¥1,234,567   \\x00A5%,d",
    "-2500|0|1234567   %d",
    "    {'1°'}    {'2.5°'}", "    {'1%'}    {'2.5%'}", "    {'1'}    {'2.5'}", "%g", "%.1f s", "%g", "%g", ""].join("\n"));
  const out = run(["plot(1:3)", ...errors(["xtickformat('%d of %d')", "xtickformat('dd-MMM')", "xtickformat('%05d')", "xtickformat('%s')", "xtickformat('')", "xtickformat(2)",
    "xtickformat('%g\\x00B0C')", "xtickformat('%g \\Users')"]), "xscale log", ...errors(["xtickformat('usd')"]), "disp(xtickformat); xscale linear; xtickformat('usd')", ...errors(["xscale log"]), "disp(xscale)"]);
  assert.doesNotMatch(out, /no error/);
  assert.equal(out.match(/is not a numeric tick format/g)?.length, 5);
  assert.equal(out.match(/on a logarithmic axis/g)?.length, 2);
  assert.match(out, /%g\n[^\n]*\nlinear\n$/);
  // (drawn, also on an axis with y downward)
  assert.match(svg(["plot([0 1], [0 40]); ytickformat('%.1f kg'); axis ij"]), />40\.0 kg</);
});

test("xsecondarylabel and the others: drawn, replaced, hidden, automatic, several axes", () => {
  const has = (s: string) => [/\(first\)/.test(s), /\(second\)/.test(s)];
  assert.deepEqual(has(svg(["plot(1:3); xsecondarylabel('(first)'); ysecondarylabel(\"(second)\")"])), [true, true]);
  assert.deepEqual(has(svg(["plot(1:3); xsecondarylabel('(first)'); xsecondarylabel('(second)')"])), [false, true]);
  assert.deepEqual(has(svg(["a = subplot(1,2,1); plot(1:3); b = subplot(1,2,2); plot(1:3); ysecondarylabel([a b], '(first)'); xsecondarylabel(b, '(second)'); xsecondarylabel(b, 'auto'); ysecondarylabel(a, Visible=false)"])), [true, false]);
  assert.deepEqual(has(svg(["plot3(1:3, 1:3, 1:3); zsecondarylabel('(first)'); xsecondarylabel('(second)'); zsecondarylabel(Visible='off')"])), [false, true]);
  const out = run(["plot(1:3)", ...errors(["xsecondarylabel()", "xsecondarylabel(3)", "xsecondarylabel({1})", "xsecondarylabel(Visible='maybe')", "xsecondarylabel('\\nosuch')", "q = xsecondarylabel('a')", "xsecondarylabel(gcf, 'a')"])]);
  assert.doesNotMatch(out, /no error/);
});

test("datetick: dates at whole years, months, hours; keepticks, keeplimits, called again", () => {
  assert.equal(run([
    "s = @() disp(strjoin(xticklabels', ' '));",
    "d = datenum(2023, 12, 10); plot(d + [0 60], [1 2]); datetick('x', 'mmm-yy'); s(); disp(datestr(xlim, 29))",
    "datetick('x', 'mm/dd'); s()",
    "plot(d + [0 60], [1 2]); xticks(d + [0 22 53]); datetick(gca, 'x', 29, 'keepticks'); s(); disp(xticks - d)",
    "plot(d + [0.3 0.6], [1 2]); l = xlim; datetick('x', 'HH:MM', 'keeplimits'); disp(isequal(l, xlim))",
    "bar(datenum((1900:20:1960)', 1, 1), 1:4); datetick('x', 10); s()",
    "plot3([1 2], [1 2], datenum([1999 2001], 1, 1)); datetick('z', 'yyyy'); disp(strjoin(zticklabels', ' '))",
  ]), ["Dec-23 Jan-24 Feb-24 Mar-24", "2023-12-01", "2024-03-01", "12/08 12/22 01/05 01/19 02/02 02/16", "2023-12-10 2024-01-01 2024-02-01", "     0    22    53", "   1",
    "1880 1900 1920 1940 1960 1980", "1999 2000 2001", ""].join("\n"));
  const out = run(["plot(1:3)", ...errors(["datetick", "datetick('x')", "datetick('w', 1)", "datetick('x', 99)", "datetick('x', 'yyyy')", "xticks([1 2]); datetick('x', 'yyyy')", "datetick('x', '--')"])]);
  assert.doesNotMatch(out, /no error/);
  assert.match(out, /without a date format[^]*without a date format[^]*'x', 'y' or 'z'[^]*from -1 to 31[^]*1 to 9999[^]*'keepticks'[^]*no part of a date/);
});

test("tightPosition: Position, or the box a fixed shape leaves, in the axes' Units", () => {
  // (a 400 x 200 figure; the axes is 200 x 100 pixels at 100, 50)
  assert.equal(run([
    "f = figure('Position', [1 1 400 200]); a = axes('Position', [0.25 0.25 0.5 0.5]);",
    "disp(tightPosition(a)); axis square; disp(tightPosition(a)); pbaspect([4 1 1]); disp(tightPosition(a, IncludeLabels=false))",
    "cla reset; plot([0 1], [0 2]); axis equal tight; disp(tightPosition(a)); a.Units = 'pixels'; disp(tightPosition(a))",
    ...errors(["tightPosition()", "tightPosition(3)", "tightPosition(a, IncludeLabels=true)", "tightPosition(a, 'Labels', 1)", "view(3); tightPosition(a)"]),
  ]), ["    0.2500    0.2500    0.5000    0.5000", "    0.3750    0.2500    0.2500    0.5000", "    0.2500    0.3750    0.5000    0.2500",
    "    0.4375    0.2500    0.1250    0.5000", "   176    51    50   100", "Not enough input arguments.", "tightPosition: the first argument must be an axes object.",
    "tightPosition with IncludeLabels=true is not supported in Sagebrush: it needs the size of the drawn text.", "tightPosition takes an axes object and IncludeLabels with its value.",
    "tightPosition of an axes in a 3-D view is not supported in Sagebrush.", ""].join("\n"));
});

test("a LineSpec's triangle marker may be written V", () => {
  assert.equal(run(["h = plot(1:3, 1:3, '--V'); disp([h.LineStyle ' ' h.Marker])"]), "-- v\n");
});
