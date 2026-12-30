//! Smooth minimisation with derivatives (engine/algo-descent-large-unconstrained), for lib/_packs/descent_large_unconstrained.py:
//! a trust region's step, which SciPy's loop in lib/scipy/optimize.py takes, and a whole run of the projected Newton method.

use algohost::*;
use nu_opt_large_unconstrained as pack;
use pack::{Error, SubKind, SubSolution};
use std::cell::Cell;

/// No step: the matrix isn't positive definite where it must be, or the answer isn't in the range of doubles.
const NO_STEP: i32 = own(0);
/// The function isn't finite at the start.
const BAD_START: i32 = own(1);

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge => MEMORY,
        Error::NotConverged | Error::OutOfRange | Error::NonFiniteInput => NO_STEP,
        Error::NonFiniteStart => BAD_START,
        _ => HOST,
    }
}

/// The step, and [mu, 1 if it ends on the boundary, the products or factorisations].
fn give(call: &mut Call, s: SubSolution, radius: f64) -> Result<(), i32> {
    let edge = match s.kind {
        SubKind::Interior => false,
        SubKind::Limit => length(&s.p) >= 0.99 * radius,
        _ => true,
    };
    call.give_f64s(s.p)?;
    call.give_f64s(vec![s.mu, edge as u32 as f64, s.work as f64])
}

fn length(p: &[f64]) -> f64 {
    p.iter().fold(0.0, |a: f64, v| a.hypot(*v))
}

/// The step of a trust region for a dense matrix.  Arrays: the matrix by rows, of which the upper triangle is read, as LAPACK does
/// for SciPy; the gradient.  Numbers: 0 for the least value in the ball or 1 for the dogleg, the radius, a guess of mu or 0.
/// Results: as `give`.
pub const STEP: Kernel = Kernel {
    name: "trust-step",
    what: "The trust region's step",
    // For n unknowns: the pack's symmetric copy of the matrix, that in its own unit, the factor, and potrf's workspace, which is
    // n^2 numbers and a fixed part (under 2^18 numbers); at most 14 vectors at a time.
    need: |_, len| {
        let &[_, n] = len else { return Need::default() };
        Need { work: 8.0 * (4.0 * n * n + 20.0 * n) + 2097152.0, largest: 8.0 * n * n + 2097152.0, results: 8.0 * n + 24.0 }
    },
    run: |call| {
        let [dogleg, radius, hint] = call.numbers()?;
        let (mut b, g) = (call.f64s(0)?, call.f64s(1)?);
        let n = g.len();
        if n == 0 || b.len() != n * n {
            return Err(HOST);
        }
        for i in 0..n {
            for j in 0..i {
                b[i * n + j] = b[j * n + i];
            }
        }
        let s = if dogleg != 0.0 {
            pack::trs_dogleg_until(&b, &g, radius, Some(&stop)).map_err(code)?.ok_or(NO_STEP)?
        } else {
            // (the pack's own trust region asks for this accuracy too)
            pack::trs_exact(&b, &g, radius, &pack::SubOptions { gap_rtol: 0.01, hint, cancel: Some(&stop) }).map_err(code)?
        };
        give(call, s, radius)
    },
};

/// The step of a trust region from products with the matrix alone.  Arrays: the gradient; the matrix by rows, or None: then the
/// function gives the product with a vector.  Numbers: the radius, the relative accuracy, the vectors that may be kept, 1 to look
/// for the lowest eigenvalue too.  Results: as `give`.
pub const KRYLOV: Kernel = Kernel {
    name: "trust-krylov",
    what: "The trust region's step",
    // For n unknowns and k vectors: k + 2 of the basis (with an eigenvector split off), and at most 12 others at a time: the last
    // answer, its successor, that eigenvector, the vector in work and its copies.  The tridiagonal problem: the two
    // diagonals (vectors that grow by doubling) and at most 24 more of k numbers.  An allocation has 16 bytes on top.
    need: |x, len| {
        let (&[_, _, kept, _], &[n, _]) = (x, len) else { return Need::default() };
        let k = kept.min(n);
        Need { work: 8.0 * ((k + 14.0) * n + 40.0 * k) + 64.0 * k + 8192.0, largest: 8.0 * n + 64.0 * k + 64.0, results: 8.0 * n + 24.0 }
    },
    run: |call| {
        let [radius, tol, kept, global] = call.numbers()?;
        let (g, b) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let n = g.len();
        if n == 0 || kept < 1.0 || b.as_ref().is_some_and(|b| b.len() != n * n) {
            return Err(HOST);
        }
        let failed = Cell::new(false);
        let mut product = |v: &[f64], out: &mut [f64]| match &b {
            Some(b) => {
                for (o, row) in out.iter_mut().zip(b.chunks_exact(n)) {
                    *o = row.iter().zip(v).map(|(a, b)| a * b).sum();
                }
                true
            }
            None => {
                failed.set(failed.get() || callback(0, v, 1, out).is_none());
                !failed.get()
            }
        };
        let kept = (kept as usize).min(n);
        let global = global != 0.0;
        let o = pack::LanczosOptions {
            tol,
            max_steps: if global { kept.saturating_mul(3) } else { kept },
            restart: global,
            max_doubles: kept.saturating_mul(n),
            cancel: Some(&stop),
        };
        let r = pack::trs_lanczos(&mut product, &g, radius, &o);
        if failed.get() {
            return Err(STOPPED);
        }
        give(call, r.map_err(code)?, radius)
    },
};

