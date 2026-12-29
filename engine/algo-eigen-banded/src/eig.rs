//! Eigenvalues of symmetric tridiagonal matrices: Sturm counts, bisection, closed forms.
use crate::error::*;
use crate::num::{frexp, pow2};

struct Scaled {
    d: Vec<f64>,
    /// squares of the off-diagonal entries
    e2: Vec<f64>,
    pivmin: f64,
    /// T was multiplied by 2^k
    k: i64,
    /// all eigenvalues of the scaled matrix are in [-bound, bound]
    bound: f64,
}

fn mul2(x: f64, k: i64) -> f64 {
    let h = k / 2;
    x * pow2(h) * pow2(k - h)
}

fn scaled(d: &[f64], e: &[f64]) -> Result<Scaled> {
    if e.len() != d.len().saturating_sub(1) {
        return Err(Error::Shape("the off-diagonal must have n - 1 entries"));
    }
    all_finite(d)?;
    all_finite(e)?;
    let m = d.iter().chain(e).fold(0.0f64, |m, v| m.max(v.abs()));
    let k = if m == 0.0 { 0 } else { -frexp(m).1 };
    let (mut ds, mut es) = (copied(d)?, copied(e)?);
    ds.iter_mut().for_each(|v| *v = mul2(*v, k));
    es.iter_mut().for_each(|v| *v = mul2(*v, k) * mul2(*v, k));
    // entries are below 1, so rows sum to less than 3
    Ok(Scaled { d: ds, e2: es, pivmin: f64::MIN_POSITIVE, k, bound: 3.0 })
}

impl Scaled {
    /// Adapted from LAPACK 3.3.1 dlaebz.f (the count loop).
    fn count(&self, x: f64, t: &mut Ticker) -> Result<usize> {
        let mut c = 0;
        let mut q = 1.0;
        for i in 0..self.d.len() {
            t.tick(1)?;
            let s = if i == 0 { 0.0 } else { self.e2[i - 1] / q };
            // this order: SPEC.md, the count is exact for slightly different off-diagonal entries
            q = (self.d[i] - x) - s;
            if q.abs() <= self.pivmin {
                q = -self.pivmin;
            }
            c += (q < 0.0) as usize;
        }
        Ok(c)
    }
}

/// The number of eigenvalues <= x of the symmetric tridiagonal matrix (d, e), exact for a matrix within rounding of it.
pub fn sturm_count(d: &[f64], e: &[f64], x: f64, cancel: Cancel) -> Result<usize> {
    if x.is_nan() {
        return Err(Error::NonFinite { index: 0 });
    }
    let s = scaled(d, e)?;
    s.count(mul2(x, s.k).clamp(-4.0, 4.0), &mut Ticker::new(cancel))
}

/// The eigenvalues in (lo, hi], ascending, multiple ones repeated; bisection down to neighbouring doubles
/// (or 2^-54 of the matrix's size, whichever is larger). lo, hi may be infinite.
pub fn eigenvalues_in(d: &[f64], e: &[f64], lo: f64, hi: f64, cancel: Cancel) -> Result<Vec<f64>> {
    if lo.is_nan() || hi.is_nan() {
        return Err(Error::NonFinite { index: 0 });
    }
    let s = scaled(d, e)?;
    let mut out: Vec<f64> = Vec::new();
    if d.is_empty() || lo >= hi {
        return Ok(out);
    }
    if d.iter().chain(e).all(|v| *v == 0.0) {
        // no size to measure the bisection's steps by
        return zeros(if lo < 0.0 && hi >= 0.0 { d.len() } else { 0 });
    }
    let mut t = Ticker::new(cancel);
    let clip = |x: f64| mul2(x, s.k).clamp(-s.bound, s.bound);
    let (a, b) = (clip(lo), clip(hi));
    let (na, nb) = (s.count(a, &mut t)?, s.count(b, &mut t)?);
    out.try_reserve_exact(nb.saturating_sub(na)).map_err(|_| Error::TooLarge)?;
    let mut stack = vec![(a, na, b, nb)];
    while let Some((a, na, b, nb)) = stack.pop() {
        if nb <= na {
            continue;
        }
        let mid = a + (b - a) / 2.0;
        if mid <= a || mid >= b || b - a <= f64::EPSILON / 4.0 {
            (na..nb).for_each(|_| out.push(mul2(b, -s.k).clamp(lo, hi)));
            continue;
        }
        let nm = s.count(mid, &mut t)?.clamp(na, nb);
        // the left half is taken from the stack first
        stack.push((mid, nm, b, nb));
        stack.push((a, na, mid, nm));
    }
    fits(&out)?;
    Ok(out)
}

/// Which corner entries differ from the diagonal b; r = sqrt(ac).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Corner {
    /// b and b
    Plain,
    /// one corner b - r
    OneMinus,
    /// one corner b + r
    OnePlus,
    /// both corners b - r
    BothMinus,
    /// both corners b + r
    BothPlus,
    /// one corner b - r, the other b + r
    Mixed,
}

/// Eigenvalues, ascending, of the n by n tridiagonal matrix with a below, b on, c above the diagonal, ac >= 0 (Yueh 2005).
/// ac < 0 (complex eigenvalues) is refused.
pub fn toeplitz_eigenvalues(n: usize, a: f64, b: f64, c: f64, corner: Corner) -> Result<Vec<f64>> {
    all_finite(&[a, b, c])?;
    if (a < 0.0 && c > 0.0) || (a > 0.0 && c < 0.0) {
        return Err(Error::Shape("the off-diagonal entries must have the same sign"));
    }
    let r = a.abs().sqrt() * c.abs().sqrt();
    let mut out = zeros(n)?;
    let nf = n as f64;
    for (i, v) in out.iter_mut().enumerate() {
        // largest first in the formulas
        let k = (n - i) as f64;
        let (p, q) = match corner {
            Corner::Plain => (k, nf + 1.0),
            Corner::OneMinus => (2.0 * k, 2.0 * nf + 1.0),
            Corner::OnePlus => (2.0 * k - 1.0, 2.0 * nf + 1.0),
            Corner::Mixed => (2.0 * k - 1.0, 2.0 * nf),
            Corner::BothMinus => (k, nf),
            Corner::BothPlus => (k - 1.0, nf),
        };
        // cos(pi p/q) = sin(pi (q - 2p) / (2q)), exact zero in the middle
        *v = b + 2.0 * (r * (std::f64::consts::PI * (q - 2.0 * p) / (2.0 * q)).sin());
    }
    fits(&out)?;
    Ok(out)
}
