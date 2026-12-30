//! The `f64` predicates: filter, then exact expansions inside the exponent window, else exact integers.

use crate::kernel::{decompose, low_bit, pow2, two_diff};
use crate::{expansion as ex, filter, NonFinite};

/// The stage that decided a call.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Stage {
    /// Floating-point value with an error bound.
    Filter,
    /// Expansions of the determinant of the coordinate differences, all of which were exact.
    Translated,
    /// Expansions of the determinant in the original coordinates.
    Expansion,
    /// Dyadic integers: some coordinate was outside the exponent window, or all of them have so few bits
    /// between the highest and the lowest that integers are faster than expansions, or the last component of an
    /// expansion did not provably outweigh the others.
    Integer,
}

/// Coordinates `v` with `v = 0` or `lo <= |v| < hi`.
pub(crate) struct Window {
    lo: f64,
    hi: f64,
}

impl Window {
    pub(crate) const ORIENT2D: Window = Window { lo: pow2(-485), hi: pow2(508) };
    pub(crate) const ORIENT3D: Window = Window { lo: pow2(-306), hi: pow2(338) };
    pub(crate) const INCIRCLE: Window = Window { lo: pow2(-216), hi: pow2(253) };
    pub(crate) const INSPHERE: Window = Window { lo: pow2(-162), hi: pow2(201) };
}

pub(crate) trait Coords {
    fn finite(&self) -> bool;
    fn inside(&self, w: &Window) -> bool;
}

impl<const D: usize, const M: usize> Coords for [[f64; D]; M] {
    fn finite(&self) -> bool {
        self.iter().flatten().all(|v| v.is_finite())
    }
    fn inside(&self, w: &Window) -> bool {
        self.iter().flatten().all(|&v| v == 0.0 || (v.abs() >= w.lo && v.abs() < w.hi))
    }
}

/// Differences to the last point (the last row of the result is zero), if all are exact.
/// The coordinates are below `2^508`, so nothing overflows.
#[inline]
pub(crate) fn exact_diffs<const D: usize, const M: usize>(p: &[[f64; D]; M]) -> Option<[[f64; D]; M]> {
    let mut r = [[0.0; D]; M];
    let o = p.last()?;
    let mut tails = false;
    for (row, q) in r.iter_mut().zip(p) {
        for ((v, &x), &y) in row.iter_mut().zip(q).zip(o) {
            let (d, t) = two_diff(x, y);
            *v = d;
            tails |= t != 0.0;
        }
    }
    (!tails).then_some(r)
}

/// Exact integers for every finite input.
pub(crate) mod integer {
    use super::{decompose, low_bit};
    use crate::integer::small;
    use crate::wide::{self, Int};

    /// Lowest set bit and one more than the highest, over all coordinates; `None` if all are zero.
    fn span<const D: usize, const M: usize>(p: &[[f64; D]; M]) -> Option<(i32, i32)> {
        p.iter().flatten().filter(|&&v| v != 0.0).fold(None, |s, &v| {
            let (_, m, e) = decompose(v);
            let (lo, hi) = (low_bit(v), e + 64 - m.leading_zeros() as i32);
            Some(s.map_or((lo, hi), |(l, h): (i32, i32)| (l.min(lo), h.max(hi))))
        })
    }

    /// `v / 2^lo` as `(sign, m, shift)` with odd `m` (or zero)
    fn parts(v: f64, lo: i32) -> (bool, u64, usize) {
        if v == 0.0 {
            return (false, 0, 0);
        }
        let (neg, m, e) = decompose(v);
        let t = m.trailing_zeros();
        (neg, m >> t, usize::try_from(e + t as i32 - lo).unwrap_or(0))
    }

    /// Differences to the last point in units of `2^lo`.
    fn diffs<T: Copy, const D: usize, const M: usize, const R: usize>(
        p: &[[f64; D]; M],
        zero: T,
        int: impl Fn(f64) -> T,
        sub: impl Fn(&T, &T) -> T,
    ) -> [[T; D]; R] {
        let last = p.last().map_or([zero; D], |o| o.map(&int));
        let mut r = [[zero; D]; R];
        for (row, q) in r.iter_mut().zip(p) {
            for ((v, &x), y) in row.iter_mut().zip(q).zip(&last) {
                *v = sub(&int(x), y);
            }
        }
        r
    }

    fn wide_diffs<const N: usize, const D: usize, const M: usize, const R: usize>(
        p: &[[f64; D]; M],
        lo: i32,
    ) -> [[Int<N>; D]; R] {
        let int = |v| {
            let (neg, m, shift) = parts(v, lo);
            Int::shifted(neg, m, shift)
        };
        diffs(p, Int::ZERO, int, Int::sub)
    }

    /// Only for spans of at most 60 bits.
    fn small_diffs<const D: usize, const M: usize, const R: usize>(p: &[[f64; D]; M], lo: i32) -> [[i128; D]; R] {
        let int = |v| {
            let (neg, m, shift) = parts(v, lo);
            let u = i128::from(m) << (shift & 63);
            if neg { -u } else { u }
        };
        diffs(p, 0, int, |x, y| x - y)
    }

