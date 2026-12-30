//! Exact fractions of integers, double-double numbers, and the one
//! interpolation every quantile goes through.

use crate::Prob;
use std::cmp::Ordering;

/// The unevaluated sum hi + lo, |lo| <= ulp(hi)/2.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Dd {
    pub hi: f64,
    pub lo: f64,
}

/// 2^e, or 0 below and infinity above the range of f64.
pub(crate) fn pow2(e: i64) -> f64 {
    if e > 1023 {
        f64::INFINITY
    } else if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else if e >= -1074 {
        f64::from_bits(1u64 << (e + 1074))
    } else {
        0.0
    }
}

/// 2Sum: s + e = a + b exactly, barring overflow.
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}

/// A finite x >= 0 as m 2^e with m odd, or (0, 0).
pub(crate) fn split(x: f64) -> (u64, i64) {
    let bits = x.to_bits() & (u64::MAX >> 1);
    let (frac, ex) = (bits & ((1 << 52) - 1), (bits >> 52) as i64);
    let (m, e) = if ex == 0 { (frac, -1074) } else { (frac | 1 << 52, ex - 1075) };
    if m == 0 {
        return (0, 0);
    }
    let z = m.trailing_zeros();
    (m >> z, e + z as i64)
}

/// The denominator of a probability.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Den {
    /// 2^s, 0 <= s <= 1074.
    Pow2(u32),
    Int(u64),
}

/// The probability num/den.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Fraction {
    pub num: u64,
    pub den: Den,
}

impl Fraction {
    /// None if p is not a number in [0, 1].
    pub fn new(p: Prob) -> Option<Fraction> {
        match p {
            Prob::Float(p) => {
                if !(0.0..=1.0).contains(&p) {
                    return None;
                }
                let (m, e) = split(p);
                // (p <= 1 with m odd: e <= 0)
                Some(Fraction { num: m, den: Den::Pow2(e.unsigned_abs() as u32) })
            }
            Prob::Ratio(a, b) => (b != 0 && a <= b).then_some(Fraction { num: a, den: Den::Int(b) }),
        }
    }
}

impl Ord for Fraction {
    /// By value, exactly.
    fn cmp(&self, o: &Fraction) -> Ordering {
        let wide = |a: u64, b: u64| a as u128 * b as u128;
        match (self.den, o.den) {
            // both are the exact value of an f64
            (Den::Pow2(s), Den::Pow2(t)) => (self.num as f64 * pow2(-(s as i64))).total_cmp(&(o.num as f64 * pow2(-(t as i64)))),
            (Den::Int(b), Den::Int(d)) => wide(self.num, d).cmp(&wide(o.num, b)),
            (Den::Int(b), Den::Pow2(s)) => {
                // a 2^s against m b
                let bits = u64::BITS - self.num.leading_zeros();
                if self.num != 0 && s + bits > 128 {
                    return Ordering::Greater; // a 2^s >= 2^128
                }
                let left = if self.num == 0 { 0 } else { (self.num as u128) << s };
                left.cmp(&wide(o.num, b))
            }
            (Den::Pow2(_), Den::Int(_)) => o.cmp(self).reverse(),
        }
    }
}

