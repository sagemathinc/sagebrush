// Is a matrix of doubles, as stored, singular?  For numpy.linalg and scipy.linalg: an elimination in doubles leaves a last pivot near
// 1e-16 where the exact one is 0 (row 3 = row 1 + row 2 in [[2, 0, 1], [1, 1, 1], [3, 1, 2]]), and solve then gives numbers of 1e16 for a
// system without a solution.  Every double is a whole number times a power of 2, so the question has an exact answer.
// Part 1 picks the matrices that are asked. It is a test: a matrix that passes counts as regular without a proof. Part 2 proves its answer.
//
// 1. WHICH MATRICES ARE ASKED (maybeSingular).  Not by the size of a pivot: a singular matrix needn't have a small one (Kahan's triangular
//    matrices), and a small one needn't mean anything (a row of small numbers).  Nor by an estimate of the condition number, which is one from
//    below.  By solving with the factors that are there, and looking at what is left over.
//    If y^T A = 0 for some y != 0, then for every w and EVERY x
//        y^T w = y^T (w - A x).                                                                                          (1)
//    Take w_i = r_i v_i with r_i a power of 2 near the size of row i, sum |a_ij|, and v_i uniform in [-1, 1]; x is what the factors give for w,
//    however well or badly.  Let e_i be a bound for |w - A x|_i.  With z_i = y_i r_i, (1) says |sum z_i v_i| <= sum |z_i| e_i / r_i <= q max |z|,
//    q = n max_i(e_i / r_i).  sum z_i v_i has a density of at most 1 / (2 max |z|), whatever z is: |sum z_i v_i| <= 2^-10 max |z| has a chance of
//    at most 2^-10, for four vectors v at once 2^-40.  So a matrix is asked exactly unless q < 2^-10 for all four.  Nothing here depends on how
//    the elimination was organised or what it rounded.
//    e_i: the difference is calculated in doubles, n products and n subtractions; it is off by at most (n + 1) u (|A| |x| + |w|)_i and the second
//    order, u = 2^-53, and 2^-1075 for each product below 2^-1022.  Taken: |d_i| + (n + 4) 1.01 u (|A| |x| + |w|)_i + (n + 4) 2^-1074, for n u < 1/1000.
//    Regular matrices have q near n u times a few tens (1e-7 for 1000 random rows) until their condition number is near 2^-10 / (n u).
//    The v aren't drawn while the program runs: numbers() makes them once from a seed written there, so a matrix always gets the same answer,
//    on every computer.  The chance is meant for v that don't depend on A: somebody who knows them could make a singular A that isn't asked.
//    (They are multiples of 2^-31, which adds less than 2^-30 to a chance of 2^-10.)
//    Cost: n^2, two substitutions and two products for four vectors.
//    A complex matrix (maybeSingularComplex): the same with |re| + |im| for the sizes, (2 n + 4) u for each part, 2 parts.  y is turned by a unit so
//    that its largest z_i is real; the real part of sum z_i v_i then has the density above.
// 2. THE EXACT ANSWER (exactlySingular).  Rows and columns are scaled by powers of 2 to whole numbers without a common factor 2.
//    Elimination modulo a prime p, column by column.  A pivot in every column: det A != 0 modulo p, so A isn't singular.  Else let c be the first
//    column without one, B the k = c pivot rows of the columns before it, invertible modulo p.  B x = a_c has one solution in p-adic numbers,
//    found digit by digit (Dixon): d = B^-1 r mod p, then r := (r - A d) / p, for all n rows at once, from r = a_c.
//    If a row isn't divisible by p, column c isn't a combination of those before it, p is one of the few primes that divide a minor, and the
//    next p is asked.  If r becomes 0, a_c = A x with whole numbers x: singular.  Else after K digits every row i outside B has
//    a_ic - a_i B^-1 a_c = 0 modulo p^K; times det B that is the minor of B with row i and column c, a whole number.  It is at most the product of
//    the k + 1 largest row sums of |a| over those columns; taken is the larger product of k + 1 times each
//    row's largest entry.  Once p^K is above that, all these minors are 0, and column c is a combination of the others:
//    singular.  Both answers are proofs, whatever p is.
//    A relation between rows is often one of small whole numbers where the columns' has long fractions, so the transpose gets a short try too.
//
// SOURCES.  The derivation above is our own; it was written without opening a publication or another program's source. A second reader checked
// it afterwards, line by line, against these (January 1, 2027):
// - 1., the density of a sum of independent numbers, one of them uniform: T. Juskevicius, J. Lee, Small ball probabilities, maximum density and
//   rearrangements, arXiv:1503.09190v2, p. 2, Theorem 1 and Corollary 1 (here only the plain case: f * g is at most sup f).
// - 1., the rounding of w - A x, with underflow: S. M. Rump, Error estimation of floating-point summation and dot product, author's copy of
//   May 18, 2011, p. 7, Algorithm 4.2 and Theorem 4.3 (n + 3 there, n + 4 here).
// - 2., one p-adic digit at a time: J. D. Dixon's scheme, Numer. Math. 40 (1982) 137-141, as stated in W. Eberly, M. Giesbrecht, P. Giorgi,
//   A. Storjohann, G. Villard, Solving sparse integer linear systems, arXiv:cs/0603082v1, p. 2 and p. 11, steps (6) to (8). Dixon's own paper
//   wasn't opened.
// - 2., a_ic - a_i B^-1 a_c times det B is a minor: R. A. Brualdi, H. Schneider, Determinantal identities, Linear Algebra Appl. 52/53 (1983),
//   p. 771, formula (5), and p. 772, formula (6).
// - 2., a part that is invertible modulo p, and the rest checked with its solution: T. Mulders, A. Storjohann, Certified dense linear system
//   solving, J. Symbolic Comput. 37 (2004) 485-510, author's copy, pp. 26 and 27, Figure 3. The bound on the minors: p. 28, section 7.1.
// That all minors are 0 once p^K is above their bound is a step of our own: each is a whole number, divisible by p^K and smaller than it.

