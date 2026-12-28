// SPDX-License-Identifier: MIT OR Apache-2.0
//! Double-word ("double-double") arithmetic in binary64.
//!
//! A double-word number `x = (hi, lo)` is the unevaluated sum `hi + lo` of two
//! binary64 numbers with `hi = RN(hi + lo)` (J, Definition 1.4). Every
//! function below names its source and the proven bound. Sources:
//!
//! * J  = M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error
//!        bounds for basic building blocks of double-word arithmetic",
//!        ACM TOMS 44(2), 2017, article 15res (HAL hal-01351529v3).
//! * MR = J.-M. Muller, L. Rideau, "Formalization of double-word arithmetic,
//!        and comments on 'Tight and rigorous error bounds ...'",
//!        ACM TOMS 48(1), 2022 (HAL hal-02972245v2): Coq proofs of all
//!        bounds of J, and better bounds for J's Algorithms 10-12.
//! * O  = T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product",
//!        SIAM J. Sci. Comput. 26(6), 2005.
//! * L  = V. Lefevre, N. Louvet, J.-M. Muller, J. Picot, L. Rideau,
//!        "Accurate calculation of Euclidean norms using double-word
//!        arithmetic", ACM TOMS 49(1), 2023 (HAL hal-03482567v2).
//!
//! u = 2^-53. The theorems of J assume an unbounded exponent range: in
//! binary64 they hold when no operation overflows or underflows (additions
//! cannot underflow harmfully: a subnormal sum is exact, L Lemma 1.3). The
//! random tests use operands of magnitude 2^-400 .. 2^400, the edge tests
//! go to the limits of the format.
//!
//! TwoProduct: by default the split form (O Algorithm 3.3, Dekker/Veltkamp),
//! which is what wasm32 gets; the FMA form (O Algorithm 3.5) only when the
//! build has `target_feature = "fma"` and the including crate's feature
//! `std` (`f64::mul_add` is not in `core`). Both return the same pair, bit for
//! bit, whenever ab is finite and e_a + e_b >= -970 (see `two_product`), and
//! no other operation of this module uses a fused multiply-add. So the results
//! of an operation depend on whether the target has one only if a TwoProduct
//! inside it leaves that range. `div` can do so for ordinary quotients: see
//! there. This assumes f64 arithmetic is IEEE binary64, round-to-nearest
//! ties-to-even (not so on x86 without SSE2). Tested on x86-64, with and
//! without FMA, and on wasm32 (run in node).
//!
//! Written to be included as a module (`#[path = ".../dd.rs"] mod dd;`) in a
//! `#![no_std]` crate: only `core` is used. With the including crate's
//! feature `std`, `f64::sqrt` is used; without it, a correctly rounded integer
//! square root (`sqrt_rn_soft`) that returns the same bits. No `unsafe`.
//! Written from the papers above; no library source was read.

#![allow(clippy::many_single_char_names)]

use core::cmp::Ordering;
use core::ops::{Add, Div, Mul, Neg, Sub};

/// 2^p with p in the exponent range of normal binary64 numbers.
const fn pow2(p: i32) -> f64 {
    f64::from_bits(((p + 1023) as u64) << 52)
}

// ---------------------------------------------------------------------------
// Error-free transformations (O, Section 3)
// ---------------------------------------------------------------------------

/// TwoSum, O Algorithm 3.1 (Knuth). Returns (x, y) with x = fl(a + b) and
/// x + y = a + b exactly, |y| <= u|x| (O Theorem 3.4); underflow is
/// harmless (O, after Alg. 3.1). O assumes no overflow at all: the
/// intermediate x - a is about b and x - z about a, so |a|, |b| < 2^1023 and
/// a + b finite suffice (the harness found a NaN y for b = -MAX).
#[inline]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// FastTwoSum, O Algorithm 1.1 (Dekker). Returns (x, y) with x = fl(a + b)
/// and x + y = a + b exactly PROVIDED |a| >= |b| (O (1.1)), or a = 0, or
/// more generally exponent(a) >= exponent(b) (J, after Algorithm 1). No
/// overflow of a + b. It computes the same values as J's Algorithm 1
/// (Fast2Sum), since (a - x) + b = b - (x - a) under round-to-nearest.
#[inline]
pub fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let y = (a - x) + b;
    (x, y)
}

/// The constant "factor" = 2^s + 1, s = ceil(53/2) = 27, of O Algorithm 3.2.
const SPLIT_FACTOR: f64 = 134_217_729.0; // 2^27 + 1

