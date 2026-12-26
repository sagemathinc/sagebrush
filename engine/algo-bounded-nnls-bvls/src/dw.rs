//! Double-word arithmetic for the residual and the certificate: the part of a module written from the two papers below
//! that this pack needs (see PROVENANCE.md).
//!
//! A [`Dw`] is the unevaluated sum `hi + lo` of two `f64` with `hi = RN(hi + lo)`; every bound below assumes it of the
//! operands, and every operation returns such a pair. `u = 2^-53`, `eta = 2^-1074`. No fused multiply-add is used.
//!
//! * [ORO] T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26(6), 2005, 1955-1988.
//! * [JMP] M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of
//!   double-word arithmetic", ACM Trans. Math. Softw. 44(2), 2017.

/// A double-word number `hi + lo` with `hi = RN(hi + lo)`; see the module text.
///
/// The derived `PartialEq` compares both words. For numbers that satisfy the
/// condition this is equality of the values, since the pair is then unique.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Dw {
    pub hi: f64,
    pub lo: f64,
}

/// `(x, y)` with `x = RN(a + b)` and `x + y = a + b` exactly.
///
/// [ORO] Algorithm 3.1 (TwoSum, after Knuth), Theorem 3.4; the same as [JMP]
/// Algorithm 2 (2Sum). Error: none, in any order of `a` and `b` and also with
/// subnormal numbers, if nothing overflows; `|y| <= u |x|`. If `x` is infinite
/// or NaN, `y` is not finite.
#[inline]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// `(x, y)` with `x = RN(a + b)` and `x + y = a + b` exactly, **if** `a = 0`,
/// or `b = 0`, or the exponent of `a` is at least that of `b` (`|a| >= |b|` is
/// enough).
///
/// [ORO] Algorithm 1.1 (FastTwoSum, after Dekker), section 1, with `|a| >= |b|`,
/// (1.1); the same function is [JMP] Algorithm 1 (Fast2Sum), section 1, which
/// states the weaker condition above and whose order of operations is used
/// here. Error: none under the condition, if nothing overflows. Otherwise `y`
/// may be wrong; the condition is not checked.
#[inline]
pub fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = b - z;
    (x, y)
}

/// `(x, y)` with `x + y = a` exactly, each part having at most 26 significant
/// bits, and `|y| <= |x|`.
///
/// [ORO] Algorithm 3.2 (Split, after Dekker), section 3, with `s = 27` for
/// binary64. Error: none, subnormal numbers included, for `|a| <= 2^996`. The
/// product `(2^27 + 1) a` overflows from about `2^997`, and the parts are then
/// not finite.
#[inline]
pub fn split(a: f64) -> (f64, f64) {
    const FACTOR: f64 = 134_217_729.0; // 2^27 + 1
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// `(x, y)` with `x = RN(a b)` and `x + y = a b` exactly.
///
/// [ORO] Algorithm 3.3 (TwoProduct, after Veltkamp and Dekker), Theorem 3.4.
/// Error: none if no step underflows or overflows, and `|y| <= u |x|`. For `f64`
/// it is enough that `a b = 0` or `|a b| >= 2^-968`, with `|a|, |b| <= 2^996`
/// and `|a b| <= 2^1023`. With underflow `|a b - x - y| <= 5 eta` (the same
/// theorem).
#[inline]
pub fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}

/// End of a sum: the pair, or `(lead, 0)` when a step was not finite.
#[inline]
fn finish_sum(z: (f64, f64), lead: f64) -> Dw {
    if z.0.is_finite() && z.1.is_finite() {
        Dw { hi: z.0, lo: z.1 }
    } else {
        Dw { hi: lead, lo: 0.0 }
    }
}

impl Dw {
    /// The number `a`, exactly.
    #[inline]
    pub fn from_f64(a: f64) -> Dw {
        Dw { hi: a, lo: 0.0 }
    }

