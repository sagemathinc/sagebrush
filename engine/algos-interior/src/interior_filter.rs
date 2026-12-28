//! Nonlinear programs by an interior point filter line search (engine/algo-interior-interior-filter), for
//! lib/_packs/interior_interior_filter.py.

use algohost::*;
use nlp::{Error, HessianMode, Hooks, IterInfo, Options, Pattern, Problem, Status};
use nlp_interior_filter as nlp;

/// The factorisation needs more room than the call was given: the Python file makes the call again with more.
const FILL: i32 = own(0);
const BAD_INPUT: i32 = own(1);
/// A NaN or infinity at the start: in the objective, a constraint, the gradient, the Jacobian.
const START: [(&str, i32); 4] = [("the objective", own(2)), ("a constraint", own(3)), ("the gradient", own(4)), ("the Jacobian", own(5))];

// the caller's functions
const F: u32 = 0;
const GRAD: u32 = 1;
const C: u32 = 2;
const JAC: u32 = 3;
const HESS: u32 = 4;
const WATCH: u32 = 5;

/// (a function raised, or Stop: the host knows which)
struct Halted;

fn code(e: Error<Halted>) -> i32 {
    match e {
        Error::User(Halted) | Error::Cancelled => STOPPED,
        Error::TooLarge => FILL,
        Error::BadInput(_) => BAD_INPUT,
        Error::NonFiniteStart(what) => START.iter().find(|s| s.0 == what).map_or(START[0].1, |s| s.1),
    }
}

/// Call a function of the caller's with one row.
fn ask(i: u32, x: &[f64], out: &mut [f64]) -> Result<(), Halted> {
    callback(i, x, 1, out).ok_or(Halted)
}

fn ask_with(i: u32, x: &[f64], more: &[&[f64]], out: &mut [f64]) -> Result<(), Halted> {
    let mut row = Vec::with_capacity(x.len() + more.iter().map(|m| m.len()).sum::<usize>());
    row.extend_from_slice(x);
    more.iter().for_each(|m| row.extend_from_slice(m));
    ask(i, &row, out)
}

struct Watch {
    watched: bool,
    /// the numbers of a state: multipliers of c and of x, gradient, Jacobian
    state: usize,
}

impl Hooks for Watch {
    fn cancelled(&mut self) -> bool {
        stop()
    }
    fn iterate(&mut self, now: &IterInfo) -> bool {
        let mut enough = [0.0];
        // (one that raised is asked no more: `cancelled` or the next call of a function ends the run)
        let mut state = Vec::with_capacity(self.state);
        if let Some(s) = &now.state {
            [&s.y, &s.z, &s.grad, &s.jac].iter().for_each(|v| state.extend_from_slice(v));
        }
        self.watched && (ask_with(WATCH, &now.x, &[&[now.iteration as f64, now.error, now.mu], &state], &mut enough).is_err() || enough[0] != 0.0)
    }
    fn wants_state(&self) -> bool {
        self.watched
    }
}

/// The problem's size, as the memory depends on it.
struct Size {
    n: f64,
    m: f64,
    /// entries of the Jacobian and of the Hessian
    nj: f64,
    nh: f64,
    /// 0 for a Hessian (given or by differences), else the pairs of limited memory, or -1 for the pack's choice
    pairs: f64,
    /// the returned Hessian
    full: bool,
    /// how many times more room for the factorisation than the first call has
    fill: f64,
}

impl Size {
    /// Entries of the restoration's KKT matrix, the largest there is, and its order.  Its variables are the n, a slack for
    /// each of the m constraints and 2 m more; its entries the diagonal, the Hessian with a diagonal of its own, the dense
    /// BFGS matrix or the border of the limited one, the Jacobian and three more in each row.
    fn kkt(&self) -> (f64, f64) {
        let Size { n, m, nj, nh, pairs, .. } = *self;
        let (dense, border) = if pairs == 0.0 {
            (0.0, 0.0)
        } else if pairs < 0.0 && n <= 200.0 {
            (n * (n + 1.0) / 2.0, 0.0)
        } else {
            (0.0, 2.0 * if pairs < 0.0 { 10.0 } else { pairs })
        };
        let order = n + 4.0 * m + border;
        (order + (n + m) + nh + dense + nj + 3.0 * m + border * (n + border), order)
    }

    /// Numbers that a factorisation may hold at once (`max_factor`).  A full matrix of order N has N^2 / 2 entries, and its
    /// front, the factor and a block that waits take N^2 each at most, so 6 for each entry; a sparse one with more fill
    /// than that ends with `FILL`.
    fn factor(&self) -> f64 {
        self.fill * (6.0 * self.kkt().0 + 1000.0)
    }

    fn need(&self, results: f64) -> Need {
        let Size { n, m, nj, nh, pairs, full, .. } = *self;
        let ((entries, order), factor) = (self.kkt(), self.factor());
        let square = if full { 8.0 * n * n } else { 0.0 };
        let pairs = if pairs < 0.0 { 10.0 } else { pairs };
        Need {
            work: 12.0 * factor + 400.0 * entries + 1500.0 * order + 100.0 * pairs * n + 200.0 * pairs * pairs + 3.0 * square + 4096.0,
            largest: (8.0 * factor).max(32.0 * entries).max(square),
            results: results.max(8.0 * (3.0 * n + m + 3.0 + nj.max(nh)) + square),
        }
    }
}

fn options_hessian(mode: f64) -> HessianMode {
    match mode {
        d if d == DIFFERENCES => HessianMode::Differences,
        k if k > 0.0 => HessianMode::LimitedBfgs(k as usize),
        _ => HessianMode::Auto,
    }
}

// what says how the Hessian is had, beside a number of pairs (> 0)
const BFGS: f64 = 0.0;
const EXACT: f64 = -1.0;
const DIFFERENCES: f64 = -2.0;

