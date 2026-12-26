//! Fixed steps: exponential Runge-Kutta methods, Lawson's method, and implicit-explicit methods.

use crate::cx::{all_finite, axpy, check_size, norm2, poll, Cancel, Error, Scalar};
use crate::linear::LinearPart;
use crate::tableau::{ark436, ars443, cox_matthews, etd1, etdrk2, hochbruck_ostermann, krogstad, lawson4, sbdf, ExpTableau, ImexTableau};

/// The fixed-step methods.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    /// exponential Euler, order 1
    Etd1,
    /// Cox and Matthews, order 2
    EtdRk2,
    /// Cox and Matthews' ETDRK4: order 4, reduced to 2 in the worst stiff case
    CoxMatthews4,
    /// Krogstad: order 4, reduced to 3 in the worst stiff case
    Krogstad4,
    /// Hochbruck and Ostermann, 5 stages: stiff order 4
    HochbruckOstermann5,
    /// integrating factor with the classical Runge-Kutta method: order 4, reduced to 1 if N doesn't satisfy the
    /// boundary conditions of L; constants N are not integrated exactly
    Lawson4,
    Sbdf2,
    Sbdf3,
    Sbdf4,
    Ars443,
    /// ARK4(3)6L[2]SA
    Ark436,
}

impl Method {
    pub const ALL: [Method; 11] = [
        Method::Etd1,
        Method::EtdRk2,
        Method::CoxMatthews4,
        Method::Krogstad4,
        Method::HochbruckOstermann5,
        Method::Lawson4,
        Method::Sbdf2,
        Method::Sbdf3,
        Method::Sbdf4,
        Method::Ars443,
        Method::Ark436,
    ];
    /// The classical order (h -> 0 for a fixed system).
    pub fn order(self) -> usize {
        match self {
            Method::Etd1 => 1,
            Method::EtdRk2 | Method::Sbdf2 => 2,
            Method::Sbdf3 | Method::Ars443 => 3,
            _ => 4,
        }
    }
    /// The coefficients of an exponential method; `None` for the implicit-explicit ones.
    pub fn tableau(self) -> Option<ExpTableau> {
        match self {
            Method::Etd1 => Some(etd1()),
            Method::EtdRk2 => Some(etdrk2()),
            Method::CoxMatthews4 => Some(cox_matthews()),
            Method::Krogstad4 => Some(krogstad()),
            Method::HochbruckOstermann5 => Some(hochbruck_ostermann()),
            Method::Lawson4 => Some(lawson4()),
            _ => None,
        }
    }
    /// The length of the interval [-x, 0] on which the explicit part alone (L = 0) is stable for u' = -u
    /// (check/limits.py computes them).
    pub fn real_limit(self) -> f64 {
        match self {
            Method::Etd1 | Method::EtdRk2 => 2.0,
            Method::CoxMatthews4 | Method::Krogstad4 | Method::HochbruckOstermann5 | Method::Lawson4 => 2.785293563405282,
            Method::Sbdf2 => 4.0 / 3.0,
            Method::Sbdf3 => 20.0 / 21.0,
            Method::Sbdf4 => 32.0 / 45.0,
            Method::Ars443 => 2.14315938657365,
            Method::Ark436 => 4.234498399636937,
        }
    }
}

/// Limits and the cancel callback.
#[derive(Clone, Copy)]
pub struct Options<'a> {
    /// the largest number of grid steps from t0 to the last output time: the caller's choice, by default none
    pub max_steps: u64,
    pub cancel: Cancel<'a>,
}
impl Default for Options<'_> {
    fn default() -> Self {
        Options { max_steps: u64::MAX, cancel: None }
    }
}

