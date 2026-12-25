// Per-sample loops of numpy.convolve and scipy.signal (lfilter, sosfilt,
// upfirdn, medfilt) over typed arrays, following SciPy 1.18.1's compiled
// signal kernels (BSD-3-Clause, see NOTICE.md). Complex arrays interleave the real and
// imaginary parts. numpy.ts checks the arrays and allocates the results.
import { pollInterrupt } from "./ops";

type Floats = Float32Array | Float64Array;
type Numbers = ArrayLike<number> & { length: number };

const POLL = 1 << 22; // multiplications between interrupt checks
const CHUNK = 1 << 19; // samples of one second-order section between them

// The full convolution, each output summed in double in order of a's index
// and rounded once on store. a is at least as long as v. The interior forms
// four outputs per pass: they share v's elements, not their sums.
export function convolve(a: Numbers, v: Numbers, out: { [i: number]: number }): void {
  const n = a.length, m = v.length, last = m - 1;
  let work = 0;
  const one = (k: number) => {
    let s = 0;
    for (let i = Math.max(0, k - last), e = Math.min(k, n - 1); i <= e; i++) s += a[i] * v[k - i];
    out[k] = s;
  };
  let k = 0;
  for (; k < last; k++) {
    if ((work += m) > POLL) work = 0, pollInterrupt();
    one(k);
  }
  for (; k + 3 < n; k += 4) {
    if ((work += 4 * m) > POLL) work = 0, pollInterrupt();
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    let i = k - last, a0 = a[i], a1 = a[i + 1], a2 = a[i + 2];
    for (let j = last; j >= 0; j--, i++) {
      const c = v[j], a3 = a[i + 3];
      s0 += a0 * c;
      s1 += a1 * c;
      s2 += a2 * c;
      s3 += a3 * c;
      a0 = a1;
      a1 = a2;
      a2 = a3;
    }
    out[k] = s0;
    out[k + 1] = s1;
    out[k + 2] = s2;
    out[k + 3] = s3;
  }
  for (; k < n + last; k++) {
    if ((work += m) > POLL) work = 0, pollInterrupt();
    one(k);
  }
}

export function convolveComplex(a: Numbers, v: Numbers, out: Floats): void {
  const n = a.length / 2, m = v.length / 2;
  let work = 0;
  for (let k = 0; k < n + m - 1; k++) {
    if ((work += 4 * m) > POLL) work = 0, pollInterrupt();
    let re = 0, im = 0;
    for (let i = Math.max(0, k - m + 1), e = Math.min(k, n - 1); i <= e; i++) {
      const ar = a[2 * i], ai = a[2 * i + 1], vr = v[2 * (k - i)], vi = v[2 * (k - i) + 1];
      re += ar * vr - ai * vi;
      im += ar * vi + ai * vr;
    }
    out[2 * k] = re;
    out[2 * k + 1] = im;
  }
}

// Whether every partial sum of the integer convolution is exact in a double
export function exactProducts(a: Numbers, v: Numbers): boolean {
  const largest = (x: Numbers) => {
    let p = 0;
    for (let i = 0; i < x.length;) {
      pollInterrupt();
      for (const stop = Math.min(x.length, i + POLL); i < stop; i++) p = Math.max(p, Math.abs(x[i]));
    }
    return p;
  };
  return largest(a) * largest(v) * Math.min(a.length, v.length) < 2 ** 53;
}

// Direct form II transposed, on rows of length `len` in place. b and a have
// order + 1 coefficients, order > 0 and a[0] = 1; z has `order` states for each row.
// Every operation rounds in the arrays' own precision, as the C loops do.
export function lfilter(b: Float64Array, a: Float64Array, x: Float64Array, z: Float64Array, len: number): void {
  const order = b.length - 1, b0 = b[0];
  let work = 0;
  for (let p = 0, q = 0; p < x.length; p += len, q += order) {
    const top = q + order - 1, bn = b[order], an = a[order];
    for (let i = p; i < p + len; i++) {
      if ((work += order) > POLL) work = 0, pollInterrupt();
      const u = x[i], v = b0 * u + z[q];
      x[i] = v;
      for (let k = q, c = 1; k < top; k++, c++) z[k] = z[k + 1] + b[c] * u - a[c] * v;
      z[top] = 0 + bn * u - an * v;
    }
  }
}

