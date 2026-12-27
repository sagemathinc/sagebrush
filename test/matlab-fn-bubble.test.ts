import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// bubblechart, bubblelim, bubblesize, bubblelegend (lib/_matlab_fn/graphics_bubble.py) and bubblecloud
// (graphics_bubblecloud.py).  The numbers are the documentation's rules worked out by hand, not our own output.
const CLI = __dirname + "/../src/cli.js";
const cli = (args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** the printed lines, trimmed, without the notes of the figures, and the figures' SVGs */
const run = (code: string[]) => {
  const d = mkdtempSync(join(tmpdir(), "sb-bubble-"));
  try {
    const out = cli(["--figures", d, "--matlab"], code.join("\n") + "\n");
    const svgs = readdirSync(d).filter((f) => f.endsWith(".svg"))
      .sort((a, b) => parseInt(a.replace(/\D/g, "")) - parseInt(b.replace(/\D/g, ""))).map((f) => readFileSync(join(d, f), "utf8"));
    const lines = out.split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter((l) => l && !/^(Plot: |Figure with|Saved |\(figures are)/.test(l));
    return { lines, svgs };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const TRY = "function t(f), try, f(); disp('no error'), catch e, disp(e.message), end, end";
/** the radii of the circles in the group with a class */
const radii = (svg: string, cls: string) => {
  const g = new RegExp(`<g class="${cls}".*?</g>`, "s").exec(svg)?.[0] ?? "";
  return [...g.matchAll(/<circle [^>]* r="([^"]*)"/g)].map((m) => Number(m[1]));
};
const near = (a: number[], b: number[]) => {
  assert.equal(a.length, b.length, `${a} | ${b}`);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 0.02, `${a} | ${b}`));
};

test("bubblelim: the sizes of all charts in the axes, kept by 'manual', automatic again with 'auto' and after hold off", () => {
  assert.deepEqual(run([
    "bubblechart([3 1 2], [1 5 2], [7 NaN 4]); disp(bubblelim), disp(bubblelim('mode'))",
    "hold on, bubblechart(1:2, 1:2, [31 5]); disp(bubblelim)",
    "bubblelim('manual'), bubblechart(1, 1, 90); disp(bubblelim), disp(bubblelim('mode'))",
    "bubblelim auto, disp(bubblelim)",
    "bubblelim([2 6]), disp(bubblelim), disp(bubblesize), bubblesize([4 9.5]), disp(bubblesize)",
    "hold off, b = bubblechart(1:2, 1:2, uint8([8; 3])); disp(bubblelim), disp(class(bubblelim)), disp(bubblelim('mode')), disp(bubblesize)",
    "b.SizeData = [1 6]; disp(bubblelim)",
    "a = subplot(1, 2, 1); bubblechart(a, 1:2, 1:2, [3 8]); subplot(1, 2, 2); bubblelim(a, [1 9]); disp(bubblelim(a)), bubblesize(a, [1 2]); disp(bubblesize(a)), disp(bubblesize)",
  ]).lines, ["4 7", "auto", "4 31", "4 31", "manual", "4 90", "2 6", "3 50", "4.0000 9.5000", "3 8", "double", "auto", "3 50", "1 6", "1 9", "1 2", "3 50"]);
});

test("bubblechart: areas linear in the sizes, whole numbers of points; larger sizes drawn as the largest", () => {
  // (d^2 = 10^2 + t (50^2 - 10^2): t = 0, 1/3, 1 give 10, 30 and 50 points; 96/72 pixels a point)
  const px = (d: number) => d * 96 / 72 / 2;
  const { svgs } = run([
    "bubblechart(1:3, 1:3, [1 2 4]); bubblesize([10 50])",
    "figure; bubblechart(1:4, 1:4, [1 2 4 400]); bubblesize([10 50]); bubblelim([1 4])",
    "figure; bubblechart(1:3, 1:3, [1 NaN 4]); bubblesize([10 50]); bubblelegend('S', 'Location', 'eastoutside')",
    // (one size for all; a bubble beyond the axes' limits isn't shown)
    "figure; bubblechart(1:4, 1:4, 5); xlim([1.5 4])",
    // (sizes whose difference is beyond the largest double)
    "figure; bubblechart(1:3, 1:3, [-1.5e308 -0.5e308 1.5e308]); bubblesize([10 50])",
    "figure; bubblechart(1:3, 1:3, 1:3, 'MarkerFaceColor', 'g', 'MarkerEdgeColor', 'none', 'MarkerFaceAlpha', 0.25)",
  ]);
  near(radii(svgs[0], "sb-bubbles"), [px(10), px(30), px(50)]);
  near(radii(svgs[1], "sb-bubbles"), [px(10), px(30), px(50), px(50)]);
  near(radii(svgs[2], "sb-bubbles"), [px(10), px(50)]);
  // (the legend: the largest, the middle size 2.5, whose area is halfway, and the smallest)
  near(radii(svgs[2], "sb-bubblelegend"), [px(50), px(Math.sqrt(1300)), px(10)]);
  assert.match(svgs[2], />S<\/text>.*>4<\/text>.*>2\.5<\/text>.*>1<\/text>/s);
  assert.equal(radii(svgs[3], "sb-bubbles").length, 3);
  near(radii(svgs[4], "sb-bubbles"), [px(10), px(30), px(50)]);
  assert.match(svgs[0], /<g class="sb-bubbles" fill-opacity="0.6" stroke-opacity="1"/);
  assert.match(svgs[5], /<g class="sb-bubbles" fill-opacity="0.25"[^>]*><circle [^>]*fill="#00ff00"\/>/);
});

test("bubblechart: vectors and matrices, a set in each column, colors for bubbles and sets", () => {
  assert.deepEqual(run([
    "b = bubblechart(magic(3), magic(3), 2*magic(3)); disp(numel(b)), disp(b(1).XData), disp(bubblelim)",
    "b = bubblechart(1:2, [1 2; 3 4; 5 6], [7; 8]); disp(numel(b)), disp(b(3).YData), disp(b(3).SizeData)",
    "b = bubblechart([1 2; 3 4], 5:6, [1 2; 3 4]); disp(b(2).XData), disp(b(2).YData)",
    "b = bubblechart(1:2, [1 2; 3 4], [7 8], [1 0 0; 0 0 1]); disp(b(2).CData)",
    "b = bubblechart(1:3, [1; 2; 3], 4:6, 'm'); disp(b.CData), disp(size(b.YData)), disp(b.MarkerFaceAlpha), disp(b.Type)",
    "b = bubblechart(1:3, 1:3, 4:6, [3; 1; 2], 'LineWidth', 2); disp(b.CData'), disp(b.LineWidth), disp(get(gca, 'CLim'))",
    "b = bubblechart(1, 2, 3); hold on, c = bubblechart(1, 2, 3); disp(c.CData), colororder([1 0 0; 0 1 0]), disp(c.CData)",
    "hold off, b = bubblechart([], [], []); disp(isempty(b.XData))",
  ]).lines, ["3", "8 3 4", "2 18", "3", "5 6", "7 8", "2 4", "5 6", "0 0 1", "1 0 1", "3 1", "0.6000", "bubblechart", "3 1 2", "2", "1 3",
    "0.8500 0.3250 0.0980", "0 1 0", "1"]);
});

test("bubble functions: what they refuse", () => {
  const { lines } = run([TRY,
    "t(@() bubblelim)", "bubblechart(1:2, 1:2, [5 5]);", "t(@() bubblelim)", "t(@() bubblelim([3 1]))", "t(@() bubblelim([NaN 1]))", "t(@() bubblelim('x'))",
    "t(@() bubblesize([0 4]))", "t(@() bubblesize([4 4]))", "t(@() bubblesize([1 Inf]))", "t(@() bubblelim(1, 2))",
    "t(@() bubblechart(1, 2))", "t(@() bubblechart(1:3, 1:3, 1:2))", "t(@() bubblechart(1:3, 1:3, [1 2 Inf]))", "t(@() bubblechart(1:3, 1:3, [1 2 3i]))",
    "t(@() bubblechart(1:3, 1:3, 1:3, [1 2]))", "t(@() bubblechart({1}, 1, 1))", "t(@() bubblelegend('a', 'Style', 'round'))", "t(@() bubblelegend('a', 'NumBubbles', 4))",
    "lg = bubblelegend; t(@() lg.Location)", "t(@() bubblecloud([1 -2]))", "t(@() bubblecloud([1 2; 3 4]))", "t(@() bubblecloud([1 2], {'a'}))", "t(@() bubblecloud([1 2], {'a', 'b'}, true))",
  ]);
  const want = [/no bubbles/, /all have one size/, /increasing/, /increasing/, /'auto', 'manual' or 'mode'/, /positive/, /increasing/, /infinite/, /Too many input/,
    /Not enough input/, /same length/, /Infinite/, /real/, /colors must be/, /cell values/, /Style must be/, /2 or 3/, /doesn't give its default/,
    /negative/, /vector/, /labels must be as many/, /groups must be as many/];
  assert.equal(lines.length, want.length, lines.join("\n"));
  want.forEach((w, i) => assert.match(lines[i], w));
});

test("bubblelegend: one for an axes, its properties, and gone with the plot", () => {
  const { lines, svgs } = run([
    "bubblechart(1:3, 1:3, [2 5 8]); a = bubblelegend({'two', 'lines'}, 'NumBubbles', 2, 'LimitLabels', {'few', 'many'});",
    "disp(a.Title.String), disp(a.NumBubbles), disp(a.Style), disp(a.BubbleSizeOrder), disp(a.Box)",
    "b = bubblelegend('New', 'Location', 'west'); disp(a == b), disp(a.Title.String), disp(a.NumBubbles), disp(a.Location)",
    "a.Position = [0.2 0.2 0.3 0.3]; disp(a.Location), a.Title.String = 'Kept'; legend('L')",
    "figure; bubblechart(1:3, 1:3, 1:3); c = bubblelegend; plot(1:3); disp(isvalid(c))",
  ]);
  assert.deepEqual(lines, ["{'two'} {'lines'}", "2", "vertical", "descending", "on", "1", "New", "2", "west", "none", "0"]);
  assert.match(svgs[0], /<g class="sb-bubblelegend">.*>Kept<.*>many<.*>few</s);
  assert.doesNotMatch(svgs[1], /sb-bubblelegend/);
});

test("bubblecloud: a chart in the axes' place, its properties, groups and picture", () => {
  const { lines, svgs } = run([TRY,
    "b = bubblecloud([4 0 1 NaN 9 Inf], [\"p\" \"q\" \"r\" \"s\" \"t\" \"u\"], [true false false true true true]); b.LegendTitle = 'Kind'; title('Top')",
    "disp(b.LegendVisible), disp(b.FaceAlpha), disp(b.MaxDisplayBubbles), disp(b.Title), disp(b.LabelData{3}), disp(gca == b), disp(ishold)",
    "t(@() hold('on')), t(@() xlabel('x')), t(@() text(1, 1, 'x')), t(@() legend('x')), t(@() bubblelim), t(@() b.EdgeColor)",
    "figure; plot(1:3); hold on; t(@() bubblecloud(1:3)), hold off, c = bubblecloud(1:3); disp(c.LegendVisible), d = bubblecloud(4:6); disp(isvalid(c)), plot(1:3), hold on, plot(3:-1:1)",
    "figure; subplot(1, 2, 1); bubblecloud([5 3], {'a', 'b'}, {'y', 'x'}, 'FaceColor', 'r'); subplot(1, 2, 2); plot(1:3)",
    "figure; bubblecloud([5 3 4], 'MaxDisplayBubbles', 2);",
  ]);
  assert.deepEqual(lines.slice(0, 7), ["on", "0.6000", "1000", "Top", "r", "1", "0"]);
  [/hold/, /XLabel/, /combined/, /legend/, /bubblelim/, /EdgeColor/, /hold is on/].forEach((w, i) => assert.match(lines[7 + i], w));
  assert.deepEqual(lines.slice(14), ["off", "0"]);
  // (areas proportional to the values: radii as 2 : 1 : 3; then the legend's two)
  const r = radii(svgs[0], "sb-bubblecloud");
  assert.equal(r.length, 5);
  near(r.slice(0, 3).map((x) => x / r[0]), [1, 3, 2].map((x) => x / 1));
  assert.match(svgs[0], />Kind<.*>false<.*>true</s);
  assert.doesNotMatch(svgs[1], /sb-bubblecloud/);
  assert.match(svgs[2], /sb-bubblecloud/);
  assert.equal(radii(svgs[3], "sb-bubblecloud").length, 2);
});

test("bubblecloud: circles touch and don't overlap; categorical groups in the order of their categories", () => {
  assert.equal(cli(["-c", [
    "import _matlab as m, _matlab_plot, math, random",
    "import _matlab_fn.graphics_bubblecloud as b",
    "random.seed(11)",
    "bad = 0",
    "for n in (1, 2, 3, 4, 7, 30, 90) * 4:",
    "    v = [random.choice([1, 1, 7, random.random(), random.random() ** 8 * 900 + 1e-9]) for _ in range(n)]",
    "    k = random.choice([1, 3])",
    "    sets = b.layout([v[i::k] for i in range(k)])",
    "    for g, w in zip(sets, [v[i::k] for i in range(k)]):",
    // (each but one alone touches another of its group; radii as the square roots of the values)
    "        for i, p in enumerate(g):",
    "            gaps = [math.hypot(p[0] - q[0], p[1] - q[1]) - p[2] - q[2] for j, q in enumerate(g) if j != i]",
    "            if gaps and abs(min(gaps)) > 1e-7: bad += 1",
    "            if w[i] > 1e-3 and abs(p[2] / g[0][2] / math.sqrt(w[i] / w[0]) - 1) > 1e-9 and w[0] > 1e-3: bad += 1",
    "    c = [p for g in sets for p in g]",
    "    bad += len(c) != n or any(math.hypot(p[0] - q[0], p[1] - q[1]) < (p[2] + q[2]) * (1 - 1e-8) for i, p in enumerate(c) for q in c[:i])",
    "print(bad)",
    // (a class with what MATLAB documents of categorical: cellstr and categories)
    "class C(m.ValueObj):",
    "    mclass, shape = 'categorical', (1, 3)",
    "cell = lambda t: m.Cell([m.Char(s) for s in t], (1, len(t)))",
    "m._B['cellstr'] = m.Builtin(lambda n, v: cell(['lo', 'hi', 'lo']), 'cellstr')",
    "m._B['categories'] = m.Builtin(lambda n, v: cell(['lo', 'mid', 'hi']), 'categories')",
    "print(b._groups(C()))",
  ].join("\n")]), "0\n(['lo', 'hi'], [0, 1, 0])\n");
});

test("the bubble functions' catalog examples print what they say", () => {
  const entries = JSON.parse(readFileSync(join(__dirname, "..", "..", "catalog", "matlab", "bubble.json"), "utf8"));
  const mark = (s: string) => s.split("\n").filter((l) => !/^(Plot: |Figure with|Saved |\(figures are)/.test(l)).join("\n");
  const codes = entries.flatMap((e: { examples: { code: string; expected: string }[] }) => e.examples);
  const all = codes.map((c: { code: string }) => `figure\n${c.code}\nfprintf('@@\\n')`).join("\n");
  assert.deepEqual(mark(cli(["--matlab"], all + "\n")).split("@@\n").slice(0, codes.length), codes.map((c: { expected: string }) => c.expected));
});
