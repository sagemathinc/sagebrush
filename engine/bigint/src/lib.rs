//! The Sagebrush engines' big integers.
//!
//! Engines write `use sagebrush_bigint::{BigInt, BigUint, BigRational}` and
//! num-bigint's API (with the num-traits and num-integer traits).  These
//! are newtypes over dashu's integers (MIT OR Apache-2.0) providing that
//! API; with the feature `num-backend` they are num-bigint's own types, so
//! the two can be compared on real workloads (bench/bigint/engines_ab.py:
//! number fields 1.4-1.7x faster with dashu, identical results).
//!
//! [`to_num`] and [`from_num`] convert to and from num-bigint at
//! boundaries that need it (PyO3's conversions).

#[cfg(feature = "num-backend")]
pub use num_bigint::{BigInt, BigUint, Sign};

/// Exact constants shared by the engines: the Bernoulli numbers.
pub mod exact;
/// Arithmetic modulo a word (also used by sagebrush-arith).
pub mod nmod;
/// Number-theoretic transforms: products of huge integers here, and of
/// polynomials modulo n in sagebrush-arith.
pub mod ntt;
pub mod rational;
mod ntt_core;
/// The 32-bit-limb form of the shared NTT, used by wasm big integers.
#[cfg(any(test, target_pointer_width = "32"))]
pub(crate) mod ntt32;

/// Empty both transform-table caches, the 64-bit path's and the 32-bit
/// path's (tests: to measure an operation with its tables built inside it).
#[doc(hidden)]
pub fn clear_transform_caches() {
    ntt::cache_clear();
    #[cfg(any(test, target_pointer_width = "32"))]
    ntt32::cache_clear();
}

#[cfg(not(feature = "num-backend"))]
mod dashu_impl;
#[cfg(all(not(feature = "num-backend"), target_pointer_width = "64"))]
mod short;
#[cfg(not(feature = "num-backend"))]
pub mod hgcd;
#[cfg(not(feature = "num-backend"))]
pub mod newton;

/// Long loops in this crate check for Ctrl-C (engine/interrupt).
#[allow(dead_code)]
pub(crate) fn check_interrupt() {
    sagebrush_interrupt::check();
}
#[cfg(not(feature = "num-backend"))]
pub use dashu_impl::{modinv_certified, xgcd_certified, xgcd_euclid, BigInt, BigUint, Sign};
#[cfg(all(not(feature = "num-backend"), target_pointer_width = "64"))]
pub use dashu_impl::{ntt_route, ntt_route_sqr};
#[cfg(all(not(feature = "num-backend"), feature = "test-hooks"))]
pub use dashu_impl::{with_xgcd_fallback_forced, with_xgcd_fallback_recorded};

/// An extended gcd's fallback, when the backend's coefficients failed their
/// check: the plain extended Euclid's steps, each the 64-bit limbs of its
/// dividend, its divisor and the two coefficients it updates (the caller's
/// meter prices them; this crate has no meter).
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct XgcdFallback {
    pub steps: Vec<[usize; 4]>,
}

/// The extended gcd of a and b, checked (x a + y b = g; on dashu, a plain
/// extended Euclid when the check fails), and its fallback's work for the
/// caller's meter (None: no fallback ran).  num-bigint's own extended gcd
/// is returned as it is.
pub fn extended_gcd_metered(a: &BigInt, b: &BigInt) -> (num_integer::ExtendedGcd<BigInt>, Option<XgcdFallback>) {
    #[cfg(not(feature = "num-backend"))]
    {
        a.extended_gcd_metered(b)
    }
    #[cfg(feature = "num-backend")]
    {
        (num_integer::Integer::extended_gcd(a, b), None)
    }
}

/// The inverse of a mod m, checked as [`extended_gcd_metered`], and its
/// fallback's work.
pub fn modinv_metered(a: &BigInt, m: &BigInt) -> (Option<BigInt>, Option<XgcdFallback>) {
    #[cfg(not(feature = "num-backend"))]
    {
        a.modinv_metered(m)
    }
    #[cfg(feature = "num-backend")]
    {
        (a.modinv(m), None)
    }
}

