//! Adaptive Gauss-Kronrod quadrature (engine/algo-quadrature-adaptive-gk), for lib/_packs/quadrature_adaptive_gk.py.

use algohost::*;
use quad_adaptive_gk::{quad_rows, Error, Options};

fn code(e: Error<()>) -> i32 {
    match e {
        // (f raised, or Stop came while it ran)
        Error::Cancelled | Error::Integrand(()) => STOPPED,
        Error::Memory => MEMORY,
        Error::Tolerance => own(0),
        Error::BadLimit => own(1),
        Error::Bound => own(2),
        Error::Point => own(3),
        Error::PointsWithInfinity => own(4),
        Error::TooManyPoints => own(5),
    }
}

/// The integral of the caller's function from a to b, either infinite or not.  Arrays: the points to cut at first, or
/// None; the values of the function that are known already, a row for each rule from the first on, and the first and the
/// last node of each of these rules.  Numbers: a, b, epsabs, epsrel, the most subintervals, 1 for the lists too.  Function: the values at the nodes
/// of a rule, a row of 21, 15 or 30.  Results: [value, abserr, neval, QUADPACK's ier, subintervals]; then the
/// subintervals' left ends, right ends, integrals, errors and order (from 0), and with points their levels
/// and which first pieces had their error replaced.
pub const QUAD: Kernel = Kernel {
    name: "adaptive-gk",
    what: "Numerical integration",
    // A vector of n entries, pushed one by one, has had blocks of 4, 8, 16 ... entries, the last below 2 n: less than
    // 4 n + 8 in all, even if no freed block is used again.  For each subinterval there are five doubles (ends, value,
    // error, integral of |f|) and a u32 (order), with points one more (level).  At the end the order is copied (as usize).
    // With p points: two lists of p + 2 doubles at most, and a flag for each of the p + 1 first pieces.
    need: |x, len| {
        let (&[_, _, _, _, limit, lists], &[p, ..]) = (x, len) else { return Need::default() };
        let entry = if p > 0.0 { 48.0 } else { 44.0 };
        Need {
            work: entry * (4.0 * limit + 8.0) + 4.0 * limit + 16.0 * (p + 2.0) + 4.0 * p + 12.0 + 40.0,
            largest: 8.0 * (2.0 * limit).max(4.0).max(p + 2.0),
            results: 40.0 + if lists == 1.0 { (entry - 8.0) * limit + p + 1.0 } else { 0.0 },
        }
    },
    run: |call| {
        let [a, b, epsabs, epsrel, limit, lists] = call.numbers()?;
        let points = call.f64s_or_none(0)?;
        let (known, ends) = (call.f64s(1)?, call.f64s(2)?);
        let mut rule = 0;
        let f = |x: &[f64], y: &mut [f64]| {
            let n = x.len();
            // (another course of the run would ask for other nodes: then the function is asked)
            if ends.get(2 * rule) == Some(&x[0]) && ends.get(2 * rule + 1) == Some(&x[n - 1]) {
                if let Some(row) = known.get(rule * n..(rule + 1) * n) {
                    y.copy_from_slice(row);
                    rule += 1;
                    return Ok(());
                }
            }
            callback(0, x, 1, y).ok_or(())
        };
        // (a limit that isn't a count, or beyond usize, becomes one that `quad_rows` refuses)
        let r = quad_rows(f, a, b, points.as_deref(), &Options { epsabs, epsrel, limit: limit as usize }, &stop).map_err(code)?;
        let last = r.last();
        call.give_f64s(vec![r.value, r.abserr, r.neval as f64, r.status.code() as f64, last as f64])?;
        if lists == 1.0 {
            for list in [r.alist, r.blist, r.rlist, r.elist] {
                call.give_f64s(list)?;
            }
            call.give_u32s(r.iord)?;
            if points.is_some() {
                call.give(Array::U32(r.level), &[last])?;
                let first = r.ndin.len();
                call.give(Array::U8(r.ndin.into_iter().map(u8::from).collect()), &[first])?;
            }
        }
        Ok(())
    },
};
