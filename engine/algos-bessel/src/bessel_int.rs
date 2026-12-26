//! Bessel functions J, Y, I, K of real order and argument (engine/algo-bessel-bessel-int), for
//! lib/_packs/bessel_bessel_int.py.

use algohost::*;
use spf_bessel_int::{i_scaled, k_scaled, matlab, scipy};

/// How many values are computed between two polls: one takes some tens of microseconds at most.
const BLOCK: usize = 256;

/// Arrays 0 (orders) and 1 (arguments), each of n numbers or of one that goes with all n of the other.
fn pairs(call: &mut Call) -> Result<(Vec<f64>, Vec<f64>), i32> {
    let (v, x) = (call.f64s(0)?, call.f64s(1)?);
    if v.len() == x.len() || v.len() == 1 || x.len() == 1 { Ok((v, x)) } else { Err(HOST) }
}

/// `f` of the pairs, written over the array that has n numbers, which it gives back.
fn each(v: Vec<f64>, x: Vec<f64>, mut f: impl FnMut(usize, f64, f64) -> f64) -> Result<Vec<f64>, i32> {
    // (one argument may go with no orders, so the longer array isn't always the one with n)
    let over_x = v.len() == 1 || v.len() == x.len();
    let (mut out, other) = if over_x { (x, v) } else { (v, x) };
    let one = other.len() == 1;
    for (at, block) in out.chunks_mut(BLOCK).enumerate() {
        if stop() {
            return Err(STOPPED);
        }
        for (k, y) in block.iter_mut().enumerate() {
            let i = at * BLOCK + k;
            let o = if one { other[0] } else { other[i] };
            *y = if over_x { f(i, o, *y) } else { f(i, *y, o) };
        }
    }
    Ok(out)
}

/// n, from the lengths of the two arrays.
fn count(len: &[f64]) -> f64 {
    let &[v, x, ..] = len else { return 0.0 };
    if v == 1.0 { x } else { v }
}

/// SciPy's functions.  Arrays: the orders and the arguments.  Number: which function, by its place in the table below.
/// Result: the values.
pub const VALUES: Kernel = Kernel {
    name: "bessel_int",
    what: "Bessel functions",
    // The values are written over an argument of n numbers, so a call makes no array; they are copied out.
    need: |_, len| Need { work: 0.0, largest: 0.0, results: 8.0 * count(len) },
    run: |call| {
        let [which] = call.numbers()?;
        // (the last two are i0e, i1e, k0e and k1e, which have the limit at infinity where ive and kve have NaN)
        const TABLE: [fn(f64, f64) -> f64; 8] =
            [scipy::jv, scipy::yv, scipy::iv, scipy::kv, scipy::ive, scipy::kve, |v, x| i_scaled(v, x).value, |v, x| k_scaled(v, x).value];
        let f = TABLE.get(which as usize).ok_or(HOST)?;
        let (v, x) = pairs(call)?;
        call.give_f64s(each(v, x, |_, v, x| f(v, x))?)
    },
};

/// MATLAB's besselj, bessely, besseli and besselk of real Z, above the cut for Z < 0.  Arrays: as above.  Numbers: which
/// (0 to 3), 1 for the scaled function.  Results: the real parts, the imaginary parts.
pub const MATLAB: Kernel = Kernel {
    name: "bessel_int_matlab",
    what: "Bessel functions",
    // The real parts as above, the imaginary ones in an array of their own.
    need: |_, len| {
        let n = 8.0 * count(len);
        Need { work: n, largest: n, results: 2.0 * n }
    },
    run: |call| {
        let [which, scale] = call.numbers()?;
        let f = *[matlab::besselj, matlab::bessely, matlab::besseli, matlab::besselk].get(which as usize).ok_or(HOST)?;
        let (v, x) = pairs(call)?;
        let n = if v.len() == 1 { x.len() } else { v.len() };
        let mut im = Vec::new();
        im.try_reserve_exact(n).map_err(|_| MEMORY)?;
        im.resize(n, 0.0);
        let re = each(v, x, |i, v, x| {
            let z = f(v, x, scale != 0.0);
            im[i] = z.im;
            z.re
        })?;
        call.give_f64s(re)?;
        call.give_f64s(im)
    },
};
