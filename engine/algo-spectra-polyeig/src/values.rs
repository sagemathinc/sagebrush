//! Eigenvalues as numbers in one of two charts, and p(t) x for many of them.
use crate::driver::Error;
use crate::scalar::{add_product, plain, shift, View};
use qz::{Cancel, C64};

/// The scaled eigenvalue w = t, or w = 1/t if `rev`, with |t| <= 1. In the second chart the polynomial is the reversed one,
/// p(t) = t^d P(1/t), so p(t) x = 0 has no large numbers in either.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Point {
    pub rev: bool,
    pub t: C64,
}
impl Point {
    /// alpha / beta, beta >= 0. Not for (0, 0).
    pub fn new(alpha: C64, beta: f64) -> Point {
        let b = C64::new(beta, 0.0);
        let rev = alpha.abs() > beta;
        // (+ 0.0: no negative zeros)
        let t = if rev { b.div(alpha) } else { alpha.div(b) };
        Point { rev, t: C64::new(t.re + 0.0, t.im + 0.0) }
    }
    /// 2^e w; what leaves the range on the way becomes 0 or infinite.
    pub fn rescaled(self, e: i32) -> Point {
        let t = shift(self.t, if self.rev { -e } else { e });
        if t.is_finite() && t.abs() <= 1.0 {
            return Point { rev: self.rev, t };
        }
        let m = crate::scalar::exponent(self.t.abs());
        let near = C64::ONE.div(shift(self.t, -m));
        let t = shift(near, if self.rev { e - m } else { -e - m });
        Point { rev: !self.rev, t: C64::new(t.re + 0.0, t.im + 0.0) }
    }
    /// log2 |w|
    pub fn log2(self) -> f64 {
        let l = self.t.abs().log2();
        if self.rev { -l } else { l }
    }
    pub fn conj(self) -> Point {
        Point { rev: self.rev, t: C64::new(self.t.re, 0.0 - self.t.im) }
    }
    /// Ascending |w|, then ascending argument in (-pi, pi]; infinity is the largest.
    pub fn order(&self, o: &Point) -> std::cmp::Ordering {
        let size = |p: &Point| (p.rev, if p.rev { -p.t.abs() } else { p.t.abs() });
        let angle = |p: &Point| if p.rev { (0.0 - p.t.im).atan2(p.t.re) } else { p.t.im.atan2(p.t.re) };
        let (a, b) = (size(self), size(o));
        a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(angle(self).total_cmp(&angle(o)))
    }
    /// (alpha, beta) with alpha / beta = 2^e w: the larger of |alpha|, beta is 1 (or both are within a factor of 2 of each
    /// other's reciprocals if the quotient is beyond 2^+-900). None if even that can't be written.
    pub fn pair(self, e: i32) -> Option<(C64, f64)> {
        let m = self.t.abs();
        if m == 0.0 {
            return Some(if self.rev { (C64::ONE, 0.0) } else { (C64::ZERO, 1.0) });
        }
        // w = u 2^k with 1 <= |u| < 4, about
        let l = crate::scalar::exponent(m);
        let near = shift(self.t, -l);
        // (no negative zeros: they would turn the argument pi into -pi)
        let tidy = |z: C64| C64::new(z.re + 0.0, z.im + 0.0);
        let (u, k) = if self.rev { (C64::ONE.div(near), -l) } else { (near, l) };
        let k = k + e;
        let a = u.abs();
        if k.abs() <= 900 {
            return Some(if k < 0 || (k == 0 && a <= 1.0) { (tidy(shift(u, k)), 1.0) } else { (tidy(u.unscale(a)), shift(1.0 / a, -k)) });
        }
        if k.abs() > 2000 {
            return None;
        }
        Some((tidy(shift(u, k - k / 2)), shift(1.0, -(k / 2))))
    }
    /// 2^e w as a number: infinite or 0 where it is beyond the range.
    pub fn value(self, e: i32) -> C64 {
        if self.t == C64::ZERO {
            return if self.rev { C64::new(f64::INFINITY, 0.0) } else { C64::ZERO };
        }
        let l = crate::scalar::exponent(self.t.abs());
        let near = shift(self.t, -l);
        let z = if self.rev { shift(C64::ONE.div(near), e - l) } else { shift(near, e + l) };
        if z.is_finite() { C64::new(z.re + 0.0, z.im + 0.0) } else { C64::new(f64::INFINITY, 0.0) }
    }
}

