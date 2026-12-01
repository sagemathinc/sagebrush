// pocketfft's one-dimensional transforms (the C++ pocketfft_hdronly.h that
// NumPy 2 vendors), operation for operation, for numpy.fft where its exact
// arithmetic shows: a single-precision transform (NumPy's float32 loops,
// every sum and product rounded to float32, so the last bits and the
// overflows are NumPy's), and a transform of inf or nan (pocketfft adds where
// a twiddle is 1 and never multiplies by it, so an infinite sample leaves
// the bins it reaches infinite, not nan).  Complex FFTPACK passes for the
// factors 2, 3, 4, 5, 7, 8, 11 and any other (passg), real FFTPACK passes
// for 2, 3, 4, 5 and any other (radfg, radbg), Bluestein's algorithm where
// pocketfft's cost estimate picks it; twiddles as sincos_2pibyn computes them
// (in double, its angle from a long double quotient, then rounded).
//
// pocketfft: Copyright (C) 2010-2022 Max-Planck-Society, author Martin
// Reinecke (BSD 3-clause; NOTICE.md has the text).

type Rnd = (x: number) => number;
const same: Rnd = (x) => x;
// each operation's rounding: Math.fround for float32 (+, -, *, / of float32 values
// computed in double and rounded once give the float32 operation's bits), none for double
let R: Rnd = same;

// ------------------------------------------------------------------ twiddles

// Thigh(0.25L*pi/n) on x86-64: pi as a long double (64-bit significand),
// divided by n in long double, the quotient rounded to double
function quarterPiOver(n: number): number {
  const M = 0xc90fdaa22168c235n; // 0.25*pi = M * 2^-64
  const N = BigInt(n);
  let k = 0n;
  while ((M << k) / N < 1n << 63n) k++;
  const num = M << k;
  let q = num / N;
  const r = num - q * N;
  if (2n * r > N || (2n * r === N && (q & 1n) === 1n)) q++;
  let e = -(64 + Number(k));
  if (q === 1n << 64n) {
    q >>= 1n;
    e += 1;
  }
  const lowBits = q & 2047n, half = 1024n;
  let hi = q >> 11n;
  if (lowBits > half || (lowBits === half && (hi & 1n) === 1n)) hi++;
  return Number(hi) * 2 ** (e + 11);
}

// cos and sin of x in [0, pi/4], correctly rounded: Taylor series in double-double arithmetic,
// then rounded.  pocketfft calls the C library's: glibc's are correctly rounded but for a few
// arguments (which ones depends on its x86-64 FMA or baseline variant, and its code is LGPL, not
// ported here), so a twiddle, and a transform's last bit at a few lengths, can differ from
// NumPy's there; fdlibm's differ from glibc's for a few percent of arguments.
function split(a: number): [number, number] {
  const c = 134217729 * a, h = c - (c - a);
  return [h, a - h];
}
function twoProd(a: number, b: number): [number, number] {
  const p = a * b, [ah, al] = split(a), [bh, bl] = split(b);
  return [p, ah * bh - p + ah * bl + al * bh + al * bl];
}
function twoSum(a: number, b: number): [number, number] {
  const s = a + b, bb = s - a;
  return [s, a - (s - bb) + (b - bb)];
}
function ddMul(ah: number, al: number, bh: number, bl: number): [number, number] {
  const [p, e] = twoProd(ah, bh);
  const lo = e + (ah * bl + al * bh);
  const s = p + lo;
  return [s, lo - (s - p)];
}
function ddAdd(ah: number, al: number, bh: number, bl: number): [number, number] {
  const [s, e] = twoSum(ah, bh);
  const lo = e + al + bl;
  const r = s + lo;
  return [r, lo - (r - s)];
}
function ddDiv(ah: number, al: number, d: number): [number, number] {
  const q = ah / d, [p, e] = twoProd(q, d);
  const lo = (ah - p - e + al) / d;
  const s = q + lo;
  return [s, lo - (s - q)];
}
function crCos(x: number): number {
  const [x2h, x2l] = twoProd(x, x);
  let th = 1, tl = 0, sh = 1, sl = 0;
  for (let k = 1; k < 16; k++) {
    [th, tl] = ddMul(th, tl, x2h, x2l);
    [th, tl] = ddDiv(th, tl, -(2 * k - 1) * (2 * k));
    [sh, sl] = ddAdd(sh, sl, th, tl);
  }
  return sh + sl;
}
function crSin(x: number): number {
  const [x2h, x2l] = twoProd(x, x);
  let th = x, tl = 0, sh = x, sl = 0;
  for (let k = 1; k < 16; k++) {
    [th, tl] = ddMul(th, tl, x2h, x2l);
    [th, tl] = ddDiv(th, tl, -(2 * k) * (2 * k + 1));
    [sh, sl] = ddAdd(sh, sl, th, tl);
  }
  return sh + sl;
}

// sincos_2pibyn: cos and sin of 2 pi idx/n from two short tables of doubles,
// their product rounded to the transform's precision
class SinCos {
  N: number;
  mask: number;
  shift: number;
  v1: Float64Array;
  v2: Float64Array;
  constructor(n: number) {
    this.N = n;
    const ang = quarterPiOver(n);
    const nval = Math.floor((n + 2) / 2);
    let shift = 1;
    while (2 ** shift * 2 ** shift < nval) ++shift;
    this.shift = shift;
    this.mask = 2 ** shift - 1;
    const n1 = this.mask + 1, n2 = Math.floor((nval + this.mask) / (this.mask + 1));
    this.v1 = new Float64Array(2 * n1);
    this.v2 = new Float64Array(2 * n2);
    this.v1[0] = 1;
    for (let i = 1; i < n1; ++i) SinCos.calc(i, n, ang, this.v1, 2 * i);
    this.v2[0] = 1;
    for (let i = 1; i < n2; ++i) SinCos.calc(i * n1, n, ang, this.v2, 2 * i);
  }
  static calc(x: number, n: number, ang: number, out: Float64Array, o: number): void {
    x *= 8;
    let c: number, s: number;
    if (x < 4 * n) {
      if (x < 2 * n) {
        if (x < n) [c, s] = [crCos(x * ang), crSin(x * ang)];
        else [c, s] = [crSin((2 * n - x) * ang), crCos((2 * n - x) * ang)];
      } else {
        x -= 2 * n;
        if (x < n) [c, s] = [-crSin(x * ang), crCos(x * ang)];
        else [c, s] = [-crCos((2 * n - x) * ang), crSin((2 * n - x) * ang)];
      }
    } else {
      x = 8 * n - x;
      if (x < 2 * n) {
        if (x < n) [c, s] = [crCos(x * ang), -crSin(x * ang)];
        else [c, s] = [crSin((2 * n - x) * ang), -crCos((2 * n - x) * ang)];
      } else {
        x -= 2 * n;
        if (x < n) [c, s] = [-crSin(x * ang), -crCos(x * ang)];
        else [c, s] = [-crCos((2 * n - x) * ang), -crSin((2 * n - x) * ang)];
      }
    }
    out[o] = c;
    out[o + 1] = s;
  }
  // (re, im) of entry idx into out[o], out[o+1]
  get(idx: number, out: Float64Array, o: number): void {
    const N = this.N, v1 = this.v1, v2 = this.v2;
    let neg = false;
    if (2 * idx > N) {
      idx = N - idx;
      neg = true;
    }
    const a = 2 * (idx & this.mask), b = 2 * Math.floor(idx / 2 ** this.shift);
    const x1r = v1[a], x1i = v1[a + 1], x2r = v2[b], x2i = v2[b + 1];
    out[o] = R(x1r * x2r - x1i * x2i);
    const im = R(x1r * x2i + x1i * x2r);
    out[o + 1] = neg ? -im : im;
  }
}

// the constants pocketfft writes as long double literals, rounded to the precision
const K = {
  tw3i: 0.8660254037844386467637231707529362,
  tw5r1: 0.3090169943749474241022934171828191, tw5i1: 0.9510565162951535721164393333793821,
  tw5r2: -0.8090169943749474241022934171828191, tw5i2: 0.5877852522924731291687059546390728,
  tw7r1: 0.6234898018587335305250048840042398, tw7i1: 0.7818314824680298087084445266740578,
  tw7r2: -0.2225209339563144042889025644967948, tw7i2: 0.9749279121818236070181316829939312,
  tw7r3: -0.9009688679024191262361023195074451, tw7i3: 0.433883739117558120475768332848359,
  hsqt2: 0.707106781186547524400844362104849, sqrt2: 1.414213562373095048801688724209698,
  tw11r1: 0.8412535328311811688618116489193677, tw11i1: 0.5406408174555975821076359543186917,
  tw11r2: 0.4154150130018864255292741492296232, tw11i2: 0.9096319953545183714117153830790285,
  tw11r3: -0.1423148382732851404437926686163697, tw11i3: 0.9898214418809327323760920377767188,
  tw11r4: -0.6548607339452850640569250724662936, tw11i4: 0.7557495743542582837740358439723444,
  tw11r5: -0.9594929736144973898903680570663277, tw11i5: 0.2817325568414296977114179153466169,
};
type Consts = typeof K;
const K32 = Object.fromEntries(Object.entries(K).map(([k, v]) => [k, Math.fround(v)])) as Consts;
let C: Consts = K;

// --------------------------------------------------------- complex FFTPACK

interface CFact { ip: number; tw: number; tws: number }
export interface CPlan { n: number; single: boolean; fact: CFact[]; mem: Float64Array }

export function cfftpPlan(n: number, single: boolean): CPlan {
  const fact: CFact[] = [];
  const plan: CPlan = { n, single, fact, mem: new Float64Array(0) };
  if (n === 1) return plan;
  const add = (ip: number) => fact.push({ ip, tw: 0, tws: 0 });
  let len = n;
  while (len % 8 === 0) {
    add(8);
    len /= 8;
  }
  while (len % 4 === 0) {
    add(4);
    len /= 4;
  }
  if (len % 2 === 0) {
    len /= 2;
    add(2);
    [fact[0].ip, fact[fact.length - 1].ip] = [fact[fact.length - 1].ip, fact[0].ip];
  }
  for (let d = 3; d * d <= len; d += 2) {
    while (len % d === 0) {
      add(d);
      len /= d;
    }
  }
  if (len > 1) add(len);
  let twsize = 0;
  for (let k = 0, l1 = 1; k < fact.length; ++k) {
    const ip = fact[k].ip, ido = n / (l1 * ip);
    twsize += (ip - 1) * (ido - 1);
    if (ip > 11) twsize += ip;
    l1 *= ip;
  }
  const mem = (plan.mem = new Float64Array(2 * twsize));
  const was = R;
  R = single ? Math.fround : same;
  try {
    const tw = new SinCos(n);
    let memofs = 0;
    for (let k = 0, l1 = 1; k < fact.length; ++k) {
      const ip = fact[k].ip, ido = n / (l1 * ip);
      fact[k].tw = memofs;
      memofs += (ip - 1) * (ido - 1);
      for (let j = 1; j < ip; ++j)
        for (let i = 1; i < ido; ++i) tw.get(j * l1 * i, mem, 2 * (fact[k].tw + (j - 1) * (ido - 1) + i - 1));
      if (ip > 11) {
        fact[k].tws = memofs;
        memofs += ip;
        for (let j = 0; j < ip; ++j) tw.get(j * l1 * ido, mem, 2 * (fact[k].tws + j));
      }
      l1 *= ip;
    }
  } finally {
    R = was;
  }
  return plan;
}

