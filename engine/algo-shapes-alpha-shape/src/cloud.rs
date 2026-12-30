//! The points and the exact decisions about them.
use crate::num::{decode, ldexp, pow2, Frac};
use crate::ring::*;
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

/// A coordinate type: `f64` or `i64`.
pub trait Scalar: Copy + PartialOrd + std::fmt::Debug + sealed::Sealed {
    #[doc(hidden)]
    fn diff(a: Self, b: Self) -> f64;
    /// m 2^e, exactly.
    #[doc(hidden)]
    fn parts(self) -> (i64, i32);
    #[doc(hidden)]
    fn finite(self) -> bool;
    #[doc(hidden)]
    fn clean(self) -> Self;
    #[doc(hidden)]
    fn zero() -> Self;
    /// Scale all points by 2^-k if that is exact and useful; returns (k, all differences safe).
    #[doc(hidden)]
    fn prepare(p: &mut [[Self; 3]]) -> (i32, bool);
    /// Undo `prepare`.
    #[doc(hidden)]
    fn restore(self, k: i32) -> Self;
}
mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for i64 {}
}

/// Multiples of 2^-120 can go through all formulas without underflow.
const FINE: i32 = -120;

impl Scalar for f64 {
    fn restore(self, k: i32) -> f64 {
        ldexp(self, k)
    }
    #[inline(always)]
    fn diff(a: f64, b: f64) -> f64 {
        a - b
    }
    fn parts(self) -> (i64, i32) {
        decode(self)
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
    fn clean(self) -> f64 {
        self + 0.0
    }
    fn zero() -> f64 {
        0.0
    }
    fn prepare(p: &mut [[f64; 3]]) -> (i32, bool) {
        let max = p.iter().flatten().fold(0.0f64, |m, x| m.max(x.abs()));
        if max == 0.0 {
            return (0, true);
        }
        let (m, e) = decode(max);
        let k = e + 64 - m.leading_zeros() as i32; // 2^(k-1) <= max < 2^k
        if !p.iter().flatten().all(|&x| ldexp(ldexp(x, -k), k) == x) {
            return (0, false);
        }
        let mut fine = true;
        for x in p.iter_mut().flatten() {
            *x = ldexp(*x, -k);
            fine &= *x == 0.0 || decode(*x).1 >= FINE;
        }
        (k, fine)
    }
}

impl Scalar for i64 {
    fn restore(self, _: i32) -> i64 {
        self
    }
    #[inline(always)]
    fn diff(a: i64, b: i64) -> f64 {
        (a as i128 - b as i128) as f64
    }
    fn parts(self) -> (i64, i32) {
        (self, 0)
    }
    fn finite(self) -> bool {
        true
    }
    fn clean(self) -> i64 {
        self
    }
    fn zero() -> i64 {
        0
    }
    fn prepare(_: &mut [[i64; 3]]) -> (i32, bool) {
        (0, true)
    }
}

/// (e, bits): all coordinates are integers times 2^e, and the integers have at most that many bits.
pub fn common_exponent<S: Scalar>(it: &[[S; 3]]) -> (i32, u32) {
    let (mut emin, mut top) = (i32::MAX, i32::MIN);
    for c in it.iter().flatten() {
        let (m, e) = c.parts();
        if m != 0 {
            emin = emin.min(e);
            top = top.max(e + 64 - m.unsigned_abs().leading_zeros() as i32);
        }
    }
    if emin == i32::MAX {
        return (0, 0);
    }
    (emin, (top - emin) as u32)
}
/// The integers of this many bits that `small` can make.
pub const SMALL: u32 = 125;
/// c / 2^emin as a big integer.
pub fn big<S: Scalar>(c: S, emin: i32) -> BigInt {
    let (m, e) = c.parts();
    if m == 0 {
        BigInt::from(0)
    } else {
        BigInt::from(m) << (e - emin) as usize
    }
}
/// The same in 128 bits, for at most `SMALL` bits.
#[inline]
pub fn small<S: Scalar>(c: S, emin: i32) -> i128 {
    let (m, e) = c.parts();
    if m == 0 {
        0
    } else {
        (m as i128) << (e - emin).clamp(0, 126)
    }
}

/// The rows of a formula in the smallest integer type that is proved to be wide enough.
enum Rows {
    I([V3<i128>; 4]),
    W6([V3<Wide<6>>; 4]),
    W8([V3<Wide<8>>; 4]),
    B(Vec<V3<BigInt>>),
}

pub struct Cloud<S> {
    /// Distinct, in lexicographic order; the third coordinate is zero in the plane.
    pub pts: Vec<[S; 3]>,
    /// True coordinates are these times 2^k.
    pub k: i32,
    /// Every difference can go through all formulas in f64.
    pub safe: bool,
}

impl<S: Scalar> Cloud<S> {
    pub fn new(mut pts: Vec<[S; 3]>) -> Self {
        let (k, safe) = S::prepare(&mut pts);
        Cloud { pts, k, safe }
    }

