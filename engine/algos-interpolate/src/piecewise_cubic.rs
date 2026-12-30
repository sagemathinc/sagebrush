//! Piecewise cubics (engine/algo-interpolate-piecewise-cubic), for lib/_packs/interpolate_piecewise_cubic.py.
//!
//! Coefficients are [column][piece][power], the highest power first, in powers of x - x_i, both ways.

use algohost::*;
use pwcubic::{Error, NanY, Outside, Pp, Samples, Slopes, XOrder};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        // (finite numbers, and a result or coefficient that a double can't hold)
        Error::Overflow(..) => own(0),
        // (an end step over 2^40 times its neighbour)
        Error::Spacing => own(1),
        // (a value or coefficient that isn't finite)
        Error::BadY(..) => own(2),
        Error::NotFiniteX(_) | Error::DuplicateX(_) | Error::Unsorted(_) => own(3),
        Error::TooFew | Error::Length | Error::TooLarge | Error::Degree | Error::Param => HOST,
    }
}

const fn largest(a: f64, b: f64) -> f64 {
    if a > b { a } else { b }
}

/// The curve through k columns of values.  Arrays: x, increasing; y, column after column; the queries, or None.
/// Numbers: k; the rule (0 pchip, 1 makima, 2 not-a-knot spline, 3 cubic convolution).  Result: the values at the
/// queries, column after column, beyond the ends too; without queries the coefficients.
pub const CURVE: Kernel = Kernel {
    name: "pwcubic",
    what: "Piecewise cubic interpolation",
    // n points.  The samples 8 (n + nk); the slopes 8 nk, and their exponents, a list of 4-byte numbers that doubles,
    // 12 nk; for each of the two arithmetics the steps, and for a spline the elimination (two numbers a step), and for
    // the one in use the secants, and for a spline the solution: numbers of 8 and 16 bytes (40 n in all), or for a
    // spline 16 and 24 (168 n).  The curve: breaks and scales 16 n, coefficients 32 nk, the pieces' right ends 8 nk, and
    // what continues it 96 k.  The last points of a spline once more and the blocks of queries: 40,000.
    need: |x, len| {
        let (&[k, rule], &[n, _, q]) = (x, len) else { return Need::default() };
        let (steps, values) = (if rule == 2.0 { 168.0 } else { 40.0 }, 8.0 * q * k);
        Need {
            work: (24.0 + steps) * n + 68.0 * n * k + 96.0 * k + values + 40_000.0,
            largest: largest(largest(32.0 * n * k, 48.0 * n), values),
            results: if q > 0.0 { values } else { 32.0 * n * k },
        }
    },
    run: |call| {
        let [k, rule] = call.numbers()?;
        let rule = match rule as u32 {
            0 => Slopes::Pchip,
            1 => Slopes::Makima,
            2 => Slopes::Spline,
            3 => Slopes::Convolution,
            _ => return Err(HOST),
        };
        let (x, y, queries) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let samples = Samples::new(&x, &y, k as usize, XOrder::Strict, &stop).map_err(code)?;
        drop((x, y));
        let curve = Pp::interpolate(&samples, &rule, NanY::Error, &stop).map_err(code)?;
        drop(samples);
        call.give_f64s(match queries {
            Some(q) => curve.eval(&q, 0, Outside::Extrapolate, &stop),
            None => curve.into_coefs(&stop),
        }.map_err(code)?)
    },
};

/// The curve of arrays 0 (breaks, increasing) and 1 (coefficients).
fn given(call: &mut Call, degree: f64, k: f64) -> Result<Pp, i32> {
    let (x, c) = (call.f64s(0)?, call.f64s(1)?);
    Pp::from_coefs(&x, &c, degree as usize, k as usize, &stop).map_err(code)
}

/// What `given` makes, for n breaks and c coefficients in k columns: them, scales, the pieces' right ends (8 nk), and
/// the end pieces once more, in lists that double.
fn held(n: f64, c: f64, degree: f64, k: f64) -> f64 {
    16.0 * n + 8.0 * c + 8.0 * n * k + 48.0 * (degree + 2.0) * k + 4096.0
}

/// The integral of each column from a to b, the end pieces continued.  Arrays: breaks, coefficients.  Numbers: degree
/// (at most 16), columns, a, b.  Result: a number for each column.
pub const INTEGRAL: Kernel = Kernel {
    name: "pwcubic-integral",
    what: "Integrating a piecewise polynomial",
    need: |x, len| {
        let (&[degree, k, ..], &[n, c]) = (x, len) else { return Need::default() };
        Need { work: held(n, c, degree, k) + 8.0 * k, largest: 8.0 * c, results: 8.0 * k }
    },
    run: |call| {
        let [degree, k, a, b] = call.numbers()?;
        let curve = given(call, degree, k)?;
        let sums = curve.integrate(a, b, Outside::Extrapolate, &stop).map_err(code)?;
        call.give_f64s(sums)
    },
};

/// The antiderivative that is 0 at the first break: its value at the start of each piece, column after column.
/// Arrays: breaks, coefficients.  Numbers: degree (at most 15), columns.
pub const SUMS: Kernel = Kernel {
    name: "pwcubic-sums",
    what: "The antiderivative of a piecewise polynomial",
    // (the curve, the antiderivative, a coefficient more for each piece, and the result)
    need: |x, len| {
        let (&[degree, k], &[n, c]) = (x, len) else { return Need::default() };
        let more = c + n * k;
        Need { work: held(n, c, degree, k) + held(n, more, degree + 1.0, k) + 8.0 * n * k, largest: 8.0 * more, results: 8.0 * n * k }
    },
    run: |call| {
        let [degree, k] = call.numbers()?;
        let sums = given(call, degree, k)?.antiderivative(&stop).map_err(code)?;
        let (w, pieces) = (sums.degree() + 1, (sums.breaks().len() - 1) * sums.columns());
        let c = sums.into_coefs(&stop).map_err(code)?;
        let mut out = Vec::with_capacity(pieces);
        out.extend(c.iter().skip(w - 1).step_by(w));
        call.give_f64s(out)
    },
};
