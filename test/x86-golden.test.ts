import test from "node:test";
import assert from "node:assert/strict";
import { bitsWithinUlp, textWithinUlp, withinUlp } from "./x86-golden";

// The 1-ulp comparison that x86-64 goldens use on other architectures (x86-golden.ts).

test("withinUlp: equal and adjacent doubles, across zero's sign; not 2 ulps, not NaN against a number, infinities only themselves", () => {
  const next = (x: number) => { const f = new Float64Array([x]), b = new BigInt64Array(f.buffer); b[0] += 1n; return f[0]; };
  assert.ok(withinUlp(863.2319871924054, 863.2319871924055));
  assert.ok(withinUlp(1, next(1)) && withinUlp(next(1), 1));
  assert.ok(!withinUlp(1, next(next(1))));
  assert.ok(withinUlp(0, -0) && withinUlp(5e-324, -0) && withinUlp(-5e-324, 0));
  assert.ok(!withinUlp(5e-324, -5e-324), "the two smallest subnormals of opposite sign are 2 apart");
  assert.ok(withinUlp(NaN, NaN) && !withinUlp(NaN, 0));
  assert.ok(withinUlp(Infinity, Infinity) && !withinUlp(Infinity, 1.7976931348623157e308) && !withinUlp(Infinity, -Infinity));
  assert.ok(bitsWithinUlp("4607182418800017408", "4607182418800017409"), "1.0 and its successor, as int64 bits");
  assert.ok(!bitsWithinUlp("4607182418800017408", "4607182418800017410"));
});

test("textWithinUlp: the same text except floats 1 ulp apart, decimal and hex; integers, words and line counts must match", () => {
  assert.ok(textWithinUlp("OverflowError 863.2319871924054\n", "OverflowError 863.2319871924055\n"));
  assert.ok(textWithinUlp("complex -0x1.93d8c59ee6c0ap-7 -0x1.5c1f8cc7c6017p-12", "complex -0x1.93d8c59ee6c0bp-7 -0x1.5c1f8cc7c6017p-12"));
  assert.ok(textWithinUlp("[96.161795673286, 1e+300]", "[96.161795673286, 1e+300]"));
  assert.ok(!textWithinUlp("complex -0x1.93d8c59ee6c0ap-7", "complex -0x1.93d8c59ee6c0cp-7"), "2 ulps");
  assert.ok(!textWithinUlp("x 863.2319871924054", "y 863.2319871924055"), "the words around it differ");
  assert.ok(!textWithinUlp("n = 12", "n = 13"), "an integer is text, not a float");
  assert.ok(!textWithinUlp("1.5\n", "1.5\n2.5\n"), "a line count differs");
  assert.ok(!textWithinUlp("1.5 2.5", "1.5"), "a float count differs");
});