    macro_rules! by_size {
        ($f:ident, $dim:literal, $m:literal, $r:literal, $deg:literal) => {
            pub(crate) fn $f(p: &[[f64; $dim]; $m]) -> i8 {
                $f::up_to(p, i32::MAX).unwrap_or(0)
            }
            pub(crate) mod $f {
                use super::{small, small_diffs, span, wide, wide_diffs};

                /// The sign, unless the integers of the computation may need more than `most` bits.
                pub(crate) fn up_to(p: &[[f64; $dim]; $m], most: i32) -> Option<i8> {
                    let Some((lo, hi)) = span(p) else { return Some(0) };
                    // |coordinate| < 2^w, |difference| < 2^(w+1), |any partial sum| < 72 * 2^(deg (w+1)),
                    // w = hi - lo <= 2098
                    let bits = $deg * (hi - lo + 1) + 7;
                    if bits > most {
                        return None;
                    }
                    Some(match bits {
                        ..=127 => small::$f(&small_diffs(p, lo)),
                        128..=256 => wide::$f(&wide_diffs::<4, $dim, $m, $r>(p, lo)),
                        257..=512 => wide::$f(&wide_diffs::<8, $dim, $m, $r>(p, lo)),
                        513..=1536 => wide::$f(&wide_diffs::<24, $dim, $m, $r>(p, lo)),
                        1537..=4224 => wide::$f(&wide_diffs::<66, $dim, $m, $r>(p, lo)),
                        // at most 5 * 2099 + 7 = 10502 bits
                        _ => wide::$f(&wide_diffs::<165, $dim, $m, $r>(p, lo)),
                    })
                }
            }
        };
    }
    by_size!(orient2d, 2, 3, 2, 2);
    by_size!(orient3d, 3, 4, 3, 3);
    by_size!(incircle, 2, 4, 3, 4);
    by_size!(insphere, 3, 5, 4, 5);
}

macro_rules! predicate {
    ($(#[$doc:meta])* $f:ident, $staged:ident, $slow:ident, $d:literal, $w:ident, $bits:literal $bits_inexact:literal, $($p:ident)*) => {
        // $bits, $bits_inexact: longest integers preferred to the expansions (measured, RESULTS.md), 0 for none; the second
        // when some coordinate difference is not exact
        $(#[$doc])*
        ///
        /// Exact for all finite coordinates; an error if one is NaN or infinite.
        #[inline]
        pub fn $f($($p: &[f64; $d]),*) -> Result<i8, NonFinite> {
            match filter::$f($($p),*) {
                Some(s) => Ok(s),
                None => $slow($($p),*).map(|r| r.0),
            }
        }

        /// The same sign, with the stage that decided it.
        pub fn $staged($($p: &[f64; $d]),*) -> Result<(i8, Stage), NonFinite> {
            match filter::$f($($p),*) {
                Some(s) => Ok((s, Stage::Filter)),
                None => $slow($($p),*),
            }
        }

        #[cold]
        #[inline(never)]
        fn $slow($($p: &[f64; $d]),*) -> Result<(i8, Stage), NonFinite> {
            let p = [$(*$p),*];
            if !p.finite() {
                return Err(NonFinite);
            }
            if !p.inside(&Window::$w) {
                return Ok((integer::$f(&p), Stage::Integer));
            }
            if $bits > 0 {
                if let Some(s) = integer::$f::up_to(&p, $bits) {
                    return Ok((s, Stage::Integer));
                }
            }
            let exact = exact_diffs(&p);
            if exact.is_none() {
                if let Some(s) = integer::$f::up_to(&p, $bits_inexact) {
                    return Ok((s, Stage::Integer));
                }
            }
            let (sign, stage) = match exact {
                Some(r) => (ex::translated::$f(&r), Stage::Translated),
                None => (ex::original::$f(&p), Stage::Expansion),
            };
            Ok(match sign {
                Some(s) => (s, stage),
                None => (integer::$f(&p), Stage::Integer),
            })
        }
    };
}

predicate!(
    /// Sign of `det [a-c; b-c]`: `1` iff `a, b, c` turn counterclockwise, `0` iff they are collinear.
    orient2d, orient2d_staged, orient2d_slow, 2, ORIENT2D, 0 127, a b c
);
predicate!(
    /// Sign of `det [a-d; b-d; c-d]`: `1` iff `a, b, c` appear clockwise from `d`, `0` iff the points are coplanar.
    orient3d, orient3d_staged, orient3d_slow, 3, ORIENT3D, 127 512, a b c d
);
predicate!(
    /// Sign of the determinant with rows `(p-d, |p-d|^2)`, `p = a, b, c`: when `orient2d(a, b, c) = 1`, it is
    /// `1` iff `d` is strictly inside the circle through `a, b, c`; when that is `-1`, the sign is the opposite.
    /// For collinear `a, b, c` the sign has no inside/outside meaning.
    incircle, incircle_staged, incircle_slow, 2, INCIRCLE, 512 512, a b c d
);
predicate!(
    /// Sign of the determinant with rows `(p-e, |p-e|^2)`, `p = a, b, c, d`: when `orient3d(a, b, c, d) = 1`, it is
    /// `1` iff `e` is strictly inside the sphere through `a, b, c, d`; when that is `-1`, the sign is the opposite.
    /// For coplanar `a, b, c, d` the sign has no inside/outside meaning.
    insphere, insphere_staged, insphere_slow, 3, INSPHERE, 512 1536, a b c d e
);
