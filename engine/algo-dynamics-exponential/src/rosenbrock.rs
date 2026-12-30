//! Exponential Rosenbrock methods with an embedded error estimate and adaptive steps, for u' = f(t, u).

use crate::cx::{all_finite, axpy, check_size, norm2, poll, Cancel, Error};
use crate::krylov::{phi_action, KrylovOptions};
use crate::phi::{phi_pair, Matrix, PhiPair};

/// The methods.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RosenbrockMethod {
    /// the exponential Rosenbrock-Euler method: order 2, its error estimated by comparison with exprb32
    Euler23,
    /// exprb32: order 3, estimate of order 2
    Exprb32,
    /// exprb43: order 4, estimate of order 3
    Exprb43,
}

/// The Jacobian of f with respect to u.
pub enum Jacobian<'a> {
    /// writes df_i/du_j to entry i + j n; phi functions are computed as matrices
    #[allow(clippy::type_complexity)]
    Dense(&'a mut dyn FnMut(f64, &[f64], &mut [f64])),
    /// `(t, u, v, out)`: writes J(t, u) v to `out`; phi functions act through Krylov spaces.
    /// Steps are limited so that rounding, about 1e-15 |h J| relative to the vectors (more where e^{hJ} grows), stays below
    /// the tolerance of the actions. For extremely stiff systems `Dense` needs far fewer steps, but doesn't control its
    /// own rounding, which is of the order 1e-16 |h J| too
    #[allow(clippy::type_complexity)]
    Action(&'a mut dyn FnMut(f64, &[f64], &[f64], &mut [f64]), KrylovOptions),
}

/// df/dt, writes to the last argument.
pub type TimeDerivative<'a> = &'a mut dyn FnMut(f64, &[f64], &mut [f64]);

/// Tolerances and limits.
#[derive(Clone)]
pub struct AdaptiveOptions<'a> {
    pub rtol: f64,
    /// one positive value, or one per component
    pub atol: Vec<f64>,
    /// the first step; chosen from f(t0, u0) if absent, and raised to 64 eps |t0| if it is shorter
    pub first_step: Option<f64>,
    pub max_step: f64,
    /// accepted and rejected steps together: the caller's choice, by default no limit
    pub max_steps: u64,
    pub cancel: Cancel<'a>,
}
impl Default for AdaptiveOptions<'_> {
    fn default() -> Self {
        AdaptiveOptions { rtol: 1e-4, atol: vec![1e-7], first_step: None, max_step: f64::INFINITY, max_steps: u64::MAX, cancel: None }
    }
}

/// What [`integrate_rosenbrock`] returns.
#[derive(Clone, Debug)]
pub struct AdaptiveSolution {
    pub states: Vec<Vec<f64>>,
    pub accepted: u64,
    pub rejected: u64,
    /// evaluations of f, those for a differenced df/dt included (two per trial step)
    pub evaluations: u64,
    pub jacobians: u64,
    /// how often dense phi functions were computed (less than the steps where h and J repeat)
    pub coefficient_builds: u64,
    /// products J v in Krylov spaces
    pub products: u64,
    /// the smallest and largest accepted step
    pub smallest_step: f64,
    pub largest_step: f64,
    /// the step size proposed after the last step
    pub next_step: f64,
}

/// Rows of numbers: sum over (coefficient, k, vector) of coef phi_k(c h J) vector
type Combo<'a> = [(f64, usize, &'a [f64])];

enum Jac<'x, 'a> {
    Dense(Matrix, PhiPair),
    Action(&'x mut dyn FnMut(&[f64], &mut [f64]), KrylovOptions, f64, Cancel<'a>),
}

