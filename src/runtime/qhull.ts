// The private kernel for scipy.spatial. Each call gets fresh C statics and
// heap, even after a trap. Reuse only the (zeroed) linear memory. The Wasm
// maximum enforces the engine allowance on every malloc, including Qhull's
// internal allocations. Returned arrays go through NumPy's admission checks.
import { assetBytes } from "./wasm-asset";
import { moduleAllowance } from "./engine";
import { memoryGuard, newBuiltinModule } from "./modules";
import { gecon } from "./numpy_linalg";
import { admitWork, ARRAY_LIMITS, NDArray, empty, toDtype } from "./numpy";
import * as Obj from "./object";
import * as O from "./ops";
import { RetiredDebt } from "./retired-debt";

let compiled: WebAssembly.Module | undefined;
let arena: WebAssembly.Memory | undefined;
let pages = 0;
const debt = new RetiredDebt();
const PAGE = 65536;
const INITIAL = 32; // --initial-memory in build-qhull.mjs
const STRIDE = 4096;

function workspace() {
  const bytes = Math.min(2 ** 32, ARRAY_LIMITS.bytes, Number(moduleAllowance()));
  let maximum = Math.floor((bytes - debt.bytes()) / PAGE);
  // Replace the memory if its old bound would allow too much growth,
  // or if a raised allowance would leave more room even after retirement.
  if (arena && (pages > maximum || pages + arena.buffer.byteLength / PAGE < maximum)) {
    debt.retire(arena);
    arena = undefined;
    maximum = Math.floor((bytes - debt.bytes()) / PAGE);
  }
  if (maximum < INITIAL) {
    const need = INITIAL * PAGE + debt.bytes();
    memoryGuard("Qhull workspace", Number.isSafeInteger(need) ? need : bytes + 1, bytes, "Qhull");
  }
  if (!arena) {
    pages = maximum;
    arena = new WebAssembly.Memory({ initial: INITIAL, maximum });
  } else {
    const data = new Uint8Array(arena.buffer);
    for (let i = 0; i < data.length; i += PAGE) {
      data.fill(0, i, i + PAGE);
      O.pollInterrupt();
    }
  }
  return arena;
}

function copy(dst: any, src: any) {
  for (let i = 0; i < src.length; i += STRIDE) {
    dst.set(src.subarray(i, i + STRIDE), i);
    O.pollInterrupt();
  }
}

function doubles(a: any, rank: number): NDArray {
  if (!(a instanceof NDArray) || a.dt.name !== "float64" || !a.isC() || a.shape.length !== rank)
    Obj.raise(Obj.T.TypeError, "Qhull needs a contiguous array of doubles");
  return a;
}

function compute(input: any, command: any, feasible: any) {
  const x = doubles(input, 2);
  const [n, d] = x.shape;
  const interior = feasible === null ? null : doubles(feasible, 1);
  // This is also callable directly. Only geometry flags, no file, trace
  // or output options. A halfspace command must have a feasible point.
  if (!n || d < 2 || typeof command !== "string" ||
      !/^qhull [idvH]( (Q(J|bb|c|z|x|12|t|u|G-?\d+)|Pp))*$/.test(command) ||
      (command[6] === "H" ? !interior || interior.size !== d - 1 || d < 3 : interior !== null))
    Obj.raise(Obj.T.ValueError, "invalid Qhull arguments");
  const g = globalThis as any;
  if (g.__SAGEBRUSH_NO_WASM__ || g.process?.env?.SAGEBRUSH_NO_WASM || typeof WebAssembly !== "object")
    Obj.raise(Obj.T.RuntimeError, "scipy.spatial Qhull needs WebAssembly");
  compiled ??= new WebAssembly.Module(assetBytes("QHULL", "sagebrush-qhull.wasm", "Qhull") as any);
  const memory = workspace();
  const out: NDArray[] = [];
  let message = "";
  const failed = {};
  function failure(code: number): never {
    if (code === 4) memoryGuard("Qhull workspace", (pages + 1) * PAGE, pages * PAGE, "Qhull");
    throw failed;
  }
  function diagnostic(code: number, p: number, n: number) {
    if (!message) message = "QH" + code + " " + new TextDecoder().decode(new Uint8Array(memory.buffer, p >>> 0, n));
  }
  function emit(real: number, p: number, length: number) {
    const a = empty([length], toDtype(real ? "float64" : "int32"));
    const View = real ? Float64Array : Int32Array;
    copy(a.data, new View(memory.buffer, p >>> 0, length));
    out.push(a);
  }
  // Link the WASI C library without granting it access to files or clocks.
  const wasi: Record<string, Function> = { proc_exit: failure };
  for (const imp of WebAssembly.Module.imports(compiled))
    if (imp.module === "wasi_snapshot_preview1") wasi[imp.name] ??= () => 8; // EBADF
  const kernel = new WebAssembly.Instance(compiled, {
    env: { memory, failure, diagnostic, emit, poll_stop: O.pollInterrupt },
    wasi_snapshot_preview1: wasi,
  }).exports as { malloc(bytes: number): number; run(n: number, cols: number, x: number, cmd: number, interior: number): void };
  function alloc(bytes: number) {
    if (bytes > pages * PAGE) failure(4);
    const addr = kernel.malloc(bytes) >>> 0;
    if (!addr) failure(4);
    return addr;
  }
  function put(a: NDArray) {
    const p = alloc(a.size * 8);
    copy(new Float64Array(memory.buffer, p, a.size), a.data.subarray(a.offset, a.offset + a.size));
    return p;
  }
  try {
    const cmd = alloc(command.length + 1);
    const buf = new Uint8Array(memory.buffer, cmd, command.length + 1);
    for (let i = 0; i < command.length; i++) buf[i] = command.charCodeAt(i);
    buf[command.length] = 0;
    const points = put(x);
    kernel.run(n, d, points, cmd, interior ? put(interior) : 0);
    if (command[6] === "i" && command.split(" ").includes("Qbb")) emit(1, points, x.size);
    return out;
  } catch (e) {
    if (e === failed) return message || "Qhull could not construct the hull";
    if (e instanceof WebAssembly.RuntimeError) Obj.raise(Obj.T.SystemError, "Qhull kernel failed: " + e.message);
    throw e;
  }
}

