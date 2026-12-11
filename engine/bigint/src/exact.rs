//! Exact constants of number theory shared by the engines: the Bernoulli
//! numbers, as one table for everything that needs them. engine/ball's
//! Stirling series and dilogarithm and engine/sym's exact zeta and Hurwitz
//! zeta values use it; the multiprecision core's gamma and zeta, and Sage's
//! bernoulli, are to move onto it.
//!
//! B_2k comes from the tangent numbers T_k = tan^(2k-1)(0), made by Brent and
//! Harvey's recurrence (R. P. Brent and D. Harvey, "Fast computation of
//! Bernoulli, Tangent and Secant numbers", 2011, Algorithm TangentNumbers):
//! integers only, each step a product by a small integer and a sum, so the
//! whole table to n costs O(n^2) such steps on numbers of O(n log n) bits,
//! with no rational arithmetic until the end:
//!   B_2k = (-1)^(k-1) 2k T_k / (2^2k (2^2k - 1)).

use crate::{BigInt, BigRational};
use num_integer::Integer;
use num_traits::{One, Zero};
use std::cell::RefCell;

thread_local! {
    /// B_0 .. B_m for the largest m made so far in this thread.
    static TABLE: RefCell<Vec<BigRational>> = const { RefCell::new(Vec::new()) };
}

/// The tangent numbers T_1 .. T_m (index 0 unused).
fn tangent_numbers(m: usize) -> Vec<BigInt> {
    let mut t = vec![BigInt::zero(); m + 1];
    if m == 0 {
        return t;
    }
    t[1] = BigInt::one();
    for k in 2..=m {
        t[k] = &t[k - 1] * BigInt::from(k - 1);
    }
    for k in 2..=m {
        crate::check_interrupt();
        for j in k..=m {
            t[j] = &t[j - 1] * BigInt::from(j - k) + &t[j] * BigInt::from(j - k + 2);
        }
    }
    t
}

/// The table B_0 .. B_n (B_1 = -1/2, B_odd = 0 past it), each in lowest terms.
fn make(n: usize) -> Vec<BigRational> {
    let m = n / 2;
    let t = tangent_numbers(m);
    let mut b = vec![BigRational::zero(); n + 1];
    b[0] = BigRational::one();
    if n >= 1 {
        b[1] = BigRational::new(BigInt::from(-1), BigInt::from(2));
    }
    for k in 1..=m {
        let four_k = BigInt::one() << (2 * k);
        let num = &t[k] * BigInt::from(2 * k);
        let den = &four_k * (&four_k - BigInt::one());
        let g = num.gcd(&den);
        let (num, den) = (num / &g, den / &g);
        b[2 * k] = BigRational::new_raw(if k % 2 == 1 { num } else { -num }, den);
    }
    b
}

/// B_0 .. B_n exactly, in lowest terms (B_1 = -1/2).  The table is the
/// thread's, made again (at least twice as long) when a larger n is asked.
pub fn bernoulli(n: usize) -> Vec<BigRational> {
    TABLE.with(|c| {
        let mut b = c.borrow_mut();
        if b.len() <= n {
            *b = make(n.max(2 * b.len()));
        }
        b[..=n].to_vec()
    })
}

/// The length of this thread's table (B_0 .. B_(len-1)); 0 before any is made.
pub fn table_len() -> usize {
    TABLE.with(|c| c.borrow().len())
}

/// The largest index of the table [`bernoulli_number`]`(n)` would make, or
/// None when it makes none (n is in the table, or odd past 1).
pub fn table_target(n: usize) -> Option<usize> {
    if n > 1 && n % 2 == 1 {
        return None;
    }
    let len = table_len();
    (len <= n).then(|| n.max(2 * len))
}

/// An upper bound on the bits of the tangent number T_k (k >= 1): with
/// |B_2k| < 2 zeta(2k) (2k)! / (2 pi)^2k and zeta(2k) < 1.65,
/// T_k = 2^2k (2^2k - 1) |B_2k| / 2k < 3.3 (2k - 1)!, so at most
/// (2k - 1) ceil(log2(2k - 1)) + 2 bits.  Every step of the recurrence adds
/// positive terms, so each T_j only grows toward its final value: the bound
/// holds for the intermediate values too.
fn tangent_bits(k: u64) -> Option<u64> {
    let a = k.checked_mul(2)?.checked_sub(1)?;
    let lg = if a <= 1 { 1 } else { u64::from(64 - (a - 1).leading_zeros()) };
    a.checked_mul(lg)?.checked_add(2)
}

/// Heap bytes of an integer of `bits` bits: its words, and two more for the
/// allocator's rounding and a product's spare word.
fn heap_bytes(bits: u64) -> Option<u64> {
    bits.div_ceil(64).checked_add(2)?.checked_mul(8)
}

/// Past this many terms (n / 2), the byte bounds below take m times their
/// largest term instead of summing: each term grows with k, so that is still
/// an upper bound, and it costs O(1) where the sum would cost m steps with
/// no Stop poll (a table that long is hundreds of terabytes, which no
/// ledger admits).
const SUM_TERMS_MAX: u64 = 1 << 20;

