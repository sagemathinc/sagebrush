//! num-bigint's API on dashu's integers: newtypes over `IBig` and `UBig`
//! with the operators (including mixed with primitives and references),
//! the num-traits and num-integer traits, and the inherent methods the
//! engines call.  Semantics are num-bigint's: `/` and `%` truncate,
//! `div_floor`/`mod_floor` floor, `>>` rounds toward minus infinity.

use dashu_base::{Abs, BitTest, DivRem, ExtendedGcd, Gcd, SquareRoot, UnsignedAbs};
use dashu_int::{IBig, UBig};
use std::cmp::Ordering;
use std::fmt;
use std::iter::{Product, Sum};
use std::ops::*;
use std::str::FromStr;

/// num-bigint's `Sign`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Sign {
    Minus,
    NoSign,
    Plus,
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct BigInt(pub IBig);

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct BigUint(pub UBig);

use crate::XgcdFallback;

fn ilimbs(x: &IBig) -> usize {
    (x.unsigned_abs().bit_len().div_ceil(64)).max(1)
}

/// dashu's gcd_ext, or from `hgcd::XGCD_THRESHOLD_BITS` bits on (the smaller
/// operand) the half-gcd's, which gives the same cofactors: on the
/// magnitudes, each cofactor then taking its operand's sign.
fn xgcd_ibig(a: &IBig, b: &IBig) -> (UBig, IBig, IBig) {
    // (the magnitudes' sizes read in place: below the cutoff nothing is copied)
    if a.bit_len().min(b.bit_len()) < crate::hgcd::XGCD_THRESHOLD_BITS {
        return a.gcd_ext(b);
    }
    let (g, x, y) = crate::hgcd::xgcd(&a.unsigned_abs(), &b.unsigned_abs());
    let x = if *a < IBig::ZERO { -x } else { x };
    let y = if *b < IBig::ZERO { -y } else { y };
    (g, x, y)
}

/// Whether (g, x, y) is a certified extended gcd of (a, b): x a + y b = g
/// makes g a multiple of the gcd, and g (positive) dividing a and b makes
/// it the gcd.
#[doc(hidden)]
pub fn xgcd_certified(a: &IBig, b: &IBig, g: &IBig, x: &IBig, y: &IBig) -> bool {
    x * a + y * b == *g && *g > IBig::ZERO && (a % g).is_zero() && (b % g).is_zero()
}

/// Whether the backend's answer for the inverse of a (0 < a < m) modulo m
/// is certified: with g = 1, x a = 1 (mod m); with g > 1 (no inverse), g
/// dividing a and m.
#[doc(hidden)]
pub fn modinv_certified(a: &IBig, m: &IBig, g: &IBig, x: &IBig) -> bool {
    if g.is_one() {
        (x * a - IBig::ONE) % m == IBig::ZERO
    } else {
        *g > IBig::ONE && (a % g).is_zero() && (m % g).is_zero()
    }
}

/// (g, x, y) with x a + y b = g = gcd(a, b) >= 0: the plain extended Euclid
/// on |a| and |b|, the reference the checked extended gcd falls back to;
/// each step's sizes into `steps`: the dividend's and divisor's limbs, and
/// the two coefficients' it updates.
#[doc(hidden)]
pub fn xgcd_euclid(a: &IBig, b: &IBig, steps: &mut Vec<[usize; 4]>) -> (IBig, IBig, IBig) {
    let (mut r0, mut r1) = (IBig::from(a.unsigned_abs()), IBig::from(b.unsigned_abs()));
    let (mut s0, mut s1, mut t0, mut t1) = (IBig::ONE, IBig::ZERO, IBig::ZERO, IBig::ONE);
    while !r1.is_zero() {
        steps.push([ilimbs(&r0), ilimbs(&r1), ilimbs(&s1), ilimbs(&t1)]);
        let (q, r) = (&r0).div_rem(&r1);
        let s = &s0 - &q * &s1;
        let t = &t0 - &q * &t1;
        (r0, r1, s0, s1, t0, t1) = (r1, r, s1, s, t1, t);
    }
    if *a < IBig::ZERO {
        s0 = -s0;
    }
    if *b < IBig::ZERO {
        t0 = -t0;
    }
    (r0, s0, t0)
}

#[cfg(feature = "test-hooks")]
thread_local! {
    static FORCE_FALLBACK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// The fallbacks taken while recording (tests: the exact charge).
    static RECORDED: std::cell::RefCell<Option<Vec<XgcdFallback>>> = const { std::cell::RefCell::new(None) };
}

/// Tests: notes a fallback taken, when recording (nothing otherwise).
fn record(f: &XgcdFallback) {
    #[cfg(feature = "test-hooks")]
    RECORDED.with(|r| {
        if let Some(v) = r.borrow_mut().as_mut() {
            v.push(f.clone());
        }
    });
    let _ = f;
}

/// Whether a test forces the fallback (always false without the test hooks).
fn fallback_forced() -> bool {
    #[cfg(feature = "test-hooks")]
    {
        FORCE_FALLBACK.with(|c| c.get())
    }
    #[cfg(not(feature = "test-hooks"))]
    {
        false
    }
}

/// Tests (feature `test-hooks`): runs `f` with the checked extended gcd
/// taking its fallback whatever dashu returns (to pin the fallback's
/// charge), on this thread, then restores it (unwinding too).
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn with_xgcd_fallback_forced<T>(f: impl FnOnce() -> T) -> T {
    struct Reset(bool);
    impl Drop for Reset {
        fn drop(&mut self) {
            FORCE_FALLBACK.with(|c| c.set(self.0));
        }
    }
    let _reset = Reset(FORCE_FALLBACK.with(|c| c.replace(true)));
    f()
}

/// Tests (feature `test-hooks`): [`with_xgcd_fallback_forced`], and every
/// fallback taken in `f`, in order (to price each site's charge exactly).
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn with_xgcd_fallback_recorded<T>(f: impl FnOnce() -> T) -> (T, Vec<XgcdFallback>) {
    struct Reset(Option<Vec<XgcdFallback>>);
    impl Drop for Reset {
        fn drop(&mut self) {
            let prev = self.0.take();
            RECORDED.with(|r| *r.borrow_mut() = prev);
        }
    }
    let prev = RECORDED.with(|r| r.borrow_mut().replace(vec![]));
    let reset = Reset(prev);
    let x = with_xgcd_fallback_forced(f);
    let taken = RECORDED.with(|r| r.borrow_mut().take()).unwrap_or_default();
    drop(reset);
    (x, taken)
}

// ---- formatting and parsing

macro_rules! fmt_via_inner {
    ($t:ty) => {
        impl fmt::Display for $t {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::Display::fmt(&self.0, f)
            }
        }
        impl fmt::Debug for $t {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::Display::fmt(&self.0, f)
            }
        }
        impl fmt::LowerHex for $t {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::LowerHex::fmt(&self.0, f)
            }
        }
    };
}
fmt_via_inner!(BigInt);
fmt_via_inner!(BigUint);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseBigIntError;
impl fmt::Display for ParseBigIntError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("invalid big integer literal")
    }
}
impl std::error::Error for ParseBigIntError {}

// num-bigint's text: one '+' before the digits (not "++"), and for a BigInt
// one '-' instead (not "-+"), then digits, never a leading '_'; dashu's parser
// takes a sign itself, so "+-1" was -1 and "_1" was 1
fn parse_ubig(s: &str, radix: u32) -> Option<UBig> {
    let s = match s.strip_prefix('+') {
        Some(t) if !t.starts_with('+') => t,
        _ => s,
    };
    if s.starts_with(['_', '+', '-']) {
        return None;
    }
    UBig::from_str_radix(s, radix).ok()
}
fn parse_ibig(s: &str, radix: u32) -> Option<IBig> {
    match s.strip_prefix('-') {
        Some(t) if !t.starts_with('+') => parse_ubig(t, radix).map(|m| -IBig::from(m)),
        _ => parse_ubig(s, radix).map(IBig::from),
    }
}

impl FromStr for BigInt {
    type Err = ParseBigIntError;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        parse_ibig(s, 10).map(BigInt).ok_or(ParseBigIntError)
    }
}
impl FromStr for BigUint {
    type Err = ParseBigIntError;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        parse_ubig(s, 10).map(BigUint).ok_or(ParseBigIntError)
    }
}

// ---- conversions from primitives

macro_rules! from_prims {
    ($($p:ty),*) => {$(
        impl From<$p> for BigInt {
            #[inline]
            fn from(x: $p) -> Self {
                BigInt(IBig::from(x))
            }
        }
    )*};
}
from_prims!(i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);
macro_rules! from_uprims {
    ($($p:ty),*) => {$(
        impl From<$p> for BigUint {
            #[inline]
            fn from(x: $p) -> Self {
                BigUint(UBig::from(x))
            }
        }
    )*};
}
from_uprims!(u8, u16, u32, u64, u128, usize);
impl From<BigUint> for BigInt {
    fn from(x: BigUint) -> Self {
        BigInt(IBig::from(x.0))
    }
}

// ---- operators

/// Operands with at least this many 64-bit words on both sides always go to the 3-prime NTT (crate::ntt):
/// from here dashu's own route is its slower NTT, or Toom-3 at a size where ours is faster.  (hgcd's shared
/// transforms of sums of products are gated on it too.)
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub const NTT_MUL_WORDS: usize = 4096;