/// The scaled polynomial, complex, with the 2-norms of its coefficients.
pub(crate) struct Poly {
    pub n: usize,
    pub a: Vec<Vec<C64>>,
    pub norm: Vec<f64>,
}
impl Poly {
    /// The coefficient of t^i in the chart.
    pub fn at(&self, rev: bool, i: usize) -> usize {
        if rev { self.a.len() - 1 - i } else { i }
    }
    /// sum |t|^i ||A_i||
    pub fn weight(&self, p: Point) -> f64 {
        let r = p.t.abs();
        (0..self.a.len()).rev().fold(0.0, |s, i| s * r + self.norm[self.at(p.rev, i)])
    }
    /// p(t) as a matrix
    pub fn matrix(&self, p: Point) -> Vec<C64> {
        let d = self.a.len() - 1;
        let mut m = self.a[self.at(p.rev, d)].clone();
        for i in (0..d).rev() {
            m.iter_mut().zip(&self.a[self.at(p.rev, i)]).for_each(|(m, a)| *m = *m * p.t + *a);
        }
        m
    }
    /// ||p(t) x|| / (weight ||x||) for each column x of `x`, or ||x^H p(t)|| if `left`.
    pub fn errors(&self, points: &[Point], x: &[C64], left: bool, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let n = self.n;
        let mut out = Vec::with_capacity(points.len());
        for (points, x) in points.chunks(128).zip(x.chunks(128 * n)) {
            let parts = self.parts(x, left, cancel)?;
            for (j, p) in points.iter().enumerate() {
                let c = j * n..(j + 1) * n;
                let t = if left { p.t.conj() } else { p.t };
                let mut r = vec![C64::ZERO; n];
                for i in (0..self.a.len()).rev() {
                    r.iter_mut().zip(&parts[self.at(p.rev, i)][c.clone()]).for_each(|(r, a)| *r = *r * t + *a);
                }
                out.push(size(&r) / (self.weight(*p) * size(&x[c])));
            }
        }
        Ok(out)
    }
    /// y^H p(t) x
    pub fn value(&self, p: Point, x: &[C64], y: &[C64]) -> C64 {
        let n = self.n;
        let mut r = vec![C64::ZERO; n];
        for i in (0..self.a.len()).rev() {
            r.iter_mut().for_each(|r| *r = *r * p.t);
            add_product(n, 1, n, 1.0, plain(&self.a[self.at(p.rev, i)], n), plain(x, n), &mut r, n);
        }
        r.iter().zip(y).fold(C64::ZERO, |s, (r, y)| s + y.conj() * *r)
    }
    /// y^H p'(t) x for columns x and y
    pub fn slopes(&self, points: &[Point], x: &[C64], y: &[C64], cancel: Cancel) -> Result<Vec<C64>, Error> {
        let n = self.n;
        let mut out = Vec::with_capacity(points.len());
        for ((points, x), y) in points.chunks(128).zip(x.chunks(128 * n)).zip(y.chunks(128 * n)) {
            let parts = self.parts(x, false, cancel)?;
            for (j, p) in points.iter().enumerate() {
                let c = j * n..(j + 1) * n;
                let mut r = vec![C64::ZERO; n];
                for i in (1..self.a.len()).rev() {
                    r.iter_mut().zip(&parts[self.at(p.rev, i)][c.clone()]).for_each(|(r, a)| *r = *r * p.t + a.scale(i as f64));
                }
                out.push(r.iter().zip(&y[c]).fold(C64::ZERO, |s, (r, y)| s + y.conj() * *r));
            }
        }
        Ok(out)
    }
    /// A_i X, or A_i^H X, for all i.
    fn parts(&self, x: &[C64], adj: bool, cancel: Cancel) -> Result<Vec<Vec<C64>>, Error> {
        let (n, k) = (self.n, x.len() / self.n);
        let mut parts = Vec::with_capacity(self.a.len());
        for a in &self.a {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let mut c = vec![C64::ZERO; n * k];
            add_product(n, k, n, 1.0, View { a, ld: n, adj }, plain(x, n), &mut c, n);
            parts.push(c);
        }
        Ok(parts)
    }
}

/// The 2-norm of a vector. Scaled first: residuals can be so small that their squares would vanish.
pub(crate) fn size(x: &[C64]) -> f64 {
    let top = crate::scalar::largest(x);
    if !(1e-100..1e100).contains(&top) && top > 0.0 && top.is_finite() {
        let e = crate::scalar::exponent(top);
        return shift(crate::scalar::frobenius(&crate::scalar::shifted(x, -e)), e);
    }
    crate::scalar::frobenius(x)
}
/// 2-norm 1, and the first of the largest entries (up to 1e-6) real and positive. False for a zero or infinite vector.
pub(crate) fn normalize(x: &mut [C64]) -> bool {
    let top = x.iter().fold(0.0f64, |m, z| if z.abs1().is_nan() { f64::NAN } else { m.max(z.abs1()) });
    if !(top > 0.0 && top.is_finite()) {
        return false;
    }
    let e = crate::scalar::exponent(top);
    x.iter_mut().for_each(|z| *z = shift(*z, -e));
    let top = x.iter().fold(0.0f64, |m, z| m.max(z.abs()));
    let i = x.iter().position(|z| z.abs() >= top * (1.0 - 1e-6)).unwrap_or(0);
    let u = x[i].unit().conj();
    let s = size(x);
    if u != C64::ONE {
        x.iter_mut().for_each(|z| *z = *z * u);
        x[i].im = 0.0;
    }
    x.iter_mut().for_each(|z| *z = C64::new(z.re / s + 0.0, z.im / s + 0.0));
    true
}
