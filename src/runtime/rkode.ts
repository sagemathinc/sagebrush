// scipy.integrate.ode's explicit Runge-Kutta integrators ("dopri5", "dop853", and the non-stiff stand-in for "vode"
// and "lsoda"), native: one ode.integrate() call's solver work from lib/scipy/integrate.py (_RungeKutta._restart,
// with OdeSolver._set_state, _begin and _initial_step; then the integrate loop's steps, OdeSolver.step, _step_impl,
// _rk_step, _rk_weights and _error_norm), statement by statement, so that every float operation happens in the same
// order on the same doubles (the Python solver's floats are JS doubles too, and JS neither fuses nor reassociates) and
// the results, the right-hand side's calls and the solver's state are bit-identical to the Python solver's. The
// user's f is called from here through the runtime's call path, once per evaluation, as the Python solver calls it.
//
// Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_ivp/rk.py, common.py and base.py (the step-size control,
// initial step and error norms), as lib/scipy/integrate.py follows them (see NOTICE.md). lib/scipy/integrate.py stays
// the reference: a change is made there first and mirrored here; its _ODE_CORE selects which runs, and
// test/ode-rk-native-core.test.ts compares the two.
//
// numpy.ts registers rkOde() in _numpy as _rk_ode, and odeItems()/odeSameItems() as _ode_items/_ode_same_items.
import * as Obj from "./object";
import * as O from "./ops";
import { bindRk } from "./rk";

const { T, raise } = Obj;

// (numpy.ts binds these when it makes _numpy: the ndarray class and a fresh 1-d float64 array, admitted as
// np.array's)
let ndarrayType: any = null;
let newF64: ((n: number) => any) | null = null;
export function bindRkOde(A: any, make: (n: number) => any): void {
  ndarrayType = A;
  bindRk(A);
  newF64 = make;
}

const SAFETY = 0.9, MIN_FACTOR = 0.2, MAX_FACTOR = 10.0;
const FINISHED = 0, BUDGET = 1, FAILED = 2;