// the passes: cc and ch interleaved complex arrays, wa the plan's twiddles from complex index w
// (special_mul<fwd>(v, w): v times w, or times conj(w) forward)
function pass2(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const a = 2 * (i + ido * (0 + 2 * k)), b = 2 * (i + ido * (1 + 2 * k));
      const o0 = 2 * (i + ido * k), o1 = 2 * (i + ido * (k + l1));
      ch[o0] = R(cc[a] + cc[b]);
      ch[o0 + 1] = R(cc[a + 1] + cc[b + 1]);
      const dr = R(cc[a] - cc[b]), di = R(cc[a + 1] - cc[b + 1]);
      if (i === 0) {
        ch[o1] = dr;
        ch[o1 + 1] = di;
      } else {
        const t = 2 * (w + i - 1);
        smul(fwd, dr, di, wa[t], wa[t + 1], ch, o1);
      }
    }
  }
}

function smul(fwd: boolean, vr: number, vi: number, wr: number, wi: number, out: Float64Array, o: number) {
  if (fwd) {
    out[o] = R(R(vr * wr) + R(vi * wi));
    out[o + 1] = R(R(vi * wr) - R(vr * wi));
  } else {
    out[o] = R(R(vr * wr) - R(vi * wi));
    out[o + 1] = R(R(vr * wi) + R(vi * wr));
  }
}

function pass3(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const tw1r = -0.5, tw1i = (fwd ? -1 : 1) * C.tw3i;
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 3 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k);
      const t0r = cc[p0], t0i = cc[p0 + 1];
      const t1r = R(cc[p1] + cc[p2]), t1i = R(cc[p1 + 1] + cc[p2 + 1]);
      const t2r = R(cc[p1] - cc[p2]), t2i = R(cc[p1 + 1] - cc[p2 + 1]);
      const o0 = CH(i, k, 0);
      ch[o0] = R(t0r + t1r);
      ch[o0 + 1] = R(t0i + t1i);
      const car = R(t0r + R(t1r * tw1r)), cai = R(t0i + R(t1i * tw1r));
      const cbr = R(-t2i * tw1i), cbi = R(t2r * tw1i);
      const o1 = CH(i, k, 1), o2 = CH(i, k, 2);
      if (i === 0) {
        ch[o1] = R(car + cbr);
        ch[o1 + 1] = R(cai + cbi);
        ch[o2] = R(car - cbr);
        ch[o2 + 1] = R(cai - cbi);
      } else {
        const t1 = 2 * (w + i - 1), t2 = 2 * (w + i - 1 + (ido - 1));
        smul(fwd, R(car + cbr), R(cai + cbi), wa[t1], wa[t1 + 1], ch, o1);
        smul(fwd, R(car - cbr), R(cai - cbi), wa[t2], wa[t2 + 1], ch, o2);
      }
    }
  }
}

function pass4(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 4 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k), p3 = CC(i, 3, k);
      const t2r = R(cc[p0] + cc[p2]), t2i = R(cc[p0 + 1] + cc[p2 + 1]);
      const t1r = R(cc[p0] - cc[p2]), t1i = R(cc[p0 + 1] - cc[p2 + 1]);
      const t3r = R(cc[p1] + cc[p3]), t3i = R(cc[p1 + 1] + cc[p3 + 1]);
      let t4r = R(cc[p1] - cc[p3]), t4i = R(cc[p1 + 1] - cc[p3 + 1]);
      // ROTX90<fwd>
      if (fwd) [t4r, t4i] = [t4i, -t4r];
      else [t4r, t4i] = [-t4i, t4r];
      const o0 = CH(i, k, 0), o1 = CH(i, k, 1), o2 = CH(i, k, 2), o3 = CH(i, k, 3);
      if (i === 0) {
        ch[o0] = R(t2r + t3r);
        ch[o0 + 1] = R(t2i + t3i);
        ch[o2] = R(t2r - t3r);
        ch[o2 + 1] = R(t2i - t3i);
        ch[o1] = R(t1r + t4r);
        ch[o1 + 1] = R(t1i + t4i);
        ch[o3] = R(t1r - t4r);
        ch[o3 + 1] = R(t1i - t4i);
      } else {
        ch[o0] = R(t2r + t3r);
        ch[o0 + 1] = R(t2i + t3i);
        const W = (x: number) => 2 * (w + i - 1 + x * (ido - 1));
        let q = W(0);
        smul(fwd, R(t1r + t4r), R(t1i + t4i), wa[q], wa[q + 1], ch, o1);
        q = W(1);
        smul(fwd, R(t2r - t3r), R(t2i - t3i), wa[q], wa[q + 1], ch, o2);
        q = W(2);
        smul(fwd, R(t1r - t4r), R(t1i - t4i), wa[q], wa[q + 1], ch, o3);
      }
    }
  }
}

function pass5(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const sg = fwd ? -1 : 1;
  const tw1r = C.tw5r1, tw1i = sg * C.tw5i1, tw2r = C.tw5r2, tw2i = sg * C.tw5i2;
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 5 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p0 = CC(i, 0, k), p1 = CC(i, 1, k), p2 = CC(i, 2, k), p3 = CC(i, 3, k), p4 = CC(i, 4, k);
      const t0r = cc[p0], t0i = cc[p0 + 1];
      const t1r = R(cc[p1] + cc[p4]), t1i = R(cc[p1 + 1] + cc[p4 + 1]);
      const t4r = R(cc[p1] - cc[p4]), t4i = R(cc[p1 + 1] - cc[p4 + 1]);
      const t2r = R(cc[p2] + cc[p3]), t2i = R(cc[p2 + 1] + cc[p3 + 1]);
      const t3r = R(cc[p2] - cc[p3]), t3i = R(cc[p2 + 1] - cc[p3 + 1]);
      const o0 = CH(i, k, 0);
      ch[o0] = R(R(t0r + t1r) + t2r);
      ch[o0 + 1] = R(R(t0i + t1i) + t2i);
      const step = (u1: number, u2: number, twar: number, twbr: number, twai: number, twbi: number) => {
        const car = R(R(t0r + R(twar * t1r)) + R(twbr * t2r));
        const cai = R(R(t0i + R(twar * t1i)) + R(twbr * t2i));
        const cbi = R(R(twai * t4r) + R(twbi * t3r));
        const cbr = -R(R(twai * t4i) + R(twbi * t3i));
        const a1 = CH(i, k, u1), a2 = CH(i, k, u2);
        if (i === 0) {
          ch[a1] = R(car + cbr);
          ch[a1 + 1] = R(cai + cbi);
          ch[a2] = R(car - cbr);
          ch[a2 + 1] = R(cai - cbi);
        } else {
          const q1 = 2 * (w + i - 1 + (u1 - 1) * (ido - 1)), q2 = 2 * (w + i - 1 + (u2 - 1) * (ido - 1));
          smul(fwd, R(car + cbr), R(cai + cbi), wa[q1], wa[q1 + 1], ch, a1);
          smul(fwd, R(car - cbr), R(cai - cbi), wa[q2], wa[q2 + 1], ch, a2);
        }
      };
      step(1, 4, tw1r, tw2r, +tw1i, +tw2i);
      step(2, 3, tw2r, tw1r, +tw2i, -tw1i);
    }
  }
}

function pass7(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const sg = fwd ? -1 : 1;
  const tw1r = C.tw7r1, tw1i = sg * C.tw7i1, tw2r = C.tw7r2, tw2i = sg * C.tw7i2, tw3r = C.tw7r3, tw3i = sg * C.tw7i3;
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 7 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p = (j: number) => CC(i, j, k);
      const t1r = cc[p(0)], t1i = cc[p(0) + 1];
      const pm = (a: number, b: number) => [R(cc[a] + cc[b]), R(cc[a + 1] + cc[b + 1]), R(cc[a] - cc[b]), R(cc[a + 1] - cc[b + 1])];
      const [t2r, t2i, t7r, t7i] = pm(p(1), p(6));
      const [t3r, t3i, t6r, t6i] = pm(p(2), p(5));
      const [t4r, t4i, t5r, t5i] = pm(p(3), p(4));
      const o0 = CH(i, k, 0);
      ch[o0] = R(R(R(t1r + t2r) + t3r) + t4r);
      ch[o0 + 1] = R(R(R(t1i + t2i) + t3i) + t4i);
      const step = (u1: number, u2: number, x1: number, x2: number, x3: number, y1: number, y2: number, y3: number) => {
        const car = R(R(R(t1r + R(x1 * t2r)) + R(x2 * t3r)) + R(x3 * t4r));
        const cai = R(R(R(t1i + R(x1 * t2i)) + R(x2 * t3i)) + R(x3 * t4i));
        const cbi = R(R(R(y1 * t7r) + R(y2 * t6r)) + R(y3 * t5r));
        const cbr = -R(R(R(y1 * t7i) + R(y2 * t6i)) + R(y3 * t5i));
        const a1 = CH(i, k, u1), a2 = CH(i, k, u2);
        if (i === 0) {
          ch[a1] = R(car + cbr);
          ch[a1 + 1] = R(cai + cbi);
          ch[a2] = R(car - cbr);
          ch[a2 + 1] = R(cai - cbi);
        } else {
          const q1 = 2 * (w + i - 1 + (u1 - 1) * (ido - 1)), q2 = 2 * (w + i - 1 + (u2 - 1) * (ido - 1));
          smul(fwd, R(car + cbr), R(cai + cbi), wa[q1], wa[q1 + 1], ch, a1);
          smul(fwd, R(car - cbr), R(cai - cbi), wa[q2], wa[q2 + 1], ch, a2);
        }
      };
      step(1, 6, tw1r, tw2r, tw3r, +tw1i, +tw2i, +tw3i);
      step(2, 5, tw2r, tw3r, tw1r, +tw2i, -tw3i, -tw1i);
      step(3, 4, tw3r, tw1r, tw2r, +tw3i, -tw1i, +tw2i);
    }
  }
}

