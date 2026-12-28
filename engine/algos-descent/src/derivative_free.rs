//! Minimizing from values alone (engine/algo-descent-derivative-free), for lib/_packs/descent_derivative_free.py.
//!
//! They take the same first arrays: the start, the lower and upper bounds (or None) and the variables' sizes (or
//! None); and the same first numbers: the most values and iterations (0: the pack's defaults), a value to stop at (NaN:
//! none), the values averaged at a point, the noise of one value (0: none; negative: estimate it at that spacing), its factor,
//! and 1 if the second function is called after each iteration, with x, [f, violation, values, iterations] in one row, and gives
//! 1 to stop.  The first function gives the values at x.  The first results are x and [f, violation, values, iterations,
//! restarts, f at the start, radius, noise, status], the status counted as in `finish`.

use algohost::*;
use sagebrush_dfo::*;
use std::cell::Cell;

/// The options that the pack may name in an error, in the order of the Python file's table.
const NAMED: [&str; 24] = [
    "x0", "scale", "target", "noise.repeats", "noise.level", "noise.factor", "max_evals", "xtol", "ftol", "directions", "rho_begin",
    "rho_end", "ctol", "points", "step", "step_tol", "max_step", "f_tol", "forcing", "linear constraints", "xatol", "fatol", "theta", "simplex",
];

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Dimension => own(0),
        Error::TooLarge => own(1),
        Error::BadBounds => own(2),
        Error::StartNotFinite => own(3),
        Error::StartInfeasible => own(4),
        Error::DegenerateSimplex => own(5),
        Error::BadOption(name) => own(6 + NAMED.iter().position(|n| *n == name).unwrap_or(NAMED.len()) as u32),
    }
}

/// The first arrays and numbers, and whether one of the caller's functions failed.
struct Common0 {
    x0: Vec<f64>,
    lower: Option<Vec<f64>>,
    upper: Option<Vec<f64>>,
    scale: Option<Vec<f64>>,
    common: Common,
    watched: bool,
    failed: Cell<bool>,
}

const SHARED: usize = 7;

impl Common0 {
    /// And the numbers after the first.
    fn new<const N: usize>(call: &mut Call) -> Result<(Common0, [f64; N]), i32> {
        let (first, rest) = call.numbers.split_first_chunk::<SHARED>().ok_or(HOST)?;
        let [evals, iters, target, repeats, level, factor, watched] = *first;
        let rest = rest.try_into().map_err(|_| HOST)?;
        let level = if level == 0.0 { NoiseLevel::Off } else if level < 0.0 { NoiseLevel::Estimate(-level) } else { NoiseLevel::Given(level) };
        let common = Common {
            max_evals: evals as usize,
            max_iters: iters as usize,
            target: (!target.is_nan()).then_some(target),
            trace: 0,
            noise: NoiseOptions { repeats: repeats as u32, level, factor },
        };
        let (x0, lower, upper, scale) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        Ok((Common0 { x0, lower, upper, scale, common, watched: watched != 0.0, failed: Cell::new(false) }, rest))
    }

    fn problem(&self) -> Problem<'_> {
        Problem { x0: &self.x0, lower: self.lower.as_deref(), upper: self.upper.as_deref(), scale: self.scale.as_deref() }
    }

    /// The caller's function at x.  When it raises, the run ends at the next question of `cancel`.
    fn values(&self, x: &[f64], out: &mut [f64]) {
        if self.failed.get() || callback(0, x, 1, out).is_none() {
            self.failed.set(true);
            out.fill(f64::NAN);
        }
    }

    fn value(&self, x: &[f64]) -> f64 {
        let mut y = [0.0];
        self.values(x, &mut y);
        y[0]
    }

    fn cancel(&self) -> bool {
        self.failed.get() || stop()
    }

    fn watch(&self, now: &Progress<'_>) -> bool {
        let row = [now.x, &[now.f, now.violation, now.evals as f64, now.iters as f64]].concat();
        let mut enough = [0.0];
        if callback(1, &row, 1, &mut enough).is_none() {
            self.failed.set(true);
        }
        enough[0] != 0.0 || self.failed.get()
    }

    /// The first results; the others of the outcome come back.
    fn finish(&self, call: &mut Call, r: Result<Outcome, Error>) -> Result<Outcome, i32> {
        if self.failed.get() {
            return Err(STOPPED);
        }
        let mut r = r.map_err(code)?;
        let status = match r.status {
            Status::Cancelled => return Err(STOPPED),
            Status::Converged => 0,
            Status::EvalLimit => 1,
            Status::IterLimit => 2,
            Status::Target => 3,
            Status::NoiseLevel => 4,
            Status::Stalled => 5,
            Status::Stopped => 6,
        };
        call.give_f64s(std::mem::take(&mut r.x))?;
        let (evals, iters, restarts) = (r.evals as f64, r.iters as f64, r.restarts as f64);
        call.give_f64s(vec![r.f, r.violation, evals, iters, restarts, r.f_start, r.radius, r.noise_level, f64::from(status)])?;
        Ok(r)
    }
}

fn table(flat: &[f64], columns: usize) -> Vec<Vec<f64>> {
    flat.chunks_exact(columns.max(1)).map(<[f64]>::to_vec).collect()
}

// What a table of rows takes in the pack, where each row is an array of its own: its numbers, and for a row its place in the
// table (12 bytes, up to three times while the table grows) and the allocator's share.
fn rows(count: f64, width: f64) -> f64 {
    count * (8.0 * width + 56.0)
}

