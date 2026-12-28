// scipy.integrate.odeint's LSODA core, native: odeint_drive's loop, _lsoda, _stoda and their helpers from
// lib/scipy/_lsoda.py, statement by statement, so that every float operation happens in the same order on the same
// doubles (the Python port's floats are JS doubles too, and JS neither fuses nor reassociates) and the results, the
// right-hand side's calls and the infodict are bit-identical to the port's. The user's right-hand side (and Dfun's
// thunk) are called from here through the runtime's call path, once per evaluation, as the port calls them.
//
// Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3): scipy/integrate/src/lsoda.c and
// scipy/integrate/_odepackmodule.c; mirrors lib/scipy/_lsoda.py (see NOTICE.md for the copyright, BSD license and
// ODEPACK attribution). The port stays the reference: a change is made there first and mirrored here.
//
// numpy.ts registers drive() in _numpy as _odeint_drive; lib/scipy/_lsoda.py's odeint_drive calls it after its own
// setup (argument conversion, workspace sizes and admission, the output and infodict arrays), and keeps
// everything that formats a message.
import * as Obj from "./object";
import * as O from "./ops";
import { glibcPow } from "./libm";
import { floatRepr } from "./format";
import { POLL_INTR as INTR, INTR_CTRL_C, INTR_FLUSH, takeFlush } from "./interrupt";
import { raiseCtrlC } from "./ctrlc";
import { stdout, stderr } from "./builtins";

const { T, raise } = Obj;

// (numpy.ts binds these when it makes _numpy: the ndarray class and a fresh 1-d float64 array, admitted as
// np.array's)
let ndarrayType: any = null;
let newF64: ((n: number) => any) | null = null;
export function bindOdeint(A: any, make: (n: number) => any): void {
  ndarrayType = A;
  newF64 = make;
}

const EPS = 2.220446049250313e-16;
const SAFE_MIN = 2.2250738585072014e-308;
const SM1 = [0.5, 0.575, 0.55, 0.45, 0.35, 0.25, 0.20, 0.15, 0.10, 0.075, 0.050, 0.025];
const CONVERGED = 0, NO_CONV = 1, RETRY = 3;

// C fmax/fmin, as the port's _fmax/_fmin: a NaN first operand is ignored
const fmax = (a: number, b: number): number => (a !== a || b > a ? b : a);
const fmin = (a: number, b: number): number => (a !== a || b < a ? b : a);
// the port's _sgn: a's sign (+-1.0), or a itself when zero or NaN. Products of these signs keep ODEPACK's direction
// tests from underflowing to zero on spans near 1e-170 (#10930); intdy's range guard and itask 4's tout tests keep
// SciPy's product, as the port does
const sgn = (a: number): number => (a > 0.0 ? 1.0 : a < 0.0 ? -1.0 : a);
const bitsF = new Float64Array(1), bitsU = new Uint32Array(bitsF.buffer);
// math.copysign on doubles: x's magnitude with y's sign bit
function copysign(x: number, y: number): number {
  bitsF[0] = y;
  const neg = (bitsU[1] & 0x80000000) !== 0;
  bitsF[0] = x;
  bitsU[1] = neg ? bitsU[1] | 0x80000000 : bitsU[1] & 0x7fffffff;
  return bitsF[0];
}
// the port's _div: C double division at zero
function div(a: number, b: number): number {
  if (b !== 0.0) return a / b;
  if (a === 0.0 || a !== a) return NaN;
  return copysign(Infinity, a) * copysign(1.0, b);
}
// math.pow (modules.ts): glibc's pow with CPython's domain and range errors
function mpow(a: number, b: number): number {
  if (Number.isFinite(a) && Number.isFinite(b)) {
    if ((a === 0 && b < 0) || (a < 0 && !Number.isInteger(b))) raise(T.ValueError, "math domain error");
  }
  const r = glibcPow(a, b);
  if (!Number.isFinite(r) && Number.isFinite(a) && Number.isFinite(b)) raise(T.OverflowError, "math range error");
  return r;
}
// math.sqrt (modules.ts): a negative argument is a ValueError, NaN passes
function msqrt(x: number): number {
  if (!(x >= 0 || x !== x)) raise(T.ValueError, `expected a nonnegative input, got ${floatRepr(x)}`);
  return Math.sqrt(x);
}
// math.nextafter(a, b), one step (modules.ts's order of the doubles)
function nextafter(a: number, b: number): number {
  if (a !== a || b !== b) return a !== a ? a : b;
  if (a === b) return b;
  bitsF[0] = a;
  let lo = bitsU[0], hi = bitsU[1];
  const up = b > a;
  if (a === 0) return up ? 5e-324 : -5e-324;
  // (away from zero when moving in the direction of a's sign: the magnitude's bits up, else down)
  if (up === a > 0) {
    lo = (lo + 1) >>> 0;
    if (lo === 0) hi = (hi + 1) >>> 0;
  } else {
    if (lo === 0) hi = (hi - 1) >>> 0;
    lo = (lo - 1) >>> 0;
  }
  bitsU[0] = lo;
  bitsU[1] = hi;
  return bitsF[0];
}
// a Python float or int argument's double
const num = (x: any): number => {
  const v = O.fv(x);
  if (v === undefined) raise(T.TypeError, "odeint core: a float was expected");
  return v as number;
};
const int = (x: any): number => {
  if (typeof x === "boolean") return +x;
  if (typeof x !== "number" || !Number.isSafeInteger(x)) raise(T.SystemError, "odeint core: an int was expected");
  return x;
};

// _cfode's tables, as the port computed them at import (elco, tesco for each method; cm1, cm2), converted once
interface Tables { src: any; adamsE: Float64Array; adamsT: Float64Array; bdfE: Float64Array; bdfT: Float64Array; cm1: Float64Array; cm2: Float64Array }
let tables: Tables | null = null;
const floats = (xs: any): Float64Array => {
  if (!Array.isArray(xs)) raise(T.SystemError, "odeint core: a table was expected");
  const len: number = xs.length;
  const r = new Float64Array(len);
  for (let i = 0; i < len; i++) r[i] = num(xs[i]);
  return r;
};
function tablesOf(t: any): Tables {
  if (tables !== null && tables.src === t) return tables;
  if (!Array.isArray(t) || t.length !== 6) raise(T.SystemError, "odeint core: tables");
  tables = { src: t, adamsE: floats(t[0]), adamsT: floats(t[1]), bdfE: floats(t[2]), bdfT: floats(t[3]), cm1: floats(t[4]), cm2: floats(t[5]) };
  return tables;
}

