import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Loops, ranges, conditions, varargin and the scope of local functions and persistent variables (audits #2901, #2922,
// #2975): each expected value is MathWorks' documentation's.
const cli = join(__dirname, "..", "src", "cli.js");

function run(main: string[], files: Record<string, string[]> = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-loops-"));
  try {
    writeFileSync(join(dir, "main.m"), main.join("\n") + "\n");
    for (const [name, code] of Object.entries(files)) writeFileSync(join(dir, name), code.join("\n") + "\n");
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").map((l) => l.trim().replace(/ +/g, " ")).filter((l) => l !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a loop over an array without rows runs once a column; a loop that never runs leaves its variable empty", () => {
  assert.deepEqual(run([
    "n = 0; for x = zeros(0, 2), n = n + 1; end, disp(n), disp(size(x))",
    "x = 99; for x = 1:0, end, disp(isequal(x, []))",
    "x = 3; for x = 1:x, end, disp(x)",
    "x = 5; for x = zeros(2, 0), end, disp(isempty(x)), for y = {}, end, disp(isempty(y))",
    "disp(f())",
    "function r = f()",
    "global g",
    "g = 1; for g = [], end, r = h();",
    "end",
    "function r = h()",
    "global g",
    "r = isempty(g);",
    "end",
  ]), ["2", "0 1", "1", "3", "1", "1", "1"]);
});

test("a loop over a range keeps the range's class", () => {
  assert.deepEqual(run([
    "for x = int8(1):int8(2), disp(class(x)), end",
    "for k = int8(127):int8(127), r = k + 1; end, disp(r), disp(class(r))",
    "for c = 'a':'c', disp(c), end",
    "for x = single(1):2, disp(class(x)), end",
    "for x = uint8(5):-2:1, disp(x), end",
    "s = 0; for x = 0:0.25:1, s = s + x; end, disp(s), for x = true:2, disp(class(x)), end",
  ]), ["int8", "int8", "127", "int8", "a", "b", "c", "single", "single", "5", "3", "1", "2.5000", "double", "double"]);
  // (a datetime or duration array too, a column at a time)
  assert.deepEqual(run([
    "for d = datetime(2020,1,1):datetime(2020,1,3), disp(day(d)), end",
    "for d = hours([1 2; 3 4]), disp(hours(d)'), end, for d = hours(1):hours(1):hours(2), disp(hours(d)), end",
    "try, for k = 1:{2}, end, catch e, disp(e.message), end",
  ]), ["1", "2", "3", "1 3", "2 4", "1", "2", "Expected a numeric value, not cell."]);
});

test("colon: scalar real operands in the class's range; an empty operand; equal end points", () => {
  assert.deepEqual(run([
    "disp(size(1:[])), disp(isequal(1e308:0.5:1e308, 1e308)), disp(5:-2:1), disp(numel(0:0.1:0.3))",
    "try, 1:[2 3], catch e, disp(e.message), end",
    "try, (1+1i):2, catch e, disp(e.message), end",
    "try, for k = 1:[2 3], end, catch e, disp(e.message), end",
    "try, int8(127):128, catch e, disp(e.message), end",
    "try, uint8(254):257, catch e, disp(e.message), end",
    "for k = 1:[], disp('ran'), end, disp(class(int8(1):3)), disp(double(int8(120):127))",
  ]), ["1 0", "1", "5 3 1", "4", "Colon operands must be real scalars.", "Colon operands must be real scalars.",
    "Colon operands must be real scalars.", "Colon operands must be in the range of the data type.",
    "Colon operands must be in the range of the data type.", "int8", "120 121 122 123 124 125 126 127"]);
});

test("& and | short-circuit in the conditions of if and while, and nowhere else", () => {
  assert.deepEqual(run([
    "if true | error('evaluated'), disp('or'), end",
    "if false & error('evaluated'), else, disp('and'), end",
    "a = []; if isempty(a) | a(1) > 2, disp('empty'), end",
    "n = 0; while n < 3 & 5, n = n + 1; end, disp(n)",
    "if [1 0] | [0 1], disp('both'), end, if [1 1] & [1 0], disp('no'), else, disp('not all'), end",
    "try, x = true | error('evaluated'); catch e, disp(e.message), end",
    "if [] | 1, disp('no'), else, disp('empty is false'), end",
  ]), ["or", "and", "empty", "3", "both", "not all", "evaluated", "empty is false"]);
  // (nested too, and a function that sees the caller's variables sees them)
  assert.deepEqual(run([
    "if true | error('1') | error('2'), disp('chain'), end, if 1 & 0 & error('3'), else, disp('chain and'), end",
    "if (true | error('4')) && ~(false & error('5')), disp('nested'), end",
    "if [1 0] & [1 1] | [0 1], disp('elements'), end, if ([0 0] & 1) | [1 1], disp('no scalar'), end",
    "f(1)",
    "function f(n)",
    "if nargin == 1 & exist('n', 'var'), disp('exists'), end",
    "if nargin > 1 | exist('n', 'var'), disp('exists or'), end",
    "k = 0; while k < 3 & exist('k', 'var') | k < 1, k = k + 1; end, disp(k)",
    "end",
  ]), ["chain", "chain and", "nested", "elements", "no scalar", "exists", "exists or", "3"]);
});

test("varargin: 0-by-0 without more arguments, and in anonymous functions; an anonymous function giving a text", () => {
  assert.deepEqual(run([
    "disp(sz(1)), disp(sz()), disp(sz(1, 2, 3))",
    "h = @(varargin) numel(varargin); disp([h() h(1, 2) h([1 2 3])])",
    "k = 3; g = @(a, varargin) a + numel(varargin)*k; disp([g(10) g(10, 1, 2)])",
    "f = @() 'a b'; disp(f()), f = @(x, ~)'it''s'; disp(f(1, 2)), f = @(x) x'; disp(f([1 2])), f = @(x)(x)'; disp(f([3 4]))",
    "f = @(varargin) max(varargin{:}); disp(f([1 5], [4 2]))",
    "disp(cellfun(@(varargin) numel(varargin), {1, 2}, {3, 4}))",
    "w = @(varargin) cellfun(@(c) c*k, varargin); disp(w(1, 2)), disp(func2str(h))",
    "function s = sz(x, varargin)",
    "s = size(varargin);",
    "end",
  ]), ["0 0", "0 0", "1 2", "0 2 1", "10 16", "a b", "it's", "1", "2", "3", "4", "4 5", "2 2", "3 6", "@(varargin)numel(varargin)"]);
});

test("a required argument of an arguments block, and a switch value that is no scalar or text, are errors", () => {
  assert.deepEqual(run([
    "try, req(), catch e, disp(e.message), end, disp(req(1)), disp(opt())",
    "try, switch [], case 1, disp(1), otherwise, disp(2), end, catch e, disp(e.message), end",
    "try, switch {1}, case 1, disp(1), end, catch e, disp(e.message), end",
    "switch 'b', case {'a', 'b'}, disp('text'), end, switch \"b\", case 'b', disp('string'), end, switch '', case '', disp('blank'), end",
    "function y = req(x)",
    "arguments",
    "  x",
    "end",
    "y = 3;",
    "end",
    "function y = opt(x)",
    "arguments",
    "  x = 7",
    "end",
    "y = x;",
    "end",
  ]), ["Not enough input arguments.", "3", "7", "SWITCH expression must be a scalar or a character vector.",
    "SWITCH expression must be a scalar or a character vector.", "text", "string", "blank"]);
});

test("a file's local functions are its own: a program's are not seen by the function files it calls, nor by their handles", () => {
  const helper = ["function r = helper()", "r = 2;", "end"];
  assert.deepEqual(run([
    "disp([helper() ext() exth()])",
    "disp(feval(@helper))",
    "function r = helper()",
    "r = 1;",
    "end",
  ], { "helper.m": helper, "ext.m": ["function r = ext()", "r = helper();", "end"],
    "exth.m": ["function r = exth()", "h = @helper; r = h();", "end"] }), ["1 2 2", "1"]);
  // (without a helper.m, the name is undefined there)
  assert.deepEqual(run(["try, ext(), catch e, disp(e.message), end", "function r = helper()", "r = 1;", "end"],
    { "ext.m": ["function r = ext()", "r = helper();", "end"] }), ["Unrecognized function or variable 'helper'."]);
});

test("persistent variables of same-named local functions in different files are separate", () => {
  const counter = (f: string) => [`function r = ${f}()`, "r = tick();", "end", "function n = tick()", "persistent k",
    "if isempty(k), k = 0; end", "k = k + 1; n = k;", "end"];
  assert.deepEqual(run(["disp([f() g() f() g()]), disp([tick() tick()])", "function n = tick()", "persistent k",
    "if isempty(k), k = 10; end", "k = k + 1; n = k;", "end"], { "f.m": counter("f"), "g.m": counter("g") }), ["1 1 2 2", "11 12"]);
});
