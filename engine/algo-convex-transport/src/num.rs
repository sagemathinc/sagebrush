//! Signed integers for costs and potentials: i128 where it is wide enough, else fixed-width two's complement.

use crate::grid::{decode, ldexp, to_grid};

/// What the simplex does with costs and potentials.  The caller sees to it that nothing leaves the width.
pub trait Num: Copy {
    const ZERO: Self;
    /// x 2^s, which must be an integer.
    fn cost(x: f64, s: i32) -> Self;
    fn add(self, o: Self) -> Self;
    fn sub(self, o: Self) -> Self;
    fn less(self, o: Self) -> bool;
    /// self 2^k in f64
    fn float(self, k: i32) -> f64;
}

impl Num for i128 {
    const ZERO: i128 = 0;
    #[inline]
    fn cost(x: f64, s: i32) -> i128 {
        to_grid(x, s)
    }
    #[inline]
    fn add(self, o: i128) -> i128 {
        self + o
    }
    #[inline]
    fn sub(self, o: i128) -> i128 {
        self - o
    }
    #[inline]
    fn less(self, o: i128) -> bool {
        self < o
    }
    #[inline]
    fn float(self, k: i32) -> f64 {
        ldexp(self as f64, k)
    }
}

/// 64 N bits, lowest word first.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wide<const N: usize>([u64; N]);

impl<const N: usize> Num for Wide<N> {
    const ZERO: Self = Wide([0; N]);
    #[inline]
    fn cost(x: f64, s: i32) -> Self {
        let (m, e) = decode(x);
        let k = e + s;
        // (an integer: the bits that go off on the right are 0)
        let (a, k) = if k < 0 { (m.unsigned_abs().checked_shr(-k as u32).unwrap_or(0), 0) } else { (m.unsigned_abs(), k as usize) };
        let mut w = [0; N];
        let a = (a as u128) << (k % 64);
        for (q, v) in [(k / 64, a as u64), (k / 64 + 1, (a >> 64) as u64)] {
            if let Some(w) = w.get_mut(q) {
                *w = v;
            }
        }
        if m < 0 {
            Wide::ZERO.sub(Wide(w))
        } else {
            Wide(w)
        }
    }
    #[inline]
    fn add(mut self, o: Self) -> Self {
        let mut c = false;
        for (x, y) in self.0.iter_mut().zip(&o.0) {
            let (s, p) = x.overflowing_add(*y);
            let (s, q) = s.overflowing_add(c as u64);
            (*x, c) = (s, p | q);
        }
        self
    }
    #[inline]
    fn sub(mut self, o: Self) -> Self {
        let mut c = false;
        for (x, y) in self.0.iter_mut().zip(&o.0) {
            let (s, p) = x.overflowing_sub(*y);
            let (s, q) = s.overflowing_sub(c as u64);
            (*x, c) = (s, p | q);
        }
        self
    }
    #[inline]
    fn less(self, o: Self) -> bool {
        let (x, y) = (self.0[N - 1] as i64, o.0[N - 1] as i64);
        if x != y {
            return x < y;
        }
        self.0.iter().rev().lt(o.0.iter().rev())
    }
    fn float(self, k: i32) -> f64 {
        let minus = self.less(Self::ZERO);
        let a = if minus { Self::ZERO.sub(self) } else { self };
        let Some(q) = a.0.iter().rposition(|&w| w != 0) else { return 0.0 };
        // the top 64 bits, the lowest of them set if anything below is: then one rounding is the right one
        let z = a.0[q].leading_zeros();
        let below = if q > 0 { a.0[q - 1] } else { 0 };
        let top = ((a.0[q] as u128) << 64 | below as u128) << z;
        let rest = top as u64 != 0 || a.0[..q.saturating_sub(1)].iter().any(|&w| w != 0);
        let t = (top >> 64) as u64 | rest as u64;
        let x = ldexp(t as f64, k + 64 * q as i32 - z as i32);
        if minus {
            -x
        } else {
            x
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The wide integers against i128, and across words.
    #[test]
    fn wide() {
        let v = [0.0, 1.0, -1.0, 3.5, -2.25, 1e10, -1e10, 7e-3, f64::from_bits(0x3fff_ffff_ffff_ffff)];
        for x in v {
            for y in v {
                let (p, q) = (<i128 as Num>::cost(x, 60), <i128 as Num>::cost(y, 60));
                let (a, b) = (Wide::<4>::cost(x, 60), Wide::<4>::cost(y, 60));
                assert_eq!(a.add(b).float(-60), p.add(q).float(-60));
                assert_eq!(a.sub(b).float(-60), p.sub(q).float(-60));
                assert_eq!(a.less(b), p < q);
            }
        }
        // 2^1000 + 1 - 2^1000 = 1; the ends of the range
        let w = |x: f64| Wide::<34>::cost(x, 1074);
        let big = 2f64.powi(1000);
        assert_eq!(w(big).add(w(1.0)).sub(w(big)).float(-1074), 1.0);
        for x in [f64::MAX, -f64::MAX, 5e-324, -5e-324, 2.5e-310] {
            assert_eq!(w(x).float(-1074), x);
        }
        // a tie broken by the lowest bit: 2^53 + 1 is halfway, + 2^-1074 above it
        let t = w(2f64.powi(53)).add(w(1.0));
        assert_eq!(t.float(-1074), 2f64.powi(53));
        assert_eq!(t.add(w(5e-324)).float(-1074), 2f64.powi(53) + 2.0);
    }
}
