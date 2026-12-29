//! Pairs with a large backward error are improved on the polynomial itself: inverse iteration with p(t), and a Newton step
//! for t that may go no further than a quarter of the way to the nearest other eigenvalue. SPEC.md, "Refinement".
use crate::driver::Error;
use crate::lu::factor;
use crate::values::{normalize, Point, Poly};
use qz::{Cancel, C64};

#[derive(Clone)]
pub(crate) struct Pair {
    pub p: Point,
    pub x: Vec<C64>,
    pub y: Option<Vec<C64>>,
    /// the backward errors of (p, x) and (p, y), or the first alone
    pub right: f64,
    pub left: f64,
    /// made from the pair before it by `conj`
    pub twin: bool,
    /// exactly 0 or infinite because A_0 or A_d is singular: not to be moved
    pub fixed: bool,
}
impl Pair {
    /// The conjugate pair, for real coefficients.
    pub fn conj(&self) -> Pair {
        let conj = |v: &Vec<C64>| v.iter().map(|z| C64::new(z.re, 0.0 - z.im)).collect::<Vec<C64>>();
        Pair { p: self.p.conj(), x: conj(&self.x), y: self.y.as_ref().map(conj), right: self.right, left: self.left, twin: true, fixed: self.fixed }
    }
    pub fn worst(&self) -> f64 {
        // (a NaN counts as infinite)
        [self.right, self.left].iter().fold(0.0, |m, x| if *x <= m { m } else if x.is_nan() { f64::INFINITY } else { *x })
    }
}

/// The chordal distance |t - s| / sqrt((1 + |t|^2) (1 + |s|^2)), the same number in both charts.
fn chord(p: &Point, q: &Point) -> f64 {
    (if q.rev == p.rev { q.t - p.t } else { C64::ONE - q.t * p.t }).abs() / 1f64.hypot(q.t.abs()) / 1f64.hypot(p.t.abs())
}
/// How far (chordal distance) an eigenvalue may move: a quarter of the way to the nearest of the others.
pub(crate) fn room(all: &[Point], j: usize) -> f64 {
    0.25 * all.iter().enumerate().filter(|(i, _)| *i != j).map(|(_, q)| chord(q, &all[j])).fold(f64::INFINITY, f64::min)
}

/// At most six rounds; the best pair found, never a worse one than was given. `left`: a left vector is wanted.
pub(crate) fn improve(poly: &Poly, pair: &mut Pair, room: f64, good: f64, cancel: Cancel) -> Result<bool, Error> {
    let n = poly.n;
    let start = pair.p;
    let mut better = false;
    let (mut p, mut x) = (start, pair.x.clone());
    if !normalize(&mut x) {
        x = vec![C64::ONE; n];
    }
    for round in 0..6 {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let f = factor(n, poly.matrix(p), f64::EPSILON * poly.weight(p), cancel)?;
        let mut y = x.clone();
        for _ in 0..2 {
            y.copy_from_slice(&x);
            f.solve_adjoint(&mut y);
            if !normalize(&mut y) {
                return Ok(better);
            }
            x.copy_from_slice(&y);
            f.solve(&mut x);
            if !normalize(&mut x) {
                return Ok(better);
            }
        }
        // Newton for y^H p(t) x = 0
        let mut to = p;
        let slope = poly.slopes(&[p], &x, &y, cancel)?[0];
        if slope != C64::ZERO {
            let value = poly.value(p, &x, &y);
            let t = p.t - value.div(slope);
            if t.is_finite() {
                // (a step across the unit circle, however short, ends in the other chart)
                let next = Point { rev: p.rev, t: C64::new(t.re + 0.0, t.im + 0.0) }.rescaled(0);
                if chord(&next, &start) <= room {
                    to = next;
                }
            }
        }
        let right = poly.errors(&[to], &x, false, cancel)?[0];
        let left = if pair.y.is_some() { poly.errors(&[to], &y, true, cancel)?[0] } else { 0.0 };
        let new = Pair { p: to, x: x.clone(), y: pair.y.as_ref().map(|_| y.clone()), right, left, twin: false, fixed: false };
        let falls = new.worst() < pair.worst();
        if falls {
            *pair = new;
            better = true;
        }
        if pair.worst() <= good || to == p || (round > 1 && !falls) {
            break;
        }
        p = to;
    }
    Ok(better)
}