    /// The rows in f64, if no rounding rule can be broken on the way (SPEC 4.5).
    #[inline(always)]
    fn float_rows<F: Formula>(&self, ix: &[u32]) -> Option<[V3<Mag>; 4]> {
        let mut r = [[Mag { v: 0.0, p: 0.0 }; 3]; 4];
        for (row, &(a, b)) in r.iter_mut().zip(F::PAIRS) {
            let (a, b) = (&self.pts[ix[a] as usize], &self.pts[ix[b] as usize]);
            for j in 0..3 {
                let d = S::diff(a[j], b[j]);
                row[j] = Mag { v: d, p: d.abs() };
                if !self.safe {
                    let m = d.abs();
                    let fine = (m >= pow2(FINE + 53) && m <= pow2(100)) || (m == 0.0 && a[j] == b[j]);
                    if !fine {
                        return None;
                    }
                }
            }
        }
        Some(r)
    }

    /// The rows as 128-bit integers times 2^e, if they fit, and the bits of the largest.
    fn small_rows<F: Formula>(&self, ix: &[u32]) -> Option<([V3<i128>; 4], u32, i32)> {
        let mut q = [[S::zero(); 3]; 5];
        for (q, &i) in q.iter_mut().zip(ix) {
            *q = self.pts[i as usize];
        }
        let q = &q[..ix.len().min(5)];
        let (emin, bits) = common_exponent(q);
        if bits > SMALL {
            return None;
        }
        let mut r = [[0i128; 3]; 4];
        let mut m = 0u128;
        for (row, &(a, b)) in r.iter_mut().zip(F::PAIRS) {
            for j in 0..3 {
                row[j] = small(q[a][j], emin) - small(q[b][j], emin);
                m |= row[j].unsigned_abs();
            }
        }
        Some((r, 128 - m.leading_zeros(), emin))
    }

    /// The rows as integers times 2^e.
    fn exact_rows<F: Formula>(&self, ix: &[u32]) -> (Rows, i32) {
        if let Some((r, bits, e)) = self.small_rows::<F>(ix) {
            let bits = bits * F::DEG + F::LOGC;
            let rows = if bits <= 126 {
                Rows::I(r)
            } else if bits <= 382 {
                Rows::W6(r.map(|v| v.map(Wide::from_i128)))
            } else if bits <= 510 {
                Rows::W8(r.map(|v| v.map(Wide::from_i128)))
            } else {
                Rows::B(r.iter().map(|v| v.map(BigInt::from)).collect())
            };
            return (rows, e);
        }
        let q: Vec<[S; 3]> = ix.iter().map(|&i| self.pts[i as usize]).collect();
        let (e, _) = common_exponent(&q);
        let z: Vec<[BigInt; 3]> = q.iter().map(|p| p.map(|c| big(c, e))).collect();
        let rows = F::PAIRS
            .iter()
            .map(|&(a, b)| [&z[a][0] - &z[b][0], &z[a][1] - &z[b][1], &z[a][2] - &z[b][2]])
            .collect();
        (Rows::B(rows), e)
    }

    /// Are three points of space on a line?
    pub fn collinear(&self, a: u32, b: u32, c: u32) -> bool {
        // the determinant with each unit vector is a 2 x 2 minor
        let ix = [a, b, c];
        self.sign::<Minor<0, 1>>(&ix) == Ordering::Equal
            && self.sign::<Minor<1, 2>>(&ix) == Ordering::Equal
            && self.sign::<Minor<2, 0>>(&ix) == Ordering::Equal
    }

