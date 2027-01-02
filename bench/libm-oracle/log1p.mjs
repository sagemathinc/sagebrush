// log1p in TypeScript (src/runtime/libm.ts) and Rust (kernels/src/libm.rs): the same bits on 10^6 arguments per range.
// From the repository root:
//   rustc --edition 2021 --crate-type cdylib --target wasm32-unknown-unknown -O -C target-feature=+simd128 \
//     bench/libm-oracle/log1p.rs -o bench/libm-oracle/target/log1p.wasm
//   npx tsc -p . && node bench/libm-oracle/log1p.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { log1p } = createRequire(import.meta.url)(process.env.LIBM ?? "../../dist/src/runtime/libm.js");
const w = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(process.env.WASM ?? new URL("target/log1p.wasm", import.meta.url)))).exports;
let s = 12345;
const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s << 13; s >>>= 0; return s / 4294967296; };
const F = new Float64Array(1), U = new Uint32Array(F.buffer);
const N = +(process.env.N ?? 1e6), p = w.room(N);
const ranges = {
  "(-1, 0]": () => -(rnd() + rnd() / 4294967296) % 1,
  "(-0.3, 0.42)": () => 0.72 * rnd() - 0.3,
  "2^[-60, 60)": () => (1 + rnd()) * 2 ** Math.floor(rnd() * 120 - 60),
  "any bits": () => { U[0] = (rnd() * 4294967296) >>> 0; U[1] = (rnd() * 4294967296) >>> 0; return F[0]; },
};
const special = [0, -0, -1, -2, Infinity, -Infinity, NaN, 5e-324, -5e-324, 2 ** -1022, 1.7976931348623157e308, 2 ** 53, 2 ** 54, 1, 0.41421356237309503];
let bad = 0;
for (const [name, g] of Object.entries(ranges)) {
  const xs = Float64Array.from({ length: N }, (_, i) => (i < special.length ? special[i] : g()));
  new Float64Array(w.memory.buffer, p, N).set(xs);
  w.vlog1p(p, N);
  const r = new Float64Array(w.memory.buffer, p, N);
  let diff = 0;
  for (let i = 0; i < N; i++) if (!Object.is(r[i], log1p(xs[i]))) diff++;
  bad += diff;
  console.log(`${name.padEnd(14)} ${diff} of ${N} differ`);
}
process.exitCode = bad ? 1 : 0;
