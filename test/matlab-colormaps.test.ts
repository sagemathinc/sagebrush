import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_colormaps.py: the values were worked out by hand from matplotlib's segment data (its licence), and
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
    near("copper(3)", "[0 0 0; 0.5/0.809524 0.3906 0.24875; 1 0.7812 0.4975]"), near("hot(2)", "[0.0416 0 0; 1 1 1]"),
    near("jet(1)", "[0.5 0 0]"), near("jet(3)", "[0 0 0.5; 15/31 1 15/31; 0.5 0 0]"),
    "max(max(abs(viridis(3) - [0.267004 0.004874 0.329415; 0.127568 0.566949 0.550556; 0.993248 0.906157 0.143936]))) < 1e-6",
    "isequal(size(hsv(0)), [0 3]) && isequal(size(pink), [256 3]) && isequal(size(bone(7)), [7 3])",
  ]);
});

test("viridis is the default, a named map has the figure's length, and the function parula is refused in words", () => {
  holds(["figure; colormap(hot(9));"], ["isequal(size(colormap), [9 3])", "isequal(size(jet), [9 3])"]);
  holds(["figure; a = colormap; colormap(hot(9)); colormap winter; b = colormap; colormap default; c = colormap;"], [
    "isequal(a, viridis(256))", "isequal(b, winter(9))", "isequal(c, viridis(256))", "isequal(brighten(0), viridis(256))", "strcmp(colormaplist, 'parula') == false"]);
  const words = /^parula is not available in Sagebrush: its colors are MathWorks' own\. Use viridis/;
  refuses([["parula", words], ["parula(5)", words], ["colormap(parula)", words], ["heatmap([1 2], 'Colormap', parula)", words],
    ["jet(-1)", /nonnegative whole/], ["hot(2.5)", /nonnegative whole/], ["gray(NaN)", /nonnegative whole/], ["cool(true)", /nonnegative whole/],
    ["colormap('nosuch')", /Unknown colormap/]]);
});

test("the name parula draws with viridis and gives a warning, as long as the current map", () => {
  const note = "contains(w, 'viridis is used') && contains(w, 'parula')";
  for (const [call, map] of [["colormap parula", "colormap"], ["colormap('parula')", "colormap"], ["colormap(gca, 'parula')", "colormap(gca)"], ["h = heatmap([1 2], 'Colormap', 'parula')", "h.Colormap"]]) {
    holds([`figure; lastwarn(''); ${call}; w = lastwarn; m = ${map};`], ["isequal(m, viridis(256))", note]);
  }
  holds(["figure; colormap(hot(9)); colormap parula; m = colormap; h = heatmap([1 2]); lastwarn(''); h.Colormap = 'parula'; w = lastwarn;"], ["isequal(m, viridis(9))", "isequal(h.Colormap, viridis(256))", note]);
  // (shown on stderr, once for the call, and it can be turned off)
  const shown = (code: string) => spawnSync(process.execPath, [CLI, "--matlab"], { input: code, encoding: "utf8", timeout: 120000 }).stderr.match(/Warning: parula/g)?.length ?? 0;
  assert.equal(shown("imagesc([1 2; 3 4]); colormap parula\n"), 1);
  assert.equal(shown("warning('off', 'all'); colormap parula\n"), 0);
});
