import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's variables hold values: changing b never changes the a it was taken from. And persistent variables keep what a
// nested function gives them (audit B4348, items 6, 9 and 10; B6080, item 2).

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-values-"));
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim().split("\n").map((l) => l.trim().replace(/ +/g, " "));
}

// each: a value x, a way to take b (or p, q) from it, a change; x must be as before
const WAYS: [x: string, take: string, change: string][] = [
  ["[1 2]", "[b] = x;", "b(1) = 9;"],
  ["{[1 2], 'q'}", "[b] = x;", "b{1}(1) = 9;"],
  ["struct('a', [1 2])", "[b] = x;", "b.a(1) = 9;"],
  ["[\"a\" \"b\"]", "[b] = x;", "b(1) = \"z\";"],
  ["datetime(2020, 1, 1:2)", "[b] = x;", "b(1) = x(2);"],
  ["[1 2]", "[b] = (x);", "b(1) = 9;"],
  ["[1 2]", "[c] = x; [b] = c;", "b(1) = 9;"],
  ["struct('a', [1 2])", "[b] = x.a;", "b(1) = 9;"],
  ["{[1 2], [3 4]}", "[p, q] = x{:};", "p(1) = 9; q(1) = 9;"],
  ["struct('a', {[1 2], [3 4]})", "[p, q] = x.a;", "p(1) = 9; q(1) = 9;"],
  ["[1 2]", "[p, q] = deal(x);", "p(1) = 9;"],
  ["struct('a', {[1 2], [3 4]})", "b = num2cell(x);", "b{1}.a(1) = 9;"],
  ["struct('a', {[1 2], [3 4]})", "b = num2cell(x, 2);", "b{1}(1).a(1) = 9;"],
  ["struct('a', {{[1 2]}})", "b = struct2cell(x);", "b{1}{1}(1) = 9;"],
  ["{[1 2], struct('a', [3 4])}", "b = x;", "b{2}.a(1) = 9;"],
];

test("changing a value taken from another one leaves that one alone, at the top level, in a function and with the compiler forced", () => {
  const body = ([x, take, change]: (typeof WAYS)[number]) => `x = ${x}; y = {${x}}; ${take} ${change}`;
  const top = run([...WAYS.map((w) => `${body(w)} fprintf('%d', isequal(x, y{1})); clear b c p q`), "fprintf('\\n')"]);
  assert.deepEqual(top, ["1".repeat(WAYS.length)]);
  const fns = [...WAYS.map((_, k) => `fprintf('%d', f${k}())`), "fprintf('\\n')", ...WAYS.map((w, k) => `function r = f${k}(), ${body(w)} r = isequal(x, y{1}); end`)];
  assert.deepEqual(run(fns), ["1".repeat(WAYS.length)]);
  assert.deepEqual(run(fns, { SAGEBRUSH_MATLAB_JIT: "force" }), ["1".repeat(WAYS.length)]);
  // (the compiler takes numbers and numeric arrays: this one it does compile)
  const num = ["disp(g(3))", "function s = g(n), x = zeros(1, n); s = 0; for k = 1:n, x(k) = k; end, [b] = x; b(1) = 9; for k = 1:n, s = s + x(k); end, s = 10*s + b(1); end"];
  assert.deepEqual(run(num), ["69"]);
  assert.deepEqual(run(num, { SAGEBRUSH_MATLAB_JIT: "force" }), ["69"]);
});

test("a function's change of [b] = its argument stays in the function", () => {
  assert.deepEqual(run(["x = [1 2]; c = {[1 2]}; g(x); h(c); disp(x), disp(c{1})",
    "function g(a), [b] = a; b(1) = 5; end", "function h(a), [b] = a; b{1}(1) = 5; end"]), ["1 2", "1 2"]);
});