impl Jac<'_, '_> {
    fn times(&mut self, v: &[f64], out: &mut [f64], products: &mut u64) {
        match self {
            Jac::Dense(j, _) => {
                out.iter_mut().for_each(|o| *o = 0.0);
                j.gemv(1.0, v, out);
            }
            Jac::Action(mv, ..) => {
                mv(v, out);
                *products += 1;
            }
        }
    }
    /// sum coef phi_k(c h J) v, c = 1/2 or 1
    fn combo(&mut self, half: bool, h: f64, terms: &Combo, products: &mut u64) -> Result<Vec<f64>, Error> {
        let n = terms[0].2.len();
        match self {
            Jac::Dense(_, f) => {
                let mut out = vec![0.0; n];
                for &(c, k, v) in terms {
                    (if half { &f.half } else { &f.full })[k].gemv(c, v, &mut out);
                }
                Ok(out)
            }
            Jac::Action(mv, opt, tol, cancel) => {
                let mut b: Vec<Vec<f64>> = vec![Vec::new(); 5];
                for &(c, k, v) in terms {
                    if b[k].is_empty() {
                        b[k] = vec![0.0; n];
                    }
                    axpy(c, v, &mut b[k]);
                }
                while b.last().is_some_and(|v| v.is_empty()) {
                    b.pop();
                }
                let refs: Vec<&[f64]> = b.iter().map(|v| v.as_slice()).collect();
                if !b.iter().all(|v| all_finite(v)) {
                    return Err(Error::Overflow);
                }
                let r = phi_action(*mv, n, if half { 0.5 * h } else { h }, &refs, *tol, opt, *cancel)?;
                *products += r.products;
                // rounding alone may exceed the tolerance: the error estimate of the step would be worthless. The step is
                // rejected; the allowance falls with h
                if r.error_estimate > *tol * (1.0 + 1e-9) {
                    return Err(Error::Krylov);
                }
                Ok(r.value)
            }
        }
    }
}

/// One step from (t, u): the new value and the error estimate, or the values that became non-finite.
#[allow(clippy::too_many_arguments)]
fn step(method: RosenbrockMethod, f: &mut dyn FnMut(f64, &[f64], &mut [f64]), jac: &mut Jac, t: f64, h: f64, u: &[f64], f0: &[f64], v: &[f64], evals: &mut u64, products: &mut u64) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let n = u.len();
    // D(c, U) = f(t + c h, U) - f0 - J (U - u) - c h v
    let mut defect = |jac: &mut Jac, c: f64, x: &[f64], products: &mut u64| -> Vec<f64> {
        let mut d = vec![0.0; n];
        f(t + c * h, x, &mut d);
        *evals += 1;
        let du: Vec<f64> = x.iter().zip(u).map(|(a, b)| a - b).collect();
        let mut j = vec![0.0; n];
        jac.times(&du, &mut j, products);
        for i in 0..n {
            d[i] = d[i] - f0[i] - j[i] - c * h * v[i];
        }
        d
    };
    let add = |x: Vec<f64>| x.iter().zip(u).map(|(a, b)| a + b).collect::<Vec<f64>>();
    let euler: [(f64, usize, &[f64]); 2] = [(h, 1, f0), (h * h, 2, v)];
    if method != RosenbrockMethod::Exprb43 {
        let base = add(jac.combo(false, h, &euler, products)?);
        let d = defect(jac, 1.0, &base, products);
        if !all_finite(&d) {
            return Ok((d.clone(), d));
        }
        let e = jac.combo(false, h, &[(2.0 * h, 3, &d)], products)?;
        let new = if method == RosenbrockMethod::Euler23 { base } else { base.iter().zip(&e).map(|(a, b)| a + b).collect() };
        return Ok((new, e));
    }
    let u2 = add(jac.combo(true, h, &[(0.5 * h, 1, f0), (0.25 * h * h, 2, v)], products)?);
    let d2 = defect(jac, 0.5, &u2, products);
    if !all_finite(&d2) {
        return Ok((d2.clone(), d2));
    }
    let u3 = add(jac.combo(false, h, &[euler[0], euler[1], (h, 1, &d2)], products)?);
    let d3 = defect(jac, 1.0, &u3, products);
    if !all_finite(&d3) {
        return Ok((d3.clone(), d3));
    }
    let e = jac.combo(false, h, &[(-48.0 * h, 4, &d2), (12.0 * h, 4, &d3)], products)?;
    let new = jac.combo(false, h, &[euler[0], euler[1], (16.0 * h, 3, &d2), (-2.0 * h, 3, &d3)], products)?;
    let new = add(new.iter().zip(&e).map(|(a, b)| a + b).collect());
    // u_{n+1} - uhat_{n+1} = h phi_4 (36 D_1 - 48 D_2 + 12 D_3), D_1 = 0
    Ok((new, e))
}

