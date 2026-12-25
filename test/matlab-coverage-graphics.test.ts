import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// MATLAB graphics objects as their pages show them (plans80 T1 #3 and its reviews): findobj, LineStyleOrder, close and isvalid, peaks, linkaxes.

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));
// (the CLI's notes of the figures it draws are not MATLAB's output)
test("graphics objects as their pages show them: findobj with a color name and LineStyleOrder's cycling, a closed figure's handle, isvalid, peaks's formula, linkaxes (plans80 T1 #3)", () => {
  const out = lines(run([
    // (findobj's page: nine lines, three colors, three line styles; one is red and solid; a color by name matches)
    "x = linspace(0,7); y = ones(length(x),9); for i = 1:9, y(:,i) = sin(x-i/5)'; end",
    "plot(x,y); colororder({'red','green','blue'}); ax = gca; ax.LineStyleOrder = {'-','--',':'};",
    "disp([numel(findobj('Color','red','LineStyle','-')) numel(findobj('Color','red')) numel(findobj('LineStyle',':'))])",
    // (close's page: a closed figure's handle, and isvalid)
    "f1 = figure; plot(1:10); f2 = figure; plot((1:10).^2); close(f1)",
    "f1", "disp([isvalid(f1) isvalid(f2)])",
    // (peaks with no output prints its formula)
    "figure", "peaks(5)",
    // (linkaxes's page: a limit set on one linked axes is the other's; 'off' unlinks)
    "figure; a1 = subplot(2,1,1); plot(1:10); a2 = subplot(2,1,2); plot(1:5); linkaxes([a1 a2], 'x'); a1.XLim = [0 15]; disp(a2.XLim)",
    "linkaxes([a1 a2], 'off'); a1.XLim = [0 30]; disp(a2.XLim)",
  ].join("\n"))).map((l) => l.trim()).filter((l) => !l.startsWith("Figure with"));
  assert.deepEqual(out, [
    "1     3     3",
    "f1 =", "handle to deleted Figure",
    "0   1",
    "z =  3*(1-x).^2.*exp(-(x.^2) - (y+1).^2) ...", "- 10*(x/5 - x.^3 - y.^5).*exp(-x.^2-y.^2) ...", "- 1/3*exp(-(x+1).^2 - y.^2)",
    "0    15", "0    15",
  ].map((l) => l.trim()), out.join("\n"));
});

test("graphics objects, review cases: color properties only match as colors, LineStyleOrder restyles only automatic styles by series index and is validated first, close deletes descendants, linkaxes per dimension (plans80 T1 #3)", () => {
  const out = lines(run([
    // (UserData is data, not a color; any spelling of a color matches a color property)
    "figure; h = plot(1:3); h.UserData = [1 0 0]; disp([numel(findobj('UserData','red')) numel(findobj('UserData','#zzzzzz'))])",
    "close all; figure; h = plot(1:3,'Color',[1 0 0]); n1 = numel(findobj('Color','#F00')); h.Color = 'r'; disp([n1 numel(findobj(gca,'Color','red'))])",
    // (a line given a style keeps it; the survivors keep their series indices; a rejected order leaves the old one)
    "close all; figure; h = plot([1 2],[3 4],'--o'); ax = gca; ax.LineStyleOrder = {':'}; disp({h.LineStyle, h.Marker})",
    "close all; figure; ax = gca; ax.ColorOrder = [1 0 0]; hold on; l1 = plot(1:3); l2 = plot(2:4); l3 = plot(3:5); delete(l1); ax.LineStyleOrder = {':','-.','--'}; disp({l2.LineStyle, l3.LineStyle})",
    "close all; figure; ax = gca; ax.LineStyleOrder = {'--'}; try, ax.LineStyleOrder = {'invalid'}; catch, end; disp(ax.LineStyleOrder)",
    "close all; figure; h = plot(1:3); set(gca,'linestyleorder',{'--'}); disp(h.LineStyle)",
    // (closing a figure deletes its axes and lines; isvalid is for handles)
    "f = figure; h = plot(1:3); ax = gca; close(f); disp([isvalid(f) isvalid(ax) isvalid(h) isgraphics(h)])",
    // (linkaxes: xyz by default; a link in another dimension stays; axis tight keeps linked axes together; a bad option changes nothing)
    "figure; a = subplot(1,3,1); b = subplot(1,3,2); c = subplot(1,3,3); a.ZLim = [0 2]; b.ZLim = [1 3]; linkaxes([a b]); z0 = b.ZLim; a.ZLim = [5 10]; disp([z0 b.ZLim])",
    "a.XLim = [0 4]; b.XLim = [0 4]; linkaxes([a b],'x'); linkaxes([a c],'y'); a.XLim = [8 9]; disp(b.XLim)",
    "plot(a,1:5,1:5); linkaxes([a b],'x'); a.XLim = [0 20]; axis(a,'tight'); disp([a.XLim b.XLim])",
    "try, linkaxes([a b],'bad'); catch, end; try, linkaxes([a b],'xx'); catch, end; a.XLim = [0 30]; disp(b.XLim)",
    // (peaks's grids: compatible arrays, and a vector's meshgrid)
    "close all; figure; peaks([0 0; 1 1; 2 2],[0 1]); s = findobj(gca,'Type','surface'); disp(size(s.ZData))",
    "close all; figure; peaks([2 3 4]); s = findobj(gca,'Type','surface'); disp([size(s.ZData) size(peaks([2 3 4]))])",
  ].join("\n"))).map((l) => l.trim()).filter((l) => l && !l.includes("exp(") && !l.startsWith("Figure with"));
  assert.deepEqual(out, [
    "0     0", "1     1",
    "{'--'}    {'o'}", "{'-.'}    {'--'}", "{'--'}", "--",
    "0   0   0   0",
    "0     3     5    10", "8     9", "1     5     1     5", "0    30",
    "3     2", "3     3     3     3",
  ], out.join("\n"));
});


