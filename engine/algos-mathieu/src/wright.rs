//! The Wright omega function, the Wright Bessel function and its logarithm (engine/algo-mathieu-wright), an array at a
//! time, for lib/_packs/mathieu_wright.py.  What stands here beside the calls is SciPy's convention for NaN, infinities
//! and arguments outside the domain, which the pack refuses.

use algohost::*;
use std::f64::consts::PI;
use wright::{keep_constants, log_wright_bessel, wright_bessel, wright_omega, Error};

/// What the pack holds at most beside the arrays, whatever their length.  Its constants (pi, log 2, Bernoulli
/// numbers) are below 32 kB, and its sums keep no terms.  Its balls have some thousand bits, but the exact end of one
/// can have 2^20 (engine/ball's GAP), 131 kB: both ends and what they are shifted into, 0.45 MB as counted by an allocator
/// over 70,000 calls of all sizes.  Four times that, as a freed piece need not fit the next.
const TABLES: f64 = 2097152.0;

/// How many values go between two questions to the host.  Nearly all take below 20 microseconds, but omega's, which
/// can't ask by itself, takes up to some 20 ms where it comes from balls.
const BETWEEN: usize = 8;

/// omega at any two doubles.  At an infinity it is the limit; the imaginary part of a real value is +0, as SciPy's.
fn omega(x: f64, y: f64) -> Result<(f64, f64), Error> {
    if x.is_nan() || y.is_nan() {
        return Ok((f64::NAN, f64::NAN));
    }
    if x.is_finite() && y.is_finite() {
        let (u, v) = wright_omega(x, y)?;
        return Ok((u, if y == 0.0 { 0.0 } else { v }));
    }
    if x == f64::INFINITY {
        return Ok((x, y));
    }
    // (PI, the double, is below pi and the next one above it: the values on its two sides belong to two branches)
    if y.abs() <= PI {
        return Ok((0f64.copysign(y.cos()), if y == 0.0 { 0.0 } else { 0f64.copysign(y) }));
    }
    // omega = z - log omega, whose real part grows without bound with |z|; beside the negative axis the angle tends to pi
    Ok((f64::NEG_INFINITY, if y.is_infinite() { y } else { (y.abs() - PI - 1.2246467991473532e-16).copysign(y) }))
}

/// Phi(a, b; x) or its logarithm at any three doubles.
fn phi(a: f64, b: f64, x: f64, log: bool) -> Result<f64, Error> {
    if !(a >= 0.0 && b >= 0.0 && x >= 0.0) || a.is_infinite() || b.is_infinite() {
        return Ok(f64::NAN);
    }
    if x.is_infinite() && (a > 0.0 || b > 0.0) {
        return Ok(x);
    }
    let x = if x.is_infinite() { 0.0 } else { x }; // (Phi(0, 0; x) = 0 for every x)
    if log { log_wright_bessel(a, b, x, &mut stop) } else { wright_bessel(a, b, x, &mut stop) }
}

/// An element's value, `other` where the pack refuses it, which `refused` then names, the first such.
fn value<T>(got: Result<T, Error>, i: usize, other: T, refused: &mut f64) -> Result<T, i32> {
    match got {
        Ok(v) => Ok(v),
        Err(Error::Cancelled) => Err(STOPPED),
        Err(_) => {
            if *refused < 0.0 {
                *refused = i as f64;
            }
            Ok(other)
        }
    }
}

/// omega(z).  Arrays: the real parts, and the imaginary parts or None for a real z.  Results: the same of omega (the
/// second empty for a real z), and [the index of the first element without a value, or -1].
pub const OMEGA: Kernel = Kernel {
    name: "wright-omega",
    what: "the Wright omega function",
    // The results take the arrays' places, and one array more is asked for, as in BESSEL.
    need: |_, len| {
        let (n, m) = (len.first().copied().unwrap_or(0.0), len.get(1).copied().unwrap_or(0.0));
        if m > 0.0 {
            keep_constants(); // (a real z needs none)
        }
        Need { work: 8.0 * n + TABLES, largest: 8.0 * n, results: 8.0 * (n + m) }
    },
    run: |call| {
        let [] = call.numbers()?;
        let (mut re, im) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let mut im = im.unwrap_or_default();
        if !im.is_empty() && im.len() != re.len() {
            return Err(HOST);
        }
        let mut refused = -1.0;
        for (i, x) in re.iter_mut().enumerate() {
            if i % BETWEEN == 0 && stop() {
                return Err(STOPPED);
            }
            let y = im.get(i).copied().unwrap_or(0.0);
            let (u, v) = value(omega(*x, y), i, (f64::NAN, f64::NAN), &mut refused)?;
            *x = u;
            if let Some(y) = im.get_mut(i) {
                *y = v;
            }
        }
        call.give_f64s(re)?;
        call.give_f64s(im)?;
        call.give_f64s(vec![refused])
    },
};

/// Phi(a, b; x) or its logarithm.  Arrays: a, b, x, each of n numbers or of one for all, and one at least of n.  Number: 1
/// for the logarithm.  Results: the n values, and [the index of the first element without one, or -1].
pub const BESSEL: Kernel = Kernel {
    name: "wright-bessel",
    what: "the Wright Bessel function",
    // The result takes the place of one of the arrays, so nothing of their size is made.  One array of n numbers is asked
    // for all the same.  The engine keeps some kB of constants from call to call, and then the host can't make the memory an
    // earlier call left into a longer piece (src/runtime/algos.ts, `widen`): where k arrays of the size s go into a piece of
    // the size F, what doesn't fit makes the heap grow by less than k s - F + s.  The constants are computed here, before the
    // arrays come in, to lie below that piece and not in it.
    need: |_, len| {
        keep_constants();
        let n = len.iter().copied().fold(0.0, f64::max);
        Need { work: 8.0 * n + TABLES, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [log] = call.numbers()?;
        let mut columns = [call.f64s(0)?, call.f64s(1)?, call.f64s(2)?];
        let n = columns.iter().map(Vec::len).max().unwrap_or(0);
        if columns.iter().any(|v| v.len() != n && v.len() != 1) {
            return Err(HOST);
        }
        let one = columns.each_ref().map(|v| v.len() == 1);
        let out = columns.iter().position(|v| v.len() == n).unwrap_or(0);
        let mut refused = -1.0;
        for i in 0..n {
            if i % BETWEEN == 0 && stop() {
                return Err(STOPPED);
            }
            let [a, b, x] = std::array::from_fn(|k| columns[k][if one[k] { 0 } else { i }]);
            columns[out][i] = value(phi(a, b, x, log == 1.0), i, f64::NAN, &mut refused)?;
        }
        call.give_f64s(std::mem::take(&mut columns[out]))?;
        call.give_f64s(vec![refused])
    },
};
