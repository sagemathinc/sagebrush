import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// fontname and fontsize (lib/_matlab_fn/graphics_fonts.py), and FontName and FontSize as drawn (lib/_matlab_plot.py).
// The numbers follow from the documented rules: factors 1.1 and 0.9, titles and labels 110% and legends and colorbars
// 90% of the axes' 10 points, 72 points and 2.54 centimeters to the inch; a figure is drawn at 100 pixels to the inch.
function program(text: string, figures = 0) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-fonts-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...(figures ? ["--figures", "figs"] : []), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout, svgs: Array.from({ length: figures }, (_, i) => readFileSync(join(dir, "figs", `figure-${i + 1}.svg`), "utf8")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const lines = (s: string) => s.split("\n").filter((x) => x.trim() !== "");
const SCENE = "p = plot([1 5; 2 7]); a = gca; t = title('T'); x = xlabel('X'); l = legend('u', 'v'); c = colorbar; h = text(1, 2, 'H'); k = xline(1.5); s = @(varargin) cellfun(@(o) o.FontSize, varargin); ";

// each case: statements, then a condition that must be true
function check(cases: string[]) {
  const { out } = program(cases.map((c, i) => {
    const [stmts, cond] = c.split(" :: ");
    return `close all force; f = figure('Visible', 'off'); try, ${SCENE}${stmts}; ok = ${cond}; disp(['${i} ' char('0' + all(ok))]), catch e, disp(['${i} ' e.message]), end`;
  }).join("\n") + "\n");
  assert.deepEqual(lines(out).map((x, i) => `${cases[i]} => ${x}`), cases.map((c, i) => `${c} => ${i} 1`));
}

test("fontname: every text of the figure or object, and back to the default", () => {
  check([
    "fontname('Georgia') :: strcmp(cellfun(@(o) o.FontName, {a t x l c h k a.YLabel l.Title}, 'UniformOutput', false), 'Georgia')",
    "fontname(\"Georgia\") :: strcmp(a.FontName, 'Georgia')",
    "fontname(l, 'Georgia') :: strcmp(l.FontName, 'Georgia') && ~isfield(get(a), 'FontName') && ~isfield(get(t), 'FontName')",
    "fontname([t h], 'Georgia') :: strcmp(t.FontName, 'Georgia') && strcmp(h.FontName, 'Georgia') && ~isfield(get(x), 'FontName')",
    "fontname('Georgia'); fontname(t, 'default') :: ~isfield(get(t), 'FontName') && strcmp(a.FontName, 'Georgia')",
    "fontname(p, 'Georgia') :: ~isfield(get(p), 'FontName') && ~isfield(get(a), 'FontName')",
    "set(f, 'DefaultTextFontName', 'Times'); fontname('Georgia'); fontname('default') :: strcmp(h.FontName, 'Times')",
    "g = figure('Visible', 'off'); b = axes; fontname('Georgia') :: strcmp(b.FontName, 'Georgia') && ~isfield(get(a), 'FontName')",
    "s1 = sgtitle('S'); fontname(f, 'Georgia') :: strcmp(s1.FontName, 'Georgia')",
  ]);
});

test("fontsize: a size in its units, scaled, and back to the default", () => {
  check([
    "fontsize(15, 'points') :: s(a, t, x, l, c, h, k) == 15 & strcmp(h.FontUnits, 'points')",
    "fontsize(int8(2), \"centimeters\") :: s(a, t, h) == 2 & strcmp(t.FontUnits, 'centimeters') & abs(s(l, c, k) - 2*72/2.54) < 1e-12 & isa(a.FontSize, 'double')",
    "fontsize(0.25, 'inches') :: s(a, h) == 0.25 & s(l, c) == 18",
    "fontsize(24, 'pixels') :: s(a, h) == 24 & s(l, k) == 18",
    "fontsize(single(12.5), 'points') :: s(a, l) == 12.5",
    "fontsize('increase') :: abs(s(a, t, x, l, c, h, k) - 1.1*[10 11 11 9 9 10 10]) < 1e-12",
    "fontsize('decrease') :: abs(s(a, t, x, l, c, h, k) - 0.9*[10 11 11 9 9 10 10]) < 1e-12",
    "fontsize(scale=2) :: s(a, t, x, l, c, h, k) == [20 22 22 18 18 20 20]",
    "a.FontSize = 20; fontsize('scale', 0.5) :: s(a, t, x, l, c, h) == [10 11 11 9 9 5]",
    "t.FontSize = 30; fontsize(a, scale=2) :: s(a, t, h) == [20 60 20]",
    "fontsize(5, 'inches'); fontsize(scale=0.5) :: s(a, h) == 2.5 & strcmp(a.FontUnits, 'inches')",
    "fontsize([f a a t], scale=2) :: s(a, t) == [20 22]",
    "fontsize(l, 14, 'points') :: s(l, a, h) == [14 10 10]",
    "u = [a.FontSize t.FontSize l.FontSize h.FontSize]; fontsize(30, 'pixels'); fontsize('default') :: [a.FontSize t.FontSize l.FontSize h.FontSize] == u",
    "set(f, 'DefaultAxesFontSize', 13); fontsize(30, 'points'); fontsize('default') :: a.FontSize == 13",
    "clf; q = tiledlayout(1, 2); a1 = nexttile; a2 = nexttile; title(q, 'Q'); fontsize([a1 a2], 7, 'points'); z = q.Title.FontSize; fontsize(q, 8, 'points') :: z ~= 8 && a1.FontSize == 8 && a2.FontSize == 8 && q.Title.FontSize == 8",
  ]);
});

test("fontname and fontsize: what is refused, with nothing changed", () => {
  const cases = ["fontname()", "fontname('')", "fontname(3)", "fontname({'Georgia'})", "fontname(\"A;B\")", "fontname('Georgia', 1)", "fontname([], 'Georgia')", "fontname(groot, 'Georgia')",
    "fontname(containers.Map, 'Georgia')", "d = axes; delete(d); fontname(d, 'Georgia')", "fontsize()", "fontsize(12)", "fontsize(a)", "fontsize(12, 'ems')", "fontsize(12, 'normalized')", "fontsize(0, 'points')",
    "fontsize(-1, 'points')", "fontsize(NaN, 'points')", "fontsize(Inf, 'points')", "fontsize([12 13], 'points')", "fontsize([], 'points')", "fontsize(1i, 'points')", "fontsize(true, 'points')",
    "fontsize('12', 'points')", "fontsize(scale=0)", "fontsize(scale='2')", "fontsize(scale=1e308)", "fontsize('scale')", "fontsize('bigger')", "fontsize('increase', 2)", "fontsize(12, 'points', 3)", "w = fontsize('increase')"];
  const { out } = program(`f = figure('Visible', 'off'); ${SCENE}\n` + cases.map((c, i) => `try, ${c}; disp('${i} accepted'), catch e, disp(['${i} ' char('0' + (${i === 9} || a.FontSize == 10 && t.FontSize == 10 && ~isfield(get(a), 'FontName') && ~isfield(get(a), 'FontUnits')))]), end`).join("\n") + "\n");
  assert.deepEqual(lines(out), cases.map((_, i) => `${i} 1`));
});

test("FontName and FontSize as drawn", () => {
  const plot = "figure; plot([2 0; 1 2]); title('Tt'); subtitle('Ss'); xlabel('Xx'); ylabel('Yy'); legend('Ll', 'Mm'); text(0.5, 0.5, 'Hh'); yticks([0 2]); c = colorbar; c.Label.String = 'Cc'; sgtitle('Gg'); ";
  const { svgs } = program([
    plot,
    plot + "fontsize(18, 'points'); fontname('Consolas')",
    plot + "fontsize('decrease')",
    plot + "fontsize(20, 'pixels'); title('Tt', 'FontSize', 36)",
    plot + "fontsize(30, 'points'); fontname('Consolas'); fontsize('default'); fontname('default')",
    plot + "set(gca, 'FontSize', 20, 'FontName', 'Consolas')",
    "figure; plot3(1:3, 1:3, 1:3); title('Tt'); xlabel('Xx'); fontsize(18, 'points'); fontname('Consolas')",
  ].join("\n") + "\n", 7);
  // (the size and font of the text t, its own or that of its tspan or group)
  const look = (svg: string, t: string) => {
    const m = [...svg.matchAll(/<text([^>]*)>(?:<tspan([^>]*)>)?([^<]*)/g)].find((x) => x[3] === t);
    assert.ok(m, `${t} is drawn`);
    const size = /font-size="([\d.]+)"/;
    const own = size.test(m[1] + (m[2] ?? "")), group = [...svg.slice(0, m.index).matchAll(/<g font-size[^>]*>/g)].pop()?.[0] ?? "";
    return { size: Number((size.exec(m[2] ?? "") ?? size.exec(m[1]) ?? size.exec(group))![1]), font: /font-family="([^"]*)"/.exec((m[2] ?? "") + (own ? "" : group))?.[1] };
  };
  const all = ["Tt", "Ss", "Xx", "Yy", "Ll", "Mm", "Hh", "Cc", "Gg", "1.0", "2", "0.0"];
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.02, `${what}: ${a}, not ${b}`);
  // (a size set after fontsize(20, 'pixels') is in pixels too)
  for (const t of all) {
    const usual = look(svgs[0], t);
    assert.equal(usual.font, undefined);
    assert.deepEqual(look(svgs[1], t).font, "Consolas", t);
    near(look(svgs[1], t).size, 25, t);
    near(look(svgs[2], t).size, 0.9 * usual.size, t);
    near(look(svgs[3], t).size, t === "Tt" ? 36 : 20, t);
  }
  // (the plot box gives room: the label below it, and what is under its baseline, stay in the picture's 420 pixels)
  assert.ok(Number(/<text x="[\d.]+" y="([\d.]+)"[^>]*>(?:<tspan[^>]*>)?Xx</.exec(svgs[1])![1]) + 0.25 * 25 < 420);
  assert.equal(svgs[4].replace(/sbclip\d+/g, ""), svgs[0].replace(/sbclip\d+/g, ""));
  // (the axes' own: its title and labels at 110%, legend and colorbar at 90%; not a text in it, nor the figure's title)
  for (const [t, points, font] of [["Tt", 22, "Consolas"], ["Xx", 22, "Consolas"], ["1.0", 20, "Consolas"], ["Ll", 18, "Consolas"], ["0.0", 18, "Consolas"], ["Hh", 10, undefined]] as const) {
    near(look(svgs[5], t).size, points * 100 / 72, t);
    assert.equal(look(svgs[5], t).font, font, t);
  }
  assert.deepEqual(look(svgs[5], "Gg"), look(svgs[0], "Gg"));
  for (const t of ["Tt", "Xx", "2"]) assert.deepEqual(look(svgs[6], t), { size: 25, font: "Consolas" });
});

