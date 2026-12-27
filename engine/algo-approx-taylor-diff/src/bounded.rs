//! Double-word numbers, each with a bound of its error, and a compensated sum of products. The arithmetic is `shared/dd.rs`; the bounds here are derived in SPEC.md, section 1.

use crate::float::{next_up, pow2};
use crate::shared::dd::{two_product, two_sum, Dw};

/// more than the rounding of a bound costs: at most 12 operations, 2^-53 each
const UP: f64 = 1.0 + 1.0 / 281474976710656.0; // 1 + 2^-48
/// 4u^2 > 3u^2/(1 - 4u), relative to the leading part
const ADD: f64 = f64::from_bits((1023 - 104) << 52); // 2^-104
/// 16u^2 > 8u^2 (1 + O(u))
const MUL: f64 = f64::from_bits((1023 - 102) << 52); // 2^-102
/// more than all roundings below the normal numbers can cost one operation
const TINY: f64 = f64::from_bits(1 << 14); // 2^-1060

/// |v - exact| <= err. v is a double-word number (hi = RN(hi + lo)) or not finite; then err is not finite either.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Bd {
    v: Dw,
    err: f64,
}
impl Bd {
    pub const ZERO: Bd = Bd { v: Dw::ZERO, err: 0.0 };
    pub const ONE: Bd = Bd { v: Dw::ONE, err: 0.0 };

    pub fn new(x: f64) -> Bd {
        Bd { v: Dw::from_f64(x), err: if x.is_finite() { 0.0 } else { f64::NAN } }
    }
    /// a - b, |a|, |b| < 2^1022. Not `exact`: a and b are each off by at most half a unit of the subnormal numbers.
    pub fn diff(a: f64, b: f64, exact: bool) -> Bd {
        let v = Dw::from_sum(a, -b);
        Bd { v, err: if !v.is_finite() { f64::NAN } else if exact { 0.0 } else { TINY } }
    }
    pub fn hi(self) -> f64 {
        self.v.hi
    }
    /// |exact - hi|, at most; NaN if there is no bound
    pub fn off(self) -> f64 {
        next_up(self.v.lo.abs() + self.err)
    }
    pub fn neg(self) -> Bd {
        Bd { v: self.v.neg(), ..self }
    }
    pub fn add(self, o: Bd) -> Bd {
        let v = self.v.add(o.v);
        Bd { v, err: (self.err + o.err + ADD * v.hi.abs()) * UP }
    }
    fn is_zero(self) -> bool {
        self.v.hi == 0.0 && self.err == 0.0
    }
    pub fn mul(self, o: Bd) -> Bd {
        let v = self.v.mul(o.v);
        if (self.is_zero() || o.is_zero()) && v.hi == 0.0 {
            return Bd::ZERO; // (not 0 times infinity)
        }
        // (|x| <= |hi| (1 + u): UP covers that)
        let e = self.v.hi.abs() * o.err + o.v.hi.abs() * self.err + self.err * o.err + MUL * v.hi.abs();
        // (from 2^-900 on what is lost below the normal numbers is less than 2^-170 of the result, and MUL has room for it)
        Bd { v, err: e * UP + if v.hi.abs() < pow2(-900) { TINY } else { 0.0 } }
    }
    /// The bound comes from the remainder: with the quotient q, |q - x/y| = |q y - x| / |y|. Infinite or NaN if y may be 0.
    pub fn div(self, o: Bd) -> Bd {
        let q = self.v.div(o.v);
        // (its parts were scaled on their own: a double-word number again)
        let q = Bd { v: Dw::from_sum(q.hi, q.lo), err: 0.0 };
        let r = q.mul(o).add(self.neg()); // contains q y - x for every y, x in their intervals
        let least = (o.v.hi.abs() - o.off()) * (1.0 - f64::EPSILON);
        let err = if least > 0.0 { (r.v.hi.abs() + r.off()) / least * UP + TINY } else { f64::INFINITY };
        Bd { err, ..q }
    }
    /// times 2^e, |e| <= 1000: exact unless something falls below the normal numbers
    pub fn scale(self, e: i32) -> Bd {
        if self.is_zero() {
            return self;
        }
        let s = pow2(e);
        // (two parts rounded on their own there: a double-word number again)
        let v = Dw::from_sum(self.v.hi * s, self.v.lo * s);
        Bd { v, err: self.err * s * UP + if e < 0 { TINY } else { 0.0 } }
    }
}

/// sum x_i y_i: Ogita, Rump, Oishi, "Accurate sum and dot product" (2005), Algorithm 5.3 (Dot2), started from 0. By their Proposition 5.5 the result is as if computed with
/// twice the digits and then rounded: off by at most u |sum| + g^2 sum |x_i y_i|, g = nu/(1 - nu), n products (without overflow and underflow).
pub(crate) fn dot2(pairs: impl Iterator<Item = (f64, f64)>) -> f64 {
    let (mut p, mut s) = (0.0, 0.0);
    for (x, y) in pairs {
        let (h, r) = two_product(x, y);
        let (t, q) = two_sum(p, h);
        p = t;
        s += q + r;
    }
    p + s
}

