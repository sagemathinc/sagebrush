// scipy.integrate's explicit Runge-Kutta arithmetic (lib/scipy/integrate.py's _rk_step, _error_norm, the error
// weights and _interpolant's Q), native: the same float operations in the same order as those Python loops, so
// the results are bit-identical. null (None) sends the caller to its Python loop: an input that is not a finite
// float (an int, a bigint, a NaN with a payload, complex), or a result that is not finite. numpy.ts registers
// these in _numpy as _rk_stage, _rk_bcomb, _rk_error_norm, _rk_scale and _rk_interp_q.
import * as Obj from "./object";
import * as O from "./ops";

// an exact list (or, where a Python loop only iterates, an exact tuple): a subclass may override
// __getitem__ or __iter__, which the Python loop would call, so it goes to the Python loop
const exactList = (x: any): boolean => Array.isArray(x) && (x as any).$t !== true && (x as any).$cls === undefined;
const exactSeq = (x: any): boolean => Array.isArray(x) && (x as any).$cls === undefined;

const rkF = (x: any): number => (typeof x === "number" ? (Number.isInteger(x) ? NaN : x) : x instanceof Obj.FloatBox && x.nanBits === undefined ? x.v : NaN);
const rkC = (x: any): number => (typeof x === "number" ? (Number.isInteger(x) && !Number.isSafeInteger(x) ? NaN : x) : x instanceof Obj.FloatBox && x.nanBits === undefined ? x.v : NaN);
const rkRow = (r: any, n: number, conv: (x: any) => number): Float64Array | null => {
  if (!exactList(r) || r.length !== n) return null;
  const o = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const v = conv(r[j]);
    if (!Number.isFinite(v)) return null;
    o[j] = v;
  }
  return o;
};
// a state's n: a list's, or that of a float64 1-d array, which rkState reads in place (complex and others: -1)
let ndarrayType: any = null;
export function bindRk(A: any): void {
  ndarrayType = A;
}
const isF64 = (y: any): boolean => y instanceof Object && Obj.typeOf(y) === ndarrayType && y.dt?.name === "float64" && y.shape.length === 1;
const rkLen = (y: any): number => (Array.isArray(y) ? y.length : isF64(y) ? y.shape[0] : -1);
const rkState = (y: any, n: number): Float64Array | null => {
  if (Array.isArray(y)) return rkRow(y, n, rkF);
  if (n < 0 || !isF64(y) || y.shape[0] !== n) return null;
  const o = new Float64Array(n);
  for (let j = 0, p = y.offset; j < n; j++, p += y.strides[0]) {
    if (!Number.isFinite(y.data[p])) return null;
    o[j] = y.data[p];
  }
  return o;
};
const rkOut = (o: Float64Array): any => {
  const r = new Array(o.length);
  for (let j = 0; j < o.length; j++) {
    if (!Number.isFinite(o[j])) return null;
    r[j] = O.mkfloat(o[j]);
  }
  return r;
};
const rkCoefs = (c: any): Float64Array | null => (exactList(c) ? rkRow(c, c.length, rkC) : null);
// K's rows 0..m-1, as float rows of length n
const rkK = (K: any, m: number, n: number): Float64Array[] | null => {
  if (!exactList(K) || K.length < m) return null;
  const out: Float64Array[] = [];
  for (let k = 0; k < m; k++) {
    const r = rkRow(K[k], n, rkF);
    if (r === null) return null;
    out.push(r);
  }
  return out;
};
// _rk_step's stage: yi[j] = y[j] + (the sum over terms (k, a) of K[k][j] * a) * h
export function rkStage(y: any, K: any, terms: any, h: any): any {
  const n = rkLen(y);
  const yv = rkState(y, n), hv = rkF(h);
  if (yv === null || !Number.isFinite(hv) || !exactSeq(terms)) return null;
  // (the largest stage index is tracked here, not spread into Math.max, which overflows the stack on a long row)
  const ks: number[] = [], as: number[] = [];
  let m = 0;
  for (const t of terms) {
    if (!exactSeq(t) || t.length !== 2 || !Number.isSafeInteger(t[0]) || t[0] < 0) return null;
    const a = rkC(t[1]);
    if (!Number.isFinite(a)) return null;
    ks.push(t[0]);
    as.push(a);
    if (t[0] + 1 > m) m = t[0] + 1;
  }
  const Kv = rkK(K, m, n);
  if (Kv === null) return null;
  const o = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let acc = 0.0;
    for (let i = 0; i < ks.length; i++) acc += Kv[ks[i]][j] * as[i];
    o[j] = yv[j] + acc * hv;
  }
  return rkOut(o);
}
// _rk_step's solution: y_new[j] = y[j] + h * (the sum over every k, zeros too, of K[k][j] * B[k])
export function rkBcomb(y: any, K: any, B: any, h: any): any {
  const n = rkLen(y);
  const yv = rkState(y, n), hv = rkF(h), Bv = rkCoefs(B);
  if (yv === null || Bv === null || !Number.isFinite(hv)) return null;
  const Kv = rkK(K, Bv.length, n);
  if (Kv === null) return null;
  const o = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let acc = 0.0;
    for (let k = 0; k < Bv.length; k++) acc += Kv[k][j] * Bv[k];
    o[j] = yv[j] + hv * acc;
  }
  return rkOut(o);
}
// _comb: the sum over the nonzero coefficients c[k] of K[k][j] * c[k]
const rkComb = (Kv: Float64Array[], c: Float64Array, j: number): number => {
  let acc = 0.0;
  for (let k = 0; k < c.length; k++) if (c[k] !== 0.0) acc += Kv[k][j] * c[k];
  return acc;
};
// _error_norm, both branches (E; DOP853's E5 and E3)
export function rkErrorNorm(K: any, E: any, E5: any, E3: any, h: any, scale: any): any {
  const n = Array.isArray(scale) ? scale.length : -1;
  const sv = rkRow(scale, n, rkC), hv = rkF(h);
  if (sv === null || !Number.isFinite(hv)) return null;
  if (n === 0) return O.mkfloat(0.0);
  let r: number;
  if (E5 !== null) {
    const e5c = rkCoefs(E5), e3c = rkCoefs(E3);
    if (e5c === null || e3c === null) return null;
    const Kv = rkK(K, Math.max(e5c.length, e3c.length), n);
    if (Kv === null) return null;
    let e5 = 0.0, e3 = 0.0;
    for (let j = 0; j < n; j++) {
      const a = Math.abs(rkComb(Kv, e5c, j) / sv[j]);
      const b = Math.abs(rkComb(Kv, e3c, j) / sv[j]);
      e5 += a * a;
      e3 += b * b;
    }
    if (e5 === 0 && e3 === 0) return O.mkfloat(0.0);
    r = (Math.abs(hv) * e5) / Math.sqrt((e5 + 0.01 * e3) * n);
  } else {
    const ec = rkCoefs(E);
    if (ec === null) return null;
    const Kv = rkK(K, ec.length, n);
    if (Kv === null) return null;
    let s = 0.0;
    for (let j = 0; j < n; j++) {
      const e = Math.abs((rkComb(Kv, ec, j) * hv) / sv[j]);
      s += e * e;
    }
    r = Math.sqrt(s / n);
  }
  return Number.isFinite(r) ? O.mkfloat(r) : null;
}
// the step's error weights: atol[j] + max(abs(y[j]), abs(y_new[j])) * rtol[j]
export function rkScale(atol: any, rtol: any, y: any, yNew: any): any {
  const n = rkLen(y);
  const av = rkRow(atol, n, rkC), rv = rkRow(rtol, n, rkC), yv = rkState(y, n), zv = rkState(yNew, n);
  if (av === null || rv === null || yv === null || zv === null) return null;
  const o = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const a = Math.abs(yv[j]), b = Math.abs(zv[j]);
    // (np.maximum's: a NaN either side is NaN, as SciPy's weights after an infinite derivative's step)
    o[j] = av[j] + (b > a || b !== b ? b : a) * rv[j];
  }
  return rkOut(o);
}
// _interpolant's Q for RK45 and RK23: Q[j][c] = _comb(K, column c of P, j)
export function rkInterpQ(K: any, P: any, n: any): any {
  if (!exactList(P) || P.length === 0 || !Number.isSafeInteger(n) || n < 0) return null;
  const rows: Float64Array[] = [];
  for (const r of P) {
    const rv = rkCoefs(r);
    if (rv === null || (rows.length > 0 && rv.length !== rows[0].length)) return null;
    rows.push(rv);
  }
  const nc = rows[0].length;
  const Kv = rkK(K, rows.length, n);
  if (Kv === null) return null;
  const out = new Array(n);
  for (let j = 0; j < n; j++) {
    const q = new Float64Array(nc);
    for (let c = 0; c < nc; c++) {
      let acc = 0.0;
      for (let k = 0; k < rows.length; k++) if (rows[k][c] !== 0.0) acc += Kv[k][j] * rows[k][c];
      q[c] = acc;
    }
    const row = rkOut(q);
    if (row === null) return null;
    out[j] = row;
  }
  return out;
}
