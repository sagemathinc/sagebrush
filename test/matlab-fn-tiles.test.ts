import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// tilenum and tilerowcol (lib/_matlab_fn/graphics_tiles.py), and flip, flipud and fliplr of arrays of graphics objects.
// The numbers are counted by hand in the grids: along the rows, or down the columns with TileIndexing 'columnmajor'.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
// each condition is true, after its setup (all in one process: a start takes longer than the checks)
const holds = (...parts: [string, string[]][]) => {
  const conditions = parts.flatMap(([, c]) => c);
  const out = run(parts.flatMap(([setup, c]) => [setup, ...c.map((x) => `disp(${x})`), "close all"]));
  assert.deepEqual(out.trim().split("\n").map((s) => s.trim()), conditions.map(() => "1"), conditions.join("\n") + "\n" + out);
};
// each statement stops with the message
const refuses = (...parts: [string, [string, string][]][]) => {
  const out = run(parts.flatMap(([setup, cases]) => [setup, ...cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`), "close all"]));
  assert.deepEqual(out.trim().split("\n"), parts.flatMap(([, cases]) => cases.map(([, m]) => m)));
};

test("tilenum and tilerowcol: tiles of a fixed layout, NaN outside it, sizes and classes", () => {
  holds(["t = tiledlayout(3, 5);", [
    "isequaln(tilenum(t, [1 3; 4 2], [4 2; 1 6]), [4 12; NaN NaN])",
    "isequal(tilenum(t, 2, 5), 10)",
    "isequal(tilenum(t, [1; 2], [1; 1]), [1; 6])",
    "isa(tilenum(t, int8(3), single(5)), 'double') && tilenum(t, int8(3), single(5)) == 15",
    "isequal(size(tilenum(t, [], [])), [0 0]) && isequal(size(tilenum(t, zeros(0, 3), zeros(0, 3))), [0 3])",
    "isequal(size(tilenum(t, ones(2, 3, 2), ones(2, 3, 2))), [2 3 2])",
  ]], ["t = tiledlayout(3, 5); [r, c] = tilerowcol(t, [7 15; 16 1]); [p, q] = tilerowcol(t, uint8([5; 6])); [e, f] = tilerowcol(t, zeros(1, 0));", [
    "isequaln(r, [2 3; NaN 1]) && isequaln(c, [2 5; NaN 1])",
    "isequal(p, [1; 2]) && isequal(q, [5; 1]) && isa(p, 'double')",
    "isequal(size(e), [1 0]) && isequal(size(f), [1 0])",
    "tilerowcol(t, 11) == 3",
  ]]);
});

test("tilenum and tilerowcol: TileIndexing 'columnmajor' counts down the columns", () => {
  holds(["t = tiledlayout(3, 5, 'TileIndexing', 'columnmajor'); a = nexttile(5, [2 3]); [r, c] = tilerowcol(t, [3 4 15 16]); [p, q] = tilerowcol(a);", [
    "isequal(tilenum(t, [2 1], [1 2]), [2 4])",
    "isequaln(r, [3 1 3 NaN]) && isequaln(c, [1 2 5 NaN])",
    "tilenum(a) == 5 && p == 2 && q == 2",
  ]]);
});

test("tilenum and tilerowcol: axes, spans, arrays of axes, and layouts that grow", () => {
  holds(["t = tiledlayout(3, 4); a = nexttile; b = nexttile([2 2]); c = nexttile(12); [r, k] = tilerowcol([a; b; c]);", [
    "isequal(tilenum([a b c]), [1 2 12]) && isequal(tilenum(b), 2)",
    "isequal(r, [1; 1; 3]) && isequal(k, [1; 2; 4])",
    "isequal(tilenum(t.Children), [12; 2; 1]) && isequal(tilenum(flipud(t.Children)), [1; 2; 12])",
    "isequal(size(tilenum([a b; c a])), [2 2])",
  ]], ["tiledlayout('flow'); a = nexttile; b = nexttile; c = nexttile;", ["isequal(tilenum([a b c]), 1:3)"]],
  ["tiledlayout('vertical'); a = nexttile; b = nexttile; [r, c] = tilerowcol([a b]);", ["isequal(r, [1 2]) && isequal(c, [1 1])"]],
  ["tiledlayout('horizontal'); a = nexttile; b = nexttile; [r, c] = tilerowcol([a b]);", ["isequal(r, [1 1]) && isequal(c, [1 2])"]]);
});

test("tilenum and tilerowcol: what they refuse", () => {
  const rows = "tilenum: the rows must be positive integers.", numbers = "tilerowcol: the tile numbers must be positive integers.";
  refuses(["t = tiledlayout(2, 3); a = nexttile; plot(1:3); L = legend('x'); d = nexttile; delete(d);", [
    ...["0", "-1", "1.5", "NaN", "Inf", "'a'", "\"a\"", "true", "2i", "{1}"].flatMap((v): [string, string][] => [[`tilenum(t, ${v}, 1)`, rows], [`tilerowcol(t, ${v})`, numbers]]),
    ["tilenum(t, [1 2], [1; 2])", "tilenum: the rows and the columns must have the same size."],
    ["tilenum(t, 1, [1 2])", "tilenum: the rows and the columns must have the same size."],
    ["tilenum(t, 1)", "Not enough input arguments."],
    ["tilerowcol(t, 1, 1)", "Too many input arguments."],
    ["[p, q] = tilenum(a)", "Too many output arguments."],
    ["tilenum(t)", "tilenum: each object must be an axes in a tiled layout."],
    ["tilenum(5)", "tilenum: the input must be axes in a tiled layout."],
    ["tilenum(L)", "tilenum: the tile of a legend is not supported in Sagebrush."],
    ["tilerowcol(a, 1)", "tilerowcol: the first of two or more inputs must be a tiled layout."],
    ["tilenum(d)", "Invalid or deleted object."],
  ]], ["t = tiledlayout('flow'); figure; a = axes;", [
    ["tilenum(t, 1, 1)", "tilenum: a layout made with \"flow\" has no fixed grid; give its axes instead."],
    ["tilerowcol(t, 1)", "tilerowcol: a layout made with \"flow\" has no fixed grid; give its axes instead."],
    ["tilerowcol(a)", "tilerowcol: each object must be an axes in a tiled layout."],
  ]]);
});

test("flip, flipud and fliplr: arrays of graphics objects", () => {
  holds(["tiledlayout(2, 2); a = nexttile; b = nexttile; c = nexttile;", [
    "isequal(flipud([a; b; c]), [c; b; a]) && isequal(flipud([a b c]), [a b c])",
    "isequal(fliplr([a b; c a]), [b a; a c]) && isequal(flip([a b c]), [c b a])",
    "isequal(flip([a b; c a], 1), [c a; a b]) && isequal(flip([a b], 3), [a b])",
    "isequal(flipud(a), a)",
  ]]);
});
