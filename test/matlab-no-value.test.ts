import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

function run(code: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "matlab-no-value-"));
  try {
    writeFileSync(join(dir, "main.m"), code);
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").filter((l) => l.trim()).map((l) => l.trim());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Each statement runs in a function whose x is assigned only on a path not taken.
test("a variable with no value is an error in every call, subscript and case, never a scalar", () => {
  const reads = [
    "r = numel(x);", "r = isempty(x);", "x(numel(x)+1) = 1;", "r = ~isempty(x);", "r = max(numel(x), 3);", "r = length(x);", "r = size(x);",
    "r = ischar(x);", "r = iscell(x);", "r = isstruct(x);", "r = isreal(x);", "r = isstring(x);", "r = isfield(x, 'a');", "r = isfield(s, x);",
    "r = isequal(x, 1);", "r = isequal(1, x);", "r = strcmp(x, 'a');", "r = upper(x);", "r = num2str(x);", "fprintf('%d', x);", "r = sprintf('%d', x);",
    "r = feval(@isempty, x);", "r = feval('numel', x);", "h = @isempty; r = h(x);", "h = @(t) numel(t); r = h(x);", "r = own(x);", "r = own(1, x);", "vararg(x);",
    "r = m(x);", "r = isKey(m, x);", "switch 1, case x, r = 1; otherwise, r = 2; end", "switch x, case 1, r = 1; otherwise, r = 2; end", "r = A(x);", "r = true && x;",
  ];
  const code = [
    ...reads.map((_, k) => `try, f${k}(1), disp('no error in ${k}'), catch e, disp([e.identifier ' ' e.message]), end`),
    ...reads.map((s, k) => `function f${k}(k)\nif k == 2, x = 1; end\nA = magic(3); s = struct('a', 1); m = containers.Map('a', 1);\n${s}\nend`),
    "function r = own(a, b)\nr = 7;\nend", "function vararg(varargin)\nend",
  ].join("\n");
  assert.deepEqual(run(code), reads.map(() => "MATLAB:UndefinedFunction Unrecognized function or variable 'x'."));
});

test("a variable without a value may still be asked about, assigned into, or not read; one cleared has none", () => {
  assert.deepEqual(run([
    "f(3)", "g()", "h = @(t) numel(t); try, h(), catch e, disp(e.message), end",
    "function f(n)", "disp([exist('x') exist('n')]), disp(true || x)",
    "x(2) = 1; for i = 1:n, x(numel(x)+1) = i; end, disp(x)", "clear x", "try, numel(x), catch e, disp(e.message), end", "x = []; disp(isempty(x))", "end",
    "function g(a)", "try, isempty(a), catch e, disp(e.message), end, disp(exist('a')), persistent p, disp(isempty(p)), global q, disp(numel(q))", "end",
  ].join("\n")), [
    "0     1", "1", "0     1     1     2     3", "Unrecognized function or variable 'x'.", "1",
    "Unrecognized function or variable 'a'.", "0", "1", "0", "Not enough input arguments.",
  ]);
});