/// How far from the pair's t, relative to it, is an eigenvalue of P, as far as first order goes? Condition number times backward error (at
/// least 1 ulp), with vectors from two steps of inverse iteration at t. Infinite if these fail.
pub(crate) fn doubt(poly: &Poly, pair: &Pair, cancel: Cancel) -> Result<f64, Error> {
    let p = pair.p;
    if cancel() {
        return Err(Error::Cancelled);
    }
    let f = factor(poly.n, poly.matrix(p), f64::EPSILON * poly.weight(p), cancel)?;
    let (mut x, mut y) = (pair.x.clone(), Vec::new());
    for _ in 0..2 {
        y = x.clone();
        f.solve_adjoint(&mut y);
        if !normalize(&mut y) {
            return Ok(f64::INFINITY);
        }
        x.copy_from_slice(&y);
        f.solve(&mut x);
        if !normalize(&mut x) {
            return Ok(f64::INFINITY);
        }
    }
    let error = poly.errors(&[p], &x, false, cancel)?[0].max(poly.errors(&[p], &y, true, cancel)?[0]).max(f64::EPSILON);
    let kappa = poly.weight(p) / (p.t.abs() * poly.slopes(&[p], &x, &y, cancel)?[0].abs());
    let doubt = kappa * error;
    Ok(if doubt.is_nan() { f64::INFINITY } else { doubt })
}
/// Is there an eigenvalue of P next to that of the pair?
pub(crate) fn sound(poly: &Poly, pair: &Pair, cancel: Cancel) -> Result<bool, Error> {
    Ok(doubt(poly, pair, cancel)? <= SOUND)
}
const SOUND: f64 = 1e-6;

