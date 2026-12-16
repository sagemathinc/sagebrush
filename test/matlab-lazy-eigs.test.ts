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
    "stubs = {k for k, v in m._B.items() if getattr(v.f, '__qualname__', '').startswith('_lazy_builtin')}",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_eigs",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(real - stubs), len(real & stubs), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] 1 1");
});

test("matlab-eigs: the function search still finds eigs, with its documentation", () => {
  // (_matlab_docsearch imports MODULES to read the documentation: the lazy module must be listed, Codex on #17075)
  const s = spawnSync(process.execPath, [CLI, "--search", "eigs", "--mode", "matlab", "--json"], { encoding: "utf8", timeout: 120000 });
  assert.equal(s.status, 0, s.stderr);
  const e = (JSON.parse(s.stdout) as { name: string; summary?: string; doc?: string }[]).find((h) => h.name === "eigs");
  assert.ok(e && (e.summary ?? "").trim() && (e.doc ?? "").trim(), s.stdout.slice(0, 300));
});