export function lfilterSingle(b: Float32Array, a: Float32Array, x: Float32Array, z: Float32Array, len: number): void {
  const f = Math.fround, order = b.length - 1, b0 = b[0];
  let work = 0;
  for (let p = 0, q = 0; p < x.length; p += len, q += order) {
    const top = q + order - 1, bn = b[order], an = a[order];
    for (let i = p; i < p + len; i++) {
      if ((work += order) > POLL) work = 0, pollInterrupt();
      const u = x[i], v = f(f(b0 * u) + z[q]);
      x[i] = v;
      for (let k = q, c = 1; k < top; k++, c++) z[k] = f(f(z[k + 1] + f(b[c] * u)) - f(a[c] * v));
      z[top] = f(0 + f(bn * u) - f(an * v));
    }
  }
}

export function lfilterComplex(b: Floats, a: Floats, x: Floats, z: Floats, len: number): void {
  const f = x instanceof Float32Array ? Math.fround : (t: number) => t;
  const order = b.length / 2 - 1, b0 = b[0], b1 = b[1];
  let work = 0;
  for (let p = 0, q = 0; p < x.length; p += 2 * len, q += 2 * order) {
    for (let i = p; i < p + 2 * len; i += 2) {
      if ((work += 8 * order) > POLL) work = 0, pollInterrupt();
      const ur = x[i], ui = x[i + 1];
      const vr = f(f(f(b0 * ur) - f(b1 * ui)) + z[q]);
      const vi = f(f(f(b0 * ui) + f(b1 * ur)) + z[q + 1]);
      x[i] = vr;
      x[i + 1] = vi;
      for (let k = 0; k < 2 * order; k += 2) {
        const br = b[k + 2], bi = b[k + 3], ar = a[k + 2], ai = a[k + 3], more = k + 2 < 2 * order;
        const sr = f((more ? z[q + k + 2] : 0) + f(f(br * ur) - f(bi * ui)));
        const si = f((more ? z[q + k + 3] : 0) + f(f(br * ui) + f(bi * ur)));
        z[q + k] = f(sr - f(f(ar * vr) - f(ai * vi)));
        z[q + k + 1] = f(si - f(f(ar * vi) + f(ai * vr)));
      }
    }
  }
}

// Second-order sections (rows b0 b1 b2 1 a1 a2) one after another on each row
// of x in place; z has two states for each section of each row.
export function sosfilt(sos: Float64Array, x: Float64Array, z: Float64Array, len: number): void {
  for (let p = 0, q = 0; p < x.length; p += len)
    for (let s = 0; s < sos.length; s += 6, q += 2) {
      const b0 = sos[s], b1 = sos[s + 1], b2 = sos[s + 2], a1 = sos[s + 4], a2 = sos[s + 5];
      let z0 = z[q], z1 = z[q + 1];
      for (let i = p, end = p + len; i < end;) {
        pollInterrupt();
        for (const stop = Math.min(end, i + CHUNK); i < stop; i++) {
          const u = x[i], v = b0 * u + z0;
          z0 = b1 * u - a1 * v + z1;
          z1 = b2 * u - a2 * v;
          x[i] = v;
        }
      }
      z[q] = z0;
      z[q + 1] = z1;
    }
}

export function sosfiltSingle(sos: Float32Array, x: Float32Array, z: Float32Array, len: number): void {
  const f = Math.fround;
  for (let p = 0, q = 0; p < x.length; p += len)
    for (let s = 0; s < sos.length; s += 6, q += 2) {
      const b0 = sos[s], b1 = sos[s + 1], b2 = sos[s + 2], a1 = sos[s + 4], a2 = sos[s + 5];
      let z0 = z[q], z1 = z[q + 1];
      for (let i = p, end = p + len; i < end;) {
        pollInterrupt();
        for (const stop = Math.min(end, i + CHUNK); i < stop; i++) {
          const u = x[i], v = f(f(b0 * u) + z0);
          z0 = f(f(f(b1 * u) - f(a1 * v)) + z1);
          z1 = f(f(b2 * u) - f(a2 * v));
          x[i] = v;
        }
      }
      z[q] = z0;
      z[q + 1] = z1;
    }
}

