//! Stiff systems M y' = f(t, y) by the Rosenbrock pair of MATLAB's ode23s (engine/algo-ode-rosenbrock), for
//! lib/_packs/ode_rosenbrock.py.

use algohost::*;
use ode_rosenbrock::{solve, BadInput, Error, Method, Options, Output, Solution, Step, Stop, System, Tol, Weight};

// the caller's functions
const VALUE: u32 = 0;
const TRIAL: u32 = 1;
const JACOBIAN: u32 = 2;
const STEP: u32 = 3;

/// The equations, the caller's.
struct Equations {
    jacobian: bool,
    /// t and y in one row
    input: Vec<f64>,
    /// a function raised, or the host asked to stop.  From then on nothing is called: the pack asks f once more where one error alone
    /// means nothing to it, and the exception is raised after the call
    stopped: bool,
}

impl Equations {
    fn ask(&mut self, function: u32, parts: &[&[f64]], out: &mut [f64]) -> Result<(), ()> {
        if !self.stopped {
            self.input.clear();
            parts.iter().for_each(|p| self.input.extend_from_slice(p));
            self.stopped = callback(function, &self.input, 1, out).is_none();
        }
        if self.stopped { Err(()) } else { Ok(()) }
    }
}

impl System for Equations {
    type Error = ();

    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), ()> {
        self.ask(VALUE, &[&[t], y], out)
    }

    fn trial(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), ()> {
        self.ask(TRIAL, &[&[t], y], out)
    }

    fn jacobian(&mut self, t: f64, y: &[f64], jac: &mut [f64]) -> Result<bool, ()> {
        if self.jacobian {
            self.ask(JACOBIAN, &[&[t], y], jac)?;
        }
        Ok(self.jacobian)
    }

    fn step(&mut self, s: &Step) -> Result<bool, ()> {
        let mut end = [0.0];
        self.ask(STEP, &[&[s.from, s.to], s.y, s.y1, &s.k[0], &s.k[1]], &mut end)?;
        Ok(end[0] == 0.0)
    }

    fn poll(&mut self) -> Result<(), ()> {
        self.stopped |= stop();
        if self.stopped { Err(()) } else { Ok(()) }
    }
}

fn code(e: &Error<()>) -> i32 {
    match e {
        Error::User(()) => STOPPED,
        Error::Input(BadInput::Size) => own(0),
        Error::Input(_) => own(1),
        Error::MassSingular => own(2),
        Error::StartNotFinite => own(3),
        Error::Jacobian { .. } => own(4),
        Error::Stopped(..) => HOST, // (the caller of this takes the solution up to there)
    }
}

/// Integrate from t0 to tf.  Arrays: y0, the absolute tolerances, M (n by n, not singular) or None.  Numbers: t0, tf, the relative
/// tolerance, the longest step and the most for the first one (NaN: the pack's own), 1 if the third function gives the Jacobian, 1 to compare it
/// with f at the start.  Functions, of one row: f at [t, y]; the same where the solution doesn't go, NaN where f fails; the Jacobian at
/// [t, y], by rows; after each step, [t, t1, y, y1, k1, k2 - k1] of the paper's formulas, 1 to stop there.
/// Results: [where it ended, why (0 at tf or stopped by the caller, 1 the steps became too short, 2 as 1 with a singular matrix, 3 as 1 with
/// values that aren't finite), steps, refused ones, Jacobians, eliminations, solutions, steps that may have passed over slow growth, 1 if M isn't diagonal].
pub const ODE23S: Kernel = Kernel {
    name: "rosenbrock",
    what: "ode23s",
    // Matrices of n^2 numbers (src/step.rs of the pack): the Jacobian, room for the next one, W and its elimination: 4.  Above n = 32,
    // where only the outer modes are looked for, the last Jacobian whose modes are known is kept, and it goes before two copies are made: 2.
    // One more for the pieces that such arrays leave when they come and go.  With M: the pack's copy (the call's own array is counted already), and its elimination: 2.  (The proof that M
    // is positive definite takes two before the first four are there.)  The sets of the eliminations' entries, n^2 bits: two for each of
    // the two, and one while an order is made.
    // Vectors: 45 at once (10 of the stepper, 3 K, 13 of Arnoldi's basis, those of a step, of the differences and of an elimination), and
    // 4 n + 2 numbers for the caller's functions, which a growing array may hold three times.
    // Up to n = 32 the modes take small matrices of their own, and up to 10 differences for each slow mode: 40 n^2 + 60 n.
    need: |x, len| {
        let (&[.., jacobian, _], &[n, _, mass]) = (x, len) else { return Need::default() };
        let (square, sets) = (n * n, 5.0 * n * (n / 64.0).ceil());
        let small = if n <= 32.0 { 40.0 * square + 60.0 * n } else { 0.0 };
        Need {
            work: 8.0 * (7.0 * square + 2.0 * mass + sets + 60.0 * n + small) + 16384.0,
            largest: 8.0 * square.max(4.0 * n + 2.0),
            results: 8.0 * (4.0 * n + 2.0 + if jacobian != 0.0 { square } else { 0.0 }),
        }
    },
    run: |call| {
        let [t0, tf, rtol, max_step, first_step_most, jacobian, check] = call.numbers()?;
        let (y0, atol, mass) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let given = |x: f64| (!x.is_nan()).then_some(x);
        let options = Options {
            rtol,
            atol: Tol::Vector(atol),
            weight: Weight::Larger,
            mass,
            max_step: given(max_step),
            first_step_most: given(first_step_most),
            output: Output::None,
            jacobian_check: check != 0.0,
            ..Options::default()
        };
        let mut equations = Equations { jacobian: jacobian != 0.0, input: Vec::with_capacity(4 * y0.len() + 2), stopped: false };
        let (why, s): (f64, Solution) = match solve(&mut equations, Method::Ode23s, t0, tf, &y0, &options) {
            Ok(s) => (0.0, s),
            Err(Error::Stopped(Stop::Singular, s)) => (2.0, *s),
            Err(Error::Stopped(Stop::NotFinite, s)) => (3.0, *s),
            Err(Error::Stopped(_, s)) => (1.0, *s),
            Err(e) => return Err(code(&e)),
        };
        let q = s.stats;
        let counts = [q.steps, q.rejected + q.failed, q.jacobians, q.lu, q.solves, q.unsure, s.mass_doubt as usize];
        call.give_f64s([s.t_end, why].into_iter().chain(counts.map(|c| c as f64)).collect())
    },
};
