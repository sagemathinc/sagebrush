//! Fully implicit differential-algebraic systems (engine/algo-implicit-dae-bdf), for lib/_packs/implicit_dae_bdf.py.

use algohost::*;
use implicit_dae_bdf::{solve_to, End, Error, EventSpec, Events, Filled, Jacobian, Norm, Options, Output, Sink, Step, Stop, Tol};

/// The caller's functions, by their numbers in the call.
const F: u32 = 0;
const JACOBIAN: u32 = 1;
const EVENTS: u32 = 2;
const ROWS: u32 = 3;
const EVENT: u32 = 4;
const STEP: u32 = 5;

/// Outputs are handed over when there are this many numbers of them.
const CHUNK: usize = 1 << 16;

fn code(e: Error<()>) -> i32 {
    match e {
        Error::User(()) | Error::Cancelled => STOPPED,
        Error::Input(_) => own(0),
        Error::StartNotFinite => own(1),
        Error::Inconsistent(_) => own(2),
        Error::HigherIndex(_) => own(3),
        // (of a run that `solve` keeps, and of a kind of Jacobian that isn't used here)
        Error::Stopped(..) | Error::CombinedJacobian => HOST,
    }
}

fn point(t: f64, y: &[f64], yp: &[f64]) -> Vec<f64> {
    [&[t], y, yp].concat()
}

/// Hands the results to the caller as they come, so that a run of any length needs the same memory here.
struct Results {
    wanted: bool,
    /// after each step, for a function that watches the run; else in larger pieces
    watched: bool,
    steps: bool,
    rows: Vec<f64>,
    width: usize,
    begun: bool,
}

impl Results {
    /// The outputs held; true if the caller has seen enough.
    fn flush(&mut self) -> Result<bool, ()> {
        let mut enough = [0.0];
        if !self.rows.is_empty() {
            callback(ROWS, &self.rows, self.rows.len() / self.width, &mut enough).ok_or(())?;
            self.rows.clear();
        }
        Ok(enough[0] != 0.0)
    }
}

impl Sink<()> for Results {
    fn row(&mut self, t: f64, y: &[f64], _: &[f64]) -> Result<(), ()> {
        // (the start is known)
        if self.wanted && self.begun {
            self.rows.push(t);
            self.rows.extend_from_slice(y);
            if !self.watched && self.rows.len() >= CHUNK {
                self.flush()?;
            }
        }
        self.begun = true;
        Ok(())
    }

    fn event(&mut self, index: usize, t: f64, y: &[f64], _: &[f64]) -> Result<(), ()> {
        callback(EVENT, &[&[index as f64, t], y].concat(), 1, &mut [0.0]).ok_or(())
    }

    fn step(&mut self, s: Step) -> Result<bool, ()> {
        if self.steps {
            let head = [s.end, s.info.order as f64];
            callback(STEP, &[&head, s.hist, s.phi].concat(), 1, &mut [0.0]).ok_or(())?;
        }
        if self.watched { self.flush() } else { Ok(false) }
    }
}