/// Below this many 64-bit words on the shorter side, a product is never the NTT's.
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub const NTT_MIN_WORDS: usize = 1024;

/// Above this many 64-bit words on the shorter side, dashu's own route is its NTT (its threshold), which ours beats
/// unless the product is highly unbalanced (see NTT_LONG_RATIO).
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub const NTT_ALWAYS_WORDS: usize = 4000;

/// Between dashu's NTT threshold and NTT_MUL_WORDS, ours only while its padded transform (the power of two at or
/// above la + lb - 1) has at most 2 NTT_LONG_RATIO times the shorter operand's words: dashu's NTT cuts the longer
/// operand into pieces and transforms the shorter once, where ours transforms the whole product, and ours loses
/// once its padding doubles past that.  On this band (4001 to 4095 words) that is la + lb - 1 <= 65536.  Measured,
/// cold, in fresh processes: ours 0.68 to 0.93 of dashu's time up to 4001 x 61536 (also 4050 x 61487, 4095 x 61442),
/// 1.29 to 1.40 times one word past each (the transform doubling to 131072 points).
/// From NTT_MUL_WORDS on, every product is ours, as before.
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub const NTT_LONG_RATIO: usize = 16;

// A truncated transform still builds a power-of-two table. For 4096 and
// 8192 points, use it when each input fills at least 3/8 of the table.
// EPYC 9B14: at 1536 words about even cold and 0.72–0.78 of dashu warm.
// Reset the decision after the table doubles, including for squares.
#[inline]
fn filled_transform(lo: usize, hi: usize) -> bool {
    (lo >= 1536 && lo + hi <= 4097) || (lo >= 3072 && lo + hi <= 8193)
}

/// Whether a product of `la` by `lb` 64-bit words (not a square: see [`ntt_route_sqr`]) is the 3-prime NTT's
/// (64-bit targets), chosen from the two lengths alone:
/// - never below NTT_MIN_WORDS on the shorter side, and always from NTT_MUL_WORDS;
/// - above NTT_ALWAYS_WORDS (dashu's own NTT), the NTT while its padded transform is at most 2 NTT_LONG_RATIO times
///   the shorter side;
/// - from NTT_MIN_WORDS to NTT_ALWAYS_WORDS, on well-filled medium transforms (see `filled_transform`),
///   then by the older cost model with a margin. The model approximates dashu's route as
///   Toom-3 on chunks of the shorter operand's length, about 10.2 lo^1.465 ns per chunk; the NTT's cost follows its
///   transform length n (the power of two at or above la + lb - 1), about 12.5 n log2 n ns.  The NTT is chosen only
///   when that is at most 0.65 of Toom-3's, so that a first product, whose transform tables are built inside it, is
///   not slower either (measured cold and warm, in fresh processes).
/// The constants were fitted on one core of an n2-standard-16 against both routes, timed separately (balanced and
/// 2:1 to 64:1, short side 1024 to 6000 words).  The model holds the doubling of the transform length just past
/// each power of two, which is why the choice is not a single threshold.
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub fn ntt_route(la: usize, lb: usize) -> bool {
    let (lo, hi) = (la.min(lb), la.max(lb));
    if lo < NTT_MIN_WORDS {
        return false;
    }
    if lo >= NTT_MUL_WORDS {
        return true;
    }
    if lo > NTT_ALWAYS_WORDS {
        // (the padded transform: a power of two, so on this band at most 65536 points)
        return (la + lb - 1).checked_next_power_of_two().is_some_and(|n| n <= 2 * NTT_LONG_RATIO * lo);
    }
    if filled_transform(lo, hi) {
        return true;
    }
    // (lo <= 4000 and hi < 2^58 on any real input: these are exact enough in f64, and the choice depends on
    // the lengths only)
    let n = (la + lb - 1).next_power_of_two() as f64;
    let ntt = 12.5 * n * n.log2();
    let toom = 10.2 * (hi as f64 / lo as f64) * (lo as f64).powf(1.465);
    ntt <= 0.65 * toom
}

/// Native squares use the same well-filled medium transforms as products
/// and always take the NTT above dashu's own transform crossover.
#[cfg_attr(not(target_pointer_width = "64"), allow(dead_code))]
pub fn ntt_route_sqr(l: usize) -> bool {
    l > NTT_ALWAYS_WORDS || filled_transform(l, l)
}

/// The wasm32 threshold is in 32-bit Dashu words.  It is kept separate
/// from the native threshold and is renewed from wasm measurements.
#[cfg(target_pointer_width = "32")]
pub const NTT_MUL_WORDS32: usize = 4096;

/// a * b, by the NTT for huge operands (64-bit targets); a * a (the same value by reference) by the squaring
/// kernel (sqr_ubig).
pub fn mul_ubig(a: &UBig, b: &UBig) -> UBig {
    if std::ptr::eq(a, b) {
        return sqr_ubig(a);
    }
    #[cfg(target_pointer_width = "64")]
    {
        let (x, y) = (a.as_words(), b.as_words());
        if ntt_route(x.len(), y.len()) {
            // (dashu's Word is u64 on 64-bit targets)
            let (x, y): (&[u64], &[u64]) = (x, y);
            let z = if std::ptr::eq(a, b) { crate::ntt::mul_words(x, x) } else { crate::ntt::mul_words(x, y) };
            return UBig::from_words(&z);
        }
    }
    #[cfg(target_pointer_width = "32")]
    {
        let (x, y) = (a.as_words(), b.as_words());
        if x.len().min(y.len()) >= NTT_MUL_WORDS32 && crate::ntt32::supports_words(x.len(), y.len()) {
            let z = if std::ptr::eq(a, b) {
                crate::ntt32::mul_words(x, x)
            } else {
                crate::ntt32::mul_words(x, y)
            };
            return UBig::from_words(&z);
        }
    }
    a * b
}

/// a^2: dashu's squaring kernel, straight (no comparison of equal operands, and a two-word square at two words),
/// or the NTT's square for huge operands, as mul_ubig multiplies them.
#[inline(never)]
pub fn sqr_ubig(a: &UBig) -> UBig {
    #[cfg(target_pointer_width = "64")]
    if a.bit_len() <= (NTT_MIN_WORDS - 1) * 64 {
        return a.sqr();
    }
    #[cfg(target_pointer_width = "32")]
    if a.bit_len() <= (NTT_MUL_WORDS32 - 1) * 32 {
        return a.sqr();
    }
    #[cfg(target_pointer_width = "64")]
    {
        let x: &[u64] = a.as_words();
        if ntt_route_sqr(x.len()) {
            return UBig::from_words(&crate::ntt::mul_words(x, x));
        }
    }
    #[cfg(target_pointer_width = "32")]
    {
        let x = a.as_words();
        if x.len() >= NTT_MUL_WORDS32 && crate::ntt32::supports_words(x.len(), x.len()) {
            return UBig::from_words(&crate::ntt32::mul_words(x, x));
        }
    }
    a.sqr()
}

/// a^2 for a signed integer (see [`sqr_ubig`]).
#[inline(always)]
pub fn sqr_ibig(a: &IBig) -> IBig {
    #[cfg(target_pointer_width = "64")]
    if let (_, [x]) = a.as_sign_words() {
        return IBig::from_parts_const(dashu_int::Sign::Positive, *x as u128 * *x as u128);
    }
    sqr_large(a)
}

#[inline(never)]
fn sqr_large(a: &IBig) -> IBig {
    // (fewer words than the NTT takes, exactly as mul_ibig counts them, straight to the kernel)
    #[cfg(target_pointer_width = "64")]
    if a.bit_len() <= (NTT_MIN_WORDS - 1) * 64 {
        let (_, x) = a.as_sign_words();
        if (3..=4).contains(&x.len()) {
            return crate::short::mul(dashu_int::Sign::Positive, x, x);
        }
        return IBig::from(a.sqr());
    }
    #[cfg(target_pointer_width = "32")]
    if a.bit_len() <= (NTT_MUL_WORDS32 - 1) * 32 {
        return IBig::from(a.sqr());
    }
    // (the NTT straight from the magnitude's words, no copy of them; a size it doesn't take is the kernel's)
    let (_, w) = a.as_sign_words();
    #[cfg(target_pointer_width = "64")]
    if ntt_route_sqr(w.len()) {
        let w: &[u64] = w;
        return IBig::from(UBig::from_words(&crate::ntt::mul_words(w, w)));
    }
    #[cfg(target_pointer_width = "32")]
    if w.len() >= NTT_MUL_WORDS32 && crate::ntt32::supports_words(w.len(), w.len()) {
        return IBig::from(UBig::from_words(&crate::ntt32::mul_words(w, w)));
    }
    let _ = w;
    IBig::from(a.sqr())
}

/// a * b for signed integers (see [`mul_ubig`]); a * a (the same value by reference) by [`sqr_ibig`].
#[inline(always)]
pub fn mul_ibig(a: &IBig, b: &IBig) -> IBig {
    #[cfg(target_pointer_width = "64")]
    if let ((sa, [x]), (sb, [y])) = (a.as_sign_words(), b.as_sign_words()) {
        return IBig::from_parts_const(sa * sb, *x as u128 * *y as u128);
    }
    mul_large(a, b)
}

