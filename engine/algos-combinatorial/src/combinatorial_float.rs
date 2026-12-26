//! Binomial coefficients, permutations, factorials, Stirling, Bernoulli and Euler numbers
//! (engine/algo-combinatorial-combinatorial-float), for lib/_packs/combinatorial_combinatorial_float.py.

use algohost::*;
use combinatorial_float as cf;

/// What a call has beside its arrays: the table of Bernoulli and Euler numbers while it is made (two lists of 260 integers of
/// at most 2200 bits, twice), a row of a Stirling number (1024 numbers of 32 bytes, twice), integers of some 1024 bits.
const FIXED: f64 = 1048576.0;
/// So many values between two polls: a Stirling number takes some milliseconds at most, any other value some microseconds.
const SLOW: usize = 4;
const QUICK: usize = 1024;

/// A function's values.  Arrays: its first and second arguments (float64), as many or one for
/// all.  Number: the function (0 binom, 1 combinations with repetition, 2 permutations, 3 multifactorial
/// of integers, 4 the extended multifactorial, 5 Stirling numbers of the second kind).
/// Result: the values.  Own error 0: an order below MIN_ORDER.
pub const VALUES: Kernel = Kernel {
    name: "combinatorial-float",
    what: "Binomial coefficients and factorials",
    // (the values take the place of an argument)
    need: |_, len| {
        let all = 8.0 * len.iter().copied().fold(0.0, f64::max);
        Need { work: FIXED, largest: all, results: all }
    },
    run: |call| {
        let [function] = call.numbers()?;
        let (x, y) = (call.f64s(0)?, call.f64s(1)?);
        let code = |e| if e == cf::Error::Order { own(0) } else { HOST };
        match function as u32 {
            0 => each(call, x, y, QUICK, |n, k| Ok(cf::binom(n, k))),
            1 => each(call, x, y, QUICK, |n, k| Ok(cf::comb_repetition(n, k))),
            2 => each(call, x, y, QUICK, |n, k| Ok(cf::perm(n, k))),
            3 => each(call, x, y, QUICK, |n, k| cf::factorialk(n, k).map_err(code)),
            4 => each(call, x, y, QUICK, |n, k| cf::factorialk_extended(n, k).map_err(code)),
            5 => each(call, x, y, SLOW, |n, k| cf::stirling2(n, k).map_err(code)),
            _ => Err(HOST),
        }
    },
};

/// f at the pairs of x and y, in place of the longer one.
fn each(call: &mut Call, mut x: Vec<f64>, mut y: Vec<f64>, poll: usize, f: impl Fn(f64, f64) -> Result<f64, i32>) -> Result<(), i32> {
    if x.len() != y.len() && x.len() != 1 && y.len() != 1 {
        return Err(HOST);
    }
    let in_x = y.len() == 1 || x.len() == y.len();
    for i in 0..if in_x { x.len() } else { y.len() } {
        if i % poll == 0 && stop() {
            return Err(STOPPED);
        }
        let (a, b) = (x[if x.len() == 1 { 0 } else { i }], y[if y.len() == 1 { 0 } else { i }]);
        *if in_x { &mut x[i] } else { &mut y[i] } = f(a, b)?;
    }
    call.give_f64s(if in_x { x } else { y })
}

/// B_0, ..., B_n or E_0, ..., E_n for n <= 260, after which all is infinite or zero.  Numbers: 0 for the Bernoulli numbers,
/// 1 for the Euler numbers; n.
pub const SEQUENCE: Kernel = Kernel {
    name: "combinatorial-float-sequence",
    what: "Bernoulli and Euler numbers",
    need: |_, _| Need { work: FIXED, largest: 2088.0, results: 2088.0 },
    run: |call| {
        let [which, n] = call.numbers()?;
        if !(0.0..=260.0).contains(&n) {
            return Err(HOST);
        }
        call.give_f64s(if which == 0.0 { cf::bernoulli(n as usize) } else { cf::euler(n as usize) })
    },
};