// The common block (the port's _State and the st.* fields its functions set), with the driver's work vectors
class Common {
  n = 0; nyh = 0; itol = 0; jtyp = 0; lrw = 0; liw = 0;
  rtol!: Float64Array; atol!: Float64Array;
  lenrw = 0; leniw = 0; insufr = 0; insufi = 0; illin = 0; ntrep = 0; init = 0;
  hu = 0.0; tn = 0.0; tsw = 0.0; tolsf = 0.0;
  nst = 0; nfe = 0; nje = 0; nqu = 0; mused = 0; imxer = 0;
  hmin = 0.0; hmxi = 0.0;
  // (h0 was shrunk below tcrit - t, as t + (tcrit - t) rounded past tcrit; mirrors _State.h0_short)
  h0Short = false;
  // (the first step is 0, along an infinite derivative; and whether SciPy's first call ignores tcrit; mirrors
  // _State.no_start and crit_passed)
  noStart = false;
  critPassed = false;
  el = new Float64Array(13);
  // (the exit block's snapshot: hu, tn, tsw, nst, nfe, nje, nqu, mused)
  sHu = 0.0; sTn = 0.0; sTsw = 0.0; sNst = 0; sNfe = 0; sNje = 0; sNqu = 0; sMused = 0;
  ixpr = 0; mxhnil = 0; mxstep = 0; mxordn = 0; mxords = 0; meth = 0; maxord = 0;
  // (the step count at the driver's output-interval start: a continuation counts mxstep from it; mirrors _State.nsout)
  nsout: number | null = null;
  jstart = 0; nhnil = 0; nslast = 0; miter = 0; ccmax = 0.0; maxcor = 0; msbp = 0; mxncf = 0;
  nq = 0; h = 0.0; lmax = 0; l = 0; ialth = 0; rmax = 0.0; rc = 0.0; el0 = 0.0; crate = 0.0; hold = 0.0;
  nslp = 0; ipup = 0; icount = 0; irflag = 0; pdest = 0.0; pdlast = 0.0; ratio = 0.0; pdnorm = 0.0;
  elco!: Float64Array; tesco!: Float64Array; cm1!: Float64Array; cm2!: Float64Array;
  nqnyh = 0; conit = 0.0; kflag = 0; ierpj = 0; iersl = 0; jcur = 0; icf = 0;
  // (the corrector's two results besides its status)
  cM = 0; cDl = 0.0;
  // the work vectors: yh (13 n), ewt, savf, acor, y; wm (n n + 2) and ipiv once the stiff method is first used
  yh!: Float64Array; ewt!: Float64Array; savf!: Float64Array; acor!: Float64Array; y!: Float64Array;
  wm: Float64Array | null = null; ipiv: Int32Array | null = null;
  // the right-hand side: func, its extra args, tfirst; the port's conversion for a return off the fast paths
  func: any; args: any[] = []; tfirst = false; conv: any; jac: any; admit: any;
}

// Ported from SciPy 1.18.1 (BSD-3): _odepackmodule.c, ode_function_thunk; mirrors _lsoda.py _rhs_thunk. A fresh
// float64 array of y per call, as np.array(yv, dtype=float); the result read back into out by _rhs_values's rule:
// a plain list of n ints, floats or np.float64s directly, a float64 ndarray of shape (n,) through its strides,
// anything else through the port's own conversion (_rhs_values), which raises its errors.
function rhs(S: Common, t: number, y: Float64Array, out: Float64Array): void {
  const n = S.n;
  const Y = newF64!(n);
  (Y.data as Float64Array).set(y);
  const tv = O.mkfloat(t);
  const r = S.tfirst ? Obj.callObj(S.func, [tv, Y, ...S.args]) : Obj.callObj(S.func, [Y, tv, ...S.args]);
  afterCall();
  if (Array.isArray(r) && (r as any).$t !== true && (r as any).$cls === undefined && r.length === n) {
    let i = 0;
    for (; i < n; i++) {
      const v = r[i];
      let d: number | undefined;
      if (typeof v === "number") d = v;
      else if (v instanceof Obj.FloatBox) d = v.nanBits === undefined ? v.v : undefined;
      else if (typeof v === "boolean") d = +v;
      else d = O.f64Scalar(v);
      if (d === undefined) break;
      out[i] = d;
    }
    if (i === n) return;
  } else if (r instanceof Object && Obj.typeOf(r) === ndarrayType && (r as any).dt?.name === "float64" && (r as any).shape.length === 1 && (r as any).shape[0] === n) {
    const d = (r as any).data, s = (r as any).strides[0];
    for (let i = 0, p = (r as any).offset; i < n; i++, p += s) out[i] = d[p];
    return;
  }
  const vals = Obj.callObj(S.conv, [r, n]);
  for (let i = 0; i < n; i++) out[i] = num(vals[i]);
}

// Ported from SciPy 1.18.1 (BSD-3): _odepackmodule.c, ode_jacobian_thunk; mirrors _lsoda.py _prja's st.jac(tn, y):
// the port's thunk, called with y as a list of floats, returns the n*n column-major values
function jacValues(S: Common, y: Float64Array): any {
  const ys = new Array(S.n).fill(null);
  for (let i = 0; i < S.n; i++) ys[i] = O.mkfloat(y[i]);
  const r = Obj.callObj(S.jac, [O.mkfloat(S.tn), ys]);
  afterCall();
  return r;
}

// After each call of the user's function or Dfun, the poll a compiled Python loop makes (index.ts interrupted()): a
// pending flush request sends what the call printed, a Stop is a KeyboardInterrupt inside odeint. The port's loops
// over the returned values poll there; the native core's own polls take a Stop only, and a short solve can end
// before its next one.
function afterCall(): void {
  if ((INTR[0] & (INTR_CTRL_C | INTR_FLUSH)) === 0) return;
  if (takeFlush()) {
    stdout.flush();
    stderr.flush();
  }
  raiseCtrlC();
}

// LU with partial pivoting after LAPACK's dgetrf/dgetrs; mirrors _lsoda.py _getrf (column-major, at offset 2)
function getrf(a: Float64Array, n: number, offset: number, piv: Int32Array): number {
  let info = 0;
  for (let j = 0; j < n; j++) {
    if (n > 64) O.pollInterrupt();
    for (let i = 0; i < n; i++) {
      let acc = 0.0;
      const kk = i < j ? i : j;
      for (let k = 0; k < kk; k++) acc = acc + a[offset + i + k * n] * a[offset + k + j * n];
      a[offset + i + j * n] = a[offset + i + j * n] - acc;
    }
    let jp = j;
    for (let i = j + 1; i < n; i++) if (Math.abs(a[offset + i + j * n]) > Math.abs(a[offset + jp + j * n])) jp = i;
    piv[j] = jp;
    if (a[offset + jp + j * n] !== 0.0) {
      if (jp !== j) {
        for (let k = 0; k < n; k++) {
          const t = a[offset + j + k * n];
          a[offset + j + k * n] = a[offset + jp + k * n];
          a[offset + jp + k * n] = t;
        }
      }
      const pivot = a[offset + j + j * n];
      if (Math.abs(pivot) >= SAFE_MIN) {
        const r = 1.0 / pivot;
        for (let i = j + 1; i < n; i++) a[offset + i + j * n] = a[offset + i + j * n] * r;
      } else {
        for (let i = j + 1; i < n; i++) if (a[offset + i + j * n] !== 0.0) a[offset + i + j * n] = a[offset + i + j * n] / pivot;
      }
    } else if (info === 0) info = j + 1;
  }
  return info;
}
// mirrors _lsoda.py _getrs
function getrs(a: Float64Array, piv: Int32Array, b: Float64Array, n: number, offset: number): void {
  for (let j = 0; j < n; j++) {
    const jp = piv[j];
    if (jp !== j) {
      const t = b[j];
      b[j] = b[jp];
      b[jp] = t;
    }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < i; k++) b[i] = b[i] - a[offset + i + k * n] * b[k];
  for (let i = n - 1; i >= 0; i--) {
    for (let k = n - 1; k > i; k--) b[i] = b[i] - a[offset + i + k * n] * b[k];
    b[i] = div(b[i], a[offset + i + i * n]);
  }
}

