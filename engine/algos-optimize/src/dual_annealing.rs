//! Dual annealing and basin hopping (engine/algo-optimize-dual-annealing), for lib/_packs/optimize_dual_annealing.py.

use algohost::*;
use annealing::{Annealing, Error, Found, Hopping, Landscape, Local, Status, Surface, Test};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Shape => own(0),
        Error::Bounds => own(1),
        Error::Option => own(2),
        Error::Start => own(3),
        Error::NotFinite => own(4),
        Error::Source => own(5),
    }
}

fn zeros(n: usize) -> Option<Vec<f64>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).ok()?;
    v.resize(n, 0.0);
    Some(v)
}

fn status(s: Status) -> f64 {
    match s {
        Status::Completed => 0.0,
        Status::MaxEvaluations => 1.0,
        Status::NoProgress => 2.0,
        Status::Stopped => 3.0,
    }
}

/// What the callbacks and the random numbers of a run of dual annealing share: the pack holds one of them as the
/// function, the other as the source.
struct Run {
    n: usize,
    /// Normal numbers asked for but not used yet, the next one last.  A trial's are asked for at once, in the order in
    /// which it uses them: a call of Python for each would cost more than all the rest.
    normals: std::cell::RefCell<Vec<f64>>,
    /// Trials of this iteration begun.
    trials: std::cell::Cell<usize>,
    /// Whether normal numbers were drawn since the last value: then the next value is a trial's, not a start's.
    moving: std::cell::Cell<bool>,
    /// A new best point (or a start) since the last local search, so that the next one is from the best point.
    improved: std::cell::Cell<bool>,
    /// A callback raised, or the host asks to stop: no function of the caller's may run any more.
    dead: std::cell::Cell<bool>,
}

struct Function<'a> {
    run: &'a Run,
    /// The caller's local search and what it gives back.
    given: Vec<f64>,
    found: Vec<f64>,
}

impl Function<'_> {
    fn put(&mut self, a: f64, b: f64, x: &[f64]) {
        (self.given[0], self.given[1]) = (a, b);
        self.given[2..].copy_from_slice(x);
    }
}

impl Landscape for Function<'_> {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        let r = self.run;
        if r.dead.get() {
            return None;
        }
        if !r.moving.replace(false) {
            // a start: an iteration with its search from the best point follows
            r.trials.set(0);
            r.improved.set(true);
        }
        let mut y = [0.0];
        callback(0, x, 1, &mut y)?;
        Some(y[0])
    }

    fn search(&mut self, x: &[f64], fun: f64, out: &mut [f64]) -> Option<Local> {
        let from_best = self.run.improved.replace(false);
        self.put(if from_best { 1.0 } else { 2.0 }, fun, x);
        callback(2, &self.given, 1, &mut self.found)?;
        out.copy_from_slice(&self.found[2..]);
        Some(Local { evaluations: self.found[0] as u64, fun: self.found[1], success: true })
    }

    fn best(&mut self, x: &[f64], fun: f64, by: Found) -> bool {
        let context = match by {
            Found::Annealing => 0.0,
            Found::LocalSearch => 1.0,
            Found::ChainSearch => 2.0,
            Found::Restart => 3.0,
        };
        if by == Found::Annealing {
            self.run.improved.set(true);
        }
        self.put(context, fun, x);
        let mut enough = [0.0];
        if callback(3, &self.given, 1, &mut enough).is_none() {
            self.run.dead.set(true);
        }
        self.run.dead.get() || enough[0] != 0.0
    }
}

/// The caller's NumPy generator: its uniform numbers from the host, its normal ones by a function.
struct Draws<'a>(&'a Run);

impl annealing::Source for Draws<'_> {
    fn uniform(&mut self) -> f64 {
        uniform()
    }

    fn normal(&mut self) -> f64 {
        let r = self.0;
        let mut kept = r.normals.borrow_mut();
        if kept.is_empty() && !r.dead.get() {
            // the first n trials of an iteration's 2n move all coordinates, the others one
            let trial = r.trials.get();
            r.trials.set((trial + 1) % (2 * r.n));
            r.moving.set(true);
            kept.resize(if trial < r.n { 2 * r.n } else { 2 }, 0.0);
            let count = [kept.len() as f64];
            if callback(1, &count, 1, &mut kept).is_none() {
                r.dead.set(true);
                kept.clear();
            }
            kept.reverse();
        }
        // (NaN: the pack ends the run)
        kept.pop().unwrap_or(f64::NAN)
    }
}

