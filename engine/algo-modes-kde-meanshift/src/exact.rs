//! Exact comparison of squared distances of doubles, by a wide fixed-point sum.
use crate::fmath::Scaled;
use std::cmp::Ordering;

/// Bit 0 of limb 0 has the value 2^-2176; a product of two doubles is a multiple of 2^-2148 below 2^2048.
const LOW: i64 = 2176;
const LIMBS: usize = 140;

struct Wide {
    limb: [i64; LIMBS],
}

/// |x| = m 2^e with an integer m < 2^53. x is finite.
fn split(x: f64) -> (u64, i64) {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let f = b & ((1u64 << 52) - 1);
    if e == 0 {
        (f, -1074)
    } else {
        (f | (1 << 52), e - 1075)
    }
}

impl Wide {
    fn new() -> Self {
        Wide { limb: [0; LIMBS] }
    }

    /// Adds a*b, or subtracts it. Each call changes a limb by less than 2^33.
    fn add_product(&mut self, a: f64, b: f64, subtract: bool) {
        let (ma, ea) = split(a);
        let (mb, eb) = split(b);
        let p = (ma as u128) * (mb as u128);
        if p == 0 {
            return;
        }
        let neg = (a.is_sign_negative() != b.is_sign_negative()) != subtract;
        let shift = (ea + eb + LOW).max(0) as usize;
        let (q, r) = (shift / 32, shift % 32);
        for (part, off) in [(p as u64, 0usize), ((p >> 64) as u64, 2)] {
            let v = (part as u128) << r;
            for k in 0..3 {
                let w = ((v >> (32 * k)) & 0xffff_ffff) as i64;
                if let Some(l) = self.limb.get_mut(q + off + k) {
                    *l += if neg { -w } else { w };
                }
            }
        }
    }

    /// Adds (a-b)^2 = a^2 - 2ab + b^2, or subtracts it.
    fn add_square_of_difference(&mut self, a: f64, b: f64, subtract: bool) {
        self.add_product(a, a, subtract);
        self.add_product(b, b, subtract);
        self.add_product(a, b, !subtract);
        self.add_product(a, b, !subtract);
    }

    fn sign(&self) -> Ordering {
        let mut carry = 0i64;
        let mut any = false;
        for &l in &self.limb {
            let t = l + carry;
            any |= t & 0xffff_ffff != 0;
            carry = t >> 32;
        }
        if carry < 0 {
            Ordering::Less
        } else if any || carry > 0 {
            Ordering::Greater
        } else {
            Ordering::Equal
        }
    }
}

impl Wide {
    /// The value if it is positive, relative error at most 2^-52; else None.
    fn positive(&self) -> Option<Scaled> {
        if self.sign() != Ordering::Greater {
            return None;
        }
        let mut digits = [0u32; LIMBS];
        let mut carry = 0i64;
        for (x, &l) in digits.iter_mut().zip(&self.limb) {
            let t = l + carry;
            *x = (t & 0xffff_ffff) as u32;
            carry = t >> 32;
        }
        let top = digits.iter().rposition(|&x| x != 0)?;
        // the first three digits have more than 64 bits
        let at = |k: usize| top.checked_sub(k).map_or(0, |i| digits[i] as u128);
        let v = Scaled::new((at(0) << 64 | at(1) << 32 | at(2)) as f64);
        Some(Scaled { m: v.m, e: v.e + 32 * (top as i64 - 2) - LOW })
    }
}

/// |x - q|^2 - |y - q|^2 if that is positive, relative error at most 2^-52: nothing cancels.
pub fn excess(
    x: impl Iterator<Item = f64>,
    y: impl Iterator<Item = f64>,
    q: &[f64],
) -> Option<Scaled> {
    differences(x, y, q).positive()
}

/// Compares |x - q| with h >= 0, exactly.
pub fn cmp_radius(x: impl Iterator<Item = f64>, q: &[f64], h: f64) -> Ordering {
    let mut w = Wide::new();
    for (a, &b) in x.zip(q) {
        w.add_square_of_difference(a, b, false);
    }
    w.add_product(h, h, true);
    w.sign()
}