// Python's float division: a zero divisor (either sign) is a ZeroDivisionError
function div(a: number, b: number): number {
  if (b === 0) raise(T.ZeroDivisionError, "division by zero");
  return a / b;
}
// Python's float ** float, through the runtime's own operator (its pow, its errors)
function pow(a: number, b: number): number {
  return O.fv(O.pow(O.mkfloat(a), O.mkfloat(b))) as number;
}
// Python's min(a, b) and max(a, b): the first unless the second compares below (above) it
const min2 = (a: number, b: number): number => (b < a ? b : a);
const max2 = (a: number, b: number): number => (b > a ? b : a);
// Mirrors _nanmax: np.maximum of two floats, NaN if either is
const nanmax2 = (a: number, b: number): number => (b > a || b !== b ? b : a);
// Mirrors _absdiv: abs(a / s) with NumPy's division by a zero weight (inf, or NaN for 0 or NaN), which is IEEE's
const absdiv = (a: number, s: number): number => Math.abs(a / s);
const bitsF = new Float64Array(1), bitsU = new Uint32Array(bitsF.buffer);
// math.nextafter(a, b), one step (modules.ts's order of the doubles)
function nextafter(a: number, b: number): number {
  if (a !== a || b !== b) return a !== a ? a : b;
  if (a === b) return b;
  if (a === 0) return b > a ? 5e-324 : -5e-324;
  bitsF[0] = a;
  let lo = bitsU[0], hi = bitsU[1];
  // (away from zero when moving in the direction of a's sign: the magnitude's bits up, else down)
  if (b > a === a > 0) {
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

// a Python int or float as its double (an int a double holds exactly), else undefined
const exactNum = (x: any): number | undefined => {
  if (typeof x === "number") return x;
  if (x instanceof Obj.FloatBox) return x.v;
  return undefined;
};
// an exact list (no subclass, which may override what the Python solver reads)
const exactList = (x: any): boolean => Array.isArray(x) && (x as any).$t !== true && (x as any).$cls === undefined;
const floatsOf = (x: any, n: number): Float64Array | null => {
  if (!exactList(x) || x.length !== n) return null;
  const r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = exactNum(x[i]);
    if (v === undefined) return null;
    r[i] = v;
  }
  return r;
};
// a float64 1-d array's n values, or null for anything else
const f64Of = (x: any, n: number): Float64Array | null => {
  if (!(x instanceof Object) || Obj.typeOf(x) !== ndarrayType || x.dt?.name !== "float64" || x.shape.length !== 1 || x.shape[0] !== n) return null;
  const r = new Float64Array(n);
  for (let i = 0, p = x.offset; i < n; i++, p += x.strides[0]) r[i] = x.data[p];
  return r;
};
const arrayOf = (v: Float64Array): any => {
  const Y = newF64!(v.length);
  (Y.data as Float64Array).set(v);
  return Y;
};
const listOf = (v: Float64Array): any[] => {
  const r = new Array(v.length).fill(null);
  for (let i = 0; i < v.length; i++) r[i] = O.mkfloat(v[i]);
  return r;
};

// The solver's instance attributes, read and written as Python's getattr and setattr would: directly in the
// instance's own properties when its class (checked once per class version) is a plain Python class whose MRO holds
// none of these names (no property, slot or class attribute to take them first) and keeps object's
// __getattribute__ and __setattr__; through getattr/setattr otherwise, or for a name the instance doesn't hold.
const hasOwn = Object.prototype.hasOwnProperty;
const NAMES = ["t", "t_old", "t_bound", "direction", "status", "nfev", "h_abs", "h_previous", "y", "_f", "y_old", "_K", "n",
  "_complex", "vectorized", "max_step", "_first_step", "_rtol", "_atol", "_conv", "_error_exponent"];
NAMES.push("_fa", "_fun_rule", "_keep_first");
const plainVer = new WeakMap<object, number>();
function plainInstance(o: any): boolean {
  const cls = o !== null && typeof o === "object" ? o.$cls : undefined;
  if (cls === undefined || cls.$customGet || cls.$ctor === null || cls.$noDict === true || cls.$jsBase !== null || cls.$impl !== undefined || Array.isArray(o)) return false;
  if (plainVer.get(cls) === cls.$ver) return true;
  for (const nm of NAMES) if (Obj.lookupType(cls, nm) !== undefined) return false;
  if (Obj.lookupType(cls, "__setattr__") !== Obj.lookupType(T.object, "__setattr__")) return false;
  plainVer.set(cls, cls.$ver);
  return true;
}
const getA = (plain: boolean, o: any, nm: string): any => (plain && hasOwn.call(o, nm) ? o[nm] : Obj.getattr(o, nm));
const setA = (plain: boolean, o: any, nm: string, v: any): void => {
  if (plain && hasOwn.call(o, nm)) o[nm] = v;
  else Obj.setattr(o, nm, v);
};

// a Python dict's value by str key (the tableaus are module dicts of str keys)
const dictGet = (d: any, k: string): any => (d instanceof Obj.PyDict ? d.$m.get(k) : undefined);

// a solver's tableau (lib/scipy/integrate.py's _RK45 or _DOP853, module constants), converted once
interface Tab { C: Float64Array; A: { k: Int32Array; a: Float64Array }[]; B: Float64Array; E: Float64Array | null; E5: Float64Array | null; E3: Float64Array | null; errOrder: number; nK: number }
const tabs = new WeakMap<object, Tab | null>();
function tabOf(d: any): Tab | null {
  if (!(d instanceof Obj.PyDict) || (d as any).$cls !== T.dict) return null;
  const known = tabs.get(d);
  if (known !== undefined) return known;
  const fl = (x: any): Float64Array | null => (exactList(x) ? floatsOf(x, x.length) : null);
  let tab: Tab | null = null;
  const C = fl(dictGet(d, "C")), B = fl(dictGet(d, "B")), Araw = dictGet(d, "A"), eo = dictGet(d, "err_order");
  const E = dictGet(d, "E") === undefined ? null : fl(dictGet(d, "E"));
  const E5 = dictGet(d, "E5") === undefined ? null : fl(dictGet(d, "E5"));
  const E3 = dictGet(d, "E3") === undefined ? null : fl(dictGet(d, "E3"));
  const extra = dictGet(d, "C_EXTRA");
  const nExtra = extra === undefined ? 0 : exactList(extra) ? extra.length : -1;
  const ok = C !== null && B !== null && exactList(Araw) && Araw.length === C.length && typeof eo === "number" && Number.isSafeInteger(eo) && nExtra >= 0
    && (E5 !== null && E3 !== null ? dictGet(d, "E") === undefined : E !== null && dictGet(d, "E5") === undefined);
  if (ok) {
    const A: { k: Int32Array; a: Float64Array }[] = [];
    let good = true;
    for (const row of Araw) {
      if (!exactList(row)) {
        good = false;
        break;
      }
      const len: number = row.length;
      const k = new Int32Array(len), a = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        const t = row[i];
        const v = Array.isArray(t) && t.length === 2 ? exactNum(t[1]) : undefined;
        if (v === undefined || typeof t[0] !== "number" || !Number.isSafeInteger(t[0]) || t[0] < 0 || t[0] >= C!.length) {
          good = false;
          break;
        }
        k[i] = t[0];
        a[i] = v;
      }
      if (!good) break;
      A.push({ k, a });
    }
    // (B, E, E5 and E3 read stages 0..len - 1, of the len(C) + 1 there are)
    const lens = [B!.length, E?.length ?? 0, E5?.length ?? 0, E3?.length ?? 0];
    if (good && lens.every((l) => l <= C!.length + 1)) tab = { C: C!, A, B: B!, E, E5, E3, errOrder: eo, nK: C!.length + 1 + nExtra };
  }
  tabs.set(d, tab);
  return tab;
}

