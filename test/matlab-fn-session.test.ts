import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// more and pause (lib/_matlab_fn/system_session.py), version's second output, pie's handles and print's forms
// that write no file (lib/_matlab_fn/_print.py). The expected values are the documented rules' own.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l !== "" && !/^(Plot: |Saved |\(figures are )/.test(l));
};
const err = (code: string) => `try, ${code}; disp('no error'), catch e, disp(e.message), end`;

test("more: the page length before the call; more off, then on, brings the default back", () => {
  assert.deepEqual(run([
    "d = more(11); disp(d > 0 && d == fix(d))",
    "disp(more(int8(12))), disp(more('on')), disp(more(\"off\"))",
    "more on", "disp(more(13) == d)", "more 14", "disp(more('off'))",
    err("more(2.5)"), err("more(0)"), err("more(NaN)"), err("more(Inf)"), err("more([1 2])"), err("more('up')"), err("x = more"),
  ]), ["   1", "    11", "    12", "    12", "   1", "    14",
    ...Array(5).fill("more: the page length must be a positive integer."),
    "more: the argument must be 'on', 'off' or the number of lines of a page.",
    "more: with an output, give 'on', 'off' or the number of lines of a page."]);
});

test("pause: the setting is kept and given back", () => {
  assert.deepEqual(run([
    "a = pause('off'); b = pause('query'); c = pause(\"on\"); d = pause('query');",
    "disp({a, b, c, d}), disp(class(a))", "pause('off')", "pause('query')", "pause(3600)", "pause on",
    err("x = pause(1)"), err("pause('maybe')"), err("pause({1})"),
  ]), ["    {'on'}    {'off'}    {'off'}    {'on'}", "char", "ans =", "    'off'", "Too many output arguments.",
    "pause: the setting must be 'on', 'off' or 'query'.",
    "pause: the argument must be a number of seconds, 'on', 'off' or 'query'."]);
});

test("version: one output as before, and the release date refused", () => {
  assert.deepEqual(run(["v = version; disp(v(1:6)), disp(version('-release'))", err("[v, d] = version")]),
    ["9.14.0", "2023a", "version: the release date (a second output) is not supported in Sagebrush."]);
});

test("pie: a row of each slice's patch and text, zero values included", () => {
  assert.deepEqual(run([
    "h = pie([4 0 6 2], {'a', 'b', 'c', 'd'})", "disp(size(h)), disp([h(2).String h(4).String h(6).String h(8).String])",
    "h(6).FontSize = 15; disp(get(findobj(gca, 'String', 'c'), 'FontSize'))",
    "h = pie(7); disp(size(h)), disp(h(2).String)", "ax = gca; h = pie(ax, [0.25 0.5]); disp(size(h)), disp(h(4).String)",
    "pie([1 2])",
  ]), ["h = ", "  1×8 graphics array:", "    Patch    Text     Patch    Text     Patch    Text     Patch    Text ", "     1     8", "abcd", "    15",
    "     1     2", "100%", "     1     4", "50%"]);
});

test("print('-RGBImage'): the figure's pixels, its size in inches (96 pixels each) times the resolution", () => {
  assert.deepEqual(run([
    "f = figure('Position', [1 1 288 192], 'Color', [0 0 1]); c = print('-RGBImage', '-r0'); disp(class(c)), disp(size(c))",
    "disp(isequal(unique(c(:, :, 3)), uint8(255)) && ~any(any(any(c(:, :, 1:2)))))",
    "disp(size(print('-RGBImage'))), disp(size(print(f, '-r48', '-image', \"-RGBImage\")))",
    // (a red rectangle filling the axes' lower left quarter only: up is up, left is left)
    "f.Color = [1 1 1]; axes('Position', [0 0 1 1]); fill([0 .5 .5 0], [0 0 .5 .5], 'r', 'EdgeColor', 'none'); axis([0 1 0 1]); axis off",
    "c = print('-RGBImage', '-r0'); disp(squeeze(c(150, 60, :))'), disp(squeeze(c(150, 220, :))'), disp(squeeze(c(40, 60, :))')",
    "figure(5); set(gcf, 'Position', [1 1 96 96]); disp(size(print('-f1', '-RGBImage', '-r96'))), disp(size(print('-RGBImage', '-r96')))",
    err("print('-f9', '-RGBImage')"), err("print('-RGBImage', '-dpng')"), err("print('-f1', '-RGBImage', '-r100000')"),
  ]), ["uint8", "   192   288     3", "   1", "   300   450     3", "    96   144     3",
    "   255     0     0", "   255   255   255", "   255   255   255", "   192   288     3", "    96    96     3",
    "print: there is no figure 9.",
    "print: '-RGBImage' goes with a figure, a resolution such as '-r200', '-image' and '-vector' only, not with '-dpng'.",
    "print: Sagebrush can't draw an image of 200000 by 300000 pixels; a lower resolution makes it smaller."]);
});

test("print without a file name: no printer and no clipboard; saveas still asks for a name", () => {
  assert.deepEqual(run(["plot(1:4)", "try", "print", "catch e, disp(e.message), end", "try", "print -clipboard -dpdf", "catch e, disp(e.message), end",
    err("saveas(gcf)")]),
  ["print: Sagebrush can't send a figure to a printer; print('name.svg') writes it to a file, and cdata = print('-RGBImage') gives its pixels.",
    "print: Sagebrush can't copy a figure to the clipboard; print('name.svg') writes it to a file.", "A file name is required."]);
});