/// Compares |x - q| with |y - q|, exactly.
pub fn cmp_distances(
    x: impl Iterator<Item = f64>,
    y: impl Iterator<Item = f64>,
    q: &[f64],
) -> Ordering {
    differences(x, y, q).sign()
}

fn differences(x: impl Iterator<Item = f64>, y: impl Iterator<Item = f64>, q: &[f64]) -> Wide {
    let mut w = Wide::new();
    for ((a, b), &c) in x.zip(y).zip(q) {
        w.add_square_of_difference(a, c, false);
        w.add_square_of_difference(b, c, true);
    }
    w
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_decisions() {
        let c = |x: &[f64], q: &[f64], h: f64| cmp_radius(x.iter().copied(), q, h);
        assert_eq!(c(&[3.0, 4.0], &[0.0, 0.0], 5.0), Ordering::Equal);
        assert_eq!(c(&[3.0, 4.0], &[0.0, 5e-324], 5.0), Ordering::Less);
        assert_eq!(c(&[3.0, 4.0], &[0.0, -5e-324], 5.0), Ordering::Greater);
        assert_eq!(c(&[3e300, 4e300], &[0.0, 0.0], 5e300f64.next_down()), Ordering::Greater);
        assert_eq!(c(&[f64::MAX; 64], &[-f64::MAX; 64], f64::MAX), Ordering::Greater);
        assert_eq!(c(&[5e-324], &[0.0], 5e-324), Ordering::Equal);
        assert_eq!(c(&[5e-324], &[0.0], 1e-323), Ordering::Less);
        // 0.3 - 0.1 rounds to 0.2 (rounded down); exactly it is a little less than the double 0.2
        assert_eq!(c(&[0.3], &[0.1], 0.2), Ordering::Less);
        let y = [1.0 + f64::EPSILON];
        assert_eq!(
            cmp_distances([1.0].into_iter(), y.into_iter(), &[0.0]),
            Ordering::Less
        );
        assert_eq!(
            cmp_distances([1.0, 2.0].into_iter(), [2.0, -1.0].into_iter(), &[0.0, 0.0]),
            Ordering::Equal
        );
    }

    #[test]
    fn excess_does_not_cancel() {
        let f = |x: f64, y: f64, q: f64| {
            excess([x, 0.0].into_iter(), [y, 0.0].into_iter(), &[1.0, q]).map(Scaled::value)
        };
        // (x-1)^2 - (y-1)^2, whatever the second coordinate of q
        for q in [0.0, 1e9, 1e20, 1e290] {
            assert_eq!(f(-10.0, 10.0, q), Some(40.0));
            assert_eq!(f(10.0, -10.0, q), None);
            assert_eq!(f(10.0, 10.0, q), None);
        }
        let v = excess([1e-160].into_iter(), [0.0].into_iter(), &[-1e-150]).unwrap();
        assert!((v.value() / 2e-310 - 1.0).abs() < 1e-9);
        let v = excess([2f64.powi(900)].into_iter(), [0.0].into_iter(), &[0.0]).unwrap();
        assert_eq!((v.m, v.e), (1.0, 1800));
    }

    /// Against i128 arithmetic on random integers times powers of two.
    #[test]
    fn against_integers() {
        let mut s = 1u64;
        let mut next = |m: u64| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s % (2 * m + 1)) as i64 - m as i64
        };
        for round in 0..20000 {
            let m = [3, 1000, 1 << 40][round % 3];
            let e = [1.0, 2f64.powi(-900), 2f64.powi(900)][round / 3 % 3];
            let v: Vec<i64> = (0..5).map(|_| next(m)).collect();
            let sq = |a: i64, b: i64| (a as i128 - b as i128).pow(2);
            let want = (sq(v[0], v[2]) + sq(v[1], v[3])).cmp(&(v[4] as i128).pow(2));
            let f = |i: usize| v[i] as f64 * e;
            let got = cmp_radius([f(0), f(1)].into_iter(), &[f(2), f(3)], f(4).abs());
            assert_eq!(got, want, "{v:?}");
        }
    }
}
