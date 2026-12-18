//! NumPy's pocketfft (numpy/fft/pocketfft/pocketfft_hdronly.h, NumPy 2.5.1; BSD 3-Clause, Copyright (C)
//! 2010-2018 Max-Planck-Society, author Martin Reinecke: see NOTICE.md), the execution half of
//! src/runtime/pocketfft.ts, operation for operation: the FFTPACK passes (complex 2, 3, 4, 5, 7, 8, 11 and
//! the generic one; real 2, 3, 4, 5 and the generic ones) and Bluestein's algorithm, in f64 or in f32 (NumPy's
//! float32 loops: each sum and product rounded to f32, as the TS's Math.fround of the double operation is).
//! The plans (factors, twiddles, Bluestein's tables) are made by the TS and passed in, so the twiddles are
//! the same bits. No flags are tracked here: the TS runs a row itself (tracking the IEEE flags) wherever a
//! row's input or result is not finite; for finite input and finite results the values are the TS's.
//!
//! A crate of its own so that it is optimized for size (kernels/Cargo.toml): fast enough, at a third of the bytes.
#![no_std]

use core::ops::{Add, Mul, Neg, Sub};

pub trait Flt: Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> {
    const ZERO: Self;
    fn of(x: f64) -> Self;
    fn to(self) -> f64;
    fn finite(self) -> bool;
    /// x times the norm factor, as the TS's M(x, fct): the double product, rounded to the type
    fn mulf(self, fct: f64) -> Self;
}
impl Flt for f64 {
    const ZERO: f64 = 0.0;
    #[inline(always)]
    fn of(x: f64) -> f64 {
        x
    }
    #[inline(always)]
    fn to(self) -> f64 {
        self
    }
    #[inline(always)]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline(always)]
    fn mulf(self, fct: f64) -> f64 {
        self * fct
    }
}
impl Flt for f32 {
    const ZERO: f32 = 0.0;
    #[inline(always)]
    fn of(x: f64) -> f32 {
        x as f32
    }
    #[inline(always)]
    fn to(self) -> f64 {
        self as f64
    }
    #[inline(always)]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline(always)]
    fn mulf(self, fct: f64) -> f32 {
        (self as f64 * fct) as f32
    }
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Cx<T> {
    r: T,
    i: T,
}
#[inline(always)]
fn cx<T>(r: T, i: T) -> Cx<T> {
    Cx { r, i }
}
impl<T: Flt> Add for Cx<T> {
    type Output = Self;
    #[inline(always)]
    fn add(self, o: Self) -> Self {
        cx(self.r + o.r, self.i + o.i)
    }
}
impl<T: Flt> Sub for Cx<T> {
    type Output = Self;
    #[inline(always)]
    fn sub(self, o: Self) -> Self {
        cx(self.r - o.r, self.i - o.i)
    }
}
/// special_mul<fwd>(v, w): v times w, or times conj(w) forward: (vr wr + vi wi, vi wr - vr wi), which is
/// exactly the backward formula with -wi for wi (x - (-y) is x + y, and (-x) y is -(x y), in IEEE arithmetic), so
/// one formula serves both directions
#[inline(always)]
fn smul<T: Flt>(v: Cx<T>, w: Cx<T>, sg: T) -> Cx<T> {
    let wi = w.i * sg;
    cx(v.r * w.r - v.i * wi, v.r * wi + v.i * w.r)
}
/// The direction's sign for smul and the rotations: -1 forward, +1 back. (Products with it are exact negations or
/// copies, so the passes need no branch on the direction, and are not compiled twice.)
#[inline(always)]
fn sgn<T: Flt>(fwd: bool) -> T {
    T::of(if fwd { -1.0 } else { 1.0 })
}
/// ROTX90<fwd>: (ai, -ar) forward, (-ai, ar) back
#[inline(always)]
fn rot90<T: Flt>(a: Cx<T>, sg: T) -> Cx<T> {
    cx(a.i * (-sg), a.r * sg)
}

macro_rules! at {
    ($p:expr, $i:expr) => {
        *$p.add($i)
    };
}

// The constants of the hard-coded passes (as the TS's: the double literals, rounded to the type)
struct K<T> {
    s3: T,
    r5: [T; 2],
    i5: [T; 2],
    r7: [T; 3],
    i7: [T; 3],
    r11: [T; 5],
    i11: [T; 5],
    hsqt2: T,
    sqrt2: T,
}
#[inline(always)]
fn konst<T: Flt>() -> K<T> {
    let f = T::of;
    K {
        s3: f(0.8660254037844386),
        r5: [f(0.30901699437494745), f(-0.8090169943749475)],
        i5: [f(0.9510565162951535), f(0.5877852522924731)],
        r7: [f(0.6234898018587335), f(-0.2225209339563144), f(-0.9009688679024191)],
        i7: [f(0.7818314824680298), f(0.9749279121818236), f(0.4338837391175581)],
        r11: [
            f(0.8412535328311812),
            f(0.41541501300188644),
            f(-0.14231483827328514),
            f(-0.6548607339452851),
            f(-0.9594929736144974),
        ],
        i11: [
            f(0.5406408174555976),
            f(0.9096319953545183),
            f(0.9898214418809327),
            f(0.7557495743542583),
            f(0.28173255684142967),
        ],
        hsqt2: f(0.7071067811865476),
        sqrt2: f(1.4142135623730951),
    }
}

// ---- complex passes (cfftp) ----

unsafe fn pass2<T: Flt>(ido: usize, l1: usize, cc: *const Cx<T>, ch: *mut Cx<T>, wa: *const Cx<T>, fwd: bool) {
    let sg = sgn::<T>(fwd);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 2 * c);
    for k in 0..l1 {
        let (x, y) = (at!(cc, cci(0, 0, k)), at!(cc, cci(0, 1, k)));
        at!(ch, chi(0, k, 0)) = x + y;
        at!(ch, chi(0, k, 1)) = x - y;
        for i in 1..ido {
            let (x, y) = (at!(cc, cci(i, 0, k)), at!(cc, cci(i, 1, k)));
            at!(ch, chi(i, k, 0)) = x + y;
            at!(ch, chi(i, k, 1)) = smul(x - y, at!(wa, i - 1), sg);
        }
    }
}

unsafe fn pass3<T: Flt>(ido: usize, l1: usize, cc: *const Cx<T>, ch: *mut Cx<T>, wa: *const Cx<T>, fwd: bool) {
    let sg = sgn::<T>(fwd);
    let kk = konst::<T>();
    let tw1r = T::of(-0.5);
    let tw1i = if fwd { -kk.s3 } else { kk.s3 };
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 3 * c);
    for k in 0..l1 {
        for i in 0..ido {
            let t0 = at!(cc, cci(i, 0, k));
            let (c1, c2) = (at!(cc, cci(i, 1, k)), at!(cc, cci(i, 2, k)));
            let t1 = c1 + c2;
            let t2 = c1 - c2;
            at!(ch, chi(i, k, 0)) = t0 + t1;
            let ca = cx(t0.r + t1.r * tw1r, t0.i + t1.i * tw1r);
            let cb = cx((-t2.i) * tw1i, t2.r * tw1i);
            if i == 0 {
                at!(ch, chi(i, k, 1)) = ca + cb;
                at!(ch, chi(i, k, 2)) = ca - cb;
            } else {
                at!(ch, chi(i, k, 1)) = smul(ca + cb, at!(wa, i - 1), sg);
                at!(ch, chi(i, k, 2)) = smul(ca - cb, at!(wa, i - 1 + (ido - 1)), sg);
            }
        }
    }
}

unsafe fn pass4<T: Flt>(ido: usize, l1: usize, cc: *const Cx<T>, ch: *mut Cx<T>, wa: *const Cx<T>, fwd: bool) {
    let sg = sgn::<T>(fwd);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 4 * c);
    for k in 0..l1 {
        {
            let (c0, c1, c2, c3) = (
                at!(cc, cci(0, 0, k)),
                at!(cc, cci(0, 1, k)),
                at!(cc, cci(0, 2, k)),
                at!(cc, cci(0, 3, k)),
            );
            let (t2, t1) = (c0 + c2, c0 - c2);
            let t3 = c1 + c3;
            let t4 = rot90(c1 - c3, sg);
            at!(ch, chi(0, k, 0)) = t2 + t3;
            at!(ch, chi(0, k, 2)) = t2 - t3;
            at!(ch, chi(0, k, 1)) = t1 + t4;
            at!(ch, chi(0, k, 3)) = t1 - t4;
        }
        for i in 1..ido {
            let (c0, c1, c2, c3) = (
                at!(cc, cci(i, 0, k)),
                at!(cc, cci(i, 1, k)),
                at!(cc, cci(i, 2, k)),
                at!(cc, cci(i, 3, k)),
            );
            let (t2, t1) = (c0 + c2, c0 - c2);
            let t3 = c1 + c3;
            let t4 = rot90(c1 - c3, sg);
            at!(ch, chi(i, k, 0)) = t2 + t3;
            let w = i - 1;
            at!(ch, chi(i, k, 1)) = smul(t1 + t4, at!(wa, w), sg);
            at!(ch, chi(i, k, 2)) = smul(t2 - t3, at!(wa, w + (ido - 1)), sg);
            at!(ch, chi(i, k, 3)) = smul(t1 - t4, at!(wa, w + 2 * (ido - 1)), sg);
        }
    }
}

