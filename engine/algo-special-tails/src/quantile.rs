//! Quantiles: the root of ln(tail) = ln(target) in ln x, by Newton's method.
//!
//! The logarithm of each of these variables has a log-concave density, so both ln(tail)s are concave in ln x: from the
//! second step on Newton's method goes to the root from one side.  The smaller tail is used, so p near 0 and q near 0 both
//! keep their digits (1 - p is exact for p >= 1/2).

use super::*;

/// The x > 0 whose lower tail is `target` (`lower`), or its upper one; `law(x)` gives both tails and x times the density.
fn solve(law: impl Fn(f64) -> (f64, f64, f64), start: f64, lower: bool, target: f64) -> f64 {
    let tail = |x: f64| {
        let (p, q, slope) = law(x);
        if lower { (p, slope) } else { (q, -slope) }
    };
    // [lo, hi]: the root lies between them, if a float does
    let (mut lo, mut hi) = (f64::MIN_POSITIVE, f64::MAX);
    if (tail(lo).0 >= target) == lower {
        return 0.0;
    }
    if (tail(hi).0 <= target) == lower {
        return f64::INFINITY;
    }
    let (mut x, mut last) = (start.clamp(lo, hi), f64::INFINITY);
    for _ in 0..2000 {
        let (t, slope) = tail(x);
        if t == target {
            return x;
        }
        if (t < target) == lower {
            lo = x;
        } else {
            hi = x;
        }
        let step = (target / t).ln() * t / slope;
        let next = x * step.exp();
        if !(step.is_finite() && next >= lo && next <= hi) {
            // (outside by a rounding: done)
            if step.abs() < 1e-14 {
                return x;
            }
            let middle = lo.sqrt() * hi.sqrt();
            if !(middle > lo && middle < hi) {
                return x;
            }
            (x, last) = (middle, f64::INFINITY);
            continue;
        }
        x = next;
        if step.abs() < 3e-16 || step.abs() < 1e-9 && step.abs() >= 0.5 * last {
            return x;
        }
        last = step.abs();
    }
    f64::NAN
}

/// Which tail, and its target, for the probability `p` of the lower (`lower`) or the upper one; None outside [0, 1].
fn smaller(p: f64, lower: bool) -> Option<(bool, f64)> {
    (0.0..=1.0).contains(&p).then(|| if p <= 0.5 { (lower, p) } else { (!lower, 1.0 - p) })
}

fn positive(law: impl Fn(f64) -> (f64, f64, f64), start: f64, lower: bool, p: f64) -> f64 {
    match smaller(p, lower) {
        None => f64::NAN,
        Some((lower, 0.0)) => if lower { 0.0 } else { f64::INFINITY },
        Some((lower, target)) => solve(law, start, lower, target),
    }
}

fn gamma_quantile(p: f64, a: f64, lower: bool) -> f64 {
    if !(a > 0.0 && a < f64::INFINITY) {
        return f64::NAN;
    }
    let law = |x: f64| {
        let (p, q) = gamma_pq(a, x);
        (p, q, a * gamma_front(a, x))
    };
    positive(law, a, lower, p)
}

/// The quantile of x/y for x from the beta law (a, b), y = 1 - x.
fn odds_quantile(p: f64, a: f64, b: f64, lower: bool) -> f64 {
    if !(a > 0.0 && b > 0.0 && a < f64::INFINITY && b < f64::INFINITY) {
        return f64::NAN;
    }
    let law = |r: f64| {
        let (x, y) = if r > 1.0 { (1.0 / (1.0 + 1.0 / r), 1.0 / (1.0 + r)) } else { (r / (1.0 + r), 1.0 / (1.0 + r)) };
        let (p, q) = beta_pq(a, b, x, y);
        (p, q, beta_front(a, b, x, y))
    };
    positive(law, a / b, lower, p)
}

