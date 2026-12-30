//! One Bernoulli number B_n, exactly, without the numbers before it.
//!
//! The "zeta-function algorithm" as D. Harvey describes it ("A multimodular algorithm for computing Bernoulli
//! numbers", arXiv:0807.1347v2, section 1, equation (1); also R. P. Brent and D. Harvey, arXiv:1108.0286v3,
//! section 2 after equation (5)): the denominator from the theorem of von Staudt and Clausen (NIST DLMF 24.10.1),
//! the numerator from Euler's formula (DLMF 25.6.2, Harvey's (1))
//!     B_n = (-1)^(n/2+1) 2 n! zeta(n) / (2 pi)^n            (n >= 2 even)
//! with zeta(n) as a truncated Euler product (DLMF 25.2.11), rounded to the integer it must be.  Harvey credits
//! the method to Euler, Chowla and Hartung, Fillebrown and others; those papers were not read.
//!
//! What is our own, and why it is right (each a step below says which):
//!  * Every real number here is held as two integers, a lower and an upper bound at a power of two, each rounded the
//!    safe way.  No floating-point number enters.  The precision is only an estimate: if the final enclosure of
//!    |B_n| D holds more than one integer the whole computation is redone with more bits, so a wrong estimate costs
//!    time, never a wrong digit.  An enclosure holding no integer would be a bug: it is refused, never guessed over.
//!  * pi by the series of D. V. and G. V. Chudnovsky (1988), as stated in L. Milla, arXiv:1809.00533v6,
//!    introduction (the unnumbered display), summed by binary splitting in our own formulation (derived at
//!    `chud_split`, checked against the series term by term), with a tail bound proved at `CHUD_BITS`.
//!  * The tail of the Euler product: for M >= 1, n >= 2,
//!        1 <= prod_(p>M) (1 - p^-n)^-1 = sum_(m: all prime factors > M) m^-n <= 1 + sum_(m>M) m^-n
//!          <= 1 + (M+1)^-n + int_(M+1)^oo x^-n dx <= 1 + 2 (M+1)^(1-n).
//!  * The answer is checked once more against von Staudt and Clausen: D B_n = -D/p (mod p) for every p dividing D.
//!    A failure is a bug, and is refused (Error::Internal), never returned.
//!
//! Stop: the caller's `stop` is asked between all steps that take long; Error::Stopped.  No limit on n but memory:
//! `need_bytes` estimates it, and the caller compares it with what there is.

use num_integer::Integer;
use num_traits::{One, Signed, Zero};
pub use sagebrush_bigint::BigInt;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// More memory than the caller has (the estimate of `need_bytes`, or larger than any computer's).
    TooLarge,
    /// An identity that must hold failed: a bug.  Nothing is returned then.
    Internal(&'static str),
    /// `stop` said so.
    Stopped,
}

/// Whether the caller wants the computation to end.
pub type Stop<'a> = &'a dyn Fn() -> bool;

fn poll(stop: Stop) -> Result<(), Error> {
    if stop() { Err(Error::Stopped) } else { Ok(()) }
}

fn big(x: u64) -> BigInt {
    BigInt::from(x)
}

/// ceil(x / 2^k) for x >= 0.
fn ceil_shr(x: &BigInt, k: u64) -> BigInt {
    if k == 0 || x.is_zero() {
        return x.clone();
    }
    let q = x >> (k as usize);
    match x.trailing_zeros() {
        Some(t) if t >= k => q,
        _ => q + 1u32,
    }
}

/// x 2^s rounded down (x >= 0, s of either sign).
fn floor_mul_pow2(x: &BigInt, s: i64) -> BigInt {
    if s >= 0 {
        x << (s as usize)
    } else {
        x >> ((-s) as usize)
    }
}

/// x 2^s rounded up (x >= 0).
fn ceil_mul_pow2(x: &BigInt, s: i64) -> BigInt {
    if s >= 0 {
        x << (s as usize)
    } else {
        ceil_shr(x, (-s) as u64)
    }
}

/// floor(num 2^s / den), num >= 0, den > 0.
fn floor_q(num: &BigInt, den: &BigInt, s: i64) -> BigInt {
    if s >= 0 {
        (num << (s as usize)).div_floor(den)
    } else {
        num.div_floor(&(den << ((-s) as usize)))
    }
}