// One integrate() call's state: the solver's attributes the Python code reads and writes
class State {
  f: any; args: any[] = []; conv: any;
  n = 0;
  t = 0.0; tOld: number | null = null; tBound = 0.0; direction = 1.0;
  y!: Float64Array; fy!: Float64Array; yOld: Float64Array | null = null;
  hAbs = 0.0; hPrev: number | null = null;
  maxStep = 0.0; errExp = 0.0;
  rtol!: Float64Array; atol!: Float64Array;
  status: string = "running"; nfev = 0;
  tab!: Tab;
  // ode's dopri5 and dop853 (_fun_rule "dopri"): what f changes in place in the state's own array is kept (_keep)
  keep = false;
  // vode and lsoda: only what the first call after set_initial_value changes (_keep_first)
  keepFirst = false;
  K: (Float64Array | null)[] = [];
}

// Mirrors integrate.py's _wrap_fun g, as OdeSolver's counted calls it: nfev counted first, then a fresh float64
// array of y (np.array(y, dtype=float)), f(t, ya, *args), and what f returned read as g reads it: a float64 ndarray
// of shape (n,), or a 0-d one for n = 1 (rhs_floats' rule for ode's integrators), or an exact list of n ints, floats
// or bools ([float(v) for v in r]) directly; anything else through g's own conversion (the solver's _conv), which
// raises its errors. own: y is the solver's state, and what f changes in it in place is kept.
function fun(S: State, t: number, y: Float64Array, own = false): Float64Array {
  const n = S.n;
  S.nfev += 1;
  const Y = newF64!(n);
  (Y.data as Float64Array).set(y);
  const r = Obj.callObj(S.f, [O.mkfloat(t), Y, ...S.args]);
  if (own) y.set((Y.data as Float64Array).subarray(0, n));
  const out = new Float64Array(n);
  if (r instanceof Object && Obj.typeOf(r) === ndarrayType && (r as any).dt?.name === "float64") {
    const sh = (r as any).shape;
    if ((sh.length === 1 && sh[0] === n) || (sh.length === 0 && n === 1)) {
      const d = (r as any).data, s = sh.length === 1 ? (r as any).strides[0] : 0;
      for (let i = 0, p = (r as any).offset; i < n; i++, p += s) out[i] = d[p];
      return out;
    }
  } else if (exactList(r) && r.length === n) {
    let i = 0;
    for (; i < n; i++) {
      const v = r[i];
      if (typeof v === "number") out[i] = v;
      else if (v instanceof Obj.FloatBox) out[i] = v.v;
      else if (typeof v === "boolean") out[i] = +v;
      else break;
    }
    if (i === n) return out;
  }
  const vals = Obj.callObj(S.conv, [r]);
  const got = floatsOf(vals, n);
  if (got === null) raise(T.SystemError, "ode core: the conversion of f's value did not give n floats");
  return got!;
}

