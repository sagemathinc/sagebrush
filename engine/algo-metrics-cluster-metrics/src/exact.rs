//! Sums of doubles without rounding.

/// Limbs of 32 bits; limb 2 starts at 2^-1074, so there are 64 bits below the smallest double.
const LIMBS: usize = 70;
const SHIFT: i32 = 1074 + 64;

/// A signed number `sum limb[i] * 2^(32 i - 1138)`. Limbs may be out of range between calls of `carry`.
#[derive(Clone)]
pub(crate) struct Exact {
    limb: [i64; LIMBS],
    adds: u32,
}

impl Exact {
    pub fn new() -> Self {
        Exact { limb: [0; LIMBS], adds: 0 }
    }
    /// Add a finite number.
    #[inline]
    pub fn add(&mut self, x: f64) {
        let bits = x.to_bits();
        let exp = (bits >> 52 & 0x7ff) as i32;
        let frac = bits & ((1 << 52) - 1);
        let (m, e) = if exp == 0 { (frac, 1) } else { (frac | 1 << 52, exp) };
        let at = (e - 1075 + SHIFT) as usize;
        let v = (m as u128) << (at % 32);
        let i = at / 32;
        let sign = if x < 0.0 { -1 } else { 1 };
        self.limb[i] += sign * (v & 0xffff_ffff) as i64;
        self.limb[i + 1] += sign * (v >> 32 & 0xffff_ffff) as i64;
        self.limb[i + 2] += sign * (v >> 64) as i64;
        self.adds += 1;
        if self.adds == 1 << 30 {
            self.carry();
        }
    }
    /// All limbs but the last in 0..2^32; the sign is that of the last one.
    fn carry(&mut self) {
        let mut c = 0i64;
        for l in &mut self.limb[..LIMBS - 1] {
            let v = *l + c;
            *l = v & 0xffff_ffff;
            c = v >> 32;
        }
        self.limb[LIMBS - 1] += c;
        self.adds = 0;
    }
    /// `self * a - other * b` for a, b up to 2^31.
    pub fn cross(mut self, a: u64, mut other: Exact, b: u64) -> Exact {
        self.carry();
        other.carry();
        let mut out = Exact::new();
        let mut c = 0i128;
        for i in 0..LIMBS {
            let v = self.limb[i] as i128 * a as i128 - other.limb[i] as i128 * b as i128 + c;
            if i + 1 < LIMBS {
                out.limb[i] = (v & 0xffff_ffff) as i64;
                c = v >> 32;
            } else {
                out.limb[i] = v as i64;
            }
        }
        out
    }
    /// The number times 2^512, for one below 2^500 in size.
    pub fn raised(mut self) -> Exact {
        self.carry();
        // The highest limbs repeat the sign: it moves to the last one.
        let sign = self.limb[LIMBS - 1];
        self.limb.copy_within(..LIMBS - 16, 16);
        self.limb[..16].fill(0);
        if sign < 0 {
            self.limb[LIMBS - 1] -= 1 << 32;
        }
        self
    }
    #[cfg(test)]
    fn is_zero(&self) -> bool {
        let mut t = self.clone();
        t.carry();
        t.limb.iter().all(|&l| l == 0)
    }
    /// `self / a` against `other / b`, for a, b from 1 to 2^31.
    pub fn compare(&self, a: u64, other: &Exact, b: u64) -> std::cmp::Ordering {
        let v = self.clone().cross(b, other.clone(), a);
        match v.limb[LIMBS - 1] {
            t if t < 0 => std::cmp::Ordering::Less,
            _ if v.limb.iter().all(|&l| l == 0) => std::cmp::Ordering::Equal,
            _ => std::cmp::Ordering::Greater,
        }
    }
    /// Makes the number not negative. Returns whether it was negative.
    fn size(&mut self) -> bool {
        self.carry();
        let negative = self.limb[LIMBS - 1] < 0;
        if negative {
            self.limb.iter_mut().for_each(|l| *l = -*l);
            self.carry();
        }
        negative
    }
    /// The number divided by `n < 2^63` as a sum of three doubles, and whether that sum is exact. The first is the quotient rounded to
    /// nearest, the second what is left rounded to nearest, and so is the third.
    pub fn over(mut self, n: u64) -> ([f64; 3], bool) {
        let mut negative = self.size();
        let mut rest = 0u128;
        for l in self.limb.iter_mut().rev() {
            let v = rest << 32 | *l as u128;
            *l = (v / n as u128) as i64;
            rest = v % n as u128;
        }
        // Every limb is below 2^32 now.
        let mut out = [0.0; 3];
        for p in &mut out {
            let v = self.nearest();
            if v == 0.0 {
                break;
            }
            *p = if negative { -v } else { v };
            self.add(-v);
            negative ^= self.size();
        }
        (out, rest == 0 && self.limb.iter().all(|&l| l == 0))
    }
    /// The nearest double, the larger one in a tie. The number is not negative, its limbs are carried, and it is at most the largest double.
    fn nearest(&self) -> f64 {
        let Some(top) = self.limb.iter().rposition(|&l| l != 0) else {
            return 0.0;
        };
        let high = 32 * top as i32 + 63 - self.limb[top].leading_zeros() as i32;
        // Limb 2 starts at the lowest bit of a double.
        let low = (high - 52).max(64);
        let (i, s) = ((low / 32) as usize, low % 32);
        let part = |k: usize| self.limb.get(i + k).map_or(0, |&l| l as u128) << (32 * k);
        // At most 53 bits, none when high < low.
        let m = ((part(0) | part(1) | part(2)) >> s) as u64;
        let half = low - 1;
        let up = self.limb[(half / 32) as usize] >> (half % 32) & 1;
        scale((m + up as u64) as f64, low - SHIFT)
    }
}