/// ceil(num 2^s / den), num >= 0, den > 0.
fn ceil_q(num: &BigInt, den: &BigInt, s: i64) -> BigInt {
    let (a, b) = if s >= 0 { (num << (s as usize), den.clone()) } else { (num.clone(), den << ((-s) as usize)) };
    let (q, r) = a.div_rem(&b);
    if r.is_zero() {
        q
    } else {
        q + 1u32
    }
}

/// A positive real x with lo 2^e <= x <= hi 2^e, 0 < lo <= hi.
#[derive(Clone, Debug)]
struct Pos {
    lo: BigInt,
    hi: BigInt,
    e: i64,
}

impl Pos {
    fn exact(m: BigInt) -> Pos {
        Pos { lo: m.clone(), hi: m, e: 0 }
    }

    /// At most `prec` bits in hi: lo rounded down, hi up (own choice: the simplest safe rounding).
    fn trunc(mut self, prec: u64) -> Pos {
        let b = self.hi.bits();
        if b > prec {
            let k = b - prec;
            self.lo = &self.lo >> (k as usize);
            self.hi = ceil_shr(&self.hi, k);
            self.e += k as i64;
        }
        self
    }

    fn mul(&self, o: &Pos, prec: u64) -> Pos {
        Pos { lo: &self.lo * &o.lo, hi: &self.hi * &o.hi, e: self.e + o.e }.trunc(prec)
    }

    fn sqr(&self, prec: u64) -> Pos {
        Pos { lo: &self.lo * &self.lo, hi: &self.hi * &self.hi, e: 2 * self.e }.trunc(prec)
    }

    /// self^n by squaring, left to right (n >= 1).  Products of positive bounds are bounds of the product.
    fn pow(&self, n: u64, prec: u64, stop: Stop) -> Result<Pos, Error> {
        let mut r = self.clone().trunc(prec);
        let base = r.clone();
        for bit in (0..63 - n.leading_zeros()).rev() {
            poll(stop)?;
            r = r.sqr(prec);
            if (n >> bit) & 1 == 1 {
                r = r.mul(&base, prec);
            }
        }
        Ok(r)
    }
}

// ------------------------------------------------------------------ pi

/// The Chudnovsky series: 1/pi = 12 sum_k (-1)^k (6k)! (A + B k) / ((3k)! (k!)^3 C^(3k + 3/2)), C = 640320.
/// So pi = 426880 sqrt(10005) / S with S = sum_k t_k, t_k = a_k (A + B k), a_0 = 1 and
///     a_k / a_(k-1) = -(6k-5)(6k-4)(6k-3)(6k-2)(6k-1)(6k) / ((3k-2)(3k-1)(3k) k^3 C^3)
///                   = -(6k-5)(2k-1)(6k-1) / (k^3 C^3 / 24)      (derived here; the test checks it on the factorials).
const CA: u64 = 13_591_409;
const CB: u64 = 545_140_134;
/// C^3 / 24, an integer.
const C3_24: u64 = 10_939_058_860_032_000;
/// |t_(k+1) / t_k| <= 2^-CHUD_BITS for every k >= 0: |a_(k+1)/a_k| = 24 (6k+1)(2k+1)(6k+5) / ((k+1)^3 C^3)
/// <= 24 * 72 / C^3 = 1728 / C^3, and (A + B(k+1)) / (A + Bk) = 1 + B/(A + Bk) <= 1 + B/A.  So the ratio is at most
/// 1728 (A + B) / (A C^3), and the test `chudnovsky_ratio_bound` checks 1728 (A + B) 2^41 <= A C^3 in integers.
const CHUD_BITS: u64 = 41;

/// P, Q, T over [a, b) (1 <= a < b): P = prod p_j, Q = prod q_j, T = sum_k (A + Bk) prod_(a<=j<=k) p_j prod_(k<j<b) q_j,
/// so that sum_(a<=k<b) t_k / a_(a-1) = T / Q.  p_j = -(6j-5)(2j-1)(6j-1), q_j = j^3 C^3/24.  (Own formulation of binary
/// splitting; the merge is T = T1 Q2 + P1 T2, checked by the test against the series term by term.)
fn chud_split(a: u64, b: u64, stop: Stop) -> Result<(BigInt, BigInt, BigInt), Error> {
    if b - a == 1 {
        let k = a;
        let p = -(big(6 * k - 5) * big(2 * k - 1) * big(6 * k - 1));
        let q = big(k) * big(k) * big(k) * big(C3_24);
        let t = big(CA + CB * k) * &p;
        return Ok((p, q, t));
    }
    let m = a + (b - a) / 2;
    let (p1, q1, t1) = chud_split(a, m, stop)?;
    let (p2, q2, t2) = chud_split(m, b, stop)?;
    poll(stop)?;
    let t = &t1 * &q2 + &p1 * &t2;
    Ok((p1 * p2, q1 * q2, t))
}

