//! The gradient check and the second-order check.

use crate::driver::{Ev, HvSource, Run};
use crate::subproblem::lowest;
use crate::vecs::*;
use crate::*;

const EPS: f64 = f64::EPSILON;

/// Compare the gradient with differences of f at `x`, on at most `max_components` components (the largest first).
pub fn check_gradient(
    problem: &mut dyn Problem,
    x: &[f64],
    bounds: Option<&Bounds>,
    max_components: usize,
) -> Result<GradientCheck, Error> {
    let n = problem.dim();
    if n == 0 || x.len() != n {
        return Err(Error::Dimension);
    }
    if !inf_norm(x).is_finite() {
        return Err(Error::NonFiniteInput);
    }
    if let Some(b) = bounds {
        if b.lower.len() != n || b.upper.len() != n {
            return Err(Error::Dimension);
        }
        if let Some(i) = (0..n).find(|&i| !(b.lower[i] <= x[i] && x[i] <= b.upper[i])) {
            return Err(Error::BadBounds(i));
        }
    }
    let mut ev = Ev::new(problem, n, bounds, None);
    let mut g = vec![0.0; n];
    let f = ev.value_gradient(x, &mut g);
    if !f.is_finite() || !inf_norm(&g).is_finite() {
        return Err(Error::NonFiniteStart);
    }
    Ok(gradient(&mut ev, x, f, &g, max_components))
}

pub(crate) fn gradient(ev: &mut Ev, x: &[f64], f: f64, g: &[f64], max_components: usize) -> GradientCheck {
    ev.checking = true;
    let was = ev.unbounded;
    let n = x.len();
    let mut order: Vec<usize> = (0..n).collect();
    if max_components < n {
        order.sort_by(|&a, &b| g[b].abs().total_cmp(&g[a].abs()).then(a.cmp(&b)));
        order.truncate(max_components);
    }
    let mut best = GradientCheck { ok: true, checked: 0, worst: 0, given: 0.0, difference: 0.0, tolerance: 0.0 };
    let mut y = x.to_vec();
    // (component, its difference) and the largest ratio last
    let mut found: Vec<(usize, Difference)> = Vec::new();
    for i in order {
        if ev.cancelled() {
            break;
        }
        // (shorter where f isn't finite so far from x)
        let mut h = EPS.cbrt() * x[i].abs().max(1.0);
        for _ in 0..40 {
            if let Some(d) = difference(ev, x, f, g[i], i, h, &mut y) {
                best.checked += 1;
                found.push((i, d));
                break;
            }
            h *= 0.125;
            if h < 64.0 * EPS * x[i].abs() || ev.cancelled() {
                break;
            }
        }
    }
    found.sort_by(|a, b| b.1.ratio.total_cmp(&a.1.ratio).then(a.0.cmp(&b.0)));
    // a difference over a length on which f changes its shape proves nothing: before a component is called wrong,
    // shorter steps are tried as long as rounding allows
    let mut cleared: Option<(usize, Difference)> = None;
    for (i, d) in found {
        // (a slope that is nothing against the curvature, as at a minimum, isn't looked at more closely)
        let steep = g[i].abs().max(d.d.abs()) > 1e-4 * d.bend;
        let d = if d.ratio > 1.0 || steep && !d.settled(g[i]) { closer(ev, x, f, g[i], i, d, &mut y) } else { d };
        if cleared.as_ref().is_none_or(|c| d.ratio > c.1.ratio) {
            cleared = Some((i, d));
        }
        if d.ratio > 1.0 {
            break;
        }
    }
    if let Some((i, d)) = cleared {
        best.ok = !(d.ratio > 1.0);
        best.worst = i;
        best.given = scale2(g[i], ev.fs);
        best.difference = scale2(d.d, ev.fs);
        best.tolerance = scale2(d.tol, ev.fs);
    }
    ev.checking = false;
    ev.unbounded = was;
    best
}

