//! Nonlinear programs by a filter SQP method (engine/algo-nonlinear-sqp-filter), for lib/_packs/nonlinear_sqp_filter.py.

use algohost::*;
use nu_nlp_sqp_filter::{solve, Bounds, Callback, Fail, Hessian, Limit, Nlp, Options, Status};

fn code(e: nu_nlp_sqp_filter::Error) -> i32 {
    use nu_nlp_sqp_filter::Error::*;
    match e {
        Cancelled => STOPPED,
        Dimension(_) => own(0),
        NotFinite(_) => own(1),
        BoundsCrossed { .. } => own(2),
        InfiniteBound { .. } => own(3),
        BadOption(_) => own(4),
        BadWarm => own(5),
    }
}

/// The caller's functions.  A number that is not finite says that a function has no value there.
struct Functions {
    n: f64,
    m: f64,
    /// `other` of the call
    other: f64,
    /// one of them raised, or the host asks to stop: there is no answer
    gone: bool,
}

impl Functions {
    fn ask(&mut self, i: u32, x: &[f64], out: &mut [f64]) -> Result<(), Fail> {
        callback(i, x, 1, out).ok_or_else(|| {
            self.gone = true;
            Fail::Stop
        })
    }
}

impl Nlp for Functions {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        let mut f = [0.0];
        self.ask(0, x, &mut f)?;
        Ok(f[0])
    }

    fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        self.ask(1, x, g)
    }

    fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
        self.ask(2, x, c)
    }

    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), Fail> {
        self.ask(3, x, j)
    }

    fn hessian(&mut self, x: &[f64], sigma: f64, y: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        self.ask(4, &[x, &[sigma], y].concat(), w)
    }

    fn room(&mut self, variables: usize, rows: usize) -> bool {
        let enough = room(&restoration(self.n, self.m, self.other, variables as f64, rows as f64));
        self.gone |= !enough;
        enough
    }
}

// What a call needs, in numbers of 8 bytes.  A quadratic program of N variables and M rows (engine/algo-quadprog-active-set) holds its scaled
// copy (N^2 + M N) and the factors Q, R, L (3 N^2, L at most half as large as its rows' room), and once more a copy of the
// factors while the reduced Hessian is formed and factored (3 N^2): 8 N^2 + M N.  To prove its rows contradictory it has instead the
// factors of k <= min(M, 2 N) of them, 2 k^2 + 4 k N + 2 N^2 beside the 4 N^2 + M N.
// Beside it are here: at a step, N = n and M = m, two Hessians and the Jacobian; in the restoration phase, with a variable for each
// constraint that a step can violate and M their sides, the program itself (N^2 + M N), three Hessians and the Jacobian.
// Then vectors, fewer than 60 of each length; the products' scratch (engine/nd's scratch_len, 1.25 MB); the filter, whose
// pairs grow with the iterations, but hardly beyond 2^20 (each new one improves on all others by 0.1 %).
// Few searches enter the restoration phase, and where the constraints are many it needs far more than the steps: it asks for that when
// it is there (`Functions::room`).

/// What a call needs whose restoration phase has a program of N variables and M rows.
fn restoration(n: f64, m: f64, other: f64, all: f64, rows: f64) -> Need {
    let phase = 9.0 * all * all + 2.0 * all * rows + 3.0 * n * n + n * m;
    Need { work: 8.0 * (phase + 60.0 * (all + rows + n + 3.0 * m)) + other, largest: 8.0 * all * all.max(rows), results: 0.0 }
}

/// The products' scratch and the filter, in bytes.
fn other(iterations: f64) -> f64 {
    1_300_000.0 + 48.0 * iterations.min(1_048_576.0)
}

/// Minimize f(x) subject to cl <= c(x) <= cu, xl <= x <= xu.  Arrays: cl, cu, xl, xu, the start.  Numbers: 1 if the last
/// function is given (else BFGS), the tolerances for stationarity, violation and complementarity, the most iterations, the
/// first radius of the trust region (NaN: the kernel's), how many sides of cl and cu are finite.  Functions, each of x in one row:
/// f, its gradient, c, its Jacobian (row by row), and of [x, s, y] the Hessian of s f - y'c.
/// Results: x, y (>= 0 at cl, <= 0 at cu), z (the same for xl and xu), c(x), [f, status (0 converged, 1 a stationary point of the
/// violation, 2 the most iterations, 3 f below -1e20, 4 stalled, 5 to 9 the function that has no value at the start or isn't symmetric),
/// stationarity, violation, complementarity, iterations, quadratic programs, restoration phases].
pub const MINIMIZE: Kernel = Kernel {
    name: "sqp-filter",
    what: "Constrained minimization",
    // (see above; the arrays the functions fill are in the module, and once more outside it, as the functions returned them)
    need: |x, len| {
        let (&[exact, _, _, _, iterations, _, sides], &[m, _, n, ..]) = (x, len) else { return Need::default() };
        let (all, k) = (n + m, m.min(2.0 * n));
        let step = 10.0 * n * n + 2.0 * n * m;
        let proof = 8.0 * n * n + 2.0 * n * m + 4.0 * k * n + 2.0 * k * k;
        Need {
            work: 8.0 * (step.max(proof) + 60.0 * (all + sides)) + other(iterations),
            largest: 8.0 * (n * n).max(n * m).max(all).max(160_000.0),
            results: 8.0 * (2.0 * all + 8.0 + n + m + 1.0).max(n * m).max(if exact != 0.0 { n * n } else { 0.0 }),
        }
    },
    run: |call| {
        let [exact, tol_stat, tol_feas, tol_comp, max_iter, delta0, _] = call.numbers()?;
        let (cl, cu, xl, xu, x0) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?, call.f64s(4)?);
        let options = Options {
            hessian: if exact != 0.0 { Hessian::Exact } else { Hessian::Bfgs },
            tol_stat,
            tol_feas,
            tol_comp,
            max_iter: max_iter as usize,
            delta0: (!delta0.is_nan()).then_some(delta0),
            second_order_correction: true,
            history: false,
        };
        let mut functions = Functions { n: xl.len() as f64, m: cl.len() as f64, other: other(max_iter), gone: false };
        let s = solve(&mut functions, &Bounds { cl: &cl, cu: &cu, xl: &xl, xu: &xu }, &x0, None, &options, &stop).map_err(code)?;
        if functions.gone {
            return Err(STOPPED);
        }
        let status = match s.status {
            Status::Converged => 0.0,
            Status::LocallyInfeasible(_) => 1.0,
            Status::Limit(Limit::Iterations) => 2.0,
            Status::Limit(Limit::Objective) => 3.0,
            Status::Stalled => 4.0,
            Status::CallbackError(Callback::Objective) => 5.0,
            Status::CallbackError(Callback::Gradient) => 6.0,
            Status::CallbackError(Callback::Constraints) => 7.0,
            Status::CallbackError(Callback::Jacobian) => 8.0,
            Status::CallbackError(Callback::Hessian) => 9.0,
        };
        let (r, n) = (s.residuals, s.counts);
        call.give_f64s(s.x)?;
        call.give_f64s(s.y)?;
        call.give_f64s(s.z)?;
        call.give_f64s(s.c)?;
        call.give_f64s(vec![s.objective, status, r.stationarity, r.violation, r.complementarity, n.iterations as f64, n.qp as f64, n.restorations as f64])
    },
};
