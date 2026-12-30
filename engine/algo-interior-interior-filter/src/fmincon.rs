//! MATLAB's problem form: min f(x) with A x <= b, Aeq x = beq, lb <= x <= ub, c(x) <= 0, ceq(x) = 0, and its
//! multipliers, all >= 0 for inequalities: grad f + A'l1 + Aeq'l2 + Jc'l3 + Jceq'l4 - lower + upper = 0.

use crate::problem::{fixed, top, Counts, Pattern, Problem, ScalarFn, VecFn};
use crate::{gradient_at, solve, BestFeasible, Error, HessianMode, Hooks, Options, Status};

/// Rows of linear constraints: a sparse matrix and a right-hand side.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Linear {
    pub pattern: Pattern,
    pub vals: Vec<f64>,
    pub rhs: Vec<f64>,
}

impl Linear {
    /// From a dense matrix stored by columns, as MATLAB, R and Fortran do; `a` has rhs.len() rows. If its length isn't
    /// a multiple of that, or there are numbers and no right-hand side, `fmincon` refuses it as `BadInput`.
    pub fn by_columns(a: &[f64], rhs: &[f64]) -> Linear {
        let mut l = Linear { rhs: rhs.to_vec(), ..Linear::default() };
        if a.len() % rhs.len().max(1) != 0 || rhs.is_empty() && !a.is_empty() {
            l.push(rhs.len(), 0, 0.0); // (a row that doesn't exist)
        } else if !rhs.is_empty() {
            for (k, &v) in a.iter().enumerate() {
                if v != 0.0 {
                    l.push(k % rhs.len(), k / rhs.len(), v);
                }
            }
        }
        l
    }
    /// From a dense matrix stored by rows with n columns; refused in the same way if it hasn't rhs.len() * n numbers.
    pub fn by_rows(a: &[f64], n: usize, rhs: &[f64]) -> Linear {
        let mut l = Linear { rhs: rhs.to_vec(), ..Linear::default() };
        if Some(a.len()) != n.checked_mul(rhs.len()) {
            l.push(rhs.len(), 0, 0.0);
        } else if n > 0 {
            for (k, &v) in a.iter().enumerate() {
                if v != 0.0 {
                    l.push(k / n, k % n, v);
                }
            }
        }
        l
    }
    fn push(&mut self, i: usize, j: usize, v: f64) {
        self.pattern.rows.push(i);
        self.pattern.cols.push(j);
        self.vals.push(v);
    }
    /// R's constrOptim region, ui x - ci >= 0, as rows A x <= b.
    pub fn from_constr_optim(ui_by_columns: &[f64], ci: &[f64]) -> Linear {
        let a: Vec<f64> = ui_by_columns.iter().map(|v| -v).collect();
        let b: Vec<f64> = ci.iter().map(|v| -v).collect();
        Linear::by_columns(&a, &b)
    }
}

/// `(x, c, ceq)`: values, or the gradients: c's gradients one after another (n numbers each: MATLAB's matrix GC,
/// whose columns are the gradients, stored by columns), then ceq's.
pub type NonlconFn<'a, E> = Box<dyn FnMut(&[f64], &mut [f64], &mut [f64]) -> Result<(), E> + 'a>;
/// `(x, ineqnonlin, eqnonlin, out)`: hess f + sum ineqnonlin_i hess c_i + sum eqnonlin_i hess ceq_i, n by n, full
/// (the lower triangle is used).
pub type LagHessFn<'a, E> = Box<dyn FnMut(&[f64], &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a>;

/// Nonlinear constraints c(x) <= 0 and ceq(x) = 0.
pub struct Nonlcon<'a, E> {
    pub nc: usize,
    pub nceq: usize,
    pub f: NonlconFn<'a, E>,
    pub grad: Option<NonlconFn<'a, E>>,
}

/// fmincon's arguments. Empty `lb` or `ub`: none.
pub struct Fmincon<'a, E> {
    pub f: ScalarFn<'a, E>,
    pub grad: Option<VecFn<'a, E>>,
    pub a: Linear,
    pub aeq: Linear,
    pub lb: Vec<f64>,
    pub ub: Vec<f64>,
    pub nonlcon: Option<Nonlcon<'a, E>>,
    pub hess: Option<LagHessFn<'a, E>>,
    pub optimality_tolerance: f64,
    pub constraint_tolerance: f64,
    pub step_tolerance: f64,
    pub max_iterations: usize,
    pub max_function_evaluations: usize,
    pub objective_limit: f64,
    pub hessian: HessianMode,
    /// [`Options::max_factor`].
    pub max_factor: usize,
    /// Return the Hessian (n^2 numbers).
    pub full_hess: bool,
}

