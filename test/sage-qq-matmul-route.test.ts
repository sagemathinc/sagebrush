import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// QQ matrix and vector products past the thresholds go through the engine's integer product (engine-bypass audit #1,
// lib/_sage_matrix.py): denominators cleared by row and column, the engine's mat_mul, the quotients put back. The
// results are the Sage oracle's (sage-tests/test_qq_matmul_engine.sage); here, which products take the route.
const CLI = join(__dirname, "..", "src", "cli.js");
const sage = (code: string) => execFileSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8" });

test("QQ products past the thresholds call the engine's mat_mul; small ones stay in Python", () => {
  const out = sage(`
from _sagebrush_lib import linalg
calls = []
_call = linalg.call
def counting(fn, **kw):
    calls.append(fn)
    return _call(fn, **kw)
linalg.call = counting
def m(n, k):
    return matrix(QQ, n, k, lambda i, j: QQ(i - 2 * j + 1) / (i + j + 1))
for (n, k, p) in [(4, 4, 4), (8, 8, 8), (8, 8, 9), (32, 32, 32)]:
    del calls[:]
    C = m(n, k) * m(k, p)
    print("mat", n, k, p, calls.count("mat_mul"))
for (n, k) in [(8, 8), (8, 9), (64, 64)]:
    del calls[:]
    w = m(n, k) * vector(QQ, [QQ(j + 1) / 3 for j in range(k)])
    print("vec", n, k, calls.count("mat_mul"))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "mat 4 4 4 0", "mat 8 8 8 1", "mat 8 8 9 1", "mat 32 32 32 1",
    "vec 8 8 1", "vec 8 9 1", "vec 64 64 1",
  ]);
});
