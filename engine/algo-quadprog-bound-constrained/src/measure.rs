//! What is claimed about a point or a direction, on the given data. For a matrix all sums are formed in twice the precision, with a bound for
//! their error. For a product the values are those it returns, with the caller's bound for their error if there is one.

use crate::acc::Acc;
use crate::matrix::Matrix;
use crate::poll::Poll;
use crate::{Convexity, Problem, Ray};

/// The work was cancelled.
pub struct Halt;

/// Negative curvature below this, relative to the terms of v'Hv, can come from the rounding of the entries of a semidefinite matrix.
const DUST: f64 = 1e-14;
/// A function whose error isn't given is taken as right to this times max |v_j| times its size, the largest max |(Hv)_i| / max |v_j| seen.
pub const ASSUMED: f64 = 1e-10;
/// A gradient below this, relative to the sizes of its terms, is only rounding.
const ROUNDING: f64 = 1e-15;

/// A 2-norm that neither overflows nor underflows: (largest, sum of (v / largest)^2).
#[derive(Default, Clone, Copy)]
pub struct Norm {
    big: f64,
    sum: f64,
}

impl Norm {
    #[inline]
    pub fn add(&mut self, v: f64) {
        let v = v.abs();
        if v > self.big {
            let r = self.big / v;
            self.sum = self.sum * r * r + 1.0;
            self.big = v;
        } else if v > 0.0 {
            let r = v / self.big;
            self.sum += r * r;
        } else if v.is_nan() {
            (self.big, self.sum) = (f64::NAN, f64::NAN);
        }
    }
    pub fn value(self) -> f64 {
        if self.big == f64::INFINITY {
            return f64::INFINITY;
        }
        self.big * self.sum.sqrt()
    }
}

pub fn norm(v: impl Iterator<Item = f64>) -> f64 {
    let mut n = Norm::default();
    v.for_each(|t| n.add(t));
    n.value()
}

/// The projected gradient of one variable from its residual.
#[inline]
pub fn projected(r: f64, x: f64, l: f64, u: f64) -> f64 {
    match (x <= l, x >= u) {
        (true, true) => 0.0,
        (true, false) => r.min(0.0),
        (false, true) => r.max(0.0),
        _ => r,
    }
}

pub struct Measured {
    pub pg: Vec<f64>,
    /// Plain, and in the units of `scaled`.
    pub pg_norm: [f64; 2],
    pub reference: [f64; 2],
    /// The part of it that does not depend on x.
    pub linear: [f64; 2],
    pub objective: f64,
    pub gap: f64,
    /// It rests on the promise, not on dominance.
    pub gap_promised: bool,
    /// |x'Hx| / 2 + sum |g_j x_j|, rounded down, and at most the largest f64.
    pub size: f64,
}

/// Is the variable held where it is: by l = u, or at a bound that its gradient points out of? `pg`: its projected gradient.
pub fn held(pg: f64, x: f64, l: f64, u: f64) -> bool {
    l == u || (pg == 0.0 && (x <= l || x >= u))
}

/// A sum of sizes that may have overflowed, as a number that is not above the true one. Every sum that stands on the right side of a test
/// goes through this before it is multiplied by a tolerance: infinity times 1e-8 would pass everything.
#[inline]
pub fn capped(v: f64) -> f64 {
    if v == f64::INFINITY { f64::MAX } else { v }
}

/// The smaller one; NaN if either is.
pub fn least(a: f64, b: f64) -> f64 {
    if a <= b || a.is_nan() { a } else { b }
}

/// The size of a problem with linear term b, `floor` if that is 0; at most the largest f64.
pub fn reference(b: f64, hx: f64, floor: f64) -> f64 {
    capped(crate::acc::top(crate::acc::top(b, hx), if b == 0.0 { floor } else { 0.0 }))
}

/// The size below which a gradient whose terms have the norm t is only rounding at this tolerance.
pub fn rounding(t: f64, tol: f64) -> f64 {
    ROUNDING * capped(t) / tol.max(f64::MIN_POSITIVE)
}

/// More than all roundings of a sum of n terms >= 0 and of what is done with it, as a factor.
fn up(n: usize) -> f64 {
    1.0 + 8.0 * (n as f64 + 16.0) * f64::EPSILON
}

