//! The functions with SciPy's arguments and special values.

use crate::elem::rising;
use crate::x::X;
use crate::{ints, real, Error, MIN_ORDER};

fn whole(x: f64) -> bool {
    x.fract() == 0.0
}

/// `binom(n, k)` = Gamma(n+1)/(Gamma(k+1) Gamma(n-k+1)) for real n and k; NaN for n = -1, -2, ...
/// At infinities the limit where there is one (SPEC.md, Special values).
pub fn binom(n: f64, k: f64) -> f64 {
    if n.is_nan() || k.is_nan() || n == f64::NEG_INFINITY || (n < 0.0 && whole(n)) {
        return f64::NAN;
    }
    if k == f64::NEG_INFINITY {
        return 0.0;
    }
    if n == f64::INFINITY {
        return if k == 0.0 {
            1.0
        } else if k < 0.0 {
            0.0
        } else if k.is_finite() {
            f64::INFINITY
        } else {
            f64::NAN
        };
    }
    if k == f64::INFINITY {
        return if n > -1.0 { 0.0 } else { f64::NAN };
    }
    if whole(n) && whole(k) {
        return if k < 0.0 || k > n { 0.0 } else { ints::comb(n, k) };
    }
    real::binom(n, k)
}
/// `comb(N, k)`: binom for 0 <= k <= N, otherwise 0, also where an argument is NaN.
pub fn comb(n: f64, k: f64) -> f64 {
    if k <= n && n >= 0.0 && k >= 0.0 { binom(n, k) } else { 0.0 }
}
/// `comb(N, k, repetition=True)` = Gamma(N+k)/(Gamma(k+1) Gamma(N)), and 1 for k = 0, N >= 0.
pub fn comb_repetition(n: f64, k: f64) -> f64 {
    if n.is_nan() || k.is_nan() || n == f64::NEG_INFINITY {
        return f64::NAN;
    }
    if k == 0.0 && n >= 0.0 {
        return 1.0;
    }
    if k == f64::NEG_INFINITY {
        return f64::NAN;
    }
    if n == f64::INFINITY {
        return if k < 0.0 { 0.0 } else { f64::INFINITY };
    }
    if k == f64::INFINITY {
        // k^(N-1)/Gamma(N)
        return if n > 1.0 {
            f64::INFINITY
        } else if n == 1.0 {
            1.0
        } else {
            0.0
        };
    }
    if whole(n) && whole(k) && n >= 1.0 && k >= 0.0 {
        return ints::repetition(n, k);
    }
    real::binom_repetition(n, k)
}
/// `perm(N, k)` = Gamma(N+1)/Gamma(N-k+1) for 0 <= k <= N, otherwise 0, also where an argument is NaN.
pub fn perm(n: f64, k: f64) -> f64 {
    if !(k <= n && n >= 0.0 && k >= 0.0) {
        0.0
    } else if k == 0.0 {
        1.0
    } else if n == f64::INFINITY {
        if k == n { f64::NAN } else { n }
    } else if whole(n) && whole(k) {
        ints::perm(n, k)
    } else {
        real::perm(n, k)
    }
}

/// Gamma(x+1) for x >= 0.
pub(crate) fn gamma1(x: f64) -> f64 {
    if x == f64::INFINITY {
        x
    } else if whole(x) {
        ints::multifactorial(x, 1.0)
    } else {
        rising(X::ONE, X::from_f64(x)).to_f64()
    }
}
/// `factorial(n)` = Gamma(n+1) for real n >= 0; 0 for n < 0.
pub fn factorial(n: f64) -> f64 {
    if n.is_nan() {
        n
    } else if n < 0.0 {
        0.0
    } else {
        gamma1(n)
    }
}
/// `factorial(n, extend='complex')` for real n: Gamma(n+1), NaN at -1, -2, ... and -inf.
pub fn factorial_extended(n: f64) -> f64 {
    if n >= 0.0 {
        gamma1(n)
    } else if !n.is_finite() || whole(n) {
        f64::NAN
    } else {
        real::multifactorial(n, 1.0)
    }
}
/// `factorialk(n, k)` for integers, given as doubles: n(n-k)(n-2k)..., 0 for n < 0. NaN gives NaN.
pub fn factorialk(n: f64, k: f64) -> Result<f64, Error> {
    // (k first: SciPy refuses a bad order whatever n is)
    if k.is_nan() || !whole(k) {
        return Err(Error::NotInteger);
    }
    if k < 1.0 {
        return Err(Error::Order);
    }
    if n.is_nan() {
        return Ok(n);
    }
    if !whole(n) {
        return Err(Error::NotInteger);
    }
    Ok(if n < 0.0 { 0.0 } else { ints::multifactorial(n, k) })
}
/// `factorial2(n)` for integers.
pub fn factorial2(n: f64) -> Result<f64, Error> {
    factorialk(n, 2.0)
}
/// `factorialk(n, k, extend='complex')` for real n and k > 0: k^((n-1)/k) Gamma(n/k+1)/Gamma(1/k+1).
/// NaN where n/k = -1, -2, ...; `Error::Order` for k < MIN_ORDER.
pub fn factorialk_extended(n: f64, k: f64) -> Result<f64, Error> {
    if n.is_nan() || k.is_nan() {
        return Ok(f64::NAN);
    }
    if k < MIN_ORDER {
        return Err(Error::Order);
    }
    Ok(if k == f64::INFINITY {
        // k^((n-1)/k) and Gamma(n/k+1) go to 1
        if n.is_finite() { 1.0 } else { f64::NAN }
    } else if n == f64::INFINITY {
        n
    } else if n == f64::NEG_INFINITY {
        f64::NAN
    } else {
        real::multifactorial(n, k)
    })
}
/// `factorial2(n, extend='complex')` for real n.
pub fn factorial2_extended(n: f64) -> f64 {
    factorialk_extended(n, 2.0).unwrap_or(f64::NAN)
}
/// `stirling2(N, K)` for integers, given as doubles: 0 where N < 0, K < 0 or K > N.
pub fn stirling2(n: f64, k: f64) -> Result<f64, Error> {
    if !(whole(n) && whole(k)) {
        return Err(Error::NotInteger);
    }
    Ok(if n < 0.0 || k < 0.0 || k > n { 0.0 } else { ints::stirling2(n, k) })
}
