//! `i64` coordinates: `i128` when the coordinate differences are small enough, else six 64-bit limbs.

use crate::wide::{self, Int};

/// Differences to the last point, and whether all of them are below `2^bits` in absolute value.
#[inline]
fn diffs<const D: usize, const M: usize>(p: [&[i64; D]; M], o: &[i64; D], bits: u32) -> ([[i128; D]; M], bool) {
    let mut r = [[0i128; D]; M];
    let mut all = 0u128;
    for (row, q) in r.iter_mut().zip(p) {
        for ((v, &x), &y) in row.iter_mut().zip(q).zip(o) {
            *v = i128::from(x) - i128::from(y);
            all |= v.unsigned_abs();
        }
    }
    (r, all >> bits == 0)
}

fn widen<const D: usize, const M: usize>(r: [[i128; D]; M]) -> [[Int<6>; D]; M] {
    r.map(|row| row.map(Int::from_i128))
}

fn sgn(v: i128) -> i8 {
    v.signum() as i8
}

/// The determinants in `i128`, for differences small enough that no partial sum reaches `2^127`.
pub(crate) mod small {
    use super::{det3, sgn};

    pub(crate) fn orient2d([a, b]: &[[i128; 2]; 2]) -> i8 {
        sgn(a[0] * b[1] - a[1] * b[0])
    }

    pub(crate) fn orient3d([a, b, c]: &[[i128; 3]; 3]) -> i8 {
        sgn(det3(a, b, c))
    }

    pub(crate) fn incircle(p: &[[i128; 2]; 3]) -> i8 {
        let [a, b, c] = p.map(|[x, y]| [x, y, x * x + y * y]);
        sgn(det3(&a, &b, &c))
    }

    pub(crate) fn insphere([a, b, c, d]: &[[i128; 3]; 4]) -> i8 {
        let lift = |p: &[i128; 3]| p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
        let s = lift(b) * det3(a, c, d) - lift(a) * det3(b, c, d);
        sgn(s + (lift(d) * det3(a, b, c) - lift(c) * det3(a, b, d)))
    }
}

fn det3(a: &[i128; 3], b: &[i128; 3], c: &[i128; 3]) -> i128 {
    a[2] * (b[0] * c[1] - b[1] * c[0]) + b[2] * (c[0] * a[1] - c[1] * a[0]) + c[2] * (a[0] * b[1] - a[1] * b[0])
}

/// Sign of `det [a-c; b-c]`: `1` iff `a, b, c` turn counterclockwise.  Exact for every input.
pub fn orient2d_i64(a: &[i64; 2], b: &[i64; 2], c: &[i64; 2]) -> i8 {
    let (r, fits) = diffs([a, b], c, 63);
    if fits {
        return small::orient2d(&r);
    }
    wide::orient2d(&widen(r))
}

/// Sign of `det [a-d; b-d; c-d]`: `1` iff `a, b, c` appear clockwise from `d`.  Exact for every input.
pub fn orient3d_i64(a: &[i64; 3], b: &[i64; 3], c: &[i64; 3], d: &[i64; 3]) -> i8 {
    let (r, fits) = diffs([a, b, c], d, 41);
    if fits {
        return small::orient3d(&r);
    }
    wide::orient3d(&widen(r))
}

/// Sign of the determinant with rows `(p-d, |p-d|^2)`, `p = a, b, c`.  Exact for every input.
pub fn incircle_i64(a: &[i64; 2], b: &[i64; 2], c: &[i64; 2], d: &[i64; 2]) -> i8 {
    let (r, fits) = diffs([a, b, c], d, 30);
    if fits {
        return small::incircle(&r);
    }
    wide::incircle(&widen(r))
}

/// Sign of the determinant with rows `(p-e, |p-e|^2)`, `p = a, b, c, d`.  Exact for every input.
pub fn insphere_i64(a: &[i64; 3], b: &[i64; 3], c: &[i64; 3], d: &[i64; 3], e: &[i64; 3]) -> i8 {
    let (r, fits) = diffs([a, b, c, d], e, 24);
    if fits {
        return small::insphere(&r);
    }
    wide::insphere(&widen(r))
}