/// What [`integrate`] returns.
#[derive(Clone, Debug)]
pub struct Solution<S> {
    /// u at each requested time
    pub states: Vec<Vec<S>>,
    /// full steps h on the grid t0 + k h
    pub steps: u64,
    /// extra steps, shorter than h, from a grid point to an output time between two grid points
    pub cut_steps: u64,
    /// evaluations of N
    pub evaluations: u64,
    /// how often coefficients (or factorizations) were computed: once per different step size
    pub coefficient_builds: u64,
    /// products with L inside Krylov evaluations
    pub products: u64,
    /// ARK4(3) only: the largest 2-norm of a grid step's embedded error estimate
    pub embedded_error: Option<f64>,
    /// the largest |N(U_i) - N(U_j)| / |U_i - U_j| seen between consecutive stages (or steps); 0 if none was seen
    pub lipschitz: f64,
    /// [`Method::real_limit`] / `lipschitz`: a heuristic for the largest stable h (infinite if `lipschitz` is 0)
    pub step_limit: f64,
}

/// N of u' = L u + N(t, u): writes N(t, u) to the last argument.
pub type Nonlinear<'a, S> = &'a mut dyn FnMut(f64, &[S], &mut [S]);

/// Counters and the Lipschitz estimate.
struct Run<'a, 'b, S> {
    n: Nonlinear<'a, S>,
    evals: u64,
    products: u64,
    lip: f64,
    cancel: Cancel<'b>,
}

impl<S: Scalar> Run<'_, '_, S> {
    fn eval(&mut self, t: f64, u: &[S]) -> Vec<S> {
        let mut out = vec![S::ZERO; u.len()];
        (self.n)(t, u, &mut out);
        self.evals += 1;
        out
    }
    /// Records |dN|/|dU|, unless dU is rounding.
    fn watch(&mut self, u: &[S], v: &[S], nu: &[S], nv: &[S]) {
        let d = |a: &[S], b: &[S]| norm2(&a.iter().zip(b).map(|(&x, &y)| x - y).collect::<Vec<S>>());
        let du = d(u, v);
        if du > 1e-8 * norm2(u) {
            let q = d(nu, nv) / du;
            if q.is_finite() {
                self.lip = self.lip.max(q);
            }
        }
    }

    fn exponential<L: LinearPart<S>>(&mut self, lin: &L, tab: &ExpTableau, w: &L::Weights, t: f64, h: f64, u: &[S]) -> Result<Vec<S>, Error> {
        let mut ns: Vec<Vec<S>> = Vec::with_capacity(tab.rows.len());
        ns.push(self.eval(t, u));
        let mut prev = u.to_vec();
        let mut out = vec![S::ZERO; u.len()];
        for (i, row) in tab.rows.iter().enumerate() {
            self.products += lin.combine(w, tab, i, h, u, &ns, &mut out, self.cancel).map_err(|e| match e {
                // a Krylov action knows only its own time
                Error::NonFinite { .. } => Error::NonFinite { t },
                e => e,
            })?;
            if i + 1 < tab.rows.len() {
                let f = self.eval(t + row.c.value() * h, &out);
                self.watch(&out, &prev, &f, &ns[i]);
                ns.push(f);
                std::mem::swap(&mut prev, &mut out);
            }
        }
        Ok(out)
    }

    /// One step; the second value is the 2-norm of the embedded error estimate.
    fn imex<L: LinearPart<S>>(&mut self, lin: &L, tab: &ImexTableau, f: &L::Factor, t: f64, h: f64, u: &[S]) -> Result<(Vec<S>, f64), Error> {
        let s = tab.c.len();
        let mut ns: Vec<Vec<S>> = vec![self.eval(t, u)];
        let mut k0 = vec![S::ZERO; u.len()];
        lin.apply(u, &mut k0);
        let mut ks = vec![k0]; // L U_i
        let mut prev = u.to_vec();
        for i in 1..s {
            let mut r = u.to_vec();
            for j in 0..i {
                axpy(h * tab.ae[i][j], &ns[j], &mut r);
                axpy(h * tab.ai[i][j], &ks[j], &mut r);
            }
            let mut x = r.clone();
            lin.solve(f, &mut x)?;
            // L U_i from the stage equation: no product with a large L
            ks.push(x.iter().zip(&r).map(|(&a, &b)| (a - b).times(1.0 / (h * tab.gamma))).collect());
            let nx = self.eval(t + tab.c[i] * h, &x);
            self.watch(&x, &prev, &nx, &ns[i - 1]);
            ns.push(nx);
            prev = x;
        }
        // b of the implicit part is its last row, so u_{n+1} = U_s + h sum (b_j - ae_sj) N_j
        let mut out = prev;
        for j in 0..s {
            axpy(h * (tab.b[j] - tab.ae[s - 1].get(j).copied().unwrap_or(0.0)), &ns[j], &mut out);
        }
        let mut err = 0.0;
        if let Some(bh) = &tab.bhat {
            let mut e = vec![S::ZERO; u.len()];
            for j in 0..s {
                axpy(h * (tab.b[j] - bh[j]), &ns[j], &mut e);
                axpy(h * (tab.b[j] - bh[j]), &ks[j], &mut e);
            }
            err = norm2(&e);
        }
        Ok((out, err))
    }
}