/// The caller's function, for `minimize`.  Its trait has no way to say that a call failed: after that no other is made, the
/// values are NaN, and `cancel` ends the run.
struct Caller<'a> {
    n: usize,
    failed: &'a Cell<bool>,
    values: &'a Cell<f64>,
}

impl pack::Problem for Caller<'_> {
    fn dim(&self) -> usize {
        self.n
    }

    fn value(&mut self, x: &[f64]) -> f64 {
        let mut y = [f64::NAN];
        self.values.set(self.values.get() + 1.0);
        self.failed.set(self.failed.get() || callback(0, x, 1, &mut y).is_none());
        if self.failed.get() { f64::NAN } else { y[0] }
    }

    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.failed.set(self.failed.get() || callback(1, x, 1, g).is_none());
        if self.failed.get() {
            g.fill(f64::NAN);
        }
    }

    fn value_gradient(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        let f = self.value(x);
        self.gradient(x, g);
        f
    }
}

/// A run of the projected Newton method, products with the matrix by differences of gradients.  Arrays: the start; the lower and the
/// upper bounds.  Numbers: the largest component of the projected gradient, the relative change of f and that of x at which
/// to stop (0: not looked at), the most values of f (gradients aren't counted), the inner steps or 0, 1 if the third function is
/// called.  Functions: f at x; its gradient there; what is called with the point after each iteration (its answer isn't
/// read).  Results: x, the gradient, [f, iterations, status, the largest component of the projected gradient] with status
/// 0 gradient, 1 f, 2 x, 3 values used up, 4 no step found, 5 no progress, 6 no lower bound.
pub const BOUNDED: Kernel = Kernel {
    name: "projected-newton",
    what: "minimize(method='TNC')",
    // For n unknowns: 6 vectors of the run, the bounds twice, 8 of an iteration, 8 of its inner iteration and a difference,
    // 6 of the step along the path and what is kept of it, 6 of the report and the results.
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 8.0 * 40.0 * n + 8192.0, largest: 8.0 * n + 64.0, results: 16.0 * n + 32.0 }
    },
    run: |call| {
        let [gtol, ftol, xtol, most, inner, watched] = call.numbers()?;
        let x0 = call.f64s(0)?;
        let bounds = pack::Bounds { lower: call.f64s(1)?, upper: call.f64s(2)? };
        let (failed, asked) = (Cell::new(false), Cell::new(0.0));
        let used = || asked.get() >= most;
        let cancel = || failed.get() || used() || stop();
        let mut problem = Caller { n: x0.len(), failed: &failed, values: &asked };
        let mut each = |i: &pack::Iterate| {
            failed.set(failed.get() || watched != 0.0 && callback(2, i.x, 1, &mut [0.0]).is_none());
            !failed.get()
        };
        let options = pack::Options {
            method: pack::Method::ProjectedNewton,
            gtol,
            ftol,
            xtol,
            max_iterations: usize::MAX,
            max_evaluations: usize::MAX,
            inner_steps: (inner >= 1.0).then_some(inner as usize),
            // (both would call the function again, thousands of times; SciPy's result has no place for what they find)
            second_check: pack::SecondCheck::Never,
            check_components: 0,
            ..Default::default()
        };
        let hooks = pack::Hooks { callback: Some(&mut each), cancel: Some(&cancel) };
        let r = pack::minimize(&mut problem, &x0, Some(&bounds), &options, hooks);
        if failed.get() {
            return Err(STOPPED);
        }
        let r = r.map_err(code)?;
        use pack::Status::*;
        let status = match r.status {
            GradientSmall => 0.0,
            FunctionConverged => 1.0,
            StepSmall => 2.0,
            // (Stop, unless the values are used up)
            Cancelled if !used() => return Err(STOPPED),
            Cancelled | IterationLimit | EvaluationLimit => 3.0,
            NoProgress => 5.0,
            Unbounded => 6.0,
            LineSearchFailed | WrongGradient | Stopped => 4.0,
        };
        call.give_f64s(r.x)?;
        call.give_f64s(r.g)?;
        call.give_f64s(vec![r.f, r.iterations as f64, status, r.pg_norm])
    },
};
