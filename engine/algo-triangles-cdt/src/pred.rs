//! Exact signs of the three determinants the triangulation needs, for f64 and i64 coordinates.
//!
//! Each predicate first evaluates the determinant in f64 with an error bound (proof: SPEC.md, section 4), then in
//! 128 or 256 bit integers if the coordinates fit after taking out a common power of two, then in `Big`.

use crate::big::{Big, Rational};

/// Unit roundoff of f64.
const EPS: f64 = f64::EPSILON / 2.0;

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for i64 {}
}

/// The coordinate types: f64 and i64.
pub trait Coord: Copy + PartialOrd + sealed::Sealed {
    #[doc(hidden)]
    fn finite(self) -> bool;
    /// a - b, correctly rounded to f64 (infinite on overflow).
    #[doc(hidden)]
    fn diff(self, b: Self) -> f64;
    /// (m, e) with self = m * 2^e.
    #[doc(hidden)]
    fn parts(self) -> (i64, i32);
    /// Multiply all coordinates by one power of two that brings the largest near 1, if no
    /// coordinate changes its significand. Keeps every sign and makes the f64 filter usable.
    #[doc(hidden)]
    fn rescale(pts: &mut [[Self; 2]]);
}

impl Coord for f64 {
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline(always)]
    fn diff(self, b: f64) -> f64 {
        self - b
    }
    fn parts(self) -> (i64, i32) {
        let bits = self.to_bits();
        let exp = ((bits >> 52) & 0x7ff) as i32;
        let frac = (bits & ((1 << 52) - 1)) as i64;
        let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1 << 52), exp - 1075) };
        (if self < 0.0 { -m } else { m }, e)
    }
    fn rescale(pts: &mut [[f64; 2]]) {
        let max = pts.iter().flatten().fold(0.0f64, |m, c| m.max(c.abs()));
        if max == 0.0 || (1e-25..1e25).contains(&max) {
            return;
        }
        let (m, e) = max.parts();
        let top = e + 64 - m.leading_zeros() as i32; // 2^(top-1) <= max < 2^top
        // two factors, because 2^1074 is not an f64
        let (h1, h2) = (-top / 2, -top - (-top / 2));
        let (f1, f2) = (2.0f64.powi(h1), 2.0f64.powi(h2));
        let (b1, b2) = (2.0f64.powi(-h1), 2.0f64.powi(-h2));
        if pts.iter().flatten().all(|&c| c * f1 * f2 * b2 * b1 == c) {
            for c in pts.iter_mut().flatten() {
                *c = *c * f1 * f2;
            }
        }
    }
}

impl Coord for i64 {
    fn finite(self) -> bool {
        true
    }
    #[inline(always)]
    fn diff(self, b: i64) -> f64 {
        match self.checked_sub(b) {
            Some(d) => d as f64,
            None => (self as i128 - b as i128) as f64,
        }
    }
    fn parts(self) -> (i64, i32) {
        (self, 0)
    }
    fn rescale(_: &mut [[i64; 2]]) {}
}

pub type Pt<C> = [C; 2];