// Store each vertex difference in a row: the row-major matrix here is
// T^t, the matrix seen by GETRF, GECON and GETRS in the SciPy wheel.
// Transpose the solution of (T^t) B = I to get the transform for T c = x - r.
// Reproduce the small OpenBLAS kernels' reduction order:
// even one ulp at a block boundary can change which face a walk crosses.
function madd(a: number, b: number, c: number): number {
  const p = a * b;
  if (!p || !c) return p + c;
  // Dekker product and error-free sums. Keep the low part of the two
  // residuals as well, to resolve a halfway rounding in the last addition.
  const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
  const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
  const e = ah * bh - p + ah * bl + al * bh + al * bl;
  const s = p + c, z = s - p, t = p - (s - z) + (c - z);
  const r = t + e, w = r - t, lo = t - (r - w) + (e - w);
  const hi = s + r;
  if (lo) {
    const rem = r - (hi - s);
    if ((rem > 0 && lo > 0) || (rem < 0 && lo < 0)) {
      const adjusted = hi + 2 * rem;
      if (adjusted - hi === 2 * rem) return adjusted;
    }
  }
  return hi;
}

// Solve within 16-row blocks and their 8/4/2/1 tails. The contribution
// from already solved blocks is a single dot product in increasing order,
// including in the backward solve. Within a block each update is fused.
function substitute(a: Float64Array, b: Float64Array, n: number, start: number, end: number,
                    first: number, last: number, upper: boolean) {
  let pos = upper ? end : start;
  while (upper ? pos > start : pos < end) {
    const left = upper ? pos - start : end - pos;
    // Traverse the same block partition from either end.
    const width = Math.min(16, upper ? left & -left : 1 << Math.floor(Math.log2(left)));
    const lo = upper ? pos - width : pos, hi = lo + width;
    O.pollInterrupt();
    for (let j = first; j < last; j++) {
      for (let r = 0; r < width; r++) {
        const i = upper ? hi - 1 - r : lo + r, row = i * n;
        let dot = 0;
        for (let k = upper ? hi : start; k < (upper ? end : lo); k++)
          dot = madd(a[row + k], b[k * n + j], dot);
        let v = b[row + j] - dot;
        for (let k = 0; k < r; k++) {
          const h = upper ? hi - 1 - k : lo + k;
          v = madd(-a[row + h], b[h * n + j], v);
        }
        b[row + j] = upper ? v * (1 / a[row + i]) : v;
      }
    }
    pos = upper ? lo : hi;
  }
}

// GEMM for the trailing matrix. The 12-column kernel splits short row
// tails across the remaining lanes and folds adjacent pairs.
function panelDot(a: Float64Array, n: number, i: number, j: number, lo: number, mid: number, end: number) {
  let dot = 0, k = lo;
  if (i >= n - (n - mid) % 8 && j < end - (end - mid) % 12) {
    const lanes = i < n - (n - mid) % 4 ? 2 : 4;
    k = mid - (mid - lo) % lanes;
    for (let l = 0; l < lanes; l += 2) {
      let even = 0, odd = 0;
      for (let h = lo + l; h < k; h += lanes) {
        even = madd(a[i * n + h], a[h * n + j], even);
        odd = madd(a[i * n + h + 1], a[(h + 1) * n + j], odd);
      }
      dot += even + odd;
    }
  }
  for (; k < mid; k++) dot = madd(a[i * n + k], a[k * n + j], dot);
  return dot;
}