// lsoda.c vmnorm; mirrors _vmnorm
function vmnorm(n: number, v: Float64Array, w: Float64Array, offset: number): number {
  let vm = 0.0;
  for (let i = 0; i < n; i++) vm = fmax(vm, Math.abs(v[i + offset]) * w[i]);
  return vm;
}
// lsoda.c fnorm; mirrors _fnorm
function fnorm(n: number, a: Float64Array, w: Float64Array, offset: number): number {
  let an = 0.0;
  for (let i = 0; i < n; i++) {
    let acc = 0.0;
    for (let j = 0; j < n; j++) acc = acc + div(Math.abs(a[offset + i + j * n]), w[j]);
    an = fmax(an, acc * w[i]);
  }
  return an;
}

// lsoda.c stoda_first_call_init; mirrors _stoda_init
function stodaInit(S: Common, tb: Tables): void {
  S.lmax = S.maxord + 1;
  S.nq = 1;
  S.l = 2;
  S.ialth = 2;
  S.rmax = 10000.0;
  S.rc = 0.0;
  S.el0 = 1.0;
  S.crate = 0.7;
  S.hold = S.h;
  S.nslp = 0;
  S.ipup = S.miter;
  S.icount = 20;
  S.irflag = 0;
  S.pdest = 0.0;
  S.pdlast = 0.0;
  S.ratio = 5.0;
  S.cm1 = tb.cm1;
  S.cm2 = tb.cm2;
  S.elco = tb.adamsE;
  S.tesco = tb.adamsT;
}
// lsoda.c stoda_reset; mirrors _stoda_reset
function stodaReset(S: Common): void {
  for (let i = 0; i < S.l; i++) S.el[i] = S.elco[i + (S.nq - 1) * 13];
  S.nqnyh = S.nq * S.nyh;
  S.rc = S.rc * S.el[0] / S.el0;
  S.el0 = S.el[0];
  S.conit = 0.5 / (S.nq + 2);
}
// lsoda.c stoda_adjust_step_size; mirrors _stoda_rescale
function stodaRescale(S: Common, rh: number): number {
  const yh = S.yh;
  rh = fmin(rh, S.rmax);
  rh = rh / fmax(1.0, Math.abs(S.h) * S.hmxi * rh);
  if (S.meth !== 2) {
    S.irflag = 0;
    const pdh = fmax(Math.abs(S.h) * S.pdlast, 0.000001);
    if (rh * pdh * 1.00001 >= SM1[S.nq - 1]) {
      rh = SM1[S.nq - 1] / pdh;
      S.irflag = 1;
    }
  }
  let r = 1.0;
  const n = S.n, nyh = S.nyh;
  for (let j = 1; j < S.l; j++) {
    r = r * rh;
    for (let i = 0; i < n; i++) yh[i + j * nyh] = yh[i + j * nyh] * r;
  }
  S.h = S.h * rh;
  S.rc = S.rc * rh;
  S.ialth = S.l;
  return rh;
}
// lsoda.c stoda_get_predicted_values; mirrors _stoda_predict
function stodaPredict(S: Common): void {
  const yh = S.yh;
  if (Math.abs(S.rc - 1.0) > S.ccmax) S.ipup = S.miter;
  if (S.nst >= S.nslp + S.msbp) S.ipup = S.miter;
  S.tn = S.tn + S.h;
  const nyh = S.nyh, nqnyh = S.nqnyh;
  let i1 = nqnyh;
  for (let jb = 0; jb < S.nq; jb++) {
    i1 -= nyh;
    for (let i = i1; i < nqnyh; i++) yh[i] = yh[i] + yh[i + nyh];
  }
}
// lsoda.c stoda_corrector_loop; mirrors _stoda_corrector (its m and dl in S.cM, S.cDl)
function stodaCorrector(S: Common, pnorm: number): number {
  const n = S.n, nyh = S.nyh, y = S.y, yh = S.yh, ewt = S.ewt, savf = S.savf, acor = S.acor;
  let m = 0;
  let rate = 0.0;
  let dl = 0.0;
  let delp = 0.0;
  for (let i = 0; i < n; i++) y[i] = yh[i];
  rhs(S, S.tn, y, savf);
  S.nfe += 1;
  if (S.ipup > 0) {
    prja(S);
    S.ipup = 0;
    S.rc = 1.0;
    S.nslp = S.nst;
    S.crate = 0.7;
    if (S.ierpj !== 0) return NO_CONV;
  }
  for (let i = 0; i < n; i++) acor[i] = 0.0;
  const el = S.el;
  for (;;) {
    if (S.miter === 0) {
      for (let i = 0; i < n; i++) {
        savf[i] = S.h * savf[i] - yh[i + nyh];
        y[i] = savf[i] - acor[i];
      }
      dl = vmnorm(n, y, ewt, 0);
      for (let i = 0; i < n; i++) {
        y[i] = yh[i] + el[0] * savf[i];
        acor[i] = savf[i];
      }
    } else {
      for (let i = 0; i < n; i++) y[i] = S.h * savf[i] - (yh[i + nyh] + acor[i]);
      S.iersl = 0;
      getrs(S.wm!, S.ipiv!, y, n, 2);
      dl = vmnorm(n, y, ewt, 0);
      for (let i = 0; i < n; i++) {
        acor[i] = acor[i] + y[i];
        y[i] = yh[i] + el[0] * acor[i];
      }
    }
    if (dl <= 100.0 * pnorm * EPS) break;
    if (m !== 0 || S.meth !== 1) {
      if (m !== 0) {
        let rm = 1024.0;
        if (dl <= 1024.0 * delp) rm = div(dl, delp);
        rate = fmax(rate, rm);
        S.crate = fmax(0.2 * S.crate, rm);
      }
      const dcon = dl * fmin(1.0, 1.5 * S.crate) / (S.tesco[1 + (S.nq - 1) * 3] * S.conit);
      if (dcon <= 1.0) {
        S.pdest = fmax(S.pdest, div(rate, Math.abs(S.h * el[0])));
        if (S.pdest !== 0.0) S.pdlast = S.pdest;
        break;
      }
    }
    m = m + 1;
    if (m === S.maxcor || (m >= 2 && dl > 2.0 * delp)) {
      if (S.miter !== 0 && S.jcur !== 1) {
        S.icf = 1;
        S.ipup = S.miter;
        return RETRY;
      }
      return NO_CONV;
    }
    delp = dl;
    O.pollInterrupt();
    rhs(S, S.tn, y, savf);
    S.nfe += 1;
  }
  S.jcur = 0;
  S.cM = m;
  S.cDl = dl;
  return CONVERGED;
}
// history retraction; mirrors _stoda_retract
function stodaRetract(S: Common): void {
  const yh = S.yh, nyh = S.nyh, nqnyh = S.nqnyh;
  let i1 = nqnyh;
  for (let jb = 0; jb < S.nq; jb++) {
    i1 -= nyh;
    for (let i = i1; i < nqnyh; i++) yh[i] = yh[i] - yh[i + nyh];
  }
}
// lsoda.c stoda_handle_corrector_failure; mirrors _stoda_corrector_failure (ncf in and out through S.cM)
function stodaCorrectorFailure(S: Common, ncf: number, told: number): number {
  S.icf = 2;
  ncf += 1;
  S.cM = ncf;
  S.rmax = 2.0;
  S.tn = told;
  stodaRetract(S);
  if (S.ierpj < 0 || S.iersl < 0) {
    S.kflag = -3;
    return -1;
  }
  if (Math.abs(S.h) <= S.hmin * 1.00001) {
    S.kflag = -2;
    return -1;
  }
  if (ncf === S.mxncf) {
    S.kflag = -2;
    return -1;
  }
  let rh = 0.25;
  S.ipup = S.miter;
  rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
  stodaRescale(S, rh);
  return 0;
}