unsafe fn pass5<T: Flt>(ido: usize, l1: usize, cc: *const Cx<T>, ch: *mut Cx<T>, wa: *const Cx<T>, fwd: bool) {
    let sg = sgn::<T>(fwd);
    let kk = konst::<T>();
    let (tw1r, tw2r) = (kk.r5[0], kk.r5[1]);
    let (tw1i, tw2i) = if fwd {
        (-kk.i5[0], -kk.i5[1])
    } else {
        (kk.i5[0], kk.i5[1])
    };
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 5 * c);
    for k in 0..l1 {
        for i in 0..ido {
            let t0 = at!(cc, cci(i, 0, k));
            let (c1, c2, c3, c4) = (
                at!(cc, cci(i, 1, k)),
                at!(cc, cci(i, 2, k)),
                at!(cc, cci(i, 3, k)),
                at!(cc, cci(i, 4, k)),
            );
            let (t1, t4) = (c1 + c4, c1 - c4);
            let (t2, t3) = (c2 + c3, c2 - c3);
            at!(ch, chi(i, k, 0)) = cx(t0.r + t1.r + t2.r, t0.i + t1.i + t2.i);
            // PARTSTEP5(1, 4, tw1r, tw2r, +tw1i, +tw2i)
            {
                let ca = cx(t0.r + tw1r * t1.r + tw2r * t2.r, t0.i + tw1r * t1.i + tw2r * t2.i);
                let cb = cx(-(tw1i * t4.i + tw2i * t3.i), tw1i * t4.r + tw2i * t3.r);
                if i == 0 {
                    at!(ch, chi(i, k, 1)) = ca + cb;
                    at!(ch, chi(i, k, 4)) = ca - cb;
                } else {
                    at!(ch, chi(i, k, 1)) = smul(ca + cb, at!(wa, i - 1), sg);
                    at!(ch, chi(i, k, 4)) = smul(ca - cb, at!(wa, i - 1 + 3 * (ido - 1)), sg);
                }
            }
            // PARTSTEP5(2, 3, tw2r, tw1r, +tw2i, -tw1i)
            {
                let ca = cx(t0.r + tw2r * t1.r + tw1r * t2.r, t0.i + tw2r * t1.i + tw1r * t2.i);
                let cb = cx(-(tw2i * t4.i - tw1i * t3.i), tw2i * t4.r - tw1i * t3.r);
                if i == 0 {
                    at!(ch, chi(i, k, 2)) = ca + cb;
                    at!(ch, chi(i, k, 3)) = ca - cb;
                } else {
                    at!(ch, chi(i, k, 2)) = smul(ca + cb, at!(wa, i - 1 + (ido - 1)), sg);
                    at!(ch, chi(i, k, 3)) = smul(ca - cb, at!(wa, i - 1 + 2 * (ido - 1)), sg);
                }
            }
        }
    }
}

/// pass7 and pass11 (as passOdd in the TS)
unsafe fn pass_odd<T: Flt, const IP: usize>(
    ido: usize,
    l1: usize,
    cc: *const Cx<T>,
    ch: *mut Cx<T>,
    wa: *const Cx<T>,
    fwd: bool,
) {
    let sg = sgn::<T>(fwd);
    let kk = konst::<T>();
    let h = (IP - 1) / 2;
    let (cr, ci): (&[T], &[T]) = if IP == 7 { (&kk.r7, &kk.i7) } else { (&kk.r11, &kk.i11) };
    // per output u and term j: x, y (signed) and whether j u mod ip <= h
    let mut xs = [[T::ZERO; 5]; 5];
    let mut ys = [[T::ZERO; 5]; 5];
    let mut lo = [[false; 5]; 5];
    for u in 1..=h {
        for j in 1..=h {
            let m = (u * j) % IP;
            let idx = if m <= h { m } else { IP - m };
            xs[u - 1][j - 1] = cr[idx - 1];
            ys[u - 1][j - 1] = if fwd { -ci[idx - 1] } else { ci[idx - 1] };
            lo[u - 1][j - 1] = m <= h;
        }
    }
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + IP * c);
    let mut s = [cx(T::ZERO, T::ZERO); 5];
    let mut d = [cx(T::ZERO, T::ZERO); 5];
    for k in 0..l1 {
        for i in 0..ido {
            let c0 = at!(cc, cci(i, 0, k));
            for j in 1..=h {
                let (a, b) = (at!(cc, cci(i, j, k)), at!(cc, cci(i, IP - j, k)));
                s[j - 1] = a + b;
                d[j - 1] = a - b;
            }
            let mut r0 = c0;
            for j in 0..h {
                r0 = r0 + s[j];
            }
            at!(ch, chi(i, k, 0)) = r0;
            for u in 1..=h {
                let mut ca = c0;
                let mut y = cx(T::ZERO, T::ZERO);
                for j in 0..h {
                    let x = xs[u - 1][j];
                    let yy = ys[u - 1][j];
                    ca = cx(ca.r + s[j].r * x, ca.i + s[j].i * x);
                    let p = cx(yy * d[j].r, yy * d[j].i);
                    if j == 0 {
                        y = p;
                    } else if lo[u - 1][j] {
                        y = y + p;
                    } else {
                        y = y - p;
                    }
                }
                let cb = cx(-y.i, y.r);
                let (da, db) = (ca + cb, ca - cb);
                if i == 0 {
                    at!(ch, chi(i, k, u)) = da;
                    at!(ch, chi(i, k, IP - u)) = db;
                } else {
                    at!(ch, chi(i, k, u)) = smul(da, at!(wa, i - 1 + (u - 1) * (ido - 1)), sg);
                    at!(ch, chi(i, k, IP - u)) = smul(db, at!(wa, i - 1 + (IP - u - 1) * (ido - 1)), sg);
                }
            }
        }
    }
}

#[inline(always)]
/// ROTX45<fwd>: h (ar + ai, ai - ar) forward, h (ar - ai, ai + ar) back
fn rot45<T: Flt>(a: Cx<T>, h: T, sg: T) -> Cx<T> {
    cx(h * (a.r - sg * a.i), h * (a.i + sg * a.r))
}
#[inline(always)]
/// ROTX135<fwd>: h (ai - ar, -ar - ai) forward, h (-ar - ai, ar - ai) back
fn rot135<T: Flt>(a: Cx<T>, h: T, sg: T) -> Cx<T> {
    cx(h * ((-sg) * a.i - a.r), h * (sg * a.r - a.i))
}

unsafe fn pass8<T: Flt>(ido: usize, l1: usize, cc: *const Cx<T>, ch: *mut Cx<T>, wa: *const Cx<T>, fwd: bool) {
    let sg = sgn::<T>(fwd);
    let hsqt2 = konst::<T>().hsqt2;
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 8 * c);
    for k in 0..l1 {
        for i in 0..ido {
            let c = |m: usize| at!(cc, cci(i, m, k));
            let (c1, c5, c3, c7) = (c(1), c(5), c(3), c(7));
            let (mut a1, a5) = (c1 + c5, c1 - c5);
            let (a3, a7) = (c3 + c7, c3 - c7);
            let a7 = rot90(a7, sg);
            let t = a1;
            a1 = a1 + a3;
            let a3 = rot90(t - a3, sg);
            let (a5, a7) = (a5 + a7, a5 - a7);
            let a5 = rot45(a5, hsqt2, sg);
            let a7 = rot135(a7, hsqt2, sg);
            let (c0, c4, c2, c6) = (c(0), c(4), c(2), c(6));
            let (a0, a4) = (c0 + c4, c0 - c4);
            let (a2, a6) = (c2 + c6, c2 - c6);
            if i == 0 {
                let x = a0 + a2;
                at!(ch, chi(0, k, 0)) = x + a1;
                at!(ch, chi(0, k, 4)) = x - a1;
                let x = a0 - a2;
                at!(ch, chi(0, k, 2)) = x + a3;
                at!(ch, chi(0, k, 6)) = x - a3;
                let a6 = rot90(a6, sg);
                let x = a4 + a6;
                at!(ch, chi(0, k, 1)) = x + a5;
                at!(ch, chi(0, k, 5)) = x - a5;
                let x = a4 - a6;
                at!(ch, chi(0, k, 3)) = x + a7;
                at!(ch, chi(0, k, 7)) = x - a7;
            } else {
                let w = |x: usize| at!(wa, i - 1 + x * (ido - 1));
                let (a0, a2) = (a0 + a2, a0 - a2);
                at!(ch, chi(i, k, 0)) = a0 + a1;
                at!(ch, chi(i, k, 4)) = smul(a0 - a1, w(3), sg);
                at!(ch, chi(i, k, 2)) = smul(a2 + a3, w(1), sg);
                at!(ch, chi(i, k, 6)) = smul(a2 - a3, w(5), sg);
                let a6 = rot90(a6, sg);
                let (a4, a6) = (a4 + a6, a4 - a6);
                at!(ch, chi(i, k, 1)) = smul(a4 + a5, w(0), sg);
                at!(ch, chi(i, k, 5)) = smul(a4 - a5, w(4), sg);
                at!(ch, chi(i, k, 3)) = smul(a6 + a7, w(2), sg);
                at!(ch, chi(i, k, 7)) = smul(a6 - a7, w(6), sg);
            }
        }
    }
}

