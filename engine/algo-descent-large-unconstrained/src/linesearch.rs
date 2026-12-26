//! Moré and Thuente's line search (sections 2 to 4 of their paper), extended by the approximate condition of Hager
//! and Zhang near rounding level and by a barrier where the function isn't finite.

use crate::{Error, StepKind};

/// Result of [`line_search`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SearchOutcome {
    /// The accepted step; if `kind` is `None`, the better end of the last bracket (0 if no trial gave the decrease asked for).
    pub alpha: f64,
    pub f: f64,
    pub slope: f64,
    /// `None`: no step with sufficient decrease was found.
    pub kind: Option<StepKind>,
    pub evaluations: usize,
    /// The largest |phi(a) - phi(0)| over the last three finite trials.
    pub change: f64,
    /// phi fell below -1e300.
    pub unbounded: bool,
}

pub(crate) struct Rules {
    pub c1: f64,
    pub c2: f64,
    pub noise: f64,
    pub max_evaluations: usize,
}

#[derive(Clone, Copy)]
struct Pt {
    a: f64,
    /// phi(a) - phi(0) as the interpolation sees it
    f: f64,
    g: f64,
    /// phi(a) as computed
    raw: f64,
}

/// Minimiser of the cubic with the values and slopes of two points, if it has one.
fn cubic(p: Pt, q: Pt) -> Option<f64> {
    let h = q.a - p.a;
    let theta = p.g + q.g - 3.0 * ((q.f - p.f) / h);
    let s = theta.abs().max(p.g.abs()).max(q.g.abs());
    if !(s > 0.0) || !s.is_finite() {
        return None;
    }
    let rad = (theta / s) * (theta / s) - (p.g / s) * (q.g / s);
    if rad < 0.0 {
        return None;
    }
    // c'(p.a + t h) = p.g - 2 (p.g + theta) t + (p.g + q.g + 2 theta) t^2; the root where c' rises (h > 0)
    let gamma = if h > 0.0 { s * rad.sqrt() } else { -s * rad.sqrt() };
    let den = q.g - p.g + 2.0 * gamma;
    let t = (gamma + q.g - theta) / den;
    let m = q.a - h * t;
    if m.is_finite() { Some(m) } else { None }
}

/// Minimiser of the parabola with p's value and slope and q's value.
fn parabola(p: Pt, q: Pt) -> f64 {
    let h = q.a - p.a;
    p.a + 0.5 * h * (p.g / (p.g - (q.f - p.f) / h))
}

fn secant(p: Pt, q: Pt) -> f64 {
    q.a + (p.a - q.a) * (q.g / (q.g - p.g))
}

/// Find a step along which `phi` (value and slope) satisfies the strong Wolfe conditions.
///
/// `f0`, `slope0` < 0: phi(0) and phi'(0). `first`: first trial. `longest`: largest step allowed (it may be infinite).
/// The conditions are phi(a) <= f0 + c1 a slope0 and |phi'(a)| <= c2 |slope0|; `noise` is relative to |f0|.
#[allow(clippy::too_many_arguments)]
pub fn line_search(
    phi: &mut dyn FnMut(f64) -> (f64, f64),
    f0: f64,
    slope0: f64,
    first: f64,
    longest: f64,
    c1: f64,
    c2: f64,
    noise: f64,
    max_evaluations: usize,
) -> Result<SearchOutcome, Error> {
    if !f0.is_finite() || !slope0.is_finite() {
        return Err(Error::NonFiniteInput);
    }
    if !(slope0 < 0.0) {
        return Err(Error::BadOption("slope0"));
    }
    if !(first > 0.0 && first.is_finite()) {
        return Err(Error::BadOption("first"));
    }
    if !(longest > 0.0) {
        return Err(Error::BadOption("longest"));
    }
    if !(c1 > 0.0 && c1 < 0.5) {
        return Err(Error::BadOption("c1"));
    }
    if !(c2 > c1 && c2 < 1.0) {
        return Err(Error::BadOption("c2"));
    }
    if !(noise >= 0.0 && noise < 1.0) {
        return Err(Error::BadOption("noise"));
    }
    if max_evaluations == 0 {
        return Err(Error::BadOption("max_evaluations"));
    }
    let rules = Rules { c1, c2, noise, max_evaluations };
    search(&mut |a| Some(phi(a)), f0, slope0, first, longest, &rules).ok_or(Error::Cancelled)
}

