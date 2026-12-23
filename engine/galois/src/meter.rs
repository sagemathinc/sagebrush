//! The work of a Galois group computation in the engine's meter units
//! (sagebrush-arith's per-thread tally, all families), and the budget that
//! `Proof::WhenCheap` gives its certificate: a multiple of the descent's own
//! units.  The descent's arithmetic is charged where it runs (this crate's
//! products over Z_q / p^k, the polynomial crate's work mod p, the big
//! integers' transforms); the certificate's generator and checker charge
//! theirs here, by a model of each operation's cost (below), so the same
//! input meets the same budget on every target.  No clock.  This crate's
//! charges are scaled to about a nanosecond each on a 2026 x86-64 core: a
//! product of big integers by the model in [`product_units`], a word product
//! mod p with its loop [`WORD`] units, a butterfly [`BUTTERFLY`].

use sagebrush_arith::cost::{tally, tallied, Family};
use std::cell::Cell;

thread_local! {
    /// The total units at which certification stops (None: unlimited).
    static STOP_AT: Cell<Option<u64>> = const { Cell::new(None) };
    /// Whether a poll has refused since the budget was set.
    static TRIPPED: Cell<bool> = const { Cell::new(false) };
}

/// The refusal of a certificate over its budget (a fallback: the answer
/// stays, unproven).
pub const OVER: &str = "certificate skipped: over the WhenCheap budget";

/// The engine's units on this thread so far, all families (wrapping).
pub fn total() -> u64 {
    tallied().0.iter().fold(0u64, |a, &b| a.wrapping_add(b))
}

/// The units of one product of big integers of `la` and `lb` limbs: la lb
/// limb products up to 32 limbs (schoolbook), max(la, lb) sqrt(32 min(la,
/// lb)) beyond (the subquadratic products, as n^1.5), and from 4096 limbs at
/// most 9 (la + lb) log2(la + lb) (the transforms); plus 16 for the product's
/// allocation and dispatch.
#[inline(never)]
pub fn product_units(la: u64, lb: u64) -> u64 {
    let (lo, hi) = (la.min(lb).max(1), la.max(lb).max(1));
    let each = if lo <= 32 {
        lo.saturating_mul(hi)
    } else {
        let sub = hi.saturating_mul(lo.saturating_mul(32).isqrt());
        if lo >= 4096 {
            let s = lo.saturating_add(hi);
            sub.min(s.saturating_mul(9 * (64 - s.leading_zeros() as u64)))
        } else {
            sub
        }
    };
    each.saturating_add(16)
}

/// Charges `count` products of big integers of `la` by `lb` limbs.
/// (Not inlined, here and below: the charges are per product, not per limb,
/// and the engine module is smaller without thirty copies.)
#[inline(never)]
pub fn products(count: u64, la: u64, lb: u64) {
    tally(Family::MulSchool, count.saturating_mul(product_units(la, lb)));
}

/// The units of a word product mod p (with its loop).
pub const WORD: u64 = 4;

/// The units of a butterfly of a transform mod a word prime.
pub const BUTTERFLY: u64 = 4;

/// Charges `n` word operations mod p.
#[inline(never)]
pub fn words(n: u64) {
    tally(Family::ModArith, n.saturating_mul(WORD));
}

/// Charges `n` transform butterflies.
#[inline(never)]
pub fn transforms(n: u64) {
    tally(Family::MulNtt, n.saturating_mul(BUTTERFLY));
}

/// The limbs of a nonnegative value below 2^bits.
#[inline]
pub fn limbs_of(bits: u64) -> u64 {
    bits / 64 + 1
}

/// Err(OVER) once the units pass the budget, if one is set.
#[inline(never)]
pub fn poll() -> Result<(), String> {
    match STOP_AT.with(|s| s.get()) {
        Some(at) if total().wrapping_sub(at) as i64 >= 0 => {
            TRIPPED.with(|t| t.set(true));
            Err(OVER.to_string())
        }
        _ => Ok(()),
    }
}

/// Whether a poll has refused under the current budget.
pub fn over() -> bool {
    TRIPPED.with(|t| t.get())
}

/// Runs `f` with at most `units` more units before `poll` refuses (None:
/// unlimited), and says whether a poll refused (whatever `f` made of the
/// refusal: its callers may have added their context to it); the enclosing
/// budget is restored afterwards, on an unwinding too.
pub fn with_budget<T>(units: Option<u64>, f: impl FnOnce() -> T) -> (T, bool) {
    struct Restore(Option<u64>, bool);
    impl Drop for Restore {
        fn drop(&mut self) {
            STOP_AT.with(|s| s.set(self.0));
            TRIPPED.with(|t| t.set(self.1));
        }
    }
    let _restore = Restore(STOP_AT.with(|s| s.get()), TRIPPED.with(|t| t.get()));
    STOP_AT.with(|s| s.set(units.map(|u| total().wrapping_add(u))));
    TRIPPED.with(|t| t.set(false));
    let r = f();
    (r, TRIPPED.with(|t| t.get()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_budget_refuses_past_its_units_and_is_restored() {
        assert!(poll().is_ok());
        let (r, over) = with_budget(Some(1000), || {
            words(100);
            assert!(poll().is_ok());
            let (inner, inner_over) = with_budget(None, || {
                words(1000);
                poll()
            });
            assert!(inner.is_ok() && !inner_over);
            // (the enclosing budget again, and passed)
            poll()
        });
        assert_eq!(r, Err(OVER.to_string()));
        assert!(over);
        assert!(poll().is_ok() && !self::over());
    }

    #[test]
    fn products_cost_by_their_shape() {
        // schoolbook to 32 limbs, then n^1.5, then the transforms; symmetric
        assert_eq!(product_units(1, 1), 17);
        assert_eq!(product_units(32, 32), 16 + 1024);
        assert_eq!(product_units(64, 128), product_units(128, 64));
        assert!(product_units(1024, 1024) < 1024 * 1024 / 4);
        assert!(product_units(1 << 16, 1 << 16) < product_units(1 << 15, 1 << 15) * 5 / 2);
        // (no overflow at absurd sizes)
        assert!(product_units(u64::MAX / 2, u64::MAX / 2) > 0);
    }
}
