//! Integrals with a weight (engine/algo-transforms-oscillatory-weighted), for lib/_packs/transforms_oscillatory_weighted.py.

use algohost::*;
use quad_oscillatory_weighted::{qawc, qawf, qawo, qaws, Error, FourierOptions, Log, Options, Ray, Trig};

fn code(e: Error<()>) -> i32 {
    match e {
        // (the caller's function raised, or Stop came while it ran)
        Error::Cancelled | Error::Integrand(()) => STOPPED,
        Error::Memory => MEMORY,
        Error::Tolerance => own(0),
        Error::BadLimit => own(1),
        Error::Bound => own(2),
        Error::Omega => own(3),
        Error::Pole => own(4),
        Error::Exponent => own(5),
    }
}

/// The caller's function at one point.
fn integrand(x: f64) -> Result<f64, ()> {
    let mut y = [0.0];
    callback(0, &[x], 1, &mut y).ok_or(())?;
    Ok(y[0])
}

/// The lists of one run with at most `limit` subintervals, in bytes.  For each subinterval: five lists of doubles (ends,
/// integral, error, the integral of |f|), its level and its rank (4 bytes each), 48 bytes.  They grow by doubling, so
/// they have room for up to twice as many, and the pieces they grew out of can add up to as much again.  The ranks are
/// copied once at the end (4 bytes).  A list has room for 4 numbers at least.
fn lists(limit: f64) -> f64 {
    196.0 * limit.max(4.0)
}

/// What doesn't depend on the limits: the moments of up to 60 levels (the phase is at most 2^60 and halves at each), 216
/// bytes each, in a list that doubles, and copied twice at the end; the up to 1,030 pieces of a long first cycle; the
/// numbers of the result.
const FIXED: f64 = 98304.0;

/// f(x) times a weight over [a, b], a < b, both finite.  Numbers: the weight (0 cos(u x), 1 sin(u x), 2 1/(x - u), 3 to 6
/// (x - a)^u (b - x)^v, times 3 nothing, 4 log(x - a), 5 log(b - x), 6 both), a, b, u, v, epsabs, epsrel, 1 for all results,
/// limit.
/// Function: f at a point.  Results: [integral, error, evaluations, status (QUADPACK's ier)], and if all are wanted the subintervals' lower
/// ends, upper ends, integrals and errors, their order by errors (from 0) and levels (uint32; none for weights 2 to 6), and the
/// 25 moments of each level, a row each.
pub const FINITE: Kernel = Kernel {
    name: "oscillatory-weighted",
    what: "An integral with a weight",
    need: |x, _| {
        let &[.., limit] = x else { return Need::default() };
        Need { work: lists(limit) + FIXED, largest: 16.0 * limit.max(4.0) + FIXED, results: 40.0 * limit + FIXED }
    },
    run: |call| {
        let [weight, a, b, u, v, epsabs, epsrel, all, limit] = call.numbers()?;
        let o = Options { epsabs, epsrel, limit: limit as usize };
        let r = match weight as u32 {
            0 => qawo(integrand, a, b, u, Trig::Cos, &o, &stop),
            1 => qawo(integrand, a, b, u, Trig::Sin, &o, &stop),
            2 => qawc(integrand, a, b, u, &o, &stop),
            w => {
                let log = *[Log::None, Log::Lower, Log::Upper, Log::Both].get(w as usize - 3).ok_or(HOST)?;
                qaws(integrand, a, b, u, v, log, &o, &stop)
            }
        }
        .map_err(code)?;
        call.give_f64s(vec![r.value, r.abserr, r.neval as f64, f64::from(r.status.code())])?;
        if all == 0.0 {
            return Ok(());
        }
        for list in [r.alist, r.blist, r.rlist, r.elist] {
            call.give_f64s(list)?;
        }
        call.give_u32s(r.iord)?;
        let levels = r.level.len();
        call.give(Array::U32(r.level), &[levels])?;
        let rows = r.moments.len();
        call.give(Array::F64(r.moments.concat()), &[rows, 25])
    },
};

/// f(x) cos(omega x) or f(x) sin(omega x) over an infinite range.  Numbers: 1 for sin, 1 for a range from minus infinity,
/// its finite end, omega, epsabs, the limit of subintervals in a cycle, that of cycles.  Function: f at a point.
/// Results: [integral, error, evaluations, status], and each cycle's integral, error and status (uint32).
pub const FOURIER: Kernel = Kernel {
    name: "oscillatory-weighted-fourier",
    what: "A Fourier integral",
    // (a cycle's lists are gone before the next one's.  For each cycle three doubles and a byte, in lists that double, like
    // those they grew out of; the statuses as numbers, twice.  The places where a first cycle is cut: 8 bytes for each of twice
    // `limit` and 1,100; and 4,096 values of f in a cycle with their places, 65,536 bytes)
    need: |x, _| {
        let &[.., limit, cycles] = x else { return Need::default() };
        let cycles = cycles.max(8.0);
        Need { work: lists(limit) + 16.0 * limit + 104.0 * cycles + FIXED + 81920.0, largest: 16.0 * limit.max(cycles) + FIXED, results: 20.0 * cycles + FIXED }
    },
    run: |call| {
        let [sine, below, end, omega, epsabs, limit, limlst] = call.numbers()?;
        let range = if below != 0.0 { Ray::Below(end) } else { Ray::Above(end) };
        let trig = if sine != 0.0 { Trig::Sin } else { Trig::Cos };
        let o = FourierOptions { epsabs, limit: limit as usize, limlst: limlst as usize };
        let r = qawf(integrand, range, omega, trig, &o, &stop).map_err(code)?;
        call.give_f64s(vec![r.value, r.abserr, r.neval as f64, f64::from(r.status.code())])?;
        call.give_f64s(r.rslst)?;
        call.give_f64s(r.erlst)?;
        call.give_u32s(r.ierlst.iter().map(|s| s.code() as usize).collect())
    },
};
