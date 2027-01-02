// Our functions' results, as raw floats on standard output.
//   node ours.mjs NAME ARGUMENTS WORK             NAME as in functions.mjs
//   node ours.mjs NAME FIRST COUNT STEP           one float32, by its bits
import { openSync, readFileSync, readSync, writeSync } from "node:fs";
import { join } from "node:path";
import { load } from "./runtime.mjs";

const T = await load("libm"), S = await load("fdlibm");
const [name, a, b, c] = process.argv.slice(2);
const BLOCK = 65536;
const wait = new Int32Array(new SharedArrayBuffer(4));
function put(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  for (let at = 0; at < bytes.length; ) {
    try {
      at += writeSync(1, bytes, at);
    } catch (e) {
      if (e.code !== "EAGAIN") throw e;
      Atomics.wait(wait, 0, 0, 1);
    }
  }
}
const need = (f) => { if (typeof f !== "function") throw new Error(`no function for ${name} in src/runtime`); return f; };

const sweeps = { expf: "glibcExpf", log1pf: "glibcLog1pf" };
if (sweeps[name]) {
  const f = need(T[sweeps[name]]), count = Number(b), step = Number(c);
  const bits = new Uint32Array(BLOCK), x = new Float32Array(bits.buffer), out = new Float32Array(BLOCK);
  for (let i = 0; i < count; i += BLOCK) {
    const n = Math.min(BLOCK, count - i);
    for (let j = 0; j < n; j++) bits[j] = Number(a) + (i + j) * step;
    for (let j = 0; j < n; j++) out[j] = f(x[j]);
    put(out.subarray(0, n));
  }
} else {
  const one = { exp: T.glibcExp, log: T.glibcLog, logplain: T.glibcLog && ((x) => T.glibcLog(x, false)), exp2: T.glibcExp2,
    log1p: T.log1p, expm1: S.expm1, sinh: S.sinh, cosh: S.cosh, tanh: S.tanh, log10: S.log10 };
  const two = { pow: T.glibcPow, powf: T.glibcPowf };
  const [module, fn] = name.split("-");
  const pairs = name in two || fn === "pow", F = name === "powf" ? Float32Array : Float64Array;
  const args = new F(BLOCK * (pairs ? 2 : 1)), bytes = new Uint8Array(args.buffer), out = new F(BLOCK);
  let block;
  if (fn) { // Rust, as WebAssembly (run.mjs builds it): kernel, relaxed or engine
    const w = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(b, module + ".wasm")))).exports;
    if (module !== "engine") {
      const t = fn === "exp" ? T.EXP_TABLES : T.LOG_TABLES;
      new Float64Array(w.memory.buffer, w.tables(), t.length).set(t);
      if (module === "relaxed" && !w.fma_probe()) throw new Error("relaxed SIMD does not fuse on this computer");
    }
    block = (n) => {
      new Float64Array(w.memory.buffer, w.input(), args.length).set(args);
      if (module === "engine") w[fn](n); else w["v" + fn](w.input(), w.output(), n, w.tables());
      out.set(new Float64Array(w.memory.buffer, w.output(), BLOCK));
    };
  } else if (pairs) {
    const f = need(two[name]);
    block = (n) => { for (let i = 0; i < n; i++) out[i] = f(args[2 * i], args[2 * i + 1]); };
  } else {
    const f = need(one[name]);
    block = (n) => { for (let i = 0; i < n; i++) out[i] = f(args[i]); };
  }
  const file = openSync(a);
  for (;;) {
    let got = 0, k;
    while (got < bytes.length && (k = readSync(file, bytes, got, bytes.length - got, null)) > 0) got += k;
    const n = got / F.BYTES_PER_ELEMENT / (pairs ? 2 : 1);
    if (n === 0) break;
    block(n);
    put(out.subarray(0, n));
  }
}
