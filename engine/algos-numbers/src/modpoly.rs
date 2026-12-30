//! Classical modular polynomials (engine/algo-numbers-modpoly), for lib/_packs/numbers_modpoly.py.

use crate::bernoulli::limbs;
use algohost::*;
use ec_modpoly::{need_bytes, Error, Sign};

fn code(e: Error) -> i32 {
    match e {
        Error::Stopped => STOPPED,
        Error::TooLarge => MEMORY,
        Error::NotPrime => own(1),
        Error::Internal(_) => own(0),
    }
}

/// Phi_l for a prime l.  Number: l.  Results: the coefficients of X^a Y^b for 0 <= b <= a <= l + 1, by a, then b: their 32-bit limbs,
/// lowest first, one after another; and for each twice the count of its limbs, plus 1 if it is negative.
pub const MODPOLY: Kernel = Kernel {
    name: "modpoly",
    what: "a modular polynomial",
    need: |x, _| {
        let &[l] = x else { return Need::default() };
        // the coefficients, of at most 6 l log l + 18 l + 1 (natural logarithm) as a power of e, and their limbs as they leave
        let count = (l + 2.0) * (l + 3.0) / 2.0;
        let limbs = 4.0 * count * ((6.0 * l * l.ln() + 18.0 * l + 1.0) / std::f64::consts::LN_2 / 32.0 + 3.0);
        let work = need_bytes(l as u64).map_or(f64::INFINITY, |b| b as f64) + 3.0 * limbs + 4.0 * count;
        Need { work, largest: work / 2.0, results: limbs + 4.0 * count }
    },
    run: |call| {
        let [l] = call.numbers()?;
        // (the host has admitted what `need` says)
        let phi = ec_modpoly::modular_polynomial(l as u64, u64::MAX, &stop).map_err(code)?;
        let (mut all, mut sizes) = (vec![], Vec::with_capacity(phi.len()));
        for (i, x) in phi.iter().enumerate() {
            if i % 4096 == 0 && stop() {
                return Err(STOPPED);
            }
            let v = limbs(x);
            sizes.push(2 * v.len() as u32 + u32::from(x.sign() == Sign::Minus));
            all.extend(v);
        }
        let (a, b) = (all.len(), sizes.len());
        call.give(Array::U32(all), &[a])?;
        call.give(Array::U32(sizes), &[b])
    },
};