impl<'a, E> Fmincon<'a, E> {
    /// The documented defaults of the interior-point algorithm.
    pub fn new(f: ScalarFn<'a, E>) -> Fmincon<'a, E> {
        Fmincon {
            f,
            grad: None,
            a: Linear::default(),
            aeq: Linear::default(),
            lb: vec![],
            ub: vec![],
            nonlcon: None,
            hess: None,
            optimality_tolerance: 1e-6,
            constraint_tolerance: 1e-6,
            step_tolerance: 1e-10,
            max_iterations: 1000,
            max_function_evaluations: 3000,
            objective_limit: -1e20,
            hessian: HessianMode::Auto,
            max_factor: usize::MAX,
            full_hess: true,
        }
    }
}

/// MATLAB's struct lambda.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Lambda {
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
    pub ineqlin: Vec<f64>,
    pub eqlin: Vec<f64>,
    pub ineqnonlin: Vec<f64>,
    pub eqnonlin: Vec<f64>,
}

/// MATLAB's struct output (without cgiterations: this method has no conjugate gradients).
#[derive(Debug, Clone, PartialEq)]
pub struct FminconOutput {
    pub iterations: usize,
    pub func_count: usize,
    pub constrviolation: f64,
    pub stepsize: f64,
    /// Largest of |grad f + sum lambda grad c| (fixed variables left out) and |lambda * constraint|.
    pub firstorderopt: f64,
    pub bestfeasible: Option<BestFeasible>,
    pub message: &'static str,
    pub status: Status,
    pub counts: Counts,
    pub second_order: Option<bool>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FminconResult {
    pub x: Vec<f64>,
    pub fval: f64,
    pub exitflag: i32,
    pub output: FminconOutput,
    /// All zero if no feasible point was found (exitflag -2), if x is only stationary for the constraints' violation, or if x is an earlier feasible point.
    pub lambda: Lambda,
    pub grad: Vec<f64>,
    /// Of f + lambda'c, full, by rows (symmetric). NaN wherever `lambda` is zero for one of its reasons: exitflag -2, x only stationary for the
    /// violation, or x an earlier feasible point (exitflag 2, see `output.message`).
    pub hessian: Vec<f64>,
}

/// Solve fmincon's problem from `x0`.
pub fn fmincon<E>(p: Fmincon<'_, E>, x0: &[f64], hooks: &mut dyn Hooks) -> Result<FminconResult, Error<E>> {
    let n = x0.len();
    let side = |v: Vec<f64>, d: f64| if v.is_empty() { vec![d; n] } else { v };
    let (lb, ub) = (side(p.lb, f64::NEG_INFINITY), side(p.ub, f64::INFINITY));
    let (na, ne) = (p.a.rhs.len(), p.aeq.rhs.len());
    for l in [&p.a, &p.aeq] {
        let k = l.vals.len();
        if l.pattern.rows.len() != k || l.pattern.cols.len() != k || l.pattern.rows.iter().any(|&i| i >= l.rhs.len()) || l.pattern.cols.iter().any(|&j| j >= n) {
            return Err(Error::BadInput("a linear constraint's matrix doesn't fit"));
        }
        if l.vals.iter().any(|v| !v.is_finite()) || l.rhs.iter().any(|v| v.is_nan()) {
            return Err(Error::BadInput("a NaN or infinity in a linear constraint"));
        }
    }
    if p.aeq.rhs.iter().any(|v| !v.is_finite()) || p.a.rhs.contains(&f64::NEG_INFINITY) {
        return Err(Error::BadInput("an infinite right-hand side that no x meets"));
    }
    let (nc, nq) = p.nonlcon.as_ref().map_or((0, 0), |c| (c.nc, c.nceq));
    let nl = na + ne;
    let too = || Error::TooLarge;
    let m = nl.checked_add(nc).and_then(|v| v.checked_add(nq)).ok_or_else(too)?;
    let dense = (nc + nq).checked_mul(n).ok_or_else(too)?;
    // rows: A, Aeq, c, ceq
    let (mut cl, mut cu) = (vec![f64::NEG_INFINITY; m], vec![0.0; m]);
    cu[..na].copy_from_slice(&p.a.rhs);
    cl[na..nl].copy_from_slice(&p.aeq.rhs);
    cu[na..nl].copy_from_slice(&p.aeq.rhs);
    cl[nl + nc..].fill(0.0);
    let mut pat = Pattern::default();
    let mut known = vec![];
    for (l, base) in [(&p.a, 0), (&p.aeq, na)] {
        let mut t: Vec<(usize, usize, f64)> = l.pattern.rows.iter().zip(&l.pattern.cols).zip(&l.vals).map(|((&i, &j), &v)| (i, j, v)).collect();
        t.sort_by_key(|a| (a.0, a.1));
        for (i, j, v) in t {
            // (a position given twice is summed)
            if pat.rows.last() == Some(&(base + i)) && pat.cols.last() == Some(&j) {
                if let Some(q) = known.last_mut() {
                    let q: &mut (usize, f64) = q;
                    q.1 += v;
                }
            } else {
                known.push((pat.rows.len(), v));
                pat.rows.push(base + i);
                pat.cols.push(j);
            }
        }
    }
    let lin = known.len();
    pat.rows.reserve(dense);
    pat.cols.reserve(dense);
    for i in 0..nc + nq {
        for j in 0..n {
            pat.rows.push(nl + i);
            pat.cols.push(j);
        }
    }
    let mut prob = Problem::new(lb, ub, p.f);
    prob.grad = p.grad;
    prob.cl = cl;
    prob.cu = cu;
    let has_jac;
    {
        let (r, c, v): (Vec<usize>, Vec<usize>, Vec<f64>) = (pat.rows[..lin].to_vec(), pat.cols[..lin].to_vec(), known.iter().map(|k| k.1).collect());
        let (mut fun, jac) = match p.nonlcon {
            Some(c) => (Some(c.f), c.grad),
            None => (None, None),
        };
        has_jac = fun.is_none() || jac.is_some();
        if m > 0 {
            prob.c = Some(Box::new(move |x: &[f64], out: &mut [f64]| {
                out[..nl].fill(0.0);
                for ((&i, &j), v) in r.iter().zip(&c).zip(&v) {
                    out[i] += v * x[j];
                }
                let (a, b) = out[nl..].split_at_mut(nc);
                match fun.as_mut() {
                    Some(f) => f(x, a, b),
                    None => Ok(()),
                }
            }));
            if has_jac {
                let mut jac = jac;
                prob.jac = Some(Box::new(move |x: &[f64], out: &mut [f64]| {
                    let (a, b) = out[lin..].split_at_mut(nc * n);
                    match jac.as_mut() {
                        Some(f) => f(x, a, b),
                        None => Ok(()),
                    }
                }));
            }
        }
    }
    prob.jac_pattern = Some(pat);
    prob.jac_known = known;
    if let Some(mut h) = p.hess {
        let size = n.checked_mul(n).ok_or_else(too)?;
        prob.hess = Some(Box::new(move |x: &[f64], sigma: f64, w: &[f64], out: &mut [f64]| {
            // the user's function has no factor for f: scale, or take a difference
            let s = if sigma > 0.0 { sigma } else { 1.0 };
            let l: Vec<f64> = w[nl..].iter().map(|v| v / s).collect();
            let mut full = vec![0.0; size];
            h(x, &l[..nc], &l[nc..], &mut full)?;
            let mut zero = vec![];
            if sigma <= 0.0 {
                zero = vec![0.0; size];
                h(x, &vec![0.0; nc], &vec![0.0; nq], &mut zero)?;
            }
            let mut k = 0;
            for i in 0..n {
                for j in 0..=i {
                    out[k] = s * (full[i + j * n] - zero.get(i + j * n).copied().unwrap_or(0.0));
                    k += 1;
                }
            }
            Ok(())
        }));
    }
    let opts = Options {
        tol: p.optimality_tolerance,
        viol_tol: p.constraint_tolerance,
        dual_tol: p.optimality_tolerance,
        compl_tol: p.optimality_tolerance,
        strict_compl: true,
        relax_c: 1e-10, // (measured: SPEC.md, "Choices")
        max_iter: p.max_iterations,
        max_evals: p.max_function_evaluations,
        step_tol: p.step_tolerance,
        objective_limit: p.objective_limit,
        hessian: p.hessian,
        max_factor: p.max_factor,
        full_hess: p.full_hess,
        ..Options::default()
    };
    let mut s = solve(&mut prob, x0, &opts, hooks)?;
    let mut back = false;
    let feasible = s.report.violation <= opts.viol_tol;
    let (exitflag, message) = match s.status {
        Status::Converged => (1, "Local minimum possible: the first-order conditions and the constraints hold to the tolerances."),
        Status::ObjectiveLimit => (-3, "The objective passed ObjectiveLimit at a feasible point: the problem looks unbounded."),
        Status::Diverging => (-3, "The iterates grow without bound: the problem looks unbounded."),
        Status::LocallyInfeasible if feasible => (2, "No further progress possible: the constraints hold to ConstraintTolerance but can't be met better; the optimality tolerance was not reached."),
        Status::LocallyInfeasible => (-2, "No feasible point found: the point is stationary for the constraints' violation."),
        Status::Stopped => (-1, "Stopped by the output function."),
        Status::IterationLimit => (0, "MaxIterations exceeded."),
        Status::EvaluationLimit => (0, "MaxFunctionEvaluations exceeded."),
        Status::Stalled | Status::DerivativeFailure if feasible => (2, "No further progress possible; the constraints hold, the optimality tolerance was not reached."),
        Status::Stalled | Status::DerivativeFailure => (-2, "No further progress possible, and no feasible point found."),
    };
    // (a run that failed at an infeasible point after it had met a feasible one: return that)
    let (exitflag, message) = match &s.best_feasible {
        Some(b) if exitflag == -2 => {
            (s.x, s.f, s.report.violation) = (b.x.clone(), b.f, b.violation);
            let (g, c) = gradient_at(&mut prob, &s.x, &opts, hooks)?;
            s.grad = g;
            s.counts.f += c.f;
            s.counts.c += c.c;
            s.counts.grad += c.grad;
            s.counts.jac += c.jac;
            back = true;
            (2, "No further progress possible: the run ended at an infeasible point; x is the best feasible point it had met.")
        }
        _ => (exitflag, message),
    };
    let certificate = back || exitflag == -2 || s.status == Status::LocallyInfeasible;
    // (lambda is 0 then, the measure is that of lambda, and the Hessian at hand belongs to the certificate or to another point)
    if certificate {
        s.hess.fill(f64::NAN);
    }
    let bare = || (0..n).filter(|&j| !fixed(prob.xl[j], prob.xu[j])).fold(0.0, |a, j| top(a, s.grad[j].abs()));
    let firstorderopt = if certificate { bare() } else { top(s.report.dual_infeasibility, s.report.complementarity) };
    let up = |v: &f64| if certificate { 0.0 } else { (-v).max(0.0) };
    let eq = |v: &f64| if certificate { 0.0 } else { 0.0 - v };
    let nan = |v: &f64, r: f64| if v.is_nan() && !certificate { f64::NAN } else { r };
    Ok(FminconResult {
        lambda: Lambda {
            lower: s.z.iter().map(|v| nan(v, up(&-v))).collect(),
            upper: s.z.iter().map(|v| nan(v, up(v))).collect(),
            ineqlin: s.y[..na].iter().map(up).collect(),
            eqlin: s.y[na..nl].iter().map(eq).collect(),
            ineqnonlin: s.y[nl..nl + nc].iter().map(up).collect(),
            eqnonlin: s.y[nl + nc..].iter().map(eq).collect(),
        },
        output: FminconOutput {
            iterations: s.counts.iterations,
            func_count: s.counts.f,
            constrviolation: s.report.violation,
            stepsize: s.last_step,
            firstorderopt,
            bestfeasible: s.best_feasible,
            message,
            status: s.status,
            counts: s.counts,
            second_order: s.second_order,
        },
        x: s.x,
        fval: s.f,
        exitflag,
        grad: s.grad,
        hessian: s.hess,
    })
}

/// SciPy's trust-constr signs: its multipliers `v` (constraints, then bounds) have grad f + J'v = 0, positive at an
/// upper side.
pub fn trust_constr_multipliers(y: &[f64], z: &[f64]) -> (Vec<f64>, Vec<f64>) {
    (y.iter().map(|v| 0.0 - v).collect(), z.iter().map(|v| 0.0 - v).collect())
}
