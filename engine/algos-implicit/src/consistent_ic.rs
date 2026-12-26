//! Consistent initial values of F(t, y, y') = 0 (engine/algo-implicit-consistent-ic), for lib/_packs/implicit_consistent_ic.py.

use algohost::*;
use implicit_consistent_ic::{consistent_until, Atol, Consistent, Error, Filled, JacFn, LocalIndex, Options, Reason};

/// Steps in a round; the rounds in a row that don't lower the residual by a tenth before the kernel gives up; and the change
/// in a round, relative, below which it stands still.
const ROUND: usize = 50;
const PATIENCE: usize = 20;
const STILL: f64 = 1e-6;

/// (y, y') near the guesses with F(t0, y, y') = 0.  Arrays: y0, y0', which of the 2 n components of (y, y') are kept
/// (uint8), the absolute tolerance of each y.  Numbers: t0, rtol, which Jacobians are known (0 none, 1 both, 2 F_y,
/// 3 F_y').  Functions, each given (y, y') in one row: F; F_y; F_y', by rows (F_y first where both are known).  Results: y, y',
/// [|F|, |F| in tolerances, steps, calls of F, rank, index (2: more than 1, 3: not known), 1 if F is not within them].
/// Errors: F is not finite at the guess; a Jacobian is not finite.
///
/// There is no limit to the number of steps: after each ROUND it goes on from where it is, for as long as the residual
/// falls.  (On random nonlinear systems some need thousands of steps, and others wander without end.  Equations that
/// contradict each other end at the least residual, where the steps are rounding.)
pub const CONSISTENT: Kernel = Kernel {
    name: "consistent-ic",
    what: "Finding consistent initial values",
    // By n^2 numbers.  A step holds the Jacobian (2) and its transpose (2) or, once that is gone, the next one (2), and at
    // deficient rank a triangle (1); a user's Jacobian is kept in two parts (2): 7.  The index test, when all that is gone, has
    // F_y and F_y' as given and scaled (4), the kernels of F_y' and its transpose (2), and S, the sizes of its terms and their
    // logarithms (3): 9.  By n: some 80 vectors of numbers, and the blocks of F_y' and their kernels, lists of up to 2 n
    // small arrays of about 100 bytes that double as they grow.
    need: |x, len| {
        let (&[.., known], &[n, ..]) = (x, len) else { return Need::default() };
        Need {
            work: 72.0 * n * n + 2000.0 * n,
            largest: 16.0 * n * n,
            results: (16.0 * n + 56.0).max(if known != 0.0 { 8.0 * n * n } else { 0.0 }),
        }
    },
    run: |call| {
        let [t0, rtol, known] = call.numbers()?;
        let (mut y, mut yp, keep, atol) = (call.f64s(0)?, call.f64s(1)?, call.u8s(2)?, call.f64s(3)?);
        let n = y.len();
        if keep.len() != 2 * n {
            return Err(HOST);
        }
        let keep: Vec<bool> = keep.iter().map(|&k| k != 0).collect();
        let filled = match known as u32 {
            1 => Filled::Both,
            2 => Filled::Fy,
            _ => Filled::Fyp,
        };
        let opt = Options { rtol, atol: Atol::Vector(atol), max_iter: ROUND, ..Options::default() };
        let mut z = vec![0.0; 2 * n];
        let mut jacobian = |_: f64, y: &[f64], yp: &[f64], fy: &mut [f64], fyp: &mut [f64]| {
            let z = [y, yp].concat();
            if filled != Filled::Fyp {
                callback(1, &z, 1, fy).ok_or(())?;
            }
            if filled != Filled::Fy {
                callback(2, &z, 1, fyp).ok_or(())?;
            }
            Ok(filled)
        };
        let (mut steps, mut calls, mut best, mut last, mut idle) = (0, 0, f64::INFINITY, f64::MAX, 0);
        let (at, failed): (Consistent, bool) = loop {
            let f = |_: f64, y: &[f64], yp: &[f64], out: &mut [f64]| {
                z[..n].copy_from_slice(y);
                z[n..].copy_from_slice(yp);
                callback(0, &z, 1, out).ok_or(())
            };
            let jac: Option<&mut JacFn<()>> = if known != 0.0 { Some(&mut jacobian) } else { None };
            match consistent_until(f, jac, t0, &y, &keep[..n], &yp, &keep[n..], &opt, &mut stop) {
                Ok(at) => break (at, false),
                Err(Error::NotConverged(why, at)) => {
                    if at.ratio < 0.9 * best {
                        (best, idle) = (at.ratio, 0);
                    } else {
                        idle += 1;
                    }
                    let still = (at.ratio - last).abs() <= STILL * last;
                    if why != Reason::Iterations || idle == PATIENCE || still {
                        break (*at, true);
                    }
                    last = at.ratio;
                    steps += at.iterations;
                    calls += at.f_evals;
                    (y, yp) = (at.y, at.yp);
                }
                Err(Error::User(()) | Error::Cancelled) => return Err(STOPPED),
                Err(Error::NonFinite) => return Err(own(0)),
                Err(Error::NonFiniteJacobian) => return Err(own(1)),
                Err(Error::Input(_)) => return Err(HOST),
            }
        };
        let index = match at.index {
            LocalIndex::Zero => 0.0,
            LocalIndex::One => 1.0,
            LocalIndex::Higher => 2.0,
            LocalIndex::NotTested => 3.0,
        };
        let (steps, calls) = (steps + at.iterations, calls + at.f_evals);
        call.give_f64s(at.y)?;
        call.give_f64s(at.yp)?;
        call.give_f64s(vec![at.resnorm, at.ratio, steps as f64, calls as f64, at.rank as f64, index, failed as u32 as f64])
    },
};
