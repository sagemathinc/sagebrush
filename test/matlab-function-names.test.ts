import { test } from "node:test";
import * as assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

// A function given by its name as text where the program has a function of its own with that name, and numbers that
// stand for graphics objects. Sources: MathWorks' feval page ("To evaluate a nested or local function using feval, use a
// function handle instead of the function name"), spfun, groot (Children: 0-by-0 with no figure), close and clf ("If fig
// is a figure number, MATLAB searches for an existing figure in which the Number property is equal to fig"), gcf
// (get(groot, 'CurrentFigure') is empty with no figure). That 0 stands for the root is on no reference page we know:
// MathWorks' forum, MATLAB Answers 170419 and 2122296. Which function feval('std', x) calls where a local std and the
// built-in both exist is on no page either: the program is told on stderr.

const cli = process.env.SAGEBRUSH_TEST_CLI || join(__dirname, "..", "src", "cli.js");

function run(main: string[], files: Record<string, string> = {}): { out: string[]; err: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "sb-names-"));
  try {
    for (const [name, text] of Object.entries({ ...files, "main_.m": main.join("\n") })) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text + "\n");
    }
    const r = spawnSync(process.execPath, [cli, "--matlab", "main_.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    const lines = (s: string) => s.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean);
    return { out: lines(r.stdout), err: lines(r.stderr) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const note = (n: string) => `Warning: feval('${n}', ...) calls the other function named ${n}, not this program's own: for that one use its handle, feval(@${n}, ...).`;

test("feval of a name that is a local function's and another's calls the other, and says so once for the name", () => {
  const r = run(["x = [5 6];", "disp([feval('sum', x) feval('sum', x) feval(@sum, x) sum(x) inner(x) feval('only', x)])", "disp(lastwarn)",
    "disp(feval('max', x))",
    "function r = sum(x)", "r = -1;", "end", "function r = max(x)", "r = -2;", "end", "function r = only(x)", "r = 8;", "end",
    "function r = inner(x)", "r = feval('sum', x);", "end"]);
  assert.deepEqual(r, { out: ["11 11 -1 -1 11 8", "6"], err: [note("sum"), note("max")] });
});

test("feval of a name says nothing where it calls what the name is", () => {
  const foo = (v: number) => `function r = foo(varargin)\nr = ${v};\nend`;
  // (no function of the program's own; one of another file's; an import, which comes before the local function)
  assert.deepEqual(run(["disp(feval('sum', [5 6])), ext(), disp(1)"],
    { "ext.m": "function ext()\ndisp(feval('sum', [1 2]))\nend" }), { out: ["11", "3", "1"], err: [] });
  assert.deepEqual(run(["ext()", "function r = sum(x)", "r = -1;", "end"], { "ext.m": "function ext()\ndisp(feval('sum', [1 2]))\nend" }), { out: ["3"], err: [] });
  assert.deepEqual(run(["import pk.foo", "disp([foo(1) feval('foo', 1)])", foo(55)], { "+pk/foo.m": foo(77) }), { out: ["77 77"], err: [] });
  // (a private folder's function is the other one: the local function comes first by the plain name)
  assert.deepEqual(run(["disp([foo(1) feval('foo', 1)])", foo(55)], { "private/foo.m": foo(33) }), { out: ["55 33"], err: [note("foo")] });
});

test("the functions that take another by its name call the program's own", () => {
  assert.deepEqual(run(["f = str2func('std'); disp([f(1) arrayfun('std', 1) structfun('std', struct('a', 1))])",
    "disp([bsxfun('plus', 1, 2) integral('sin', 0, 1) quad('sin', 0, 1)])", "fprintf('%.6f\\n', fzero('cos', [0 2]))",
    "[~, y] = ode45('cosh', [0 1], 1); fprintf('%.6f\\n', y(end))", "disp(full(spfun('cos', sparse([0 3]))))",
    "disp(full(spfun('sqrt', sparse([0 9]))))", "disp(cellfun('length', {[1 2 3]}))",
    "function r = std(x)", "r = -7;", "end", "function r = plus(a, b)", "r = 1000;", "end", "function r = sin(x)", "r = 0*x + 5;", "end",
    "function r = cos(x)", "r = x - 1;", "end", "function r = cosh(t, y)", "r = 0*y + 2;", "end", "function r = length(x)", "r = 99;", "end"]),
  { out: ["-7 -7 -7", "1000 5 5", "1.000000", "3.000000", "0 2", "0 3", "3"], err: [] });
});

test("0 is the root and a number an open figure's in get, set, findobj and isgraphics", () => {
  assert.deepEqual(run(["figure; close all", "disp([size(get(0, 'Children')) size(get(groot, 'Children')) isempty(get(0, 'CurrentFigure'))])",
    "disp([isgraphics(0) isgraphics(0, 'root') isgraphics(0, 'figure') isgraphics(3)])",
    "f = figure(3); g = figure(5); disp([numel(get(0, 'Children')) isequal(get(0, 'Children'), get(groot, 'Children')) numel(findobj(0, 'Type', 'figure'))])",
    "set(0, 'CurrentFigure', 3), disp(get(gcf, 'Number')), set(0, 'CurrentFigure', g), disp(get(gcf, 'Number'))",
    "set([3 5], 'Name', 'two'), disp([get(3, 'Name') f.Name g.Name]), disp(get([0 5], 'Type')')",
    "for v = {4, 3.5, NaN, [3 4]}, try, get(v{1}, 'Type'), catch e, disp(e.message), end, end",
    "for v = {0, 4, [3 5], 'a', groot}, try, set(0, 'CurrentFigure', v{1}), catch e, disp(e.message), end, end",
    "close(3), disp([numel(get(0, 'Children')) isgraphics(3)]), close all"]).out,
  ["0 0 0 0 1", "1 1 0 0", "2 1 2", "3", "5", "twotwotwo", "{'root'} {'figure'}", ...Array(4).fill("Invalid or deleted object."),
    "CurrentFigure must be a figure.", "Invalid or deleted object.", ...Array(3).fill("CurrentFigure must be a figure."), "1 0"]);
});

test("a default set on 0 is the root's", () => {
  assert.deepEqual(run(["set(0, 'DefaultLineLineWidth', 3), h = plot(1:3); disp([h.LineWidth get(0, 'DefaultLineLineWidth') get(groot, 'DefaultLineLineWidth')])",
    "set(0, 'DefaultLineLineWidth', 'remove'), h = plot(1:3); disp(h.LineWidth), close all"]).out, ["3 3 3", "0.5000"]);
});

test("fplot of text is refused with a message", () => {
  assert.deepEqual(run(["try, fplot('cos', [0 1]), catch e, disp(e.message), end"]).out, ["fplot: the function must be a function handle, such as @cos."]);
});
