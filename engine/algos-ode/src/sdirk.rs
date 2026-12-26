//! Stiff systems M y' = f(t, y) by TR-BDF2 and two ESDIRK pairs (engine/algo-ode-sdirk), for lib/_packs/ode_sdirk.py.

use algohost::*;
use ode_sdirk::{solve, Error, Options, Output, Pair, Problem, Status, Step, Tol};

fn code(e: Error) -> i32 {
    match e {
        Error::Size => own(0),
        Error::NotFinite => own(1),
        Error::Times => own(2),
        Error::Tolerance => own(3),
        Error::Options => own(4),
    }
}

/// Solve from t0 to tf.  Arrays: y0, atol (n numbers), M (n by n) or None.  Numbers: n, the pair (0 TR-BDF2, 1 ESDIRK 4(3),
/// 2 ESDIRK 5(4)), t0, tf, rtol, the most the first step may be and the most any may be (NaN: the method's own), 1 if
/// there is a Jacobian.  Functions, each with one row: f of t and y; the Jacobian of t and y, n by n; after each step, with
/// its ends, y at its end and the interpolant's coefficients (engine/algo-ode-sdirk, `Step`), 1 to end there.  Result:
/// [how it ended (0 at tf, 1 the step too small, 2 the same for numbers that aren't finite, 3 the Jacobian not finite, 4 y0
/// off the algebraic equations, 5 index 2 or more, 6 ended by the third function), the time reached, steps, failed error
/// tests, failed iterations, calls of f, Jacobians, factorizations, solves].
pub const SOLVE: Kernel = Kernel {
    name: "sdirk",
    what: "Solving a stiff system",
    // In numbers of 8 bytes.  Always: J and the factors, 2 n^2.  At the start with M: its factors, n^2, given back if M is
    // singular; then `judge` has a copy of M, the two bases of the null spaces (d by n each) and T (d by d), d <= n, so 4 n^2
    // at most.  Vectors of n: the stages' k, M k and z (s <= 7 each, 21), 13 of the stepper, 5 of a piece of the interpolant,
    // 4 of a Jacobian by differences, 3 of the test for rounding, 6 of the start, 10 of `judge`, and what the functions are
    // given (1, and 6 for a step): 69, here 80 with what lies between them.  Nothing grows with the steps.
    need: |x, len| {
        let (&[n, ..], &[_, _, mass, ..]) = (x, len) else { return Need::default() };
        let squares = if mass > 0.0 { 6.0 } else { 2.0 };
        Need { work: 8.0 * n * (squares * n + 80.0) + 16384.0, largest: 8.0 * n * n.max(8.0), results: 8.0 * (6.0 * n + 16.0) }
    },
    run: |call| {
        let [n, pair, t0, tf, rtol, first, most, jacobian] = call.numbers()?;
        let (y0, atol, mass) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let n = n as usize;
        if y0.len() != n {
            return Err(HOST);
        }
        let given = |x: f64| (!x.is_nan()).then_some(x);
        let options = Options {
            pair: *[Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54].get(pair as usize).ok_or(HOST)?,
            rtol: Tol::Scalar(rtol),
            atol: Tol::Vector(atol),
            first_limit: given(first),
            max_step: given(most),
            ..Options::default()
        };
        // a function that raised, or Stop during it
        let ask = |i: u32| {
            let mut row = Vec::with_capacity(n + 1);
            move |t: f64, y: &[f64], out: &mut [f64]| {
                row.clear();
                row.push(t);
                row.extend_from_slice(y);
                callback(i, &row, 1, out).ok_or(())
            }
        };
        let mut problem: Problem<()> = Problem::new(ask(0));
        if jacobian != 0.0 {
            problem.jacobian = Some(Box::new(ask(1)));
        }
        problem.mass = mass;
        problem.cancel = Box::new(stop);
        let mut row = Vec::with_capacity(6 * n + 2);
        problem.watch = Some(Box::new(move |s: &Step| {
            row.clear();
            row.extend_from_slice(&[s.start, s.end]);
            row.extend_from_slice(s.y);
            row.extend_from_slice(s.piece);
            let mut enough = [0.0];
            callback(2, &row, 1, &mut enough).ok_or(())?;
            Ok(enough[0] != 0.0)
        }));
        let s = solve(&mut problem, &y0, &Output::Steps(t0, tf), &options).map_err(code)?;
        let how = match s.status {
            Status::Done => 0,
            Status::StepTooSmall => 1,
            Status::NonFinite => 2,
            Status::JacobianNotFinite => 3,
            Status::Inconsistent => 4,
            Status::HigherIndex => 5,
            Status::Ended => 6,
            Status::User(()) | Status::Cancelled => return Err(STOPPED),
            Status::MaxSteps | Status::Iteration => return Err(HOST),
        };
        let c = s.stats;
        let counts = [how, c.steps, c.rejected, c.newton_failures, c.f_calls, c.jacobians, c.factorizations, c.solves];
        let mut out = counts.map(|x| x as f64).to_vec();
        out.insert(1, s.reached);
        call.give_f64s(out)
    },
};
