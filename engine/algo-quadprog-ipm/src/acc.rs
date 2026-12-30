//! Sums of products as if in twice the working precision: Ogita, Rump, Oishi 2005, Algorithms 3.1, 3.2, 3.3 and 5.3 (Dot2).
//! `two_sum`, `split` and `two_prod` are copied from the shared file dw.rs (see PROVENANCE.md).

/// `(x, y)` with `x = RN(a + b)` and `x + y = a + b` exactly. Algorithm 3.1.
#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// Two parts of at most 26 bits. Algorithm 3.2.
#[inline]
fn split(a: f64) -> (f64, f64) {
    const FACTOR: f64 = 134_217_729.0; // 2^27 + 1
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// `(x, y)` with `x = RN(a b)` and `x + y = a b` exactly, for |a|, |b| <= 2^996; beyond that y is not finite. Algorithm 3.3.
#[inline]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}

/// The error of a finite product with a factor that is too large for `split`.
#[cold]
fn large(a: f64, b: f64) -> f64 {
    let (up, down) = (512f64.exp2(), (-512f64).exp2());
    if a.abs() > b.abs() {
        two_prod(a * down, b * up).1
    } else {
        two_prod(a * up, b * down).1
    }
}

/// The rounding error of a product is lost, or lost in part, when it is below this in magnitude.
const TINY: f64 = 1e-290;

/// A running sum with its correction (the loop of Algorithm 5.3), and what is needed to bound its error.
#[derive(Clone, Copy, Default)]
pub struct Acc {
    s: f64,
    c: f64,
    /// Sum of the absolute values of the terms.
    pub size: f64,
    terms: f64,
    /// Sum of the absolute values of all rounding errors: 0 means that `value` is exact.
    loose: f64,
}

impl Acc {
    #[inline]
    pub fn add(&mut self, v: f64) {
        let (s, e) = two_sum(self.s, v);
        self.s = s;
        self.c += e;
        self.loose += e.abs();
        self.size += v.abs();
        self.terms += 1.0;
    }
    #[inline]
    pub fn add_prod(&mut self, a: f64, b: f64) {
        let (h, mut e) = two_prod(a, b);
        if !e.is_finite() && h.is_finite() {
            e = large(a, b);
        }
        self.add(h);
        self.c += e;
        self.loose += e.abs();
        if h.abs() < TINY && a != 0.0 && b != 0.0 {
            self.loose += f64::MIN_POSITIVE;
        }
    }
    /// Adds a (h + l), l the small part of a pair.
    #[inline]
    pub fn add_pair(&mut self, a: f64, (h, l): (f64, f64)) {
        self.add_prod(a, h);
        if l != 0.0 {
            self.add_prod(a, l);
        }
    }
    /// Not finite after an overflow anywhere: such a sum is never mistaken for a small one.
    #[inline]
    pub fn value(&self) -> f64 {
        self.s + self.c
    }
    /// The sum as a pair.
    #[inline]
    pub fn pair(&self) -> (f64, f64) {
        two_sum(self.s, self.c)
    }
    /// A bound for the error of `pair`: (n eps)^2 (sum of the absolute values), n the number of operations (the form of Ogita,
    /// Rump, Oishi 2005, Proposition 5.5; twice their constants, for the rounding here), and underflow. 0 if nothing was rounded.
    #[inline]
    pub fn drift(&self) -> f64 {
        if self.loose == 0.0 {
            return 0.0;
        }
        let k = 2.0 * self.terms * f64::EPSILON;
        k * k * self.size + self.terms * 1e-320
    }
    /// A bound for the error of `value`.
    #[inline]
    pub fn error(&self) -> f64 {
        if self.loose == 0.0 {
            return 0.0;
        }
        f64::EPSILON * self.value().abs() + self.drift()
    }
    /// |sum| is at most this.
    #[inline]
    pub fn most(&self) -> f64 {
        self.value().abs() + self.error()
    }
}

/// a - b as a pair, exactly.
#[inline]
pub fn minus(a: f64, b: f64) -> (f64, f64) {
    two_sum(a, -b)
}

/// The larger one; NaN if either is NaN (`f64::max` would hide it).
#[inline]
pub fn top(a: f64, b: f64) -> f64 {
    if a.is_nan() || a > b {
        a
    } else {
        b
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation() {
        let mut a = Acc::default();
        a.add_prod(1e10 + 2.0, 1e10 - 2.0);
        a.add_prod(-1e10, 1e10);
        a.add(3.0);
        assert_eq!(a.value(), -1.0);
        assert!(a.error() < 1e-9 && a.most() >= 1.0);
        let mut b = Acc::default();
        b.add_prod(3.0, 7.0);
        b.add(-21.0);
        assert!(b.value() == 0.0 && b.error() == 0.0);
        b.add_prod(1e-200, 1e-200);
        assert!(b.error() > 0.0);
        assert!(top(f64::NAN, 1.0).is_nan() && top(1.0, f64::NAN).is_nan() && top(1.0, 2.0) == 2.0);
        let mut c = Acc::default();
        c.add_prod(f64::MAX, 0.0);
        c.add_prod(f64::MAX, 0.1);
        c.add_prod(0.1, -f64::MAX);
        c.add(2.0);
        assert_eq!(c.value(), 2.0);
        a.add_prod(1e300, 1e10);
        assert!(!a.value().is_finite());
    }
}