#[inline(never)]
fn mul_large(a: &IBig, b: &IBig) -> IBig {
    if std::ptr::eq(a, b) {
        return sqr_ibig(a);
    }
    #[cfg(target_pointer_width = "64")]
    {
        let (sa, wa) = a.as_sign_words();
        let (sb, wb) = b.as_sign_words();
        if wa.len() == wb.len() && (3..=8).contains(&wa.len()) {
            return crate::short::mul(sa * sb, wa, wb);
        }
        if ntt_route(wa.len(), wb.len()) {
            return IBig::from_sign_words(sa * sb, &crate::ntt::mul_words(wa, wb));
        }
    }
    #[cfg(target_pointer_width = "32")]
    {
        let (sa, wa) = a.as_sign_words();
        let (sb, wb) = b.as_sign_words();
        if wa.len().min(wb.len()) >= NTT_MUL_WORDS32 && crate::ntt32::supports_words(wa.len(), wb.len()) {
            let mag = mul_ubig(&UBig::from_words(wa), &UBig::from_words(wb));
            let neg = (sa == dashu_int::Sign::Negative) != (sb == dashu_int::Sign::Negative);
            return IBig::from_parts(if neg { dashu_int::Sign::Negative } else { dashu_int::Sign::Positive }, mag);
        }
    }
    a * b
}

macro_rules! binop_mul {
    () => {
        impl Mul<BigInt> for BigInt {
            type Output = BigInt;
            #[inline]
            fn mul(self, r: BigInt) -> BigInt {
                BigInt(mul_ibig(&self.0, &r.0))
            }
        }
        impl Mul<&BigInt> for BigInt {
            type Output = BigInt;
            #[inline]
            fn mul(self, r: &BigInt) -> BigInt {
                BigInt(mul_ibig(&self.0, &r.0))
            }
        }
        impl Mul<BigInt> for &BigInt {
            type Output = BigInt;
            #[inline]
            fn mul(self, r: BigInt) -> BigInt {
                BigInt(mul_ibig(&self.0, &r.0))
            }
        }
        impl Mul<&BigInt> for &BigInt {
            type Output = BigInt;
            #[inline]
            fn mul(self, r: &BigInt) -> BigInt {
                BigInt(mul_ibig(&self.0, &r.0))
            }
        }
        impl MulAssign<BigInt> for BigInt {
            #[inline]
            fn mul_assign(&mut self, r: BigInt) {
                self.0 = mul_ibig(&self.0, &r.0);
            }
        }
        impl MulAssign<&BigInt> for BigInt {
            #[inline]
            fn mul_assign(&mut self, r: &BigInt) {
                self.0 = mul_ibig(&self.0, &r.0);
            }
        }
        binop_prims!(Mul, mul, MulAssign, mul_assign, *, i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);
    };
}

macro_rules! ubinop_mul {
    () => {
        impl Mul<BigUint> for BigUint {
            type Output = BigUint;
            #[inline]
            fn mul(self, r: BigUint) -> BigUint {
                BigUint(mul_ubig(&self.0, &r.0))
            }
        }
        impl Mul<&BigUint> for BigUint {
            type Output = BigUint;
            #[inline]
            fn mul(self, r: &BigUint) -> BigUint {
                BigUint(mul_ubig(&self.0, &r.0))
            }
        }
        impl Mul<BigUint> for &BigUint {
            type Output = BigUint;
            #[inline]
            fn mul(self, r: BigUint) -> BigUint {
                BigUint(mul_ubig(&self.0, &r.0))
            }
        }
        impl Mul<&BigUint> for &BigUint {
            type Output = BigUint;
            #[inline]
            fn mul(self, r: &BigUint) -> BigUint {
                BigUint(mul_ubig(&self.0, &r.0))
            }
        }
        impl MulAssign<BigUint> for BigUint {
            #[inline]
            fn mul_assign(&mut self, r: BigUint) {
                self.0 = mul_ubig(&self.0, &r.0);
            }
        }
        impl MulAssign<&BigUint> for BigUint {
            #[inline]
            fn mul_assign(&mut self, r: &BigUint) {
                self.0 = mul_ubig(&self.0, &r.0);
            }
        }
        ubinop_prims!(Mul, mul, MulAssign, mul_assign, *, u8, u16, u32, u64, u128, usize);
    };
}



#[cfg(target_pointer_width = "64")]
macro_rules! borrowed {
    ($a:expr, +, $b:expr) => { crate::short::add($a, $b, false) };
    ($a:expr, -, $b:expr) => { crate::short::add($a, $b, true) };
    ($a:expr, $op:tt, $b:expr) => { routed!(signed, $a, $op, $b) };
}

// a / b and a % b, by Newton's reciprocal when both the divisor and the
// quotient are huge (crate::newton), else dashu's
macro_rules! routed {
    ($by:ident, $a:expr, /, $b:expr) => {
        if crate::newton::$by::large(&$b) { crate::newton::$by::div_rem(&$a, &$b).0 } else { $a / $b }
    };
    ($by:ident, $a:expr, %, $b:expr) => {
        if crate::newton::$by::large(&$b) { crate::newton::$by::div_rem(&$a, &$b).1 } else { $a % $b }
    };
    ($by:ident, $a:expr, $op:tt, $b:expr) => { $a $op $b };
}
// a /= b and a %= b: the huge ones from a reference, so that a stop inside
// the division leaves a as it was
macro_rules! routed_assign {
    ($by:ident, $a:expr, /, $b:expr) => {
        if crate::newton::$by::large(&$b) { $a = crate::newton::$by::div_rem(&$a, &$b).0 } else { let a = std::mem::take(&mut $a); $a = a / $b }
    };
    ($by:ident, $a:expr, %, $b:expr) => {
        if crate::newton::$by::large(&$b) { $a = crate::newton::$by::div_rem(&$a, &$b).1 } else { let a = std::mem::take(&mut $a); $a = a % $b }
    };
    ($by:ident, $a:expr, $op:tt, $b:expr) => {{ let a = std::mem::take(&mut $a); $a = a $op $b }};
}

macro_rules! binop {
    ($tr:ident, $m:ident, $atr:ident, $am:ident, $op:tt) => {
        impl $tr<BigInt> for BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: BigInt) -> BigInt {
                BigInt(routed!(signed, self.0, $op, r.0))
            }
        }
        impl $tr<&BigInt> for BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: &BigInt) -> BigInt {
                BigInt(routed!(signed, self.0, $op, &r.0))
            }
        }
        impl $tr<BigInt> for &BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: BigInt) -> BigInt {
                BigInt(routed!(signed, &self.0, $op, r.0))
            }
        }
        impl $tr<&BigInt> for &BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: &BigInt) -> BigInt {
                #[cfg(target_pointer_width = "64")]
                return BigInt(borrowed!(&self.0, $op, &r.0));
                #[cfg(not(target_pointer_width = "64"))]
                BigInt(routed!(signed, &self.0, $op, &r.0))
            }
        }
        impl $atr<BigInt> for BigInt {
            #[inline]
            fn $am(&mut self, r: BigInt) {
                routed_assign!(signed, self.0, $op, r.0);
            }
        }
        impl $atr<&BigInt> for BigInt {
            #[inline]
            fn $am(&mut self, r: &BigInt) {
                routed_assign!(signed, self.0, $op, &r.0);
            }
        }
        binop_prims!($tr, $m, $atr, $am, $op, i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);
    };
}
macro_rules! binop_prims {
    ($tr:ident, $m:ident, $atr:ident, $am:ident, $op:tt, $($p:ty),*) => {$(
        impl $tr<$p> for BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: $p) -> BigInt {
                BigInt(self.0 $op IBig::from(r))
            }
        }
        impl $tr<$p> for &BigInt {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: $p) -> BigInt {
                BigInt(&self.0 $op IBig::from(r))
            }
        }
        impl $tr<BigInt> for $p {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: BigInt) -> BigInt {
                BigInt(IBig::from(self) $op r.0)
            }
        }
        impl $tr<&BigInt> for $p {
            type Output = BigInt;
            #[inline]
            fn $m(self, r: &BigInt) -> BigInt {
                BigInt(IBig::from(self) $op &r.0)
            }
        }
        impl $atr<$p> for BigInt {
            #[inline]
            fn $am(&mut self, r: $p) {
                let a = std::mem::take(&mut self.0);
                self.0 = a $op IBig::from(r);
            }
        }
    )*};
}
binop!(Add, add, AddAssign, add_assign, +);
binop!(Sub, sub, SubAssign, sub_assign, -);
binop_mul!();
binop!(Div, div, DivAssign, div_assign, /);
binop!(Rem, rem, RemAssign, rem_assign, %);
binop!(BitAnd, bitand, BitAndAssign, bitand_assign, &);
binop!(BitOr, bitor, BitOrAssign, bitor_assign, |);
binop!(BitXor, bitxor, BitXorAssign, bitxor_assign, ^);

impl Neg for BigInt {
    type Output = BigInt;
    #[inline]
    fn neg(self) -> BigInt {
        BigInt(-self.0)
    }
}
impl Neg for &BigInt {
    type Output = BigInt;
    #[inline]
    fn neg(self) -> BigInt {
        BigInt(-&self.0)
    }
}

