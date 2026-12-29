//! Adams PECE of variable order and step (engine/algo-ode-adams-pece), for lib/_packs/ode_adams_pece.py.

use algohost::*;
use ode_adams_pece::{Error, Integrator, Norm, Options, Progress, Stop, Tol};

fn go_on() -> Result<(), i32> {
    if stop() { Err(STOPPED) } else { Ok(()) }
}

/// y' = f(t, y) from t0 to tf.  Arrays: y0, the absolute tolerances.  Numbers: t0, tf, the relative tolerance, 1 for the
/// 2-norm of all unknowns together, the first step's upper bound and the largest step (NaN: none given, a tenth of the
/// interval), 1 if the steps' polynomials may be asked for.  Functions: f at [t, y], n numbers; and after each step, and
/// once at the start with both times t0, what is done with [the step's start, its end, y there], and the time after which
/// a step has to bring its polynomial too (NaN: stop here).  That is for each unknown the coefficients of
/// 1, s, s^2, ... with s from 0 to 1 over the step, the unknowns one after another.  The kernel keeps no output.
/// Result: [status, steps, rejected, not finite], the status 0 at tf, 1 stopped by the second function, 2 the step too
/// small, 3 the same with values that aren't finite, 4 f not finite at t0, 5 an unknown with tolerance 0 changes.
pub const SOLVE: Kernel = Kernel {
    name: "adams_pece",
    what: "ode113",
    // In numbers of 8 bytes, for n unknowns.  The integrator (step.rs, `Stepper`): ten arrays of n, a copy of the
    // tolerances, 14 differences and 13 of their sums, 38 n; [t, y] for f, n + 1; the message of a step, 2 + n, and with
    // its polynomial, 15 coefficients at most, 2 + 16 n; the polynomial itself (formula.rs, `Piece`): 13 differences,
    // y at both ends and `miss`, 16 n.  A step's few times and the result are in the constant.
    need: |x, len| {
        let (&[.., pieces], &[n, _]) = (x, len) else { return Need::default() };
        let message = if pieces != 0.0 { 16.0 * n + 2.0 } else { n + 2.0 };
        Need {
            work: 8.0 * (39.0 * n + message + if pieces != 0.0 { 16.0 * n } else { 0.0 }) + 4096.0,
            largest: 8.0 * (14.0 * n).max(message),
            results: 8.0 * message + 32.0,
        }
    },
    run: |call| {
        let [t0, tf, rtol, whole, first, most, pieces] = call.numbers()?;
        let (y0, atol) = (call.f64s(0)?, call.f64s(1)?);
        let n = y0.len();
        let given = |x: f64| (!x.is_nan()).then_some(x);
        let options = Options {
            rtol,
            atol: Tol::Vector(atol),
            norm: if whole != 0.0 { Norm::Whole } else { Norm::Max },
            first_step: given(first),
            max_step: given(most),
            ..Options::default()
        };
        let mut point = vec![0.0; n + 1];
        let mut f = |t: f64, y: &[f64], out: &mut [f64]| {
            point[0] = t;
            point[1..].copy_from_slice(y);
            callback(0, &point, 1, out).ok_or(STOPPED)
        };
        let mut g = match Integrator::new(&mut f, t0, tf, &y0, &options) {
            Ok(g) => g,
            Err(Error::User(code)) => return Err(code),
            Err(Error::Input(ode_adams_pece::BadInput::Value)) => return Err(own(0)),
            Err(Error::StartNotFinite) => return call.give_f64s(vec![4.0, 0.0, 0.0, 0.0]),
            Err(_) => return Err(HOST),
        };
        drop((y0, options));
        let mut message = vec![0.0; 2 + n + if pieces != 0.0 { 15 * n } else { 0 }];
        // (the time from which on polynomials are wanted)
        let mut wanted = [0.0];
        let (mut from, mut size) = (t0, 2 + n);
        let status = loop {
            (message[0], message[1]) = (from, g.t());
            message[2..2 + n].copy_from_slice(g.y());
            callback(1, &message[..size], 1, &mut wanted).ok_or(STOPPED)?;
            if wanted[0].is_nan() {
                break 1.0;
            }
            from = g.t();
            match g.step_or_stop(&mut f, go_on)? {
                Progress::Step(_) => {}
                Progress::AtEnd => break 0.0,
                Progress::Stopped(Stop::NotFinite) => break 3.0,
                Progress::Stopped(Stop::ZeroWeight) => break 5.0,
                Progress::Stopped(_) => break 2.0,
            }
            size = 2 + n;
            let past = if tf > t0 { g.t() > wanted[0] } else { g.t() < wanted[0] };
            if past && pieces != 0.0 {
                let p = g.piece().ok_or(HOST)?;
                size += n * p.terms();
                p.powers_into(&mut message[2 + n..size], go_on)?;
            }
        };
        let s = g.stats();
        call.give_f64s(vec![status, s.steps as f64, s.rejected as f64, s.failed as f64])
    },
};
