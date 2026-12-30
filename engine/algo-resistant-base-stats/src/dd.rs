//! Small tools for sums: error-free addition, powers of two, midpoints.


/// 2^e, for -1074 <= e <= 1023.
fn pow2(e: i32) -> f64 {
    if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else {
        f64::from_bits(1u64 << (e + 1074))
    }
}

/// x 2^e, rounded once unless it falls below 2^-1022 after a step.
pub(crate) fn ldexp(mut x: f64, mut e: i32) -> f64 {
    e = e.clamp(-2200, 2200);
    while e > 1023 {
        x *= pow2(1023);
        e -= 1023;
    }
    while e < -969 {
        x *= pow2(-969);
        e += 969;
    }
    x * pow2(e)
}

/// k with |x| 2^-k in [0.5, 1); 0 for 0 and for values that aren't finite.
pub(crate) fn exponent(x: f64) -> i32 {
    let x = x.abs();
    if x == 0.0 || !x.is_finite() {
        return 0;
    }
    let b = (x.to_bits() >> 52) as i32;
    if b > 0 {
        b - 1022
    } else {
        exponent(x * pow2(100)) - 100
    }
}

pub(crate) fn max_abs(x: &[f64]) -> f64 {
    x.iter().fold(0.0f64, |m, v| m.max(v.abs()))
}

/// Knuth's exact sum: (s, e) with s = fl(a + b) and s + e = a + b, barring overflow.
#[inline]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// A sum in doubled precision (each step's error is kept in a second word).
#[derive(Clone, Copy, Default)]
pub(crate) struct Acc {
    hi: f64,
    lo: f64,
}

impl Acc {
    #[inline]
    pub fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.hi, x);
        self.hi = s;
        self.lo += e;
    }

    /// The sum; an infinite or NaN one as plain addition gives it.
    pub fn value(&self) -> f64 {
        if self.hi.is_finite() {
            self.hi + self.lo
        } else {
            self.hi
        }
    }

    /// The sum over d, with the remainder of the division put back.
    pub fn over(&self, d: f64) -> f64 {
        if !self.hi.is_finite() {
            return self.hi / d;
        }
        let q = self.hi / d;
        let r = (-q).mul_add(d, self.hi) + self.lo;
        let c = q + r / d;
        if c.is_finite() {
            c
        } else {
            q
        }
    }
}

/// An exact sum of finite numbers: a whole number of 2^-1074 in digits of 32 bits, whose carries wait in the upper halves
/// (for 2^26 terms, after which they are passed on).  66 digits hold any one number, the others the growth of a sum and of `at_most_half_of`.
#[derive(Clone)]
pub(crate) struct Exact([i64; 70], u32);

impl Exact {
    pub fn new() -> Exact {
        Exact([0; 70], 0)
    }

    /// Adds x, or takes it off.
    pub fn add(&mut self, x: f64, minus: bool) {
        let bits = x.abs().to_bits();
        let (e, m) = ((bits >> 52) as usize, bits & ((1 << 52) - 1));
        // (x = m 2^(at - 1074))
        let (m, at) = if e == 0 { (m, 0) } else { (m | 1 << 52, e - 1) };
        let m = u128::from(m) << (at % 32);
        for k in 0..3 {
            let d = (m >> (32 * k)) as u32;
            self.0[at / 32 + k] += if minus != (x < 0.0) { -i64::from(d) } else { i64::from(d) };
        }
        self.1 += 1;
        if self.1 == 1 << 26 {
            self.pass_on();
        }
    }

    /// Passes the waiting carries on: each digit is then from 0 to below 2^32, but for the last, which has the sign.
    fn pass_on(&mut self) {
        let mut carry = 0i64;
        for d in &mut self.0 {
            carry += *d;
            *d = carry & 0xffff_ffff;
            carry >>= 32;
        }
        self.0[69] += carry << 32;
        self.1 = 0;
    }

    /// Whether n (a + b) is at least twice the sum.
    pub fn at_most_half_of(&self, n: usize, a: f64, b: f64) -> bool {
        let mut ends = Exact::new();
        ends.add(a, false);
        ends.add(b, false);
        let mut carry = 0i128;
        for (&s, &t) in self.0.iter().zip(&ends.0) {
            carry = (n as i128 * i128::from(t) - 2 * i128::from(s) + carry) >> 32;
        }
        // (the difference is carry 2^k and a rest from 0 to below 2^k)
        carry >= 0
    }
}

/// The midpoint of a <= b: no overflow, a itself when they are equal.
pub(crate) fn midpoint(a: f64, b: f64) -> f64 {
    if a == b {
        return a;
    }
    let s = a + b;
    if s.is_infinite() && a.is_finite() && b.is_finite() {
        a / 2.0 + b / 2.0
    } else {
        s / 2.0
    }
}

/// sqrt(a^2 + b^2 + c^2) without overflow or underflow of the squares.
pub(crate) fn norm3(a: f64, b: f64, c: f64) -> f64 {
    let m = a.abs().max(b.abs()).max(c.abs());
    if m == 0.0 || !m.is_finite() {
        return if a.is_nan() || b.is_nan() || c.is_nan() { f64::NAN } else { m };
    }
    if a.is_nan() || b.is_nan() || c.is_nan() {
        return f64::NAN;
    }
    if m > 1e-140 && m < 1e140 {
        return (a * a + b * b + c * c).sqrt();
    }
    let k = exponent(m);
    let (a, b, c) = (ldexp(a, -k), ldexp(b, -k), ldexp(c, -k));
    ldexp((a * a + b * b + c * c).sqrt(), k)
}

#[cfg(test)]
mod tests {
    use super::Exact;

    /// Passing the carries on, at any moment, changes no answer: whole numbers with both signs, sums known exactly.
    #[test]
    fn carries_passed_on() {
        let (mut a, mut b, mut sum) = (Exact::new(), Exact::new(), 0i64);
        for i in 1i64..2000 {
            let v = (i * 7919 % 1009 - 600) * (1 << (i % 33));
            sum += v;
            a.add(v as f64, false);
            b.add(v as f64, false);
            if i % 3 == 0 {
                b.pass_on();
            }
            // (2 sum <= n (c + 0) for the whole numbers c about 2 sum/n)
            let n = i as usize;
            let c = (2 * sum).div_euclid(i);
            for c in [c - 1, c, c + 1] {
                let want = i * c >= 2 * sum;
                assert_eq!((a.at_most_half_of(n, c as f64, 0.0), b.at_most_half_of(n, c as f64, 0.0)), (want, want));
            }
        }
        assert!(sum != 0);
    }
}
