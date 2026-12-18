import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Exact power-series products and integer powers over QQ and ZZ past the threshold go through the engine's
// series_mul and series_pow (engine-bypass audit #2, lib/_sage_series.py). The values are the Sage oracle's
// (sage-tests/test_series_engine.sage); here, which operations take the route.
const CLI = join(__dirname, "..", "src", "cli.js");
const sage = (code: string) => execFileSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8" });

test("series products and powers past the threshold call the engine; small ones and other bases stay in Python", () => {
  const out = sage(`
from _sagebrush_lib import poly
calls = []
_call = poly.call
def counting(fn, **kw):
    calls.append(fn)
    return _call(fn, **kw)
poly.call = counting
R.<t> = QQ[[]]
S.<s> = ZZ[[]]
F.<x> = GF(7)[[]]
def f(P, k):
    return P([QQ(i + 1) / (i % 5 + 2) if P.base_ring() is QQ else (i % 5) + 1 for i in range(k)]).add_bigoh(k)
for (P, k) in [(R, 8), (R, 32), (R, 200), (S, 32), (F, 64)]:
    del calls[:]
    a = f(P, k)
    b = a * a
    print("mul", P.base_ring(), k, calls.count("series_mul"))
    del calls[:]
    c = a ^ 5
    print("pow", P.base_ring(), k, calls.count("series_pow"), calls.count("series_mul"))
`);
  assert.deepEqual(out.trim().split("\n"), [
    // (a power is one series_pow, not the repeated products' series_mul: Codex review of #6707)
    "mul Rational Field 8 0", "pow Rational Field 8 0 0",
    "mul Rational Field 32 1", "pow Rational Field 32 1 0",
    "mul Rational Field 200 1", "pow Rational Field 200 1 0",
    "mul Integer Ring 32 1", "pow Integer Ring 32 1 0",
    "mul Finite Field of size 7 64 0", "pow Finite Field of size 7 64 0 0",
  ]);
});

test("a product's coefficients past its precision are not sent to the engine (#6745)", () => {
  // h's last coefficient, 1/2^4096, is past the product's precision 32: only the first 32 coefficients of each
  // side go to series_mul (and have their denominators cleared). Sending it too makes the engine refuse the
  // 4096-bit denominator with a ValueError, and the Python fallback then gives the same value, so the value
  // alone can't tell; here the engine call must succeed, on either side.
  const out = sage(`
from _sagebrush_lib import poly
calls = []
_call = poly.call
def counting(fn, **kw):
    calls.append(fn)
    try:
        return _call(fn, **kw)
    except BaseException as e:
        calls.append("raised " + type(e).__name__)
        raise
poly.call = counting
Q.<t> = PowerSeriesRing(QQ)
q = Q([1] + [0]*30 + [1])
h = Q(q.list() + [QQ(1)/2^4096])
for f in [lambda: q.add_bigoh(32) * h, lambda: h * q.add_bigoh(32)]:
    del calls[:]
    r = f()
    print(r[31], r.prec(), calls)
`);
  assert.deepEqual(out.trim().split("\n"), ["2 32 ['series_mul']", "2 32 ['series_mul']"]);
});