/// `m * 2^e` for a result that is a double.
fn scale(mut m: f64, mut e: i32) -> f64 {
    while e > 1000 {
        m *= f64::from_bits((1023 + 1000) << 52);
        e -= 1000;
    }
    while e < -1000 {
        // m >= 1 has at most 53 bits, and the product is a multiple of 2^-1074.
        let step = (-e).min(1000).min(-e - 74);
        m *= f64::from_bits(((1023 - step) as u64) << 52);
        e += step;
    }
    m * f64::from_bits(((1023 + e) as u64) << 52)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sum(v: &[f64]) -> Exact {
        let mut s = Exact::new();
        v.iter().for_each(|&x| s.add(x));
        s
    }

    #[test]
    fn means_of_constants_and_cancelling_sums() {
        let min = f64::from_bits(1);
        for x in [0.1, -0.1, 1e308, -f64::MAX, f64::MAX, min, -min, 3.0 * min, f64::MIN_POSITIVE, 1.0 / 3.0, 7e-310] {
            for n in [1usize, 2, 3, 7, 1000] {
                assert_eq!(sum(&vec![x; n]).over(n as u64), ([x, 0.0, 0.0], true), "{x:e} {n}");
            }
            assert!(sum(&[x, 1.0, -x, -1.0]).is_zero(), "{x:e}");
            assert_eq!(sum(&[x, 1.0, -x]).over(1), ([1.0, 0.0, 0.0], true));
        }
        let (p, clean) = sum(&[1.0]).over(3);
        assert!(!clean && p[0] == 1.0 / 3.0);
        let left = |k: usize| sum(&p.iter().take(k).flat_map(|&v| [v; 3]).chain([-1.0]).collect::<Vec<_>>()).over(1).0[0].abs();
        assert!(left(1) < 2f64.powi(-53) && left(2) < 2f64.powi(-106) && left(3) < 2f64.powi(-159));
        assert!(sum(&[0.1, 0.1]).cross(3, sum(&[0.1, 0.1, 0.1]), 2).is_zero());
        assert!(!sum(&[0.1, 0.2]).cross(1, sum(&[0.3]), 1).is_zero());
        for x in [min, -min, 1.5, -1.5, 1e150, -1e150, 0.0] {
            let up = 2f64.powi(256);
            assert_eq!(sum(&[x]).raised().over(1), ([x * up * up, 0.0, 0.0], true), "{x:e}");
        }
        assert_eq!(sum(&[-5.0, 2.0]).cross(4, sum(&[1.0]), 2).over(2), ([-7.0, 0.0, 0.0], true));
    }

    /// Each part is within half a unit in the last place of what the parts before it leave, also when the bits of the quotient are far apart.
    #[test]
    fn parts_are_rounded_to_nearest() {
        let e = f64::EPSILON;
        // 1 + 2^-52 / 1001 and 1 + 2^-52 1000 / 1001: the low part has all its 53 bits, and the high part is the nearer neighbour.
        let mut few = vec![1.0; 1001];
        few[7] += e;
        let (p, _) = sum(&few).over(1001);
        assert_eq!((p[0], p[1]), (1.0, e / 1001.0));
        let mut most = vec![1.0 + e; 1001];
        most[7] = 1.0;
        let (p, _) = sum(&most).over(1001);
        assert_eq!((p[0], p[1]), (1.0 + e, -e / 1001.0));
        let min = f64::from_bits(1);
        assert_eq!(sum(&[min, min]).over(3).0, [min, 0.0, 0.0]);
        assert_eq!(sum(&[min]).over(3), ([0.0; 3], false));
        assert_eq!(sum(&[-1.0, -2.0 * e]).over(1), ([-1.0 - 2.0 * e, 0.0, 0.0], true));
    }

    #[test]
    fn quotients_compared_exactly() {
        use std::cmp::Ordering::*;
        let third = [1.0, 0.0, 0.0];
        assert_eq!(sum(&third).compare(3, &sum(&[1.0, 1.0]), 6), Equal);
        assert_eq!(sum(&third).compare(3, &sum(&[1.0, 1.0, 1e-300]), 6), Less);
        assert_eq!(sum(&third).compare(3, &sum(&[1.0, 1.0, -1e-300]), 6), Greater);
        assert_eq!(sum(&[-1.0]).compare(3, &sum(&[-1.0]), 4), Less);
    }

    /// As after 2^30 - 1 additions: the next one must carry, long before a limb can overflow.
    #[test]
    fn carries_in_time() {
        let mut s = Exact { limb: [0; LIMBS], adds: (1 << 30) - 1 };
        s.limb[35] = (1 << 62) - 1;
        s.add(1.0);
        assert!(s.adds == 0 && s.limb[..LIMBS - 1].iter().all(|l| (0..1 << 32).contains(l)));
    }
}