const U = 2 ** -53;

/** how many matrices this session has tested (part 1) and decided exactly (part 2), for the tests: _nplinalg._singular_asked() */
export const asked = { tested: 0, exactly: 0 };

/** the fixed numbers v of part 1, four for each row, from the seed below */
// The constants aren't ours.  1664525 and 1013904223: the generator ranqd1 of Press and others, Numerical Recipes, section 7.1, credited to
// D. E. Knuth and H. W. Lewis (known from secondary sources; the book wasn't opened).  The shifts 15 and 12 and the factor 0x2c1b3c6d: the
// first three of the five steps of Chris Wellons' prospector32, https://nullprogram.com/blog/2018/07/31/ (public domain).
let drawn = new Float64Array(0);
function numbers(n: number): Float64Array {
  if (drawn.length < 4 * n) {
    const v = new Float64Array(Math.max(4 * n, 256));
    let s = 20261231;
    for (let i = 0; i < v.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const t = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) >>> 0;
      v[i] = ((t ^ (t >>> 12)) >>> 0) / 2 ** 31 - 1;
    }
    drawn = v;
  }
  return drawn;
}

/** for each row its power of 2, not far above its size sum |a_ij| (+ |b_ij|); null if a row is 0 or its size overflows */
function rowPowers(A: Float64Array, B: Float64Array | null, n: number): Float64Array | null {
  const r = new Float64Array(n);
  for (let i = 0, q = 0; i < n; i++) {
    let t = 0;
    for (let j = 0; j < n; j++, q++) t += B ? Math.abs(A[q]) + Math.abs(B[q]) : Math.abs(A[q]);
    if (!(t > 0 && t < 2 ** 1022)) return null;
    r[i] = 2 ** Math.max(Math.ceil(Math.log2(t)), -1022);
  }
  return r;
}

/** 1.: whether the n x n matrix A (row-major) has to be asked exactly, by its packed factors f (element (i, j) at at + i rs + j cs) and
 *  their rows' order (order[i]: A's row at i) */
