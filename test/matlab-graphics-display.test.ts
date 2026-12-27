import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The display of graphics objects (h = plot(...) without a semicolon, arrays of handles, get(h) without an output), and
// findobj's conditions and depth.

const run = (code: string[], env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-gdisp-"));
  try {
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code.join("\n")],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    // (the CLI's notes of the figures it draws are not MATLAB's output)
    return out.split("\n").filter((l) => !/^(Plot: |Saved |Figure with |\(figures are removed )/.test(l)).join("\n");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};

test("a graphics object's display: its class and label, its main properties, on/off values without quotes", () => {
  assert.equal(run(["h = plot([1 2 4], [3 5 4], 'Tag', 'one')"]), [
    "", "h = ", "", "  Line (one) with properties:", "",
    "              Color: [0 0.4470 0.7410]", "          LineStyle: '-'", "          LineWidth: 0.5000", "             Marker: 'none'",
    "         MarkerSize: 6", "    MarkerFaceColor: 'none'", "              XData: [1 2 4]", "              YData: [3 5 4]",
    "", "  Show all properties", "", "",
  ].join("\n"));
  assert.equal(run(["format compact", "e = errorbar([1 2], [3 4], [.5 .25])", "f = fplot(@(t) cos(2*t), [0 1])",
    "m = mesh(magic(3), 'FaceAlpha', '0.25')", "ax = gca; ax.XLim = [0 7]; ax", "p = plot3(1:2, 3:4, 5:6);", "p", "close; p"]), [
    "e = ", "  ErrorBar with properties:", "             Color: [0 0.4470 0.7410]", "         LineStyle: '-'", "         LineWidth: 0.5000",
    "            Marker: 'none'", "             XData: [1 2]", "             YData: [3 4]", "    XNegativeDelta: [1×0 double]",
    "    XPositiveDelta: [1×0 double]", "    YNegativeDelta: [0.5000 0.2500]", "    YPositiveDelta: [0.5000 0.2500]", "  Show all properties",
    "f = ", "  FunctionLine with properties:", "     Function: @(t)cos(2*t)", "        Color: [0 0.4470 0.7410]", "    LineStyle: '-'",
    "    LineWidth: 0.5000", "  Show all properties",
    "m = ", "  Surface with properties:", "       EdgeColor: 'flat'", "       LineStyle: '-'", "       FaceColor: [1 1 1]", "    FaceLighting: 'none'",
    "       FaceAlpha: 0.2500", "           XData: [1 2 3]", "           YData: [1 2 3]", "           ZData: [3×3 double]", "           CData: [3×3 double]",
    "  Show all properties",
    "ax = ", "  Axes with properties:", "        XLim: [0 7]", "        YLim: [1 3]", "      XScale: 'linear'", "      YScale: 'linear'",
    "    Position: [0.1300 0.1100 0.7750 0.8150]", "       Units: 'normalized'", "  Show all properties",
    "p = ", "  Line with properties:", "              Color: [0 0.4470 0.7410]", "          LineStyle: '-'", "          LineWidth: 0.5000",
    "             Marker: 'none'", "         MarkerSize: 6", "    MarkerFaceColor: 'none'", "              XData: [1 2]", "              YData: [3 4]",
    "              ZData: [5 6]", "  Show all properties",
    "p = ", "  handle to deleted Line", "",
  ].join("\n"));
});

test("an array of handles: size and class, and a line for each object with its label", () => {
  assert.equal(run(["h = plot(1:2, [1 2; 3 4]); h(1).DisplayName = 'up'; h(2).Tag = 'second';", "h", "a = [gcf gca h(1)]",
    "t = text([1 2], [1 2], {'ab', 'cd'})", "c = {h, a}"]), [
    "", "h = ", "", "  2×1 Line array:", "", "  Line    (up)", "  Line    (second)", "", "",
    "a = ", "", "  1×3 graphics array:", "", "    Figure    Axes      Line  ", "", "",
    "t = ", "", "  2×1 Text array:", "", "  Text    (ab)", "  Text    (cd)", "", "",
    "c =", "", "  1×2 cell array", "", "    {2×1 Line}    {1×3 Graphics}", "", "",
  ].join("\n"));
  // (the documentation's layout: the header on a line of its own)
  assert.equal(run(["h = plot(1:2, [1 2; 3 4])"], { SAGEBRUSH_MATLAB_DISPLAY: "doc" }), "h = \n  2×1 Line array:\n  Line\n  Line\n");
});

test("get without an output prints every property; with one it returns a structure", () => {
  const out = run(["h = plot(1:3, 'Tag', 'on');", "get(h)", "s = get(h); disp(class(s)); disp(exist('ans'))",
    "try, get([h gca]), catch e, disp('refused'), end"]).split("\n");
  for (const l of ["            Children: [0×0 GraphicsPlaceholder]", "    HandleVisibility: 'on'", "              Parent: [1×1 Axes]", "                 Tag: 'on'",
    "                Type: 'line'", "            UserData: []", "             Visible: on", "               XData: [1 2 3]"]) assert.ok(out.includes(l), l + "\n" + out.join("\n"));
  assert.deepEqual(out.slice(-4), ["struct", "     0", "refused", ""].slice(-4));
});

test("findobj: the root too, a level at a time, '-depth', 'flat', '-not', '-and', '-or', '-xor', '-regexp', '-property'", () => {
  const types = (args: string) => `o = findobj(${args}); fprintf('<%s>\\n', strjoin(arrayfun(@(k) [get(o(k),'Type') ':' get(o(k),'Tag')], 1:numel(o), 'UniformOutput', false), ' '))`;
  const out = run([
    "f = figure; a = subplot(2,1,1); plot(1:3, 'Tag', 'p1'); b = subplot(2,1,2); plot(1:3, 'Tag', 'p2'); hold on; bar(1:2, 'Tag', 'q1');",
    types(""), types("f, '-depth', 1"), types("[f b], 'flat'"), types("f, 'flat', 'Type', 'line'"),
    types("'-not', 'Type', 'line'"), types("f, 'Type', 'bar', '-or', 'Type', 'line', '-and', 'Tag', 'p1'"),
    types("{'Type', 'line'}, '-not', {'Tag', 'p1', '-or', 'Tag', 'zz'}"), types("'Type', 'line', '-xor', '-regexp', 'Tag', '1$'"),
    types("'-regexp', 'Tag', '^P'"), types("'-property', 'BaseValue'"),
    "for c = {{'-property', 'Zork'}, {'Tag'}, {'-xor', 'Tag'}, {'Tag', 'a', '-xor', 'Tag', 'b', '-or', 'Tag', 'c'}, {'-depth', -1}, {'-function', @(x) true}}",
    "try, findobj(c{1}{:}); disp('no error'), catch, disp('error'), end, end",
  ]).trimEnd().split("\n");
  assert.deepEqual(out, [
    "<root: figure: axes: axes: bar:q1 line:p2 line:p1>", "<figure: axes: axes:>", "<figure: axes:>", "<>",
    "<root: figure: axes: axes: bar:q1>", "<bar:q1 line:p1>", "<line:p2>", "<bar:q1 line:p2>", "<>", "<bar:q1>",
    "error", "error", "error", "error", "error", "error",
  ]);
});
