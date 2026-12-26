import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's nonstiff ODE solvers in their own lazy chunk, matlab-ode (web/lib-chunks.mts; design/matlab.md, one lazy
// group per MATLAB family): MATLAB's start doesn't import lib/_matlab_ode.py, and a built-in's first call, through
// _matlab's stub, imports it and is the direct call: results, nargout, options, errors, exist and which, sparse
// arguments (test/matlab_lazy_ode_cases.py, a fresh process each); the function search still documents them.
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_ode_cases.py";

const CODES: Record<string, string> = {
  "results and nargout": "[t, y] = ode45(@(t, y) -y, [0 1], 1); fprintf('%.6f %d\\n', y(end), numel(t) > 3); sol = ode23(@(t, y) -2*y, [0 1], 1); fprintf('%.6f\\n', deval(sol, 0.5))",
  "options": "o = odeset('RelTol', 1e-8, 'AbsTol', 1e-10); disp(odeget(o, 'RelTol')); [t, y] = ode45(@(t, y) [y(2); -y(1)], [0 pi], [0; 1], o); fprintf('%.6f %.6f\\n', y(end, 1), y(end, 2))",
  "a usage error's message": "try, ode45(), catch e, disp(e.message), end",
  "an argument error's message": "try, ode45(@(t, y) -y, 'a', 1), catch e, disp(e.message), end",
  "exist and which before the first call": "disp(exist('ode45')); disp(exist('deval')); w = which('ode23'); disp(~isempty(w)); o = odeset(); disp(isstruct(o))",
  "a sparse initial value": "[t, y] = ode45(@(t, y) -y, [0 1], sparse(1)); fprintf('%.6f %d\\n', full(y(end)), issparse(y))",
  // (activation leaves the stubs unwrapped, so an argument-count error comes before a huge sparse argument is
  // expanded, through the stub as directly; Codex on #17202)
  "an argument count with a huge sparse argument": "s = sparse(1000000, 100000); try, odeget(s), catch e, disp(e.identifier), end",
  "a handle to a built-in": "f = @ode23; disp(func2str(f)); [t, y] = f(@(t, y) -y, [0 1], 1); fprintf('%.4f\\n', y(end))",
};

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-ode: " + name + " through the stub is the direct call's", () => {
    const r = spawnSync(process.execPath, [CLI, CASES, code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("ok ")).length, 2, r.stdout);
  });
}

test("matlab-ode: _matlab's stubs are exactly the built-ins _matlab_ode registers", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    // (#17090, and the Codex review of #18219: the names _lazy_family declared for this module, the stubs for it
    // actually in _B before the import, and what the import registers must be the same set; each difference, in both
    // directions, is a stub filed under another family, a declared name left without a stub, or one the module lacks)
    "fam = set(m._LAZY_FAMILIES['_matlab_ode'])",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_ode'}",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_ode",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(fam ^ live), sorted(fam ^ real), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] [] 9");
});

test("matlab-ode: argument counts with a huge sparse argument are MATLAB:minrhs, called directly and through a saved handle (#17260)", () => {
  // (the parity rows compare a first call with a second, so the same wrong identifier on both, or a saved handle
  // that went wrong, would pass; this pins MathWorks' identifier for each)
  const code = "s = sparse(1000000, 100000); f = @odeget; try, odeget(s), catch e, disp(e.identifier), end; o = odeset(); try, f(s), catch e, disp(e.identifier), end; g = @optimget; try, g(s), catch e, disp(e.identifier), end";
  const r = spawnSync(process.execPath, [CLI, "-c", "import _matlab_examples as ex\nprint(ex.run(" + JSON.stringify(code) + "), end='')"], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), ["MATLAB:minrhs", "MATLAB:minrhs", "MATLAB:minrhs"]);
});

test("matlab-ode: with sparse matrices active, the function search still has the lazily loaded built-ins' documentation (#17190)", () => {
  // (activation, and late() for a family loaded after it, wrap built-ins in _expanding; the search reads the wrapper's
  // __doc__, which was empty: "filter rational transfer" and "lsqnonneg lawson" found nothing)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import json, _matlab_examples as ex",
    "ex.run('S = speye(2);')",
    "import _matlab_docsearch as d",
    "idx = {e['name']: e for e in d.build_index()}",
    "print(json.dumps({n: bool(idx.get(n, {}).get('summary', '').strip()) for n in ('filter', 'lsqnonneg', 'ode45', 'eigs', 'sum')}))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop()!), { filter: true, lsqnonneg: true, ode45: true, eigs: true, sum: true });
});

test("matlab-ode: the function search still finds each built-in, with its documentation", () => {
  const empty: string[] = [];
  for (const n of ["deval", "ode113", "ode23", "ode45", "odeget", "odeset"]) {
    const s = spawnSync(process.execPath, [CLI, "--search", n, "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
    const e = (JSON.parse(s.stdout) as { name: string; summary?: string; doc?: string }[]).find((h) => h.name === n);
    if (!e || !(e.summary ?? "").trim() || !(e.doc ?? "").trim()) empty.push(n);
  }
  assert.deepEqual(empty, []);
});

test("matlab-ode: loaded after sparse matrices are active, its built-ins are wrapped as the start's are", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m, _matlab_sparse as sp",
    "sp.activate()",
    "import _matlab_ode",
    "print(sorted(n for n in m._LAZY_FAMILIES['_matlab_ode'] if not getattr(m._B[n].f, '_expanding', False) and n not in sp._NATIVE and n not in sp._PASS))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[]");
});
