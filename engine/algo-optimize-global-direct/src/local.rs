//! A local descent inside the box that needs only values: compass polling
//! with shrinking steps, and between polls a projected quasi-Newton step
//! along the differences the poll has measured.

use crate::{check_box, fraction, lerp, Error};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocalOptions {
    /// First polling step, as a fraction of each side (0 < step <= 0.5).
    pub step: f64,
    /// Stop when the polling step is at most this fraction of each side (>= 1e-14).
    pub step_tol: f64,
    /// At most this many evaluations (>= 1).
    pub max_evals: usize,
}
impl Default for LocalOptions {
    fn default() -> Self {
        LocalOptions { step: 1e-2, step_tol: 1e-7, max_evals: 20_000 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct LocalResult {
    pub x: Vec<f64>,
    pub f: f64,
    pub evals: usize,
    /// The last polling step (fraction of each side); 0 if every variable is fixed, when no poll is made.
    pub step: f64,
    /// The poll with that step found no lower value in any coordinate
    /// direction, and the step is at most `step_tol`.
    pub converged: bool,
}

impl LocalOptions {
    pub(crate) fn check(&self) -> Result<(), Error> {
        if !(self.step > 0.0 && self.step <= 0.5) {
            return Err(Error::BadOption("step"));
        }
        if !(self.step_tol >= 1e-14 && self.step_tol <= 0.5) {
            return Err(Error::BadOption("step_tol"));
        }
        if self.max_evals == 0 {
            return Err(Error::BadOption("max_evals"));
        }
        Ok(())
    }
}

/// Descends from x0 (moved into the box if outside).  NoFeasiblePoint(1) if f(x0) is not finite.
pub fn polish(
    f: &mut dyn FnMut(&[f64]) -> f64,
    lo: &[f64],
    hi: &[f64],
    x0: &[f64],
    opts: &LocalOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<LocalResult, Error> {
    check_box(lo, hi)?;
    if x0.len() != lo.len() {
        return Err(Error::Shape);
    }
    if let Some(i) = x0.iter().position(|v| !v.is_finite()) {
        return Err(Error::NonFiniteBound(i));
    }
    opts.check()?;
    let free: Vec<usize> = (0..lo.len()).filter(|&i| lo[i] < hi[i]).collect();
    let n = free.len();
    let mut x: Vec<f64> = (0..lo.len()).map(|i| x0[i].clamp(lo[i], hi[i])).collect();
    // z: position in the unit cube of the free variables
    let mut z: Vec<f64> = free
        .iter()
        .map(|&i| fraction(lo[i], x[i], lo[i], hi[i]).clamp(0.0, 1.0))
        .collect();
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut evals = 1;
    let mut fx = f(&x);
    if !fx.is_finite() {
        return Err(Error::NoFeasiblePoint(1));
    }
    let mut h = if n == 0 { 0.0 } else { opts.step.max(opts.step_tol) };
    let mut hinv = identity(n);
    let mut last: Option<(Vec<f64>, Vec<f64>)> = None; // previous z and gradient
    let mut converged = n == 0;
    let mut trial = x.clone();
    // evaluates at a cube point; values that are not finite never win
    let mut at = |p: &[f64], evals: &mut usize| -> Result<(f64, Vec<f64>), Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        for (j, &i) in free.iter().enumerate() {
            trial[i] = lerp(lo[i], hi[i], p[j]);
        }
        *evals += 1;
        let v = f(&trial);
        Ok((if v.is_finite() { v } else { f64::INFINITY }, trial.clone()))
    };
    'outer: while !converged {
        let mut g = vec![0.0; n];
        let mut best: Option<(f64, Vec<f64>, Vec<f64>)> = None;
        for j in 0..n {
            let mut side = [(0.0, f64::INFINITY); 2];
            for (s, out) in side.iter_mut().enumerate() {
                let t = if s == 0 { (z[j] - h).max(0.0) } else { (z[j] + h).min(1.0) };
                let step = (t - z[j]).abs();
                if step == 0.0 {
                    continue;
                }
                if evals >= opts.max_evals {
                    take(best, &mut fx, &mut z, &mut x);
                    break 'outer;
                }
                let mut p = z.clone();
                p[j] = t;
                let (v, xp) = at(&p, &mut evals)?;
                *out = (step, v);
                if v < fx && best.as_ref().is_none_or(|b| v < b.0) {
                    best = Some((v, p, xp));
                }
            }
            g[j] = slope(side[0], side[1], fx);
        }
        // the quasi-Newton step from the measured differences
        if let Some((z0, g0)) = &last {
            update(&mut hinv, z0, g0, &z, &g);
        }
        last = Some((z.clone(), g.clone()));
        let active: Vec<bool> = (0..n).map(|j| (z[j] <= 0.0 && g[j] > 0.0) || (z[j] >= 1.0 && g[j] < 0.0)).collect();
        let gmax = (0..n).filter(|&j| !active[j]).fold(0.0f64, |m, j| m.max(g[j].abs()));
        if gmax > 0.0 && gmax.is_finite() {
            let mut d = direction(&hinv, &g, &active);
            let slope0: f64 = (0..n).map(|j| d[j] * g[j]).sum();
            if !(slope0 < 0.0) || d.iter().any(|v| !v.is_finite()) {
                hinv = identity(n);
                d = (0..n).map(|j| if active[j] { 0.0 } else { -g[j] / gmax * h }).collect();
            }
            if is_identity(&hinv) {
                d = (0..n).map(|j| if active[j] { 0.0 } else { -g[j] / gmax * h }).collect();
            }
            let mut a = 1.0;
            for _ in 0..12 {
                let p: Vec<f64> = (0..n).map(|j| (z[j] + a * d[j]).clamp(0.0, 1.0)).collect();
                if p == z {
                    break;
                }
                if evals >= opts.max_evals {
                    take(best, &mut fx, &mut z, &mut x);
                    break 'outer;
                }
                let (v, xp) = at(&p, &mut evals)?;
                let gain: f64 = (0..n).map(|j| g[j] * (p[j] - z[j])).sum();
                if v < fx && best.as_ref().is_none_or(|b| v < b.0) {
                    let enough = v <= fx + 1e-4 * gain;
                    best = Some((v, p, xp));
                    if enough {
                        break;
                    }
                }
                a *= 0.5;
            }
        }
        match best {
            None if h <= opts.step_tol => converged = true,
            None => h = (h * 0.25).max(opts.step_tol),
            Some(b) => {
                let moved = (0..n).fold(0.0f64, |m, j| m.max((b.1[j] - z[j]).abs()));
                take(Some(b), &mut fx, &mut z, &mut x);
                if moved < 0.5 * h {
                    h = moved.max(0.125 * h).max(opts.step_tol);
                }
            }
        }
    }
    Ok(LocalResult { x, f: fx, evals, step: h, converged })
}

fn take(best: Option<(f64, Vec<f64>, Vec<f64>)>, fx: &mut f64, z: &mut Vec<f64>, x: &mut Vec<f64>) {
    if let Some((v, p, xp)) = best {
        *fx = v;
        *z = p;
        *x = xp;
    }
}

fn identity(n: usize) -> Vec<f64> {
    let mut m = vec![0.0; n * n];
    for i in 0..n {
        m[i * n + i] = 1.0;
    }
    m
}
fn is_identity(m: &[f64]) -> bool {
    let n = m.len().isqrt();
    m.iter().enumerate().all(|(k, &v)| v == if k / n == k % n { 1.0 } else { 0.0 })
}

/// The derivative at 0 of the parabola through (-a, fa), (0, f0), (b, fb); one-sided if a side is missing.
fn slope((a, fa): (f64, f64), (b, fb): (f64, f64), f0: f64) -> f64 {
    let g = match (a > 0.0 && fa.is_finite(), b > 0.0 && fb.is_finite()) {
        (true, true) => ((f0 - fa) / a * b + (fb - f0) / b * a) / (a + b),
        (true, false) => (f0 - fa) / a,
        (false, true) => (fb - f0) / b,
        (false, false) => 0.0,
    };
    if g.is_finite() {
        g
    } else {
        0.0
    }
}

/// -H g on the free coordinates (rows and columns of the active ones left out).
fn direction(h: &[f64], g: &[f64], active: &[bool]) -> Vec<f64> {
    let n = g.len();
    (0..n)
        .map(|i| if active[i] { 0.0 } else { -(0..n).filter(|&j| !active[j]).map(|j| h[i * n + j] * g[j]).sum::<f64>() })
        .collect()
}

/// The BFGS update of the inverse Hessian, skipped without positive curvature.
fn update(h: &mut [f64], z0: &[f64], g0: &[f64], z: &[f64], g: &[f64]) {
    let n = z.len();
    let s: Vec<f64> = (0..n).map(|i| z[i] - z0[i]).collect();
    let y: Vec<f64> = (0..n).map(|i| g[i] - g0[i]).collect();
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(p, q)| p * q).sum::<f64>();
    let (sy, yy, ss) = (dot(&s, &y), dot(&y, &y), dot(&s, &s));
    if !(sy > 1e-10 * (yy * ss).sqrt() && sy.is_finite() && yy.is_finite()) {
        return;
    }
    if is_identity(h) {
        for i in 0..n {
            h[i * n + i] = sy / yy;
        }
    }
    let hy: Vec<f64> = (0..n).map(|i| dot(&h[i * n..(i + 1) * n], &y)).collect();
    let c = (1.0 + dot(&y, &hy) / sy) / sy;
    for i in 0..n {
        for j in 0..n {
            h[i * n + j] += c * s[i] * s[j] - (hy[i] * s[j] + s[i] * hy[j]) / sy;
        }
    }
    if h.iter().any(|v| !v.is_finite()) {
        h.copy_from_slice(&identity(n));
    }
}
