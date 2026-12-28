//! Small signed integers of any length: the last resort of the predicates (coordinates of very different sizes) and of the natural
//! neighbour weights. Schoolbook arithmetic; a double has at most 2098 binary places, so nothing here is long.

use std::cmp::Ordering;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Big {
    neg: bool,
    m: Vec<u32>, // little-endian, no leading zero limb; empty = 0
}

/// x = m 2^e exactly, m odd or 0 (finite x).
pub fn decompose(x: f64) -> (i64, i32) {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let f = (b & ((1 << 52) - 1)) as i64;
    let (m, e) = if ex == 0 { (f, -1074) } else { (f | (1 << 52), ex - 1075) };
    if m == 0 {
        return (0, 0);
    }
    let t = m.trailing_zeros();
    let m = m >> t;
    (if x < 0.0 { -m } else { m }, e + t as i32)
}

fn trim(m: &mut Vec<u32>) {
    while m.last() == Some(&0) {
        m.pop();
    }
}

fn cmp_mag(a: &[u32], b: &[u32]) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
}

fn add_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let (a, b) = if a.len() < b.len() { (b, a) } else { (a, b) };
    let mut r = Vec::with_capacity(a.len() + 1);
    let mut c = 0u64;
    for (i, &x) in a.iter().enumerate() {
        c += x as u64 + b.get(i).copied().unwrap_or(0) as u64;
        r.push(c as u32);
        c >>= 32;
    }
    if c > 0 {
        r.push(c as u32);
    }
    r
}

/// a - b, a >= b
fn sub_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut r = Vec::with_capacity(a.len());
    let mut c = 0i64;
    for (i, &x) in a.iter().enumerate() {
        c += x as i64 - b.get(i).copied().unwrap_or(0) as i64;
        r.push(c as u32);
        c >>= 32;
    }
    trim(&mut r);
    r
}

impl Big {
    pub fn zero() -> Big {
        Big { neg: false, m: Vec::new() }
    }

    /// m 2^s
    pub fn new(m: i64, s: u32) -> Big {
        let u = m.unsigned_abs();
        let mut v = vec![u as u32, (u >> 32) as u32];
        trim(&mut v);
        Big { neg: m < 0, m: v }.shl(s)
    }

    pub fn shl(&self, s: u32) -> Big {
        if self.m.is_empty() {
            return Big::zero();
        }
        let (w, b) = ((s / 32) as usize, s % 32);
        let mut r = vec![0u32; w];
        r.reserve(self.m.len() + 1);
        let mut c = 0u64;
        for &x in &self.m {
            c |= (x as u64) << b;
            r.push(c as u32);
            c >>= 32;
        }
        if c > 0 {
            r.push(c as u32);
        }
        Big { neg: self.neg, m: r }
    }

    pub fn sign(&self) -> i32 {
        if self.m.is_empty() {
            0
        } else if self.neg {
            -1
        } else {
            1
        }
    }

    pub fn neg(&self) -> Big {
        Big { neg: !self.neg && !self.m.is_empty(), m: self.m.clone() }
    }

    pub fn add(&self, o: &Big) -> Big {
        if self.neg == o.neg {
            return Big { neg: self.neg, m: add_mag(&self.m, &o.m) };
        }
        match cmp_mag(&self.m, &o.m) {
            Ordering::Equal => Big::zero(),
            Ordering::Greater => Big { neg: self.neg, m: sub_mag(&self.m, &o.m) },
            Ordering::Less => Big { neg: o.neg, m: sub_mag(&o.m, &self.m) },
        }
    }

    pub fn sub(&self, o: &Big) -> Big {
        self.add(&o.neg())
    }

