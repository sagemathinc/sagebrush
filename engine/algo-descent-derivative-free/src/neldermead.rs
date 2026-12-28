//! Nelder-Mead simplex search: Algorithm NM of Lagarias, Reeds, Wright and Wright (1998), section 2.
//! The initial simplex, the clipping at bounds, the adaptive coefficients and the order of the
//! arithmetic operations are adapted from SciPy 1.18.1, scipy/optimize/_optimize.py,
//! `_minimize_neldermead` (BSD-3-Clause, LICENSE-SCIPY.txt).
//!
//! That file starts with this notice:
//! ******NOTICE***************
//! optimize.py module by Travis E. Oliphant
//!
//! You may copy and use this module as you see fit with no
//! guarantee implied provided you keep this notice in all copies.
//! *****END NOTICE************

use std::cell::Cell;

use crate::eval::{nonnegative, sticky, Common, Error, Ev, Kind, Outcome, Problem, Status, Stop};
use crate::la::{norm, Lu};

/// Options of [`nelder_mead`].
#[derive(Debug, Clone, PartialEq)]
pub struct NelderMeadOptions {
    pub common: Common,
    /// Largest coordinate difference to the best vertex (scaled variables).
    pub xatol: f64,
    /// Largest value difference to the best vertex.
    pub fatol: f64,
    /// Coefficients of Gao and Han that depend on n instead of 1, 2, 1/2, 1/2.
    pub adaptive: bool,
    /// n + 1 vertices in the space of f; the first one is the start and replaces x0.
    pub simplex: Option<Vec<Vec<f64>>>,
    /// Restarts allowed after a collapse or a failed confirmation.
    pub restarts: usize,
    /// The simplex counts as collapsed when |det E| < (theta d)^n, where the columns of E are its
    /// edges at the best vertex in units of the initial edges and d is the longest of them.
    /// 0 turns the test off.
    pub theta: f64,
    /// Check the final point by 2n values at distance 32 xatol before `Converged` is reported.
    pub confirm: bool,
}

impl Default for NelderMeadOptions {
    fn default() -> Self {
        NelderMeadOptions {
            common: Common::default(),
            xatol: 1e-4,
            fatol: 1e-4,
            adaptive: false,
            simplex: None,
            restarts: 5,
            theta: 1e-5,
            confirm: true,
        }
    }
}