/// Where an output time lies on the grid t0 + k h: full steps, and the rest (0 on the grid).
fn locate(t0: f64, tb: f64, h: f64) -> (f64, f64) {
    let q = (tb - t0) / h;
    let k = q.round();
    // equal to a grid point up to the rounding of the times themselves
    if (tb - (t0 + k * h)).abs() <= 4.0 * f64::EPSILON * t0.abs().max(tb.abs()) {
        return (k, 0.0);
    }
    let k = q.floor();
    (k, tb - (t0 + k * h))
}

/// Integrates u' = L u + N(t, u) from (t0, u0) with step h and returns u at `outs` (strictly increasing, >= t0).
///
/// The steps lie on the grid t0 + k h whatever the outputs are. An output between two grid points gets one extra,
/// shorter step from the grid point before it, which the main computation doesn't use; for SBDF that step is one of
/// ARK4(3), which also provides the starting values.
#[allow(clippy::too_many_arguments)]
pub fn integrate<S: Scalar, L: LinearPart<S>>(method: Method, lin: &L, n: Nonlinear<S>, t0: f64, u0: &[S], outs: &[f64], h: f64, opt: &Options) -> Result<Solution<S>, Error> {
    integrate_projected(method, lin, n, &|_| (), t0, u0, outs, h, opt)
}

