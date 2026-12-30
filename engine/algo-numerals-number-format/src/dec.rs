//! Finite decimals: the exact expansion of a double, its shortest form, and rounding of digit strings.
use crate::Error;
use std::cmp::Ordering;

/// Which decimal stands for a double.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Basis {
    /// The exact value of the double.
    #[default]
    Exact,
    /// The shortest decimal that reads back as the double.
    AsPrinted,
}

/// Rounding modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Mode {
    /// To nearest, ties to the even digit.
    #[default]
    HalfEven,
    /// To nearest, ties away from zero.
    HalfUp,
    /// Toward zero.
    Down,
    /// Away from zero.
    Up,
    /// Toward minus infinity.
    Floor,
    /// Toward plus infinity.
    Ceiling,
}

/// A finite decimal: +-0.d1d2..dn * 10^point, d1 and dn nonzero; zero has no digits.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Dec {
    neg: bool,
    digits: Vec<u8>,
    point: i32,
}

const LIMB: u64 = 1_000_000_000;

/// The digits of m * f^k, most significant first, for m < 2^63 and f in {2, 5}.
fn power_digits(m: u64, f: u64, k: u32) -> Vec<u8> {
    // (little-endian limbs of nine digits; steps of 5^13 and 2^30 keep limb*step + carry below 2^64)
    let mut n: Vec<u64> = Vec::with_capacity(8);
    let mut r = m;
    while r > 0 {
        n.push(r % LIMB);
        r /= LIMB;
    }
    let step = if f == 5 { 13 } else { 30 };
    let mut left = k;
    while left > 0 {
        let j = left.min(step);
        left -= j;
        let by = f.pow(j);
        let mut carry = 0u64;
        for limb in n.iter_mut() {
            let t = *limb * by + carry;
            *limb = t % LIMB;
            carry = t / LIMB;
        }
        while carry > 0 {
            n.push(carry % LIMB);
            carry /= LIMB;
        }
    }
    let mut out = Vec::with_capacity(n.len() * 9);
    for (i, &limb) in n.iter().rev().enumerate() {
        let mut buf = [0u8; 9];
        let mut t = limb;
        for b in buf.iter_mut().rev() {
            *b = (t % 10) as u8;
            t /= 10;
        }
        let skip = if i == 0 { buf.iter().take_while(|&&d| d == 0).count() } else { 0 };
        out.extend_from_slice(&buf[skip..]);
    }
    out
}

impl Dec {
    /// From a sign, digits (0..=9, any zeros around) and the place of the point; |point| must stay far from i32's ends.
    pub(crate) fn new(neg: bool, mut digits: Vec<u8>, mut point: i32) -> Dec {
        while digits.last() == Some(&0) {
            digits.pop();
        }
        let lead = digits.iter().take_while(|&&d| d == 0).count();
        if lead > 0 {
            digits.drain(..lead);
            point -= lead as i32;
        }
        if digits.is_empty() {
            point = 0;
        }
        Dec { neg, digits, point }
    }

    /// The decimal of a finite double in the given basis.
    pub fn from_f64(x: f64, basis: Basis) -> Result<Dec, Error> {
        match basis {
            Basis::Exact => Dec::scaled(x, 0),
            Basis::AsPrinted => Dec::shortest(x),
        }
    }

    /// x * 2^shift exactly, for |shift| <= 200.
    pub(crate) fn scaled(x: f64, shift: i32) -> Result<Dec, Error> {
        if !x.is_finite() {
            return Err(Error::NonFinite);
        }
        let bits = x.to_bits();
        let neg = bits >> 63 == 1;
        let biased = ((bits >> 52) & 0x7ff) as i32;
        let frac = bits & ((1u64 << 52) - 1);
        let (mut m, mut e) = if biased == 0 { (frac, -1074) } else { (frac | (1u64 << 52), biased - 1075) };
        if m == 0 {
            return Ok(Dec { neg, digits: Vec::new(), point: 0 });
        }
        let tz = m.trailing_zeros();
        m >>= tz;
        e += tz as i32 + shift;
        let digits = if e < 0 { power_digits(m, 5, e.unsigned_abs()) } else { power_digits(m, 2, e as u32) };
        let point = digits.len() as i32 + e.min(0);
        Ok(Dec::new(neg, digits, point))
    }

