//! A spline with one or more components: evaluation, derivative, antiderivative, integral.
//!
//! `derivative` and `antiderivative` adapted from splder and splantider of SciPy 1.18.1, scipy/interpolate/_fitpack_impl.py
//! (BSD 3-clause, LICENSE-SCIPY.txt). The integral is written from the definition of the polar form; see SPEC.md.

use crate::{no_infinities, cells, finite_input, finite_result, zeros, Cancel, Error, Meter, MAX_CELLS};
use bspline::{Design, Knots, Outside};

/// What evaluation does with a point outside [t_k, t_n].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Beyond {
    /// Continue the first or last polynomial piece.
    Extrapolate,
    /// The value 0 (also for derivatives).
    Zero,
    /// `Error::Outside`.
    Raise,
    /// The value at the nearer end. Derivatives continue the first or last piece, as with `Extrapolate` (what SciPy does).
    Boundary,
    /// NaN.
    Nan,
    /// Move the point into [t_k, t_n) by multiples of t_n - t_k; t_n itself counts as t_k.
    Periodic,
}

/// What the spline is outside [t_k, t_n] when it is integrated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Extent {
    Zero,
    Extrapolate,
    Periodic,
}

/// sum_i c_i B_{i,k}(x), c_i a row of `dim` numbers.
#[derive(Clone, Debug)]
pub struct BSpline {
    knots: Knots,
    c: Vec<f64>,
    dim: usize,
}

const CHUNK: usize = 1024;

/// x moved into [a, b) by multiples of b-a. NaN if x is not finite or b-a overflows.
fn wrap(x: f64, a: f64, b: f64) -> f64 {
    if x >= a && x < b {
        return x;
    }
    let r = a + (x - a).rem_euclid(b - a);
    // rounding can bring the sum to b, which is a again
    if r >= b {
        a
    } else {
        r
    }
}

/// At t_n and beyond, a spline of degree 0 has the value of its last coefficient, also when the last interval is empty: the
/// interpolant of degree 0 has its last datum there. The basis kernel would take the last interval that isn't empty.
pub(crate) fn last_step(knots: &Knots, x: f64, offset: usize) -> usize {
    let n = knots.count();
    if knots.degree() == 0 && x >= knots.knots()[n] {
        n - 1
    } else {
        offset
    }
}

/// `Knots::design` with `last_step`.
pub(crate) fn design(knots: &Knots, xs: &[f64], nu: usize, outside: Outside, meter: &mut Meter) -> Result<Design, bspline::Error> {
    let mut d = knots.design(xs, nu, outside, meter.raw())?;
    if knots.degree() == 0 {
        for (o, &x) in d.offset.iter_mut().zip(xs) {
            *o = last_step(knots, x, *o);
        }
    }
    Ok(d)
}

/// The rows of the basis derivatives at `xs`; a point whose row is not finite gets NaN.
fn rows(knots: &Knots, xs: &[f64], nu: usize, meter: &mut Meter) -> Result<Design, Error> {
    match design(knots, xs, nu, Outside::Extrapolate, meter) {
        Ok(d) => Ok(d),
        Err(bspline::Error::Overflow(_)) => {
            let width = knots.degree() + 1;
            let mut d = Design { offset: Vec::new(), data: Vec::new(), width, ncols: knots.count() };
            for &x in xs {
                meter.tick(width * width)?;
                match knots.basis(x, nu, true) {
                    Ok((offset, row)) => {
                        d.offset.push(last_step(knots, x, offset));
                        d.data.extend_from_slice(&row);
                    }
                    Err(_) => {
                        d.offset.push(0);
                        d.data.resize(d.data.len() + width, f64::NAN);
                    }
                }
            }
            Ok(d)
        }
        Err(e) => Err(e.into()),
    }
}

impl BSpline {
    /// Knots t, degree k, and `dim` numbers for each of the t.len()-k-1 basis functions (one row per function).
    pub fn new(t: &[f64], c: &[f64], k: usize, dim: usize) -> Result<BSpline, Error> {
        let knots = Knots::new(t, k)?;
        if dim == 0 || c.len() != cells(knots.count(), dim)? {
            return Err(Error::Length);
        }
        finite_input(c)?;
        let mut own = zeros(c.len())?;
        own.copy_from_slice(c);
        Ok(BSpline { knots, c: own, dim })
    }