function pass8(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const h = C.hsqt2;
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 8 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  // complex temporaries a0..a7 as [re, im] pairs in v
  const v = new Float64Array(16);
  const PM = (x: number, y: number, p: number, q: number) => {
    // v[x] = cc[p] + cc[q]; v[y] = cc[p] - cc[q]
    const pr = cc[p], pi = cc[p + 1], qr = cc[q], qi = cc[q + 1];
    v[2 * x] = R(pr + qr);
    v[2 * x + 1] = R(pi + qi);
    v[2 * y] = R(pr - qr);
    v[2 * y + 1] = R(pi - qi);
  };
  const PMIN = (x: number, y: number) => {
    // t = a; a += b; b = t - b
    const ar = v[2 * x], ai = v[2 * x + 1], br = v[2 * y], bi = v[2 * y + 1];
    v[2 * x] = R(ar + br);
    v[2 * x + 1] = R(ai + bi);
    v[2 * y] = R(ar - br);
    v[2 * y + 1] = R(ai - bi);
  };
  const ROT90 = (x: number) => {
    const r = v[2 * x], i = v[2 * x + 1];
    if (fwd) {
      v[2 * x] = i;
      v[2 * x + 1] = -r;
    } else {
      v[2 * x] = -i;
      v[2 * x + 1] = r;
    }
  };
  const ROT45 = (x: number) => {
    const r = v[2 * x], i = v[2 * x + 1];
    if (fwd) {
      v[2 * x] = R(h * R(r + i));
      v[2 * x + 1] = R(h * R(i - r));
    } else {
      v[2 * x] = R(h * R(r - i));
      v[2 * x + 1] = R(h * R(i + r));
    }
  };
  const ROT135 = (x: number) => {
    const r = v[2 * x], i = v[2 * x + 1];
    if (fwd) {
      v[2 * x] = R(h * R(i - r));
      v[2 * x + 1] = R(h * R(-r - i));
    } else {
      v[2 * x] = R(h * R(-r - i));
      v[2 * x + 1] = R(h * R(r - i));
    }
  };
  // out[o] = v[x] + s*v[y] (s = +1 or -1)
  const sum = (x: number, y: number, s: number): [number, number] =>
    s > 0 ? [R(v[2 * x] + v[2 * y]), R(v[2 * x + 1] + v[2 * y + 1])] : [R(v[2 * x] - v[2 * y]), R(v[2 * x + 1] - v[2 * y + 1])];
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p = (j: number) => CC(i, j, k);
      if (i === 0) {
        PM(1, 5, p(1), p(5));
        PM(3, 7, p(3), p(7));
        PMIN(1, 3);
        ROT90(3);
        ROT90(7);
        PMIN(5, 7);
        ROT45(5);
        ROT135(7);
        PM(0, 4, p(0), p(4));
        PM(2, 6, p(2), p(6));
        // PM(CH0, CH4, a0+a2, a1); PM(CH2, CH6, a0-a2, a3)
        const [s02r, s02i] = sum(0, 2, 1), [d02r, d02i] = sum(0, 2, -1);
        let o = CH(0, k, 0);
        ch[o] = R(s02r + v[2]);
        ch[o + 1] = R(s02i + v[3]);
        o = CH(0, k, 4);
        ch[o] = R(s02r - v[2]);
        ch[o + 1] = R(s02i - v[3]);
        o = CH(0, k, 2);
        ch[o] = R(d02r + v[6]);
        ch[o + 1] = R(d02i + v[7]);
        o = CH(0, k, 6);
        ch[o] = R(d02r - v[6]);
        ch[o + 1] = R(d02i - v[7]);
        ROT90(6);
        const [s46r, s46i] = sum(4, 6, 1), [d46r, d46i] = sum(4, 6, -1);
        o = CH(0, k, 1);
        ch[o] = R(s46r + v[10]);
        ch[o + 1] = R(s46i + v[11]);
        o = CH(0, k, 5);
        ch[o] = R(s46r - v[10]);
        ch[o + 1] = R(s46i - v[11]);
        o = CH(0, k, 3);
        ch[o] = R(d46r + v[14]);
        ch[o + 1] = R(d46i + v[15]);
        o = CH(0, k, 7);
        ch[o] = R(d46r - v[14]);
        ch[o + 1] = R(d46i - v[15]);
      } else {
        PM(1, 5, p(1), p(5));
        PM(3, 7, p(3), p(7));
        ROT90(7);
        PMIN(1, 3);
        ROT90(3);
        PMIN(5, 7);
        ROT45(5);
        ROT135(7);
        PM(0, 4, p(0), p(4));
        PM(2, 6, p(2), p(6));
        PMIN(0, 2);
        const W = (x: number) => 2 * (w + i - 1 + x * (ido - 1));
        const o = CH(i, k, 0);
        ch[o] = R(v[0] + v[2]);
        ch[o + 1] = R(v[1] + v[3]);
        let q = W(3);
        let [sr, si] = sum(0, 1, -1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 4));
        q = W(1);
        [sr, si] = sum(2, 3, 1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 2));
        q = W(5);
        [sr, si] = sum(2, 3, -1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 6));
        ROT90(6);
        PMIN(4, 6);
        q = W(0);
        [sr, si] = sum(4, 5, 1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 1));
        q = W(4);
        [sr, si] = sum(4, 5, -1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 5));
        q = W(2);
        [sr, si] = sum(6, 7, 1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 3));
        q = W(6);
        [sr, si] = sum(6, 7, -1);
        smul(fwd, sr, si, wa[q], wa[q + 1], ch, CH(i, k, 7));
      }
    }
  }
}

function pass11(fwd: boolean, ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const sg = fwd ? -1 : 1;
  const tw1r = C.tw11r1, tw1i = sg * C.tw11i1, tw2r = C.tw11r2, tw2i = sg * C.tw11i2, tw3r = C.tw11r3, tw3i = sg * C.tw11i3;
  const tw4r = C.tw11r4, tw4i = sg * C.tw11i4, tw5r = C.tw11r5, tw5i = sg * C.tw11i5;
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + 11 * c));
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const tr = new Float64Array(12), ti = new Float64Array(12); // t1..t11
  for (let k = 0; k < l1; ++k) {
    for (let i = 0; i < ido; ++i) {
      const p = (j: number) => CC(i, j, k);
      tr[1] = cc[p(0)];
      ti[1] = cc[p(0) + 1];
      for (let j = 1; j <= 5; j++) {
        const a = p(j), b = p(11 - j);
        tr[j + 1] = R(cc[a] + cc[b]);
        ti[j + 1] = R(cc[a + 1] + cc[b + 1]);
        tr[12 - j] = R(cc[a] - cc[b]);
        ti[12 - j] = R(cc[a + 1] - cc[b + 1]);
      }
      const o0 = CH(i, k, 0);
      ch[o0] = R(R(R(R(R(tr[1] + tr[2]) + tr[3]) + tr[4]) + tr[5]) + tr[6]);
      ch[o0 + 1] = R(R(R(R(R(ti[1] + ti[2]) + ti[3]) + ti[4]) + ti[5]) + ti[6]);
      const step = (u1: number, u2: number, x: number[], y: number[]) => {
        let car = tr[1], cai = ti[1];
        for (let m = 0; m < 5; m++) {
          car = R(car + R(tr[m + 2] * x[m]));
          cai = R(cai + R(ti[m + 2] * x[m]));
        }
        let cbi = R(y[0] * tr[11]), cbr = R(y[0] * ti[11]);
        for (let m = 1; m < 5; m++) {
          cbi = R(cbi + R(y[m] * tr[11 - m]));
          cbr = R(cbr + R(y[m] * ti[11 - m]));
        }
        cbr = -cbr;
        const a1 = CH(i, k, u1), a2 = CH(i, k, u2);
        if (i === 0) {
          ch[a1] = R(car + cbr);
          ch[a1 + 1] = R(cai + cbi);
          ch[a2] = R(car - cbr);
          ch[a2 + 1] = R(cai - cbi);
        } else {
          const q1 = 2 * (w + i - 1 + (u1 - 1) * (ido - 1)), q2 = 2 * (w + i - 1 + (u2 - 1) * (ido - 1));
          smul(fwd, R(car + cbr), R(cai + cbi), wa[q1], wa[q1 + 1], ch, a1);
          smul(fwd, R(car - cbr), R(cai - cbi), wa[q2], wa[q2 + 1], ch, a2);
        }
      };
      step(1, 10, [tw1r, tw2r, tw3r, tw4r, tw5r], [+tw1i, +tw2i, +tw3i, +tw4i, +tw5i]);
      step(2, 9, [tw2r, tw4r, tw5r, tw3r, tw1r], [+tw2i, +tw4i, -tw5i, -tw3i, -tw1i]);
      step(3, 8, [tw3r, tw5r, tw2r, tw1r, tw4r], [+tw3i, -tw5i, -tw2i, +tw1i, +tw4i]);
      step(4, 7, [tw4r, tw3r, tw1r, tw5r, tw2r], [+tw4i, -tw3i, +tw1i, +tw5i, -tw2i]);
      step(5, 6, [tw5r, tw1r, tw4r, tw2r, tw3r], [+tw5i, -tw1i, +tw4i, -tw2i, +tw3i]);
    }
  }
}