#[cfg(test)]
thread_local! {
    /// Number of determinants evaluated so far, for the test of the polls.
    pub(crate) static CALLS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

#[inline(always)]
fn sign(x: f64) -> i32 {
    (x > 0.0) as i32 - (x < 0.0) as i32
}

/// The coordinates as integers over a common power of two: small ones fit i64 with |x| < 2^61.
enum Ints<const N: usize> {
    Small([i64; N]),
    Large([Big; N]),
}

/// Also returns the common exponent.
fn to_ints<C: Coord, const N: usize>(c: [C; N]) -> (Ints<N>, i32) {
    let parts = c.map(|x| {
        let (m, e) = x.parts();
        if m == 0 {
            return (0, i32::MAX);
        }
        let z = m.trailing_zeros();
        (m >> z, e + z as i32)
    });
    let e0 = parts.iter().map(|p| p.1).min().unwrap_or(0);
    if e0 == i32::MAX {
        return (Ints::Small([0; N]), 0);
    }
    let fits = parts.iter().all(|&(m, e)| m == 0 || (64 - m.unsigned_abs().leading_zeros()) as i32 + (e - e0) <= 61);
    if fits {
        (Ints::Small(parts.map(|(m, e)| if m == 0 { 0 } else { m << (e - e0) })), e0)
    } else {
        (Ints::Large(parts.map(|(m, e)| if m == 0 { Big::zero() } else { Big::shifted(m, (e - e0) as usize) })), e0)
    }
}

/// Sign of (b - a) x (d - c): positive if the direction from a to b must turn counterclockwise (by less than
/// 180 degrees) to become the direction from c to d.
#[inline]
pub fn cross<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>, d: Pt<C>) -> i32 {
    #[cfg(test)]
    CALLS.set(CALLS.get() + 1);
    let (ux, uy) = (b[0].diff(a[0]), b[1].diff(a[1]));
    let (vx, vy) = (d[0].diff(c[0]), d[1].diff(c[1]));
    let (l, r) = (ux * vy, uy * vx);
    let det = l - r;
    let perm = l.abs() + r.abs();
    if det.abs() > 4.0 * EPS * perm && perm > 1e-250 && perm < 1e300 {
        return sign(det);
    }
    // a computed difference is zero only if it is exactly zero
    if (ux == 0.0 || vy == 0.0) && (uy == 0.0 || vx == 0.0) {
        return 0;
    }
    // Far from 1: each vector at its own scale.
    if !(1e-250..1e300).contains(&perm) {
        if let (Some((f1, f2)), Some((g1, g2))) = (unit_scale(&[ux, uy]), unit_scale(&[vx, vy])) {
            let l = (ux * f1 * f2) * (vy * g1 * g2);
            let r = (uy * f1 * f2) * (vx * g1 * g2);
            let (det, perm) = (l - r, l.abs() + r.abs());
            if det.abs() > 4.0 * EPS * perm && perm > 1e-250 {
                return sign(det);
            }
        }
    }
    cross_exact(a, b, c, d)
}

#[cold]
#[inline(never)]
fn cross_exact<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>, d: Pt<C>) -> i32 {
    match to_ints([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]).0 {
        Ints::Small([ax, ay, bx, by, cx, cy, dx, dy]) => {
            // factors below 2^62, products below 2^124
            let l = (bx - ax) as i128 * (dy - cy) as i128;
            let r = (by - ay) as i128 * (dx - cx) as i128;
            (l - r).signum() as i32
        }
        Ints::Large([ax, ay, bx, by, cx, cy, dx, dy]) => {
            bx.sub(&ax).mul(&dy.sub(&cy)).sub(&by.sub(&ay).mul(&dx.sub(&cx))).signum()
        }
    }
}

/// The power of two that brings the largest of the differences to about 1, if they are finite and not all zero.
fn unit_scale(v: &[f64]) -> Option<(f64, f64)> {
    let m = v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if m == 0.0 || !m.is_finite() {
        return None;
    }
    let (i, e) = m.parts();
    let top = e + 64 - i.leading_zeros() as i32;
    Some((2.0f64.powi(-top / 2), 2.0f64.powi(-top - (-top / 2))))
}

/// Positive if a, b, c turn counterclockwise, 0 if they lie on a line.
#[inline]
pub fn orient<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>) -> i32 {
    cross(a, b, a, c)
}

/// The filtered incircle determinant of differences to the fourth point; `None` if the sign is not certain.
#[inline(always)]
fn incircle_filter([ax, ay, bx, by, cx, cy]: [f64; 6]) -> Option<i32> {
    let (bc, cb) = (bx * cy, cx * by);
    let (ca, ac) = (cx * ay, ax * cy);
    let (ab, ba) = (ax * by, bx * ay);
    let la = ax * ax + ay * ay;
    let lb = bx * bx + by * by;
    let lc = cx * cx + cy * cy;
    let det = la * (bc - cb) + lb * (ca - ac) + lc * (ab - ba);
    let perm = la * (bc.abs() + cb.abs()) + lb * (ca.abs() + ac.abs()) + lc * (ab.abs() + ba.abs());
    if det.abs() > 16.0 * EPS * perm && perm > 1e-200 && la + lb + lc < 1e60 {
        return Some(sign(det));
    }
    None
}

/// For a counterclockwise triangle a, b, c: positive if d is strictly inside its circumcircle, 0 if it is on it.
#[inline]
pub fn incircle<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>, d: Pt<C>) -> i32 {
    #[cfg(test)]
    CALLS.set(CALLS.get() + 1);
    let v = [a[0].diff(d[0]), a[1].diff(d[1]), b[0].diff(d[0]), b[1].diff(d[1]), c[0].diff(d[0]), c[1].diff(d[1])];
    if let Some(s) = incircle_filter(v) {
        return s;
    }
    // Far from 1 the filter cannot decide: look again at a better scale, then exactly.
    if !v.iter().all(|x| x.abs() < 1e25) || !v.iter().any(|x| x.abs() > 1e-25) {
        if let Some((f1, f2)) = unit_scale(&v) {
            if let Some(s) = incircle_filter(v.map(|x| x * f1 * f2)) {
                return s;
            }
        }
    }
    incircle_exact(a, b, c, d)
}