#[derive(Clone, Copy)]
struct Difference {
    /// The step, the difference quotient for half of it, its tolerance and the part of that from rounding.
    h: f64,
    d: f64,
    tol: f64,
    round: f64,
    err: f64,
    /// The change of the slope over the length h.
    bend: f64,
    /// err / tol
    ratio: f64,
}

/// Differences of f in component i with the steps h and h/2; `None` if there is no room or f isn't finite.
fn difference(ev: &mut Ev, x: &[f64], f: f64, gi: f64, i: usize, h: f64, y: &mut [f64]) -> Option<Difference> {
    let mut h = h;
    let (mut up, mut dn) = (f64::INFINITY, f64::INFINITY);
    if let Some(b) = ev.bounds {
        up = b.upper[i] - x[i];
        dn = x[i] - b.lower[i];
    }
    let central = up >= h && dn >= h;
    let side = if up >= dn { 1.0 } else { -1.0 };
    if !central {
        let full = h;
        h = h.min(0.5 * up.max(dn));
        if h < 1e-3 * full {
            return None;
        }
    }
    let mut big = f.abs();
    let mut at = |t: f64| {
        y[i] = x[i] + t;
        if let Some(b) = ev.bounds {
            y[i] = y[i].max(b.lower[i]).min(b.upper[i]);
        }
        let step = y[i] - x[i];
        let v = if y[i].is_finite() { ev.value(y) } else { f64::NAN };
        y[i] = x[i];
        big = big.max(v.abs());
        (step, v)
    };
    let mut diff = |h: f64| {
        if central {
            let ((a, fa), (b, fb)) = (at(h), at(-h));
            (((fa - f) + (fb - f)).abs() / h, (fa - fb) / (a - b))
        } else {
            let ((_, f1), (s2, f2)) = (at(side * h), at(side * 2.0 * h));
            (((f2 - f1) - (f1 - f)).abs() / h, (4.0 * f1 - 3.0 * f - f2) / s2)
        }
    };
    let ((bend, d1), (_, d)) = (diff(h), diff(0.5 * h));
    if !d1.is_finite() || !d.is_finite() {
        return None;
    }
    let round = 20.0 * EPS * big / h;
    let tol = 1e-6 * gi.abs().max(d.abs()) + 5.0 * (d1 - d).abs() + round;
    let err = (gi - d).abs();
    Some(Difference { h, d, tol, round, err, bend, ratio: if err == 0.0 { 0.0 } else { err / tol } })
}

impl Difference {
    /// The two differences agree to 0.1 %, so that the tolerance means something.
    fn settled(&self, gi: f64) -> bool {
        self.tol - self.round <= 5e-3 * gi.abs().max(self.d.abs())
    }
}

/// The given component disagrees with the difference `first`, or that one isn't settled: divide the step by 8 until the two
/// agree closely, or until rounding may count. The shortest step that says something decides; of errors in a row the clearest.
fn closer(ev: &mut Ev, x: &[f64], f: f64, gi: f64, i: usize, first: Difference, y: &mut [f64]) -> Difference {
    let mut said = first;
    let wrong = first.ratio > 1.0;
    // the error to be explained: rounding and tolerance must be small against it
    let mut error = if wrong { first.err } else { 1e-3 * gi.abs().max(first.d.abs()) };
    let mut h = first.h;
    for _ in 0..40 {
        h *= 0.125;
        if h < 64.0 * EPS * x[i].abs() || h < f64::MIN_POSITIVE || ev.cancelled() {
            break;
        }
        let Some(d) = difference(ev, x, f, gi, i, h, y) else { break };
        if d.round > 0.1 * error {
            break;
        }
        if d.ratio > 1.0 {
            if d.settled(gi) {
                error = d.err;
                if d.ratio > said.ratio {
                    said = d;
                }
            }
        } else if !wrong || d.tol <= 0.1 * error {
            if d.settled(gi) {
                return d;
            }
            if wrong {
                said = d;
            }
        }
    }
    said
}

pub(crate) fn unchecked() -> SecondOrder {
    SecondOrder {
        verdict: Verdict::NotChecked,
        lambda: f64::NAN,
        residual: f64::NAN,
        tolerance: f64::NAN,
        steps: 0,
        direction: Vec::new(),
    }
}