/// Split, O Algorithm 3.2 (Dekker). Returns (x, y) with a = x + y, x and y
/// non-overlapping, |y| <= |x|, each with at most 26 nonzero bits (O, after
/// Alg. 3.2). Requires |a| < 2^996 so that factor * a does not overflow;
/// valid in the presence of underflow (O, after Alg. 3.2).
#[inline]
pub fn split(a: f64) -> (f64, f64) {
    let c = SPLIT_FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// Operands at or above this magnitude are scaled before `split`.
const SPLIT_LIMIT: f64 = pow2(995);
/// Products at or above this magnitude are computed on scaled operands, so
/// that a1*b1 (which may exceed |ab| slightly) cannot overflow.
const PRODUCT_LIMIT: f64 = pow2(1021);

/// TwoProduct, split form: O Algorithm 3.3 (Veltkamp, Dekker). Returns
/// (x, y) with x = fl(a * b) and x + y = a * b exactly (O Theorem 3.4,
/// (3.3)) when no underflow occurs. Sufficient: ab finite and
/// e_a + e_b >= -970 (e = floor(log2 |.|)): then every partial product is a
/// multiple of 2^(e_a + e_b - 104) >= 2^-1074 and nothing underflows.
///
/// Our addition to O's algorithm: if |a| or |b| >= 2^995 (a factor 2
/// below Split's limit 2^996, as a margin) or |fl(ab)| >= 2^1021, the larger operand is first multiplied
/// by 2^-54 and both outputs by 2^54 afterwards. Both scalings are exact
/// there (the scaled product stays >= 2^-133 in magnitude), so the returned
/// pair is again the exact pair (x, y), unless ab itself overflows.
/// A zero error term is returned as +0, as in the FMA form.
#[inline]
pub fn two_product_split(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    if a.abs() >= SPLIT_LIMIT || b.abs() >= SPLIT_LIMIT || x.abs() >= PRODUCT_LIMIT {
        return two_product_split_scaled(a, b);
    }
    two_product_split_core(a, b, x)
}

#[inline]
fn two_product_split_core(a: f64, b: f64, x: f64) -> (f64, f64) {
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    // `+ 0.0` turns a zero error -0 into +0 (and changes nothing else), so
    // the pair is bit-identical to the FMA form, whose zero error is +0.
    (x, y + 0.0)
}

#[cold]
fn two_product_split_scaled(a: f64, b: f64) -> (f64, f64) {
    const DOWN: f64 = pow2(-54);
    const UP: f64 = pow2(54);
    let (a, b) = if a.abs() >= b.abs() { (a * DOWN, b) } else { (a, b * DOWN) };
    let x = a * b;
    if !x.is_finite() || x.abs() >= PRODUCT_LIMIT || a.abs() >= SPLIT_LIMIT || b.abs() >= SPLIT_LIMIT {
        // Here |ab| >= 2^1075 or both |a|, |b| >= 2^995: ab overflows, no
        // exact pair exists; return the plain (infinite) product, zero error.
        return (x * UP, 0.0);
    }
    let (x, y) = two_product_split_core(a, b, x);
    (x * UP, y * UP)
}

/// TwoProductFMA, O Algorithm 3.5: x = fl(a * b), y = FMA(a, b, -x).
/// Exact (x + y = ab) when ab is finite and e_a + e_b >= -970
/// (J Section 1, after Algorithm 2: "ea + eb >= emin + p - 1"). Needs
/// `f64::mul_add`, i.e. the including crate's feature `std`. On targets
/// without a hardware FMA (wasm32) `mul_add` is a slow library call.
#[cfg(feature = "std")]
#[inline]
pub fn two_product_fma(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let y = a.mul_add(b, -x);
    (x, y)
}

/// True when `two_product` uses the FMA form (O Algorithm 3.5).
pub const TWO_PRODUCT_USES_FMA: bool = cfg!(all(feature = "std", target_feature = "fma"));

/// TwoProduct used by every algorithm below: the FMA form (O Alg. 3.5) when
/// the target has an FMA and `std` is on, the split form (O Alg. 3.3)
/// otherwise. Same pair, bit for bit, when ab is finite and
/// e_a + e_b >= -970 (both are then the unique exact pair).
#[inline]
pub fn two_product(a: f64, b: f64) -> (f64, f64) {
    #[cfg(all(feature = "std", target_feature = "fma"))]
    {
        two_product_fma(a, b)
    }
    #[cfg(not(all(feature = "std", target_feature = "fma")))]
    {
        two_product_split(a, b)
    }
}

// ---------------------------------------------------------------------------
// Correctly rounded square root of a binary64 number
// ---------------------------------------------------------------------------

/// RN(sqrt(a)) by integer arithmetic (own derivation, see PROVENANCE.md):
/// for a = m 2^e (m integer, e even after a shift), M = m 2^k with
/// M in [2^112, 2^114), r = isqrt(M) in [2^56, 2^57); sqrt(a) = (r + f) 2^((e-k)/2)
/// with 0 <= f < 1 and f > 0 iff r^2 != M; r + f is rounded to 53 bits,
/// ties to even. Returns the same bits as IEEE 754 sqrt whenever the
/// result is not NaN (+-0 and +inf unchanged). For a < 0 or NaN it returns
/// f64::NAN, whose sign and payload may differ from the hardware's.
pub fn sqrt_rn_soft(a: f64) -> f64 {
    if a.is_nan() || a < 0.0 {
        return f64::NAN;
    }
    if a == 0.0 || a == f64::INFINITY {
        return a;
    }
    let bits = a.to_bits();
    let biased = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & ((1u64 << 52) - 1);
    // a = m * 2^ex with m in [2^52, 2^53)
    let (m, mut ex) = if biased == 0 {
        let sh = frac.leading_zeros() - 11; // brings the top bit to bit 52
        (frac << sh, -1074 - sh as i32)
    } else {
        (frac | (1u64 << 52), biased - 1075)
    };
    let mut mm = m as u128;
    if ex & 1 != 0 {
        mm <<= 1;
        ex -= 1;
    }
    // mm in [2^52, 2^54); make it [2^112, 2^114)
    mm <<= 60;
    ex -= 60;
    let r = mm.isqrt(); // in [2^56, 2^57)
    let inexact = r * r != mm;
    let low = (r & 0xf) as u32;
    let mut q = (r >> 4) as u64; // in [2^52, 2^53)
    let mut e = ex / 2 + 4; // sqrt(a) ~ q * 2^e
    if low > 8 || (low == 8 && (inexact || q & 1 == 1)) {
        q += 1;
        if q == 1u64 << 53 {
            q >>= 1;
            e += 1;
        }
    }
    // The result is in [2^-537, 2^512): always normal.
    let biased_out = (e + 52 + 1023) as u64;
    f64::from_bits((biased_out << 52) | (q & ((1u64 << 52) - 1)))
}

/// RN(sqrt(a)): `f64::sqrt` with the feature `std`, `sqrt_rn_soft` otherwise.
#[inline]
fn sqrt_rn(a: f64) -> f64 {
    #[cfg(feature = "std")]
    {
        a.sqrt()
    }
    #[cfg(not(feature = "std"))]
    {
        sqrt_rn_soft(a)
    }
}

// ---------------------------------------------------------------------------
// The double-word type
// ---------------------------------------------------------------------------

/// A double-word number hi + lo with hi = RN(hi + lo) (J, Definition 1.4).
///
/// Special values: when the result of `add`, `sub`, `mul`, `sqr`, `div`, `sqrt`
/// or one of the `_f64` forms is zero, infinite or NaN, it is returned as
/// (h, 0) where h is the binary64 operation applied to the high parts (so
/// signed zeros, infinities and NaN follow IEEE 754 on hi). `from_sum`,
/// `from_product` and `mul_pow2` do not do this: with an infinite hi their lo
/// can be anything, NaN included.
///
/// Small results: below about 2^-969 the error bounds of products and
/// quotients no longer hold, and nothing in the result shows it. Below 2^-968,
/// `div`, `div_f64` and `mul_pow2` can also return a pair with hi != RN(hi + lo).
#[derive(Clone, Copy, Debug)]
pub struct Dw {
    pub hi: f64,
    pub lo: f64,
}

/// Exact power of two 2^512, used to scale operands of `div` and `sqrt`.
const S512: f64 = pow2(512);
const SM512: f64 = pow2(-512);
const S500: f64 = pow2(500);
const SM500: f64 = pow2(-500);
const S900: f64 = pow2(900);
const S1020: f64 = pow2(1020);
const S1000: f64 = pow2(1000);
const SM1000: f64 = pow2(-1000);
/// 2^-968: lower limit 2^(2k), k = ceil((emin + p)/2) = -484, of L Theorem
/// 3.6; also the limit below which div_f64 scales its dividend.
const LIMIT_2M968: f64 = pow2(-968);

impl Dw {
    pub const ZERO: Dw = Dw { hi: 0.0, lo: 0.0 };
    pub const ONE: Dw = Dw { hi: 1.0, lo: 0.0 };

    /// (hi, lo) as given. The caller guarantees hi = RN(hi + lo) (J Def. 1.4);
    /// otherwise use `from_sum`. Without it neither the error bounds nor the
    /// comparisons hold: (1, 1) == (2, 0) is false.
    #[inline]
    pub const fn new(hi: f64, lo: f64) -> Dw {
        Dw { hi, lo }
    }

    /// Renormalisation of an arbitrary pair: the double-word number equal to
    /// a + b, by TwoSum (O Algorithm 3.1, x = fl(a + b), x + y = a + b).
    #[inline]
    pub fn from_sum(a: f64, b: f64) -> Dw {
        let (hi, lo) = two_sum(a, b);
        Dw { hi, lo }
    }

    /// The exact product a * b as a double-word number (TwoProduct).
    #[inline]
    pub fn from_product(a: f64, b: f64) -> Dw {
        let (hi, lo) = two_product(a, b);
        Dw { hi, lo }
    }

    #[inline]
    pub const fn from_f64(a: f64) -> Dw {
        Dw { hi: a, lo: 0.0 }
    }

    /// RN(hi + lo), which is hi by J Definition 1.4.
    #[inline]
    pub const fn to_f64(self) -> f64 {
        self.hi
    }

    #[inline]
    pub fn is_finite(self) -> bool {
        self.hi.is_finite() && self.lo.is_finite()
    }

    #[inline]
    pub fn is_nan(self) -> bool {
        self.hi.is_nan() || self.lo.is_nan()
    }

    /// Exact.
    #[inline]
    pub fn neg(self) -> Dw {
        Dw { hi: -self.hi, lo: -self.lo }
    }

    /// Exact.
    #[inline]
    pub fn abs(self) -> Dw {
        if self.hi < 0.0 || (self.hi == 0.0 && self.hi.is_sign_negative()) {
            self.neg()
        } else {
            self
        }
    }

    /// Multiplication by 2^k for |k| <= 1000 (exact unless a part
    /// overflows or becomes subnormal). A k outside that range is replaced by
    /// the nearer of -1000 and 1000.
    #[inline]
    pub fn mul_pow2(self, k: i32) -> Dw {
        let k = k.clamp(-1000, 1000);
        let (k1, k2) = (k / 2, k - k / 2);
        let (s1, s2) = (pow2(k1), pow2(k2));
        Dw { hi: self.hi * s1 * s2, lo: self.lo * s1 * s2 }
    }

    /// Double-word plus double: J Algorithm 4 (DWPlusFP).
    /// Relative error <= 2u^2 (J Theorem 2.2, formally proved, MR Table 1;
    /// asymptotically optimal, J Section 2). Conditions: x a double-word
    /// number, no overflow (no underflow condition: additions only).
    /// Per J, the QD library uses this algorithm too.
    /// Near overflow, see `add_rescue`; if the sum of the high parts
    /// overflows, the result is infinite even where xl would have brought
    /// the exact sum back into range.
    #[inline]
    pub fn add_f64(self, y: f64) -> Dw {
        let z = self.add_f64_raw(y);
        if z.hi.is_finite() && z.hi != 0.0 {
            return z;
        }
        self.add_rescue(Dw::from_f64(y), true)
    }

    /// Zero, infinite or NaN result of `add` / `add_f64`. If the plain sum of
    /// the high parts is finite and nonzero, an intermediate of TwoSum
    /// overflowed (operands within a factor 2 of overflow): redo the sum on
    /// halved operands and double it (exact scalings at that magnitude).
    #[cold]
    fn add_rescue(self, y: Dw, f64_rhs: bool) -> Dw {
        let h = self.hi + y.hi;
        if h.is_finite() && h != 0.0 && self.is_finite() && y.is_finite() {
            let a = Dw { hi: self.hi * 0.5, lo: self.lo * 0.5 };
            let b = Dw { hi: y.hi * 0.5, lo: y.lo * 0.5 };
            let z = if f64_rhs { a.add_f64_raw(b.hi) } else { a.add_raw(b) };
            let z = Dw { hi: z.hi * 2.0, lo: z.lo * 2.0 };
            if !z.hi.is_finite() {
                return special(z.hi); // the sum overflows
            }
            return finish(z.hi, z.lo, h);
        }
        special(h)
    }

    #[inline]
    fn add_raw(self, y: Dw) -> Dw {
        let (sh, sl) = two_sum(self.hi, y.hi);
        let (th, tl) = two_sum(self.lo, y.lo);
        let c = sl + th;
        let (vh, vl) = fast_two_sum(sh, c);
        let w = tl + vl;
        let (hi, lo) = fast_two_sum(vh, w);
        Dw { hi, lo }
    }

    /// Double-word plus double-word: J Algorithm 6 (AccurateDWPlusDW).
    /// Relative error <= 3u^2/(1 - 4u) < 3u^2 + 13u^3 (J Theorem 3.1, p >= 3
    /// resp. p >= 6; formally proved and asymptotically optimal under
    /// ties-to-even, MR Property 2.1). Conditions: x, y double-word numbers,
    /// no overflow. J attributes this algorithm to Li et al. and says the QD
    /// library has it as "IEEE addition". J Algorithm 5 ("sloppy") is not
    /// provided: for operands of opposite signs J has no proof that its
    /// relative error is bounded, and gives an example where it is 1
    /// (J Section 3).
    #[inline]
    pub fn add(self, y: Dw) -> Dw {
        let z = self.add_raw(y);
        if z.hi.is_finite() && z.hi != 0.0 {
            return z;
        }
        self.add_rescue(y, false)
    }

    /// x - y as x + (-y) (J Algorithm 6, same bound as `add`).
    #[inline]
    pub fn sub(self, y: Dw) -> Dw {
        self.add(y.neg())
    }

    /// x - y as x + (-y) (J Algorithm 4, same bound as `add_f64`).
    #[inline]
    pub fn sub_f64(self, y: f64) -> Dw {
        self.add_f64(-y)
    }

    /// Double-word times double: J Algorithm 7 (DWTimesFP1), the smallest
    /// bound of J's three DW x FP algorithms and the only one of the two
    /// accurate ones that needs no fused multiply-add besides TwoProduct.
    /// Relative error <= (3/2)u^2 + 4u^3 (J Theorem 4.1, p >= 4; MR Table 1).
    /// Conditions: x a double-word number, no overflow or underflow.
    #[inline]
    pub fn mul_f64(self, y: f64) -> Dw {
        let (ch, cl1) = two_product(self.hi, y);
        let cl2 = self.lo * y;
        let (th, tl1) = fast_two_sum(ch, cl2);
        let tl2 = tl1 + cl1;
        let (zh, zl) = fast_two_sum(th, tl2);
        finish(zh, zl, self.hi * y)
    }

    /// Double-word times double-word: J Algorithm 10 (DWTimesDW1; Dekker's
    /// mul2, also in the QD library per J).
    /// Relative error <= 5u^2/(1 + u)^2 < 5u^2 under round-to-nearest
    /// ties-to-even (MR Theorem 2.6, p >= 6, Coq-proved); J Theorem 5.1 gives
    /// 7u^2/(1 + u)^2 (p >= 4). Conditions: x, y double-word numbers, no
    /// overflow or underflow.
    /// Why this one: J's Algorithms 11 and 12 (bounds 5u^2 and 4u^2 in MR
    /// Theorems 2.7, 2.8) need a fused multiply-add for RN(t + xl*yh), which
    /// wasm32 does not have; Algorithm 10 needs one only inside TwoProduct,
    /// whose split and FMA forms agree for e_a + e_b >= -970. Its bound
    /// (5u^2/(1 + u)^2, MR) is slightly below the one J proves for Algorithm
    /// 12, (5u^2 + u^3/2)/(1 + u)^2 (J Theorem 5.4); both are < 5u^2.
    #[inline]
    pub fn mul(self, y: Dw) -> Dw {
        let (ch, cl1) = two_product(self.hi, y.hi);
        let tl1 = self.hi * y.lo;
        let tl2 = self.lo * y.hi;
        let cl2 = tl1 + tl2;
        let cl3 = cl1 + cl2;
        let (zh, zl) = fast_two_sum(ch, cl3);
        finish(zh, zl, self.hi * y.hi)
    }

    /// x * x (J Algorithm 10 with y = x; same bound as `mul`).
    #[inline]
    pub fn sqr(self) -> Dw {
        self.mul(self)
    }

    /// Double-word divided by double: J Algorithm 15 (DWDivFP3), an
    /// improvement of Algorithm 14 that J credits to an anonymous reviewer
    /// (J footnote 2). J does not attribute it to the QD library; its
    /// Conclusion presents it as better than what that library uses. Relative error <= 3u^2 (J Theorem 6.2, p >= 4; MR Table 1).
    /// Lines 3 and 4 are exact (J, proof of Theorem 6.2). Conditions: x a
    /// double-word number, y != 0, no overflow or underflow.
    ///
    /// Our range extension: for 0 < |xh| < 2^-968 the error of th*y and the
    /// remainder x - th*y (about u|x|) would underflow, so x is multiplied
    /// by 2^512 and the quotient by 2^-512 afterwards (exact unless the
    /// quotient itself is near the underflow range); for |xh| > 2^1020,
    /// RN(th*y) may round to infinity, so x is multiplied by 2^-512 and the
    /// quotient by 2^512 (bits of xl below 2^-1074 are lost: relative change
    /// of x at most 2^-1583). Found by the edge harness: x = (MAX, ...),
    /// y = 1.64 2^972 returned only a binary64 quotient before.
    #[inline]
    pub fn div_f64(self, y: f64) -> Dw {
        let a = self.hi.abs();
        if a < LIMIT_2M968 && a != 0.0 {
            let z = Dw { hi: self.hi * S512, lo: self.lo * S512 }.div_f64_core(y);
            return finish(z.hi * SM512, z.lo * SM512, self.hi / y);
        }
        if a > S1020 && a.is_finite() {
            let z = Dw { hi: self.hi * SM512, lo: self.lo * SM512 }.div_f64_core(y);
            return finish(z.hi * S512, z.lo * S512, self.hi / y);
        }
        let z = self.div_f64_core(y);
        finish(z.hi, z.lo, self.hi / y)
    }

    #[inline]
    fn div_f64_core(self, y: f64) -> Dw {
        let th = self.hi / y;
        let (ph, pl) = two_product(th, y);
        let dh = self.hi - ph; // exact
        let dt = dh - pl; // exact
        let d = dt + self.lo;
        let tl = d / y;
        let (hi, lo) = fast_two_sum(th, tl);
        Dw { hi, lo }
    }

    /// Double-word divided by double-word: J Algorithm 18 (DWDivDW3). J does
    /// NOT attribute it to the QD library (J attributes Algorithm 16 to QD;
    /// Algorithm 18 is J's new algorithm, J Section 7 and Conclusion).
    ///
    /// Without a fused multiply-add outside TwoProduct:
    /// * line 2, rh = 1 - yh*th, is exact (J Property 6.1 with x = 1). We
    ///   compute it as (1 - P) - E with (P, E) = TwoProduct(yh, th): P is
    ///   within a factor 2 of 1, so 1 - P is exact (Sterbenz, J Lemma 1.2),
    ///   and (1 - P) - E = 1 - yh*th is a binary64 number, hence exact;
    /// * line 5 uses J Algorithm 7 instead of Algorithm 9: its bound
    ///   (3/2)u^2 + 4u^3 <= 2u^2 for p >= 3 is what the proof of J Theorem 7.2
    ///   uses at (49);
    /// * line 7 uses J Algorithm 10 instead of 12: its bound 5u^2/(1+u)^2
    ///   (MR Theorem 2.6, ties-to-even) <= 5u^2 is what the proof uses at (55).
    /// So J's proof of Theorem 7.2 applies unchanged: relative error
    /// <= 9.8u^2 (J Theorem 7.2, p >= 13; MR Table 1).
    ///
    /// Conditions: x, y double-word numbers, y != 0, no overflow or
    /// underflow. Our range extension: the correction terms of the
    /// reciprocal are about u^2/|y| and underflow for |y| > 2^900 or so, and
    /// 1/yh overflows for |yh| < 2^-1024; so for |yh| > 2^900 y is multiplied
    /// by 2^-512, for |yh| < 2^-1000 by 2^512, and the quotient by the same
    /// power of two afterwards. Exact, except that for |yh| > 2^900 bits of
    /// yl below 2^-1074 are lost (relative change of y at most 2^-1463).
    ///
    /// For |yh| just under 2^900 the last bits of lo can depend on whether the
    /// target has an FMA: 1/yh is then so small that TwoProduct(eh, th) in
    /// line 5 can leave the range where its two forms agree. The bound holds
    /// for both. Seen for |yh| in [2^890, 2^900); by an estimate, not a proof,
    /// it needs |yh| > 2^800.
    #[inline]
    pub fn div(self, y: Dw) -> Dw {
        let a = y.hi.abs();
        if a > S900 {
            return self.div_core(Dw { hi: y.hi * SM512, lo: y.lo * SM512 }).scale_back(SM512, self, y);
        }
        if a < SM1000 && a != 0.0 {
            return self.div_core(Dw { hi: y.hi * S512, lo: y.lo * S512 }).scale_back(S512, self, y);
        }
        let z = self.div_core(y);
        finish(z.hi, z.lo, self.hi / y.hi)
    }

    #[inline]
    fn div_core(self, y: Dw) -> Dw {
        let th = 1.0 / y.hi;
        let (p, e) = two_product(y.hi, th);
        let rh = (1.0 - p) - e; // = 1 - yh*th exactly
        let rl = -(y.lo * th);
        let (eh, el) = fast_two_sum(rh, rl);
        let d = Dw { hi: eh, lo: el }.mul_f64_raw(th); // J Alg. 7
        let m = d.add_f64_raw(th); // J Alg. 4
        self.mul_raw(m) // J Alg. 10
    }

    #[inline]
    fn scale_back(self, s: f64, x: Dw, y: Dw) -> Dw {
        finish(self.hi * s, self.lo * s, x.hi / y.hi)
    }

    // The three algorithms without the special-value fallback, for div.
    #[inline]
    fn add_f64_raw(self, y: f64) -> Dw {
        let (sh, sl) = two_sum(self.hi, y);
        let v = self.lo + sl;
        let (hi, lo) = fast_two_sum(sh, v);
        Dw { hi, lo }
    }
    #[inline]
    fn mul_f64_raw(self, y: f64) -> Dw {
        let (ch, cl1) = two_product(self.hi, y);
        let cl2 = self.lo * y;
        let (th, tl1) = fast_two_sum(ch, cl2);
        let tl2 = tl1 + cl1;
        let (hi, lo) = fast_two_sum(th, tl2);
        Dw { hi, lo }
    }
    #[inline]
    fn mul_raw(self, y: Dw) -> Dw {
        let (ch, cl1) = two_product(self.hi, y.hi);
        let cl2 = self.hi * y.lo + self.lo * y.hi;
        let cl3 = cl1 + cl2;
        let (hi, lo) = fast_two_sum(ch, cl3);
        Dw { hi, lo }
    }

    /// Square root of a double-word number: L Algorithm 8 (SQRTDWtoDW).
    /// Relative error <= (25/8)u^2 = 3.125u^2, asymptotically optimal
    /// (L Theorem 3.6, Coq-proved; p >= 5, x >= 2^(2k) with
    /// k >= (emin + p)/2, i.e. x >= 2^-968 in binary64). L Remark 3.9: no
    /// overflow can occur; L Remark 3.10: underflows are impossible or
    /// harmless (p + 3 <= emax).
    ///
    /// Line 5, rho1 = RN(xh - sh^2) "with an FMA", is computed without one:
    /// xh - sh^2 is a binary64 number (L Lemma 1.5) in this range; with
    /// (P, E) = TwoProduct(sh, sh), P = RN(sh^2) is within a factor 2 of xh,
    /// so xh - P is exact (Sterbenz) and (xh - P) - E = xh - sh^2 is exact.
    /// Our range extension: if xh < 2^-968 or xh > 2^1000, x is multiplied by
    /// 2^1000 resp. 2^-1000 and the result by 2^-500 resp. 2^500 (powers of
    /// 4: exact, except that bits of xl below 2^-1074 are lost when scaling
    /// down, a relative change of x of at most 2^-1075). The upper limit
    /// 2^1000 is a margin, not a necessity (L Remark 3.9). x < 0: NaN;
    /// x = +-0: x; x = +inf: +inf.
    #[inline]
    pub fn sqrt(self) -> Dw {
        let xh = self.hi;
        if !(xh > 0.0) || xh == f64::INFINITY {
            // 0, -0, negative, NaN, +inf
            return Dw { hi: sqrt_rn(xh), lo: 0.0 };
        }
        if xh < LIMIT_2M968 {
            let z = Dw { hi: xh * S1000, lo: self.lo * S1000 }.sqrt_core();
            return Dw { hi: z.hi * SM500, lo: z.lo * SM500 };
        }
        if xh > S1000 {
            let z = Dw { hi: xh * SM1000, lo: self.lo * SM1000 }.sqrt_core();
            return Dw { hi: z.hi * S500, lo: z.lo * S500 };
        }
        self.sqrt_core()
    }

    #[inline]
    fn sqrt_core(self) -> Dw {
        let sh = sqrt_rn(self.hi);
        let (p, e) = two_product(sh, sh);
        let rho1 = (self.hi - p) - e; // = xh - sh^2 exactly
        let rho2 = self.lo + rho1;
        let sl = rho2 / (2.0 * sh);
        let (hi, lo) = fast_two_sum(sh, sl);
        Dw { hi, lo }
    }
}

/// Returns (zh, zl), unless zh is zero, infinite or NaN: then (h, 0) with h
/// the binary64 operation on the high parts.
#[inline(always)]
fn finish(zh: f64, zl: f64, h: f64) -> Dw {
    if zh.is_finite() && zh != 0.0 {
        Dw { hi: zh, lo: zl }
    } else {
        special(h)
    }
}

#[cold]
fn special(h: f64) -> Dw {
    Dw { hi: h, lo: 0.0 }
}

// ---------------------------------------------------------------------------
// Comparisons (exact for double-word numbers: hi = RN(x) is monotonic in x,
// and the representation of a value is unique up to the sign of a zero lo).
// ---------------------------------------------------------------------------

impl PartialEq for Dw {
    #[inline]
    fn eq(&self, other: &Dw) -> bool {
        self.hi == other.hi && self.lo == other.lo
    }
}

impl PartialOrd for Dw {
    #[inline]
    fn partial_cmp(&self, other: &Dw) -> Option<Ordering> {
        match self.hi.partial_cmp(&other.hi)? {
            Ordering::Equal => self.lo.partial_cmp(&other.lo),
            o => Some(o),
        }
    }
}

impl From<f64> for Dw {
    #[inline]
    fn from(a: f64) -> Dw {
        Dw::from_f64(a)
    }
}

impl Neg for Dw {
    type Output = Dw;
    #[inline]
    fn neg(self) -> Dw {
        Dw::neg(self)
    }
}

impl Add for Dw {
    type Output = Dw;
    #[inline]
    fn add(self, y: Dw) -> Dw {
        Dw::add(self, y)
    }
}
impl Add<f64> for Dw {
    type Output = Dw;
    #[inline]
    fn add(self, y: f64) -> Dw {
        self.add_f64(y)
    }
}
impl Sub for Dw {
    type Output = Dw;
    #[inline]
    fn sub(self, y: Dw) -> Dw {
        Dw::sub(self, y)
    }
}
impl Sub<f64> for Dw {
    type Output = Dw;
    #[inline]
    fn sub(self, y: f64) -> Dw {
        self.sub_f64(y)
    }
}
impl Mul for Dw {
    type Output = Dw;
    #[inline]
    fn mul(self, y: Dw) -> Dw {
        Dw::mul(self, y)
    }
}
impl Mul<f64> for Dw {
    type Output = Dw;
    #[inline]
    fn mul(self, y: f64) -> Dw {
        self.mul_f64(y)
    }
}
impl Div for Dw {
    type Output = Dw;
    #[inline]
    fn div(self, y: Dw) -> Dw {
        Dw::div(self, y)
    }
}
impl Div<f64> for Dw {
    type Output = Dw;
    #[inline]
    fn div(self, y: f64) -> Dw {
        self.div_f64(y)
    }
}

// ---------------------------------------------------------------------------
// Unit tests (special cases). The accuracy harness is in tools/.
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    const U: f64 = 1.0 / 9007199254740992.0; // 2^-53

    fn dw(h: f64, l: f64) -> Dw {
        let d = Dw::from_sum(h, l);
        assert_eq!(d.hi, h, "test operand not a double-word number");
        d
    }

    fn bits(d: Dw) -> (u64, u64) {
        (d.hi.to_bits(), d.lo.to_bits())
    }

    #[test]
    fn error_free_small() {
        assert_eq!(two_sum(1.0, U), (1.0, U));
        assert_eq!(two_sum(1.0, -1.0), (0.0, 0.0));
        assert_eq!(two_sum(U, 1.0), (1.0, U));
        assert_eq!(fast_two_sum(1.0, U), (1.0, U));
        assert_eq!(fast_two_sum(1.0, 3.0 * U), (1.0 + 4.0 * U, -U));
        let (x, y) = two_product(1.0 + 2.0 * U, 1.0 + 2.0 * U);
        assert_eq!((x, y), (1.0 + 4.0 * U, 4.0 * U * U));
        let (x, y) = two_product_split(1.0 + 2.0 * U, 1.0 - 2.0 * U);
        assert_eq!((x, y), (1.0, -4.0 * U * U));
        let (h, l) = split(1.0 + 2.0 * U);
        assert_eq!(h + l, 1.0 + 2.0 * U);
        assert_eq!(h, 1.0);
        // split parts have at most 26 bits
        let a = 0.1f64;
        let (h, l) = split(a);
        assert_eq!(h + l, a);
        assert_eq!((h.to_bits() & ((1u64 << 27) - 1)), 0);
    }

    #[cfg(feature = "std")]
    #[test]
    fn two_product_forms_agree_and_scale() {
        let cases = [
            (3.0, 7.0),
            (0.1, 0.3),
            (1.5e300, 1.1e-300),
            (2.0f64.powi(1000) * 1.3, 1.7),
            (1.9, f64::MAX / 2.1),
            (f64::MAX, 0.75),
            (-0.7, 2.0f64.powi(1010) * 1.1),
        ];
        for (a, b) in cases {
            let (x, y) = two_product_split(a, b);
            let (xf, yf) = two_product_fma(a, b);
            assert_eq!((x.to_bits(), y.to_bits()), (xf.to_bits(), yf.to_bits()), "{a} {b}");
            assert_eq!(x, a * b);
        }
        // exact products: the zero error term is +0 in both forms
        for (a, b) in [(3.0, 0.5), (-3.0, 0.5), (-0.0, 2.0), (0.0, -2.0), (-1.5, -4.0)] {
            assert_eq!(two_product_split(a, b).1.to_bits(), 0);
            assert_eq!(two_product_fma(a, b).1.to_bits(), 0);
        }
    }

    #[cfg(feature = "std")]
    #[test]
    fn soft_sqrt_matches_ieee() {
        let mut s = 0x9e3779b97f4a7c15u64;
        for _ in 0..200_000 {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            let a = f64::from_bits(s & 0x7fff_ffff_ffff_ffff);
            if a.is_nan() {
                continue;
            }
            assert_eq!(sqrt_rn_soft(a).to_bits(), a.sqrt().to_bits(), "{a:e}");
        }
        for a in [0.0, -0.0, f64::INFINITY, f64::MIN_POSITIVE, 5e-324, f64::MAX, 4.0, 2.0, 1.0 - U] {
            assert_eq!(sqrt_rn_soft(a).to_bits(), a.sqrt().to_bits(), "{a:e}");
        }
        assert!(sqrt_rn_soft(-1.0).is_nan());
        assert!(sqrt_rn_soft(f64::NAN).is_nan());
    }

    #[test]
    fn zeros_and_signs() {
        let z = Dw::ZERO;
        let nz = Dw::new(-0.0, 0.0);
        assert!(z.add(nz).hi.is_sign_positive());
        assert!(nz.add(nz).hi.is_sign_negative());
        assert!(nz.add_f64(-0.0).hi.is_sign_negative());
        let one = Dw::ONE;
        let r = one.sub(one);
        assert_eq!(bits(r), (0, 0));
        assert!(r.hi.is_sign_positive());
        let m = Dw::new(-2.0, 0.0).mul(Dw::ZERO);
        assert!(m.hi == 0.0 && m.hi.is_sign_negative() && m.lo == 0.0);
        let m = Dw::new(-2.0, 0.0).mul_f64(0.0);
        assert!(m.hi == 0.0 && m.hi.is_sign_negative());
        let d = Dw::ZERO.div(Dw::new(-3.0, 0.0));
        assert!(d.hi == 0.0 && d.hi.is_sign_negative());
        let d = Dw::new(-0.0, 0.0).div_f64(5.0);
        assert!(d.hi == 0.0 && d.hi.is_sign_negative());
        assert_eq!(bits(Dw::new(-0.0, 0.0).sqrt()), ((-0.0f64).to_bits(), 0));
        assert_eq!(bits(Dw::ZERO.sqrt()), (0, 0));
        // signs: (-x)*(y) = -(x*y) exactly, etc.
        let x = dw(1.0 / 3.0, 1.0 / 3.0 * U * 0.37);
        let y = dw(-7.25, 1e-17);
        assert_eq!(bits(x.neg().mul(y)), bits(x.mul(y).neg()));
        assert_eq!(bits(x.neg().div(y)), bits(x.div(y).neg()));
        assert_eq!(bits(x.neg().add(y.neg())), bits(x.add(y).neg()));
        assert_eq!(bits(x.neg().mul_f64(-2.5)), bits(x.mul_f64(2.5)));
        assert_eq!(bits(x.neg().div_f64(-2.5)), bits(x.div_f64(2.5)));
    }

    /// 2^k for -1074 <= k <= 1023, built from bits (exact).
    fn p2(k: i32) -> f64 {
        if k >= -1022 {
            f64::from_bits(((k + 1023) as u64) << 52)
        } else {
            f64::from_bits(1u64 << (k + 1074))
        }
    }

    /// |a - b| <= c u^2 |b|, with a - b evaluated by `sub` (its own error is
    /// below 3.1u^2 |a - b|, negligible here).
    fn close(a: Dw, b: Dw, c: f64) -> bool {
        let d = a.sub(b);
        d.hi.abs() <= c * U * U * b.hi.abs()
    }

    #[test]
    fn exact_results() {
        let x = dw(1.0, U / 2.0); // 1 + 2^-54 (ties to even: hi stays 1)
        let y = dw(3.0, -U);
        // the exact sum 4 - u/2 is a double-word number
        assert_eq!(bits(x.add(y)), bits(dw(4.0, -U / 2.0)));
        assert_eq!(bits(x.sub(x)), (0, 0));
        assert_eq!(bits(x.add_f64(-1.0)), bits(Dw::new(U / 2.0, 0.0)));
        // short products are exact: (3 + 2u) * 5 = 15 + 10u
        assert_eq!(bits(dw(3.0, 2.0 * U).mul(Dw::from_f64(5.0))), bits(Dw::from_sum(15.0, 10.0 * U)));
        assert_eq!(bits(dw(3.0, 2.0 * U).mul_f64(5.0)), bits(Dw::from_sum(15.0, 10.0 * U)));
        // (3 + 2u)(5 - 4u) = 15 - 2u - 8u^2: Algorithm 10 drops xl*yl, within 5u^2
        let p = dw(3.0, 2.0 * U).mul(dw(5.0, -4.0 * U));
        assert!(close(p, Dw::from_sum(15.0, -2.0 * U - 8.0 * U * U), 5.0));
        assert_eq!(bits(dw(6.0, 3.0 * U).div_f64(3.0)), bits(dw(2.0, U)));
        assert!(close(dw(6.0, 3.0 * U).div(dw(3.0, 0.0)), dw(2.0, U), 9.8));
        let q = Dw::ONE.div(dw(3.0, 0.0));
        let r = q.mul_f64(3.0).sub(Dw::ONE);
        assert!(r.hi.abs() < 12.0 * U * U);
        assert_eq!(bits(dw(9.0, 0.0).sqrt()), bits(dw(3.0, 0.0)));
        assert_eq!(bits(dw(2.25, 0.0).sqrt()), bits(dw(1.5, 0.0)));
        // (1 + u)^2 = 1 + 2u + u^2 is a double-word number; its root is 1 + u
        assert_eq!(bits(dw(1.0 + 2.0 * U, U * U).sqrt()), bits(dw(1.0, U)));
    }

    #[test]
    fn powers_of_two() {
        let x = dw(1.0 / 3.0, (1.0 / 3.0) * U / 3.0);
        for k in [-900, -100, -1, 1, 7, 300, 900] {
            let t = p2(k);
            assert_eq!(bits(x.mul_f64(t)), bits(x.mul_pow2(k)));
            assert_eq!(bits(x.mul(Dw::from_f64(t))), bits(x.mul_pow2(k)));
            assert_eq!(bits(x.div_f64(t)), bits(x.mul_pow2(-k)));
            assert_eq!(bits(x.div(Dw::from_f64(t))), bits(x.mul_pow2(-k)));
        }
        for k in [-1074, -1073, -1022, -969, -968, -100, -1, 0, 1, 2, 999, 1000, 1001, 1023] {
            let t = p2(k);
            let r = Dw::from_f64(t).sqrt();
            if k % 2 == 0 {
                assert_eq!(bits(r), (p2(k / 2).to_bits(), 0), "k={k}");
            } else {
                // r^2 = t (1 + d), |d| <= 2(3.125u^2) + 5u^2 + small
                let sq = r.mul(r);
                assert!(close(sq, Dw::from_f64(t), 12.0), "k={k}");
            }
        }
        // division with huge or tiny divisors (scaled paths)
        let big = dw(p2(1010) * 1.5, p2(1010 - 60));
        assert!(close(big.div(big), Dw::ONE, 9.8));
        let tiny = Dw::new(p2(-1060) * 1.25, 0.0);
        assert!(close(tiny.div(tiny), Dw::ONE, 9.8));
        let q = Dw::from_f64(1e300).div(Dw::from_f64(1.5e308));
        assert!(close(q.mul_f64(1.5e308), Dw::from_f64(1e300), 12.0));
        // 2^900 < |y| < 2^1000: the reciprocal's corrections would underflow
        let xb = dw(1.3 * p2(997), 1.3 * p2(997 - 55));
        let yb = dw(-1.1 * p2(977), 1.7 * p2(977 - 54));
        assert!(close(xb.div(yb).mul(yb), xb, 16.0));
        // dividend near overflow for div_f64 (scaled path; found by the harness)
        let xm = Dw::new(f64::MAX, -f64::from_bits(0x7c6f_e1a7_42d9_7ec1)); // -0x1.fe1a742d97ec1p+967
        let ym = f64::from_bits(0x7cba_427d_f418_00b5); // 0x1.a427df41800b5p+972
        let qm = xm.div_f64(ym);
        assert!(qm.lo != 0.0);
        assert!(close(qm.mul_f64(ym * p2(-8)), xm.mul_pow2(-8), 6.0));
        // tiny dividend for div_f64 (scaled path)
        let xt = dw(-1.0000000000003 * p2(-994), 0.0);
        let yt = 1.4142135623731 * p2(-959);
        assert!(close(xt.div_f64(yt).mul_f64(yt), xt, 6.0));
        let q = Dw::from_f64(3.0 * p2(-1070)).div(Dw::from_f64(p2(-1072)));
        assert!(close(q, Dw::from_f64(12.0), 9.8));
    }

    #[test]
    fn non_finite() {
        let inf = Dw::from_f64(f64::INFINITY);
        let one = Dw::ONE;
        assert_eq!(one.add(inf).hi, f64::INFINITY);
        assert!(inf.sub(inf).hi.is_nan());
        assert_eq!(inf.mul_f64(-2.0).hi, f64::NEG_INFINITY);
        assert!(inf.mul(Dw::ZERO).hi.is_nan());
        assert_eq!(one.div(Dw::ZERO).hi, f64::INFINITY);
        assert_eq!(one.div_f64(-0.0).hi, f64::NEG_INFINITY);
        assert_eq!(bits(one.div(inf)), (0, 0));
        assert!(Dw::ZERO.div(Dw::ZERO).hi.is_nan());
        assert!(Dw::from_f64(-1.0).sqrt().hi.is_nan());
        assert_eq!(inf.sqrt().hi, f64::INFINITY);
        assert!(Dw::new(f64::NAN, 0.0).add(one).hi.is_nan());
        assert_eq!(Dw::from_f64(f64::MAX).add_f64(f64::MAX).hi, f64::INFINITY);
        assert_eq!(Dw::from_f64(f64::MAX).mul_f64(2.0).hi, f64::INFINITY);
        // near overflow: TwoSum's x - a overflows for b = -MAX (rescued)
        let a = f64::from_bits(0x7fd2_c142_f536_0aef); // 0x1.2c142f5360aefp+1022
        let z = Dw::from_f64(a).add_f64(-f64::MAX);
        assert_eq!(z.hi, a - f64::MAX);
        assert!(z.lo.abs() == p2(970) || z.lo == 0.0, "{z:?}");
        let z2 = Dw::from_f64(a).add(Dw::from_f64(-f64::MAX));
        assert_eq!(bits(z2), bits(z));
        assert_eq!(Dw::from_f64(f64::MAX).add(Dw::from_f64(f64::MAX * 0.5)).hi, f64::INFINITY);
        for z in [one.add(inf), inf.mul_f64(3.0), one.div(Dw::ZERO)] {
            assert_eq!(z.lo, 0.0);
        }
    }

    #[test]
    fn comparisons() {
        let a = dw(1.0, U / 4.0);
        let b = dw(1.0, -U / 4.0);
        assert!(b < a && a > b && a != b);
        assert!(a == dw(1.0, U / 4.0));
        assert!(Dw::from_f64(2.0) > a);
        assert!(Dw::ZERO == Dw::new(-0.0, 0.0));
        assert!(Dw::new(f64::NAN, 0.0).partial_cmp(&a).is_none());
        assert_eq!(a.abs(), a);
        assert_eq!(a.neg().abs(), a);
        assert_eq!(a.to_f64(), 1.0);
    }

    #[test]
    fn published_examples() {
        // J Section 2: generic example of Algorithm 4, error ~ 2u^2 - 6u^3.
        let x = dw(1.0, (9007199254740991.0) * U * U);
        let y = -0.5 * (1.0 - U);
        let z = x.add_f64(y);
        assert_eq!(bits(z), bits(Dw::from_sum(0.5, 1.5 * U)));
        // MR Property 2.1: Algorithm 6 returns 1/2 + 3u/2.
        let x = dw(1.0, U - U * U);
        let y = dw(-0.5 + U / 2.0, -U * U / 2.0 + U * U * U);
        let z = x.add(y);
        assert_eq!(bits(z), bits(Dw::from_sum(0.5, 1.5 * U)));
    }
}
