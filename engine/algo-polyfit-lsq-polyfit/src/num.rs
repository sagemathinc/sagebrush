//! Double-double numbers, complex numbers, and the traits the algorithms are written over.
//! The operations of `Dd` are those of `Dw` in src/dd.rs; the compensated sums below are built from its two-sum and splitting and derived in PROVENANCE.md.

use crate::big::{Big, CBig, Lift};
use crate::dd::{fast_two_sum, split, two_sum, Dw};
/// Machine precision 2^-52.
pub const EPS: f64 = f64::EPSILON;

/// a b as a sum of two doubles: algorithm 3.3 of Ogita, Rump, Oishi (2005), as `two_product_split` in src/dd.rs but without its care for factors from 2^995 and products from 2^1021 on, whose branches keep a loop from being vectorised.
#[inline(always)]
fn exact(a: f64, b: f64) -> (f64, f64) { let x = a * b; let ((a1, a2), (b1, b2)) = (split(a), split(b)); (x, a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2)) }

/// 2^e, for every e (0 or infinity outside the range).
pub(crate) fn pow2(e: i64) -> f64 {
    if e > 1023 { f64::INFINITY } else if e >= -1022 { f64::from_bits(((e + 1023) as u64) << 52) } else if e >= -1074 { f64::from_bits(1u64 << (e + 1074)) } else { 0.0 }
}
/// a * 2^e with one rounding at most, where the result is subnormal.
#[inline(never)]
pub(crate) fn ldexp(a: f64, e: i64) -> f64 {
    let e = e.clamp(-4000, 4000);
    if (-1022..=1023).contains(&e) { return a * pow2(e); }
    if e > 0 { let mut x = a; let mut r = e; while r > 0 { let s = r.min(1023); x *= pow2(s); r -= s; } x }
    else { // normalise first, so that only the last step can round
        if a == 0.0 { return a; }
        let k = expo(a); let m = if k < -1022 { a * pow2(600) * pow2(-600 - k) } else { a * pow2(-(k / 2)) * pow2(-(k - k / 2)) };
        let t = k + e; if t >= -1022 { m * pow2(t.min(1023)) } else if t < -1080 { 0.0 * a } else { m * pow2(-1000) * pow2(t + 1000) }
    }
}
/// floor(log2 |a|) for finite nonzero a.
pub(crate) fn expo(a: f64) -> i64 {
    let e = ((a.to_bits() >> 52) & 0x7ff) as i64;
    if e == 0 { let e = (((a * pow2(64)).to_bits() >> 52) & 0x7ff) as i64; e - 1023 - 64 } else { e - 1023 }
}

/// Double-double real number.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Dd { pub hi: f64, pub lo: f64 }
/// Complex double.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 { pub re: f64, pub im: f64 }
/// Complex double-double.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cdd { pub re: Dd, pub im: Dd }