// The shift amount as a usize, or None past it (on 32-bit wasm: 2^32 and up);
// a negative amount panics, as num-bigint's.
fn shift_amount(n: i128) -> Option<usize> {
    assert!(n >= 0, "shift amount");
    usize::try_from(n).ok()
}
// x >> n for n past usize: every bit is shifted out, leaving the sign (0 or
// -1, the floor); x << n is 0 for x = 0 and past any allocation otherwise
trait PastShift: Sized {
    fn shr_past(&self) -> Self;
    fn shl_past(&self) -> Self;
}
impl PastShift for IBig {
    fn shr_past(&self) -> IBig {
        if *self < IBig::ZERO { -IBig::ONE } else { IBig::ZERO }
    }
    fn shl_past(&self) -> IBig {
        assert!(self.is_zero(), "shift amount");
        IBig::ZERO
    }
}
impl PastShift for UBig {
    fn shr_past(&self) -> UBig {
        UBig::ZERO
    }
    fn shl_past(&self) -> UBig {
        assert!(self.is_zero(), "shift amount");
        UBig::ZERO
    }
}

macro_rules! shifts {
    ($t:ident, $($p:ty),*) => {$(
        impl Shl<$p> for $t {
            type Output = $t;
            #[inline]
            fn shl(self, n: $p) -> $t {
                $t(match shift_amount(n as i128) { Some(n) => self.0 << n, None => self.0.shl_past() })
            }
        }
        impl Shl<$p> for &$t {
            type Output = $t;
            #[inline]
            fn shl(self, n: $p) -> $t {
                $t(match shift_amount(n as i128) { Some(n) => &self.0 << n, None => self.0.shl_past() })
            }
        }
        impl Shr<$p> for $t {
            type Output = $t;
            #[inline]
            fn shr(self, n: $p) -> $t {
                $t(match shift_amount(n as i128) { Some(n) => self.0 >> n, None => self.0.shr_past() })
            }
        }
        impl Shr<$p> for &$t {
            type Output = $t;
            #[inline]
            fn shr(self, n: $p) -> $t {
                $t(match shift_amount(n as i128) { Some(n) => &self.0 >> n, None => self.0.shr_past() })
            }
        }
        impl ShlAssign<$p> for $t {
            #[inline]
            fn shl_assign(&mut self, n: $p) {
                let a = std::mem::take(&mut self.0);
                self.0 = match shift_amount(n as i128) { Some(n) => a << n, None => a.shl_past() };
            }
        }
        impl ShrAssign<$p> for $t {
            #[inline]
            fn shr_assign(&mut self, n: $p) {
                let a = std::mem::take(&mut self.0);
                self.0 = match shift_amount(n as i128) { Some(n) => a >> n, None => a.shr_past() };
            }
        }
    )*};
}
shifts!(BigInt, u8, u16, u32, u64, usize, i32, i64);
shifts!(BigUint, u8, u16, u32, u64, usize, i32, i64);

// BigUint arithmetic (num-bigint's subtraction panics on underflow; so does dashu's)
macro_rules! ubinop {
    ($tr:ident, $m:ident, $atr:ident, $am:ident, $op:tt) => {
        impl $tr<BigUint> for BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: BigUint) -> BigUint {
                BigUint(routed!(unsigned, self.0, $op, r.0))
            }
        }
        impl $tr<&BigUint> for BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: &BigUint) -> BigUint {
                BigUint(routed!(unsigned, self.0, $op, &r.0))
            }
        }
        impl $tr<BigUint> for &BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: BigUint) -> BigUint {
                BigUint(routed!(unsigned, &self.0, $op, r.0))
            }
        }
        impl $tr<&BigUint> for &BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: &BigUint) -> BigUint {
                BigUint(routed!(unsigned, &self.0, $op, &r.0))
            }
        }
        impl $atr<BigUint> for BigUint {
            #[inline]
            fn $am(&mut self, r: BigUint) {
                routed_assign!(unsigned, self.0, $op, r.0);
            }
        }
        impl $atr<&BigUint> for BigUint {
            #[inline]
            fn $am(&mut self, r: &BigUint) {
                routed_assign!(unsigned, self.0, $op, &r.0);
            }
        }
        ubinop_prims!($tr, $m, $atr, $am, $op, u8, u16, u32, u64, u128, usize);
    };
}
macro_rules! ubinop_prims {
    ($tr:ident, $m:ident, $atr:ident, $am:ident, $op:tt, $($p:ty),*) => {$(
        impl $tr<$p> for BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: $p) -> BigUint {
                BigUint(self.0 $op UBig::from(r))
            }
        }
        impl $tr<$p> for &BigUint {
            type Output = BigUint;
            #[inline]
            fn $m(self, r: $p) -> BigUint {
                BigUint(&self.0 $op UBig::from(r))
            }
        }
        impl $atr<$p> for BigUint {
            #[inline]
            fn $am(&mut self, r: $p) {
                let a = std::mem::take(&mut self.0);
                self.0 = a $op UBig::from(r);
            }
        }
    )*};
}
ubinop!(Add, add, AddAssign, add_assign, +);
ubinop!(Sub, sub, SubAssign, sub_assign, -);
ubinop_mul!();
ubinop!(Div, div, DivAssign, div_assign, /);
ubinop!(Rem, rem, RemAssign, rem_assign, %);

// ---- comparisons with primitives are by conversion in the engines; sums

impl Sum for BigInt {
    fn sum<I: Iterator<Item = BigInt>>(it: I) -> BigInt {
        BigInt(it.map(|x| x.0).sum())
    }
}
impl<'a> Sum<&'a BigInt> for BigInt {
    fn sum<I: Iterator<Item = &'a BigInt>>(it: I) -> BigInt {
        let mut s = IBig::ZERO;
        for x in it {
            s += &x.0;
        }
        BigInt(s)
    }
}
impl Product for BigInt {
    fn product<I: Iterator<Item = BigInt>>(it: I) -> BigInt {
        BigInt(it.map(|x| x.0).product())
    }
}
impl<'a> Product<&'a BigInt> for BigInt {
    fn product<I: Iterator<Item = &'a BigInt>>(it: I) -> BigInt {
        let mut s = IBig::ONE;
        for x in it {
            s *= &x.0;
        }
        BigInt(s)
    }
}
impl Sum for BigUint {
    fn sum<I: Iterator<Item = BigUint>>(it: I) -> BigUint {
        BigUint(it.map(|x| x.0).sum())
    }
}
impl Product for BigUint {
    fn product<I: Iterator<Item = BigUint>>(it: I) -> BigUint {
        BigUint(it.map(|x| x.0).product())
    }
}

// ---- num-traits

impl num_traits::Zero for BigInt {
    #[inline]
    fn zero() -> Self {
        BigInt(IBig::ZERO)
    }
    #[inline]
    fn is_zero(&self) -> bool {
        self.0.is_zero()
    }
}
impl num_traits::One for BigInt {
    #[inline]
    fn one() -> Self {
        BigInt(IBig::ONE)
    }
    #[inline]
    fn is_one(&self) -> bool {
        self.0.is_one()
    }
}
impl num_traits::Zero for BigUint {
    #[inline]
    fn zero() -> Self {
        BigUint(UBig::ZERO)
    }
    #[inline]
    fn is_zero(&self) -> bool {
        self.0.is_zero()
    }
}
impl num_traits::One for BigUint {
    #[inline]
    fn one() -> Self {
        BigUint(UBig::ONE)
    }
    #[inline]
    fn is_one(&self) -> bool {
        self.0.is_one()
    }
}
impl num_traits::Num for BigInt {
    type FromStrRadixErr = ParseBigIntError;
    fn from_str_radix(s: &str, radix: u32) -> Result<Self, ParseBigIntError> {
        parse_ibig(s, radix).map(BigInt).ok_or(ParseBigIntError)
    }
}
impl num_traits::Num for BigUint {
    type FromStrRadixErr = ParseBigIntError;
    fn from_str_radix(s: &str, radix: u32) -> Result<Self, ParseBigIntError> {
        parse_ubig(s, radix).map(BigUint).ok_or(ParseBigIntError)
    }
}
impl num_traits::Signed for BigInt {
    #[inline]
    fn abs(&self) -> Self {
        BigInt((&self.0).abs())
    }
    fn abs_sub(&self, other: &Self) -> Self {
        if self <= other {
            BigInt(IBig::ZERO)
        } else {
            self - other
        }
    }
    #[inline]
    fn signum(&self) -> Self {
        BigInt(self.0.signum())
    }
    #[inline]
    fn is_positive(&self) -> bool {
        self.0 > IBig::ZERO
    }
    #[inline]
    fn is_negative(&self) -> bool {
        self.0 < IBig::ZERO
    }
}