function factor(a: Float64Array, b: Float64Array, n: number, start: number, end: number): boolean {
  // Larger panels split at half the columns rounded to the kernel width.
  const width = 2 * Math.ceil(Math.floor((end - start) / 2) / 2);
  if (width > 4) {
    for (let lo = start; lo < end; lo += width) {
      const mid = Math.min(lo + width, end);
      if (!factor(a, b, n, lo, mid)) return false;
      if (mid === end) break;
      substitute(a, a, n, lo, mid, mid, end, false);
      for (let i = mid; i < n; i++) {
        if ((i - mid) % 16 === 0) O.pollInterrupt();
        for (let j = mid; j < end; j++) {
          a[i * n + j] -= panelDot(a, n, i, j, lo, mid, end);
        }
      }
    }
    return true;
  }
  for (let k = start; k < end; k++) {
    let pivot = k;
    for (let i = start; i < n; i++) {
      const row = i * n;
      let j = start, dot = 0, odd = 0;
      if (i < k) {
        // Strided DDOT for U: accumulate even and odd pairs separately.
        for (; j + 3 < i; j += 4) {
          dot += a[row + j] * a[j * n + k] + a[row + j + 2] * a[(j + 2) * n + k];
          odd += a[row + j + 1] * a[(j + 1) * n + k] + a[row + j + 3] * a[(j + 3) * n + k];
        }
      } else if (i < n - (n - k) % 4) {
        // DGEMV updates full groups of four rows in 4/2/1-column
        // chunks. Each vector dot starts with the second product.
        while (j + 1 < k) {
          const stop = j + (j + 3 < k ? 4 : 2);
          let v = madd(a[row + j], a[j * n + k], a[row + j + 1] * a[(j + 1) * n + k]);
          j += 2;
          for (; j < stop; j++) v = madd(a[row + j], a[j * n + k], v);
          a[row + k] -= v;
        }
      }
      for (; j < Math.min(i, k); j++) dot = madd(a[row + j], a[j * n + k], dot);
      a[row + k] -= dot + odd;
      if (i > k && Math.abs(a[row + k]) > Math.abs(a[pivot * n + k])) pivot = i;
    }
    if (pivot !== k) {
      for (let j = 0; j < n; j++) {
        const u = k * n + j, v = pivot * n + j;
        const x = a[u], y = b[u];
        a[u] = a[v]; a[v] = x;
        b[u] = b[v]; b[v] = y;
      }
    }
    const p = a[k * n + k];
    if (!p) return false;
    for (let i = k + 1; i < n; i++)
      a[i * n + k] = Math.abs(p) < 2 ** -1022 ? a[i * n + k] / p : a[i * n + k] * (1 / p);
  }
  return true;
}

function indices(a: any, width: number): NDArray {
  if (!(a instanceof NDArray) || a.dt.name !== "int32" || !a.isC() || a.ndim !== 2 || a.shape[1] !== width)
    Obj.raise(Obj.T.TypeError, "Qhull needs a contiguous index matrix");
  return a;
}

function transforms(points: NDArray, simplices: NDArray) {
  const p = doubles(points, 2), n = p.shape[1], s = indices(simplices, n + 1);
  const count = s.shape[0], size = n * n;
  if (n < 2) Obj.raise(Obj.T.ValueError, "Need at least 2-D data");
  admitWork(8 * (count * (size + n) + 2 * size + 2 * n), "Delaunay transform");
  const dt = toDtype("float64"), out = empty([count, n + 1, n], dt);
  const a: Float64Array = empty([n, n], dt).data;
  const b: Float64Array = empty([n, n], dt).data;
  for (let f = 0; f < count; f++) {
    O.pollInterrupt();
    const base = f * (size + n);
    b.fill(0);
    for (let i = n; i >= 0; i--) {
      const v = s.data[s.offset + f * (n + 1) + i];
      if (v < 0 || v >= p.shape[0]) Obj.raise(Obj.T.IndexError, "invalid simplex vertex");
      for (let j = 0; j < n; j++) {
        const x = p.data[p.offset + v * n + j];
        if (i === n) out.data[base + size + j] = x;
        else a[i * n + j] = x - out.data[base + size + j];
      }
    }
    let norm = 0;
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += Math.abs(a[i * n + j]);
      norm = Math.max(norm, sum);
      b[j * n + j] = 1;
    }
    if (!factor(a, b, n, 0, n) || gecon(a, n, norm) < 1000 * Number.EPSILON) {
      out.data.fill(NaN, base, base + size + n);
      continue;
    }
    substitute(a, b, n, 0, n, 0, n, false);
    substitute(a, b, n, 0, n, 0, n, true);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) out.data[base + i * n + j] = b[j * n + i];
  }
  return out;
}

