//! Line-search methods without bounds.

use crate::driver::{HvSource, Move, Run};
use crate::trust::inner;
use crate::vecs::*;
use crate::*;
use std::collections::VecDeque;

/// Pairs of the limited-memory method.
pub(crate) struct Pairs {
    pub m: usize,
    pub list: VecDeque<(Vec<f64>, Vec<f64>, f64)>,
}

impl Pairs {
    pub fn new(run: &Run) -> Pairs {
        let mut p = Pairs { m: run.opt.memory, list: VecDeque::new() };
        if let Some(w) = &run.opt.warm {
            for (s, y) in &w.pairs {
                let y: Vec<f64> = y.iter().map(|v| scale2(*v, -run.ev.fs)).collect();
                let sy = dot(s, &y);
                if sy > 0.0 {
                    p.push(s.clone(), y, sy);
                }
            }
        }
        p
    }
    pub fn push(&mut self, s: Vec<f64>, y: Vec<f64>, sy: f64) {
        if self.list.len() == self.m {
            self.list.pop_front();
        }
        self.list.push_back((s, y, sy));
    }
    pub fn save(self) -> Vec<(Vec<f64>, Vec<f64>)> {
        self.list.into_iter().map(|(s, y, _)| (s, y)).collect()
    }
    /// d := -H g by the two loops, starting from the matrix (s'y / y'y) I.
    fn direction(&self, g: &[f64], d: &mut Vec<f64>) {
        d.clear();
        d.extend(g.iter().map(|v| -v));
        let mut a = vec![0.0; self.list.len()];
        for (i, (s, y, sy)) in self.list.iter().enumerate().rev() {
            a[i] = dot(s, d) / sy;
            axpy(-a[i], y, d);
        }
        if let Some((_, y, sy)) = self.list.back() {
            let c = sy / dot(y, y);
            d.iter_mut().for_each(|v| *v *= c);
        }
        for (i, (s, y, sy)) in self.list.iter().enumerate() {
            let b = dot(y, d) / sy;
            axpy(a[i] - b, s, d);
        }
    }
}

/// H := (I - s y'/sy) H (I - y s'/sy) + s s'/sy
fn bfgs_update(h: &mut [f64], s: &[f64], y: &[f64], sy: f64) {
    let n = s.len();
    let hy: Vec<f64> = h.chunks_exact(n).map(|r| dot(r, y)).collect();
    let c = (1.0 + dot(y, &hy) / sy) / sy;
    for (i, row) in h.chunks_exact_mut(n).enumerate() {
        let (a, b) = (c * s[i] - hy[i] / sy, -s[i] / sy);
        for j in 0..n {
            row[j] += a * s[j] + b * hy[j];
        }
    }
}

/// Truncated CG on H d = -g; at negative curvature the direction is followed by the CG's own step length in absolute value.
/// That step is at most 1000 times the larger of |p| and `reach`. `Err` if a product failed.
pub(crate) fn newton_direction(
    hv: &mut dyn FnMut(&[f64], &mut [f64]) -> bool,
    g: &[f64],
    steps: usize,
    reach: f64,
    cancel: Option<&dyn Fn() -> bool>,
) -> Result<(Vec<f64>, bool), ()> {
    let n = g.len();
    let mut p = vec![0.0; n];
    // in units of 2^e, about |g|: no square leaves the range of doubles
    let gn = norm2(g);
    let e = exponent(gn);
    let reach = scale2(reach, -e);
    let mut r: Vec<f64> = g.iter().map(|v| scale2(*v, -e)).collect();
    let mut d: Vec<f64> = r.iter().map(|v| -v).collect();
    let back = |mut p: Vec<f64>| {
        p.iter_mut().for_each(|v| *v = scale2(*v, e));
        p
    };
    let mut q = vec![0.0; n];
    let mut rr = dot(&r, &r);
    let tol = rr.sqrt() * gn.sqrt().min(0.5);
    for _ in 0..steps {
        if crate::subproblem::cancelled(cancel) {
            break;
        }
        if !hv(&d, &mut q) {
            return Err(());
        }
        let c = dot(&d, &q);
        if c <= 1e-15 * norm2(&d) * norm2(&q) {
            let a = rr / c.abs();
            // (a vanishing curvature says nothing about the length)
            let a = a.min(1e3 * reach.max(norm2(&p)) / norm2(&d));
            axpy(a, &d, &mut p);
            return Ok((back(p), true));
        }
        let a = rr / c;
        axpy(a, &d, &mut p);
        axpy(a, &q, &mut r);
        let r1 = dot(&r, &r);
        if r1.sqrt() <= tol {
            break;
        }
        let b = r1 / rr;
        rr = r1;
        for (di, ri) in d.iter_mut().zip(&r) {
            *di = b * *di - ri;
        }
    }
    Ok((back(p), false))
}