    /// The exact sign of a formula.
    #[inline(always)]
    pub fn sign<F: SignFormula>(&self, ix: &[u32]) -> Ordering {
        if let Some(r) = self.float_rows::<F>(ix) {
            let d = F::eval(&r);
            let bound = d.p * REL;
            if d.v > bound {
                return Ordering::Greater;
            }
            if d.v < -bound {
                return Ordering::Less;
            }
            if d.p == 0.0 {
                return Ordering::Equal;
            }
        }
        self.exact_sign::<F>(ix)
    }
    #[inline(never)]
    fn exact_sign<F: SignFormula>(&self, ix: &[u32]) -> Ordering {
        match self.exact_rows::<F>(ix).0 {
            Rows::I(r) => Exact::sign(&F::eval(&r)),
            Rows::W6(r) => Exact::sign(&F::eval(&r)),
            Rows::W8(r) => Exact::sign(&F::eval(&r)),
            Rows::B(r) => Exact::sign(&F::eval(&r)),
        }
    }

    /// Squared radius in the scaled coordinates, exactly.
    pub fn radius_exact<F: RadiusFormula>(&self, ix: &[u32]) -> Frac {
        fn go<F: RadiusFormula, R: Exact>(r: &[V3<R>]) -> (BigInt, BigInt) {
            (F::num(r).big(), F::quarter_den(r).map_or(BigInt::from(1), |d| d.big()))
        }
        let (rows, e) = self.exact_rows::<F>(ix);
        let (num, den) = match rows {
            Rows::I(r) => go::<F, _>(&r),
            Rows::W6(r) => go::<F, _>(&r),
            Rows::W8(r) => go::<F, _>(&r),
            Rows::B(r) => go::<F, _>(&r),
        };
        Frac { num, den, exp: F::DIFF * e as i64 - 2 }
    }

    /// An interval for the same number, if the f64 evaluation is good to 2^-30.
    #[inline(always)]
    pub fn radius_interval<F: RadiusFormula>(&self, ix: &[u32]) -> Option<(f64, f64)> {
        let r = self.float_rows::<F>(ix)?;
        let n = F::num(&r);
        let d = F::quarter_den(&r).unwrap_or(Mag { v: 1.0, p: 0.0 });
        if !(n.v > 0.0 && d.v > 0.0) {
            return None;
        }
        // relative errors a, b < 2^-31: the quotient is within a + b + 2^-60 + two roundings
        let rel = (n.p / n.v + d.p / d.v) * REL;
        if !(rel < pow2(-30)) {
            return None;
        }
        let rel = rel * 1.0001 + 8.0 * f64::EPSILON;
        let v = n.v / d.v * 0.25;
        Some((v * (1.0 - rel), v * (1.0 + rel)))
    }