// Mirrors _rms
function rms(v: Float64Array): number {
  if (v.length === 0) return 0.0;
  let s = 0.0;
  for (let i = 0; i < v.length; i++) {
    const a = Math.abs(v[i]);
    s += a * a;
  }
  return Math.sqrt(s / v.length);
}

// Mirrors _initial_step (Hairer, Norsett and Wanner's starting step, as SciPy's select_initial_step)
function initialStep(S: State, t0: number, y0: Float64Array, f0: Float64Array, direction: number, order: number, intervalLength: number, maxStep: number): number {
  const n = y0.length;
  if (n === 0) return Infinity;
  if (intervalLength === 0.0) return 0.0;
  const scale = new Float64Array(n);
  for (let j = 0; j < n; j++) scale[j] = S.atol[j] + Math.abs(y0[j]) * S.rtol[j];
  const v = new Float64Array(n);
  for (let j = 0; j < n; j++) v[j] = div(y0[j], scale[j]);
  const d0 = rms(v);
  for (let j = 0; j < n; j++) v[j] = div(f0[j], scale[j]);
  const d1 = rms(v);
  let h0 = d0 < 1e-5 || d1 < 1e-5 ? 1e-6 : div(0.01 * d0, d1);
  h0 = min2(h0, intervalLength);
  const y1 = new Float64Array(n);
  for (let j = 0; j < n; j++) y1[j] = y0[j] + h0 * direction * f0[j];
  const f1 = fun(S, t0 + h0 * direction, y1);
  for (let j = 0; j < n; j++) v[j] = div(f1[j] - f0[j], scale[j]);
  let d2 = rms(v);
  // (NumPy's division, as SciPy's: an infinite derivative makes h0 zero, and x / 0 is inf, or NaN for 0 or NaN;
  // h0 and m tested as Python's truth, so a NaN one is true)
  d2 = h0 !== 0 ? d2 / h0 : d2 > 0 ? Infinity : NaN;
  let h1: number;
  if (d1 <= 1e-15 && d2 <= 1e-15) h1 = max2(1e-6, h0 * 1e-3);
  else {
    const m = max2(d1, d2);
    h1 = m !== 0 ? pow(0.01 / m, 1 / (order + 1)) : Infinity;
  }
  // (min(100 * h0, h1, interval_length, max_step): each in turn replaces the least so far when it compares below it)
  let m = 100 * h0;
  if (h1 < m) m = h1;
  if (intervalLength < m) m = intervalLength;
  if (maxStep < m) m = maxStep;
  return m;
}

// Mirrors _rk_step: K[0..s] the stages (K[s] = f(t + h, y_new)); returns y_new
function rkStep(S: State, t: number, y: Float64Array, f: Float64Array, h: number): Float64Array {
  const n = S.n, tab = S.tab, K = S.K;
  K[0] = f;
  for (let s = 1; s < tab.C.length; s++) {
    const terms = tab.A[s];
    const yi = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let acc = 0.0;
      for (let i = 0; i < terms.k.length; i++) acc += K[terms.k[i]]![j] * terms.a[i];
      yi[j] = y[j] + acc * h;
    }
    K[s] = fun(S, t + tab.C[s] * h, yi);
  }
  const B = tab.B;
  const yNew = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let acc = 0.0;
    for (let k = 0; k < B.length; k++) acc += K[k]![j] * B[k];
    yNew[j] = y[j] + h * acc;
  }
  K[tab.C.length] = fun(S, t + h, yNew, S.keep);
  return yNew;
}

// Mirrors _comb: the coefficients' combination of the stages at j, zero coefficients skipped
function comb(K: (Float64Array | null)[], coefs: Float64Array, j: number): number {
  let acc = 0.0;
  for (let k = 0; k < coefs.length; k++) {
    const c = coefs[k];
    if (c !== 0.0) acc += K[k]![j] * c;
  }
  return acc;
}