// a general odd factor ip: the result back in cc
function passg(fwd: boolean, ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number, csarr: Float64Array, cs: number) {
  const cdim = ip, ipph = (ip + 1) >> 1, idl1 = ido * l1;
  const CH = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const CC = (a: number, b: number, c: number) => 2 * (a + ido * (b + cdim * c));
  const CX = (a: number, b: number, c: number) => 2 * (a + ido * (b + l1 * c));
  const X2 = (a: number, b: number) => 2 * (a + idl1 * b);
  const wal = new Float64Array(2 * ip);
  wal[0] = 1;
  wal[1] = 0;
  for (let i = 1; i < ip; ++i) {
    wal[2 * i] = csarr[2 * (cs + i)];
    wal[2 * i + 1] = fwd ? -csarr[2 * (cs + i) + 1] : csarr[2 * (cs + i) + 1];
  }
  for (let k = 0; k < l1; ++k)
    for (let i = 0; i < ido; ++i) {
      const o = CH(i, k, 0), s = CC(i, 0, k);
      ch[o] = cc[s];
      ch[o + 1] = cc[s + 1];
    }
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
    for (let k = 0; k < l1; ++k)
      for (let i = 0; i < ido; ++i) {
        const a = CC(i, j, k), b = CC(i, jc, k), o1 = CH(i, k, j), o2 = CH(i, k, jc);
        const ar = cc[a], ai = cc[a + 1], br = cc[b], bi = cc[b + 1];
        ch[o1] = R(ar + br);
        ch[o1 + 1] = R(ai + bi);
        ch[o2] = R(ar - br);
        ch[o2 + 1] = R(ai - bi);
      }
  for (let k = 0; k < l1; ++k)
    for (let i = 0; i < ido; ++i) {
      const o = CH(i, k, 0);
      let tr = ch[o], ti = ch[o + 1];
      for (let j = 1; j < ipph; ++j) {
        const q = CH(i, k, j);
        tr = R(tr + ch[q]);
        ti = R(ti + ch[q + 1]);
      }
      const x = CX(i, k, 0);
      cc[x] = tr;
      cc[x + 1] = ti;
    }
  for (let l = 1, lc = ip - 1; l < ipph; ++l, --lc) {
    const wlr = wal[2 * l], wli = wal[2 * l + 1], w2r = wal[4 * l], w2i = wal[4 * l + 1];
    for (let ik = 0; ik < idl1; ++ik) {
      const c0 = X2(ik, 0), c1 = X2(ik, 1), c2 = X2(ik, 2), cm1 = X2(ik, ip - 1), cm2 = X2(ik, ip - 2);
      const xl = X2(ik, l), xlc = X2(ik, lc);
      cc[xl] = R(R(ch[c0] + R(wlr * ch[c1])) + R(w2r * ch[c2]));
      cc[xl + 1] = R(R(ch[c0 + 1] + R(wlr * ch[c1 + 1])) + R(w2r * ch[c2 + 1]));
      cc[xlc] = R(R(-wli * ch[cm1 + 1]) - R(w2i * ch[cm2 + 1]));
      cc[xlc + 1] = R(R(wli * ch[cm1]) + R(w2i * ch[cm2]));
    }
    let iwal = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const xr = wal[2 * iwal], xi = wal[2 * iwal + 1];
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const x2r = wal[2 * iwal], x2i = wal[2 * iwal + 1];
      for (let ik = 0; ik < idl1; ++ik) {
        const xl = X2(ik, l), xlc = X2(ik, lc), hj = X2(ik, j), hj1 = X2(ik, j + 1), hjc = X2(ik, jc), hjc1 = X2(ik, jc - 1);
        cc[xl] = R(cc[xl] + R(R(ch[hj] * xr) + R(ch[hj1] * x2r)));
        cc[xl + 1] = R(cc[xl + 1] + R(R(ch[hj + 1] * xr) + R(ch[hj1 + 1] * x2r)));
        cc[xlc] = R(cc[xlc] - R(R(ch[hjc + 1] * xi) + R(ch[hjc1 + 1] * x2i)));
        cc[xlc + 1] = R(cc[xlc + 1] + R(R(ch[hjc] * xi) + R(ch[hjc1] * x2i)));
      }
    }
    for (; j < ipph; ++j, --jc) {
      iwal += l;
      if (iwal > ip) iwal -= ip;
      const xr = wal[2 * iwal], xi = wal[2 * iwal + 1];
      for (let ik = 0; ik < idl1; ++ik) {
        const xl = X2(ik, l), xlc = X2(ik, lc), hj = X2(ik, j), hjc = X2(ik, jc);
        cc[xl] = R(cc[xl] + R(ch[hj] * xr));
        cc[xl + 1] = R(cc[xl + 1] + R(ch[hj + 1] * xr));
        cc[xlc] = R(cc[xlc] - R(ch[hjc + 1] * xi));
        cc[xlc + 1] = R(cc[xlc + 1] + R(ch[hjc] * xi));
      }
    }
  }
  // shuffling and twiddling
  if (ido === 1) {
    for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
      for (let ik = 0; ik < idl1; ++ik) {
        const a = X2(ik, j), b = X2(ik, jc);
        const t1r = cc[a], t1i = cc[a + 1], t2r = cc[b], t2i = cc[b + 1];
        cc[a] = R(t1r + t2r);
        cc[a + 1] = R(t1i + t2i);
        cc[b] = R(t1r - t2r);
        cc[b + 1] = R(t1i - t2i);
      }
  } else {
    for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
      for (let k = 0; k < l1; ++k) {
        let a = CX(0, k, j), b = CX(0, k, jc);
        let t1r = cc[a], t1i = cc[a + 1], t2r = cc[b], t2i = cc[b + 1];
        cc[a] = R(t1r + t2r);
        cc[a + 1] = R(t1i + t2i);
        cc[b] = R(t1r - t2r);
        cc[b + 1] = R(t1i - t2i);
        for (let i = 1; i < ido; ++i) {
          a = CX(i, k, j);
          b = CX(i, k, jc);
          t1r = cc[a];
          t1i = cc[a + 1];
          t2r = cc[b];
          t2i = cc[b + 1];
          const x1r = R(t1r + t2r), x1i = R(t1i + t2i), x2r = R(t1r - t2r), x2i = R(t1i - t2i);
          let q = 2 * (w + (j - 1) * (ido - 1) + i - 1);
          smul(fwd, x1r, x1i, wa[q], wa[q + 1], cc, a);
          q = 2 * (w + (jc - 1) * (ido - 1) + i - 1);
          smul(fwd, x2r, x2i, wa[q], wa[q + 1], cc, b);
        }
      }
  }
}

// pass_all: the transform of c (n interleaved complex values) in place, times fct
function cfftpExec(plan: CPlan, c: Float64Array, fct: number, fwd: boolean): void {
  const n = plan.n;
  if (n === 1) {
    c[0] = R(c[0] * fct);
    c[1] = R(c[1] * fct);
    return;
  }
  const ch = new Float64Array(2 * n);
  let p1: Float64Array = c, p2: Float64Array = ch, l1 = 1;
  for (const f of plan.fact) {
    const ip = f.ip, l2 = ip * l1, ido = n / l2;
    if (ip === 4) pass4(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 8) pass8(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 2) pass2(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 3) pass3(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 5) pass5(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 7) pass7(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else if (ip === 11) pass11(fwd, ido, l1, p1, p2, plan.mem, f.tw);
    else {
      passg(fwd, ido, ip, l1, p1, p2, plan.mem, f.tw, plan.mem, f.tws);
      [p1, p2] = [p2, p1];
    }
    [p1, p2] = [p2, p1];
    l1 = l2;
  }
  if (p1 !== c) {
    if (fct !== 1) for (let i = 0; i < 2 * n; ++i) c[i] = R(ch[i] * fct);
    else c.set(p1);
  } else if (fct !== 1) for (let i = 0; i < 2 * n; ++i) c[i] = R(c[i] * fct);
}

// ------------------------------------------------------------ real FFTPACK

interface RFact { ip: number; tw: number; tws: number }
export interface RPlan { n: number; single: boolean; fact: RFact[]; mem: Float64Array }

export function rfftpPlan(n: number, single: boolean): RPlan {
  const fact: RFact[] = [];
  const plan: RPlan = { n, single, fact, mem: new Float64Array(0) };
  if (n === 1) return plan;
  const add = (ip: number) => fact.push({ ip, tw: 0, tws: 0 });
  let len = n;
  while (len % 4 === 0) {
    add(4);
    len /= 4;
  }
  if (len % 2 === 0) {
    len /= 2;
    add(2);
    [fact[0].ip, fact[fact.length - 1].ip] = [fact[fact.length - 1].ip, fact[0].ip];
  }
  for (let d = 3; d * d <= len; d += 2) {
    while (len % d === 0) {
      add(d);
      len /= d;
    }
  }
  if (len > 1) add(len);
  let twsz = 0;
  for (let k = 0, l1 = 1; k < fact.length; ++k) {
    const ip = fact[k].ip, ido = n / (l1 * ip);
    twsz += (ip - 1) * (ido - 1);
    if (ip > 5) twsz += 2 * ip;
    l1 *= ip;
  }
  const mem = (plan.mem = new Float64Array(twsz));
  const was = R;
  R = single ? Math.fround : same;
  try {
    const tw = new SinCos(n), t = new Float64Array(2);
    let ptr = 0;
    for (let k = 0, l1 = 1; k < fact.length; ++k) {
      const ip = fact[k].ip, ido = n / (l1 * ip);
      if (k < fact.length - 1) {
        fact[k].tw = ptr;
        ptr += (ip - 1) * (ido - 1);
        for (let j = 1; j < ip; ++j)
          for (let i = 1; i <= (ido - 1) >> 1; ++i) {
            tw.get(j * l1 * i, t, 0);
            mem[fact[k].tw + (j - 1) * (ido - 1) + 2 * i - 2] = t[0];
            mem[fact[k].tw + (j - 1) * (ido - 1) + 2 * i - 1] = t[1];
          }
      }
      if (ip > 5) {
        const s = (fact[k].tws = ptr);
        ptr += 2 * ip;
        mem[s] = 1;
        mem[s + 1] = 0;
        for (let i = 2, ic = 2 * ip - 2; i <= ic; i += 2, ic -= 2) {
          tw.get((i / 2) * (n / ip), t, 0);
          mem[s + i] = t[0];
          mem[s + i + 1] = t[1];
          mem[s + ic] = t[0];
          mem[s + ic + 1] = -t[1];
        }
      }
      l1 *= ip;
    }
  } finally {
    R = was;
  }
  return plan;
}

function radf2(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 2 * c);
  for (let k = 0; k < l1; k++) {
    const a = cc[CC(0, k, 0)], b = cc[CC(0, k, 1)];
    ch[CH(0, 0, k)] = R(a + b);
    ch[CH(ido - 1, 1, k)] = R(a - b);
  }
  if ((ido & 1) === 0)
    for (let k = 0; k < l1; k++) {
      ch[CH(0, 1, k)] = -cc[CC(ido - 1, k, 1)];
      ch[CH(ido - 1, 0, k)] = cc[CC(ido - 1, k, 0)];
    }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++)
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      const [tr2, ti2] = MULPM(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      const c0 = cc[CC(i - 1, k, 0)], c1 = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = R(c0 + tr2);
      ch[CH(ic - 1, 1, k)] = R(c0 - tr2);
      ch[CH(i, 0, k)] = R(ti2 + c1);
      ch[CH(ic, 1, k)] = R(ti2 - c1);
    }
}