/// Unsigned 128 x 128 -> 256 bit product as (high, low).
fn mul_wide(a: u128, b: u128) -> (u128, u128) {
    const M: u128 = u64::MAX as u128;
    let (a1, a0, b1, b0) = (a >> 64, a & M, b >> 64, b & M);
    let low = a0 * b0;
    let m1 = a1 * b0 + (low >> 64);
    let m2 = a0 * b1 + (m1 & M);
    (a1 * b1 + (m1 >> 64) + (m2 >> 64), (m2 << 64) | (low & M))
}

/// Sign of the sum of three products l * m; every l in [0, 2^126), every |m| < 2^126.
fn sign_sum3(t: [(i128, i128); 3]) -> i32 {
    let (mut hi, mut lo) = (0i128, 0u128);
    for (l, m) in t {
        let (mut h, mut o) = mul_wide(l.unsigned_abs(), m.unsigned_abs());
        if (l < 0) != (m < 0) {
            let (n, c) = (!o).overflowing_add(1);
            o = n;
            h = (!h).wrapping_add(c as u128);
        }
        let (s, c) = lo.overflowing_add(o);
        lo = s;
        hi = hi.wrapping_add(h as i128).wrapping_add(c as i128);
    }
    if hi < 0 {
        -1
    } else {
        (hi != 0 || lo != 0) as i32
    }
}

#[cold]
#[inline(never)]
fn incircle_exact<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>, d: Pt<C>) -> i32 {
    match to_ints([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]).0 {
        Ints::Small([ax, ay, bx, by, cx, cy, dx, dy]) => {
            let v = [ax - dx, ay - dy, bx - dx, by - dy, cx - dx, cy - dy];
            let or = v.iter().fold(0u64, |o, x| o | x.unsigned_abs());
            let z = if or == 0 { 0 } else { or.trailing_zeros() };
            let small = 64 - (or >> z).leading_zeros() <= 30;
            let [ax, ay, bx, by, cx, cy] = v.map(|x| (x >> z) as i128);
            // |v| < 2^62: lifts and minors are below 2^125
            let (la, lb, lc) = (ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy);
            let (ma, mb, mc) = (bx * cy - cx * by, cx * ay - ax * cy, ax * by - bx * ay);
            if small {
                // |v| < 2^30: lifts and minors are below 2^61, the sum below 2^124
                (la * ma + lb * mb + lc * mc).signum() as i32
            } else {
                sign_sum3([(la, ma), (lb, mb), (lc, mc)])
            }
        }
        Ints::Large([ax, ay, bx, by, cx, cy, dx, dy]) => {
            let (ax, ay, bx) = (ax.sub(&dx), ay.sub(&dy), bx.sub(&dx));
            let (by, cx, cy) = (by.sub(&dy), cx.sub(&dx), cy.sub(&dy));
            let term = |lx: &Big, ly: &Big, px: &Big, py: &Big, qx: &Big, qy: &Big| {
                lx.mul(lx).add(&ly.mul(ly)).mul(&px.mul(qy).sub(&qx.mul(py)))
            };
            let s = term(&ax, &ay, &bx, &by, &cx, &cy);
            let s = s.add(&term(&bx, &by, &cx, &cy, &ax, &ay));
            s.add(&term(&cx, &cy, &ax, &ay, &bx, &by)).signum()
        }
    }
}

