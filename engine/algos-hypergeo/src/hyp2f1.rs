//! Gauss's hypergeometric function (engine/algo-hypergeo-hyp2f1), for lib/_packs/hypergeo_hyp2f1.py.

use algohost::*;
use spf_hyp2f1::{as_scipy, one_pass, Options, Status};

/// How an element ended: with its value, without one that more work could give, and without one that this pass was too short for.
const DONE: u8 = 0;
const NEVER: u8 = 1;
const LATER: u8 = 2;

/// What SciPy decides before it computes, where a parameter is infinite (the pack has no limit there): 1 where every term but
/// the first has a factor 0 or a polynomial's is divided by an infinite c, infinity where the series meets a pole of c before a or b ends it.
fn settled(a: f64, b: f64, c: f64, z: (f64, f64)) -> Option<f64> {
    if [a, b, c].iter().all(|x| x.is_finite()) || [a, b, c, z.0, z.1].iter().any(|x| x.is_nan()) {
        return None;
    }
    let whole = |x: f64| x <= 0.0 && x.is_finite() && x.fract() == 0.0;
    let ends = |x: f64| (whole(x) || x == f64::NEG_INFINITY) && (x >= c || c.is_infinite());
    let polynomial = a.is_finite() && b.is_finite() && z.0.is_finite() && z.1.is_finite() && (ends(a) || ends(b));
    if a == 0.0 || b == 0.0 || (z == (0.0, 0.0) && c != 0.0) || (c.is_infinite() && polynomial) {
        Some(1.0)
    } else if (whole(c) || c == f64::NEG_INFINITY) && !ends(a) && !ends(b) && z != (0.0, 0.0) {
        Some(f64::INFINITY)
    } else {
        None
    }
}

/// F(a, b; c; z) with SciPy's conventions, row by row.  Arrays (float64, of one length): a, b, c, Re z, and Im z or None for a
/// real z.  Number: the pass (`Options::pass`: each may do 8 times as much as the one before; the caller repeats the rows that
/// say LATER with the next).  Results: the real parts, the imaginary parts (none for a real z) and how each row ended.
pub const HYP2F1: Kernel = Kernel {
    name: "hyp2f1",
    what: "Gauss's hypergeometric function",
    // Per row its results, 17 bytes.  Beside them only what one row needs at a time:
    // - numbers of p bits, p at most the pass's.  The Taylor step has the most: 14 complex ones for all terms and 10 within
    //   a term, 48 real ones; a product takes 32 times its length for a moment, a quotient 22 times (measured with
    //   engine/bigint, 2^17 to 2^24 bits).  Together 80 p/8 (measured at 2^20 bits: 45), twice that for the holes between
    //   arrays that grow and shrink.
    // - the gamma function's Bernoulli numbers, up to 2 k = 800 of them, exact: under 1 MB, kept; pi and log 2.
    // - the exact sum of a polynomial of degree at most 300: its numerator and denominator gain at most 3 and 2 factors of
    //   2100 bits a term, 250 kB at the end, and their products 32 times that: 8 MB.
    need: |numbers, len| {
        let (&[_, pass], &[n, ..]) = (numbers, len) else { return Need::default() };
        let p = Options::pass(pass as u32).max_bits as f64 / 8.0;
        Need { work: 17.0 * n + 160.0 * p + 12e6, largest: (8.0 * n).max(32.0 * p).max(8e6), results: 17.0 * n }
    },
    run: |call| {
        let [real, pass] = call.numbers()?;
        let (a, b, c, x) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let (real, y) = (real != 0.0, call.f64s_or_none(4)?);
        let n = x.len();
        if [a.len(), b.len(), c.len()] != [n; 3] || y.as_ref().map_or(!real, |y| real || y.len() != n) {
            return Err(HOST);
        }
        let o = Options::pass(pass as u32);
        let (mut re, mut im, mut ended) = (vec![0.0; n], vec![0.0; if real { 0 } else { n }], vec![DONE; n]);
        for i in 0..n {
            // (a value that needs no series doesn't ask)
            if i % 1024 == 1023 && stop() {
                return Err(STOPPED);
            }
            let z = (x[i], y.as_ref().map_or(0.0, |y| y[i]));
            if let Some(v) = settled(a[i], b[i], c[i], z) {
                re[i] = v;
                continue;
            }
            let (v, more) = one_pass(a[i], b[i], c[i], z, real, &o, &mut stop).map_err(|_| STOPPED)?;
            if v.status == Status::NotMet {
                ended[i] = if more { LATER } else { NEVER };
            }
            let v = as_scipy(v);
            re[i] = v.re;
            if !real {
                im[i] = v.im;
            }
        }
        call.give_f64s(re)?;
        call.give_f64s(im)?;
        call.give(Array::U8(ended), &[n])
    },
};