    /// The nearest `f64`: `hi`, by the condition on a double word
    /// ([JMP] Definition 1.4). Relative error at most `u`.
    #[inline]
    pub fn to_f64(self) -> f64 {
        self.hi
    }

    /// `self + y`.
    ///
    /// [JMP] Algorithm 4 (DWPlusFP), section 2, Theorem 2.2: relative error at
    /// most `2 u^2`, cancellation included, if nothing overflows. (The paper
    /// notes that the QD library has this algorithm too; it gives no other.)
    #[inline]
    pub fn add_f(self, y: f64) -> Dw {
        let (sh, sl) = two_sum(self.hi, y);
        let v = self.lo + sl;
        finish_sum(fast_two_sum(sh, v), sh)
    }

    /// `self + y`.
    ///
    /// [JMP] Algorithm 6 (AccurateDWPlusDW), section 3, Theorem 3.1: relative
    /// error at most `3u^2 / (1 - 4u) < 3u^2 + 13u^3`, cancellation included, if
    /// nothing overflows. (The paper credits it to Li et al. and notes that the
    /// QD library has it. The cheaper Algorithm 5 has no relative bound for
    /// operands of opposite signs.)
    #[inline]
    pub fn add(self, y: Dw) -> Dw {
        let (sh, sl) = two_sum(self.hi, y.hi);
        let (th, tl) = two_sum(self.lo, y.lo);
        let c = sl + th;
        let (vh, vl) = fast_two_sum(sh, c);
        let w = tl + vl;
        finish_sum(fast_two_sum(vh, w), sh)
    }

    /// `self - y`, rounded: Algorithm 6 above on `self` and `-y`.
    #[inline]
    pub fn minus(self, y: Dw) -> f64 {
        self.add(Dw { hi: -y.hi, lo: -y.lo }).to_f64()
    }

    /// `self + a b`: TwoProduct gives `a b` exactly as a double word (up to `5 eta` when it underflows), added by
    /// Algorithm 6 above, with its bound.
    #[inline]
    pub fn add_prod(self, a: f64, b: f64) -> Dw {
        let (hi, lo) = two_prod(a, b);
        self.add(Dw { hi, lo })
    }

    /// `self + (a + c) b` for `|c| <= u |a|`: TwoProduct for `a b`, with `c b` joined to its low word in working precision (that
    /// costs at most `3 u^2 |a b|` more), then Algorithm 6.
    #[inline]
    pub fn add_prod_low(self, a: f64, c: f64, b: f64) -> Dw {
        let (h, l) = two_prod(a, b);
        let (hi, lo) = fast_two_sum(h, l + c * b);
        self.add(Dw { hi, lo })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const EPS: f64 = f64::EPSILON;
    #[test]
    fn cancellation() {
        let s = Dw::from_f64(1e20).add_prod(1.0 + EPS, 1.0 - EPS).add_f(-1e20).add_f(-1.0);
        assert!(s.to_f64().abs() < 1e20 * 2f64.powi(-100));
        let t = Dw::from_f64(1.0).add_prod(-(1.0 + EPS), 1.0 - EPS);
        assert_eq!(t.to_f64(), EPS * EPS);
    }
    #[test]
    fn low_words_survive_cancellation() {
        let p = |e: i32| 2f64.powi(e);
        assert_eq!(Dw { hi: 1.0, lo: p(-54) }.add(Dw { hi: -1.0, lo: p(-110) }), Dw { hi: p(-54), lo: p(-110) });
    }
    #[test]
    fn integers_are_exact() {
        // sums of products of integers below 2^30, against i128
        let (mut s, mut e, mut r) = (Dw::default(), 0i128, 1u64);
        for _ in 0..100_000 {
            r = r.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            let (a, b) = ((r >> 34) as i64 - (1 << 29), (r >> 4 & 0x3fff_ffff) as i64 - (1 << 29));
            s = s.add_prod(a as f64, b as f64);
            e += a as i128 * b as i128;
            assert_eq!(s.hi as i128 + s.lo as i128, e);
        }
    }
}
