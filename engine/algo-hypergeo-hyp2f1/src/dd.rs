//! `Dd`: a double-double midpoint with an upper bound for its error, so that
//! every value computed is an enclosure [h + l - e, h + l + e].
//!
//! The midpoint's sum, product and quotient are those of the double-word
//! module `shared/dd.rs` (`Dw`), copied unchanged: its algorithms and sources
//! are named there and in PROVENANCE.md. Relative errors, u = 2^-53: below
//! 3u^2 + 13u^3 (sum), 7u^2 (product), 9.8u^2 (quotient). `U` = 2^-101 = 32u^2
//! covers all three. They hold for operands with h = RN(h + l), which every
//! result here is, and away from the ends of the range: `LOW` and `HIGH`.
//! Overflow or NaN anywhere makes the bound infinite or NaN; every test on a
//! bound is written so that a NaN fails it.

use crate::shared_dd::Dw;
use crate::tables::*;

#[derive(Clone, Copy, Debug)]
pub struct Dd {
    pub h: f64,
    pub l: f64,
    pub e: f64,
}

/// 2^-101
const U: f64 = 3.944304526105059e-31;
/// Covers the rounding of the bounds themselves (a few additions and products).
const UP: f64 = 1.0 + 1e-14;
/// Results below this may lose bits, and their bounds may lose everything, to
/// underflow; then `ETA` is added, unless an operand is exactly 0 (SPEC.md,
/// "Underflow in double-double"). Far above 2^-969, where `Dw`'s products and
/// quotients begin to miss their bounds without a sign of it.
const LOW: f64 = 1e-270;
/// 2^1021: from here on a product or quotient has no bound, because `Dw` gives
/// the plain product or quotient of the high parts, finite but with an error
/// of u, where only one of its own steps overflows.
const HIGH: f64 = 2.247116418577895e307;
const ETA: f64 = 1e-300;
/// The least double: covers a bound's own underflow.
const TINY: f64 = 5e-324;

