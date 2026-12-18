// SB_DIST: the TypeScript build directory (default: this checkout's dist/); a relative one is taken from the cwd
const path = require("path");
const D = path.resolve(process.env.SB_DIST || path.join(__dirname, "../../dist"));
const L = require(path.join(D, "src/runtime/libm.js"));
const C = require(path.join(D, "src/runtime/crmath.js"));
function b(label, f, iters = 2e6) {
  let s = 0; for (let i = 0; i < 2e5; i++) s += f(0.3 + i * 1e-7);
  let best = Infinity;
  for (let r = 0; r < 5; r++) { const t0 = process.hrtime.bigint(); for (let i = 0; i < iters; i++) s += f(0.3 + i * 1e-7); best = Math.min(best, Number(process.hrtime.bigint() - t0) / iters); }
  console.log(label.padEnd(30), best.toFixed(1), "ns", s > 0 ? "" : "!");
}
b("glibcExp", L.glibcExp); b("glibcLog", L.glibcLog); b("glibcPow(x, 2.5)", (x) => L.glibcPow(x, 2.5)); b("glibcPow(x, 2)", (x) => L.glibcPow(x, 2));
b("CR.sin", C.sin); b("CR.cos", C.cos); b("CR.atan", C.atan); b("Math.exp (not used)", Math.exp);
