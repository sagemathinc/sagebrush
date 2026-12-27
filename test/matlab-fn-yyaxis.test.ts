import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// yyaxis (lib/_matlab_fn/graphics_yyaxis.py). What is expected is what MathWorks' pages of yyaxis, of charts with two
// y-axes, of colororder and of the axes' properties say in words; the numbers are ours.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[], svg = false) => {
  const dir = mkdtempSync(join(tmpdir(), "yyaxis-"));
  try {
    const code = ["figure('Visible', 'off');", ...lines, ...(svg ? ["saveas(gcf, 'f.svg')"] : [])].join("\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { cwd: dir, input: code, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return svg ? readFileSync(join(dir, "f.svg"), "utf8") : r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const message = (code: string) => `try, ${code}, disp('none'), catch e, disp(e.message), end`;

test("yyaxis: limits, label, children and location are the active side's; YAxis has both", () => {
  assert.equal(run([
    "yyaxis left", "plot([1 2 4]), ylim([0 7]), ylabel('L')",
    "yyaxis right", "plot([10 30 20; 1 2 3]'), ylim([-5 40]), ylabel('R')",
    "ax = gca;",
    "disp(ax.YAxisLocation), disp(ax.YLim), disp(ax.YLabel.String), disp(numel(ax.Children))",
    "yyaxis left",
    "disp(ax.YAxisLocation), disp(ax.YLim), disp(ax.YLabel.String), disp(numel(ax.Children))",
    "disp(size(ax.YAxis)), disp(ax.YAxis(2).Limits), disp(ax.YAxis(2).Label.String)",
    "ax.YAxis(2).Direction = 'reverse'; disp(ax.YDir)",
    "yyaxis right", "disp(ax.YDir), disp(class(ax))",
  ]), "right\n    -5    40\nR\n     2\nleft\n     0     7\nL\n     1\n     2     1\n    -5    40\nR\nnormal\nreverse\nmatlab.graphics.axis.Axes\n");
});

test("yyaxis: the sides' colors, with and without charts there, and a side's lines in one color and several styles", () => {
  assert.equal(run([
    "colororder([0.5 0 0; 0 0.5 0; 0 0 0.5])",
    "yyaxis left", "h = plot([1 2; 3 5]); a = gca;",
    "disp([h(1).Color; h(2).Color; a.YColor]), fprintf('%d\\n', strcmp(h(1).LineStyle, h(2).LineStyle))",
    "yyaxis right", "g = plot([3 4]); disp([g.Color; a.YColor])",
    "clf, h = plot([1 2; 3 5]); a = gca;",
    "yyaxis right", "g = plot([3 4]); disp([h(1).Color; h(2).Color; g.Color; a.YColor])",
  ]), "    0.5000         0         0\n    0.5000         0         0\n    0.5000         0         0\n0\n         0    0.5000         0\n         0    0.5000         0\n" +
    "         0    0.4470    0.7410\n    0.8500    0.3250    0.0980\n    0.9290    0.6940    0.1250\n    0.9290    0.6940    0.1250\n");
});

test("yyaxis: colororder afterwards is the active side's, and stays when that side is plotted on again", () => {
  assert.equal(run([
    "yyaxis left", "h = plot([2 7 9; 8 3 5]);", "yyaxis right", "g = plot([1 2]);", "yyaxis left",
    "colororder([1 0 0; 0 1 0])",
    "disp([h(1).Color; h(2).Color; h(3).Color]), fprintf('%d', strcmp(get(h, 'LineStyle'), '-'), isequal(g.Color, [1 0 0])), disp(' ')",
    "h = plot([1 2; 4 5]); disp([h(1).Color; h(2).Color])",
    "colororder('default'), disp(h(2).Color)",
  ]), "     1     0     0\n     0     1     0\n     1     0     0\n1100 \n     1     0     0\n     0     1     0\n    0.8500    0.3250    0.0980\n");
});

test("yyaxis: hold is for both sides; hold off replaces one side; cla clears one, cla reset and replaceall both", () => {
  assert.equal(run([
    "yyaxis left", "plot(1:3), hold on, plot(2:4), yyaxis right", "disp(+ishold), p = plot(1:4); plot(1:9), a = gca;",
    "hold off, plot(5:7), title('t'), disp(numel(a.Children)), disp(+isvalid(p)), disp(a.YLim)",
    "yyaxis left", "disp(numel(a.Children)), cla, disp(numel(a.Children))",
    "yyaxis right", "disp(numel(a.Children)), q = a.Children; disp(a.XLim), yyaxis left",
    "cla reset, disp(+isvalid(q)), disp(numel(a.Children)), disp(+isvalid(a))",
    "yyaxis right", "plot(1:3), a.NextPlot = 'replaceall'; h = plot(1:2); disp(+isequal(a.Children, h)), disp(h.Color)",
  ]), "     1\n     1\n     0\n     5     7\n     2\n     0\n     1\n     1     3\n     0\n     0\n     1\n     1\n         0    0.4470    0.7410\n");
});

test("yyaxis: x limits cover both sides, and an object deleted while its side is not active is gone", () => {
  assert.equal(run([
    "yyaxis left", "h = plot([0 10], [1 2]);", "yyaxis right", "g = plot([10 20], [1 2]); a = gca;",
    "disp(a.XLim), delete(h), disp(a.XLim)", "yyaxis left", "disp(numel(a.Children)), delete(a), disp(+isvalid([g a]))",
  ]), "     0    20\n    10    20\n     0\n     0     0\n");
});

test("yyaxis: wrong arguments and what isn't supported are refused in words", () => {
  const out = run([
    message("yyaxis('up')"), message("yyaxis"), message("yyaxis(3, 'left')"), message("x = yyaxis('left')"),
    message("yyaxis('left'), plot(rand(2, 7))"), "disp(numel(get(gca, 'Children')))",
    "a = gca; " + message("a.YAxisLocation = 'left'"), message("view(3)"), message("s = a.LineStyleOrder"),
    message("a.LineStyleOrder = {'-', ':'}; hold on, plot(rand(2, 7))"),
    "colorbar, " + message("saveas(gcf, 'f.svg')"), "colorbar('off'), axis equal, " + message("saveas(gcf, 'f.svg')"),
    "figure('Visible', 'off'), surf(peaks(5)), " + message("yyaxis right"),
  ]).split("\n");
  const want = [/'left' or 'right'/, /Not enough input/, /must be axes/, /Too many output/, /no line style for line 7/, /^ +6$/, /read-only/, /2-D view/,
    /not documented/, /^none$/, /colorbar.*not supported/, /Equal data units.*not supported/, /3-D view/, /^$/];
  assert.equal(out.length, want.length, out.join("\n"));
  want.forEach((w, i) => assert.match(out[i], w));
});

test("yyaxis: the picture has both sides' curves, labels in their colors, and one legend of both", () => {
  const svg = run(["yyaxis left", "plot(1:3), ylabel('LL')", "yyaxis right", "bar([100 700 300]), ylabel('RR')", "legend('first', 'second')", "yyaxis left"], true);
  const text = (t: string) => svg.match(new RegExp(`<text[^>]*>(?:<[^>]*>)*${t}<`, "g")) ?? [];
  assert.equal(text("first").length, 1);
  assert.equal(text("second").length, 1);
  assert.equal(text("700").length, 1);
  assert.match(text("LL").join(), /#0072bd/i);
  assert.match(text("RR").join(), /#d95319/i);
  // (a side left empty, and the active one, still shows the other's)
  const one = run(["yyaxis right", "plot([5 6])", "yyaxis left"], true);
  assert.match(one, /#d95319/i);
});

test("yyaxis: an object of the other side can leave the axes; it then belongs to its new axes only", () => {
  assert.equal(run([
    "f = gcf; a = axes; yyaxis left; h = plot(1:3); yyaxis right; plot(5:6)",
    "g = figure('Visible', 'off'); b = axes; h.Parent = b; yyaxis(a, 'left')",
    "disp([numel(a.Children) numel(b.Children)]), close(f), disp(isvalid(h)), saveas(g, 'f.svg')",
    // (and one deleted)
    "figure('Visible', 'off'), yyaxis left; h = plot(1:3); yyaxis right; plot(1:2); delete(h), yyaxis left, disp(numel(get(gca, 'Children')))",
  ]), "     0     1\n   1\n     0\n");
});

test("yyaxis: each y-axis has its own tick format and secondary label (ytickformat: the ruler's), drawn at its side", () => {
  assert.equal(run([
    "yyaxis left; plot(1:3); ytickformat('%.2f'); yyaxis right; plot(1:3); disp(ytickformat); ytickformat('%.1f')",
    "yyaxis left; disp(ytickformat); disp(strjoin(yticklabels, ' ')); yyaxis right; disp(ytickformat)",
    // (a side plotted on again starts over: the other one keeps its own)
    "plot(1:2); yyaxis left; disp(ytickformat)",
  ]), "%g\n%.2f\n1.00 1.50 2.00 2.50 3.00\n%.1f\n%.2f\n");
  const svg = run(["yyaxis left; plot(1:3); ysecondarylabel('LEFT'); yyaxis right; plot(1:3); ysecondarylabel('RIGHT')"], true);
  const at = (t: string) => Number(new RegExp(`<text x="([\\d.]+)"[^>]*>(?:<[^>]*>)*${t}<`).exec(svg)?.[1]);
  assert.ok(at("LEFT") < 200 && at("RIGHT") > 400, `${at("LEFT")} ${at("RIGHT")}`);
});