/// Minimise by the Nelder-Mead method.
pub fn nelder_mead(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    options: &NelderMeadOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<Outcome, Error> {
    let o = options;
    if !nonnegative(o.xatol) {
        return Err(Error::BadOption("xatol"));
    }
    if !nonnegative(o.fatol) {
        return Err(Error::BadOption("fatol"));
    }
    if !(o.theta >= 0.0 && o.theta < 1.0) {
        return Err(Error::BadOption("theta"));
    }
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let mut p = *problem;
    if let Some(s) = &o.simplex {
        let n = problem.x0.len();
        if s.len() != n + 1 || s.iter().any(|v| v.len() != n) {
            return Err(Error::Dimension);
        }
        if s.iter().flatten().any(|v| !v.is_finite()) {
            return Err(Error::BadOption("simplex"));
        }
        p.x0 = &s[0];
    }
    let mut raw = |x: &[f64], out: &mut [f64]| out[0] = f(x);
    let mut ev = Ev::new(&mut raw, cancel, Kind::Scalar, 1, &p, &o.common)?;
    let n = ev.n();
    let x0 = ev.start.clone();
    let mut sim = vec![x0.clone()];
    if let Some(s) = &o.simplex {
        for v in &s[1..] {
            let mut u: Vec<f64> = ev.free().iter().zip(ev.scale()).map(|(&i, sc)| v[i] / sc).collect();
            ev.clip(&mut u);
            sim.push(u);
        }
    } else {
        for k in 0..n {
            let mut y = x0.clone();
            y[k] = if y[k] != 0.0 { (1.0 + 0.05) * y[k] } else { 0.00025 };
            if y[k] > ev.hi[k] {
                y[k] = 2.0 * ev.hi[k] - y[k];
            }
            ev.clip(&mut y);
            if y[k] == x0[k] || !y[k].is_finite() {
                // No room on this side (SciPy keeps a flat simplex here): use the farther bound,
                // or a tiny number's own size.
                y[k] = if ev.hi[k] - x0[k] >= x0[k] - ev.lo[k] { ev.hi[k] } else { ev.lo[k] };
                if !y[k].is_finite() {
                    y[k] = if x0[k].abs() > 1.0 { 0.95 * x0[k] } else { 0.00025 };
                    ev.clip(&mut y);
                }
            }
            sim.push(y);
        }
    }
    if n > 0 {
        // With fixed variables a given simplex keeps n_all + 1 points; it must still span the free ones.
        if sim.len() != n + 1 {
            return Err(Error::BadOption("simplex with fixed variables"));
        }
        if Lu::new(edges(&sim), cancel).is_none() {
            return Err(if cancel() { Error::Cancelled } else { Error::DegenerateSimplex });
        }
    }
    let mut first = x0;
    let status = match ev.begin(&mut first)? {
        Err(s) => s,
        Ok(_) if n == 0 => Status::Converged,
        Ok(f0) => run(&mut ev, o, sim, f0).unwrap_or_else(|s| s),
    };
    Ok(ev.finish(status))
}

/// Rows: vertex i - vertex 0.
fn edges(sim: &[Vec<f64>]) -> Vec<Vec<f64>> {
    sim[1..].iter().map(|v| v.iter().zip(&sim[0]).map(|(a, b)| a - b).collect()).collect()
}

/// Edges in units of the initial edges: longest length and collapse test.
fn collapsed(sim: &[Vec<f64>], unit: &Lu, theta: f64, cancel: &dyn Fn() -> bool) -> bool {
    let e = edges(sim);
    let n = e.len() as f64;
    let m: Vec<Vec<f64>> = e.iter().map_while(|r| (!cancel()).then(|| unit.solve(r))).collect();
    if m.len() < e.len() {
        return false;
    }
    let d = m.iter().fold(0.0f64, |a, r| a.max(norm(r)));
    if !(d > 0.0) {
        return true;
    }
    // Compare logarithms: d^n may leave the range of a double.
    match Lu::new(m, cancel) {
        None => true,
        Some(lu) => lu.ln_abs_det() < n * (d.ln() + theta.ln()),
    }
}

fn spread(sim: &[Vec<f64>]) -> f64 {
    let mut m = 0.0f64;
    for v in &sim[1..] {
        for (a, b) in v.iter().zip(&sim[0]) {
            m = m.max((a - b).abs());
        }
    }
    m
}

/// Stable sort by value: among equal values the older vertex comes first.
fn order(sim: &mut [Vec<f64>], f: &mut [f64]) {
    let mut idx: Vec<usize> = (0..f.len()).collect();
    idx.sort_by(|&a, &b| f[a].total_cmp(&f[b]));
    let (v, g): (Vec<Vec<f64>>, Vec<f64>) = idx.iter().map(|&i| (std::mem::take(&mut sim[i]), f[i])).unzip();
    for (a, b) in sim.iter_mut().zip(v) {
        *a = b;
    }
    f.copy_from_slice(&g);
}

fn run(ev: &mut Ev<'_>, o: &NelderMeadOptions, mut sim: Vec<Vec<f64>>, f0: f64) -> Result<Status, Stop> {
    let n = ev.n();
    // For n = 1 the adaptive formulas would shrink to a point; those of n = 2 are the usual coefficients.
    let nf = n.max(2) as f64;
    let (rho, chi, psi, sigma) =
        if o.adaptive { (1.0, 1.0 + 2.0 / nf, 0.75 - 1.0 / (2.0 * nf), 1.0 - 1.0 / nf) } else { (1.0, 2.0, 0.5, 0.5) };
    // The transposed initial edge matrix: solving with it expresses an edge in the initial edges.
    let initial = edges(&sim);
    let turned: Vec<Vec<f64>> = (0..n).map(|i| initial.iter().map(|r| r[i]).collect()).collect();
    let Some(unit) = Lu::new(turned, ev.cancel) else { return Ok(if (ev.cancel)() { Status::Cancelled } else { Status::Stalled }) };
    let mut fs = vec![f0];
    ev.radius = spread(&sim);
    for v in sim.iter_mut().skip(1) {
        fs.push(ev.at(v)?);
    }
    order(&mut sim, &mut fs);
    let mut sign = 1.0;
    let mut since = 0usize;
    loop {
        ev.radius = spread(&sim);
        let small = ev.radius <= o.xatol && fs[1..].iter().all(|v| (fs[0] - v).abs() <= o.fatol);
        if ev.is_noise(&fs) {
            return Ok(Status::NoiseLevel);
        }
        since += 1;
        if small || since > n {
            since = 0;
            let flat = o.theta > 0.0 && collapsed(&sim, &unit, o.theta, ev.cancel);
            if (ev.cancel)() {
                return Err(Status::Cancelled);
            }
            let mut size = ev.radius;
            let mut again = flat && (small || ev.restarts < o.restarts);
            // After a failed confirmation the slope is known at one length in every coordinate, so
            // every edge gets that length; after a collapse the edges keep their proportions.
            let mut even = false;
            if small && o.confirm {
                let seen = ev.others;
                match confirm(ev, o, &sim[0], fs[0])? {
                    // No finite value beside the best vertex: nothing is confirmed.
                    None if ev.others == seen => return Ok(Status::Stalled),
                    Some((x, f, h)) => {
                        sim[0] = x;
                        fs[0] = f;
                        size = 8.0 * h;
                        even = true;
                        again = true;
                    }
                    None => return Ok(Status::Converged),
                }
            } else if small && !flat {
                return Ok(Status::Converged);
            }
            if again {
                if ev.restarts >= o.restarts {
                    return Ok(Status::Stalled);
                }
                ev.restarts += 1;
                sign = -sign;
                rebuild(ev, &initial, &mut sim, &mut fs, sign * size, even)?;
                continue;
            }
        }
        ev.next_iter()?;
        step(ev, &mut sim, &mut fs, (rho, chi, psi, sigma))?;
    }
}

/// 2n values around x; the best of them if it is lower by more than fatol.
#[allow(clippy::type_complexity)]
fn confirm(ev: &mut Ev<'_>, o: &NelderMeadOptions, x: &[f64], fx: f64) -> Result<Option<(Vec<f64>, f64, f64)>, Stop> {
    let mut best: Option<(Vec<f64>, f64, f64)> = None;
    for i in 0..x.len() {
        let h = (32.0 * o.xatol).max(1e-15 * x[i].abs()).max(1e-300);
        for s in [h, -h] {
            let mut y = x.to_vec();
            y[i] += s;
            let f = ev.at(&mut y)?;
            if f < fx - o.fatol && best.as_ref().is_none_or(|b| f < b.1) {
                best = Some((y, f, h));
            }
        }
    }
    Ok(best)
}

/// A new simplex at the best vertex with the initial edge directions, longest coordinate |size|
/// (of every edge if `even`, else of the longest edge).
fn rebuild(ev: &mut Ev<'_>, initial: &[Vec<f64>], sim: &mut [Vec<f64>], fs: &mut [f64], size: f64, even: bool) -> Result<(), Stop> {
    let longest = |e: &[f64]| e.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let all = initial.iter().fold(0.0f64, |m, e| m.max(longest(e)));
    let x = sim[0].clone();
    for (k, e) in initial.iter().enumerate() {
        let t = size / if even { longest(e) } else { all };
        let mut y: Vec<f64> = x.iter().zip(e).map(|(a, b)| a + t * b).collect();
        ev.clip(&mut y);
        if y.iter().zip(&x).zip(e).any(|((a, b), c)| a == b && *c != 0.0) {
            y = x.iter().zip(e).map(|(a, b)| a - t * b).collect();
        }
        fs[k + 1] = ev.at(&mut y)?;
        sim[k + 1] = y;
    }
    order(sim, fs);
    Ok(())
}

/// One iteration of Algorithm NM.
fn step(ev: &mut Ev<'_>, sim: &mut Vec<Vec<f64>>, fs: &mut Vec<f64>, c: (f64, f64, f64, f64)) -> Result<(), Stop> {
    let (rho, chi, psi, sigma) = c;
    let n = ev.n();
    let mut mean = vec![0.0; n];
    for v in &sim[..n] {
        for (m, a) in mean.iter_mut().zip(v) {
            *m += a;
        }
    }
    for m in mean.iter_mut() {
        *m /= n as f64;
    }
    let point = |a: f64, b: f64, w: &[f64]| -> Vec<f64> { mean.iter().zip(w).map(|(m, x)| a * m + b * x).collect() };
    let mut accept: Option<(Vec<f64>, f64)> = None;
    let mut xr = point(1.0 + rho, -rho, &sim[n]);
    let fr = ev.at(&mut xr)?;
    if fr < fs[0] {
        let mut xe = point(1.0 + rho * chi, -(rho * chi), &sim[n]);
        let fe = ev.at(&mut xe)?;
        accept = Some(if fe < fr { (xe, fe) } else { (xr, fr) });
    } else if fr < fs[n - 1] {
        accept = Some((xr, fr));
    } else if fr < fs[n] {
        let mut xc = point(1.0 + psi * rho, -(psi * rho), &sim[n]);
        let fc = ev.at(&mut xc)?;
        if fc <= fr {
            accept = Some((xc, fc));
        }
    } else {
        let mut xc = point(1.0 - psi, psi, &sim[n]);
        let fc = ev.at(&mut xc)?;
        if fc < fs[n] {
            accept = Some((xc, fc));
        }
    }
    match accept {
        Some((x, f)) => {
            sim.pop();
            fs.pop();
            let at = fs.partition_point(|v| *v <= f);
            sim.insert(at, x);
            fs.insert(at, f);
        }
        None => {
            for j in 1..=n {
                let mut y: Vec<f64> = sim[0].iter().zip(&sim[j]).map(|(a, b)| a + sigma * (b - a)).collect();
                fs[j] = ev.at(&mut y)?;
                sim[j] = y;
            }
            order(sim, fs);
        }
    }
    Ok(())
}