// Mirrors _error_norm
function errorNorm(S: State, h: number, scale: Float64Array): number {
  const n = scale.length, tab = S.tab, K = S.K;
  if (n === 0) return 0.0;
  if (tab.E5 !== null) {
    // (DOP853: the 5th- and 3rd-order estimates combined (Hairer))
    let e5 = 0.0, e3 = 0.0;
    for (let j = 0; j < n; j++) {
      const a = absdiv(comb(K, tab.E5, j), scale[j]);
      const b = absdiv(comb(K, tab.E3!, j), scale[j]);
      e5 += a * a;
      e3 += b * b;
    }
    if (e5 === 0 && e3 === 0) return 0.0;
    return div(Math.abs(h) * e5, Math.sqrt((e5 + 0.01 * e3) * n));
  }
  let s = 0.0;
  for (let j = 0; j < n; j++) {
    const e = absdiv(comb(K, tab.E!, j) * h, scale[j]);
    s += e * e;
  }
  return Math.sqrt(s / n);
}

// Mirrors _RungeKutta._step_impl; returns false for its failure (TOO_SMALL_STEP)
function stepImpl(S: State): boolean {
  const t = S.t, y = S.y;
  const minStep = 10 * Math.abs(nextafter(t, S.direction * Infinity) - t);
  let hAbs: number;
  if (S.hAbs > S.maxStep) hAbs = S.maxStep;
  else if (S.hAbs < minStep) hAbs = minStep;
  else hAbs = S.hAbs;
  let accepted = false, rejected = false;
  let h = 0.0, tNew = 0.0, yNew: Float64Array | null = null;
  while (!accepted) {
    if (!(hAbs >= minStep)) return false;
    h = hAbs * S.direction;
    tNew = t + h;
    if (S.direction * (tNew - S.tBound) > 0) tNew = S.tBound;
    h = tNew - t;
    hAbs = Math.abs(h);
    yNew = rkStep(S, t, y, S.fy, h);
    // (_rk_weights: atol[j] + _nanmax(abs(y[j]), abs(y_new[j])) * rtol[j])
    const scale = new Float64Array(S.n);
    for (let j = 0; j < S.n; j++) scale[j] = S.atol[j] + nanmax2(Math.abs(y[j]), Math.abs(yNew[j])) * S.rtol[j];
    const err = errorNorm(S, h, scale);
    if (err < 1) {
      let factor = err === 0 ? MAX_FACTOR : min2(MAX_FACTOR, SAFETY * pow(err, S.errExp));
      // (min(1, factor): the int 1 unless factor compares below it; h_abs * 1 is h_abs)
      if (rejected) factor = factor < 1 ? factor : 1;
      hAbs *= factor;
      accepted = true;
    } else {
      hAbs *= max2(MIN_FACTOR, SAFETY * pow(err, S.errExp));
      rejected = true;
    }
  }
  S.hPrev = h;
  S.yOld = y;
  S.t = tNew;
  S.y = yNew!;
  S.hAbs = hAbs;
  S.fy = S.K[S.tab.C.length]!;
  return true;
}

// Mirrors OdeSolver.step (its status already "running", as the integrate loop calls it)
function step(S: State): void {
  if (S.n === 0 || S.t === S.tBound) {
    S.tOld = S.t;
    S.t = S.tBound;
    S.status = "finished";
  } else {
    const t = S.t;
    if (!stepImpl(S)) S.status = "failed";
    else {
      S.tOld = t;
      if (S.direction * (S.t - S.tBound) >= 0) S.status = "finished";
    }
  }
}

