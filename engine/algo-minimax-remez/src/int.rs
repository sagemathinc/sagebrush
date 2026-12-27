//! Just enough exact arithmetic for the certificates: signed integers of any size
//! (schoolbook) and dyadic numbers n * 2^e.

use std::cmp::Ordering;

/// Sign and magnitude, little-endian 64-bit limbs without leading zeros.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Int {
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
    let mut r = Vec::with_capacity(a.len() + 1);
    let mut c = 0u128;
    for (i, &x) in a.iter().enumerate() {
        let s = x as u128 + b.get(i).copied().unwrap_or(0) as u128 + c;
        r.push(s as u64);
        c = s >> 64;
    }
    if c != 0 {
        r.push(c as u64);
    }
    r
}

/// a - b for a >= b.
fn sub_mag(a: &[u64], b: &[u64]) -> Vec<u64> {
    let mut r = Vec::with_capacity(a.len());
    let mut borrow = false;
    for (i, &x) in a.iter().enumerate() {
        let (d, o1) = x.overflowing_sub(b.get(i).copied().unwrap_or(0));
        let (d, o2) = d.overflowing_sub(borrow as u64);
        r.push(d);
        borrow = o1 || o2;
    }
    trim(&mut r);
    r
}

impl Int {
    pub fn zero() -> Int {
        Int::default()
    }

    pub fn from_u64(x: u64) -> Int {
        let mut mag = vec![x];
        trim(&mut mag);
        Int { neg: false, mag }
    }

    /// -1, 0 or 1.
    pub fn signum(&self) -> i32 {
        match (self.mag.is_empty(), self.neg) {
            (true, _) => 0,
            (_, true) => -1,
            _ => 1,
        }
    }

    pub fn neg(mut self) -> Int {
        self.neg = !self.neg && !self.mag.is_empty();
        self
    }

    pub fn abs(mut self) -> Int {
        self.neg = false;
        self
    }

    /// Its length in 64-bit limbs.
    pub fn limbs(&self) -> usize {
        self.mag.len()
    }

    /// The limbs its memory has room for.
    pub fn room(&self) -> usize {
        self.mag.capacity()
    }

    pub fn add(&self, o: &Int) -> Int {
        if self.neg == o.neg {
            return Int { neg: self.neg, mag: add_mag(&self.mag, &o.mag) };
        }
        match cmp_mag(&self.mag, &o.mag) {
            Ordering::Equal => Int::zero(),
            Ordering::Greater => Int { neg: self.neg, mag: sub_mag(&self.mag, &o.mag) },
            Ordering::Less => Int { neg: o.neg, mag: sub_mag(&o.mag, &self.mag) },
        }
    }

    pub fn mul(&self, o: &Int) -> Int {
        if self.mag.is_empty() || o.mag.is_empty() {
            return Int::zero();
        }
        let (a, b) = if self.mag.len() >= o.mag.len() { (&self.mag, &o.mag) } else { (&o.mag, &self.mag) };
        let mut r = vec![0u64; a.len() + b.len()];
        for (j, &y) in b.iter().enumerate() {
            if y == 0 {
                continue;
            }
            let mut c = 0u128;
            for (z, &x) in r[j..].iter_mut().zip(a) {
                let t = x as u128 * y as u128 + *z as u128 + c;
                *z = t as u64;
                c = t >> 64;
            }
            r[j + a.len()] = c as u64;
        }
        trim(&mut r);
        Int { neg: self.neg != o.neg, mag: r }
    }

    pub fn shl(&self, s: u64) -> Int {
        if self.mag.is_empty() || s == 0 {
            return self.clone();
        }
        let (w, b) = ((s / 64) as usize, (s % 64) as u32);
        let mut r = Vec::with_capacity(w + self.mag.len() + 1);
        r.resize(w, 0u64);
        if b == 0 {
            r.extend_from_slice(&self.mag);
        } else {
            let mut c = 0u64;
            for &x in &self.mag {
                r.push((x << b) | c);
                c = x >> (64 - b);
            }
            if c != 0 {
                r.push(c);
            }
        }
        Int { neg: self.neg, mag: r }
    }

    fn trailing_zeros(&self) -> u64 {
        for (i, &x) in self.mag.iter().enumerate() {
            if x != 0 {
                return i as u64 * 64 + x.trailing_zeros() as u64;
            }
        }
        0
    }

    /// Division by 2^s, for s at most the number of trailing zeros.
    fn shr_exact(&self, s: u64) -> Int {
        let (w, b) = ((s / 64) as usize, (s % 64) as u32);
        let src = self.mag.get(w..).unwrap_or(&[]);
        let mut r: Vec<u64> = (0..src.len())
            .map(|i| if b == 0 { src[i] } else { (src[i] >> b) | (src.get(i + 1).copied().unwrap_or(0) << (64 - b)) })
            .collect();
        trim(&mut r);
        Int { neg: self.neg, mag: r }
    }
}

/// The number n * 2^e.
#[derive(Clone, Debug)]
pub struct Dyadic {
    pub n: Int,
    pub e: i64,
}

