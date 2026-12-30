//! Expansions: exact sums of `f64` components.  The public type keeps its components nonoverlapping;
//! the crate-internal stack form serves the predicates.

use crate::kernel::{dominant_sign, low_bit, pow2, scale_into, sign_of, sum_into, two_product};

/// Longest component list [`Expansion::from_components`] takes: with this many numbers below `2^990` every sum on the
/// way, and four times it inside TWO-SUM, is still below `2^1023`, so nothing overflows (SPEC.md section 7).
pub const MAX_COMPONENTS: usize = 1 << 30;
/// Components are below this in absolute value.
const LIMIT: f64 = pow2(990);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExpansionError {
    /// A component was NaN or infinite.
    NonFinite,
    /// An operand or the result is not inside the exponent window (SPEC.md section 7).
    OutsideWindow,
    /// More than [`MAX_COMPONENTS`] components were given.
    TooLong,
}

impl std::fmt::Display for ExpansionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            ExpansionError::NonFinite => "a component is NaN or infinite",
            ExpansionError::OutsideWindow => "outside the exponent window of expansion arithmetic",
            ExpansionError::TooLong => "too many components",
        })
    }
}

impl std::error::Error for ExpansionError {}

/// A real number held as an exact sum of `f64` components: nonzero, increasing in absolute value,
/// nonoverlapping (Shewchuk, section 2.1), each below `2^990` in absolute value.  Zero has no components.
///
/// One number has many expansions, so there is no `==`: subtract and take the sign.
#[derive(Debug, Clone, Default)]
pub struct Expansion {
    c: Vec<f64>,
}

impl Expansion {
    /// The exact sum of up to [`MAX_COMPONENTS`] finite numbers below `2^990`, in any order, overlapping or not.
    pub fn from_components(v: &[f64]) -> Result<Self, ExpansionError> {
        if v.len() > MAX_COMPONENTS {
            return Err(ExpansionError::TooLong);
        }
        if v.iter().any(|x| !x.is_finite()) {
            return Err(ExpansionError::NonFinite);
        }
        if v.iter().any(|x| x.abs() >= LIMIT) {
            return Err(ExpansionError::OutsideWindow);
        }
        // sums of neighbours, then of neighbouring sums, ...
        let mut parts: Vec<Vec<f64>> = v.iter().filter(|&&x| x != 0.0).map(|&x| vec![x]).collect();
        while parts.len() > 1 {
            parts = parts.chunks(2).map(|p| p.iter().skip(1).fold(p[0].clone(), |a, b| sum(&a, b, 1.0))).collect();
        }
        Self::checked(parts.pop().unwrap_or_default())
    }

    fn checked(c: Vec<f64>) -> Result<Self, ExpansionError> {
        if c.last().is_some_and(|x| x.abs() >= LIMIT) {
            return Err(ExpansionError::OutsideWindow);
        }
        Ok(Expansion { c })
    }

    pub fn components(&self) -> &[f64] {
        &self.c
    }

    /// The exact sign.
    pub fn sign(&self) -> i8 {
        sign_of(&self.c)
    }

    /// The exact sum.
    pub fn add(&self, o: &Self) -> Result<Self, ExpansionError> {
        Self::checked(sum(&self.c, &o.c, 1.0))
    }

    /// The exact difference.
    pub fn sub(&self, o: &Self) -> Result<Self, ExpansionError> {
        Self::checked(sum(&self.c, &o.c, -1.0))
    }

    /// The exact product.  An error if the largest components multiply to `2^990` or more, or if the product
    /// has a bit below `2^-1074`, which no `f64` could hold.
    pub fn mul(&self, o: &Self) -> Result<Self, ExpansionError> {
        let (long, short) = if self.c.len() >= o.c.len() { (&self.c, &o.c) } else { (&o.c, &self.c) };
        let (Some(&l0), Some(&s0), Some(&l1), Some(&s1)) = (long.first(), short.first(), long.last(), short.last())
        else {
            return Ok(Expansion::default());
        };
        if (l1 * s1).abs() >= LIMIT || low_bit(l0) + low_bit(s0) < -1074 {
            return Err(ExpansionError::OutsideWindow);
        }
        let mut acc = Vec::new();
        let mut row = vec![0.0; 2 * long.len()];
        for &b in short {
            let n = scale_into(long, b, &mut row);
            acc = sum(&acc, &row[..n], 1.0);
        }
        Self::checked(acc)
    }
}

