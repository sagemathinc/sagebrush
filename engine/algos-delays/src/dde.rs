//! Delay differential equations with constant lags (engine/algo-delays-dde), for lib/_packs/delays_dde.py.

use algohost::*;
use nu_ode_dde::{Break, Error, Events, History, Norm, Options, Parts, Problem, Rhs, Solution, Stats, Status};

/// Numbers a step and an event take while they are kept and when they are given back (nu_ode_dde::Options::pause).
fn sizes(n: f64) -> (f64, f64) {
    (4.0 * n + 3.0, 2.0 * n + 19.0)
}

fn pairs(v: Option<Vec<f64>>) -> Vec<Break> {
    v.unwrap_or_default().chunks_exact(2).map(|p| Break { t: p[0], order: p[1] as u8 }).collect()
}

/// A run, or a part of it: it pauses when it has filled the room it was given, and the next call goes on from what this
/// one gives back, so that a run may be of any length and yet each call says before what it needs.
/// Arrays: 0 the lags, 1 the absolute tolerances, 2 to 7 a solution to continue or go on with, or None (as the results
/// 0 to 5 give it), 8 y(t0) if it isn't the history's, or None, 9 the history if it is constant, or None, 10 known jumps
/// (time and order, in pairs) or None, 11 for each event function 1 if its zero ends the run, 12 its direction.
/// Numbers: n, t0, tf, rtol, the norm (0 largest, 1 Euclidean), the largest and the first step (NaN: not given), the
/// room in numbers, the most breaks, the two starts (result 6), the counters (result 7 from its second on), 1 if function 3 is called.
/// Functions: f of a row t, y, y at each lag; the history of t; the event functions, of a row as f's; after a step, of a row t, y: not 0 to stop.
/// Results: 0 to 5 the solution's steps (times, values), events, breaks, start and where it was; 6 its two starts; 7 the status and the counters.
pub const SOLVE: Kernel = Kernel {
    name: "dde",
    what: "A delay differential equation",
    // In numbers of 8 bytes, with m lags, e event functions, s = 4n + 3 numbers a step, v = 2n + 19 an event, L breaks at most:
    // - steps: a new array for the old and the new ones, s (old + room + 1 step), beside the one given, which `need` counts apart.
    //   All of the room is set aside for steps at once, so events, if any, take it a second time.
    // - events: v each, as the pack counts them: y in an allocation of its own (n + 2), its row (5, three times while the
    //   list grows), and the numbers given back (n + 2).  The old ones the same; the room may be exceeded by 4 e.
    // - breaks, first call: a point has 3 numbers.  L and the seeds are kept, and at most B + m new ones come together, B being L
    //   but from 2^10 to 2^20 (src/tree.rs `batch`): the list (three times while it grows, or twice with a sorted copy), those a
    //   round starts from (2 L, for it grows too), and the new ones (2 (B + m)): 5 * 3 for each.
    // - breaks, any call, after those are gone: as given (2), their times (3 while they grow), the pieces (6), and given back (6):
    //   not all at once, 12.
    // - the state: 40 n + 2 n m and 12 e + 10 m numbers, and a row for f.
    need: |x, len| {
        let (&[n, _, _, _, _, _, _, room, most, ..], &[m, atol, t, d, events, breaks, tail, rest, y0, history, jumps, e, _]) = (x, len) else { return Need::default() };
        let (step, event) = sizes(n);
        let new = room + step + if e > 0.0 { room + 4.0 * e * event } else { 0.0 };
        let seeds = breaks + jumps + 1.0;
        let found = if rest > 0.0 { breaks } else { most + seeds };
        let batch = most.clamp(1024.0, 1048576.0) + m;
        let making = if rest > 0.0 { 0.0 } else { 15.0 * (most + seeds + batch) };
        let state = 40.0 * n + 2.0 * n * m + 12.0 * e + 10.0 * m + 3.0 * (atol + tail + rest + y0 + history + jumps) + 256.0;
        let row = 1.0 + n + n * m;
        let (old, kept) = (events / (n + 2.0) * event, t + d);
        Need {
            work: 8.0 * (2.0 * kept + old + new + making.max(12.0 * found) + state + 2.0 * row),
            largest: 8.0 * (d + new).max(if rest > 0.0 { 0.0 } else { 6.0 * (most + seeds + batch) }).max(row).max(events + new),
            results: 8.0 * (kept + events + new + 2.0 * found + state).max(row + n),
        }
    },
    run: |call| {
        let [n, t0, tf, rtol, norm, max_step, initial_step, room, max_breaks, root, phi_end, steps, rejected, failed, sweeps, f_calls, g_calls, history_calls, raised, watched] =
            call.numbers()?;
        let n = n as usize;
        let given = |x: f64| (!x.is_nan()).then_some(x);
        let (lags, atol) = (call.f64s(0)?, call.f64s(1)?);
        let (t, d) = (call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        let (found, breaks, tail, rest) = (call.f64s_or_none(4)?, call.f64s_or_none(5)?, call.f64s_or_none(6)?, call.f64s_or_none(7)?);
        let (y0, constant, jumps) = (call.f64s_or_none(8)?, call.f64s_or_none(9)?, pairs(call.f64s_or_none(10)?));
        let terminal: Vec<bool> = call.f64s_or_none(11)?.unwrap_or_default().iter().map(|&x| x != 0.0).collect();
        let direction: Vec<i8> = call.f64s_or_none(12)?.unwrap_or_default().iter().map(|&x| x as i8).collect();
        let prior = match t {
            None => None,
            Some(t) => {
                let [steps, rejected, failed, sweeps, f_calls, g_calls, history_calls] =
                    [steps, rejected, failed, sweeps, f_calls, g_calls, history_calls].map(|x| x as usize);
                let stats = Stats { steps, rejected, failed, sweeps, f_calls, g_calls, history_calls, rtol_raised: raised != 0.0 };
                let parts = Parts {
                    t,
                    d: d.unwrap_or_default(),
                    events: found.unwrap_or_default(),
                    breaks: breaks.unwrap_or_default(),
                    tail: tail.unwrap_or_default(),
                    rest: rest.unwrap_or_default(),
                    start: [root, phi_end],
                    stats,
                };
                Some(Solution::from_parts(n, terminal.len(), parts).ok_or(HOST)?)
            }
        };
        let options = Options {
            rtol,
            atol,
            norm: if norm == 1.0 { Norm::Two } else { Norm::Max },
            max_step: given(max_step),
            initial_step: given(initial_step),
            y0,
            jumps,
            max_breaks: max_breaks as usize,
            pause: room as usize,
            ..Options::default()
        };
        // (the caller's functions get one row; an exception of theirs is Err(()))
        let size = 1 + n * (1 + lags.len());
        let asks = |function: u32| {
            let mut row = vec![0.0; size];
            move |t: f64, y: &[f64], z: &[f64], out: &mut [f64]| -> Result<(), ()> {
                row[0] = t;
                row[1..1 + y.len()].copy_from_slice(y);
                row[1 + y.len()..].copy_from_slice(z);
                callback(function, &row, 1, out).ok_or(())
            }
        };
        let (mut f, mut g) = (asks(0), asks(2));
        let mut phi = |t: f64, y: &mut [f64]| callback(1, &[t], 1, y).ok_or(());
        let mut after = vec![0.0; 1 + n];
        let mut on_step = |t: f64, y: &[f64]| {
            let mut enough = [0.0];
            after[0] = t;
            after[1..].copy_from_slice(y);
            callback(3, &after, 1, &mut enough).ok_or(()).map(|()| enough[0] == 0.0)
        };
        let history = match &constant {
            Some(y) => History::Constant(y),
            None => History::Function(&mut phi),
        };
        let mut problem = Problem::new(n, &lags, history, t0, tf);
        problem.prior = prior;
        if !terminal.is_empty() {
            problem.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &terminal, direction: &direction });
        }
        if watched != 0.0 {
            problem.on_step = Some(&mut on_step);
        }
        let mut cancel = stop;
        problem.stop = Some(&mut cancel);
        let s = nu_ode_dde::solve(Rhs::Lagged(&mut f), problem, &options).map_err(|e| match e {
            Error::User(()) | Error::Cancelled => STOPPED,
            Error::TooManyBreaks => own(0),
            Error::Input(_) | Error::Future { .. } => own(1),
        })?;
        let status = match s.status {
            Status::Done => 0.0,
            Status::TerminalEvent => 1.0,
            Status::Stopped => 2.0,
            Status::StepTooSmall => 3.0,
            Status::NonFinite => 4.0,
            Status::NonFiniteEvent => 5.0,
            Status::Paused => 6.0,
            // (no bounds are given for these)
            Status::MaxSteps | Status::MemoryLimit => return Err(HOST),
        };
        let p = s.into_parts();
        let c = p.stats;
        call.give_f64s(p.t)?;
        call.give_f64s(p.d)?;
        call.give_f64s(p.events)?;
        call.give_f64s(p.breaks)?;
        call.give_f64s(p.tail)?;
        call.give_f64s(p.rest)?;
        call.give_f64s(p.start.to_vec())?;
        let counts = [c.steps, c.rejected, c.failed, c.sweeps, c.f_calls, c.g_calls, c.history_calls, c.rtol_raised as usize];
        call.give_f64s([status].into_iter().chain(counts.map(|c| c as f64)).collect())
    },
};