// The vectors of n numbers and of k outputs that a run holds (engine/algo-descent-derivative-free/src/eval.rs has 11 and 3 of them,
// a step of a method at most 40 and 8 more), and the row for the watcher.
fn vectors(n: f64, k: f64) -> f64 {
    8.0 * (56.0 * n + 12.0 * k) + 4096.0
}

/// Powell's conjugate directions.  Arrays, after the first: the directions, a row each over the variables that are not fixed, or
/// None.  Numbers: xtol, ftol.  Results: also the last directions.
pub const POWELL: Kernel = Kernel {
    name: "powell",
    what: "Powell's method",
    // (the directions, and them again as the result; given ones are held as they came, and factored in a third copy)
    need: |_, len| {
        let &[n, .., given] = len else { return Need::default() };
        let copies = if given > 0.0 { 4.0 } else { 2.0 };
        Need { work: copies * rows(n, n) + vectors(n, 1.0), largest: 8.0 * n * n.max(1.0) + 256.0, results: 8.0 * (n * n + n + 9.0) }
    },
    run: |call| {
        let (c, [xtol, ftol]) = Common0::new(call)?;
        let free = (0..c.x0.len()).filter(|&i| !matches!((&c.lower, &c.upper), (Some(a), Some(b)) if a.get(i) == b.get(i))).count();
        let directions = call.f64s_or_none(4)?.map(|d| table(&d, free));
        let options = PowellOptions { common: c.common, xtol, ftol, directions };
        let mut watch = |now: &Progress<'_>| c.watch(now);
        let r = powell_watched(&mut |x| c.value(x), &c.problem(), &options, &|| c.cancel(), if c.watched { Some(&mut watch) } else { None });
        let r = c.finish(call, r)?;
        let n = r.directions.len();
        call.give(Array::F64(r.directions.concat()), &[n, n])
    },
};

/// Quadratic models in a box, on 2 n + 1 points.  Numbers: the first and the last radius.
pub const QUADRATIC: Kernel = Kernel {
    name: "quadratic",
    what: "The minimization with quadratic models",
    // (src/quadratic.rs, m = 2 n + 1 points: the points m n, the inverse matrix (m + n) n and m (m - n - 1), the second
    // derivatives n n.  Beside them a repair holds the points twice and one part of the inverse matrix twice, a shift of the origin
    // m n + (m - n - 1) n + n n more.)
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        let m = 2.0 * n + 1.0;
        let (points, b, z, h) = (rows(m, n), rows(m + n, n), rows(m, n), rows(n, n));
        Need { work: 2.0 * points + b + z + h + (b.max(z)).max(rows(n, n) + h) + vectors(m + n, 1.0), largest: 56.0 * (m + n) + 256.0, results: 8.0 * (n + 9.0) }
    },
    run: |call| {
        let (c, [rho_begin, rho_end]) = Common0::new(call)?;
        let options = QuadraticOptions { common: c.common, points: 0, rho_begin, rho_end };
        let mut watch = |now: &Progress<'_>| c.watch(now);
        let r = minimize_quadratic_watched(&mut |x| c.value(x), &c.problem(), &options, &|| c.cancel(), if c.watched { Some(&mut watch) } else { None });
        c.finish(call, r).map(drop)
    },
};

// src/linear.rs, k outputs: n + 1 points with their outputs, the inverse matrix, which is made from a factored copy while
// the old one is there, and the gradients of the k models.
fn linear(n: f64, k: f64) -> f64 {
    rows(n + 1.0, n) + rows(n + 2.0, k) + 3.0 * rows(n, n) + rows(k, n)
}

/// Linear models with constraints.  Numbers: how many constraints c >= 0 and how many c = 0, the first and the last radius, and
/// the violation that counts as none.  The function gives f and then the constraints.  Results: also their values at x.
pub const CONSTRAINED: Kernel = Kernel {
    name: "constrained",
    what: "The minimization with linear models",
    // (and for a step: a row for each constraint, two for an equation, and for each bound, and two bases of up to n of them
    // with their triangles)
    need: |x, len| {
        let (&[_, _, _, _, _, _, _, ineq, eq, ..], &[n, ..]) = (x, len) else { return Need::default() };
        let (k, r) = (1.0 + ineq + eq, ineq + 2.0 * eq + 2.0 * n);
        Need {
            work: linear(n, k) + rows(r, n + 6.0) + 4.0 * rows(n, n) + vectors(n, k),
            largest: 56.0 * r.max(k).max(n + 1.0) + 256.0,
            results: 8.0 * (n + 9.0 + k),
        }
    },
    run: |call| {
        let (c, [ineq, eq, rho_begin, rho_end, ctol]) = Common0::new(call)?;
        let options = LinearOptions { common: c.common, rho_begin, rho_end, ctol };
        let mut watch = |now: &Progress<'_>| c.watch(now);
        // (one array for the function's value and the constraints, as the host takes them)
        let mut all = vec![0.0; 1 + ineq as usize + eq as usize];
        let mut f = |x: &[f64], out: &mut [f64]| {
            c.values(x, &mut all);
            out.copy_from_slice(&all[1..]);
            all[0]
        };
        let r = minimize_constrained_watched(
            &mut f, ineq as usize, eq as usize, &c.problem(), &options, &|| c.cancel(), if c.watched { Some(&mut watch) } else { None },
        );
        let r = c.finish(call, r)?;
        call.give_f64s(r.values)
    },
};
