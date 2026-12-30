//! A small signed integer of any size. Used only where the fixed-width paths of `pred` do not fit,
//! and for the exact crossing point in an error. Schoolbook arithmetic: the numbers have at most about
//! 140 limbs.

use std::cmp::Ordering;

/// A signed integer: sign and magnitude, least significant limb first, no leading zero limbs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Big {
    neg: bool,
    mag: Vec<u64>,
}

fn trim(v: &mut Vec<u64>) {
    while v.last() == Some(&0) {
        v.pop();
    }
}

fn cmp_mag(a: &[u64], b: &[u64]) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
}

fn add_mag(a: &[u64], b: &[u64]) -> Vec<u64> {
    let (a, b) = if a.len() >= b.len() { (a, b) } else { (b, a) };
    let mut out = Vec::with_capacity(a.len() + 1);
    let mut carry = false;
    for (i, &x) in a.iter().enumerate() {
        let (s, c1) = x.overflowing_add(b.get(i).copied().unwrap_or(0));
        let (s, c2) = s.overflowing_add(carry as u64);
        carry = c1 | c2;
        out.push(s);
    }
    if carry {
        out.push(1);
    }
    out
}

/// a - b for a >= b.
fn sub_mag(a: &[u64], b: &[u64]) -> Vec<u64> {
    let mut out = Vec::with_capacity(a.len());
    let mut borrow = false;
    for (i, &x) in a.iter().enumerate() {
        let (s, c1) = x.overflowing_sub(b.get(i).copied().unwrap_or(0));
        let (s, c2) = s.overflowing_sub(borrow as u64);
        borrow = c1 | c2;
        out.push(s);
    }
    trim(&mut out);
    out
}

fn shr_mag(v: &mut Vec<u64>, bits: usize) {
    let (limbs, r) = (bits / 64, bits % 64);
    if limbs >= v.len() {
        v.clear();
        return;
    }
    v.drain(..limbs);
    if r > 0 {
        let mut high = 0u64;
        for x in v.iter_mut().rev() {
            let low = *x << (64 - r);
            *x = (*x >> r) | high;
            high = low;
        }
    }
    trim(v);
}

fn trailing_zeros(v: &[u64]) -> usize {
    match v.iter().position(|&x| x != 0) {
        Some(i) => i * 64 + v[i].trailing_zeros() as usize,
        None => 0,
    }
}

impl Big {
    pub fn zero() -> Big {
        Big { neg: false, mag: Vec::new() }
    }

    /// m * 2^shift.
    pub fn shifted(m: i64, shift: usize) -> Big {
        if m == 0 {
            return Big::zero();
        }
        let wide = (m.unsigned_abs() as u128) << (shift % 64);
        let mut mag = vec![0u64; shift / 64];
        mag.push(wide as u64);
        mag.push((wide >> 64) as u64);
        trim(&mut mag);
        Big { neg: m < 0, mag }
    }

    fn make(neg: bool, mut mag: Vec<u64>) -> Big {
        trim(&mut mag);
        Big { neg: neg && !mag.is_empty(), mag }
    }

    pub fn signum(&self) -> i32 {
        match (self.mag.is_empty(), self.neg) {
            (true, _) => 0,
            (_, true) => -1,
            _ => 1,
        }
    }

    pub fn neg(&self) -> Big {
        Big::make(!self.neg, self.mag.clone())
    }

    pub fn add(&self, o: &Big) -> Big {
        if self.neg == o.neg {
            return Big::make(self.neg, add_mag(&self.mag, &o.mag));
        }
        match cmp_mag(&self.mag, &o.mag) {
            Ordering::Equal => Big::zero(),
            Ordering::Greater => Big::make(self.neg, sub_mag(&self.mag, &o.mag)),
            Ordering::Less => Big::make(o.neg, sub_mag(&o.mag, &self.mag)),
        }
    }

    pub fn sub(&self, o: &Big) -> Big {
        self.add(&o.neg())
    }

    pub fn mul(&self, o: &Big) -> Big {
        if self.mag.is_empty() || o.mag.is_empty() {
            return Big::zero();
        }
        let mut out = vec![0u64; self.mag.len() + o.mag.len()];
        for (i, &x) in self.mag.iter().enumerate() {
            let mut carry = 0u128;
            for (j, &y) in o.mag.iter().enumerate() {
                let t = x as u128 * y as u128 + out[i + j] as u128 + carry;
                out[i + j] = t as u64;
                carry = t >> 64;
            }
            out[i + o.mag.len()] = carry as u64;
        }
        Big::make(self.neg != o.neg, out)
    }

    fn shl(&self, bits: usize) -> Big {
        self.mul(&Big::shifted(1, bits))
    }

