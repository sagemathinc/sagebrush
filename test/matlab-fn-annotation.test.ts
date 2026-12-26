import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// annotation (lib/_matlab_fn/graphics_annotation.py): its arguments, its objects' properties, and what is drawn.  The
// rules are those of the documentation's annotation page and its objects' property pages.
const CLI = __dirname + "/../src/cli.js";
/** the program's output without the notes of figures shown, and the SVG it printed to o.svg, if any */
const run = (lines: string[]): { out: string[]; svg: string } => {
  const d = mkdtempSync(join(tmpdir(), "sb-ann-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", cwd: d, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    let svg = "";
    try { svg = readFileSync(join(d, "o.svg"), "utf8"); } catch { /* none printed */ }
    return { out: r.stdout.split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter((l) => l && !/^(Plot: |Saved |\(figures are )/.test(l)), svg };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
const layer = (svg: string) => /<g class="sb-annotations">(.*)<\/g>/s.exec(svg)?.[1] ?? "";
const points = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const paths = (s: string) => [...s.matchAll(/<path d="([^"]*)"/g)].map((m) => points(m[1]!));
const near = (a: number[][], b: number[][]) => {
  assert.equal(a.length, b.length, JSON.stringify(a));
  a.forEach((p, i) => p.forEach((v, j) => assert.ok(Math.abs(v - b[i]![j]!) < 0.02, JSON.stringify([a, b]))));
};

test("annotation: each type's object, its default place, and X, Y, Position and Units in step", () => {
  assert.deepEqual(run([
    "for k = {'line','arrow','doublearrow','textarrow','rectangle','ellipse','textbox'}, a = annotation(k{1}); disp([class(a) ' ' mat2str(a.Position)]), end",
    "a = annotation('line', [0.2 0.7], single([0.5 0.25])); disp(a.Position)",
    "a.X = [0.1; 0.35]; disp(a.Position); a.Position = [0 0.5 0.25 -0.5]; disp([a.X a.Y]); a.X(2) = 0.75; disp(a.Position)",
    // (the default figure is 560 by 420 pixels)
    "b = annotation('rectangle', [0.25 0.5 0.5 0.25]); b.Units = 'inches'; disp(b.Position * 96)",
    "b.Units = 'normalized'; disp(b.Position)",
    "c = annotation('ellipse', 'Units', 'points', 'Position', [0 0 210 63]); c.Units = 'normalized'; disp(c.Position)",
  ]).out, [
    "matlab.graphics.shape.Line [0.3 0.3 0.1 0.1]", "matlab.graphics.shape.Arrow [0.3 0.3 0.1 0.1]",
    "matlab.graphics.shape.DoubleEndArrow [0.3 0.3 0.1 0.1]", "matlab.graphics.shape.TextArrow [0.3 0.3 0.1 0.1]",
    "matlab.graphics.shape.Rectangle [0.3 0.3 0.1 0.1]", "matlab.graphics.shape.Ellipse [0.3 0.3 0.1 0.1]",
    "matlab.graphics.shape.TextBox [0.3 0.3 0.1 0.1]",
    "0.2000 0.5000 0.5000 -0.2500", "0.1000 0.5000 0.2500 -0.2500", "0 0.2500 0.5000 0", "0 0.5000 0.7500 -0.5000",
    "140 210 280 105", "0.2500 0.5000 0.5000 0.2500", "0 0 0.5000 0.2000",
  ]);
});

test("annotation: a text box given a position keeps it, a text arrow's text follows its color until it has its own, a number is %g", () => {
  assert.deepEqual(run([
    "a = annotation('textbox'); b = annotation('textbox', [0 0 0.5 0.5]); c = annotation('textbox', [0 0 0.5 0.5], 'FitBoxToText', true);",
    "disp([a.FitBoxToText ' ' b.FitBoxToText ' ' c.FitBoxToText]); c.Position(1) = 0.25; disp(c.FitBoxToText)",
    "t = annotation('textarrow', 'Color', 'r'); disp(t.TextColor); t.TextColor = 'k'; t.Color = 'b'; disp(t.TextColor)",
    "a.String = 98765432; disp(a.String); a.String = [\"p\" \"q\"]; disp(iscell(a.String)); a.FontUnits = 'inches'; disp(a.FontSize * 72)",
  ]).out, ["on off on", "off", "1 0 0", "0 0 0", "9.87654e+07", "1", "10"]);
});

test("annotation: what it refuses, and a refused call or change leaves nothing behind", () => {
  const tries = ["", "'arc'", "'line',[0 1]", "'line',[0 1 2],[0 1]", "'arrow',[0 NaN],[0 1]", "'line',[0 1i],[0 1]", "'ellipse',[0 0 1]", "'ellipse',[0 0 -1 1]",
    "'line','Color'", "'line','FaceColor','r'", "'rectangle','FaceAlpha',1.5", "'rectangle','Color',[0 0 3]", "'line','LineWidth',0",
    "'arrow','HeadStyle','round'", "'textbox','String','$x$','Interpreter','latex'", "'textbox','String','b^'", "gca,'line'"];
  const { out, svg } = run([
    "figure; axes;", ...tries.map((t) => `try, annotation(${t}); disp('no error'), catch e, disp(e.message), end`),
    "print('o.svg')", "b = annotation('textbox','String','kept');",
    "try, b.String = 'x_{'; catch, end, disp(b.String), try, b.Position(4) = -1; catch, end, disp(b.Position)",
    "b.Interpreter = 'none'; b.String = 'x_{'; disp(b.String)",
  ]);
  assert.equal(out.length, tries.length + 3, out.join("\n"));
  assert.ok(!out.includes("no error"), out.join("\n"));
  assert.match(out[14]!, /'latex' interpreter is not supported/);
  assert.equal(layer(svg), "");
  assert.deepEqual(out.slice(tries.length), ["kept", "0.3000 0.3000 0.1000 0.1000", "x_{"]);
});

test("annotation: the figure's: its container, not among its Children, gone with clf and close, kept by plot", () => {
  assert.deepEqual(run([
    "f = figure; g = figure; a = annotation(f, 'arrow'); disp([isequal(gcf, g) isempty(f.Children)])",
    "b = annotation('line'); plot(1:3); plot(3:5); disp(isvalid(b)); clf; disp([isvalid(a) isvalid(b)]); close(f); disp(isvalid(a)); close all",
  ]).out, ["1 1", "1", "1 0", "0"]);
});

test("annotation: drawn where the figure's fractions say, over axes drawn at their Position", () => {
  const { svg } = run([
    "plot(1:4); p = get(gca, 'Position'); annotation('rectangle', p, 'FaceColor', 'g', 'FaceAlpha', 0.25);",
    "annotation('line', [0.25 0.5], [0 1], 'LineStyle', '--'); annotation('arrow', [0.5 0.5], [0.5 0.75], 'HeadStyle', 'plain', 'HeadLength', 14.4, 'HeadWidth', 7.2);",
    "annotation('rectangle', [0.5 0.5 0.1 0.2], 'Rotation', 90); annotation('line', 'Visible', 'off'); annotation('line', 'Color', 'none'); print('o.svg')",
  ]);
  const box = /data-box="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg)!.slice(1).map(Number) as [number, number, number, number];
  const [rect, line, stem, head, turned, ...more] = paths(layer(svg));
  assert.equal(more.length, 0);
  near(rect!, [[box[0], box[1]], [box[0] + box[2], box[1]], [box[0] + box[2], box[1] + box[3]], [box[0], box[1] + box[3]]]);
  near([box], [[0.13 * 560, 0.075 * 420, 0.775 * 560, 0.815 * 420]]);
  near(line!, [[140, 420], [280, 0]]);
  // (14.4 points are 20 pixels of the picture, at 100 an inch)
  near(stem!, [[280, 210], [280, 125]]);
  near(head!, [[280, 105], [285, 125], [275, 125]]);
  // (counterclockwise about the lower left corner)
  near(turned!, [[196, 210], [196, 154], [280, 154], [280, 210]]);
  assert.match(layer(svg), /fill="#00ff00" fill-opacity="0.25"/);
  assert.match(layer(svg), /stroke-dasharray/);
});

test("annotation: text: wrapped in its box or the box fitted to it, markup carried from line to line, beside, under and at a corner of an arrow's tail", () => {
  const texts = (s: string) => [...s.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>(.*?)<\/text>/g)].map((m) => [m[1], m[2], m[3], m[4]!.replace(/<[^>]*>/g, "")]);
  const box = layer(run(["annotation('textbox', [0.1 0.5 0.2 0.4], 'String', 'one two three four five six <7>'); print('o.svg')"]).svg);
  assert.ok(texts(box).length > 1);
  assert.equal(texts(box).map((t) => t[3]).join(" "), "one two three four five six &lt;7&gt;");
  near(paths(box)[0]!, [[56, 42], [168, 42], [168, 210], [56, 210]]);
  const fit = paths(layer(run(["annotation('textbox', [0.1 0.5 0.5 0.4], 'String', 'ab', 'FitBoxToText', 'on', 'HorizontalAlignment', 'right', 'VerticalAlignment', 'bottom'); print('o.svg')"]).svg))[0]!;
  // (trimmed around the text where it stood: the lower right corner stays)
  near([fit[2]!], [[336, 210]]);
  assert.ok(fit[0]![0]! > 290 && fit[0]![1]! > 170, JSON.stringify(fit));
  const arrows = run([
    "annotation('textarrow', [0.5 0.8], [0.5 0.5], 'String', 'w'); annotation('textarrow', [0.5 0.2], [0.5 0.5], 'String', 'e');",
    "annotation('textarrow', [0.5 0.5], [0.5 0.8], 'String', {'\\bf{}s', 'of'}); annotation('textarrow', [0.5 0.3], [0.5 0.25], 'String', 'ne'); print('o.svg')",
  ]).svg;
  const t = texts(layer(arrows));
  assert.deepEqual(t.map((v) => [v[2], v[3]]), [["end", "w"], ["start", "e"], ["middle", "s"], ["middle", "of"], ["start", "ne"]]);
  assert.ok(Number(t[0]![0]) < 280 && Number(t[1]![0]) > 280 && Number(t[2]![0]) === 280 && Number(t[2]![1]) > 210 && Number(t[4]![1]) < 210, JSON.stringify(t));
  assert.equal([...layer(arrows).matchAll(/<tspan font-weight="bold">/g)].length, 2);
  // (no axes: none are drawn)
  assert.ok(!arrows.includes("sb-panel"));
});