/// sum_(k=1..m) term(k), each term nondecreasing in k: exactly up to
/// SUM_TERMS_MAX terms, past it m term(m).  None on overflow.
fn sum_terms(m: u64, term: impl Fn(u64) -> Option<u64>) -> Option<u64> {
    if m > SUM_TERMS_MAX {
        return m.checked_mul(term(m)?);
    }
    let mut sum = 0u64;
    for k in 1..=m {
        sum = sum.checked_add(term(k)?)?;
    }
    Some(sum)
}

/// An upper bound on the heap bytes of B_2k (k >= 1): its numerator
/// 2k T_k / g has at most bits(T_k) + log2(2k) + 1 bits, and its
/// denominator divides 2^2k (2^2k - 1), so it has at most 4k bits.
pub fn entry_bytes(k: u64) -> Option<u64> {
    let lg = u64::from(64 - k.checked_mul(2)?.leading_zeros());
    heap_bytes(tangent_bits(k)?.checked_add(lg + 1)?)?.checked_add(heap_bytes(k.checked_mul(4)?.checked_add(1)?)?)
}

/// An upper bound on the bytes of the table B_0 .. B_n: its vector and every
/// number's heap words ([`entry_bytes`]).  None on overflow.
pub fn table_bytes(n: usize) -> Option<u64> {
    let n = n as u64;
    let vec = n.checked_add(1)?.checked_mul(std::mem::size_of::<BigRational>() as u64)?;
    vec.checked_add(2 * heap_bytes(2)?)?.checked_add(sum_terms(n / 2, entry_bytes)?)
}

/// An upper bound on the bytes making the table to n allocates beyond the
/// table itself: the tangent numbers T_1 .. T_m (m = n/2) with their vector,
/// and the temporaries of one step (two products and the quotient by their
/// gcd, each at most the largest numerator's size).  None on overflow.
pub fn make_extra_bytes(n: usize) -> Option<u64> {
    let m = (n / 2) as u64;
    let vec = m.checked_add(1)?.checked_mul(std::mem::size_of::<BigInt>() as u64)?;
    let mut sum = vec.checked_add(sum_terms(m, |k| heap_bytes(tangent_bits(k)?))?)?;
    if m > 0 {
        let top = tangent_bits(m)?.checked_add(m.checked_mul(4)?.checked_add(2)?)?;
        sum = sum.checked_add(heap_bytes(top)?.checked_mul(4)?)?;
    }
    Some(sum)
}

/// B_n exactly, in lowest terms.
pub fn bernoulli_number(n: usize) -> BigRational {
    if n > 1 && n % 2 == 1 {
        return BigRational::zero();
    }
    TABLE.with(|c| {
        let mut b = c.borrow_mut();
        if b.len() <= n {
            *b = make(n.max(2 * b.len()));
        }
        b[n].clone()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use num_traits::Signed;

    /// The reference: sum_(j<=m) C(m+1, j) B_j = 0, in rationals.
    fn by_recurrence(n: usize) -> Vec<BigRational> {
        let mut b = vec![BigRational::one()];
        while b.len() <= n {
            let m = b.len();
            let mut s = BigRational::zero();
            let mut binom = BigInt::one();
            for (j, bj) in b.iter().enumerate() {
                s += BigRational::from_integer(binom.clone()) * bj;
                binom = binom * BigInt::from(m + 1 - j) / BigInt::from(j + 1);
            }
            b.push(-s / BigRational::from_integer(BigInt::from(m + 1)));
        }
        b
    }

    #[test]
    fn known_values_and_the_recurrence() {
        let q = |n: i64, d: i64| BigRational::new(BigInt::from(n), BigInt::from(d));
        let b = bernoulli(30);
        assert_eq!(b[0], q(1, 1));
        assert_eq!(b[1], q(-1, 2));
        assert_eq!(b[2], q(1, 6));
        assert_eq!(b[3], q(0, 1));
        assert_eq!(b[12], q(-691, 2730));
        assert_eq!(b[30], BigRational::new("8615841276005".parse().unwrap(), BigInt::from(14322)));
        let r = by_recurrence(120);
        assert_eq!(bernoulli(120), r);
        for n in 0..=120 {
            assert_eq!(bernoulli_number(n), r[n], "B_{}", n);
            assert!(r[n].denom().is_positive());
        }
    }

    #[test]
    fn the_denominators_are_von_staudt_clausens() {
        // the denominator of B_2k is the product of the primes p with (p - 1) | 2k
        let b = bernoulli(200);
        for k in 1..=100usize {
            let mut d = BigInt::one();
            for p in 2..=2 * k + 1 {
                if (2..p).all(|f| p % f != 0) && (2 * k) % (p - 1) == 0 {
                    d *= BigInt::from(p);
                }
            }
            assert_eq!(b[2 * k].denom(), &d, "B_{}", 2 * k);
        }
    }
}
