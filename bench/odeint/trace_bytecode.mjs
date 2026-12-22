// Prototype: a register bytecode evaluator for a traced RHS (Lorenz), as the TS loop would run it.
const OP = { ADD: 0, SUB: 1, MUL: 2, DIV_F64: 3, DIV_PY: 4, NEG: 5, POW: 6, EXP: 7, CONST: 8, POW2: 9, ABS: 10, SQRT: 11, CALL1: 12 };
// code: [op, dst, a, b] quads; registers: 0..n-1 = y, n = t, then inputs (args), then constants, then temps
function makeProg(code, nreg, consts, outs) { return { code: Int32Array.from(code), nreg, consts: Float64Array.from(consts), outs: Int32Array.from(outs) }; }
const UN = [Math.exp, Math.sqrt, Math.sin];
function evalProg(p, y, t, args, out, R) {
  const n = y.length;
  for (let i = 0; i < n; i++) R[i] = y[i];
  R[n] = t;
  for (let i = 0; i < args.length; i++) R[n + 1 + i] = args[i];
  const c = p.code, L = c.length;
  let bad = 0;
  for (let pc = 0; pc < L; pc += 4) {
    const d = c[pc + 1], a = c[pc + 2], b = c[pc + 3];
    switch (c[pc]) {
      case 0: R[d] = R[a] + R[b]; break;
      case 1: R[d] = R[a] - R[b]; break;
      case 2: R[d] = R[a] * R[b]; break;
      case 3: R[d] = R[a] / R[b]; break;
      case 4: if (R[b] === 0) return -1; R[d] = R[a] / R[b]; break;
      case 5: R[d] = -R[a]; break;
      case 6: R[d] = Math.pow(R[a], R[b]); break;
      case 7: R[d] = Math.exp(R[a]); break;
      case 8: R[d] = p.consts[a]; break;
      case 9: R[d] = R[a] * R[a]; break;
      case 10: R[d] = Math.abs(R[a]); break;
      case 11: R[d] = Math.sqrt(R[a]); break;
      case 12: R[d] = UN[b](R[a]); break;
    }
  }
  const o = p.outs;
  for (let i = 0; i < o.length; i++) { const v = R[o[i]]; out[i] = v; bad |= +(v - v !== 0); }
  return bad;
}
// Lorenz: y0..2 = r0..2, t = r3, s,r,b = r4..6, temps r7..
const lorenz = makeProg([1, 7, 1, 0, 2, 8, 4, 7, 1, 9, 5, 2, 2, 10, 0, 9, 1, 11, 10, 1, 2, 12, 0, 1, 2, 13, 6, 2, 1, 14, 12, 13], 15, [], [8, 11, 14]);
// a bigger, mixed program to defeat monomorphic luck: 5-equation SEIR-like with div and pow
const seir = makeProg([
  0, 20, 0, 1, 0, 21, 20, 2, 0, 22, 21, 3, 0, 23, 22, 4,   // N = S+E+I+M+R
  4, 24, 2, 23, 2, 25, 6, 7, 2, 26, 25, 24, 2, 27, 26, 0, 5, 28, 27, 0, // -c*beta*(I/N)*S
  2, 29, 8, 1, 1, 30, 27, 29,                                // c*beta*(I/N)*S - alpha*E
  2, 31, 8, 1, 2, 32, 9, 2, 1, 33, 31, 32,                   // alpha*E - gamma*I
  2, 34, 9, 2, 2, 35, 10, 3, 1, 36, 34, 35, 2, 37, 10, 3,
  6, 38, 0, 11, 9, 39, 1, 0, 7, 40, 38, 0], 41, [], [28, 30, 33, 36, 37]);
function bench(label, p, n, nargs, iters = 2e6) {
  const y = new Float64Array(n).fill(0).map((_, i) => 1 + i * 0.37), out = new Float64Array(n), R = new Float64Array(p.nreg);
  const args = new Float64Array(nargs).map((_, i) => 0.5 + i);
  for (let k = 0; k < 2e5; k++) evalProg(p, y, 0.1, args, out, R);
  let best = Infinity;
  for (let rep = 0; rep < 5; rep++) {
    const t0 = process.hrtime.bigint();
    for (let k = 0; k < iters; k++) { y[0] += 1e-12; evalProg(p, y, 0.1, args, out, R); }
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / iters);
  }
  console.log(`${label.padEnd(50)} ${best.toFixed(1)} ns/eval`);
}
bench("bytecode switch loop, Lorenz (8 ops)", lorenz, 3, 3);
bench("bytecode switch loop, SEIR-like (25 ops, div, pow, exp)", seir, 5, 7);
bench("bytecode switch loop, Lorenz again (after polymorphism)", lorenz, 3, 3);
// call-boundary-like costs: allocate a fresh Float64Array per call (as a Python-facing entry might)
{
  const p = lorenz, R = new Float64Array(p.nreg), args = new Float64Array([10, 28, 8 / 3]);
  let best = Infinity;
  for (let rep = 0; rep < 5; rep++) {
    const t0 = process.hrtime.bigint();
    for (let k = 0; k < 2e6; k++) { const y = [1 + k * 1e-12, 2, 3]; const out = new Float64Array(3); evalProg(p, y, 0.1, args, out, R); const r = [out[0], out[1], out[2]]; if (r.length !== 3) throw 0; }
    best = Math.min(best, Number(process.hrtime.bigint() - t0) / 2e6);
  }
  console.log(`${"Lorenz with list in, fresh list out (Python-facing)".padEnd(50)} ${best.toFixed(1)} ns/eval`);
}