impl Dd {
    pub const ZERO: Dd = Dd { h: 0.0, l: 0.0, e: 0.0 };
    pub const ONE: Dd = Dd { h: 1.0, l: 0.0, e: 0.0 };
    #[inline]
    pub fn exact(x: f64) -> Dd {
        Dd { h: x, l: 0.0, e: 0.0 }
    }
    /// A table entry: a correctly rounded pair.
    #[inline]
    fn tab(t: (f64, f64)) -> Dd {
        Dd { h: t.0, l: t.1, e: t.0.abs() * U }
    }
    pub fn pi() -> Dd {
        Dd::tab(PI)
    }
    #[inline]
    fn dw(self) -> Dw {
        Dw::new(self.h, self.l)
    }
    /// (h, l) times a power of 2. Where l loses bits it can end at half an ulp
    /// of h: `from_sum`, exact, makes h the rounded sum again.
    #[inline]
    fn scaled(self, f: f64) -> Dw {
        Dw::from_sum(self.h * f, self.l * f)
    }
    #[inline]
    fn done(z: Dw, e: f64) -> Dd {
        let (h, l) = (z.hi, z.lo);
        if h == 0.0 && e == 0.0 {
            return Dd::ZERO; // (exactly 0 is +0, also from factors of unlike signs)
        }
        // (an infinite or NaN midpoint: h - h is NaN, and so is the bound)
        Dd { h, l, e: (e + h.abs() * U) * UP + (h - h) }
    }
    /// Exactly 0: a midpoint 0 with a bound is not. (h = 0 implies l = 0.)
    #[inline]
    pub fn is_zero(self) -> bool {
        self.h == 0.0 && self.e == 0.0
    }
    #[inline]
    pub fn neg(self) -> Dd {
        Dd { h: -self.h, l: -self.l, e: self.e }
    }
    #[inline]
    pub fn add(self, o: Dd) -> Dd {
        Dd::done(self.dw().add(o.dw()), self.e + o.e)
    }
    #[inline]
    pub fn sub(self, o: Dd) -> Dd {
        self.add(o.neg())
    }
    /// The bound: SPEC.md, "Underflow in double-double".
    #[inline]
    pub fn mul(self, o: Dd) -> Dd {
        let z = self.dw().mul(o.dw());
        // |x| e_y + |y| e_x + e_x e_y
        let mut e = self.h.abs() * o.e + o.h.abs() * self.e + self.e * o.e;
        if z.hi.abs() < LOW && !self.is_zero() && !o.is_zero() {
            e += ETA;
        }
        if z.hi.abs() >= HIGH {
            e = f64::INFINITY;
        }
        Dd::done(z, e)
    }
    /// The bound as for `mul`. None if the divisor may be 0.
    #[inline]
    pub fn div(self, o: Dd) -> Option<Dd> {
        // a lower bound for the divisor's modulus
        let low = o.h.abs() * (1.0 - 1e-15) - o.e;
        if !(low > 0.0) {
            return None;
        }
        let mut z = self.dw().div(o.dw());
        let mut e = (self.e + z.hi.abs() * o.e) / low;
        if !self.is_zero() && (z.hi.abs() < LOW || self.h.abs() < LOW) {
            // (what underflows: a few 2^-1074, those of the bound over |o|)
            e += ETA + ETA / low;
        }
        if z.hi.abs() < LOW {
            // (the module's quotient can end with h != RN(h + l) there)
            z = Dw::from_sum(z.hi, z.lo);
        }
        if z.hi.abs() >= HIGH {
            e = f64::INFINITY;
        }
        Some(Dd::done(z, e))
    }
    /// times 2^k for a small |k| (exact away from underflow).
    pub fn half(self) -> Dd {
        let eta = if !self.is_zero() && self.h.abs() < LOW { ETA } else { 0.0 };
        // (the bound's own half may round down, and l's be inexact)
        let tiny = if self.e == 0.0 && self.l == 0.0 { 0.0 } else { TINY };
        // (UP: beside a normal e the least double would round away)
        let z = self.scaled(0.5);
        Dd { h: z.hi, l: z.lo, e: (self.e * 0.5 + tiny + eta) * UP }
    }
    #[inline]
    pub fn widen(self, by: f64) -> Dd {
        Dd { e: (self.e + by) * UP, ..self }
    }
    #[inline]
    pub fn up(self) -> f64 {
        (self.h.abs() + self.e) * UP
    }

    /// e^x: x = k log 2 + j/32 + r, |r| <= 1/64, and Taylor's polynomial of
    /// degree 14 (remainder at most |r|^15/15! e^|r| < 2^-130). None for
    /// |x| > 690 or a wide x.
    pub fn exp(self) -> Option<Dd> {
        if !(self.h.abs() <= 690.0 && self.e < 1e-3) {
            return None;
        }
        let k = (self.h / LN2.0).round();
        let r = self.sub(Dd::tab(LN2).mul(Dd::exact(k)));
        let j = (r.h * 32.0).round();
        let r = r.sub(Dd::exact(j / 32.0));
        let mut s = Dd::tab(INV_FACT[14]);
        for n in (0..14).rev() {
            s = s.mul(r).add(Dd::tab(INV_FACT[n]));
        }
        let i = (j as i64 + 12).clamp(0, 24) as usize;
        let s = s.widen(1e-38).mul(Dd::tab(EXP_TAB[i]));
        // times 2^k, |k| <= 996: exact on h and l (|x| <= 690 keeps the result above 1e-300)
        let f = f64::from_bits(((1023 + k as i64) as u64) << 52);
        let z = s.scaled(f);
        Some(Dd { h: z.hi, l: z.lo, e: s.e * f + 1e-320 })
    }