/// pi with lo 2^-s <= pi <= hi 2^-s, s = w + 8.
fn pi(w: u64, stop: Stop) -> Result<Pos, Error> {
    let s = w + 8;
    // tail: |sum_(k>=K) t_k| <= 2 |t_K| <= 2 A 2^(-41K) < 2^(25 - 41K) <= 2^-(s+1) when 41K >= s + 26
    let terms = (s + 26).div_ceil(CHUD_BITS).max(1);
    let (num, den) = if terms == 1 {
        (big(CA), BigInt::one())
    } else {
        let (_, q, t) = chud_split(1, terms, stop)?;
        (big(CA) * &q + t, q)
    };
    if !num.is_positive() {
        return Err(Error::Internal("pi: series sum not positive"));
    }
    // S 2^s in [s_lo, s_hi]
    let s_lo = floor_q(&num, &den, s as i64) - 1u32;
    let s_hi = ceil_q(&num, &den, s as i64) + 1u32;
    // sqrt(10005) 2^s in [r, r + 1]
    let x = big(10005) << (2 * s as usize);
    let r = x.sqrt();
    if &r * &r > x || (&r + 1u32) * (&r + 1u32) <= x {
        return Err(Error::Internal("pi: integer square root"));
    }
    let c = big(426_880);
    let lo = floor_q(&(&c * &r), &s_hi, s as i64);
    let hi = ceil_q(&(&c * (&r + 1u32)), &s_lo, s as i64);
    Ok(Pos { lo, hi, e: -(s as i64) })
}

// ------------------------------------------------------------------ von Staudt and Clausen

/// The primes p with (p - 1) | n (n >= 2 even), increasing: their product is the denominator of B_n.
/// Divisors from the factorization of n by trial division; primality of d + 1 by trial division (own choice: both
/// are plainly right, and cost O(sqrt n), far below the rest).
pub fn vsc_primes(n: u64, stop: Stop) -> Result<Vec<u64>, Error> {
    let mut f: Vec<(u64, u32)> = Vec::new();
    let mut m = n;
    let mut d = 2u64;
    while d.saturating_mul(d) <= m {
        if m % d == 0 {
            let mut e = 0;
            while m % d == 0 {
                m /= d;
                e += 1;
            }
            f.push((d, e));
        }
        d += if d == 2 { 1 } else { 2 };
        if d % 1024 == 1 {
            poll(stop)?;
        }
    }
    if m > 1 {
        f.push((m, 1));
    }
    let mut divs = vec![1u64];
    for (p, e) in f {
        let k = divs.len();
        let mut pk = 1u64;
        for _ in 0..e {
            pk *= p;
            for i in 0..k {
                divs.push(divs[i] * pk);
            }
        }
    }
    let mut out = Vec::new();
    for p in divs.into_iter().filter_map(|d| d.checked_add(1)) {
        if is_prime_td(p, stop)? {
            out.push(p);
        }
    }
    out.sort_unstable();
    Ok(out)
}

fn is_prime_td(p: u64, stop: Stop) -> Result<bool, Error> {
    if p < 2 {
        return Ok(false);
    }
    if p < 4 {
        return Ok(true);
    }
    if p % 2 == 0 {
        return Ok(false);
    }
    let mut d = 3u64;
    while d.saturating_mul(d) <= p {
        if p % d == 0 {
            return Ok(false);
        }
        d += 2;
        if d % 4096 == 1 {
            poll(stop)?;
        }
    }
    Ok(true)
}

// ------------------------------------------------------------------ the numerator

/// n! by a product tree (own choice: balanced products are what fast multiplication wants).
fn product(a: u64, b: u64, stop: Stop) -> Result<BigInt, Error> {
    // prod of a..=b, a <= b
    if b - a < 16 {
        let mut r = big(a);
        for k in a + 1..=b {
            r *= big(k);
        }
        return Ok(r);
    }
    let m = a + (b - a) / 2;
    let l = product(a, m, stop)?;
    let r = product(m + 1, b, stop)?;
    poll(stop)?;
    Ok(l * r)
}

