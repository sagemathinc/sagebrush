import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// lib/_matlab_fn/graphics_binscatter.py.  The counts and edges expected are worked out by hand from the rule of
// binscatter's page: equal bins between the limits, each with its lower edges, the last with its upper one too.
const cli = join(__dirname, "..", "src", "cli.js");

/** what a program prints, and the files it wrote */
async function run(code: string, files: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-binscatter-"));
  try {
    writeFileSync(join(dir, "main.m"), code);
    const { stdout } = await promisify(execFile)(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    return { stdout, files: files.map((f) => readFileSync(join(dir, f), "utf8")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each row's output, on one line with single spaces: programs run in one process, the figures closed between them */
async function rows(cases: [string, string][]) {
  const { stdout } = await run(cases.map(([code]) => `try\n${code}\ncatch e, disp(e.message), end\ndisp('===='), close all force, clear\n`).join(""));
  const got = stdout.split("====\n").map((t) => t.trim().replace(/\s+/g, " "));
  assert.deepEqual(cases.map(([code], k) => [code, got[k]]), cases);
}

/** each program's figure as SVG text, drawn in one process */
const svgs = async (codes: string[]) =>
  (await run(codes.map((code, k) => `figure('Visible', 'off'); ${code}; print('p${k}.svg'); close all force\n`).join(""), codes.map((_, k) => `p${k}.svg`))).files;

const V = "disp(mat2str(h.Values))";

describe("binscatter", { concurrency: true }, () => {
  test("counts, edges, limits and the forms of its arguments", async () => {
    await rows([
      [`h = binscatter([0 1 2 3 4 4], [0 0 1 2 2 1], [4 2]); ${V}, disp(mat2str(h.XBinEdges)), disp(mat2str(h.YBinEdges)), disp(mat2str(h.NumBins))`, "[1 0;1 0;0 1;0 3] [0 1 2 3 4] [0 1 2] [4 2]"],
      // (a number for both directions; a column with a row; whole numbers and logicals)
      [`h = binscatter([0; 1; 4], [0 3 2], 2); ${V}, disp(mat2str(h.NumBins))`, "[1 1;0 1] [2 2]"],
      [`h = binscatter(int8([-128 127 0]), logical([0 1 1]), uint8([2 1])); ${V}, disp(class(h.XBinEdges)), disp(mat2str(h.XBinEdges))`, "[1;2] double [-128 -0.5 127]"],
      // (both limits are inside, what is beyond them isn't counted, NaN and Inf neither)
      [`h = binscatter([0 1 2 3 NaN Inf], [0 0 1 1 1 1], 2, 'XLimits', [0 2], 'YLimits', [0 1]); ${V}`, "[1 0;1 1]"],
      [`h = binscatter(7, 7, [1 2], XLimits=[6 8], YLimits=[7 9]); ${V}`, "[1 0]"],
      [`h = binscatter(1:2, 1:2, 1, 'XLimits', [6 8], 'YLimits', [7 9]); ${V}`, "0"],
      [`h = binscatter(1:3, 1:3, 'NumBins', [3 1]); ${V}, disp(class(h)), disp(h.Type)`, "[1;1;1] matlab.graphics.chart.primitive.Binscatter binscatter"],
      // (edges exactly rounded: 0.3 is the double nearest 3/10)
      ["h = binscatter([0 1], [0 1], 10); disp(isequal(h.XBinEdges, [0 .1 .2 .3 .4 .5 .6 .7 .8 .9 1]))", "1"],
      ["x = mod((1:100000)*7, 1000); h = binscatter(x, x, [250 250]); disp(isequal(h.Values, 400*eye(250)))", "1"],
    ]);
  });

  test("properties set later, the axes, and deleting", async () => {
    const h = "h = binscatter([0 1 2 4], [0 1 1 4], [2 1]); ";
    await rows([
      [`${h}h.NumBins = [1 2]; ${V}, disp(mat2str(h.YBinEdges)), disp(h.NumBinsMode)`, "[3 1] [0 2 4] manual"],
      [`${h}h.YLimits = [0 4]; h.XLimits = [1 3]; ${V}, disp(h.XLimitsMode), h.XLimitsMode = 'auto'; disp(mat2str(h.XLimits)), ${V}`, "[1;1] manual [0 4] [2;2]"],
      [`${h}h.XData = [0 1 1 8]; disp(mat2str(h.XBinEdges)), ${V}`, "[0 4 8] [3;1]"],
      [`${h}disp(h.FaceColorMode), h.FaceColor = 'r'; disp(h.FaceColorMode), disp(mat2str(h.FaceColor)), h.ShowEmptyBins = true; disp(h.ShowEmptyBins)`, "auto manual [1 0 0] on"],
      // (an error leaves everything as it was)
      [`${h}try, h.NumBins = 251; catch e, disp(e.message), end, try, h.XLimits = [1 3]; catch e, disp(e.message), end, disp(mat2str(h.NumBins)), disp(mat2str(h.XLimits))`,
        "binscatter: at most 250 bins in each direction are possible. binscatter: the other limits leave out points at the ends of YData: set YLimits too. [2 1] [0 4]"],
      [`${h}h.Values = 1;`, "The 'Values' property is read-only."],
      [`${h}xlim([0 1]); try, h.Values; catch e, disp(e.message), end, xlim auto, ${V}`, "binscatter: Values is not supported while the axes' limits are set: MATLAB then chooses other bins. [2;2]"],
      [`a = subplot(1, 2, 1); b = subplot(1, 2, 2); binscatter(a, 1:3, 1:3, 3, 'Tag', 'q'); disp([numel(a.Children) numel(b.Children) gca == b strcmp(a.Children.Tag, 'q')])`, "1 0 1 1"],
      [`${h}hold on, g = binscatter(5:6, 1:2, 1); a = gca; disp(numel(a.Children)), delete(g), disp(numel(a.Children)), plot(1:3), hold off, plot(1:3), disp(numel(a.Children)), disp(isvalid(h))`, "2 1 1 0"],
    ]);
  });

  test("what is wrong or not supported is an error in words, and makes no plot", async () => {
    const no = "binscatter: x must be a real numeric or logical vector (dates, durations and tables are not supported yet).";
    const bins = "binscatter: the number of bins must be a positive integer, or two of them, [Nx Ny].";
    await rows(([
      ["1:3", "Not enough input arguments."],
      ["1:3, 1:3", "binscatter: the automatic number of bins is not supported yet; give it, as in binscatter(x, y, [30 30])."],
      ["1:3, 1:2, 3", "binscatter: x and y must have the same length."],
      ["[], [], 3", "binscatter: x is empty, and there is nothing to bin."],
      ["magic(3), magic(3), 3", "binscatter: a matrix of several data sets is not supported yet; plot a vector, such as x(:)."],
      ["[1 2i], 1:2, 3", no], ["'ab', 1:2, 3", no], ["{1, 2}, 1:2, 3", no], ["datetime(2020, 1, 1:2), 1:2, 3", no],
      ["single(1:2), 1:2, 3", "binscatter: single data is not supported yet; use double(x)."],
      ["[1 NaN], 1:2, 3", "binscatter: XData has values that are NaN or infinite: set XLimits."],
      ["1:2, [1 -Inf], 3", "binscatter: YData has values that are NaN or infinite: set YLimits."],
      ["[1 1], 1:2, 3", "binscatter: all values of XData are equal: set XLimits."],
      ["1:2, 1:2, 0", bins], ["1:2, 1:2, 2.5", bins], ["1:2, 1:2, NaN", bins], ["1:2, 1:2, [1 2 3]", bins],
      ["1:2, 1:2, 3, 'XLimits', [2 1]", "binscatter: XLimits must be two finite, increasing numbers."],
      ["1:2, 1:2, 3, 'FaceAlpha', 'flat'", "binscatter: FaceAlpha 'flat' is not supported yet; use a number from 0 to 1."],
      ["1:2, 1:2, 3, 'FaceAlpha', 2", "binscatter: FaceAlpha must be a number from 0 to 1."],
      ["1:2, 1:2, 3, 'Foo', 2", "binscatter: there is no property 'Foo' here."],
      ["1:2, 1:2, 3, 'XLimits'", "binscatter: properties are given as pairs of a name and a value."],
    ] as [string, string][]).map(([a, e]) => [`plot(1:2); try, binscatter(${a}); catch e, disp(e.message), end, disp(get(get(gca, 'Children'), 'Type'))`, `${e} line`]));
  });

  test("a tile for each bin that has points, or for every bin, in one color or the colormap's, with a colorbar", async () => {
    const count = (s: string, c: string) => s.split(c).length - 1;
    const at = "binscatter([0 1 2 2], [0 1 2 2], 2, 'FaceColor', 'r'";
    const two = "binscatter([0 1 2 2], [0 1 2 2], 2); colormap([0 1 0; 1 0 0])";
    const [some, all, none, hidden, mapped, bar] = await svgs([`${at}); colorbar off`, `${at}, 'ShowEmptyBins', 'on'); colorbar off`,
      "binscatter([0 1 2 2], [0 1 2 2], 2, 'FaceColor', 'none'); colorbar off", `${at}, 'Visible', 'off'); colorbar off`, `${two}; colorbar off`, two]);
    const red = "#ff0000", green = "#00ff00";
    assert.ok(count(some, red) > 0);
    assert.equal(count(all, red), 2 * count(some, red)); // (2 of the 4 bins have points)
    assert.deepEqual([count(none, red), count(hidden, red)], [0, 0]);
    // (the fewest and the most points take the colormap's first and last colors)
    assert.ok(count(mapped, green) > 0 && count(mapped, red) > 0);
    assert.ok(count(bar, green) > count(mapped, green)); // (the colorbar, there without being asked for)
  });

  test("alpha sets the plot's own FaceAlpha, which its tiles are drawn with; alpha data have no effect (alpha's page)", async () => {
    await rows([
      ["h = binscatter([0 1 2 4], [0 1 1 4], 2); alpha(h, 0.25); disp(h.FaceAlpha), alpha(0.5); disp(h.FaceAlpha), alpha(h, [0 .1 .2 .3]); disp(h.FaceAlpha)", "0.2500 0.5000 0.5000"],
    ]);
    const [a, b, c] = await svgs(["h = binscatter(0:3, 0:3, 2); h.FaceAlpha = 0.25;", "h = binscatter(0:3, 0:3, 2); alpha(h, 0.25);", "h = binscatter(0:3, 0:3, 2);"]);
    const plain = (t: string) => t.replace(/sbclip\d+/g, "clip");
    assert.equal(plain(b), plain(a));
    assert.notEqual(plain(b), plain(c));
  });
});