/// Ring operations used by the small dense algorithms.
pub trait Num: Copy + Clone + std::fmt::Debug + PartialEq {
    type Real: RealNum;
    const ZERO: Self;
    fn add(self, o: Self) -> Self;
    fn sub(self, o: Self) -> Self;
    fn mul(self, o: Self) -> Self;
    fn conj(self) -> Self;
    fn scale(self, r: Self::Real) -> Self;
    fn abs2(self) -> Self::Real;
    fn real(r: Self::Real) -> Self;
    /// the real part
    fn re(self) -> Self::Real;
    /// (real, imaginary) in doubles
    fn rough(self) -> (f64, f64);
    fn rough_new(re: f64, im: f64) -> Self;
}
/// Real numbers with division, square root and order.
pub trait RealNum: Num<Real = Self> {
    /// Relative size below which an inner product counts as zero in the Jacobi method.
    const TOL: f64;
    fn tol() -> f64 { Self::TOL }
    fn div(self, o: Self) -> Self;
    fn sqrt(self) -> Self;
    fn of(x: f64) -> Self;
    fn f(self) -> f64;
}
/// A working-precision scalar: `f64` or `C64`.
pub trait Scalar: Num<Real = f64> + Default {
    /// The same field in double-double.
    type W: Wide<S = Self> + Lift<Self::W, Real = Dd>;
    /// The same field with 64 L bits.
    type B<const L: usize>: Lift<Self::W, Real = Big<L>>;
    fn finite(self) -> bool;
    fn is_real(self) -> bool;
    fn new(re: f64, im: f64) -> Self;
    fn parts(self) -> (f64, f64);
    /// |self|, without overflow or underflow inside
    fn size(self) -> f64 { let (a, b) = self.parts(); if b == 0.0 { a.abs() } else { a.hypot(b) } }
    /// sum conj(a_i) b_i with a = ah + al, b = bh + bl, about as if computed with twice the working precision and rounded to double-double: exact products and two-sums, their errors added up apart. Equal lengths.
    fn dotw(ah: &[Self], al: &[Self], bh: &[Self], bl: &[Self]) -> Self::W;
    /// (y + yl) + A (x + xl) in the same arithmetic, A = ah + al by columns, as (high, low) parts. The length of y is the number of rows; yl is as long.
    fn product(ah: &[Self], al: &[Self], x: &[Self], xl: &[Self], y: &[Self], yl: &[Self]) -> (Vec<Self>, Vec<Self>);
}
/// v 2^e
pub(crate) fn scale2<W: Wide>(v: W, e: i64) -> W {
    if e == 0 { return v; }
    let f = |s: W::S| { let (a, b) = s.parts(); <W::S as Scalar>::new(ldexp(a, e), ldexp(b, e)) }; W::join(f(v.hi()), f(v.lo()))
}
/// A double-double scalar over `S`.
pub trait Wide: Num<Real = Dd> + Default {
    type S: Scalar<W = Self>;
    fn of_s(s: Self::S) -> Self;
    fn join(hi: Self::S, lo: Self::S) -> Self;
    fn hi(self) -> Self::S;
    fn lo(self) -> Self::S;
    fn mul_s(self, s: Self::S) -> Self;
    fn mul_f(self, s: f64) -> Self;
    /// `add`, `mul`, `mul_s` and `mul_f` for the loops over the nodes: the same algorithms and bits, without the branches for zero, overflow and factors from 2^995 on.
    fn add_v(self, o: Self) -> Self;
    fn mul_v(self, o: Self) -> Self;
    fn mul_s_v(self, s: Self::S) -> Self;
    fn mul_f_v(self, s: f64) -> Self;
}

