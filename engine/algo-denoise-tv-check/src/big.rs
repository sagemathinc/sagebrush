//! Integers of any length, slow and short: sign and digits in base 2^32, lowest first, no zero at the top.
use std::cmp::Ordering;

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Big {
    neg: bool,
    mag: Vec<u32>,
}

fn trim(mut v: Vec<u32>) -> Vec<u32> {
    while v.last() == Some(&0) {
        v.pop();
    }
    v
}
fn order(a: &[u32], b: &[u32]) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
}
fn plus(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut carry = 0u64;
    let mut v: Vec<u32> = (0..a.len().max(b.len()) + 1)
        .map(|i| {
            carry += *a.get(i).unwrap_or(&0) as u64 + *b.get(i).unwrap_or(&0) as u64;
            let d = carry as u32;
            carry >>= 32;
            d
        })
        .collect();
    v = trim(v);
    v
}
/// a >= b
fn minus(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut borrow = 0i64;
    trim(a.iter().enumerate().map(|(i, d)| {
        let t = *d as i64 - *b.get(i).unwrap_or(&0) as i64 + borrow;
        borrow = t >> 32;
        t as u32
    }).collect())
}

impl Big {
    pub fn of(v: i128) -> Big {
        let a = v.unsigned_abs();
        Big { neg: v < 0, mag: trim((0..4).map(|i| (a >> (32 * i)) as u32).collect()) }
    }
    pub fn zero() -> Big {
        Big::default()
    }
    /// x * 2^-e for a double that is a multiple of 2^e
    pub fn double(x: f64, e: i32) -> Option<Big> {
        let (m, k) = parts(x);
        if m == 0 {
            return Some(Big::zero());
        }
        (k >= e).then(|| Big::of(m as i128).shl((k - e) as usize))
    }
    pub fn sign(&self) -> i32 {
        if self.mag.is_empty() { 0 } else if self.neg { -1 } else { 1 }
    }
    pub fn neg(&self) -> Big {
        Big { neg: !self.neg && !self.mag.is_empty(), mag: self.mag.clone() }
    }
    pub fn abs(&self) -> Big {
        Big { neg: false, mag: self.mag.clone() }
    }
    pub fn add(&self, o: &Big) -> Big {
        if self.neg == o.neg {
            return Big { neg: self.neg, mag: plus(&self.mag, &o.mag) };
        }
        match order(&self.mag, &o.mag) {
            Ordering::Equal => Big::zero(),
            Ordering::Greater => Big { neg: self.neg, mag: minus(&self.mag, &o.mag) },
            Ordering::Less => Big { neg: o.neg, mag: minus(&o.mag, &self.mag) },
        }
    }
    pub fn sub(&self, o: &Big) -> Big {
        self.add(&o.neg())
    }
    pub fn mul(&self, o: &Big) -> Big {
        let mut v = vec![0u32; self.mag.len() + o.mag.len()];
        for (i, a) in self.mag.iter().enumerate() {
            let mut carry = 0u64;
            for (j, b) in o.mag.iter().enumerate() {
                carry += v[i + j] as u64 + *a as u64 * *b as u64;
                v[i + j] = carry as u32;
                carry >>= 32;
            }
            v[i + o.mag.len()] = carry as u32;
        }
        let mag = trim(v);
        Big { neg: self.neg != o.neg && !mag.is_empty(), mag }
    }
    pub fn times(&self, k: i128) -> Big {
        self.mul(&Big::of(k))
    }
    pub fn shl(&self, s: usize) -> Big {
        let mut v = vec![0; s / 32];
        v.extend(&self.mag);
        Big { neg: self.neg, mag: trim(v) }.times(1 << (s % 32))
    }
    pub fn order(&self, o: &Big) -> Ordering {
        self.sub(o).sign().cmp(&0)
    }
    /// The largest s with s^2 <= self, bit by bit.
    pub fn root(&self) -> Big {
        let mut s = Big::zero();
        for bit in (0..self.mag.len() * 16).rev() {
            let t = s.add(&Big::of(1).shl(bit));
            if t.mul(&t).order(self) != Ordering::Greater {
                s = t;
            }
        }
        s
    }
}

/// x = m 2^e
pub fn parts(x: f64) -> (i64, i32) {
    let b = x.abs().to_bits();
    let (f, low) = ((b >> 52) as i32, (b % (1 << 52)) as i64);
    let (mut m, mut e) = if f == 0 { (low, -1074) } else { (low + (1 << 52), f - 1075) };
    if m == 0 {
        return (0, 0);
    }
    while m % 2 == 0 {
        (m, e) = (m / 2, e + 1);
    }
    (if x < 0.0 { -m } else { m }, e)
}

/// The largest e at most `start` such that all numbers are multiples of 2^e.
pub fn unit<'a>(start: i32, x: impl IntoIterator<Item = &'a f64>) -> i32 {
    x.into_iter().map(|v| parts(*v)).filter(|p| p.0 != 0).fold(start, |e, p| e.min(p.1))
}

#[test]
fn arithmetic() {
    let mut s = 88172645463325252u64; // xorshift, Marsaglia 2003
    let mut next = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s as i64 >> (s % 60)) as i128
    };
    for _ in 0..3000 {
        let (a, b) = (next(), next());
        let (x, y) = (Big::of(a), Big::of(b));
        assert_eq!(x.add(&y), Big::of(a + b));
        assert_eq!(x.sub(&y), Big::of(a - b));
        assert_eq!(x.mul(&y), Big::of(a * b));
        assert_eq!(x.order(&y), a.cmp(&b));
        let r = x.mul(&x).add(&y.abs()).root();
        assert!(r.mul(&r).order(&x.mul(&x).add(&y.abs())) != Ordering::Greater);
        let r = r.add(&Big::of(1));
        assert!(r.mul(&r).order(&x.mul(&x).add(&y.abs())) == Ordering::Greater);
    }
    assert_eq!(Big::of(-5).shl(70), Big::of(-5).mul(&Big::of(1 << 70)));
    assert_eq!(Big::double(-0.75, -4), Some(Big::of(-12)));
    assert_eq!(Big::double(0.75, 0), None);
}