fn sum(e: &[f64], f: &[f64], sf: f64) -> Vec<f64> {
    let mut h = vec![0.0; e.len() + f.len()];
    let n = sum_into(e, f, sf, &mut h);
    h.truncate(n);
    h
}

/// An expansion of at most `N` nonzero components on the stack.  Capacities are checked at compile time.
struct Ex<const N: usize> {
    n: usize,
    c: [f64; N],
}

impl<const N: usize> Ex<N> {
    fn get(&self) -> &[f64] {
        &self.c[..self.n.min(N)]
    }
    fn sign(&self) -> Option<i8> {
        dominant_sign(self.get())
    }
    fn combine<const M: usize, const R: usize>(&self, o: &Ex<M>, s: f64) -> Ex<R> {
        const { assert!(R >= N + M) };
        let mut c = [0.0; R];
        let n = sum_into(self.get(), o.get(), s, &mut c);
        Ex { n, c }
    }
    fn plus<const M: usize, const R: usize>(&self, o: &Ex<M>) -> Ex<R> {
        self.combine(o, 1.0)
    }
    fn minus<const M: usize, const R: usize>(&self, o: &Ex<M>) -> Ex<R> {
        self.combine(o, -1.0)
    }
    fn times<const R: usize>(&self, b: f64) -> Ex<R> {
        const { assert!(R >= 2 * N) };
        let mut c = [0.0; R];
        let n = scale_into(self.get(), b, &mut c);
        Ex { n, c }
    }
}

fn product(a: f64, b: f64) -> Ex<2> {
    let (x, y) = two_product(a, b);
    let mut c = [0.0; 2];
    let n = sum_into(&[y], &[x], 1.0, &mut c);
    Ex { n, c }
}

/// `px qy - py qx`
fn cross<const D: usize>(p: &[f64; D], q: &[f64; D]) -> Ex<4> {
    const { assert!(D >= 2) };
    product(p[0], q[1]).minus(&product(p[1], q[0]))
}

// The signs below are `None` if the last component does not provably outweigh the others.  By Theorems 19 and 24
// it does, up to one part in 10^10; the caller then uses integers, so no sign depends on those theorems.

/// The determinants of the differences to the last point, given exactly as single numbers.
pub(crate) mod translated {
    use super::{cross, Ex};
    use crate::kernel::{sign, two_product};

    /// No expansion is needed: rounding is monotone, so different rounded products are ordered like the exact
    /// ones, and equal rounded products leave the comparison to the error terms.
    pub(crate) fn orient2d([a, b, _]: &[[f64; 2]; 3]) -> Option<i8> {
        let (p, pt) = two_product(a[0], b[1]);
        let (q, qt) = two_product(a[1], b[0]);
        Some(if p != q { sign(p - q) } else { sign(pt - qt) })
    }

    pub(crate) fn orient3d([a, b, c, _]: &[[f64; 3]; 4]) -> Option<i8> {
        det3(a, b, c).sign()
    }

    pub(super) fn det3(a: &[f64; 3], b: &[f64; 3], c: &[f64; 3]) -> Ex<24> {
        let s: Ex<16> = cross(b, c).times::<8>(a[2]).plus(&cross(c, a).times::<8>(b[2]));
        s.plus(&cross(a, b).times::<8>(c[2]))
    }

    pub(crate) fn incircle([a, b, c, _]: &[[f64; 2]; 4]) -> Option<i8> {
        fn lift(m: &Ex<4>, p: &[f64; 2]) -> Ex<32> {
            let x: Ex<16> = m.times::<8>(p[0]).times(p[0]);
            let y: Ex<16> = m.times::<8>(p[1]).times(p[1]);
            x.plus(&y)
        }
        let s: Ex<64> = lift(&cross(b, c), a).plus(&lift(&cross(c, a), b));
        let s: Ex<96> = s.plus(&lift(&cross(a, b), c));
        s.sign()
    }