// (a+ib) = conj(c+id) * (e+if)
function MULPM(c: number, d: number, e: number, f: number): [number, number] {
  return [R(R(c * e) + R(d * f)), R(R(c * f) - R(d * e))];
}

function radf3(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const taur = -0.5, taui = C.tw3i;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 3 * c);
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)];
    const cr2 = R(c1 + c2);
    ch[CH(0, 0, k)] = R(c0 + cr2);
    ch[CH(0, 2, k)] = R(taui * R(c2 - c1));
    ch[CH(ido - 1, 1, k)] = R(c0 + R(taur * cr2));
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++)
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      let [dr2, di2] = MULPM(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      let [dr3, di3] = MULPM(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      // REARRANGE(dr2, di2, dr3, di3)
      {
        const t1 = R(dr2 + dr3), t2 = R(dr3 - dr2), t3 = R(di2 + di3), t4 = R(di2 - di3);
        dr2 = t1;
        di2 = t3;
        dr3 = t4;
        di3 = t2;
      }
      const c0 = cc[CC(i - 1, k, 0)], c1 = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = R(c0 + dr2);
      ch[CH(i, 0, k)] = R(c1 + di2);
      const tr2 = R(c0 + R(taur * dr2)), ti2 = R(c1 + R(taur * di2));
      const tr3 = R(taui * dr3), ti3 = R(taui * di3);
      ch[CH(i - 1, 2, k)] = R(tr2 + tr3);
      ch[CH(ic - 1, 1, k)] = R(tr2 - tr3);
      ch[CH(i, 2, k)] = R(ti3 + ti2);
      ch[CH(ic, 1, k)] = R(ti3 - ti2);
    }
}

function radf4(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const hsqt2 = C.hsqt2;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 4 * c);
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)], c3 = cc[CC(0, k, 3)];
    const tr1 = R(c3 + c1);
    ch[CH(0, 2, k)] = R(c3 - c1);
    const tr2 = R(c0 + c2);
    ch[CH(ido - 1, 1, k)] = R(c0 - c2);
    ch[CH(0, 0, k)] = R(tr2 + tr1);
    ch[CH(ido - 1, 3, k)] = R(tr2 - tr1);
  }
  if ((ido & 1) === 0)
    for (let k = 0; k < l1; k++) {
      const c0 = cc[CC(ido - 1, k, 0)], c1 = cc[CC(ido - 1, k, 1)], c2 = cc[CC(ido - 1, k, 2)], c3 = cc[CC(ido - 1, k, 3)];
      const ti1 = R(-hsqt2 * R(c1 + c3));
      const tr1 = R(hsqt2 * R(c1 - c3));
      ch[CH(ido - 1, 0, k)] = R(c0 + tr1);
      ch[CH(ido - 1, 2, k)] = R(c0 - tr1);
      ch[CH(0, 3, k)] = R(ti1 + c2);
      ch[CH(0, 1, k)] = R(ti1 - c2);
    }
  if (ido <= 2) return;
  for (let k = 0; k < l1; k++)
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      const [cr2, ci2] = MULPM(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      const [cr3, ci3] = MULPM(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      const [cr4, ci4] = MULPM(WA(2, i - 2), WA(2, i - 1), cc[CC(i - 1, k, 3)], cc[CC(i, k, 3)]);
      const tr1 = R(cr4 + cr2), tr4 = R(cr4 - cr2);
      const ti1 = R(ci2 + ci4), ti4 = R(ci2 - ci4);
      const c0 = cc[CC(i - 1, k, 0)], c1 = cc[CC(i, k, 0)];
      const tr2 = R(c0 + cr3), tr3 = R(c0 - cr3);
      const ti2 = R(c1 + ci3), ti3 = R(c1 - ci3);
      ch[CH(i - 1, 0, k)] = R(tr2 + tr1);
      ch[CH(ic - 1, 3, k)] = R(tr2 - tr1);
      ch[CH(i, 0, k)] = R(ti1 + ti2);
      ch[CH(ic, 3, k)] = R(ti1 - ti2);
      ch[CH(i - 1, 2, k)] = R(tr3 + ti4);
      ch[CH(ic - 1, 1, k)] = R(tr3 - ti4);
      ch[CH(i, 2, k)] = R(tr4 + ti3);
      ch[CH(ic, 1, k)] = R(tr4 - ti3);
    }
}

function radf5(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const tr11 = C.tw5r1, ti11 = C.tw5i1, tr12 = C.tw5r2, ti12 = C.tw5i2;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + 5 * c);
  for (let k = 0; k < l1; k++) {
    const c0 = cc[CC(0, k, 0)], c1 = cc[CC(0, k, 1)], c2 = cc[CC(0, k, 2)], c3 = cc[CC(0, k, 3)], c4 = cc[CC(0, k, 4)];
    const cr2 = R(c4 + c1), ci5 = R(c4 - c1);
    const cr3 = R(c3 + c2), ci4 = R(c3 - c2);
    ch[CH(0, 0, k)] = R(R(c0 + cr2) + cr3);
    ch[CH(ido - 1, 1, k)] = R(R(c0 + R(tr11 * cr2)) + R(tr12 * cr3));
    ch[CH(0, 2, k)] = R(R(ti11 * ci5) + R(ti12 * ci4));
    ch[CH(ido - 1, 3, k)] = R(R(c0 + R(tr12 * cr2)) + R(tr11 * cr3));
    ch[CH(0, 4, k)] = R(R(ti12 * ci5) - R(ti11 * ci4));
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; ++k)
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      let [dr2, di2] = MULPM(WA(0, i - 2), WA(0, i - 1), cc[CC(i - 1, k, 1)], cc[CC(i, k, 1)]);
      let [dr3, di3] = MULPM(WA(1, i - 2), WA(1, i - 1), cc[CC(i - 1, k, 2)], cc[CC(i, k, 2)]);
      let [dr4, di4] = MULPM(WA(2, i - 2), WA(2, i - 1), cc[CC(i - 1, k, 3)], cc[CC(i, k, 3)]);
      let [dr5, di5] = MULPM(WA(3, i - 2), WA(3, i - 1), cc[CC(i - 1, k, 4)], cc[CC(i, k, 4)]);
      {
        const t1 = R(dr2 + dr5), t2 = R(dr5 - dr2), t3 = R(di2 + di5), t4 = R(di2 - di5);
        dr2 = t1;
        di2 = t3;
        dr5 = t4;
        di5 = t2;
      }
      {
        const t1 = R(dr3 + dr4), t2 = R(dr4 - dr3), t3 = R(di3 + di4), t4 = R(di3 - di4);
        dr3 = t1;
        di3 = t3;
        dr4 = t4;
        di4 = t2;
      }
      const c0 = cc[CC(i - 1, k, 0)], c1 = cc[CC(i, k, 0)];
      ch[CH(i - 1, 0, k)] = R(R(c0 + dr2) + dr3);
      ch[CH(i, 0, k)] = R(R(c1 + di2) + di3);
      const tr2 = R(R(c0 + R(tr11 * dr2)) + R(tr12 * dr3));
      const ti2 = R(R(c1 + R(tr11 * di2)) + R(tr12 * di3));
      const tr3 = R(R(c0 + R(tr12 * dr2)) + R(tr11 * dr3));
      const ti3 = R(R(c1 + R(tr12 * di2)) + R(tr11 * di3));
      const tr5 = R(R(ti11 * dr5) + R(ti12 * dr4));
      const ti5 = R(R(ti11 * di5) + R(ti12 * di4));
      const tr4 = R(R(ti12 * dr5) - R(ti11 * dr4));
      const ti4 = R(R(ti12 * di5) - R(ti11 * di4));
      ch[CH(i - 1, 2, k)] = R(tr2 + tr5);
      ch[CH(ic - 1, 1, k)] = R(tr2 - tr5);
      ch[CH(i, 2, k)] = R(ti5 + ti2);
      ch[CH(ic, 1, k)] = R(ti5 - ti2);
      ch[CH(i - 1, 4, k)] = R(tr3 + tr4);
      ch[CH(ic - 1, 3, k)] = R(tr3 - tr4);
      ch[CH(i, 4, k)] = R(ti4 + ti3);
      ch[CH(ic, 3, k)] = R(ti4 - ti3);
    }
}