/// passg: a prime factor past 11; the result is left in cc
unsafe fn passg<T: Flt>(
    ido: usize,
    ip: usize,
    l1: usize,
    cc: *mut Cx<T>,
    ch: *mut Cx<T>,
    wa: *const Cx<T>,
    wal: *const Cx<T>,
    fwd: bool,
) {
    let sg = sgn::<T>(fwd);
    let cdim = ip;
    let ipph = (ip + 1) / 2;
    let idl1 = ido * l1;
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + cdim * c);
    let cxi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let x2 = |a: usize, b: usize| a + idl1 * b;
    for k in 0..l1 {
        for i in 0..ido {
            at!(ch, chi(i, k, 0)) = at!(cc, cci(i, 0, k));
        }
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        for k in 0..l1 {
            for i in 0..ido {
                let (a, b) = (at!(cc, cci(i, j, k)), at!(cc, cci(i, jc, k)));
                at!(ch, chi(i, k, j)) = a + b;
                at!(ch, chi(i, k, jc)) = a - b;
            }
        }
        j += 1;
        jc -= 1;
    }
    for k in 0..l1 {
        for i in 0..ido {
            let mut t = at!(ch, chi(i, k, 0));
            for j in 1..ipph {
                t = t + at!(ch, chi(i, k, j));
            }
            at!(cc, cxi(i, k, 0)) = t;
        }
    }
    let mut l = 1;
    let mut lc = ip - 1;
    while l < ipph {
        let wl = at!(wal, l);
        let w2 = at!(wal, 2 * l);
        for ik in 0..idl1 {
            let (h0, h1, h2) = (at!(ch, x2(ik, 0)), at!(ch, x2(ik, 1)), at!(ch, x2(ik, 2)));
            let (hm1, hm2) = (at!(ch, x2(ik, ip - 1)), at!(ch, x2(ik, ip - 2)));
            at!(cc, x2(ik, l)) = cx(h0.r + wl.r * h1.r + w2.r * h2.r, h0.i + wl.r * h1.i + w2.r * h2.i);
            at!(cc, x2(ik, lc)) = cx((-wl.i) * hm1.i - w2.i * hm2.i, wl.i * hm1.r + w2.i * hm2.r);
        }
        let mut iwal = 2 * l;
        let mut j = 3;
        let mut jc = ip - 3;
        while j < ipph - 1 {
            iwal += l;
            if iwal > ip {
                iwal -= ip;
            }
            let xw = at!(wal, iwal);
            iwal += l;
            if iwal > ip {
                iwal -= ip;
            }
            let xw2 = at!(wal, iwal);
            for ik in 0..idl1 {
                let (hj, hj1, hc, hc1) = (
                    at!(ch, x2(ik, j)),
                    at!(ch, x2(ik, j + 1)),
                    at!(ch, x2(ik, jc)),
                    at!(ch, x2(ik, jc - 1)),
                );
                let xl = cc.add(x2(ik, l));
                let xc = cc.add(x2(ik, lc));
                (*xl).r = (*xl).r + (hj.r * xw.r + hj1.r * xw2.r);
                (*xl).i = (*xl).i + (hj.i * xw.r + hj1.i * xw2.r);
                (*xc).r = (*xc).r - (hc.i * xw.i + hc1.i * xw2.i);
                (*xc).i = (*xc).i + (hc.r * xw.i + hc1.r * xw2.i);
            }
            j += 2;
            jc -= 2;
        }
        while j < ipph {
            iwal += l;
            if iwal > ip {
                iwal -= ip;
            }
            let xw = at!(wal, iwal);
            for ik in 0..idl1 {
                let (hj, hc) = (at!(ch, x2(ik, j)), at!(ch, x2(ik, jc)));
                let xl = cc.add(x2(ik, l));
                let xc = cc.add(x2(ik, lc));
                (*xl).r = (*xl).r + hj.r * xw.r;
                (*xl).i = (*xl).i + hj.i * xw.r;
                (*xc).r = (*xc).r - hc.i * xw.i;
                (*xc).i = (*xc).i + hc.r * xw.i;
            }
            j += 1;
            jc -= 1;
        }
        l += 1;
        lc -= 1;
    }
    // shuffling and twiddling
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        if ido == 1 {
            for ik in 0..idl1 {
                let (t1, t2) = (at!(cc, x2(ik, j)), at!(cc, x2(ik, jc)));
                at!(cc, x2(ik, j)) = t1 + t2;
                at!(cc, x2(ik, jc)) = t1 - t2;
            }
        } else {
            for k in 0..l1 {
                let (t1, t2) = (at!(cc, cxi(0, k, j)), at!(cc, cxi(0, k, jc)));
                at!(cc, cxi(0, k, j)) = t1 + t2;
                at!(cc, cxi(0, k, jc)) = t1 - t2;
                for i in 1..ido {
                    let (a, b) = (at!(cc, cxi(i, k, j)), at!(cc, cxi(i, k, jc)));
                    let (x1, x2v) = (a + b, a - b);
                    at!(cc, cxi(i, k, j)) = smul(x1, at!(wa, (j - 1) * (ido - 1) + i - 1), sg);
                    at!(cc, cxi(i, k, jc)) = smul(x2v, at!(wa, (jc - 1) * (ido - 1) + i - 1), sg);
                }
            }
        }
        j += 1;
        jc -= 1;
    }
}

/// A plan's header (made by src/runtime/numpy_fft.ts's packCfftp, packRfftp and packBlue): [kind, n, nf, n2, bk,
/// bkf, 0, 0], then per factor [ip, tw, w1, w2]: offsets in elements of the table, -1 where absent. cfftp: tw, walF,
/// walB; rfftp: tw, tws; Bluestein (kind 2): n2's cfftp factors, its tables bk and bkf.
const HDR: usize = 8;

#[inline(never)]
unsafe fn cfft<T: Flt>(
    n: usize,
    nf: usize,
    fac: *const i32,
    tab: *const T,
    c: *mut Cx<T>,
    ch: *mut Cx<T>,
    fct: f64,
    fwd: bool,
) {
    if n == 1 {
        let v = at!(c, 0);
        at!(c, 0) = cx(v.r.mulf(fct), v.i.mulf(fct));
        return;
    }
    let mut l1 = 1;
    let (mut p1, mut p2) = (c, ch);
    for f in 0..nf {
        let fa = fac.add(4 * f);
        let ip = at!(fa, 0) as usize;
        let tw = tab.add(at!(fa, 1) as usize) as *const Cx<T>;
        let l2 = ip * l1;
        let ido = n / l2;
        match ip {
            4 => pass4(ido, l1, p1, p2, tw, fwd),
            8 => pass8(ido, l1, p1, p2, tw, fwd),
            2 => pass2(ido, l1, p1, p2, tw, fwd),
            3 => pass3(ido, l1, p1, p2, tw, fwd),
            5 => pass5(ido, l1, p1, p2, tw, fwd),
            7 => pass_odd::<T, 7>(ido, l1, p1, p2, tw, fwd),
            11 => pass_odd::<T, 11>(ido, l1, p1, p2, tw, fwd),
            _ => {
                let wal = tab.add(at!(fa, if fwd { 2 } else { 3 }) as usize) as *const Cx<T>;
                passg(ido, ip, l1, p1, p2, tw, wal, fwd);
                core::mem::swap(&mut p1, &mut p2);
            }
        }
        core::mem::swap(&mut p1, &mut p2);
        l1 = l2;
    }
    if p1 != c {
        if fct != 1.0 {
            for i in 0..n {
                let v = at!(p1, i);
                at!(c, i) = cx(v.r.mulf(fct), v.i.mulf(fct));
            }
        } else {
            core::ptr::copy_nonoverlapping(p1, c, n);
        }
    } else if fct != 1.0 {
        for i in 0..n {
            let v = at!(c, i);
            at!(c, i) = cx(v.r.mulf(fct), v.i.mulf(fct));
        }
    }
}

// ---- real passes (rfftp) ----

/// MULPM(a, b, c, d, e, f): a = c e + d f, b = c f - d e
#[inline(always)]
fn mulpm<T: Flt>(c: T, d: T, e: T, f: T) -> (T, T) {
    (c * e + d * f, c * f - d * e)
}