    /// For results computed here: `Overflow` instead of `NotFinite`.
    pub(crate) fn computed(t: &[f64], c: Vec<f64>, k: usize, dim: usize) -> Result<BSpline, Error> {
        finite_result(t)?;
        finite_result(&c)?;
        let knots = Knots::new(t, k)?;
        if c.len() != cells(knots.count(), dim)? {
            return Err(Error::Length);
        }
        Ok(BSpline { knots, c, dim })
    }

    pub fn knots(&self) -> &[f64] {
        self.knots.knots()
    }

    pub fn coefficients(&self) -> &[f64] {
        &self.c
    }

    pub fn degree(&self) -> usize {
        self.knots.degree()
    }

    pub fn dim(&self) -> usize {
        self.dim
    }

    /// Number of basis functions.
    pub fn count(&self) -> usize {
        self.knots.count()
    }

    /// (t_k, t_n)
    pub fn interval(&self) -> (f64, f64) {
        let t = self.knots();
        (t[self.degree()], t[self.count()])
    }

    pub(crate) fn basis(&self) -> &Knots {
        &self.knots
    }

    /// The derivative of order `nu` at the points `xs`: one row of `dim` numbers per point. A NaN point gives NaN, and so does a
    /// point where the value, or a basis function, is too large for a double.
    pub fn eval(&self, xs: &[f64], nu: usize, beyond: Beyond, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut out = zeros(cells(xs.len(), self.dim)?)?;
        let mut meter = Meter::new(cancel)?;
        let (a, b) = self.interval();
        let w = self.degree() + 1;
        let mut moved = Vec::with_capacity(CHUNK.min(xs.len()));
        for (part, (xs, out)) in xs.chunks(CHUNK).zip(out.chunks_mut(CHUNK.saturating_mul(self.dim))).enumerate() {
            moved.clear();
            for (i, &x) in xs.iter().enumerate() {
                let outside = x < a || x > b;
                if outside && beyond == Beyond::Raise {
                    return Err(Error::Outside(part * CHUNK + i));
                }
                moved.push(match beyond {
                    Beyond::Boundary if nu == 0 && !x.is_nan() => x.clamp(a, b),
                    Beyond::Periodic => wrap(x, a, b),
                    Beyond::Zero | Beyond::Nan if outside => a,
                    _ => x,
                });
            }
            let d = rows(&self.knots, &moved, nu, &mut meter)?;
            for (i, (row, out)) in d.data.chunks_exact(w).zip(out.chunks_exact_mut(self.dim)).enumerate() {
                meter.tick(w * self.dim)?;
                let c = &self.c[d.offset[i] * self.dim..];
                for (&h, c) in row.iter().zip(c.chunks_exact(self.dim)) {
                    for (o, c) in out.iter_mut().zip(c) {
                        *o += h * c;
                    }
                }
                if xs[i] < a || xs[i] > b {
                    match beyond {
                        Beyond::Zero => out.fill(0.0),
                        Beyond::Nan => out.fill(f64::NAN),
                        _ => {}
                    }
                }
            }
        }
        no_infinities(&mut out);
        Ok(out)
    }

    /// All derivatives of orders 0..=k at one point of the interval, one row of `dim` numbers per order.
    pub fn derivatives(&self, x: f64) -> Result<Vec<f64>, Error> {
        let (k, dim) = (self.degree(), self.dim);
        let (offset, rows) = match self.knots.basis_all(x, k, false) {
            Err(bspline::Error::PointOutside(_)) => return Err(Error::Outside(0)),
            r => r?,
        };
        let offset = last_step(&self.knots, x, offset);
        let mut out = zeros(cells(k + 1, dim)?)?;
        for (row, out) in rows.chunks_exact(k + 1).zip(out.chunks_exact_mut(dim)) {
            for (&h, c) in row.iter().zip(self.c[offset * dim..].chunks_exact(dim)) {
                for (o, c) in out.iter_mut().zip(c) {
                    *o += h * c;
                }
            }
        }
        finite_result(&out)?;
        Ok(out)
    }