fn factorial(n: u64, stop: Stop) -> Result<BigInt, Error> {
    if n < 2 {
        Ok(BigInt::one())
    } else {
        product(1, n, stop)
    }
}

/// floor(16 log2 x) for x >= 1, exactly.
fn lg16(x: u64) -> u64 {
    big(x).pow(16).bits() - 1
}

/// What a computation of B_n needs, in bytes, at most about (an estimate for the caller; None: more than 2^64).
pub fn need_bytes(n: u64) -> Option<u64> {
    let bits_n = 64 - u64::from(n.leading_zeros());
    // n! has at most n bits(n) bits. Measured peaks (examples/measure.rs, n = 30000 to
    // 300000) are 67 to 105 times that size, most of it for pi's binary splitting, whose buffers grow in steps; 150 leaves room (own estimate).
    n.checked_mul(bits_n)?.checked_mul(150)?.checked_div(8)?.checked_add(1 << 20)
}

/// Bits of an upper bound of |B_n| D (an estimate only: see the module's head).  2 pi > 2^(53/20) and zeta(n) < 2.
fn size_estimate(f_bits: u64, n: u64) -> u64 {
    let lg = (u128::from(n) * 53 / 20) as u64;
    (f_bits + 1).saturating_sub(lg).max(1)
}

/// One try at |B_n| D = 2 n! D zeta(n) / (2 pi)^n with g guard bits: Some(the integer), or None when the enclosure
/// still holds two integers.
fn attempt(n: u64, f: &BigInt, g: u64, stop: Stop) -> Result<Option<BigInt>, Error> {
    let t = size_estimate(f.bits(), n);
    let w = t + g;
    // M: the least with (n-1) floor(16 log2(M+1)) >= 16 (t + 10); then R - 1 <= 2 (M+1)^(1-n) <= 2^-r with
    // r = floor((n-1) lg16(M+1) / 16) - 1 >= t + 9 (the tail bound in the module's head).
    let need = 16 * u128::from(t + 10);
    let ok = |m: u64| u128::from(n - 1) * u128::from(lg16(m + 1)) >= need;
    let mut hi = 1u64;
    while !ok(hi) {
        hi = hi.checked_mul(2).ok_or(Error::TooLarge)?;
    }
    let mut lo = hi / 2; // ok(hi), and !ok(lo) unless lo == 0
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        if ok(mid) {
            hi = mid
        } else {
            lo = mid
        }
    }
    let m = hi;
    let r = (u128::from(n - 1) * u128::from(lg16(m + 1)) / 16 - 1) as u64;

    // Z = prod_(p<=M) (1 - p^-n) in [q_lo, q_hi] 2^-w
    let one = BigInt::one() << (w as usize);
    let (mut q_lo, mut q_hi) = (one.clone(), one);
    let primes = sagebrush_primes::primes_in(2, m.checked_add(1).ok_or(Error::TooLarge)?);
    for &p in &primes {
        poll(stop)?;
        let (xl, xh) = recip_pow(p, n, w, stop)?;
        // lower: Z(1 - x) >= q_lo (1 - xh 2^-w); q_lo xh 2^-w <= ceil(q_lo / 2^k) xh 2^(k - w), rounded up
        if !xh.is_zero() {
            let k = q_lo.bits().saturating_sub(xh.bits() + 32);
            let sub = ceil_mul_pow2(&(ceil_shr(&q_lo, k) * &xh), k as i64 - w as i64);
            q_lo -= sub;
        }
        // upper: Z(1 - x) <= q_hi (1 - xl 2^-w); q_hi xl 2^-w >= floor(q_hi / 2^k) xl 2^(k - w), rounded down
        if !xl.is_zero() {
            let k = q_hi.bits().saturating_sub(xl.bits() + 32);
            let sub = floor_mul_pow2(&((&q_hi >> (k as usize)) * &xl), k as i64 - w as i64);
            q_hi -= sub;
        }
    }
    if !q_lo.is_positive() || q_lo > q_hi {
        return Err(Error::Internal("Euler product enclosure"));
    }

    // (2 pi)^n in [p_lo, p_hi] 2^pe
    let bits_n = 64 - u64::from(n.leading_zeros());
    let wp = w + 2 * bits_n + 64;
    let mut two_pi = pi(wp + bits_n + 16, stop)?;
    two_pi.e += 1;
    let pw = two_pi.trunc(wp + bits_n + 16).pow(n, wp, stop)?;

    // |B_n| D = F R / (Z (2 pi)^n), F = 2 n! D, 1 <= R <= 1 + 2^-r; at scale 2^-8:
    let s = w as i64 - pw.e + 8;
    let l8 = floor_q(f, &(&q_hi * &pw.hi), s);
    let mut h8 = ceil_q(f, &(&q_lo * &pw.lo), s);
    h8 = &h8 + (&h8 >> (r as usize)) + 1u32;
    let c = ceil_shr(&l8, 8);
    if (&c << 8usize) > h8 {
        return Err(Error::Internal("the enclosure of |B_n| D holds no integer"));
    }
    if ((&c + 1u32) << 8usize) <= h8 {
        return Ok(None);
    }
    Ok(Some(c))
}