/// The diagonal of H; 0 for a product without one.
pub fn diagonal(h: &Matrix, n: usize, stop: &Poll) -> Result<Vec<f64>, Halt> {
    let mut diag = vec![0.0; n];
    if let Matrix::Product(p) = h {
        if let Some(d) = p.diagonal {
            diag.copy_from_slice(d);
        }
        return Ok(diag);
    }
    for (j, d) in diag.iter_mut().enumerate() {
        if stop.tick(2 * h.column_len(j, n)) {
            return Err(Halt);
        }
        h.column(j, n, |i, a| if i == j { *d = a });
    }
    Ok(diag)
}

/// An entry of a gradient in units of the variable in which `unit` = 1; a variable with 0 has no such unit and is left out.
#[inline]
pub fn scaled(v: f64, unit: f64) -> f64 {
    if unit > 0.0 { v / unit.sqrt() } else { 0.0 }
}

/// What the units of the variables come from: h_jj if it is above 0, otherwise the largest |h_ij| of the column.
pub fn units(h: &Matrix, diag: &[f64], stop: &Poll) -> Result<Vec<f64>, Halt> {
    let mut unit: Vec<f64> = diag.iter().map(|d| d.max(0.0)).collect();
    for (j, v) in unit.iter_mut().enumerate().filter(|e| *e.1 == 0.0) {
        if stop.tick(2 * h.column_len(j, diag.len())) {
            return Err(Halt);
        }
        h.column(j, diag.len(), |_, a| *v = v.max(a.abs()));
    }
    Ok(unit)
}

