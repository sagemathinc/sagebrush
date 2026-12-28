//! Exact sums of `f64` and of products of two `f64`.
//!
//! [`Sum`] keeps the sum as an *expansion*: a list of `f64`, its parts, whose
//! exact sum is the value. Written from the paper, and from no program:
//!
//! [S] J. R. Shewchuk, "Adaptive Precision Floating-Point Arithmetic and Fast
//! Robust Geometric Predicates", Discrete Comput. Geom. 18 (1997).
//!
//! The steps `two_sum`, `split` and `two_prod` are those of `dw.rs` (Ogita, Rump
//! and Oishi 2005, Algorithms 3.1, 3.2 and 3.3), copied to keep this file
//! self-contained. In [S] they are Theorems 7, 17 and 18. Notation: `u = 2^-53`,
//! `eta = 2^-1074`, RN = rounding to nearest, ties to even.
//!
//! # The invariant
//!
//! The parts are nonzero, in increasing order of magnitude, and **nonadjacent**
//! ([S] section 2.1). For neighbours `e`, `f` with `|e| < |f|` that means
//! `2|e| < 2^s`, where `2^s` is the lowest nonzero bit of `f`: at least one zero
//! bit separates them. This is stronger than *nonoverlapping* (`|e| < 2^s`).
//!
//! [`Sum::add`] is GROW-EXPANSION ([S] Theorem 10, Figure 6). Its precondition is
//! a nonoverlapping expansion in increasing order, zeros allowed; its result is
//! again one, with the exact sum. If the input is nonadjacent and ties round to
//! even, as here, the result is nonadjacent. So the invariant is kept from the
//! empty expansion on. (The *strongly nonoverlapping* property of [S] belongs to
//! FAST-EXPANSION-SUM, Theorem 13, which is not used.) Zero parts are dropped as
//! they appear, as [S] section 2.4 suggests.
//!
//! # What is exact
//!
//! * `add(v)`: always, subnormal numbers included, unless the sum overflows.
//! * `add_product(a, b)`: exactly when `a b` is an integer multiple of `eta`. It
//!   is enough that `a b = 0` or `|a b| >= 2^-968`. Any other product is entered
//!   with an error of at most `eta / 2 = 2^-1075`; such errors add up over the
//!   calls, and `value()` then describes the sum of what was entered. Operands
//!   up to the largest `f64` are fine as long as `RN(a b)` is finite.
//!
//! # Overflow, infinities, NaN
//!
//! An infinite or NaN term or product, or a running sum beyond the largest `f64`,
//! makes `value()` an infinity or NaN until the next `clear()`, also if later
//! terms would bring the exact sum back into range. (So with terms near the
//! overflow threshold their order matters.) Infinities of both signs give NaN.

/// An exact running sum; see the module text.
#[derive(Clone, Debug, Default)]
pub struct Sum {
    /// Nonzero, increasing in magnitude, nonadjacent; empty for the sum 0.
    parts: Vec<f64>,
    /// 0, or the infinity or NaN that `value` has to return.
    special: f64,
}

/// `(x, y)` with `x = RN(a + b)`, `x + y = a + b`.
#[inline(always)]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// `(x, y)` with `x + y = a`, at most 26 bits each; for `|a| <= 2^996`.
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    const FACTOR: f64 = 134_217_729.0; // 2^27 + 1
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// `(x, y)` with `x = RN(a b)`, `x + y = a b`; for `|a|, |b| <= 2^996` and
/// `2^-968 <= |a b| <= 2^1023`.
#[inline(always)]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}

/// `2^e` for a normal exponent.
const fn pow2(e: i64) -> f64 {
    f64::from_bits(((1023 + e) as u64) << 52)
}

impl Sum {
    /// Back to 0. The buffer is kept, so a reused `Sum` stops allocating.
    #[inline]
    pub fn clear(&mut self) {
        self.parts.clear();
        self.special = 0.0;
    }

    /// The parts, whose exact sum is the sum: nonzero, increasing in magnitude,
    /// nonadjacent. Without meaning when `value()` is not finite.
    #[inline]
    pub fn parts(&self) -> &[f64] {
        &self.parts
    }

    /// Adds `v`, exactly.
    ///
    /// [S] GROW-EXPANSION (Theorem 10, Figure 6), in place: part `i` is read
    /// before a part `k <= i` is written.
    #[inline]
    pub fn add(&mut self, v: f64) {
        let mut q = v;
        let mut k = 0;
        for i in 0..self.parts.len() {
            let (s, h) = two_sum(q, self.parts[i]);
            q = s;
            self.parts[k] = h;
            k += (h != 0.0) as usize; // zero elimination
        }
        self.parts.truncate(k);
        self.push_top(q);
    }

