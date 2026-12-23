import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's eigs in its own lazy chunk, matlab-eigs (web/lib-chunks.mts; design/matlab.md, one lazy group per MATLAB
// family): MATLAB's start doesn't import lib/_matlab_eigs.py, and eigs's first call, through _matlab's stub, imports
// it and is the direct call: results, nargout, error messages, exist and which (test/matlab_lazy_eigs_cases.py, a
// fresh process each); the function search still documents it.
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_eigs_cases.py";

const CODES: Record<string, string> = {
  "results and nargout": "A = diag(1:8); d = eigs(A, 3); disp(d'); [V, D, flag] = eigs(sparse(A), 2, 'smallestabs'); disp(diag(D)'); disp(flag); disp(size(V))",
  "a usage error's message": "try, eigs(), catch e, disp(e.message), end",
  "an argument error's message": "try, eigs(magic(3), 2, 'nonsense'), catch e, disp(e.message), end",
  "exist and which before the first call": "disp(exist('eigs')); w = which('eigs'); disp(~isempty(w)); disp(eigs(diag([3 1 2]), 1))",
  // (sparse arguments: activation wraps the start's built-ins to see them as full matrices; the real eigs, loaded
  // after it, must be wrapped too, or a sparse B meant another thing on the second call; Codex on #17162)
  "a sparse A and B": "disp(eigs(sparse(6), sparse(2)))",
  "a full A and a sparse B": "disp(eigs(diag(1:4), sparse(2))')",
  "single sparse A and B with a shift": "A = sparse(single(diag(1:4))); B = sparse(single(eye(4))); disp(eigs(A, B, 1, 1 + 1e-8))",
  // (a saved handle through the stub, with sparse matrices active; the seven-input eigs row this replaces hit the size
  // limit before any argument count, so it checked size protection rather than argument-count order; #17260)
  "a saved handle with a sparse argument": "s = sparse(diag([5 4 9])); f = @eigs; disp(f(s, 1))",
  "a handle to a built-in": "f = @eigs; disp(func2str(f)); disp(f(diag([5 4 9]), 1))",
};

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-eigs: " + name + " through the stub is the direct call's", () => {
    const r = spawnSync(process.execPath, [CLI, CASES, code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("ok ")).length, 2, r.stdout);
  });
}

test("matlab-eigs: _matlab's stubs are exactly the built-ins _matlab_eigs registers", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    // (#17090, and the Codex review of #18219: the names _lazy_family declared for this module, the stubs for it
    // actually in _B before the import, and what the import registers must be the same set; each difference, in both
    // directions, is a stub filed under another family, a declared name left without a stub, or one the module lacks)
    "fam = set(m._LAZY_FAMILIES['_matlab_eigs'])",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_eigs'}",
    // (_matlab_sparse, which _matlab_eigs imports, registers its own first)
    "import _matlab_sparse",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_eigs",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(fam ^ live), sorted(fam ^ real), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] [] 1");
});

test("matlab-eigs: the function search still finds eigs, with its documentation", () => {
  // (_matlab_docsearch imports MODULES to read the documentation: the lazy module must be listed, Codex on #17075)
  const s = spawnSync(process.execPath, [CLI, "--search", "eigs", "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
  assert.equal(s.status, 0, s.stderr);
  const e = (JSON.parse(s.stdout) as { name: string; summary?: string; doc?: string }[]).find((h) => h.name === "eigs");
  assert.ok(e && (e.summary ?? "").trim() && (e.doc ?? "").trim(), s.stdout.slice(0, 300));
});

test("matlab-eigs: a family loaded after sparse matrices are active is wrapped as the start's built-ins are", () => {
  // (by any route: a stub's first call, the function search's import, or another module's; data, funfun and eigs)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m, _matlab_sparse as sp",
    "sp.activate()",
    "import _matlab_data, _matlab_funfun, _matlab_eigs",
    "names = [n for mod in ('_matlab_data', '_matlab_funfun', '_matlab_eigs') for n in m._LAZY_FAMILIES[mod]]",
    "print(sorted(n for n in names if not getattr(m._B[n].f, '_expanding', False) and n not in sp._NATIVE and n not in sp._PASS), len(names))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] 41");
});
