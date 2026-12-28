//! Binary floating point with 64 L bits and 64-bit exponents, for the cases double-double can't hold: numbers beyond the range of doubles (L = 3) and nearly coincident nodes (L = 20).
//! Schoolbook operations, truncated: each has a relative error below 2^(2 - 64 L). Division and square root by Newton's iteration from a double.
use crate::num::{expo, ldexp, pow2, scale2, Cdd, Dd, Num, RealNum, Scalar, Wide};

/// (-1)^neg * 0.m * 2^e, m[L-1] the leading word with its top bit set; zero: all words, e and neg 0.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Big<const L: usize> { neg: bool, e: i64, m: [u64; L] }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CBig<const L: usize> { re: Big<L>, im: Big<L> }

impl<const L: usize> Big<L> {
    const NIL: Big<L> = Big { neg: false, e: 0, m: [0; L] };
    pub fn is_zero(&self) -> bool { self.m[L - 1] == 0 }
    pub fn neg(self) -> Self { if self.is_zero() { self } else { Big { neg: !self.neg, ..self } } }
    pub fn shl(self, e: i64) -> Self { if self.is_zero() { self } else { Big { e: self.e + e, ..self } } }
    /// floor(log2 |self|); very negative for 0
    pub fn log2(&self) -> i64 { if self.is_zero() { i64::MIN / 4 } else { self.e - 1 } }
    fn less(a: &[u64; L], b: &[u64; L]) -> bool { for i in (0..L).rev() { if a[i] != b[i] { return a[i] < b[i]; } } false }
    /// self as (double-double, exponent) with the leading part in [1/2, 1]
    #[inline(never)]
    pub fn head(self) -> (Dd, i64) { let z = Big { e: 0, ..self }; let hi = z.f(); (Dd { hi, lo: z.sub(Big::of(hi)).f() }, self.e) }
}
impl<const L: usize> Num for Big<L> {
    type Real = Big<L>;
    const ZERO: Self = Self::NIL;
    #[inline(never)]
    fn add(self, o: Self) -> Self {
        if self.is_zero() { return o; } if o.is_zero() { return self; }
        let (a, b) = if self.e > o.e || self.e == o.e && !Self::less(&self.m, &o.m) { (self, o) } else { (o, self) }; let d = a.e - b.e; if d > 64 * L as i64 + 1 { return a; }
        // b shifted right by d, with one guard word
        let (w, s) = (d as usize / 64, d as u32 % 64); let word = |i: usize| if i < L { b.m[i] } else { 0 };
        let get = |i: usize| -> u64 { let l = word(i); if s == 0 { l } else { l >> s | word(i + 1) << (64 - s) } }; let guard = if w == 0 { if s == 0 { 0 } else { b.m[0] << (64 - s) } } else { get(w - 1) };
        let mut m = a.m; let mut e = a.e;
        if a.neg == b.neg {
            let mut c = 0u64; for (i, x) in m.iter_mut().enumerate() { let t = *x as u128 + get(i + w) as u128 + c as u128; *x = t as u64; c = (t >> 64) as u64; }
            if c != 0 { for i in 0..L { m[i] = m[i] >> 1 | if i + 1 < L { m[i + 1] << 63 } else { 1 << 63 }; } e += 1; }
        } else {
            let (g, mut c) = 0u64.overflowing_sub(guard); for (i, x) in m.iter_mut().enumerate() { let (t, p) = x.overflowing_sub(get(i + w)); let (t, q) = t.overflowing_sub(c as u64); *x = t; c = p || q; }
            let mut top = L; while top > 0 && m[top - 1] == 0 { top -= 1; }
            if top == 0 { if g == 0 { return Self::NIL; } m[L - 1] = g << g.leading_zeros(); return Big { neg: a.neg, e: e - 64 * L as i64 - g.leading_zeros() as i64, m }; }
            let (w, s) = (L - top, m[top - 1].leading_zeros()); let old = m; let word = |i: usize| -> u64 { if i >= w + 1 { old[i - w - 1] } else if i == w { g } else { 0 } }; // word(i + 1) = old, shifted by w
            for (i, x) in m.iter_mut().enumerate() { *x = if s == 0 { word(i + 1) } else { word(i + 1) << s | word(i) >> (64 - s) }; } e -= 64 * w as i64 + s as i64;
        }
        Big { neg: a.neg, e, m }
    }
    fn sub(self, o: Self) -> Self { self.add(o.neg()) }
    #[inline(never)]
    fn mul(self, o: Self) -> Self {
        if self.is_zero() || o.is_zero() { return Self::NIL; } let mut lo = [0u64; L]; let mut hi = [0u64; L];
        for i in 0..L { let x = self.m[i] as u128; if x == 0 { continue; } let mut c = 0u128;
            for (l, &y) in lo[i..].iter_mut().zip(&o.m) { let t = x * y as u128 + *l as u128 + c; *l = t as u64; c = t >> 64; }
            for (l, &y) in hi.iter_mut().zip(&o.m[L - i..]) { let t = x * y as u128 + *l as u128 + c; *l = t as u64; c = t >> 64; }
            hi[i] = c as u64; }
        let mut e = self.e + o.e; if hi[L - 1] >> 63 == 0 { for i in (1..L).rev() { hi[i] = hi[i] << 1 | hi[i - 1] >> 63; } hi[0] = hi[0] << 1 | lo[L - 1] >> 63; e -= 1; }
        Big { neg: self.neg != o.neg, e, m: hi }
    }
    fn conj(self) -> Self { self }
    fn scale(self, r: Self) -> Self { self.mul(r) }
    fn abs2(self) -> Self { self.mul(self) }
    fn real(r: Self) -> Self { r }
    fn re(self) -> Self { self }
    fn rough(self) -> (f64, f64) { (self.f(), 0.0) }
    fn rough_new(re: f64, _im: f64) -> Self { Self::of(re) }
}
impl<const L: usize> RealNum for Big<L> {
    const TOL: f64 = f64::MIN_POSITIVE;
    // (not less: the Jacobi method compares squares in doubles)
    fn tol() -> f64 { pow2((60 - 64 * L as i64).max(-400)) }
    /// 0 for a zero divisor (the callers exclude it).
    #[inline(never)]
    fn div(self, o: Self) -> Self {
        if o.is_zero() { return Self::NIL; } let d = Big { e: 0, neg: false, ..o }; let one = Self::of(1.0); let mut y = Self::of(1.0 / d.f());
        let mut bits = 50; while bits < 64 * L { y = y.add(y.mul(one.sub(d.mul(y)))); bits *= 2; }
        let a = Big { e: 0, ..self }; if self.is_zero() { return a; } let q = a.mul(y); let q = q.add(y.mul(a.sub(d.mul(q)))); Big { neg: self.neg != o.neg, e: q.e + self.e - o.e, m: q.m }
    }
    /// 0 for negative numbers.
    #[inline(never)]
    fn sqrt(self) -> Self {
        if self.is_zero() || self.neg { return Self::NIL; } let odd = self.e.rem_euclid(2); let a = Big { e: odd, ..self }; let one = Self::of(1.0); let mut y = Self::of(1.0 / a.f().sqrt());
        let mut bits = 48; while bits < 64 * L { y = y.add(y.mul(one.sub(a.mul(y.mul(y)))).shl(-1)); bits *= 2; }
        let r = a.mul(y); r.add(y.mul(a.sub(r.mul(r))).shl(-1)).shl((self.e - odd) / 2)
    }
    /// 0 for NaN and infinity (the callers exclude them).
    #[inline(never)]
    fn of(x: f64) -> Self { if x == 0.0 || !x.is_finite() { return Self::NIL; } let e = expo(x); let v = ldexp(x.abs(), 52 - e) as u64; let mut m = [0; L]; m[L - 1] = v << 11; Big { neg: x < 0.0, e: e + 1, m } }
    /// The nearest double, ties to even; infinite beyond the range.
    #[inline(never)]
    fn f(self) -> f64 {
        if self.is_zero() { return 0.0; } let bits = (self.e + 1074).min(53); let s = if self.neg { -1.0 } else { 1.0 }; if self.e > 1024 { return s * f64::INFINITY; } if bits < 0 { return s * 0.0; }
        let t = self.m[L - 1]; let cut = 64 - bits as u32; let (q, r) = if cut == 64 { (0, t) } else { (t >> cut, t << bits) }; let half = 1u64 << 63; let more = self.m[..L - 1].iter().any(|v| *v != 0);
        let q = q + (r > half || r == half && (more || q & 1 == 1)) as u64; s * ldexp(q as f64, self.e - bits)
    }
}
impl<const L: usize> Num for CBig<L> {
    type Real = Big<L>;
    const ZERO: Self = CBig { re: Big::NIL, im: Big::NIL };
    #[inline(never)]
    fn add(self, o: Self) -> Self { CBig { re: self.re.add(o.re), im: self.im.add(o.im) } }
    fn sub(self, o: Self) -> Self { CBig { re: self.re.sub(o.re), im: self.im.sub(o.im) } }
    #[inline(never)]
    fn mul(self, o: Self) -> Self { CBig { re: self.re.mul(o.re).sub(self.im.mul(o.im)), im: self.re.mul(o.im).add(self.im.mul(o.re)) } }
    fn conj(self) -> Self { CBig { re: self.re, im: self.im.neg() } }
    fn scale(self, r: Big<L>) -> Self { CBig { re: self.re.mul(r), im: self.im.mul(r) } }
    fn abs2(self) -> Big<L> { self.re.mul(self.re).add(self.im.mul(self.im)) }
    fn real(r: Big<L>) -> Self { CBig { re: r, im: Big::NIL } }
    fn re(self) -> Big<L> { self.re }
    fn rough(self) -> (f64, f64) { (self.re.f(), self.im.f()) }
    fn rough_new(re: f64, im: f64) -> Self { CBig { re: Big::of(re), im: Big::of(im) } }
}

