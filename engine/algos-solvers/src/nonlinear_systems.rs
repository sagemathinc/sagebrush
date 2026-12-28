//! Systems of nonlinear equations (engine/algo-solvers-nonlinear-systems), for lib/_packs/solvers_nonlinear_systems.py.

use algohost::*;
use nu_opt_nonlinear_systems as systems;
use systems::{EvalError, FixedPointOptions, Method, Options, Solution, Status};

fn code(e: systems::Error) -> i32 {
    use systems::Error::*;
    match e {
        // (Aborted: a function raised, or the caller's own end of the run; the host tells them apart)
        Cancelled | Aborted => STOPPED,
        TooLarge => MEMORY,
        InvalidInput(_) | Unsupported(_) => HOST,
    }
}

/// The caller's functions: F, P v, J v, and one that is told of every step.
struct Problem {
    enough: bool,
}

fn ask(i: u32, parts: &[&[f64]], out: &mut [f64]) -> Result<(), EvalError> {
    callback(i, &parts.concat(), 1, out).ok_or(EvalError::Abort)
}

impl systems::Problem for Problem {
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        callback(0, x, 1, out).ok_or(EvalError::Abort)
    }

    fn precondition(&mut self, x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        ask(1, &[x, v], out)
    }

    fn jv(&mut self, x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        ask(2, &[x, v], out)
    }

    fn accepted(&mut self, x: &[f64], f: &[f64], control: f64) -> Result<(), EvalError> {
        let mut enough = [0.0];
        ask(3, &[x, f, &[control]], &mut enough)?;
        self.enough = enough[0] != 0.0;
        if self.enough { Err(EvalError::Abort) } else { Ok(()) }
    }
}

/// x, F(x), [status, residual, error estimate, condition (NaN: none), steps]; nothing when the caller's function ended the
/// run: it has the last point.
fn give(call: &mut Call, r: Result<Solution, systems::Error>, p: &Problem) -> Result<(), i32> {
    if p.enough && matches!(r, Err(systems::Error::Aborted)) {
        return Ok(());
    }
    let s = r.map_err(code)?;
    let status = match s.status {
        Status::Converged => 0.0,
        Status::StepTooSmall => 1.0,
        Status::LocalMinimum => 2.0,
        Status::IterationLimit => 3.0,
        Status::EvaluationLimit => 4.0,
        Status::NonFinite => 5.0,
        Status::LinearSolveFailed => 6.0,
    };
    call.give_f64s(s.x)?;
    call.give_f64s(s.f)?;
    call.give_f64s(vec![status, s.residual, s.error_estimate.unwrap_or(f64::NAN), s.condition.unwrap_or(f64::NAN), s.iterations as f64])
}

/// What the vectors of a method with `count` of them need, with what crosses to the functions: x, v and F(x) at once.
fn vectors(n: f64, count: f64) -> f64 {
    8.0 * n * (count + 8.0) + 4096.0
}

/// A zero of F.  Array: the start.  Numbers: the method (0 Broyden with the whole matrix, 1 Broyden with `memory` pairs,
/// 2 Newton-Krylov), tol_f, the most steps, memory (Krylov: vectors before a restart), a fixed tolerance for the linear systems or
/// NaN, 1 for P v, for J v, and for the error estimate.
/// Functions: F; [x, v] -> P v; [x, v] -> J v; [x, F(x), factor] -> 1 to stop here.
pub const SOLVE: Kernel = Kernel {
    name: "nonlinear-systems",
    what: "Solving nonlinear equations",
    // (SPEC.md of the pack, "Memory".  Dense: J, its copy stacked on a diagonal, Q and R with their copies, a block of 32
    // reflectors: 80 n^2, the stacked copy the largest.  Krylov: m vectors, and the triangle of the least-squares problem as
    // columns and as a square)
    need: |x, len| {
        let (&[method, _, _, memory, ..], &[n, ..]) = (x, len) else { return Need::default() };
        let m = memory.min(n);
        let (work, largest) = match method as u32 {
            0 => (80.0 * n * n + vectors(n, 40.0), 16.0 * n * n),
            1 => (vectors(n, 2.0 * memory + 20.0) + 64.0 * memory, 16.0 * n),
            _ => (vectors(n, m + 24.0) + 16.0 * m * m + 128.0 * m, 8.0 * m * m),
        };
        Need { work, largest: largest.max(16.0 * n + 8.0), results: 40.0 * n + 64.0 }
    },
    run: |call| {
        let [method, tol_f, steps, memory, linear, precondition, product, estimate] = call.numbers()?;
        let x0 = call.f64s(0)?;
        let given = |v: f64| v != 0.0;
        let mut o = Options {
            method: *[Method::Broyden, Method::BroydenLimited, Method::NewtonKrylov].get(method as usize).ok_or(HOST)?,
            tol_f,
            // (the caller's function ends the run where a step is small enough)
            tol_x: 0.0,
            max_iter: steps as usize,
            max_evals: usize::MAX,
            memory: memory as usize,
            gmres_m: memory as usize,
            use_preconditioner: given(precondition),
            user_jv: given(product),
            final_jacobian: given(estimate),
            // (the matrix-free methods would form a Jacobian for the test, which `need` doesn't count)
            diagnose_max_n: 0,
            trace_max: 0,
            ..Options::default()
        };
        if !linear.is_nan() {
            (o.eta0, o.eta_max, o.ew_gamma) = (linear, linear, 0.0);
        }
        let mut p = Problem { enough: false };
        let r = systems::solve(&mut p, &x0, &o, &mut stop);
        give(call, r, &p)
    },
};

/// x = G(x) by Anderson acceleration.  Array: the start.  Numbers: tol_f (for G(x) - x), the most steps, memory.
/// Functions: as above, G first; the last one gets G(x) - x.
pub const FIXED: Kernel = Kernel {
    name: "nonlinear-systems-fixed-point",
    what: "Anderson acceleration",
    // (SPEC.md of the pack, "Memory": 2 m + 20 vectors, and the triangle of the least-squares problem twice)
    need: |x, len| {
        let (&[_, _, memory, ..], &[n, ..]) = (x, len) else { return Need::default() };
        let m = memory.min(n).max(1.0);
        Need {
            work: vectors(n, 2.0 * m + 20.0) + 16.0 * m * m + 128.0 * m,
            largest: (8.0 * m * m).max(16.0 * n + 8.0),
            results: 40.0 * n + 64.0,
        }
    },
    run: |call| {
        let [tol_f, steps, memory] = call.numbers()?;
        let x0 = call.f64s(0)?;
        let o = FixedPointOptions {
            memory: memory as usize,
            tol_f,
            tol_x: 0.0,
            max_iter: steps as usize,
            max_evals: usize::MAX,
            trace_max: 0,
            ..FixedPointOptions::default()
        };
        let mut p = Problem { enough: false };
        let r = systems::fixed_point(&mut p, &x0, &o, &mut stop);
        give(call, r, &p)
    },
};
