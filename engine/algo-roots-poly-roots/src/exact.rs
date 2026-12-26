//! Is a binary64 number exactly an m-fold root? Decided by arithmetic modulo enough primes: a dyadic rational N/2^E is
//! zero if and only if it vanishes modulo primes whose product exceeds |N|.
use crate::dd::frexp;
use crate::types::{poll, C64, Cancel, Error};

fn mul(a: u64, b: u64, p: u64) -> u64 {
    ((a as u128 * b as u128) % p as u128) as u64
}
fn add(a: u64, b: u64, p: u64) -> u64 {
    // (p < 2^62, so there is no overflow)
    let s = a + b;
    if s >= p {
        s - p
    } else {
        s
    }
}
fn sub(a: u64, b: u64, p: u64) -> u64 {
    if a >= b {
        a - b
    } else {
        a + p - b
    }
}
fn pow(mut a: u64, mut e: u64, p: u64) -> u64 {
    let mut r = 1;
    while e > 0 {
        if e & 1 == 1 {
            r = mul(r, a, p);
        }
        a = mul(a, a, p);
        e >>= 1;
    }
    r
}
/// Deterministic below 318665857834031151167461 with these twelve bases (Sorenson and Webster 2017).
fn is_prime(n: u64) -> bool {
    const B: [u64; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
    if n < 2 {
        return false;
    }
    for b in B {
        if n % b == 0 {
            return n == b;
        }
    }
    let s = (n - 1).trailing_zeros();
    let d = (n - 1) >> s;
    'base: for b in B {
        let mut x = pow(b, d, n);
        if x == 1 || x == n - 1 {
            continue;
        }
        for _ in 1..s {
            x = mul(x, x, n);
            if x == n - 1 {
                continue 'base;
            }
        }
        return false;
    }
    true
}
/// x = odd mantissa * 2^e
fn dyadic(x: f64) -> (i64, i64) {
    if x == 0.0 {
        return (0, 0);
    }
    let (m, e) = frexp(x);
    let i = (m * 9007199254740992.0) as i64;
    let t = i.trailing_zeros() as i64;
    (i >> t, e - 53 + t)
}
fn residue(x: f64, inv2: u64, p: u64) -> u64 {
    let (m, e) = dyadic(x);
    let r = m.unsigned_abs() % p;
    let r = if e >= 0 { mul(r, pow(2, e as u64, p), p) } else { mul(r, pow(inv2, e.unsigned_abs(), p), p) };
    if m < 0 {
        sub(0, r, p)
    } else {
        r
    }
}

const WORK: u128 = 60_000_000;

/// `low`: coefficients, lowest power first, finite. True only if p, p', ..., p^(m-1) are all exactly 0 at c.
/// False also when the test would cost too much.
pub(crate) fn is_multiple_root(low: &[C64], c: C64, m: usize, cancel: Cancel) -> Result<bool, Error> {
    let n = low.len();
    if n <= m || m == 0 || !c.is_finite() {
        return Ok(false);
    }
    // the values are N/2^E: E from the lowest bits, |N| from the sizes
    let fc = [c.re, c.im].iter().filter(|x| **x != 0.0).map(|&x| dyadic(x).1).min().unwrap_or(0).min(0);
    let lc = (frexp(c.re.abs().max(c.im.abs())).1 + 1).max(0);
    let (mut low_bit, mut size) = (0i64, 0i64);
    for (j, a) in low.iter().enumerate() {
        for x in [a.re, a.im] {
            if x != 0.0 {
                low_bit = low_bit.min(dyadic(x).1 + fc * j as i64);
                size = size.max(frexp(x).1 + 1 + lc * j as i64);
            }
        }
    }
    // sum over j of binom(j,k) |a_j| |c|^(j-k) <= 2^n (n+1) max
    let bits = (size - low_bit).max(0) as u128 + n as u128 + 64 - (n as u64).leading_zeros() as u128 + 2;
    let primes = bits / 61 + 1;
    let real = c.im == 0.0 && low.iter().all(|a| a.im == 0.0);
    let ops = primes * (n as u128 * m as u128 * if real { 1 } else { 4 } + 60 * n as u128);
    if ops > WORK {
        return Ok(false);
    }
    let mut p = (1u64 << 62) - 1;
    let mut re = vec![0u64; n];
    let mut im = vec![0u64; n];
    for _ in 0..primes {
        poll(cancel)?;
        while !is_prime(p) {
            p -= 2;
        }
        let inv2 = p.div_ceil(2);
        let (x, y) = (residue(c.re, inv2, p), residue(c.im, inv2, p));
        for (k, a) in low.iter().enumerate() {
            re[k] = residue(a.re, inv2, p);
            im[k] = residue(a.im, inv2, p);
        }
        for k in 0..m {
            for j in (k..n - 1).rev() {
                let (u, v) = (re[j + 1], im[j + 1]);
                re[j] = add(re[j], mul(u, x, p), p);
                if !real {
                    re[j] = sub(re[j], mul(v, y, p), p);
                    im[j] = add(im[j], add(mul(u, y, p), mul(v, x, p), p), p);
                }
            }
            if re[k] != 0 || im[k] != 0 {
                return Ok(false);
            }
        }
        p -= 2;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn r(v: &[f64]) -> Vec<C64> {
        v.iter().map(|&x| C64::new(x, 0.0)).collect()
    }
    #[test]
    fn known() {
        let one = C64::ONE;
        assert_eq!(is_multiple_root(&r(&[-1.0, 3.0, -3.0, 1.0]), one, 3, None), Ok(true));
        assert_eq!(is_multiple_root(&r(&[-1.0, 3.0, -3.0, 1.0]), one, 4, None), Ok(false));
        assert_eq!(is_multiple_root(&r(&[1.0, -2.0 - f64::EPSILON * 2.0, 1.0]), one, 1, None), Ok(false));
        // (x - 3/8)^2, exactly
        assert_eq!(is_multiple_root(&r(&[9.0 / 64.0, -0.75, 1.0]), C64::new(0.375, 0.0), 2, None), Ok(true));
        // 2^-600 (x - 2^100)^2
        let s = 2f64.powi(-600);
        let c = 2f64.powi(100);
        assert_eq!(is_multiple_root(&r(&[s * c * c, -2.0 * c * s, s]), C64::new(c, 0.0), 2, None), Ok(true));
        // (x^2 + 1)^2
        assert_eq!(is_multiple_root(&r(&[1.0, 0.0, 2.0, 0.0, 1.0]), C64::new(0.0, -1.0), 2, None), Ok(true));
        assert_eq!(is_multiple_root(&r(&[1.0, 0.0, 2.0, 0.0, 1.0]), C64::new(0.0, -1.0), 3, None), Ok(false));
        // zero modulo the first prime used, but not zero: h x + l at 1, h + l the prime
        let q = (0..).map(|k| (1u64 << 62) - 1 - 2 * k).find(|&q| is_prime(q)).unwrap();
        let h = q >> 31 << 31;
        assert_eq!(is_multiple_root(&r(&[(q - h) as f64, h as f64]), one, 1, None), Ok(false));
        assert!(is_prime((1 << 61) - 1) && !is_prime((1 << 62) - 1) && !is_prime(3215031751));
    }
}