// lsoda.c stoda; mirrors _stoda
function stoda(S: Common, tb: Tables): void {
  const n = S.n, nyh = S.nyh, y = S.y, yh = S.yh, ewt = S.ewt, savf = S.savf, acor = S.acor;
  S.kflag = 0;
  S.ierpj = 0;
  S.iersl = 0;
  S.jcur = 0;
  S.icf = 0;
  const told = S.tn;
  let ncf = 0;
  let rh = 0.0, dsm = 0.0, exsm = 0.0, rhup = 0.0, rhdn = 0.0, rhsm = 0.0;
  let dup = 0.0, ddn = 0.0, exup = 0.0, exdn = 0.0;
  let pdh = 0.0;
  let newq = 0, nqm1 = 0, nqm2 = 0;
  let shouldResetRmax = 0;
  if (S.jstart === 0) {
    stodaInit(S, tb);
    stodaReset(S);
  } else if (S.jstart === -1) {
    S.ipup = S.miter;
    S.lmax = S.maxord + 1;
    if (S.ialth === 1) S.ialth = 2;
    if (S.meth !== S.mused) {
      if (S.meth === 2) {
        S.elco = tb.bdfE;
        S.tesco = tb.bdfT;
      } else {
        S.elco = tb.adamsE;
        S.tesco = tb.adamsT;
      }
      S.ialth = S.l;
      stodaReset(S);
    }
    if (S.h !== S.hold) {
      rh = div(S.h, S.hold);
      S.h = S.hold;
      rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
      stodaRescale(S, rh);
    }
  } else if (S.jstart === -2) {
    if (S.h !== S.hold) {
      rh = div(S.h, S.hold);
      S.h = S.hold;
      stodaRescale(S, rh);
    }
  }
  stodaPredict(S);
  let pnorm = vmnorm(n, yh, ewt, 0);
  for (;;) {
    O.pollInterrupt();
    const status = stodaCorrector(S, pnorm);
    if (status === RETRY) continue;
    if (status === NO_CONV) {
      const rc = stodaCorrectorFailure(S, ncf, told);
      ncf = S.cM;
      if (rc !== 0) {
        S.hold = S.h;
        S.jstart = 1;
        return;
      }
      stodaPredict(S);
      pnorm = vmnorm(n, yh, ewt, 0);
      continue;
    }
    const mc = S.cM, dc = S.cDl;
    S.jcur = 0;
    if (mc === 0) dsm = dc / S.tesco[1 + (S.nq - 1) * 3];
    else dsm = vmnorm(n, acor, ewt, 0) / S.tesco[1 + (S.nq - 1) * 3];
    // 450: local error test.
    if (dsm > 1.0) {
      S.kflag -= 1;
      S.tn = told;
      stodaRetract(S);
      S.rmax = 2.0;
      if (Math.abs(S.h) <= S.hmin * 1.00001) {
        S.kflag = -1;
        S.hold = S.h;
        S.jstart = 1;
        return;
      }
      if (S.kflag <= -3) {
        if (S.kflag === -10) {
          S.kflag = -1;
          S.hold = S.h;
          S.jstart = 1;
          return;
        }
        rh = 0.1;
        rh = fmax(div(S.hmin, Math.abs(S.h)), rh);
        S.h = S.h * rh;
        for (let i = 0; i < n; i++) y[i] = yh[i];
        rhs(S, S.tn, y, savf);
        S.nfe += 1;
        for (let i = 0; i < n; i++) yh[i + nyh] = S.h * savf[i];
        S.ipup = S.miter;
        S.ialth = 5;
        if (S.nq === 1) {
          stodaPredict(S);
          pnorm = vmnorm(n, yh, ewt, 0);
          continue;
        }
        S.nq = 1;
        S.l = 2;
        stodaReset(S);
        stodaPredict(S);
        pnorm = vmnorm(n, yh, ewt, 0);
        continue;
      }
      rhup = 0.0;
    } else {
      S.kflag = 0;
      shouldResetRmax = 1;
      S.nst += 1;
      S.hu = S.h;
      S.nqu = S.nq;
      S.mused = S.meth;
      const el = S.el;
      for (let j = 0; j < S.l; j++) {
        const ej = el[j];
        for (let i = 0; i < n; i++) yh[i + j * nyh] = yh[i + j * nyh] + ej * acor[i];
      }
      // 460: method-switch tests, in the C operation order.
      S.icount -= 1;
      let switched = false;
      if (S.icount >= 0) {
        // (no test)
      } else if (S.meth === 1) {
        const condB = dsm > 100.0 * pnorm * EPS && S.pdest !== 0.0;
        if (!(S.nq > 5 || (!condB && S.irflag === 0))) {
          let elseBranch = 0;
          let rh1 = 0.0, rh2 = 0.0;
          if (!condB) {
            rh2 = 2.0;
            nqm2 = S.nq < S.mxords ? S.nq : S.mxords;
          } else {
            elseBranch = 1;
            exsm = 1.0 / S.l;
            rh1 = 1.0 / (1.2 * mpow(dsm, exsm) + 0.0000012);
            let rh1it = 2.0 * rh1;
            pdh = S.pdlast * Math.abs(S.h);
            if (pdh * rh1 > 0.00001) rh1it = SM1[S.nq - 1] / pdh;
            rh1 = fmin(rh1, rh1it);
            if (S.nq > S.mxords) {
              nqm2 = S.mxords;
              const lm2 = S.mxords + 1;
              const exm2 = 1.0 / lm2;
              const dm2 = vmnorm(n, yh, ewt, lm2 * nyh) / S.cm2[S.mxords - 1];
              rh2 = 1.0 / (1.2 * mpow(dm2, exm2) + 0.0000012);
            } else {
              const dm2 = dsm * (S.cm1[S.nq - 1] / S.cm2[S.nq - 1]);
              rh2 = 1.0 / (1.2 * mpow(dm2, exsm) + 0.0000012);
              nqm2 = S.nq;
            }
          }
          if ((elseBranch && rh2 >= S.ratio * rh1) || !elseBranch) {
            // 478: Adams to BDF.
            rh = rh2;
            S.icount = 20;
            S.meth = 2;
            S.miter = S.jtyp;
            S.pdlast = 0.0;
            S.nq = nqm2;
            S.l = S.nq + 1;
            rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
            stodaRescale(S, rh);
            shouldResetRmax = 1;
            switched = true;
          }
        }
      } else {
        // 480: BDF to Adams.
        let dm1 = 0.0, rh1 = 0.0, exm1 = 0.0;
        exsm = 1.0 / S.l;
        if (S.mxordn >= S.nq) {
          dm1 = dsm * (S.cm2[S.nq - 1] / S.cm1[S.nq - 1]);
          rh1 = 1.0 / (1.2 * mpow(dm1, exsm) + 0.0000012);
          nqm1 = S.nq;
          exm1 = exsm;
        } else {
          nqm1 = S.mxordn;
          const lm1 = S.mxordn + 1;
          exm1 = 1.0 / lm1;
          dm1 = vmnorm(n, yh, ewt, lm1 * nyh) / S.cm1[S.mxordn - 1];
          rh1 = 1.0 / (1.2 * mpow(dm1, exm1) + 0.0000012);
        }
        let rh1it = 2.0 * rh1;
        pdh = S.pdnorm * Math.abs(S.h);
        if (pdh * rh1 > 0.00001) rh1it = SM1[nqm1 - 1] / pdh;
        rh1 = fmin(rh1, rh1it);
        const rh2 = 1.0 / (1.2 * mpow(dsm, exsm) + 0.0000012);
        if (rh1 * S.ratio >= 5.0 * rh2) {
          dm1 = mpow(fmax(0.001, rh1), exm1) * dm1;
          if (dm1 > 1000.0 * EPS * pnorm) {
            rh = rh1;
            S.icount = 20;
            S.meth = 1;
            S.miter = 0;
            S.pdlast = 0.0;
            S.nq = nqm1;
            S.l = S.nq + 1;
            rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
            stodaRescale(S, rh);
            shouldResetRmax = 1;
            switched = true;
          }
        }
      }
      if (switched) break;
      // 488: ordinary step/order selection.
      S.ialth -= 1;
      if (S.ialth === 0) {
        rhup = 0.0;
        if (S.l !== S.lmax) {
          for (let i = 0; i < n; i++) savf[i] = acor[i] - yh[i + (S.lmax - 1) * nyh];
          dup = vmnorm(n, savf, ewt, 0) / S.tesco[2 + (S.nq - 1) * 3];
          exup = 1.0 / (S.l + 1.0);
          rhup = 1.0 / (1.4 * mpow(dup, exup) + 0.0000014);
        }
      } else {
        if (!(S.ialth > 1 || S.l === S.lmax)) for (let i = 0; i < n; i++) yh[i + (S.lmax - 1) * nyh] = acor[i];
        const r = 1.0 / S.tesco[1 + (S.nqu - 1) * 3];
        for (let i = 0; i < n; i++) acor[i] = acor[i] * r;
        S.hold = S.h;
        S.jstart = 1;
        return;
      }
    }
    // 540
    exsm = 1.0 / S.l;
    rhsm = 1.0 / (1.2 * mpow(dsm, exsm) + 0.0000012);
    rhdn = 0.0;
    if (S.nq !== 1) {
      ddn = vmnorm(n, yh, ewt, (S.l - 1) * nyh) / S.tesco[(S.nq - 1) * 3];
      exdn = 1.0 / S.nq;
      rhdn = 1.0 / (1.3 * mpow(ddn, exdn) + 0.0000013);
    }
    if (S.meth === 1) {
      pdh = fmax(Math.abs(S.h) * S.pdlast, 0.000001);
      if (S.l < S.lmax) rhup = fmin(rhup, SM1[S.l - 1] / pdh);
      rhsm = fmin(rhsm, SM1[S.nq - 1] / pdh);
      if (S.nq > 1) rhdn = fmin(rhdn, SM1[S.nq - 2] / pdh);
      S.pdest = 0.0;
    }
    if (rhsm >= rhup) {
      if (rhsm >= rhdn) {
        newq = S.nq;
        rh = rhsm;
      } else {
        newq = S.nq - 1;
        rh = rhdn;
        if (S.kflag < 0 && rh > 1.0) rh = 1.0;
      }
    } else {
      if (rhup > rhdn) {
        newq = S.l;
        rh = rhup;
        if (rh < 1.1) {
          S.ialth = 3;
          shouldResetRmax = 0;
          break;
        }
        const r = S.el[S.l - 1] / S.l;
        for (let i = 0; i < n; i++) yh[i + newq * nyh] = acor[i] * r;
        S.nq = newq;
        S.l = S.nq + 1;
        stodaReset(S);
        rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
        stodaRescale(S, rh);
        shouldResetRmax = 1;
        break;
      } else {
        newq = S.nq - 1;
        rh = rhdn;
        if (S.kflag < 0 && rh > 1.0) rh = 1.0;
      }
    }
    const bypass = S.meth === 1 && rh * pdh * 1.00001 >= SM1[newq - 1];
    if (!bypass && S.kflag === 0 && rh < 1.1) {
      S.ialth = 3;
      shouldResetRmax = 0;
      break;
    }
    if (S.kflag <= -2) rh = fmin(rh, 0.2);
    if (newq !== S.nq) {
      S.nq = newq;
      S.l = S.nq + 1;
      stodaReset(S);
    }
    rh = fmax(rh, div(S.hmin, Math.abs(S.h)));
    stodaRescale(S, rh);
    if (S.kflag === 0) {
      shouldResetRmax = 1;
      break;
    }
    stodaPredict(S);
    pnorm = vmnorm(n, yh, ewt, 0);
  }
  if (shouldResetRmax) S.rmax = 10.0;
  const r = 1.0 / S.tesco[1 + (S.nqu - 1) * 3];
  for (let i = 0; i < n; i++) acor[i] = acor[i] * r;
  S.hold = S.h;
  S.jstart = 1;
}