unsafe fn radf2<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + 2 * c);
    for k in 0..l1 {
        let (x, y) = (at!(cc, cci(0, k, 0)), at!(cc, cci(0, k, 1)));
        at!(ch, chi(0, 0, k)) = x + y;
        at!(ch, chi(ido - 1, 1, k)) = x - y;
    }
    if ido & 1 == 0 {
        for k in 0..l1 {
            at!(ch, chi(0, 1, k)) = -at!(cc, cci(ido - 1, k, 1));
            at!(ch, chi(ido - 1, 0, k)) = at!(cc, cci(ido - 1, k, 0));
        }
    }
    if ido <= 2 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (tr2, ti2) = mulpm(
                at!(wa, i - 2),
                at!(wa, i - 1),
                at!(cc, cci(i - 1, k, 1)),
                at!(cc, cci(i, k, 1)),
            );
            let (a, b) = (at!(cc, cci(i - 1, k, 0)), at!(cc, cci(i, k, 0)));
            at!(ch, chi(i - 1, 0, k)) = a + tr2;
            at!(ch, chi(ic - 1, 1, k)) = a - tr2;
            at!(ch, chi(i, 0, k)) = ti2 + b;
            at!(ch, chi(ic, 1, k)) = ti2 - b;
            i += 2;
        }
    }
}

unsafe fn radf3<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let taur = T::of(-0.5);
    let taui = konst::<T>().s3;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + 3 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let (c0, c1, c2) = (at!(cc, cci(0, k, 0)), at!(cc, cci(0, k, 1)), at!(cc, cci(0, k, 2)));
        let cr2 = c1 + c2;
        at!(ch, chi(0, 0, k)) = c0 + cr2;
        at!(ch, chi(0, 2, k)) = taui * (c2 - c1);
        at!(ch, chi(ido - 1, 1, k)) = c0 + taur * cr2;
    }
    if ido == 1 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (dr2, di2) = mulpm(
                at!(wa, wai(0, i - 2)),
                at!(wa, wai(0, i - 1)),
                at!(cc, cci(i - 1, k, 1)),
                at!(cc, cci(i, k, 1)),
            );
            let (dr3, di3) = mulpm(
                at!(wa, wai(1, i - 2)),
                at!(wa, wai(1, i - 1)),
                at!(cc, cci(i - 1, k, 2)),
                at!(cc, cci(i, k, 2)),
            );
            // REARRANGE(dr2, di2, dr3, di3)
            let (t1, t2, t3, t4) = (dr2 + dr3, dr3 - dr2, di2 + di3, di2 - di3);
            let (dr2, di2, dr3, di3) = (t1, t3, t4, t2);
            let (a, b) = (at!(cc, cci(i - 1, k, 0)), at!(cc, cci(i, k, 0)));
            at!(ch, chi(i - 1, 0, k)) = a + dr2;
            at!(ch, chi(i, 0, k)) = b + di2;
            let (tr2, ti2) = (a + taur * dr2, b + taur * di2);
            let (tr3, ti3) = (taui * dr3, taui * di3);
            at!(ch, chi(i - 1, 2, k)) = tr2 + tr3;
            at!(ch, chi(ic - 1, 1, k)) = tr2 - tr3;
            at!(ch, chi(i, 2, k)) = ti3 + ti2;
            at!(ch, chi(ic, 1, k)) = ti3 - ti2;
            i += 2;
        }
    }
}

unsafe fn radf4<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let hsqt2 = konst::<T>().hsqt2;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + 4 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let (c0, c1, c2, c3) = (
            at!(cc, cci(0, k, 0)),
            at!(cc, cci(0, k, 1)),
            at!(cc, cci(0, k, 2)),
            at!(cc, cci(0, k, 3)),
        );
        let tr1 = c3 + c1;
        at!(ch, chi(0, 2, k)) = c3 - c1;
        let tr2 = c0 + c2;
        at!(ch, chi(ido - 1, 1, k)) = c0 - c2;
        at!(ch, chi(0, 0, k)) = tr2 + tr1;
        at!(ch, chi(ido - 1, 3, k)) = tr2 - tr1;
    }
    if ido & 1 == 0 {
        for k in 0..l1 {
            let (c0, c1, c2, c3) = (
                at!(cc, cci(ido - 1, k, 0)),
                at!(cc, cci(ido - 1, k, 1)),
                at!(cc, cci(ido - 1, k, 2)),
                at!(cc, cci(ido - 1, k, 3)),
            );
            let ti1 = (-hsqt2) * (c1 + c3);
            let tr1 = hsqt2 * (c1 - c3);
            at!(ch, chi(ido - 1, 0, k)) = c0 + tr1;
            at!(ch, chi(ido - 1, 2, k)) = c0 - tr1;
            at!(ch, chi(0, 3, k)) = ti1 + c2;
            at!(ch, chi(0, 1, k)) = ti1 - c2;
        }
    }
    if ido <= 2 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (cr2, ci2) = mulpm(
                at!(wa, wai(0, i - 2)),
                at!(wa, wai(0, i - 1)),
                at!(cc, cci(i - 1, k, 1)),
                at!(cc, cci(i, k, 1)),
            );
            let (cr3, ci3) = mulpm(
                at!(wa, wai(1, i - 2)),
                at!(wa, wai(1, i - 1)),
                at!(cc, cci(i - 1, k, 2)),
                at!(cc, cci(i, k, 2)),
            );
            let (cr4, ci4) = mulpm(
                at!(wa, wai(2, i - 2)),
                at!(wa, wai(2, i - 1)),
                at!(cc, cci(i - 1, k, 3)),
                at!(cc, cci(i, k, 3)),
            );
            let (tr1, tr4) = (cr4 + cr2, cr4 - cr2);
            let (ti1, ti4) = (ci2 + ci4, ci2 - ci4);
            let (a, b) = (at!(cc, cci(i - 1, k, 0)), at!(cc, cci(i, k, 0)));
            let (tr2, tr3) = (a + cr3, a - cr3);
            let (ti2, ti3) = (b + ci3, b - ci3);
            at!(ch, chi(i - 1, 0, k)) = tr2 + tr1;
            at!(ch, chi(ic - 1, 3, k)) = tr2 - tr1;
            at!(ch, chi(i, 0, k)) = ti1 + ti2;
            at!(ch, chi(ic, 3, k)) = ti1 - ti2;
            at!(ch, chi(i - 1, 2, k)) = tr3 + ti4;
            at!(ch, chi(ic - 1, 1, k)) = tr3 - ti4;
            at!(ch, chi(i, 2, k)) = tr4 + ti3;
            at!(ch, chi(ic, 1, k)) = tr4 - ti3;
            i += 2;
        }
    }
}

unsafe fn radf5<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let kk = konst::<T>();
    let (tr11, ti11, tr12, ti12) = (kk.r5[0], kk.i5[0], kk.r5[1], kk.i5[1]);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + 5 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let (c0, c1, c2, c3, c4) = (
            at!(cc, cci(0, k, 0)),
            at!(cc, cci(0, k, 1)),
            at!(cc, cci(0, k, 2)),
            at!(cc, cci(0, k, 3)),
            at!(cc, cci(0, k, 4)),
        );
        let (cr2, ci5) = (c4 + c1, c4 - c1);
        let (cr3, ci4) = (c3 + c2, c3 - c2);
        at!(ch, chi(0, 0, k)) = c0 + cr2 + cr3;
        at!(ch, chi(ido - 1, 1, k)) = c0 + tr11 * cr2 + tr12 * cr3;
        at!(ch, chi(0, 2, k)) = ti11 * ci5 + ti12 * ci4;
        at!(ch, chi(ido - 1, 3, k)) = c0 + tr12 * cr2 + tr11 * cr3;
        at!(ch, chi(0, 4, k)) = ti12 * ci5 - ti11 * ci4;
    }
    if ido == 1 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let m = |x: usize, j: usize| {
                mulpm(
                    at!(wa, wai(x, i - 2)),
                    at!(wa, wai(x, i - 1)),
                    at!(cc, cci(i - 1, k, j)),
                    at!(cc, cci(i, k, j)),
                )
            };
            let (dr2, di2) = m(0, 1);
            let (dr3, di3) = m(1, 2);
            let (dr4, di4) = m(2, 3);
            let (dr5, di5) = m(3, 4);
            // REARRANGE(dr2, di2, dr5, di5); REARRANGE(dr3, di3, dr4, di4)
            let (t1, t2, t3, t4) = (dr2 + dr5, dr5 - dr2, di2 + di5, di2 - di5);
            let (dr2, di2, dr5, di5) = (t1, t3, t4, t2);
            let (t1, t2, t3, t4) = (dr3 + dr4, dr4 - dr3, di3 + di4, di3 - di4);
            let (dr3, di3, dr4, di4) = (t1, t3, t4, t2);
            let (a, b) = (at!(cc, cci(i - 1, k, 0)), at!(cc, cci(i, k, 0)));
            at!(ch, chi(i - 1, 0, k)) = a + dr2 + dr3;
            at!(ch, chi(i, 0, k)) = b + di2 + di3;
            let tr2 = a + tr11 * dr2 + tr12 * dr3;
            let ti2 = b + tr11 * di2 + tr12 * di3;
            let tr3 = a + tr12 * dr2 + tr11 * dr3;
            let ti3 = b + tr12 * di2 + tr11 * di3;
            let tr5 = ti11 * dr5 + ti12 * dr4;
            let ti5 = ti11 * di5 + ti12 * di4;
            let tr4 = ti12 * dr5 - ti11 * dr4;
            let ti4 = ti12 * di5 - ti11 * di4;
            at!(ch, chi(i - 1, 2, k)) = tr2 + tr5;
            at!(ch, chi(ic - 1, 1, k)) = tr2 - tr5;
            at!(ch, chi(i, 2, k)) = ti5 + ti2;
            at!(ch, chi(ic, 1, k)) = ti5 - ti2;
            at!(ch, chi(i - 1, 4, k)) = tr3 + tr4;
            at!(ch, chi(ic - 1, 3, k)) = tr3 - tr4;
            at!(ch, chi(i, 4, k)) = ti4 + ti3;
            at!(ch, chi(ic, 3, k)) = ti4 - ti3;
            i += 2;
        }
    }
}