// (The operations with branches are kept out of line: inlined everywhere they made the wasm module a quarter larger and no faster. The loops over the nodes use the forms without, `_v`.)
impl Dd {
    pub const ONE: Dd = Dd { hi: 1.0, lo: 0.0 };
    #[inline(always)]
    fn dw(self) -> Dw { Dw::new(self.hi, self.lo) }
    #[inline(always)]
    fn of_dw(v: Dw) -> Dd { Dd { hi: v.hi, lo: v.lo } }
    pub fn from_prod(a: f64, b: f64) -> Dd { Dd::of_dw(Dw::from_product(a, b)) }
    pub fn from_diff(a: f64, b: f64) -> Dd { Dd::of_dw(Dw::from_sum(a, -b)) }
    pub fn pow2(self, e: i64) -> Dd { Dd { hi: ldexp(self.hi, e), lo: ldexp(self.lo, e) } }
    pub fn neg(self) -> Dd { Dd { hi: -self.hi, lo: -self.lo } }
}
impl Num for Dd {
    type Real = Dd;
    const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    #[inline(never)]
    fn add(self, o: Dd) -> Dd { Dd::of_dw(self.dw().add(o.dw())) }
    #[inline(never)]
    fn sub(self, o: Dd) -> Dd { Dd::of_dw(self.dw().sub(o.dw())) }
    #[inline(never)]
    fn mul(self, o: Dd) -> Dd { Dd::of_dw(self.dw().mul(o.dw())) }
    #[inline(always)]
    fn conj(self) -> Dd { self }
    #[inline(always)]
    fn scale(self, r: Dd) -> Dd { self.mul(r) }
    #[inline(always)]
    fn abs2(self) -> Dd { self.mul(self) }
    #[inline(always)]
    fn real(r: Dd) -> Dd { r }
    #[inline(always)]
    fn re(self) -> Dd { self }
    #[inline(always)]
    fn rough(self) -> (f64, f64) { (self.hi, 0.0) }
    #[inline(always)]
    fn rough_new(re: f64, _im: f64) -> Self { Dd { hi: re, lo: 0.0 } }
}
impl RealNum for Dd {
    const TOL: f64 = 1.0 / (1u128 << 98) as f64;
    #[inline(never)]
    fn div(self, o: Dd) -> Dd { Dd::of_dw(self.dw().div(o.dw())) }
    /// (0 for what rounding has made negative)
    #[inline(never)]
    fn sqrt(self) -> Dd { if self.hi <= 0.0 { Dd::ZERO } else { Dd::of_dw(self.dw().sqrt()) } }
    fn of(x: f64) -> Dd { Dd { hi: x, lo: 0.0 } }
    fn f(self) -> f64 { self.hi }
}
impl Wide for Dd {
    type S = f64;
    #[inline(always)]
    fn of_s(s: f64) -> Dd { Dd { hi: s, lo: 0.0 } }
    #[inline(always)]
    fn join(hi: f64, lo: f64) -> Dd { Dd { hi, lo } }
    #[inline(always)]
    fn hi(self) -> f64 { self.hi }
    #[inline(always)]
    fn lo(self) -> f64 { self.lo }
    #[inline(always)]
    fn mul_s(self, s: f64) -> Dd { self.mul_f(s) }
    #[inline(never)]
    fn mul_f(self, s: f64) -> Dd { Dd::of_dw(self.dw().mul_f64(s)) }
    /// Algorithm 6 (AccurateDWPlusDW) of Joldes, Muller, Popescu (2017)
    #[inline(always)]
    fn add_v(self, o: Dd) -> Dd { let ((s, e), (t, f)) = (two_sum(self.hi, o.hi), two_sum(self.lo, o.lo)); let (v, w) = fast_two_sum(s, e + t); let (hi, lo) = fast_two_sum(v, f + w); Dd { hi, lo } }
    /// Algorithm 10 (DWTimesDW1) of the same paper
    #[inline(always)]
    fn mul_v(self, o: Dd) -> Dd { let (c, e) = exact(self.hi, o.hi); let (hi, lo) = fast_two_sum(c, e + (self.hi * o.lo + self.lo * o.hi)); Dd { hi, lo } }
    #[inline(always)]
    fn mul_s_v(self, s: f64) -> Dd { self.mul_f_v(s) }
    /// Algorithm 7 (DWTimesFP1) of the same paper
    #[inline(always)]
    fn mul_f_v(self, s: f64) -> Dd { let (c, e) = exact(self.hi, s); let (t, f) = fast_two_sum(c, self.lo * s); let (hi, lo) = fast_two_sum(t, f + e); Dd { hi, lo } }
}
impl Num for f64 {
    type Real = f64;
    const ZERO: f64 = 0.0;
    #[inline(always)]
    fn add(self, o: f64) -> f64 { self + o }
    #[inline(always)]
    fn sub(self, o: f64) -> f64 { self - o }
    #[inline(always)]
    fn mul(self, o: f64) -> f64 { self * o }
    #[inline(always)]
    fn conj(self) -> f64 { self }
    #[inline(always)]
    fn scale(self, r: f64) -> f64 { self * r }
    #[inline(always)]
    fn abs2(self) -> f64 { self * self }
    #[inline(always)]
    fn real(r: f64) -> f64 { r }
    #[inline(always)]
    fn re(self) -> f64 { self }
    #[inline(always)]
    fn rough(self) -> (f64, f64) { (self, 0.0) }
    #[inline(always)]
    fn rough_new(re: f64, _im: f64) -> Self { re }
}
impl RealNum for f64 {
    const TOL: f64 = EPS;
    fn div(self, o: f64) -> f64 { self / o }
    fn sqrt(self) -> f64 { f64::sqrt(self) }
    fn of(x: f64) -> f64 { x }
    fn f(self) -> f64 { self }
}
const LANES: usize = 8;
const BLOCK: usize = 128;
/// Compensated sums, LANES of them: high and low parts.
struct Sums { s: [f64; LANES], c: [f64; LANES] }
impl Sums {
    const NIL: Sums = Sums { s: [0.0; LANES], c: [0.0; LANES] };
    /// Adds a_i b_i, times `sign`; at most BLOCK of them. (Products first, then sums: two loops the compiler can vectorise.)
    #[inline(always)]
    fn take(&mut self, ah: &[f64], al: &[f64], bh: &[f64], bl: &[f64], sign: f64) {
        let n = ah.len().min(al.len()).min(bh.len()).min(bl.len()).min(BLOCK); let (ah, al, bh, bl) = (&ah[..n], &al[..n], &bh[..n], &bl[..n]); let mut p = [0.0; BLOCK]; let mut e = [0.0; BLOCK];
        { let (p, e) = (&mut p[..n], &mut e[..n]); for i in 0..n { let (x, y) = exact(ah[i], bh[i]); p[i] = x * sign; e[i] = (y + (ah[i] * bl[i] + al[i] * bh[i])) * sign; } }
        // (what is past the end is 0)
        let (mut s, mut c) = (self.s, self.c); for q in 0..n.div_ceil(LANES) { for i in 0..LANES { let j = q * LANES + i; let (t, f) = two_sum(s[i], p[j]); s[i] = t; c[i] += f + e[j]; } } self.s = s; self.c = c;
    }
    fn total(&self) -> Dd { let (mut h, mut l) = (self.s[0], self.c[0]); for i in 1..LANES { let (t, f) = two_sum(h, self.s[i]); h = t; l += f + self.c[i]; } Dd::of_dw(Dw::from_sum(h, l)) }
}
/// (s + c) += (ah + al) (x + xl), sums compensated but not renormalised.
#[inline(always)]
fn gather(ah: &[f64], al: &[f64], x: f64, xl: f64, s: &mut [f64], c: &mut [f64]) {
    let n = ah.len(); let (al, s, c) = (&al[..n], &mut s[..n], &mut c[..n]);
    for i in 0..n { let (p, e) = exact(ah[i], x); let (t, f) = two_sum(s[i], p); s[i] = t; c[i] += (f + e) + (ah[i] * xl + al[i] * x); }
}
impl Scalar for f64 {
    type W = Dd;
    type B<const L: usize> = Big<L>;
    fn dotw(ah: &[f64], al: &[f64], bh: &[f64], bl: &[f64]) -> Dd {
        let mut s = Sums::NIL; for (((ah, al), bh), bl) in ah.chunks(BLOCK).zip(al.chunks(BLOCK)).zip(bh.chunks(BLOCK)).zip(bl.chunks(BLOCK)) { s.take(ah, al, bh, bl, 1.0); } s.total()
    }
    fn product(ah: &[f64], al: &[f64], x: &[f64], xl: &[f64], y: &[f64], yl: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let n = y.len(); let (mut s, mut c) = (y.to_vec(), yl.to_vec()); c.resize(n, 0.0); if n == 0 { return (s, c); }
        for (((ah, al), &x), &xl) in ah.chunks_exact(n).zip(al.chunks_exact(n)).zip(x).zip(xl) { gather(ah, al, x, xl, &mut s, &mut c); } for (s, c) in s.iter_mut().zip(c.iter_mut()) { (*s, *c) = two_sum(*s, *c); } (s, c)
    }
    fn finite(self) -> bool { self.is_finite() }
    fn is_real(self) -> bool { true }
    fn new(re: f64, _im: f64) -> f64 { re }
    fn parts(self) -> (f64, f64) { (self, 0.0) }
}
impl C64 { pub fn new(re: f64, im: f64) -> C64 { C64 { re, im } } }
impl Num for C64 {
    type Real = f64;
    const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    #[inline(always)]
    fn add(self, o: C64) -> C64 { C64 { re: self.re + o.re, im: self.im + o.im } }
    #[inline(always)]
    fn sub(self, o: C64) -> C64 { C64 { re: self.re - o.re, im: self.im - o.im } }
    #[inline(always)]
    fn mul(self, o: C64) -> C64 { C64 { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re } }
    #[inline(always)]
    fn conj(self) -> C64 { C64 { re: self.re, im: -self.im } }
    #[inline(always)]
    fn scale(self, r: f64) -> C64 { C64 { re: self.re * r, im: self.im * r } }
    #[inline(always)]
    fn abs2(self) -> f64 { self.re * self.re + self.im * self.im }
    #[inline(always)]
    fn real(r: f64) -> C64 { C64 { re: r, im: 0.0 } }
    #[inline(always)]
    fn re(self) -> f64 { self.re }
    #[inline(always)]
    fn rough(self) -> (f64, f64) { (self.re, self.im) }
    #[inline(always)]
    fn rough_new(re: f64, im: f64) -> Self { C64 { re, im } }
}
impl Scalar for C64 {
    type W = Cdd;
    type B<const L: usize> = CBig<L>;
    fn dotw(ah: &[C64], al: &[C64], bh: &[C64], bl: &[C64]) -> Cdd {
        let (mut re, mut im) = (Sums::NIL, Sums::NIL); let apart = |v: &[C64], r: &mut [f64; BLOCK], i: &mut [f64; BLOCK]| { for ((v, r), i) in v.iter().zip(r.iter_mut()).zip(i.iter_mut()) { *r = v.re; *i = v.im; } }; let mut t = [[0.0; BLOCK]; 8];
        for (((ah, al), bh), bl) in ah.chunks(BLOCK).zip(al.chunks(BLOCK)).zip(bh.chunks(BLOCK)).zip(bl.chunks(BLOCK)) {
            let n = ah.len(); let [a, b, c, d, e, f, g, h] = &mut t; apart(ah, a, b); apart(al, c, d); apart(bh, e, f); apart(bl, g, h);
            re.take(&a[..n], c, e, g, 1.0); re.take(&b[..n], d, f, h, 1.0); im.take(&a[..n], c, f, h, 1.0); im.take(&b[..n], d, e, g, -1.0);
        }
        Cdd { re: re.total(), im: im.total() }
    }
    fn product(ah: &[C64], al: &[C64], x: &[C64], xl: &[C64], y: &[C64], yl: &[C64]) -> (Vec<C64>, Vec<C64>) {
        let n = y.len(); let re = |v: &[C64]| -> Vec<f64> { v.iter().map(|v| v.re).collect() }; let im = |v: &[C64]| -> Vec<f64> { v.iter().map(|v| v.im).collect() }; let (mut s, mut c, mut t, mut d) = (re(y), re(yl), im(y), im(yl)); c.resize(n, 0.0); d.resize(n, 0.0); if n == 0 { return (Vec::new(), Vec::new()); }
        for (((ah, al), &x), &xl) in ah.chunks_exact(n).zip(al.chunks_exact(n)).zip(x).zip(xl) {
            let (a, b, e, f) = (re(ah), re(al), im(ah), im(al)); gather(&a, &b, x.re, xl.re, &mut s, &mut c); gather(&e, &f, -x.im, -xl.im, &mut s, &mut c); gather(&a, &b, x.im, xl.im, &mut t, &mut d); gather(&e, &f, x.re, xl.re, &mut t, &mut d); }
        let mut hi = Vec::with_capacity(n); let mut lo = Vec::with_capacity(n); for i in 0..n { let ((a, b), (e, f)) = (two_sum(s[i], c[i]), two_sum(t[i], d[i])); hi.push(C64 { re: a, im: e }); lo.push(C64 { re: b, im: f }); } (hi, lo)
    }
    fn finite(self) -> bool { self.re.is_finite() && self.im.is_finite() }
    fn is_real(self) -> bool { self.im == 0.0 }
    fn new(re: f64, im: f64) -> C64 { C64 { re, im } }
    fn parts(self) -> (f64, f64) { (self.re, self.im) }
}
impl Num for Cdd {
    type Real = Dd;
    const ZERO: Cdd = Cdd { re: Dd::ZERO, im: Dd::ZERO };
    #[inline(never)]
    fn add(self, o: Cdd) -> Cdd { Cdd { re: self.re.add(o.re), im: self.im.add(o.im) } }
    #[inline(never)]
    fn sub(self, o: Cdd) -> Cdd { Cdd { re: self.re.sub(o.re), im: self.im.sub(o.im) } }
    #[inline(never)]
    fn mul(self, o: Cdd) -> Cdd { Cdd { re: self.re.mul(o.re).sub(self.im.mul(o.im)), im: self.re.mul(o.im).add(self.im.mul(o.re)) } }
    #[inline(always)]
    fn conj(self) -> Cdd { Cdd { re: self.re, im: self.im.neg() } }
    #[inline(never)]
    fn scale(self, r: Dd) -> Cdd { Cdd { re: self.re.mul(r), im: self.im.mul(r) } }
    #[inline(never)]
    fn abs2(self) -> Dd { self.re.mul(self.re).add(self.im.mul(self.im)) }
    #[inline(always)]
    fn real(r: Dd) -> Cdd { Cdd { re: r, im: Dd::ZERO } }
    #[inline(always)]
    fn re(self) -> Dd { self.re }
    #[inline(always)]
    fn rough(self) -> (f64, f64) { (self.re.hi, self.im.hi) }
    #[inline(always)]
    fn rough_new(re: f64, im: f64) -> Self { Cdd { re: Dd { hi: re, lo: 0.0 }, im: Dd { hi: im, lo: 0.0 } } }
}
impl Wide for Cdd {
    type S = C64;
    #[inline(always)]
    fn of_s(s: C64) -> Cdd { Cdd { re: Dd::of_s(s.re), im: Dd::of_s(s.im) } }
    #[inline(always)]
    fn join(hi: C64, lo: C64) -> Cdd { Cdd { re: Dd { hi: hi.re, lo: lo.re }, im: Dd { hi: hi.im, lo: lo.im } } }
    #[inline(always)]
    fn hi(self) -> C64 { C64 { re: self.re.hi, im: self.im.hi } }
    #[inline(always)]
    fn lo(self) -> C64 { C64 { re: self.re.lo, im: self.im.lo } }
    #[inline(never)]
    fn mul_s(self, s: C64) -> Cdd { Cdd { re: self.re.mul_f(s.re).sub(self.im.mul_f(s.im)), im: self.re.mul_f(s.im).add(self.im.mul_f(s.re)) } }
    #[inline(never)]
    fn mul_f(self, s: f64) -> Cdd { Cdd { re: self.re.mul_f(s), im: self.im.mul_f(s) } }
    #[inline(always)]
    fn add_v(self, o: Cdd) -> Cdd { Cdd { re: self.re.add_v(o.re), im: self.im.add_v(o.im) } }
    #[inline(always)]
    fn mul_v(self, o: Cdd) -> Cdd { Cdd { re: self.re.mul_v(o.re).add_v(self.im.mul_v(o.im).neg()), im: self.re.mul_v(o.im).add_v(self.im.mul_v(o.re)) } }
    #[inline(always)]
    fn mul_s_v(self, s: C64) -> Cdd { Cdd { re: self.re.mul_f_v(s.re).add_v(self.im.mul_f_v(s.im).neg()), im: self.re.mul_f_v(s.im).add_v(self.im.mul_f_v(s.re)) } }
    #[inline(always)]
    fn mul_f_v(self, s: f64) -> Cdd { Cdd { re: self.re.mul_f_v(s), im: self.im.mul_f_v(s) } }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn loop_forms_have_the_bits_of_the_module() {
        let mut s = 88172645463325252u64; let mut u = |k: u64| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; f64::from_bits((s & !(0x7ff << 52)) | (1023 - k / 2 + (s >> 20) % k) << 52) };
        let same = |a: Dd, b: Dd| assert_eq!((a.hi.to_bits(), (a.lo + 0.0).to_bits()), (b.hi.to_bits(), (b.lo + 0.0).to_bits()));
        for i in 0..400_000 {
            let k = [2, 60, 600][i % 3]; let mut d = || { let h = u(k); Dd::of_dw(Dw::from_sum(h, h * u(4) * 2f64.powi(-54))) }; let (a, mut b) = (d(), d()); if i % 5 == 0 { b = Dd { hi: -a.hi * (1.0 + (i % 7) as f64 * EPS), lo: b.lo.clamp(-a.hi.abs() * EPS / 4.0, a.hi.abs() * EPS / 4.0) }; }
            assert_eq!(exact(a.hi, b.hi), (Dd::from_prod(a.hi, b.hi).hi, Dd::from_prod(a.hi, b.hi).lo)); same(a.mul_v(b), a.mul(b)); same(a.mul_f_v(b.hi), a.mul_f(b.hi)); if a.hi + b.hi != 0.0 { same(a.add_v(b), a.add(b)); }
            let (p, q) = (Cdd { re: a, im: b }, Cdd { re: b, im: d() }); let (v, w) = (p.mul_v(q), p.mul(q)); same(v.re, w.re); same(v.im, w.im); let (v, w) = (p.mul_s_v(q.hi()), p.mul_s(q.hi())); same(v.re, w.re); same(v.im, w.im);
        }
    }
}