/// The numbers of x. `floor`: the least size of a problem whose linear term is 0, see SPEC.md. `promised`: c with H - c I positive
/// semidefinite. `ratio` as in `along`.
#[allow(clippy::too_many_arguments)]
pub fn measure(h: &Matrix, pr: &Problem, unit: &[f64], floor: [f64; 2], x: &[f64], convexity: &Convexity, promised: Option<f64>, tol: f64, ratio: f64, stop: &Poll) -> Result<Measured, Halt> {
    let n = x.len();
    let (mut hx, mut hb) = (Vec::new(), Vec::new());
    let fixed: Vec<f64> = (0..n).map(|j| if pr.l[j] == pr.u[j] { x[j] } else { 0.0 }).collect();
    let any_fixed = fixed.iter().any(|v| *v != 0.0);
    // Hx, in twice the precision for a matrix
    let mut whole = vec![(0.0, 0.0); n];
    // |g_j| + sum |h_ij x_i|, for a function with its size times max |x_i| as the sum
    let mut terms = vec![0.0; n];
    // held; and held with a multiplier that is more than rounding
    let (mut at_rest, mut clear) = (vec![true; n], vec![true; n]);
    let far_out = ratio * x.iter().fold(0.0, |a: f64, v| a.max(v.abs()));
    let mut error = 0.0;
    if let Matrix::Product(p) = h {
        hx = vec![0.0; n];
        if h.mul(x, &mut hx, stop) {
            return Err(Halt);
        }
        hb = vec![0.0; n];
        if any_fixed {
            if h.mul(&fixed, &mut hb, stop) {
                return Err(Halt);
            }
        }
        error = p.error.unwrap_or(0.0) * x.iter().fold(0.0, |a: f64, v| a.max(v.abs())) * (1.0 + 4.0 * f64::EPSILON);
    } else {
        // formed row by row below
        stop.count_product();
        if any_fixed {
            stop.count_product();
        }
    }
    let proved = *convexity == Convexity::Proved;
    let promised = promised.filter(|_| !matches!(convexity, Convexity::Negative { .. }));
    let mut pg = vec![0.0; n];
    let (mut pgn, mut hn) = ([Norm::default(); 2], [Norm::default(); 2]);
    let mut bn = [Norm::default(); 2];
    let (mut quad, mut lin) = (Acc::default(), Acc::default());
    let mut linear_size = 0.0;
    // the two bounds: from dominance and from the promise
    let mut gaps = [0.0f64; 2];
    for j in 0..n {
        if stop.tick(20 * (h.column_len(j, n) + 4)) {
            return Err(Halt);
        }
        let mut r = if hx.is_empty() {
            h.row_acc(j, x)
        } else {
            let mut s = Acc::default();
            s.add(hx[j]);
            s
        };
        quad.add_pair(0.5 * x[j], r.pair());
        lin.add_prod(pr.g[j], x[j]);
        linear_size += (pr.g[j] * x[j]).abs();
        let (l, u) = (pr.l[j], pr.u[j]);
        if l < u {
            whole[j] = r.pair();
            terms[j] = capped(pr.g[j].abs() + if hx.is_empty() { r.size } else { far_out });
            hn[0].add(r.value());
            hn[1].add(scaled(r.value(), unit[j]));
            // the linear term that is left when the fixed variables are substituted
            let mut b = Acc::default();
            if !hb.is_empty() {
                b.add(hb[j]);
            } else if any_fixed {
                b = h.row_acc(j, &fixed);
            }
            b.add(pr.g[j]);
            bn[0].add(b.value());
            bn[1].add(scaled(b.value(), unit[j]));
        }
        r.add(pr.g[j]);
        let v = r.value();
        let e = r.error() + error;
        pg[j] = projected(v, x[j], l, u);
        let rounding = v.abs() <= ROUNDING * terms[j] + error;
        at_rest[j] = held(if rounding { 0.0 } else { pg[j] }, x[j], l, u);
        clear[j] = l == u || at_rest[j] && !rounding;
        let (lo, hi) = (projected(v - e, x[j], l, u), projected(v + e, x[j], l, u));
        let most = crate::acc::top(lo.abs(), hi.abs());
        pgn[0].add(most);
        pgn[1].add(scaled(most, unit[j]));
        // the most that r_j (x_j - w_j) - c_j (x_j - w_j)^2 / 2 can be for l_j <= w_j <= u_j: at most the first term at the bound that r_j
        // points away from, and at most r_j^2 / (2 c_j)
        let far = |rho: f64, dist: f64| if rho > 0.0 && dist > 0.0 { rho * dist + f64::MIN_POSITIVE } else { 0.0 };
        let linear = far(v + e, x[j] - l).max(far(e - v, u - x[j]));
        let rho = v.abs() + e;
        let curved = |c: f64| if l == u || rho == 0.0 { 0.0 } else if c > 0.0 { rho / c * (0.5 * rho) + f64::MIN_POSITIVE } else { f64::INFINITY };
        if proved {
            gaps[0] += if linear == 0.0 { 0.0 } else { linear.min(curved(margin(h, j, n).unwrap_or(0.0))) };
        }
        if let Some(c) = promised {
            gaps[1] += if linear == 0.0 { 0.0 } else { linear.min(curved(c)) };
        }
        if v.is_nan() || e.is_nan() {
            gaps = [f64::INFINITY; 2];
        }
    }
    // the same sizes for the problem that is left when all variables that are held are substituted: neither their cost nor their load on the
    // others is part of its product H_FF x_F. The rounding term counts the variables whose multiplier is only rounding too
    let rest: Vec<f64> = (0..n).map(|j| if at_rest[j] { x[j] } else { 0.0 }).collect();
    let any_rest = rest.iter().any(|v| *v != 0.0);
    if any_rest && matches!(h, Matrix::Product(_)) {
        if rest != fixed && h.mul(&rest, &mut hb, stop) {
            return Err(Halt);
        }
    } else if any_rest {
        stop.count_product();
    } else {
        hb.fill(0.0);
    }
    let (mut face_b, mut face_h, mut face_t) = ([Norm::default(); 2], [Norm::default(); 2], [Norm::default(); 2]);
    for j in (0..n).filter(|&j| !clear[j]) {
        // for a function |g_j| and the load alone: its size times max |x_i| would count variables that have nothing to do with this one
        let t = if hb.is_empty() { terms[j] } else { capped(pr.g[j].abs() + hb[j].abs()) };
        face_t[0].add(t);
        face_t[1].add(scaled(t, unit[j]));
        if at_rest[j] {
            continue;
        }
        if stop.tick(20 * (h.column_len(j, n) + 4)) {
            return Err(Halt);
        }
        let mut b = Acc::default();
        if !hb.is_empty() {
            b.add(hb[j]);
        } else if any_rest {
            b = h.row_acc(j, &rest);
        }
        let (mut own, load) = (Acc::default(), b.pair());
        [whole[j].0, -load.0, whole[j].1, -load.1].into_iter().for_each(|v| own.add(v));
        b.add(pr.g[j]);
        for (k, (s, t)) in face_b.iter_mut().zip(&mut face_h).enumerate() {
            let unit = |v: f64| if k == 0 { v } else { scaled(v, unit[j]) };
            s.add(unit(b.value()));
            t.add(unit(own.value()));
        }
    }
    let known = |k: bool, v: f64| if k && !v.is_nan() { v * up(n) } else { f64::INFINITY };
    let (own, given) = (known(proved, gaps[0]), known(promised.is_some(), gaps[1]));
    let mut sum = quad;
    let (a, b) = lin.pair();
    sum.add(a);
    sum.add(b);
    Ok(Measured {
        pg,
        pg_norm: pgn.map(|v| v.value() * up(n)),
        linear: bn.map(Norm::value),
        reference: [0, 1].map(|k| {
            let left = if at_rest.iter().all(|t| *t) { 0.0 } else { reference(face_b[k].value(), face_h[k].value(), floor[k]) };
            least(reference(bn[k].value(), hn[k].value(), floor[k]), crate::acc::top(left, rounding(face_t[k].value(), tol)))
        }),
        objective: sum.value(),
        gap: own.min(given),
        gap_promised: given < own,
        size: capped((quad.value().abs() + linear_size) / up(n)),
    })
}