/// gcd(a, b) >= 0 (0 for (0, 0)): `num_integer::Integer::gcd`, for crates
/// that don't depend on num-integer.
pub fn gcd(a: &BigInt, b: &BigInt) -> BigInt {
    num_integer::Integer::gcd(a, b)
}

/// The multiple of the larger operand's bytes that [`gcd_call_peak_bytes`]
/// allows (see there).
pub const GCD_CALL_PEAK_PER_BYTE: u64 = 160;

/// An upper bound on the bytes the checked extended gcd
/// ([`extended_gcd_metered`]), the checked inverse ([`modinv_metered`]) and
/// the gcd ([`gcd`]) allocate beyond their inputs, their results included,
/// for operands of `bits_a` and `bits_b` bits: [`GCD_CALL_PEAK_PER_BYTE`]
/// (160) times the larger operand's bytes, plus 1 MiB from 2^16 bits (the
/// multiplication tables built near the dispatch sizes) or 64 KiB below.
/// None on overflow (refuse).
///
/// It covers the half-gcd and the check that follows it: the products
/// (x a + y b, or x a - 1 mod m) and divisions of the certificate, which
/// live with the results after the half-gcd's workspace is freed, and the
/// copies a signed operand takes.  Measured in tests/ntt_local_peak.rs, each
/// call with the transform tables built inside it, on 64-bit and 32-bit
/// targets: random, Fibonacci and unequal operands, every multiple of 2^16
/// bits from 2^18 to 2^22, multiples of 2^20 to 2^24, and sizes just past
/// 2^k, 3 2^k, 5 2^(k-1) and 7 2^(k-2) bits up to 2^25.  At most 128.8
/// times the operand for the extended gcd, 127.6 for the inverse and 71.5
/// for the gcd (the certificate's products take about as much again as the
/// half-gcd); below 2^16 bits, at most 14 times.
pub const fn gcd_call_peak_bytes(bits_a: u64, bits_b: u64) -> Option<u64> {
    let bits = if bits_a > bits_b { bits_a } else { bits_b };
    let words = bits.div_ceil(64);
    let fixed = if bits >= 1 << 16 { 1 << 20 } else { 64 << 10 };
    match words.checked_mul(8 * GCD_CALL_PEAK_PER_BYTE) {
        Some(x) => x.checked_add(fixed),
        None => None,
    }
}

/// Rationals over [`BigInt`].
pub type BigRational = num_rational::Ratio<BigInt>;

/// The backend's name: "num-bigint" or "dashu".
pub const BACKEND: &str = if cfg!(feature = "num-backend") { "num-bigint" } else { "dashu" };

#[cfg(feature = "num-backend")]
pub fn to_num(x: &BigInt) -> num_bigint::BigInt {
    x.clone()
}

#[cfg(feature = "num-backend")]
pub fn from_num(x: &num_bigint::BigInt) -> BigInt {
    x.clone()
}

#[cfg(not(feature = "num-backend"))]
pub use dashu_impl::{from_num, to_num};

/// x^e, or an error in words where no integer here can hold it.
#[cfg(not(feature = "num-backend"))]
pub use dashu_impl::checked_pow;
#[cfg(feature = "num-backend")]
pub fn checked_pow(x: &BigInt, e: u32) -> Result<BigInt, String> {
    Ok(x.pow(e))
}

/// x mod m in [0, m) (m > 0), without allocating.
#[cfg(not(feature = "num-backend"))]
pub fn rem_u64(x: &BigInt, m: u64) -> u64 {
    let (s, w) = x.0.as_sign_words();
    let mut r: u128 = 0;
    for &d in w.iter().rev() {
        let bits = 8 * std::mem::size_of_val(&d) as u32;
        r = ((r << bits) | d as u128) % m as u128;
    }
    let r = r as u64;
    if s == dashu_int::Sign::Negative && r != 0 {
        m - r
    } else {
        r
    }
}

