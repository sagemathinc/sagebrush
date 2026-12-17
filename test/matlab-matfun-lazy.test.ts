import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// MATLAB's matrix functions in their own lazy chunk, matlab-matfun (web/lib-chunks.mts; design/matlab.md, one lazy
// group per MATLAB family): ordinary MATLAB code never imports lib/_matlab_matfun.py, and each of sqrtm, logm, funm
// and expm imports it on its first call (test/matlab_matfun_lazy_cases.py, a fresh process each).
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/matlab_matfun_lazy_cases.py";

const run = (code?: string) => {
  const r = spawnSync(process.execPath, [CLI, CASES, ...(code ? [code] : [])], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.startsWith("ok "));
};

test("matlab-matfun: MATLAB's start and ordinary code don't import _matlab_matfun", () => {
  assert.equal(run().length, 2);
});

for (const code of ["X = sqrtm([4 1; 0 9]); disp(X(1, 2))", "L = logm([2 1; 0 3]); disp(L(1, 2) > 0)", "F = funm([1 1; 0 2], @exp); disp(F(1, 2) > 0)", "E = expm([0 1; 0 0]); disp(E(1, 2))"]) {
  test("matlab-matfun: " + /= (\w+)\(/.exec(code)![1] + " imports _matlab_matfun on its first call", () => {
    assert.equal(run(code).length, 3);
  });
}