// a general factor, forward: the result back in cc
function radfg(ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number, csarr: Float64Array, cs: number) {
  const cdim = ip, ipph = (ip + 1) >> 1, idl1 = ido * l1;
  const CC = (a: number, b: number, c: number) => a + ido * (b + cdim * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C1 = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C2 = (a: number, b: number) => a + idl1 * b;
  const CH2 = (a: number, b: number) => a + idl1 * b;
  const cs_ = (i: number) => csarr[cs + i];
  if (ido > 1) {
    for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc) {
      const is = (j - 1) * (ido - 1), is2 = (jc - 1) * (ido - 1);
      for (let k = 0; k < l1; ++k) {
        let idij = is, idij2 = is2;
        for (let i = 1; i <= ido - 2; i += 2) {
          const t1 = cc[C1(i, k, j)], t2 = cc[C1(i + 1, k, j)], t3 = cc[C1(i, k, jc)], t4 = cc[C1(i + 1, k, jc)];
          const w1 = wa[w + idij], w2 = wa[w + idij + 1], w3 = wa[w + idij2], w4 = wa[w + idij2 + 1];
          const x1 = R(R(w1 * t1) + R(w2 * t2)), x2 = R(R(w1 * t2) - R(w2 * t1));
          const x3 = R(R(w3 * t3) + R(w4 * t4)), x4 = R(R(w3 * t4) - R(w4 * t3));
          cc[C1(i, k, j)] = R(x3 + x1);
          cc[C1(i + 1, k, jc)] = R(x3 - x1);
          cc[C1(i + 1, k, j)] = R(x2 + x4);
          cc[C1(i, k, jc)] = R(x2 - x4);
          idij += 2;
          idij2 += 2;
        }
      }
    }
  }
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
    for (let k = 0; k < l1; ++k) {
      // MPINPLACE(a = C1(0,k,jc), b = C1(0,k,j)): t = a; a -= b; b = t + b
      const a = C1(0, k, jc), b = C1(0, k, j);
      const t = cc[a];
      cc[a] = R(t - cc[b]);
      cc[b] = R(t + cc[b]);
    }
  for (let l = 1, lc = ip - 1; l < ipph; ++l, --lc) {
    for (let ik = 0; ik < idl1; ++ik) {
      ch[CH2(ik, l)] = R(R(cc[C2(ik, 0)] + R(cs_(2 * l) * cc[C2(ik, 1)])) + R(cs_(4 * l) * cc[C2(ik, 2)]));
      ch[CH2(ik, lc)] = R(R(cs_(2 * l + 1) * cc[C2(ik, ip - 1)]) + R(cs_(4 * l + 1) * cc[C2(ik, ip - 2)]));
    }
    let iang = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 3; j += 4, jc -= 4) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar1 = cs_(2 * iang), ai1 = cs_(2 * iang + 1);
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar2 = cs_(2 * iang), ai2 = cs_(2 * iang + 1);
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar3 = cs_(2 * iang), ai3 = cs_(2 * iang + 1);
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar4 = cs_(2 * iang), ai4 = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        const sl = R(R(R(R(ar1 * cc[C2(ik, j)]) + R(ar2 * cc[C2(ik, j + 1)])) + R(ar3 * cc[C2(ik, j + 2)])) + R(ar4 * cc[C2(ik, j + 3)]));
        ch[CH2(ik, l)] = R(ch[CH2(ik, l)] + sl);
        const sc = R(R(R(R(ai1 * cc[C2(ik, jc)]) + R(ai2 * cc[C2(ik, jc - 1)])) + R(ai3 * cc[C2(ik, jc - 2)])) + R(ai4 * cc[C2(ik, jc - 3)]));
        ch[CH2(ik, lc)] = R(ch[CH2(ik, lc)] + sc);
      }
    }
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar1 = cs_(2 * iang), ai1 = cs_(2 * iang + 1);
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar2 = cs_(2 * iang), ai2 = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        ch[CH2(ik, l)] = R(ch[CH2(ik, l)] + R(R(ar1 * cc[C2(ik, j)]) + R(ar2 * cc[C2(ik, j + 1)])));
        ch[CH2(ik, lc)] = R(ch[CH2(ik, lc)] + R(R(ai1 * cc[C2(ik, jc)]) + R(ai2 * cc[C2(ik, jc - 1)])));
      }
    }
    for (; j < ipph; ++j, --jc) {
      iang += l;
      if (iang >= ip) iang -= ip;
      const ar = cs_(2 * iang), ai = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        ch[CH2(ik, l)] = R(ch[CH2(ik, l)] + R(ar * cc[C2(ik, j)]));
        ch[CH2(ik, lc)] = R(ch[CH2(ik, lc)] + R(ai * cc[C2(ik, jc)]));
      }
    }
  }
  for (let ik = 0; ik < idl1; ++ik) ch[CH2(ik, 0)] = cc[C2(ik, 0)];
  for (let j = 1; j < ipph; ++j) for (let ik = 0; ik < idl1; ++ik) ch[CH2(ik, 0)] = R(ch[CH2(ik, 0)] + cc[C2(ik, j)]);
  for (let k = 0; k < l1; ++k) for (let i = 0; i < ido; ++i) cc[CC(i, 0, k)] = ch[CH(i, k, 0)];
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; ++k) {
      cc[CC(ido - 1, j2, k)] = ch[CH(0, k, j)];
      cc[CC(0, j2 + 1, k)] = ch[CH(0, k, jc)];
    }
  }
  if (ido === 1) return;
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; ++k)
      for (let i = 1, ic = ido - i - 2; i <= ido - 2; i += 2, ic -= 2) {
        cc[CC(i, j2 + 1, k)] = R(ch[CH(i, k, j)] + ch[CH(i, k, jc)]);
        cc[CC(ic, j2, k)] = R(ch[CH(i, k, j)] - ch[CH(i, k, jc)]);
        cc[CC(i + 1, j2 + 1, k)] = R(ch[CH(i + 1, k, j)] + ch[CH(i + 1, k, jc)]);
        cc[CC(ic + 1, j2, k)] = R(ch[CH(i + 1, k, jc)] - ch[CH(i + 1, k, j)]);
      }
  }
}

function radb2(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + 2 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  for (let k = 0; k < l1; k++) {
    const a = cc[CC(0, 0, k)], b = cc[CC(ido - 1, 1, k)];
    ch[CH(0, k, 0)] = R(a + b);
    ch[CH(0, k, 1)] = R(a - b);
  }
  if ((ido & 1) === 0)
    for (let k = 0; k < l1; k++) {
      ch[CH(ido - 1, k, 0)] = R(2 * cc[CC(ido - 1, 0, k)]);
      ch[CH(ido - 1, k, 1)] = R(-2 * cc[CC(0, 1, k)]);
    }
  if (ido <= 2) return;
  for (let k = 0; k < l1; ++k)
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      const a = cc[CC(i - 1, 0, k)], b = cc[CC(ic - 1, 1, k)];
      ch[CH(i - 1, k, 0)] = R(a + b);
      const tr2 = R(a - b);
      const c = cc[CC(i, 0, k)], d = cc[CC(ic, 1, k)];
      const ti2 = R(c + d);
      ch[CH(i, k, 0)] = R(c - d);
      const [x, y] = MULPM(WA(0, i - 2), WA(0, i - 1), ti2, tr2);
      ch[CH(i, k, 1)] = x;
      ch[CH(i - 1, k, 1)] = y;
    }
}

function radb3(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const taur = -0.5, taui = C.tw3i;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + 3 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  for (let k = 0; k < l1; k++) {
    const tr2 = R(2 * cc[CC(ido - 1, 1, k)]);
    const cr2 = R(cc[CC(0, 0, k)] + R(taur * tr2));
    ch[CH(0, k, 0)] = R(cc[CC(0, 0, k)] + tr2);
    const ci3 = R(R(2 * taui) * cc[CC(0, 2, k)]);
    ch[CH(0, k, 2)] = R(cr2 + ci3);
    ch[CH(0, k, 1)] = R(cr2 - ci3);
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; k++)
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      const tr2 = R(cc[CC(i - 1, 2, k)] + cc[CC(ic - 1, 1, k)]);
      const ti2 = R(cc[CC(i, 2, k)] - cc[CC(ic, 1, k)]);
      const cr2 = R(cc[CC(i - 1, 0, k)] + R(taur * tr2));
      const ci2 = R(cc[CC(i, 0, k)] + R(taur * ti2));
      ch[CH(i - 1, k, 0)] = R(cc[CC(i - 1, 0, k)] + tr2);
      ch[CH(i, k, 0)] = R(cc[CC(i, 0, k)] + ti2);
      const cr3 = R(taui * R(cc[CC(i - 1, 2, k)] - cc[CC(ic - 1, 1, k)]));
      const ci3 = R(taui * R(cc[CC(i, 2, k)] + cc[CC(ic, 1, k)]));
      const dr3 = R(cr2 + ci3), dr2 = R(cr2 - ci3);
      const di2 = R(ci2 + cr3), di3 = R(ci2 - cr3);
      let [x, y] = MULPM(WA(0, i - 2), WA(0, i - 1), di2, dr2);
      ch[CH(i, k, 1)] = x;
      ch[CH(i - 1, k, 1)] = y;
      [x, y] = MULPM(WA(1, i - 2), WA(1, i - 1), di3, dr3);
      ch[CH(i, k, 2)] = x;
      ch[CH(i - 1, k, 2)] = y;
    }
}

function radb4(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const sqrt2 = C.sqrt2;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + 4 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  for (let k = 0; k < l1; k++) {
    const a = cc[CC(0, 0, k)], b = cc[CC(ido - 1, 3, k)];
    const tr2 = R(a + b), tr1 = R(a - b);
    const tr3 = R(2 * cc[CC(ido - 1, 1, k)]);
    const tr4 = R(2 * cc[CC(0, 2, k)]);
    ch[CH(0, k, 0)] = R(tr2 + tr3);
    ch[CH(0, k, 2)] = R(tr2 - tr3);
    ch[CH(0, k, 3)] = R(tr1 + tr4);
    ch[CH(0, k, 1)] = R(tr1 - tr4);
  }
  if ((ido & 1) === 0)
    for (let k = 0; k < l1; k++) {
      const a = cc[CC(0, 3, k)], b = cc[CC(0, 1, k)], c = cc[CC(ido - 1, 0, k)], d = cc[CC(ido - 1, 2, k)];
      const ti1 = R(a + b), ti2 = R(a - b);
      const tr2 = R(c + d), tr1 = R(c - d);
      ch[CH(ido - 1, k, 0)] = R(tr2 + tr2);
      ch[CH(ido - 1, k, 1)] = R(sqrt2 * R(tr1 - ti1));
      ch[CH(ido - 1, k, 2)] = R(ti2 + ti2);
      ch[CH(ido - 1, k, 3)] = R(-sqrt2 * R(tr1 + ti1));
    }
  if (ido <= 2) return;
  for (let k = 0; k < l1; ++k)
    for (let i = 2; i < ido; i += 2) {
      const ic = ido - i;
      let a = cc[CC(i - 1, 0, k)], b = cc[CC(ic - 1, 3, k)];
      const tr2 = R(a + b), tr1 = R(a - b);
      a = cc[CC(i, 0, k)];
      b = cc[CC(ic, 3, k)];
      const ti1 = R(a + b), ti2 = R(a - b);
      a = cc[CC(i, 2, k)];
      b = cc[CC(ic, 1, k)];
      const tr4 = R(a + b), ti3 = R(a - b);
      a = cc[CC(i - 1, 2, k)];
      b = cc[CC(ic - 1, 1, k)];
      const tr3 = R(a + b), ti4 = R(a - b);
      ch[CH(i - 1, k, 0)] = R(tr2 + tr3);
      const cr3 = R(tr2 - tr3);
      ch[CH(i, k, 0)] = R(ti2 + ti3);
      const ci3 = R(ti2 - ti3);
      const cr4 = R(tr1 + tr4), cr2 = R(tr1 - tr4);
      const ci2 = R(ti1 + ti4), ci4 = R(ti1 - ti4);
      let [x, y] = MULPM(WA(0, i - 2), WA(0, i - 1), ci2, cr2);
      ch[CH(i, k, 1)] = x;
      ch[CH(i - 1, k, 1)] = y;
      [x, y] = MULPM(WA(1, i - 2), WA(1, i - 1), ci3, cr3);
      ch[CH(i, k, 2)] = x;
      ch[CH(i - 1, k, 2)] = y;
      [x, y] = MULPM(WA(2, i - 2), WA(2, i - 1), ci4, cr4);
      ch[CH(i, k, 3)] = x;
      ch[CH(i - 1, k, 3)] = y;
    }
}

