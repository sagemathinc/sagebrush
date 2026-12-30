//! Replacing marked elements: `filloutliers`.
//!
//! The derivatives of `pchip`, `makima` and `spline` follow scipy/interpolate/_cubic.py of SciPy 1.18.1
//! (LICENSE-SCIPY.txt).

use crate::dd::{exponent, ldexp, max_abs, two_sum};
use crate::moving::check_samples;
use crate::{filled, gathered, Error};

const MANY: &str = "too many elements to fill";

/// What takes a marked element's place.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Fill {
    Value(f64),
    /// The center of the thresholds.
    Center,
    /// The lower threshold below it, the upper one above it; the element itself between them.
    Clip,
    /// The last element before it that is neither marked nor NaN.
    Previous,
    Next,
    /// The nearer of the two, the next one at equal distance.
    Nearest,
    Linear,
    /// Not-a-knot. Loses digits, and in the end all, where the known points' distances are 1e6 times apart or more.
    Spline,
    Pchip,
    Makima,
}

/// The thresholds of [`crate::Outliers`]: one value each, or one for each element.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Thresholds<'a> {
    pub lower: &'a [f64],
    pub upper: &'a [f64],
    pub center: Option<&'a [f64]>,
}

fn sign(a: f64) -> f64 {
    if a > 0.0 {
        1.0
    } else if a < 0.0 {
        -1.0
    } else {
        0.0
    }
}

fn pchip_end(h0: f64, h1: f64, m0: f64, m1: f64) -> f64 {
    let d = ((2.0 * h0 + h1) * m0 - h0 * m1) / (h0 + h1);
    if sign(d) != sign(m0) {
        0.0
    } else if sign(m0) != sign(m1) && d.abs() > 3.0 * m0.abs() {
        3.0 * m0
    } else {
        d
    }
}

/// The interpolant's derivatives at the knots; h and m are the knots' distances and the slopes between them.
fn derivatives(h: &[f64], m: &[f64], how: Fill) -> Result<Vec<f64>, Error> {
    let n = h.len() + 1;
    if n == 2 {
        return Ok(vec![m[0]; 2]);
    }
    Ok(match how {
        Fill::Pchip => {
            let mut d = filled(0.0, n, 1, MANY)?;
            for i in 1..n - 1 {
                let (a, b) = (m[i - 1], m[i]);
                if sign(a) == sign(b) && a != 0.0 {
                    let (w1, w2) = (2.0 * h[i] + h[i - 1], h[i] + 2.0 * h[i - 1]);
                    d[i] = 1.0 / ((w1 / a + w2 / b) / (w1 + w2));
                }
            }
            d[0] = pchip_end(h[0], h[1], m[0], m[1]);
            d[n - 1] = pchip_end(h[n - 2], h[n - 3], m[n - 2], m[n - 3]);
            d
        }
        Fill::Makima => {
            // (two slopes more at each end, by linear extrapolation)
            let mut s = filled(0.0, n + 3, 1, MANY)?;
            s[2..n + 1].copy_from_slice(m);
            s[1] = 2.0 * s[2] - s[3];
            s[0] = 2.0 * s[1] - s[2];
            s[n + 1] = 2.0 * s[n] - s[n - 1];
            s[n + 2] = 2.0 * s[n + 1] - s[n];
            let w = |a: f64, b: f64| (b - a).abs() + 0.5 * (b + a).abs();
            let d = (0..n).map(|i| {
                let (f1, f2) = (w(s[i + 2], s[i + 3]), w(s[i], s[i + 1]));
                if f1 + f2 == 0.0 {
                    0.5 * (s[i + 3] + s[i])
                } else {
                    s[i + 1] + f2 / (f1 + f2) * (s[i + 2] - s[i + 1])
                }
            });
            gathered(n, d, MANY)?
        }
        _ if n == 3 => {
            // (the parabola through three points)
            let c = (m[1] - m[0]) / (h[0] + h[1]);
            vec![m[0] - c * h[0], m[0] + c * h[0], m[1] + c * h[1]]
        }
        _ => {
            // (the not-a-knot spline: a tridiagonal system for the derivatives)
            let (mut diag, mut b) = (filled(0.0, n, 1, MANY)?, filled(0.0, n, 1, MANY)?);
            let up = |i: usize| if i == 0 { h[0] + h[1] } else { h[i - 1] };
            let low = |i: usize| if i == n - 1 { h[n - 3] + h[n - 2] } else { h[i] };
            let d = h[0] + h[1];
            diag[0] = h[1];
            b[0] = ((h[0] + 2.0 * d) * h[1] * m[0] + h[0] * h[0] * m[1]) / d;
            for i in 1..n - 1 {
                diag[i] = 2.0 * (h[i - 1] + h[i]);
                b[i] = 3.0 * (h[i] * m[i - 1] + h[i - 1] * m[i]);
            }
            let d = h[n - 2] + h[n - 3];
            diag[n - 1] = h[n - 3];
            b[n - 1] = (h[n - 2] * h[n - 2] * m[n - 3] + (2.0 * d + h[n - 2]) * h[n - 3] * m[n - 2]) / d;
            for i in 1..n {
                let f = low(i) / diag[i - 1];
                diag[i] -= f * up(i - 1);
                b[i] -= f * b[i - 1];
            }
            b[n - 1] /= diag[n - 1];
            for i in (0..n - 1).rev() {
                b[i] = (b[i] - up(i) * b[i + 1]) / diag[i];
            }
            b
        }
    })
}