impl num_traits::ToPrimitive for BigInt {
    fn to_i64(&self) -> Option<i64> {
        i64::try_from(&self.0).ok()
    }
    fn to_u64(&self) -> Option<u64> {
        u64::try_from(&self.0).ok()
    }
    fn to_i128(&self) -> Option<i128> {
        i128::try_from(&self.0).ok()
    }
    fn to_u128(&self) -> Option<u128> {
        u128::try_from(&self.0).ok()
    }
    fn to_f64(&self) -> Option<f64> {
        Some(self.0.to_f64().value())
    }
    fn to_f32(&self) -> Option<f32> {
        // (rounded once, from the integer: through f64 it rounded twice,
        // 2^54 + 2^30 + 1 to 2^54)
        Some(self.0.to_f32().value())
    }
}
impl num_traits::ToPrimitive for BigUint {
    fn to_i64(&self) -> Option<i64> {
        i64::try_from(&self.0).ok()
    }
    fn to_u64(&self) -> Option<u64> {
        u64::try_from(&self.0).ok()
    }
    fn to_i128(&self) -> Option<i128> {
        i128::try_from(&self.0).ok()
    }
    fn to_u128(&self) -> Option<u128> {
        u128::try_from(&self.0).ok()
    }
    fn to_f64(&self) -> Option<f64> {
        Some(self.0.to_f64().value())
    }
    fn to_f32(&self) -> Option<f32> {
        // (rounded once: the trait's default goes through f64)
        Some(self.0.to_f32().value())
    }
}
impl num_traits::FromPrimitive for BigInt {
    fn from_i64(n: i64) -> Option<Self> {
        Some(BigInt(IBig::from(n)))
    }
    fn from_u64(n: u64) -> Option<Self> {
        Some(BigInt(IBig::from(n)))
    }
    fn from_i128(n: i128) -> Option<Self> {
        Some(BigInt(IBig::from(n)))
    }
    fn from_u128(n: u128) -> Option<Self> {
        Some(BigInt(IBig::from(n)))
    }
    /// The integer part (toward zero); None for NaN and infinities, as num-bigint.
    fn from_f64(x: f64) -> Option<Self> {
        if !x.is_finite() {
            return None;
        }
        let t = x.trunc();
        if t.abs() < 9.007_199_254_740_992e15 {
            return Some(BigInt(IBig::from(t as i64)));
        }
        // |t| >= 2^53: an integer m 2^e exactly
        let bits = t.abs().to_bits();
        let e = ((bits >> 52) & 0x7ff) as i64 - 1075;
        let m = (bits & ((1u64 << 52) - 1)) | (1u64 << 52);
        let mag = IBig::from(m) << e as usize;
        Some(BigInt(if t < 0.0 { -mag } else { mag }))
    }
}
/// The most bits of an integer here: as many whole words as its own count of bits can number.
const MOST_BITS: u128 = (usize::MAX / WORD_BITS as usize) as u128 * WORD_BITS as u128;

/// The most words of a product of two factors longer than SHORT_WORDS here: past them the working memory of dashu's
/// transform is more than one allocation can be on a 32-bit target (six numbers for each place, and at 2^24 words 2^27 places).
#[cfg(target_pointer_width = "32")]
const MOST_WORDS: usize = (1 << 24) - 1;
#[cfg(not(target_pointer_width = "32"))]
const MOST_WORDS: usize = usize::MAX;
/// Up to so many words in the shorter factor dashu multiplies without its transform (its mul::ntt::THRESHOLD_NTT).
const SHORT_WORDS: usize = 4000;

/// a^e, or an error in words where no integer here can hold it or no product here can reach it.
pub fn checked_pow(a: &BigInt, e: u32) -> Result<BigInt, String> {
    let (sign, _) = a.0.as_sign_words();
    let r = IBig::from(pow_ubig(&(&a.0).unsigned_abs(), e)?);
    Ok(BigInt(if sign == dashu_int::Sign::Negative && e % 2 == 1 { -r } else { r }))
}

fn pow_ubig(a: &UBig, e: u32) -> Result<UBig, String> {
    // (far from every bound, as nearly always)
    if a.bit_len() as u128 * e as u128 <= 1 << 24 {
        return Ok(a.pow(e as usize));
    }
    pow_within(a, e, MOST_BITS, MOST_WORDS, SHORT_WORDS)
}

/// a^e in at most `most` bits and by products of at most `words` words, if both factors have more than `short`: what is
/// surely too large is refused before the power, by the size of the answer, and the rest at the first product that would be.
fn pow_within(a: &UBig, e: u32, most: u128, words: usize, short: usize) -> Result<UBig, String> {
    let said = |least: u128, of: &str, most: u128| Err(format!("the power is too large: at least {least} bits{of}, and at most {most} can be computed here"));
    // a = odd 2^twos, and the power of the odd part has more than (its bits - 1) e bits
    let twos = a.trailing_zeros().unwrap_or(0);
    let odd = a >> twos;
    let low = twos as u128 * e as u128;
    // (a short one's bits are measured on its 16th power)
    let (bits, k) = if odd.bit_len() <= 64 { (odd.pow(16).bit_len(), 16) } else { (odd.bit_len(), 1) };
    let least = bits.saturating_sub(1) as u128 * e as u128 / k + 1;
    if low + least > most {
        return said(low + least, "", most);
    }
    let across = (words as u128).saturating_mul(WORD_BITS as u128);
    // (the last factor may be a short one: no answer is longer than this)
    let longest = across.saturating_add(short as u128 * WORD_BITS as u128);
    if least > longest {
        return said(least, " in its odd part", longest);
    }
    let r = if words == usize::MAX {
        odd.pow(e as usize)
    } else {
        let product = |x: &UBig, y: &UBig| {
            let (l, m) = (x.as_words().len(), y.as_words().len());
            let n = l + m;
            if n > words && l.min(m) > short {
                // (what counts is the room for the product, the words of both factors: up to one word more than it fills)
                return said(n as u128 * WORD_BITS as u128, " for a product of two long numbers in its odd part", across);
            }
            Ok(mul_ubig(x, y))
        };
        let mut r = odd.clone();
        for i in (0..e.ilog2()).rev() {
            r = product(&r, &r)?;
            if e >> i & 1 == 1 {
                r = product(&r, &odd)?;
            }
        }
        r
    };
    if low + r.bit_len() as u128 > most {
        return said(low + r.bit_len() as u128, "", most);
    }
    Ok(r << (low as usize))
}

impl num_traits::Pow<u32> for BigInt {
    type Output = BigInt;
    fn pow(self, e: u32) -> BigInt {
        checked_pow(&self, e).unwrap_or_else(|said| panic!("{said}"))
    }
}
impl num_traits::Pow<u32> for &BigInt {
    type Output = BigInt;
    fn pow(self, e: u32) -> BigInt {
        checked_pow(self, e).unwrap_or_else(|said| panic!("{said}"))
    }
}

// ---- num-integer

impl num_integer::Integer for BigInt {
    fn div_floor(&self, d: &Self) -> Self {
        self.div_mod_floor(d).0
    }
    fn mod_floor(&self, d: &Self) -> Self {
        self.div_mod_floor(d).1
    }
    fn div_mod_floor(&self, d: &Self) -> (Self, Self) {
        let (q, r) = if crate::newton::signed::large(&d.0) { crate::newton::signed::div_rem(&self.0, &d.0) } else { (&self.0).div_rem(&d.0) };
        if !r.is_zero() && ((r < IBig::ZERO) != (d.0 < IBig::ZERO)) {
            (BigInt(q - IBig::ONE), BigInt(r + &d.0))
        } else {
            (BigInt(q), BigInt(r))
        }
    }
    #[inline]
    fn div_rem(&self, d: &Self) -> (Self, Self) {
        #[cfg(target_pointer_width = "64")]
        let (q, r) = if crate::newton::signed::large(&d.0) { crate::newton::signed::div_rem(&self.0, &d.0) } else { crate::short::div_rem(&self.0, &d.0) };
        #[cfg(not(target_pointer_width = "64"))]
        let (q, r) = if crate::newton::signed::large(&d.0) { crate::newton::signed::div_rem(&self.0, &d.0) } else { (&self.0).div_rem(&d.0) };
        (BigInt(q), BigInt(r))
    }
    fn gcd(&self, other: &Self) -> Self {
        // dashu panics for gcd(0, 0); num-bigint's is 0
        if self.0.is_zero() && other.0.is_zero() {
            return BigInt(IBig::ZERO);
        }
        let (a, b) = ((&self.0).unsigned_abs(), (&other.0).unsigned_abs());
        if a.bit_len().min(b.bit_len()) >= crate::hgcd::GCD_THRESHOLD_BITS {
            return BigInt(IBig::from(crate::hgcd::gcd(&a, &b)));
        }
        BigInt(IBig::from(a.gcd(&b)))
    }
    fn lcm(&self, other: &Self) -> Self {
        if self.0.is_zero() || other.0.is_zero() {
            return BigInt(IBig::ZERO);
        }
        let g = IBig::from((&self.0).gcd(&other.0));
        BigInt(((&self.0 / g) * &other.0).abs())
    }
    #[allow(deprecated)]
    fn divides(&self, other: &Self) -> bool {
        self.is_multiple_of(other)
    }
    fn is_multiple_of(&self, other: &Self) -> bool {
        if other.0.is_zero() {
            return self.0.is_zero();
        }
        (&self.0 % &other.0).is_zero()
    }
    fn is_even(&self) -> bool {
        !self.0.bit(0)
    }
    fn is_odd(&self) -> bool {
        self.0.bit(0)
    }
    fn extended_gcd(&self, other: &Self) -> num_integer::ExtendedGcd<Self> {
        self.extended_gcd_metered(other).0
    }
}