    /// Adds the exact product `a b`; the module text says when a product near
    /// the underflow threshold is rounded.
    #[inline]
    pub fn add_product(&mut self, a: f64, b: f64) {
        const LOW: f64 = pow2(-968);
        const HIGH: f64 = pow2(1023);
        const SPLIT_MAX: f64 = pow2(996);
        let x = (a * b).abs();
        if (LOW..=HIGH).contains(&x) && a.abs() <= SPLIT_MAX && b.abs() <= SPLIT_MAX {
            let (x, y) = two_prod(a, b);
            self.add_pair(x, y);
        } else {
            self.add_product_scaled(a, b);
        }
    }

    /// The products that `two_prod` cannot take as they are.
    #[cold]
    fn add_product_scaled(&mut self, a: f64, b: f64) {
        let x = a * b;
        // Zero, infinite, NaN, or in the range where all f64 are the multiples
        // of eta: then x is within eta/2 of a b, and equal to it if a b is such
        // a multiple.
        if !x.is_finite() || x.abs() <= pow2(-1022) {
            return self.add(x);
        }
        let (small, large) = if a.abs() <= b.abs() { (a, b) } else { (b, a) };
        // Below, x is RN(a b) also for an unbounded exponent range, so it equals
        // the scaled leading part times the inverse scale.
        let y = if x.abs() < 1.0 && large.abs() <= pow2(996) {
            // |a b| < 2^-968, so |small| < 2^-484, and |large| < 2^106 because
            // |small| >= eta. Scaling up is exact; scaling y down rounds it to
            // a multiple of eta: an error of at most eta/2, and none if a b is a
            // multiple of eta, as x then is one too.
            two_prod(small * pow2(200), large).1 * pow2(-200)
        } else {
            // |large| > 2^511, so scaling it down is exact; |small| < 2^512, as
            // the product is finite. |a b| > 2^996 eta = 2^-78, so the scaled
            // product is far above 2^-968. Scaling y up is exact and finite.
            two_prod(small, large * pow2(-200)).1 * pow2(200)
        };
        self.add_pair(x, y);
    }

    /// Adds `y`, then `x`: two GROW-EXPANSION passes in one loop, the second one
    /// working on each part (zeros included) as soon as the first delivers it.
    #[inline]
    fn add_pair(&mut self, x: f64, y: f64) {
        let mut q1 = y;
        let mut q2 = x;
        let mut k = 0;
        for i in 0..self.parts.len() {
            let (s1, h1) = two_sum(q1, self.parts[i]);
            let (s2, h2) = two_sum(q2, h1);
            q1 = s1;
            q2 = s2;
            self.parts[k] = h2;
            k += (h2 != 0.0) as usize;
        }
        self.parts.truncate(k);
        // The last part of the first pass is q1.
        let (q, h) = two_sum(q2, q1);
        if h != 0.0 {
            self.parts.push(h);
        }
        self.push_top(q);
    }

    /// Ends a pass. An overflow anywhere in it leaves `q` infinite or NaN,
    /// because the stored parts are finite and `q` is carried to the end.
    #[inline(always)]
    fn push_top(&mut self, q: f64) {
        if !q.is_finite() {
            self.set_special(q);
        } else if q != 0.0 {
            self.parts.push(q);
        }
    }

    #[cold]
    fn set_special(&mut self, q: f64) {
        self.parts.clear();
        self.special += q; // inf + -inf is NaN, and NaN stays
    }