// lsoda.c intdy (k = 0); mirrors _intdy, into dky
function intdy(S: Common, t: number, dky: Float64Array): number {
  const hu = S.hu;
  const tp = S.tn - hu - 100.0 * EPS * (S.tn + hu);
  if ((t - tp) * (t - S.tn) > 0.0) return -2;
  nordsieck(S, t, dky);
  return 0;
}
// d = t + h - tcrit lies beyond tcrit in h's direction; unlike d * h > 0.0, the signs cannot underflow (mirrors
// _crosses)
function crosses(d: number, h: number): boolean {
  return h > 0.0 ? d > 0.0 : d < 0.0;
}
// The step's Nordsieck polynomial at t, with no range check; mirrors _nordsieck
function nordsieck(S: Common, t: number, dky: Float64Array): void {
  const yh = S.yh;
  const s = div(t - S.tn, S.h);
  const n = S.n, nyh = S.nyh;
  for (let i = 0; i < n; i++) dky[i] = yh[i + (S.l - 1) * nyh];
  for (let jb = 1; jb <= S.nq; jb++) {
    const c = S.nq - jb;
    for (let i = 0; i < n; i++) dky[i] = yh[i + c * nyh] + s * dky[i];
  }
}
// lsoda.c ewset; mirrors _ewset
function ewset(S: Common): void {
  const ewt = S.ewt, yh = S.yh;
  for (let i = 0; i < S.n; i++) ewt[i] = S.rtol[i] * Math.abs(yh[i]) + S.atol[i];
}
// lsoda.c prja (full matrix, miter 1 and 2); mirrors _prja, whose ftem is acor
function prja(S: Common): void {
  const n = S.n, y = S.y, ewt = S.ewt, savf = S.savf, ftem = S.acor, wm = S.wm!;
  S.nje += 1;
  S.ierpj = 0;
  S.jcur = 1;
  const hl0 = S.h * S.el0;
  if (S.miter === 1) {
    const values = jacValues(S, y);
    const con = -hl0;
    for (let i = 0; i < n * n; i++) wm[i + 2] = num(values[i]) * con;
  } else {
    let fac = vmnorm(n, savf, ewt, 0);
    let r0 = 1000.0 * Math.abs(S.h) * EPS * n * fac;
    if (r0 === 0.0) r0 = 1.0;
    wm[0] = msqrt(EPS);
    const srur = wm[0];
    let j1 = 2;
    for (let j = 0; j < n; j++) {
      const yj = y[j];
      const r = fmax(srur * Math.abs(yj), div(r0, ewt[j]));
      y[j] = y[j] + r;
      fac = div(-hl0, r);
      O.pollInterrupt();
      rhs(S, S.tn, y, ftem);
      for (let i = 0; i < n; i++) wm[i + j1] = (ftem[i] - savf[i]) * fac;
      y[j] = yj;
      j1 += n;
    }
    S.nfe += n;
  }
  S.pdnorm = div(fnorm(n, wm, ewt, 2), Math.abs(hl0));
  let j = 2;
  for (let i = 0; i < n; i++) {
    wm[j] = wm[j] + 1.0;
    j += n + 1;
  }
  const ier = getrf(wm, n, 2, S.ipiv!);
  if (ier !== 0) S.ierpj = 1;
}