/// radfg: a factor past 5; the result is left in cc
unsafe fn radfg<T: Flt>(ido: usize, ip: usize, l1: usize, cc: *mut T, ch: *mut T, wa: *const T, csarr: *const T) {
    let cdim = ip;
    let ipph = (ip + 1) / 2;
    let idl1 = ido * l1;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + cdim * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let c1 = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let c2 = |a: usize, b: usize| a + idl1 * b;
    let cs = |i: usize| at!(csarr, i);
    if ido > 1 {
        let mut j = 1;
        let mut jc = ip - 1;
        while j < ipph {
            let is = (j - 1) * (ido - 1);
            let is2 = (jc - 1) * (ido - 1);
            for k in 0..l1 {
                let mut idij = is;
                let mut idij2 = is2;
                let mut i = 1;
                while i + 2 <= ido {
                    let (t1, t2, t3, t4) = (
                        at!(cc, c1(i, k, j)),
                        at!(cc, c1(i + 1, k, j)),
                        at!(cc, c1(i, k, jc)),
                        at!(cc, c1(i + 1, k, jc)),
                    );
                    let (w0, w1, v0, v1) = (at!(wa, idij), at!(wa, idij + 1), at!(wa, idij2), at!(wa, idij2 + 1));
                    let x1 = w0 * t1 + w1 * t2;
                    let x2 = w0 * t2 - w1 * t1;
                    let x3 = v0 * t3 + v1 * t4;
                    let x4 = v0 * t4 - v1 * t3;
                    at!(cc, c1(i, k, j)) = x3 + x1;
                    at!(cc, c1(i + 1, k, jc)) = x3 - x1;
                    at!(cc, c1(i + 1, k, j)) = x2 + x4;
                    at!(cc, c1(i, k, jc)) = x2 - x4;
                    idij += 2;
                    idij2 += 2;
                    i += 2;
                }
            }
            j += 1;
            jc -= 1;
        }
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        for k in 0..l1 {
            let (a, b) = (c1(0, k, jc), c1(0, k, j));
            let t = at!(cc, a);
            at!(cc, a) = t - at!(cc, b);
            at!(cc, b) = t + at!(cc, b);
        }
        j += 1;
        jc -= 1;
    }
    let mut l = 1;
    let mut lc = ip - 1;
    while l < ipph {
        for ik in 0..idl1 {
            at!(ch, c2(ik, l)) = at!(cc, c2(ik, 0)) + cs(2 * l) * at!(cc, c2(ik, 1)) + cs(4 * l) * at!(cc, c2(ik, 2));
            at!(ch, c2(ik, lc)) = cs(2 * l + 1) * at!(cc, c2(ik, ip - 1)) + cs(4 * l + 1) * at!(cc, c2(ik, ip - 2));
        }
        let mut iang = 2 * l;
        let mut j = 3;
        let mut jc = ip - 3;
        while j + 3 < ipph {
            let mut nx = || {
                iang += l;
                if iang >= ip {
                    iang -= ip;
                }
                (cs(2 * iang), cs(2 * iang + 1))
            };
            let (ar1, ai1) = nx();
            let (ar2, ai2) = nx();
            let (ar3, ai3) = nx();
            let (ar4, ai4) = nx();
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(ch, x) = at!(ch, x)
                    + (ar1 * at!(cc, c2(ik, j))
                        + ar2 * at!(cc, c2(ik, j + 1))
                        + ar3 * at!(cc, c2(ik, j + 2))
                        + ar4 * at!(cc, c2(ik, j + 3)));
                at!(ch, y) = at!(ch, y)
                    + (ai1 * at!(cc, c2(ik, jc))
                        + ai2 * at!(cc, c2(ik, jc - 1))
                        + ai3 * at!(cc, c2(ik, jc - 2))
                        + ai4 * at!(cc, c2(ik, jc - 3)));
            }
            j += 4;
            jc -= 4;
        }
        while j + 1 < ipph {
            let mut nx = || {
                iang += l;
                if iang >= ip {
                    iang -= ip;
                }
                (cs(2 * iang), cs(2 * iang + 1))
            };
            let (ar1, ai1) = nx();
            let (ar2, ai2) = nx();
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(ch, x) = at!(ch, x) + (ar1 * at!(cc, c2(ik, j)) + ar2 * at!(cc, c2(ik, j + 1)));
                at!(ch, y) = at!(ch, y) + (ai1 * at!(cc, c2(ik, jc)) + ai2 * at!(cc, c2(ik, jc - 1)));
            }
            j += 2;
            jc -= 2;
        }
        while j < ipph {
            iang += l;
            if iang >= ip {
                iang -= ip;
            }
            let (ar, ai) = (cs(2 * iang), cs(2 * iang + 1));
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(ch, x) = at!(ch, x) + ar * at!(cc, c2(ik, j));
                at!(ch, y) = at!(ch, y) + ai * at!(cc, c2(ik, jc));
            }
            j += 1;
            jc -= 1;
        }
        l += 1;
        lc -= 1;
    }
    for ik in 0..idl1 {
        at!(ch, c2(ik, 0)) = at!(cc, c2(ik, 0));
    }
    for j in 1..ipph {
        for ik in 0..idl1 {
            at!(ch, c2(ik, 0)) = at!(ch, c2(ik, 0)) + at!(cc, c2(ik, j));
        }
    }
    for k in 0..l1 {
        for i in 0..ido {
            at!(cc, cci(i, 0, k)) = at!(ch, chi(i, k, 0));
        }
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        let j2 = 2 * j - 1;
        for k in 0..l1 {
            at!(cc, cci(ido - 1, j2, k)) = at!(ch, chi(0, k, j));
            at!(cc, cci(0, j2 + 1, k)) = at!(ch, chi(0, k, jc));
        }
        j += 1;
        jc -= 1;
    }
    if ido == 1 {
        return;
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        let j2 = 2 * j - 1;
        for k in 0..l1 {
            let mut i = 1;
            while i + 2 <= ido {
                let ic = ido - i - 2;
                let (a, b) = (at!(ch, chi(i, k, j)), at!(ch, chi(i, k, jc)));
                at!(cc, cci(i, j2 + 1, k)) = a + b;
                at!(cc, cci(ic, j2, k)) = a - b;
                let (a, b) = (at!(ch, chi(i + 1, k, j)), at!(ch, chi(i + 1, k, jc)));
                at!(cc, cci(i + 1, j2 + 1, k)) = a + b;
                at!(cc, cci(ic + 1, j2, k)) = b - a;
                i += 2;
            }
        }
        j += 1;
        jc -= 1;
    }
}

unsafe fn radb2<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let two = T::of(2.0);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 2 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    for k in 0..l1 {
        let (x, y) = (at!(cc, cci(0, 0, k)), at!(cc, cci(ido - 1, 1, k)));
        at!(ch, chi(0, k, 0)) = x + y;
        at!(ch, chi(0, k, 1)) = x - y;
    }
    if ido & 1 == 0 {
        for k in 0..l1 {
            at!(ch, chi(ido - 1, k, 0)) = two * at!(cc, cci(ido - 1, 0, k));
            at!(ch, chi(ido - 1, k, 1)) = (-two) * at!(cc, cci(0, 1, k));
        }
    }
    if ido <= 2 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (a, b) = (at!(cc, cci(i - 1, 0, k)), at!(cc, cci(ic - 1, 1, k)));
            at!(ch, chi(i - 1, k, 0)) = a + b;
            let tr2 = a - b;
            let (c, d) = (at!(cc, cci(i, 0, k)), at!(cc, cci(ic, 1, k)));
            let ti2 = c + d;
            at!(ch, chi(i, k, 0)) = c - d;
            let (ma, mb) = mulpm(at!(wa, i - 2), at!(wa, i - 1), ti2, tr2);
            at!(ch, chi(i, k, 1)) = ma;
            at!(ch, chi(i - 1, k, 1)) = mb;
            i += 2;
        }
    }
}

