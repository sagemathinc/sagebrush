import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// lib/_matlab_fn/graphics_histogram2.py (histcounts2, histogram2), and the normalizations of histcounts and histogram.
// Every number expected is worked out by hand from the rules of the functions' pages: which edge a bin has, and the
// formulas count/N, 100*count/N, count/area, count/(N*area) and the sums of the bins before.
const cli = join(__dirname, "..", "src", "cli.js");

/** what a program prints, and the files it wrote */
async function run(code: string, files: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-histogram2-"));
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
const D = "x = [1 2 2 7]; y = [0 1 5 3]; ex = [0 2 8]; ey = [0 2 6]; "; // (counts [1 0;1 2], areas [4 8;12 24])
const noBins = (f: string) => `${f}: Sagebrush doesn't choose bins: give the edges in both directions, ${f}(X, Y, Xedges, Yedges).`;

describe("histcounts2, histogram2 and the normalizations", { concurrency: true }, () => {
  test("histogram and histcounts: every normalization, set at the call or later", async () => {
    const h = (n: string) => `h = histogram([1 2 2 7], [0 2 8], 'Normalization', '${n}'); disp(h.Values(:)'), disp(histcounts([1 2 2 7], [0 2 8], 'Normalization', '${n}'))`;
    await rows([
      [h("percentage"), "25 75 25 75"],
      [h("countdensity"), "0.5000 0.5000 0.5000 0.5000"],
      [h("probability"), "0.2500 0.7500 0.2500 0.7500"],
      [h("pdf"), "0.1250 0.1250 0.1250 0.1250"],
      [h("cumcount"), "1 4 1 4"],
      [h("cdf"), "0.2500 1.0000 0.2500 1.0000"],
      // (N has the elements that are in no bin)
      ["disp(histcounts([1 NaN 9 2], [0 2 8], 'Normalization', 'percentage'))", "25 25"],
      ["h = histogram([1 2 2 7], [0 2 8]); h.Normalization = 'percentage'; disp(h.Values(:)'), h.BinEdges = [0 2 4 8]; disp(h.Values(:)'), h.Normalization = 'count'; disp(h.Values(:)')", "25 75 25 50 25 1 2 1"],
      // (a default set for histograms: theirs without a Normalization of their own)
      ["set(groot, 'DefaultHistogramNormalization', 'cdf'); h = histogram([1 2 2 7], [0 2 8]); disp(h.Values(:)'), g = histogram([1 2 2 7], [0 2 8], 'Normalization', 'count'); disp(g.Values(:)'), set(groot, 'DefaultHistogramNormalization', 'remove')", "0.2500 1.0000 1 3"],
      ["histogram([1 2], [0 2 8], 'Normalization', 'percent')", "Invalid 'Normalization' value 'percent'."],
      ["histcounts([1 2], [0 2 8], 'Normalization', 'percent')", "Invalid 'Normalization' value 'percent'."],
    ]);
  });

  test("histogram: bars as wide as their bins", async () => {
    // (one bar 2 wide, one 6 wide; bars are the figure's only shapes in this color)
    const [s] = await svgs(["histogram([1 2 2 7], [0 2 8], 'FaceColor', [1 0 0])"]);
    const w = [...s.matchAll(/<rect [^>]*>/g)].map((m) => m[0]).filter((t) => /#ff0000/i.test(t)).map((t) => Number(/ width="([\d.]+)"/.exec(t)![1]));
    assert.equal(w.length, 2);
    assert.ok(Math.abs(w[1] / w[0] - 3) < 0.05, String(w));
  });

  test("histcounts2: counts, edges, bins and normalizations", async () => {
    const n = (k: string) => `${D}disp(mat2str(histcounts2(x, y, ex, ey, 'Normalization', '${k}')))`;
    await rows([
      // (2 is in the second bin, 8 and 6 in the last; 9, -1 and NaN in none)
      ["[N, a, b, i, j] = histcounts2([0 2 8 9; 1 NaN -1 5], [0 2 6 1; 7 1 1 4], [0 2 8], [0 2 6]); disp(mat2str(N)), disp(mat2str(a)), disp(mat2str(b)), disp(mat2str(i)), disp(mat2str(j))",
        "[1 0;0 3] [0 2 8] [0 2 6] [1 2 2 0;1 0 0 2] [1 2 2 1;0 1 1 2]"],
      [n("count"), "[1 0;1 2]"], [n("probability"), "[0.25 0;0.25 0.5]"], [n("percentage"), "[25 0;25 50]"],
      [`${D}disp(isequal(histcounts2(x, y, ex, ey, 'Normalization', 'countdensity'), [1/4 0; 1/12 1/12]))`, "1"],
      [`${D}disp(isequal(histcounts2(x, y, ex, ey, 'Normalization', 'pdf'), [1/16 0; 1/48 1/48]))`, "1"],
      // (a cumulative value: the bins up to it in both directions)
      ["disp(mat2str(histcounts2([1 1 3 3 3], [1 3 1 1 9], [0 2 4], [0 2 4], 'Normalization', 'cumcount')))", "[1 2;3 4]"],
      ["disp(mat2str(histcounts2([1 1 3 3 3], [1 3 1 1 9], [0 2 4], [0 2 4], 'Normalization', 'cdf')))", "[0.2 0.4;0.6 0.8]"],
      // (infinite values only where an edge is infinite; NaN never)
      ["disp(mat2str(histcounts2([-Inf 1 Inf NaN], [1 1 1 1], [-Inf 0 5], [0 2])))", "[1;1]"],
      ["disp(mat2str(histcounts2([-Inf 1 Inf], [1 1 1], [0 5 Inf], [0 2], 'Normalization', 'countdensity')))", "[0.1;0]"],
      // (names, the last edges given, columns, arrays of more dimensions, no points)
      ["disp(mat2str(histcounts2([1; 3], [1; 1], 'YBinEdges', [0; 2], 'XBinEdges', [0 2 4])))", "[1;1]"],
      ["disp(mat2str(histcounts2(1, 1, [0 5], [0 2], 'XBinEdges', [0 1 2])))", "[0;1]"],
      ["[N, ~, ~, i] = histcounts2(ones(2, 1, 3), ones(2, 1, 3), [0 2], [0 2]); disp(N), disp(size(i))", "6 2 1 3"],
      ["disp(mat2str(histcounts2([], [], [0 1 2], [0 1])))", "[0;0]"],
      // (classes, which can differ)
      ["N = histcounts2(int8([-128 127 5]), logical([0 1 1]), [-128 0 127], [0 1 2]); disp(mat2str(N)), disp(class(N))", "[1 0;0 2] double"],
      ["disp(mat2str(histcounts2(single([0.5 1.5]), uint16([3 4]), int32([0 1 2]), single([3 4 5]))))", "[1 0;0 1]"],
      ["x = mod((1:100000)*7, 1000); disp(isequal(histcounts2(x, x, 0:1000, 0:1000), 100*eye(1000)))", "1"],
    ]);
  });

  test("histcounts2 and histogram2 refuse to choose bins, and what the pages leave open", async () => {
    const out: [string, string][] = [];
    for (const f of ["histcounts2", "histogram2"]) {
      for (const a of ["", ", 4", ", [2 3]", ", 'NumBins', [2 2]", ", 'BinWidth', [1 1]", ", 'BinMethod', 'fd'", ", 'BinMethod', 'integers'", ", 'XBinLimits', [0 2]", ", 'XBinEdges', [0 1]", ", [0 1 2], [0 1 2], 'BinWidth', [1 1]"])
        out.push([`${f}([1 2 3], [1 2 3]${a})`, noBins(f)]);
      out.push(
        [`${f}([1 2], [1 2], 3, 4)`, `${f}: Xedges must be a vector of at least two bin edges; Sagebrush doesn't choose bins from their number.`.replace("Xedges", f === "histcounts2" ? "Xedges" : "XBinEdges")],
        [`${f}([1 2], [1 2 3], [0 1], [0 1])`, `${f}: X and Y must have the same size.`],
        [`${f}([1 2i], [1 2], [0 1], [0 1])`, `${f}: X must be a real numeric or logical array.`],
        [`${f}('ab', [1 2], [0 1], [0 1])`, `${f}: options are given as pairs of a name and a value.`],
        [`${f}([1 2], {1, 2}, [0 1], [0 1])`, `${f}: Y must be a real numeric or logical array.`],
        [`${f}([1 2], [1 2], [0 1], [0 1], 'Foo', 1)`, `${f}: there is no option 'Foo' here.`],
        [`${f}([1 2], [1 2], [0 1], [0 1], 'Normalization', 'percent')`, `${f}: Normalization must be one of 'count', 'probability', 'percentage', 'countdensity', 'cumcount', 'pdf', 'cdf'.`],
        [`${f}([], [], [0 1], [0 1], 'Normalization', 'pdf')`, `${f}: the normalization 'pdf' divides by the number of points, and there are none.`],
        // (0.1 as a single is above the double 0.1, and equal to it as singles)
        [`${f}(single([0.1 0.5]), single([1 1]), [0 0.1 1], [0 2]); disp('same')`, "same"],
        [`${f}(single(0.3), single(1), [0 0.3], [0 2])`, `${f}: with single and double values together, some points are in different bins by either class: convert them to one.`],
      );
      for (const e of ["[2 1]", "[0 1 1]", "[0 NaN 2]"])
        out.push([`${f}([1 2], [1 2], [0 1], ${e})`, `${f}: the edges in ${f === "histcounts2" ? "Yedges" : "YBinEdges"} must increase.`]);
    }
    // (no plot is made by a call that fails)
    await rows([["plot(1:2), try, histogram2(1:2, 1:2), catch, end, disp(get(get(gca, 'Children'), 'Type'))", "line"], ["histcounts2(1)", "Not enough input arguments."], ["histogram2()", "Not enough input arguments."], ...out]);
  });

  test("histogram2: the object, its values and what can be set", async () => {
    const h = `${D}h = histogram2(x, y, ex, ey); `;
    const set = (t: string) => `try, ${t}; disp('set'), catch e, disp(e.message), end, `;
    await rows([
      [`${h}${V}, disp(mat2str(h.Data)), disp(mat2str(h.NumBins)), disp(h.BinWidth), disp(h.Type), disp(class(h)), disp(isprop(h, 'ShowEmptyBins'))`,
        "[1 0;1 2] [1 0;2 1;2 5;7 3] [2 2] nonuniform histogram2 matlab.graphics.chart.primitive.Histogram2 1"],
      [`${h}disp(strjoin({h.DisplayStyle, h.FaceColor, h.FaceLighting, h.LineStyle, h.ShowEmptyBins, h.Normalization, h.BinCountsMode, h.BinMethod})), disp([h.FaceAlpha h.EdgeAlpha h.LineWidth]), disp(h.EdgeColor)`,
        "bar3 auto lit - off count auto manual 1.0000 1.0000 0.5000 0.1294 0.1294 0.1294"],
      ["h = histogram2([1 2], [1 2], 0:0.1:0.3, [0 3 6])", "h = Histogram2 with properties: Data: [2×2 double] Values: [3×2 double] NumBins: [3 2] XBinEdges: [0 0.1000 0.2000 0.3000] YBinEdges: [0 3 6] BinWidth: [0.1000 3] Normalization: 'count' FaceColor: 'auto' EdgeColor: [0.1294 0.1294 0.1294] Show all properties"],
      [`${h}h.Normalization = 'percentage'; ${V}, disp(mat2str(h.BinCounts)), h.XBinEdges = [0 8]; ${V}, h.Data = [1 1; 1 1]; ${V}`, "[25 0;25 50] [1 0;1 2] [50 50] [100 0]"],
      // (counts given: no binning, and no number of points)
      [`h = histogram2('XBinEdges', [0 1 3], 'YBinEdges', [0 2], 'BinCounts', [4; 6], 'Normalization', 'countdensity'); ${V}, disp(h.BinCountsMode), h.Normalization = 'cumcount'; ${V}, ${set("h.Normalization = 'pdf'")}disp(h.Normalization)`,
        "[2;1.5] manual [4;10] histogram2: the normalization 'pdf' divides by the number of points, and there is no data, only bin counts. cumcount"],
      [`${h}h.BinCounts = [5 6; 7 8]; ${V}, disp(h.BinCountsMode), ${set("h.BinCounts = [1 2 3]")}h.BinCountsMode = 'auto'; ${V}`,
        "[5 6;7 8] manual histogram2: BinCounts must have a row for each of the 2 bins of X and a column for each of the 2 bins of Y. [1 0;1 2]"],
      [`${h}h.DisplayStyle = 'tile'; disp([h.FaceColor ' ' h.FaceLighting]), ${set("h.FaceColor = 'r'")}${set("h.FaceLighting = 'lit'")}h.DisplayStyle = 'bar3'; disp(h.FaceLighting)`,
        "flat none histogram2: tiles are colored by their values: FaceColor can only be 'flat' with DisplayStyle 'tile'. histogram2: FaceLighting can only be 'none' with DisplayStyle 'tile'. lit"],
      [`${h}${set("h.NumBins = [3 3]")}${set("h.BinWidth = [1 1]")}${set("h.Values = 1")}${set("h.Foo = 1")}${set("h.FaceAlpha = 2")}h.FaceColor = 'r'; h.ShowEmptyBins = true; disp(h.FaceColor), disp(h.ShowEmptyBins)`,
        "histogram2: Sagebrush doesn't choose bins, so NumBins can't be set: set XBinEdges and YBinEdges. histogram2: Sagebrush doesn't choose bins, so BinWidth can't be set: set XBinEdges and YBinEdges. The 'Values' property is read-only. Unrecognized property 'Foo' for class 'matlab.graphics.chart.primitive.Histogram2'. histogram2: FaceAlpha must be a number from 0 to 1. 1 0 0 on"],
      ["histogram2(int8([1 2]), [0.5 1], [0 3], [0 3])", "histogram2: X is int8 and Y is double, and one of these classes can't hold the values of both: convert them."],
      ["histogram2([1 2], [1 2], [-Inf 0 Inf], [0 3])", "histogram2: a bin with an infinite edge is drawn twice as wide as the bin beside it, and here no bin beside it has finite edges."],
      [`${D}a = subplot(1, 2, 1); b = subplot(1, 2, 2); h = histogram2(a, x, y, ex, ey, 'Tag', 'q', 'DisplayName', 'd'); disp([numel(a.Children) numel(b.Children) gca == b]), disp([h.Tag h.DisplayName]), disp(get(a, 'View')), disp(numel(findobj('Type', 'histogram2')))`,
        "1 0 1 qd -37.5000 30.0000 1"],
      [`${h}g = copyobj(h, axes(figure)); g.Normalization = 'percentage'; disp(mat2str(g.Values)), ${V}`, "[25 0;25 50] [1 0;1 2]"],
      [`${h}morebins(h)`, "Unrecognized function or variable 'morebins'. morebins is not in Sagebrush; instead: Sagebrush doesn't choose a histogram's bins: set the edges, h.BinEdges, or h.XBinEdges and h.YBinEdges of histogram2."],
      [`${h}savefig('h.fig'); g = findobj(openfig('h.fig'), 'Type', 'histogram2'); g.Normalization = 'cumcount'; disp(mat2str(g.Values))`, "[1 1;2 4]"],
      [`${D}t = hggroup; h = histogram2(x, y, ex, ey, 'Parent', t); disp(isequal(h.Parent, t)), legend(h, 'points'); disp(h.DisplayName)`, "1 points"],
      ["set(groot, 'DefaultHistogram2Normalization', 'percentage'); h = histogram2([1 3], [1 1], [0 2 4], [0 2]); set(groot, 'DefaultHistogram2Normalization', 'remove'); disp(mat2str(h.Values))", "[50;50]"],
      // (limits: the edges in x and y, an infinite one 2*1 beyond its neighbor)
      ["h = histogram2([1 -4], [1 1], [-Inf 0 1 2], [0 2 4]); disp(xlim), disp(ylim), disp(h.BinWidth)", "-2 2 0 4 nonuniform"],
    ]);
  });

  test("histogram2's picture: bars, tiles, empty bins, colors, light and lines", async () => {
    const paths = (s: string) => [...s.matchAll(/<path d="([^"]*Z)" fill="([^"]*)"([^>]*)>/g)].map((m) => ({ d: m[1], fill: m[2], rest: m[3] }));
    const at = "histogram2([1 2 2 7], [0 1 5 3], [0 2 8], [0 2 6]";
    const red = "'FaceColor', [1 0 0]";
    const [bars, empty, none, mapped, tile, tiles, flat, clear, unlit, look, plain, top, hidden, order] = (await svgs([
      `${at}, ${red})`, `${at}, ${red}, 'ShowEmptyBins', 'on')`, `${at}, 'FaceColor', 'none')`, `${at}, 'FaceColor', 'flat'); colormap([0 0 1; 0 1 0])`,
      `${at}, 'DisplayStyle', 'tile'); colormap([0 0 1; 0 1 0])`, `${at}, 'ShowEmptyBins', 'on', 'DisplayStyle', 'tile'); colormap([0 0 1; 0 1 0])`,
      `${at}, ${red}, 'FaceLighting', 'none')`, `${at}, ${red}, 'FaceAlpha', 0.5)`, `${at}, ${red}); camlight`, `${at}, ${red}, 'LineStyle', '--', 'EdgeColor', 'b', 'EdgeAlpha', 0.25, 'LineWidth', 2)`,
      `${at}, 'EdgeColor', 'none')`, `${at}, ${red}); view(2)`, `${at}, ${red}, 'Visible', 'off')`,
      "histogram2('XBinEdges', 0:2, 'YBinEdges', 0:1, 'BinCounts', [1; 1], 'FaceColor', [1 0 0], 'FaceLighting', 'none')",
    ])).map(paths);
    const count = (ps: { fill: string }[], c: string) => ps.filter((p) => p.fill === c).length;
    // (three bins with points: of each solid bar the top and the two sides toward the viewer; the sides are darker)
    assert.deepEqual([bars.length, count(bars, "#ff0000"), new Set(bars.map((p) => p.fill)).size], [9, 3, 3]);
    assert.deepEqual([empty.length, count(empty, "#ff0000")], [10, 4]);
    assert.deepEqual([none.length, count(none, "none"), clear.length], [18, 18, 18]);
    assert.ok(clear.every((p) => /fill-opacity="0.5"/.test(p.rest)));
    // (values 1, 1 and 2: the colormap's first and last colors on the tops)
    assert.deepEqual([count(mapped, "#0000ff"), count(mapped, "#00ff00")], [2, 1]);
    assert.deepEqual([tile.length, count(tile, "#0000ff"), count(tile, "#00ff00")], [3, 2, 1]);
    // (0, 1, 1 and 2: 1 is at the middle, in the upper half)
    assert.deepEqual([tiles.length, count(tiles, "#0000ff"), count(tiles, "#00ff00")], [4, 1, 3]);
    assert.equal(count(flat, "#ff0000"), 9);
    // ('lit' ignores the axes' lights)
    assert.deepEqual(unlit.map((p) => p.fill), bars.map((p) => p.fill));
    assert.ok(look.length === 9 && look.every((p) => /stroke="#0000ff"/.test(p.rest) && /stroke-dasharray=/.test(p.rest) && /stroke-opacity="0.25"/.test(p.rest)));
    assert.ok(plain.length === 9 && plain.every((p) => !/#212121/.test(p.rest)));
    assert.deepEqual([top.length, count(top, "#ff0000"), hidden.length], [3, 3, 0]);
    // (seen from [-37.5 30], from the side of small y and small x: the bar at larger x is farther, and drawn first)
    const mid = (d: string) => { const n = d.match(/-?[\d.]+/g)!.map(Number).filter((_, k) => k % 2 === 0); return n.reduce((a, b) => a + b) / n.length; };
    assert.equal(order.length, 6);
    assert.ok(Math.min(...order.slice(0, 3).map((p) => mid(p.d))) > Math.min(...order.slice(3).map((p) => mid(p.d))));
  });
});
