import test from "node:test";
import assert from "node:assert/strict";
import * as SG from "../src/runtime/signal";

const { R } = require("../src/runtime");

// Run a kernel on an array that sets the interrupt flag at one read, and count the reads after that.
// The kernels promise to look at the flag at least every few million of them.
function stopsWithin(limit: number, data: Float64Array | Float32Array, run: (x: any) => void, at = 5000): void {
  let reads = 0;
  const x = new Proxy(data, {
    get(target, key) {
      if (typeof key === "string" && /^\d/.test(key)) {
        if (++reads === at) Atomics.store(R.INTR, 0, 1);
        if (reads > at + limit) throw new Error("not interrupted within " + limit + " reads");
      }
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, key, value) => Reflect.set(target, key, value, target),
  });
  let error: any = null;
  try {
    run(x);
  } catch (e) {
    error = e;
  } finally {
    Atomics.store(R.INTR, 0, 0);
  }
  assert.ok(error !== null, "finished without stopping");
  assert.match(String(R.formatException(error)), /KeyboardInterrupt/);
}

const ones = (n: number) => new Float64Array(n).fill(1), single = (n: number) => new Float32Array(n).fill(1);

test("Stop reaches np.convolve's loops", () => {
  // (the leading edge, the interior, the trailing edge, and the complex loop)
  stopsWithin(5e6, ones(20000), x => SG.convolve(x, ones(20000), ones(39999)));
  stopsWithin(5e6, ones(400000), x => SG.convolve(x, ones(60), ones(400059)));
  stopsWithin(4.4e6, ones(3000), x => SG.convolve(x, ones(3000), ones(5999)), 4510000);
  stopsWithin(5e6, ones(1e7), x => SG.exactProducts(x, ones(3)));
  stopsWithin(5e6, ones(20000), x => SG.convolveComplex(x, ones(20000), ones(39998)));
});

test("Stop reaches the filters' loops within one row", () => {
  const n = 1500000, b = ones(9), a = ones(9).fill(0.01);
  stopsWithin(2e6, ones(n), x => SG.lfilter(b, a, x, ones(8), n));
  stopsWithin(2e6, single(n), x => SG.lfilterSingle(single(9), single(9).fill(0.01), x, single(8), n));
  stopsWithin(2e6, ones(n), x => SG.lfilterComplex(ones(10), ones(10).fill(0.01), x, ones(8), n / 2));
  const sos = Float64Array.of(0.1, 0.1, 0.1, 1, 0.1, 0.1);
  stopsWithin(6e5, ones(n), x => SG.sosfilt(sos, x, ones(2), n));
  stopsWithin(6e5, single(n), x => SG.sosfiltSingle(Float32Array.from(sos), x, single(2), n));
  stopsWithin(1.2e6, ones(2 * n), x => SG.sosfiltComplex(ones(12).fill(0.1), x, ones(4), n));
  stopsWithin(2e5, ones(n), x => SG.runningMedian(x, 5, ones(n)));
  stopsWithin(5e6, ones(20000), x => SG.upfirdn(ones(5000), x, ones(15001), false, 20000, 4999, 15001, 1, 1));
  // (outputs that reach no sample: the flag set at the first read stops the loop before the last output's store)
  const n1 = 1e7 + 1, out = new Float64Array(n1).fill(7);
  stopsWithin(0, ones(2), x => SG.upfirdn(ones(1), x, out, false, 2, 0, n1, 1e7, 1), 1);
  assert.ok(out[4.4e6] === 7 && out[4e6] === 0, "the sparse outputs stop within 2**22 of them");
});