/// x mod m in [0, m) (m > 0).
#[cfg(feature = "num-backend")]
pub fn rem_u64(x: &BigInt, m: u64) -> u64 {
    let mut r: u128 = 0;
    for d in x.magnitude().iter_u64_digits().rev() {
        r = ((r << 64) | d as u128) % m as u128;
    }
    let r = r as u64;
    if x.sign() == Sign::Minus && r != 0 {
        m - r
    } else {
        r
    }
}

/// Calls f with each 64-bit limb of |x|, least significant first, from the
/// borrowed digits (no allocation; any word width: 32-bit words are paired).
#[cfg(not(feature = "num-backend"))]
pub fn for_each_u64_limb(x: &BigInt, mut f: impl FnMut(u64)) {
    let (_, w) = x.0.as_sign_words();
    let (mut acc, mut nb) = (0u128, 0u32);
    for &d in w {
        acc |= (d as u128) << nb;
        nb += 8 * std::mem::size_of_val(&d) as u32;
        if nb >= 64 {
            f(acc as u64);
            acc >>= 64;
            nb -= 64;
        }
    }
    if nb > 0 {
        f(acc as u64);
    }
}

/// Calls f with each 64-bit limb of |x|, least significant first, from the
/// borrowed digits (no allocation).
#[cfg(feature = "num-backend")]
pub fn for_each_u64_limb(x: &BigInt, mut f: impl FnMut(u64)) {
    for d in x.magnitude().iter_u64_digits() {
        f(d);
    }
}

/// The integer with these 64-bit limbs (little-endian), negated if neg.
#[cfg(not(feature = "num-backend"))]
pub fn from_limbs(neg: bool, limbs: &[u64]) -> BigInt {
    #[cfg(target_pointer_width = "64")]
    let m = BigUint(dashu_int::UBig::from_words(limbs));
    #[cfg(not(target_pointer_width = "64"))]
    let m = BigUint::from_slice_u64(limbs);
    BigInt::from_biguint(if neg { Sign::Minus } else { Sign::Plus }, m)
}

/// The integer with these 64-bit limbs (little-endian), negated if neg.
#[cfg(feature = "num-backend")]
pub fn from_limbs(neg: bool, limbs: &[u64]) -> BigInt {
    let mut m = BigUint::default();
    for &d in limbs.iter().rev() {
        m = (m << 64usize) + BigUint::from(d);
    }
    BigInt::from_biguint(if neg { Sign::Minus } else { Sign::Plus }, m)
}

/// Whether a b is NTT-sized: the operator `*` (dashu_impl::mul_ibig) multiplies it by the engine's NTT, which polls
/// Stop and beats dashu's own above the threshold, so the fused operations below send it there too.
#[cfg(not(feature = "num-backend"))]
#[inline]
fn ntt_sized(a: &BigInt, b: &BigInt) -> bool {
    let (la, lb) = (a.0.as_sign_words().1.len(), b.0.as_sign_words().1.len());
    #[cfg(target_pointer_width = "64")]
    return dashu_impl::ntt_route(la, lb);
    #[cfg(target_pointer_width = "32")]
    return la.min(lb) >= dashu_impl::NTT_MUL_WORDS32 && ntt32::supports_words(la, lb);
}

/// x += a b, accumulating the product into x's own buffer (no temporary
/// for the product when x already holds a large value); an NTT-sized
/// product is the operator's (see `ntt_sized`).
#[cfg(not(feature = "num-backend"))]
#[inline]
pub fn add_mul_assign(x: &mut BigInt, a: &BigInt, b: &BigInt) {
    if ntt_sized(a, b) {
        x.0 += dashu_impl::mul_ibig(&a.0, &b.0);
    } else {
        x.0.add_mul_assign(&a.0, &b.0);
    }
}