/// The x with P(X <= x) = p for X gamma with shape a > 0 and scale 1.
pub fn gamma_ppf(p: f64, a: f64) -> f64 {
    gamma_quantile(p, a, true)
}

/// The x with P(X > x) = q for X gamma with shape a > 0 and scale 1.
pub fn gamma_isf(q: f64, a: f64) -> f64 {
    gamma_quantile(q, a, false)
}

/// The x with P(X <= x) = p for X chi-square with df > 0 degrees of freedom.
pub fn chi2_ppf(p: f64, df: f64) -> f64 {
    2.0 * gamma_quantile(p, 0.5 * df, true)
}

/// The x with P(X > x) = q for X chi-square with df > 0 degrees of freedom.
pub fn chi2_isf(q: f64, df: f64) -> f64 {
    2.0 * gamma_quantile(q, 0.5 * df, false)
}

fn from_odds(r: f64) -> f64 {
    if r > 1.0 { 1.0 / (1.0 + 1.0 / r) } else { r / (1.0 + r) }
}

/// The x with I_x(a, b) = p.
pub fn beta_ppf(p: f64, a: f64, b: f64) -> f64 {
    from_odds(odds_quantile(p, a, b, true))
}

/// The x with 1 - I_x(a, b) = q.
pub fn beta_isf(q: f64, a: f64, b: f64) -> f64 {
    from_odds(odds_quantile(q, a, b, false))
}

fn f_quantile(p: f64, d1: f64, d2: f64, lower: bool) -> f64 {
    if d2 == f64::INFINITY {
        return gamma_quantile(p, 0.5 * d1, lower) / (0.5 * d1);
    }
    odds_quantile(p, 0.5 * d1, 0.5 * d2, lower) * (d2 / d1)
}

/// The x with P(F <= x) = p for F with d1 > 0 and d2 > 0 degrees of freedom (d2 may be infinite).
pub fn f_ppf(p: f64, d1: f64, d2: f64) -> f64 {
    f_quantile(p, d1, d2, true)
}

/// The x with P(F > x) = q for F with d1 > 0 and d2 > 0 degrees of freedom (d2 may be infinite).
pub fn f_isf(q: f64, d1: f64, d2: f64) -> f64 {
    f_quantile(q, d1, d2, false)
}

/// The t >= 0 with P(|T| > t) = p for Student's T with df > 0 degrees of freedom (infinity: the normal law).
pub fn t_two_sided_isf(p: f64, df: f64) -> f64 {
    if !(df > 0.0) {
        return f64::NAN;
    }
    let law = |t: f64| {
        let (inside, outside) = t_both(t, df);
        let slope = if df == f64::INFINITY {
            t * (2.0 / PI).sqrt() * (-0.5 * t * t).exp()
        } else {
            let r = t / df * t;
            // (far out the tail is (c/t)^df)
            if r > 1e40 { df * outside } else { 2.0 * beta_front(0.5, 0.5 * df, r / (1.0 + r), 1.0 / (1.0 + r)) }
        };
        (inside, outside, slope)
    };
    positive(law, 1.0, false, p)
}

/// The t with P(T > t) = q for Student's T with df > 0 degrees of freedom (infinity: the normal law).
pub fn t_isf(q: f64, df: f64) -> f64 {
    if q > 0.5 { -t_two_sided_isf(2.0 * (1.0 - q), df) } else { t_two_sided_isf(2.0 * q, df) }
}

/// The t with P(T <= t) = p for Student's T with df > 0 degrees of freedom (infinity: the normal law).
pub fn t_ppf(p: f64, df: f64) -> f64 {
    0.0 - t_isf(p, df)
}

/// The z with P(Z > z) = q for a standard normal Z.
pub fn norm_isf(q: f64) -> f64 {
    t_isf(q, f64::INFINITY)
}

/// The z with P(Z <= z) = p for a standard normal Z.
pub fn norm_ppf(p: f64) -> f64 {
    t_ppf(p, f64::INFINITY)
}