test("fontsize and fontname: the texts of every chart, those of the other y-axis, annotations, polar and map axes", () => {
  const plots: [string, string[]][] = [
    ["yyaxis left; plot(1:3); ylabel('LL'); text(1, 1, 'QQ'); yyaxis right; plot(2:4); ylabel('RR')", ["LL", "QQ", "RR"]],
    ["polarplot(1:2, 1:2); title('TT'); text(1, 1, 'QQ')", ["TT", "QQ", "90°"]], ["geoplot(1:2, 1:2); title('TT'); text(1, 1, 'QQ')", ["TT", "QQ", "Latitude"]],
    ["pareto([3 2 1], {'AA','BB','CC'})", ["AA", "100%"]], ["annotation('textbox', [.1 .1 .3 .3], 'String', 'AA'); annotation('textarrow', [.5 .6], [.5 .6], 'String', 'BB')", ["AA", "BB"]],
    ["plot(1:3); xsecondarylabel('SS')", ["SS", "2.0"]],
  ];
  const { out, svgs } = program(plots.map(([p]) =>
    `figure; ${p}; try, fontsize(gcf, 20, 'points'), fontname(gcf, 'Georgia'), catch e, disp(e.message), end`).join("\n") + "\n", plots.length);
  assert.doesNotMatch(out, /Unrecognized|not supported/);
  plots.forEach(([p, texts], i) => {
    for (const t of texts) {
      const at = [...svgs[i].matchAll(/<text([^>]*)>(?:<tspan([^>]*)>)*([^<]*)/g)].find((m) => m[3] === t);
      assert.ok(at, `${t} of ${p} is drawn`);
      const group = [...svgs[i].slice(0, at.index).matchAll(/<g font-size[^>]*>/g)].pop()?.[0] ?? "";
      const size = Number((/font-size="([\d.]+)"/.exec(at[1]) ?? /font-size="([\d.]+)"/.exec(group))?.[1]);
      // (20 points are 27.78 pixels of a figure drawn at 100 to the inch)
      assert.ok(Math.abs(size - 27.78) < 0.02, `${t} of ${p}: ${size}`);
      assert.match(at[0] + (/font-size/.test(at[1]) ? "" : group), /Georgia/, `${t} of ${p}`);
    }
  });
});

test("fontsize, fontname: both y-axes, a graph's plot and an annotation", () => {
  const { out } = program([
    "yyaxis left; a = ylabel('L'); t = text(1, 1, 'x'); yyaxis right; b = ylabel('R'); fontsize(20, 'points'); disp([a.FontSize b.FontSize t.FontSize])",
    // (GraphPlot's page has NodeFontSize and EdgeFontSize but no FontSize, and fontsize's says that objects without a
    // FontSize property are not affected)
    "clf; g = plot(graph(1, 2)); fontsize(g, 20, 'points'); disp([g.NodeFontSize g.EdgeFontSize])",
    "clf; n = annotation('textbox', 'String', 'q'); fontsize(1, 'inches'); disp([num2str(n.FontSize) n.FontUnits]); fontsize(gcf, 'default'); disp([num2str(n.FontSize) n.FontUnits])",
  ].map((l) => `f = figure('Visible', 'off'); ${l}`).join("\n") + "\n");
  assert.deepEqual(lines(out).map((l) => l.trim().replace(/ +/g, " ")), ["20 20 20", "8 8", "1inches", "10points"]);
});