    /// The sum as an `f64`: relative error below `(5/3) u + u^2` (less than one
    /// unit in the last place of 53 bits), the exact sign, and 0 exactly when the
    /// sum is 0. Not finite after an infinity, a NaN or an overflow; a sum within
    /// one rounding of the overflow threshold may also give an infinity.
    ///
    /// The parts are added from the smallest to the largest, the approximation
    /// that [S] section 2.7 recommends after Theorem 23, with an error below one
    /// ulp. The properties here are proved from the invariant:
    ///
    /// Let the parts be `e_1, ..., e_m`, `2^(s_i)` the lowest nonzero bit of
    /// `e_i`, `S_i = e_1 + ... + e_i`, and `Q_i = RN(e_i + Q_(i-1))` the computed
    /// sums, `Q_0 = 0`. Put `C_i = 2^(s_(i+1) - 1)` for `i < m`, and `C_0 = 0`.
    /// Nonadjacent means `|e_i| < C_i`, hence `|e_i| <= C_i - 2^(s_i)`, both
    /// being multiples of `2^(s_i)`. (`C_i` is one: `2^(s_i) <= |e_i| < C_i`.)
    ///
    /// * As `C_(i-1) < 2^(s_i)`, induction gives `|S_i| < C_i` and
    ///   `|e_i + Q_(i-1)| <= C_i`, so `|Q_i| <= C_i`, a power of two.
    /// * **Sign and zero.** `|e_m| >= 2^(s_m) = 2 C_(m-1)`. So the exact sum
    ///   `S_m = e_m + S_(m-1)` has the sign of `e_m` and `|S_m| > C_(m-1)`; and
    ///   `e_m + Q_(m-1)` has the same sign and is at least `C_(m-1)`, which
    ///   rounding does not change. With no parts the sum is 0 and so is the
    ///   result; with parts, neither is.
    /// * **Error.** The rounding of a number of magnitude at most `C_i` errs by
    ///   at most `(u/2) C_i`, and `C_i <= C_(i+1) / 4`, since
    ///   `2^(s_(i+1)) <= |e_(i+1)| < C_(i+1)` and the powers of two are
    ///   `2 C_i < C_(i+1)`. So `|Q_(m-1) - S_(m-1)| <= (u/2)(4/3) C_(m-1)
    ///   < (2/3) u |S_m|`. The last rounding adds at most
    ///   `u (1 + (2/3) u) |S_m|`.
    ///
    /// Nonoverlapping parts would not be enough: `2^s` above parts that sum to
    /// just over `-2^s` can cancel to a computed 0.
    #[inline]
    pub fn value(&self) -> f64 {
        if self.special != 0.0 {
            return self.special;
        }
        let mut q = 0.0;
        for &e in &self.parts {
            q += e;
        }
        q
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ETA: f64 = f64::from_bits(1);

    fn sum(v: &[f64]) -> Sum {
        let mut s = Sum::default();
        for &x in v {
            s.add(x);
        }
        s
    }

    #[test]
    fn cancellation() {
        assert_eq!(sum(&[]).value(), 0.0);
        assert_eq!(sum(&[1e16, 1.0, -1e16]).value(), 1.0);
        assert_eq!(sum(&[1e300, 1e-300, -1e300]).value(), 1e-300);
        assert_eq!(sum(&[1e300, 1e-300, 7.0, -1e300, -7.0]).value(), 1e-300);
        let zero = sum(&[0.1, 0.2, 1e200, -0.2, -1e200, -0.1]);
        assert_eq!(zero.value(), 0.0);
        assert!(zero.parts().is_empty());
        assert_eq!(sum(&[f64::MAX, ETA, -f64::MAX]).value(), ETA);
    }

    #[test]
    fn products() {
        // (1 + 2^-52)(1 - 2^-52) - 1 = -2^-104
        let mut s = Sum::default();
        s.add_product(1.0 + pow2(-52), 1.0 - pow2(-52));
        s.add(-1.0);
        assert_eq!(s.value(), -pow2(-104));
        s.clear();
        s.add_product(0.1, 0.3);
        s.add_product(-0.3, 0.1);
        assert_eq!(s.value(), 0.0);
    }

    #[test]
    fn large_operands() {
        // (2^1000 (1 + 2^-52)) (2^-1000 (1 + 2^-52)) = 1 + 2^-51 + 2^-104
        let t = 1.0 + pow2(-52);
        let mut s = Sum::default();
        s.add_product(t * pow2(1000), t * pow2(-1000));
        s.add(-1.0);
        s.add(-pow2(-51));
        assert_eq!(s.value(), pow2(-104));
        // Just below overflow: the square of the largest f64 below 2^512.
        let r = f64::from_bits(pow2(512).to_bits() - 1);
        s.clear();
        s.add_product(r, r);
        assert!(s.value().is_finite());
        s.add_product(-r, pow2(511));
        s.add_product(-r, pow2(511));
        s.add_product(r, pow2(459)); // r = 2^512 - 2^459
        assert_eq!(s.value(), 0.0);
    }

    #[test]
    fn small_products() {
        let mut s = Sum::default();
        // (1 + 2^-52)^2 2^-970 is a multiple of 2^-1074: exact.
        let t = 1.0 + pow2(-52);
        s.add_product(t * pow2(-485), t * pow2(-485));
        s.add(-pow2(-970));
        s.add(-pow2(-1021));
        assert_eq!(s.value(), ETA);
        // Below eta/2: entered as 0.
        s.clear();
        s.add_product(pow2(-600), pow2(-600));
        assert_eq!(s.value(), 0.0);
    }

    #[test]
    fn not_finite() {
        let inf = f64::INFINITY;
        assert_eq!(sum(&[1.0, inf, 5.0]).value(), inf);
        assert!(sum(&[inf, 1.0, -inf]).value().is_nan());
        assert!(sum(&[f64::NAN, 1.0]).value().is_nan());
        let mut s = sum(&[f64::MAX, f64::MAX, -f64::MAX, -f64::MAX]);
        assert!(!s.value().is_finite());
        s.clear();
        assert_eq!(s.value(), 0.0);
        s.add_product(-1e200, 1e200);
        s.add(1.0);
        assert_eq!(s.value(), -inf);
        s.clear();
        s.add_product(0.0, inf);
        assert!(s.value().is_nan());
    }
}