    /// The spline that is the derivative of order `nu` <= k, of degree k-nu.
    pub fn derivative(&self, nu: usize) -> Result<BSpline, Error> {
        if nu > self.degree() {
            return Err(Error::Degree);
        }
        let (mut c, mut k, dim) = (self.c.clone(), self.degree(), self.dim);
        let mut t = self.knots();
        for _ in 0..nu {
            let n = t.len() - k - 1;
            for i in 0..n - 1 {
                let d = t[i + k + 1] - t[i + 1];
                if d == 0.0 {
                    return Err(Error::NotDifferentiable);
                }
                for j in 0..dim {
                    c[i * dim + j] = (c[(i + 1) * dim + j] - c[i * dim + j]) * k as f64 / d;
                }
            }
            c.truncate((n - 1) * dim);
            t = &t[1..t.len() - 1];
            k -= 1;
        }
        BSpline::computed(t, c, k, dim)
    }

    /// An antiderivative of order `nu`, of degree k+nu. Its first coefficients are 0.
    pub fn antiderivative(&self, nu: usize, cancel: Cancel) -> Result<BSpline, Error> {
        let top = self.degree().checked_add(nu).filter(|&d| d < MAX_CELLS / 4).ok_or(Error::Degree)?;
        let (dim, old) = (self.dim, self.knots());
        cells(self.count() + nu, dim)?;
        let mut meter = Meter::new(cancel)?;
        let mut t = zeros(old.len() + 2 * nu)?;
        t[nu..nu + old.len()].copy_from_slice(old);
        t[..nu].fill(old[0]);
        t[nu + old.len()..].fill(old[old.len() - 1]);
        let mut c = zeros((self.count() + nu) * dim)?;
        c[..self.c.len()].copy_from_slice(&self.c);
        let mut n = self.count();
        for (step, k) in (self.degree()..top).enumerate() {
            // the knots of this step are old, with step+1 copies of each end more after it
            let t = &t[nu - step..];
            let mut sum = vec![0.0; dim];
            for i in 0..n {
                meter.tick(dim)?;
                let d = t[i + k + 1] - t[i];
                for (v, s) in c[i * dim..(i + 1) * dim].iter_mut().zip(&mut sum) {
                    let add = *v * d;
                    *v = *s / (k + 1) as f64;
                    *s += add;
                }
            }
            for (v, s) in c[n * dim..(n + 1) * dim].iter_mut().zip(&sum) {
                *v = s / (k + 1) as f64;
            }
            n += 1;
        }
        BSpline::computed(&t, c, top, dim)
    }

    /// The integral from a to b, one number per component.
    pub fn integrate(&self, a: f64, b: f64, extent: Extent, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut meter = Meter::new(cancel)?;
        let mut total = vec![0.0; self.dim];
        for (w, piece) in integrals(&self.knots, a, b, extent, &mut meter)? {
            for (row, c) in w.iter().zip(self.c.chunks_exact(self.dim)) {
                meter.tick(self.dim)?;
                if *row != 0.0 {
                    for (o, c) in total.iter_mut().zip(c) {
                        *o += piece * row * c;
                    }
                }
            }
        }
        finite_result(&total)?;
        Ok(total)
    }
}