function radb5(ido: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number) {
  const tr11 = C.tw5r1, ti11 = C.tw5i1, tr12 = C.tw5r2, ti12 = C.tw5i2;
  const WA = (x: number, i: number) => wa[w + i + x * (ido - 1)];
  const CC = (a: number, b: number, c: number) => a + ido * (b + 5 * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  for (let k = 0; k < l1; k++) {
    const ti5 = R(cc[CC(0, 2, k)] + cc[CC(0, 2, k)]);
    const ti4 = R(cc[CC(0, 4, k)] + cc[CC(0, 4, k)]);
    const tr2 = R(cc[CC(ido - 1, 1, k)] + cc[CC(ido - 1, 1, k)]);
    const tr3 = R(cc[CC(ido - 1, 3, k)] + cc[CC(ido - 1, 3, k)]);
    const c0 = cc[CC(0, 0, k)];
    ch[CH(0, k, 0)] = R(R(c0 + tr2) + tr3);
    const cr2 = R(R(c0 + R(tr11 * tr2)) + R(tr12 * tr3));
    const cr3 = R(R(c0 + R(tr12 * tr2)) + R(tr11 * tr3));
    const [ci5, ci4] = MULPM(ti5, ti4, ti11, ti12);
    ch[CH(0, k, 4)] = R(cr2 + ci5);
    ch[CH(0, k, 1)] = R(cr2 - ci5);
    ch[CH(0, k, 3)] = R(cr3 + ci4);
    ch[CH(0, k, 2)] = R(cr3 - ci4);
  }
  if (ido === 1) return;
  for (let k = 0; k < l1; ++k)
    for (let i = 2, ic = ido - 2; i < ido; i += 2, ic -= 2) {
      let a = cc[CC(i - 1, 2, k)], b = cc[CC(ic - 1, 1, k)];
      const tr2 = R(a + b), tr5 = R(a - b);
      a = cc[CC(i, 2, k)];
      b = cc[CC(ic, 1, k)];
      const ti5 = R(a + b), ti2 = R(a - b);
      a = cc[CC(i - 1, 4, k)];
      b = cc[CC(ic - 1, 3, k)];
      const tr3 = R(a + b), tr4 = R(a - b);
      a = cc[CC(i, 4, k)];
      b = cc[CC(ic, 3, k)];
      const ti4 = R(a + b), ti3 = R(a - b);
      const c0 = cc[CC(i - 1, 0, k)], c1 = cc[CC(i, 0, k)];
      ch[CH(i - 1, k, 0)] = R(R(c0 + tr2) + tr3);
      ch[CH(i, k, 0)] = R(R(c1 + ti2) + ti3);
      const cr2 = R(R(c0 + R(tr11 * tr2)) + R(tr12 * tr3));
      const ci2 = R(R(c1 + R(tr11 * ti2)) + R(tr12 * ti3));
      const cr3 = R(R(c0 + R(tr12 * tr2)) + R(tr11 * tr3));
      const ci3 = R(R(c1 + R(tr12 * ti2)) + R(tr11 * ti3));
      const [cr5, cr4] = MULPM(tr5, tr4, ti11, ti12);
      const [ci5, ci4] = MULPM(ti5, ti4, ti11, ti12);
      const dr4 = R(cr3 + ci4), dr3 = R(cr3 - ci4);
      const di3 = R(ci3 + cr4), di4 = R(ci3 - cr4);
      const dr5 = R(cr2 + ci5), dr2 = R(cr2 - ci5);
      const di2 = R(ci2 + cr5), di5 = R(ci2 - cr5);
      let [x, y] = MULPM(WA(0, i - 2), WA(0, i - 1), di2, dr2);
      ch[CH(i, k, 1)] = x;
      ch[CH(i - 1, k, 1)] = y;
      [x, y] = MULPM(WA(1, i - 2), WA(1, i - 1), di3, dr3);
      ch[CH(i, k, 2)] = x;
      ch[CH(i - 1, k, 2)] = y;
      [x, y] = MULPM(WA(2, i - 2), WA(2, i - 1), di4, dr4);
      ch[CH(i, k, 3)] = x;
      ch[CH(i - 1, k, 3)] = y;
      [x, y] = MULPM(WA(3, i - 2), WA(3, i - 1), di5, dr5);
      ch[CH(i, k, 4)] = x;
      ch[CH(i - 1, k, 4)] = y;
    }
}

// a general factor, backward: the result in ch
function radbg(ido: number, ip: number, l1: number, cc: Float64Array, ch: Float64Array, wa: Float64Array, w: number, csarr: Float64Array, cs: number) {
  const cdim = ip, ipph = (ip + 1) >> 1, idl1 = ido * l1;
  const CC = (a: number, b: number, c: number) => a + ido * (b + cdim * c);
  const CH = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C1 = (a: number, b: number, c: number) => a + ido * (b + l1 * c);
  const C2 = (a: number, b: number) => a + idl1 * b;
  const CH2 = (a: number, b: number) => a + idl1 * b;
  const cs_ = (i: number) => csarr[cs + i];
  for (let k = 0; k < l1; ++k) for (let i = 0; i < ido; ++i) ch[CH(i, k, 0)] = cc[CC(i, 0, k)];
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc) {
    const j2 = 2 * j - 1;
    for (let k = 0; k < l1; ++k) {
      ch[CH(0, k, j)] = R(2 * cc[CC(ido - 1, j2, k)]);
      ch[CH(0, k, jc)] = R(2 * cc[CC(0, j2 + 1, k)]);
    }
  }
  if (ido !== 1) {
    for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc) {
      const j2 = 2 * j - 1;
      for (let k = 0; k < l1; ++k)
        for (let i = 1, ic = ido - i - 2; i <= ido - 2; i += 2, ic -= 2) {
          ch[CH(i, k, j)] = R(cc[CC(i, j2 + 1, k)] + cc[CC(ic, j2, k)]);
          ch[CH(i, k, jc)] = R(cc[CC(i, j2 + 1, k)] - cc[CC(ic, j2, k)]);
          ch[CH(i + 1, k, j)] = R(cc[CC(i + 1, j2 + 1, k)] - cc[CC(ic + 1, j2, k)]);
          ch[CH(i + 1, k, jc)] = R(cc[CC(i + 1, j2 + 1, k)] + cc[CC(ic + 1, j2, k)]);
        }
    }
  }
  for (let l = 1, lc = ip - 1; l < ipph; ++l, --lc) {
    for (let ik = 0; ik < idl1; ++ik) {
      cc[C2(ik, l)] = R(R(ch[CH2(ik, 0)] + R(cs_(2 * l) * ch[CH2(ik, 1)])) + R(cs_(4 * l) * ch[CH2(ik, 2)]));
      cc[C2(ik, lc)] = R(R(cs_(2 * l + 1) * ch[CH2(ik, ip - 1)]) + R(cs_(4 * l + 1) * ch[CH2(ik, ip - 2)]));
    }
    let iang = 2 * l;
    let j = 3, jc = ip - 3;
    for (; j < ipph - 3; j += 4, jc -= 4) {
      iang += l;
      if (iang > ip) iang -= ip;
      const ar1 = cs_(2 * iang), ai1 = cs_(2 * iang + 1);
      iang += l;
      if (iang > ip) iang -= ip;
      const ar2 = cs_(2 * iang), ai2 = cs_(2 * iang + 1);
      iang += l;
      if (iang > ip) iang -= ip;
      const ar3 = cs_(2 * iang), ai3 = cs_(2 * iang + 1);
      iang += l;
      if (iang > ip) iang -= ip;
      const ar4 = cs_(2 * iang), ai4 = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        const sl = R(R(R(R(ar1 * ch[CH2(ik, j)]) + R(ar2 * ch[CH2(ik, j + 1)])) + R(ar3 * ch[CH2(ik, j + 2)])) + R(ar4 * ch[CH2(ik, j + 3)]));
        cc[C2(ik, l)] = R(cc[C2(ik, l)] + sl);
        const sc = R(R(R(R(ai1 * ch[CH2(ik, jc)]) + R(ai2 * ch[CH2(ik, jc - 1)])) + R(ai3 * ch[CH2(ik, jc - 2)])) + R(ai4 * ch[CH2(ik, jc - 3)]));
        cc[C2(ik, lc)] = R(cc[C2(ik, lc)] + sc);
      }
    }
    for (; j < ipph - 1; j += 2, jc -= 2) {
      iang += l;
      if (iang > ip) iang -= ip;
      const ar1 = cs_(2 * iang), ai1 = cs_(2 * iang + 1);
      iang += l;
      if (iang > ip) iang -= ip;
      const ar2 = cs_(2 * iang), ai2 = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        cc[C2(ik, l)] = R(cc[C2(ik, l)] + R(R(ar1 * ch[CH2(ik, j)]) + R(ar2 * ch[CH2(ik, j + 1)])));
        cc[C2(ik, lc)] = R(cc[C2(ik, lc)] + R(R(ai1 * ch[CH2(ik, jc)]) + R(ai2 * ch[CH2(ik, jc - 1)])));
      }
    }
    for (; j < ipph; ++j, --jc) {
      iang += l;
      if (iang > ip) iang -= ip;
      const war = cs_(2 * iang), wai = cs_(2 * iang + 1);
      for (let ik = 0; ik < idl1; ++ik) {
        cc[C2(ik, l)] = R(cc[C2(ik, l)] + R(war * ch[CH2(ik, j)]));
        cc[C2(ik, lc)] = R(cc[C2(ik, lc)] + R(wai * ch[CH2(ik, jc)]));
      }
    }
  }
  for (let j = 1; j < ipph; ++j) for (let ik = 0; ik < idl1; ++ik) ch[CH2(ik, 0)] = R(ch[CH2(ik, 0)] + ch[CH2(ik, j)]);
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
    for (let k = 0; k < l1; ++k) {
      const a = cc[C1(0, k, j)], b = cc[C1(0, k, jc)];
      ch[CH(0, k, jc)] = R(a + b);
      ch[CH(0, k, j)] = R(a - b);
    }
  if (ido === 1) return;
  for (let j = 1, jc = ip - 1; j < ipph; ++j, --jc)
    for (let k = 0; k < l1; ++k)
      for (let i = 1; i <= ido - 2; i += 2) {
        ch[CH(i, k, j)] = R(cc[C1(i, k, j)] - cc[C1(i + 1, k, jc)]);
        ch[CH(i, k, jc)] = R(cc[C1(i, k, j)] + cc[C1(i + 1, k, jc)]);
        ch[CH(i + 1, k, j)] = R(cc[C1(i + 1, k, j)] + cc[C1(i, k, jc)]);
        ch[CH(i + 1, k, jc)] = R(cc[C1(i + 1, k, j)] - cc[C1(i, k, jc)]);
      }
  for (let j = 1; j < ip; ++j) {
    const is = (j - 1) * (ido - 1);
    for (let k = 0; k < l1; ++k) {
      let idij = is;
      for (let i = 1; i <= ido - 2; i += 2) {
        const t1 = ch[CH(i, k, j)], t2 = ch[CH(i + 1, k, j)];
        const w1 = wa[w + idij], w2 = wa[w + idij + 1];
        ch[CH(i, k, j)] = R(R(w1 * t1) - R(w2 * t2));
        ch[CH(i + 1, k, j)] = R(R(w1 * t2) + R(w2 * t1));
        idij += 2;
      }
    }
  }
}

