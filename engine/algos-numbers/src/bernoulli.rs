//! One Bernoulli number (engine/algo-numbers-bernoulli), for lib/_packs/numbers_bernoulli.py.

use algohost::*;
use ar_bernoulli::{need_bytes, BigInt, Error};

/// The 32-bit limbs of |x|, lowest first, without zeros at the end.
pub fn limbs(x: &BigInt) -> Vec<u32> {
    let mut v: Vec<u32> = x.to_u64_digits().1.into_iter().flat_map(|w| [w as u32, (w >> 32) as u32]).collect();
    while v.last() == Some(&0) {
        v.pop();
    }
    v
}

fn code(e: Error) -> i32 {
    match e {
        Error::Stopped => STOPPED,
        Error::TooLarge => MEMORY,
        Error::Internal(_) => own(0),
    }
}

/// B_n for an even n >= 2.  Number: n.  Results: the 32-bit limbs of the numerator's absolute value and of the denominator, lowest first.
pub const BERNOULLI: Kernel = Kernel {
    name: "bernoulli",
    what: "a Bernoulli number",
    // The largest single number is a product in pi's binary splitting, well below a quarter of the whole.
    need: |x, _| {
        let &[n] = x else { return Need::default() };
        let work = need_bytes(n as u64).map_or(f64::INFINITY, |b| b as f64);
        Need { work, largest: work / 4.0, results: n * (n + 2.0).log2() / 4.0 + 1024.0 }
    },
    run: |call| {
        let [n] = call.numbers()?;
        // (the host has admitted what `need` says)
        let (num, den) = ar_bernoulli::bernoulli(n as u64, u64::MAX, &stop).map_err(code)?;
        for x in [num, den] {
            let v = limbs(&x);
            let k = v.len();
            call.give(Array::U32(v), &[k])?;
        }
        Ok(())
    },
};
