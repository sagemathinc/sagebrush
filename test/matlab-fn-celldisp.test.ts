import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// celldisp (lib/_matlab_fn/data_celldisp.py).  The expected text is made here from the documented layout: a line of one
// space, the name and index, a line of one space, the element as disp shows it (an empty line after numbers, none after
// text), a line of one space.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[], cwd?: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000, cwd });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const text = (at: string, body: string) => ` \n${at} =\n \n${body}\n \n`;
const num = (at: string, body: string) => text(at, body + "\n");
const message = (call: string) => `try, ${call}, catch e, disp(e.message), end`;

test("celldisp: a row or a column by one index, a matrix by two and column by column, the cells inside by further braces", () => {
  assert.equal(run(["kit = {'saw', 8; [6 7; 8 9], {'nail', {-2}}};", "celldisp(kit)"]),
    text("kit{1,1}", "saw") + num("kit{2,1}", "     6     7\n     8     9") + num("kit{1,2}", "     8")
    + text("kit{2,2}{1}", "nail") + num("kit{2,2}{2}{1}", "    -2"));
  assert.equal(run(["col = {'peg'; {8; 'cog'}; {6, 7}};", "celldisp(col)"]),
    text("col{1}", "peg") + num("col{2}{1}", "     8") + text("col{2}{2}", "cog") + num("col{3}{1}", "     6") + num("col{3}{2}", "     7"));
  assert.equal(run(["one = {9};", "celldisp(one)"]), num("one{1}", "     9"));
});

test("celldisp: elements of each numeric class, logical and rows of characters", () => {
  assert.equal(run(["v = {int8([4 -6]), single(0.5), [NaN -Inf 0.25], true, 6-7i, ['up'; 'on']};", "celldisp(v)"]),
    num("v{1}", "    4   -6") + num("v{2}", "    0.5000") + num("v{3}", "       NaN      -Inf    0.2500") + num("v{4}", "   1")
    + num("v{5}", "   6.0000 - 7.0000i") + text("v{6}", "up\non"));
});

test("celldisp: the name is the argument given, else the variable's, else ans", () => {
  const nine = (name: string) => num(name + "{1}", "     9");
  assert.equal(run([
    "w = {9}; s.f = w;",
    "celldisp(w, 'my list')", 'celldisp(w, "q.r")',
    "celldisp({9})", "celldisp(s.f)", "h = @celldisp; h(w)",
    "inside(w)", "g = @(z) celldisp(z); g(w)",
    "for k = 1:2, celldisp(w), end",
    "function inside(arg), celldisp(arg), end",
  ]), ["my list", "q.r", "ans", "ans", "ans", "arg", "z", "w", "w"].map(nine).join(""));
  // (a name a reactive notebook changed is shown as written)
  assert.equal(run(["w\u02b92 = {9};", "celldisp(w\u02b92)"]), nine("w"));
});

test("celldisp: a program's own function of that name is called, with its arguments only", () => {
  assert.equal(run(["w = {9};", "celldisp(w)", "function celldisp(varargin), fprintf('own %d\\n', nargin), end"]), "own 1\n");
  const dir = mkdtempSync(join(tmpdir(), "celldisp-"));
  try {
    writeFileSync(join(dir, "celldisp.m"), "function celldisp(varargin)\nfprintf('file %d\\n', nargin)\nend\n");
    assert.equal(run(["w = {9};", "celldisp(w)", "g = @(z) celldisp(z); g(w)"], dir), "file 1\nfile 1\n");
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("celldisp: what the documentation leaves open is an error, and nothing is printed before it", () => {
  const cells: [string, string][] = [
    ["{}", "an empty cell array (t)"], ["cell(0, 4)", "an empty cell array (t)"], ["{7, {}}", "an empty cell array (t{2})"],
    ["{7, []}", "an empty element (t{2})"], ["{7, ''}", "an empty element (t{2})"],
    ["cell(1, 2, 2)", "a cell array with more than two dimensions (t)"],
    ["{7, ones(1, 2, 2)}", "an element with more than two dimensions (t{2})"],
    ['{7, "elm"}', "an element of class string (t{2})"], ["{7, struct('p', 8)}", "an element of class struct (t{2})"],
    ["{7, @cos}", "an element of class function_handle (t{2})"],
  ];
  const out = run(cells.map(([c]) => `t = ${c}; ${message("celldisp(t)")}`)).trimEnd().split("\n");
  assert.equal(out.length, cells.length);
  cells.forEach(([c, what], i) => assert.ok(out[i].startsWith(`celldisp of ${what} is not supported in Sagebrush`), `${c}: ${out[i]}`));
  assert.equal(run(["t = {7};", message("celldisp(t, '')"), "format compact", message("celldisp(t)")]),
    "celldisp with an empty display name is not supported in Sagebrush.\ncelldisp under format compact is not supported in Sagebrush: use format loose.\n");
});

test("celldisp: wrong arguments, and an output", () => {
  const calls = ["celldisp(7)", "celldisp('elm')", "celldisp()", "celldisp({7}, 'a', 'b')", "celldisp({7}, 8)", "celldisp({7}, {'a'})",
    "celldisp({7}, ['a'; 'b'])", 'celldisp({7}, ["a" "b"])', "celldisp({7}, string(missing))", "r = celldisp({7})", "t = {7}; r = celldisp(t)"];
  const out = run(calls.map((c) => `try, ${c}; disp('no error'), catch, disp('error'), end`));
  assert.equal(out, "error\n".repeat(calls.length));
});