// _numpy._rk_ode(solver, f, args, restart, t0, y0, t_bound, nsteps, phase): one ode.integrate() call's solver work
// for an RK45 or DOP853 solver of real values that ode made with f and args (ode passes the solver's own lambda and
// (), so that f's caller is the frame the Python solver gives it). restart: _restart(t0, y0, t_bound) first
// (y0 an exact float64 1-d ndarray, t0 an int or float), then phase[0] = 1; else the solver as __init__ left it. Then
// integrate's loop: steps while the status is "running", at most nsteps. Returns (code, y): 0 finished, 1 the step
// budget used up, 2 failed (the message is TOO_SMALL_STEP), y the solver's y as a fresh float64 array; the solver's
// attributes written back as the Python code leaves them. null, before anything is done or called, for anything
// else (complex, vectorized, a tableau or an attribute of another kind), which the Python solver takes.
export function rkOde(solver: any, f: any, args: any, restart: any, t0: any, y0: any, tBound: any, nsteps: any, phase: any): any {
  const P = plainInstance(solver);
  if (getA(P, solver, "_complex") !== false && !restart) return null;
  if (O.truth(getA(P, solver, "vectorized"))) return null;
  const tab = tabOf(getA(P, solver, "_tab"));
  if (tab === null || !Array.isArray(args) || (args as any).$t !== true) return null;
  let budget: number;
  if (typeof nsteps === "number" && Number.isSafeInteger(nsteps)) budget = nsteps;
  else if (typeof nsteps === "bigint") budget = nsteps > 0n ? Infinity : -Infinity;
  else return null;
  const S = new State();
  S.f = f;
  S.args = args as any[];
  S.conv = getA(P, solver, "_conv");
  S.keep = getA(P, solver, "_fun_rule") === "dopri";
  S.keepFirst = getA(P, solver, "_keep_first") === true;
  S.tab = tab;
  const maxStep = exactNum(getA(P, solver, "max_step"));
  const firstStepObj = getA(P, solver, "_first_step");
  const firstStep = firstStepObj === null ? null : exactNum(firstStepObj);
  if (maxStep === undefined || firstStep === undefined) return null;
  S.maxStep = maxStep;
  let t0v = 0.0;
  if (restart === true) {
    // (_set_state: an exact float64 1-d y0 and an int or float t0 here; anything else is the Python solver's)
    t0v = exactNum(t0) as number;
    const tb = exactNum(tBound);
    if (t0v === undefined || tb === undefined || !(y0 instanceof Object) || Obj.typeOf(y0) !== ndarrayType || y0.dt?.name !== "float64" || y0.shape.length !== 1) return null;
    if (getA(P, solver, "n") !== y0.shape[0]) return null;
    S.n = y0.shape[0];
  } else {
    S.n = getA(P, solver, "n");
    if (typeof S.n !== "number") return null;
  }
  const rtol = floatsOf(getA(P, solver, "_rtol"), S.n), atol = floatsOf(getA(P, solver, "_atol"), S.n);
  if (rtol === null || atol === null) return null;
  S.rtol = rtol;
  S.atol = atol;
  if (restart === true) {
    // Mirrors _restart: _set_state(t0, y0, t_bound, True), y_old = None, _begin(t0, t_bound)
    S.tOld = null;
    S.t = t0v;
    const y = new Float64Array(S.n), d = y0.data, s = y0.strides[0];
    for (let i = 0, p = y0.offset; i < S.n; i++, p += s) y[i] = d[p];
    for (let i = 0; i < S.n; i++) if (!Number.isFinite(y[i])) raise(T.ValueError, "All components of the initial state `y0` must be finite.");
    S.y = y;
    S.tBound = exactNum(tBound) as number;
    S.direction = S.tBound !== t0v ? (S.tBound > t0v ? 1.0 : -1.0) : 1.0;
    S.status = "running";
    S.nfev = 0;
    S.yOld = null;
    // (_begin)
    S.fy = fun(S, S.t, S.y, S.keep || S.keepFirst);
    if (firstStep === null) {
      S.hAbs = initialStep(S, S.t, S.y, S.fy, S.direction, tab.errOrder, Math.abs(S.tBound - S.t), S.maxStep);
    } else {
      if (firstStep <= 0) raise(T.ValueError, "`first_step` must be positive.");
      if (firstStep > Math.abs(S.tBound - t0v)) raise(T.ValueError, "`first_step` exceeds bounds.");
      S.hAbs = firstStep;
    }
    S.K = new Array(tab.nK).fill(null);
    S.errExp = -1 / (tab.errOrder + 1);
    S.hPrev = null;
    if (Array.isArray(phase) && phase.length === 1) phase[0] = 1;
  } else {
    // (the solver as __init__ and _begin left it)
    const t = exactNum(getA(P, solver, "t")), tb = exactNum(getA(P, solver, "t_bound")), dir = exactNum(getA(P, solver, "direction"));
    const hAbs = exactNum(getA(P, solver, "h_abs")), errExp = exactNum(getA(P, solver, "_error_exponent"));
    const nfev = getA(P, solver, "nfev"), status = getA(P, solver, "status");
    const y = f64Of(getA(P, solver, "y"), S.n), fy = floatsOf(getA(P, solver, "_f"), S.n);
    if (t === undefined || tb === undefined || dir === undefined || hAbs === undefined || errExp === undefined || typeof nfev !== "number" || typeof status !== "string" || y === null || fy === null) return null;
    if (getA(P, solver, "t_old") !== null || getA(P, solver, "y_old") !== null || getA(P, solver, "h_previous") !== null) return null;
    S.t = t;
    S.tBound = tb;
    S.direction = dir;
    S.hAbs = hAbs;
    S.errExp = errExp;
    S.nfev = nfev;
    S.status = status;
    S.y = y;
    S.fy = fy;
    S.K = new Array(tab.nK).fill(null);
  }
  // the integrate loop
  let code = FINISHED, stepped = false;
  try {
    let steps = 0;
    while (S.status === "running") {
      if (steps >= budget) {
        code = BUDGET;
        break;
      }
      O.pollInterrupt();
      stepped = true;
      step(S);
      steps += 1;
      if ((S.status as string) === "failed") {
        code = FAILED;
        break;
      }
    }
  } finally {
    // (the solver's attributes as the Python code leaves them, after an exception from f too; its class checked
    // again, as f may have changed it)
    const P = plainInstance(solver);
    setA(P, solver, "nfev", S.nfev);
    if (restart === true || stepped) {
      setA(P, solver, "t_old", S.tOld === null ? null : O.mkfloat(S.tOld));
      setA(P, solver, "t", O.mkfloat(S.t));
      setA(P, solver, "y", arrayOf(S.y));
      setA(P, solver, "status", S.status);
      setA(P, solver, "h_abs", O.mkfloat(S.hAbs));
      setA(P, solver, "_f", listOf(S.fy));
      setA(P, solver, "h_previous", S.hPrev === null ? null : O.mkfloat(S.hPrev));
      setA(P, solver, "y_old", S.yOld === null ? null : arrayOf(S.yOld));
      setA(P, solver, "_fa", null);
      setA(P, solver, "_K", S.K.map((k) => (k === null ? null : listOf(k))));
    }
    if (restart === true) {
      setA(P, solver, "t_bound", O.mkfloat(S.tBound));
      setA(P, solver, "direction", O.mkfloat(S.direction));
    }
  }
  const Y = newF64!(S.n);
  (Y.data as Float64Array).set(S.y);
  return Obj.tuple([code, Y]);
}