export function sosfiltComplex(sos: Floats, x: Floats, z: Floats, len: number): void {
  const f = x instanceof Float32Array ? Math.fround : (t: number) => t;
  for (let p = 0, q = 0; p < x.length; p += 2 * len)
    for (let s = 0; s < sos.length; s += 12, q += 4) {
      const b0r = sos[s], b0i = sos[s + 1], b1r = sos[s + 2], b1i = sos[s + 3], b2r = sos[s + 4], b2i = sos[s + 5];
      const a1r = sos[s + 8], a1i = sos[s + 9], a2r = sos[s + 10], a2i = sos[s + 11];
      let z0r = z[q], z0i = z[q + 1], z1r = z[q + 2], z1i = z[q + 3];
      for (let i = p, end = p + 2 * len; i < end;) {
        pollInterrupt();
        for (const stop = Math.min(end, i + CHUNK); i < stop; i += 2) {
          const ur = x[i], ui = x[i + 1];
          const vr = f(f(f(b0r * ur) - f(b0i * ui)) + z0r), vi = f(f(f(b0r * ui) + f(b0i * ur)) + z0i);
          z0r = f(f(f(f(b1r * ur) - f(b1i * ui)) - f(f(a1r * vr) - f(a1i * vi))) + z1r);
          z0i = f(f(f(f(b1r * ui) + f(b1i * ur)) - f(f(a1r * vi) + f(a1i * vr))) + z1i);
          z1r = f(f(f(b2r * ur) - f(b2i * ui)) - f(f(a2r * vr) - f(a2i * vi)));
          z1i = f(f(f(b2r * ui) + f(b2i * ur)) - f(f(a2r * vi) + f(a2i * vr)));
          x[i] = vr;
          x[i + 1] = vi;
        }
      }
      z[q] = z0r;
      z[q + 1] = z0i;
      z[q + 2] = z1r;
      z[q + 3] = z1i;
    }
}

// Upsample by up, filter by h and keep every down-th sample, on rows of length
// len of the extended signal x, whose first `lead` samples precede sample 0.
// Each output sums over the samples in order, rounding as the dtype does.
export function upfirdn(h: Floats, x: Floats, out: Floats, cplx: boolean, len: number, lead: number, n: number, up: number, down: number): void {
  const f = x instanceof Float32Array ? Math.fround : (t: number) => t;
  const w = cplx ? 2 : 1, taps = h.length / w, rows = out.length / w / n;
  let work = 0;
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < n; i++) {
      const end = i * down, first = Math.floor((end - taps) / up) + 1, stop = Math.floor(end / up);
      if ((work += 1 + Math.max(0, stop - first + 1) * w * w) > POLL) work = 0, pollInterrupt();
      let re = 0, im = 0, p = (end - first * up) * w, q = (r * len + lead + first) * w;
      for (let j = first; j <= stop; j++, p -= up * w, q += w) {
        if (cplx) {
          re = f(re + f(f(h[p] * x[q]) - f(h[p + 1] * x[q + 1])));
          im = f(im + f(f(h[p] * x[q + 1]) + f(h[p + 1] * x[q])));
        } else re = f(re + f(h[p] * x[q]));
      }
      out[(r * n + i) * w] = re;
      if (cplx) out[(r * n + i) * w + 1] = im;
    }
}

// The running median of the padded samples x. Two heaps share the median at
// index zero (heap[half + i], i from -half to half). Update the outgoing
// sample in place: comparisons with NaNs leave its position intact.
export function runningMedian(x: Numbers, width: number, out: { [i: number]: number }): void {
  const half = width >> 1;
  const heap = new Int32Array(width), pos = new Int32Array(width), data = new Float64Array(width);
  for (let i = 0; i < width; i++) heap[i] = i, pos[i] = i - half;
  const at = (i: number) => data[heap[half + i]];
  const swap = (i: number, j: number) => {
    const p = heap[half + i], q = heap[half + j];
    heap[half + i] = q;
    heap[half + j] = p;
    pos[q] = i;
    pos[p] = j;
  };
  const before = (i: number, j: number, side: number) => (side > 0 ? at(i) < at(j) : at(i) > at(j));
  const sift = (side: number, i: number) => {
    while (2 * i <= half) {
      let child = Math.max(1, 2 * i);
      if (i && child < half && before(side * (child + 1), side * child, side)) child++;
      if (!before(side * child, side * i, side)) break;
      swap(side * child, side * i);
      i = child;
    }
  };
  for (let j = 0; j < x.length; j++) {
    if ((j & 0xffff) === 0) pollInterrupt();
    const slot = (j + 1) % width, value = x[j], old = data[slot];
    let i = pos[slot];
    data[slot] = value;
    if (i === 0) {
      sift(-1, 0);
      sift(1, 0);
    } else {
      const side = i > 0 ? 1 : -1;
      i = Math.abs(i);
      if (side > 0 ? value > old : value < old) sift(side, i);
      else {
        while (i && before(side * i, side * (i >> 1), side)) {
          swap(side * i, side * (i >> 1));
          i >>= 1;
        }
        if (i === 0) sift(-side, 0);
      }
    }
    if (j >= width - 1) out[j - width + 1] = at(0);
  }
}