    /// The smallest f64 that is >= the radius in the input's own units.
    pub fn radius_up<F: RadiusFormula>(&self, ix: &[u32]) -> f64 {
        self.radius_up_fast::<F>(ix).unwrap_or_else(|| {
            let mut f = self.radius_exact::<F>(ix);
            f.exp += F::DIFF * self.k as i64;
            f.sqrt_up()
        })
    }
    /// The same in 512-bit arithmetic, if that is wide enough. Only for DIFF = 2.
    fn radius_up_fast<F: RadiusFormula>(&self, ix: &[u32]) -> Option<f64> {
        let (l, h) = self.radius_interval::<F>(ix)?;
        let (r, bits, e) = self.small_rows::<F>(ix)?;
        if F::DIFF != 2 || bits * F::DEG + F::LOGC > 500 || bits * (F::DEG - 2) + F::LOGC + 110 > 500 {
            return None;
        }
        let r = r.map(|v| v.map(Wide::<8>::from_i128));
        let num = F::num(&r);
        let four = Wide::from_i128(4);
        let den = F::quarter_den(&r).map_or(four, |d| d.mul(&four));
        // m^2 4^x den >= num 4^e ?
        let enough = |x: f64| -> Option<bool> {
            let (m, x) = decode(x);
            let left = den.mul(&Wide::from_i128(m as i128 * m as i128));
            let s = 2 * (x - e);
            let d = if s >= 0 { left.shl(s as u32)?.sub(&num) } else { left.sub(&num.shl(-s as u32)?) };
            Some(!d.is_neg())
        };
        let mut x = (l + 0.5 * (h - l)).sqrt();
        while !enough(x)? {
            x = x.next_up();
        }
        while enough(x.next_down())? {
            x = x.next_down();
        }
        // the spacing of f64 numbers is the same up to the factor 2^k only for normal numbers
        let y = ldexp(x, self.k);
        (y.is_normal() && x.is_normal() && ldexp(y, -self.k) == x && y > 4.0 * f64::MIN_POSITIVE).then_some(y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// All stages of a predicate give the sign that big integers give; also radii.
    #[test]
    fn stages_agree() {
        let mut z = 99u64;
        let mut next = || {
            // Marsaglia, Xorshift RNGs (2003), section 3: the 64-bit triple 13, 7, 17
            z ^= z << 13;
            z ^= z >> 7;
            z ^= z << 17;
            z
        };
        let mut seen = [0usize; 6];
        for round in 0..6000 {
            let kind = round % 6;
            let mut c = || {
                let r = next();
                let small = (r % 5) as f64 - 2.0;
                match kind {
                    0 => small,
                    1 => small * 0.1,
                    2 => small * (1.0 + (r >> 60) as f64 * f64::EPSILON),
                    3 => (r >> 11) as f64 * 2f64.powi(-53),
                    4 => small * 2f64.powi((r >> 32) as i32 % 900),
                    _ => ((r >> 11) as f64 * 2f64.powi(-53)).sqrt() * [1.0, 1e-9][(r & 1) as usize],
                }
            };
            let p: Vec<[f64; 3]> = (0..5).map(|_| [c(), c(), c()]).collect();
            let cl = Cloud::new(p);
            let (e, bits) = common_exponent(&cl.pts);
            let z: Vec<[BigInt; 3]> = cl.pts.iter().map(|p| p.map(|c| big(c, e))).collect();
            assert_eq!(z.iter().flatten().map(|x| x.bits()).max(), Some(bits as u64));
            if bits <= SMALL {
                assert!(cl.pts.iter().flatten().zip(z.iter().flatten()).all(|(&c, z)| BigInt::from(small(c, e)) == *z));
            }
            fn rows<F: Formula>(z: &[[BigInt; 3]]) -> Vec<V3<BigInt>> {
                F::PAIRS.iter().map(|&(a, b)| [0, 1, 2].map(|j| &z[a][j] - &z[b][j])).collect()
            }
            fn one<F: SignFormula>(c: &Cloud<f64>, z: &[[BigInt; 3]]) -> bool {
                let want = Exact::sign(&F::eval(&rows::<F>(z)));
                assert_eq!(c.sign::<F>(&[0, 1, 2, 3, 4]), want);
                assert_eq!(c.exact_sign::<F>(&[0, 1, 2, 3, 4]), want);
                want == Ordering::Equal
            }
            let mut zero = one::<Orient2>(&cl, &z);
            zero |= one::<Orient3>(&cl, &z);
            zero |= one::<InCircle>(&cl, &z);
            zero |= one::<InSphere>(&cl, &z);
            zero |= one::<AttachEdge>(&cl, &z);
            zero |= one::<AttachTriangle>(&cl, &z);
            seen[kind] += zero as usize;
            fn rad<F: RadiusFormula>(c: &Cloud<f64>, z: &[[BigInt; 3]], e: i32) {
                let r = rows::<F>(z);
                let den = F::quarter_den(&r).unwrap_or(BigInt::from(1));
                if Exact::sign(&den) == Ordering::Equal {
                    return;
                }
                let want = Frac { num: F::num(&r), den, exp: F::DIFF * e as i64 - 2 };
                let ix = [0, 1, 2, 3, 4];
                assert_eq!(c.radius_exact::<F>(&ix).compare(&want), Ordering::Equal);
                if let Some((l, h)) = c.radius_interval::<F>(&ix) {
                    let f = |x: f64| Frac { num: BigInt::from(decode(x).0), den: BigInt::from(1), exp: decode(x).1 as i64 };
                    assert!(f(l).compare(&want) != Ordering::Greater && f(h).compare(&want) != Ordering::Less);
                }
                let mut t = want;
                t.exp += F::DIFF * c.k as i64;
                assert_eq!(c.radius_up::<F>(&ix), t.sqrt_up());
            }
            rad::<RadiusEdge>(&cl, &z, e);
            rad::<RadiusTriangle>(&cl, &z, e);
            rad::<RadiusTetrahedron>(&cl, &z, e);
            rad::<AreaTriangle>(&cl, &z, e);
        }
        assert!(seen[0] > 200 && seen[1] > 200, "{seen:?}"); // degenerate cases do occur
    }
}
