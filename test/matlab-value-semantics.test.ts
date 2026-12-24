import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's value semantics (a value held in two places changes in one), and the class rules of growing and joining
// arrays, against MathWorks' pages.

const CLI = join(__dirname, "..", "src", "cli.js");

/** each row, [code, its output's lines joined by "|", spaces squeezed], run in one program with its own functions; an
 * error is shown as "error: " and its message */
function rows(table: [string, string][], functions = "") {
  const dir = mkdtempSync(join(tmpdir(), "sb-values-"));
  try {
    const code = table.map(([c], k) => `disp('#${k}'); try\n${c}\ncatch e, disp(['error: ' e.message]); end\nclear variables`);
    writeFileSync(join(dir, "main.m"), code.join("\n") + "\n" + functions + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    const got = r.stdout.split(/^#\d+\n/m).slice(1).map((s) => s.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean).join("|"));
    assert.deepEqual(table.map(([c], k) => [c, got[k]]), table);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a for loop iterates over the value its array had when the loop started", () => {
  rows([
    ["a = [1 2]; for k = a; a(2) = 3; end; disp(k)", "2"],
    ["a = {[1 2],[3 4]}; for k = a; a{2}(1) = 9; end; disp(k{1})", "3 4"],
    ["a = struct('f',{1,[3 4]}); for k = a; a(2).f = 9; end; disp(k.f)", "3 4"],
    ["a = [\"a\" \"b\"]; for k = a; a(2) = \"z\"; end; disp(k)", "b"],
    ["a.f = [1 2]; for k = a.f; a.f(2) = 9; end; disp(k)", "2"],
    ["a = {[1 2]}; for k = a{1}; a{1}(2) = 9; end; disp(k)", "2"],
    ["for t = [hours(1) hours(2)], disp(t), end", "1 hr|2 hr"],
    ["for k = int8([1 2]), k(2) = 5; disp(k), end; for k = [true false], disp(class(k)), end", "1 5|2 5|logical|logical"],
  ]);
});

test("concatenation copies the elements of cells and structs", () => {
  rows([
    ["a = zeros(1,2); c = {}; for k = 1:2; a(k) = k; c = [c a]; end; disp([c{:}])", "1 0 1 2"],
    ["a.x = [0 0]; S = struct('x',{}); for k = 1:2; a.x(k) = k; S = [S a]; end; disp([S.x])", "1 0 1 2"],
    ["c = {[1 2]}; d = [c {3}]; d{1}(1) = 9; disp(c{1})", "1 2"],
    ["c = {[1 2]}; d = [c; {3}]; c{1}(1) = 9; disp(d{1})", "1 2"],
    ["c = {[1 2]}; d = horzcat(c, {3}); d{1}(1) = 9; disp(c{1})", "1 2"],
    ["c = {[1 2]}; d = cat(3, c, c); d{1}(1) = 9; disp([c{1} d{2}])", "1 2 1 2"],
    ["c = {[1 2]}; d = c'; d{1}(1) = 9; disp(c{1})", "1 2"],
    // (a variable grown by [c x]: its old elements move, once)
    ["c = {[1 2]}; c = [c c]; c{1}(1) = 9; disp([c{:}])", "9 2 1 2"],
    ["s.a = {[1 2]}; s.a = [s.a s.a]; s.a{1}(1) = 9; disp(s.a{2})", "1 2"],
    ["c = {[1 2]}; d = c; c = [c {3}]; c{1}(1) = 9; disp(d{1})", "1 2"],
    ["c = {[1 2]}; d = grown(c); d{1}(1) = 9; disp(c{1})", "1 2"],
    ["c = {}; c{end+1} = [1 2]; d = c; c{end+1} = 3; d{end+1} = 4; c{1}(1) = 9; disp([d{:} numel(c)])", "1 2 4 2"],
    ["c = {1;2}; c{end+1} = 3; disp(size(c)); c = {}; c{end+1} = 3; c{end+1} = 3; disp(size(c))", "3 1|1 2"],
    ["c = {1,2;3,4}; c = [c;{5,6}]; c = [c {7;8;9}]; disp([c{:}])", "1 3 5 2 4 6 7 8 9"],
  ], "function c = grown(c)\nc = [c {3}];\nend");
});

test("one value assigned to several places is a copy in each", () => {
  rows([
    ["c = {}; c(1:2) = {[1 2]}; c{1}(1) = 3; disp(c{2})", "1 2"],
    ["c = cell(2,2); c(1,:) = {{[1 2]}}; c{1,1}{1}(1) = 3; disp(c{1,2}{1})", "1 2"],
    ["c = {[1 2],[3 4]}; [a,b] = c{:}; a(1) = 5; disp(c{1})", "1 2"],
    ["s = struct('a',{[1 2],[3 4]}); [a,b] = s.a; a(1) = 5; disp(s(1).a)", "1 2"],
    ["x = [1 2]; s = struct('a',{0,0}); [s.a] = deal(x); s(1).a(1) = 5; disp([s(2).a x])", "1 2 1 2"],
    ["c = {[1 2]}; c{1}; ans(1) = 9; disp(c{1})", "1 2"],
    ["x = [\"a\" \"b\"]; y = string(x); y(1) = \"z\"; disp(x)", "\"a\" \"b\""],
    ["x = [1 2]; y = diff(x, 0); y(1) = 9; disp(x)", "1 2"],
  ]);
});

test("function arguments, outputs and captured values are not shared", () => {
  rows([
    ["x = [1 2]; y = same(x); y(1) = 9; disp(x)", "1 2"],
    ["x = [1 2]; f = @same; y = f(x); y(1) = 9; disp(x)", "1 2"],
    ["x = [1 2]; f = @(t) t; y = f(x); y(1) = 9; disp(x)", "1 2"],
    ["x = [1 2]; y = args(x, x); y{1}(1) = 9; disp([x y{2}])", "1 2 1 2"],
    ["a = {[1 2]}; f = @() a{1}; b = f(); b(1) = 9; disp(f())", "1 2"],
    ["c = {[1 2],[3 4]}; d = cellfun(@(t) t, c, 'UniformOutput', false); d{1}(1) = 9; disp(c{1})", "1 2"],
    ["x = [1 2]; nested(x); disp(x)", "1 2"],
    ["x = [1 2]; f = holder(x); x(1) = 9; disp(f())", "1 2"],
    ["disp(shares())", "1 2"],
    ["global g; g = [1 2]; reads(g)", "1 2"],
    // (a global is copied when it is changed while an argument holds its value, and only then)
    ["global g; g = [1 2]; twice(g); disp(g)", "1 7|1 2|5 6"],
    ["global g; g = [1 2]; try, fails(g); catch, end; g(1) = 4; disp(g)", "4 2"],
    ["global g; g = {[1 2],3}; braces(g)", "1 2"],
  ], [
    "function x = same(x)\nend",
    "function varargin = args(varargin)\nend",
    "function nested(x)\nh();\n  function h()\n  x(1) = 9;\n  end\nend",
    "function f = holder(x)\nf = @h;\n  function r = h()\n  r = x;\n  end\nend",
    "function r = shares()\nx = [1 2]; r = h(x);\n  function r = h(y)\n  x(1) = 9; r = y;\n  end\nend",
    "function reads(x)\nglobal g; g(1) = 9; disp(x)\nend",
    "function twice(x)\nglobal g; g(2) = 7; other(g); g(2) = 6; disp(x)\nend",
    "function other(y)\nglobal g; g(1) = 5; disp(y)\nend",
    "function fails(x)\nerror('no')\nend",
    "function braces(x)\nglobal g; [g{1:2}] = deal(9); disp(x{1})\nend",
  ].join("\n"));
});

test("an integer array rounds and saturates what is assigned into it, integers and singles too", () => {
  rows([
    ["x = 0; for k = uint8(1):uint8(2); x(end+1) = k-2; end; disp(x)", "0 0 0"],
    ["for k = 5:-2:uint8(3), disp(class(k)), end; for k = single(1):1, disp(class(k)), end", "uint8|uint8|single"],
    ["a = uint8(1); a(end+1) = int8(-1); a(1) = int16(300); disp(a)", "255 0"],
    ["a = int8([1 2]); a(:) = uint16([200 5]); disp(a)", "127 5"],
    ["a = uint8(0); a(2) = single(0.49999997); disp(a)", "0 0"],
    ["a = int32(0); a(2) = single(2^31); disp(a)", "0 2147483647"],
    ["disp(int32([0.49999999999999994 0.5 -0.5 2.5 -2.5 NaN]))", "0 1 -1 3 -3 0"],
    ["x = false; x(2) = 1i;", "error: Complex values cannot be converted to logicals."],
    ["x = int8([1 2]); x(1) = 2i;", "error: Complex int8 values are not supported in Sagebrush."],
  ]);
});

test("char joined with integers is char; numbers joined with strings are strings, one each", () => {
  rows([
    ["x = ['A' uint8(66)]; disp(x); disp(class(x))", "AB|char"],
    ["x = [int16(65); 'B']; disp(x'); disp(class(x))", "AB|char"],
    ["disp([\"a\" 1:2])", "\"a\" \"1\" \"2\""],
  ]);
});

test("strings joined by + and compared expand to each other's size; a missing string equals nothing", () => {
  rows([
    ["disp([\"a\" \"b\"] + [\"1\";\"2\"])", "\"a1\" \"b1\"|\"a2\" \"b2\""],
    ["disp(\"a\" + [1 2])", "\"a1\" \"a2\""],
    ["disp(\"a\" + 0.5); disp(-2 + \"b\"); disp(\"a\" + true); disp(\"a\" + 2i)", "a0.5|-2b|atrue|a0+2i"],
    ["s = \"a\"; s(3) = \"c\"; disp(\"x\" + s(2)); m = s(2)", "<missing>|m =|<missing>"],
    ["disp([\"a\" \"b\"] + [\"c\" \"d\" \"e\"])", "error: Arrays have incompatible sizes for this operation."],
    ["disp([\"a\" \"b\"] == [\"a\";\"b\"])", "1 0|0 1"],
    ["s = \"a\"; s(3) = \"c\"; disp(s == s)", "1 0 1"],
  ]);
});

test("sparse matrices of a named class, and the storage an element set to zero keeps", () => {
  rows([
    ["s = speye(1,1,\"logical\"); s(1,2) = 2; disp(full(s)); disp(class(s))", "1 1|logical"],
    ["disp(class(speye(2,\"single\"))); disp(class(sparse(2,2,\"logical\"))); disp(class(spalloc(2,2,2,\"single\")))", "single|logical|single"],
    ["s = speye(2); s(1,1) = 0; disp([nnz(s) nzmax(s)])", "1 2"],
  ]);
});
