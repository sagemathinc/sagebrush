import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// piechart and donutchart (lib/_matlab_fn/graphics_piechart.py): the numbers are those of the pages' rules, data/sum(data)
// or the data where the sum is below 1, worked out by hand.
const cli = join(__dirname, "..", "src", "cli.js");

function run(args: string[], cwd?: string) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

/** each row's output, on one line with single spaces: programs run in one process, the figures closed between them */
function rows(cases: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-pie-"));
  try {
    const text = cases.map(([code]) => `try\n${code}\ncatch e, disp(e.message), end\ndisp('===='), close all force, clear\n`).join("");
    writeFileSync(join(dir, "main.m"), text);
    const got = run(["--matlab", "main.m"], dir).split("====\n").map((t) => t.trim().replace(/\s+/g, " "));
    assert.deepEqual(cases.map(([code], k) => [code, got[k]]), cases);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** programs' figures as SVG texts */
function svgs(...codes: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-pie-"));
  try {
    run(["--matlab", "-c", codes.map((c, i) => `figure('Visible', 'off'); ${c}; print('p${i}.svg');`).join("\n")], dir);
    return codes.map((_, i) => readFileSync(join(dir, `p${i}.svg`), "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const show = (what: string) => `fprintf('%s|', ${what})`;

test("piechart: proportions, names and labels", () => {
  rows([
    [`p = piechart([4 3 5]); disp(p.Proportions), ${show("p.Labels")}, ${show("p.Names")}`, "0.3333 0.2500 0.4167 33.3%|25%|41.7%|data1|data2|data3|"],
    [`p = piechart([0.5 0.125]); disp(p.Proportions), ${show("p.Labels")}`, "0.5000 0.1250 50%|12.5%|"],
    [`p = piechart(int8([100 100 50])); disp(p.Proportions), disp(class(p.Data))`, "0.4000 0.4000 0.2000 int8"],
    [`p = piechart(single([1; 3])); disp(p.Proportions')`, "0.2500 0.7500"],
    [`p = piechart([0 4], {'no', 'yes'}); ${show("p.Labels")}`, "no (0%)|yes (100%)|"],
    [`p = piechart([1 799]); ${show("p.Labels")}`, "0.125%|99.9%|"],
    [`p = piechart([1 1], [7 8]); ${show("p.Names")}`, "7|8|"],
    [`p = piechart([1 1], datetime(2021, 3, 4:5)); ${show("p.Names")}`, "04-Mar-2021|05-Mar-2021|"],
    [`p = piechart([1 4]); p.Names = ["u" "v"]; ${show("p.Labels")}, disp(p.NamesMode)`, "u (20%)|v (80%)|manual"],
    [`p = piechart([1 4], ["u" "v"]); s = ["namedata" "name" "data" "percent" "none"]; for k = 1:5, p.LabelStyle = s(k); ${show("p.Labels")}, end`,
      "u (1)|v (4)|u|v|1|4|20%|80%|||"],
    [`p = piechart([1 4]); p.Labels = ["one" "four"]; p.LabelStyle = "data"; ${show("p.Labels")}, disp(p.LabelsMode), p.LabelsMode = "auto"; ${show("p.Labels")}`,
      "one|four|manual 1|4|"],
    [`p = piechart([true false true true]); ${show("p.Labels")}, disp(p.CategoryCounts)`, "false (25%)|true (75%)| 1 3"],
    ["piechart(gcf, [1 2]); disp(class(gca)), p = donutchart([1 2]); disp(class(p))", "matlab.graphics.chart.PieChart matlab.graphics.chart.DonutChart"],
  ]);
});

test("piechart: the order of the slices and Others", () => {
  const p = (more: string) => `p = piechart([4 7 1 7 6], ["a" "b" "c" "d" "e"]${more}); ${show("p.WedgeDisplayNames")}, disp(p.WedgeDisplayData)`;
  rows([
    [p(""), "a|b|c|d|e| 4 7 1 7 6"],
    [p(', DisplayOrder="descend"'), "b|d|e|a|c| 7 7 6 4 1"],
    [p(', DisplayOrder="ascend"'), "c|a|e|b|d| 1 4 6 7 7"],
    [p(', DisplayOrder="descend", NumDisplayWedges=2'), "b|d|Others| 7 7 11"],
    [p(", NumDisplayWedges=3"), "a|b|c|Others| 4 7 1 13"],
    [p(", NumDisplayWedges=5"), "a|b|c|d|e| 4 7 1 7 6"],
  ]);
});

test("piechart: what is refused changes nothing", () => {
  const no = (call: string, message: string): [string, string] => [call, message];
  rows([
    no("piechart([1 -1])", "piechart of negative, infinite or NaN values is not supported in Sagebrush: its documentation gives them no slice."),
    no("piechart([1 NaN])", "piechart of negative, infinite or NaN values is not supported in Sagebrush: its documentation gives them no slice."),
    no("piechart([])", "piechart of empty data is not supported in Sagebrush."),
    no("piechart(eye(2))", "piechart: the data must be a vector."),
    no("piechart([1 2i])", "piechart: the data must be real and not sparse."),
    no("donutchart('ab')", "donutchart: the data must be a numeric, logical or categorical vector, not char."),
    no('piechart([1 2], "a")', "piechart: there must be as many names as values (2, not 1)."),
    no("piechart([1 2], InnerRadius=0.5)", "Unrecognized property 'InnerRadius' for class 'matlab.graphics.chart.PieChart'."),
    no('piechart([1.5 2], LabelStyle="data")', 'LabelStyle "data" is supported in Sagebrush only for whole numbers: how MATLAB writes others is not documented. Set Labels instead.'),
    no("plot(1:3); a = gca; try, piechart([1 -1]), catch, end, disp(isequal(a, gca))", "1"),
    no("p = piechart(1:3); try, set(p, 'StartAngle', NaN), catch e, disp(e.message), end, disp(p.StartAngle)", "StartAngle must be a number of degrees. 0"),
    no("p = piechart(1:3); try, p.Proportions = 1; catch e, disp(e.message), end", "Unable to set the 'Proportions' property of class 'PieChart' because it is read-only."),
    no("p = piechart(1:3); try, p.Names = [\"a\" \"\\zz\" \"b\"]; catch, end, fprintf('%s|', p.Names)", "data1|data2|data3|"),
  ]);
});

test("piechart: its place among axes, other plots, hold and an axes' functions", () => {
  rows([
    ["subplot(1, 2, 2); p = piechart([1 2]); disp(isequal(gca, p)), disp(isequal(subplot(1, 2, 2), p))", "1 1"],
    ["p = piechart([1 2]); plot(1:3); disp([isvalid(p) numel(get(gcf, 'Children'))]), disp(class(gca))", "0 1 matlab.graphics.axis.Axes"],
    ["p = piechart([1 2]); n = hist([1 1 2], 2); disp([isvalid(p) n])", "1 2 1"],
    ["p = piechart([1 2]); try, plot(p, 1:3), catch e, disp(e.message), end, disp(isvalid(p))", "plot can't draw in a piechart: it cannot be combined with other graphics. 1"],
    ["piechart([1 2]); hold on", "hold does not work with a piechart: it is a chart of its own, without an axes to change or add to."],
    ["plot(1:2); hold on; donutchart(1:2)", "donutchart can't be added to an axes with hold on: it cannot be combined with other graphics."],
    ["piechart([1 2]); xlim", "xlim does not work with a piechart: it is a chart of its own, without an axes to change or add to."],
    ["p = piechart([1 2]); figure; plot(1:2); xlim([0 5]); disp(xlim)", "0 5"],
    ["tiledlayout(1, 2); nexttile; p = piechart([1 2]); title('T'); nexttile; q = donutchart([1 2]); disp([isvalid(p) isvalid(q)]), disp(p.Title)", "1 1 T"],
    ["t = tiledlayout(2, 1); p = piechart(t, [1 2]); disp(isequal(p.Parent, t))", "1"],
  ]);
});

test("colororder: named palettes, reef's numbers as orderedcolors' page prints them, on a chart and an axes", () => {
  const reef = "0.8660 0.3290 0 0.3290 0.7130 1.0000 0.0660 0.4430 0.7450 0.9960 0.5640 0.2620 0.4540 0.9210 0.8540 0 0.6390 0.6390";
  rows([
    ["p = piechart([1 2]); colororder reef, disp(p.ColorOrder)", reef],
    ["plot(1:2); colororder(gca, 'reef'); disp(colororder)", reef],
    ["colororder sail; p = piechart([1 2]); disp(size(p.ColorOrder))", "5 3"],
    ["plot(1:2); a = colororder; colororder default; disp(isequal(a, colororder))", "1"],
  ]);
});

/** the filled shapes of a picture as [points, fill], and its texts */
function parts(s: string) {
  const fills = [...s.matchAll(/<(?:path|polygon)[^>]*>/g)].map((m) => m[0]).filter((t) => /fill="#(?!f{6})[0-9a-f]{6}"/.test(t));
  return { fills, texts: [...s.matchAll(/<text[^>]*>(.*?)<\/text>/gs)].map((m) => m[1].replace(/<[^>]*>/g, "")) };
}

test("piechart and donutchart: the picture", () => {
  const [a, b] = svgs('piechart([1 1 2], ["p" "q" "r"], FaceColor="flat"); colororder([1 0 0; 0 1 0; 0 0 1]); title("Top")',
    'donutchart([1 0 2], ["p" "q" "r"], DisplayOrder="descend", CenterLabel=["mid" "dle"], LabelStyle="name"); colororder([1 0 0; 0 1 0; 0 0 1])').map(parts);
  assert.deepEqual(a.fills.map((t) => /fill="(#\w+)"/.exec(t)![1]), ["#ff0000", "#00ff00", "#0000ff"]);
  for (const t of ["p (25%)", "q (25%)", "r (50%)", "Top"]) assert.ok(a.texts.includes(t), t);
  // (the colors follow the order shown; the center label is in the picture; no slice for a zero)
  assert.deepEqual(b.fills.map((t) => /fill="(#\w+)"/.exec(t)![1]), ["#ff0000", "#00ff00"]);
  assert.ok(b.texts.join("|").includes("mid") && b.texts.includes("r"));
});

test("piechart: where the slices are: clockwise from 12 o'clock, StartAngle, Direction, a partial pie", () => {
  // (the corners of the first slice's outline, from the chart's own parts: center, or start and end of its arc)
  const out = run(["-c", [
    "import _matlab as m, _matlab_plot as p",
    "for more in ([], [m.Char('StartAngle'), -90.0, m.Char('Direction'), m.Char('counterclockwise')]):",
    "    c = m._B['piechart'].call(1, [m.np.array([[0.25], [0.125]])] + more)",
    "    for x in [x for x in c.children if isinstance(x, p.Patch)]:",
    "        xs, ys = p._vec(x.props['XData']), p._vec(x.props['YData'])",
    "        print([(round(xs[i], 4) + 0.0, round(ys[i], 4) + 0.0) for i in (0, -2, -1)])",
    "p._state['figs'] = []",
  ].join("\n")]);
  assert.equal(out, "[(0.0, 1.0), (1.0, 0.0), (0.0, 0.0)]\n[(1.0, 0.0), (0.7071, -0.7071), (0.0, 0.0)]\n"
    + "[(-1.0, 0.0), (0.0, -1.0), (0.0, 0.0)]\n[(0.0, -1.0), (0.7071, -0.7071), (0.0, 0.0)]\n");
});

test("piechart: categorical data with undefined values, and a table's variables", () => {
  assert.equal(run([join(__dirname, "..", "..", "test", "matlab_piechart_cases.py")]), [
    "WedgeDisplayNames ['c', 'b', 'a', 'Others']",
    "WedgeDisplayData [1.0, 3.0, 2.0, 2.0]",
    "Proportions [0.125, 0.375, 0.25]",
    "CategoryCounts [1.0, 3.0, 2.0]",
    "['c (12.5%)', 'b (37.5%)', 'a (25%)', 'Others (25%)']",
    "WedgeDisplayNames ['c', 'b', 'a']",
    "WedgeDisplayData [1.0, 3.0, 2.0]",
    "Proportions [0.166667, 0.5, 0.333333]",
    "CategoryCounts [1.0, 3.0, 2.0]",
    "['c (16.7%)', 'b (50%)', 'a (33.3%)']",
    "{1}",
    "ExplodedWedges",
    "Names can't be changed",
    "piechart",
    "['x (12.5%)', 'y (25%)', 'x (62.5%)'] auto",
    "Names can't be changed",
    "['12.5%', '25%', '62.5%'] 1.0",
    "piechart",
    "piechart",
    "",
  ].join("\n"));
});