/// x += a b.
#[cfg(feature = "num-backend")]
#[inline]
pub fn add_mul_assign(x: &mut BigInt, a: &BigInt, b: &BigInt) {
    *x += a * b;
}

/// x -= a b, subtracting the product from x's own buffer (no temporary for
/// the product when x already holds a large value); an NTT-sized product is
/// the operator's (see `ntt_sized`).
#[cfg(not(feature = "num-backend"))]
#[inline]
pub fn sub_mul_assign(x: &mut BigInt, a: &BigInt, b: &BigInt) {
    if ntt_sized(a, b) {
        x.0 -= dashu_impl::mul_ibig(&a.0, &b.0);
    } else {
        x.0.sub_mul_assign(&a.0, &b.0);
    }
}

/// x -= a b.
#[cfg(feature = "num-backend")]
#[inline]
pub fn sub_mul_assign(x: &mut BigInt, a: &BigInt, b: &BigInt) {
    *x -= a * b;
}

/// x^2 by the squaring kernel (no comparison of the operands, as `&x * &x` also gets).
#[cfg(not(feature = "num-backend"))]
#[inline(always)]
pub fn square(x: &BigInt) -> BigInt {
    BigInt(dashu_impl::sqr_ibig(&x.0))
}

/// x^2.
#[cfg(feature = "num-backend")]
#[inline]
pub fn square(x: &BigInt) -> BigInt {
    x * x
}

/// x / d where d divides x exactly (a fraction-free elimination's division): dashu's exact division, the quotient
/// written into x's own buffer; d is borrowed (cloned for dashu, which takes it by value).  A d that doesn't divide x
/// is a caller's error, as is a zero d (zero over zero included): it panics, saying so.
#[cfg(not(feature = "num-backend"))]
pub fn div_exact(x: BigInt, d: &BigInt) -> BigInt {
    use dashu_base::DivExact;
    assert!(d.0 != dashu_int::IBig::ZERO, "div_exact: division by zero");
    // (zero first: dashu's exact division says a two-word dividend can't be divided by a larger divisor, zero
    // included)
    if x.0 == dashu_int::IBig::ZERO {
        return x;
    }
    BigInt(x.0.div_exact(d.0.clone(), &()).expect("div_exact: the divisor does not divide the dividend"))
}

/// x / d where d divides x exactly.
#[cfg(feature = "num-backend")]
pub fn div_exact(x: BigInt, d: &BigInt) -> BigInt {
    use num_integer::Integer;
    assert!(*d != BigInt::from(0), "div_exact: division by zero");
    let (q, r) = x.div_rem(d);
    assert!(r == BigInt::from(0), "div_exact: the divisor does not divide the dividend");
    q
}

#[cfg(test)]
mod tests {
    use super::*;
    use num_integer::Integer;
    use num_traits::{FromPrimitive, Num, One, Signed, ToPrimitive, Zero};

    #[test]
    fn fused_multiply_add_matches_the_operators() {
        // small and large accumulators, sign flips and exact cancellation
        let big = BigInt::from(3u64).pow(200);
        let vals = [BigInt::from(0), BigInt::from(5), BigInt::from(-7), big.clone(), -big.clone(), &big * &big + BigInt::from(1)];
        for x in &vals {
            for a in &vals {
                for b in &vals {
                    let mut f = x.clone();
                    add_mul_assign(&mut f, a, b);
                    assert_eq!(f, x + a * b);
                    let mut g = x.clone();
                    sub_mul_assign(&mut g, a, b);
                    assert_eq!(g, x - a * b);
                }
            }
        }
        let mut z = &big * &big;
        sub_mul_assign(&mut z, &big, &big);
        assert!(z.is_zero());
    }

    #[test]
    fn the_limb_stream_matches_the_digits() {
        let big: BigInt = (BigInt::from(1) << 4097u32) + 3;
        let ns: [BigInt; 4] = [BigInt::from(-5), (BigInt::from(1) << 64u32) - 1, (BigInt::from(1) << 200u32) + 12345, -big];
        for n in ns {
            let mut v = vec![];
            for_each_u64_limb(&n, |d| v.push(d));
            let want = n.to_u64_digits().1;
            assert_eq!(v, want, "{n}");
        }
    }