// lsoda.c lsoda_mark_error; mirrors _mark_error ([t, istate] in S.rT, the istate returned)
function markError(S: Common): number {
  if (S.illin === 5) return -8;
  S.illin += 1;
  return -3;
}
// lsoda.c's exit block; mirrors _finish
function finish(S: Common, istate: number): number {
  S.illin = 0;
  S.sHu = S.hu;
  S.sTn = S.tn;
  S.sTsw = S.tsw;
  S.sNst = S.nst;
  S.sNfe = S.nfe;
  S.sNje = S.nje;
  S.sNqu = S.nqu;
  S.sMused = S.mused;
  return istate;
}

interface Opt { h0: number; hmax: number; hmin: number; ixpr: number; mxstep: number; mxhnil: number; mxordn: number; mxords: number }

// lsoda.c lsoda (blocks A, C, E, F, G), itask 1/4, istate 1/2; mirrors _lsoda. Returns istate; the returned t,
// which the port gives as its first value, is left in ret.t.
function lsoda(S: Common, tb: Tables, t: number, tout: number, itask: number, istate: number, opt: Opt, tcrit: number, ret: { t: number }): number {
  const n = S.n, y = S.y, yh = S.yh, ewt = S.ewt, savf = S.savf, acor = S.acor;
  ret.t = t;
  let initialJump = 0;
  if ((istate !== 1 && istate !== 2) || (itask !== 1 && itask !== 4)) return markError(S);
  if (istate !== 1 && S.init === 0) return markError(S);
  if (istate === 1) {
    S.init = 0;
    if (tout === t) {
      S.ntrep += 1;
      return S.ntrep >= 5 ? -8 : istate;
    }
    S.ntrep = 0;
    if (n <= 0 || !(S.itol >= 1 && S.itol <= 4) || (S.jtyp !== 1 && S.jtyp !== 2)) return markError(S);
    if (opt.ixpr < 0 || opt.ixpr > 1) return markError(S);
    S.ixpr = opt.ixpr;
    if (opt.mxstep < 0 || opt.mxhnil < 0) return markError(S);
    S.mxhnil = opt.mxhnil || 10;
    let h0 = opt.h0;
    S.mxstep = opt.mxstep || 500;
    S.mxordn = Math.min(opt.mxordn || 100, 12);
    S.mxords = Math.min(opt.mxords || 100, 5);
    if (sgn(tout - t) * sgn(h0) < 0.0) return markError(S);
    if (opt.hmax < 0.0 || opt.hmin < 0.0) return markError(S);
    S.hmxi = opt.hmax > 0.0 ? 1.0 / opt.hmax : 0.0;
    // SciPy 1.18.1 validates a local hmin, leaving the common block zero.
    S.hmin = 0.0;
    S.meth = 1;
    S.nyh = n;
    // block A: the core's required workspace, against the wrapper's allocation (lrw, liw)
    const len1n = 20 + (S.mxordn + 1) * n;
    const len1s = 20 + (S.mxords + 1) * n + (n * n + 2);
    const len1c = len1n;
    const len1 = Math.max(len1n, len1s);
    S.lenrw = len1 + 3 * n;
    const lenrwc = len1c + 3 * n;
    S.leniw = 20 + n;
    const leniwc = 20;
    if (S.lrw < lenrwc || S.liw < leniwc) return markError(S);
    S.insufr = S.lrw < S.lenrw ? 2 : 0;
    S.insufi = S.liw < S.leniw ? 2 : 0;
    for (let i = 0; i < n; i++) if (S.rtol[i] < 0.0 || S.atol[i] < 0.0) return markError(S);
    // Block C: initialization after workspace and tolerance checks.
    S.tn = t;
    S.tsw = t;
    S.maxord = S.mxordn;
    S.h0Short = false;
    if (itask === 4) {
      if (sgn(tcrit - tout) * sgn(tout - t) < 0.0) return markError(S);
      if (h0 !== 0.0 && crosses(t + h0 - tcrit, h0)) {
        h0 = tcrit - t;
        // t + (tcrit - t) can round past tcrit; then shrink as the in-step clamps do, and take the first step's
        // outputs up to tcrit from its polynomial
        if (crosses(t + h0 - tcrit, h0)) {
          h0 *= 1.0 - 4.0 * EPS;
          S.h0Short = true;
        }
      }
    }
    S.jstart = 0;
    S.nhnil = 0;
    S.nst = 0;
    S.nje = 0;
    S.nslast = 0;
    S.hu = 0.0;
    S.nqu = 0;
    S.mused = 0;
    S.miter = 0;
    S.ccmax = 0.3;
    S.maxcor = 3;
    S.msbp = 20;
    S.mxncf = 10;
    rhs(S, t, y, savf); // lands in yh(*,2)
    for (let i = 0; i < n; i++) yh[i + n] = savf[i];
    S.nfe = 1;
    for (let i = 0; i < n; i++) yh[i] = y[i];
    S.nq = 1;
    S.h = 1.0;
    ewset(S);
    for (let i = 0; i < n; i++) {
      if (ewt[i] <= 0.0) return markError(S);
      ewt[i] = 1.0 / ewt[i];
    }
    if (h0 === 0.0) {
      const tdist = Math.abs(tout - t);
      const w0 = fmax(Math.abs(t), Math.abs(tout));
      if (tdist < 2.0 * EPS * w0) return markError(S);
      let tol = S.rtol[0];
      if (S.itol > 2) for (let i = 0; i < n; i++) tol = fmax(tol, S.rtol[i]);
      if (tol <= 0.0) {
        for (let i = 0; i < n; i++) if (Math.abs(y[i]) !== 0.0) tol = fmax(tol, S.atol[i] / Math.abs(y[i]));
      }
      tol = fmax(tol, 100.0 * EPS);
      tol = fmin(tol, 0.001);
      let sm = vmnorm(n, yh, ewt, n);
      sm = div(1.0, tol * w0 * w0) + tol * sm * sm;
      h0 = div(1.0, msqrt(sm));
      let infinite = false;
      for (let i = 0; i < n; i++) infinite ||= Math.abs(yh[i + n]) === Infinity && ewt[i] > 0.0;
      if (infinite) {
        // As in LSODA: the first step along an infinite derivative is 0, which can't reach a later time.
        h0 = 0.0;
        S.noStart = true;
      } else if (!Number.isFinite(h0) || h0 <= 0.0) {
        // Keep finite master results when the formula underflows or
        // overflows; hmax=0 retains the existing unlimited convention.
        h0 = opt.hmax > 0.0 ? fmin(tdist, opt.hmax) : tdist;
      }
      h0 = fmin(h0, tdist);
      h0 = copysign(h0, tout - t);
    }
    const rh = Math.abs(h0) * S.hmxi;
    if (rh > 1.0) h0 = h0 / rh;
    S.h = h0;
    for (let i = 0; i < n; i++) yh[i + n] = h0 * yh[i + n];
    initialJump = 0;
  } else {
    initialJump = 1;
    S.nslast = S.nsout === null ? S.nst : S.nsout;
    if (itask === 1) {
      if (!(sgn(S.tn - tout) * sgn(S.h) < 0.0)) {
        if (intdy(S, tout, y) !== 0) return markError(S);
        ret.t = tout;
        return finish(S, 2);
      }
    } else {
      if (sgn(S.tn - tcrit) * sgn(S.h) > 0.0) return markError(S);
      if (sgn(tcrit - tout) * sgn(S.h) < 0.0) return markError(S);
      // itask 4's tout tests keep SciPy's product (see sgn)
      if ((S.tn - tout) * S.h < 0.0) {
        const hmx = Math.abs(S.tn) + Math.abs(S.h);
        if (Math.abs(S.tn - tcrit) <= 100.0 * EPS * hmx) {
          if (S.h0Short && S.nst === 1) {
            nordsieck(S, tout, y);
            ret.t = tout;
            return finish(S, 2);
          }
          for (let i = 0; i < n; i++) y[i] = yh[i];
          ret.t = tcrit;
          return finish(S, 2);
        }
        const tnext = S.tn + S.h * (1.0 + 4.0 * EPS);
        if (!(sgn(tnext - tcrit) * sgn(S.h) <= 0.0)) {
          S.h = (tcrit - S.tn) * (1.0 - 4.0 * EPS);
          if (istate === 2 && S.jstart >= 0) S.jstart = -2;
        }
      } else {
        if (intdy(S, tout, y) !== 0) return markError(S);
        ret.t = tout;
        return finish(S, 2);
      }
    }
  }
  for (;;) {
    if (initialJump) {
      if (S.meth !== S.mused && (S.insufr === 1 || S.insufi === 1)) {
        for (let i = 0; i < n; i++) y[i] = yh[i];
        ret.t = S.tn;
        return finish(S, -7);
      }
      if (S.nst - S.nslast >= S.mxstep) {
        for (let i = 0; i < n; i++) y[i] = yh[i];
        ret.t = S.tn;
        return finish(S, -1);
      }
      ewset(S);
      for (let i = 0; i < n; i++) {
        if (ewt[i] <= 0.0) {
          for (let j = 0; j < n; j++) y[j] = yh[j];
          ret.t = S.tn;
          return finish(S, -6);
        }
        ewt[i] = 1.0 / ewt[i];
      }
    }
    initialJump = 1;
    let tolsf = EPS * vmnorm(n, yh, ewt, 0);
    if (tolsf > 0.01) {
      tolsf = tolsf * 200.0;
      S.tolsf = tolsf;
      if (S.nst === 0) return markError(S);
      for (let j = 0; j < n; j++) y[j] = yh[j];
      ret.t = S.tn;
      return finish(S, -2);
    }
    const atn = Math.abs(S.tn);
    if (Math.abs(S.h) <= nextafter(atn, 2 * atn) - atn) S.nhnil += 1;
    stoda(S, tb);
    if (S.kflag === -1 || S.kflag === -2) {
      let big = 0.0;
      let imxer = 0;
      for (let i = 0; i < n; i++) {
        const size = Math.abs(acor[i] * ewt[i]);
        if (size > big) {
          big = size;
          imxer = i + 1;
        }
      }
      S.imxer = imxer;
      for (let j = 0; j < n; j++) y[j] = yh[j];
      ret.t = S.tn;
      return finish(S, S.kflag === -1 ? -4 : -5);
    }
    S.init = 1;
    if (S.meth !== S.mused) {
      S.tsw = S.tn;
      S.maxord = S.meth === 2 ? S.mxords : S.mxordn;
      if (S.meth === 2 && !(S.insufr || S.insufi)) {
        if (S.wm === null) {
          Obj.callObj(S.admit, [n, true]);
          S.wm = new Float64Array(n * n + 2);
          S.ipiv = new Int32Array(n);
        }
        S.wm[0] = msqrt(EPS);
      }
      S.insufr = Math.min(S.insufr, 1);
      S.insufi = Math.min(S.insufi, 1);
      S.jstart = -1;
    }
    if (itask === 1) {
      if (sgn(S.tn - tout) * sgn(S.h) < 0.0) continue;
      if (intdy(S, tout, y) !== 0) return markError(S);
      ret.t = tout;
      return finish(S, 2);
    }
    // itask 4
    if (S.noStart && S.critPassed) return markError(S); // (SciPy's call has itask 1 here)
    if ((S.tn - tout) * S.h >= 0.0) {
      intdy(S, tout, y);
      ret.t = tout;
      return finish(S, 2);
    }
    const hmx = Math.abs(S.tn) + Math.abs(S.h);
    if (Math.abs(S.tn - tcrit) <= 100.0 * EPS * hmx) {
      if (S.h0Short && S.nst === 1) {
        // tout lies in (tn, tcrit] here: it may be short of tcrit
        nordsieck(S, tout, y);
        ret.t = tout;
        return finish(S, 2);
      }
      for (let i = 0; i < n; i++) y[i] = yh[i];
      ret.t = tcrit;
      return finish(S, 2);
    }
    const tnext = S.tn + S.h * (1.0 + 4.0 * EPS);
    if (sgn(tnext - tcrit) * sgn(S.h) <= 0.0) continue;
    S.h = (tcrit - S.tn) * (1.0 - 4.0 * EPS);
    if (S.jstart >= 0) S.jstart = -2;
  }
}