    fn shortest(x: f64) -> Result<Dec, Error> {
        if !x.is_finite() {
            return Err(Error::NonFinite);
        }
        let text = format!("{:e}", x.abs());
        let (mant, exp) = text.split_once('e').unwrap_or((&text, "0"));
        let digits = mant.bytes().filter(u8::is_ascii_digit).map(|b| b - b'0').collect();
        let exp: i32 = exp.parse().unwrap_or(0);
        let short = Dec::new(x.is_sign_negative(), digits, exp + 1);
        // Two shortest decimals can be equally close (999999999999999.2 and .3 to ...9.25); std does not say which
        // it takes, here it is the even one. Then x has one digit more, at most 18, and so 2^-25 | x and |x| < 10^41.
        if !x.is_finite() || x.abs() >= 1e41 || (x * 33554432.0).fract() != 0.0 {
            return Ok(short);
        }
        let full = Dec::scaled(x, 0)?;
        if full.digits.len() == short.digits.len() + 1 && full.digits.last() == Some(&5) {
            let even = full.round_significant(short.digits.len(), Mode::HalfEven);
            if even.to_f64() == x {
                return Ok(even);
            }
        }
        Ok(short)
    }

    /// An integer.
    pub fn from_i128(n: i128) -> Dec {
        let digits: Vec<u8> = n.unsigned_abs().to_string().bytes().map(|b| b - b'0').collect();
        let point = digits.len() as i32;
        Dec::new(n < 0, digits, point)
    }

    /// The significant digits, none for zero.
    pub fn digits(&self) -> &[u8] {
        &self.digits
    }

    /// The value is +-0.d1d2.. * 10^point.
    pub fn point(&self) -> i32 {
        self.point
    }

    /// Whether the value is zero.
    pub fn is_zero(&self) -> bool {
        self.digits.is_empty()
    }

    /// The sign bit, also of a zero.
    pub fn is_negative(&self) -> bool {
        self.neg
    }

    /// floor(log10|x|), 0 for zero.
    pub fn exponent(&self) -> i32 {
        if self.is_zero() { 0 } else { self.point - 1 }
    }

    /// The decimals needed to write the value in full.
    pub(crate) fn places(&self) -> i32 {
        (self.digits.len() as i32 - self.point).max(0)
    }

    pub(crate) fn abs(&self) -> Dec {
        Dec { neg: false, ..self.clone() }
    }

    /// The value times 10^k.
    pub(crate) fn shift(&self, k: i32) -> Dec {
        let point = if self.is_zero() { 0 } else { self.point.saturating_add(k) };
        Dec { neg: self.neg, digits: self.digits.clone(), point }
    }

    /// 10^k.
    pub(crate) fn power_of_ten(k: i32) -> Dec {
        Dec { neg: false, digits: vec![1], point: k.saturating_add(1) }
    }

    /// The multiple of 10^-places the mode chooses; places >= -2147483646, so that the point stays an i32.
    pub fn round_places(&self, places: i32, mode: Mode) -> Dec {
        if self.is_zero() {
            return self.clone();
        }
        let keep = self.point as i64 + places as i64;
        let n = self.digits.len() as i64;
        if keep >= n {
            return self.clone();
        }
        // The part cut off is not zero. Against half a unit:
        let half = if keep < 0 {
            Ordering::Less
        } else {
            let k = keep as usize;
            self.digits[k].cmp(&5).then(if n - keep > 1 { Ordering::Greater } else { Ordering::Equal })
        };
        let kept = &self.digits[..keep.max(0) as usize];
        let odd = kept.last().is_some_and(|d| d % 2 == 1);
        let up = match mode {
            Mode::HalfEven => half == Ordering::Greater || (half == Ordering::Equal && odd),
            Mode::HalfUp => half != Ordering::Less,
            Mode::Down => false,
            Mode::Up => true,
            Mode::Floor => self.neg,
            Mode::Ceiling => !self.neg,
        };
        if !up {
            return Dec::new(self.neg, kept.to_vec(), self.point);
        }
        if keep <= 0 {
            return Dec { neg: self.neg, ..Dec::power_of_ten(places.saturating_neg()) };
        }
        let mut digits = kept.to_vec();
        let mut point = self.point;
        while digits.last() == Some(&9) {
            digits.pop();
        }
        match digits.last_mut() {
            Some(d) => *d += 1,
            None => {
                digits.push(1);
                point += 1;
            }
        }
        Dec::new(self.neg, digits, point)
    }

