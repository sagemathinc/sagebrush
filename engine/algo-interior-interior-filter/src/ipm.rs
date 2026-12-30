//! The interior point filter line search (Algorithm A of Wächter and Biegler), used for the problem and, a
//! second time, for its restoration phase.

use crate::ldl::{Factor, LdlError, Symbolic};
use crate::problem::{fixed, outside, split, top, Base, Halt, Hm, Inner, Resto, RHO};
use crate::qn::{dot, Qn};
use crate::{Hooks, IterInfo, Options, Report};

// The constants of Section 2.5 and Section 3.
const S_MAX: f64 = 100.0;
const K_EPS: f64 = 10.0;
const K_MU: f64 = 0.2;
const TH_MU: f64 = 1.5;
const TAU_MIN: f64 = 0.99;
const G_THETA: f64 = 1e-5;
const G_PHI: f64 = 1e-5;
const DELTA: f64 = 1.0;
const G_ALPHA: f64 = 0.05;
const S_THETA: f64 = 1.1;
const S_PHI: f64 = 2.3;
const ETA: f64 = 1e-4;
const P_MAX: usize = 4;
/// Own choice (the paper leaves kappa_soc open): a further correction must halve the violation, SPEC.md "Choices".
const K_SOC: f64 = 0.5;
const K_SIGMA: f64 = 1e10;
const K_RESTO: f64 = 0.9;
const K_F: f64 = 0.999;
const K_D: f64 = 1e-4;
const LAM_MAX: f64 = 1e3;
const DW_MIN: f64 = 1e-20;
const DW_0: f64 = 1e-4;
const DW_MAX: f64 = 1e40;
const DC: f64 = 1e-8;
/// First pivot threshold, and the largest backward error of a direction that doesn't call for a larger one: SPEC.md.
const U_0: f64 = 0.01;
const OMEGA_MAX: f64 = 1.5e-8;
/// Own (SPEC.md, "second_order"): the claim reaches this many times the distance to each held side, and a denial
/// needs a fall of about this many times a multiplier times its distance.
const REACH: f64 = 1e3;
/// Own (SPEC.md, "second_order"): how close d ln s / d ln mu of a held side must be to 1.
const SHARE: f64 = 0.1;
/// Own (SPEC.md, "second_order"): the relative error of the Hessian's entries that no answer may depend on.
const BLUR: f64 = 1e-6;
/// Own (SPEC.md, "second_order"): gradients of active sides count as dependent if a combination of the normalised rows
/// has a square below this.
const DEPENDENT: f64 = 1e-6;
/// Own, measured (RESULTS.md, "Patience"): iterations without halving the last test's worst ratio, before giving up.
const PATIENCE: usize = 20;

fn norm_inf(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |a, x| top(a, x.abs()))
}
fn norm1(v: &[f64]) -> f64 {
    v.iter().map(|x| x.abs()).sum()
}
fn all_finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

/// How an inner run ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum End {
    Converged,
    /// Converged in the scaled problem but not in the user's units, and the scale factors are out of date.
    Rescale,
    /// The restoration found a point for the regular method.
    Found,
    Infeasible,
    Diverging,
    ObjectiveLimit,
    IterationLimit,
    EvaluationLimit,
    Stopped,
    Stalled,
    DerivativeFailure,
}

pub(crate) struct Filter {
    pub theta_max: f64,
    pub pts: Vec<(f64, f64)>,
}

impl Filter {
    /// Not in the prohibited region (rounding of phi allowed for, Section 3.10).
    fn ok(&self, th: f64, phi: f64) -> bool {
        th < self.theta_max && self.pts.iter().all(|&(t, p)| th < t || phi - 10.0 * f64::EPSILON * p.abs() < p)
    }
    fn add(&mut self, th: f64, phi: f64) {
        let (t, p) = ((1.0 - G_THETA) * th, phi - G_PHI * th);
        self.pts.retain(|&(a, b)| !(a >= t && b >= p));
        self.pts.push((t, p));
    }
}

/// A point with everything evaluated at it.
#[derive(Clone)]
struct Pt {
    w: Vec<f64>,
    f: f64,
    g: Vec<f64>,
    grad: Vec<f64>,
    jac: Vec<f64>,
}

#[derive(Clone)]
struct Dir {
    w: Vec<f64>,
    lam: Vec<f64>,
    zl: Vec<f64>,
    zu: Vec<f64>,
}

/// The four block rows of (9): dual, constraints, lower and upper complementarity.
#[derive(Clone)]
struct Rows {
    a: Vec<f64>,
    b: Vec<f64>,
    c1: Vec<f64>,
    c2: Vec<f64>,
}

impl Rows {
    /// The largest |self_i| / size_i (0/0 is 0; NaN and overflow give infinity).
    fn over(&self, size: &Rows) -> f64 {
        let mut w = 0.0f64;
        for (r, s) in [(&self.a, &size.a), (&self.b, &size.b), (&self.c1, &size.c1), (&self.c2, &size.c2)] {
            for (r, s) in r.iter().zip(s) {
                if !(r.is_finite() && s.is_finite()) {
                    return f64::INFINITY;
                }
                if *r != 0.0 {
                    w = w.max(r.abs() / s);
                }
            }
        }
        w
    }
}

fn abs(v: &[f64]) -> Vec<f64> {
    v.iter().map(|x| x.abs()).collect()
}
fn sum(a: &[f64], b: &[f64]) -> Vec<f64> {
    a.iter().zip(b).map(|(x, y)| x + y).collect()
}

/// What the restoration needs of the regular method, to know when to hand back.
pub(crate) struct Outer<'f> {
    filter: &'f Filter,
    n: usize,
    lo: Vec<f64>,
    hi: Vec<f64>,
    mu: f64,
    theta0: f64,
}

pub(crate) struct Solver<'s, E> {
    pub p: &'s mut dyn Inner<E>,
    opts: &'s Options,
    hooks: &'s mut dyn Hooks,
    n: usize,
    m: usize,
    lo: Vec<f64>,
    hi: Vec<f64>,
    jr: Vec<usize>,
    jc: Vec<usize>,
    hr: Vec<usize>,
    hc: Vec<usize>,
    qn: Option<Qn>,
    qn_n: usize,
    sym: Symbolic,
    border: usize,
    cur: Pt,
    pub lam: Vec<f64>,
    pub zl: Vec<f64>,
    pub zu: Vec<f64>,
    pub mu: f64,
    floor: f64,
    filter: Filter,
    theta_min: f64,
    hvals: Vec<f64>,
    dw_last: f64,
    u: f64,
    /// Backward errors below this are rounding of the residual itself (SPEC.md).
    level: f64,
    /// The last step length.
    alpha: f64,
    /// The last trial point's residuals in kept constraints, before their slacks were moved (empty without such).
    bent: Vec<f64>,
}

fn slack(w: f64, b: f64) -> f64 {
    (w - b).abs()
}

type Res<T, E> = Result<T, Halt<E>>;

