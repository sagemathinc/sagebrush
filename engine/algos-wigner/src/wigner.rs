//! Wigner 3j, 6j and 9j symbols, Clebsch-Gordan, Racah W and Gaunt coefficients (engine/algo-wigner-wigner), for
//! lib/_packs/wigner_wigner.py.

use algohost::*;
use sf_wigner::{Error, Nat};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge => own(0),
        // (the Python file has looked at the arguments)
        Error::Negative | Error::Parity => HOST,
    }
}

/// A call's number as the i32 it must be.
fn whole(x: f64) -> Result<i32, i32> {
    if x == f64::from(x as i32) { Ok(x as i32) } else { Err(HOST) }
}

/// a + b + c + 1 for the sides of a triangle, doubled.
fn limit(a: f64, b: f64, c: f64) -> f64 {
    (a + b + c) / 2.0 + 1.0
}

/// A natural number as uint32 words, the lowest first.
fn words(n: &Nat) -> Vec<u32> {
    let mut v = Vec::with_capacity(2 * n.words().len());
    v.extend(n.words().iter().flat_map(|&w| [w as u32, (w >> 32) as u32]));
    v
}

/// One symbol or coefficient, exactly.  Numbers: which (0 3j, 1 Clebsch-Gordan, 2 6j, 3 9j, 4 Gaunt), then nine, the
/// doubled arguments in the order of the pack's functions, with 0 behind them.  Results (uint32): [1 if it is 0, 1 if it is
/// negative], and s, n, q as words of 32 bits, the lowest first: the value is s sqrt(n)/q, for Gaunt coefficients
/// s sqrt(n)/(q sqrt(pi)).
pub const EXACT: Kernel = Kernel {
    name: "wigner",
    what: "A Wigner symbol",
    // With N the largest number whose factorial occurs, the call holds
    // - the sieve (N/2 bytes), the primes up to N (4 bytes each; there are fewer than 1.26 N/ln N), four lists of
    //   exponents at most (8 each) and the denominator's primes (16 each, in a list that doubles: 48);
    // - long numbers, of w bytes at most.  The sums of binomials have fewer than N bits (3j), 2.4 N (6j).  Outside of
    //   them stand quotients of factorials with nearly equal sums of arguments, so for each power p^k <= N the exponent
    //   of p is at most the number of factorials above or below; the product of all p^k <= N is below 2^(1.5 N), and half of
    //   the exponents leave the root.  That gives 4 N bits for 3j and Clebsch-Gordan, 7.5 N for Gaunt, 10.5 N for 6j,
    //   and 57 N for 9j, whose terms are brought to one denominator.
    //   At most eight are held at once, in lists that double (3 w each), and the three results.
    need: |x, _| {
        let &[kind, a, b, c, d, e, f, g, h, i] = x else { return Need::default() };
        let (n, w) = match kind {
            0.0 | 1.0 => (limit(a, b, c), 0.5),
            2.0 => (limit(a, b, c).max(limit(a, e, f)).max(limit(d, b, f)).max(limit(d, e, c)), 1.4),
            3.0 => {
                let to = (a + i).min(d + h).min(b + f);
                let sides = [[a, b, c], [d, e, f], [g, h, i], [a, d, g], [b, e, h], [c, f, i], [a, i, to], [d, h, to], [b, f, to]];
                (sides.into_iter().fold(0.0, |n, [a, b, c]| limit(a, b, c).max(n)), 7.2)
            }
            _ => (limit(a, b, c), 1.0),
        };
        let (n, w) = (n.max(3.0), w * n + 64.0);
        let primes = 1.26 * n / n.ln() + 8.0;
        Need {
            work: 4096.0 + n / 2.0 + 84.0 * primes + 27.0 * w,
            largest: (n / 2.0).max(32.0 * primes).max(2.0 * w),
            results: 3.0 * w + 8.0,
        }
    },
    run: |call| {
        let x: [f64; 10] = call.numbers()?;
        let mut j = [0; 9];
        for (j, x) in j.iter_mut().zip(&x[1..]) {
            *j = whole(*x)?;
        }
        let [a, b, c, d, e, f, g, h, i] = j;
        let v = match x[0] {
            0.0 => sf_wigner::wigner_3j([a, b, c], [d, e, f], &mut stop),
            1.0 => sf_wigner::clebsch_gordan([a, b, c], [d, e, f], &mut stop),
            2.0 => sf_wigner::wigner_6j([a, b, c], [d, e, f], &mut stop),
            3.0 => sf_wigner::wigner_9j([[a, b, c], [d, e, f], [g, h, i]], &mut stop),
            4.0 => sf_wigner::gaunt([a, b, c], [d, e, f], &mut stop),
            _ => return Err(HOST),
        }
        .map_err(code)?;
        call.give_u32s(vec![usize::from(v.is_zero()), usize::from(v.is_negative())])?;
        for n in [v.s(), v.n(), v.q()] {
            let n = words(n);
            let len = n.len();
            call.give(Array::U32(n), &[len])?;
        }
        Ok(())
    },
};

/// The 3j symbols (j1 j2 j3; -m2-m3 m2 m3) for all j1.  Numbers: 2 j2, 2 j3, 2 m2, 2 m3.  Results: [2 j1 of the first] and
/// the values, j1 growing by 1.
pub const FAMILY: Kernel = Kernel {
    name: "wigner_family",
    what: "A family of 3j symbols",
    // (n values at most, from |j2 - j3| to j2 + j3: the coefficients, 16 bytes each; the solutions from both ends, 24
    // each, joined in a list that doubles; the values)
    need: |x, _| {
        let &[j2, j3, ..] = x else { return Need::default() };
        let n = j2.min(j3) + 2.0;
        Need { work: 4096.0 + 120.0 * n, largest: 48.0 * n, results: 8.0 * n + 8.0 }
    },
    run: |call| {
        let [j2, j3, m2, m3] = call.numbers()?;
        let f = sf_wigner::family_3j(whole(j2)?, whole(j3)?, whole(m2)?, whole(m3)?, &mut stop).map_err(code)?;
        call.give_f64s(vec![f64::from(f.two_j1_min)])?;
        call.give_f64s(f.values)
    },
};