    /// (sin x, cos x): x = k pi/2 + r, |r| < 0.8, Taylor to degrees 27 and
    /// 28 (remainders at most |r|^29/29! < |r| 2^-108 and |r|^30/30! < 2^-115).
    pub fn sincos(self) -> Option<(Dd, Dd)> {
        if !(self.h.abs() <= 1e9 && self.e < 1e-3) {
            return None;
        }
        let k = (self.h / PIO2.0).round();
        let r = if k == 0.0 { self } else { self.sub(Dd::tab(PIO2).mul(Dd::exact(k))) };
        let r2 = r.mul(r).neg();
        let (mut s, mut c) = (Dd::tab(INV_FACT[27]), Dd::tab(INV_FACT[28]));
        for n in (0..13).rev() {
            s = s.mul(r2).add(Dd::tab(INV_FACT[2 * n + 1]));
        }
        for n in (0..14).rev() {
            c = c.mul(r2).add(Dd::tab(INV_FACT[2 * n]));
        }
        let (s, c) = (s.widen(1e-32).mul(r), c.widen(1e-34));
        Some(match (k as i64).rem_euclid(4) {
            0 => (s, c),
            1 => (c, s.neg()),
            2 => (s.neg(), c.neg()),
            _ => (c.neg(), s),
        })
    }

    /// log x for x certainly positive: a double y near log x, then
    /// log x = y + log(1 + d), d = x e^-y - 1 measured, and the series to d^3.
    pub fn ln(self) -> Option<Dd> {
        if !(self.h > 1e-290 && self.h < 1e290 && self.e < 1e-3 * self.h) {
            return None;
        }
        self.ln_from(ln_first(self.h))
    }

    /// log x from any double y within 0.01 of it.
    fn ln_from(self, y: f64) -> Option<Dd> {
        let d = self.mul(Dd::exact(-y).exp()?).sub(Dd::ONE);
        let u = d.up();
        if !(u < 1e-2) {
            return None;
        }
        let third = Dd::tab((1.0 / 3.0, 1.850371707708594e-17));
        let s = Dd::ONE.sub(d.mul(Dd::exact(0.5).sub(d.mul(third)))).mul(d);
        // |log(1+d) - (d - d^2/2 + d^3/3)| <= d^4 / (4 (1 - |d|)) <= d^4
        Some(s.widen(u * u * u * u + TINY).add(Dd::exact(y)))
    }

    /// The angle of x + iy in (-pi, pi), y not exactly 0 or x > 0: a double t
    /// near it, then the measured rest d = tan(angle - t).
    pub fn atan2(y: Dd, x: Dd) -> Option<Dd> {
        let t = atan2_first(y.h, x.h);
        if !t.is_finite() {
            return None;
        }
        Dd::atan2_from(y, x, t)
    }

    /// The angle from any double t within 0.001 of it.
    fn atan2_from(y: Dd, x: Dd, t: f64) -> Option<Dd> {
        let (s, c) = Dd::exact(t).sincos()?;
        let m = 1.0 / x.h.abs().max(y.h.abs());
        if !(m.is_finite() && m > 1e-290) {
            return None;
        }
        let m = Dd::exact(m);
        let (x, y) = (x.mul(m), y.mul(m));
        let den = x.mul(c).add(y.mul(s));
        if !(den.h > 0.5) {
            return None; // (cos of the rest is about 1 and |x + iy| >= 1)
        }
        let d = y.mul(c).sub(x.mul(s)).div(den)?;
        let u = d.up();
        if !(u < 1e-3) {
            return None;
        }
        // |atan d - d + d^3/3| <= |d|^5 / 5
        let third = Dd::tab((1.0 / 3.0, 1.850371707708594e-17));
        Some(d.sub(d.mul(d).mul(d).mul(third)).widen(u * u * u * u * u + TINY).add(Dd::exact(t)))
    }

    /// x + n >= 25 for the smallest n >= 0, and x (x+1) ... (x+n-1).
    fn shift(self) -> Option<(Dd, usize)> {
        if !(self.h - self.e > 0.0 && self.h < 1e280) {
            return None;
        }
        Some((self, if self.h >= 26.0 { 0 } else { (26.0 - self.h).ceil() as usize }))
    }

    /// (L, P) with Gamma(x) = e^L / P for x certainly positive.
    pub fn gamma_parts(self) -> Option<(Dd, Dd)> {
        let (x, n) = self.shift()?;
        let mut p = Dd::ONE;
        for j in 0..n {
            p = p.mul(x.add(Dd::exact(j as f64)));
        }
        let z = x.add(Dd::exact(n as f64));
        let zi = Dd::ONE.div(z)?;
        let s = asymptotic(&STIRLING, STIRLING.len() - 1, zi).mul(zi);
        let l = z.sub(Dd::exact(0.5)).mul(z.ln()?).sub(z).add(Dd::tab(HALF_LN_2PI)).add(s);
        Some((l, p))
    }