impl<'s, E> Solver<'s, E> {
    #[allow(clippy::too_many_arguments)]
    pub fn new(p: &'s mut dyn Inner<E>, w: Vec<f64>, mu: f64, z: Option<(Vec<f64>, Vec<f64>)>, opts: &'s Options, hooks: &'s mut dyn Hooks) -> Res<Solver<'s, E>, E> {
        let (n, m) = (p.n(), p.m());
        let (jr, jc) = p.jac_pat();
        let (hr, hc) = p.hess_pat();
        let (qn_n, qn) = match p.qn() {
            Some((k, mem)) => (k, Some(Qn::new(k, mem))),
            None => (0, None),
        };
        let border = qn.as_ref().map_or(0, |q| q.border());
        // the KKT matrix's pattern: diagonal, Hessian, dense quasi-Newton part, Jacobian, border
        let mut ri: Vec<usize> = (0..n + m).collect();
        let mut ci = ri.clone();
        ri.extend(&hr);
        ci.extend(&hc);
        if let Some(Qn::Dense { .. }) = &qn {
            for i in 0..qn_n {
                for j in 0..=i {
                    ri.push(i);
                    ci.push(j);
                }
            }
        }
        ri.extend(jr.iter().map(|i| n + i));
        ci.extend(&jc);
        for i in 0..border {
            for j in 0..qn_n {
                ri.push(n + m + i);
                ci.push(j);
            }
        }
        for i in 0..border {
            for j in 0..=i {
                ri.push(n + m + i);
                ci.push(n + m + j);
            }
        }
        let zero: Vec<bool> = (0..n + m + border).map(|i| i >= n && i < n + m).collect();
        let sym = Symbolic::with_cancel(n + m + border, &ri, &ci, &zero, border, opts.max_factor, &mut || hooks.cancelled()).map_err(|e| match e {
            LdlError::Cancelled => Halt::Cancelled,
            _ => Halt::TooLarge,
        })?;
        let (lo, hi) = (p.lo().to_vec(), p.hi().to_vec());
        let (zl, zu) = z.unwrap_or_else(|| (vec![1.0; n], vec![1.0; n]));
        let zl = (0..n).map(|i| if lo[i].is_finite() { zl[i] } else { 0.0 }).collect();
        let zu = (0..n).map(|i| if hi[i].is_finite() { zu[i] } else { 0.0 }).collect();
        let nh = hr.len();
        let nj = jr.len();
        // terms in the longest row of (9): Hessian, quasi-Newton product, Jacobian, two multipliers, shift, right side
        let mut terms = vec![5usize; n + m];
        for (&i, &j) in hr.iter().zip(&hc) {
            terms[i] += 1;
            terms[j] += 1;
        }
        for (&i, &j) in jr.iter().zip(&jc) {
            terms[n + i] += 1;
            terms[j] += 1;
        }
        let level = (terms.iter().max().copied().unwrap_or(5) as f64 + 1.0) * f64::EPSILON;
        let mut s = Solver {
            p,
            opts,
            hooks,
            n,
            m,
            lo,
            hi,
            jr,
            jc,
            hr,
            hc,
            qn,
            qn_n,
            sym,
            border,
            cur: Pt { w, f: 0.0, g: vec![0.0; m], grad: vec![0.0; n], jac: vec![0.0; nj] },
            lam: vec![0.0; m],
            zl,
            zu,
            mu,
            floor: opts.tol.max(1e-16) / 10.0,
            filter: Filter { theta_max: f64::INFINITY, pts: vec![] },
            theta_min: 0.0,
            hvals: vec![0.0; nh],
            dw_last: 0.0,
            u: U_0,
            level,
            alpha: 0.0,
            bent: vec![],
        };
        s.refresh()?;
        s.p.settle(&mut s.cur.w, &mut s.cur.g);
        Ok(s)
    }

    /// Evaluate everything at the current point.
    fn refresh(&mut self) -> Res<bool, E> {
        self.cur.f = self.p.eval(&self.cur.w, self.mu, &mut self.cur.g)?;
        self.p.derivs(&self.cur.w, self.mu, &mut self.cur.grad, &mut self.cur.jac)?;
        Ok(self.cur.f.is_finite() && all_finite(&self.cur.g) && all_finite(&self.cur.grad) && all_finite(&self.cur.jac))
    }

    fn jt(&self, jac: &[f64], v: &[f64], out: &mut [f64]) {
        for ((&r, &c), a) in self.jr.iter().zip(&self.jc).zip(jac) {
            out[c] += a * v[r];
        }
    }

    fn sl(&self, w: &[f64], i: usize) -> f64 {
        slack(w[i], self.lo[i])
    }
    fn su(&self, w: &[f64], i: usize) -> f64 {
        slack(self.hi[i], w[i])
    }

    /// Damping of one-sided variables (Section 3.7): +1, -1 or 0.
    fn side(&self, i: usize) -> f64 {
        match (self.lo[i].is_finite(), self.hi[i].is_finite()) {
            (true, false) => 1.0,
            (false, true) => -1.0,
            _ => 0.0,
        }
    }

    /// The barrier function at a point.
    fn phi(&self, w: &[f64], f: f64) -> f64 {
        let (mut logs, mut damp) = (0.0, 0.0);
        for i in 0..self.n {
            let (l, h) = (self.lo[i].is_finite(), self.hi[i].is_finite());
            if l {
                logs += self.sl(w, i).ln();
            }
            if h {
                logs += self.su(w, i).ln();
            }
            if l && !h {
                damp += self.sl(w, i);
            } else if h && !l {
                damp += self.su(w, i);
            }
        }
        f - self.mu * logs + K_D * self.mu * damp
    }

    /// Residual of the dual equations: grad + J'lam - zl + zu (+ damping).
    fn dual(&self, pt: &Pt, lam: &[f64], zl: &[f64], zu: &[f64], damped: bool) -> Vec<f64> {
        let mut r = pt.grad.clone();
        self.jt(&pt.jac, lam, &mut r);
        for i in 0..self.n {
            r[i] += zu[i] - zl[i];
            if damped {
                r[i] += K_D * self.mu * self.side(i);
            }
        }
        r
    }

    fn compl(&self, w: &[f64], zl: &[f64], zu: &[f64], mu: f64) -> f64 {
        let mut c = 0.0f64;
        for i in 0..self.n {
            if self.lo[i].is_finite() {
                c = top(c, (self.sl(w, i) * zl[i] - mu).abs());
            }
            if self.hi[i].is_finite() {
                c = top(c, (self.su(w, i) * zu[i] - mu).abs());
            }
        }
        c
    }

    /// Equation (5).
    fn error(&self, mu: f64) -> f64 {
        let (sd, sc) = scales(&self.lam, &self.zl, &self.zu, self.n, self.m);
        let d = norm_inf(&self.dual(&self.cur, &self.lam, &self.zl, &self.zu, mu > 0.0));
        top(top(d / sd, norm_inf(&self.cur.g)), self.compl(&self.cur.w, &self.zl, &self.zu, mu) / sc)
    }

    /// The 1-norm of the primal-dual equations (Section 3.3.2).
    fn pd_error(&self, pt: &Pt, lam: &[f64], zl: &[f64], zu: &[f64]) -> f64 {
        let mut e = norm1(&self.dual(pt, lam, zl, zu, true)) + norm1(&pt.g);
        for i in 0..self.n {
            if self.lo[i].is_finite() {
                e += (self.sl(&pt.w, i) * zl[i] - self.mu).abs();
            }
            if self.hi[i].is_finite() {
                e += (self.su(&pt.w, i) * zu[i] - self.mu).abs();
            }
        }
        e
    }

    // ---------------------------------------------------------------- linear algebra

    /// Values of the KKT matrix with this diagonal added to the Hessian block.
    fn matrix(&self, diag: &[f64], dc: f64, unit: bool) -> Vec<f64> {
        let mut v = Vec::with_capacity(self.n + self.m + self.hvals.len() + self.jr.len());
        v.extend_from_slice(diag);
        v.extend(std::iter::repeat_n(-dc, self.m));
        let z = if unit { 0.0 } else { 1.0 };
        v.extend(self.hvals.iter().map(|h| z * h));
        if let Some(Qn::Dense { n, b, .. }) = &self.qn {
            for i in 0..*n {
                v.extend(b[i * n..i * n + i + 1].iter().map(|x| z * x));
            }
        }
        v.extend_from_slice(&self.cur.jac);
        if let Some(q @ Qn::Limited { n, mem, .. }) = &self.qn {
            if unit {
                Qn::new(*n, Some(*mem)).border_vals(&mut v);
            } else {
                q.border_vals(&mut v);
            }
        }
        v
    }

    /// The part of the quasi-Newton matrix that sits on the diagonal (the limited memory form's sigma).
    fn qn_diag(&self) -> f64 {
        match &self.qn {
            Some(Qn::Limited { sigma, .. }) => *sigma,
            _ => 0.0,
        }
    }

    /// None: a number overflowed on the way.
    fn factor(&mut self, v: &[f64], u: f64) -> Res<Option<Factor>, E> {
        self.p.counts().factor += 1;
        match self.sym.factor(v, u, &mut || self.hooks.cancelled()) {
            Ok(f) => Ok(Some(f)),
            Err(LdlError::NonFinite) => Ok(None),
            Err(LdlError::Cancelled) => Err(Halt::Cancelled),
            Err(_) => Err(Halt::TooLarge),
        }
    }

    fn sigma(&self, i: usize) -> f64 {
        let mut s = 0.0;
        if self.lo[i].is_finite() {
            s += self.zl[i] / self.sl(&self.cur.w, i);
        }
        if self.hi[i].is_finite() {
            s += self.zu[i] / self.su(&self.cur.w, i);
        }
        s
    }

    fn diag(&self, dw: f64) -> Vec<f64> {
        let q = self.qn_diag();
        (0..self.n).map(|i| self.sigma(i) + dw + if i < self.qn_n { q } else { 0.0 }).collect()
    }

    /// A factorisation of the matrix of (13) with n positive and m negative eigenvalues, and the shifts used.
    ///
    /// The sequence of delta_w is Algorithm IC of the paper. When delta_c is needed is decided at each iteration
    /// by the inertia alone (SPEC.md, "Rank of the Jacobian"): nothing is remembered from earlier iterations.
    fn factor_kkt(&mut self) -> Res<Option<(Factor, f64, f64)>, E> {
        let half = self.border / 2;
        let (want_pos, want_neg) = (self.n + half, self.m + half);
        let mut shifts = (0.0f64, 0.0f64);
        loop {
            let v = self.matrix(&self.diag(shifts.0), shifts.1, false);
            if !all_finite(&v) {
                return Ok(None);
            }
            let Some(f) = self.factor(&v, self.u)? else { return Ok(None) };
            let t = f.inertia();
            if (t.pos, t.neg, t.zero) == (want_pos, want_neg, 0) {
                if shifts.0 > 0.0 {
                    self.dw_last = shifts.0;
                }
                return Ok(Some((f, shifts.0, shifts.1)));
            }
            // fewer than m negative eigenvalues prove the Jacobian's rank below m, a zero one allows it
            if shifts.1 == 0.0 && self.m > 0 && (t.neg < want_neg || t.zero > 0) {
                shifts.1 = DC * self.mu.powf(0.25);
                continue; // (the shift delta_w comes only if this isn't enough)
            }
            shifts.0 = match (shifts.0 > 0.0, self.dw_last > 0.0) {
                (false, false) => DW_0,
                (false, true) => DW_MIN.max(self.dw_last / 3.0),
                (true, false) => 100.0 * shifts.0,
                (true, true) => 8.0 * shifts.0,
            };
            if shifts.0 > DW_MAX {
                return Ok(None);
            }
        }
    }

    /// The unreduced system (9) with the shifts applied to d: for each block row its residual `r - M d` and the
    /// size `|M| |d| + |r|` that the residual is measured by (SPEC.md, "Backward error").
    fn residual(&self, dw: f64, dc: f64, r: &Rows, d: &Dir) -> (Rows, Rows) {
        let (n, k) = (self.n, self.qn_n);
        let mut res = r.clone();
        let mut size = Rows { a: abs(&r.a), b: abs(&r.b), c1: abs(&r.c1), c2: abs(&r.c2) };
        for i in 0..n {
            let t = dw * d.w[i];
            res.a[i] += d.zl[i] - d.zu[i] - t;
            size.a[i] += d.zl[i].abs() + d.zu[i].abs() + t.abs();
            if self.lo[i].is_finite() {
                let (x, y) = (self.zl[i] * d.w[i], self.sl(&self.cur.w, i) * d.zl[i]);
                res.c1[i] -= x + y;
                size.c1[i] += x.abs() + y.abs();
            }
            if self.hi[i].is_finite() {
                let (x, y) = (self.zu[i] * d.w[i], self.su(&self.cur.w, i) * d.zu[i]);
                res.c2[i] += x - y;
                size.c2[i] += x.abs() + y.abs();
            }
        }
        let mut entry = |i: usize, t: f64| {
            res.a[i] -= t;
            size.a[i] += t.abs();
        };
        for ((&i, &j), h) in self.hr.iter().zip(&self.hc).zip(&self.hvals) {
            entry(i, h * d.w[j]);
            if i != j {
                entry(j, h * d.w[i]);
            }
        }
        if let Some(q) = &self.qn {
            // (B d as one term: B itself is only defined to rounding)
            let mut t = vec![0.0; k];
            q.mul(&d.w[..k], &mut t);
            for (i, t) in t.iter().enumerate() {
                entry(i, *t);
            }
        }
        for ((&i, &j), v) in self.jr.iter().zip(&self.jc).zip(&self.cur.jac) {
            entry(j, v * d.lam[i]);
            let t = v * d.w[j];
            res.b[i] -= t;
            size.b[i] += t.abs();
        }
        for i in 0..self.m {
            let t = dc * d.lam[i];
            res.b[i] += t;
            size.b[i] += t.abs();
        }
        (res, size)
    }

    /// The solution of the reduced system (13) for these rows, and the bounds' multipliers from (12).
    fn reduced(&mut self, f: &Factor, r: &Rows) -> Dir {
        let (n, m) = (self.n, self.m);
        let mut x = r.a.clone();
        x.extend_from_slice(&r.b);
        x.resize(n + m + self.border, 0.0);
        for i in 0..n {
            if self.lo[i].is_finite() {
                x[i] += r.c1[i] / self.sl(&self.cur.w, i);
            }
            if self.hi[i].is_finite() {
                x[i] -= r.c2[i] / self.su(&self.cur.w, i);
            }
        }
        f.solve(&mut x);
        self.p.counts().solve += 1;
        let mut d = Dir { w: x[..n].to_vec(), lam: x[n..n + m].to_vec(), zl: vec![0.0; n], zu: vec![0.0; n] };
        for i in 0..n {
            if self.lo[i].is_finite() {
                d.zl[i] = (r.c1[i] - self.zl[i] * x[i]) / self.sl(&self.cur.w, i);
            }
            if self.hi[i].is_finite() {
                d.zu[i] = (r.c2[i] + self.zu[i] * x[i]) / self.su(&self.cur.w, i);
            }
        }
        d
    }

    /// Solve the unreduced system (9) with the shifts through the reduced one, corrected until its componentwise
    /// backward error is at rounding level or no longer halves. Returns that error too.
    ///
    /// Each round but the last halves an error that starts at most 1 and ends above `level`, so the loop ends by
    /// itself after at most log2(1/level) + 1 rounds.
    fn solve(&mut self, f: &Factor, dw: f64, dc: f64, r: &Rows) -> (Dir, f64) {
        let mut d = self.reduced(f, r);
        let (mut res, size) = self.residual(dw, dc, r, &d);
        let mut omega = res.over(&size);
        while omega > self.level && omega.is_finite() {
            let c = self.reduced(f, &res);
            let e = Dir { w: sum(&d.w, &c.w), lam: sum(&d.lam, &c.lam), zl: sum(&d.zl, &c.zl), zu: sum(&d.zu, &c.zu) };
            let (res2, size2) = self.residual(dw, dc, r, &e);
            let after = res2.over(&size2);
            let halved = after <= 0.5 * omega;
            if after < omega {
                (d, res, omega) = (e, res2, after);
            }
            if !halved {
                break;
            }
        }
        (d, omega)
    }

    fn rhs(&self) -> Rows {
        let a = self.dual(&self.cur, &self.lam, &self.zl, &self.zu, true).iter().map(|v| -v).collect();
        let b = self.cur.g.iter().map(|v| -v).collect();
        let (mut c1, mut c2) = (vec![0.0; self.n], vec![0.0; self.n]);
        for i in 0..self.n {
            if self.lo[i].is_finite() {
                c1[i] = self.mu - self.sl(&self.cur.w, i) * self.zl[i];
            }
            if self.hi[i].is_finite() {
                c2[i] = self.mu - self.su(&self.cur.w, i) * self.zu[i];
            }
        }
        Rows { a, b, c1, c2 }
    }

    /// Least squares multipliers, equation (36).
    pub fn multipliers(&mut self) -> Res<(), E> {
        if self.m == 0 {
            return Ok(());
        }
        self.lam.fill(0.0);
        let v = self.matrix(&vec![1.0; self.n], 0.0, true);
        if !all_finite(&v) {
            return Ok(());
        }
        let Some(f) = self.factor(&v, self.u)? else { return Ok(()) };
        let mut x = vec![0.0; self.n + self.m + self.border];
        for i in 0..self.n {
            x[i] = -(self.cur.grad[i] - self.zl[i] + self.zu[i]);
        }
        f.solve(&mut x);
        self.p.counts().solve += 1;
        let l = &x[self.n..self.n + self.m];
        if f.inertia().zero == 0 && all_finite(l) && norm_inf(l) <= LAM_MAX {
            self.lam.copy_from_slice(l);
        }
        self.tie();
        Ok(())
    }

    /// The slack of a kept constraint isn't a variable of its own: its row of the first equation of (4) holds always, so that the
    /// constraint's multiplier is that of its sides (of the right sign, however far the solution is).
    fn tie(&mut self) {
        for &(i, q) in self.p.kept() {
            self.lam[i] = self.cur.grad[q] + self.zu[q] - self.zl[q];
        }
    }

    // ---------------------------------------------------------------- the line search's parts

    fn to_boundary(&self, w: &[f64], d: &[f64], tau: f64) -> f64 {
        let mut a = 1.0f64;
        for i in 0..self.n {
            if self.lo[i].is_finite() && d[i] < 0.0 {
                a = a.min(-tau * self.sl(w, i) / d[i]);
            }
            if self.hi[i].is_finite() && d[i] > 0.0 {
                a = a.min(tau * self.su(w, i) / d[i]);
            }
        }
        a
    }
    fn dual_step(&self, d: &Dir, tau: f64) -> f64 {
        let mut a = 1.0f64;
        for i in 0..self.n {
            if d.zl[i] < 0.0 && self.zl[i] > 0.0 {
                a = a.min(-tau * self.zl[i] / d.zl[i]);
            }
            if d.zu[i] < 0.0 && self.zu[i] > 0.0 {
                a = a.min(-tau * self.zu[i] / d.zu[i]);
            }
        }
        a
    }

    fn at(&self, d: &[f64], a: f64) -> Vec<f64> {
        self.cur.w.iter().zip(d).map(|(w, d)| w + a * d).collect()
    }

    /// Evaluate a trial point. A kept constraint has no residual: its slack becomes the value that was found, and f is NaN if that
    /// is nearer to a side than a step may go.
    fn try_at(&mut self, w: &mut [f64], g: &mut [f64], tau: f64) -> Res<f64, E> {
        let f = self.p.eval(w, self.mu, g)?;
        if self.p.kept().is_empty() {
            return Ok(f);
        }
        self.bent = g.to_vec();
        self.p.settle(w, g);
        for (b, g) in self.bent.iter_mut().zip(g.iter()) {
            *b -= g;
        }
        if f.is_nan() {
            return Ok(f);
        }
        for &(_, q) in self.p.kept() {
            let near = |b: f64| b.is_finite() && !((w[q] - b).abs() >= 0.9 * (1.0 - tau) * (self.cur.w[q] - b).abs());
            if near(self.lo[q]) || near(self.hi[q]) || !(self.lo[q] < w[q] && w[q] < self.hi[q]) {
                return Ok(f64::NAN);
            }
        }
        Ok(f)
    }

    /// Make a trial point the current one, if its derivatives are finite. A slack of zero (rounding) is
    /// repaired by moving the internal bound by a rounding error (Section 3.5).
    fn accept(&mut self, w: Vec<f64>, f: f64, g: Vec<f64>) -> Res<Option<Pt>, E> {
        let mut pt = Pt { w, f, g, grad: vec![0.0; self.n], jac: vec![0.0; self.jr.len()] };
        self.p.derivs(&pt.w, self.mu, &mut pt.grad, &mut pt.jac)?;
        if !all_finite(&pt.grad) || !all_finite(&pt.jac) {
            return Ok(None);
        }
        Ok(Some(pt))
    }

    fn nudge(&mut self) {
        let e = 10.0 * f64::EPSILON;
        for i in 0..self.n {
            let w = self.cur.w[i];
            if self.lo[i].is_finite() {
                let s = w - self.lo[i];
                let t = e * self.lo[i].abs().max(if s <= 0.0 { w.abs() } else { 0.0 });
                if s <= 0.0 || s < 1e-3 * t {
                    self.lo[i] = w - t.max(1e-300);
                }
            }
            if self.hi[i].is_finite() {
                let s = self.hi[i] - w;
                let t = e * self.hi[i].abs().max(if s <= 0.0 { w.abs() } else { 0.0 });
                if s <= 0.0 || s < 1e-3 * t {
                    self.hi[i] = w + t.max(1e-300);
                }
            }
        }
    }

    fn update_z(&mut self, d: &Dir, a: f64) {
        for i in 0..self.n {
            if self.lo[i].is_finite() {
                let s = self.sl(&self.cur.w, i);
                self.zl[i] = (self.zl[i] + a * d.zl[i]).min(K_SIGMA * self.mu / s).max(self.mu / (K_SIGMA * s)).clamp(1e-300, 1e300);
            }
            if self.hi[i].is_finite() {
                let s = self.su(&self.cur.w, i);
                self.zu[i] = (self.zu[i] + a * d.zu[i]).min(K_SIGMA * self.mu / s).max(self.mu / (K_SIGMA * s)).clamp(1e-300, 1e300);
            }
        }
    }

    /// Quasi-Newton update from the old point to the current one.
    fn learn(&mut self, old: &Pt) {
        let k = self.qn_n;
        if self.qn.is_none() {
            return;
        }
        let mut y = vec![0.0; k];
        if self.p.qn_grad() {
            for i in 0..k {
                y[i] = self.cur.grad[i] - old.grad[i];
            }
        }
        for (e, (&r, &c)) in self.jr.iter().zip(&self.jc).enumerate() {
            if c < k {
                y[c] += self.lam[r] * (self.cur.jac[e] - old.jac[e]);
            }
        }
        let s: Vec<f64> = (0..k).map(|i| self.cur.w[i] - old.w[i]).collect();
        if let Some(q) = self.qn.as_mut() {
            q.update(&s, &y);
        }
    }

    fn reset_filter(&mut self) {
        self.filter.pts.clear();
    }

    /// The test on the values that would be returned.
    pub fn passes(&mut self) -> Res<bool, E> {
        Ok(self.p.last_test(&self.cur.w, &self.lam, &self.zl, &self.zu, self.opts)? <= 1.0)
    }
    pub fn point(&self) -> &[f64] {
        &self.cur.w
    }
    pub fn theta(&self) -> f64 {
        norm1(&self.cur.g)
    }

    // ---------------------------------------------------------------- the algorithm

    pub fn run(&mut self, outer: Option<&Outer>) -> Res<End, E> {
        let resto = outer.is_some();
        let mut still: (Vec<f64>, usize) = (vec![], 0);
        let th0 = self.theta().max(1.0);
        self.filter = Filter { theta_max: 1e4 * th0, pts: vec![] };
        self.theta_min = 1e-4 * th0;
        let mut k = 0usize;
        let mut tiny = 0usize;
        let mut soft = false;
        let mut feasible_resto = 0usize;
        let (mut short, mut short_mu) = (0usize, self.mu);
        let (mut nearest, mut waited) = (f64::INFINITY, 0usize);
        loop {
            if self.hooks.cancelled() {
                return Err(Halt::Cancelled);
            }
            if self.p.mu_dependent() {
                // (the objective changes with mu)
                self.refresh()?;
            }
            if self.cur.f.is_nan() {
                return Ok(End::Stalled); // (rounding has moved the start out of a kept constraint)
            }
            let e0 = self.error(0.0);
            {
                let theta = self.theta();
                let state = if self.hooks.wants_state() { self.p.state(&self.cur.w, &self.lam, &self.zl, &self.zu, self.opts)? } else { None };
                let info = IterInfo {
                    iteration: self.p.counts().iterations,
                    x: self.p.user_x(&self.cur.w),
                    theta,
                    error: e0,
                    mu: self.mu,
                    step: self.alpha,
                    restoration: resto,
                    state,
                };
                if self.hooks.iterate(&info) {
                    return Ok(End::Stopped);
                }
            }
            if e0 <= self.opts.tol {
                let r = self.p.last_test(&self.cur.w, &self.lam, &self.zl, &self.zu, self.opts)?;
                if r <= 1.0 {
                    return Ok(End::Converged);
                }
                if self.p.scaled_too_small(self.opts) {
                    // (the next round starts from a point moved off the sides: this one won't be seen again)
                    if !resto && self.p.note_point(&self.cur.w, self.opts) {
                        return Ok(End::ObjectiveLimit);
                    }
                    return Ok(End::Rescale);
                }
                (nearest, waited) = if r <= 0.5 * nearest { (r, 0) } else { (nearest, waited + 1) };
                if waited > PATIENCE {
                    return Ok(End::Stalled);
                }
            }
            if !resto && self.p.note_point(&self.cur.w, self.opts) {
                return Ok(End::ObjectiveLimit);
            }
            if let (Some(o), false) = (outer, self.p.kept().is_empty()) {
                // (at the edge of a kept constraint, with nothing nearer to the others: steps that lead nowhere)
                let x = &self.cur.w[..o.n];
                if still.0.len() == x.len() && still.0.iter().zip(x).all(|(a, b)| (a - b).abs() <= 1e-3 * a.abs()) {
                    still.1 += 1;
                    if still.1 > 2 * PATIENCE {
                        return Ok(End::Stalled);
                    }
                } else {
                    still = (x.to_vec(), 0);
                }
            }
            if self.p.counts().iterations >= self.opts.max_iter {
                return Ok(End::IterationLimit);
            }
            if self.p.counts().f >= self.opts.max_evals {
                return Ok(End::EvaluationLimit);
            }
            if self.p.largest_x(&self.cur.w) > self.opts.diverge {
                return Ok(End::Diverging);
            }
            if let Some(o) = outer {
                // hand back as soon as the regular filter takes the point
                let w = &self.cur.w[..o.n];
                let mut g = vec![0.0; self.m];
                for i in 0..self.m {
                    g[i] = self.cur.g[i] + self.cur.w[o.n + i] - self.cur.w[o.n + self.m + i];
                }
                let th = norm1(&g);
                if k > 0 && th <= K_RESTO * o.theta0 {
                    let phi = self.outer_phi(o, w.to_vec())?;
                    if phi.is_finite() && o.filter.ok(th, phi) {
                        return Ok(End::Found);
                    }
                }
            }
            // ---- A-3: the barrier parameter
            loop {
                let e = self.error(self.mu);
                if !(e <= K_EPS * self.mu || tiny >= 2) {
                    break;
                }
                if self.mu <= self.floor {
                    if tiny >= 2 || self.floor <= 1e-5 * self.opts.tol {
                        if tiny >= 2 {
                            return Ok(End::Stalled);
                        }
                        break;
                    }
                    if e0 > self.opts.tol {
                        break;
                    }
                    self.floor /= 10.0; // (converged by (6), but not by the last test)
                }
                tiny = 0;
                self.mu = self.floor.max((K_MU * self.mu).min(self.mu.powf(TH_MU)));
                self.reset_filter();
                soft = false;
                if self.p.mu_dependent() {
                    self.refresh()?;
                }
                if k > 0 {
                    break;
                }
            }
            let tau = TAU_MIN.max(1.0 - self.mu);
            // ---- A-4: the direction
            let mut hv = std::mem::take(&mut self.hvals);
            let lam = self.lam.clone();
            self.p.hess(&self.cur.w, 1.0, &lam, self.mu, &mut hv)?;
            let ok = all_finite(&hv);
            self.hvals = hv;
            if !ok {
                return Ok(End::DerivativeFailure);
            }
            let theta = self.theta();
            let phi = self.phi(&self.cur.w, self.cur.f);
            let mut made = None;
            if let Some((mut f, dw, dc)) = self.factor_kkt()? {
                let r = self.rhs();
                let (mut d, mut omega) = self.solve(&f, dw, dc, &r);
                if omega > OMEGA_MAX && self.u < 0.5 {
                    // Section 3.10: a larger pivot tolerance, once per iteration
                    self.u = self.u.powf(0.75).clamp(U_0, 0.5);
                    let v = self.matrix(&self.diag(dw), dc, false);
                    drop(f); // (never two factorisations at a time)
                    match self.factor(&v, self.u)? {
                        Some(f2) => {
                            let (d2, o2) = self.solve(&f2, dw, dc, &r);
                            if o2 < omega {
                                (d, omega) = (d2, o2);
                            }
                            f = f2;
                        }
                        None => return Ok(End::Stalled),
                    }
                }
                if omega.is_finite() && all_finite(&d.w) && all_finite(&d.lam) && all_finite(&d.zl) && all_finite(&d.zu) {
                    made = Some((f, dw, dc, d, r));
                }
            }
            self.p.counts().iterations += 1;
            if resto {
                self.p.counts().restoration_iterations += 1;
            }
            k += 1;
            let mut next: Option<(Pt, f64, f64)> = None; // (point, alpha, dual alpha)
            let mut dir: Option<Dir> = None;
            let mut augment = false;
            if let Some((f, dw, dc, d, r)) = made {
                let amax = self.to_boundary(&self.cur.w, &d.w, tau);
                let az = self.dual_step(&d, tau);
                let mut slope = dot(&self.cur.grad, &d.w);
                for i in 0..self.n {
                    let mut g = K_D * self.mu * self.side(i);
                    if self.lo[i].is_finite() {
                        g -= self.mu / self.sl(&self.cur.w, i);
                    }
                    if self.hi[i].is_finite() {
                        g += self.mu / self.su(&self.cur.w, i);
                    }
                    slope += g * d.w[i];
                }
                let rel = d.w.iter().zip(&self.cur.w).fold(0.0f64, |a, (d, w)| a.max(d.abs() / (1.0 + w.abs())));
                if rel < 10.0 * f64::EPSILON {
                    // Section 3.9: as good as solved
                    tiny += 1;
                    let mut w = self.at(&d.w, amax);
                    let mut g = vec![0.0; self.m];
                    let ft = self.try_at(&mut w, &mut g, tau)?;
                    if ft.is_finite() && all_finite(&g) {
                        next = self.accept(w, ft, g)?.map(|p| (p, amax, az));
                    }
                    if next.is_none() {
                        return Ok(End::Stalled);
                    }
                } else {
                    tiny = 0;
                    if soft {
                        next = self.soft_step(&d, tau)?.map(|(p, b)| (p, b, b));
                        if next.is_none() {
                            soft = false;
                        }
                    } else {
                        let sw = |al: f64| slope < 0.0 && al * (-slope).powf(S_PHI) > DELTA * theta.powf(S_THETA);
                        let round = 10.0 * f64::EPSILON;
                        // A-5.3 and A-5.4; al is the step in the direction d for (19) and (20)
                        let test = |s: &Self, tt: f64, tp: f64, al: f64| -> (bool, bool) {
                            if !(tt.is_finite() && tp.is_finite()) {
                                return (false, false);
                            }
                            if !s.filter.ok(tt, tp) {
                                return (false, true);
                            }
                            let slackp = round * phi.abs();
                            if theta <= s.theta_min && sw(al) {
                                (tp - phi - slackp <= ETA * al * slope, false)
                            } else {
                                (tt <= (1.0 - G_THETA) * theta || tp - phi - slackp <= -G_PHI * theta, false)
                            }
                        };
                        let mut amin = G_THETA;
                        if slope < 0.0 {
                            amin = amin.min(G_PHI * theta / -slope);
                            if theta <= self.theta_min {
                                amin = amin.min(DELTA * theta.powf(S_THETA) / (-slope).powf(S_PHI));
                            }
                        }
                        let amin = (G_ALPHA * amin).max(1e-16);
                        let mut al = amax;
                        let mut l = 0;
                        while next.is_none() {
                            let mut w = self.at(&d.w, al);
                            let mut g = vec![0.0; self.m];
                            let ft = self.try_at(&mut w, &mut g, tau)?;
                            let tt = norm1(&g);
                            let tp = self.phi(&w, ft);
                            let (ok, _) = test(self, tt, tp, al);
                            if ok {
                                augment = !(sw(al) && tp - phi - round * phi.abs() <= ETA * al * slope);
                                next = self.accept(w, ft, g)?.map(|p| (p, al, az));
                                if next.is_some() {
                                    break;
                                }
                            } else if l == 0 && !resto && self.m > 0 && tt >= theta && tt.is_finite() && ft.is_finite() {
                                // ---- A-5.5: second-order corrections
                                let mut csoc: Vec<f64> = self.cur.g.iter().zip(&g).map(|(c, t)| al * c + t).collect();
                                let mut old = theta;
                                for _ in 0..P_MAX {
                                    let rs = Rows { b: csoc.iter().map(|v| -v).collect(), ..r.clone() };
                                    let (ds, omega) = self.solve(&f, dw, dc, &rs);
                                    if !omega.is_finite() || !all_finite(&ds.w) {
                                        break;
                                    }
                                    let asoc = self.to_boundary(&self.cur.w, &ds.w, tau);
                                    let mut ws = self.at(&ds.w, asoc);
                                    let mut gs = vec![0.0; self.m];
                                    let fs = self.try_at(&mut ws, &mut gs, tau)?;
                                    let (ts, ps) = (norm1(&gs), self.phi(&ws, fs));
                                    let (ok, blocked) = test(self, ts, ps, al);
                                    if ok {
                                        augment = !(sw(al) && ps - phi - round * phi.abs() <= ETA * al * slope);
                                        next = self.accept(ws, fs, gs)?.map(|p| (p, asoc, az));
                                        break;
                                    }
                                    // (the step in lam stays the original one: a fixed point has the same limit)
                                    if blocked || !ts.is_finite() || ts > K_SOC * old {
                                        break;
                                    }
                                    old = ts;
                                    for (c, t) in csoc.iter_mut().zip(&gs) {
                                        *c = asoc * *c + t;
                                    }
                                }
                                if next.is_some() {
                                    break;
                                }
                            }
                            if let Some((ws, fs, gs, a)) = self.bend(&f, (dw, dc), &d, &r, al, tau)? {
                                // (the step along a kept constraint that curves away from its tangent)
                                let ps = self.phi(&ws, fs);
                                if test(self, norm1(&gs), ps, al).0 {
                                    augment = !(sw(al) && ps - phi - round * phi.abs() <= ETA * al * slope);
                                    next = self.accept(ws, fs, gs)?.map(|p| (p, a, az));
                                    if next.is_some() {
                                        break;
                                    }
                                }
                            }
                            l += 1;
                            al *= 0.5;
                            if al < amin {
                                break;
                            }
                        }
                        if next.is_none() {
                            // Section 3.3.2: the Newton step may still reduce the primal-dual equations
                            self.filter.add(theta, phi);
                            next = self.soft_step(&d, tau)?.map(|(p, b)| (p, b, b));
                            augment = false;
                            soft = next.is_some();
                        }
                    }
                }
                dir = Some(d);
            } else {
                self.filter.add(theta, phi);
                soft = false;
            }
            // ---- A-6
            if let (Some((pt, al, az)), Some(d)) = (next, dir) {
                let old = std::mem::replace(&mut self.cur, pt);
                self.alpha = al;
                self.nudge();
                for (l, dl) in self.lam.iter_mut().zip(&d.lam) {
                    *l += al * dl;
                }
                self.update_z(&d, az);
                self.tie();
                self.learn(&old);
                if augment {
                    self.filter.add(theta, phi);
                }
                if soft {
                    let p = self.phi(&self.cur.w, self.cur.f);
                    if self.filter.ok(self.theta(), p) {
                        soft = false;
                    }
                }
                let rel = old.w.iter().zip(&self.cur.w).fold(0.0f64, |a, (o, w)| a.max((o - w).abs() / (1.0 + w.abs())));
                // (while mu falls x may well stand still: the multipliers are still on their way. mu falls finitely often)
                short = if rel < self.opts.step_tol && self.mu == short_mu { short + 1 } else { 0 };
                short_mu = self.mu;
                if short >= 5 && !resto {
                    return Ok(End::Stalled);
                }
                continue;
            }
            // ---- A-9: restoration
            self.alpha = 0.0;
            if let Some(o) = outer {
                // the restoration's own: the best p and q for this x
                let n = o.n;
                let mut w = self.cur.w.clone();
                let mut moved = 0.0f64;
                for i in 0..self.m {
                    let c = self.cur.g[i] + w[n + i] - w[n + self.m + i];
                    let (p, q) = split(c, self.mu);
                    moved = top(top(moved, (w[n + i] - p).abs() / (1e-8 + p)), (w[n + self.m + i] - q).abs() / (1e-8 + q));
                    w[n + i] = p;
                    w[n + self.m + i] = q;
                }
                if !(moved >= 1e-10) {
                    if self.mu <= self.floor || self.mu < 1e-9 {
                        return Ok(End::Stalled);
                    }
                    self.mu = self.floor.max(K_MU * self.mu);
                    self.reset_filter();
                }
                self.cur.w = w;
                for j in n..self.n {
                    self.zl[j] = self.mu / self.sl(&self.cur.w, j);
                }
                if !self.refresh()? {
                    return Ok(End::DerivativeFailure);
                }
                self.lam.fill(0.0);
                self.reset_filter();
                continue;
            }
            if theta <= self.opts.tol {
                // nothing left to restore: first with a fresh filter, and then with a smaller mu
                feasible_resto += 1;
                if self.filter.pts.len() > 1 || (feasible_resto <= 3 && self.mu > self.floor) {
                    if self.filter.pts.len() <= 1 {
                        self.mu = self.floor.max(K_MU * self.mu);
                    }
                    self.reset_filter();
                    if feasible_resto <= 6 {
                        continue;
                    }
                }
                return Ok(End::Stalled);
            }
            match self.restore(theta)? {
                End::Found => {}
                e => return Ok(e),
            }
        }
    }

    /// Where a trial point at al d missed the values that kept constraints have on their tangents: al d with the correction that takes
    /// them there, evaluated, with the length of that step. None if they were met, or if it can't be made.
    #[allow(clippy::type_complexity)]
    fn bend(&mut self, f: &Factor, (dw, dc): (f64, f64), d: &Dir, r: &Rows, al: f64, tau: f64) -> Res<Option<(Vec<f64>, f64, Vec<f64>, f64)>, E> {
        let bent = std::mem::take(&mut self.bent);
        let round = 1e3 * f64::EPSILON * (1.0 + norm_inf(&self.cur.w));
        if bent.is_empty() || !all_finite(&bent) || norm_inf(&bent) <= round {
            return Ok(None);
        }
        // (the solution is linear in the right side: this one less d is the correction alone)
        let rs = Rows { b: r.b.iter().zip(&bent).map(|(b, t)| b - t).collect(), ..r.clone() };
        let (ds, omega) = self.solve(f, dw, dc, &rs);
        if !omega.is_finite() || !all_finite(&ds.w) {
            return Ok(None);
        }
        let step: Vec<f64> = ds.w.iter().zip(&d.w).map(|(s, d)| al * d + (s - d)).collect();
        let a = self.to_boundary(&self.cur.w, &step, tau);
        let mut w = self.at(&step, a);
        let mut g = vec![0.0; self.m];
        let f = self.try_at(&mut w, &mut g, tau)?;
        Ok((f.is_finite() && all_finite(&g)).then_some((w, f, g, a * al)))
    }

    fn outer_phi(&mut self, o: &Outer, w: Vec<f64>) -> Res<f64, E> {
        // (the inner problem's values at w are cached: this costs no call)
        let mut g = vec![0.0; self.m];
        let f = self.p.regular_f(&w, &mut g)?;
        let mut v = f;
        for i in 0..o.n {
            let (l, h) = (o.lo[i].is_finite(), o.hi[i].is_finite());
            let (sl, su) = (slack(w[i], o.lo[i]), slack(o.hi[i], w[i]));
            if l {
                v -= o.mu * sl.ln();
            }
            if h {
                v -= o.mu * su.ln();
            }
            if l && !h {
                v += K_D * o.mu * sl;
            } else if h && !l {
                v += K_D * o.mu * su;
            }
        }
        Ok(v)
    }

    /// Steps R-2 and R-3 of the KKT error reduction.
    fn soft_step(&mut self, d: &Dir, tau: f64) -> Res<Option<(Pt, f64)>, E> {
        let b = self.to_boundary(&self.cur.w, &d.w, tau).min(self.dual_step(d, tau));
        let mut w = self.at(&d.w, b);
        let mut g = vec![0.0; self.m];
        let f = self.try_at(&mut w, &mut g, tau)?;
        if !f.is_finite() || !all_finite(&g) {
            return Ok(None);
        }
        let Some(pt) = self.accept(w, f, g)? else { return Ok(None) };
        let add = |v: &[f64], d: &[f64]| -> Vec<f64> { v.iter().zip(d).map(|(v, d)| v + b * d).collect() };
        let e1 = self.pd_error(&pt, &add(&self.lam, &d.lam), &add(&self.zl, &d.zl), &add(&self.zu, &d.zu));
        let e0 = self.pd_error(&self.cur, &self.lam, &self.zl, &self.zu);
        Ok(if e1 <= K_F * e0 { Some((pt, b)) } else { None })
    }

    /// Section 3.3.1. On success the current point is the one found.
    fn restore(&mut self, theta: f64) -> Res<End, E> {
        let (n, m) = (self.n, self.m);
        let xr = self.cur.w.clone();
        let mu = self.mu.max(norm_inf(&self.cur.g));
        let mut w = xr.clone();
        let (mut p, mut q) = (Vec::with_capacity(m), Vec::with_capacity(m));
        for &c in &self.cur.g {
            let (a, b) = split(c, mu);
            p.push(a);
            q.push(b);
        }
        let mut zl: Vec<f64> = self.zl.iter().map(|z| z.min(RHO)).collect();
        let mut zu: Vec<f64> = self.zu.iter().map(|z| z.min(RHO)).collect();
        zl.extend(p.iter().chain(&q).map(|v| mu / v));
        zu.extend(std::iter::repeat_n(0.0, 2 * m));
        w.extend(&p);
        w.extend(&q);
        let outer = Outer { filter: &self.filter, n, lo: self.lo.clone(), hi: self.hi.clone(), mu: self.mu, theta0: theta };
        let (end, x, lam, z) = {
            let mut r = Resto::new(&mut *self.p, &xr);
            let mut s = Solver::new(&mut r, w, mu, Some((zl, zu)), self.opts, &mut *self.hooks)?;
            let end = s.run(Some(&outer))?;
            let z: Vec<f64> = (0..n).map(|i| (s.zl[i] - s.zu[i]) / RHO).collect();
            (end, s.cur.w[..n].to_vec(), s.lam.iter().map(|l| l / RHO).collect::<Vec<f64>>(), z)
        };
        self.cur.w = x;
        let ok = self.refresh()?;
        self.p.settle(&mut self.cur.w, &mut self.cur.g);
        self.nudge();
        match end {
            End::Found => {
                if !ok {
                    return Ok(End::DerivativeFailure);
                }
                // the multipliers of the bounds, as if this had been one step
                let mut d = Dir { w: vec![0.0; n], lam: vec![0.0; m], zl: vec![0.0; n], zu: vec![0.0; n] };
                for i in 0..n {
                    let dx = self.cur.w[i] - xr[i];
                    if self.lo[i].is_finite() {
                        let s = slack(xr[i], self.lo[i]).max(1e-300);
                        d.zl[i] = self.mu / s - self.zl[i] - self.zl[i] / s * dx;
                    }
                    if self.hi[i].is_finite() {
                        let s = slack(self.hi[i], xr[i]).max(1e-300);
                        d.zu[i] = self.mu / s - self.zu[i] + self.zu[i] / s * dx;
                    }
                }
                let a = self.dual_step(&d, TAU_MIN.max(1.0 - self.mu));
                if all_finite(&d.zl) && all_finite(&d.zu) {
                    self.update_z(&d, a);
                }
                self.multipliers()?;
                Ok(End::Found)
            }
            End::Converged | End::Stalled if self.theta() > self.opts.tol.max(1e-2 * theta.min(1e-6)) => {
                self.lam = lam;
                for i in 0..n {
                    (self.zl[i], self.zu[i]) = (z[i].max(0.0), (-z[i]).max(0.0));
                }
                Ok(if end == End::Converged { End::Infeasible } else { End::Stalled })
            }
            End::Converged | End::Stalled => {
                // feasible after all, but the filter refuses it: go on from here with a new filter
                if !ok {
                    return Ok(End::DerivativeFailure);
                }
                self.reset_filter();
                self.multipliers()?;
                Ok(End::Found)
            }
            e => Ok(e),
        }
    }

    /// The sign of the curvature at the returned point with the returned multipliers: positive (Some(true)), negative
    /// somewhere (Some(false)) or undecided, by inertia of the Hessian with the sides' multipliers. No step depends on the units: SPEC.md, "second_order".
    /// Only for a Hessian of the user's: where f is flat, the error of a differenced one would decide.
    pub fn second_order(&mut self) -> Res<Option<bool>, E> {
        if self.qn.is_some() {
            return Ok(None);
        }
        let mut hv = std::mem::take(&mut self.hvals);
        let lam = self.lam.clone();
        self.p.hess(&self.cur.w, 1.0, &lam, self.mu, &mut hv)?;
        self.hvals = hv;
        let (n, m) = (self.n, self.m);
        // (s, z) of the lower and upper sides, and the share d ln s / d ln mu of each on the central path
        let sides = |s: &Self, i: usize| [(s.lo[i], s.sl(&s.cur.w, i), s.zl[i], 1.0), (s.hi[i], s.su(&s.cur.w, i), s.zu[i], -1.0)];
        let diag = self.diag(0.0);
        let mut share = None;
        for dc in [0.0, DC] {
            let v = self.matrix(&diag, dc, false);
            if !all_finite(&v) {
                return Ok(None);
            }
            let Some(f) = self.factor(&v, 0.1)? else { return Ok(None) };
            let t = f.inertia();
            if t.zero > 0 || t.neg < m {
                continue; // (singular: dependent gradients, if delta_c mends it)
            }
            let mut r = Rows { a: vec![0.0; n], b: vec![0.0; m], c1: vec![0.0; n], c2: vec![0.0; n] };
            for i in 0..n {
                let [l, u] = sides(self, i);
                r.c1[i] = if l.0.is_finite() { l.1 * l.2 } else { 0.0 };
                r.c2[i] = if u.0.is_finite() { u.1 * u.2 } else { 0.0 };
            }
            let (d, omega) = self.solve(&f, 0.0, dc, &r);
            if omega <= OMEGA_MAX && all_finite(&d.w) {
                share = Some(d.w);
                break;
            }
        }
        let Some(dx) = share else { return Ok(None) };
        // (what relative errors BLUR of the entries can do to x'Hx, SPEC.md)
        let (mut blur, mut count) = (vec![0.0; n], vec![0.0; n]);
        for ((&r, &c), h) in self.hr.iter().zip(&self.hc).zip(&self.hvals) {
            count[r] += 1.0;
            if r == c {
                blur[r] = BLUR * h.abs();
            } else {
                count[c] += 1.0;
            }
        }
        blur.iter_mut().zip(&count).for_each(|(b, c)| *b *= c);
        let mut held = vec![0.0; n];
        let mut out = vec![false; n];
        for i in 0..n {
            for (b, s, z, sign) in sides(self, i) {
                if !b.is_finite() {
                    continue;
                }
                let part = sign * dx[i] / s;
                if (part - 1.0).abs() <= SHARE {
                    held[i] += 2.0 * z / (REACH * s);
                }
                out[i] |= !(part.abs() <= SHARE);
            }
        }
        // (delta_c > 0 for dependent gradients: (n, m, 0) then says H + S + J'J / delta_c > 0, so H + S > 0 on null(J))
        held.iter_mut().zip(&blur).for_each(|(h, b)| *h -= b);
        for dc in [0.0, DC] {
            let v = self.matrix(&held, dc, false);
            if !all_finite(&v) {
                return Ok(None);
            }
            let Some(f) = self.factor(&v, 0.1)? else { return Ok(None) };
            let t = f.inertia();
            if (t.pos, t.neg, t.zero) == (n, m, 0) {
                return Ok(Some(true));
            }
        }
        // with dependent gradients the multipliers aren't unique, and a negative curvature for one choice shows nothing:
        // in [I, J'; J, D] without the active variables, D_i = DEPENDENT |J_i|^2, every row must keep its negative eigenvalue
        let mut v = self.matrix(&vec![1.0; n], 0.0, true);
        let j = n + m + self.hr.len();
        for (k, (&r, &c)) in self.jr.iter().zip(&self.jc).enumerate() {
            if out[c] {
                v[j + k] = 0.0;
            }
            v[n + r] += DEPENDENT * v[j + k] * v[j + k];
        }
        let Some(f) = self.factor(&v, 0.1)? else { return Ok(None) };
        if f.inertia().neg != m {
            return Ok(None);
        }
        // a negative curvature that REACH times the barrier's own can't offset
        let v = self.matrix(&(0..n).map(|i| REACH * self.sigma(i) + blur[i]).collect::<Vec<f64>>(), 0.0, false);
        if !all_finite(&v) {
            return Ok(None);
        }
        let Some(f) = self.factor(&v, 0.1)? else { return Ok(None) };
        Ok(if f.inertia().neg > m { Some(false) } else { None })
    }
}

/// s_d and s_c of equation (5).
pub(crate) fn scales(lam: &[f64], zl: &[f64], zu: &[f64], n: usize, m: usize) -> (f64, f64) {
    let z = norm1(zl) + norm1(zu);
    let sd = top(S_MAX, (norm1(lam) + z) / (n + m).max(1) as f64) / S_MAX;
    let sc = top(S_MAX, z / n.max(1) as f64) / S_MAX;
    (sd, sc)
}

/// The returned point and multipliers in the user's terms, and the test on them.
pub(crate) fn report<E>(b: &mut Base<'_, '_, E>, w: &[f64], lam: &[f64], zl: &[f64], zu: &[f64], opts: &Options) -> Result<(Vec<f64>, Vec<f64>, Vec<f64>, Report), E> {
    let x = b.x_of(w);
    b.values(&x)?;
    b.first(&x)?;
    let nf = b.free.len();
    let mut y: Vec<f64> = (0..b.m).map(|i| -lam[i] * b.dc[i] / b.df).collect();
    for (s, &i) in b.ineq.iter().enumerate() {
        // (the slack's own multipliers have the right sign at a one-sided constraint)
        y[i] = (zl[nf + s] - zu[nf + s]) * b.dc[i] / b.df;
    }
    let (jr, jc) = b.prob.jac_pattern.as_ref().map(|p| (p.rows.as_slice(), p.cols.as_slice())).unwrap_or((&[], &[]));
    let mut rest = b.gval.clone(); // grad f - J'y
    let (mut size, mut terms): (Vec<f64>, Vec<usize>) = (abs(&rest), vec![2; b.nx]);
    for ((&r, &c), a) in jr.iter().zip(jc).zip(&b.jval) {
        if y[r] != 0.0 {
            let t = a * y[r];
            rest[c] -= t;
            size[c] += t.abs();
            terms[c] += 1;
        }
    }
    let mut z = rest.clone(); // (NaN at a fixed variable whose derivatives aren't known)
    let mut dual = 0.0f64;
    for (q, &j) in b.free.iter().enumerate() {
        z[j] = (zl[q] - zu[q]) / b.df;
        dual = top(dual, (rest[j] - z[j]).abs() + rounding(terms[j], size[j] + z[j].abs()));
    }
    // violation and complementarity
    let (mut viol, mut scaled_viol, mut compl) = (0.0f64, 0.0f64, 0.0f64);
    let mut one = |v: f64, l: f64, u: f64, y: f64, d: f64, relax: f64| {
        let out = outside(v, l, u);
        viol = top(viol, out);
        let mut allow = 0.0f64;
        if relax > 0.0 && !fixed(l, u) {
            let b = if v < l { l } else { u };
            if b.is_finite() {
                allow = crate::problem::shift(relax, b, opts);
            }
        }
        scaled_viol = top(scaled_viol, d * top(out - allow, 0.0));
        if !fixed(l, u) && y != 0.0 {
            let dist = if y > 0.0 { v - l } else { u - v };
            // (a violated side counts too, as in MATLAB's measure, but for the relaxation that was asked for)
            compl = top(compl, y.abs() * if dist < 0.0 { top(-dist - if opts.strict_compl { 0.0 } else { allow }, 0.0) } else { dist });
        }
    };
    for i in 0..b.m {
        one(b.cval[i], b.prob.cl[i], b.prob.cu[i], y[i], b.dc[i], b.relax(i, opts));
    }
    for &j in &b.free {
        one(x[j], b.prob.xl[j], b.prob.xu[j], z[j], 1.0, opts.relax_x);
    }
    let (ys, zs): (Vec<f64>, Vec<f64>) = ((0..b.m).map(|i| y[i] * b.df / b.dc[i]).collect(), b.free.iter().map(|&j| z[j] * b.df).collect());
    let sd = top(S_MAX, (norm1(&ys) + norm1(&zs)) / (nf + b.m).max(1) as f64) / S_MAX;
    let sc = top(S_MAX, (norm1(&zs) + b.ineq.iter().map(|&i| ys[i].abs()).sum::<f64>()) / (nf + b.ineq.len()).max(1) as f64) / S_MAX;
    // (an infinite multiplier would make its own scale infinite, and the quotient 0)
    let ok = sd.is_finite() && sc.is_finite() && b.fval.is_finite();
    let scaled = if ok { top(top(b.df * dual / sd, scaled_viol), b.df * compl / sc) } else { f64::NAN };
    let rep = Report { violation: viol, dual_infeasibility: dual, complementarity: compl, scaled_error: scaled, dual_scale: sd, compl_scale: sc, f_scale: b.df, c_scale: b.dc.clone() };
    Ok((x, y, z, rep))
}

/// A bound of the rounding in a sum of products with this many terms and this sum of absolute values: each term has
/// two errors (its factor from the user, the product) and each addition one.
pub(crate) fn rounding(terms: usize, size: f64) -> f64 {
    (terms + 2) as f64 * f64::EPSILON * size
}

/// The largest tested quantity over its tolerance; infinite if one of them isn't a number.
pub(crate) fn over_tol(r: &Report, o: &Options) -> f64 {
    let v = [r.scaled_error / o.tol, r.violation / o.viol_tol, r.dual_infeasibility / o.dual_tol, r.complementarity / o.compl_tol];
    v.into_iter().fold(0.0, |a, x| if x.is_nan() { f64::INFINITY } else { a.max(x) })
}

pub(crate) fn exact(h: Hm) -> bool {
    matches!(h, Hm::Exact | Hm::Fd)
}

impl<E> Solver<'_, E> {
    /// The quasi-Newton matrix in full, by rows (empty: none).
    pub fn dense_qn(&mut self) -> Res<Vec<f64>, E> {
        match &self.qn {
            Some(Qn::Dense { b, .. }) => Ok(b.clone()),
            Some(q @ Qn::Limited { .. }) => q.product(&mut || self.hooks.cancelled()).ok_or(Halt::Cancelled),
            None => Ok(vec![]),
        }
    }
}
