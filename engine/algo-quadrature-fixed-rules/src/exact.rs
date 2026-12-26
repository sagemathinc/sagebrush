//! Interpolatory weights as exact fractions, rounded once.
use crate::dd::ldexp;
use crate::{ask, filled, Error};
use sagebrush_bigint::{for_each_u64_limb, gcd, BigInt, Sign};

/// Between two questions to `cancel`, in the loops over long integers
const CHUNK: usize = 64;

/// The interpolatory rule for given nodes on [a, b]
#[derive(Clone, PartialEq, Debug)]
pub struct Interpolatory {
    /// one weight for each node, in the nodes' order
    pub w: Vec<f64>,
    /// exact for all polynomials up to this degree d, and not beyond
    pub degree: usize,
    /// integral minus rule for x^(d+1)/(d+1)!
    pub constant: f64,
}

/// x = m 2^e, m odd or 0
fn parts(x: f64) -> (i64, i64) {
    if x == 0.0 {
        return (0, 0);
    }
    let b = x.to_bits();
    let (e, f) = ((b >> 52 & 0x7ff) as i64, (b & ((1 << 52) - 1)) as i64);
    let (m, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) };
    let z = m.trailing_zeros();
    (if x < 0.0 { -(m >> z) } else { m >> z }, e + z as i64)
}

/// n/d 2^k (d > 0), rounded to nearest, ties to even; infinite beyond the doubles
fn round(n: &BigInt, d: &BigInt, k: i64) -> f64 {
    if n.sign() == Sign::NoSign {
        return 0.0;
    }
    // q = floor(|n| 2^s/d) has 65 or 66 bits
    let s = 65 - (n.bits() as i64 - d.bits() as i64);
    let zero = BigInt::from(0);
    let a = if *n < zero { &zero - n } else { n.clone() };
    let (a, d) = if s >= 0 { (a << s as usize, d.clone()) } else { (a, d << (-s) as usize) };
    let q = &a / &d;
    let exact = &q * &d == a;
    let (mut v, mut i) = (0u128, 0);
    for_each_u64_limb(&q, |l| {
        if i < 2 {
            v |= (l as u128) << (64 * i);
        }
        i += 1;
    });
    // the value is (v + something below 1, 0 if exact) 2^(k - s)
    let top = 127 - v.leading_zeros() as i64 + k - s;
    let unit = (top - 52).max(-1074); // exponent of the result's last place
    let drop = unit - (k - s);
    let m = if drop > 127 {
        0
    } else {
        let (m, rest, half) = (v >> drop, v & ((1u128 << drop) - 1), 1u128 << (drop - 1));
        m + (rest > half || rest == half && (!exact || m & 1 == 1)) as u128
    };
    let r = ldexp(m as f64, unit);
    if *n < zero {
        -r
    } else {
        r
    }
}

fn lcm_to(n: usize, cancel: &dyn Fn() -> bool) -> Result<BigInt, Error> {
    let mut l = BigInt::from(1);
    for k in 2..=n {
        if k % CHUNK == 0 {
            ask(cancel)?;
        }
        let k = BigInt::from(k as u64);
        let g = gcd(&l, &k);
        l *= k / g;
    }
    Ok(l)
}
/// sum c_k t^(k+q) integrated from 0 to len, times lcm
fn integral(c: &[BigInt], q: usize, len: &BigInt, lcm: &BigInt, cancel: &dyn Fn() -> bool) -> Result<BigInt, Error> {
    let mut a = BigInt::from(0);
    for (k, ck) in c.iter().enumerate().rev() {
        if k % CHUNK == 0 {
            ask(cancel)?;
        }
        a = a * len + ck * (lcm / BigInt::from((k + q + 1) as u64));
    }
    Ok(a * len.pow((q + 1) as u32))
}