/// Integrate F(t, y, y') = 0.  Arrays: y0, y0', the relative and the absolute tolerance of each unknown, the output times
/// or None (each step), for each event function 1 if it ends the run, and the direction it is crossed in (-1, 0, 1), or None.
/// Numbers: the start and the end, the parts a step's outputs cut it into, 1 for the 2-norm in the error test (0: the
/// largest component), the largest order, the first step (0: chosen), the largest and the smallest step, 1 if the second
/// function is called, 1 if outputs are wanted, 1 if after each step, 1 if the steps are.  Functions, each with one row
/// t, y, y': F; F_y and F_y' row by row, then 0 (both given), 1 (F_y only) or 2 (F_y' only); the event functions.  And for
/// the results: rows of t, y, the start left out (it returns 1 to end the run there); an event's number, t, y; a step's end in the
/// solution, order k, k + 1 points and k + 1 differences.
/// Result: [how it ended (0 at the end, 1 an event, 2 the caller's wish, 3 to 9 `trouble`), the last step's end, steps, failed error
/// tests, failed iterations, values of F, Jacobians, Jacobians that F contradicted (0 or 1), LU decompositions, solutions].
pub const SOLVE: Kernel = Kernel {
    name: "dae-bdf",
    what: "ode15i",
    // n unknowns, matrices of n^2 numbers.  At the start: F_y and F_y', the solver's copies of them if the caller gave them, the LU,
    // and the index test: the two scaled, the bases of the kernels (n^2 each at most), their product, its scale and the scale's
    // logarithms.  12 in all, or 10; later steps have at most 7 (the parts kept, the new ones, the caller's array, the LU).
    // For each unknown: the solver's 13 numbers and a step's 25, up to 40 differences of 3 numbers where a Jacobian is in
    // doubt, and the index test's lists: below 4000 bytes.  For each event 7 numbers and a place in the step's list.
    // The outputs: a chunk, or a step's (as they are not counted beforehand, up to 3 times that while the array grows).
    need: |x, len| {
        let (&[_, _, refine, _, _, _, _, _, given, wanted, watched, _], &[n, _, _, _, times, events]) = (x, len) else { return Need::default() };
        let rows = if wanted == 0.0 {
            0.0
        } else if watched == 0.0 {
            CHUNK as f64 + n + 1.0
        } else {
            refine.max(times) * (n + 1.0)
        };
        let kept = if watched == 0.0 { rows } else { 3.0 * rows };
        Need {
            work: 8.0 * ((10.0 + 2.0 * given) * n * n + kept) + 4000.0 * n + 100.0 * events,
            largest: 8.0 * ((1.0 + given) * n * n + 1.0).max(kept).max(16.0 * n),
            results: 8.0 * rows.max(8.0 * n + 10.0),
        }
    },
    run: |call| {
        let [t0, end, refine, whole, max_order, first, longest, least, given, wanted, watched, steps] = call.numbers()?;
        let (y0, yp0, rtol, atol) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let n = y0.len();
        let output = match call.f64s_or_none(4)? {
            Some(times) => Output::Times(times),
            None => Output::Steps { t0, end, refine: refine as usize },
        };
        let events = call.f64s_or_none(5)?.map(|e| Events {
            specs: e.chunks_exact(2).map(|s| EventSpec { terminal: s[0] != 0.0, direction: s[1] as i8 }).collect(),
            g: Box::new(|t: f64, y: &[f64], yp: &[f64], out: &mut [f64]| callback(EVENTS, &point(t, y, yp), 1, out).ok_or(())),
        });
        let jacobian = if given == 0.0 {
            Jacobian::Differences
        } else {
            Jacobian::Parts(Box::new(|t: f64, y: &[f64], yp: &[f64], fy: &mut [f64], fyp: &mut [f64]| {
                let mut both = vec![0.0; 2 * n * n + 1];
                callback(JACOBIAN, &point(t, y, yp), 1, &mut both).ok_or(())?;
                fy.copy_from_slice(&both[..n * n]);
                fyp.copy_from_slice(&both[n * n..2 * n * n]);
                Ok(match both[2 * n * n] as u32 {
                    0 => Filled::Both,
                    1 => Filled::Fy,
                    _ => Filled::Fyp,
                })
            }))
        };
        let options = Options {
            rtol: Tol::Vector(rtol),
            atol: Tol::Vector(atol),
            norm: if whole != 0.0 { Norm::Whole } else { Norm::Max },
            max_order: max_order as usize,
            first_step: (first > 0.0).then_some(first),
            max_step: Some(longest),
            min_step: least,
            first_step_ends: false,
            ..Options::default()
        };
        let width = n + 1;
        let room = if wanted != 0.0 && watched == 0.0 { CHUNK + width } else { 0 };
        let mut results = Results { wanted: wanted != 0.0, watched: watched != 0.0, steps: steps != 0.0, rows: Vec::with_capacity(room), width, begun: false };
        let f = |t: f64, y: &[f64], yp: &[f64], out: &mut [f64]| callback(F, &point(t, y, yp), 1, out).ok_or(());
        let run = solve_to(f, jacobian, events, &y0, &yp0, &output, &options, &mut results, &stop).map_err(code)?;
        results.flush().map_err(|()| STOPPED)?;
        let how = match run.end {
            Ok(End::Event) => 1,
            Ok(End::Sink) => 2,
            Ok(_) => 0,
            Err(why) => trouble(why),
        };
        let s = run.stats;
        let counts = [s.steps, s.error_failures, s.newton_failures, s.f_evals, s.jac_evals, s.jac_rejected, s.lu, s.solves];
        call.give_f64s([how as f64, run.t].into_iter().chain(counts.map(|c| c as f64)).collect())
    },
};

fn trouble(why: Stop) -> u32 {
    match why {
        Stop::StepTooSmall => 3,
        Stop::SingularMatrix => 4,
        Stop::NoConvergence => 5,
        Stop::NotFinite => 6,
        Stop::ZeroWeight => 7,
        Stop::ToleranceTooSmall => 8,
        Stop::MaxSteps => 9,
    }
}
