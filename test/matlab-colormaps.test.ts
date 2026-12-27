import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_colormaps.py: hot, hsv and turbo have tests of their own; the other values were worked out by hand from matplotlib's segment data (its licence), and
// viridis's are rows 1, 129 and 256 of its published table (CC0).
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "" && !/^(Plot: |Figure |Saved |\(figures are )/.test(l));
};
/** each line of MATLAB code is true */
const holds = (setup: string[], conditions: string[]) =>
  assert.deepEqual(run([...setup, ...conditions.map((c) => `disp(all(${c}, 'all'))`)]).map((l, i) => (l === "   1" ? "" : `${conditions[i]}: ${l}`)), conditions.map(() => ""));
/** each call is an error whose message matches */
const refuses = (cases: [string, RegExp][]) => {
  const out = run(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`));
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

const near = (call: string, rows: string) => `isequal(size(${call}), size(${rows})) && max(max(abs(${call} - ${rows}))) < 1e-14`;

test("the colormaps' first, middle and last colors, one color and none", () => {
  holds([], [
    near("gray(3)", "[0 0 0; 0.5 0.5 0.5; 1 1 1]"), near("cool(3)", "[0 1 1; 0.5 0.5 1; 1 0 1]"), near("spring(3)", "[1 0 1; 1 0.5 0.5; 1 1 0]"),
    near("summer(3)", "[0 0.5 0.4; 0.5 0.75 0.4; 1 1 0.4]"), near("autumn(3)", "[1 0 0; 1 0.5 0; 1 1 0]"), near("winter(3)", "[0 0 1; 0 0.5 0.75; 0 1 0.5]"),
    near("copper(3)", "[0 0 0; 0.5/0.809524 0.3906 0.24875; 1 0.7812 0.4975]"), near("bone(2)", "[0 0 0; 1 1 1]"),
    near("jet(1)", "[0.5 0 0]"), near("jet(3)", "[0 0 0.5; 15/31 1 15/31; 0.5 0 0]"),
    "max(max(abs(viridis(3) - [0.267004 0.004874 0.329415; 0.127568 0.566949 0.550556; 0.993248 0.906157 0.143936]))) < 1e-6",
    "isequal(size(hsv(0)), [0 3]) && isequal(size(pink), [256 3]) && isequal(size(bone(7)), [7 3])",
  ]);
});

test("hsv: m hues evenly spaced round the color wheel from red, none twice", () => {
  // (Sagebrush's own rule, hue k/m: the pages give the start and the order of the colors, not the hues)
  holds(["ok = true; for m = [1:12 64 256 300], c = hsv(m); ok = ok && isequal(size(unique(c, 'rows')), [m 3]) && isequal(max(c, [], 2), ones(m, 1)) && isequal(min(c, [], 2), zeros(m, 1)); end"], [
    "ok", "isequal(hsv(1), [1 0 0])", "isequal(hsv(2), [1 0 0; 0 1 1])", "isequal(hsv(3), eye(3))", "isequal(hsv(6), [1 0 0; 1 1 0; 0 1 0; 0 1 1; 0 0 1; 1 0 1])",
    "isequal(size(hsv(0)), [0 3])", "isequal(size(hsv), [256 3])", near("hsv(4)", "[1 0 0; 0.5 1 0; 0 1 1; 0.5 0 1]")]);
});

test("the tables MathWorks prints: hot(8), turbo(5) and autumn(5), and Sagebrush's rules at other lengths", () => {
  const printed = (call: string, rows: string) => `isequal(size(${call}), size(${rows})) && max(max(abs(${call} - ${rows}))) < 5.1e-5`;
  holds(["H = hot(256); T = turbo(256);"], [
    // https://www.mathworks.com/help/matlab/ref/colormap.html, "Return Colormap Values for Specific Axes"
    printed("hot(8)", "[0.3333 0 0; 0.6667 0 0; 1 0 0; 1 0.3333 0; 1 0.6667 0; 1 1 0; 1 1 0.5; 1 1 1]"),
    // https://www.mathworks.com/help/matlab/ref/colormaplist.html, cmapFcn(5) with cmapFcn = @turbo
    printed("turbo(5)", "[0.1900 0.0718 0.2322; 0.1602 0.7332 0.9252; 0.6384 0.9910 0.2365; 0.9853 0.5018 0.1324; 0.4796 0.0158 0.0106]"),
    // https://www.mathworks.com/help/matlab/ref/colormap.html
    printed("autumn(5)", "[1 0 0; 1 0.25 0; 1 0.5 0; 1 0.75 0; 1 1 0]"),
    // (hot at other lengths: the same three ramps at k/m, Sagebrush's own rule)
    "isequal(size(hot(0)), [0 3])", "isequal(hot(1), [1 1 1])", near("hot(2)", "[1 1/3 0; 1 1 1]"), near("hot(3)", "[8/9 0 0; 1 7/9 0; 1 1 1]"),
    "isequal(size(hot(256)), [256 3]) && isequal(size(unique(hot(256), 'rows')), [256 3])", near("H(1, :)", "[1/96 0 0]"),
    // (turbo(256) is Google's table: its rows 1, 2, 128 and 256; turbo(1) is the first)
    "isequal(size(turbo), [256 3]) && isequal(T, turbo)", near("turbo(1)", "[0.18995 0.07176 0.23217]"),
    near("T([1 2 128 256], :)", "[0.18995 0.07176 0.23217; 0.19483 0.08339 0.26149; 0.63323 0.99195 0.23937; 0.4796 0.01583 0.01055]"), "isequal(size(unique(turbo(600), 'rows')), [600 3])"]);
});

test("viridis is the default, and the function parula is refused in words", () => {
  holds(["figure; a = colormap; colormap(hot(9)); b = colormap; colormap winter; c = colormap;"], [
    "isequal(a, viridis(256))", "isequal(size(b), [9 3])", "isequal(c, winter(256))"]);
  const words = /^parula is not available in Sagebrush: its colors are MathWorks' own\. Use viridis/;
  refuses([["parula", words], ["parula(5)", words], ["colormap(parula)", words],
    ["jet(-1)", /nonnegative whole/], ["hot(2.5)", /nonnegative whole/], ["gray(NaN)", /nonnegative whole/], ["cool(true)", /nonnegative whole/],
    ["colormap('nosuch')", /Unknown colormap/]]);
});

test("every map refuses a size that isn't one real nonnegative whole number, and colormap a matrix that isn't RGB triplets", () => {
  const maps = ["viridis", "jet", "hot", "gray", "cool", "spring", "summer", "autumn", "winter", "bone", "copper", "pink", "hsv", "turbo", "lines"];
  const sizes = ["[2 3]", "4+2i", "-1", "2.5", "NaN", "Inf", "true", "'a'", "\"3\"", "[]", "{3}"];
  refuses(maps.flatMap((m) => sizes.map((s): [string, RegExp] => [`${m}(${s})`, new RegExp(`^${m}: the number of colors must be a nonnegative whole number\\.$`)])));
  refuses([["jet(2, 3)", /Too many/], ["colormap([1 2; 3 4])", /row \[r g b\]/], ["colormap(2*jet(3))", /from 0 to 1/], ["colormap(jet(0))", /row \[r g b\]/]]);
  holds([], maps.map((m) => `isequal(size(${m}(int8(5))), [5 3]) && isequal(size(${m}(single(1))), [1 3])`));
});

test("the name parula draws with viridis and gives a warning", () => {
  const note = "contains(w, 'viridis is used') && contains(w, 'parula')";
  for (const [call, map] of [["colormap parula", "colormap"], ["colormap('parula')", "colormap"], ["colormap(gca, 'parula')", "colormap(gca)"]]) {
    holds([`figure; lastwarn(''); ${call}; w = lastwarn; m = ${map};`], ["isequal(m, viridis(256))", note]);
  }
  // (shown on stderr, once for the call, and it can be turned off)
  const shown = (code: string) => spawnSync(process.execPath, [CLI, "--matlab"], { input: code, encoding: "utf8", timeout: 120000 }).stderr.match(/Warning: parula/g)?.length ?? 0;
  assert.equal(shown("imagesc([1 2; 3 4]); colormap parula\n"), 1);
  assert.equal(shown("warning('off', 'all'); colormap parula\n"), 0);
});

test("the colormap tables (_cmap_data) are loaded by the first drawing with mapped colors, not by lines and bars", () => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-maps-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "-c", `
import sys, _matlab as m, _matlab_plot as p
import numpy as np
def draw(name, *args):
    p.call("figure", 0, [])
    p.call(name, 0, list(args))
    p.call("print", 0, [m.Char("-dsvg"), m.Char(${JSON.stringify(join(dir, "a.svg"))})])
    print(name, "_cmap_data" in sys.modules)
v = np.arange(1.0, 11.0).reshape(1, -1)
draw("plot", v); draw("bar", np.array([[1.0, 2.0, 3.0]])); draw("plot3", v, v, v); draw("imagesc", np.arange(9.0).reshape(3, 3))
`], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.stdout.trim().split("\n"), ["plot False", "bar False", "plot3 False", "imagesc True"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
