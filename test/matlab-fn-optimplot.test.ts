import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// optimset's PlotFcns and the plot functions optimplotx and optimplotfval (lib/_matlab_fn/graphics_optimplot.py,
// lib/_matlab_funfun.py). The titles, labels and kinds of plot are those MathWorks' pages state; the numbers are counted
// from the solver's own iterations and function.
const CLI = __dirname + "/../src/cli.js";
function lines(code: string[]): string[] {
  const cwd = mkdtempSync(join(tmpdir(), "optimplot-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code.join("\n") + "\n", encoding: "utf8", cwd, timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim().split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("Saved ") && !/^(<Figure|Figure with|Plot: |Scatter|Bar|\(figures are|\d+ (points|bars))/.test(s));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("optimset: PlotFcns is a name, a handle or a cell array of them", () => {
  assert.deepEqual(lines([
    "o = optimset('PlotFcns', \"optimplotx\"); disp(class(o.PlotFcns)); disp(o.PlotFcns);",
    "o = optimset(PlotFcns=@optimplotfval); disp(func2str(o.PlotFcns));",
    "o = optimset(o, 'PlotFcns', {@optimplotx, 'optimplotfval'}); disp(size(o.PlotFcns));",
    "o = optimset(o, 'PlotFcns', []); disp(isempty(o.PlotFcns));",
    "for v = {17, {17}, '', [\"optimplotx\" \"optimplotfval\"]}, try, optimset('PlotFcns', v{1}); disp('taken'), catch e, disp(e.message(1:26)), end, end",
  ]), ["char", "optimplotx", "optimplotfval", "1     2", "1", ...Array(4).fill("optimset: PlotFcns must be")]);
});

test("PlotFcns: optimplotx and optimplotfval show every iteration of each solver, in one figure", () => {
  const show = [
    "f = gcf; disp(f.Name); a = findobj(f, 'Type', 'axes'); a = a(end:-1:1); disp(numel(a));",
    "for k = 1:2, disp([a(k).Title.String '|' a(k).XLabel.String '|' a(k).YLabel.String '|' a(k).Children.Type]); end",
    "b = a(1).Children; s = a(2).Children;",
  ];
  const head = (v: string) => ["Optimization Plot Function", "2", "Current Point|Variable number|Current point|bar",
    `Current Function Value: ${v}|Iteration|Function value|scatter`];
  assert.deepEqual(lines([
    "o = optimset('PlotFcns', {@optimplotx, 'optimplotfval'});",
    "[x, fv, k, u] = fminsearch(@(v) (v(1) - 3)^2 + (v(2) + 2)^2 + 7, [1 1], o);", ...show,
    "disp(isequal(b.XData(:), [1; 2]) && isequal(b.YData(:), x(:)))",
    "disp(isequal(s.XData(:)', 0:u.iterations) && s.YData(1) == 20 && s.YData(end) == fv)",
    "[x, fv, k, u] = fminbnd(@(t) (t - 2)^2 + 5, 0, 7, o);", ...show,
    "disp(b.YData == x && isequal(s.XData(:)', 0:u.iterations) && s.YData(end) == fv)",
    "[x, fv, k, u] = fzero(@(t) t - 4, [1 6], o);", ...show,
    "disp(b.YData == 4 && numel(s.XData) == u.iterations + 1 && s.YData(end) == 0)",
    "[x, fv, k, u] = fzero(@(t) t - 4, 3, o); disp(x == 4)",
  ]), [...head("7"), "1", "1", ...head("5"), "1", ...head("0"), "1", "1"]);
});

test("PlotFcns: a function of one's own has its axes and can stop the solver; the current figure comes back", () => {
  assert.deepEqual(lines([
    "g = figure; plot(1:3); hold on",
    "o = optimset('Display', 'off', 'PlotFcns', {@mine, @optimplotfval}, 'OutputFcn', @out);",
    "[x, fv, k, u] = fminsearch(@(v) (v - 8)^2, 1, o); disp([k u.iterations]); disp(gcf == g);",
    "disp(numel(get(gca, 'Children')));",
    "f = findobj(groot, 'Name', 'Optimization Plot Function'); a = findobj(f, 'Type', 'axes'); a = a(end:-1:1);",
    "disp([numel(a) numel(a(1).Children) numel(a(2).Children.XData)]);",
    "o = optimset('PlotFcns', @optimplotfval); x = fminsearch(@(v) v^2, 1, o); x = fminsearch(@(v) v^2, 1, o);",
    "disp(numel(findobj(groot, 'Name', 'Optimization Plot Function')));",
    "function stop = mine(x, v, state)",
    "stop = v.iteration == 4;",
    "if strcmp(state, 'init'), hold on, elseif strcmp(state, 'iter'), plot(v.iteration, x, 'rx'), end",
    "end",
    "function stop = out(x, v, state)",
    "stop = false; if strcmp(state, 'iter'), plot(v.iteration, x, 'o'), end",
    "end",
    // (iterations 0 to 4: five points of each, beside the line that was there)
  ]), ["-1     4", "1", "6", "2     5     5", "3"]);
});

test("optimplotx and optimplotfval called directly, and what is refused", () => {
  assert.deepEqual(lines([
    "v = struct('iteration', 0, 'fval', Inf, 'funccount', 1, 'procedure', '');",
    "disp(class(optimplotfval(1, v, 'iter'))); disp(get(get(gca, 'Title'), 'String'));",
    "v.iteration = 1; v.fval = single(2.5); s = optimplotfval(1, v, 'iter'); disp(s); disp(numel(get(get(gca, 'Children'), 'XData')));",
    "optimplotfval(1, v, 'done'); disp(numel(get(get(gca, 'Children'), 'XData')));",
    "v.iteration = 0; optimplotfval(1, v, 'iter'); disp(numel(get(get(gca, 'Children'), 'XData')));",
    "optimplotx([1 2; 3 4], v, 'iter'); disp(reshape(get(get(gca, 'Children'), 'YData'), 1, []));",
    "optimplotx([5 NaN 7], v, 'iter'); disp(reshape(get(get(gca, 'Children'), 'YData'), 1, []));",
    "try, optimplotx(1i, v, 'iter'); catch e, disp(e.message), end",
    "try, optimplotx(1, v, 'start'); catch e, disp(e.message), end",
    "v.fval = [1 2]; try, optimplotfval(1, v, 'iter'); catch e, disp(e.message), end",
    "try, optimplotfval(1, 2, 'iter'); catch e, disp(e.message), end",
    "try, fzero(@sin, 3, optimset('PlotFcns', 'no_such_plot')); disp('ran'), catch e, disp('refused'), end",
    "disp(numel(findobj(groot, 'Name', 'Optimization Plot Function')));",
  ].map((s) => s.replace(/(^|; )(optimplot\w+\([^;]*\));/g, "$1q = $2;"))), [
    "logical", "Current Function Value: Inf", "0", "2", "2", "1", "1     3     2     4", "5   NaN     7",
    "optimplotx: x must be real.", "optimplotx: the state must be 'init', 'iter', 'interrupt' or 'done'.",
    "optimplotfval: optimValues.fval must be a scalar.", "optimplotfval: optimValues must be a scalar structure.", "refused", "0"]);
});