/// A number type that contains the double-double scalars `W`.
pub trait Lift<W: Wide>: Num {
    /// the cost of an operation, in double-double operations
    const OPS: usize;
    fn lift(w: W) -> Self;
    fn lift_real(d: Dd) -> Self::Real;
    /// times 2^e
    fn shl(self, e: i64) -> Self;
    /// (v, e) with self = v 2^e nearly; v in the middle of the range, or e = 0
    fn head(self) -> (W, i64);
    fn ok(self) -> bool;
}
impl Lift<Dd> for Dd { const OPS: usize = 1; #[inline(always)] fn lift(w: Dd) -> Dd { w } #[inline(always)] fn lift_real(d: Dd) -> Dd { d } #[inline(always)] fn shl(self, e: i64) -> Dd { scale2(self, e) } fn head(self) -> (Dd, i64) { (self, 0) } fn ok(self) -> bool { self.hi.is_finite() && self.lo.is_finite() } }
impl Lift<Cdd> for Cdd { const OPS: usize = 4; #[inline(always)] fn lift(w: Cdd) -> Cdd { w } #[inline(always)] fn lift_real(d: Dd) -> Dd { d } #[inline(always)] fn shl(self, e: i64) -> Cdd { scale2(self, e) } fn head(self) -> (Cdd, i64) { (self, 0) } fn ok(self) -> bool { self.re.ok() && self.im.ok() } }
impl<const L: usize> Lift<Dd> for Big<L> { const OPS: usize = 4 + L * L / 8; fn lift(w: Dd) -> Self { Big::of(w.hi).add(Big::of(w.lo)) } fn lift_real(d: Dd) -> Self { Self::lift(d) } fn shl(self, e: i64) -> Self { Big::shl(self, e) } fn head(self) -> (Dd, i64) { Big::head(self) } fn ok(self) -> bool { true } }
impl<const L: usize> Lift<Cdd> for CBig<L> {
    const OPS: usize = 4 * (4 + L * L / 8);
    fn lift(w: Cdd) -> Self { CBig { re: Big::lift(w.re), im: Big::lift(w.im) } } fn lift_real(d: Dd) -> Big<L> { Big::lift(d) } fn shl(self, e: i64) -> Self { CBig { re: self.re.shl(e), im: self.im.shl(e) } }
    fn head(self) -> (Cdd, i64) { if self == Self::ZERO { return (Cdd::ZERO, 0); } let e = self.re.log2().max(self.im.log2()) + 1; (Cdd { re: { let (v, k) = self.re.head(); v.pow2(k - e) }, im: { let (v, k) = self.im.head(); v.pow2(k - e) } }, e) } fn ok(self) -> bool { true }
}
/// The scalar x in a wider type.
pub(crate) fn up<S: Scalar, T: Lift<S::W>>(x: S) -> T { T::lift(S::W::of_s(x)) }
/// The nearest scalar to v 2^e.
pub(crate) fn down<W: Wide, T: Lift<W>>(v: T, e: i64) -> W::S { let (v, k) = v.head(); scale2(v, k + e).hi() }
/// log2 of v 2^e for v >= 0; -infinity for 0
pub(crate) fn lg(v: f64, e: i64) -> f64 { if v == f64::INFINITY { v } else { v.log2() + e as f64 } }

#[cfg(test)]
mod tests {
    use super::*;
    struct R(u64); impl R { fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0.wrapping_mul(0x2545F4914F6CDD1D) } fn f(&mut self) -> f64 { let e = (self.next() % 120) as i64 - 60; (self.next() as i64 as f64) * pow2(e - 63) } }
    /// Ring identities, inverses and roots to the last bits; conversion to doubles exact on doubles, and rounded as the hardware does.
    fn laws<const L: usize>() {
        let mut r = R(77 + L as u64); let tiny = |a: Big<L>, b: Big<L>| { let d = a.sub(b); d.is_zero() || d.log2() <= a.log2().max(b.log2()) - 64 * L as i64 + 6 };
        for _ in 0..3000 { let (a, b, c, d) = (r.f(), r.f(), r.f(), r.f()); let (x, y, z) = (Big::<L>::of(a), Big::of(b), Big::of(c)); assert_eq!(x.f(), a); if L > 3 { assert_eq!(x.add(y).sub(y), x); }
            assert_eq!(x.mul(y).f(), a * b); assert_eq!(Big::<L>::of(a).add(Big::of(b)).f(), a + b); assert_eq!(x.div(y).f(), a / b); assert_eq!(y.abs2().sqrt(), Big::of(b.abs()));
            let t = Big::<L>::of(d).div(z); assert!(tiny(x.div(y).mul(y), x)); let d = x.add(t).mul(y).sub(x.mul(y)).sub(t.mul(y)); assert!(d.is_zero() || d.log2() <= x.log2().max(t.log2()) + y.log2() - 64 * L as i64 + 6); let s = t.abs2().sqrt(); assert!(tiny(s, if t.neg { t.neg() } else { t }));
            let (p, q) = (x.div(z), y.div(Big::of(3.0))); assert!(p.add(q).sub(p).sub(q).log2() <= p.log2().max(q.log2()) - 64 * L as i64 + 3); assert_eq!(p.sub(p), Big::NIL);
            let near = p.add(p.shl(-70)); assert_eq!(near.sub(p).shl(70).f(), p.f()); assert_eq!(Big::<L>::of(a * pow2(-1040)).f(), a * pow2(-1040)); assert_eq!(x.shl(-1040).f(), a * pow2(-1040)); assert_eq!(x.shl(-1074).f(), a * pow2(-1074)); }
        assert_eq!(Big::<L>::of(1.5).shl(5000).f(), f64::INFINITY); assert_eq!(Big::<L>::of(1.5).shl(-5000).f(), 0.0);
    }
    #[test]
    fn three_and_twenty_words() { laws::<3>(); laws::<20>(); }
}
