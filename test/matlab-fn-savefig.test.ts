import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// savefig, openfig, orient, hgexport and copygraphics (lib/_matlab_fn/graphics_savefig.py), and a figure's paper properties
// (_paper.py).  Expected values: the public pages' rules, worked out by hand (a page of 8.5 by 11 inches, a margin of 0.25).
const CLI = __dirname + "/../src/cli.js";

function run(code: string[], files: Record<string, string> = {}): { out: string; read: (name: string) => string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "savefig-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, "prog.m"), [...code, "close all", "function t(f)", "try, f(); disp('no error'), catch e, disp(e.message), end", "end"].join("\n") + "\n");
  const r = spawnSync(process.execPath, [CLI, "--matlab", "prog.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { out: r.stdout, read: (name) => readFileSync(join(dir, name), "latin1"), done: () => rmSync(dir, { recursive: true }) };
}
// (each picture numbers its clip paths on from the last)
const picture = (svg: string) => svg.replace(/sbclip\d+/g, "clip");

test("savefig and openfig: a figure opened again draws the same picture, and its data are its own", () => {
  const plots = [
    "surf(peaks(8)); colorbar; colormap(hot); title('\\beta_1')",
    "subplot(2,1,1); plot(1:4, 'g--s'); hold on; plot([3 NaN 1]); legend('up', 'down'); subplot(2,1,2); bar([2 5; 4 1], 'stacked')",
    "t = tiledlayout(2,1); title(t, 'Both'); nexttile; scatter(1:3, [2 9 4], 30, [1 2 3], 'filled'); nexttile; imagesc([1 2; 3 4]); axis image",
    "contourf(peaks(9)); hold on; errorbar(2:4, [3 5 4], [1 1 2]); xline(5, '--', 'five'); text(2, 2, 'here'); sgtitle('Top')",
    "histogram([1 2 2 3], 0.5:3.5); hold on; patch([0 2 2], [0 0 1], 'c'); quiver(1, 1, 1, 0.5); area([1 2 1]); stem(1:2); legend",
  ];
  const r = run(plots.flatMap((p, k) => [`figure; ${p};`, `saveas(gcf, 'a${k}.svg'); savefig('p${k}'); close; f = openfig('p${k}.fig'); saveas(f, 'b${k}.svg'); close(f)`]));
  plots.forEach((p, k) => assert.equal(picture(r.read(`b${k}.svg`)), picture(r.read(`a${k}.svg`)), p));
  r.done();
});

test("savefig and openfig: several figures, properties, UserData, linked axes, visibility, 'reuse'", () => {
  const r = run([
    "f = figure('Name', 'first', 'Visible', 'off'); g = figure('Name', 'second');",
    "a = subplot(1,2,1); plot(1:3); b = subplot(1,2,2); plot(1:7); linkaxes([a b], 'x');",
    "g.UserData = {int8(-3), \"s\", 'ch', struct('q', {1, [NaN Inf]}), a, 2-1i, single(0.5), true, []};",
    "savefig([f g], 'two', '-v7.3'); close(g); h = openfig('two');",
    "fprintf('%d ', numel(h), f.Number, h(1).Number, h(2).Number); disp([h(1).Name ' ' h(2).Name]); disp([h(1).Visible ' ' h(2).Visible])",
    "disp(gcf == h(2)); u = h(2).UserData; disp(isequaln(u([1:4 6:9]), {int8(-3), \"s\", 'ch', struct('q', {1, [NaN Inf]}), 2-1i, single(0.5), true, []}))",
    "p = u{5}.Parent; disp(p.Name); disp(class(u{1}))",
    "ax = findobj(h(2), 'Type', 'axes'); xlim(ax(1), [2 5]); disp(xlim(ax(2)))",
    "k = openfig('two', 'reuse', 'visible'); disp([num2str(isequal(k, h)) ' ' k(1).Visible]); n = openfig('two.fig', 'new', 'invisible'); disp([num2str(isequal(n, h)) ' ' n(2).Visible])",
    "close(k); m = openfig('two', 'reuse'); disp(isequal(m, n)); close(n); m = openfig('two', 'reuse'); disp(numel(m))",
  ]);
  // (f, number 1, stays open; the closed second figure's 2 is free again)
  assert.equal(r.out, "2 1 2 3 first second\noff on\n   1\n   1\nsecond\nint8\n     2     5\n1 on\n0 off\n   1\n     2\n");
  r.done();
});

test("savefig and openfig: what is refused, in words; a file runs nothing", () => {
  const magic = "Sagebrush figure file, version 1\n";
  const one = (attrs: string, cls = "Figure", mod = "_matlab_plot") =>
    magic + `{"figures":[0],"objects":[{"class":"${cls}","module":"${mod}","attrs":${attrs}}],"links":[]}`;
  const r = run([
    "f = figure; plot(1:2);",
    "f.UserData = @sin; t(@() savefig(f, 'x')); f.UserData = figure; t(@() savefig(f, 'x')); f.UserData = sparse(2); t(@() savefig(f, 'x')); f.UserData = [];",
    "t(@() savefig(f, 'x.png')); t(@() savefig(gca, 'x')); t(@() savefig(f, 'x', '-v4')); t(@() savefig(f, 'none/x')); disp(isfile('x.fig'))",
    "t(@() openfig('x')); t(@() openfig('x', 'old'));",
    "t(@() openfig('m')); t(@() openfig('text')); t(@() openfig('cut')); t(@() openfig('os')); t(@() openfig('dunder')); t(@() openfig('method'));",
    "t(@() copygraphics(gca, ContentType=\"image\"));",
  ], {
    "m.fig": "MATLAB 5.0 MAT-file", "text.fig": "hello", "cut.fig": magic + '{"figures":[0', "os.fig": one("{}", "system", "os"),
    "dunder.fig": one('{"__class__":1}'), "method.fig": one('{"delete":1}'),
  });
  assert.deepEqual(r.out.trimEnd().split("\n"), [
    "savefig: the UserData of a figure is a function handle, which is not supported in figure files.",
    "savefig: the UserData of a figure refers to a graphics object outside the figures being saved, which is not supported.",
    "savefig: the UserData of a figure is a sparse matrix, which is not supported in figure files.",
    "savefig writes .fig files only: 'x.png' has another extension.",
    "savefig: the first argument must be a figure or an array of figures.",
    "savefig: the version is '-v7.3', '-v7' or '-v6', after a figure and a file name.",
    "savefig: can't write none/x.fig: No such file or directory.",
    "   0",
    "openfig: there is no figure file 'x'.",
    "openfig: the options are 'new' or 'reuse', and 'visible' or 'invisible'.",
    "openfig: m was saved by MATLAB. Reading MATLAB's own FIG-files is not supported: Sagebrush opens those its savefig wrote.",
    "openfig: text is not a figure file of this version of Sagebrush.",
    "openfig: cut is damaged.",
    "openfig: os can't be opened: it holds an object of a kind this version doesn't have.",
    "openfig: dunder can't be opened: an object has an unknown part.",
    "openfig: method can't be opened: an object has an unknown part.",
    "copygraphics is not supported in Sagebrush: a program here can't reach the clipboard, so nothing was copied. saveas(gcf, 'picture.svg') writes the figure to a file.",
  ]);
  r.done();
});

test("orient and the paper properties: positions in every unit, manual and automatic", () => {
  const r = run([
    "f = figure('Position', [1 1 480 384]); p = @() fprintf('%g ', f.PaperPosition, f.PaperSize);",
    "disp(orient); p(); disp(f.PaperPositionMode); orient landscape; disp(orient(f)); p(); disp(f.PaperPositionMode)",
    "f.PaperPositionMode = 'manual'; f.Position(3) = 960; p(); disp(' '); orient(f, 'landscape'); p(); disp(orient); orient(f, 'portrait'); p(); disp(orient); orient(f, 'tall'); p(); disp(orient)",
    // (another type than the default: portrait keeps the position, or turns that of a landscape page)
    "f.PaperType = 'tabloid'; f.PaperPosition = [1 2 3 4]; orient(f, 'portrait'); p(); f.PaperOrientation = 'landscape'; orient(f, 'portrait'); p(); disp(' ')",
    "f.PaperUnits = 'centimeters'; f.PaperSize = [21 29.7]; disp(f.PaperType); p(); f.PaperSize = [20 20]; disp(f.PaperType); f.PaperPosition = [1 2 3 4]; p(); disp(' ')",
    "f.PaperUnits = 'points'; f.PaperType = 'usletter'; f.PaperPosition = [72 36 144 288]; p(); f.PaperUnits = 'normalized'; f.PaperPosition = [0 0.5 1 0.5]; f.PaperUnits = 'inches'; p(); disp(' ')",
    "f.PaperUnits = 'normalized'; t(@() set(f, 'PaperSize', [1 1])); t(@() orient(f, 'up')); t(@() set(f, 'PaperPosition', [0 0 NaN 1])); t(@() set(f, 'PaperOrientation', 'tall'))",
  ]);
  assert.deepEqual(r.out.trimEnd().split("\n").map((l) => l.trimEnd()), [
    "portrait", "1.75 3.5 5 4 8.5 11 auto", "landscape", "3 2.25 5 4 11 8.5 auto",
    "3 2.25 5 4 11 8.5", "0.25 0.25 10.5 8 11 8.5 landscape", "0.25 2.5 8 6 8.5 11 portrait", "0.25 0.25 8 10.5 8.5 11 tall",
    "1 2 3 4 11 17 2 1 4 3 11 17",
    "a4", "5.08 2.54 10.16 7.62 21 29.7 <custom>", "1 2 3 4 20 20",
    "72 36 144 288 612 792 0 5.5 8.5 5.5 8.5 11",
    "PaperSize can't be set while PaperUnits is 'normalized'.", "orient: the orientation must be 'portrait', 'landscape' or 'tall'.",
    "PaperPosition must be 4 finite numbers, the width and height positive.", "PaperOrientation must be one of 'portrait', 'landscape'.",
  ]);
  r.done();
});

test("reset and clf reset keep PaperPosition and PaperUnits, as clf's page says, and nothing else of the page", () => {
  const r = run([
    "p = @(f) fprintf('%g %g %g %g %s %s, %g %g %s %s\\n', f.PaperPosition, f.PaperPositionMode, f.PaperUnits, f.PaperSize, f.PaperType, f.PaperOrientation);",
    "f = figure('Position', [1 1 480 384]); f.PaperSize = [5 7]; f.PaperPosition = [1 2 3 4]; reset(f); p(f)",
    "f.PaperUnits = 'centimeters'; f.PaperOrientation = 'landscape'; f.PaperPosition = [2.54 0 5.08 2.54]; clf(f, 'reset'); f.PaperUnits = 'inches'; p(f)",
    // (a part of the page stays that part, whatever the page's size; automatic stays automatic)
    "f.PaperUnits = 'normalized'; f.PaperPosition = [0 0.5 1 0.5]; f.PaperType = 'tabloid'; p(f); f.PaperOrientation = 'landscape'; p(f); reset(f); p(f)",
    "f.PaperUnits = 'inches'; p(f); f.PaperPositionMode = 'auto'; f.PaperType = 'tabloid'; reset(f); p(f)",
  ]);
  assert.deepEqual(r.out.trimEnd().split("\n"), ["1 2 3 4 manual inches, 8.5 11 usletter portrait", "1 0 2 1 manual inches, 8.5 11 usletter portrait",
    "0 0.5 1 0.5 manual normalized, 1 1 tabloid portrait", "0 0.5 1 0.5 manual normalized, 1 1 tabloid landscape",
    "0 0.5 1 0.5 manual normalized, 1 1 usletter portrait", "0 5.5 8.5 5.5 manual inches, 8.5 11 usletter portrait",
    "1.75 3.5 5 4 auto inches, 8.5 11 usletter portrait"]);
  r.done();
});

test("hgexport: an EPS file whose image is the figure's picture", () => {
  const r = run([
    "f = figure('Position', [1 1 200 100], 'Color', [0 0 1]); axes('Position', [0.5 0 0.5 1], 'Visible', 'off'); patch([0 1 1 0], [0 0 1 1], 'r', 'EdgeColor', 'none'); axis([0 1 0 1]);",
    "hgexport(f, 'x.eps'); t(@() hgexport(f, '-clipboard')); t(@() hgexport(f, 'x.pdf')); t(@() hgexport(1, 'x.eps'))",
  ]);
  assert.deepEqual(r.out.trimEnd().split("\n"), ["hgexport: copying to the clipboard is not supported in Sagebrush.",
    "hgexport writes EPS files: names without the extension .eps are not supported.", "hgexport: the first argument must be a figure."]);
  const eps = r.read("x.eps");
  // (200 by 100 pixels at 96 to the inch: 150 by 75 points)
  assert.ok(eps.startsWith("%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 150 75\n"));
  const [, W, H] = /\n(\d+) (\d+) 8 \[/.exec(eps)!.map(Number);
  assert.deepEqual([W, H], [600, 300]);
  const data = Buffer.from(eps.split("\npicture\n")[1].split(">")[0].replace(/\n/g, ""), "hex");
  // RunLengthDecode: a length under 128 copies that many bytes and one, over 128 repeats the next byte 257 - n times
  const out: number[] = [];
  let i = 0;
  for (; data[i] !== 128; ) {
    const n = data[i];
    if (n < 128) { for (let k = 0; k <= n; k++) out.push(data[i + 1 + k]); i += n + 2; }
    else { for (let k = 0; k < 257 - n; k++) out.push(data[i + 1]); i += 2; }
  }
  assert.equal(i, data.length - 1);
  assert.equal(out.length, W * H * 3);
  const at = (x: number, y: number) => [0, 1, 2].map((c) => out[(3 * y + c) * W + x]);
  assert.deepEqual([at(100, 150), at(450, 150)], [[0, 0, 255], [255, 0, 0]]);
  r.done();
});

test("in a LaTeX run savefig and hgexport write nothing", () => {
  const code = ["import _matlab as m, _matlab_plot as p", "m._latex[0] = True", "for n, a in (('savefig', [m.Char('x')]), ('hgexport', [p.gcf(), m.Char('x.eps')])):",
    "    try: m._B[n].call(0, a)", "    except m.MatlabError as e: print(e)"].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 120000 });
  const says = (n: string) => `${n} writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.\n`;
  assert.equal(r.stdout, says("savefig") + says("hgexport"), r.stderr);
});

test("savefig and openfig: every kind of chart, tick formats and values of other classes come back, drawn the same, and make the same file again", () => {
  const plots = [
    "binscatter(0:3, 0:3, 2)",
    "geoplot(1:3, 1:3); title('t')", "geoscatter(1:4, 1:4, 20, 'filled'); geolimits([0 5], [0 5]); geobasemap none",
    "polarplot(0:3, 0:3); rtickformat('%.2f'); title('t'); legend('a')", "polarscatter(1:3, 1:3)",
    "plot(1:3); xtickformat('usd'); ytickformat('%.2f'); xsecondarylabel('s')", "plot(730000:730100, 1:101); datetick('x', 'mmm-yy')",
    "yyaxis left; plot(1:3); ytickformat('%.2f'); ylabel('L'); yyaxis right; bar(2:4); ytickformat('%.1f'); legend('a', 'b')",
    "h = animatedline; addpoints(h, 1:3, 1:3)", "pareto([3 2 1])", "quiver3(0, 0, 0, 1, 0, 0, 'or', 'MarkerFaceColor', 'auto')",
    "plot(graph([1 2], [2 3]))", "h = plot(digraph([1 2], [2 3], [4 5]), EdgeLabel={'a','b'}); highlight(h, 1)", "plot(polyshape([0 0 1 1], [1 0 0 1]))",
    "t = tiledlayout(2, 2); nexttile; binscatter(0:3, 0:3, 2); nexttile; bar(1:3); nexttile; geoplot(1:3, 1:3); nexttile; plot(1:3); title(t, 'q')",
    "annotation('textbox', [.1 .1 .3 .3], 'String', 'hi'); plot(1:3)", "plot(1:3); datatip(gca().Children, 2, 2)",
    "plot(1:3); axtoolbar({'zoomin'})", "plot(1:3); a = gca; a.Interactions = [zoomInteraction panInteraction('Dimensions', 'x')]",
    "plot(1:3); set(gcf, 'UserData', {categorical({'u','v'}), graph(1, 2), polyshape([0 0 1], [0 1 0])})",
  ];
  const r = run(plots.flatMap((p, k) => [
    `figure; ${p};`, `saveas(gcf, 'a${k}.svg'); c = class(gca); try, savefig('p${k}'); close all; f = openfig('p${k}'); saveas(f, 'b${k}.svg'); savefig(f, 'q${k}');`,
    `disp([${k} strcmp(class(gca), c) strcmp(fileread('p${k}.fig'), fileread('q${k}.fig'))]), catch e, disp(['${k} ' e.message]), end, close all`]));
  assert.deepEqual(r.out.split("\n").filter((l) => /^ *\d/.test(l)).map((l) => l.trim().replace(/ +/g, " ")), plots.map((_, k) => `${k} 1 1`));
  plots.forEach((p, k) => assert.equal(picture(r.read(`b${k}.svg`)), picture(r.read(`a${k}.svg`)), p));
  r.done();
});

test("savefig and openfig: an opened chart goes on working: its properties, formats, legend and values", () => {
  const again = "savefig('p'); close; f = openfig('p'); a = f.CurrentAxes;";
  const r = run([
    `yyaxis left; plot(1:3); yyaxis right; plot(2:4); legend('a', 'b'); ${again} disp(numel(a.Legend.String)); disp(strjoin(a.Legend.String, ',')); close(f)`,
    // (the bins are chosen again when the limits change: refused with words, as for a chart just made)
    `binscatter(0:3, 0:3, 2); ${again} h = a.Children; h.NumBins = [3 3]; disp(h.Values); xlim([0 1]); t(@() disp(h.Values)); close(f)`,
    `plot(1:2); ytickformat('%.2f'); ${again} disp(ytickformat); ytickformat('%.3f'); disp(a.YTickLabel{1}); close(f)`,
    `h = animatedline; addpoints(h, 1:2, 1:2); ${again} addpoints(a.Children, 3, 3); [x, ~] = getpoints(a.Children); disp(x); close(f)`,
    `plot(1:2); set(gca, 'UserData', polyshape([0 0 2 2], [2 0 0 2])); ${again} disp(area(a.UserData)); close(f)`,
    `plot(1:2); set(gca, 'UserData', digraph({'a','b'}, {'b','c'})); ${again} disp(findnode(a.UserData, 'c')); close(f)`,
  ]);
  assert.deepEqual(r.out.split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter((l) => l && !/^(Plot|Figure with|Saved|\(figures)/.test(l)), [
    "2", "a,b", "1 0 0", "0 1 0", "0 0 2",
    "binscatter: Values is not supported while the axes' limits are set: MATLAB then chooses other bins.", "%.2f", "1.000", "1 2 3", "4", "3"]);
  r.done();
});

test("openfig: a file whose values name other classes, or lack a part, is refused", () => {
  const made = run(["plot(graph([1 2], [2 3])); a = gca; a.Interactions = panInteraction; savefig('p')"]);
  const text = made.read("p.fig");
  made.done();
  assert.match(text, /"value","Graph"/);
  assert.match(text, /"interaction","PanInteraction"/);
  const r = run(["for k = 1:4, t(@() openfig(sprintf('b%d', k))), end"], {
    "b1.fig": text.replace('"value","Graph"', '"value","Popen"'), "b2.fig": text.replace('"interaction","PanInteraction"', '"interaction","Popen"'),
    "b3.fig": text.replace('["n",3],', ""), "b4.fig": text.replace('"props":["dict"', '"props":["tuple"'),
  });
  const out = r.out.trim().split("\n");
  assert.equal(out.length, 4, r.out);
  for (const l of out) assert.match(l, /^openfig: b\d.* (can't be opened: |is damaged\.)/);
  r.done();
});

test("saveas, exportgraphics, print: the figure of a number, or of an object in it, and not the current one", () => {
  const r = run([
    "figure(3); h = plot([1 9 1]); figure(1); plot(1:4); figure(2); b = bar([5 2]);",
    "saveas(1, 'one.svg'); saveas(3, 'three.svg'); saveas(h, 'line.svg'); exportgraphics(h, 'graph.svg'); print('-f3', '-dsvg', 'print.svg'); print('two.svg', '-dsvg'); disp(get(gcf, 'Number'))",
    "saveas(figure(1), 'one_.svg'); saveas(figure(3), 'three_.svg'); saveas(figure(2), 'two_.svg');",
    "t(@() saveas(7, 'none.svg')); t(@() print('-f7', '-dsvg', 'none.svg')); t(@() saveas([1 3], 'none.svg')); delete(h); t(@() saveas(h, 'none.svg')); disp([isfile('none.svg') numel(findall(groot, 'Type', 'figure'))])",
  ]);
  const same = (a: string, b: string) => assert.equal(picture(r.read(a)), picture(r.read(b)), a);
  same("one.svg", "one_.svg");
  same("two.svg", "two_.svg");
  for (const n of ["three.svg", "line.svg", "graph.svg", "print.svg"]) same(n, "three_.svg");
  assert.equal(r.out.replace(/ +/g, " "), " 2\nThere is no figure 7 to save.\nThere is no figure 7 to save.\nThe first argument must be one figure, a figure's number or one object of a figure.\n" +
    "Invalid or deleted object.\n 0 3\n");
  r.done();
});
