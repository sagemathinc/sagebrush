//! The logarithmic Hankel transform (engine/algo-transforms-hankel-abel), for
//! lib/_packs/transforms_hankel_abel.py.

use algohost::*;
use quad_hankel_abel::*;

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        NonFinite => own(0),
        Domain(_) => own(1),
        Length => own(2),
        TooLarge => own(3),
        NotLogarithmic => own(4),
        Singular => own(5),
    }
}

/// The length of the transforms by powers of two behind one of `n` numbers.
fn power(n: f64) -> f64 {
    let up = |x: f64| x.log2().ceil().exp2();
    if n < 1.0 || up(n) == n { n } else { up(2.0 * n) }
}

/// Bytes of a plan of the logarithmic transform for n points and of one application: the n/2 + 1 multipliers, m/2 roots, for a
/// length that is no power of two the chirp, its transform and a buffer of its size; the samples, weighted, as complex numbers, the result.
fn plan(n: f64) -> f64 {
    let m = power(n);
    let chirp = if m == n { 0.0 } else { 16.0 * n + 32.0 * m };
    8.0 * n + 16.0 + 8.0 * m + chirp + 32.0 * n
}

/// SciPy's fast Hankel transform of rows.  Array: the rows.  Numbers: rows, columns, dln, mu, offset, bias, 1 for the inverse.
/// Results: the rows' transforms, [1 if the mean was lost at a singular multiplier].
pub const FHT: Kernel = Kernel {
    name: "fht",
    what: "The fast Hankel transform",
    need: |x, _| {
        let &[rows, n, ..] = x else { return Need::default() };
        let all = 8.0 * rows * n;
        Need { work: all + plan(n), largest: all.max(16.0 * power(n)), results: all }
    },
    run: |call| {
        let [rows, n, dln, mu, offset, bias, inverse] = call.numbers()?;
        let (rows, n, inverse) = (rows as usize, n as usize, inverse != 0.0);
        let a = call.f64s(0)?;
        let p = Fftlog::without_the_mean(n, dln, mu, offset, bias, &stop).map_err(code)?;
        let mut out = Vec::with_capacity(a.len());
        for row in a.chunks_exact(n) {
            // (short rows poll nowhere else)
            if stop() {
                return Err(STOPPED);
            }
            out.extend(p.unchecked(row, inverse, &stop).map_err(code)?);
        }
        let (forward, back) = p.singular();
        call.give(Array::F64(out), &[rows, n])?;
        call.give_f64s(vec![f64::from(if inverse { back } else { forward })])
    },
};

/// The low-ringing offsets.  Arrays of one length: dln, mu, the wanted offset, bias.  Result: the offsets, NaN where one isn't finite.
pub const OFFSET: Kernel = Kernel {
    name: "fhtoffset",
    what: "The offset of a fast Hankel transform",
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 8.0 * n, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let (dln, mu, initial, bias) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let mut out = Vec::with_capacity(dln.len());
        for (((dln, mu), initial), bias) in dln.iter().zip(&mu).zip(&initial).zip(&bias) {
            if (out.len() % 1024 == 0 || *mu < -100.0) && stop() {
                return Err(STOPPED);
            }
            out.push(match low_ringing_offset(*dln, *mu, *initial, *bias) {
                Err(Error::NonFinite) => f64::NAN,
                other => other.map_err(code)?,
            });
        }
        call.give_f64s(out)
    },
};