/// h_jj minus the sum of the other |h_ij|, as a lower bound; None if that is below 0 or not known.
fn margin(h: &Matrix, j: usize, n: usize) -> Option<f64> {
    let mut s = Acc::default();
    h.column(j, n, |i, a| s.add(if i == j { a } else { -a.abs() }));
    let m = s.value() - s.error();
    // the difference of two floats is itself rounded: one step down where something was rounded before
    let m = if s.error() == 0.0 { m } else { m.next_down() };
    (m >= 0.0).then_some(m)
}

/// Is H diagonally dominant, with a diagonal >= 0? By Gershgorin's theorem it is positive semidefinite then, and so is H - diag(margins).
pub fn dominant(h: &Matrix, n: usize, stop: &Poll) -> Result<bool, Halt> {
    if matches!(h, Matrix::Product(_)) {
        return Ok(false);
    }
    for j in 0..n {
        if stop.tick(4 * h.column_len(j, n)) {
            return Err(Halt);
        }
        if margin(h, j, n).is_none() {
            return Ok(false);
        }
    }
    Ok(true)
}

/// A direction in the plane of two variables along which the diagonal alone shows negative curvature.
pub fn from_diagonal(h: &Matrix, diag: &[f64], stop: &Poll) -> Result<Option<Vec<f64>>, Halt> {
    let n = diag.len();
    if let Some(j) = diag.iter().position(|d| *d < 0.0) {
        let mut v = vec![0.0; n];
        v[j] = 1.0;
        return Ok(Some(v));
    }
    if matches!(h, Matrix::Product(_)) {
        return Ok(None);
    }
    for j in (0..n).filter(|&j| diag[j] == 0.0) {
        if stop.tick(2 * h.column_len(j, n)) {
            return Err(Halt);
        }
        let mut found = None;
        h.column(j, n, |i, a| if a != 0.0 && found.is_none() { found = Some((i, a)) });
        if let Some((k, a)) = found {
            // [0 a; a d]: with v = (-sign(a) c, 1), v'Hv = d - 2 c |a|
            let mut v = vec![0.0; n];
            v[j] = -a.signum() * if diag[k] == 0.0 { 1.0 } else { diag[k] / a.abs() };
            v[k] = 1.0;
            return Ok(Some(v));
        }
    }
    Ok(None)
}

/// v'Hv, and along the way x'Hv.
struct Along {
    /// The error of the function was not given, but assumed.
    assumed: bool,
    /// It was given.
    given: bool,
    value: f64,
    /// Of the sum alone, without what is assumed.
    rounding: f64,
    error: f64,
    /// Negative curvature is claimed only above DUST times this; 0 for a product, whose error is given or assumed.
    size: f64,
    /// sum |v_i h_ij v_j|, or its bound sum |v_i| * ratio * max |v_j| for a product.
    terms: f64,
    slope: Acc,
    slope_error: f64,
    /// sum |x_i h_ij v_j|; for a product sum |x_i (Hv)_i|.
    slope_terms: f64,
}