impl PartialOrd for Fraction {
    fn partial_cmp(&self, o: &Fraction) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl PartialEq for Fraction {
    fn eq(&self, o: &Fraction) -> bool {
        self.cmp(o).is_eq()
    }
}

impl Eq for Fraction {}

/// n 2^ne / (d 2^de) for 0 < n, 0 < d, both below 2^126, with relative error
/// below 2^-104.
pub(crate) fn ratio(n: u128, ne: i64, d: u128, de: i64) -> Dd {
    // the same length for both, so 1/2 < n'/d' < 2
    let (zn, zd) = (n.leading_zeros() - 2, d.leading_zeros() - 2);
    let (mut r, d) = (n << zn, d << zd);
    let mut e = ne - zn as i64 - (de - zd as i64);
    let mut q: u128 = 0;
    // 110 binary digits of the quotient
    for _ in 0..110 {
        q <<= 1;
        if r >= d {
            r -= d;
            q |= 1;
        }
        r <<= 1;
    }
    e -= 109;
    let hi = q as f64;
    let lo = (q as i128 - hi as i128) as f64;
    // in two steps, so that neither factor leaves the range before the product does
    let (e1, e2) = (e / 2, e - e / 2);
    let scale = |v: f64| v * pow2(e1) * pow2(e2);
    Dd { hi: scale(hi), lo: scale(lo) }
}

/// (1 - w) a + w b for a <= b, neither NaN, and 0 < w < 1.  None between
/// -inf and +inf.  SPEC.md section 1 states the error bound.
pub(crate) fn lerp(a: f64, b: f64, w: Dd) -> Option<f64> {
    if a == b {
        return Some(a + 0.0);
    }
    match (a.is_infinite(), b.is_infinite()) {
        (true, true) => return None,
        (true, false) => return Some(a),
        (false, true) => return Some(b),
        _ => {}
    }
    let m = a.abs().max(b.abs());
    let (s, back) = if m >= pow2(1000) {
        (pow2(-100), pow2(100))
    } else if m < pow2(-900) {
        (pow2(600), pow2(-600))
    } else {
        (1.0, 1.0)
    };
    let (x, y) = (a * s, b * s);
    let (dh, dl) = two_sum(y, -x);
    let ph = w.hi * dh;
    let pl = w.hi.mul_add(dh, -ph) + (w.hi * dl + w.lo * dh);
    let (ph, pl) = fast_two_sum(ph, pl);
    let (t, e) = two_sum(x, ph);
    let q = (t + (e + pl)) * back;
    Some(q.max(a).min(b) + 0.0)
}

pub(crate) const HALF: Dd = Dd { hi: 0.5, lo: 0.0 };

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn powers_and_split() {
        assert_eq!(pow2(0), 1.0);
        assert_eq!(pow2(-1074), f64::from_bits(1));
        assert_eq!(pow2(-1022), f64::MIN_POSITIVE);
        assert_eq!(pow2(-1075), 0.0);
        assert_eq!(pow2(1024), f64::INFINITY);
        assert_eq!(split(12.0), (3, 2));
        assert_eq!(split(f64::from_bits(4)), (1, -1072));
        assert_eq!(split(0.0), (0, 0));
    }

    #[test]
    fn fractions_are_ordered_by_value() {
        let f = |p| Fraction::new(p).unwrap();
        // 1/3 as an f64 is below 1/3, 0.1 above 1/10
        let up = [
            f(Prob::Float(0.0)),
            f(Prob::Float(5e-324)),
            f(Prob::Float(1e-300)),
            f(Prob::Float(pow2(-100))),
            f(Prob::Ratio(1, u64::MAX)),
            f(Prob::Float(pow2(-63))),
            f(Prob::Ratio(1, 10)),
            f(Prob::Float(0.1)),
            f(Prob::Float(1.0 / 3.0)),
            f(Prob::Ratio(1, 3)),
            f(Prob::Ratio(1 << 40, 1 << 41)),
            f(Prob::Ratio(u64::MAX - 1, u64::MAX)),
            f(Prob::Float(1.0)),
        ];
        for (i, a) in up.iter().enumerate() {
            for (j, b) in up.iter().enumerate() {
                assert_eq!(a.cmp(b), i.cmp(&j), "{i} {j}");
            }
        }
        assert!(f(Prob::Ratio(3, 6)) == f(Prob::Float(0.5)) && f(Prob::Ratio(0, 7)) == f(Prob::Float(0.0)));
    }

    #[test]
    fn ratio_is_a_double_double() {
        // 1/3: hi is the nearest f64, lo the nearest f64 to 1/3 - hi = 2^-54/3
        let t = ratio(1, 0, 3, 0);
        assert_eq!(t.hi, 1.0 / 3.0);
        assert!((t.lo - pow2(-54) / 3.0).abs() < pow2(-104));
        assert_eq!(ratio(3, 5, 4, 3), Dd { hi: 3.0, lo: 0.0 });
        assert_eq!(ratio(1, -2000, 1, 0).hi, 0.0);
    }
}
