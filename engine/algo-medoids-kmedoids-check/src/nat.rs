//! Nonnegative big numbers: whole multiples of 2^-2148, base 2^32, least significant digit first. Grows as needed.
use std::cmp::Ordering;

pub const UNIT: usize = 2148;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Nat(Vec<u32>);

/// A number of the input.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Num {
    F(f64),
    I(i64),
}

impl Num {
    /// |x|
    pub fn size(self) -> Nat {
        match self {
            Num::I(x) => Nat::int(x.unsigned_abs() as u128),
            Num::F(x) => {
                let (b, f) = ((x.to_bits() >> 52 & 2047) as usize, x.to_bits() % (1 << 52));
                if b == 0 { Nat::raw(f as u128).up(UNIT - 1074) } else { Nat::raw((f + (1 << 52)) as u128).up(UNIT - 1075 + b) }
            }
        }
    }
    pub fn below_zero(self) -> bool {
        match self {
            Num::I(x) => x < 0,
            Num::F(x) => x < 0.0,
        }
    }
}

impl Nat {
    fn raw(x: u128) -> Nat {
        Nat((0..4).map(|i| (x >> (32 * i)) as u32).collect()).trim()
    }
    pub fn int(x: u128) -> Nat {
        Nat::raw(x).up(UNIT)
    }
    pub fn zero() -> Nat {
        Nat(Vec::new())
    }
    pub fn is_zero(&self) -> bool {
        self.0.is_empty()
    }
    fn trim(mut self) -> Nat {
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
        self
    }
    /// times 2^s
    pub fn up(&self, s: usize) -> Nat {
        let mut r = vec![0u32; s / 32];
        let mut c = 0u64;
        for &d in &self.0 {
            c |= (d as u64) << (s % 32);
            r.push(c as u32);
            c >>= 32;
        }
        r.push(c as u32);
        Nat(r).trim()
    }
    pub fn add(&mut self, o: &Nat) {
        if self.0.len() < o.0.len() {
            self.0.resize(o.0.len(), 0);
        }
        let mut c = 0u64;
        for (i, a) in self.0.iter_mut().enumerate() {
            if i >= o.0.len() && c == 0 {
                return;
            }
            c += *a as u64 + o.0.get(i).copied().unwrap_or(0) as u64;
            *a = c as u32;
            c >>= 32;
        }
        if c > 0 {
            self.0.push(c as u32);
        }
    }
    /// |self - o|
    pub fn apart(&self, o: &Nat) -> Nat {
        let (a, b) = if *self >= *o { (self, o) } else { (o, self) };
        let mut c = 0i64;
        let r = a.0.iter().enumerate().map(|(i, &x)| {
            c += x as i64 - b.0.get(i).copied().unwrap_or(0) as i64;
            let d = c as u32;
            c >>= 32;
            d
        });
        Nat(r.collect()).trim()
    }
    /// The product, which must be a multiple of 2^-2148.
    pub fn mul(&self, o: &Nat) -> Nat {
        let mut r = vec![0u32; self.0.len() + o.0.len() + 1];
        for (i, &a) in self.0.iter().enumerate().filter(|a| *a.1 != 0) {
            let mut c = 0u64;
            for (j, x) in r[i..].iter_mut().enumerate() {
                c += *x as u64;
                if let Some(&b) = o.0.get(j) {
                    c += a as u64 * b as u64;
                } else if c >> 32 == 0 {
                    *x = c as u32;
                    break;
                }
                *x = c as u32;
                c >>= 32;
            }
        }
        // 2148 = 67 * 32 + 4
        let r = Nat(r).trim();
        assert!(r.0.iter().take(67).all(|&d| d == 0) && r.0.get(67).is_none_or(|d| d % 16 == 0), "not a multiple of the unit");
        Nat(r.up(28).0.into_iter().skip(68).collect()).trim()
    }
    pub fn times(&self, x: u64) -> Nat {
        self.mul(&Nat::int(x as u128))
    }
}

impl Ord for Nat {
    fn cmp(&self, o: &Nat) -> Ordering {
        self.0.len().cmp(&o.0.len()).then_with(|| self.0.iter().rev().cmp(o.0.iter().rev()))
    }
}
impl PartialOrd for Nat {
    fn partial_cmp(&self, o: &Nat) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

/// Is f the double nearest to x, ties to even (infinity from half a unit above the largest double)?
pub fn nearest(x: &Nat, f: f64) -> bool {
    if f.is_nan() || f < 0.0 {
        return false;
    }
    let size = |f: f64| if f == f64::INFINITY { Nat::int(1).up(1024) } else { Num::F(f).size() };
    let twice = x.up(1);
    let ok = |a: f64, b: f64, side: Ordering| {
        let mut mid = size(a);
        mid.add(&size(b));
        let c = twice.cmp(&mid);
        c == side || (c == Ordering::Equal && f.to_bits() % 2 == 0)
    };
    (f == 0.0 || ok(f.next_down(), f, Ordering::Greater)) && (f == f64::INFINITY || ok(f, f.next_up(), Ordering::Less))
}