/// df/dt at (t, u) by the parabola through f at t, t + d and t + 2 d, all in the step [t, t + h]: the error is about
/// d^2/3 times the third derivative. d = h/1024 keeps that far below the error of the step itself; d grows to at most
/// h/2 where h is so small that rounding of t would show. Exactly 0 if f doesn't depend on t.
fn difference(f: &mut dyn FnMut(f64, &[f64], &mut [f64]), t: f64, h: f64, u: &[f64], f0: &[f64], v: &mut [f64], evals: &mut u64) {
    let d = h * (f64::EPSILON * t.abs() / h).cbrt().clamp(1.0 / 1024.0, 0.5);
    let end = t + h;
    let (a, b) = ((t + d).min(end), (t + 2.0 * d).min(end));
    // the steps that rounding left
    let (da, db) = (a - t, b - t);
    v.iter_mut().for_each(|x| *x = 0.0);
    if !(0.0 < da && da < db) {
        return; // h is one or two units in the last place of t: h^2 df/dt is nothing
    }
    let mut fb = vec![0.0; u.len()];
    f(a, u, v);
    f(b, u, &mut fb);
    *evals += 2;
    for i in 0..u.len() {
        let (p, q) = ((v[i] - f0[i]) / da, (fb[i] - f0[i]) / db);
        v[i] = p - (q - p) * (da / (db - da));
    }
}