/// [`integrate`], with `project` applied to the state after every step: it removes a rounding error that N can't see
/// and that L would let grow.
#[allow(clippy::too_many_arguments)]
pub(crate) fn integrate_projected<S: Scalar, L: LinearPart<S>>(method: Method, lin: &L, n: Nonlinear<S>, project: &dyn Fn(&mut [S]), t0: f64, u0: &[S], outs: &[f64], h: f64, opt: &Options) -> Result<Solution<S>, Error> {
    let dim = lin.dim();
    if u0.len() != dim || dim == 0 {
        return Err(Error::BadInput("u0 has the dimension of L"));
    }
    if !all_finite(u0) || !t0.is_finite() || !(h > 0.0 && h.is_finite()) {
        return Err(Error::BadInput("u0 and t0 are finite, h positive and finite"));
    }
    if outs.is_empty() || outs.iter().any(|t| !t.is_finite()) || outs[0] < t0 || outs.windows(2).any(|w| w[0] >= w[1]) {
        return Err(Error::BadInput("output times are finite, strictly increasing and not before t0"));
    }
    check_size(&[dim, 2])?;
    let last = outs[outs.len() - 1];
    // written so that an infinite or NaN count is refused too. From 2^53 on the grid points can't be counted
    let grid = locate(t0, last, h).0;
    if !(grid <= opt.max_steps as f64 && grid < 9007199254740992.0) {
        return Err(Error::TooManySteps { t: t0 });
    }
    let tab = method.tableau();
    let itab = if method == Method::Ars443 { ars443() } else { ark436() };
    let multi = match method {
        Method::Sbdf2 => sbdf(2),
        Method::Sbdf3 => sbdf(3),
        Method::Sbdf4 => sbdf(4),
        _ => None,
    };
    let mut run = Run { n, evals: 0, products: 0, lip: 0.0, cancel: opt.cancel };
    let mut sol = Solution { states: Vec::with_capacity(outs.len()), steps: 0, cut_steps: 0, evaluations: 0, coefficient_builds: 0, products: 0, embedded_error: None, lipschitz: 0.0, step_limit: f64::INFINITY };

    // coefficients: one set for h, one for the last cut step
    let mut main_w: Option<L::Weights> = None;
    let mut cut_w: Option<(f64, L::Weights)> = None;
    let mut main_f: Option<L::Factor> = None;
    let mut cut_f: Option<(f64, L::Factor)> = None;
    let mut multi_f: Option<L::Factor> = None;
    let mut u = u0.to_vec();
    // SBDF: (u, N) at the last grid points, newest first
    let mut past: Vec<(Vec<S>, Vec<S>)> = Vec::new();
    let mut k = 0u64;
    for &tb in outs {
        let (grid, rest) = locate(t0, tb, h);
        while (k as f64) < grid {
            poll(opt.cancel)?;
            let t = t0 + k as f64 * h;
            let mut new = if let Some(tab) = &tab {
                if main_w.is_none() {
                    main_w = Some(lin.weights(tab, h, opt.cancel)?);
                    sol.coefficient_builds += 1;
                }
                match &main_w {
                    Some(w) => run.exponential(lin, tab, w, t, h, &u)?,
                    None => return Err(Error::TooLarge),
                }
            } else {
                let mut stepped = None;
                if let Some((a0, alpha, beta)) = multi {
                    let nu = run.eval(t, &u);
                    if let Some((v, nv)) = past.first() {
                        run.watch(&u, v, &nu, nv);
                    }
                    past.insert(0, (u.clone(), nu));
                    past.truncate(alpha.len());
                    if past.len() == alpha.len() {
                        if multi_f.is_none() {
                            multi_f = Some(lin.factor(h / a0, opt.cancel)?);
                            sol.coefficient_builds += 1;
                        }
                        let mut r = vec![S::ZERO; dim];
                        for (j, (v, nv)) in past.iter().enumerate() {
                            axpy(-alpha[j] / a0, v, &mut r);
                            axpy(h * beta[j] / a0, nv, &mut r);
                        }
                        if let Some(f) = &multi_f {
                            lin.solve(f, &mut r)?;
                        }
                        stepped = Some(r);
                    }
                }
                match stepped {
                    Some(r) => r,
                    None => {
                        if main_f.is_none() {
                            main_f = Some(lin.factor(h * itab.gamma, opt.cancel)?);
                            sol.coefficient_builds += 1;
                        }
                        let f = main_f.as_ref().ok_or(Error::TooLarge)?;
                        let (x, e) = run.imex(lin, &itab, f, t, h, &u)?;
                        if method == Method::Ark436 {
                            sol.embedded_error = Some(sol.embedded_error.unwrap_or(0.0).max(e));
                        }
                        x
                    }
                }
            };
            if !all_finite(&new) {
                return Err(Error::NonFinite { t });
            }
            project(&mut new);
            u = new;
            k += 1;
            sol.steps += 1;
        }
        if rest == 0.0 {
            sol.states.push(u.clone());
            continue;
        }
        poll(opt.cancel)?;
        let t = t0 + k as f64 * h;
        let mut new = if let Some(tab) = &tab {
            if cut_w.as_ref().map(|c| c.0) != Some(rest) {
                drop(cut_w.take()); // before the next set is computed
                cut_w = Some((rest, lin.weights(tab, rest, opt.cancel)?));
                sol.coefficient_builds += 1;
            }
            let w = cut_w.as_ref().ok_or(Error::TooLarge)?;
            run.exponential(lin, tab, &w.1, t, rest, &u)?
        } else {
            if cut_f.as_ref().map(|c| c.0) != Some(rest) {
                drop(cut_f.take());
                cut_f = Some((rest, lin.factor(rest * itab.gamma, opt.cancel)?));
                sol.coefficient_builds += 1;
            }
            let f = cut_f.as_ref().ok_or(Error::TooLarge)?;
            run.imex(lin, &itab, &f.1, t, rest, &u)?.0
        };
        if !all_finite(&new) {
            return Err(Error::NonFinite { t });
        }
        project(&mut new);
        sol.cut_steps += 1;
        sol.states.push(new);
    }
    sol.evaluations = run.evals;
    sol.products = run.products;
    sol.lipschitz = run.lip;
    if run.lip > 0.0 {
        sol.step_limit = method.real_limit() / run.lip;
    }
    Ok(sol)
}