/// xl <= 2^w p^-n <= xh.
fn recip_pow(p: u64, n: u64, w: u64, stop: Stop) -> Result<(BigInt, BigInt), Error> {
    if p == 2 {
        return Ok(if n <= w { let x = BigInt::one() << ((w - n) as usize); (x.clone(), x) } else { (BigInt::zero(), BigInt::one()) });
    }
    let b = 63 - u64::from(p.leading_zeros()); // floor(log2 p) >= 1, so p^n >= 2^(n b)
    let nb = n.saturating_mul(b);
    if nb > w {
        return Ok((BigInt::zero(), BigInt::one()));
    }
    // 2^w p^-n < 2^(w - nb): w - nb bits, and some for the roundings of the power (own choice: 48)
    let prec = w - nb + 48;
    let pw = Pos::exact(big(p)).pow(n, prec, stop)?;
    let s = w as i64 - pw.e;
    Ok((floor_q(&BigInt::one(), &pw.hi, s), ceil_q(&BigInt::one(), &pw.lo, s)))
}

/// B_n = num / den in lowest terms, den > 0 (B_1 = -1/2).  `max_bytes`: the memory there is; a computation that
/// needs more (by `need_bytes`) is refused before it begins.
pub fn bernoulli(n: u64, max_bytes: u64, stop: Stop) -> Result<(BigInt, BigInt), Error> {
    match n {
        0 => return Ok((BigInt::one(), BigInt::one())),
        1 => return Ok((-big(1), big(2))),
        _ if n % 2 == 1 => return Ok((BigInt::zero(), BigInt::one())),
        _ => {}
    }
    match need_bytes(n) {
        Some(b) if b <= max_bytes => {}
        _ => return Err(Error::TooLarge),
    }
    let ps = vsc_primes(n, stop)?;
    let mut d = BigInt::one();
    for &p in &ps {
        d *= big(p);
    }
    let f = factorial(n, stop)? * &d * 2u32;
    let bits_n = 64 - u64::from(n.leading_zeros());
    let mut g = 64 + 2 * bits_n;
    let a = loop {
        if let Some(a) = attempt(n, &f, g, stop)? {
            break a;
        }
        g = g.checked_mul(2).and_then(|x| x.checked_add(64)).ok_or(Error::TooLarge)?;
    };
    let num = if n % 4 == 0 { -a } else { a };
    // von Staudt and Clausen once more: D B_n = -D/p (mod p) for each p | D (so also gcd(num, D) = 1)
    for &p in &ps {
        poll(stop)?;
        let pb = big(p);
        let want = (-(&d / &pb)).mod_floor(&pb);
        if num.mod_floor(&pb) != want {
            return Err(Error::Internal("von Staudt-Clausen check failed"));
        }
    }
    Ok((num, d))
}

#[doc(hidden)]
pub mod testing {
    //! For the tests only.
    pub fn pi_bounds(w: u64) -> (sagebrush_bigint::BigInt, sagebrush_bigint::BigInt, i64) {
        let p = super::pi(w, &|| false).unwrap();
        (p.lo, p.hi, p.e)
    }
    pub fn chud_split(a: u64, b: u64) -> (sagebrush_bigint::BigInt, sagebrush_bigint::BigInt, sagebrush_bigint::BigInt) {
        super::chud_split(a, b, &|| false).unwrap()
    }
    pub const CA: u64 = super::CA;
    pub const CB: u64 = super::CB;
    pub const C3_24: u64 = super::C3_24;
    pub const CHUD_BITS: u64 = super::CHUD_BITS;
    pub fn to_u64(x: &sagebrush_bigint::BigInt) -> Option<u64> {
        num_traits::ToPrimitive::to_u64(x)
    }
}
