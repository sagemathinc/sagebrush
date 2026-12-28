//! Weights as integers on a binary grid (SPEC.md, section 2, "Weights and costs as integers").

use crate::Error;

/// x = m 2^e with |m| < 2^53.
pub fn decode(x: f64) -> (i64, i32) {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i32;
    let f = (b & ((1 << 52) - 1)) as i64;
    let (m, e) = if e == 0 { (f, -1074) } else { (f | (1 << 52), e - 1075) };
    (if x < 0.0 { -m } else { m }, e)
}

/// floor(log2 |x|) for finite x != 0.
pub fn log2_floor(x: f64) -> i32 {
    let (m, e) = decode(x);
    e + 63 - m.unsigned_abs().leading_zeros() as i32
}

/// x 2^s rounded to an integer (ties away from zero).  The caller sees to |x 2^s| < 2^126.
#[inline]
pub fn to_grid(x: f64, s: i32) -> i128 {
    let (m, e) = decode(x);
    let k = e + s;
    if m == 0 || k < -60 {
        0
    } else if k >= 0 {
        // (m != 0, so k < 126 by the condition above)
        (m as i128) << k.min(126)
    } else {
        let r = -k as u32;
        let a = (m.unsigned_abs() + (1u64 << (r - 1))) >> r;
        if m < 0 {
            -(a as i128)
        } else {
            a as i128
        }
    }
}

/// Is x 2^s an integer?
pub fn on_grid(x: f64, s: i32) -> bool {
    let (m, e) = decode(x);
    m == 0 || e + s >= 0 || m.trailing_zeros() as i32 >= -(e + s)
}

/// x 2^e.
pub fn ldexp(mut x: f64, mut e: i32) -> f64 {
    let p = |k: i32| f64::from_bits(((k + 1023) as u64) << 52);
    while e > 1000 {
        x *= p(1000);
        e -= 1000;
        if !x.is_finite() || x == 0.0 {
            return x;
        }
    }
    // (one inexact step at most: the first ones stay in the normal range or give 0)
    while e < -1000 {
        x *= p(-1000);
        e += 1000;
        if x == 0.0 {
            return x;
        }
    }
    x * p(e)
}

/// How an integer mass turns into f64.
#[derive(Clone, Copy, Debug)]
pub enum Unit {
    /// q 2^-k
    Pow(i32),
    /// q / total
    Div(i128),
}

impl Unit {
    pub fn mass(&self, q: i128) -> f64 {
        match *self {
            Unit::Pow(k) => ldexp(q as f64, -k),
            Unit::Div(t) => q as f64 / t as f64,
        }
    }
}

/// Several measures of equal mass on one grid.
pub struct Masses {
    pub q: Vec<Vec<i128>>,
    pub unit: Unit,
    pub total: i128,
    /// Nothing was rounded or rescaled.
    pub exact: bool,
}

/// Finite, >= 0, not all zero.
pub fn check_weights(a: &[f64]) -> Result<(), Error> {
    if a.is_empty() {
        return Err(Error::Empty);
    }
    crate::all_finite(a)?;
    if a.iter().any(|&w| w < 0.0) {
        return Err(Error::Negative);
    }
    if a.iter().all(|&w| w == 0.0) {
        return Err(Error::ZeroMass);
    }
    Ok(())
}

/// The k for which sum a 2^k is in [2^100, 2^101), nearly.
pub fn mass_shift(a: &[f64]) -> i32 {
    let top = a.iter().fold(0.0, |t: f64, &w| t.max(w));
    if top == 0.0 {
        return 0;
    }
    let e = log2_floor(top) + 1;
    let s: f64 = a.iter().map(|&w| ldexp(w, -e)).sum();
    100 - (log2_floor(s) + e)
}

pub fn put(a: &[f64], k: i32) -> (Vec<i128>, bool) {
    (a.iter().map(|&w| to_grid(w, k)).collect(), a.iter().all(|&w| on_grid(w, k)))
}

/// Give q the sum `to`, if the sums agree to 1e-9.
fn rescale(q: &mut [i128], to: i128) -> Result<bool, Error> {
    let s: i128 = q.iter().sum();
    let d = to - s;
    if d == 0 {
        return Ok(false);
    }
    if d.unsigned_abs() as f64 > 1e-9 * s.max(to) as f64 {
        return Err(Error::Unbalanced);
    }
    // in proportion, again and again until less than a unit per weight is left: so equal weights stay equal if they can
    let mut rest = d;
    for _ in 0..8 {
        let r = rest as f64 / s as f64;
        for w in q.iter_mut() {
            *w += (*w as f64 * r).round() as i128;
        }
        rest = to - q.iter().sum::<i128>();
        if rest.unsigned_abs() < q.len() as u128 {
            break;
        }
    }
    if let Some(w) = q.iter_mut().max() {
        *w += rest;
    }
    Ok(true)
}

fn gcd(mut a: i128, mut b: i128) -> i128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// n equal masses with sum t.
fn uniform(n: usize, t: i128) -> Vec<i128> {
    let (w, r) = (t / n as i128, t % n as i128);
    (0..n as i128).map(|i| w + i128::from(i < r)).collect()
}

/// Put measures (length, weights or none for equal ones) on one grid, all with the mass of the first given one.
pub fn masses(list: &[(usize, Option<&[f64]>)]) -> Result<Masses, Error> {
    for &(n, w) in list {
        if n == 0 {
            return Err(Error::Empty);
        }
        if let Some(w) = w {
            if w.len() != n {
                return Err(Error::Shape);
            }
            check_weights(w)?;
        }
    }
    let Some(first) = list.iter().find_map(|l| l.1) else {
        // all equal: total = the least common multiple, if it is not too long
        let mut t: i128 = 1;
        let mut exact = true;
        for &(n, _) in list {
            let n = n as i128;
            let l = n / gcd(t, n);
            if t < 1 << 75 {
                t *= l;
            } else {
                exact &= l == 1;
            }
        }
        return Ok(Masses {
            q: list.iter().map(|l| uniform(l.0, t)).collect(),
            unit: Unit::Div(t),
            total: t,
            exact,
        });
    };
    let k = mass_shift(first);
    let (q, _) = put(first, k);
    let total: i128 = q.iter().sum();
    crate::fin(Unit::Pow(k).mass(total))?;
    let mut exact = true;
    let mut out = Vec::with_capacity(list.len());
    for &(n, w) in list {
        out.push(match w {
            None => {
                exact &= total % n as i128 == 0;
                uniform(n, total)
            }
            Some(w) => {
                // (a mass far above the first one's would leave the integers)
                let kw = mass_shift(w);
                if (kw - k).abs() > 1 {
                    return Err(Error::Unbalanced);
                }
                let (mut q, e) = put(w, k);
                exact &= e & !rescale(&mut q, total)?;
                q
            }
        });
    }
    Ok(Masses { q: out, unit: Unit::Pow(k), total, exact })
}
