//! DIRECT, dividing rectangles (engine/algo-optimize-global-direct), for lib/_packs/optimize_global_direct.py.

use algohost::*;
use nu_opt_global_direct::{direct_watched, DirectOptions, DirectStop, Error, Progress};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        // (the box and the options are checked in Python)
        _ => HOST,
    }
}

// How a run ended, in SciPy's numbers; ROOM: `budget` is used up.
const ROOM: f64 = 0.0;
const MAXFUN: f64 = 1.0;
const MAXITER: f64 = 2.0;
const F_MIN: f64 = 3.0;
const VOLUME: f64 = 4.0;
const LENGTH: f64 = 5.0;
const LEVELS: f64 = -6.0;

/// The caller's function, and what DIRECT, which only takes finite values, doesn't keep of it.
struct Values {
    all: Vec<f64>,
    evals: usize,
    /// the first point with -infinity: nothing is lower
    lowest: Option<Vec<f64>>,
    /// a function of the caller's raised
    ended: bool,
}

impl Values {
    fn at(&mut self, x: &[f64]) -> f64 {
        if self.evals == self.all.len() {
            let mut y = [f64::NAN];
            self.ended |= callback(0, x, 1, &mut y).is_none();
            self.all.push(y[0]);
        }
        let y = self.all[self.evals];
        self.evals += 1;
        if y == f64::NEG_INFINITY && self.lowest.is_none() {
            self.lowest = Some(x.to_vec());
        }
        y
    }

    /// The best point so far and its value: the centre of the box if every point failed.
    fn best(&self, x: &[f64], f: Option<f64>) -> (Vec<f64>, f64) {
        match &self.lowest {
            Some(x) => (x.clone(), f64::NEG_INFINITY),
            None => (x.to_vec(), f.unwrap_or(self.all[0])),
        }
    }
}

/// Minimize over a box by DIRECT, with SciPy's rules for when to stop.  Arrays: the lower and the upper ends, and the values
/// a run that ended for want of room had, or None: they are not asked for again.  Numbers: eps, 1 for the locally biased form,
/// maxfun and maxiter (0: none), f_min (not finite: none), f_min_rtol, vol_tol, len_tol, the evaluations there is room for, 1 if
/// the second function is called.  Functions: the value at x; after an iteration, with the best x.
/// Results: x, [fun, nfev, nit, status (above)], and after ROOM all values, else none.
pub const MINIMIZE: Kernel = Kernel {
    name: "global-direct",
    what: "DIRECT",
    // For each evaluation a rectangle has n + 1 numbers and n bytes, and at most 24 bytes in its class; `chosen`, `hit` and
    // `bad` in the crate hold it once each, 4 bytes.  These lists grow by doubling: all the blocks a list ever had are together
    // below 4 times what it holds at last, so no order of giving back matters.  Then the values, in one piece; and for each
    // class of size (34 a variable, or 34) its two lists, their first blocks, and the hull.
    need: |x, len| {
        let (&[_, biased, .., room, _], &[n, ..]) = (x, len) else { return Need::default() };
        let classes = 34.0 * if biased != 0.0 { 1.0 } else { n };
        Need {
            work: room * (4.0 * (9.0 * n + 8.0 + 24.0 + 12.0) + 8.0) + 512.0 * (classes + n),
            largest: (16.0 * n * room).max(8.0 * room),
            results: 8.0 * (room + 2.0 * n + 4.0),
        }
    },
    run: |call| {
        let [eps, biased, maxfun, maxiter, f_min, f_min_rtol, vol_tol, len_tol, room, watched] = call.numbers()?;
        let (lo, hi, known) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?.unwrap_or_default());
        let room = room as usize;
        if known.len() > room {
            return Err(HOST);
        }
        let form = if biased != 0.0 { DirectOptions::locally_biased() } else { DirectOptions::original() };
        // (its own stops are off but the room: SciPy's are asked in `watch`)
        let options = DirectOptions { eps, max_evals: room, max_iters: usize::MAX, volume_tol: 0.0, side_tol: 0.0, f_star: None, ..form };
        let mut all = Vec::new();
        all.try_reserve_exact(room).map_err(|_| MEMORY)?;
        all.extend_from_slice(&known);
        let values = std::cell::RefCell::new(Values { all, evals: 0, lowest: None, ended: false });
        let known = known.len();
        let mut status = ROOM;
        let mut last = (Vec::new(), f64::NAN, 0);
        let mut watch = |now: &Progress| {
            let (ended, (x, f)) = {
                let v = values.borrow();
                (v.ended, v.best(now.x, now.f))
            };
            last = (x, f, now.iterations);
            // (SciPy makes the first division without a question, and then asks its limit of iterations alone)
            if ended || now.iterations == 0 {
                return ended;
            }
            if now.iterations > 1 {
                if f.is_finite() {
                    // (the locally biased form of SciPy compares the whole side, though its documentation says half of it)
                    if now.volume <= vol_tol && vol_tol > 0.0 {
                        status = VOLUME;
                    } else if (if biased != 0.0 { now.side } else { now.half_diagonal }) <= len_tol {
                        status = LENGTH;
                    } else if f_min.is_finite() && f - f_min <= f_min_rtol * if f_min == 0.0 { 1.0 } else { f_min.abs() } {
                        status = F_MIN;
                    }
                }
                if status == ROOM && maxfun > 0.0 && now.evals as f64 >= maxfun {
                    status = MAXFUN;
                }
                if status != ROOM {
                    return true;
                }
                // (once for each iteration: not again when its values were known)
                if watched != 0.0 && now.evals > known && callback(1, &last.0, 1, &mut [0.0]).is_none() {
                    values.borrow_mut().ended = true;
                    return true;
                }
            }
            if maxiter > 0.0 && now.iterations as f64 >= (maxiter - 1.0).max(1.0) {
                status = MAXITER;
                last.2 = (maxiter as usize).max(2);
                return true;
            }
            false
        };
        let r = direct_watched(&mut |x| values.borrow_mut().at(x), &lo, &hi, &options, &mut watch, &mut || values.borrow().ended || stop());
        let v = values.into_inner();
        if v.ended {
            return Err(STOPPED);
        }
        match r {
            // (the best point may be of the iteration that was cut short)
            Ok(r) if r.stop != DirectStop::Watch => {
                let (x, f) = v.best(&r.x, Some(r.f));
                last = (x, f, r.iterations);
                if r.stop == DirectStop::Resolution {
                    status = LEVELS;
                }
            }
            Ok(_) | Err(Error::NoFeasiblePoint(_)) => {}
            Err(e) => return Err(code(e)),
        }
        let (x, fun, nit) = last;
        call.give_f64s(x)?;
        call.give_f64s(vec![fun, v.evals as f64, nit as f64, status])?;
        call.give_f64s(if status == ROOM { v.all } else { Vec::new() })
    },
};