/// A length to begin with near x.
pub(crate) fn reach(x: &[f64]) -> f64 {
    (0.01 * norm2(x)).max(1.0)
}

pub(crate) fn line_methods(run: &mut Run) -> Result<Status, Error> {
    let (opt, n) = (run.opt, run.x.len());
    let method = opt.method;
    let cg = matches!(method, Method::CgHagerZhang | Method::CgPolakRibiere);
    let c2 = opt.c2.unwrap_or(if cg { 0.1 } else { 0.9 });
    let mut pairs = Pairs::new(run);
    let mut h: Vec<f64> = Vec::new();
    if method == Method::Bfgs {
        if let Some(w) = opt.warm.as_ref().and_then(|w| w.inverse.as_ref()) {
            h = w.iter().map(|v| scale2(*v, run.ev.fs)).collect();
        }
    }
    let mut d: Vec<f64> = Vec::new();
    // of conjugate gradients: beta for the next direction, the last step and slope, steps since a restart
    let (mut beta, mut last, mut since) = (0.0, None::<(f64, f64)>, 0usize);
    // take the steepest descent next time
    let mut force = false;
    let status = loop {
        if let Some(s) = run.may_go_on() {
            break s;
        }
        let mut plain = false;
        let mut first = 1.0;
        match method {
            Method::Lbfgs if !pairs.list.is_empty() => pairs.direction(&run.g, &mut d),
            Method::Bfgs if !h.is_empty() => d = h.chunks_exact(n).map(|r| -dot(r, &run.g)).collect(),
            Method::NewtonCg => {
                if run.ev.source == HvSource::Unknown {
                    run.ev.find_source(&run.x)?;
                } else {
                    run.ev.at_new_point(&run.x)?;
                }
                let cancel = run.ev.cancel;
                let (x, g, ev) = (&run.x, &run.g, &mut run.ev);
                match newton_direction(&mut |v, o| ev.hv(x, g, v, o), g, inner(opt, n, 1000), norm2(x).max(1.0), cancel) {
                    Ok((p, _)) => d = p,
                    Err(()) => plain = true,
                }
            }
            _ if cg && since > 0 => {
                for (di, gi) in d.iter_mut().zip(&run.g) {
                    *di = beta * *di - gi;
                }
            }
            _ => plain = true,
        }
        let gn = norm2(&run.g);
        let mut slope = if plain { 0.0 } else { dot(&d, &run.g) };
        if plain || force || !(slope < -1e-14 * gn * norm2(&d)) || !slope.is_finite() {
            if !plain {
                pairs.list.clear();
                h.clear();
            }
            plain = true;
            force = false;
            d = run.g.iter().map(|v| -v).collect();
            slope = -gn * gn;
            since = 0;
            first = run.trial_length() / gn;
            if !(1e-150..=1e150).contains(&gn) {
                // g'g may leave the range of doubles
                d.iter_mut().for_each(|v| *v /= gn);
                slope = -gn;
                first = run.trial_length();
            }
        }
        if let (true, Some((a, s))) = (cg, last) {
            // the first-order change of the last step again
            let t = a * s / slope;
            if t.is_finite() && t > 0.0 {
                first = t;
            }
        }
        let g_old = if cg { run.g.clone() } else { Vec::new() };
        let quasi = matches!(method, Method::Lbfgs | Method::Bfgs);
        let (mv, st) = run.line_step(&d, slope, first, None, c2, quasi);
        match mv {
            Move::Stop(s) => break s,
            Move::Failed { change } => {
                if plain && !(cg && last.is_some()) {
                    break run.failure(change, false);
                }
                pairs.list.clear();
                h.clear();
                since = 0;
                last = None;
                force = true;
            }
            Move::Done { s, y, sy, alpha, slope } => {
                if sy > 0.0 {
                    if method == Method::Lbfgs {
                        pairs.push(s, y, sy);
                    } else {
                        if h.is_empty() {
                            h = vec![0.0; n * n];
                            let c = sy / dot(&y, &y);
                            (0..n).for_each(|i| h[i * n + i] = c);
                        }
                        bfgs_update(&mut h, &s, &y, sy);
                        if !dot(&h[..n], &h[..n]).is_finite() {
                            h.clear();
                        }
                    }
                } else if cg {
                    last = Some((alpha, slope));
                    since += 1;
                    let dy = dot(&d, &y);
                    if method == Method::CgHagerZhang {
                        // (1.3) and (1.6) of Hager and Zhang, eta = 0.01
                        let t = 2.0 * dot(&y, &y) / dy;
                        beta = (dot(&y, &run.g) - t * dot(&d, &run.g)) / dy;
                        beta = beta.max(-1.0 / (norm2(&d) * norm2(&g_old).min(0.01)));
                    } else {
                        beta = (dot(&y, &run.g) / dot(&g_old, &g_old)).max(0.0);
                    }
                    if !beta.is_finite() || since >= n.max(20) {
                        since = 0;
                    }
                }
                if quasi && sy == 0.0 && alpha > 1.0 {
                    // f still falls beyond the model's step and shows no curvature: the matrix is of no use here
                    pairs.list.clear();
                    h.clear();
                }
                if let Some(s) = st {
                    break s;
                }
            }
        }
    };
    if method == Method::Lbfgs {
        run.warm.pairs = pairs.save();
    } else if method == Method::Bfgs && !h.is_empty() {
        run.warm.inverse = Some(h);
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The two loops against the matrix (I - s y'/sy) H (I - y s'/sy) + s s'/sy, pair by pair, and `bfgs_update`.
    #[test]
    fn two_loops() {
        let mut rng = Rng(9);
        let n = 5;
        for rep in 0..40 {
            let mut p = Pairs { m: 4, list: VecDeque::new() };
            for _ in 0..1 + rep % 6 {
                let s: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
                let y: Vec<f64> = s.iter().enumerate().map(|(i, v)| v * (2.0 + i as f64) + 0.2 * rng.sym()).collect();
                let sy: f64 = s.iter().zip(&y).map(|(a, b)| a * b).sum();
                p.push(s, y, sy.max(1e-3));
            }
            let yy: f64 = p.list[p.list.len() - 1].1.iter().map(|v| v * v).sum();
            let mut h = vec![0.0; n * n];
            (0..n).for_each(|i| h[i * n + i] = p.list[p.list.len() - 1].2 / yy);
            let mut u = h.clone();
            for (s, y, sy) in &p.list {
                let v = |i: usize, j: usize| f64::from(u8::from(i == j)) - s[i] * y[j] / sy;
                let mut t = vec![0.0; n * n];
                for i in 0..n {
                    for j in 0..n {
                        t[i * n + j] = s[i] * s[j] / sy;
                        for k in 0..n {
                            for l in 0..n {
                                t[i * n + j] += v(i, k) * h[k * n + l] * v(j, l);
                            }
                        }
                    }
                }
                h = t;
                bfgs_update(&mut u, s, y, *sy);
            }
            assert!(h.iter().zip(&u).all(|(a, b)| (a - b).abs() < 1e-10 * a.abs().max(1.0)));
            let g: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
            let mut d = Vec::new();
            p.direction(&g, &mut d);
            for i in 0..n {
                let w: f64 = (0..n).map(|j| -h[i * n + j] * g[j]).sum();
                assert!((d[i] - w).abs() < 1e-10 * w.abs().max(1.0), "{rep} {d:?} {w}");
            }
        }
    }

    /// Conjugate gradients on H d = -g with the points printed by check/reference.py, scaled so that they don't stop early.
    #[test]
    fn truncated_newton_direction() {
        let run = |a: [f64; 9], g: [f64; 3], steps: usize, reach: f64| {
            let mut hv = |v: &[f64], o: &mut [f64]| {
                (0..3).for_each(|i| o[i] = (0..3).map(|j| a[3 * i + j] * v[j]).sum());
                true
            };
            newton_direction(&mut hv, &g, steps, reach, None).unwrap()
        };
        let a = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0];
        let e = 1e-16;
        let g = [3.0 * e, -e, e];
        let points = [
            [-1.0, 1.0 / 3.0, -1.0 / 3.0],
            [-1.0266666666666667, 1.0266666666666667, -0.73333333333333333],
            [-1.0, 1.0, -1.0],
        ];
        for (k, w) in points.iter().enumerate() {
            let (p, curved) = run(a, g, k + 1, 1.0);
            assert!(!curved && p.iter().zip(w).all(|(p, w)| (p / e - w).abs() < 1e-12), "{k} {p:?}");
        }
        // along -e_2 the curvature of the second matrix is -3: the step is |g|^2 / 3; without curvature it is limited
        let c = [1.0, 2.0, 0.0, 2.0, -3.0, 1.0, 0.0, 1.0, 2.0];
        assert_eq!(run(c, [0.0, 1.0, 0.0], 9, 1.0), (vec![0.0, -1.0 / 3.0, 0.0], true));
        assert_eq!(run([0.0; 9], [0.0, 1.0, 0.0], 9, 2.0), (vec![0.0, -2000.0, 0.0], true));
    }
}
