//! Double-double accumulation: Ogita, Rump, Oishi (2005), Algorithms 3.1 (TwoSum) and 3.5 (TwoProductFMA).

/// An unevaluated sum `hi + lo`.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Dd {
    pub hi: f64,
    pub lo: f64,
}

#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}

impl Dd {
    #[inline]
    pub fn add(&mut self, v: f64) {
        let (s, e) = two_sum(self.hi, v);
        let lo = self.lo + e;
        let hi = s + lo;
        self.lo = lo - (hi - s);
        self.hi = hi;
    }
    #[inline]
    pub fn add_prod(&mut self, a: f64, b: f64) {
        let p = a * b;
        let e = a.mul_add(b, -p);
        self.add(p);
        self.add(e);
    }
    #[inline]
    pub fn value(self) -> f64 {
        self.hi + self.lo
    }
}

/// a'b
pub(crate) fn dot(a: &[f64], b: &[f64]) -> Dd {
    let mut d = Dd::default();
    for (&x, &y) in a.iter().zip(b) {
        d.add_prod(x, y);
    }
    d
}

/// t^2 - ||u||^2 for v = (t, u); every product is exact, the sum is a double-double.
pub(crate) fn det(v: &[f64]) -> f64 {
    let mut d = Dd::default();
    if let Some((&t, u)) = v.split_first() {
        d.add_prod(t, t);
        for &x in u {
            d.add_prod(-x, x);
        }
    }
    d.value()
}

/// 2^k with k clamped to the normal range.
pub(crate) fn pow2(k: i32) -> f64 {
    let e = (k.clamp(-1022, 1023) + 1023) as u64;
    f64::from_bits(e << 52)
}

/// The exponent e with 2^e <= |x| < 2^(e+1); 0 for zero, subnormal numbers count as -1022.
pub(crate) fn exponent(x: f64) -> i32 {
    if x == 0.0 {
        return 0;
    }
    let e = ((x.to_bits() >> 52) & 0x7ff) as i32;
    (e - 1023).max(-1022)
}

/// ||v||_2 without overflow or underflow of the squares.
pub(crate) fn norm(v: &[f64]) -> f64 {
    let m = v.iter().fold(0.0f64, |m, x| if x.is_nan() { f64::NAN } else if m.is_nan() { m } else { m.max(x.abs()) });
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    let sc = pow2(-exponent(m));
    let mut s = 0.0;
    for &x in v {
        let y = x * sc;
        s += y * y;
    }
    s.sqrt() / sc
}

/// The largest of some errors; infinite if one of them is NaN or infinite. (`f64::max` ignores a NaN.)
pub(crate) fn worst(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |m, &x| if x.is_finite() { f64::max(m, x) } else { f64::INFINITY })
}

/// max |r_i| / (1 + |d_i|), infinite if some r_i is NaN or infinite: the size of each residual against its own row.
pub(crate) fn each<'a>(r: &[f64], d: impl Iterator<Item = &'a f64>) -> f64 {
    r.iter().zip(d).fold(0.0, |m, (r, d)| if r.is_finite() { f64::max(m, r.abs() / (1.0 + d.abs())) } else { f64::INFINITY })
}

#[inline]
pub(crate) fn fdot(a: &[f64], b: &[f64]) -> f64 {
    // eight partial sums, so that the compiler can use vector registers
    let mut acc = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            acc[i] += x[i] * y[i];
        }
    }
    acc.iter().sum::<f64>() + tail
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_pieces() {
        assert_eq!(det(&[1.0 + f64::EPSILON, 1.0]), 2.0 * f64::EPSILON + f64::EPSILON * f64::EPSILON);
        assert_eq!(pow2(-3), 0.125);
        assert_eq!(exponent(0.75), -1);
        assert!((norm(&[3e200, 4e200]) / 5e200 - 1.0).abs() < 1e-15);
        assert!((norm(&[3e-200, 4e-200]) / 5e-200 - 1.0).abs() < 1e-15);
        assert!(norm(&[f64::NAN, 1.0]).is_nan());
        assert_eq!(worst(&[1.0, 3.0, 2.0]), 3.0);
        for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            assert!([[bad, 1.0, 2.0], [1.0, bad, 2.0], [1.0, 2.0, bad]].iter().all(|v| worst(v) == f64::INFINITY));
        }
        assert_eq!(each(&[1.0, -8.0], [1e8, -3.0].iter()), 2.0);
        assert_eq!(each(&[f64::NAN, 1.0], [0.0, 0.0].iter()), f64::INFINITY);
        let mut d = Dd::default();
        d.add(1e16);
        d.add(1.0);
        d.add(-1e16);
        assert_eq!(d.value(), 1.0);
    }
}
