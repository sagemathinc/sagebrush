import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's Python interface (lib/_matlab_fn/language_python.py): py.*, pyargs, pyrun, pyrunfile, pyenv and terminate; its
// cases are in test/matlab_python_cases.py, run in one process.
const CLI = __dirname + "/../src/cli.js";

test("matlab python: calls, conversions, indexing, display, pyrun, pyenv and what is refused", () => {
  const r = spawnSync(process.execPath, [CLI, __dirname + "/../../test/matlab_python_cases.py"], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\n(\d+) of \1\n$/);
});

test("matlab python: name=value is a keyword argument in a dotted call only, and a program's errors reach stderr", () => {
  const run = (input: string) => spawnSync(process.execPath, [CLI, "--matlab"], { input, encoding: "utf8", timeout: 120000 });
  const a = run("py.print('x', 'y', sep='/')\nf(b=2)\nfunction f(varargin)\ndisp(varargin{1})\ndisp(class(varargin{1}))\nend\n");
  assert.equal(a.stdout + a.stderr, "x/y\nb\nstring\n");
  const b = run("py.math.sqrt(4)\npyrun(\"raise KeyError('q')\")\ndisp(1)\n");
  assert.equal(b.status, 1);
  assert.equal(b.stdout, "\nans =\n\n     2\n\n");
  assert.match(b.stderr, /^Python Error: KeyError: 'q'\n/);
});
