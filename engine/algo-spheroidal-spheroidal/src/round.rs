// SPDX-License-Identifier: MIT OR Apache-2.0
//! From an interval to the nearest double.
use sagebrush_ball::Ball;
use sagebrush_bigint::{BigInt, Sign};

/// The double nearest to m 2^e (ties to even), with infinities and subnormal numbers.
fn nearest(m: &BigInt, e: i64) -> f64 {
    let bits = m.bits() as i64;
    if bits == 0 {
        return 0.0;
    }
    let neg = m.sign() == Sign::Minus;
    let s = if neg { -1.0 } else { 1.0 };
    let top = e + bits; // 2^(top-1) <= |x| < 2^top
    if top > 1024 {
        return s * f64::INFINITY;
    }
    if top < -1074 {
        return s * 0.0;
    }
    // how many bits the double keeps: 53, fewer among the subnormals
    let keep = (top + 1074).min(53);
    let a = m.magnitude().clone();
    let cut = bits - keep;
    let (mut q, up) = if cut <= 0 {
        (u64::try_from(&a).unwrap_or(0) << -cut, false)
    } else {
        let q = u64::try_from(&(&a >> cut as u64)).unwrap_or(0);
        let half = a.bit(cut as u64 - 1);
        let rest = a.trailing_zeros().unwrap_or(0) < cut as u64 - 1;
        (q, half && (rest || q & 1 == 1))
    };
    q += up as u64;
    // q 2^(top - keep), exact
    let k = top - keep;
    let v = if k >= -500 {
        q as f64 * f64::from_bits(((k + 1023).min(2046) as u64) << 52)
    } else {
        // in two exact steps (2^k alone may be below the normal numbers)
        q as f64 * f64::from_bits((1023 - 500) << 52) * f64::from_bits(((k + 500 + 1023) as u64) << 52)
    };
    let v = if k > 1023 { f64::INFINITY } else { v };
    s * v
}

/// The double nearest to every number of the interval if there is one. An interval of relative radius below 2^-150
/// that still straddles the middle between two doubles gives the one nearest to its midpoint: that is wrong by at most
/// 2^-150 relative beyond half a unit.
pub fn settle(b: &Ball) -> Option<f64> {
    if !b.is_finite() {
        return None;
    }
    let ((lm, le), (um, ue)) = (b.lower(), b.upper());
    let (lo, hi) = (nearest(&lm, le), nearest(&um, ue));
    if lo == hi {
        // (a zero keeps the sign of the number if that is known)
        return Some(if lo == 0.0 && !b.is_negative() { 0.0 } else { lo });
    }
    if b.rel_accuracy_bits() > 152 {
        let (m, e) = b.mid();
        return Some(nearest(&m, e));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::Mag;

    #[test]
    fn nearest_doubles() {
        for x in [1.0, -1.5, 0.1, 5e-324, 3e-310, 2.2250738585072014e-308, f64::MAX, -1e-320, 1e300] {
            let (m, e) = Ball::from_f64_exact(x).unwrap().mid();
            for s in [0u64, 1, 5, 70, 2000] {
                assert_eq!(nearest(&(&m << s), e - s as i64), x);
                if s >= 5 {
                    assert_eq!(nearest(&((&m << s) + 1), e - s as i64), x);
                    assert_eq!(nearest(&((&m << s) - 1), e - s as i64), x);
                }
            }
        }
        // every exponent, with full and short mantissas
        for e in 1..2047u64 {
            for f in [0u64, 1, 0x000f_ffff_ffff_ffff, 0x000a_5a5a_5a5a_5a5b] {
                let x = f64::from_bits(e << 52 | f);
                let (m, k) = Ball::from_f64_exact(x).unwrap().mid();
                assert_eq!(nearest(&((&m << 9u32) + 3), k - 9), x);
                assert_eq!(nearest(&-m, k), -x);
            }
        }
        for s in 0..52u64 {
            let x = f64::from_bits((1 << s) | 1);
            let (m, k) = Ball::from_f64_exact(x).unwrap().mid();
            assert_eq!(nearest(&((m << 9u32) - 3), k - 9), x);
        }
        let one = |s: u64| BigInt::from(1) << s;
        // ties go to the even neighbour
        assert_eq!(nearest(&(one(53) + 1), 0), 9007199254740992.0);
        assert_eq!(nearest(&(one(53) + 3), 0), 9007199254740996.0);
        assert_eq!(nearest(&((one(53) + 1) * 2 + 1), -1), 9007199254740994.0);
        assert_eq!(nearest(&one(0), -1075), 0.0);
        assert_eq!(nearest(&BigInt::from(3), -1076), 5e-324);
        assert_eq!(nearest(&BigInt::from(3), -1075), 1e-323);
        assert_eq!(nearest(&one(0), 1024), f64::INFINITY);
        assert_eq!(nearest(&(one(1024) - one(970)), 0), f64::INFINITY);
        assert_eq!(nearest(&(one(1024) - one(970) - 1), 0), f64::MAX);
        assert_eq!(nearest(&(one(53) * 2 - 1), 0), 18014398509481984.0);
        assert_eq!(nearest(&-one(2000), 0), f64::NEG_INFINITY);
    }

    #[test]
    fn settling() {
        let b = |k: i64, r: i64| Ball::from_i64(k).add_error(Mag::pow2(r));
        assert_eq!(settle(&b(3, -60)), Some(3.0));
        assert_eq!(settle(&b(3, -51)), None);
        assert_eq!(settle(&b(0, -1080)), Some(0.0));
        assert_eq!(settle(&b(0, -1070)), None);
        assert_eq!(settle(&b((1 << 53) + 1, -60)), None);
        assert_eq!(settle(&b((1 << 53) + 1, -120)), Some(9007199254740992.0));
        assert_eq!(settle(&b(1, 2).mul_2exp(-1100)), Some(0.0));
        assert!(settle(&b(-1, -3).mul_2exp(-1100)).unwrap().is_sign_negative());
        assert_eq!(settle(&Ball::indeterminate()), None);
    }
}
