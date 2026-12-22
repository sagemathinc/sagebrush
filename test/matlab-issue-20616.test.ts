import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Silent wrong results in MATLAB mode (#20616 and an audit of conversions, histograms and lookups): each expected
// value is MathWorks' documentation's.
const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[], files: Record<string, string> = {}, status = 0) {
  const dir = mkdtempSync(join(tmpdir(), "sb-20616-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    for (const [name, data] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), data);
    }
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, status, r.stderr);
    return status ? r.stderr : r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("get of several objects and properties: a row for each object, a column for each property", () => {
  const out = run([
    "h = plot(ones(2)); set(h(2), 'LineWidth', 3);",
    "v = get(h, {'LineWidth', 'MarkerSize', 'Type'}); disp(size(v)), disp([v{1, 1:2} v{2, 1:2}]), disp(v{2, 3})",
    "v = get(h(2), {'LineWidth', 'MarkerSize'}); disp(size(v)), disp([v{:}])",
  ]);
  assert.ok(out.startsWith("     2     3\n    0.5000    6.0000    3.0000    6.0000\nline\n     1     2\n     3     6\n"), out);
});

test("eps of an array: each element's spacing, in its precision", () => {
  assert.equal(run([
    "disp(isequal(eps([1 2; 1000 0]), [2^-52 2^-51; 2^-43 2^-1074]))",
    "disp(isequal(eps([realmin -realmin/4 realmax]), [2^-1074 2^-1074 2^971]))",
    "disp(isnan(eps([NaN -Inf 1])))",
    "e = eps(single([1 100; 0 1e-44])); disp(class(e)), disp(isequal(e, single([2^-23 2^-17; 2^-149 2^-149])))",
    "disp(isnan(eps(single(Inf)))), disp(size(eps(ones(2, 3, 2)))), disp(size(eps(zeros(0, 3)))), disp(eps(4i) == eps(4))",
  ]), "   1\n   1\n   1   1   0\nsingle\n   1\n   1\n     2     3     2\n     0     3\n   1\n");
});

test("exist(name, 'class') finds class files and built-in classes, and nothing else", () => {
  assert.equal(run([
    "disp([exist('Box1', 'class') exist('ns.Box2', 'class') exist('Box3', 'class') exist('containers.Map', 'class')])",
    "disp([exist('f', 'class') exist('nope', 'class') exist('sin', 'class')])",
  ], {
    "Box1.m": "% a class\n%{\nfunction\n%}\n\nclassdef Box1\n  properties\n    v\n  end\nend\n",
    "+ns/Box2.m": "classdef(Sealed) Box2\nend\n",
    "@Box3/Box3.m": "classdef Box3 < handle\nend\n",
    "f.m": "function y = f(x)\n% classdef\ny = x;\nend\n",
  }), "     8     8     8     8\n     0     0     0\n");
});

test("arguments (Output): outputs are converted and validated", () => {
  assert.equal(run([
    "disp(class(conv(3.7))), disp(conv(3.7)), disp(size(shape([1; 2; 3])))",
    "try, s(1); catch e, disp(e.message), end",
    "try, pos(-1); catch e, disp(e.identifier), disp(e.message), end",
    "try, [a, b] = two(-1); catch e, disp(e.message), end, a = two(-1); disp(a)",
    "try, x = unset(); catch e, disp(e.identifier), end",
    "disp(same(1)), disp(nested(1)), try, nested(3); catch e, disp(e.message), end",
    "function r = conv(x), arguments (Input)", "x", "end", "arguments (Output)", "r (1,1) int8", "end", "r = x;", "end",
    "function r = shape(x)", "arguments (Output)", "r (1,:)", "end", "r = x;", "end",
    "function y = s(x)", "arguments (Output)", "y struct", "end", "y = x;", "end",
    "function y = pos(x)", "arguments (Output)", "y {mustBePositive}", "end", "y = x;", "return", "end",
    "function [y, z] = two(x)", "arguments (Output)", "y double", "z {mustBePositive}", "end", "y = x; z = x;", "end",
    "function y = unset()", "arguments (Output)", "y double", "end", "end",
    "function x = same(x)", "arguments (Output)", "x (1,2) double", "end", "x = x + 1;", "end",
    "function y = nested(x)", "arguments (Output)", "y {mustBeLessThan(y, 2)}", "end", "y = 0; add(x);", "function add(k), y = y + k; end", "end",
  ]).replace(/ +/g, " "), [
    "int8", " 4", " 1 3",
    "Invalid output 'y'. Value must be of type struct or be convertible to struct.",
    "MATLAB:validators:mustBePositive", "Invalid output 'y'. Value must be positive.",
    "Invalid output 'z'. Value must be positive.", " -1",
    "MATLAB:unassignedOutputs", " 2 2", " 1", "Invalid output 'y'. Value must be less than 2.", "",
  ].join("\n"));
  assert.match(run(["f(1)", "function r = f(x)", "arguments (Output)", "r {mustBeNegative}", "end", "r = x;", "end"], {}, 1),
    /Invalid output 'r'\. Value must be negative\.\s+Error in f \(line 4\)/);
  assert.match(run(["f(1)", "function r = f(x)", "arguments (Output)", "r = 1", "end", "r = x;", "end"], {}, 1),
    /an output argument cannot have a default value/);
});

test("find(x, n, 'last') gives every match when n is more than there are", () => {
  assert.equal(run([
    "disp(find([1 1], 3, 'last')), disp(find([1; 0; 1], 3, 'last')), disp(size(find([1 1], 0, 'last')))",
    "[i, j, v] = find([5 0; 0 6], 3, 'last'); disp([i j v])",
  ]), "     1     2\n     1\n     3\n     1     0\n     1     1     5\n     2     2     6\n");
});

test("max and min skip a NaN before an infinity", () => {
  assert.equal(run([
    "[m, i] = max([NaN -Inf]); disp([m i])",
    "[m, i] = min([NaN Inf; NaN NaN; 3 NaN], [], 2); disp([m i])",
    "[m, i] = max(single([NaN NaN; -Inf -Inf]), [], 'all', 'linear'); disp(class(m)), disp([m i])",
  ]), "  -Inf     2\n   Inf     2\n   NaN     1\n     3     1\nsingle\n  -Inf     2\n");
});

test("isfield of a string array; svd's output form; computer('arch')", () => {
  assert.equal(run([
    "s = struct('a', 1); t = isfield(s, [\"a\" \"b\"; \"c\" \"a\"]); disp(class(t)), disp(t), disp(isfield(s, \"a\")), disp(isfield(1, [\"a\" \"b\"]))",
    "A = [3 0; 0 4; 0 0]; disp(svd(A, \"matrix\")), disp(svd(A, 'econ', 'matrix')), disp(svd(A, \"vector\"))",
    "[~, S, ~] = svd(A, \"vector\"); disp(S)",
    "[U, S, V] = svd(A', 0); disp([size(U) size(S) size(V)]), [U, S, V] = svd(A, \"matrix\"); disp([size(U) size(S) size(V)])",
    "disp(computer('arch')), disp(computer)",
  ]), "logical\n   1   0\n   0   1\n   1\n   0\n     4     0\n     0     3\n     0     0\n     4     0\n     0     3\n     4\n     3\n     4\n     3\n"
    + "     2     2     2     3     3     3\n     3     3     3     2     2     2\nglnxa64\nGLNXA64\n");
});