unsafe fn radb3<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let two = T::of(2.0);
    let taur = T::of(-0.5);
    let taui = konst::<T>().s3;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 3 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let tr2 = two * at!(cc, cci(ido - 1, 1, k));
        let c0 = at!(cc, cci(0, 0, k));
        let cr2 = c0 + taur * tr2;
        at!(ch, chi(0, k, 0)) = c0 + tr2;
        let ci3 = (two * taui) * at!(cc, cci(0, 2, k));
        at!(ch, chi(0, k, 2)) = cr2 + ci3;
        at!(ch, chi(0, k, 1)) = cr2 - ci3;
    }
    if ido == 1 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (a, b, c, d) = (
                at!(cc, cci(i - 1, 2, k)),
                at!(cc, cci(ic - 1, 1, k)),
                at!(cc, cci(i, 2, k)),
                at!(cc, cci(ic, 1, k)),
            );
            let (tr2, ti2) = (a + b, c - d);
            let (x, y) = (at!(cc, cci(i - 1, 0, k)), at!(cc, cci(i, 0, k)));
            let (cr2, ci2) = (x + taur * tr2, y + taur * ti2);
            at!(ch, chi(i - 1, k, 0)) = x + tr2;
            at!(ch, chi(i, k, 0)) = y + ti2;
            let (cr3, ci3) = (taui * (a - b), taui * (c + d));
            let (dr3, dr2) = (cr2 + ci3, cr2 - ci3);
            let (di2, di3) = (ci2 + cr3, ci2 - cr3);
            let (ma, mb) = mulpm(at!(wa, wai(0, i - 2)), at!(wa, wai(0, i - 1)), di2, dr2);
            at!(ch, chi(i, k, 1)) = ma;
            at!(ch, chi(i - 1, k, 1)) = mb;
            let (ma, mb) = mulpm(at!(wa, wai(1, i - 2)), at!(wa, wai(1, i - 1)), di3, dr3);
            at!(ch, chi(i, k, 2)) = ma;
            at!(ch, chi(i - 1, k, 2)) = mb;
            i += 2;
        }
    }
}

unsafe fn radb4<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let two = T::of(2.0);
    let sqrt2 = konst::<T>().sqrt2;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 4 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let (x, y) = (at!(cc, cci(0, 0, k)), at!(cc, cci(ido - 1, 3, k)));
        let (tr2, tr1) = (x + y, x - y);
        let tr3 = two * at!(cc, cci(ido - 1, 1, k));
        let tr4 = two * at!(cc, cci(0, 2, k));
        at!(ch, chi(0, k, 0)) = tr2 + tr3;
        at!(ch, chi(0, k, 2)) = tr2 - tr3;
        at!(ch, chi(0, k, 3)) = tr1 + tr4;
        at!(ch, chi(0, k, 1)) = tr1 - tr4;
    }
    if ido & 1 == 0 {
        for k in 0..l1 {
            let (a, b) = (at!(cc, cci(0, 3, k)), at!(cc, cci(0, 1, k)));
            let (ti1, ti2) = (a + b, a - b);
            let (c, d) = (at!(cc, cci(ido - 1, 0, k)), at!(cc, cci(ido - 1, 2, k)));
            let (tr2, tr1) = (c + d, c - d);
            at!(ch, chi(ido - 1, k, 0)) = tr2 + tr2;
            at!(ch, chi(ido - 1, k, 1)) = sqrt2 * (tr1 - ti1);
            at!(ch, chi(ido - 1, k, 2)) = ti2 + ti2;
            at!(ch, chi(ido - 1, k, 3)) = (-sqrt2) * (tr1 + ti1);
        }
    }
    if ido <= 2 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (a, b) = (at!(cc, cci(i - 1, 0, k)), at!(cc, cci(ic - 1, 3, k)));
            let (tr2, tr1) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i, 0, k)), at!(cc, cci(ic, 3, k)));
            let (ti1, ti2) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i, 2, k)), at!(cc, cci(ic, 1, k)));
            let (tr4, ti3) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i - 1, 2, k)), at!(cc, cci(ic - 1, 1, k)));
            let (tr3, ti4) = (a + b, a - b);
            at!(ch, chi(i - 1, k, 0)) = tr2 + tr3;
            let cr3 = tr2 - tr3;
            at!(ch, chi(i, k, 0)) = ti2 + ti3;
            let ci3 = ti2 - ti3;
            let (cr4, cr2) = (tr1 + tr4, tr1 - tr4);
            let (ci2, ci4) = (ti1 + ti4, ti1 - ti4);
            let (ma, mb) = mulpm(at!(wa, wai(0, i - 2)), at!(wa, wai(0, i - 1)), ci2, cr2);
            at!(ch, chi(i, k, 1)) = ma;
            at!(ch, chi(i - 1, k, 1)) = mb;
            let (ma, mb) = mulpm(at!(wa, wai(1, i - 2)), at!(wa, wai(1, i - 1)), ci3, cr3);
            at!(ch, chi(i, k, 2)) = ma;
            at!(ch, chi(i - 1, k, 2)) = mb;
            let (ma, mb) = mulpm(at!(wa, wai(2, i - 2)), at!(wa, wai(2, i - 1)), ci4, cr4);
            at!(ch, chi(i, k, 3)) = ma;
            at!(ch, chi(i - 1, k, 3)) = mb;
            i += 2;
        }
    }
}

unsafe fn radb5<T: Flt>(ido: usize, l1: usize, cc: *const T, ch: *mut T, wa: *const T) {
    let kk = konst::<T>();
    let (tr11, ti11, tr12, ti12) = (kk.r5[0], kk.i5[0], kk.r5[1], kk.i5[1]);
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + 5 * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let wai = |x: usize, i: usize| i + x * (ido - 1);
    for k in 0..l1 {
        let ti5 = at!(cc, cci(0, 2, k)) + at!(cc, cci(0, 2, k));
        let ti4 = at!(cc, cci(0, 4, k)) + at!(cc, cci(0, 4, k));
        let tr2 = at!(cc, cci(ido - 1, 1, k)) + at!(cc, cci(ido - 1, 1, k));
        let tr3 = at!(cc, cci(ido - 1, 3, k)) + at!(cc, cci(ido - 1, 3, k));
        let c0 = at!(cc, cci(0, 0, k));
        at!(ch, chi(0, k, 0)) = c0 + tr2 + tr3;
        let cr2 = c0 + tr11 * tr2 + tr12 * tr3;
        let cr3 = c0 + tr12 * tr2 + tr11 * tr3;
        let (ci5, ci4) = mulpm(ti5, ti4, ti11, ti12);
        at!(ch, chi(0, k, 4)) = cr2 + ci5;
        at!(ch, chi(0, k, 1)) = cr2 - ci5;
        at!(ch, chi(0, k, 3)) = cr3 + ci4;
        at!(ch, chi(0, k, 2)) = cr3 - ci4;
    }
    if ido == 1 {
        return;
    }
    for k in 0..l1 {
        let mut i = 2;
        while i < ido {
            let ic = ido - i;
            let (a, b) = (at!(cc, cci(i - 1, 2, k)), at!(cc, cci(ic - 1, 1, k)));
            let (tr2, tr5) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i, 2, k)), at!(cc, cci(ic, 1, k)));
            let (ti5, ti2) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i - 1, 4, k)), at!(cc, cci(ic - 1, 3, k)));
            let (tr3, tr4) = (a + b, a - b);
            let (a, b) = (at!(cc, cci(i, 4, k)), at!(cc, cci(ic, 3, k)));
            let (ti4, ti3) = (a + b, a - b);
            let (x, y) = (at!(cc, cci(i - 1, 0, k)), at!(cc, cci(i, 0, k)));
            at!(ch, chi(i - 1, k, 0)) = x + tr2 + tr3;
            at!(ch, chi(i, k, 0)) = y + ti2 + ti3;
            let cr2 = x + tr11 * tr2 + tr12 * tr3;
            let ci2 = y + tr11 * ti2 + tr12 * ti3;
            let cr3 = x + tr12 * tr2 + tr11 * tr3;
            let ci3 = y + tr12 * ti2 + tr11 * ti3;
            let (cr5, cr4) = mulpm(tr5, tr4, ti11, ti12);
            let (ci5, ci4) = mulpm(ti5, ti4, ti11, ti12);
            let (dr4, dr3) = (cr3 + ci4, cr3 - ci4);
            let (di3, di4) = (ci3 + cr4, ci3 - cr4);
            let (dr5, dr2) = (cr2 + ci5, cr2 - ci5);
            let (di2, di5) = (ci2 + cr5, ci2 - cr5);
            let m = |x: usize, di: T, dr: T| mulpm(at!(wa, wai(x, i - 2)), at!(wa, wai(x, i - 1)), di, dr);
            let (ma, mb) = m(0, di2, dr2);
            at!(ch, chi(i, k, 1)) = ma;
            at!(ch, chi(i - 1, k, 1)) = mb;
            let (ma, mb) = m(1, di3, dr3);
            at!(ch, chi(i, k, 2)) = ma;
            at!(ch, chi(i - 1, k, 2)) = mb;
            let (ma, mb) = m(2, di4, dr4);
            at!(ch, chi(i, k, 3)) = ma;
            at!(ch, chi(i - 1, k, 3)) = mb;
            let (ma, mb) = m(3, di5, dr5);
            at!(ch, chi(i, k, 4)) = ma;
            at!(ch, chi(i - 1, k, 4)) = mb;
            i += 2;
        }
    }
}

