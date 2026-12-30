//! Exact sums of products of up to three `f64`, in integers: one two's complement number with 100 words of 64 bits,
//! whose lowest bit is 2^-3222 = (2^-1074)^3. A product of three numbers is below 2^3072, so 2^100 of them fit.
//! No floating-point operation is used until the result is rounded.

const WORDS: usize = 100;
const LOW: i64 = 3222;

#[derive(Clone)]
pub struct Fixed {
    w: [u64; WORDS],
    /// A factor was infinite or NaN.
    lost: bool,
}

impl Default for Fixed {
    fn default() -> Self {
        Fixed { w: [0; WORDS], lost: false }
    }
}

/// |v| = mantissa 2^exponent.
fn parts(v: f64) -> (u64, i64) {
    let b = v.to_bits();
    let e = (b >> 52 & 0x7ff) as i64;
    let f = b & ((1 << 52) - 1);
    if e == 0 {
        (f, -1074)
    } else {
        (f | 1 << 52, e - 1075)
    }
}

impl Fixed {
    pub fn add(&mut self, v: f64) {
        self.product(&[v]);
    }

    /// Adds the product of one, two or three factors.
    pub fn product(&mut self, f: &[f64]) {
        if f.len() > 3 || f.iter().any(|v| !v.is_finite()) {
            self.lost = true;
            return;
        }
        // the mantissas multiplied: below 2^159
        let mut m = [1u64, 0, 0];
        let mut at = LOW;
        let mut minus = false;
        for &v in f {
            let (k, e) = parts(v);
            at += e;
            minus ^= v.is_sign_negative();
            let mut carry = 0u128;
            for t in &mut m {
                carry += *t as u128 * k as u128;
                *t = carry as u64;
                carry >>= 64;
            }
        }
        if m == [0; 3] {
            return;
        }
        let (word, bit) = ((at / 64) as usize, (at % 64) as u32);
        let shifted = |k: usize| {
            let here = m.get(k).map_or(0, |t| t << bit);
            let below = if k > 0 && bit > 0 { m.get(k - 1).map_or(0, |t| t >> (64 - bit)) } else { 0 };
            here | below
        };
        let mut carry = false;
        for (k, t) in self.w[word..].iter_mut().enumerate() {
            if k > 3 && !carry {
                break;
            }
            let v = if k < 4 { shifted(k) } else { 0 };
            let (a, c1) = if minus { t.overflowing_sub(v) } else { t.overflowing_add(v) };
            let (b, c2) = if minus { a.overflowing_sub(carry as u64) } else { a.overflowing_add(carry as u64) };
            *t = b;
            carry = c1 || c2;
        }
    }

    /// The sum, to a relative error below 2^-52 (below 2^-1074 absolute for a subnormal result); NaN if a factor was not finite.
    /// The sign is exact, and 0 means 0: a value too small for an `f64` is returned as the smallest one with its sign.
    pub fn value(&self) -> f64 {
        if self.lost {
            return f64::NAN;
        }
        let minus = self.w[WORDS - 1] >> 63 == 1;
        let mut w = self.w;
        if minus {
            let mut carry = true;
            for t in &mut w {
                let (v, c) = (!*t).overflowing_add(carry as u64);
                *t = v;
                carry = c;
            }
        }
        let Some(top) = w.iter().rposition(|&t| t != 0) else { return 0.0 };
        // the three leading words hold at least 129 bits; 64 of them are kept
        let word = |k: usize| if top >= k { w[top - k] } else { 0 };
        let lead = word(0).leading_zeros();
        let two = (word(0) as u128) << 64 | word(1) as u128;
        let kept = (two << lead >> 64) as u64;
        let exp = 64 * top as i64 - LOW - lead as i64;
        let mut v = kept as f64;
        // in steps, so that no step leaves the range before the last one
        let mut e = exp;
        while e != 0 {
            let s = e.clamp(-500, 500);
            // going down, stop above the smallest normal number and do the rest at once
            v *= f64::from_bits(((1023 + s) as u64) << 52);
            e -= s;
        }
        let v = v.max(f64::from_bits(1));
        if minus {
            -v
        } else {
            v
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sum(t: &[&[f64]]) -> f64 {
        let mut s = Fixed::default();
        t.iter().for_each(|f| s.product(f));
        s.value()
    }
    #[test]
    fn single_products() {
        for v in [1.0, -1.0, 0.1, -3e-7, 5e-324, 1e308, f64::MAX, f64::MIN_POSITIVE, 0.0, 1.0 / 3.0] {
            assert_eq!(sum(&[&[v]]), v);
        }
        assert_eq!(sum(&[&[1e200, 1e-300, 1e100]]), 1.0);
        assert_eq!(sum(&[&[f64::MAX, 2.0]]), f64::INFINITY);
        assert_eq!(sum(&[&[-5e-324, 5e-324, 5e-324]]), -5e-324);
        assert_eq!(sum(&[&[f64::MAX, f64::MAX, -f64::MAX]]), f64::NEG_INFINITY);
        assert!(sum(&[&[f64::NAN]]).is_nan() && sum(&[&[f64::INFINITY, 0.0]]).is_nan());
    }
    #[test]
    fn cancellation() {
        assert_eq!(sum(&[&[1e300, 1e300, 1e300], &[7.0], &[1e300, -1e300, 1e300]]), 7.0);
        assert_eq!(sum(&[&[5e-324, 0.5, 0.5], &[1.0], &[-1.0], &[-5e-324, 0.25]]), 0.0);
        assert_eq!(sum(&[&[1.0], &[-1.0, 1.0 + f64::EPSILON]]), -f64::EPSILON);
        // (2^53 + 1) as a product: 1 is lost in any rounded sum
        assert_eq!(sum(&[&[9007199254740992.0], &[1.0], &[-9007199254740992.0]]), 1.0);
        let mut s = Fixed::default();
        for k in 0..2000 {
            s.product(&[0.1 * k as f64, -0.7, 3.0]);
        }
        for k in (0..2000).rev() {
            s.product(&[0.1 * k as f64, 0.7, 3.0]);
        }
        assert_eq!(s.value(), 0.0);
    }
}