test("persistent variables: changed by a nested function, and apart for two functions' nested ones of one name", () => {
  const nested = (name: string, start: number) => [`function r = ${name}()`, "  function v = inc()", "    persistent x", `    if isempty(x), x = ${start}; end`,
    "    x = x + 1; v = x;", "  end", "  r = inc();", "end"];
  assert.deepEqual(run(["disp([cnt() cnt()])", "disp([left() right() left() right()])", "disp([deep() deep()])", "disp([own() own()])", "disp([hnd() hnd()])",
    "function r = cnt()", "  persistent n", "  if isempty(n), n = 0; end", "  function inc(), n = n + 1; end", "  inc(); r = n;", "end",
    ...nested("left", 0), ...nested("right", 100),
    // (a part of it, two levels down)
    "function r = deep()", "  persistent c", "  if isempty(c), c = {[0 0]}; end", "  function a()", "    function b(), c{1}(2) = c{1}(2) + 1; end", "    b();", "  end",
    "  a(); r = c{1}(2);", "end",
    // (the nested function's own argument of the name is another variable)
    "function r = own()", "  persistent n", "  if isempty(n), n = 10; end", "  function inc(n), n = n + 1; end", "  inc(n); n = n + 1; r = n;", "end",
    "function r = hnd()", "  persistent n", "  if isempty(n), n = 0; end", "  function up(k), n = n + k; end", "  cellfun(@up, {1, 2}); r = n;", "end",
  ]), ["1 2", "1 101 2 102", "1 2", "11 12", "3 6"]);
});

test("a persistent variable is one variable for all calls of its function: a call of itself changes it at once", () => {
  // (each expected value from the calls written out by hand; MathWorks' page of persistent: the value is kept in memory
  // between calls to the function)
  assert.deepEqual(run([
    "disp(count(3)), disp(count(0)), disp(list(4)), disp(after(2)), disp(held()), disp(size(grow(3)))",
    "setmin(1); disp(setmin(0))",
    "h = maker(); disp([h() h()])",
    "one = shared(); two = shared(); disp([one() two() one() two()])", "inner(2); disp(inner(-1)); outer(2); disp(outer(-1))", "keep = kept(); kept(5); keep(); disp(kept())",
    // (count: 4 calls, then a fifth)
    "function r = count(n), persistent c; if isempty(c), c = 0; end; c = c + 1; if n > 0, count(n - 1); end; r = c; end",
    "function r = list(n), persistent q; q(end+1) = n; if n > 0, list(n - 1); end; r = q; end",
    // (c is read after the inner call: 10, 10 + 10, 20 + 10)
    "function r = after(n), persistent c; if isempty(c), c = 0; end; if n == 0, c = 10; r = c; return, end; r = after(n - 1) + c; end",
    // (an argument keeps the value it was given while the variable it came from changes)
    "function r = held(k), persistent v; if nargin, v(1) = 100; r = 0; return, end; v = [1 2 3]; r = [show(v) v]; end",
    "function r = show(a), held(1); r = a; end",
    "function r = grow(n), persistent m; if isempty(m), m = []; end; m = [m; grown(n)]; r = m; end",
    "function r = grown(n), r = n; if n > 0, grow(n - 1); end; end",
    // (reviews of the pull request: a nested function changes the newer value; clear all inside a running nested function)
    "function y = setmin(k), persistent n; if isempty(n), n = 0; end; if k == 1, setmin(2); ensure(); elseif k == 2, n = 10; end; y = n;",
    "  function ensure(), n = max(n, 1); end", "end",
    "function h = maker(), h = @next;", "  function y = next(), persistent n; if isempty(n), n = 0; end; n = n + 1; wipe(); y = n; end", "end",
    "function wipe(), clear all, end",
    // (two handles of two calls count one variable; a call before the count, without and with a nested function)
    "function h = shared(), persistent n; if isempty(n), n = 0; end; h = @up; function y = up(), n = n + 1; y = n; end, end",
    "function y = inner(k), persistent n; if isempty(n), n = 0; end; if k < 0, y = n; return, end; if k > 0, inner(k - 1); end; n = n + 1; y = n; end",
    "function y = outer(k), persistent n; if isempty(n), n = 0; end; if k < 0, y = n; return, end; if k > 0, outer(k - 1); end; up(); y = n; function up(), n = n + 1; end, end",
    "function o = kept(v), persistent n; if isempty(n), n = 0; end; if nargin, n = v; end; o = n; if ~nargin && n == 0, o = @keep; end",
    "  function keep(), n = max(n, 1); end", "end",
  ]), ["4", "5", "4 3 2 1 0", "30", "1 2 3 100 2 3", "1 1", "10", "1 2", "1 2 3 4", "3", "3", "5"]);
});
