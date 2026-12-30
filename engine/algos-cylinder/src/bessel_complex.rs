//! Bessel functions of real order and complex argument (engine/algo-cylinder-bessel-complex), for
//! lib/_packs/cylinder_bessel_complex.py.

use algohost::*;
use spf_bessel_complex as bessel;

/// Values between two polls of `stop`: a value takes some 5 to 100 microseconds here.
const CHUNK: usize = 256;

/// One of J, Y, I, K, H1, H2 (0 to 5) at each point.  Arrays: the orders, and the real and the imaginary parts of the
/// arguments.  Numbers: the function, 1 for the scaled form, the count of values.  There is one order or one for each
/// value, and so for the arguments.  Results: the values' real parts and their imaginary parts.
pub const BESSEL: Kernel = Kernel {
    name: "bessel-complex",
    what: "a Bessel function of a complex argument",
    // The values take the arguments' place.  Only one argument for many orders needs arrays of its own, two of 8 bytes a
    // value.  Beside that a value makes a list of 4 terms of at most 40 bytes, and frees it.
    need: |x, len| {
        let (&[_, _, n], &[_, parts, _]) = (x, len) else { return Need::default() };
        let own = if parts == n { 0.0 } else { 8.0 * n };
        Need { work: 2.0 * own + 256.0, largest: own, results: 16.0 * n }
    },
    run: |call| {
        let [function, scaled, n] = call.numbers()?;
        let f: fn(f64, bessel::Complex) -> bessel::Value = match (function as u32, scaled == 1.0) {
            (0, false) => bessel::j,
            (0, true) => bessel::j_scaled,
            (1, false) => bessel::y,
            (1, true) => bessel::y_scaled,
            (2, false) => bessel::i,
            (2, true) => bessel::i_scaled,
            (3, false) => bessel::k,
            (3, true) => bessel::k_scaled,
            (4, false) => bessel::h1,
            (4, true) => bessel::h1_scaled,
            (5, false) => bessel::h2,
            (5, true) => bessel::h2_scaled,
            _ => return Err(HOST),
        };
        let n = n as usize;
        let (orders, re, im) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        if (orders.len() != n && orders.len() != 1) || re.len() != im.len() {
            return Err(HOST);
        }
        let (mut re, mut im) = (each(re, n)?, each(im, n)?);
        for (i, (x, y)) in re.iter_mut().zip(&mut im).enumerate() {
            if i % CHUNK == 0 && stop() {
                return Err(STOPPED);
            }
            let order = if orders.len() == 1 { orders[0] } else { orders[i] };
            let value = f(order, bessel::Complex::new(*x, *y)).value;
            (*x, *y) = (value.re, value.im);
        }
        call.give_f64s(re)?;
        call.give_f64s(im)
    },
};

/// The array itself if it has n numbers, or n times its one number.
fn each(a: Vec<f64>, n: usize) -> Result<Vec<f64>, i32> {
    if a.len() == n {
        return Ok(a);
    }
    let &[one] = a.as_slice() else { return Err(HOST) };
    let mut all = Vec::new();
    all.try_reserve_exact(n).map_err(|_| MEMORY)?;
    all.resize(n, one);
    Ok(all)
}
