//! Removing a piecewise polynomial trend: MATLAB's `detrend`.

use crate::dd::{exponent, ldexp, max_abs};
use crate::linalg::{Qr, EPS};
use crate::moving::check_samples;
use crate::{filled, room, sort_by, Cancel, Error, NanFlag};

/// The trend: a polynomial of degree at most `degree` between any two neighbouring breakpoints.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Trend<'a> {
    pub degree: usize,
    /// In sample-point units, in any order; those before the first sample point, at it, or after the last do nothing.
    pub breaks: &'a [f64],
    /// Whether the pieces must meet at the breakpoints.
    pub continuous: bool,
}

/// (t - a)/(b - a) mapped to [-1, 1].
fn local(t: f64, a: f64, b: f64) -> f64 {
    // (a quarter of large ones, whose differences could overflow)
    let q = if a.abs().max(b.abs()) > 1e300 { 0.25 } else { 1.0 };
    let (t, a, b) = (t * q, a * q, b * q);
    ((t - a) - (b - t)) / (b - a)
}

/// The Legendre polynomials P_0, ..., P_{k-1} at s.
fn legendre(s: f64, k: usize) -> Vec<f64> {
    let mut p = Vec::with_capacity(k.max(2));
    p.push(1.0);
    p.push(s);
    for j in 2..k {
        let i = j as f64;
        p.push(((2.0 * i - 1.0) * s * p[j - 1] - (i - 1.0) * p[j - 2]) / i);
    }
    p.truncate(k);
    p
}

/// x less its projection on the columns of the m by n matrix a.
fn residual(a: Vec<f64>, m: usize, n: usize, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let q = Qr::new(a, m, n, m.max(n) as f64 * EPS, cancel)?;
    let mut y = x.to_vec();
    q.qt(&mut y);
    y[..q.rank].iter_mut().for_each(|v| *v = 0.0);
    q.q(&mut y);
    Ok(y)
}

/// `x` less its least-squares trend.  NaN values make everything NaN, or with `Omit` stay NaN and are left out of
/// the fit; infinite values make everything NaN.  An element at a breakpoint belongs to the piece after it.
pub fn detrend(x: &[f64], trend: Trend, samples: Option<&[f64]>, nan: NanFlag, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = x.len();
    room(n, 1, "too many elements")?;
    if let Some(t) = samples {
        check_samples(t, n)?;
    }
    if trend.breaks.iter().any(|b| !b.is_finite()) {
        return Err(Error::Argument("the breakpoints must be finite"));
    }
    let known: Vec<usize> = (0..n).filter(|&i| !x[i].is_nan()).collect();
    let top = max_abs(x);
    if (known.len() < n && nan == NanFlag::Include) || known.is_empty() || top.is_infinite() {
        return Ok(vec![f64::NAN; n]);
    }
    // (large data over a power of 2, so that no sum overflows; the largest stays near 2^900, for much smaller values in
    // another piece must keep their digits)
    let k = (exponent(top) - 900).max(0);
    let t: Vec<f64> = known.iter().map(|&i| samples.map_or((i + 1) as f64, |t| t[i])).collect();
    let v: Vec<f64> = known.iter().map(|&i| ldexp(x[i], -k)).collect();
    let m = t.len();
    let mut knots = vec![t[0]];
    let mut b: Vec<f64> = trend.breaks.iter().copied().filter(|&b| b > t[0] && b <= t[m - 1]).collect();
    if trend.continuous {
        // (the piece from the last element on has one point, which the piece before it passes through as well)
        b.retain(|&b| b < t[m - 1]);
    }
    sort_by(&mut b, cancel, f64::total_cmp)?;
    b.dedup();
    knots.extend(b);
    let pieces = knots.len();
    knots.push(t[m - 1]);
    // (the elements of piece j)
    let run = |j: usize| {
        let from = t.partition_point(|&s| s < knots[j]);
        let to = if j + 1 == pieces { m } else { t.partition_point(|&s| s < knots[j + 1]) };
        (from, to)
    };
    let r = if !trend.continuous || pieces == 1 || trend.degree == 0 {
        let mut r = Vec::with_capacity(m);
        // (a continuous piecewise constant is one constant)
        let whole = trend.continuous && trend.degree == 0;
        for j in 0..if whole { 1 } else { pieces } {
            let (from, to) = if whole { (0, m) } else { run(j) };
            let len = to - from;
            if len == 0 {
                continue;
            }
            if trend.degree >= len - 1 {
                // (such a polynomial passes through all points)
                r.resize(r.len() + len, 0.0);
                continue;
            }
            let cols = trend.degree + 1;
            let mut a = filled(0.0, len, cols, "the trend has too many coefficients")?;
            for i in 0..len {
                cancel.every(i)?;
                let s = local(t[from + i], t[from], t[to - 1]);
                for (c, p) in legendre(s, cols).into_iter().enumerate() {
                    a[c * len + i] = p;
                }
            }
            r.extend(residual(a, len, cols, &v[from..to], cancel)?);
        }
        r
    } else {
        // (hat functions at the knots, which give the values there, and for each piece polynomials that vanish at
        // its ends; with p elements in a piece degree p + 1 already allows any values)
        let extra: Vec<usize> = (0..pieces).map(|j| run(j)).map(|(f, e)| trend.degree.min(e - f + 1) - 1).collect();
        let cols = extra.iter().try_fold(pieces + 1, |s, &e| room(s.saturating_add(e), 1, "the trend has too many coefficients"))?;
        let mut a = filled(0.0, m, cols, "the trend has too many coefficients")?;
        let mut at = pieces + 1;
        for (j, &e) in extra.iter().enumerate() {
            let (from, to) = run(j);
            for i in from..to {
                cancel.every(i)?;
                let s = local(t[i], knots[j], knots[j + 1]);
                a[j * m + i] = 0.5 * (1.0 - s);
                a[(j + 1) * m + i] = 0.5 * (1.0 + s);
                for (c, p) in legendre(s, e).into_iter().enumerate() {
                    a[(at + c) * m + i] = (1.0 - s) * (1.0 + s) * p;
                }
            }
            at += e;
        }
        residual(a, m, cols, &v, cancel)?
    };
    let mut out = vec![f64::NAN; n];
    known.iter().zip(&r).for_each(|(&i, &v)| out[i] = ldexp(v, k));
    Ok(out)
}
