//! Weighted least squares for scattered points, with the penalty lambda * integral (Laplacian f)^2.
use crate::conv::{check_degree, Convention, Pair, RealCoeffs, CANON};
use crate::grid::lanes;
use crate::legendre::{sectoral, Column, W};
use crate::scaled::{exponent, ldexp, Sc};
use crate::transform::Points;
use crate::{poll, zeros, Cancel, Error, Pace, MAX_VALUES};
use std::f64::consts::SQRT_2;

/// The choice of the smoothing parameter lambda.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Penalty {
    /// lambda = 0: plain weighted least squares.
    None,
    /// A given lambda > 0.
    Fixed(f64),
    /// The minimiser of the generalised cross-validation function.
    Gcv,
}

/// Where the search for the minimum of the cross-validation function ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchEnd {
    /// A minimum inside the search interval.
    Interior,
    /// At the smallest lambda of the interval: the data ask for no smoothing (for example data without noise).
    Lower,
    /// At the largest lambda of the interval, 10^6 s1^2: at the points the fit is a constant to about 6 digits. (If the points lie
    /// close together, it can still be far from this constant elsewhere.)
    Upper,
}

/// The answer of `fit`.
#[derive(Debug, Clone, PartialEq)]
pub struct Fit {
    pub coeffs: RealCoeffs,
    /// The lambda used.
    pub lambda: f64,
    /// sqrt((1/n) sum w_i (y_i - f(x_i))^2)
    pub rms_residual: f64,
    /// The trace of the influence matrix; without a penalty the number of coefficients.
    pub effective_dof: f64,
    /// The cross-validation function at lambda; `None` if n equals the effective degrees of freedom (0/0).
    pub gcv: Option<f64>,
    /// Without a penalty: the 2-norm condition number of the matrix sqrt(w_i) Y_j(x_i). With a penalty:
    /// sqrt((F^2 + lambda)/(sk^2 + lambda)), where F^2 = (1/n) sum_i w_i sum_(l>0) (Y_lm(x_i)/(l(l+1)))^2 and sk is the smallest singular
    /// value of the problem in standard form (SPEC.md, section 5); 1 for degree 0.
    pub condition: f64,
    /// Only for `Penalty::Gcv`.
    pub search: Option<SearchEnd>,
}

/// The matrix of the orthonormal real harmonics (cos and sin, without phase), one column (length n) after the other, in the order
/// (0,0), (1,0), (1,1,cos), (1,1,sin), (2,0), ...; row i multiplied by `row[i]`.
fn design(points: &Points, lmax: usize, row: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = points.len();
    let mut a = zeros::<f64>(n * (lmax + 1) * (lmax + 1))?;
    let (rings, turns) = (points.rings()?, points.turns()?);
    let seeds = sectoral(lmax)?;
    let mut pace = Pace::new(cancel);
    for m in 0..=lmax {
        poll(cancel)?;
        let col = Column::new(lmax, seeds[m], m)?;
        let h = if m == 0 { 1.0 } else { SQRT_2 };
        for (b, block) in rings.chunks(W).enumerate() {
            pace.step(256 * (lmax - m + 1))?;
            let (s, t) = lanes(block);
            col.run(&s, &t, |i, p| {
                let l = m + i;
                for (w, r) in block.iter().enumerate() {
                    let at = b * W + w;
                    let x = if r.north.is_none() && i % 2 == 1 { -p[w] } else { p[w] } * h * row[at];
                    let (sn, cs) = (m as f64 * turns[at]).sin_cos();
                    if m == 0 {
                        a[l * l * n + at] = x;
                    } else {
                        a[(l * l + 2 * m - 1) * n + at] = x * cs;
                        a[(l * l + 2 * m) * n + at] = x * sn;
                    }
                }
            });
        }
    }
    Ok(a)
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            s[i] += x[i] * y[i];
        }
    }
    tail + s.iter().sum::<f64>()
}