/// The point where the lines ab and cd meet, exactly; the lines must not be parallel.
pub fn crossing_point<C: Coord>(a: Pt<C>, b: Pt<C>, c: Pt<C>, d: Pt<C>) -> (Rational, Rational) {
    let (ints, e) = to_ints([a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]);
    let [ax, ay, bx, by, cx, cy, dx, dy] = match ints {
        Ints::Small(v) => v.map(|x| Big::shifted(x, 0)),
        Ints::Large(v) => v,
    };
    let (ux, uy) = (bx.sub(&ax), by.sub(&ay));
    let (vx, vy) = (dx.sub(&cx), dy.sub(&cy));
    let den = ux.mul(&vy).sub(&uy.mul(&vx));
    let t = cx.sub(&ax).mul(&vy).sub(&cy.sub(&ay).mul(&vx));
    let x = ax.mul(&den).add(&t.mul(&ux));
    let y = ay.mul(&den).add(&t.mul(&uy));
    (Rational::new(&x, &den, e), Rational::new(&y, &den, e))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Same determinants with `Big` only.
    fn slow(a: Pt<f64>, b: Pt<f64>, c: Pt<f64>, d: Pt<f64>) -> (i32, i32) {
        let f = |x: f64| {
            let (m, e) = x.parts();
            Big::shifted(m, (e + 1074) as usize)
        };
        let v = [a, b, c].map(|p| (f(p[0]).sub(&f(d[0])), f(p[1]).sub(&f(d[1]))));
        let minor = |p: &(Big, Big), q: &(Big, Big)| p.0.mul(&q.1).sub(&q.0.mul(&p.1));
        let lift = |p: &(Big, Big)| p.0.mul(&p.0).add(&p.1.mul(&p.1));
        let (m0, m1, m2) = (minor(&v[1], &v[2]), minor(&v[2], &v[0]), minor(&v[0], &v[1]));
        let o = m0.add(&m1).add(&m2).signum();
        (o, lift(&v[0]).mul(&m0).add(&lift(&v[1]).mul(&m1)).add(&lift(&v[2]).mul(&m2)).signum())
    }

    #[test]
    fn filters_agree_with_big_integers() {
        let mut s = 99u64;
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s
        };
        let mut zeros = 0;
        for round in 0..60000 {
            let kind = round % 8;
            let mut p = [[0.0f64; 2]; 4];
            for c in p.iter_mut().flatten() {
                let r = next();
                *c = match kind {
                    0 => (r % 7) as f64,                                       // small grid: many zeros
                    1 => (r % 7) as f64 * 0.1,                                  // rounded grid
                    2 => 0.5 + (r % 9) as f64 * EPS * 2.0,                      // neighbours of 1/2
                    3 => (r >> 11) as f64 / (1u64 << 53) as f64,                // generic
                    4 => (r % 5) as f64 * 5e-324,                               // subnormal
                    5 => ((r % 9) as f64 - 4.0) * 4e307,                        // overflow of the filter
                    6 => (r % 5) as f64 * 2.0f64.powi((r >> 32) as i32 % 900),  // mixed scales
                    _ => f64::from_bits(r & !(1 << 62)),                        // any small exponent
                };
                if !c.is_finite() {
                    *c = 1.0;
                }
            }
            let (o, i) = slow(p[0], p[1], p[2], p[3]);
            assert_eq!(orient(p[0], p[1], p[2]), o, "{p:?}");
            assert_eq!(incircle(p[0], p[1], p[2], p[3]), i, "{p:?}");
            zeros += (i == 0) as u32;
            // antisymmetry as a cheap extra check of the filter
            assert_eq!(incircle(p[1], p[0], p[2], p[3]), -i);
        }
        assert!(zeros > 1000);
    }

    #[test]
    fn integers_over_the_whole_range() {
        let (lo, hi) = (i64::MIN, i64::MAX);
        assert_eq!(orient([lo, lo], [hi, hi], [hi - 1, hi]), 1);
        assert_eq!(orient([lo, lo], [hi, hi], [0, 0]), 0);
        assert_eq!(orient([lo, lo], [hi, hi], [1, 0]), -1);
        assert_eq!(incircle([lo, lo], [hi, lo], [hi, hi], [lo, hi]), 0);
        assert_eq!(incircle([lo, lo], [hi, lo], [hi, hi], [lo + 1, hi]), 1);
        assert_eq!(incircle([lo, lo], [hi - 1, lo], [hi - 1, hi], [hi, 3]), 1);
        assert_eq!(incircle([lo, lo], [lo + 9, lo], [lo + 9, lo + 9], [hi, 3]), -1);
    }

    #[test]
    fn rescaling_keeps_the_input_or_scales_exactly() {
        for scale in [1e300, 1e-300, 1.0, 5e-324] {
            let mut p = [[3.0 * scale, -7.0 * scale], [0.0, 2.0 * scale]];
            let q = p;
            f64::rescale(&mut p);
            let r = if q[0][0] == p[0][0] { 1.0 } else { p[0][0] / 3.0 };
            if r != 1.0 {
                assert_eq!(p, [[3.0 * r, -7.0 * r], [0.0, 2.0 * r]]);
            }
        }
        // cannot be scaled without loss
        let mut p = [[1e308, 5e-324]];
        f64::rescale(&mut p);
        assert_eq!(p, [[1e308, 5e-324]]);
    }
}
