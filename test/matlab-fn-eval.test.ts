import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { matlabEvalToPython } from "../src/matlab";

// eval, evalc, evalin, assignin and input (lib/_matlab_fn/language_eval.py, src/matlab.ts evalFn): the expected values
// follow from the functions' documentation pages and from what the same statements do written in the code itself.
const CLI = __dirname + "/../src/cli.js";

/** run main.m, beside the other files, with input on standard input: its output, and stderr when it fails */
function run(files: Record<string, string> | string, input = ""): string {
  const dir = mkdtempSync(join(tmpdir(), "matlab-eval-"));
  try {
    for (const [name, text] of Object.entries(typeof files === "string" ? { "main_prog.m": files } : files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main_prog.m"], { cwd: dir, input, encoding: "utf8", timeout: 120000 });
    return r.stdout + r.stderr;
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const lines = (...l: string[]) => l.join("\n") + "\n";
const message = (code: string) => `try, ${code}, catch e, disp(e.message), end`;

test("eval at the top level: statements, display, outputs, errors", () => {
  assert.equal(run(lines(
    "eval('x = 6;'); eval('x(3) = 1;'); disp(x)",
    "eval('x')",
    "[m, k] = eval(\"max([3 9 2])\"); disp([m k])",
    "disp(class(eval('int8(5)')))",
    "for k = 1:3, eval(sprintf('v%d = %d;', k, k^2)); end, disp([v1 v2 v3])",
    "eval('for i = 1:2, if i == 2, disp(i), end, end')",
    "eval(''); eval('% nothing');",
    "eval('eval(''nn = 1;'')'); disp(nn)",
    "y = x; eval('y(1) = 9;'); disp(x)",
    "eval('clear y'); disp(exist('y'))",
    "try, eval('w = 4; error(''my:id'', ''bad'')'), catch e, disp(e.identifier), end, disp(w)",
    "try, error('outer'), catch e, eval('try, error(''in''), catch q, disp(q.message), end'); disp(e.message), end",
  )), lines("     6     0     1", "", "x =", "", "     6     0     1", "", "     9     2", "int8", "     1     4     9", "     2", "     1",
    "     6     0     1", "     0", "my:id", "     4", "in", "outer"));
});

test("eval in a function: its variables, those text makes, handles, arguments, persistents, recursion", () => {
  assert.equal(run(lines(
    "n = 5; disp(f(n)); disp(n)",
    "a = [1 2]; disp(g(a)); disp(a)",
    "h = maker(3); disp(h(2))",
    "count(); count();",
    "disp(two(3))",
    "function r = f(n)",
    "  eval('aq = n * 2;'); eval('n = 100;');",
    "  r = [n, aq + 1, exist('aq', 'var'), nargin, eval('nargin')];",
    "  eval('clear aq'); r(end+1) = exist('aq', 'var');",
    "  eval('sq.b = [1 2 3]; sq.b(2) = 7;'); r = [r sq.b sq.b(end)];",
    "end",
    "function r = g(p), eval('p(2) = 50;'); r = p; end",
    "function h = maker(n), eval('cc = n * 10;'); h = @(t) t + cc + sin(0); clear cc; end",
    "function count, persistent k; if isempty(k), k = 0; end, eval('k = k + 1;'); disp(k), " + message("eval('clear k')") + ", end",
    "function r = two(n), if n == 0, r = 0; return, end, eval('r = two(n - 1) + n;'); end",
  )), lines("   100    11     1     1     1     0     1     7     3     3", "     5", "     1    50", "     1     2", "    32",
    "     1", "Clearing the global or persistent variable 'k' inside a function is not supported.",
    "     2", "Clearing the global or persistent variable 'k' inside a function is not supported.", "     6"));
});

test("globals and persistent variables that a function called from the text changes", () => {
  assert.equal(run(lines(
    "global h; h = 1; eval('seth(); disp(h)'); t1; disp(cnt(3)); disp(rec(4)); t5; t6",
    "function seth, global h; h = h + 10; end",
    "function t1, global h; h = 1; eval('seth(); disp(h)'); eval('seth(); h = h + 1;'); disp(h); end",
    // (a call of the function itself, in the text: its count isn't set back afterwards)
    "function r = cnt(n), persistent c; if isempty(c), c = 0; end, c = c + 1; if n > 1, eval('cnt(n - 1);'); end, r = c; end",
    "function r = rec(n), persistent v; if isempty(v), v = [0 0 0 0]; end, eval('v(n) = n;'); if n > 1, x = eval('rec(n - 1)'); end, r = v; end",
    "function t5, persistent p; p = 3; setp(7); disp(p); eval('p(2) = 5; q = p; p(1) = 1;'); disp(p); disp(q); eval('g = @() p; p = 2;'); disp(g()); disp(p); end",
    "function setp(v), assignin('caller', 'p', v); end",
    "function t6, persistent w; w = 1; bump(); eval('bump(); disp(w)'); disp(w); end",
    "function bump, evalin('caller', 'w = w + 1;'); end",
  )), lines("    11", "    11", "    22", "     3", "     1     2     3     4", "     7", "     1     5", "     7     5", "     1     5", "     2", "     3", "     3"));
});

test("a persistent variable's value, after a call of the function itself, in eval, evalin, assignin, who, whos, exist, save, load and clear", () => {
  const start = "persistent n; if isempty(n), n = 0; end;";
  assert.equal(run(lines(
    "disp([f() f() f()]); disp([around() around()]); saved(3); savednested(3); disp([told() told()]); disp([kept() kept()]); disp([wiped() wiped()])",
    `function r = f(), ${start} eval('n = n + 1;'); r = n; end`,
    // (text in a function that contains a nested one, which changes the variable too; in the nested one text is refused, see "anonymous and nested functions")
    `function r = around(), ${start} eval('n = n + 1;'); up(); eval('n = n + 1;'); up(); r = eval('n'); function up(), n = n + 10; end, end`,
    `function saved(k), ${start} n = n + 1; if k > 0, saved(k - 1); end; if k == 3, save('n1.mat', 'n'); s = load('n1.mat'); disp([s.n exist('n')]); whos n`,
    "  try, load('n1.mat'), catch e, disp(e.message), end, end, end",
    `function savednested(k), ${start} n = n + 1; in(); function in(), if k > 0, savednested(k - 1); end; if k == 3, save('n2.mat', 'n'); s = load('n2.mat'); disp([s.n exist('n') n]); end, end, end`,
    // (another function changes it: assignin and evalin)
    `function r = told(), ${start} tell(); r = n; end`,
    "function tell(), assignin('caller', 'n', evalin('caller', 'n') + 5); evalin('caller', 'n = n + 1;'); end",
    // (clear n is refused, here as in the text; clear all in a function called keeps those of a running one)
    `function r = kept(), ${start} n = n + 1; ` + message("clear n") + "; " + message("eval('clear all')") + "; r = n; end",
    `function r = wiped(), ${start} eval('n = n + 1; wipe();'); wipe(); r = eval('n'); end`,
    "function wipe(), clear all, end",
  )), lines("     1     2     3", "    22    44", "     4     1",
    "  Name      Size            Bytes  Class     Attributes", "", "  n         1x1                 8  double    persistent", "",
    "load can only create variables in a script or the Command Window here: use S = load(...) in a function.", "     4     1     4",
    "     6    12", ...Array(4).fill("Clearing the global or persistent variable 'n' inside a function is not supported."), "     1     2", "     1     2"));
});

test("an argument that eval's text reads from a global or persistent variable keeps its value while the function called changes that variable", () => {
  assert.equal(run(lines(
    "global g; g = [1 2 3]; eval('show(g)'); show(eval('g')); disp(g); eval('c = {g}; show(c{:})'); eval('[~, k] = max(g); show(g(k:end))'); t(); u();",
    "function show(x), global g, g(2) = g(2) * 10; g(3) = 7; disp(x), end",
    "function t(), global g, g = {[1 2 3]}; eval('part(g{1}); disp(g{1})'); part(eval('g{1}')); disp(g{1}); end",
    "function part(x), global g, g{1}(1) = g{1}(1) + 10; disp(x), end",
    // (the function itself, called from its own text; evalin and a handle too)
    "function u(k), persistent q; if nargin, q(1) = q(1) + 100; disp(k); return, end; q = [1 2]; eval('u(q)'); u(eval('q')); v(); f = @() q; q(2) = 5; u(f()); disp(q); end",
    "function v(), u(evalin('caller', 'q')); end",
  )), lines("     1     2     3", "     1    20     7", "     1   200     7", "     1   200     7", "        2000           7",
    "     1     2     3", "    11     2     3", "    11     2     3", "    21     2     3",
    "     1     2", "   101     2", "   201     2", "   301     2", "   401     5"));
});

test("eval and global variables the code declares", () => {
  assert.equal(run(lines(
    "global G", "G = 1; eval('G = G + 1;'); disp([G look()]); up(); disp(G)",
    "function r = look, global G, r = G; end",
    "function up, global G, eval('G(2) = 8;'); disp(G), end",
  )), lines("     2     2", "     2     8", "     2     8"));
});

test("eval in a path file: its local and private functions, nargin; and in a script file", () => {
  assert.equal(run({
    "main_prog.m": lines("disp(pf(2))", "scr; disp([sv sw])"),
    "pf.m": lines("function r = pf(x)", "r = [eval('loc(x) + priv(1)') eval('nargin')];", "end", "function y = loc(x), y = 10*x; end"),
    "private/priv.m": "function y = priv(x), y = x/2; end\n",
    "scr.m": "eval('sv = 3;'); sw = eval('sv*2');\n",
  }), lines("   20.5000    1.0000", "     3     6"));
});

test("a variable made by text and a function of the same name: refused in a function, never the wrong one", () => {
  assert.equal(run(lines("f()", "function f", "eval('i = 5;'); eval('disp(i)')", message("disp(i)"), message("eval('exist = 3;')"), "end")),
    lines("     5",
      "'i' is a variable made by text (eval, evalin or assignin) and also a function: reading it in a function is not supported in Sagebrush. Assign i in the function itself first, or use another name.",
      "Making a variable named 'exist' from text in a function is not supported in Sagebrush: the function's own code reads that name as the function."));
});

test("anonymous and nested functions: text makes no variables there", () => {
  assert.equal(run(lines(
    "k = @(x) eval('x + 1'); disp(k(4))",
    message("feval(@(x) eval('x = 1;'), 3)"),
    "nest()",
    "function nest",
    "  a = 1; eval('a = 2;'); inner(); disp(a)",
    "  " + message("eval('newv = 2;')"),
    "  function inner, a = a * 10; " + message("eval('a = 5;')") + ", end",
    "end",
  )), lines("     5", "eval in an anonymous function makes no variables: 'x' cannot be assigned there",
    "eval, evalc, evalin, assignin and input in a nested function are not supported in Sagebrush yet.", "    20",
    "Text cannot make the variable 'newv' in a function that contains a nested function: assign it in the function itself first."));
});

test("what eval refuses", () => {
  assert.equal(run(lines(
    ...["break", "return", "global qq", "function a, end", "x = ", "(1"].map((t) => message(`eval('${t}')`)),
    message("q = eval('a = 1')"), message("eval(5)"), message("eval(['ab'; 'cd'])"), message("eval('zz', '1')"), message("feval('eval', '1')"),
    "try, eval, catch e, disp(e.identifier), end", "try, eval('1 +'), catch e, disp(e.identifier), end",
  )), lines(
    "break in the text of eval, for the code outside it, is not supported in Sagebrush",
    "return in the text of eval, for the code outside it, is not supported in Sagebrush",
    "declaring a global variable in the text of eval is not supported in Sagebrush: declare it in the code itself",
    "a function cannot be defined in the text of eval", "unexpected end of input", "expected ')' but found end of input",
    "with an output, the text must be one expression, without an assignment",
    "eval: the expression must be a character vector or a string scalar.", "eval: the expression must be a character vector or a string scalar.",
    "eval with text to run after an error is not supported in Sagebrush: use try and catch.",
    "eval through a function handle or feval is not supported in Sagebrush: call eval by its name.", "MATLAB:minrhs", "MATLAB:syntax"));
  assert.throws(() => matlabEvalToPython("clear x", 0, "", ["anon", "", "", "", "", "", '""', "", ""]), /clear in the text/);
});

test("evalc: what would be printed, warnings too, and the values; output goes on after an error", () => {
  assert.equal(run(lines(
    "s = evalc('disp(7)'); disp(double(s))",
    "[s, a, b] = evalc('size(ones(2, 3))'); disp([length(s) a b])",
    "disp(isempty(evalc('q = 3;'))); disp(q)",
    "disp(strtrim(evalc('warning(''careful'')')))",
    "disp(strtrim(evalc('x = 2')))",
    "disp(isempty(evalc('evalc(''disp(1)'');')))",
    message("s = evalc('disp(1); error(''oops'')')"),
    message("evalc('input(''a'')')"),
  )), lines("    32    32    32    32    32    55    10", "     0     2     3", "   1", "     3", "Warning: careful", "x =", "", "     2", "   1", "oops",
    "input is disabled while evalc runs."));
});

test("evalin and assignin: the base workspace and the caller's", () => {
  assert.equal(run({
    "main_prog.m": lines(
      "h1(); disp(b1); disp(b2)", "disp(h2(1)); disp(b1)", "rec(2)", "pathset(); disp(fromfile)", "disp(evalin('caller', 'b2'))",
      message("h3()"), message("h4()"), message("cellfun(@(x) setit(x), {1})"),
      message("assignin('base', 'X(3)', 1)"), message("assignin('here', 'X', 1)"), message("evalin('base', 'nope')"),
      "v = [1 2]; assignin('base', 'u', v); u(1) = 9; disp(v)",
      "function h1, assignin('base', 'b1', [1 2 3]); assignin('caller', 'b2', 'txt'); end",
      "function r = h2(q), k = 5; setit(4); r = [k new1]; evalin('base', 'b1(2) = 50;'); end",
      "function setit(d), assignin('caller', 'k', evalin('caller', 'k + q') + d); evalin('caller', 'new1 = 1000;'); end",
      "function rec(n), loc = n; if n > 0, rec(n - 1); end, disp(getloc()), end",
      "function r = getloc, r = evalin('caller', 'loc'); end",
      "function h3, viafile(); end",
      "function h4, x = 1; runs('localone(x)'); end",
      "function runs(t), disp(evalin('caller', t)), end",
      "function r = localone(x), r = x; end"),
    "pathset.m": "function pathset, assignin('caller', 'fromfile', 7); end\n",
    "viafile.m": "function viafile, viaset(); end\n",
    "viaset.m": "function viaset, assignin('caller', 'x', 1); end\n",
  }), lines("     1     2     3", "txt", "          10        1000", "     1    50     3", "     0", "     1", "     2", "     7", "txt",
    "assignin: 'caller' is not supported in Sagebrush where the calling function is an anonymous or nested function or a method, or is in a file that does not name evalin or assignin itself.",
    "Unrecognized function or variable 'localone'.",
    "evalin: 'caller' is not supported in Sagebrush where the calling function is an anonymous or nested function or a method, or is in a file that does not name evalin or assignin itself.",
    "assignin: 'X(3)' is not a valid variable name (use evalin to assign to elements of a variable).",
    "assignin: the workspace must be 'base' or 'caller', not 'here'.", "Unrecognized function or variable 'nope'.", "     1     2"));
});

test("input: a value, a text, an empty line, a wrong line asked again, no line; a variable named input", () => {
  const out = run(lines(
    "r = 21; x = input('a\\n\\\\b? '); disp(x)", "disp(double(input(\"t: \", \"s\")))", "disp(size(input('e: ')))", "disp(input('w: '))",
    "disp(size(input('s: ', 's')))", "disp(g())", message("input('z: ')"), message("input('z: ', 't')"), message("input(5)"),
    "input = [4 5 6]; disp(input(2))",
    "function r = g, loc = 3; r = input('') + loc; end",
  ), "r*2\n a b\n\n[1 2\n[7 8]\n\nloc*2\n");
  assert.equal(out, "a\n\\b?     42\nt:     32    97    32    98\ne:      0     0\nw: w:      7     8\ns:      0     0\n     9\nz: " + lines(
    "input: there is no line to read, and Sagebrush has no other way to ask here: give the program its answers on standard input, or set the value in the code.",
    "input: the second argument must be 's'.", "input: the prompt must be a character vector or a string scalar.", "     5",
    "unexpected end of input"));
});

test("in a class's method eval is refused; in its file's functions it runs", () => {
  assert.equal(run({
    "main_prog.m": lines("k = Kq;", message("k.go()"), "disp(k.go2())"),
    "Kq.m": lines("classdef Kq", "properties, p = 1; end", "methods", "function r = go(o), r = eval('o.p'); end", "function r = go2(o), r = helper(o); end",
      "end", "end", "function r = helper(o), q = 4; r = eval('q + 1'); end"),
  }), lines("eval, evalc, evalin, assignin and input in a method of a class are not supported in Sagebrush yet.", "     5"));
});