export function maybeSingular(A: Float64Array, f: Float64Array, at: number, rs: number, cs: number, n: number, order: ArrayLike<number>): boolean {
  asked.tested++;
  const r = rowPowers(A, null, n);
  if (!r) return true;
  const v = numbers(n), c = (n + 4) * 1.01 * U, tiny = (n + 4) * 2 ** -1074, x = new Float64Array(4 * n);
  for (let i = 0; i < n; i++) for (let e = 0, o = order[i]; e < 4; e++) x[4 * i + e] = v[4 * o + e] * r[o];
  for (let k = 0; k < n; k++) {
    const a = x[4 * k], b = x[4 * k + 1], g = x[4 * k + 2], d = x[4 * k + 3];
    for (let i = k + 1, p = at + i * rs + k * cs, q = 4 * i; i < n; i++, p += rs, q += 4) {
      const m = f[p];
      x[q] -= m * a; x[q + 1] -= m * b; x[q + 2] -= m * g; x[q + 3] -= m * d;
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    const w = f[at + k * rs + k * cs];
    const a = (x[4 * k] /= w), b = (x[4 * k + 1] /= w), g = (x[4 * k + 2] /= w), d = (x[4 * k + 3] /= w);
    for (let i = 0, p = at + k * cs, q = 0; i < k; i++, p += rs, q += 4) {
      const m = f[p];
      x[q] -= m * a; x[q + 1] -= m * b; x[q + 2] -= m * g; x[q + 3] -= m * d;
    }
  }
  for (let i = 0, p = 0; i < n; i++) {
    const w0 = v[4 * i] * r[i], w1 = v[4 * i + 1] * r[i], w2 = v[4 * i + 2] * r[i], w3 = v[4 * i + 3] * r[i];
    let d0 = w0, d1 = w1, d2 = w2, d3 = w3, s0 = Math.abs(w0), s1 = Math.abs(w1), s2 = Math.abs(w2), s3 = Math.abs(w3);
    for (let q = 0; q < 4 * n; q += 4, p++) {
      const m = A[p], t0 = m * x[q], t1 = m * x[q + 1], t2 = m * x[q + 2], t3 = m * x[q + 3];
      d0 -= t0; d1 -= t1; d2 -= t2; d3 -= t3;
      s0 += Math.abs(t0); s1 += Math.abs(t1); s2 += Math.abs(t2); s3 += Math.abs(t3);
    }
    // (a NaN or Inf, from a factor of 0 or an overflow, isn't below)
    const most = r[i] * 2 ** -10 / n;
    if (!(Math.abs(d0) + c * s0 + tiny < most && Math.abs(d1) + c * s1 + tiny < most
      && Math.abs(d2) + c * s2 + tiny < most && Math.abs(d3) + c * s3 + tiny < most)) return true;
  }
  return false;
}

/** the same for the complex matrix A + i B by its factors f + i g, all row-major */
export function maybeSingularComplex(A: Float64Array, B: Float64Array, f: Float64Array, g: Float64Array, n: number, order: ArrayLike<number>): boolean {
  asked.tested++;
  const r = rowPowers(A, B, n);
  if (!r) return true;
  const v = numbers(n), c = 2 * (2 * n + 4) * 1.01 * U, tiny = (4 * n + 4) * 2 ** -1074, x = new Float64Array(n), y = new Float64Array(n);
  for (let e = 0; e < 4; e++) {
    for (let i = 0; i < n; i++) {
      let a = v[4 * order[i] + e] * r[order[i]], b = 0;
      for (let k = 0, q = i * n; k < i; k++, q++) { a -= f[q] * x[k] - g[q] * y[k]; b -= f[q] * y[k] + g[q] * x[k]; }
      x[i] = a; y[i] = b;
    }
    for (let i = n - 1; i >= 0; i--) {
      let a = x[i], b = y[i];
      for (let k = i + 1, q = i * n + k; k < n; k++, q++) { a -= f[q] * x[k] - g[q] * y[k]; b -= f[q] * y[k] + g[q] * x[k]; }
      // (divided by the pivot scaled to size 1: no square of it overflows)
      const p = f[i * n + i], o = g[i * n + i], z = Math.abs(p) + Math.abs(o), P = p / z, R = o / z, w = P * P + R * R;
      x[i] = (a * P + b * R) / w / z; y[i] = (b * P - a * R) / w / z;
    }
    for (let i = 0, q = 0; i < n; i++) {
      let a = v[4 * i + e] * r[i], b = 0, s = Math.abs(a);
      for (let k = 0; k < n; k++, q++) {
        a = a - A[q] * x[k] + B[q] * y[k]; b = b - A[q] * y[k] - B[q] * x[k];
        s += (Math.abs(A[q]) + Math.abs(B[q])) * (Math.abs(x[k]) + Math.abs(y[k]));
      }
      if (!(Math.abs(a) + Math.abs(b) + c * s + tiny < r[i] * 2 ** -10 / n)) return true;
    }
  }
  return false;
}

/** x = m 2^e, m an odd whole number (0: [0, 0]) */
const word = new DataView(new ArrayBuffer(8));
function odd(x: number): [number, number] {
  if (x === 0) return [0, 0];
  word.setFloat64(0, x);
  const h = word.getUint32(0), b = (h >>> 20) & 2047;
  let m = (b ? 2 ** 52 : 0) + (h & 0xfffff) * 2 ** 32 + word.getUint32(4), e = (b || 1) - 1075;
  while (m % 2 ** 16 === 0) { m /= 2 ** 16; e += 16; }
  while (m % 2 === 0) { m /= 2; e++; }
  return [x < 0 ? -m : m, e];
}

const isPrime = (p: number) => { for (let d = 3; d * d <= p; d += 2) if (p % d === 0) return false; return p % 2 === 1; };
const LIMB = 2 ** 20;

/** Whole numbers m 2^e, e >= 0, as n x n; column-major.  bits: of the largest one */
type Whole = { m: Float64Array; e: Int32Array; bits: number };

/** 2. for one prime: 1 singular, 0 not singular, -1 this prime can't tell, -2 more than `most` digits needed */
function decide(A: Whole, n: number, p: number, most: number, poll: () => void): number {
  const inv = 1 / p;
  const red = (x: number) => { x -= Math.floor(x * inv) * p; return x < 0 ? x + p : x >= p ? x - p : x; };
  const power = (b: number, e: number) => { let r = 1; for (; e > 0; e = Math.floor(e / 2), b = red(b * b)) if (e % 2) r = red(r * b); return r; };
  const two = new Map<number, number>();
  // (p < 2^22: a product is below 2^44, and 256 of them beside each other below 2^52)
  const f = new Float64Array(n * n), row = Array.from({ length: n }, (_, i) => i), pivots: number[] = [];
  let c = -1;
  for (let j = 0; j < n; j++) {
    poll();
    const col = f.subarray(j * n, j * n + n);
    for (let i = 0; i < n; i++) {
      const at = j * n + row[i], m = A.m[at];
      if (m === 0) continue;
      let w = two.get(A.e[at]);
      if (w === undefined) two.set(A.e[at], (w = power(2, A.e[at])));
      // (|m| below 2^53 first: of a negative one the multiple of p below it can be past 2^53)
      const x = red(red(Math.abs(m)) * w);
      col[i] = m < 0 && x ? p - x : x;
    }
    for (let k = 0; k < j; k++) {
      const t = (col[k] = red(col[k]));
      if (t !== 0) for (let i = k + 1, q = k * n + i; i < n; i++, q++) col[i] -= t * f[q];
      if (k % 256 === 255) for (let i = k + 1; i < n; i++) col[i] = red(col[i]);
    }
    let r = -1;
    for (let i = n - 1; i >= j; i--) if ((col[i] = red(col[i])) !== 0) r = i;
    if (r < 0) { c = j; break; }
    if (r !== j) {
      for (let k = 0; k <= j; k++) { const t = f[k * n + j]; f[k * n + j] = f[k * n + r]; f[k * n + r] = t; }
      const t = row[j]; row[j] = row[r]; row[r] = t;
    }
    const w = power(col[j], p - 2);
    pivots.push(w);
    for (let i = j + 1; i < n; i++) col[i] = red(col[i] * w);
  }
  if (c < 0) return 0;
  // (the bound on the minors, in bits)
  const k = c, sums = new Float64Array(n).fill(-1);
  for (let j = 0; j <= c; j++) for (let i = 0; i < n; i++) {
    const m = A.m[j * n + i];
    if (m) sums[i] = Math.max(sums[i], Math.log2(Math.abs(m)) + A.e[j * n + i]);
  }
  const lead = Array.from(sums).sort((x, y) => y - x).slice(0, k + 1).reduce((x, y) => x + Math.max(y, 0) + Math.log2(k + 1) + 1e-9, 1);
  const digits = Math.ceil(lead / Math.log2(p)) + 1;
  // (the entries of the first k columns in limbs of 20 bits, each limb's sum of k products with |d| < p / 2 exact)
  const limbs = Math.ceil(A.bits / 20), part: (Float64Array | null)[] = Array(limbs).fill(null);
  for (let q = 0; q < k * n; q++) {
    let m = Math.abs(A.m[q]);
    if (!m) continue;
    const s = A.m[q] < 0 ? -1 : 1, e = A.e[q];
    let l = Math.floor(e / 20);
    const low = 2 ** (e - 20 * l), first = m % (LIMB / low);
    (part[l] ??= new Float64Array(k * n))[q] = s * first * low;
    m = (m - first) / (LIMB / low);
    for (l++; m; l++) {
      const x = m % LIMB;
      if (x) (part[l] ??= new Float64Array(k * n))[q] = s * x;
      m = (m - x) / LIMB;
    }
  }
  const used = part.map((x, l) => [x, BigInt(20 * l)] as const).filter(([x]) => x) as [Float64Array, bigint][];
  const P = BigInt(p), big = (m: number, e: number) => BigInt(m) << BigInt(e);
  const r = Array.from({ length: n }, (_, i) => big(A.m[c * n + i], A.e[c * n + i])), d = new Float64Array(k), t = new Float64Array(n);
  for (let step = 0; step < digits; step++) {
    if (r.every((x) => x === 0n)) return 1;
    if (step === most) return -2;
    poll();
    for (let i = 0; i < k; i++) d[i] = red(Number(r[row[i]] % P));
    for (let j = 0; j < k; j++) {
      const x = (d[j] = red(d[j]));
      if (x) for (let i = j + 1, q = j * n + i; i < k; i++, q++) d[i] -= x * f[q];
      if (j % 256 === 255) for (let i = j + 1; i < k; i++) d[i] = red(d[i]);
    }
    for (let j = k - 1; j >= 0; j--) {
      const x = (d[j] = red(red(d[j]) * pivots[j]));
      if (x) for (let i = 0, q = j * n; i < j; i++, q++) d[i] -= x * f[q];
      if (j % 256 === 0) for (let i = 0; i < j; i++) d[i] = red(d[i]);
    }
    for (let j = 0; j < k; j++) if (d[j] > p / 2) d[j] -= p;
    for (const [x, shift] of used) {
      // (|x| < 2^20, |d| < 2^21: 2^11 of these products are exact together)
      for (let from = 0; from < k; from += 2048) {
        t.fill(0);
        for (let j = from; j < Math.min(k, from + 2048); j++) {
          const y = d[j];
          if (y) for (let i = 0, q = j * n; i < n; i++, q++) t[i] += x[q] * y;
        }
        for (let i = 0; i < n; i++) if (t[i]) r[i] -= BigInt(t[i]) << shift;
      }
    }
    for (let i = 0; i < n; i++) {
      if (r[i] % P !== 0n) return -1;
      r[i] /= P;
    }
  }
  return 1;
}

/** 2.: whether the n x n matrix a (row-major, finite) is singular */
export function exactlySingular(a: Float64Array, n: number, poll: () => void): boolean {
  asked.exactly++;
  const m = new Float64Array(n * n), e = new Int32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) [m[j * n + i], e[j * n + i]] = odd(a[i * n + j]);
  // (each row's least power of 2, then each column's, taken out)
  for (const [step, next] of [[n, 1], [1, n]]) for (let i = 0; i < n; i++) {
    let low = Infinity;
    for (let j = 0, q = i * next; j < n; j++, q += step) if (m[q]) low = Math.min(low, e[q]);
    if (low === Infinity) return true;
    for (let j = 0, q = i * next; j < n; j++, q += step) if (m[q]) e[q] -= low;
  }
  let bits = 0;
  for (let q = 0; q < n * n; q++) if (m[q]) bits = Math.max(bits, e[q] + Math.floor(Math.log2(Math.abs(m[q]))) + 2);
  const A = { m, e, bits }, T = { m: new Float64Array(n * n), e: new Int32Array(n * n), bits };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { T.m[i * n + j] = m[j * n + i]; T.e[i * n + j] = e[j * n + i]; }
  for (let p = 2 ** 22 - 3; ; p -= 2) {
    if (!isPrime(p)) continue;
    for (const [M, most] of [[A, 12], [T, 12], [A, Infinity]] as [Whole, number][]) {
      const s = decide(M, n, p, most, poll);
      if (s >= 0) return s === 1;
      if (s === -1) break;
    }
  }
}
