import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's sparse matrices in their own lazy chunk, matlab-sparse (web/lib-chunks.mts; design/matlab.md, one lazy group
// per MATLAB family): MATLAB's start doesn't import lib/_matlab_sparse.py; the first call that needs it does, and is
// the direct call (test/matlab_lazy_sparse_cases.py, a fresh process each).
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_sparse_cases.py";

const CODES: Record<string, string> = {
  "sparse and its display": "S = sparse([1 0; 0 2]), disp(nnz(S)); disp(issparse(S)); disp(issparse(1)); disp(class(S * S))",
  "a function that takes full matrices too": "disp(issymmetric([1 2; 2 1])); disp(cast(3.7, 'int8')); disp(blkdiag(1, [2 3])); disp(cast(sparse(3), 'single')); disp(isdiag(sparse(2))); disp(full(uint8(3)))",
  "accumarray's sparse result": "S = accumarray([1 1; 2 2; 1 1], [1 2 3], [2 2], @max, 0, true); disp(issparse(S)); disp(full(S))",
  "a usage error's message": "try, speye(1, 2, 3, 4), catch e, disp(e.message), end",
  "a saved handle": "f = @full; g = @issparse; S = sparse(3); disp(f(S)); disp(g(S)); disp(func2str(f)); disp(g(f(S)))",
  "exist, which and nargin before the first call": "disp(exist('sparse')); disp(which('speye')); disp(full(speye(2)))",
  "cellfun and arrayfun through a handle": "disp(cellfun(@issparse, {1, sparse(1)})); c = cellfun(@sparse, {1, 0}, 'UniformOutput', false); disp(nnz(c{1}))",
  "sums and operators of a sparse matrix": "S = speye(3); disp(full(sum(S))); disp(full(S + 1)); disp(full(S(2, :))); S(1, 3) = 4; disp(nnz(S)); disp(S \\ [1; 2; 3])",
};

function run(...args: string[]): string {
  const r = spawnSync(process.execPath, [CLI, CASES, ...args], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-sparse: " + name + ", the first call as the second", () => {
    assert.equal(run(code).split("\n").filter((l) => l.startsWith("ok ")).length, 2);
  });
}

test("matlab-sparse: built-ins with full arguments are the same before and after it is imported", () => {
  const out = run();
  assert.match(out, /^ok \d\d+ built-ins take full arguments/m);
  assert.match(out, /^ok \d\d+ calls of the built-ins only the module has don't import it/m);
});

test("matlab-sparse: _matlab's stubs are exactly the built-ins only _matlab_sparse has", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_sparse'}",
    "names = set(m._B)",
    "import _matlab_sparse as sp",
    "own = {k for k, v in m._B.items() if getattr(v.f, '__module__', None) == '_matlab_sparse' and k not in m._SPARSE_START}",
    "print(sorted(own - live), sorted(live - own), sorted(set(m._B) - names))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "['issparse'] [] []");
});