impl num_integer::Integer for BigUint {
    fn div_floor(&self, d: &Self) -> Self {
        BigUint(routed!(unsigned, &self.0, /, &d.0))
    }
    fn mod_floor(&self, d: &Self) -> Self {
        BigUint(routed!(unsigned, &self.0, %, &d.0))
    }
    fn gcd(&self, other: &Self) -> Self {
        if self.0.is_zero() && other.0.is_zero() {
            return BigUint(UBig::ZERO);
        }
        if self.0.bit_len().min(other.0.bit_len()) >= crate::hgcd::GCD_THRESHOLD_BITS {
            return BigUint(crate::hgcd::gcd(&self.0, &other.0));
        }
        BigUint((&self.0).gcd(&other.0))
    }
    fn lcm(&self, other: &Self) -> Self {
        if self.0.is_zero() || other.0.is_zero() {
            return BigUint(UBig::ZERO);
        }
        BigUint(&self.0 / (&self.0).gcd(&other.0) * &other.0)
    }
    #[allow(deprecated)]
    fn divides(&self, other: &Self) -> bool {
        self.is_multiple_of(other)
    }
    fn is_multiple_of(&self, other: &Self) -> bool {
        if other.0.is_zero() {
            return self.0.is_zero();
        }
        (&self.0 % &other.0).is_zero()
    }
    fn is_even(&self) -> bool {
        !self.0.bit(0)
    }
    fn is_odd(&self) -> bool {
        self.0.bit(0)
    }
    fn div_rem(&self, d: &Self) -> (Self, Self) {
        let (q, r) = if crate::newton::unsigned::large(&d.0) { crate::newton::unsigned::div_rem(&self.0, &d.0) } else { (&self.0).div_rem(&d.0) };
        (BigUint(q), BigUint(r))
    }
}

/// r = floor(a^(1/k)) for a >= 1 and k >= 2, and how many Newton steps it
/// took from `start` >= 1.
///
/// The step x -> floor(((k-1) x + floor(a / x^(k-1))) / k) never gives less
/// than r (the inequality of the means), and it goes down from any x > r.  So
/// after the first step x is at least r, and the first x whose step doesn't go
/// down is r: whatever the start, which only decides how many steps there are.
fn newton_root(a: &UBig, k: u32, start: UBig) -> (UBig, usize) {
    let step = |x: &UBig| (x * (k - 1) + a / x.pow(k as usize - 1)) / k;
    let mut x = step(&start);
    let mut steps = 1;
    loop {
        let y = step(&x);
        steps += 1;
        if y >= x {
            return (x, steps);
        }
        x = y;
    }
}

/// The k-th root of a, rounded down, and how many square roots and Newton
/// steps it took.
///
/// The start is just above the root.  Below a small root it would cost many
/// steps: for k = 437 and the root 7.86, the step from 7 goes up by about
/// (7.86/7)^436 / 437, and then comes down by a factor 1 - 1/k a step.
fn nth_root(mut a: UBig, mut k: u32) -> (UBig, usize) {
    if a.bit_len() <= 1 {
        return (a, 0);
    }
    if k as usize >= a.bit_len() {
        return (UBig::ONE, 0); // a < 2^bits <= 2^k: no square root of a long a first
    }
    // (square roots are the fastest, and rounding down between them loses
    // nothing: r^(2j) <= a exactly when r^j <= floor(sqrt(a)); k stays below
    // the number of bits, which is halved and rounded up)
    let mut roots = 0;
    while k % 2 == 0 {
        a = a.sqrt();
        k /= 2;
        roots += 1;
    }
    if k == 1 {
        return (a, roots);
    }
    let bits = a.bit_len();
    // a^(1/k) = 2^whole (1 + m / 2^52), to about bits / k 2^-52
    let shift = bits.saturating_sub(64);
    let top = u64::try_from(&a >> shift).expect("at most 64 bits") as f64;
    let lg = (top.log2() + shift as f64) / k as f64;
    let whole = lg.floor();
    let m = (((lg - whole).exp2() * (1u64 << 52) as f64) as u64).clamp(1 << 52, 1 << 53);
    let (whole, m) = (whole as usize, m + (m >> 30) + 1);
    let start = if whole < 52 { UBig::from((m >> (52 - whole)) + 1) } else { UBig::from(m) << (whole - 52) };
    let (r, steps) = newton_root(&a, k, start);
    (r, roots + steps)
}

impl num_integer::Roots for BigInt {
    /// The n-th root, truncated toward zero (num-bigint panics for an even
    /// root of a negative number; so does this).
    fn nth_root(&self, n: u32) -> Self {
        assert!(n > 0, "root degree 0");
        if self.0 < IBig::ZERO {
            assert!(n % 2 == 1, "even root of a negative number");
            return BigInt(-IBig::from(nth_root((&self.0).unsigned_abs(), n).0));
        }
        BigInt(IBig::from(nth_root((&self.0).unsigned_abs(), n).0))
    }
    fn sqrt(&self) -> Self {
        BigInt::sqrt(self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TryFromBigIntError;
impl fmt::Display for TryFromBigIntError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("out of range conversion from a big integer")
    }
}
impl std::error::Error for TryFromBigIntError {}
macro_rules! try_into_prims {
    ($($p:ty),*) => {$(
        impl TryFrom<BigInt> for $p {
            type Error = TryFromBigIntError;
            fn try_from(x: BigInt) -> Result<$p, TryFromBigIntError> {
                <$p>::try_from(&x.0).map_err(|_| TryFromBigIntError)
            }
        }
        impl TryFrom<&BigInt> for $p {
            type Error = TryFromBigIntError;
            fn try_from(x: &BigInt) -> Result<$p, TryFromBigIntError> {
                <$p>::try_from(&x.0).map_err(|_| TryFromBigIntError)
            }
        }
        impl TryFrom<BigUint> for $p {
            type Error = TryFromBigIntError;
            fn try_from(x: BigUint) -> Result<$p, TryFromBigIntError> {
                <$p>::try_from(&x.0).map_err(|_| TryFromBigIntError)
            }
        }
        impl TryFrom<&BigUint> for $p {
            type Error = TryFromBigIntError;
            fn try_from(x: &BigUint) -> Result<$p, TryFromBigIntError> {
                <$p>::try_from(&x.0).map_err(|_| TryFromBigIntError)
            }
        }
    )*};
}
try_into_prims!(i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);

/// num-rational's `Ratio::to_f64` goes through num-bigint.
impl num_bigint::ToBigInt for BigInt {
    fn to_bigint(&self) -> Option<num_bigint::BigInt> {
        Some(to_num(self))
    }
}

// ---- inherent methods (num-bigint's names)

const WORD_BITS: u64 = dashu_int::Word::BITS as u64;

fn le_bytes_to_u64(bytes: &[u8]) -> Vec<u64> {
    bytes
        .chunks(8)
        .map(|c| {
            let mut w = [0u8; 8];
            w[..c.len()].copy_from_slice(c);
            u64::from_le_bytes(w)
        })
        .collect()
}

impl BigInt {
    #[inline]
    pub fn bits(&self) -> u64 {
        let w = self.0.as_sign_words().1;
        match w.last() {
            None => 0,
            Some(top) => ((w.len() - 1) as u64) * WORD_BITS + (WORD_BITS - top.leading_zeros() as u64),
        }
    }
    #[inline]
    pub fn pow(&self, e: u32) -> BigInt {
        checked_pow(self, e).unwrap_or_else(|said| panic!("{said}"))
    }
    /// The integer square root (num-bigint panics on negative input; so does this).
    pub fn sqrt(&self) -> BigInt {
        assert!(self.0 >= IBig::ZERO, "square root of a negative number");
        BigInt(IBig::from((&self.0).unsigned_abs().sqrt()))
    }
    pub fn sign(&self) -> Sign {
        match self.0.cmp(&IBig::ZERO) {
            Ordering::Less => Sign::Minus,
            Ordering::Equal => Sign::NoSign,
            Ordering::Greater => Sign::Plus,
        }
    }
    pub fn magnitude(&self) -> BigUint {
        BigUint((&self.0).unsigned_abs())
    }
    pub fn to_biguint(&self) -> Option<BigUint> {
        if self.0 < IBig::ZERO {
            None
        } else {
            Some(BigUint((&self.0).unsigned_abs()))
        }
    }
    pub fn from_biguint(sign: Sign, mag: BigUint) -> BigInt {
        match sign {
            Sign::Minus => BigInt(-IBig::from(mag.0)),
            Sign::NoSign => BigInt(IBig::ZERO),
            Sign::Plus => BigInt(IBig::from(mag.0)),
        }
    }
    pub fn into_parts(self) -> (Sign, BigUint) {
        (self.sign(), BigUint((&self.0).unsigned_abs()))
    }
    pub fn to_u64_digits(&self) -> (Sign, Vec<u64>) {
        let mut d = le_bytes_to_u64(&(&self.0).unsigned_abs().to_le_bytes());
        while d.last() == Some(&0) {
            d.pop();
        }
        (self.sign(), d)
    }
    pub fn trailing_zeros(&self) -> Option<u64> {
        self.0.trailing_zeros().map(|t| t as u64)
    }
    /// Bit n of the two's complement representation (num-bigint's semantics).
    pub fn bit(&self, n: u64) -> bool {
        // (a bit past usize, on 32-bit wasm, is past every value's bits: the
        // sign's extension; n as usize truncated, so bit(2^32) was bit 0)
        let Ok(n) = usize::try_from(n) else {
            return self.0 < IBig::ZERO;
        };
        if self.0 >= IBig::ZERO {
            // (from the words in place: unsigned_abs of a reference copies the
            // whole number, a full copy of a long one for one bit)
            let w = self.0.as_sign_words().1;
            let wb = WORD_BITS as usize;
            w.get(n / wb).is_some_and(|x| (x >> (n % wb)) & 1 == 1)
        } else {
            // -x = ~(x - 1)
            !((&self.0).unsigned_abs() - UBig::ONE).bit(n)
        }
    }
    /// self^e mod m, in [0, m) for m > 0 and (m, 0] for m < 0 (num-bigint's
    /// semantics; it panics for m = 0 or e < 0).
    pub fn modpow(&self, e: &BigInt, m: &BigInt) -> BigInt {
        assert!(e.0 >= IBig::ZERO, "negative exponent");
        assert!(!m.0.is_zero(), "zero modulus");
        let mm = (&m.0).unsigned_abs();
        // (mod +-1 everything is 0, as num-bigint's; ConstDivisor panics on 1)
        if mm.is_one() {
            return BigInt(IBig::ZERO);
        }
        let ring = dashu_int::fast_div::ConstDivisor::new(mm.clone());
        let base = self.0.clone();
        let eb = (&e.0).unsigned_abs();
        let r = if eb.bit_len() > 1024 && mm.bit_len() > 4096 {
            // a long exponentiation, bit by bit, so that Ctrl-C is observed
            let b = ring.reduce(base);
            let mut acc = ring.reduce(IBig::ONE);
            for i in (0..eb.bit_len()).rev() {
                // (sqr, and never mul with equal operands: dashu 0.6's
                // mul_in_place under-allocates when they are equal)
                acc = acc.sqr();
                if eb.bit(i) {
                    acc = if acc == b { acc.sqr() } else { &acc * &b };
                }
                if i % 16 == 0 {
                    crate::check_interrupt();
                }
            }
            IBig::from(acc.residue())
        } else {
            IBig::from(ring.reduce(base).pow(&eb).residue())
        };
        if m.0 < IBig::ZERO && !r.is_zero() {
            return BigInt(r - IBig::from(mm));
        }
        BigInt(r)
    }
    /// The inverse of self mod m, in [0, m) for m > 0 and (m, 0] for m < 0
    /// (num-bigint's semantics), or None.
    pub fn modinv(&self, m: &BigInt) -> Option<BigInt> {
        self.modinv_metered(m).0
    }