/// Columns and rows with a norm below 2^-300 are taken as 0: their squares would underflow, and a reflection made with a wrong norm
/// isn't orthogonal. (The matrices here have norms of the size of 1/sqrt(n).)
const TINY: f64 = f64::from_bits((1023 - 300) << 52);

/// Applies I - v v^T/h to x.
fn reflect(v: &[f64], h: f64, x: &mut [f64]) {
    let f = dot(v, x) / h;
    x.iter_mut().zip(v).for_each(|(x, v)| *x -= f * v);
}

/// The first k steps of the Householder QR of the matrix `a` (columns of length n >= k); `y` becomes Q^T y. After all
/// steps the upper triangle of the first rows of `a` is R.
fn qr(a: &mut [f64], n: usize, k: usize, y: &mut [f64], cancel: Cancel) -> Result<(), Error> {
    let mut pace = Pace::new(cancel);
    for j in 0..k {
        poll(cancel)?;
        let (left, right) = a.split_at_mut((j + 1) * n);
        let v = &mut left[j * n + j..];
        let norm = dot(v, v).sqrt();
        if norm < TINY {
            v.iter_mut().for_each(|x| *x = 0.0);
            continue;
        }
        let diag = if v[0] > 0.0 { -norm } else { norm };
        // H = I - v v^T/h with v = x - diag e_1, h = norm (norm + |x_1|)
        let h = norm * (norm + v[0].abs());
        v[0] -= diag;
        for x in right.chunks_exact_mut(n) {
            pace.step(n - j)?;
            reflect(v, h, &mut x[j..]);
        }
        reflect(v, h, &mut y[j..]);
        v.iter_mut().for_each(|x| *x = 0.0);
        v[0] = diag;
    }
    Ok(())
}

/// The singular value decomposition of a matrix M (rows q long, given as `x`: `count` rows of length q + 1, the last entry being
/// the right hand side of that row) in the form min |M c - z|: triples (s, z rotated), and the unit right singular vectors in x.
/// One-sided Jacobi rotations of the rows.
fn jacobi(x: &mut [f64], q: usize, count: usize, cancel: Cancel) -> Result<Vec<(f64, f64)>, Error> {
    let len = q + 1;
    // Pairs of rows with a cosine above `tol` are rotated; the rows count as orthogonal when a sweep has met no cosine above `stop`,
    // which is above the rounding noise of the cosines. That the last sweep began with small cosines (1e-9, say) is not enough: where singular
    // values are nearly equal the angles are large whatever the cosines are, and a rotation puts cosines of the old size into other pairs.
    let tol = 1e-15;
    let stop = 4.0 * f64::EPSILON * (q as f64).sqrt();
    let mut done = false;
    let mut norms = zeros::<f64>(count)?;
    let mut pace = Pace::new(cancel);
    for _ in 0..60 {
        for (i, s) in norms.iter_mut().enumerate() {
            let r = &mut x[i * len..i * len + q];
            *s = dot(r, r);
            if *s < TINY * TINY {
                r.iter_mut().for_each(|x| *x = 0.0);
                *s = 0.0;
            }
        }
        let mut worst = 0.0f64;
        for i in 0..count {
            poll(cancel)?;
            for j in i + 1..count {
                pace.step(2 * len)?;
                let (left, right) = x.split_at_mut(j * len);
                let (a, b) = (&mut left[i * len..i * len + len], &mut right[..len]);
                let (aa, bb) = (norms[i], norms[j]);
                if aa == 0.0 || bb == 0.0 {
                    continue;
                }
                let ab = dot(&a[..q], &b[..q]);
                let c = ab.abs() / (aa.sqrt() * bb.sqrt());
                worst = worst.max(c);
                if c <= tol {
                    continue;
                }
                let z = (bb - aa) / (2.0 * ab);
                let t = z.signum() / (z.abs() + z.hypot(1.0));
                let cs = 1.0 / t.hypot(1.0);
                let sn = cs * t;
                for (a, b) in a.iter_mut().zip(b.iter_mut()) {
                    let (u, v) = (*a, *b);
                    *a = cs * u - sn * v;
                    *b = sn * u + cs * v;
                }
                // by subtraction unless digits cancel
                let next = |old: f64, d: f64, r: &[f64]| if old + d > 0.5 * old { old + d } else { dot(&r[..q], &r[..q]) };
                norms[i] = next(aa, -t * ab, a);
                norms[j] = next(bb, t * ab, b);
            }
        }
        if worst <= stop {
            done = true;
            break;
        }
    }
    if !done {
        return Err(Error::Convergence);
    }
    let mut out = zeros::<(f64, f64)>(count)?;
    for (r, o) in x.chunks_exact_mut(len).zip(out.iter_mut()) {
        let s = dot(&r[..q], &r[..q]).sqrt();
        if s > 0.0 {
            r[..q].iter_mut().for_each(|v| *v /= s);
        }
        *o = (s, r[q]);
    }
    Ok(out)
}