impl Dyadic {
    pub fn zero() -> Dyadic {
        Dyadic { n: Int::zero(), e: 0 }
    }

    /// The exact value of a finite double (0 for the others, which callers exclude).
    pub fn from_f64(x: f64) -> Dyadic {
        if x == 0.0 || !x.is_finite() {
            return Dyadic::zero();
        }
        let bits = x.to_bits();
        let be = ((bits >> 52) & 0x7ff) as i64;
        let frac = bits & ((1u64 << 52) - 1);
        let (m, e) = if be == 0 { (frac, -1074) } else { (frac | (1u64 << 52), be - 1075) };
        let tz = m.trailing_zeros();
        let n = Int::from_u64(m >> tz);
        Dyadic { n: if x < 0.0 { n.neg() } else { n }, e: e + tz as i64 }
    }

    pub fn from_dd(x: crate::dd::Dd) -> Dyadic {
        Dyadic::from_f64(x.hi).add(&Dyadic::from_f64(x.lo))
    }

    pub fn signum(&self) -> i32 {
        self.n.signum()
    }

    pub fn neg(self) -> Dyadic {
        Dyadic { n: self.n.neg(), e: self.e }
    }

    pub fn abs(self) -> Dyadic {
        Dyadic { n: self.n.abs(), e: self.e }
    }

    pub fn add(&self, o: &Dyadic) -> Dyadic {
        if self.signum() == 0 {
            return o.clone();
        }
        if o.signum() == 0 {
            return self.clone();
        }
        let e = self.e.min(o.e);
        Dyadic { n: self.n_at(e).add(&o.n_at(e)), e }
    }

    pub fn sub(&self, o: &Dyadic) -> Dyadic {
        self.add(&o.clone().neg())
    }

    pub fn mul(&self, o: &Dyadic) -> Dyadic {
        Dyadic { n: self.n.mul(&o.n), e: self.e + o.e }
    }

    /// Multiply by 2^s.
    pub fn shift(mut self, s: i64) -> Dyadic {
        self.e += s;
        self
    }

    /// The value as m * 2^e with m a double, |m| < 2^65, correct to about 2^-52 relative.
    pub fn rounded(&self) -> (f64, i64) {
        let top = self.n.mag.iter().rev().take(2);
        let m = top.fold(0.0, |m, limb| m * 2f64.powi(64) + *limb as f64);
        let e = 64 * (self.n.mag.len().saturating_sub(2)) as i64 + self.e;
        let k = crate::dd::ilogb(m);
        let m = crate::dd::ldexp(m, -k);
        (if self.n.neg { -m } else { m }, e + k)
    }

    /// n with the exponent e <= self.e.
    pub fn n_at(&self, e: i64) -> Int {
        self.n.shl((self.e - e).max(0) as u64)
    }

    /// Remove the factors of 2 from n.
    pub fn reduced(&self) -> Dyadic {
        let t = self.n.trailing_zeros();
        if t == 0 {
            return self.clone();
        }
        Dyadic { n: self.n.shr_exact(t), e: self.e + t as i64 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn big(x: i128) -> Int {
        let m = x.unsigned_abs();
        let lo = Int::from_u64(m as u64);
        let r = lo.add(&Int::from_u64((m >> 64) as u64).shl(64));
        if x < 0 {
            r.neg()
        } else {
            r
        }
    }

    #[test]
    fn agrees_with_i128() {
        let mut s = 1u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let bits = s >> 58;
            ((s >> 5) as i64 as i128 - (1i128 << 58)) >> bits.min(57)
        };
        for _ in 0..20_000 {
            let (a, b, c) = (next(), next(), next());
            assert_eq!(big(a).mul(&big(b)).add(&big(c)), big(a * b + c));
            assert_eq!(big(a).add(&big(b).neg()), big(a - b));
            let e = (c.unsigned_abs() % 60) as u64;
            assert_eq!(big(a).shl(e), big(a << e));
            // (a+b)^3 by two routes, beyond 128 bits
            let t = big(a).add(&big(b));
            let cube = t.mul(&t).mul(&t);
            let three = Int::from_u64(3);
            let sum = big(a * a)
                .mul(&big(a))
                .add(&three.mul(&big(a * a)).mul(&big(b)))
                .add(&three.mul(&big(a)).mul(&big(b * b)))
                .add(&big(b * b).mul(&big(b)));
            assert_eq!(cube, sum);
            assert_eq!(cube.signum(), (a + b).signum() as i32);
        }
    }

    #[test]
    fn doubles_are_exact() {
        for x in [1.0, -0.1, 5e-324, 1.7976931348623157e308, 2.2250738585072014e-308, 3.5] {
            let d = Dyadic::from_f64(x);
            assert_eq!(d.sub(&Dyadic::from_f64(x)).signum(), 0);
            // x + x = 2x
            assert_eq!(d.add(&d).sub(&d.clone().shift(1)).signum(), 0);
            let r = Dyadic { n: d.n.shl(200), e: d.e - 200 }.reduced();
            assert_eq!((r.n, r.e), (d.n, d.e));
        }
    }
}