/// The weights that integrate the polynomial through the values at `nodes` over [a, b], a < b
pub fn weights_on(nodes: &[f64], a: f64, b: f64, cancel: &dyn Fn() -> bool) -> Result<Interpolatory, Error> {
    let n = nodes.len();
    if n == 0 {
        return Err(Error::Empty);
    }
    if !(a.is_finite() && b.is_finite() && nodes.iter().all(|x| x.is_finite())) {
        return Err(Error::NonFinite);
    }
    if a >= b {
        return Err(Error::Domain);
    }
    // everything as integers times 2^e, from a = 0
    let all: Vec<(i64, i64)> = nodes.iter().chain([&a, &b]).map(|&x| parts(x)).collect();
    let used = || all.iter().filter(|p| p.0 != 0);
    let e = used().map(|p| p.1).min().unwrap_or(0);
    let whole = |p: (i64, i64)| if p.0 == 0 { BigInt::from(0) } else { BigInt::from(p.0) << (p.1 - e) as usize };
    let start = whole(all[n]);
    let len = whole(all[n + 1]) - &start;
    let t: Vec<BigInt> = all[..n].iter().map(|&p| whole(p) - &start).collect();
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| t[i].cmp(&t[j]));
    if let Some(p) = order.windows(2).find(|p| t[p[0]] == t[p[1]]) {
        return Err(Error::RepeatedPoints(p[1]));
    }
    // omega = product (t - t_i), omega[k] the coefficient of t^k
    let mut omega = vec![BigInt::from(1)];
    for ti in &t {
        ask(cancel)?;
        omega.insert(0, BigInt::from(0));
        for k in 0..omega.len() - 1 {
            if k % CHUNK == 0 {
                ask(cancel)?;
            }
            let d = &omega[k + 1] * ti;
            omega[k] -= d;
        }
    }
    let mirror = (0..n).all(|k| &t[order[k]] + &t[order[n - 1 - k]] == len);
    let lcm = lcm_to(n, cancel)?;
    let mut w = filled(0.0, n)?;
    // (from the middle outwards: with many equal steps the largest weights are there, and one beyond the doubles ends it)
    for k in (0..if mirror { n.div_ceil(2) } else { n }).rev() {
        let ti = &t[order[k]];
        ask(cancel)?;
        // omega/(t - t_i) by synthetic division, and its value at t_i, which is omega'(t_i)
        let mut c = vec![BigInt::from(0); n];
        let mut r = BigInt::from(0);
        let mut slope = BigInt::from(0);
        for j in (0..n).rev() {
            if j % CHUNK == 0 {
                ask(cancel)?;
            }
            r = r * ti + &omega[j + 1];
            slope = slope * ti + &r;
            c[j] = r.clone();
        }
        let mut top = integral(&c, 0, &len, &lcm, cancel)?;
        let mut below = slope * &lcm;
        if below < BigInt::from(0) {
            top = -top;
            below = -below;
        }
        let v = round(&top, &below, e);
        if v.is_infinite() {
            return Err(Error::Overflow);
        }
        w[order[k]] = v;
        if mirror {
            w[order[n - 1 - k]] = v;
        }
    }
    // the first moment of omega that isn't 0; there is one with q <= n, as omega^2 has a positive integral
    let mut q = 0;
    let (moment, lcm) = loop {
        let lcm = lcm_to(n + q + 1, cancel)?;
        let m = integral(&omega, q, &len, &lcm, cancel)?;
        if m != BigInt::from(0) || q > n {
            break (m, lcm);
        }
        q += 1;
    };
    let mut below = lcm;
    for k in 2..=n + q {
        if k % CHUNK == 0 {
            ask(cancel)?;
        }
        below *= BigInt::from(k as u64);
    }
    Ok(Interpolatory { w, degree: n + q - 1, constant: round(&moment, &below, e * (n + q + 1) as i64) })
}

/// The closed Newton-Cotes rule with the nodes 0, 1, .., n on [0, n], n >= 1
pub fn newton_cotes(n: usize, cancel: &dyn Fn() -> bool) -> Result<Interpolatory, Error> {
    if n == 0 {
        return Err(Error::Domain);
    }
    let x: Vec<f64> = (0..=n).map(|i| i as f64).collect();
    weights_on(&x, 0.0, n as f64, cancel)
}
/// The rule for n + 1 positions, the first 0 and the last n, on [0, n]
pub fn newton_cotes_at(positions: &[f64], cancel: &dyn Fn() -> bool) -> Result<Interpolatory, Error> {
    let n = positions.len();
    if n < 2 || positions[0] != 0.0 || positions[n - 1] != (n - 1) as f64 {
        return Err(Error::Domain);
    }
    weights_on(positions, 0.0, (n - 1) as f64, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rounding() {
        let b = |x: i64| BigInt::from(x);
        assert_eq!(round(&b(1), &b(3), 0), 1.0 / 3.0);
        assert_eq!(round(&b(-2), &b(3), 5), -64.0 / 3.0);
        // ties to even, and the last bit that decides
        let t = (b(1) << 53) + b(1);
        assert_eq!(round(&t, &b(1), 0), 9007199254740992.0);
        assert_eq!(round(&(&t * b(1000) + b(1)), &b(1000), 0), 9007199254740994.0);
        assert_eq!(round(&(&t + b(2)), &b(1), 0), 9007199254740996.0);
        assert_eq!(round(&b(1), &b(1), -1074), f64::from_bits(1));
        assert_eq!(round(&b(1), &b(1), -1075), 0.0);
        assert_eq!(round(&b(3), &b(2), -1075), f64::from_bits(1));
        assert_eq!(round(&b(1), &b(1), -9000), 0.0);
        assert_eq!(round(&b(1), &b(1), 1023), 2f64.powi(1023));
        assert_eq!(round(&((b(1) << 54) - b(1)), &b(1), 970), f64::INFINITY);
        assert_eq!(round(&((b(1) << 53) - b(1)), &b(1), 971), f64::MAX);
        assert_eq!(parts(-12.0), (-3, 2));
        assert_eq!(parts(f64::from_bits(1)), (1, -1074));
    }
}