/// The rows of the reduced problem for `jacobi`, and the squared norm of the part of y outside of the column space.
fn reduce(a: &mut [f64], n: usize, k: usize, y: &mut [f64], cancel: Cancel) -> Result<(Vec<f64>, usize, f64), Error> {
    let (rows, rest) = if n > k {
        qr(a, n, k, y, cancel)?;
        (k, dot(&y[k..], &y[k..]))
    } else {
        (n, 0.0)
    };
    let mut x = zeros::<f64>(rows * (k + 1))?;
    let mut pace = Pace::new(cancel);
    for (i, r) in x.chunks_exact_mut(k + 1).enumerate() {
        pace.step(4 * k)?;
        for (j, v) in r[..k].iter_mut().enumerate() {
            *v = a[j * n + i];
        }
        r[k] = y[i];
    }
    Ok((x, rows, rest))
}

/// The function f of degree <= lmax that minimises
///   (1/n) sum_i w_i (y_i - f(x_i))^2 + lambda * integral (Laplacian f)^2
/// (the integral is sum_lm (l(l+1))^2 c_lm^2 for orthonormal coefficients). `weights`: positive, or `None` for all 1.
pub fn fit(points: &Points, values: &[f64], weights: Option<&[f64]>, lmax: usize, penalty: Penalty, conv: Convention, cancel: Cancel) -> Result<Fit, Error> {
    check_degree(lmax)?;
    let n = points.len();
    let m = (lmax + 1) * (lmax + 1);
    for v in std::iter::once(values).chain(weights) {
        if v.len() != n {
            return Err(Error::Length { expected: n, got: v.len() });
        }
        if let Some(index) = v.iter().position(|x| !x.is_finite()) {
            return Err(Error::NonFinite { index });
        }
    }
    if n == 0 {
        return Err(Error::Undetermined { condition: f64::INFINITY });
    }
    if n > MAX_VALUES / m {
        return Err(Error::TooLarge);
    }
    if weights.is_some_and(|w| w.iter().any(|&w| w <= 0.0)) {
        return Err(Error::Parameter("the weights must be positive"));
    }
    if let Penalty::Fixed(x) = penalty {
        if !(x > 0.0 && x.is_finite()) {
            return Err(Error::Parameter("lambda must be positive and finite"));
        }
    }
    if penalty == Penalty::None && n < m {
        return Err(Error::Undetermined { condition: f64::INFINITY });
    }
    // values and weights are scaled to a largest value in [1, 2)
    let ey = exponent(values.iter().fold(0.0f64, |m, x| m.max(x.abs())));
    let ew = weights.map_or(0, |w| exponent(w.iter().fold(0.0f64, |m, &x| m.max(x))));
    let nf = n as f64;
    let mut row = zeros::<f64>(n)?;
    let mut y = zeros::<f64>(n)?;
    for i in 0..n {
        row[i] = (weights.map_or(1.0, |w| ldexp(w[i], -ew)) / nf).sqrt();
        y[i] = row[i] * ldexp(values[i], -ey);
    }
    let mut a = design(points, lmax, &row, cancel)?;
    let limit = 1.0 / (f64::EPSILON * n.max(m) as f64);

    let mut c = zeros::<f64>(m)?;
    let mut out = if penalty == Penalty::None {
        let (mut x, rows, rest) = reduce(&mut a, n, m, &mut y, cancel)?;
        let sv = jacobi(&mut x, m, rows, cancel)?;
        let (hi, lo) = extremes(&sv);
        let condition = if lo > 0.0 { hi / lo } else { f64::INFINITY };
        if condition > limit {
            return Err(Error::Undetermined { condition });
        }
        for (r, &(s, z)) in x.chunks_exact(m + 1).zip(&sv) {
            c.iter_mut().zip(r).for_each(|(c, v)| *c += z / s * v);
        }
        let gcv = (n > m).then(|| rest / ((n - m) as f64 / nf).powi(2));
        Reduced { lambda: 0.0, rss: rest, dof: m as f64, gcv, condition, search: None }
    } else {
        // the constant has no penalty: one reflection splits it off; the other unknowns become l(l+1) c_lm
        let mut eigen = zeros::<f64>(m)?;
        for l in 1..=lmax {
            eigen[l * l..(l + 1) * (l + 1)].iter_mut().for_each(|e| *e = (l * (l + 1)) as f64);
        }
        let size2: f64 = a.chunks_exact(n).zip(&eigen).skip(1).map(|(c, e)| dot(c, c) / (e * e)).sum();
        qr(&mut a, n, 1, &mut y, cancel)?;
        let mut first = zeros::<f64>(m)?;
        for (j, f) in first.iter_mut().enumerate() {
            *f = a[j * n];
        }
        let mut pace = Pace::new(cancel);
        for j in 1..m {
            pace.step(4 * n)?;
            for i in 1..n {
                a[(j - 1) * (n - 1) + i - 1] = a[j * n + i] / eigen[j];
            }
        }
        let (mut x, rows, rest) = reduce(&mut a, n - 1, m - 1, &mut y[1..], cancel)?;
        let mut sv = jacobi(&mut x, m - 1, rows, cancel)?;
        // what is left of the matrix without the constant can be rounding noise only (all points at one place): singular values
        // that small are 0
        let noise = f64::EPSILON * (n.max(m) + 16) as f64 * size2.sqrt();
        sv.iter_mut().filter(|s| s.0 <= noise).for_each(|s| s.0 = 0.0);
        let (hi, mut lo) = extremes(&sv);
        if rows < m - 1 {
            lo = 0.0;
        }
        let curve = Curve { sv: &sv, rest, n };
        let (lambda, search) = match penalty {
            Penalty::Fixed(v) => (ldexp(v, -ew), None),
            _ if m == 1 => (1.0, Some(SearchEnd::Upper)),
            // every lambda gives the same constant
            _ if hi == 0.0 => return Err(Error::Undetermined { condition: f64::INFINITY }),
            _ => {
                let (v, e) = curve.minimum(1e-16 * hi * hi, 1e6 * hi * hi);
                (v, Some(e))
            }
        };
        if !(lambda > 0.0 && lambda.is_finite()) {
            return Err(Error::Range);
        }
        let condition = if m == 1 { 1.0 } else { ((size2 + lambda) / (lo * lo + lambda)).sqrt() };
        if condition > limit {
            return Err(Error::Undetermined { condition });
        }
        for (r, &(s, z)) in x.chunks_exact(m).zip(&sv) {
            let f = z * s / (s * s + lambda);
            c[1..].iter_mut().zip(r).for_each(|(c, v)| *c += f * v);
        }
        for j in 1..m {
            c[j] /= eigen[j];
        }
        c[0] = (y[0] - dot(&first[1..], &c[1..])) / first[0];
        let (rss, free) = curve.at(lambda);
        let gcv = (free > 0.0).then(|| rss / (free / nf).powi(2));
        Reduced { lambda, rss, dof: nf - free, gcv, condition, search }
    };
    out.lambda = ldexp(out.lambda, ew);
    let half = ew.div_euclid(2);
    let rms = out.rss.sqrt() * if ew - 2 * half == 1 { SQRT_2 } else { 1.0 };
    let mut f = RealCoeffs::zeros(lmax, conv)?;
    let mut p = zeros::<Pair>(lmax + 1)?;
    for l in 0..=lmax {
        let wide = |j: usize| Sc::new(c[l * l + j]).shift(ey);
        p[0] = [wide(0), Sc::default()];
        for (k, p) in p[..=l].iter_mut().enumerate().skip(1) {
            *p = [wide(2 * k - 1), wide(2 * k)];
        }
        f.store(l, CANON, &p)?;
    }
    let rms_residual = ldexp(rms, ey + half);
    if !out.lambda.is_finite() || !rms_residual.is_finite() {
        return Err(Error::Range);
    }
    Ok(Fit {
        coeffs: f,
        lambda: out.lambda,
        rms_residual,
        effective_dof: out.dof,
        gcv: out.gcv.map(|v| ldexp(v, 2 * ey + ew)).filter(|v| v.is_finite()),
        condition: out.condition,
        search: out.search,
    })
}