// A float64 vector's values: a 1-d float64 ndarray read through its strides, or a list of floats
function vector(x: any): Float64Array {
  if (x instanceof Object && (x as any).dt?.name === "float64" && Array.isArray((x as any).shape) && (x as any).shape.length === 1) {
    const m: number = (x as any).shape[0], d = (x as any).data, s = (x as any).strides[0];
    const r = new Float64Array(m);
    for (let i = 0, p = (x as any).offset; i < m; i++, p += s) r[i] = d[p];
    return r;
  }
  return floats(x);
}
const contiguous = (a: any, dt: string): boolean => a instanceof Object && a.dt?.name === dt && a.offset === 0 && a.isC() && !a.ro;

// Ported from SciPy 1.18.1 (BSD-3): _odepackmodule.c, odepack_odeint; mirrors _lsoda.py odeint_drive from its loop
// on (the port's setup made y, the work sizes, the admission and out and info). tt and crit are float64 vectors
// (an ndarray or a list), out the C-ordered (m, n) float64 result, info None or the infodict's 9 arrays in the
// port's order (hu, tcur, tolsf, tsw float64; nst, nfe, nje, nqu, mused int32). conv is _rhs_values, admit
// _admit_workspace, rows _info_rows (a slot value an int32 array cannot hold goes through the port's assignment,
// which raises NumPy's error). Returns (istate, imxer, lenrw, leniw).
export function odeintDrive(func: any, args: any, tfirst: any, jac: any, y0: any, ttIn: any, critIn: any, out: any, info: any, rt: any, at: any, itol: any, lrw: any, liw: any, optIn: any, tbIn: any, conv: any, admit: any, rows: any): any {
  if (newF64 === null) raise(T.SystemError, "odeint core: not bound");
  if (!Array.isArray(args) || (args as any).$t !== true) raise(T.SystemError, "odeint core: args");
  const tb = tablesOf(tbIn);
  const S = new Common();
  const y = floats(y0);
  const n = y.length;
  const tt = vector(ttIn), m = tt.length;
  if (!contiguous(out, "float64") || out.size !== m * n) raise(T.SystemError, "odeint core: out");
  const res = out.data as Float64Array;
  const FL = ["float64", "float64", "float64", "float64", "int32", "int32", "int32", "int32", "int32"];
  let inf: any[] | null = null;
  if (info !== null) {
    if (!Array.isArray(info) || info.length !== 9) raise(T.SystemError, "odeint core: info");
    for (let i = 0; i < 9; i++) if (!contiguous(info[i], FL[i]) || info[i].shape.length !== 1 || info[i].shape[0] !== Math.max(0, m - 1)) raise(T.SystemError, "odeint core: info");
    inf = info.map((a: any) => a.data);
  }
  S.n = n;
  S.rtol = floats(rt);
  S.atol = floats(at);
  S.itol = int(itol);
  S.jtyp = jac === null ? 2 : 1;
  S.jac = jac;
  S.lrw = int(lrw);
  S.liw = int(liw);
  S.func = func;
  S.args = args;
  S.tfirst = tfirst === true;
  S.conv = conv;
  S.admit = admit;
  S.yh = new Float64Array(13 * n);
  S.ewt = new Float64Array(n);
  S.savf = new Float64Array(n);
  S.acor = new Float64Array(n);
  S.y = y;
  if (!Array.isArray(optIn) || optIn.length !== 8) raise(T.SystemError, "odeint core: options");
  const opt: Opt = { h0: num(optIn[0]), hmax: num(optIn[1]), hmin: num(optIn[2]), ixpr: int(optIn[3]), mxstep: int(optIn[4]), mxhnil: int(optIn[5]), mxordn: int(optIn[6]), mxords: int(optIn[7]) };
  const crit = critIn === null ? new Float64Array(0) : vector(critIn);
  const descending = m > 1 && tt[m - 1] < tt[0];
  let cur = m ? tt[0] : 0.0;
  let k = m ? 1 : 0;
  const putRow = (row: number) => {
    for (let i = 0; i < n; i++) res[row * n + i] = y[i];
  };
  if (m) putRow(0);
  while (k < m && tt[k] === cur) {
    putRow(k);
    k += 1;
  }
  let ci = 0, tc = crit.length ? crit[0] : NaN;
  const direction = descending ? -1.0 : 1.0;
  let itask = crit.length ? 4 : 1;
  // (SciPy moves on from a tcrit below the output, whichever way time runs, and has no other here)
  S.critPassed = crit.length === 1 && k < m && tt[k] > crit[0];
  let istate = 1;
  let imxer = 0;
  const ret = { t: 0.0 };
  while (k < m && istate > 0) {
    O.pollInterrupt();
    const tout = tt[k];
    // SciPy makes one LSODA call per output time, so mxstep bounds the
    // steps to tout across the critical-time calls below too (#5052).
    S.nsout = S.nst;
    // Unlike SciPy's direction-independent wrapper comparison, preserve
    // the critical boundary for decreasing grids too. No RHS call may
    // cross that boundary (the master-parity contract).
    while (itask === 4 && (tout - crit[ci]) * direction > 0.0) {
      const boundary = crit[ci];
      // A boundary within LSODA's roundoff threshold of the start is the
      // start: a first call toward it cannot size its initial step (with
      // h0=0 it is illegal input), and a continuation treats a tcrit
      // within its threshold of tn as reached likewise (#5052).
      const ab = Math.abs(boundary - cur), ac = Math.abs(cur), abd = Math.abs(boundary);
      if ((boundary - cur) * direction > 0.0 && !(istate === 1 && ab < 2.0 * EPS * (abd > ac ? abd : ac))) {
        istate = lsoda(S, tb, cur, boundary, 4, istate, opt, boundary, ret);
        cur = ret.t;
        if (istate < 0) break;
      }
      ci += 1;
      tc = ci < crit.length ? crit[ci] : NaN;
      if (ci >= crit.length) itask = 1;
    }
    if (istate > 0) {
      istate = lsoda(S, tb, cur, tout, itask, istate, opt, tc, ret);
      cur = ret.t;
    }
    let end = k + 1;
    putRow(k);
    if (itask === 1 && istate === 2) {
      if (Number.isFinite(S.tn) && Number.isFinite(S.h) && S.h !== 0.0) {
        // bisect_right over the times (negated for a descending grid) from end
        const x = descending ? -S.tn : S.tn;
        let lo = end, hi = m;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (x < (descending ? -tt[mid] : tt[mid])) hi = mid;
          else lo = mid + 1;
        }
        end = lo;
      } else {
        while (end < m && sgn(S.tn - tt[end]) * sgn(S.h) >= 0.0) end += 1;
      }
      if (end > k + 1 && intdyBatch(S, tt, k + 1, end, res) !== 0) {
        // This is the scalar driver's illegal-input return. Avoid
        // claiming a snapshot for an interval intdy cannot evaluate.
        end = k + 1;
      }
      if (end > k + 1) {
        for (let i = 0; i < n; i++) y[i] = res[(end - 1) * n + i];
        cur = tt[end - 1];
        S.nslast = S.nst;
      }
    }
    if (inf !== null) {
      const ints = [S.sNst, S.sNfe, S.sNje, S.sNqu, S.sMused];
      if (ints.every((v) => v >= -2147483648 && v <= 2147483647)) {
        inf[0].fill(S.sHu, k - 1, end - 1);
        inf[1].fill(S.sTn, k - 1, end - 1);
        inf[2].fill(S.tolsf, k - 1, end - 1);
        inf[3].fill(S.sTsw, k - 1, end - 1);
        for (let f = 0; f < 5; f++) inf[4 + f].fill(ints[f], k - 1, end - 1);
      } else {
        Obj.callObj(rows, [info, k, end, Obj.tuple([O.mkfloat(S.sHu), O.mkfloat(S.sTn), O.mkfloat(S.tolsf), O.mkfloat(S.sTsw), ...ints])]);
      }
    }
    imxer = istate === -4 || istate === -5 ? S.imxer : -1;
    k = end;
  }
  // (SciPy takes the step of 0 for the only output reached, and a success, with the start's values there)
  if (istate > 0 && S.noStart) istate = -3;
  return Obj.tuple([istate, imxer, S.lenrw, S.leniw]);
}

// lsoda.c intdy (k = 0), elementwise over output times; mirrors _intdy_batch's NumPy arithmetic, row by row, each
// element in its order: s = (T[i] - tn) / h, then d from yh's row nq down to row 0, d = yh[j] + s * d
function intdyBatch(S: Common, tt: Float64Array, i0: number, i1: number, res: Float64Array): number {
  const tp = S.tn - S.hu - 100.0 * EPS * (S.tn + S.hu);
  if ((tt[i0] - tp) * (tt[i0] - S.tn) > 0.0 || (tt[i1 - 1] - tp) * (tt[i1 - 1] - S.tn) > 0.0) return -2;
  const n = S.n, yh = S.yh, nq = S.nq, tn = S.tn, h = S.h;
  for (let i = i0; i < i1; i++) {
    if (((i - i0) & 1023) === 1023) O.pollInterrupt();
    const s = (tt[i] - tn) / h;
    for (let c = 0; c < n; c++) {
      let d = yh[(S.l - 1) * n + c];
      for (let j = nq - 1; j >= 0; j--) d = yh[j * n + c] + s * d;
      res[i * n + c] = d;
    }
  }
  return 0;
}
