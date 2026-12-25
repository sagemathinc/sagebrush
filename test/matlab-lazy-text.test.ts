import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_more.py (split, pad and other text functions, dec2bin, sub2ind, mat2cell) in the lazy chunk matlab-text
// (web/lib-chunks.mts): MATLAB's start doesn't import it, and a built-in's first call, through _matlab's stub, imports
// it and is the direct call (test/matlab_lazy_text_cases.py, a fresh process each).
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_lazy_text_cases.py";

const CODES: Record<string, string> = {
  "results and nargout": "[r, c] = ind2sub([3 4], [5 12]); disp([r; c]); disp(sub2ind([3 4], 2, 3)); disp(split('a,b', ','))",
  "a usage error's message": "try, pad(), catch e, disp(e.message), end",
  "an argument error's message": "try, sub2ind([2 2], 3, 1), catch e, disp(e.message), end",
  "exist and which before the first call": "disp(exist('split')); disp(~isempty(which('dec2bin'))); disp(dec2bin(5))",
  "a sparse argument": "disp(sub2ind(sparse([3 4]), sparse(2), 3)); disp(dec2hex(sparse(255)))",
  "handles": "f = @strip; disp(func2str(f)); disp(cellfun(@reverse, {'ab', 'cd'}, 'UniformOutput', false)); disp(f(' x '))",
};

for (const [name, code] of Object.entries(CODES)) {
  test("matlab-text: " + name + " through the stub is the direct call's", () => {
    const r = spawnSync(process.execPath, [CLI, CASES, code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.split("\n").filter((l) => l.startsWith("ok ")).length, 2, r.stdout);
  });
}

test("matlab-text: _matlab's stubs are exactly the built-ins _matlab_more registers", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    "fam = set(m._LAZY_FAMILIES['_matlab_more'])",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_more'}",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_more",
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
    "print(sorted(fam ^ live), sorted(fam ^ real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] []");
});