/// The search itself; `phi` returns `None` to abandon it.
pub(crate) fn search(
    phi: &mut dyn FnMut(f64) -> Option<(f64, f64)>,
    f0: f64,
    s0: f64,
    first: f64,
    longest: f64,
    rules: &Rules,
) -> Option<SearchOutcome> {
    let longest = longest.min(1e300);
    let mut at = first.min(longest);
    let slack = rules.noise * f0.abs();
    // points of phi; the interpolation uses psi(a) = phi(a) - f0 - c1 s0 a in the first stage
    let mut lo = Pt { a: 0.0, f: 0.0, g: s0, raw: f0 };
    let mut hi: Option<Pt> = None;
    let mut barrier: Option<f64> = None;
    let mut first_stage = true;
    let mut evals = 0;
    let mut undefined = 0;
    let mut widths = (f64::INFINITY, f64::INFINITY);
    let mut changes = [0.0f64; 3];
    let test = |a: f64| f0 + rules.c1 * a * s0;
    let out = |p: Pt, kind, evals, changes: [f64; 3], unbounded| SearchOutcome {
        alpha: p.a,
        f: p.raw,
        slope: p.g,
        kind,
        evaluations: evals,
        change: changes.iter().fold(0.0, |m: f64, v| m.max(*v)),
        unbounded,
    };
    while evals < rules.max_evaluations {
        let (f, g) = phi(at)?;
        evals += 1;
        let mut t = Pt { a: at, f: f - f0, g, raw: f };
        if f < -1e300 {
            return Some(out(t, Some(StepKind::Decrease), evals, changes, true));
        }
        if !f.is_finite() || !g.is_finite() {
            // a quarter four times, then faster and faster: 40 trials reach any length
            undefined += 1;
            let next = lo.a + 0.25f64.powi((undefined - 3).max(1)) * (at - lo.a);
            if next == lo.a || next == at {
                break;
            }
            if at > lo.a {
                barrier = Some(at);
                hi = None;
            }
            at = next;
            continue;
        }
        changes[(evals - 1) % 3] = (f - f0).abs();
        if f <= test(at) && g.abs() <= rules.c2 * s0.abs() {
            return Some(out(t, Some(StepKind::Strong), evals, changes, false));
        }
        // (only where the decrease asked for is itself lost in the rounding of f)
        if (f - f0).abs() <= slack && -rules.c1 * at * s0 <= slack && g.abs() <= rules.c2 * s0.abs() {
            return Some(out(t, Some(StepKind::Approximate), evals, changes, false));
        }
        if at >= longest && f <= test(at) && g < 0.0 {
            return Some(out(t, Some(StepKind::AtBound), evals, changes, false));
        }
        if f <= test(at) && g >= rules.c1 * s0 {
            first_stage = false;
        }
        if (f - lo.raw).abs() <= slack && (f - f0).abs() <= slack {
            // the values can't be told from rounding: the slopes decide (trapezoidal rule), but only about a change of that
            // size. Values that agree although the slopes promise more are what they are: phi falls and rises again between
            let change = 0.5 * (at - lo.a) * (lo.g + g);
            if change.abs() <= 100.0 * rules.noise.max(f64::EPSILON) * f0.abs() {
                t.f = lo.f + change;
            }
        }
        let shift = |p: Pt| {
            if first_stage {
                Pt { a: p.a, f: p.f - rules.c1 * s0 * p.a, g: p.g - rules.c1 * s0, raw: p.raw }
            } else {
                p
            }
        };
        let (l, c) = (shift(lo), shift(t));
        let mut next;
        if c.f > l.f {
            let q = parabola(l, c);
            next = match cubic(l, c) {
                Some(m) if (m - l.a).abs() < (q - l.a).abs() => m,
                Some(m) => 0.5 * (q + m),
                None => q,
            };
            hi = Some(t);
        } else if c.g * (l.a - c.a) < 0.0 {
            let s = secant(l, c);
            next = match cubic(l, c) {
                Some(m) if (m - c.a).abs() >= (s - c.a).abs() => m,
                _ => s,
            };
            hi = Some(lo);
            lo = t;
        } else {
            let beyond = |m: f64| (m - c.a) * (c.a - l.a) > 0.0;
            if c.g.abs() <= l.g.abs() {
                let s = secant(l, c);
                // the nearer of the two inside a bracket; while still looking for one, the farther one, and a cubic
                // without a minimiser ahead falls for ever (the paper's tables show this, its text doesn't say it)
                let m = cubic(l, c).filter(|m| beyond(*m));
                next = match (m, hi.is_some()) {
                    (Some(m), true) if (m - c.a).abs() < (s - c.a).abs() => m,
                    (Some(m), false) if !((m - c.a).abs() < (s - c.a).abs()) => m,
                    (None, false) => f64::INFINITY,
                    _ => s,
                };
                if let Some(u) = hi {
                    let cap = c.a + 0.66 * (u.a - c.a);
                    next = if c.a > l.a { next.min(cap) } else { next.max(cap) };
                }
            } else {
                next = match hi {
                    Some(u) => cubic(shift(u), c).unwrap_or(0.5 * (u.a + c.a)),
                    None => f64::INFINITY,
                };
            }
            if hi.is_none() {
                // extrapolation: between 1.1 and 4 times the last advance
                let adv = at - lo.a;
                next = if next.is_nan() { at + 4.0 * adv } else { next.clamp(at + 1.1 * adv, at + 4.0 * adv) };
                next = next.min(longest);
                if let Some(b) = barrier {
                    if next >= b {
                        next = at + 0.5 * (b - at);
                    }
                }
            }
            lo = t;
        }
        if let Some(u) = hi {
            let (a, b) = (lo.a.min(u.a), lo.a.max(u.a));
            let w = b - a;
            if w > 0.66 * widths.1 || !(next > a && next < b) {
                next = a + 0.5 * w;
            }
            widths = (w, widths.0);
            if !(next > a && next < b) || w <= 1e-15 * b {
                break;
            }
        } else if next <= at {
            break;
        }
        at = next;
    }
    // (inside a bracket a change within the noise is no evidence: accepting it would let a run creep on by tiny steps)
    let kind = (lo.a > 0.0 && (hi.is_none() || f0 - lo.raw > slack) && lo.raw <= test(lo.a)).then_some(StepKind::Decrease);
    Some(out(lo, kind, evals, changes, false))
}