    pub fn mul(&self, o: &Big) -> Big {
        if self.m.is_empty() || o.m.is_empty() {
            return Big::zero();
        }
        let mut r = vec![0u32; self.m.len() + o.m.len()];
        for (i, &x) in self.m.iter().enumerate() {
            if x == 0 {
                continue;
            }
            let mut c = 0u64;
            for (j, &y) in o.m.iter().enumerate() {
                c += x as u64 * y as u64 + r[i + j] as u64;
                r[i + j] = c as u32;
                c >>= 32;
            }
            r[i + o.m.len()] = c as u32;
        }
        trim(&mut r);
        Big { neg: self.neg != o.neg, m: r }
    }

    pub fn bits(&self) -> u64 {
        match self.m.last() {
            Some(t) => 32 * self.m.len() as u64 - t.leading_zeros() as u64,
            None => 0,
        }
    }

    /// (f, e) with f 2^e within a relative 2^-52 of the value and 2^-33 < |f| <= 1 (f = 0 for 0).
    pub fn approx(&self) -> (f64, i64) {
        let n = self.m.len();
        let mut t = 0u128;
        for k in 0..4 {
            t = (t << 32) | if k < n { self.m[n - 1 - k] as u128 } else { 0 };
        }
        // t 2^(32 (n - 4))
        let f = t as f64 / 2f64.powi(128);
        (if self.neg { -f } else { f }, 32 * n as i64)
    }

    /// self / d, truncated towards zero (d nonzero; 0 for d = 0). Knuth's algorithm D.
    pub fn div(&self, d: &Big) -> Big {
        if d.m.is_empty() || cmp_mag(&self.m, &d.m) == Ordering::Less {
            return Big::zero();
        }
        let neg = self.neg != d.neg;
        if d.m.len() == 1 {
            let mut r = 0u64;
            let mut q: Vec<u32> = self.m.iter().rev().map(|&x| {
                r = (r << 32) | x as u64;
                let t = r / d.m[0] as u64;
                r %= d.m[0] as u64;
                t as u32
            }).collect();
            q.reverse();
            trim(&mut q);
            return Big { neg: neg && !q.is_empty(), m: q };
        }
        let s = d.m[d.m.len() - 1].leading_zeros();
        let v = d.shl(s).m;
        let mut u = self.shl(s).m;
        u.push(0);
        let n = v.len();
        let mut q = vec![0u32; u.len() - n];
        for j in (0..q.len()).rev() {
            let t = ((u[j + n] as u64) << 32) | u[j + n - 1] as u64;
            let (mut qh, mut rh) = (t / v[n - 1] as u64, t % v[n - 1] as u64);
            while qh >> 32 != 0 || qh * v[n - 2] as u64 > ((rh << 32) | u[j + n - 2] as u64) {
                qh -= 1;
                rh += v[n - 1] as u64;
                if rh >> 32 != 0 {
                    break;
                }
            }
            let (mut b, mut c) = (0i64, 0u64);
            for i in 0..n {
                c += qh * v[i] as u64;
                b += u[i + j] as i64 - (c as u32) as i64;
                u[i + j] = b as u32;
                b >>= 32;
                c >>= 32;
            }
            b += u[j + n] as i64 - c as i64;
            u[j + n] = b as u32;
            if b < 0 {
                qh -= 1;
                let mut c = 0u64;
                for i in 0..n {
                    c += u[i + j] as u64 + v[i] as u64;
                    u[i + j] = c as u32;
                    c >>= 32;
                }
                u[j + n] = u[j + n].wrapping_add(c as u32);
            }
            q[j] = qh as u32;
        }
        trim(&mut q);
        Big { neg: neg && !q.is_empty(), m: q }
    }
}

/// a / b as a double (b nonzero), relative error below 2^-51 unless it under- or overflows.
pub fn ratio(a: &Big, b: &Big) -> f64 {
    let ((x, i), (y, j)) = (a.approx(), b.approx());
    if x == 0.0 || y == 0.0 {
        return 0.0;
    }
    let mut e = i - j;
    let mut r = x / y;
    while e > 0 && r.is_finite() {
        let k = e.min(512);
        r *= 2f64.powi(k as i32);
        e -= k;
    }
    while e < 0 && r != 0.0 {
        let k = (-e).min(512);
        r *= 2f64.powi(-(k as i32));
        e += k;
    }
    r
}