    /// [`num_integer::Integer::extended_gcd`], checked: dashu's result is
    /// certified (x a + y b = g, two products and a compare, and g dividing a
    /// and b, two exact divisions), and when
    /// they fail, a plain extended Euclid computes the result, whose operand
    /// sizes are returned for the caller's meter (the metered sites charge
    /// the check with the gcd and the fallback when it ran; the work is
    /// returned, never kept in a global).  A failed check is a debug
    /// assertion too: dashu's gcd_ext must not be wrong.
    #[doc(hidden)]
    pub fn extended_gcd_metered(&self, other: &Self) -> (num_integer::ExtendedGcd<Self>, Option<XgcdFallback>) {
        if self.0.is_zero() && other.0.is_zero() {
            // num-integer's algorithm gives (0, 1, 0)
            return (num_integer::ExtendedGcd { gcd: BigInt(IBig::ZERO), x: BigInt(IBig::ONE), y: BigInt(IBig::ZERO) }, None);
        }
        let (g, x, y) = xgcd_ibig(&self.0, &other.0);
        let g = IBig::from(g);
        if !fallback_forced() && xgcd_certified(&self.0, &other.0, &g, &x, &y) {
            return (num_integer::ExtendedGcd { gcd: BigInt(g), x: BigInt(x), y: BigInt(y) }, None);
        }
        debug_assert!(fallback_forced(), "dashu's gcd_ext gave wrong Bezout coefficients for {:?}, {:?}", self.0, other.0);
        let mut f = XgcdFallback::default();
        let (g, x, y) = xgcd_euclid(&self.0, &other.0, &mut f.steps);
        record(&f);
        (num_integer::ExtendedGcd { gcd: BigInt(g), x: BigInt(x), y: BigInt(y) }, Some(f))
    }

    /// [`BigInt::modinv`], checked as [`BigInt::extended_gcd_metered`]: the
    /// inverse x is verified (x a = 1 mod m: a product and a reduction), or
    /// its absence (g > 1 dividing a and m: two exact divisions), and
    /// recomputed by the plain extended Euclid when that fails.
    #[doc(hidden)]
    pub fn modinv_metered(&self, m: &BigInt) -> (Option<BigInt>, Option<XgcdFallback>) {
        if m.0.is_zero() {
            return (None, None);
        }
        let mm = IBig::from((&m.0).unsigned_abs());
        let a = {
            let r = &self.0 % &mm;
            if r < IBig::ZERO { r + &mm } else { r }
        };
        if a.is_zero() {
            return (if mm.is_one() { Some(BigInt(IBig::ZERO)) } else { None }, None);
        }
        let (g, x, _) = xgcd_ibig(&a, &mm);
        let g = IBig::from(g);
        let mut fallback = None;
        let x = if !fallback_forced() && modinv_certified(&a, &mm, &g, &x) {
            if !g.is_one() {
                return (None, None);
            }
            x
        } else {
            debug_assert!(fallback_forced(), "dashu's gcd_ext gave a wrong inverse of {:?} mod {:?}", a, mm);
            let mut f = XgcdFallback::default();
            let (g, x, _) = xgcd_euclid(&a, &mm, &mut f.steps);
            record(&f);
            fallback = Some(f);
            if !g.is_one() {
                return (None, fallback);
            }
            x
        };
        let mut x = x % &mm;
        if x < IBig::ZERO {
            x += &mm;
        }
        if m.0 < IBig::ZERO && !x.is_zero() {
            x -= &mm;
        }
        (Some(BigInt(x)), fallback)
    }
    pub fn to_str_radix(&self, radix: u32) -> String {
        self.0.in_radix(radix as u8).to_string()
    }
    pub fn parse_bytes(buf: &[u8], radix: u32) -> Option<BigInt> {
        let s = std::str::from_utf8(buf).ok()?;
        parse_ibig(s, radix).map(BigInt)
    }
    pub fn from_bytes_le(sign: Sign, bytes: &[u8]) -> BigInt {
        BigInt::from_biguint(sign, BigUint(UBig::from_le_bytes(bytes)))
    }
    pub fn to_bytes_le(&self) -> (Sign, Vec<u8>) {
        (self.sign(), (&self.0).unsigned_abs().to_le_bytes().into_vec())
    }
}

impl BigUint {
    #[inline]
    pub fn bits(&self) -> u64 {
        self.0.bit_len() as u64
    }
    #[inline]
    pub fn pow(&self, e: u32) -> BigUint {
        BigUint(pow_ubig(&self.0, e).unwrap_or_else(|said| panic!("{said}")))
    }
    pub fn sqrt(&self) -> BigUint {
        BigUint(self.0.sqrt())
    }
    pub fn to_u64_digits(&self) -> Vec<u64> {
        let mut d = le_bytes_to_u64(&self.0.to_le_bytes());
        while d.last() == Some(&0) {
            d.pop();
        }
        d
    }
    pub fn from_slice_u64(digits: &[u64]) -> BigUint {
        let bytes: Vec<u8> = digits.iter().flat_map(|w| w.to_le_bytes()).collect();
        BigUint(UBig::from_le_bytes(&bytes))
    }
    pub fn trailing_zeros(&self) -> Option<u64> {
        self.0.trailing_zeros().map(|t| t as u64)
    }
    pub fn bit(&self, n: u64) -> bool {
        usize::try_from(n).is_ok_and(|n| self.0.bit(n))
    }
    pub fn modpow(&self, e: &BigUint, m: &BigUint) -> BigUint {
        assert!(!m.0.is_zero(), "zero modulus");
        if m.0.is_one() {
            return BigUint(UBig::ZERO);
        }
        let ring = dashu_int::fast_div::ConstDivisor::new(m.0.clone());
        BigUint(ring.reduce(self.0.clone()).pow(&e.0).residue())
    }
    pub fn to_str_radix(&self, radix: u32) -> String {
        self.0.in_radix(radix as u8).to_string()
    }
    pub fn parse_bytes(buf: &[u8], radix: u32) -> Option<BigUint> {
        let s = std::str::from_utf8(buf).ok()?;
        parse_ubig(s, radix).map(BigUint)
    }
    pub fn from_bytes_le(bytes: &[u8]) -> BigUint {
        BigUint(UBig::from_le_bytes(bytes))
    }
    pub fn to_bytes_le(&self) -> Vec<u8> {
        self.0.to_le_bytes().into_vec()
    }
    pub fn to_bigint(&self) -> BigInt {
        BigInt(IBig::from(self.0.clone()))
    }
}

// ---- num-bigint at the boundaries

pub fn to_num(x: &BigInt) -> num_bigint::BigInt {
    let (s, bytes) = x.to_bytes_le();
    let sign = match s {
        Sign::Minus => num_bigint::Sign::Minus,
        Sign::NoSign => num_bigint::Sign::NoSign,
        Sign::Plus => num_bigint::Sign::Plus,
    };
    num_bigint::BigInt::from_bytes_le(sign, &bytes)
}

pub fn from_num(x: &num_bigint::BigInt) -> BigInt {
    let (s, bytes) = x.to_bytes_le();
    let sign = match s {
        num_bigint::Sign::Minus => Sign::Minus,
        num_bigint::Sign::NoSign => Sign::NoSign,
        num_bigint::Sign::Plus => Sign::Plus,
    };
    BigInt::from_bytes_le(sign, &bytes)
}

#[cfg(test)]
mod power_bounds {
    use super::*;

