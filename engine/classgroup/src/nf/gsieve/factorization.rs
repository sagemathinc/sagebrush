//! Integer factorization for `n = p - 1`: trial division, Pollard rho, and
//! Miller–Rabin primality testing.
//!
//! [`is_prime_u64`] is deterministic for all `u64`. [`is_prime_u128`] is a
//! strong-probable-prime test over a fixed base set: a proof below `2^64`, and
//! a strong heuristic above it (no fixed base set is a proof past that range).

use super::modarith::{Mont128, Mont64};
use num_integer::Integer;

/// Miller–Rabin bases. The first twelve are a proven deterministic witness set
/// for all `n < 2^64`; the rest harden the test as a probable-prime check above
/// `2^64` (where no fixed base set is a proof).
const MR_BASES: [u128; 16] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53];

/// Deterministic Miller–Rabin for `n < 2^64`.
pub fn is_prime_u64(n: u64) -> bool {
    if n < 2 {
        return false;
    }
    for &p in &[2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        if n.is_multiple_of(p) {
            return n == p;
        }
    }
    let mut d = n - 1;
    let mut r = 0u32;
    while d & 1 == 0 {
        d >>= 1;
        r += 1;
    }
    let mont = Mont64::new(n);
    let one_m = mont.one;
    let neg_one_m = n - one_m;
    // These twelve bases form a proven deterministic witness set for all u64.
    'witness: for &a in &[2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        let mut b = mont.to_mont(a);
        let mut x = one_m;
        let mut e = d;
        while e > 0 {
            if e & 1 == 1 {
                x = mont.mul(x, b);
            }
            b = mont.mul(b, b);
            e >>= 1;
        }
        if x == one_m || x == neg_one_m {
            continue;
        }
        for _ in 0..r - 1 {
            x = mont.mul(x, x);
            if x == neg_one_m {
                continue 'witness;
            }
        }
        return false;
    }
    true
}

/// Strong-probable-prime test for `n < 2^127` over [`MR_BASES`]. Deterministic
/// (a proof) for `n < 2^64`; a strong heuristic above that.
pub fn is_prime_u128(n: u128) -> bool {
    if n <= u64::MAX as u128 {
        return is_prime_u64(n as u64);
    }
    for &p in &MR_BASES {
        if n.is_multiple_of(p) {
            return n == p;
        }
    }
    let mut d = n - 1;
    let mut r = 0u32;
    while d & 1 == 0 {
        d >>= 1;
        r += 1;
    }
    let mont = Mont128::new(n);
    let one_m = mont.one;
    let neg_one_m = n - one_m;
    'witness: for &a in &MR_BASES {
        let mut b = mont.to_mont(a);
        let mut x = one_m;
        let mut e = d;
        while e > 0 {
            if e & 1 == 1 {
                x = mont.mul(x, b);
            }
            b = mont.mul(b, b);
            e >>= 1;
        }
        if x == one_m || x == neg_one_m {
            continue;
        }
        for _ in 0..r - 1 {
            x = mont.mul(x, x);
            if x == neg_one_m {
                continue 'witness;
            }
        }
        return false;
    }
    true
}

/// Bounded Brent Pollard-rho on odd composite `n < 2^64` using `Mont64`.
fn pollard_rho_bounded_u64(n: u64, max_steps: u64) -> Option<u64> {
    if n & 1 == 0 {
        return Some(2);
    }
    let mont = Mont64::new(n);
    let mut steps_used = 0u64;
    for c in 1u64..=4 {
        let cm = mont.to_mont(c);
        let step = |x: u64| -> u64 { mont.add(mont.mul(x, x), cm) };
        let mut y = mont.to_mont(2);
        let mut r = 1u64;
        let mut q = mont.one;
        let mut g = 1u64;
        let mut ys = y;
        let mut x = y;
        const M: u64 = 128;

        while g == 1 && steps_used < max_steps {
            x = y;
            let r_lim = r.min(max_steps - steps_used);
            for _ in 0..r_lim {
                y = step(y);
            }
            steps_used += r_lim;
            let mut k = 0u64;
            while k < r && g == 1 && steps_used < max_steps {
                ys = y;
                let lim = M.min(r - k).min(max_steps - steps_used);
                for _ in 0..lim {
                    y = step(y);
                    let diff = x.abs_diff(y);
                    if diff != 0 {
                        q = mont.mul(q, diff);
                    }
                }
                steps_used += lim;
                g = q.gcd(&n);
                k += lim;
            }
            r <<= 1;
        }
        if g == n {
            let mut back = 0u64;
            while back < M * 2 {
                ys = step(ys);
                g = x.abs_diff(ys).gcd(&n);
                back += 1;
                if g > 1 {
                    break;
                }
            }
        }
        if g > 1 && g < n {
            return Some(g);
        }
        if steps_used >= max_steps {
            return None;
        }
    }
    None
}

/// Bounded Brent Pollard-rho on odd composite `n < 2^127`. Returns a
/// nontrivial factor within `max_steps` squarings, or `None` if the budget
/// expires.
pub(crate) fn pollard_rho_bounded_u128(n: u128, max_steps: u64) -> Option<u128> {
    if n & 1 == 0 {
        return Some(2);
    }
    if n <= u64::MAX as u128 {
        return pollard_rho_bounded_u64(n as u64, max_steps).map(|f| f as u128);
    }
    let mont = Mont128::new(n);
    let mut steps_used = 0u64;
    for c in 1u128..=4 {
        let cm = mont.to_mont(c);
        let step = |x: u128| -> u128 {
            let s = mont.mul(x, x) + cm;
            if s >= n { s - n } else { s }
        };
        let mut y = mont.to_mont(2);
        let mut r = 1u64;
        let mut q = mont.one;
        let mut g = 1u128;
        let mut ys = y;
        let mut x = y;
        const M: u64 = 128;

        while g == 1 && steps_used < max_steps {
            x = y;
            let r_lim = r.min(max_steps - steps_used);
            for _ in 0..r_lim {
                y = step(y);
            }
            steps_used += r_lim;
            let mut k = 0u64;
            while k < r && g == 1 && steps_used < max_steps {
                ys = y;
                let lim = M.min(r - k).min(max_steps - steps_used);
                for _ in 0..lim {
                    y = step(y);
                    let diff = x.abs_diff(y);
                    if diff != 0 {
                        q = mont.mul(q, diff);
                    }
                }
                steps_used += lim;
                g = q.gcd(&n);
                k += lim;
            }
            r <<= 1;
        }
        if g == n {
            let mut back = 0u64;
            while back < M * 2 {
                ys = step(ys);
                g = x.abs_diff(ys).gcd(&n);
                back += 1;
                if g > 1 {
                    break;
                }
            }
        }
        if g > 1 && g < n {
            return Some(g);
        }
        if steps_used >= max_steps {
            return None;
        }
    }
    None
}