// _numpy._ode_items(d): ode's integrator settings (an exact dict of str keys) as a flat tuple of its keys and values,
// when every value is None, a bool, an int, a str or a float of the exact type (whose _ode_options value is the
// object's own); else None
export function odeItems(d: any): any {
  if (!(d instanceof Obj.PyDict) || (d as any).$cls !== T.dict || d.$orig !== null || d.$buckets !== null) return null;
  const out: any[] = [];
  for (const [k, v] of d.$m) {
    if (typeof k !== "string") return null;
    const t = typeof v;
    if (!(v === null || t === "boolean" || t === "number" || t === "bigint" || t === "string" || (v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float))) return null;
    out.push(k, v);
  }
  return Obj.tuple(out);
}

// _numpy._ode_same_items(d, items): whether the dict holds exactly items' keys, in order, each with the very object
// (or, for an int, a str and a non-integral float, the same value) it held then: so its _ode_options is the same
export function odeSameItems(d: any, items: any): boolean {
  if (!(d instanceof Obj.PyDict) || (d as any).$cls !== T.dict || d.$orig !== null || d.$buckets !== null || !Array.isArray(items)) return false;
  if (d.$m.size * 2 !== items.length) return false;
  let i = 0;
  for (const [k, v] of d.$m) {
    if (k !== items[i] || v !== items[i + 1]) return false;
    i += 2;
  }
  return true;
}