/// radbg: a factor past 5; the result is left in ch
unsafe fn radbg<T: Flt>(ido: usize, ip: usize, l1: usize, cc: *mut T, ch: *mut T, wa: *const T, csarr: *const T) {
    let two = T::of(2.0);
    let cdim = ip;
    let ipph = (ip + 1) / 2;
    let idl1 = ido * l1;
    let cci = |a: usize, b: usize, c: usize| a + ido * (b + cdim * c);
    let chi = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let c1 = |a: usize, b: usize, c: usize| a + ido * (b + l1 * c);
    let c2 = |a: usize, b: usize| a + idl1 * b;
    let cs = |i: usize| at!(csarr, i);
    for k in 0..l1 {
        for i in 0..ido {
            at!(ch, chi(i, k, 0)) = at!(cc, cci(i, 0, k));
        }
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        let j2 = 2 * j - 1;
        for k in 0..l1 {
            at!(ch, chi(0, k, j)) = two * at!(cc, cci(ido - 1, j2, k));
            at!(ch, chi(0, k, jc)) = two * at!(cc, cci(0, j2 + 1, k));
        }
        j += 1;
        jc -= 1;
    }
    if ido != 1 {
        let mut j = 1;
        let mut jc = ip - 1;
        while j < ipph {
            let j2 = 2 * j - 1;
            for k in 0..l1 {
                let mut i = 1;
                while i + 2 <= ido {
                    let ic = ido - i - 2;
                    let (a, b) = (at!(cc, cci(i, j2 + 1, k)), at!(cc, cci(ic, j2, k)));
                    at!(ch, chi(i, k, j)) = a + b;
                    at!(ch, chi(i, k, jc)) = a - b;
                    let (a, b) = (at!(cc, cci(i + 1, j2 + 1, k)), at!(cc, cci(ic + 1, j2, k)));
                    at!(ch, chi(i + 1, k, j)) = a - b;
                    at!(ch, chi(i + 1, k, jc)) = a + b;
                    i += 2;
                }
            }
            j += 1;
            jc -= 1;
        }
    }
    let mut l = 1;
    let mut lc = ip - 1;
    while l < ipph {
        for ik in 0..idl1 {
            at!(cc, c2(ik, l)) = at!(ch, c2(ik, 0)) + cs(2 * l) * at!(ch, c2(ik, 1)) + cs(4 * l) * at!(ch, c2(ik, 2));
            at!(cc, c2(ik, lc)) = cs(2 * l + 1) * at!(ch, c2(ik, ip - 1)) + cs(4 * l + 1) * at!(ch, c2(ik, ip - 2));
        }
        let mut iang = 2 * l;
        let mut j = 3;
        let mut jc = ip - 3;
        while j + 3 < ipph {
            let mut nx = || {
                iang += l;
                if iang > ip {
                    iang -= ip;
                }
                (cs(2 * iang), cs(2 * iang + 1))
            };
            let (ar1, ai1) = nx();
            let (ar2, ai2) = nx();
            let (ar3, ai3) = nx();
            let (ar4, ai4) = nx();
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(cc, x) = at!(cc, x)
                    + (ar1 * at!(ch, c2(ik, j))
                        + ar2 * at!(ch, c2(ik, j + 1))
                        + ar3 * at!(ch, c2(ik, j + 2))
                        + ar4 * at!(ch, c2(ik, j + 3)));
                at!(cc, y) = at!(cc, y)
                    + (ai1 * at!(ch, c2(ik, jc))
                        + ai2 * at!(ch, c2(ik, jc - 1))
                        + ai3 * at!(ch, c2(ik, jc - 2))
                        + ai4 * at!(ch, c2(ik, jc - 3)));
            }
            j += 4;
            jc -= 4;
        }
        while j + 1 < ipph {
            let mut nx = || {
                iang += l;
                if iang > ip {
                    iang -= ip;
                }
                (cs(2 * iang), cs(2 * iang + 1))
            };
            let (ar1, ai1) = nx();
            let (ar2, ai2) = nx();
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(cc, x) = at!(cc, x) + (ar1 * at!(ch, c2(ik, j)) + ar2 * at!(ch, c2(ik, j + 1)));
                at!(cc, y) = at!(cc, y) + (ai1 * at!(ch, c2(ik, jc)) + ai2 * at!(ch, c2(ik, jc - 1)));
            }
            j += 2;
            jc -= 2;
        }
        while j < ipph {
            iang += l;
            if iang > ip {
                iang -= ip;
            }
            let (war, wai) = (cs(2 * iang), cs(2 * iang + 1));
            for ik in 0..idl1 {
                let (x, y) = (c2(ik, l), c2(ik, lc));
                at!(cc, x) = at!(cc, x) + war * at!(ch, c2(ik, j));
                at!(cc, y) = at!(cc, y) + wai * at!(ch, c2(ik, jc));
            }
            j += 1;
            jc -= 1;
        }
        l += 1;
        lc -= 1;
    }
    for j in 1..ipph {
        for ik in 0..idl1 {
            at!(ch, c2(ik, 0)) = at!(ch, c2(ik, 0)) + at!(ch, c2(ik, j));
        }
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        for k in 0..l1 {
            let (a, b) = (at!(cc, c1(0, k, j)), at!(cc, c1(0, k, jc)));
            at!(ch, chi(0, k, jc)) = a + b;
            at!(ch, chi(0, k, j)) = a - b;
        }
        j += 1;
        jc -= 1;
    }
    if ido == 1 {
        return;
    }
    let mut j = 1;
    let mut jc = ip - 1;
    while j < ipph {
        for k in 0..l1 {
            let mut i = 1;
            while i + 2 <= ido {
                let (a, b) = (at!(cc, c1(i, k, j)), at!(cc, c1(i + 1, k, jc)));
                at!(ch, chi(i, k, j)) = a - b;
                at!(ch, chi(i, k, jc)) = a + b;
                let (a, b) = (at!(cc, c1(i + 1, k, j)), at!(cc, c1(i, k, jc)));
                at!(ch, chi(i + 1, k, j)) = a + b;
                at!(ch, chi(i + 1, k, jc)) = a - b;
                i += 2;
            }
        }
        j += 1;
        jc -= 1;
    }
    for j in 1..ip {
        let is = (j - 1) * (ido - 1);
        for k in 0..l1 {
            let mut idij = is;
            let mut i = 1;
            while i + 2 <= ido {
                let (t1, t2) = (at!(ch, chi(i, k, j)), at!(ch, chi(i + 1, k, j)));
                let (w0, w1) = (at!(wa, idij), at!(wa, idij + 1));
                at!(ch, chi(i, k, j)) = w0 * t1 - w1 * t2;
                at!(ch, chi(i + 1, k, j)) = w0 * t2 + w1 * t1;
                idij += 2;
                i += 2;
            }
        }
    }
}

/// c (n reals) in place: forward to FFTPACK's half-complex order, or back (execRfftp)
#[inline(never)]
unsafe fn rfft<T: Flt>(
    n: usize,
    nf: usize,
    fac: *const i32,
    tab: *const T,
    c: *mut T,
    ch: *mut T,
    fct: f64,
    r2hc: bool,
) {
    if n == 1 {
        at!(c, 0) = at!(c, 0).mulf(fct);
        return;
    }
    let (mut p1, mut p2) = (c, ch);
    let ptr = |o: i32| if o < 0 { core::ptr::null() } else { tab.add(o as usize) };
    if r2hc {
        let mut l1 = n;
        for k1 in 0..nf {
            let fa = fac.add(4 * (nf - k1 - 1));
            let ip = at!(fa, 0) as usize;
            let (tw, tws) = (ptr(at!(fa, 1)), ptr(at!(fa, 2)));
            let ido = n / l1;
            l1 /= ip;
            match ip {
                4 => radf4(ido, l1, p1, p2, tw),
                2 => radf2(ido, l1, p1, p2, tw),
                3 => radf3(ido, l1, p1, p2, tw),
                5 => radf5(ido, l1, p1, p2, tw),
                _ => {
                    radfg(ido, ip, l1, p1, p2, tw, tws);
                    core::mem::swap(&mut p1, &mut p2);
                }
            }
            core::mem::swap(&mut p1, &mut p2);
        }
    } else {
        let mut l1 = 1;
        for k in 0..nf {
            let fa = fac.add(4 * k);
            let ip = at!(fa, 0) as usize;
            let (tw, tws) = (ptr(at!(fa, 1)), ptr(at!(fa, 2)));
            let ido = n / (ip * l1);
            match ip {
                4 => radb4(ido, l1, p1, p2, tw),
                2 => radb2(ido, l1, p1, p2, tw),
                3 => radb3(ido, l1, p1, p2, tw),
                5 => radb5(ido, l1, p1, p2, tw),
                _ => radbg(ido, ip, l1, p1, p2, tw, tws),
            }
            core::mem::swap(&mut p1, &mut p2);
            l1 *= ip;
        }
    }
    if p1 != c {
        if fct != 1.0 {
            for i in 0..n {
                at!(c, i) = at!(p1, i).mulf(fct);
            }
        } else {
            core::ptr::copy_nonoverlapping(p1, c, n);
        }
    } else if fct != 1.0 {
        for i in 0..n {
            at!(c, i) = at!(c, i).mulf(fct);
        }
    }
}