// rfftp::exec: c (n reals; FFTPACK's halfcomplex order R0, R1, I1, ... for the spectrum) in place, times fct
function rfftpExec(plan: RPlan, c: Float64Array, fct: number, r2hc: boolean): void {
  const n = plan.n;
  if (n === 1) {
    c[0] = R(c[0] * fct);
    return;
  }
  const nf = plan.fact.length, ch = new Float64Array(n), mem = plan.mem;
  let p1: Float64Array = c, p2: Float64Array = ch;
  if (r2hc) {
    for (let k1 = 0, l1 = n; k1 < nf; ++k1) {
      const f = plan.fact[nf - k1 - 1], ip = f.ip, ido = n / l1;
      l1 /= ip;
      if (ip === 4) radf4(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 2) radf2(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 3) radf3(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 5) radf5(ido, l1, p1, p2, mem, f.tw);
      else {
        radfg(ido, ip, l1, p1, p2, mem, f.tw, mem, f.tws);
        [p1, p2] = [p2, p1];
      }
      [p1, p2] = [p2, p1];
    }
  } else {
    for (let k = 0, l1 = 1; k < nf; k++) {
      const f = plan.fact[k], ip = f.ip, ido = n / (ip * l1);
      if (ip === 4) radb4(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 2) radb2(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 3) radb3(ido, l1, p1, p2, mem, f.tw);
      else if (ip === 5) radb5(ido, l1, p1, p2, mem, f.tw);
      else radbg(ido, ip, l1, p1, p2, mem, f.tw, mem, f.tws);
      [p1, p2] = [p2, p1];
      l1 *= ip;
    }
  }
  // copy_and_norm
  if (p1 !== c) {
    if (fct !== 1) for (let i = 0; i < n; ++i) c[i] = R(fct * p1[i]);
    else c.set(p1);
  } else if (fct !== 1) for (let i = 0; i < n; ++i) c[i] = R(c[i] * fct);
}

// ------------------------------------------------------------- Bluestein

export interface BPlan { n: number; n2: number; plan: CPlan; bk: Float64Array; bkf: Float64Array }

// the smallest composite of 2, 3, 5, 7 and 11 that is >= n
function goodSizeCmplx(n: number): number {
  if (n <= 12) return n;
  let bestfac = 2 * n;
  for (let f11 = 1; f11 < bestfac; f11 *= 11)
    for (let f117 = f11; f117 < bestfac; f117 *= 7)
      for (let f1175 = f117; f1175 < bestfac; f1175 *= 5) {
        let x = f1175;
        while (x < n) x *= 2;
        for (;;) {
          if (x < n) x *= 3;
          else if (x > n) {
            if (x < bestfac) bestfac = x;
            if (x & 1) break;
            x >>= 1;
          } else return n;
        }
      }
  return bestfac;
}

function bluePlan(n: number, single: boolean): BPlan {
  const n2 = goodSizeCmplx(n * 2 - 1);
  const plan = cfftpPlan(n2, single);
  const bk = new Float64Array(2 * n), bkf = new Float64Array(2 * (Math.floor(n2 / 2) + 1));
  const was = R, wasC = C;
  R = single ? Math.fround : same;
  C = single ? K32 : K;
  try {
    const tmp = new SinCos(2 * n);
    bk[0] = 1;
    bk[1] = 0;
    for (let m = 1, coeff = 0; m < n; ++m) {
      coeff += 2 * m - 1;
      if (coeff >= 2 * n) coeff -= 2 * n;
      tmp.get(coeff, bk, 2 * m);
    }
    const tbkf = new Float64Array(2 * n2);
    const xn2 = R(1 / n2);
    tbkf[0] = R(bk[0] * xn2);
    tbkf[1] = R(bk[1] * xn2);
    for (let m = 1; m < n; ++m) {
      const r = R(bk[2 * m] * xn2), i = R(bk[2 * m + 1] * xn2);
      tbkf[2 * m] = tbkf[2 * (n2 - m)] = r;
      tbkf[2 * m + 1] = tbkf[2 * (n2 - m) + 1] = i;
    }
    cfftpExec(plan, tbkf, 1, true);
    bkf.set(tbkf.subarray(0, bkf.length));
  } finally {
    R = was;
    C = wasC;
  }
  return { n, n2, plan, bk, bkf };
}

function blueFft(b: BPlan, c: Float64Array, fct: number, fwd: boolean): void {
  const { n, n2, plan, bk, bkf } = b;
  const akf = new Float64Array(2 * n2);
  for (let m = 0; m < n; ++m) smul(fwd, c[2 * m], c[2 * m + 1], bk[2 * m], bk[2 * m + 1], akf, 2 * m);
  const zr = R(akf[0] * 0), zi = R(akf[1] * 0);
  for (let m = n; m < n2; ++m) {
    akf[2 * m] = zr;
    akf[2 * m + 1] = zi;
  }
  cfftpExec(plan, akf, 1, true);
  // the convolution (special_mul<!fwd>)
  const conv = (m: number, j: number) => smul(!fwd, akf[2 * m], akf[2 * m + 1], bkf[2 * j], bkf[2 * j + 1], akf, 2 * m);
  conv(0, 0);
  for (let m = 1; m < (n2 + 1) >> 1; ++m) {
    conv(m, m);
    conv(n2 - m, m);
  }
  if ((n2 & 1) === 0) conv(n2 >> 1, n2 >> 1);
  cfftpExec(plan, akf, 1, false);
  const t = new Float64Array(2);
  for (let m = 0; m < n; ++m) {
    smul(fwd, akf[2 * m], akf[2 * m + 1], bk[2 * m], bk[2 * m + 1], t, 0);
    c[2 * m] = R(t[0] * fct);
    c[2 * m + 1] = R(t[1] * fct);
  }
}

function blueExecR(b: BPlan, c: Float64Array, fct: number, fwd: boolean): void {
  const n = b.n, tmp = new Float64Array(2 * n);
  if (fwd) {
    const zero = R(0 * c[0]);
    for (let m = 0; m < n; ++m) {
      tmp[2 * m] = c[m];
      tmp[2 * m + 1] = zero;
    }
    blueFft(b, tmp, fct, true);
    c[0] = tmp[0];
    for (let i = 1; i < n; i++) c[i] = tmp[1 + i];
  } else {
    tmp[0] = c[0];
    tmp[1] = R(c[0] * 0);
    for (let i = 1; i < n; i++) tmp[1 + i] = c[i];
    if ((n & 1) === 0) tmp[2 * (n >> 1) + 1] = R(0 * c[0]);
    for (let m = 1; 2 * m < n; ++m) {
      tmp[2 * (n - m)] = tmp[2 * m];
      tmp[2 * (n - m) + 1] = -tmp[2 * m + 1];
    }
    blueFft(b, tmp, fct, false);
    for (let m = 0; m < n; ++m) c[m] = tmp[2 * m];
  }
}

// ------------------------------------------------------- the plans' choice

function largestPrimeFactor(n: number): number {
  let res = 1;
  while (n % 2 === 0) {
    res = 2;
    n /= 2;
  }
  for (let x = 3; x * x <= n; x += 2)
    while (n % x === 0) {
      res = x;
      n /= x;
    }
  if (n > 1) res = n;
  return res;
}

function costGuess(n: number): number {
  const lfp = 1.1, ni = n;
  let result = 0;
  while (n % 2 === 0) {
    result += 2;
    n /= 2;
  }
  for (let x = 3; x * x <= n; x += 2)
    while (n % x === 0) {
      result += x <= 5 ? x : lfp * x;
      n /= x;
    }
  if (n > 1) result += n <= 5 ? n : lfp * n;
  return result * ni;
}

// pocketfft_c / pocketfft_r: FFTPACK, or Bluestein where its cost estimate is lower
function useBlue(n: number, real: boolean): boolean {
  const tmp = n < 50 ? 0 : largestPrimeFactor(n);
  if (tmp * tmp <= n) return false;
  const comp1 = (real ? 0.5 : 1) * costGuess(n);
  const comp2 = 2 * costGuess(goodSizeCmplx(2 * n - 1)) * 1.5;
  return comp2 < comp1;
}

export type Plan = { kind: "c"; p: CPlan } | { kind: "r"; p: RPlan } | { kind: "b"; p: BPlan };

export function makePlan(n: number, real: boolean, single: boolean): Plan {
  if (useBlue(n, real)) return { kind: "b", p: bluePlan(n, single) };
  return real ? { kind: "r", p: rfftpPlan(n, single) } : { kind: "c", p: cfftpPlan(n, single) };
}

// a plan's bytes, for the table cache
export function planBytes(n: number, real: boolean): number {
  if (useBlue(n, real)) {
    const n2 = goodSizeCmplx(2 * n - 1);
    return 16 * (2 * n2 + 2 * n);
  }
  return 16 * 2 * n;
}

// the complex transform of c (n interleaved values), in place, times fct
export function execC(plan: Plan, c: Float64Array, fct: number, fwd: boolean, single: boolean): void {
  const was = R, wasC = C;
  R = single ? Math.fround : same;
  C = single ? K32 : K;
  try {
    if (single) fct = Math.fround(fct);
    if (plan.kind === "b") blueFft(plan.p, c, fct, fwd);
    else cfftpExec(plan.p as CPlan, c, fct, fwd);
  } finally {
    R = was;
    C = wasC;
  }
}

// the real transform of c (n values, the spectrum in FFTPACK's halfcomplex order), in place, times fct
export function execR(plan: Plan, c: Float64Array, fct: number, r2hc: boolean, single: boolean): void {
  const was = R, wasC = C;
  R = single ? Math.fround : same;
  C = single ? K32 : K;
  try {
    if (single) fct = Math.fround(fct);
    if (plan.kind === "b") blueExecR(plan.p, c, fct, r2hc);
    else rfftpExec(plan.p as RPlan, c, fct, r2hc);
  } finally {
    R = was;
    C = wasC;
  }
}