/// Lanczos estimate of the smallest eigenvalue of an n x n symmetric operator in at most `max_steps` products.
/// `rel_tol`: |lambda| up to this times the size of the operator counts as zero.
pub fn smallest_curvature(
    hv: &mut Operator,
    n: usize,
    max_steps: usize,
    rel_tol: f64,
    cancel: Option<&dyn Fn() -> bool>,
) -> Result<SecondOrder, Error> {
    if n == 0 {
        return Err(Error::Dimension);
    }
    if max_steps == 0 {
        return Err(Error::BadOption("max_steps"));
    }
    if !(rel_tol >= 0.0) {
        return Err(Error::BadOption("rel_tol"));
    }
    if !fits(n) {
        return Err(Error::TooLarge);
    }
    let settled = |l: f64, r: f64, size: f64| r <= 1e-3 * (l.abs() - rel_tol * size).max(0.0) && r <= 1e-6 * size;
    let r = lowest(hv, n, max_steps, cancel, &settled)?.ok_or(Error::NotConverged)?;
    let tolerance = rel_tol * r.size;
    let verdict = if r.lambda < -tolerance {
        Verdict::Saddle
    } else if r.lambda > tolerance {
        Verdict::Minimum
    } else {
        Verdict::Degenerate
    };
    Ok(SecondOrder { verdict, lambda: r.lambda, residual: r.residual, tolerance, steps: r.steps, direction: r.vector })
}

pub(crate) fn second_order(run: &mut Run) -> SecondOrder {
    let opt = run.opt;
    if opt.second_check == SecondCheck::Never {
        return unchecked();
    }
    let ev = &mut run.ev;
    ev.checking = true;
    let (x, g) = (&run.x, &run.g);
    let out = (|| {
        if ev.source == HvSource::Unknown {
            ev.find_source(x).ok()?;
        } else {
            ev.at_new_point(x).ok()?;
        }
        if ev.source == HvSource::Differences && opt.second_check == SecondCheck::Auto {
            return None;
        }
        let free: Vec<usize> = match ev.bounds {
            None => (0..x.len()).collect(),
            Some(b) => (0..x.len()).filter(|&i| x[i] != b.lower[i] && x[i] != b.upper[i]).collect(),
        };
        if free.is_empty() {
            return Some(SecondOrder { verdict: Verdict::NoFreeVariables, ..unchecked() });
        }
        let steps = opt.second_steps.min(opt.max_doubles / free.len()).max(1);
        let rel = if ev.source == HvSource::Differences { 1e-6 } else { 1e-7 };
        let cancel = ev.cancel;
        let (mut full, mut prod) = (vec![0.0; x.len()], vec![0.0; x.len()]);
        let mut op = |v: &[f64], out: &mut [f64]| {
            for (&i, vi) in free.iter().zip(v) {
                full[i] = *vi;
            }
            let ok = ev.hv(x, g, &full, &mut prod);
            for (&i, o) in free.iter().zip(out.iter_mut()) {
                *o = prod[i];
            }
            ok
        };
        let mut r = smallest_curvature(&mut op, free.len(), steps, rel, cancel).ok()?;
        let mut v = vec![0.0; x.len()];
        for (&i, vi) in free.iter().zip(&r.direction) {
            v[i] = *vi;
        }
        r.direction = v;
        r.lambda = scale2(r.lambda, ev.fs);
        r.residual = scale2(r.residual, ev.fs);
        r.tolerance = scale2(r.tolerance, ev.fs);
        Some(r)
    })();
    ev.checking = false;
    if ev.source == HvSource::Differences && opt.second_check == SecondCheck::Auto && !uses_products(opt.method) {
        ev.source = HvSource::Unknown;
    }
    out.unwrap_or_else(unchecked)
}

fn uses_products(m: Method) -> bool {
    matches!(m, Method::TrustSteihaug | Method::TrustLanczos | Method::Cubic | Method::NewtonCg | Method::ProjectedNewton)
}