    /// Rounded to s >= 1 significant digits.
    pub fn round_significant(&self, s: usize, mode: Mode) -> Dec {
        let s = s.clamp(1, 1 << 30) as i32;
        self.round_places((s - 1).saturating_sub(self.exponent()), mode)
    }

    /// The nearest double (infinite beyond the range).
    pub fn to_f64(&self) -> f64 {
        let mut t = String::with_capacity(self.digits.len() + 16);
        if self.neg {
            t.push('-');
        }
        t.push('0');
        t.extend(self.digits.iter().map(|&d| (b'0' + d) as char));
        t.push_str(&format!("e{}", self.point as i64 - self.digits.len() as i64));
        t.parse().unwrap_or(f64::NAN)
    }

    /// Characters before the point, without a sign.
    pub(crate) fn integer_width(&self) -> usize {
        self.point.max(1) as usize
    }

    /// Positional notation with `places` decimals; the value must need no more: further digits are cut off
    /// and the sign stays (-0.001 with 2 is -0.00), so round first. A zero has a sign only with `negative_zero`. Beyond 2^31 - 3 characters, the longest string of a 32-bit machine: `TooLarge`.
    pub fn to_fixed(&self, places: usize, negative_zero: bool) -> Result<String, Error> {
        if self.point.max(1) as i64 + places as i64 > i32::MAX as i64 - 2 {
            return Err(Error::TooLarge);
        }
        let point = self.point as i64;
        let mut t = String::with_capacity(self.integer_width() + places + 2);
        if self.neg && (!self.is_zero() || negative_zero) {
            t.push('-');
        }
        let at = |i: i64| -> char {
            let d = if i < 0 { 0 } else { self.digits.get(i as usize).copied().unwrap_or(0) };
            (b'0' + d) as char
        };
        if point <= 0 {
            t.push('0');
        }
        t.extend((0..point).map(at));
        if places > 0 {
            t.push('.');
            t.extend((point..point + places as i64).map(at));
        }
        Ok(t)
    }

    /// d.ddd with `places` decimals and the exponent; the value must need no more digits.
    pub(crate) fn to_scientific(&self, places: usize, exp_digits: usize, negative_zero: bool) -> Result<String, Error> {
        let e = self.exponent();
        let mut t = self.shift(-e).to_fixed(places, negative_zero)?;
        t.push('e');
        t.push(if e < 0 { '-' } else { '+' });
        t.push_str(&format!("{:0w$}", e.unsigned_abs(), w = exp_digits.min(9)));
        Ok(t)
    }

    /// Compares the magnitudes.
    pub fn cmp_abs(&self, other: &Dec) -> Ordering {
        match (self.is_zero(), other.is_zero()) {
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Less,
            (false, true) => Ordering::Greater,
            _ => self.point.cmp(&other.point).then_with(|| self.digits.cmp(&other.digits)),
        }
    }

    /// |self| + |other|, or ||self| - |other||. The span of digits must be moderate (doubles: below 1500).
    pub(crate) fn combine_abs(&self, other: &Dec, subtract: bool) -> Dec {
        let (a, b) = if self.cmp_abs(other) == Ordering::Less { (other, self) } else { (self, other) };
        if b.is_zero() {
            return a.abs();
        }
        let top = a.point as i64 + 1;
        let low = (a.point as i64 - a.digits.len() as i64).min(b.point as i64 - b.digits.len() as i64);
        let n = (top - low) as usize;
        let digit = |d: &Dec, i: usize| -> i32 {
            let j = i as i64 - (top - d.point as i64);
            if j < 0 { 0 } else { d.digits.get(j as usize).copied().unwrap_or(0) as i32 }
        };
        let mut out = vec![0u8; n];
        let mut carry = 0i32;
        for i in (0..n).rev() {
            let s = digit(a, i) + if subtract { -digit(b, i) } else { digit(b, i) } + carry;
            carry = s.div_euclid(10);
            out[i] = s.rem_euclid(10) as u8;
        }
        Dec::new(false, out, top as i32)
    }

    /// Times a small factor below 10^6.
    pub(crate) fn times(&self, f: u32) -> Dec {
        let mut out = vec![0u8; self.digits.len() + 7];
        let mut carry = 0u64;
        for i in (0..out.len()).rev() {
            let d = if i >= 7 { self.digits[i - 7] as u64 } else { 0 };
            let s = d * f as u64 + carry;
            out[i] = (s % 10) as u8;
            carry = s / 10;
        }
        Dec::new(self.neg, out, self.point.saturating_add(7))
    }
}