/// `ratio`: for a product, the largest |Hv| / |v| seen (largest entries).
fn along(h: &Matrix, v: &[f64], x: &[f64], ratio: f64, stop: &Poll) -> Result<Along, Halt> {
    let n = v.len();
    let (mut sum, mut slope) = (Acc::default(), Acc::default());
    let (mut lost, mut slope_error, mut terms, mut slope_terms) = (0.0, 0.0, 0.0, 0.0);
    if let Matrix::Product(p) = h {
        let mut hv = vec![0.0; n];
        if h.mul(v, &mut hv, stop) {
            return Err(Halt);
        }
        let big = v.iter().fold(0.0, |a: f64, t| a.max(t.abs()));
        let e = 1.01 * p.error.unwrap_or(ASSUMED * ratio) * big;
        let mut all = 0.0;
        for j in 0..n {
            sum.add_prod(hv[j], v[j]);
            slope.add_prod(hv[j], x[j]);
            lost += e * v[j].abs();
            slope_error += e * x[j].abs();
            all += v[j].abs();
        }
        let slope_terms = slope.size;
        return Ok(Along { assumed: p.error.is_none(), given: p.error.is_some(), value: sum.value(), rounding: sum.error() + if p.error.is_none() { 0.0 } else { lost }, error: sum.error() + lost, size: 0.0, terms: capped(all * ratio * big), slope, slope_error, slope_terms });
    }
    stop.count_product();
    for (j, &t) in v.iter().enumerate() {
        if stop.tick(10 * h.column_len(j, n)) {
            return Err(Halt);
        }
        if t != 0.0 || x[j] != 0.0 {
            let s = h.row_acc(j, v);
            let rough = if s.error() != 0.0 { f64::MIN_POSITIVE } else { 0.0 };
            sum.add_pair(t, s.pair());
            terms += t.abs() * s.size;
            slope_terms += x[j].abs() * s.size;
            slope.add_pair(x[j], s.pair());
            lost += 1.01 * t.abs() * s.drift() + rough;
            slope_error += 1.01 * x[j].abs() * s.drift() + rough;
        }
    }
    Ok(Along { assumed: false, given: false, value: sum.value(), rounding: sum.error() + lost, error: sum.error() + lost, size: terms, terms: capped(terms), slope, slope_error, slope_terms })
}

/// v'Hv if it is below 0 by more than its error. The largest |v_j| should be about 1. `ratio` as in `along`.
pub fn negative(h: &Matrix, v: &[f64], ratio: f64, stop: &Poll) -> Result<Option<f64>, Halt> {
    let a = along(h, v, v, ratio, stop)?;
    Ok((a.value + a.error < 0.0 && -a.value > DUST * a.size).then_some(a.value))
}

/// Does q fall without end along x + t d? q(x + t d) = q(x) + t slope + t^2 curvature / 2 with slope = d'(Hx + g), curvature = d'Hd.
pub fn prove(h: &Matrix, pr: &Problem, x: &[f64], d: Vec<f64>, ratio: f64, stop: &Poll) -> Result<Option<Ray>, Halt> {
    let a = along(h, &d, x, ratio, stop)?;
    let (mut slope, mut slope_terms) = (a.slope, a.slope_terms);
    for (g, t) in pr.g.iter().zip(&d) {
        slope.add_prod(*g, *t);
        slope_terms += (g * t).abs();
    }
    let error = slope.error() + a.slope_error;
    let down = slope.value() + error < 0.0;
    let defect = if a.value + a.error < 0.0 && -a.value > DUST * a.size || a.value == 0.0 && a.error == 0.0 && down {
        0.0
    } else if (!a.given || a.value.abs() <= a.error) && a.value.abs() + a.rounding <= DUST * a.terms && slope.value() + error < -1e-8 * slope_terms {
        // a quotient that isn't 0 must not become 0: that would be a proof
        ((a.value.abs() + a.rounding) / a.terms * (1.0 + 1e-9)).max(f64::MIN_POSITIVE)
    } else {
        return Ok(None);
    };
    // values with an error that is only assumed prove nothing
    let defect = if a.assumed { ASSUMED } else { defect };
    Ok(Some(Ray { d, curvature: a.value, slope: slope.value(), defect }))
}