    /// Decimal digits, with a minus sign for negative numbers.
    pub fn to_decimal(&self) -> String {
        if self.mag.is_empty() {
            return "0".into();
        }
        const CHUNK: u64 = 10_000_000_000_000_000_000;
        let mut m = self.mag.clone();
        let mut parts = Vec::new();
        while !m.is_empty() {
            let mut rem = 0u128;
            for x in m.iter_mut().rev() {
                let cur = (rem << 64) | *x as u128;
                *x = (cur / CHUNK as u128) as u64;
                rem = cur % CHUNK as u128;
            }
            trim(&mut m);
            parts.push(rem as u64);
        }
        let mut s = String::new();
        if self.neg {
            s.push('-');
        }
        for (i, p) in parts.iter().rev().enumerate() {
            if i == 0 {
                s.push_str(&p.to_string());
            } else {
                s.push_str(&format!("{p:019}"));
            }
        }
        s
    }
}

/// Greatest common divisor (binary algorithm: Brent and Zimmermann, Modern Computer Arithmetic, Algorithm 1.18).
fn gcd_mag(mut a: Vec<u64>, mut b: Vec<u64>) -> Vec<u64> {
    if a.is_empty() {
        return b;
    }
    if b.is_empty() {
        return a;
    }
    let (za, zb) = (trailing_zeros(&a), trailing_zeros(&b));
    shr_mag(&mut a, za);
    shr_mag(&mut b, zb);
    loop {
        match cmp_mag(&a, &b) {
            Ordering::Equal => break,
            Ordering::Less => std::mem::swap(&mut a, &mut b),
            Ordering::Greater => {}
        }
        a = sub_mag(&a, &b);
        let z = trailing_zeros(&a);
        shr_mag(&mut a, z);
    }
    Big { neg: false, mag: a }.shl(za.min(zb)).mag
}

/// Exact quotient a / b when b divides a, one limb at a time from the low end (Jebelean's method, as described in
/// Brent and Zimmermann, section 1.4.5).
fn div_exact(a: &[u64], b: &[u64]) -> Vec<u64> {
    let mut a = a.to_vec();
    let mut b = b.to_vec();
    let z = trailing_zeros(&b);
    shr_mag(&mut a, z);
    shr_mag(&mut b, z);
    if b.is_empty() || a.len() < b.len() {
        return Vec::new();
    }
    // b is odd now. inv = b^-1 mod 2^64 by Newton's iteration from 1 (Brent and Zimmermann, section 2.5): the number
    // of correct bits doubles from 1 to 64.
    let mut inv = 1u64;
    for _ in 0..6 {
        inv = inv.wrapping_mul(2u64.wrapping_sub(b[0].wrapping_mul(inv)));
    }
    let n = a.len() - b.len() + 1;
    let mut q = Vec::with_capacity(n);
    for i in 0..n {
        let d = a[i].wrapping_mul(inv);
        q.push(d);
        let mut carry = 0u64;
        for k in i..a.len() {
            let y = b.get(k - i).copied().unwrap_or(0);
            if k - i >= b.len() && carry == 0 {
                break;
            }
            let t = d as u128 * y as u128 + carry as u128;
            let (s, under) = a[k].overflowing_sub(t as u64);
            a[k] = s;
            carry = (t >> 64) as u64 + under as u64;
        }
    }
    trim(&mut q);
    q
}

/// An exact rational number in lowest terms, with a positive denominator.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rational {
    pub num: Big,
    pub den: Big,
}

impl Rational {
    /// (n / d) * 2^e in lowest terms; d must not be zero (then 0/1 is returned).
    pub(crate) fn new(n: &Big, d: &Big, e: i32) -> Rational {
        if d.mag.is_empty() || n.mag.is_empty() {
            return Rational { num: Big::zero(), den: Big::shifted(1, 0) };
        }
        let neg = n.neg != d.neg;
        let (n, d) = if e >= 0 { (n.shl(e as usize), d.clone()) } else { (n.clone(), d.shl(e.unsigned_abs() as usize)) };
        let g = gcd_mag(n.mag.clone(), d.mag.clone());
        Rational { num: Big::make(neg, div_exact(&n.mag, &g)), den: Big::make(false, div_exact(&d.mag, &g)) }
    }
}

impl std::fmt::Display for Rational {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}/{}", self.num.to_decimal(), self.den.to_decimal())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arithmetic() {
        let mut s = 7u64;
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s as i64 >> (s % 60)
        };
        for _ in 0..2000 {
            let (a, b, c) = (next(), next(), next());
            let (x, y, z) = (Big::shifted(a, 0), Big::shifted(b, 0), Big::shifted(c, 0));
            let want = a as i128 * b as i128 + c as i128;
            assert_eq!(x.mul(&y).add(&z).to_decimal(), want.to_string());
            assert_eq!(x.mul(&y).sub(&z).to_decimal(), (a as i128 * b as i128 - c as i128).to_string());
            // (a b c) / (b c) = a, through the gcd and the exact division
            if b != 0 && c != 0 {
                let d = y.mul(&z);
                let r = Rational::new(&x.mul(&d).mul(&d), &d.mul(&d), 0);
                assert_eq!(r.to_string(), format!("{a}/1"));
            }
        }
        assert_eq!(Rational::new(&Big::shifted(6, 0), &Big::shifted(-4, 0), 0).to_string(), "-3/2");
        assert_eq!(Rational::new(&Big::shifted(3, 0), &Big::shifted(3, 70), 3).to_string(), "1/147573952589676412928");
    }
}