/// Doubles as integers over a common power of two: x[i] = r[i] 2^e.
pub fn integers(xs: &[f64]) -> (Vec<Big>, i32) {
    let e = xs.iter().fold(i32::MAX, |e, &x| lowest(e, x));
    (xs.iter().map(|&x| integer(x, e)).collect(), if e == i32::MAX { 0 } else { e })
}

/// The smaller of e and the exponent of x (if that isn't 0).
pub fn lowest(e: i32, x: f64) -> i32 {
    let (m, k) = decompose(x);
    if m == 0 { e } else { e.min(k) }
}

/// x / 2^e, for an e that is at most the exponent of x.
pub fn integer(x: f64, e: i32) -> Big {
    let (m, k) = decompose(x);
    if m == 0 { Big::zero() } else { Big::new(m, (k - e) as u32) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn big(x: i128) -> Big {
        let u = x.unsigned_abs();
        let mut m: Vec<u32> = (0..4).map(|k| (u >> (32 * k)) as u32).collect();
        trim(&mut m);
        Big { neg: x < 0, m }
    }

    #[test]
    fn arithmetic() {
        let mut s = 1u64;
        let mut next = || {
            s = s.wrapping_mul(0x9e37_79b9_7f4a_7c15).wrapping_add(1);
            let x = s ^ (s >> 29);
            // (also limbs of all ones or zeros, for the carries)
            let x = match x % 5 { 0 => x | 0xffff_ffff_0000, 1 => x & !0xffff_ffff_0000, _ => x };
            (x as i64 >> (x % 61)) as i128
        };
        for _ in 0..200_000 {
            let (a, b, c) = (next(), next(), next());
            let (x, y, z) = (big(a), big(b), big(c));
            assert_eq!(x.add(&y), big(a + b));
            assert_eq!(x.sub(&y), big(a - b));
            assert_eq!(x.mul(&y), big(a * b));
            assert_eq!(x.mul(&y).sign(), (a * b).signum() as i32);
            let p = x.mul(&y).add(&z);
            assert_eq!(p, big(a * b + c));
            if c != 0 {
                assert_eq!(p.div(&z), big((a * b + c) / c));
                // a divisor longer than a word, and a long dividend: (q d + r) / d = q for 0 <= r < d
                let d = y.mul(&z);
                if b != 0 {
                    let d = if d.sign() < 0 { d.neg() } else { d };
                    let r = big(a.abs() % (b * c).abs());
                    let q = x.mul(&x).mul(&big(a.abs()));
                    assert_eq!(q.mul(&d).add(&r).div(&d), q);
                }
                assert!((ratio(&p, &z) - (a * b + c) as f64 / c as f64).abs() <= 4e-16 * ((a * b + c) as f64 / c as f64).abs());
                assert!((ratio(&p.shl(700), &z.shl(300)) / 2f64.powi(400) - ratio(&p, &z)).abs() <= 1e-15 * ratio(&p, &z).abs());
            }
            assert_eq!(x.shl(77).div(&Big::new(1, 77)), x);
        }
    }

    #[test]
    fn doubles() {
        for x in [0.0, 1.0, -3.5, 5e-324, f64::MIN_POSITIVE, f64::MAX, -0.1, 1e300] {
            let (m, e) = decompose(x);
            assert_eq!(crate::space::scale2(m as f64, e), x);
        }
        let (v, e) = integers(&[5e-324, 1.0, -f64::MAX, 0.0]);
        assert_eq!((v[0].clone(), v[1].clone(), v[3].sign(), e), (Big::new(1, 0), Big::new(1, 1074), 0, -1074));
        assert_eq!(v[2].neg(), Big::new((1 << 53) - 1, 971 + 1074));
    }
}
