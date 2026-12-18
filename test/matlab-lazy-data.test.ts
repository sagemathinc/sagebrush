import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's data analysis and signal functions in their own lazy chunk, matlab-data (web/lib-chunks.mts;
// design/matlab.md, one lazy group per MATLAB family): MATLAB's start doesn't import lib/_matlab_data.py, and a
// built-in's first call, through _matlab's stub, imports it and is the direct call: results, nargout, error
// messages, exist and which (test/matlab_lazy_data_cases.py, a fresh process each).
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_data_cases.py";

const CODES: Record<string, string> = {
  "results and nargout": "[y, zf] = filter(1, [1 -0.5], [1 2 3]); disp(y); disp(zf); [gx, gy] = gradient(magic(3)); disp(gx(2, :)); disp(prctile(1:10, 50))",
  "a usage error's message": "try, filter(1, 2, 3, 4, 5, 6, 7), catch e, disp(e.message), end",
  "an argument error's message": "try, cov('a', {1}), catch e, disp(e.message), end",
  "exist and which before the first call": "disp(exist('filter')); disp(exist('zscore')); w = which('conv2'); disp(~isempty(w)); disp(zscore([1 2 3]))",
  "the moving statistics and maxk": "disp(movmean([4 8 6 -1 -2], 3)); disp(movstd(1:5, [1 0])); [v, i] = maxk([3 9 1 7], 2); disp([v; i])",
  // (activation leaves the stubs unwrapped, so an argument-count error comes before a huge sparse argument is
  // expanded, through the stub as directly; Codex on #17202)
  "an argument count with a huge sparse argument": "s = sparse(1000000, 100000); try, filter(s), catch e, disp(e.identifier), end",
  "a handle to a built-in": "f = @detrend; disp(func2str(f)); disp(f([1 2 4]))",
};

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-data: " + name + " through the stub is the direct call's", () => {
    const r = spawnSync(process.execPath, [CLI, CASES, code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("ok ")).length, 2, r.stdout);
  });
}

test("matlab-data: _matlab's stubs are exactly the built-ins _matlab_data registers", () => {
  // (a built-in the module registers without a stub would be unknown until another one's first call)
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    // (#17090, and the Codex review of #18219: the names _lazy_family declared for this module, the stubs for it
    // actually in _B before the import, and what the import registers must be the same set; each difference, in both
    // directions, is a stub filed under another family, a declared name left without a stub, or one the module lacks)
    "fam = set(m._LAZY_FAMILIES['_matlab_data'])",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_data'}",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_data",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(fam ^ live), sorted(fam ^ real), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] [] 29");
});