    #[test]
    fn rem_and_limbs() {
        let x = b("-123456789012345678901234567890123456789");
        for m in [3u64, 1000003, (1 << 31) - 1, u64::MAX - 58] {
            let want = (&x % &BigInt::from(m) + BigInt::from(m)) % BigInt::from(m);
            assert_eq!(BigInt::from(rem_u64(&x, m)), want);
        }
        assert_eq!(from_limbs(true, &[5, 1]), -(BigInt::from(1u64 << 63) * BigInt::from(2) + BigInt::from(5)));
    }

    fn b(s: &str) -> BigInt {
        s.parse().unwrap()
    }

    /// Huge products go through the NTT (from 4096 words): they must agree
    /// with schoolbook-verified identities and with dashu.
    #[test]
    fn huge_products() {
        let mut x = BigInt::from(3u32).pow(200_000); // ~317K bits
        x -= 12345u32;
        let y = -(BigInt::from(7u32).pow(120_000) + 1u32); // ~337K bits
        let z = &x * &y;
        #[cfg(not(feature = "num-backend"))]
        assert_eq!(z.0, &x.0 * &y.0);
        // (x y) mod small primes
        for p in [1_000_000_007u64, 998_244_353] {
            let bp = BigInt::from(p);
            let lhs = z.mod_floor(&bp);
            let rhs = (x.mod_floor(&bp) * y.mod_floor(&bp)).mod_floor(&bp);
            assert_eq!(lhs, rhs);
        }
        assert_eq!(&x * &x, x.pow(2));
    }