#[cfg(test)]
mod tests {
    use super::*;
    use taylor_diff_check::Dyadic;
    #[test]
    fn constants() {
        assert_eq!((ADD, MUL, TINY), (pow2(-104), pow2(-102), pow2(-1060)));
        assert_eq!(UP, 1.0 + pow2(-48));
    }
    /// In exact arithmetic (check/): random double-word numbers with errors of their own, sums that cancel among them. The bounds contain what they must, and aren't idle.
    #[test]
    fn bounds_hold() {
        let mut state = 7u64;
        let mut next = move || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state
        };
        let d = |x: f64| Dyadic::from_f64(x).unwrap();
        // |a| <= |b|, b >= 0
        let within = |a: &Dyadic, b: &Dyadic| a.le(b) && Dyadic::zero().sub(a).le(b);
        let mut widest = [0.0f64; 3];
        for round in 0..60_000 {
            let mut one = |like: f64| {
                let sign = if next() & 1 == 0 { 1.0 } else { -1.0 };
                let hi = if like != 0.0 { -like * (1.0 + (next() % 9) as f64 * f64::EPSILON) } else { sign * (1.0 + (next() >> 12) as f64 * f64::EPSILON) * pow2((next() % 80) as i32 - 40) };
                let lo = hi * pow2(-53) * ((next() >> 11) as f64 / 9007199254740992.0 - 0.5);
                // off by up to err from the exact number
                let err = if next() % 3 == 0 { 0.0 } else { hi.abs() * pow2(-90 - (next() % 20) as i32) };
                let off = err * if next() & 1 == 0 { 1.0 } else { -1.0 };
                let v = Dw::from_sum(hi, lo);
                (Bd { v, err }, d(v.hi).add(&d(v.lo)).add(&d(off)))
            };
            let (x, xe) = one(0.0);
            let (y, ye) = one(if round % 2 == 0 { 0.0 } else { x.v.hi });
            let (s, p, q) = (x.add(y), x.mul(y), x.div(y));
            let value = |z: Bd| d(z.v.hi).add(&d(z.v.lo));
            assert!(within(&value(s).sub(&xe.add(&ye)), &d(s.err)), "{x:?} + {y:?} = {s:?}");
            assert!(within(&value(p).sub(&xe.mul(&ye)), &d(p.err)), "{x:?} {y:?} = {p:?}");
            // |q - x/y| <= err: |q y - x| <= err |y|
            let size = if y.v.hi < 0.0 { Dyadic::zero().sub(&ye) } else { ye.sub(&Dyadic::zero()) };
            assert!(within(&value(q).mul(&ye).sub(&xe), &d(q.err).mul(&size)), "{x:?} / {y:?} = {q:?}");
            if x.err == 0.0 && y.err == 0.0 {
                for (w, z) in widest.iter_mut().zip([s, p, q]) {
                    if z.v.hi != 0.0 {
                        *w = w.max(z.err / z.v.hi.abs() / pow2(-106));
                    }
                }
            }
        }
        // in units of u^2
        assert!(widest[0] < 4.1 && widest[1] < 16.1 && widest[2] < 40.0, "{widest:?}");
    }
    /// Quotients that are double-word numbers come out as themselves, or off by less than their bound; 1/1, x/x and powers of 2 without any difference.
    #[test]
    fn exact_quotients() {
        for k in 1..2000 {
            let k = k as f64;
            for j in [1.0, 3.0, 7.0, 720.0, 5040.0] {
                let q = Bd::new(k * j).div(Bd::new(j));
                assert!(q.v.hi == k && q.v.lo.abs() <= q.err && q.err < 40.0 * pow2(-106) * k, "{k} {j} {q:?}");
            }
            let q = Bd::new(k).div(Bd::ONE);
            assert!(q.v.hi == k && q.v.lo == 0.0, "{q:?}");
        }
    }
    /// Next to the ends of the range the bound stays true or becomes infinite or NaN.
    #[test]
    fn ends() {
        let x = Bd::new(pow2(-1070)).mul(Bd::new(1.5)); // 24 units of 2^-1074
        assert!(x.err >= TINY);
        let x = Bd::new(1.0 / 3.0).scale(-1000).scale(-70);
        assert!((x.v.hi * pow2(1000) * pow2(70) - 1.0 / 3.0).abs() * pow2(-1000) * pow2(-70) <= x.err && x.v.lo == 0.0);
        assert!(!Bd::new(1e300).mul(Bd::new(1e300)).off().is_finite());
        assert!(!Bd::ONE.div(Bd::ZERO).off().is_finite());
        assert!(!Bd::ONE.div(Bd { v: Dw::ONE, err: 1.0 }).off().is_finite());
        assert!(!Bd::new(f64::INFINITY).off().is_finite());
        assert!(!Bd::ONE.div(Bd::new(f64::INFINITY)).off().is_finite());
    }
    #[test]
    fn dot_of_two() {
        assert_eq!(dot2([(1e16, 1.0), (1.0, 1.0), (-1e16, 1.0)].into_iter()), 1.0);
        let x = 1.0 + f64::EPSILON;
        assert_eq!(dot2([(x, x), (-1.0, 1.0), (-2.0, f64::EPSILON)].into_iter()), f64::EPSILON * f64::EPSILON);
        assert_eq!(dot2(std::iter::empty()), 0.0);
        // (Dekker's splitting overflows here without the scaling in `two_product`)
        assert_eq!(dot2([(1.5e300, 1e8)].into_iter()), 1.5e308);
    }
}