test("graphics, final review: peaks returns X and Y as given; colors match exactly; style and marker follow LineStyleOrder separately; close deletes titles and labels; overlapping links join (Codex final round on #8833)", () => {
  const out = lines(run([
    "[X,Y,Z]=peaks([0;1],[0 1 2]); disp([size(X) size(Y) size(Z)])",
    "figure; h = plot(1:3); h.Color = [1 5e-13 0]; disp(numel(findobj(h,'Color',[1 0 0])))",
    "close all; figure; h = plot(1:3); h.Marker = 'o'; ax = gca; ax.LineStyleOrder = {'--'}; disp({h.LineStyle, h.Marker})",
    "f = figure; a = axes; t = title('example'); x = xlabel('x'); close(f); disp([isvalid(f) isvalid(a) isvalid(t) isvalid(x)])",
    "figure; a = subplot(1,3,1); b = subplot(1,3,2); c = subplot(1,3,3); a.XLim=[0 1]; b.XLim=[0 1]; c.XLim=[0 1]; linkaxes([a b],'x'); linkaxes([b c],'x'); b.XLim = [3 7]; disp([a.XLim b.XLim c.XLim])",
  ].join("\n"))).map((l) => l.trim()).filter((l) => !l.startsWith("Figure with"));
  assert.deepEqual(out, ["2     1     1     3     2     3", "0", "{'--'}    {'o'}", "0   0   0   0", "3     7     3     7     3     7"], out.join("\n"));
});