/// Minimize over a box by dual annealing.  Arrays: its lower and upper ends, a start point or None.  Numbers: maxiter,
/// initial_temp, restart_temp_ratio, visit, accept, maxfun (negative: none), 1 for no local search.
/// Functions: the value at x; [k] standard normal numbers from the generator, k of them; the local search from
/// [1 from the best point or 2 from the chain's, the value to beat, x], for [evaluations, value, x]; a new best point
/// [0 annealing, 1 and 2 the searches, 3 a new start, its value, x], for 1 to stop.
/// Results: x, [fun, nit, nfev, status (0 maxiter, 1 maxfun, 3 stopped)].
pub const ANNEAL: Kernel = Kernel {
    name: "dual-annealing",
    what: "Dual annealing",
    // Vectors of n numbers: 4 in the pack (one of them the result), a trial's normal numbers (2n), and what goes to
    // a local search and comes back (n + 2 each): 8n + 4, and the 4 numbers of the result; 64 bytes a vector for the heap.
    // Outside the module: a function's argument and answer, 2 (n + 2) or 2n + 1 numbers, or the results, n + 4.
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 8.0 * (8.0 * n + 8.0) + 1024.0, largest: 8.0 * (2.0 * n + 2.0), results: 8.0 * (2.0 * n + 4.0) }
    },
    run: |call| {
        let [maxiter, initial_temp, restart_temp_ratio, visit, accept, maxfun, alone] = call.numbers()?;
        let (lo, hi, x0) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let options = Annealing {
            maxiter: maxiter as u64,
            initial_temp,
            restart_temp_ratio,
            visit,
            accept,
            maxfun: if maxfun < 0.0 { u64::MAX } else { maxfun as u64 },
            no_local_search: alone != 0.0,
            x0: x0.as_deref(),
        };
        let n = lo.len();
        let mut normals = zeros(2 * n).ok_or(MEMORY)?;
        normals.clear();
        let run = Run { n, normals: normals.into(), trials: 0.into(), moving: false.into(), improved: false.into(), dead: false.into() };
        let mut f = Function { run: &run, given: zeros(n + 2).ok_or(MEMORY)?, found: zeros(n + 2).ok_or(MEMORY)? };
        let m = annealing::dual_annealing(&mut f, &lo, &hi, &options, &mut Draws(&run));
        if run.dead.get() {
            return Err(STOPPED);
        }
        let m = m.map_err(code)?;
        call.give_f64s(m.x)?;
        call.give_f64s(vec![m.fun, m.nit as f64, m.nfev as f64, status(m.status)])
    },
};

/// The caller's side of basin hopping.
struct Hills {
    /// The caller takes the steps: the generator's numbers aren't used up for ours.
    steps: bool,
    tested: bool,
    /// Uniform numbers of this step still to come.
    left: std::rc::Rc<std::cell::Cell<usize>>,
    found: Vec<f64>,
    dead: bool,
}

impl Hills {
    /// None, for good, once a function raised or the host asked to stop.
    fn ask(&mut self, i: u32, x: &[f64], out: &mut [f64]) -> Option<()> {
        if !self.dead && callback(i, x, 1, out).is_none() {
            self.dead = true;
        }
        (!self.dead).then_some(())
    }
}

impl Surface for Hills {
    fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        let mut found = std::mem::take(&mut self.found);
        let done = self.ask(0, x, &mut found);
        self.found = found;
        done?;
        out.copy_from_slice(&self.found[2..]);
        Some(Local { evaluations: 0, fun: self.found[0], success: self.found[1] != 0.0 })
    }

    fn test(&mut self, _new: (&[f64], f64), _old: (&[f64], f64)) -> Test {
        let mut answer = [0.0];
        if self.tested && self.ask(1, &[0.0], &mut answer).is_none() {
            return Test::Reject;
        }
        [Test::Pass, Test::Reject, Test::Force][(answer[0] as usize).min(2)]
    }

    fn hopped(&mut self, x: &[f64], _fun: f64, accepted: bool) -> bool {
        if self.steps {
            self.left.set(x.len());
        }
        let mut enough = [0.0];
        self.ask(2, &[f64::from(accepted)], &mut enough).is_none() || enough[0] != 0.0
    }
}

struct Uniform(std::rc::Rc<std::cell::Cell<usize>>);

impl annealing::Source for Uniform {
    fn uniform(&mut self) -> f64 {
        match self.0.get() {
            0 => uniform(),
            k => {
                self.0.set(k - 1);
                0.5
            }
        }
    }

    fn normal(&mut self) -> f64 {
        f64::NAN // (basin hopping draws none)
    }
}

/// Minimize by basin hopping.  Arrays: the start.  Numbers: niter, the temperature, stepsize, interval, niter_success
/// (negative: none), target_accept_rate, stepwise_factor, 1 if the first function takes the steps itself, 1 if the second is
/// called.
/// Functions: a local minimization from x, for [value, 1 for success, x]; the caller's test of the
/// step from the last minimum to the new one (0 passes, 1 is rejected, 2 is accepted at once); after the first minimization and
/// each step [1 if it was accepted], for 1 to stop.
/// Results: [nit, failures, status (0 niter, 2 niter_success, 3 stopped)].
pub const HOP: Kernel = Kernel {
    name: "basin-hopping",
    what: "Basin hopping",
    // Vectors of n numbers: 4 in the pack, and what a minimization gives (n + 2): 5n + 2, and the 3 numbers of the
    // result; 64 bytes a vector for the heap.  Outside the module: a function's argument and answer, 2n + 2 numbers.
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 8.0 * (5.0 * n + 6.0) + 1024.0, largest: 8.0 * (n + 3.0), results: 8.0 * (2.0 * n + 4.0) }
    },
    run: |call| {
        let [niter, temperature, stepsize, interval, niter_success, target_accept_rate, stepwise_factor, steps, tested] = call.numbers()?;
        let x0 = call.f64s(0)?;
        let options = Hopping {
            niter: niter as u64,
            temperature,
            stepsize,
            interval: interval as u64,
            niter_success: (niter_success >= 0.0).then_some(niter_success as u64),
            target_accept_rate,
            stepwise_factor,
        };
        let left = std::rc::Rc::new(std::cell::Cell::new(0));
        let mut f = Hills { steps: steps != 0.0, tested: tested != 0.0, left: left.clone(), found: zeros(x0.len() + 2).ok_or(MEMORY)?, dead: false };
        let m = annealing::basin_hopping(&mut f, &x0, &options, &mut Uniform(left));
        if f.dead {
            return Err(STOPPED);
        }
        let m = m.map_err(code)?;
        call.give_f64s(vec![m.nit as f64, m.failures as f64, status(m.status)])
    },
};