// ---- Bluestein's algorithm (fftblue) ----

struct Blue<T> {
    n: usize,
    n2: usize,
    nf: usize,
    fac: *const i32,
    tab: *const T,
    bk: *const Cx<T>,
    bkf: *const Cx<T>,
}

#[inline(never)]
unsafe fn blue_fft<T: Flt>(b: &Blue<T>, c: *mut Cx<T>, akf: *mut Cx<T>, ch: *mut Cx<T>, fct: f64, fwd: bool) {
    let (n, n2) = (b.n, b.n2);
    let sm = |v: Cx<T>, w: Cx<T>, f: bool| smul(v, w, sgn::<T>(f));
    for m in 0..n {
        at!(akf, m) = sm(at!(c, m), at!(b.bk, m), fwd);
    }
    let a0 = at!(akf, 0);
    let z = cx(a0.r * T::ZERO, a0.i * T::ZERO);
    for m in n..n2 {
        at!(akf, m) = z;
    }
    cfft(n2, b.nf, b.fac, b.tab, akf, ch, 1.0, true);
    at!(akf, 0) = sm(at!(akf, 0), at!(b.bkf, 0), !fwd);
    for m in 1..(n2 + 1) >> 1 {
        at!(akf, m) = sm(at!(akf, m), at!(b.bkf, m), !fwd);
        at!(akf, n2 - m) = sm(at!(akf, n2 - m), at!(b.bkf, m), !fwd);
    }
    if n2 & 1 == 0 {
        at!(akf, n2 / 2) = sm(at!(akf, n2 / 2), at!(b.bkf, n2 / 2), !fwd);
    }
    cfft(n2, b.nf, b.fac, b.tab, akf, ch, 1.0, false);
    for m in 0..n {
        let s = sm(at!(akf, m), at!(b.bk, m), fwd);
        at!(c, m) = cx(s.r.mulf(fct), s.i.mulf(fct));
    }
}

/// fftblue::exec_r (blueR in the TS); work: 4 n2 + 2 n of T
unsafe fn blue_r<T: Flt>(b: &Blue<T>, c: *mut T, work: *mut T, fct: f64, fwd: bool) {
    let (n, n2) = (b.n, b.n2);
    let akf = work as *mut Cx<T>;
    let ch = work.add(2 * n2) as *mut Cx<T>;
    let tmp = work.add(4 * n2);
    if fwd {
        let zero = T::ZERO * at!(c, 0);
        for m in 0..n {
            at!(tmp, 2 * m) = at!(c, m);
            at!(tmp, 2 * m + 1) = zero;
        }
        blue_fft(b, tmp as *mut Cx<T>, akf, ch, fct, true);
        at!(c, 0) = at!(tmp, 0);
        for m in 1..n {
            at!(c, m) = at!(tmp, m + 1);
        }
    } else {
        at!(tmp, 0) = at!(c, 0);
        at!(tmp, 1) = at!(c, 0) * T::ZERO;
        for m in 1..n {
            at!(tmp, m + 1) = at!(c, m);
        }
        if n & 1 == 0 {
            at!(tmp, n + 1) = T::ZERO * at!(c, 0);
        }
        let mut m = 1;
        while 2 * m < n {
            at!(tmp, 2 * (n - m)) = at!(tmp, 2 * m);
            at!(tmp, 2 * (n - m) + 1) = -at!(tmp, 2 * m + 1);
            m += 1;
        }
        blue_fft(b, tmp as *mut Cx<T>, akf, ch, fct, false);
        for m in 0..n {
            at!(c, m) = at!(tmp, 2 * m);
        }
    }
}

// ---- rows ----

#[inline(always)]
unsafe fn all_finite<T: Flt>(p: *const T, len: usize) -> bool {
    let mut ok = true;
    for k in 0..len {
        ok &= at!(p, k).finite();
    }
    ok
}

#[inline(never)]
unsafe fn rows_t<T: Flt>(
    kind: u32,
    hdr: *const i32,
    tab: *const T,
    data: *mut f64,
    out: *mut f64,
    rows: usize,
    fct: f64,
    fwd: bool,
    work: *mut T,
    status: *mut u8,
) -> usize {
    let n = at!(hdr, 1) as usize;
    let nf = at!(hdr, 2) as usize;
    let fac = hdr.add(HDR);
    let bluestein = at!(hdr, 0) == 2;
    let blue = Blue {
        n,
        n2: at!(hdr, 3) as usize,
        nf,
        fac,
        tab,
        bk: tab.add(at!(hdr, 4).max(0) as usize) as *const Cx<T>,
        bkf: tab.add(at!(hdr, 5).max(0) as usize) as *const Cx<T>,
    };
    let h = n / 2 + 1;
    let (len, row_in) = match kind {
        0 => (2 * n, 2 * n),
        1 => (n, n),
        _ => (n, 2 * h),
    };
    let buf = work;
    let scratch = work.add(2 * n);
    let mut bad = 0;
    for r in 0..rows {
        let src = data.add(r * row_in);
        if kind == 2 {
            at!(buf, 0) = T::of(at!(src, 0));
            for k in 1..n {
                at!(buf, k) = T::of(at!(src, 2 * ((k + 1) >> 1) + ((k + 1) & 1)));
            }
        } else {
            for k in 0..len {
                at!(buf, k) = T::of(at!(src, k));
            }
        }
        if !all_finite(buf, len) {
            at!(status, r) = 1;
            bad += 1;
            continue;
        }
        if kind == 0 {
            let c = buf as *mut Cx<T>;
            if bluestein {
                blue_fft(
                    &blue,
                    c,
                    scratch as *mut Cx<T>,
                    scratch.add(2 * blue.n2) as *mut Cx<T>,
                    fct,
                    fwd,
                );
            } else {
                cfft(n, nf, fac, tab, c, scratch as *mut Cx<T>, fct, fwd);
            }
        } else if bluestein {
            blue_r(&blue, buf, scratch, fct, kind == 1);
        } else {
            rfft(n, nf, fac, tab, buf, scratch, fct, kind == 1);
        }
        if !all_finite(buf, len) {
            at!(status, r) = 1;
            bad += 1;
            continue;
        }
        at!(status, r) = 0;
        match kind {
            0 => {
                for k in 0..len {
                    at!(src, k) = at!(buf, k).to();
                }
            }
            1 => {
                let o = out.add(r * 2 * h);
                at!(o, 0) = at!(buf, 0).to();
                at!(o, 1) = 0.0;
                for k in 1..h {
                    at!(o, 2 * k) = at!(buf, 2 * k - 1).to();
                    at!(o, 2 * k + 1) = if 2 * k < n { at!(buf, 2 * k).to() } else { 0.0 };
                }
            }
            _ => {
                let o = out.add(r * n);
                for k in 0..n {
                    at!(o, k) = at!(buf, k).to();
                }
            }
        }
    }
    bad
}

/// `rows` transforms by a pocketfft plan (header hdr, tables tab: f64, or f32 when single), as
/// src/runtime/numpy_fft.ts's rows (kind 0: complex rows of data, in place, forward or back), rfft_rows (1: real rows
/// of data to rows of n/2 + 1 complex in out, NumPy's unpacking) and irfft_rows (2: rows of n/2 + 1 complex to n
/// reals in out), times fct. work: 2 n + the transform's scratch (2 n complex, n real, or Bluestein's 4 n2, + 2 n
/// real), of T. status[r] = 1 where row r's input or result is not finite (nothing of it written), else 0. Returns
/// the number of such rows.
pub unsafe fn pocketfft_rows(
    kind: u32,
    single: u32,
    hdr: *const i32,
    tab: *const u8,
    data: *mut f64,
    out: *mut f64,
    rows: usize,
    fct: f64,
    fwd: u32,
    work: *mut u8,
    status: *mut u8,
) -> usize {
    if single != 0 {
        rows_t::<f32>(
            kind,
            hdr,
            tab as *const f32,
            data,
            out,
            rows,
            fct,
            fwd != 0,
            work as *mut f32,
            status,
        )
    } else {
        rows_t::<f64>(
            kind,
            hdr,
            tab as *const f64,
            data,
            out,
            rows,
            fct,
            fwd != 0,
            work as *mut f64,
            status,
        )
    }
}
