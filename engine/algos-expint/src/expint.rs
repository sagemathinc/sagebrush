//! Exponential, sine, cosine and hyperbolic integrals (engine/algo-expint-expint), for lib/_packs/expint_expint.py.

use algohost::*;
use spf_expint::{e1_c, scipy, C64};

/// How many values between two polls: a real one takes about 0.1 us, E_n up to about 10, a complex one up to about 1 ms
/// (engine/algo-expint-expint/SPEC.md), so none of these comes near 50 ms.
const REAL: usize = 4096;
const ORDER: usize = 1024;
const COMPLEX: usize = 32;

/// Each group of `width` numbers of `v` replaced by what `f` makes of it.
fn each(v: &mut [f64], width: usize, poll: usize, mut f: impl FnMut(usize, &mut [f64])) -> Result<(), i32> {
    for (i, x) in v.chunks_exact_mut(width).enumerate() {
        if i % poll == 0 && stop() {
            return Err(STOPPED);
        }
        f(i, x);
    }
    Ok(())
}

/// `n` zeros, or the error for no memory.
fn zeros(n: usize) -> Result<Vec<f64>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    v.resize(n, 0.0);
    Ok(v)
}

fn put(to: &mut [f64], z: C64) {
    to.copy_from_slice(&[z.re, z.im]);
}

/// The functions of one real argument.  Array: x.  Number: 0 E1, 1 Ei, 2 Si and Ci, 3 Shi and Chi.  Results: the
/// values, of 2 and 3 both functions'.
pub const REALS: Kernel = Kernel {
    name: "expint",
    what: "Exponential integrals",
    // (the first result takes the place of x; the second is a new array)
    need: |x, len| {
        let (&[which], &[n]) = (x, len) else { return Need::default() };
        let second = if which >= 2.0 { 8.0 * n } else { 0.0 };
        Need { work: second, largest: second, results: 8.0 * n + second }
    },
    run: |call| {
        let [which] = call.numbers()?;
        let mut x = call.f64s(0)?;
        let one = |x: &mut [f64], f: fn(f64) -> f64| each(x, 1, REAL, |_, x| x[0] = f(x[0]));
        let two: fn(f64) -> (f64, f64) = match which as u32 {
            0 => {
                one(&mut x, scipy::exp1)?;
                return call.give_f64s(x);
            }
            1 => {
                one(&mut x, scipy::expi)?;
                return call.give_f64s(x);
            }
            2 => scipy::sici,
            3 => scipy::shichi,
            _ => return Err(HOST),
        };
        let mut second = zeros(x.len())?;
        each(&mut x, 1, REAL, |i, x| (x[0], second[i]) = two(x[0]))?;
        call.give_f64s(x)?;
        call.give_f64s(second)
    },
};

/// The same functions of a complex argument.  Array: real and imaginary parts in turn.  Number: as above, and 4: E1 with
/// the side of its cut and its limits at the infinities as the core has them, for MATLAB.  Results: likewise in turn.
pub const COMPLEXES: Kernel = Kernel {
    name: "expint_complex",
    what: "Exponential integrals",
    // (as above; 4 has one result)
    need: |x, len| {
        let (&[which], &[n]) = (x, len) else { return Need::default() };
        let second = if which == 2.0 || which == 3.0 { 8.0 * n } else { 0.0 };
        Need { work: second, largest: second, results: 8.0 * n + second }
    },
    run: |call| {
        let [which] = call.numbers()?;
        let mut z = call.f64s(0)?;
        let one = |z: &mut [f64], f: fn(C64) -> C64| each(z, 2, COMPLEX, |_, z| put(z, f(C64::new(z[0], z[1]))));
        let two: fn(C64) -> (C64, C64) = match which as u32 {
            0 | 1 | 4 => {
                one(&mut z, [scipy::exp1_c, scipy::expi_c, e1_c, e1_c, e1_c][which as usize])?;
                return call.give_f64s(z);
            }
            2 => scipy::sici_c,
            3 => scipy::shichi_c,
            _ => return Err(HOST),
        };
        let mut second = zeros(z.len())?;
        each(&mut z, 2, COMPLEX, |i, z| {
            let (a, b) = two(C64::new(z[0], z[1]));
            put(z, a);
            put(&mut second[2 * i..2 * i + 2], b);
        })?;
        call.give_f64s(z)?;
        call.give_f64s(second)
    },
};

/// E_n(x), n truncated to an integer.  Arrays: n, x, as long as each other.  Results: the values, [1 if an order was
/// truncated or infinite].
pub const ORDERS: Kernel = Kernel {
    name: "expint_order",
    what: "Exponential integrals",
    // (the values take the place of x)
    need: |_, len| {
        let &[_, n] = len else { return Need::default() };
        Need { work: 8.0, largest: 8.0, results: 8.0 * n + 8.0 }
    },
    run: |call| {
        let (n, mut x) = (call.f64s(0)?, call.f64s(1)?);
        if n.len() != x.len() {
            return Err(HOST);
        }
        let mut truncated = 0.0;
        each(&mut x, 1, ORDER, |i, x| {
            if n[i].is_infinite() || n[i].fract().abs() > 0.0 {
                truncated = 1.0;
            }
            x[0] = scipy::expn_f(n[i], x[0]);
        })?;
        call.give_f64s(x)?;
        call.give_f64s(vec![truncated])
    },
};