/// `x` with its marked elements replaced.  The interpolating methods use the elements that are neither marked nor
/// NaN, and continue their first and last piece beyond them; where a method has nothing to work from (one known
/// element for an interpolation, none on that side for previous and next) the result is NaN.
pub fn fill_outliers(
    x: &[f64], marked: &[bool], thresholds: Option<Thresholds>, how: Fill, samples: Option<&[f64]>,
) -> Result<Vec<f64>, Error> {
    if marked.len() != x.len() {
        return Err(Error::Shape("there must be one flag for each element"));
    }
    if let Some(t) = samples {
        check_samples(t, x.len())?;
    }
    let mut out = gathered(x.len(), x.iter().copied(), MANY)?;
    // (a quarter of very large sample points, whose differences could overflow)
    let quarter = if samples.is_some_and(|t| max_abs(t) > 1e300) { 0.25 } else { 1.0 };
    let at = |i: usize| samples.map_or(i as f64, |t| t[i] * quarter);
    let gaps = || (0..x.len()).filter(|&i| marked[i]);
    let one = |v: &[f64], i: usize| if v.len() == 1 { v[0] } else { v[i] };
    let fits = |v: &[f64]| v.len() == 1 || v.len() == x.len();
    match how {
        Fill::Value(v) => gaps().for_each(|i| out[i] = v),
        Fill::Center | Fill::Clip => {
            let t = thresholds.ok_or(Error::Argument("this fill method needs the thresholds"))?;
            if !fits(t.lower) || !fits(t.upper) || !t.center.map_or(true, fits) {
                return Err(Error::Shape("there must be one threshold, or one for each element"));
            }
            if how == Fill::Clip {
                for i in gaps() {
                    let (l, u) = (one(t.lower, i), one(t.upper, i));
                    out[i] = if x[i] < l { l } else if x[i] > u { u } else { x[i] };
                }
            } else {
                let c = t.center.ok_or(Error::Argument("this detection method has no center"))?;
                gaps().for_each(|i| out[i] = one(c, i));
            }
        }
        _ => {
            let known = gathered(x.len(), (0..x.len()).filter(|&i| !marked[i] && !x[i].is_nan()), MANY)?;
            let curve = matches!(how, Fill::Linear | Fill::Spline | Fill::Pchip | Fill::Makima);
            // (the curves on values over a power of 2, so that no difference overflows; the largest stays near 2^500, for
            // much smaller values far from it must keep their digits)
            let e = exponent(known.iter().fold(0.0, |s: f64, &i| s.max(x[i].abs())));
            let e = if e > 500 { e - 500 } else { e.min(0) };
            let y = |i: usize| ldexp(x[i], -e);
            // (and the sample points over a power of 2, the known ones about 1 apart in all: the slopes and their products
            // with the distances then have the size of the values)
            let far = known.last().map_or(0, |&j| exponent(at(j) - at(known[0])));
            let apart = |i: usize, j: usize| ldexp(at(j) - at(i), -far);
            let (mut h, mut d) = (Vec::new(), Vec::new());
            if curve && how != Fill::Linear && known.len() > 1 {
                h = gathered(known.len(), known.windows(2).map(|p| apart(p[0], p[1])), MANY)?;
                let m = gathered(known.len(), known.windows(2).zip(&h).map(|(p, h)| (y(p[1]) - y(p[0])) / h), MANY)?;
                d = derivatives(&h, &m, how)?;
            }
            // (the number of known elements before i)
            let mut k = 0;
            for i in gaps() {
                while known.get(k).is_some_and(|&j| j < i) {
                    k += 1;
                }
                let before = if k > 0 { Some(known[k - 1]) } else { None };
                let after = known.get(k).copied();
                let value = |j: Option<usize>| j.map_or(f64::NAN, |j| x[j]);
                out[i] = match how {
                    Fill::Previous => value(before),
                    Fill::Next => value(after),
                    Fill::Nearest => match (before, after) {
                        (Some(p), Some(q)) => if nearer(at(p), at(i), at(q)) { x[q] } else { x[p] },
                        (p, q) => value(p.or(q)),
                    },
                    _ if known.len() < 2 => f64::NAN,
                    _ => {
                        let j = k.clamp(1, known.len() - 1) - 1;
                        let (p, q) = (known[j], known[j + 1]);
                        // (the place in the piece, 0 to 1: no power of a distance is needed)
                        let s = apart(p, i) / apart(p, q);
                        let rise = y(q) - y(p);
                        let v = if how == Fill::Linear {
                            y(p) + s * rise
                        } else {
                            // (the cubic with the values and derivatives of the piece's ends)
                            let (d0, d1) = (d[j] * h[j], d[j + 1] * h[j]);
                            let c = d0 + d1 - 2.0 * rise;
                            y(p) + s * (d0 + s * (rise - d0 - c + s * c))
                        };
                        ldexp(v, e)
                    }
                };
            }
        }
    }
    Ok(out)
}

/// Whether q is at most as far from i as p is, p < i < q, without rounding: p + q <= 2 i.
fn nearer(p: f64, i: f64, q: f64) -> bool {
    let (s, e) = two_sum(p, q);
    s < 2.0 * i || s == 2.0 * i && e <= 0.0
}
