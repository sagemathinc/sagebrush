//! Mutual information as a sum of nonnegative terms, and its expectation for fixed margins.
use crate::num::{two_prod, Dd, Sum};
use crate::{Error, Poll};

/// `(1 + t) log(1 + t) - t` for `1 + t = num / den`, `t = (num - den) / den`, `num > 0`. DERIVATION.md, section 2, bounds its error.
#[inline]
pub(crate) fn phi(num: f64, den: f64, dif: f64) -> f64 {
    let t = dif / den;
    if (-0.6..=4.0).contains(&t) {
        let s = t / (2.0 + t);
        let z = s * s;
        // atanh(s) - s = first + rest; what is left out is compared with the first term, which is itself small beside t s for small t.
        let first = s * z / 3.0;
        let enough = 1e-18 * first.abs();
        let mut p = s * z * z;
        let mut rest = 0.0;
        let mut k = 5.0;
        while p.abs() > enough {
            rest += p / k;
            p *= z;
            k += 2.0;
        }
        t * s + 2.0 * (num / den) * (first + rest)
    } else {
        let x = num / den;
        x * x.ln() - t
    }
}

/// `sum_n P(n) phi(n N / (a b) - 1)` times `a b / N^2`, for the hypergeometric distribution P with margins a, b of N.
pub(crate) fn cell(a: u64, b: u64, total: u64, poll: &mut Poll) -> Result<f64, Error> {
    let (a, b) = (a.min(b), a.max(b));
    if b == total {
        return Ok(0.0);
    }
    // All numbers are at most 2^31, so all products are exact in 64 bits.
    let lo = (a + b).saturating_sub(total);
    let hi = a;
    let den = a * b;
    let f = |n: u64| {
        if n == 0 {
            1.0
        } else {
            phi((n * total) as f64, den as f64, (n * total) as i64 as f64 - den as f64)
        }
    };
    // For large products the difference is formed in integers.
    let f = |n: u64| {
        if n > 0 && total > 1 << 26 {
            phi((n * total) as f64, den as f64, ((n * total) as i128 - den as i128) as f64)
        } else {
            f(n)
        }
    };
    let ratio = |p: u64, q: u64, r: u64, s: u64| {
        let (x, y) = (two_prod(p as f64, q as f64), two_prod(r as f64, s as f64));
        Dd(x.0, x.1).div(Dd(y.0, y.1))
    };
    let mode = (((a + 1) as u128 * (b + 1) as u128 / (total + 2) as u128) as u64).clamp(lo, hi);
    let mut weight = Sum::default();
    let mut value = Sum::default();
    weight.add(1.0);
    value.add(f(mode));
    let tiny = 2f64.powi(-70);
    for up in [true, false] {
        let end = if up { hi } else { lo };
        let top = f(end);
        let mut w = Dd(1.0, 0.0);
        let mut n = mode;
        while n != end {
            let r = if up {
                ratio(a - n, b - n, n + 1, total + n + 1 - a - b)
            } else {
                ratio(n, total + n - a - b, a - n + 1, b - n + 1)
            };
            w = w.mul(r);
            n = if up { n + 1 } else { n - 1 };
            weight.add(w.0);
            value.add(w.0 * f(n));
            // The ratios fall, so the rest is at most w r / (1 - r).
            if r.0 < 1.0 {
                let rest = w.0 * r.0 / (1.0 - r.0);
                if rest < tiny * weight.get() && rest * top < tiny * value.get() {
                    break;
                }
            }
            poll.tick(1)?;
        }
    }
    poll.tick(1)?;
    let n2 = total as f64 * total as f64;
    Ok(value.get() / weight.get() * (den as f64 / n2))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// About 16,000 steps to either side: values from 40-digit sums (check/large.py, `cell`). With weights in doubles the errors are 3 to 13 units.
    #[test]
    fn weights_keep_their_digits() {
        let mut worst = 0.0f64;
        for (a, b, want) in [
            (187_106_597, 170_815_689, 3.664_785_526_546_016_4e-10),
            (187_106_597, 207_625_028, 3.015_064_563_540_376_4e-10),
            (191_334_120, 170_815_689, 3.583_812_174_030_870_5e-10),
            (191_334_120, 207_625_028, 2.948_446_780_887_746e-10),
        ] {
            let mut never = || false;
            let v = cell(a, b, 378_440_717, &mut Poll::new(&mut never)).unwrap();
            worst = worst.max((v / want - 1.0).abs());
        }
        assert!(worst <= 6.0 * f64::EPSILON / 2.0, "{worst:e}");
    }

    /// Margins close to the total N: n N and a b have 62 bits and nearly agree. phi(t) = t^2/2 to a relative 1e-8 there, and the variance is known.
    #[test]
    fn differences_of_large_products() {
        // An odd part of N well above 1: the rounding errors of n N then differ from n to n; equal ones would cancel.
        let total = (1u64 << 31) - 333;
        for (p, q) in [(20_000, 20_000), (30_001, 15_000), (12_345, 54_321), (7, 100_000), (99_999, 99_998)] {
            let (a, b, n) = ((total - p) as f64, (total - q) as f64, total as f64);
            let mut never = || false;
            let v = cell(total - p, total - q, total, &mut Poll::new(&mut never)).unwrap();
            // e/N var/(2 e^2), e = ab/N, var = ab (N-a)(N-b) / (N^2 (N-1))
            let want = p as f64 * q as f64 / (n * n * (n - 1.0)) / 2.0;
            assert!((v / want - 1.0).abs() < 1e-8, "{a} {b}: {v:e} {want:e}");
        }
    }

    /// The part left out is bounded with the largest phi of that side, not by its probability alone.
    #[test]
    fn tails_are_left_out_only_below_their_bound() {
        for (a, b, total) in [(50_000u64, 60_000u64, 130_001u64), (3_000, 40_000, 1_000_003), (900, 1_100, 40_000)] {
            let steps = {
                let mut never = || false;
                let mut poll = Poll::new(&mut never);
                cell(a, b, total, &mut poll).unwrap();
                poll.since - 1
            };
            let mean = a as f64 * b as f64 / total as f64;
            let f = |n: u64| phi(n as f64, mean, n as f64 - mean);
            // Neighbours' ratios from the definition, plain sums; counts the steps until the bound of SPEC.md is met.
            let mode = (a + 1) * (b + 1) / (total + 2);
            let (mut sum, mut value, mut want) = (1.0, f(mode), 0);
            for up in [true, false] {
                let (end, mut n, mut w) = (if up { a } else { (a + b).saturating_sub(total) }, mode, 1.0);
                let top = if end == 0 { 1.0 } else { f(end) };
                while n != end {
                    let ratio = |n: u64| ((a - n) as f64 * (b - n) as f64) / ((n + 1) as f64 * (total + n + 1 - a - b) as f64);
                    let r = if up { ratio(n) } else { 1.0 / ratio(n - 1) };
                    w *= r;
                    n = if up { n + 1 } else { n - 1 };
                    sum += w;
                    value += w * if n == 0 { 1.0 } else { f(n) };
                    want += 1;
                    let rest = w * r / (1.0 - r) * 2f64.powi(70);
                    if r < 1.0 && rest < sum && rest * top < value {
                        break;
                    }
                }
            }
            assert!(steps.abs_diff(want) <= 2, "{a} {b} {total}: {steps} steps, {want} needed");
        }
    }
}