#[cfg(test)]
mod tests {
    use super::*;
    /// diag(z - 1/2, z - 3/5)
    fn poly() -> Poly {
        let c = |x: f64| C64::new(x, 0.0);
        Poly { n: 2, a: vec![vec![c(-0.5), C64::ZERO, C64::ZERO, c(-0.6)], vec![C64::ONE, C64::ZERO, C64::ZERO, C64::ONE]], norm: vec![0.6, 1.0] }
    }
    fn at(t: f64) -> Point {
        Point { rev: false, t: C64::new(t, 0.0) }
    }
    fn pair(t: f64, eta: f64) -> Pair {
        Pair { p: at(t), x: vec![C64::ONE, C64::ZERO], y: None, right: eta, left: 0.0, twin: false, fixed: false }
    }
    #[test]
    fn steps_are_limited() {
        let far = Point { rev: true, t: C64::new(0.25, 0.0) };
        let near = |a: f64, b: f64| (a - b).abs() < 1e-15;
        assert!(near(room(&[at(0.5), at(0.6), far], 0), 0.25 * (0.6 - 0.5) / (1.25f64 * 1.36).sqrt()));
        // 1/2 and 4, seen from both sides
        let want = 0.25 * 3.5 / (1.25f64 * 17.0).sqrt();
        assert!(near(room(&[at(0.5), far], 0), want) && near(room(&[at(0.5), far], 1), want));
        assert_eq!(room(&[at(0.5)], 0), f64::INFINITY);
        // from 0.501 to 1/2 there is room
        let mut p = pair(0.501, 1.0);
        assert!(improve(&poly(), &mut p, 0.02, 1e-15, &|| false) == Ok(true) && (p.p.t.re - 0.5).abs() < 1e-15 && p.right < 1e-15);
        // from 0.54 there isn't
        let mut p = pair(0.54, 1.0);
        assert!(improve(&poly(), &mut p, 0.015, 1e-15, &|| false).is_ok() && (p.p.t.re - 0.54).abs() <= 0.015);
    }
    /// diag(z - 1/2, z - 3/5) and (z - 1/2)^2: next to 1/2 the first has the condition number (0.6 + 0.5) / 0.5, the second a large one.
    #[test]
    fn sound_pairs() {
        let yes = |poly: &Poly, t: f64, x: Vec<C64>| sound(poly, &Pair { x, ..pair(t, 0.0) }, &|| false);
        let both = || vec![C64::ONE, C64::ONE];
        // the error is |t - 1/2| / 1.1: 2.2 times that is |t - 1/2| / (1/2), here 2e-7 and 2e-5
        assert_eq!((yes(&poly(), 0.5 + 1e-7, both()), yes(&poly(), 0.5 + 1e-5, both())), (Ok(true), Ok(false)));
        assert_eq!(yes(&poly(), 0.55, both()), Ok(false));
        let c = |x: f64| vec![C64::new(x, 0.0)];
        let square = Poly { n: 1, a: vec![c(0.25), c(-1.0), c(1.0)], norm: vec![0.25, 1.0, 1.0] };
        assert_eq!(yes(&square, 0.5 + 1e-11, vec![C64::ONE]), Ok(false));
        assert_eq!(sound(&poly(), &pair(0.5, 0.0), &|| true), Err(Error::Cancelled));
    }
    /// z - 1 from just below 1: the step ends at 1, or beyond it by a rounding error, and must be taken. And (z - 2)(z - 1/8) from 0.9, across the circle.
    #[test]
    fn across_the_unit_circle() {
        let c = |x: f64| vec![C64::new(x, 0.0)];
        let start = |t: f64| Pair { x: vec![C64::ONE], ..pair(t, 1.0) };
        for root in [1.0, 1.0 + 1e-9, -1.0, -1.0 - 1e-9] {
            // (z - root)(z - 1/8)
            let poly = Poly { n: 1, a: vec![c(0.125 * root), c(-0.125 - root), c(1.0)], norm: vec![0.125 * root.abs(), 0.125 + root.abs(), 1.0] };
            let mut p = start(root.signum() * (1.0 - 1e-7));
            assert_eq!(improve(&poly, &mut p, 0.1, 1e-15, &|| false), Ok(true));
            let z = if p.p.rev { 1.0 / p.p.t.re } else { p.p.t.re };
            assert!((z - root).abs() < 1e-15 && p.p.t.abs() <= 1.0 && p.right < 1e-15, "{root} {:?}", p.p);
        }
        let poly = Poly { n: 1, a: vec![c(0.25), c(-2.125), c(1.0)], norm: vec![0.25, 2.125, 1.0] };
        let mut p = start(0.9);
        assert!(improve(&poly, &mut p, 1.0, 1e-15, &|| false) == Ok(true) && p.p.rev && (p.p.t.re - 0.5).abs() < 1e-15);
        // the chordal distance of 0.9 and 2 is 1.1 / sqrt(1.81 * 5) = 0.366
        let mut p = start(0.9);
        assert!(improve(&poly, &mut p, 0.36, 1e-15, &|| false).is_ok() && !(p.p.rev && (p.p.t.re - 0.5).abs() < 1e-3), "{:?}", p.p);
    }
    #[test]
    fn never_worse() {
        let mut p = pair(0.5, 0.0);
        assert!(improve(&poly(), &mut p, 0.02, 0.0, &|| false) == Ok(false) && p.p == at(0.5));
    }
    /// (t - 1/2)^2: each Newton step halves the distance to a double root, so after six of them from 0.9 it is 0.4 / 64.
    #[test]
    fn six_rounds() {
        let c = |x: f64| vec![C64::new(x, 0.0)];
        let square = Poly { n: 1, a: vec![c(0.25), c(-1.0), c(1.0)], norm: vec![0.25, 1.0, 1.0] };
        let mut p = Pair { x: vec![C64::ONE], ..pair(0.9, 1.0) };
        assert_eq!(improve(&square, &mut p, 1.0, 0.0, &|| false), Ok(true));
        assert!((p.p.t.re - 0.50625).abs() < 1e-12 && p.p.t.im == 0.0, "{:?}", p.p);
        // |p(t)| / sum |t|^i |a_i|
        assert!((p.right / (0.00625f64.powi(2) / (0.25 + 0.50625 + 0.50625 * 0.50625)) - 1.0).abs() < 1e-9);
    }
    #[test]
    fn conjugates() {
        let i = C64::new(0.0, 0.5);
        let p = Pair { p: Point { rev: true, t: i }, x: vec![i], y: Some(vec![C64::ONE, i]), right: 1.0, left: 2.0, twin: false, fixed: false };
        let q = p.conj();
        assert!(q.twin && q.p == Point { rev: true, t: i.conj() } && q.x == [i.conj()] && q.y == Some(vec![C64::ONE, i.conj()]) && (q.right, q.left) == (1.0, 2.0));
    }
}
