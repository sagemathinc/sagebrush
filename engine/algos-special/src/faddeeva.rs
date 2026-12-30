//! The Faddeeva function and its family (engine/algo-special-faddeeva), for lib/_packs/special_faddeeva.py.

use algohost::*;
use sf_faddeeva::{users::scipy as s, C64};

/// The values lib/_packs/special_faddeeva.py sends at once.
const BLOCK: f64 = 32768.0;
/// What the ball path holds at once, at most: about 100 numbers of twice 14000 bits (a precision of 10000, the phase's 2100
/// and guard bits), 0.35 MB, and the constants the engine keeps.  (A counting allocator found 10 kB over 300000 hard arguments:
/// hardly any needs more than the first precision.)
const BALLS: f64 = 524288.0;

/// Beside the arguments' arrays, which the values are written into, only Fresnel's second integral has an array: 8 bytes a value.
/// But the engine keeps pi and log 2 from call to call, each at a place of its own that changes with the digits asked for.  So
/// the memory of earlier calls is not one free piece: each of the up to three pieces may be a little too short for an array,
/// and all three arrays may have to go behind them.  Hence six arrays, and of a whole block, however short the call is: the pieces
/// may come from longer ones.
fn need(numbers: &[f64], lengths: &[f64]) -> Need {
    let (Some(&op), Some(&n)) = (numbers.first(), lengths.first()) else { return Need::default() };
    let one = op == VOIGT || op != FRESNEL && lengths.get(1) == Some(&0.0);
    Need { work: 48.0 * n.max(BLOCK) + BALLS, largest: 8.0 * n.max(BLOCK), results: if one { 8.0 * n } else { 16.0 * n } }
}

const FRESNEL: f64 = 6.0;
const VOIGT: f64 = 7.0;

/// Values of one function.  Arrays (float64, all of one length): x, y, g.  Number: 0 w, 1 erf, 2 erfc, 3 erfcx, 4 erfi, 5 Dawson, all at
/// x + iy, or but for w at the real x if y is None; 6 Fresnel's integrals of x; 7 the Voigt density at x with the widths y and g.
/// Results: an array of values, or two (the real and imaginary parts; S and C).
pub const FADDEEVA: Kernel = Kernel {
    name: "faddeeva",
    what: "An error function",
    need,
    run: |call| {
        let [op] = call.numbers()?;
        let mut x = call.f64s(0)?;
        let (y, g) = (call.f64s_or_none(1)?, call.f64s_or_none(2)?);
        let n = x.len();
        if [&y, &g].into_iter().flatten().any(|v| v.len() != n) {
            return Err(HOST);
        }
        // (a value takes microseconds, but tens of milliseconds where it needs many digits: hence a poll for each)
        let go_on = || if stop() { Err(STOPPED) } else { Ok(()) };
        if op == VOIGT {
            let (Some(y), Some(g)) = (y, g) else { return Err(HOST) };
            for ((x, &y), &g) in x.iter_mut().zip(&y).zip(&g) {
                go_on()?;
                *x = s::voigt_profile(*x, y, g);
            }
            return call.give_f64s(x);
        }
        if op == FRESNEL {
            let mut c = Vec::new();
            c.try_reserve_exact(n).map_err(|_| MEMORY)?;
            for x in x.iter_mut() {
                go_on()?;
                let both = s::fresnel(*x);
                *x = both.0;
                c.push(both.1);
            }
            call.give_f64s(x)?;
            return call.give_f64s(c);
        }
        let Some(mut y) = y else {
            let f = match op as u32 {
                1 => s::erf,
                2 => s::erfc,
                3 => s::erfcx,
                4 => s::erfi,
                5 => s::dawsn,
                _ => return Err(HOST),
            };
            for x in x.iter_mut() {
                go_on()?;
                *x = f(*x);
            }
            return call.give_f64s(x);
        };
        let f = match op as u32 {
            0 => s::wofz,
            1 => s::erf_c,
            2 => s::erfc_c,
            3 => s::erfcx_c,
            4 => s::erfi_c,
            5 => s::dawsn_c,
            _ => return Err(HOST),
        };
        for (x, y) in x.iter_mut().zip(y.iter_mut()) {
            go_on()?;
            let v = f(C64::new(*x, *y));
            (*x, *y) = (v.re, v.im);
        }
        call.give_f64s(x)?;
        call.give_f64s(y)
    },
};