struct Reduced {
    lambda: f64,
    rss: f64,
    dof: f64,
    gcv: Option<f64>,
    condition: f64,
    search: Option<SearchEnd>,
}

/// The residual and the cross-validation function in terms of the singular values.
struct Curve<'a> {
    sv: &'a [(f64, f64)],
    rest: f64,
    n: usize,
}

impl Curve<'_> {
    /// (the sum of squares of the residuals, n - trace of the influence matrix)
    fn at(&self, lambda: f64) -> (f64, f64) {
        let mut rss = self.rest;
        let mut free = (self.n - 1 - self.sv.len()) as f64;
        for &(s, z) in self.sv {
            let g = lambda / (s * s + lambda);
            rss += (g * z) * (g * z);
            free += g;
        }
        (rss, free)
    }

    fn value(&self, log: f64) -> f64 {
        let (rss, free) = self.at(log.exp());
        rss / (free * free)
    }

    /// The smallest value on a logarithmic grid, refined by golden section.
    fn minimum(&self, lo: f64, hi: f64) -> (f64, SearchEnd) {
        const STEPS: usize = 256;
        let (a, b) = (lo.ln(), hi.ln());
        let at = |i: usize| a + (b - a) * (i as f64 / STEPS as f64);
        let mut best = (f64::INFINITY, 0);
        for i in 0..=STEPS {
            let v = self.value(at(i));
            if v < best.0 {
                best = (v, i);
            }
        }
        let near = best.0 * (1.0 + 1e-12);
        if self.value(b) <= near {
            return (hi, SearchEnd::Upper);
        }
        if self.value(a) <= near {
            return (lo, SearchEnd::Lower);
        }
        let (mut p, mut q) = (at(best.1 - 1), at(best.1 + 1));
        let g = 0.5 * (5f64.sqrt() - 1.0);
        let (mut u, mut v) = (q - g * (q - p), p + g * (q - p));
        let (mut fu, mut fv) = (self.value(u), self.value(v));
        for _ in 0..60 {
            if fu <= fv {
                (q, v, fv) = (v, u, fu);
                u = q - g * (q - p);
                fu = self.value(u);
            } else {
                (p, u, fu) = (u, v, fv);
                v = p + g * (q - p);
                fv = self.value(v);
            }
        }
        ((0.5 * (p + q)).exp(), SearchEnd::Interior)
    }
}

fn extremes(sv: &[(f64, f64)]) -> (f64, f64) {
    sv.iter().fold((0.0f64, f64::INFINITY), |m, s| (m.0.max(s.0), m.1.min(s.0)))
}
