import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Which function a name is, and which values are shared, as MathWorks' pages of global, clear, save, feval, cellfun,
// nargin and "Nested Functions" have them; and failed assignments, which change nothing.
const cli = join(__dirname, "..", "src", "cli.js");

/** a program's output, its blank lines and repeated spaces dropped: main.m, and other files beside it */
function run(lines: string[], files: Record<string, string[]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-scopes-"));
  try {
    for (const [f, t] of Object.entries({ ...files, "main.m": lines })) writeFileSync(join(dir, f), t.join("\n") + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("save and whos have a global's value now, and its flag only where the workspace declared it", () => {
  assert.deepEqual(run([
    "global A; A = [1 2]; step(A); save('a.mat', 'A'); s = load('a.mat'); disp([A s.A])",
    "global B; B.x = 1; setb(); save('b.mat', '-struct', 'B'); disp(load('b.mat').x)",
    "Z = 9; save('z.mat', 'Z'); w = whos('-file', 'z.mat'); disp(w.('global'))",
    "w = whos('A'); disp(w.('global')), w = whos('Z'); disp(w.('global'))",
    "infn()",
    "function step(x)", "global A Z; A(1) = 5; Z = 1;", "end",
    "function setb()", "global B; B.x = 7;", "end",
    "function infn()", "global A; step(A); save('f.mat', 'A'); disp(load('f.mat').A), w = whos('-file', 'f.mat'); disp(w.('global'))", "end",
  ]), ["5 2 5 2", "7", "0", "1", "0", "5 2", "1"]);
});

test("a global, or part of one, given as an argument keeps its value while the function changes the global", () => {
  assert.deepEqual(run([
    "global G; G = {[1 2]}; cellpart(G{1}), disp(G{1})",
    "G = struct('a', [1 2]); fieldpart(G.a), disp(G.a)",
    "G = {{[1 2]}}; deep(G{1}{1}), disp(G{1}{1})",
    "G = {[1 2]}; twice(G{1}), disp(G{1})",
    "G = [1 2]; whole(G), disp(G)",
    "function cellpart(x)", "global G; G{1}(1) = 9; disp(x)", "end",
    "function fieldpart(x)", "global G; G.a(1) = 9; disp(x)", "end",
    "function deep(x)", "global G; G{1}{1}(1) = 9; disp(x)", "end",
    "function twice(x)", "cellpart(x); global G; G{1}(2) = 8; disp(x)", "end",
    "function whole(x)", "global G; G(1) = 9; disp(x)", "end",
  ]), ["1 2", "9 2", "1 2", "9 2", "1 2", "9 2", "1 2", "1 2", "9 8", "1 2", "9 2"]);
});

test("a value returned with a handle to a nested function that uses it is a copy", () => {
  assert.deepEqual(run([
    "[a, h] = pair(); a(1) = 9; disp(h())",
    "[c, h, g] = cells(); g(); disp(c{1}), disp(h())",
    "function [a, h] = pair()", "a = [1 2]; h = @n;", "function r = n()", "r = a;", "end", "end",
    "function [c, h, g] = cells()", "c = {[1 2]}; h = @n; g = @m;", "function r = n()", "r = c{1};", "end", "function m()", "c{1}(1) = 5;", "end", "end",
  ]), ["1 2", "1 2", "5 2"]);
});

test("an argument left out of the call and an output not assigned are no error in a function with nested ones", () => {
  assert.deepEqual(run([
    "disp([outer(2) outer(2, 3)]), disp([other(2) other(2, []) other(2, 3)])",
    "disp(counted()), a = two(1), [a, b] = two(1)",
    "disp(maybe()), one(true), one(false), disp(first())",
    "try, needs(), catch e, disp(e.message), end",
    "function r = outer(a, opt)", "if nargin < 2, opt = 10; end", "r = inner();", "function s = inner()", "s = a*opt;", "end", "end",
    "function r = other(a, opt)", "if ~exist('opt', 'var') || isempty(opt), opt = 10; end", "r = inner();", "function s = inner()", "s = a*opt;", "end", "end",
    "function r = counted()", "n = 1; bump(); bump(1); r = n;", "function bump(unused)", "n(1) = n(1) + 1;", "end", "end",
    "function [x, y] = two(k)", "x = k;", "if nargout > 1, sety(); end", "function sety()", "y = x + k;", "end", "end",
    "function [a, b] = maybe()", "a = 1; if nargout > 1, b = 2; show(); end", "function show()", "disp(b)", "end", "end",
    "function r = one(t)", "if t, setr(); end", "function setr()", "r = 4;", "end", "end",
    "function y = first(x)", "if nargin < 1, x = [1 2]; end", "x(1) = 5; y = x;", "end",
    "function r = needs(z)", "r = 1; inner(); function inner(), r = z; end", "end",
  ]), ["20 6", "20 20 6", "3", "a =", "1", "a =", "1", "b =", "2", "1", "ans =", "4", "5 2", "Unrecognized function or variable 'z'."]);
});

test("varargin's values are copies where the function, or one nested in it, can change or keep them", () => {
  assert.deepEqual(run([
    "x = [1 2]; first(x); disp(x), nest(x); disp(x), h = keep(x); x(1) = 9; disp(h())",
    "c = {[1 2]}; first(c{1}), disp(c{1}), first(c{:}), disp(c{1}), s.a = [1 2]; field(s), disp(s.a)",
    "function first(varargin)", "varargin{1}(1) = 9;", "end",
    "function field(varargin)", "varargin{1}.a(1) = 9;", "end",
    "function nest(varargin)", "n(); function n(), varargin{1}(1) = 9; end", "end",
    "function h = keep(varargin)", "h = @readfirst; function y = readfirst(), y = varargin{1}; end", "end",
  ]), Array(6).fill("1 2"));
});

test("load assigns a variable that is global here as the global, and brings a file's global in as one", () => {
  assert.deepEqual(run([
    "A = [1 2]; save('local.mat', 'A'); clear A; global A; A = 42; load('local.mat', 'A'); save('copy.mat', 'A'); s = load('copy.mat'); disp(s.A)",
    "w = whos('A'); disp(w.size), disp(A), show()",
    "function show()", "global A; disp(A)", "end",
  ]), ["1 2", "1 2", "1 2", "1 2"]);
  const dir = mkdtempSync(join(tmpdir(), "sb-scopes-"));
  try {
    const go = (text: string) => {
      const r = spawnSync(process.execPath, [cli, "--matlab", "-c", text], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout.trim().split(/\s+/);
    };
    go("global A; A = 42; save('source.mat', 'A'); B = 1; save('plain.mat', 'B')");
    assert.deepEqual(go("load('source.mat'); w = whos('A'); disp(w.('global')); save('copy.mat', 'A'); w = whos('-file', 'copy.mat'); disp(w.('global'))\nshow()\nfunction show(), global A; disp(A), end"), ["1", "1", "42"]);
    assert.deepEqual(go("load('plain.mat'); w = whos('B'); disp(w.('global'))"), ["0"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("nested functions use and change name-value arguments", () => {
  assert.deepEqual(run([
    "disp([f(1, X=42) f(1)]), disp(g(1, F=[1 2]))",
    "function r = f(a, opts)", "arguments", "a", "opts.X = 7", "end", "r = h();", "function v = h()", "v = opts.X;", "end", "end",
    "function r = g(a, o)", "arguments", "a", "o.F = []", "end", "n(); r = o.F;", "function n()", "o.F(1) = 8;", "end", "end",
  ]), ["42 7", "8 2"]);
});

test("clear all keeps the persistent variables of the functions that are running", () => {
  assert.deepEqual(run([
    "disp([f() f()]), other(); disp(other()), clear all, disp([f() other()])",
    "function r = f()", "persistent n", "if isempty(n), n = 0; end", "n = n + 1; wipe(); r = n;", "end",
    "function r = other()", "persistent n", "if isempty(n), n = 0; end", "n = n + 1; r = n;", "end",
    "function wipe()", "clear all", "end",
  ]), ["1 2", "2", "1 1"]);
});

test("text names cellfun's built-ins and feval's other functions, never a local function that hides one", () => {
  assert.deepEqual(run(["t", "disp([feval('sum', [5 6]) feval(@sum, [5 6]) feval('only', 1)])",
    "function r = sum(x)", "r = -3;", "end", "function r = only(x)", "r = 4;", "end"], { "t.m": [
    "function t", "disp(cellfun('isempty', {[], 1})), disp([feval('sum', [5 6]) feval(@sum, [5 6]) feval('own', 1)])",
    "try, cellfun('sum', {1}), catch e, disp(e.message(1:14)), end", "end",
    "function r = isempty(x)", "r = false;", "end", "function r = sum(x)", "r = -2;", "end", "function r = own(x)", "r = 6;", "end",
  ] }), ["1 0", "11 -2 6", "cellfun: 'sum'", "11 -3 4"]);
});

test("nargin and nargout of a name find the functions the code naming them can call", () => {
  assert.deepEqual(run(["t; disp([nargin('hidden') nargin(@hidden) nargout('hidden')])", "function r = hidden(a, b, c)", "r = 1;", "end"], { "t.m": [
    "function t", "for f = {'hidden', @hidden}, try, disp(nargin(f{1})), catch e, disp(e.message), end, end",
    "try, disp(nargout('hidden')), catch e, disp(e.message), end", "disp([nargin('mine') nargin(@mine) nargout('mine')])", "end",
    "function [a, b] = mine(varargin)", "a = 1; b = 2;", "end",
  ] }), [...Array(3).fill("Unrecognized function or variable 'hidden'."), "-1 -1 2", "3 3 1"]);
});

test("an assignment that fails leaves a structure as it was; field names may have 2048 characters", () => {
  assert.deepEqual(run([
    "s = struct('a', {1, 2}); try, s(0).b = 2; catch, end, try, s(1.5).c.d = 2; catch, end, try, s(1).e(0) = 1; catch, end, try, s(1).f{0} = 1; catch, end",
    "disp(fieldnames(s)), disp(size(s))",
    "q.a = 1; try, q.b(0) = 1; catch, end, try, q.c.d(-1) = 1; catch, end, disp(fieldnames(q)), q.b(2) = 5; disp(q.b)",
    "n = repmat('a', 1, 64); s = struct(n, 1); disp(s.(n)), m = repmat('a', 1, 2048); s = struct(m, 1); disp(isfield(s, m))",
    "try, struct([m 'a'], 1); disp('made'), catch e, disp(e.message(1:18)), end",
  ]), ["{'a'}", "1 2", "{'a'}", "0 5", "1", "1", "Invalid field name"]);
});

test("missing strings of complex numbers, calendar durations as indicators, setxor of converted values, fseek's origin", () => {
  assert.deepEqual(run([
    "x = string([1+2i NaN complex(NaN, 1)]); disp(ismissing(x)), disp(x(1))",
    "disp(ismissing(calmonths([1 2 NaN]), calmonths(1))), disp(ismissing(calmonths([1 NaN]), calmonths(NaN))), disp(ismissing([calmonths(1) caldays(1)], caldays(1)))",
    "[c, i, j] = setxor(uint8(10), [1.1 1.2]); disp(c), disp([i j]), disp(class(c)), disp(isempty(setxor(single(.1), .1)))",
    "f = fopen('t.bin', 'w'); fwrite(f, [1 2 3]); fclose(f); f = fopen('t.bin'); o = typecast(uint64(0), 'double');",
    "disp([fseek(f, 1, o) ftell(f) fseek(f, 1, int8(-1)) ftell(f)]), try, fseek(f, 0, [0 0]); catch e, disp(e.message(1:17)), end, fclose(f);",
  ]), ["0 1 0", "1+2i", "1 0 0", "0 1", "0 1", "1 10", "1 1", "uint8", "1", "0 1 0 1", "fseek: the origin"]);
});

test("a persistent variable has the value a recursive call gave it, read and changed in place", () => {
  assert.deepEqual(run([
    "disp(fib(20)), disp(calls()), disp(seen(1)), disp(nest(1)), disp(place(1)), disp(grow(3)), disp(part(1)), disp(alias())",
    "function r = fib(n), persistent memo c; if isempty(c), c = 0; memo = nan(1, 50); end; c = c + 1;",
    "if n < 2, r = n; elseif ~isnan(memo(n)), r = memo(n); else, memo(n) = fib(n-1) + fib(n-2); r = memo(n); end; if n == 20, calls(c); end, end",
    "function r = calls(v), persistent k; if nargin, k = v; end; r = k; end",
    "function r = seen(n), persistent k; if n, k = 1; seen(0); r = k; else, k = 5; r = k; end, end",
    "function r = nest(n), persistent k; if n, k = 1; in(); r = k; else, k = 8; r = k; end; function in(), k = k + 1; nest(0); k = k + 1; end, end",
    "function r = place(n), persistent v; if n, v = [1 2 3]; w = v; v(2) = numel(place(0)); r = [v w]; else, v(3) = 9; v(4) = 7; r = v; end, end",
    "function r = grow(n), persistent v; if isempty(v), v = 0; end; v = [v n]; v(end+1) = -n; if n, grow(n-1); end; r = v; end",
    "function r = part(n), persistent s; if n, s.a = 1; s.b(3) = part(0); r = [s.a s.b]; else, s.a = 4; s.b = [7 7]; r = 5; end, end",
    "function r = alias(), persistent v; if isempty(v), v = [1 2 3]; end; r = use(v); r = [r v]; function q = use(a), v(1) = 99; q = a; end, end",
  ]), ["6765", "39", "5", "9", "1 4 9 7 1 2 3", "0 3 -3 2 -2 1 -1 0 0", "4 7 7 5", "1 2 3 99 2 3"]);
});