fn pairs(mode: f64) -> f64 {
    match mode {
        BFGS => -1.0,
        k if k > 0.0 => k,
        _ => 0.0,
    }
}

fn status(s: Status) -> f64 {
    match s {
        Status::Converged => 0.0,
        Status::LocallyInfeasible => 1.0,
        Status::Diverging => 2.0,
        Status::ObjectiveLimit => 3.0,
        Status::IterationLimit => 4.0,
        Status::EvaluationLimit => 5.0,
        Status::Stopped => 6.0,
        Status::Stalled => 7.0,
        Status::DerivativeFailure => 8.0,
    }
}

fn indices(v: Vec<u32>) -> Vec<usize> {
    v.into_iter().map(|i| i as usize).collect()
}

/// Minimize f(x) with cl <= c(x) <= cu, xl <= x <= xu.  Arrays: a start, xl, xu, cl, cu, the rows and the columns of the
/// Jacobian's entries, the numbers of those that are constant and their values, the rows and columns of one triangle of the
/// Hessian's entries or None, and None or 1 for each constraint that holds at every iterate (`Problem::kept`).  Numbers: tol, the
/// largest violation, dual residual and complementarity (`Options`), the most iterations, the least step, the first barrier
/// parameter, how far the start is moved from a side (`Options::push`), how the Hessian is had (above), 1 if there is a gradient, 1 if
/// there is a Jacobian, 1 if the last function is called, `fill`.  Functions, each with one row: f; its gradient; c; the
/// Jacobian's entries; the entries of sigma f'' + sum w_i c_i'' at (x, sigma, w); after each iteration, with (x, iteration,
/// error, mu) and, but in the restoration phase, the multipliers of c and of x, the gradient and the Jacobian's entries, 1 to stop.
/// Results: x, c, the multipliers of c and of x (grad f - J'y - z = 0), the gradient, the Jacobian's entries, [status, f,
/// violation, dual residual, complementarity, mu, last step, iterations].
pub const SOLVE: Kernel = Kernel {
    name: "interior_filter",
    what: "Constrained minimization",
    // (the lists of the KKT matrix's entries and the vectors of a point, for the problem and its restoration, which are there
    // together: see `Size` and engine/algo-interior-interior-filter/SPEC.md, "Cost")
    need: |x, len| {
        let (&[_, _, _, _, _, _, _, _, mode, _, _, _, fill], &[n, _, _, m, _, nj, _, _, _, nh, _, _]) = (x, len) else { return Need::default() };
        Size { n, m, nj, nh, pairs: pairs(mode), full: false, fill }.need(8.0 * (3.0 * n + 2.0 * m + nj + 8.0))
    },
    run: |call| {
        let [tol, viol_tol, dual_tol, compl_tol, max_iter, step_tol, mu0, push, mode, has_grad, has_jac, watched, fill] = call.numbers()?;
        let (x0, xl, xu) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let (cl, cu) = (call.f64s(3)?, call.f64s(4)?);
        let pattern = Pattern::new(indices(call.u32s(5)?), indices(call.u32s(6)?));
        let known = indices(call.u32s(7)?).into_iter().zip(call.f64s(8)?).collect();
        let hessian = match (call.u32s_or_none(9)?, call.u32s_or_none(10)?) {
            (Some(r), Some(c)) => Some(Pattern::new(indices(r), indices(c))),
            _ => None,
        };
        let (n, m) = (x0.len(), cl.len());
        let nh = hessian.as_ref().map_or(0, |h| h.rows.len());
        let size = Size { n: n as f64, m: m as f64, nj: pattern.rows.len() as f64, nh: nh as f64, pairs: pairs(mode), full: false, fill };
        let nj = pattern.rows.len();
        let mut p: Problem<Halted> = Problem::new(xl, xu, Box::new(|x| {
            let mut f = [0.0];
            ask(F, x, &mut f).map(|()| f[0])
        }));
        if has_grad != 0.0 {
            p.grad = Some(Box::new(|x, g| ask(GRAD, x, g)));
        }
        (p.cl, p.cu, p.jac_known) = (cl, cu, known);
        p.c = Some(Box::new(|x, c| ask(C, x, c)));
        p.jac_pattern = Some(pattern);
        if has_jac != 0.0 {
            p.jac = Some(Box::new(|x, j| ask(JAC, x, j)));
        }
        p.hess_pattern = hessian;
        p.kept = call.u32s_or_none(11)?.unwrap_or_default().into_iter().map(|k| k != 0).collect();
        if mode == EXACT {
            p.hess = Some(Box::new(|x, sigma, w, h| ask_with(HESS, x, &[&[sigma], w], h)));
        }
        let options = Options {
            tol,
            viol_tol,
            dual_tol,
            compl_tol,
            max_iter: max_iter as usize,
            step_tol,
            mu0,
            push,
            relax_c: 1e-10, // (as `fmincon` has it: SPEC.md, "Choices")
            strict_compl: true,
            hessian: options_hessian(mode),
            max_factor: size.factor() as usize,
            full_hess: false,
            ..Options::default()
        };
        let s = nlp::solve(&mut p, &x0, &options, &mut Watch { watched: watched != 0.0, state: m + 2 * n + nj }).map_err(code)?;
        let r = &s.report;
        let numbers = vec![status(s.status), s.f, r.violation, r.dual_infeasibility, r.complementarity, s.mu, s.last_step, s.counts.iterations as f64];
        call.give_f64s(s.x)?;
        call.give_f64s(s.c)?;
        call.give_f64s(s.y)?;
        call.give_f64s(s.z)?;
        call.give_f64s(s.grad)?;
        call.give_f64s(s.jac)?;
        call.give_f64s(numbers)
    },
};