    /// psi(x) for x certainly positive.
    pub fn digamma(self) -> Option<Dd> {
        let (x, n) = self.shift()?;
        let mut a = Dd::ZERO;
        for j in 0..n {
            a = a.add(Dd::ONE.div(x.add(Dd::exact(j as f64)))?);
        }
        let z = x.add(Dd::exact(n as f64));
        let zi = Dd::ONE.div(z)?;
        let s = asymptotic(&PSI_ASY, PSI_ASY.len() - 1, zi).mul(zi.mul(zi));
        Some(z.ln()?.sub(zi.half()).sub(s).sub(a))
    }
}

/// sum_(k<n) t_k y^(2k) for the asymptotic series of log Gamma and psi at
/// 1/y > 0, 0 < n < t.len(): the rest is at most the term t_n y^(2n) in
/// modulus (DLMF 5.11(ii)), and is enclosed.
fn asymptotic(t: &[(f64, f64)], n: usize, y: Dd) -> Dd {
    let w = y.mul(y);
    let mut s = Dd::tab(t[n - 1]);
    for k in (0..n - 1).rev() {
        s = s.mul(w).add(Dd::tab(t[k]));
    }
    let mut r = t[n].0.abs() * UP;
    for _ in 0..n {
        r = r * w.up() * UP + TINY;
    }
    s.widen(r)
}