/// Lists of the integrals of all basis functions, each with a factor; the integral from a to b is the sum of the products.
pub(crate) fn integrals(knots: &Knots, a: f64, b: f64, extent: Extent, meter: &mut Meter) -> Result<Vec<(Vec<f64>, f64)>, Error> {
    if a.is_nan() {
        return Err(Error::NotFinite(0));
    }
    if b.is_nan() {
        return Err(Error::NotFinite(1));
    }
    let (a, b, sign) = if a <= b { (a, b, 1.0) } else { (b, a, -1.0) };
    let (lo, hi) = (knots.knots()[knots.degree()], knots.knots()[knots.count()]);
    if extent != Extent::Zero {
        finite_input(&[a, b])?;
    }
    if a == b {
        return Ok(Vec::new());
    }
    Ok(match extent {
        Extent::Zero => {
            let (a, b) = (a.max(lo), b.min(hi));
            if a < b {
                vec![(basis_integrals(knots, a, b, meter)?, sign)]
            } else {
                Vec::new()
            }
        }
        Extent::Extrapolate => vec![(basis_integrals(knots, a, b, meter)?, sign)],
        Extent::Periodic => {
            let period = hi - lo;
            let length = b - a;
            if !(period.is_finite() && length.is_finite()) {
                return Err(Error::Overflow);
            }
            let left = length % period;
            let whole = ((length - left) / period).round();
            let mut list = Vec::new();
            if whole > 0.0 {
                list.push((basis_integrals(knots, lo, hi, meter)?, sign * whole));
            }
            let a = wrap(a, lo, hi);
            let end = a + left;
            if left > 0.0 {
                if a < end.min(hi) {
                    list.push((basis_integrals(knots, a, end.min(hi), meter)?, sign));
                }
                let rest = left - (hi - a);
                if lo + rest > lo {
                    list.push((basis_integrals(knots, lo, lo + rest, meter)?, sign));
                }
            }
            list
        }
    })
}

/// The integrals over [a, b], a < b, of all basis functions, the first and last piece continued beyond the interval.
fn basis_integrals(knots: &Knots, a: f64, b: f64, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let (t, k) = (knots.knots(), knots.degree());
    let n = knots.count();
    let (lo, hi) = (knots.find(t[k], false)?, knots.find(t[n], false)?);
    let (first, last) = (knots.find(a, true)?, knots.find(b, true)?);
    let mut out = zeros(n)?;
    // Functions whose support lies in [a, b]: their integral is (t_{i+k+1} - t_i)/(k+1).
    let mut whole = vec![false; n];
    for i in first.saturating_sub(k)..=last {
        let continued = (a < t[k] && i <= lo) || (b > t[n] && i + k >= hi);
        if !continued && t[i] >= a && t[i + k + 1] <= b && t[i] >= t[k] && t[i + k + 1] <= t[n] {
            whole[i] = true;
            out[i] = (t[i + k + 1] - t[i]) / (k + 1) as f64;
        }
    }
    meter.tick(n)?;
    let mut b = b;
    if k == 0 && b > t[n] && t[n - 1] == t[n] {
        // see `last_step`
        out[n - 1] = b - a.max(t[n]);
        b = t[n];
        if a >= b {
            finite_result(&out)?;
            return Ok(out);
        }
    }
    // the polar forms of the functions of one piece at one set of arguments, and their sums
    let (mut row, mut sum) = (vec![0.0; k + 1], vec![0.0; k + 1]);
    for ell in first..=last {
        meter.tick(k + 1)?;
        if t[ell] == t[ell + 1] || whole[ell - k..=ell].iter().all(|&w| w) {
            continue;
        }
        let u = if ell == first { a } else { t[ell] };
        let v = if ell == last { b } else { t[ell + 1] };
        if u >= v {
            continue;
        }
        // The integral is (v-u)/(k+1) times the sum of the Bezier coefficients on [u, v], which are the values of the polar
        // form at (u, .., u, v, .., v).
        sum.fill(0.0);
        for vs in 0..=k {
            meter.tick((k + 1) * (k + 1))?;
            row.fill(0.0);
            row[k] = 1.0;
            for j in (1..=k).rev() {
                let x = if j <= vs { v } else { u };
                for i in j..=k {
                    let (ta, tb) = (t[ell - k + i], t[ell + 1 + i - j]);
                    let w = tb * 0.5 - ta * 0.5;
                    let r = row[i];
                    row[i - 1] += (tb * 0.5 - x * 0.5) / w * r;
                    row[i] = (x * 0.5 - ta * 0.5) / w * r;
                }
            }
            for (s, r) in sum.iter_mut().zip(&row) {
                *s += r;
            }
        }
        for (r, s) in sum.iter().enumerate() {
            if !whole[ell - k + r] {
                out[ell - k + r] += s * ((v - u) / (k + 1) as f64);
            }
        }
    }
    finite_result(&out)?;
    Ok(out)
}
