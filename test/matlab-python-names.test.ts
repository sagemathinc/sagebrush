import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matlabPathFileToPython, matlabToPython } from "../src/matlab";

// A MATLAB program is translated to Python, whose built-in names (len, isinstance, max, ...) are ordinary names for a
// MATLAB variable or parameter: the translation must not call one by its bare name (src/matlab.ts pyName).

const cli = join(__dirname, "..", "src", "cli.js");
const lines = (...l: string[]) => l.join("\n") + "\n";

function run(files: Record<string, string>, env: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-pynames-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function python(code: string, input = ""): any {
  const r = spawnSync("python3", ["-c", code], { encoding: "utf8", input, maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

// ("end" is the last subscript of the dimension: the page "Array Indexing"; c{:} and s.row stand for their values:
// "Comma-Separated Lists")
test("a variable or a parameter named len beside end and a comma-separated list", () => {
  assert.equal(run({ "main.m": lines("A = [1 2; 3 4];", "len = size(A, 2);", "s.row = 1; c = {2};", "disp(A(s.row, end))", "disp(A(c{:}, end))", "A(s.row, end) = 7; A(end, c{:}) = 8;", "disp(A), disp(len)", "g(A, 5, c)",
    "function g(A, len, c)", "  disp(A(c{:}, end) + len), A(c{:}, end) = len; disp(A)", "end") }),
    lines("     2", "     4", "     1     7", "     3     8", "     2", "    13", "     1     7", "     3     5"));
});

/** a program part using the variable N in every kind of statement; it calls no function whose name is also Python's */
const body = (N: string) => lines(
  "A = [1 2 3; 4 5 6]; c = {2, 3}; s = struct('row', {1, 2}); q.r = 2; q.w = A; m = containers.Map(); m('k') = A;",
  "disp([A(q.r, end) A(c{:}) A(q.r, end - 1) q.w(q.r, end) A(c{1}, end)]), A(q.r, end + 1) = 9; A(:, end) = []; disp(A(end, q.r))",
  "x = m('k'); disp(x(q.r, end)), d = {A, {5, 6}}; disp(d{2}{end}), disp(d{1}(q.r, end)), d{end + 1} = 4; disp(numel(d))",
  "[s.row] = deal(3, 4); [s(2).row, d{1:2}] = deal(7, 8, 9); disp([s.row d{1:2}]), f = @(u) A(q.r, end) + u; disp(f(1))",
  "g = @(varargin) numel(varargin); disp(g(1, 2)), t = 0; for k = 1:3, if k == 2, continue, end, t = t + k; end, disp(t)",
  "for k = A, t = t + k(end); end, while t > 5 && t < 100 | t == 7, t = t - 4; end, disp(t)",
  "switch 'ab', case {'x', 'ab'}, disp('hit'), otherwise, disp('miss'), end, switch 3, case 3, disp('three'), end",
  "try, error('My:id', 'no'); catch e, disp(e.identifier), end, try, A(9, 9), catch, disp('caught'), end",
  "z = [A; A](end); disp(z), 5 + 1, c{:}, B = A'; B(c{1}, :) = []; disp(size(B)), w = 1:2:7; w(end) = []; disp(w), h = 3i; disp(h)",
  `${N} = ${N} + 1; disp(${N}), ${N}(end + 1) = 4; disp(${N}(q.r, end)), disp(${N}(end)), v = @() ${N}(end); disp(v())`).replace("z = [A; A](end)", "z = A(end)").replace(`disp(${N}(q.r, end)), `, `disp(${N}(q.r - 1, end)), `);
const func = (name: string, N: string) => `function r = ${name}(${N}, y, varargin)\n  arguments\n    ${N} (1,:) double\n    y (1,1) double {mustBePositive} = 3\n  end\n`.replace(", varargin", "") + body(N) +
  `  r = ${N}(1) + y; clear A\n  r = r + inner(1);\n  function r = inner(k), r = k + ${N}(end); end\nend\n`;
const cls = (names: string[]) => lines("classdef Kl", "  properties", "    p = [1 2 3]", "  end", "  methods",
  ...names.map((N) => `    function r = m_${N}(o, ${N}), c = {1}; o.p(c{:}, end) = ${N}; r = o.p(c{:}, end) + ${N}(end); end`), "  end", "end");

const pythonNames = () => python("import builtins, json; print(json.dumps([n for n in dir(builtins) if n[0] != '_']))") as string[];

test("the code a program is translated to reads no name of Python's but globals and locals", () => {
  const names = (code: string) => python("import ast, builtins, json, sys\nprint(json.dumps(sorted({n.id for n in ast.walk(ast.parse(sys.stdin.read())) if isinstance(n, ast.Name) and hasattr(builtins, n.id)})))", code);
  const got = new Set<string>([...names(matlabToPython("zz = 1;\n" + body("zz") + "r = fn(2);\nclear zz\n" + func("fn", "zz"), "main.m")), ...names(matlabPathFileToPython(cls(["zz"]), "Kl", "/a/Kl.m")),
    ...names(matlabPathFileToPython(func("fn", "zz"), "fn", "/a/fn.m")), ...names(matlabPathFileToPython("zz = 1;\n" + body("zz"), "sc", "/a/sc.m"))]);
  assert.deepEqual([...got].sort(), ["globals", "locals"]);
});

test("every built-in name of Python's as a variable, a parameter and a method's parameter: the same output as another name", () => {
  const all = pythonNames();
  assert.ok(all.includes("len") && all.includes("isinstance") && all.length > 100);
  const program = (ns: string[]) => ({ "Kl.m": cls(ns), "main.m": ns.map((n) => `${n} = 1;\n`).join("") + "o = Kl();\n" +
    ns.map((n) => `disp('=='), disp(f_${n}(2)), disp(m_${n}(o, 5))\n`).join("") + "disp('==')\n" + body(ns[0]) + ns.map((n) => func(`f_${n}`, n)).join("") });
  const [, want, top] = run(program(["zz"])).split("==\n");
  const got = run(program(all)).split("==\n");
  assert.equal(got.length, all.length + 2);
  all.forEach((n, k) => assert.equal(got[k + 1], want, n));
  assert.equal(got[all.length + 1], top);
});