// Point location follows SciPy 1.18.1 spatial/_qhull.pyx (NOTICE.md).
// In contrast to the solve, each coordinate rounds the product before adding.
function locate(x: NDArray, t: NDArray, adj: NDArray, eq: NDArray, low: NDArray, high: NDArray,
                scale: any, shift: any, brute: any, tolerance: any) {
  const n = doubles(x, 2).shape[1], count = doubles(t, 3).shape[0];
  if (n < 2 || t.shape[1] !== n + 1 || t.shape[2] !== n || indices(adj, n + 1).shape[0] !== count ||
      doubles(eq, 2).shape[0] !== count || eq.shape[1] !== n + 2 ||
      doubles(low, 1).size !== n || doubles(high, 1).size !== n)
    Obj.raise(Obj.T.ValueError, "inconsistent Delaunay dimensions");
  const scalar = (value: any) => O.fv(value) ?? Obj.raise(Obj.T.TypeError, "Qhull needs a real scalar");
  const eps = scalar(tolerance), multiplier = scalar(scale), offset = scalar(shift);
  const broad = Math.sqrt(eps), exhaustive = O.truth(brute);
  const out = empty([x.shape[0]], toDtype("int32"));
  const width = n * (n + 1);
  const neighbor = (i: number, k: number) => adj.data[adj.offset + i * (n + 1) + k];
  let q = x.offset, lifted = 0;
  function distance(i: number) {
    const p = eq.offset + i * (n + 2);
    let v = eq.data[p + n + 1];
    for (let k = 0; k < n; k++) v += eq.data[p + k] * x.data[q + k];
    return v + eq.data[p + n] * lifted;
  }
  // Return the first face to cross, -1 inside or -2 for an inconsistent
  // simplex. Only a face shared with a degenerate neighbor gets broad eps.
  function check(i: number, from: number, directed: boolean) {
    const p = t.offset + i * width, origin = p + n * n;
    let last = 1, result = -1;
    for (let k = 0; k <= n; k++) {
      let c = last;
      if (k < n) {
        c = 0;
        for (let j = 0; j < n; j++) c += t.data[p + k * n + j] * (x.data[q + j] - t.data[origin + j]);
        last -= c;
      }
      const faceEps = from >= 0 && neighbor(i, k) === from ? broad : eps;
      if (c < -faceEps) return k;
      if (!(c >= -faceEps && c <= 1 + eps)) {
        if (!directed) return -2;
        result = -2;
      }
    }
    return result;
  }
  function scan() {
    for (let i = 0; i < count; i++) {
      if (i % STRIDE === 0) O.pollInterrupt();
      if (Number.isNaN(t.data[t.offset + i * width])) {
        for (let k = 0; k <= n; k++) {
          const j = neighbor(i, k);
          if (j >= 0 && j < count && check(j, i, false) === -1) return j;
        }
      } else if (check(i, -1, false) === -1) return i;
    }
    return -1;
  }
  let start = 0;
  function search() {
    if (!count) return -1;
    let norm = 0;
    for (let k = 0; k < n; k++) {
      const v = x.data[q + k];
      if (v < low.data[low.offset + k] - eps || v > high.data[high.offset + k] + eps) return -1;
      norm += v * v;
    }
    if (exhaustive) return scan();
    lifted = norm * multiplier + offset;
    let i = start < 0 ? 0 : start, best = distance(i);
    // With negative tolerance the distance need not increase strictly.
    for (let step = 0; best <= 0 && step < count; step++) {
      if (step % STRIDE === 0) O.pollInterrupt();
      const old = i;
      for (let k = 0; k <= n; k++) {
        const j = neighbor(i, k);
        if (j < 0 || j >= count) continue;
        const dist = distance(j);
        if (dist > best + eps * (1 + Math.abs(best))) {
          i = j;
          best = dist;
        }
      }
      if (old === i) break;
    }
    // Limit cycling from roundoff, then fall back to the exhaustive scan.
    for (let step = 0; step <= Math.floor(count / 4); step++) {
      if (step % STRIDE === 0) O.pollInterrupt();
      const face = check(i, -1, true);
      if (face === -1) return start = i;
      if (face === -2) break;
      const j = neighbor(i, face);
      if (j < 0 || j >= count) {
        start = i;
        return -1;
      }
      i = j;
    }
    return start = scan();
  }
  for (let i = 0; i < out.size; i++, q += n) {
    if (i % STRIDE === 0) O.pollInterrupt();
    out.data[i] = search();
  }
  return out;
}

newBuiltinModule("_spatial_qhull", (m) => {
  m.transforms = Obj.builtin(transforms, "transforms");
  m.locate = Obj.builtin(locate, "locate");
  m.compute = Obj.builtin(compute, "compute");
});