/// log x to about 1e-16 (an approximation: its error is measured by `ln`),
/// with +, -, *, / only, so that it is the same on every machine.
fn ln_first(x: f64) -> f64 {
    let b = x.to_bits();
    let mut k = ((b >> 52) & 0x7ff) as i64 - 1023;
    let mut m = f64::from_bits((b & ((1 << 52) - 1)) | (1023 << 52));
    if m > 1.4142135623730951 {
        m *= 0.5;
        k += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let w = t * t;
    let mut s = 0.0;
    for n in (0..12).rev() {
        s = s * w + 1.0 / (2 * n + 1) as f64;
    }
    k as f64 * LN2.0 + 2.0 * t * s
}

fn atan2_first(y: f64, x: f64) -> f64 {
    let (ax, ay) = (x.abs(), y.abs());
    let flip = ay > ax;
    let t = if flip { ax / ay } else { ay / ax };
    let j = (t * 8.0).round();
    let c = j / 8.0;
    let u = (t - c) / (1.0 + t * c);
    let w = u * u;
    let mut s = 0.0;
    for n in (0..8).rev() {
        s = 1.0 / (2 * n + 1) as f64 - w * s;
    }
    let mut a = ATAN_TAB[(j as usize).min(8)] + u * s;
    if flip {
        a = PIO2.0 - a;
    }
    if x < 0.0 {
        a = PI.0 - a;
    }
    if y < 0.0 { -a } else { a }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::{Bound, Cx, Fld, Re};
    use crate::shared_dd::two_sum;
    use sagebrush_ball::Ball;

    const P: u64 = 400;
    fn b(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }
    /// h + l + k e for k in -1..=1, exactly.
    fn at(x: Dd, k: f64) -> Ball {
        const E: u64 = 5000;
        b(x.h).add(&b(x.l), E).add(&b(x.e).mul(&b(k), E), E)
    }
    /// Is the enclosure y (of the ball) inside that of r, to 2^-300?
    fn inside(y: &Ball, r: Dd) -> bool {
        const E: u64 = 5000;
        if !r.e.is_finite() {
            return true; // (overflow: no claim)
        }
        let d = y.sub(&at(r, 0.0), E).abs().sub(&b(r.e), E);
        !d.is_positive()
    }
    struct Rng(u64);
    impl Rng {
        fn u(&mut self) -> f64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 >> 11) as f64 / (1u64 << 53) as f64
        }
        /// An operand: often tiny, or a midpoint 0 with a bound.
        fn dd(&mut self) -> Dd {
            let size = |r: &mut Rng, lo: f64, hi: f64| 10f64.powf(lo + (hi - lo) * r.u());
            let s = if self.u() < 0.5 { -1.0 } else { 1.0 };
            let h = s * match (self.u() * 4.0) as u32 {
                0 => size(self, -322.0, -260.0),
                1 => size(self, -170.0, -120.0),
                2 => size(self, -20.0, 20.0),
                _ => size(self, 20.0, 150.0),
            };
            let (h, l) = two_sum(h, h * 1e-17 * (self.u() - 0.5));
            let tiny = size(self, -323.0, -290.0);
            match (self.u() * 6.0) as u32 {
                0 => Dd { h: 0.0, l: 0.0, e: tiny },
                5 => Dd { h, l: if h.abs() > 1e-290 { 15e-324 } else { 0.0 }, e: 0.0 },
                1 => Dd { h, l, e: 0.0 },
                2 => Dd { h, l, e: tiny },
                3 => Dd { h, l, e: h.abs() * 1e-30 },
                _ => Dd { h, l, e: h.abs() * 1e-3 },
            }
        }
    }

    #[test]
    fn field_operations_enclose_with_underflow() {
        let mut r = Rng(5);
        for _ in 0..20000 {
            let (x, y) = (r.dd(), r.dd());
            // the corners of the two enclosures and their midpoints
            for (i, j) in [(0.0, 0.0), (1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let (p, q) = (at(x, i), at(y, j));
                assert!(inside(&p.mul(&q, 9000), x.mul(y)), "{x:?} * {y:?}");
                assert!(inside(&p.add(&q, 9000), x.add(y)), "{x:?} + {y:?}");
                assert!(inside(&p.mul_2exp(-1), x.half()), "{x:?} / 2");
                if let Some(z) = x.div(y) {
                    assert!(inside(&p.div(&q, P).unwrap(), z), "{x:?} / {y:?}");
                }
                assert!(inside(&p.add(&q.abs().mul(&b(0.75), 9000), 9000), Re::widen(&x, &y, 0.75)), "{x:?} widened by {y:?}");
            }
        }
        // the cases of the first review
        for (z, zero) in [
            (Dd { h: 0.0, l: 0.0, e: 1e-300 }.div(Dd::exact(-3.02e50)).unwrap(), false),
            (Dd::exact(-1e-30).mul(Dd { h: 0.0, l: 0.0, e: 1e-300 }), false),
            (Dd { h: 0.0, l: 0.0, e: 5e-324 }.half(), false),
            (Dd::exact(-1e-30).mul(Dd::ZERO), true),
            (Dd::ZERO.div(Dd::exact(3.0)).unwrap(), true),
        ] {
            assert_eq!(z.is_zero(), zero, "{z:?}");
        }
    }

    /// Nearly opposite operands: the sum's low parts decide.
    #[test]
    fn add_with_cancellation() {
        let mut r = Rng(9);
        for i in 0..40000 {
            let h = 1.0 + r.u();
            let (h, l) = two_sum(h, h * 1.1e-16 * (r.u() - 0.5));
            let g = -h * (1.0 + 10f64.powf(-16.0 * r.u()) * (r.u() - 0.5));
            let (g, k) = two_sum(g, g * 1.1e-16 * (r.u() - 0.5));
            let (x, y) = (Dd { h, l, e: 0.0 }, Dd { h: g, l: k, e: if i % 2 == 0 { 0.0 } else { 1e-40 } });
            assert!(inside(&at(x, 0.0).add(&at(y, 1.0), 9000), x.add(y)), "{x:?} + {y:?}");
        }
    }

    /// `Dw`'s bounds are for operands with h = RN(h + l). Its quotient below
    /// 2^-968 and a halved l among the subnormals can break that.
    #[test]
    fn every_result_is_a_double_word_number() {
        let mut r = Rng(10);
        let good = |x: Dd| !x.e.is_finite() || x.h + x.l == x.h;
        for i in 0..60000 {
            let (x, y) = (r.dd(), r.dd());
            assert!(good(x.add(y)) && good(x.mul(y)) && good(x.half()), "{x:?} {y:?}");
            assert!(x.div(y).map_or(true, good), "{x:?} / {y:?}");
            // a tiny quotient by a large divisor
            let (h, l) = two_sum(1.0 + r.u(), 1.1e-16 * (r.u() - 0.5));
            let (g, k) = two_sum((1.0 + r.u()) * 1e285, 1e269 * (r.u() - 0.5));
            let s = 2f64.powi(-(i % 90));
            let (x, y) = (Dd { h: h * s, l: l * s, e: 0.0 }, Dd { h: g, l: k, e: 0.0 });
            let z = x.div(y).unwrap();
            assert!(good(z) && inside(&at(x, 0.0).div(&at(y, 0.0), 2000).unwrap(), z), "{x:?} / {y:?}");
            // l one step below half an ulp of an odd h, both multiples of 2^-1074
            let x = Dd { h: f64::from_bits((12 << 52) + 2 * (i as u64) + 1), l: f64::from_bits((1 << 10) - 1), e: 0.0 };
            assert!(good(x) && good(x.half()), "{x:?} / 2");
        }
    }

    /// Next to the largest double a step can overflow where the result does not.
    #[test]
    fn products_and_quotients_next_to_overflow() {
        let mut r = Rng(11);
        let mut finite = 0;
        for i in 0..60000 {
            let (h, l) = two_sum(1.0 + r.u(), 1.1e-16 * r.u());
            let s = 2f64.powi(i % 1000);
            let x = Dd { h: h * s, l: l * s, e: 0.0 };
            let top = f64::MAX * if i % 4 == 0 { 0.0625 * (1.0 + r.u()) } else { 1.0 - 1e-15 * r.u() };
            let g = top / x.h;
            let y = Dd { h: g, l: g * 1.1e-16 * 0.45, e: 0.0 };
            let z = x.mul(y);
            finite += z.e.is_finite() as u32;
            assert!(inside(&at(x, 0.0).mul(&at(y, 0.0), 9000), z), "{x:?} * {y:?} = {z:?}");
            // top / (1/x.h), the quotient about top x.h: x between 1 and 2
            let y = Dd { h, l: -l, e: 0.0 };
            let x = Dd { h: top * (0.5 * h), l: top * 2.4e-17, e: 0.0 };
            let y = Dd { h: 0.5 * y.h, l: 0.5 * y.l, e: 0.0 };
            if let Some(z) = x.div(y) {
                assert!(inside(&at(x, 0.0).div(&at(y, 0.0), 2000).unwrap(), z), "{x:?} / {y:?} = {z:?}");
            }
        }
        assert!(finite > 1000, "{finite}");
    }

    /// An odd l loses 2^-1075 when halved, also where the bound is so large
    /// that adding the least double to it changes nothing.
    #[test]
    fn half_with_a_large_bound() {
        let mut r = Rng(8);
        // the two examples of the reviews of the second version, and more
        let mut v = vec![
            Dd { h: 3.16627262956175e-294, l: -2.0309338922351e-310, e: 5.231753736266373e-265 },
            Dd { h: 1.3326369260989202e-15, l: 2.5e-323, e: 1.3326369260989203e-18 },
        ];
        for i in 0..4000 {
            let l = (2 * (r.u() * 1000.0) as u64 + 1) as f64 * 5e-324;
            let e = 10f64.powf(-323.0 + 310.0 * r.u());
            let h = if i % 2 == 0 { 1e-300 } else { 1.0 } * (1.0 + r.u());
            v.push(Dd { h, l: if i % 3 == 0 { -l } else { l }, e });
        }
        for x in v {
            for k in [-1.0, 1.0] {
                assert!(inside(&at(x, k).mul_2exp(-1), x.half()), "{x:?} / 2");
            }
        }
    }

    #[test]
    fn functions_enclose() {
        let mut r = Rng(6);
        for _ in 0..800 {
            let (h, l) = two_sum(40.0 * r.u() - 20.0, 1e-17 * r.u());
            let x = Dd { h, l, e: 1e-25 * r.u() };
            let m = at(x, 0.0);
            assert!(inside(&m.exp(P).unwrap(), x.exp().unwrap()), "{x:?}");
            let (s, c) = x.sincos().unwrap();
            assert!(inside(&m.sin(P).unwrap(), s) && inside(&m.cos(P).unwrap(), c), "{x:?} {s:?} {c:?}");
            let (h, l) = two_sum(x.h.abs() + 1e-3, x.l);
            let y = Dd { h, l, ..x };
            let m = at(y, 0.0);
            assert!(inside(&m.log(P).unwrap(), y.ln().unwrap()), "{y:?}");
            assert!(inside(&sagebrush_ball::digamma(&m, P).unwrap(), y.digamma().unwrap()), "{y:?} {:?}", y.digamma());
            let (l, p) = y.gamma_parts().unwrap();
            let lg = l.sub(p.ln().unwrap());
            assert!(inside(&sagebrush_ball::lgamma(&m, P).unwrap(), lg), "{y:?}");
            // tight as well: the operand's error times psi, and 95 bits
            assert!(lg.e < (1e-28 + y.e * (2.0 + 1.0 / y.h)) * (30.0 + l.h.abs()), "{y:?} {lg:?}");
        }
    }

    /// e^x near the lowest x taken: scaling by 2^k drops bits of l, and the
    /// scaled bound underflows to 0 without the term added for it.
    #[test]
    fn exp_next_to_underflow() {
        for i in 0..3000 {
            let x = -690.0 + i as f64 / 1024.0;
            assert!(inside(&b(x).exp(P).unwrap(), Dd::exact(x).exp().unwrap()), "{x}");
        }
    }

    /// The remainders alone decide: started far off, they are not hidden by U.
    #[test]
    fn remainders_are_enclosed() {
        for i in 0..200 {
            let x = Dd::exact(0.3 + i as f64 / 37.0);
            let l = b(x.h).log(P).unwrap();
            let y = l.to_f64_approx() + if i % 2 == 0 { 7e-3 } else { -7e-3 };
            let v = x.ln_from(y).unwrap();
            assert!(inside(&l, v) && v.e < 1e-8);
            let t = b(x.h).atan(P);
            let w = Dd::atan2_from(x, Dd::ONE, t.to_f64_approx() + 9e-4).unwrap();
            assert!(inside(&t, w) && w.e < 1e-14);
            // Stirling's and psi's series cut after n terms, at 1.5..7
            let z = 1.5 + i as f64 / 37.0;
            let (zb, zi) = (b(z), Dd::ONE.div(Dd::exact(z)).unwrap());
            let lead = zb.sub(&b(0.5), P).mul(&zb.log(P).unwrap(), P).sub(&zb, P).add(&at(Dd::tab(HALF_LN_2PI), 0.0), P);
            let s = sagebrush_ball::lgamma(&zb, P).unwrap().sub(&lead, P);
            let d = zb.log(P).unwrap().sub(&zb.recip(P).unwrap().mul_2exp(-1), P).sub(&sagebrush_ball::digamma(&zb, P).unwrap(), P);
            for n in 1..5 {
                let v = asymptotic(&STIRLING, n, zi).mul(zi);
                let u = asymptotic(&PSI_ASY, n, zi).mul(zi.mul(zi));
                assert!(inside(&s, v) && inside(&d, u), "{z} {n}");
                assert!(v.e < 0.1 && u.e < 0.1);
            }
        }
    }

    #[test]
    fn complex_moduli() {
        let mut r = Rng(7);
        for _ in 0..5000 {
            let z = Cx { re: r.dd(), im: r.dd() };
            // (|re| + e)^2 + (|im| + e)^2 <= bound^2, exactly
            let far = |x: Dd| at(x, 0.0).abs().add(&b(x.e), 5000);
            let (x, y) = (far(z.re), far(z.im));
            let m2 = x.mul(&x, 20000).add(&y.mul(&y, 20000), 20000);
            for u in [b(z.up_k()), b(<Cx<Dd> as Fld<Dd>>::upper_k(&z))] {
                assert!(!m2.sub(&u.mul(&u, 20000), 20000).is_positive(), "{z:?}");
            }
        }
        // f64 bounds never fall to 0
        assert!(1e-300f64.times(1e-30) > 0.0 && f64::of(0.0).plus(5e-324) > 0.0);
    }
}