/// Tries `dir`, restricted to the directions in which the box is infinite, and the same rounded to small integers.
pub fn ray(h: &Matrix, pr: &Problem, x: &[f64], dir: &[f64], ratio: f64, stop: &Poll) -> Result<Option<Ray>, Halt> {
    let open = |j: usize, t: f64| (t > 0.0 && pr.u[j] == f64::INFINITY) || (t < 0.0 && pr.l[j] == f64::NEG_INFINITY);
    let big = dir.iter().enumerate().fold(0.0, |a: f64, (j, t)| if open(j, *t) { a.max(t.abs()) } else { a });
    if !(big > 0.0 && big.is_finite()) {
        return Ok(None);
    }
    let d: Vec<f64> = dir.iter().enumerate().map(|(j, t)| if open(j, *t) && t.abs() >= 1e-9 * big { t / big } else { 0.0 }).collect();
    let mut whole = None;
    for k in (1..=100).map(f64::from) {
        if stop.tick(d.len()) {
            return Err(Halt);
        }
        if d.iter().all(|t| (t * k - (t * k).round()).abs() <= 1e-5) {
            whole = Some(k);
            break;
        }
    }
    if let Some(k) = whole {
        let r: Vec<f64> = d.iter().map(|t| (t * k).round()).collect();
        if let Some(p) = prove(h, pr, x, r, ratio, stop)? {
            return Ok(Some(p));
        }
    }
    prove(h, pr, x, d, ratio, stop)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn norms() {
        assert!((norm([3e200, -4e200].into_iter()) / 5e200 - 1.0).abs() < 1e-15);
        assert!((norm([3e-200, 4e-200, 0.0].into_iter()) / 5e-200 - 1.0).abs() < 1e-15);
        assert_eq!(norm([].into_iter()), 0.0);
        assert!(norm([1.0, f64::NAN, 2.0].into_iter()).is_nan() && norm([f64::NAN].into_iter()).is_nan());
        assert_eq!(norm([1.0, f64::INFINITY].into_iter()), f64::INFINITY);
    }
    /// A curvature that comes out as 0 is a proof only if nothing was rounded: here the true value is 2^-120.
    #[test]
    fn a_rounded_zero_is_no_proof() {
        let e = (-60f64).exp2();
        let v = [1.0, e, e * e, -1.0, -e];
        let h = Matrix::Sparse { ptr: (0..6).collect(), ind: (0..5).collect(), val: v.to_vec() };
        let pr = Problem { h: crate::Hessian::Dense(&[]), g: &[-1.0; 5], l: &[0.0; 5], u: &[f64::INFINITY; 5], x0: None };
        let r = prove(&h, &pr, &[0.0; 5], vec![1.0; 5], 1.0, &Poll::new(&|| false)).ok().flatten().unwrap();
        assert!(r.curvature == 0.0 && r.defect > 0.0);
        let h = Matrix::Sparse { ptr: (0..6).collect(), ind: (0..5).collect(), val: vec![1.0, 0.5, 0.0, -1.0, -0.5] };
        let r = prove(&h, &pr, &[0.0; 5], vec![1.0; 5], 1.0, &Poll::new(&|| false)).ok().flatten().unwrap();
        assert!(r.curvature == 0.0 && r.defect == 0.0);
    }
    /// A curvature of 1e-9 of the largest one is not rounding, for a product either.
    #[test]
    fn small_curvature_of_a_product() {
        let apply = |v: &[f64], out: &mut [f64]| {
            out[0] = v[0];
            out[1] = 1e-9 * v[1];
        };
        let h = Matrix::Product(crate::Product { apply: &apply, diagonal: None, error: None });
        let pr = Problem { h: crate::Hessian::Dense(&[]), g: &[0.0, -1.0], l: &[0.0; 2], u: &[f64::INFINITY; 2], x0: None };
        assert!(prove(&h, &pr, &[0.0; 2], vec![0.0, 1.0], 1.0, &Poll::new(&|| false)).ok().flatten().is_none());
        assert!(prove(&h, &pr, &[0.0; 2], vec![0.0, 1.0], 1e6, &Poll::new(&|| false)).ok().flatten().is_some_and(|r| r.defect > 0.0));
    }
}
