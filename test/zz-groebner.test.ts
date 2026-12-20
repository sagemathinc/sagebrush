import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("integer bases reduce simple relations before powers and guard expanding remainders", () => {
  const cli = __dirname + "/../src/cli.js";
  // Time only the basis computation. The outer timeout also bounds a stuck child.
  const r = spawnSync(process.execPath, [cli, "--sage", "-c", `
import time, _capacity
R.<x,y,z,w> = ZZ[]
S.<a,b> = ZZ[]
unit = R.ideal(x-y-z-w-1, x^120, 1)
linear = S.ideal(a-b-1, a^3000, b+1)
expand = R.ideal(x-y-z-w-1, x^120)
_capacity.heap_figure = lambda: 1024^2
for I in [unit, linear]:
    start = time.monotonic()
    basis = I.groebner_basis()
    elapsed = time.monotonic() - start
    print(basis, elapsed < 1)
try:
    expand.groebner_basis()
except MemoryError as e:
    print(type(e).__name__, e.allowance_for, e.limit_bytes)
print(S.ideal(2,a).groebner_basis())
`], { encoding: "utf8", timeout: 15000 });
  assert.equal(r.status, 0, String(r.error ?? r.stderr));
  assert.equal(r.stdout, "[1] True\n[a, b + 1] True\nSagebrushMemoryError remainder terms 262144\n[a, 2]\n");
});