/// Integrates u' = f(t, u) and returns u at `outs` (strictly increasing, >= t0), which are hit exactly by cutting
/// steps. `ft` is df/dt; without it a difference of f inside the step is used (two more evaluations per trial step), so an
/// autonomous f needs nothing. f is called at times from t0 to the last output only.
#[allow(clippy::too_many_arguments)]
pub fn integrate_rosenbrock(
    method: RosenbrockMethod,
    f: &mut dyn FnMut(f64, &[f64], &mut [f64]),
    jacobian: &mut Jacobian,
    mut ft: Option<TimeDerivative>,
    t0: f64,
    u0: &[f64],
    outs: &[f64],
    opt: &AdaptiveOptions,
) -> Result<AdaptiveSolution, Error> {
    let n = u0.len();
    if n == 0 || !all_finite(u0) || !t0.is_finite() {
        return Err(Error::BadInput("u0 is non-empty, u0 and t0 are finite"));
    }
    if outs.is_empty() || outs.iter().any(|t| !t.is_finite()) || outs[0] < t0 || outs.windows(2).any(|w| w[0] >= w[1]) {
        return Err(Error::BadInput("output times are finite, strictly increasing and not before t0"));
    }
    let positive = |x: f64| x > 0.0 && x.is_finite();
    if !(opt.rtol >= 0.0 && opt.rtol < 1.0) || !(opt.atol.len() == 1 || opt.atol.len() == n) || !opt.atol.iter().all(|&a| positive(a)) {
        return Err(Error::BadInput("0 <= rtol < 1; atol is one positive number or one per component"));
    }
    if !(opt.max_step > 0.0) || opt.first_step.is_some_and(|h| !positive(h)) {
        return Err(Error::BadInput("step sizes are positive"));
    }
    check_size(&[n])?;
    if matches!(jacobian, Jacobian::Dense(_)) {
        check_size(&[n, n])?;
    }
    let mut sol = AdaptiveSolution { states: Vec::new(), accepted: 0, rejected: 0, evaluations: 0, jacobians: 0, coefficient_builds: 0, products: 0, smallest_step: f64::INFINITY, largest_step: 0.0, next_step: 0.0 };
    let weight = |i: usize, a: f64, b: f64| opt.atol[if opt.atol.len() == 1 { 0 } else { i }] + opt.rtol * a.abs().max(b.abs());
    // root mean square of x_i / (atol + rtol max(|a_i|, |b_i|))
    let size = |x: &[f64], a: &[f64], b: &[f64]| {
        let r: Vec<f64> = (0..n).map(|i| x[i] / weight(i, a[i], b[i])).collect();
        norm2(&r) / (n as f64).sqrt()
    };
    // the exponent of the local error estimate
    let order = if method == RosenbrockMethod::Exprb43 { 4.0 } else { 3.0 };

    let mut u = u0.to_vec();
    let mut t = t0;
    let mut f0 = vec![0.0; n];
    f(t, &u, &mut f0);
    sol.evaluations += 1;
    if !all_finite(&f0) {
        return Err(Error::NonFinite { t });
    }
    let last = outs[outs.len() - 1];
    let mut h = match opt.first_step {
        Some(h) => h,
        // u changes by about a hundredth of its size (or of the tolerance's), as if f stayed the same
        None => {
            let (d0, d1) = (size(&u, &u, &u), size(&f0, &u, &u));
            let h = 0.01 * d0.max(1.0) / d1;
            if positive(h) { h } else { 1e-3 * (last - t0) }
        }
    }
    .min(opt.max_step);
    if !(h > 0.0) {
        h = f64::MIN_POSITIVE.max(last - t0); // only for last == t0
    }
    // a first step that t can't resolve is raised, not refused: the error estimate judges the longer one
    h = h.max(64.0 * f64::EPSILON * t0.abs()).min(opt.max_step);
    let mut old_err: Option<f64> = None;
    let mut cache: Option<(f64, Matrix, PhiPair)> = None;
    let mut just_rejected = false;
    let mut next_out = 0;
    // J and df/dt at (t, u), kept while a step is repeated; a differenced df/dt belongs to one step size
    let (mut fresh, mut fresh_v) = (false, false);
    let mut jm = Matrix { n, a: Vec::new() };
    let mut v = vec![0.0; n];
    while next_out < outs.len() {
        if outs[next_out] == t {
            sol.states.push(u.clone());
            next_out += 1;
            continue;
        }
        poll(opt.cancel)?;
        if sol.accepted + sol.rejected >= opt.max_steps {
            return Err(Error::TooManySteps { t });
        }
        let goal = outs[next_out];
        let left = goal - t;
        if h <= 4.0 * f64::EPSILON * t.abs() && left > h {
            return Err(Error::StepTooSmall { t });
        }
        // a step that would leave a tiny rest takes it along
        let cut = h * 1.0001 >= left;
        let hs = if cut { left } else { h };
        if !fresh_v {
            match &mut ft {
                Some(g) => {
                    g(t, &u, &mut v);
                    if !all_finite(&v) {
                        return Err(Error::NonFinite { t });
                    }
                }
                None => difference(f, t, hs, &u, &f0, &mut v, &mut sol.evaluations),
            }
        }
        if !fresh {
            if let Jacobian::Dense(j) = &mut *jacobian {
                jm.a = vec![0.0; n * n];
                j(t, &u, &mut jm.a);
                sol.jacobians += 1;
                if !all_finite(&jm.a) {
                    return Err(Error::NonFinite { t });
                }
            }
            fresh = true;
        }
        let result = match &mut *jacobian {
            // f isn't finite somewhere in the step: a shorter one may avoid that
            _ if !all_finite(&v) => Err(Error::NonFinite { t }),
            Jacobian::Dense(_) => {
                let known = matches!(&cache, Some((hc, jc, _)) if *hc == hs && *jc == jm);
                let pair = match cache.take() {
                    Some((_, _, p)) if known => Ok(p),
                    old => {
                        drop(old); // before the next matrices are computed
                        sol.coefficient_builds += 1;
                        let hj = jm.scaled(hs);
                        if hj.a.iter().all(|x| x.is_finite()) { phi_pair(&hj, 4, opt.cancel) } else { Err(Error::Overflow) }
                    }
                };
                match pair {
                    Err(e) => Err(e),
                    Ok(p) => {
                        let mut jac = Jac::Dense(std::mem::replace(&mut jm, Matrix { n, a: Vec::new() }), p);
                        let r = step(method, f, &mut jac, t, hs, &u, &f0, &v, &mut sol.evaluations, &mut sol.products);
                        if let Jac::Dense(j, p) = jac {
                            jm = j.clone();
                            cache = Some((hs, j, p));
                        }
                        r
                    }
                }
            }
            Jacobian::Action(jv, kopt) => {
                // a 2-norm error of tol changes `size` by at most tol / (sqrt(n) min weight) = 0.02
                let tol = 0.02 * (n as f64).sqrt() * (0..n).fold(f64::INFINITY, |m, i| m.min(weight(i, u[i], u[i])));
                // an extreme atol leaves the numbers here
                let tol = tol.clamp(f64::MIN_POSITIVE, f64::MAX);
                let mut mv = |x: &[f64], y: &mut [f64]| jv(t, &u, x, y);
                let mut jac = Jac::Action(&mut mv, *kopt, tol, opt.cancel);
                step(method, f, &mut jac, t, hs, &u, &f0, &v, &mut sol.evaluations, &mut sol.products)
            }
        };
        let (new, err) = match result {
            Ok((new, e)) => {
                let s = if all_finite(&new) { size(&e, &u, &new) } else { f64::INFINITY };
                (new, s)
            }
            // a shorter step may avoid the overflow, and shortens the Krylov work
            Err(Error::Overflow | Error::NonFinite { .. } | Error::Krylov) => (Vec::new(), f64::INFINITY),
            Err(e) => return Err(e),
        };
        let mut f1 = vec![0.0; n];
        let mut ok = err <= 1.0;
        if ok {
            f(t + hs, &new, &mut f1);
            sol.evaluations += 1;
            ok = all_finite(&f1);
        }
        if !ok {
            sol.rejected += 1;
            just_rejected = true;
            fresh_v = ft.is_some();
            let q = if err.is_finite() && err > 1.0 { (0.9 * err.powf(-1.0 / order)).max(0.2) } else { 0.2 };
            h = hs * q;
            if t + h == t || h < f64::MIN_POSITIVE {
                return Err(Error::StepTooSmall { t });
            }
            continue;
        }
        // PI34 with the exponents 0.7 and 0.4 over the order; factor in [1/5, 5], at most 1 after a rejection
        let e = err.max(1e-10);
        let mut q = 0.9 * e.powf(-0.7 / order) * old_err.unwrap_or(e).powf(if old_err.is_some() { 0.4 / order } else { 0.0 });
        q = q.clamp(0.2, if just_rejected { 1.0 } else { 5.0 });
        // a small gain isn't worth new coefficients
        if q >= 1.0 && q < 1.2 {
            q = 1.0;
        }
        old_err = Some(e.max(1e-4));
        just_rejected = false;
        sol.accepted += 1;
        sol.smallest_step = sol.smallest_step.min(hs);
        sol.largest_step = sol.largest_step.max(hs);
        // a cut step says little about the step size: the uncut one is kept, or the cut one times q if that is longer;
        // with q < 1 the cut one asks for less
        h = if cut && hs < h && q >= 1.0 { h.max(hs * q) } else { hs * q }.min(opt.max_step);
        t = if cut { goal } else { t + hs };
        u = new;
        f0 = f1;
        (fresh, fresh_v) = (false, false);
    }
    sol.next_step = h;
    Ok(sol)
}