    pub(crate) fn insphere([a, b, c, d, _]: &[[f64; 3]; 5]) -> Option<i8> {
        fn lift(m: &Ex<24>, p: &[f64; 3]) -> Ex<288> {
            let x: Ex<96> = m.times::<48>(p[0]).times(p[0]);
            let y: Ex<96> = m.times::<48>(p[1]).times(p[1]);
            let z: Ex<96> = m.times::<48>(p[2]).times(p[2]);
            x.plus::<96, 192>(&y).plus(&z)
        }
        let s: Ex<576> = lift(&det3(a, c, d), b).minus(&lift(&det3(b, c, d), a));
        let t: Ex<576> = lift(&det3(a, b, c), d).minus(&lift(&det3(a, b, d), c));
        let r: Ex<1152> = s.plus(&t);
        r.sign()
    }
}

/// The determinants in the original coordinates (Shewchuk's expressions 6 and 8).
pub(crate) mod original {
    use super::{cross, Ex};

    pub(crate) fn orient2d([a, b, c]: &[[f64; 2]; 3]) -> Option<i8> {
        let s: Ex<8> = cross(a, b).plus(&cross(b, c));
        let s: Ex<12> = s.plus(&cross(c, a));
        s.sign()
    }

    pub(crate) fn orient3d([a, b, c, d]: &[[f64; 3]; 4]) -> Option<i8> {
        det4(a, b, c, d).sign()
    }

    /// `det [p 1]` over the rows `p = a, b, c, d`
    fn det4(a: &[f64; 3], b: &[f64; 3], c: &[f64; 3], d: &[f64; 3]) -> Ex<96> {
        let det3 = super::translated::det3;
        let s: Ex<48> = det3(a, b, c).minus(&det3(a, b, d));
        let t: Ex<48> = det3(a, c, d).minus(&det3(b, c, d));
        s.plus(&t)
    }

    pub(crate) fn incircle([a, b, c, d]: &[[f64; 2]; 4]) -> Option<i8> {
        fn lift(m: &Ex<12>, p: &[f64; 2]) -> Ex<96> {
            let x: Ex<48> = m.times::<24>(p[0]).times(p[0]);
            let y: Ex<48> = m.times::<24>(p[1]).times(p[1]);
            x.plus(&y)
        }
        /// `det [p 1]` over the rows `p = a, b, c`
        fn tri(ab: &Ex<4>, bc: &Ex<4>, ac: &Ex<4>) -> Ex<12> {
            ab.plus::<4, 8>(bc).minus(ac)
        }
        let (ab, ac, ad) = (cross(a, b), cross(a, c), cross(a, d));
        let (bc, bd, cd) = (cross(b, c), cross(b, d), cross(c, d));
        let s: Ex<192> = lift(&tri(&bc, &cd, &bd), a).minus(&lift(&tri(&ac, &cd, &ad), b));
        let t: Ex<192> = lift(&tri(&ab, &bd, &ad), c).minus(&lift(&tri(&ab, &bc, &ac), d));
        let r: Ex<384> = s.plus(&t);
        r.sign()
    }

    pub(crate) fn insphere([a, b, c, d, e]: &[[f64; 3]; 5]) -> Option<i8> {
        fn lift(m: &Ex<96>, p: &[f64; 3]) -> Ex<1152> {
            let x: Ex<384> = m.times::<192>(p[0]).times(p[0]);
            let y: Ex<384> = m.times::<192>(p[1]).times(p[1]);
            let z: Ex<384> = m.times::<192>(p[2]).times(p[2]);
            x.plus::<384, 768>(&y).plus(&z)
        }
        let s: Ex<2304> = lift(&det4(a, c, d, e), b).minus(&lift(&det4(b, c, d, e), a));
        let t: Ex<2304> = lift(&det4(a, b, c, e), d).minus(&lift(&det4(a, b, d, e), c));
        let u: Ex<4608> = s.plus(&t);
        let r: Ex<5760> = u.minus(&lift(&det4(a, b, c, d), e));
        r.sign()
    }
}