    #[test]
    fn a_power_past_a_bound_is_refused_in_words() {
        let odd = |k: usize| UBig::from(3u8).pow(k);
        // the bounds of a 32-bit target: 2^32 - 32 bits, and products of fewer than 2^24 words (dashu's word is 64 bits here)
        let (most, words) = ((1u128 << 32) - 32, (1usize << 23) - 1);
        let pow_within = |a: &UBig, e, most, words| super::pow_within(a, e, most, words, SHORT_WORDS / 2);
        // a refusal's own numbers: more is needed than the bound it names
        let refused = |said: &str| {
            let n: Vec<u128> = said.split(' ').filter_map(|w| w.parse().ok()).collect();
            assert!(said.starts_with("the power is too large: at least ") && said.ends_with(" can be computed here"), "{said}");
            assert!(n.len() == 2 && n[0] > n[1], "{said}");
        };
        // small exponents too: the zero bits at the end count (their number) * exponent
        for (a, e) in [
            (UBig::from(4u8), 1u32 << 31),
            (UBig::from(4u8), (1 << 31) + 1),
            (UBig::from(16u8), 1 << 30),
            (UBig::ONE << (1 << 20), 4096),
            (UBig::from(3u8) << (1 << 20), 4096),
            (UBig::ONE << 65537, 65536),
            (UBig::from(4u8), (1 << 31) - 16),
            // no zero bits at the end: the product is too long
            (UBig::from(3u8), 2_800_000_000),
            (UBig::from(3u8), 350_000_000),
        ] {
            refused(&pow_within(&a, e, most, words).unwrap_err());
        }
        assert_eq!(pow_within(&UBig::from(4u8), 1 << 31, most, words).unwrap_err(),
            "the power is too large: at least 4294967297 bits, and at most 4294967264 can be computed here");
        // the largest that answer, against dashu's own power
        assert!(pow_within(&UBig::from(4u8), (1 << 31) - 17, most, words).unwrap() == UBig::ONE << ((1usize << 32) - 34));
        assert!(pow_within(&(UBig::ONE << (1 << 20)), 4095, most, words).unwrap() == UBig::ONE << (4095usize << 20));
        for e in [0, 1, u32::MAX] {
            assert!(pow_within(&UBig::ONE, e.max(1), most, words).unwrap() == UBig::ONE);
        }
        // the products' bound, met from below and passed by one: 3^e has 1585 bits, 25 words, at e = 1000
        for (a, k) in [(odd(1), 1000usize), (odd(1), 1023), (odd(1), 1024), (odd(50), 20), (odd(1) << 7, 1000)] {
            let want = a.pow(k);
            let bits = (want.bit_len() - want.trailing_zeros().unwrap()) as u128;
            assert!(pow_within(&a, k as u32, most, 4096).unwrap() == want);
            // (a last factor of up to `short` words may pass the products' bound by its own length)
            for short in [0, 2] {
                let (mut last, mut answered) = (false, 0);
                for words in 2 * short + 1..60 {
                    let r = super::pow_within(&a, k as u32, most, words, short);
                    assert!(!last || r.is_ok(), "{words} words answer less than {}", words - 1);
                    last = r.is_ok();
                    match r {
                        Ok(r) => {
                            assert!(r == want && bits <= (words + short) as u128 * WORD_BITS as u128, "{words} words, short {short}");
                            answered += 1;
                        }
                        Err(said) => refused(&said),
                    }
                }
                assert!(answered > 0 && !super::pow_within(&a, k as u32, most, 2 * short + 1, short).is_ok(), "{answered}");
            }
        }
        // signs, and the four ways in
        let x = BigInt::from(-3);
        assert_eq!(checked_pow(&x, 5).unwrap(), BigInt::from(-243));
        assert_eq!(x.pow(4), BigInt::from(81));
        assert_eq!(num_traits::Pow::pow(&x, 3u32), BigInt::from(-27));
        assert_eq!(num_traits::Pow::pow(x, 3u32), BigInt::from(-27));
        assert_eq!(BigInt::from(0).pow(0), BigInt::from(1));
        assert_eq!(BigUint::from(3u32).pow(5), BigUint::from(243u32));
    }
}

#[cfg(test)]
mod nth_root_tests {
    use super::*;

    /// The root, checked against its definition, and its step count, bounded.
    fn check(a: &UBig, k: u32) -> UBig {
        let (r, steps) = nth_root(a.clone(), k);
        assert!(r.pow(k as usize) <= *a, "root {k} of {a} is not {r}, but less");
        assert!((&r + UBig::ONE).pow(k as usize) > *a, "root {k} of {a} is not {r}, but more");
        // no work at all when the length of a gives the root; else a square
        // root for each factor 2 of k, and Newton steps (about 30 good bits
        // at the start, twice as many after each step)
        let bound = if k as usize >= a.bit_len() { 0 } else { 4 + (r.bit_len() / 24 + 1).ilog2() as usize + k.trailing_zeros() as usize };
        assert!(steps <= bound, "root {k} of a {} bit number: {steps} steps, not {bound}", a.bit_len());
        r
    }

    #[test]
    fn small_numbers_every_degree() {
        for a in 0u32..3000 {
            for k in 1..15 {
                check(&UBig::from(a), k);
            }
        }
        for a in [0u32, 1, 2, 3] {
            // (not check(): 2^4000000000 would take 500 MB)
            assert_eq!(nth_root(UBig::from(a), 4_000_000_000).0, UBig::from(a.min(1)));
        }
    }

    #[test]
    fn any_start_gives_the_root() {
        for a in (1u32..400).chain([1 << 20, (1 << 20) - 1, 65_535]) {
            let a = UBig::from(a);
            for k in 2..12 {
                let r = check(&a, k);
                for start in [1u32, 2, 3, 7, 1000, 1_000_000] {
                    assert_eq!(newton_root(&a, k, UBig::from(start)).0, r, "root {k} of {a} from {start}");
                }
                assert_eq!(newton_root(&a, k, r.clone()).0, r);
            }
        }
    }

    // Degrees whose root is just above an integer, or just below, took one
    // step for each part in k: 25 s for the 437th root of 2^1299 - 1.
    #[test]
    fn every_degree_takes_few_steps() {
        for bits in [64usize, 65, 200, 400, 700, 1299] {
            let two = UBig::ONE << bits;
            let mixed = UBig::from(3u8).pow(bits * 53 / 84) * UBig::from(1_000_003u32);
            for k in 2..bits as u32 + 3 {
                check(&(&two - UBig::ONE), k);
                check(&two, k);
                check(&mixed, k);
            }
        }
    }

    #[test]
    fn at_and_beside_exact_powers() {
        for (r, ks) in [("2", 2..900), ("3", 2..600), ("7", 2..450), ("8", 2..450), ("4503599627370495", 2..40),
                        ("4503599627370497", 2..40), ("18446744073709551615", 2..40), ("18446744073709551617", 2..40),
                        ("1000000000000000000000000000000000000000000000000000000000057", 2..20)] {
            let r: UBig = r.parse().unwrap();
            for k in ks {
                let a = r.pow(k as usize);
                assert_eq!(check(&a, k), r);
                assert_eq!(check(&(&a + UBig::ONE), k), r);
                assert_eq!(check(&(&a - UBig::ONE), k), &r - UBig::ONE);
            }
        }
    }

    // An even degree must not take square roots of a long number whose root is 1.
    #[test]
    fn degrees_about_the_length() {
        for bits in [2usize, 3, 63, 64, 65, 128, 4096, 1 << 20] {
            for a in [(UBig::ONE << bits) - UBig::ONE, UBig::ONE << (bits - 1)] {
                for k in (bits as u32 - 1).max(1)..bits as u32 + 3 {
                    check(&a, k);
                }
                for k in [2 * bits as u32, 1 << 31, !0] {
                    assert_eq!(nth_root(a.clone(), k), (UBig::ONE, 0));
                }
            }
        }
    }

    #[test]
    fn long_numbers() {
        for bits in [10_000usize, 60_000] {
            let a = UBig::from(3u8).pow(bits * 53 / 84);
            for k in [2u32, 3, 5, 17, 100, 1001, 9_999] {
                check(&a, k);
                check(&((UBig::ONE << bits) - UBig::ONE), k);
            }
        }
    }
}
