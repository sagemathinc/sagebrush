import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lasterr, lasterror, MException.last, addCause and getReport (lib/_matlab_fn/language_lasterror.py). The expected
// output is what MathWorks' pages of these functions say.  `cells` runs each text as a notebook cell of one session,
// where an uncaught error doesn't end the run.
const CLI = __dirname + "/../src/cli.js";
const cells = (...code: string[]) => {
  const py = [
    "import sys, builtins, _matlab",
    "sys.stderr = sys.stdout",
    "g = {'__name__': '__main__'}",
    `for c in ${JSON.stringify(code)}:`,
    "    exec(builtins.__pyjs_host__('matlab_cell', c, '<cell>'), g)",
    "    _matlab.cell_failed()",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const SHOW = "[m, i] = lasterr; fprintf('<%s><%s>\\n', m, i);";
const LAST = "x = MException.last; fprintf('<%s><%s>\\n', x.message, x.identifier);";

test("lasterr: a catch without a name sets it, `catch ME` doesn't, an uncaught error does", () => {
  assert.equal(cells(
    SHOW,
    `try, error('T:one', 'n = %d', 12), catch, ${SHOW} end`,
    `try, error('T:two', 'other'), catch ME, end, ${SHOW}`,
    `try, v = [4 5]; v(9); catch, end, ${SHOW}`,
    "nosuchname", SHOW,
  ), "<><>\n<n = 12><T:one>\n<n = 12><T:one>\n"
    + "<Index exceeds the number of array elements. Index must not exceed 2.><MATLAB:badsubscript>\n"
    + "Unrecognized function or variable 'nosuchname'.\n<Unrecognized function or variable 'nosuchname'.><MATLAB:UndefinedFunction>\n");
});

test("lasterr and lasterror set and reset the last error, and return the one before", () => {
  assert.equal(cells(
    `lasterr('a', 'I:a'); [m, i] = lasterr('b'); disp([m ' ' i]), ${SHOW}`,
    `lasterr(''); ${SHOW}`,
    `s = lasterror(struct('identifier', 'I:c')); disp(fieldnames(s)'), disp(isempty(s.message)), ${SHOW}`,
    "s = lasterror; disp(class(s.stack)), disp(size(s.stack)), disp(fieldnames(s.stack)')",
    "k = struct('file', 'q.m', 'name', 'q', 'line', {3; 8}); lasterror(struct('stack', k)); s = lasterror; disp(s.stack(2).line)",
    `s = lasterror('reset'); disp(isequal(s, lasterror)), disp(size(s.stack)), ${SHOW}`,
    "try, error('I:d', 'again'), catch, try, rethrow(lasterror), catch e, disp([e.identifier ' ' e.message]), end, end",
  ), "a I:a\n<b><>\n<><>\n    {'message'}    {'identifier'}    {'stack'}\n   1\n<><I:c>\nstruct\n     0     1\n"
    + "    {'file'}    {'name'}    {'line'}\n     8\n   1\n     0     1\n<><>\nI:d again\n");
});

test("MException.last: uncaught errors only, until the reset", () => {
  assert.equal(cells(
    LAST, "error('U:v', 'loose')", LAST,
    `try, error('W:x', 'held'), catch, end, ${LAST}`,
    "disp(MException.last.identifier), disp(isequal(MException.last(), x)), f = @MException.last; y = f(); disp(y.message)",
    `MException.last('reset'), ${LAST} disp(size(x.stack)), disp(class(x.cause)), disp(isempty(x.cause)), ${SHOW}`,
  ), "<><>\nloose\n<loose><U:v>\n<loose><U:v>\nU:v\n   1\nloose\n<><>\n     0     1\ncell\n   1\n<held><W:x>\n");
});

test("addCause and getReport: causes in order, the base unchanged, the report of an uncaught one", () => {
  assert.equal(cells(
    "b = MException('J:b', 'job %d', 5); c = addCause(b, MException('J:p', 'paper')); c = c.addCause(MException('J:i', 'ink'));",
    "disp(numel(b.cause)), disp(size(c.cause)), disp(c.cause{2}.message), c",
    "disp(getReport(c)), disp(getReport(c, 'basic')), disp(c.getReport('extended', 'hyperlinks', 'off'))",
    "throw(c)",
    "try, throw(c), catch q, disp(numel(q.cause)), d = addCause(q, b); disp(numel(d.cause)), disp(numel(q.cause)), end",
  ), "     0\n     2     1\nink\n\nc = \n\n  MException with properties:\n\n    identifier: 'J:b'\n       message: 'job 5'\n"
    + "         cause: {2×1 cell}\n         stack: [0×1 struct]\n    Correction: []\n\n"
    + "job 5\nCaused by:\n    paper\n    ink\njob 5\njob 5\nCaused by:\n    paper\n    ink\n"
    + "job 5\nCaused by:\n    paper\n    ink\n     2\n     3\n     2\n");
  // (a program's uncaught error, on stderr)
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: "throw(addCause(MException('J:b', 'job'), MException('J:p', 'paper')))\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^job\nCaused by:\n {4}paper\n/);
});

test("what these functions refuse", () => {
  const bad = ["lasterr(4)", "lasterr('a', 'b', 'c')", "lasterror(5)", "lasterror('clear')", "lasterror(struct('x', 1))",
    "lasterror(struct('stack', 1))", "MException.last('all')", "x = MException.last('reset')", "addCause(e, 1)", "addCause(e)",
    "getReport(3)", "getReport(e, 'full')", "getReport(e, 'basic', 'hyperlinks')"];
  const out = cells("e = MException('A:b', 'c');", ...bad.map((c) => `try, ${c}; disp('taken'), catch q, disp('refused'), end`));
  assert.equal(out, "refused\n".repeat(bad.length));
});