    /// The API surface the engines use, with num-bigint's semantics (these
    /// run for both backends: cargo test -p sagebrush-bigint [--features num-backend]).
    #[test]
    fn semantics() {
        let x = b("-123456789012345678901234567890");
        let y = b("9876543210987");
        assert_eq!((&x / &y).to_string(), "-12499999886094578");
        assert_eq!((&x % &y).to_string(), "-1249943839404");
        assert_eq!(x.div_floor(&y).to_string(), "-12499999886094579");
        assert_eq!(x.mod_floor(&y).to_string(), "8626599371583");
        assert_eq!(b("-7").mod_floor(&b("-3")), b("-1"));
        assert_eq!(b("7").div_floor(&b("-3")), b("-3"));
        let (q, r) = x.div_rem(&y);
        assert_eq!(&q * &y + &r, x);
        let (q, r) = x.div_mod_floor(&y);
        assert_eq!(&q * &y + &r, x);
        assert_eq!(b("-12").gcd(&b("18")), b("6"));
        assert_eq!(b("4").lcm(&b("-6")), b("12"));
        let e = b("240").extended_gcd(&b("46"));
        assert_eq!(e.gcd, b("2"));
        assert_eq!(&e.x * b("240") + &e.y * b("46"), b("2"));
        assert_eq!(x.abs().to_string(), "123456789012345678901234567890");
        assert!(x.is_negative() && !x.is_positive() && x.signum() == -BigInt::one());
        assert_eq!(x.bits(), 97);
        assert_eq!(b("2").pow(100u32).to_string(), "1267650600228229401496703205376");
        assert_eq!(b("1000000000000000000000").sqrt().to_string(), "31622776601");
        assert_eq!(b("12").pow(2u32), b("144"));
        assert_eq!((b("1") << 70usize) >> 69usize, b("2"));
        assert_eq!(b("-5") >> 1usize, b("-3"));
        assert_eq!(b("4096").trailing_zeros(), Some(12));
        assert!(b("5").bit(2) && !b("5").bit(1));
        assert_eq!(b("3").modpow(&b("200"), &b("1000007")), b("3").pow(200u32) % b("1000007"));
        assert_eq!(x.to_f64().unwrap(), -1.2345678901234568e29);
        assert_eq!(b("-17").to_i64(), Some(-17));
        assert_eq!(b("-17").to_u64(), None);
        assert_eq!(b("340282366920938463463374607431768211455").to_u128(), Some(u128::MAX));
        assert_eq!(BigInt::from_f64(-2.5e20).unwrap().to_string(), "-250000000000000000000");
        assert_eq!(BigInt::from_str_radix("-ff", 16).unwrap(), b("-255"));
        assert_eq!(b("255").to_str_radix(16), "ff");
        assert!(BigInt::zero().is_zero() && BigInt::one().is_one());
        assert!(b("6").is_even() && b("-7").is_odd());
        let (s, d) = b("-18446744073709551617").to_u64_digits();
        assert_eq!((s, d), (Sign::Minus, vec![1, 1]));
        assert_eq!(b("-9").to_biguint(), None);
        assert_eq!(BigInt::from_biguint(Sign::Minus, b("9").to_biguint().unwrap()), b("-9"));
        assert_eq!(b("-9").sign(), Sign::Minus);
        assert_eq!(BigInt::from(-3i64) * 7u32 + 2i32 - BigInt::from(5u8), b("-24"));
        assert_eq!(10i64 - &b("3"), b("7"));
        let mut z = b("10");
        z += &b("5");
        z *= 3;
        z -= 1;
        z /= 2;
        z %= 100;
        assert_eq!(z, b("22"));
        assert_eq!(vec![b("1"), b("2"), b("3")].iter().sum::<BigInt>(), b("6"));
        assert_eq!(vec![b("2"), b("3")].into_iter().product::<BigInt>(), b("6"));
        assert_eq!(b("3").modinv(&b("7")), Some(b("5")));
        assert_eq!(b("-3").modinv(&b("7")), Some(b("2")));
        assert_eq!(b("3").modinv(&b("-7")), Some(b("-2")));
        assert_eq!(b("6").modinv(&b("9")), None);
        assert_eq!(num_integer::Roots::nth_root(&b("-1000000000000000000000000000001"), 3), b("-10000000000"));
        assert_eq!(num_integer::Roots::sqrt(&b("99")), b("9"));
        assert_eq!(u64::try_from(b("12345678901")).unwrap(), 12345678901);
        assert!(u64::try_from(b("-1")).is_err());
        assert_eq!(BigInt::zero().gcd(&BigInt::zero()), BigInt::zero());
        assert_eq!(BigInt::zero().gcd(&b("-5")), b("5"));
        let e = BigInt::zero().extended_gcd(&BigInt::zero());
        assert_eq!((e.gcd, e.x, e.y), (b("0"), b("1"), b("0")));
        let e = BigInt::zero().extended_gcd(&b("-4"));
        assert_eq!(&e.x * b("0") + &e.y * b("-4"), e.gcd);
        assert_eq!(BigInt::zero().lcm(&b("3")), b("0"));
        assert_eq!(b("0").modinv(&b("1")), Some(b("0")));
        assert_eq!(b("0").modinv(&b("5")), None);
        // rationals
        let r = BigRational::new(b("6"), b("-4"));
        assert_eq!(r.to_string(), "-3/2");
        assert_eq!(r.floor().to_integer(), b("-2"));
        assert_eq!(r.to_f64().unwrap(), -1.5);
        assert_eq!((r.clone() + BigRational::from_integer(b("2"))).to_string(), "1/2");
        // boundary conversions
        assert_eq!(from_num(&to_num(&x)), x);
        let u: BigUint = BigUint::from(1u64) << 64usize;
        assert_eq!(u.to_string(), "18446744073709551616");
        assert_eq!(u.to_u64_digits(), vec![0, 1]);
        assert_eq!(BigInt::from(u.clone()), b("18446744073709551616"));
        assert_eq!((u.clone() * &u).bits(), 129);
    }
}