test("graphics, train review: new lines take LineStyleOrder, an empty order is refused and keeps the old one, close deletes the legend, linked axes' automatic limits cover all their data, peaks's one input is checked (Codex train review on #12733)", () => {
  const out = lines(run([
    "figure; ax = gca; hold on; ax.LineStyleOrder = {'--o'}; h = plot(1:3); disp({h.LineStyle, h.Marker})",
    "ax.ColorOrder = [1 0 0]; ax.LineStyleOrder = {'--o',':'}; h2 = plot(2:4); h3 = plot(3:5,'r-.'); disp({h2.LineStyle, h2.Marker, h3.LineStyle})",
    "close all; figure; plot(1:3); ax = gca; ax.LineStyleOrder = {'--'}; try, ax.LineStyleOrder = {}; disp('accepted'), catch e, disp(e.message), end; disp(ax.LineStyleOrder)",
    "f = figure; plot(1:3); lg = legend('series'); close(f); disp([isvalid(lg) isgraphics(lg)])",
    "figure; a = subplot(1,2,1); plot(10:20,1:11); b = subplot(1,2,2); plot(30:40,1:11); linkaxes([a b],'x'); xlim(a,[0 100]); xlim(a,'auto'); disp([a.XLim b.XLim])",
    // (a 3-D surface linked with a 2-D line: the same limits whichever axes is asked, TESTS on #8833)
    "figure; a = subplot(1,2,1); surf([1.1 1.9;1.1 1.9],[0 0;1 1],[1 2;3 4]); b = subplot(1,2,2); plot([0.23 0.77],[1 2]); linkaxes([a b],'x'); xlim(a,'auto'); disp(isequal(a.XLim, b.XLim, xlim(b)))",
    // (cla restarts the line styles and cla reset the order itself; linear and log scales mixed in a link group get
    // the same automatic limits either way round, Codex check on #8833)
    "figure; ax = axes; hold on; ax.LineStyleOrder = {'--o'}; plot(1:3); cla reset; h = plot(4:6); disp({h.LineStyle, h.Marker})",
    "figure; ax = axes; hold on; ax.ColorOrder = [1 0 0]; ax.LineStyleOrder = {'-',':'}; plot(1:3); cla; h = plot(4:6); disp(h.LineStyle)",
    "figure; a = subplot(1,2,1); plot(10:40,10:40); b = subplot(1,2,2); semilogx(10:40,10:40); linkaxes([a b],'x'); xlim(a,[10 40]); xlim(a,'auto'); disp([isequal(xlim(a), xlim(b)) isequal(b.XLim, a.XLim)])",
    "figure; a = subplot(1,2,1); semilogx(10:40,10:40); b = subplot(1,2,2); plot(10:40,10:40); linkaxes([a b],'x'); xlim(b,'auto'); disp(isequal(xlim(a), xlim(b)))",
    // (the shared range is valid on the log axes too, so it draws: linear axes listed first and log first)
    "figure; a = subplot(1,2,1); plot(1:40,1:40); b = subplot(1,2,2); semilogx(1:40,1:40); linkaxes([a b],'x'); xlim(a,[1 40]); xlim(a,'auto'); drawnow; disp([isequal(xlim(a), xlim(b)) xlim(b)])",
    "figure; a = subplot(1,2,1); semilogx(1:40,1:40); b = subplot(1,2,2); plot(1:40,1:40); linkaxes([a b],'x'); xlim(b,[1 40]); xlim(b,'auto'); drawnow; disp([isequal(xlim(a), xlim(b)) xlim(a)])",
    "for v = {[2 4; 5 8], 1, 2.5, 0}, try, peaks(v{1}); disp('accepted'), catch e, disp(e.message), end, end",
    "disp([size(peaks(2)) size(peaks([1;2;3]))])",
  ].join("\n"))).map((l) => l.trim()).filter((l) => !l.startsWith("Figure with"));
  const bad = "peaks: the input must be a vector or an integer scalar greater than 1.";
  assert.deepEqual(out, [
    "{'--'}    {'o'}", "{':'}    {'none'}    {'-.'}",
    "Invalid LineStyleOrder value: specify at least one line style and/or marker, such as '-' or '--o'.", "{'--'}",
    "0   0",
    "10    40    10    40",
    "1",
    "{'-'}    {'none'}", "-", "1   1", "1", "1     1   100", "1     1   100",
    bad, bad, bad, bad,
    "2     2     3     3",
  ], out.join("\n"));
});

test("a square spy plot's ticks, and ticks set at or below 0 on a log axis: left out, the limits kept", () => {
  const drawn = (code: string, find: string[]) => lines(run([
    code, "saveas(gcf, 'f.svg'); s = fileread('f.svg');",
    ...find.map((f) => `disp(numel(strfind(s, '${f}')))`),
  ].join("\n"))).map((l) => l.trim());
  // (every 25 across and up: the ticks of the square box)
  assert.deepEqual(drawn("figure; spy(eye(144))", [">25</text>", ">125</text>", ">20</text>"]), ["2", "2", "0"]);
  const x = 'data-xr="1.0 100.0"', y = 'data-yr="1.0 100.0"';
  assert.deepEqual(drawn("figure; loglog(1:100, 1:100); set(gca, 'XTick', [-1 0 2 5], 'YTick', [0 3])", [x, y]), ["1", "1"]);
  assert.deepEqual(drawn("figure; loglog(1:100, 1:100); set(gca, 'XTick', [0 2 5], 'XTickLabel', {'no','two','five'})",
    [x, ">no</text>", ">two</text>", ">five</text>"]), ["1", "0", "1", "1"]);
});

test("a log axis whose limits reach 0 is refused, not drawn from a tiny number; with positive limits it is drawn", () => {
  const code = (plot: string) => `figure; ${plot}; try, saveas(gcf, 'f.svg'); disp('drawn'), catch e, disp(e.message), end, close all`;
  const logY = "set(gca, 'YScale', 'log')", logX = "set(gca, 'XScale', 'log')";
  const out = (plot: string) => run(code(plot)).trim();
  for (const plot of [`bar([3 5 2]); ${logY}`, `plot(1:9); ylim([0 9]); ${logY}`, `errorbar(1:3, 1:3, 1:3); ${logY}`, "semilogy([-1 2 3])"])
    assert.match(out(plot), /^The y axis is logarithmic, but its range \[.*\] is not all positive\./, plot);
  assert.match(out(`barh([3 5 2]); ${logX}`), /^The x axis is logarithmic, but its range \[0 5\] is not all positive\./);
  assert.equal(out(`bar([3 5 2]); ${logY}; ylim([1 10])`), "drawn");
  assert.equal(out(`stem(1:5); ${logY}`), "drawn");
});
