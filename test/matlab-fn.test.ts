import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// lib/_matlab_fn/, a file for each area of MATLAB functions (design/matlab.md, "Adding functions"): MATLAB's start finds
// their names in the files, or in the table a build makes, and the first call imports the file.
const CLI = __dirname + "/../src/cli.js";
const ROOT = join(__dirname, "..", "..");
const run = (args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};

test("_matlab_fn: each function has one file, isn't also a built-in elsewhere, and is what its file registers", () => {
  const out = run(["-c", [
    "import sys, types, _matlab_fn as f",
    "names = [n for v in f.TABLE.values() for n in v]",
    "print(len(names) > 0, sorted(n for n in set(names) if names.count(n) > 1), [a for a, v in f.TABLE.items() if not v])",
    "table, f.TABLE = f.TABLE, {}",
    "import _matlab as m",
    "print(sorted(set(names) & set(m._B)))",
    "for a, v in table.items(): m._lazy_family('_matlab_fn.' + a, v)",
    "for a, v in table.items():",
    "    stubs = dict(m._B)",
    "    __import__('_matlab_fn.' + a)",
    "    new = {n for n in m._B if m._B[n] is not stubs.get(n)}",
    // (a class's own versions put before a built-in elsewhere, _matlab_fn.overload: not this file's function)
    "    new = {n for n in new if n in v or not hasattr(m._B[n].f, '_versions')}",
    "    ours = {n for n in new if getattr(m._B[n].f, '__module__', '') in ('_matlab_fn', '_matlab_fn.' + a)}",
    "    if ours != set(v): print(a, sorted(ours ^ set(v)))",
    "    if not all(m._B[n].f.__doc__ for n in v): print(a, 'a function without a docstring')",
  ].join("\n")]);
  assert.equal(out, "True [] []\n[]\n");
});

test("_matlab_fn: a build's table is what a source tree finds in the files", async () => {
  const { libFiles, matlabNames } = await import(join(ROOT, "scripts", "build-id.mjs"));
  const table = libFiles(ROOT + "/")["_matlab_fn/_table.py"] as string;
  assert.equal(run(["-c", `import _matlab_fn as f\nns = {}\nexec(${JSON.stringify(table)}, ns)\nprint(ns["TABLE"] == f.TABLE, len(f.TABLE) > 0)`]), "True True\n");
  const text = '@bs("a")\n@bi("b", "c", sparse=True)\n    @bs("inner")\n# @bs("no")\n@bs( "d" )\n@bs("matlab.lang.x")\n@bs("e")  # element-wise, "not this"\n@bi("f", sparse=True)  # (g)\n';
  assert.deepEqual(matlabNames(text), ["a", "b", "c", "d", "matlab.lang.x", "e", "f"]);
  assert.equal(run(["-c", `import _matlab_fn as f\nprint(f.names_in(${JSON.stringify(text)}))`]), "['a', 'b', 'c', 'd', 'matlab.lang.x', 'e', 'f']\n");
});

test("_matlab_fn: MATLAB's start imports no area, and _matlab_fn/_table.py is never committed", () => {
  assert.equal(run(["-c", "import sys, _matlab\nprint([m for m in sys.modules if m.startswith('_matlab_fn.')])"]), "[]\n");
  assert.match(readFileSync(join(ROOT, ".gitignore"), "utf8"), /^lib\/_matlab_fn\/_table\.py$/m);
});

test("_matlab_fn: an area's function as any other built-in: exist, which, handles, errors, sparse matrices before and after", () => {
  assert.equal(run(["--matlab"], [
    "disp(exist('realpow'))",
    "f = @realpow; disp(f([1 -2 3], 2)); disp(func2str(f))",
    "disp(realpow([1 2; 3 4], [1; 2]))",
    "disp(class(realpow(single(2), 3)))",
    "try, realpow(-8, 1/3), catch e, disp(e.message), end",
    "try, realpow(2), catch e, disp(e.identifier), end",
    "try, realpow(1, 2, 3), catch e, disp(e.message), end",
    "disp(issparse(realpow(sparse([0 2]), 2))); disp(full(realpow(sparse([0 2]), 2)))",
  ].join("\n") + "\n"), "     5\n     1     4     9\nrealpow\n     1     2\n     9    16\nsingle\nRealpow produced complex result.\nMATLAB:minrhs\nrealpow with 3 inputs is not supported in Sagebrush (it takes at most 2 here).\n   1\n     0     4\n");
  // (the first call after sparse matrices are in use)
  assert.equal(run(["--matlab"], "s = sparse([0 3]); disp(issparse(realpow(s, 2)))\n"), "   1\n");
});

test("_matlab_fn: a function's own catalog entry takes the place of its absent one", () => {
  const out = run(["-c", [
    "import os, json, tempfile, _catalog as c",
    "d = tempfile.mkdtemp(); os.mkdir(d + '/matlab')",
    "e = lambda s, **k: dict(name='f', kind='function', signature='f(x)', summary='s', examples=[{'code': '1', 'expected': ''}], differs=[], status=s, **k)",
    "g = dict(e('absent', alternative='g'), name='g')",
    "json.dump([e('absent', alternative='g'), g], open(d + '/matlab/absent.json', 'w'))",
    "json.dump([e('full')], open(d + '/matlab/f.json', 'w'))",
    "print([(k, x['name'], x['status']) for k, x in c.load('matlab', d)], c.check(['matlab'], d))",
    // (the entry left out is checked all the same)
    "json.dump([e('absent'), g], open(d + '/matlab/absent.json', 'w'))",
    "print(len(c.load('matlab', d)), c.check(['matlab'], d))",
    // (in Magma mode a name has an entry for each signature: an absent one stays beside the others)
    "print([x['status'] for _, x in c.load('magma') if x['name'] == 'PrimesUpTo'])",
  ].join("\n")]);
  assert.equal(out, "[('absent', 'g', 'absent'), ('f', 'f', 'full')] []\n2 ['matlab/absent: f: an absent entry needs an alternative']\n['partial', 'absent']\n");
});

test("realpow: the domain is asked of the operands, before a power can round to 0; integer exponents; characters", () => {
  assert.equal(run(["--matlab"], [
    "function t(varargin), try, disp(realpow(varargin{:})), catch e, disp(e.message), end, end",
    "t([-1e-200 4], [2.5 2])", "t([-1e-200; 4], [2 2.5])", "t(sparse([-8 0 4]), 0.5)", "t([4 9; 0 1], sparse([0.5 0.5; 2 0]))",
    "t(-8, [NaN Inf 2])", "t(int8([2 3]), int8([2 -1]))", "t(int8([2 3]), int8([2 1]))", "t(int8(-8), 0.5)", "t('A', 2)", "t(\"A\", 2)", "t([true false], 2)", "t(single(-2), 3)", "t(zeros(0, 3), 0.5)",
  ].join("\n") + "\n").replace(/ +/g, " "), [
    "Realpow produced complex result.", "Realpow produced complex result.", "Realpow produced complex result.", " 2 3", " 0 1", " NaN Inf 64",
    "realpow: with integer types the exponents must be nonnegative.", " 4 3", "Realpow produced complex result.", " 4225", "realpow: the inputs must be numeric.", " 1 0", " -8", "",
  ].join("\n"));
});
