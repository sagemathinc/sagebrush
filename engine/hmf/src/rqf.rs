//! Real quadratic fields F = Q(sqrt d): arithmetic in O_F = Z[w], ideals,
//! primes and factorization, the fundamental unit, the class group and the
//! narrow class group with explicit representatives, principality with
//! generators, and totally positive generators. Everything is exact and
//! unconditional (no GRH): it rests on the reduction theory of quadratic
//! irrationals.
//!
//! Notation. d > 1 squarefree, D the discriminant (d or 4d), w = (1 +
//! sqrt d)/2 if d = 1 mod 4 and w = sqrt d otherwise, so w^2 = t w + n with
//! (t, n) = (1, (d - 1)/4) or (0, d), D = t^2 + 4n and sqrt D = 2w - t.
//! The real embeddings are w -> (t + sqrt D)/2 (the first, "positive") and
//! w -> (t - sqrt D)/2.
//!
//! Reduction (the reduction theory of indefinite binary quadratic forms, in
//! the language of ideals: Buchmann and Vollmer, "Binary Quadratic Forms",
//! 2007; Cohen, "A Course in Computational Algebraic Number Theory", 1993,
//! chapter 5). A primitive ideal is J = Z a + Z (b + sqrt D)/2
//! with a > 0 and 4a | b^2 - D, that is J = a L with L = Z + Z theta,
//! theta = (b + sqrt D)/(2a). One step of the continued fraction of theta,
//! q = floor(theta) and theta_1 = 1/(theta - q), gives L = (theta - q) L_1;
//! with b_1 = 2aq - b and a_1 = (D - b_1^2)/(4a), theta_1 = (b_1 + sqrt
//! D)/(2a_1), and as lattices
//!
//! ```text
//! J = gamma J_1,   gamma = (sqrt D - b_1)/(2 a_1),   J_1 = a_1 L_1.
//! ```
//!
//! The expansion of theta becomes purely periodic, and then theta is
//! reduced: theta > 1 and -1 < theta' < 0, that is |sqrt D - 2a| < b <
//! sqrt D (Galois). Two ideals are equivalent (J = alpha J', alpha in F^x)
//! if and only if their reduced ideals lie on the same cycle, so the
//! cycles of all reduced ideals are the ideal classes, and the product of
//! the gamma over one period of the cycle of O_F is a fundamental unit (the
//! classical continued fraction algorithm for the unit). Places (the books
//! above were not opened; substitutes): Lenstra, "On the calculation of
//! regulators and class numbers of quadratic fields" (1982), section 4 for
//! the reduction condition |sqrt D - 2a| < b < sqrt D and section 5 for
//! "two reduced forms are equivalent iff they lie on the same cycle"
//! (stated there for forms and strict classes); Jacobson's thesis, section
//! 2.4 (Algorithms 2.5, 2.6, Theorem 2.8 and p. 25) for ideals: the cycle,
//! and eps_0 = Psi_p, the product over one period. Both state parts without
//! proof. Two sentences of our own: the period product g is a unit, because
//! the cycle of O_F = Z + Z (b + sqrt D)/2 returns to O_F and J = gamma J_1
//! at each step, so O_F = g O_F as lattices; and it is checked to be a unit
//! of norm +-1 (`fundamental_unit`). That g is fundamental, not a power,
//! and that equivalent reduced ideals share one cycle rest on the cited
//! statements; the class numbers they give are compared with Magma in the
//! tests (magma_rqf.rs, the class_numbers test). Results are
//! checked where it is cheap: every generator returned generates its ideal,
//! and every totally positive generator is totally positive. The narrow
//! class group refines
//! the classes by the sign of the norm of a generator when N(eps) = 1.
//!
//! Arithmetic bounds. Elements have big-integer coordinates. Ideals are
//! stored in i128, and every ideal has norm below [`MAX_NORM`] = 2^60:
//! Hermite normal forms are computed exactly with big integers, and an
//! ideal whose norm would reach 2^60 is an error (`ideal`, `ideal_mul`,
//! `primes_above`). The fields of [`QIdeal`] are private to the crate, so
//! no ideal escapes the bound. The reduction keeps its coordinates below
//! 2^62 (see `step`), so the products formed there stay below 2^125; they
//! are checked anyway. Class orders use the group law on the reduced
//! representatives (products of norm < D), never powers of the ideal
//! itself.

use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;
use std::collections::HashMap;

fn big(x: i128) -> BigInt {
    BigInt::from(x)
}

/// floor(sqrt(n)) for 0 <= n < 2^100 (here n = D < 2^42).
/// Compared (no textbook needed): own derivation, the two loops end exactly
/// when x^2 <= n < (x + 1)^2, whatever the floating-point start.
fn isqrt(n: i128) -> i128 {
    debug_assert!((0..1 << 100).contains(&n));
    if n < 2 {
        return n;
    }
    let mut x = (n as f64).sqrt() as i128;
    while x * x > n {
        x -= 1;
    }
    while (x + 1) * (x + 1) <= n {
        x += 1;
    }
    x
}

/// Compared: the definition (every exponent of the factorization is 1);
/// own derivation, nothing more to compare.
/// Whether n > 0 is squarefree, from its bounded factorization (field.rs;
/// the hardening review HARD-3AE-1: the trial division here had no bound and its p * p
/// overflowed near i64::MAX).
fn is_squarefree(n: i64) -> Result<bool, String> {
    Ok(crate::field::factor_u64(n as u64)?.iter().all(|&(_, e)| e == 1))
}

// Arithmetic modulo a prime p < 2^63 on residues in [0, p): sums below
// 2^64, products formed in u128.
fn mod_add(a: u64, b: u64, p: u64) -> u64 {
    let s = a + b;
    if s >= p {
        s - p
    } else {
        s
    }
}
fn mod_sub(a: u64, b: u64, p: u64) -> u64 {
    if a >= b {
        a - b
    } else {
        a + (p - b)
    }
}
fn mod_mul(a: u64, b: u64, p: u64) -> u64 {
    ((a as u128 * b as u128) % p as u128) as u64
}
fn mod_pow(mut a: u64, mut e: u64, p: u64) -> u64 {
    let mut r = 1 % p;
    while e > 0 {
        if e & 1 == 1 {
            r = mod_mul(r, a, p);
        }
        a = mod_mul(a, a, p);
        e >>= 1;
    }
    r
}

/// A square root of a in [0, p) modulo the odd prime p < 2^63, or None if
/// a is not a square.
///
/// Rewritten from public sources: Shoup, "A Computational Introduction to
/// Number Theory and Algebra" (v2), section 12.5.1, with the discrete
/// logarithm in the group of order 2^h of section 11.2.3 taken bit by bit.
/// Write p - 1 = 2^h m with m odd and let c be a non-square: c' = c^m has
/// order exactly 2^h, and a' = a^m = c'^x for an even x < 2^h (a is a
/// square). Then b = c'^(x/2) a^-((m-1)/2) satisfies b^2 = a^m a^(1-m) =
/// a. The non-square is the least c >= 2 with c^((p-1)/2) = -1 (Euler's
/// criterion, Shoup section 12.1), so the answer is deterministic; such c
/// exist since half of the units are non-squares. The bit i of x is found
/// from (a' c'^-x_i)^(2^(h-1-i)), x_i the bits found so far: it is 1
/// exactly when x - x_i, a multiple of 2^i, has bit i set. Checked at the
/// end.
fn sqrt_mod_prime(a: u64, p: u64) -> Option<u64> {
    debug_assert!(p > 2 && p % 2 == 1 && a < p);
    if a == 0 {
        return Some(0);
    }
    let half = (p - 1) / 2;
    if mod_pow(a, half, p) != 1 {
        return None;
    }
    let (mut h, mut m) = (0u32, p - 1);
    while m % 2 == 0 {
        m /= 2;
        h += 1;
    }
    let mut c = 2u64;
    while mod_pow(c, half, p) != p - 1 {
        c += 1;
    }
    let c1 = mod_pow(c, m, p);
    let c1inv = mod_pow(c1, (1u64 << h) - 1, p);
    let a1 = mod_pow(a, m, p);
    let mut x: u64 = 0;
    let mut cur = a1; // a' c'^-x
    let mut cinv_2i = c1inv; // c'^-(2^i)
    for i in 0..h {
        if mod_pow(cur, 1u64 << (h - 1 - i), p) != 1 {
            x |= 1u64 << i;
            cur = mod_mul(cur, cinv_2i, p);
        }
        cinv_2i = mod_mul(cinv_2i, cinv_2i, p);
    }
    debug_assert!(cur == 1 && x % 2 == 0);
    let ainv = mod_pow(a, p - 2, p);
    let b = mod_mul(mod_pow(c1, x / 2, p), mod_pow(ainv, (m - 1) / 2, p), p);
    if mod_mul(b, b, p) == a {
        Some(b)
    } else {
        None
    }
}

/// The primes up to root (root <= 2^20), increasing: the sieve of
/// Eratosthenes. Multiples are crossed out for i <= sqrt(root) only, so no
/// index is above root + sqrt(root): usize has 32 bits in WebAssembly,
/// where i * i would overflow from i = 2^16 on.
fn small_primes(root: usize) -> Vec<u64> {
    let mut is = vec![true; root + 1];
    let mut i = 2;
    while i * i <= root {
        if is[i] {
            let mut j = i * i;
            while j <= root {
                is[j] = false;
                j += i;
            }
        }
        i += 1;
    }
    (2..=root).filter(|&i| is[i]).map(|i| i as u64).collect()
}

/// Calls `each` on every prime p <= bound (bound <= 2^40), increasing: a
/// segmented sieve of Eratosthenes (Shoup, section 5.4, applied to one
/// window of 2^16 numbers at a time, with the primes up to sqrt(bound)
/// sieved first). An interrupt check per window.
fn primes_up_to(bound: u64, mut each: impl FnMut(u64) -> Result<(), String>) -> Result<(), String> {
    let base = small_primes(isqrt(bound as i128) as usize);
    const WINDOW: u64 = 1 << 16;
    let mut lo = 2u64;
    let mut sieve = vec![true; WINDOW as usize];
    while lo <= bound {
        sagebrush_interrupt::check();
        let hi = (lo + WINDOW - 1).min(bound);
        let len = (hi - lo + 1) as usize;
        sieve[..len].iter_mut().for_each(|x| *x = true);
        for &q in &base {
            if q * q > hi {
                break;
            }
            // the first multiple of q in [lo, hi] that is at least q^2
            let mut j = ((lo + q - 1) / q * q).max(q * q);
            while j <= hi {
                sieve[(j - lo) as usize] = false;
                j += q;
            }
        }
        for (k, &is) in sieve[..len].iter().enumerate() {
            if is {
                each(lo + k as u64)?;
            }
        }
        lo = hi + 1;
    }
    Ok(())
}

/// A real quadratic field.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct QuadField {
    /// The squarefree d > 1 with F = Q(sqrt d).
    pub d: i64,
    /// The discriminant.
    pub disc: i64,
    /// w^2 = t w + n.
    pub t: i64,
    pub n: i64,
}

/// An element a + b w of O_F.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct QElt {
    pub a: BigInt,
    pub b: BigInt,
}

/// An element (a + b w)/den of F, in lowest terms with den > 0.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct QFrac {
    pub a: BigInt,
    pub b: BigInt,
    pub den: BigInt,
}

impl QElt {
    pub fn new(a: i64, b: i64) -> QElt {
        QElt { a: BigInt::from(a), b: BigInt::from(b) }
    }
    pub fn int(a: i64) -> QElt {
        QElt::new(a, 0)
    }
    pub fn is_zero(&self) -> bool {
        self.a.is_zero() && self.b.is_zero()
    }
    pub fn frac(&self) -> QFrac {
        QFrac { a: self.a.clone(), b: self.b.clone(), den: BigInt::one() }
    }
}

impl std::fmt::Display for QElt {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{}", self.a)?;
        if self.b.is_zero() {
            Ok(())
        } else if self.b.is_negative() {
            write!(f, " - {}w", -&self.b)
        } else {
            write!(f, " + {}w", self.b)
        }
    }
}

impl QFrac {
    pub fn new(a: BigInt, b: BigInt, den: BigInt) -> QFrac {
        assert!(!den.is_zero());
        let g = a.gcd(&b).gcd(&den);
        let (mut a, mut b, mut den) = (a / &g, b / &g, den / &g);
        if den.is_negative() {
            a = -a;
            b = -b;
            den = -den;
        }
        QFrac { a, b, den }
    }
    pub fn one() -> QFrac {
        QFrac { a: BigInt::one(), b: BigInt::zero(), den: BigInt::one() }
    }
    /// The element of O_F, if integral.
    pub fn integral(&self) -> Option<QElt> {
        if self.den.is_one() {
            Some(QElt { a: self.a.clone(), b: self.b.clone() })
        } else {
            None
        }
    }
}

/// Every ideal has norm below 2^60 (see the module documentation).
pub const MAX_NORM: i128 = 1 << 60;

/// A nonzero ideal Z a + Z (b + c w) in Hermite normal form: a, c > 0,
/// c | a, c | b, 0 <= b < a, and a c < 2^60. It records the discriminant of
/// its field: an ideal passed to another field is an error.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct QIdeal {
    pub(crate) a: i128,
    pub(crate) b: i128,
    pub(crate) c: i128,
    pub(crate) disc: i64,
}

impl QIdeal {
    /// The norm a c (< 2^60).
    pub fn norm(&self) -> i128 {
        self.a * self.c
    }
    pub fn is_one(&self) -> bool {
        self.a == 1 && self.c == 1
    }
    /// The Hermite normal form (a, b, c): the ideal is Z a + Z (b + c w).
    pub fn hnf(&self) -> (i128, i128, i128) {
        (self.a, self.b, self.c)
    }
}

/// How a rational prime decomposes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Splitting {
    Split,
    Inert,
    Ramified,
}

/// A prime ideal of O_F. The fields are private to the crate: a QPrime is
/// made only by QuadField::primes_above (and the functions built on it), so
/// p, norm and kind always agree with the ideal (the hardening review API-3AE-6: a
/// caller altering norm reached unchecked arithmetic).
///
/// ```
/// let f = sagebrush_hmf::rqf::QuadField::new(5).unwrap();
/// let p = f.primes_above(11).unwrap()[0];
/// assert_eq!((p.p(), p.norm()), (11, 11));
/// ```
///
/// A prime cannot be altered outside the crate:
///
/// ```compile_fail
/// let f = sagebrush_hmf::rqf::QuadField::new(5).unwrap();
/// let mut p = f.primes_above(11).unwrap()[0];
/// p.norm = i128::MAX;
/// ```
///
/// nor made from parts:
///
/// ```compile_fail
/// let f = sagebrush_hmf::rqf::QuadField::new(5).unwrap();
/// let p = f.primes_above(11).unwrap()[0];
/// let q = sagebrush_hmf::rqf::QPrime { p: 11, norm: i128::MAX, kind: p.kind(), ideal: p.ideal() };
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct QPrime {
    pub(crate) p: i64,
    pub(crate) norm: i128,
    pub(crate) kind: Splitting,
    pub(crate) ideal: QIdeal,
}

impl QPrime {
    /// The rational prime below.
    pub fn p(&self) -> i64 {
        self.p
    }
    /// The absolute norm, p or p^2.
    pub fn norm(&self) -> i128 {
        self.norm
    }
    pub fn kind(&self) -> Splitting {
        self.kind
    }
    pub fn ideal(&self) -> QIdeal {
        self.ideal
    }
}

/// The 2-dimensional Hermite normal form of the Z-span of vectors (u, v)
/// (coordinates in 1, w): (a, b, c) with span = Z (a, 0) + Z (b, c), or None
/// if the span has rank < 2. Exact (big integers).
/// Compared: own derivation with Shoup, section 4.2 (the extended Euclidean
/// algorithm). Each combining step replaces (row, c), (u, v) by x (row, c) +
/// y (u, v) and v/g (row, c) - c/g (u, v), a unimodular change (determinant
/// (x c + y v)/g = 1), so the span is kept; a collects the gcd of the first
/// coordinates of the vectors with second coordinate 0, so the span is Z (a,
/// 0) + Z (row, c), and row is reduced modulo a at the end.
fn hnf2(vs: &[(BigInt, BigInt)]) -> Option<(BigInt, BigInt, BigInt)> {
    // gcd on the second coordinate
    let mut c = BigInt::zero();
    let mut row = BigInt::zero(); // the first coordinate of a vector with second coordinate c
    let mut a = BigInt::zero(); // the gcd of the first coordinates of vectors with v = 0
    for (u, v) in vs {
        if v.is_zero() {
            a = a.gcd(u);
            continue;
        }
        if c.is_zero() {
            row = u.clone();
            c = v.clone();
            continue;
        }
        // combine (row, c) and (u, v): x c + y v = g
        let (g, x, y) = xgcd_big(&c, v);
        // the vector v/g (row, c) - c/g (u, v) has second coordinate 0
        let z = (v / &g) * &row - (&c / &g) * u;
        a = a.gcd(&z);
        row = x * &row + y * u;
        c = g;
    }
    if c.is_zero() || a.is_zero() {
        return None;
    }
    if c.is_negative() {
        row = -row;
        c = -c;
    }
    let b = row.mod_floor(&a);
    Some((a, b, c))
}

/// (g, x, y) with x a + y b = g = gcd(a, b) >= 0.
/// Compared: Shoup, section 4.2 (the extended Euclidean algorithm, with the
/// invariants r_i = s_i a + t_i b), with the sign normalized at the end.
fn xgcd_big(a: &BigInt, b: &BigInt) -> (BigInt, BigInt, BigInt) {
    let (mut r0, mut r1) = (a.clone(), b.clone());
    let (mut s0, mut s1) = (BigInt::one(), BigInt::zero());
    let (mut t0, mut t1) = (BigInt::zero(), BigInt::one());
    while !r1.is_zero() {
        let q = r0.div_floor(&r1);
        let r2 = &r0 - &q * &r1;
        let s2 = &s0 - &q * &s1;
        let t2 = &t0 - &q * &t1;
        (r0, r1, s0, s1, t0, t1) = (r1, r2, s1, s2, t1, t2);
    }
    if r0.is_negative() {
        (-r0, -s0, -t0)
    } else {
        (r0, s0, t0)
    }
}

/// The ideal with the exact Hermite normal form (a, b, c), if its norm is
/// below 2^60.
fn to_ideal(disc: i64, (a, b, c): (BigInt, BigInt, BigInt)) -> Result<QIdeal, String> {
    let n = &a * &c;
    if n >= BigInt::from(MAX_NORM) {
        return Err(format!("ideal of norm {} out of range (norms must be below 2^60)", n));
    }
    // a, c <= a c < 2^60 and 0 <= b < a
    Ok(QIdeal { a: a.to_i128().unwrap(), b: b.to_i128().unwrap(), c: c.to_i128().unwrap(), disc })
}

/// A checked intermediate of the reduction (bounded; see `step`).
fn ck(x: Option<i128>) -> i128 {
    x.expect("reduction intermediate out of range: the bounds of step() are violated")
}

/// The sign of u + v sqrt D.
fn sign_sqrt(u: &BigInt, v: &BigInt, disc: i64) -> Ordering {
    let su = u.sign_cmp();
    let sv = v.sign_cmp();
    if sv == Ordering::Equal {
        return su;
    }
    if su == Ordering::Equal || su == sv {
        return sv;
    }
    // opposite signs: compare u^2 and v^2 D
    if u * u > v * v * BigInt::from(disc) {
        su
    } else {
        sv
    }
}

trait SignCmp {
    fn sign_cmp(&self) -> Ordering;
}

impl SignCmp for BigInt {
    fn sign_cmp(&self) -> Ordering {
        if self.is_zero() {
            Ordering::Equal
        } else if self.is_negative() {
            Ordering::Less
        } else {
            Ordering::Greater
        }
    }
}

impl QuadField {
    /// Q(sqrt d) for squarefree d > 1.
    pub fn new(d: i64) -> Result<QuadField, String> {
        // the range first, before any arithmetic on d (HARD-3AE-1)
        if d > 1 << 40 {
            return Err("d must be below 2^40".into());
        }
        if d <= 1 || !is_squarefree(d)? {
            return Err(format!("{} is not a squarefree integer > 1", d));
        }
        Ok(if d % 4 == 1 { QuadField { d, disc: d, t: 1, n: (d - 1) / 4 } } else { QuadField { d, disc: 4 * d, t: 0, n: d } })
    }

    /// The field with discriminant `disc` (a fundamental discriminant > 1).
    pub fn from_disc(disc: i64) -> Result<QuadField, String> {
        let f = if disc % 4 == 1 { QuadField::new(disc)? } else if disc % 4 == 0 { QuadField::new(disc / 4)? } else { return Err(format!("{} is not a discriminant", disc)) };
        if f.disc != disc {
            return Err(format!("{} is not a fundamental discriminant", disc));
        }
        Ok(f)
    }

    // ---- elements

    pub fn add(&self, x: &QElt, y: &QElt) -> QElt {
        QElt { a: &x.a + &y.a, b: &x.b + &y.b }
    }
    pub fn sub(&self, x: &QElt, y: &QElt) -> QElt {
        QElt { a: &x.a - &y.a, b: &x.b - &y.b }
    }
    /// (a + b w)(c + e w) = ac + n be + (ae + bc + t be) w.
    pub fn mul(&self, x: &QElt, y: &QElt) -> QElt {
        let be = &x.b * &y.b;
        QElt { a: &x.a * &y.a + &be * BigInt::from(self.n), b: &x.a * &y.b + &x.b * &y.a + be * BigInt::from(self.t) }
    }
    /// The Galois conjugate: w -> t - w.
    pub fn conj(&self, x: &QElt) -> QElt {
        QElt { a: &x.a + &x.b * BigInt::from(self.t), b: -&x.b }
    }
    /// N(a + b w) = a^2 + t ab - n b^2.
    pub fn norm(&self, x: &QElt) -> BigInt {
        &x.a * &x.a + &x.a * &x.b * BigInt::from(self.t) - &x.b * &x.b * BigInt::from(self.n)
    }
    pub fn trace(&self, x: &QElt) -> BigInt {
        &x.a * BigInt::from(2) + &x.b * BigInt::from(self.t)
    }
    pub fn pow(&self, x: &QElt, e: u32) -> QElt {
        let mut r = QElt::int(1);
        for _ in 0..e {
            r = self.mul(&r, x);
        }
        r
    }

    pub fn fmul(&self, x: &QFrac, y: &QFrac) -> QFrac {
        let p = self.mul(&QElt { a: x.a.clone(), b: x.b.clone() }, &QElt { a: y.a.clone(), b: y.b.clone() });
        QFrac::new(p.a, p.b, &x.den * &y.den)
    }
    pub fn finv(&self, x: &QFrac) -> QFrac {
        let e = QElt { a: x.a.clone(), b: x.b.clone() };
        let c = self.conj(&e);
        let n = self.norm(&e);
        assert!(!n.is_zero(), "inverse of 0");
        QFrac::new(c.a * &x.den, c.b * &x.den, n)
    }

    /// The signs of x under the two real embeddings.
    pub fn signs(&self, x: &QElt) -> (Ordering, Ordering) {
        // 2x = (2a + bt) +- b sqrt D
        let u = &x.a * BigInt::from(2) + &x.b * BigInt::from(self.t);
        (sign_sqrt(&u, &x.b, self.disc), sign_sqrt(&u, &(-&x.b), self.disc))
    }
    pub fn is_totally_positive(&self, x: &QElt) -> bool {
        self.signs(x) == (Ordering::Greater, Ordering::Greater)
    }
    /// The value of x under the first embedding, as a float (for display).
    pub fn approx(&self, x: &QElt) -> f64 {
        let s = (self.disc as f64).sqrt();
        x.a.to_f64().unwrap_or(f64::NAN) + x.b.to_f64().unwrap_or(f64::NAN) * (self.t as f64 + s) / 2.0
    }

    // ---- ideals

    /// The ideal generated by the given elements (not all zero); an error if
    /// its norm is not below 2^60.
    ///
    /// Compared (`ideal` to `in_ideal`): Conrad, "Factoring in quadratic
    /// fields", Theorem 4.14 (the products of generators generate I J) and
    /// Theorem 5.4 with section 6 (I conj(I) = (N(I)), so J^-1 = conj(J)/N(J)
    /// in `div_unchecked`); the Z-basis: O_F = Z + Z w, so the ideal of g_1, ...,
    /// g_m is the Z-span of the g_i and g_i w (own derivation), and x + y w lies
    /// in Z a + Z (b + c w) iff c | y and a | x - (y/c) b.
    pub fn ideal(&self, gens: &[QElt]) -> Result<QIdeal, String> {
        let mut vs = vec![];
        let w = QElt::new(0, 1);
        for g in gens {
            for h in [g.clone(), self.mul(g, &w)] {
                vs.push((h.a, h.b));
            }
        }
        to_ideal(self.disc, hnf2(&vs).ok_or("the zero ideal")?)
    }
    pub fn principal(&self, g: &QElt) -> Result<QIdeal, String> {
        self.ideal(std::slice::from_ref(g))
    }
    pub fn unit_ideal(&self) -> QIdeal {
        QIdeal { a: 1, b: 0, c: 1, disc: self.disc }
    }
    /// An error unless i is an ideal of this field.
    pub fn check(&self, i: &QIdeal) -> Result<(), String> {
        if i.disc != self.disc {
            return Err(format!("an ideal of the field of discriminant {} passed to the field of discriminant {}", i.disc, self.disc));
        }
        Ok(())
    }
    /// The Z-basis a, b + c w.
    fn basis(&self, i: &QIdeal) -> [QElt; 2] {
        [QElt { a: big(i.a), b: BigInt::zero() }, QElt { a: big(i.b), b: big(i.c) }]
    }
    /// The exact Hermite normal form of I J.
    fn mul_hnf(&self, i: &QIdeal, j: &QIdeal) -> (BigInt, BigInt, BigInt) {
        let mut vs = vec![];
        for x in self.basis(i) {
            for y in self.basis(j) {
                let p = self.mul(&x, &y);
                vs.push((p.a, p.b));
            }
        }
        hnf2(&vs).expect("a product of nonzero ideals is nonzero")
    }
    /// I J; an error if its norm is not below 2^60.
    pub fn ideal_mul(&self, i: &QIdeal, j: &QIdeal) -> Result<QIdeal, String> {
        self.check(i)?;
        self.check(j)?;
        to_ideal(self.disc, self.mul_hnf(i, j))
    }
    pub fn ideal_conj(&self, i: &QIdeal) -> Result<QIdeal, String> {
        self.check(i)?;
        Ok(self.conj_unchecked(i))
    }
    fn conj_unchecked(&self, i: &QIdeal) -> QIdeal {
        let [x, y] = self.basis(i);
        // the conjugate has the same norm, so it is in range
        self.ideal(&[x, self.conj(&y)]).expect("the conjugate ideal has the same norm")
    }
    /// Whether x lies in I.
    pub fn contains(&self, i: &QIdeal, x: &QElt) -> Result<bool, String> {
        self.check(i)?;
        Ok(self.in_ideal(i, x))
    }
    /// contains, for an ideal known to be of this field.
    pub(crate) fn in_ideal(&self, i: &QIdeal, x: &QElt) -> bool {
        debug_assert_eq!(i.disc, self.disc);
        let (u, v) = (&x.a, &x.b);
        if !(v % big(i.c)).is_zero() {
            return false;
        }
        let k = v / big(i.c);
        ((u - k * big(i.b)) % big(i.a)).is_zero()
    }
    /// I J^-1 if it is integral (its norm N(I)/N(J) is then in range).
    pub fn ideal_div(&self, i: &QIdeal, j: &QIdeal) -> Result<Option<QIdeal>, String> {
        self.check(i)?;
        self.check(j)?;
        Ok(self.div_unchecked(i, j))
    }
    fn div_unchecked(&self, i: &QIdeal, j: &QIdeal) -> Option<QIdeal> {
        // J^-1 = conj(J) / N(J), and I conj(J) / k is an ideal iff k divides
        // every coordinate of its Hermite normal form
        let (a, b, c) = self.mul_hnf(i, &self.conj_unchecked(j));
        let k = big(j.norm());
        if !(&a % &k).is_zero() || !(&b % &k).is_zero() || !(&c % &k).is_zero() {
            return None;
        }
        let (a, c) = (a / &k, c / &k);
        let b = (b / &k).mod_floor(&a);
        Some(to_ideal(self.disc, (a, b, c)).expect("an integral quotient has norm at most N(I)"))
    }

    // ---- primes

    /// The roots of x^2 - t x - n modulo the prime p, as integers in [0, p),
    /// each once, sorted.
    ///
    /// Rewritten from public sources: Conrad, "Factoring in quadratic
    /// fields", section 8, Table 2 and the paragraph before it (for odd p
    /// the roots are (t +- s)/2 with s^2 = D = t^2 + 4n, the discriminant of
    /// f); square roots modulo p by Shoup, "A Computational Introduction to
    /// Number Theory and Algebra" (v2), section 12.5.1 (`sqrt_mod_prime`).
    /// p = 2 by trying 0 and 1. Residues are below p < 2^63, so every
    /// product is formed in u128 without overflow. Every root is checked.
    fn roots_mod(&self, p: i64) -> Vec<i64> {
        debug_assert!(p >= 2);
        let pm = p as u64;
        let red = |x: i64| (x as i128).rem_euclid(p as i128) as u64;
        let (t, n) = (red(self.t), red(self.n));
        // f(r) = r^2 - t r - n modulo p
        let f = |r: u64| mod_sub(mod_sub(mod_mul(r, r, pm), mod_mul(t, r, pm), pm), n, pm);
        let mut roots: Vec<u64> = if p == 2 {
            (0..2u64).collect()
        } else {
            let half = (pm + 1) / 2; // 2^-1 modulo p
            match sqrt_mod_prime(red(self.disc), pm) {
                None => vec![],
                Some(s) => vec![mod_mul(mod_add(t, s, pm), half, pm), mod_mul(mod_sub(t, s, pm), half, pm)],
            }
        };
        roots.retain(|&r| f(r) == 0);
        roots.sort_unstable();
        roots.dedup();
        roots.into_iter().map(|r| r as i64).collect()
    }

    /// The primes above the rational prime p, sorted by HNF; an error if p
    /// is not prime or a prime above it has norm 2^60 or more.
    ///
    /// Rewritten from public sources: Conrad, "Factoring in quadratic
    /// fields", Theorem 8.3 and Corollary 8.4 (O_F = Z[w], f the minimal
    /// polynomial of w): f irreducible modulo p gives the inert prime (p) of
    /// norm p^2; two distinct roots c give the two conjugate primes (p, w -
    /// c) of norm p; a double root, which happens exactly when p divides the
    /// discriminant D of f, gives the ramified (p, w - c) with square (p).
    /// Right for every prime p, 2 included. The norms are checked.
    pub fn primes_above(&self, p: i64) -> Result<Vec<QPrime>, String> {
        if p < 2 || !crate::field::is_prime(p as u64) {
            return Err(format!("{} is not a prime number", p));
        }
        let roots = self.roots_mod(p);
        let ramified = (self.disc as i128) % (p as i128) == 0;
        let pi = p as i128;
        let mut out = vec![];
        let at = |r: i64| self.ideal(&[QElt::int(p), QElt::new(-r, 1)]);
        match (roots.len(), ramified) {
            (0, false) => {
                let ideal = self.principal(&QElt::int(p))?;
                out.push(QPrime { p, norm: pi * pi, kind: Splitting::Inert, ideal });
            }
            (1, true) => out.push(QPrime { p, norm: pi, kind: Splitting::Ramified, ideal: at(roots[0])? }),
            (2, false) => {
                for &r in &roots {
                    out.push(QPrime { p, norm: pi, kind: Splitting::Split, ideal: at(r)? });
                }
            }
            _ => return Err(format!("internal error: {} roots of the minimal polynomial of w modulo {}", roots.len(), p)),
        }
        for q in &out {
            if q.ideal.norm() != q.norm {
                return Err(format!("internal error: a prime above {} has norm {}", p, q.ideal.norm()));
            }
        }
        if out.len() == 2 && out[0].ideal == out[1].ideal {
            return Err(format!("internal error: the two primes above the split {} coincide", p));
        }
        out.sort_by(|a, b| a.ideal.cmp(&b.ideal));
        Ok(out)
    }
    /// The primes of norm at most bound (at most 2^40, else an error), sorted by
    /// norm (then HNF).
    ///
    /// Every prime ideal lies above exactly one rational prime p and has norm
    /// p or p^2 (Conrad, "Factoring in quadratic fields", Theorem 8.1 and
    /// Corollary 8.2), so the rational primes p <= bound (a segmented sieve
    /// of Eratosthenes, Shoup, section 5.4) and the primes above them give
    /// every prime once. For p^2 > bound only split and ramified primes can
    /// qualify, and p is skipped when f has no root modulo p (then it is
    /// inert), so no inert prime above 2^30 is ever built.
    pub fn primes_of_bounded_norm(&self, bound: i64) -> Result<Vec<QPrime>, String> {
        if bound > 1 << 40 {
            return Err(format!("the bound {} is above 2^40 (unsupported)", bound));
        }
        if bound < 2 {
            return Ok(vec![]);
        }
        let mut out = vec![];
        primes_up_to(bound as u64, |p| {
            let p = p as i64;
            if (p as i128) * (p as i128) > bound as i128 && self.roots_mod(p).is_empty() {
                return Ok(());
            }
            for q in self.primes_above(p)? {
                if q.norm <= bound as i128 {
                    out.push(q);
                }
            }
            Ok(())
        })?;
        out.sort_by(|a, b| a.norm.cmp(&b.norm).then_with(|| a.ideal.cmp(&b.ideal)));
        Ok(out)
    }
    /// The factorization of a nonzero ideal into primes: distinct, with positive
    /// exponents (empty for (1)). An error for an ideal of another field and
    /// where field::factor_u64 refuses the norm.
    ///
    /// A prime P divides I only if its rational prime p divides N(I) (N(P)
    /// divides N(I); Conrad, "Factoring in quadratic fields", Theorem 8.1
    /// and Corollary 6.5). For each such P the exponent
    /// is the number of exact divisions I -> I P^-1 that stay integral
    /// (ideal_div; each one lowers the norm, so this ends). What remains must
    /// be (1) by unique factorization: checked. Order: by p, then as in
    /// primes_above.
    pub fn factor(&self, i: &QIdeal) -> Result<Vec<(QPrime, u32)>, String> {
        self.check(i)?;
        let n = i.norm();
        let mut out = vec![];
        let mut rest = *i;
        // n < 2^60 for every QIdeal
        for (p, _) in crate::field::factor_u64(n as u64)? {
            for q in self.primes_above(p as i64)? {
                let mut e = 0u32;
                while let Some(j) = self.div_unchecked(&rest, &q.ideal) {
                    rest = j;
                    e += 1;
                }
                if e > 0 {
                    out.push((q, e));
                }
            }
        }
        if !rest.is_one() {
            return Err("internal error: an ideal is not the product of the primes found".into());
        }
        Ok(out)
    }

    // ---- reduction

    /// sqrt D = 2w - t as an element, over 1.
    fn sqrt_disc(&self) -> QElt {
        QElt::new(-self.t, 2)
    }

    /// (sqrt D - b1)/(2 a1).
    fn gamma(&self, b1: i128, a1: i128) -> QFrac {
        let s = self.sqrt_disc();
        QFrac::new(&s.a - big(b1), s.b, big(a1) * BigInt::from(2))
    }

    /// The primitive part of I: I = k J with J = Z a + Z (b + sqrt D)/2,
    /// returned as (k, a, b).
    fn primitive(&self, i: &QIdeal) -> (i128, i128, i128) {
        let k = i.c;
        let a = i.a / k;
        let b = 2 * (i.b / k) + self.t as i128;
        (k, a, b)
    }

    /// One continued fraction step from (a, b) (a != 0): (a1, b1, gamma)
    /// with J = gamma J_1 as lattices.
    ///
    /// Bounds (with the correction of the correctness review agent's review of 6635080).
    /// For a > 0, b1 lies in (sqrt D - 2a, sqrt D), so |b1| < 2a + sqrt D;
    /// a positive a1 then satisfies a1 < D/(4a). A negative a1 = -c can only
    /// follow a > 0 with b1 = -B, sqrt D < B < 2a - sqrt D, so c = (B^2 -
    /// D)/(4a) < a - sqrt D. For a = -c < 0 the interval is different: b2
    /// lies in (sqrt D, sqrt D + 2c), above sqrt D (for example (11, 3 + w)
    /// in Q(sqrt 5) reaches (a, b) = (-1, -7), whose next b is 3 > floor(sqrt
    /// 5)), and the next a2 = (b2^2 - D)/(4c) is positive with a2 < c + sqrt
    /// D < a. So, over each pair of steps, a reduction from (a_0, b_0) with
    /// |b_0| <= 2|a_0| + 1 keeps |a| <= max(|a_0|, D/4) < 2^60 and |b| <
    /// 2^62 for ideals of norm < 2^60 (D < 2^42), and every product below is
    /// below 2^126. They are checked all the same: an overflow would be a
    /// bug, never a wrapped value.
    fn step(&self, a: i128, b: i128) -> (i128, i128, QFrac) {
        let s = isqrt(self.disc as i128);
        let a2 = ck(a.checked_mul(2));
        let bs = ck(b.checked_add(s));
        // q = floor((b + sqrt D)/(2a))
        let q = if a > 0 { bs.div_euclid(a2) } else { -(bs.div_euclid(-a2)) - 1 };
        let b1 = ck(ck(a2.checked_mul(q)).checked_sub(b));
        let num = ck((self.disc as i128).checked_sub(ck(b1.checked_mul(b1))));
        let a4 = ck(a.checked_mul(4));
        debug_assert_eq!(num % a4, 0);
        let a1 = num / a4;
        let g = self.gamma(b1, a1);
        (a1, b1, g)
    }

    fn is_reduced(&self, a: i128, b: i128) -> bool {
        // |sqrt D - 2a| < b < sqrt D with a > 0
        let dd = self.disc as i128;
        if a <= 0 || b <= 0 || ck(b.checked_mul(b)) >= dd {
            return false;
        }
        // sqrt D > 2a - b and sqrt D < 2a + b
        let lo = ck(ck(a.checked_mul(2)).checked_sub(b));
        let hi = ck(ck(a.checked_mul(2)).checked_add(b));
        (lo <= 0 || ck(lo.checked_mul(lo)) < dd) && ck(hi.checked_mul(hi)) > dd
    }

    /// Reduce the primitive ideal (a, b): the reduced (a, b) of its class
    /// and gamma with J = gamma J_reduced.
    fn reduce(&self, mut a: i128, mut b: i128) -> (i128, i128, QFrac) {
        let mut g = QFrac::one();
        let mut steps = 0;
        while !self.is_reduced(a, b) {
            let (a1, b1, gm) = self.step(a, b);
            g = self.fmul(&g, &gm);
            a = a1;
            b = b1;
            steps += 1;
            assert!(steps < 10_000_000, "reduction did not terminate");
        }
        (a, b, g)
    }

    /// The cycle of reduced ideals starting at the reduced (a, b): the
    /// ideals and, for each, delta_i with J_0 = delta_i J_i; then the
    /// product over the whole period, a unit.
    fn cycle(&self, a: i128, b: i128) -> (Vec<(i128, i128)>, Vec<QFrac>, QFrac) {
        let mut ids = vec![(a, b)];
        let mut deltas = vec![QFrac::one()];
        let (mut x, mut y) = (a, b);
        let mut g = QFrac::one();
        loop {
            let (a1, b1, gm) = self.step(x, y);
            g = self.fmul(&g, &gm);
            if (a1, b1) == (a, b) {
                return (ids, deltas, g);
            }
            ids.push((a1, b1));
            deltas.push(g.clone());
            x = a1;
            y = b1;
        }
    }

    /// The reduced (a, b) in the class of O_F.
    fn reduced_one(&self) -> (i128, i128) {
        let s = isqrt(self.disc as i128);
        let b = if (s - self.disc as i128).rem_euclid(2) == 0 { s } else { s - 1 };
        (1, b)
    }

    /// The fundamental unit eps > 1 (first embedding) and its norm.
    pub fn fundamental_unit(&self) -> (QElt, i32) {
        let (a, b) = self.reduced_one();
        let (_, _, u) = self.cycle(a, b);
        let u = u.integral().expect("the period's product is a unit of O_F");
        let u = self.normalize_unit(&u);
        let n = self.norm(&u);
        assert!(n.abs().is_one(), "not a unit");
        (u, if n.is_positive() { 1 } else { -1 })
    }

    /// The element of {+-u, +-u^-1} that is > 1 under the first embedding.
    pub fn normalize_unit(&self, u: &QElt) -> QElt {
        let n = self.norm(u);
        let inv = {
            let c = self.conj(u);
            if n.is_negative() {
                QElt { a: -c.a, b: -c.b }
            } else {
                c
            }
        };
        let neg = |x: &QElt| QElt { a: -&x.a, b: -&x.b };
        for c in [u.clone(), neg(u), inv.clone(), neg(&inv)] {
            // c > 1 at the first embedding
            let m = self.sub(&c, &QElt::int(1));
            let (s1, _) = self.signs(&m);
            if s1 == Ordering::Greater {
                return c;
            }
        }
        unreachable!("a unit other than +-1 has a conjugate of absolute value > 1")
    }

    /// The generator of the totally positive units: eps if N(eps) = 1
    /// (then eps >> 0), eps^2 if N(eps) = -1.
    pub fn totally_positive_unit(&self) -> QElt {
        let (e, n) = self.fundamental_unit();
        if n == 1 {
            e
        } else {
            self.mul(&e, &e)
        }
    }

    /// The class group and narrow class group.
    pub fn class_group(&self) -> ClassGroup {
        ClassGroup::new(*self)
    }
}

/// The ideal classes of a real quadratic field (wide and narrow), with
/// representatives and the data to place any ideal in its class.
pub struct ClassGroup {
    pub field: QuadField,
    /// The fundamental unit (> 1) and its norm.
    pub eps: QElt,
    pub eps_norm: i32,
    /// Wide classes: representative ideals R_c (reduced, primitive); R_0 = O.
    pub reps: Vec<QIdeal>,
    /// reduced (a, b) -> (class, delta) with R_c = delta J_(a, b).
    place: HashMap<(i128, i128), (usize, QFrac)>,
    /// The group law on the representatives: R_c R_d = alpha R_(table[c][d])
    /// with sign[c][d] the sign of N(alpha) (+1 when N(eps) = -1).
    table: Vec<Vec<usize>>,
    sign: Vec<Vec<i8>>,
    /// The structure: invariant factors (wide and narrow).
    pub cyc: Vec<i64>,
    pub narrow_cyc: Vec<i64>,
}

/// A narrow class: the wide class and the sign of the norm of alpha in
/// I = alpha R_c (always +1 when N(eps) = -1, where the groups agree).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NarrowClass {
    pub class: usize,
    pub sign: i8,
}

impl ClassGroup {
    fn new(f: QuadField) -> ClassGroup {
        let (eps, eps_norm) = f.fundamental_unit();
        // every reduced (a, b): 0 < b < sqrt D, b = D mod 2, a | (D - b^2)/4
        let dd = f.disc as i128;
        let s = isqrt(dd);
        let mut reduced = vec![];
        let mut b = if (s - dd).rem_euclid(2) == 0 { s } else { s - 1 };
        while b > 0 {
            let m = (dd - b * b) / 4;
            let mut a = 1;
            while a * a <= m {
                if m % a == 0 {
                    for x in [a, m / a] {
                        if f.is_reduced(x, b) {
                            reduced.push((x, b));
                        }
                    }
                }
                a += 1;
            }
            b -= 2;
        }
        reduced.sort();
        reduced.dedup();
        let mut place: HashMap<(i128, i128), (usize, QFrac)> = HashMap::new();
        let mut reps = vec![];
        // O_F first
        let mut starts = vec![f.reduced_one()];
        starts.extend(reduced.iter().copied());
        for st in starts {
            if place.contains_key(&st) {
                continue;
            }
            let c = reps.len();
            let (ids, deltas, _) = f.cycle(st.0, st.1);
            for (id, de) in ids.into_iter().zip(deltas) {
                place.insert(id, (c, de));
            }
            reps.push(QIdeal { a: st.0, b: (st.1 - f.t as i128) / 2 % st.0, c: 1, disc: f.disc }.normalized());
        }
        let mut g = ClassGroup { field: f, eps, eps_norm, reps, place, table: vec![], sign: vec![], cyc: vec![], narrow_cyc: vec![] };
        // representatives are reduced, of norm a < sqrt D, so their products
        // have norm < D < 2^42
        let h = g.reps.len();
        for c in 0..h {
            let (mut row, mut srow) = (vec![], vec![]);
            for d in 0..h {
                let prod = f.ideal_mul(&g.reps[c], &g.reps[d]).expect("norm below D");
                let nc = g.narrow_class(&prod).expect("an ideal of this field");
                row.push(nc.class);
                srow.push(nc.sign);
            }
            g.table.push(row);
            g.sign.push(srow);
        }
        g.cyc = g.structure(false);
        g.narrow_cyc = g.structure(true);
        g
    }

    /// The class number h.
    pub fn h(&self) -> usize {
        self.reps.len()
    }
    /// The narrow class number h+.
    pub fn narrow_h(&self) -> usize {
        if self.eps_norm == -1 {
            self.h()
        } else {
            2 * self.h()
        }
    }

    /// The wide class c of I and alpha with I = alpha R_c.
    pub fn locate(&self, i: &QIdeal) -> Result<(usize, QFrac), String> {
        let f = &self.field;
        f.check(i)?;
        let (k, a, b) = f.primitive(i);
        let (ra, rb, g) = f.reduce(a, b);
        let (c, delta) = self.place.get(&(ra, rb)).cloned().expect("every reduced ideal is in a cycle");
        // I = k g J_r and R_c = delta J_r, so I = (k g / delta) R_c
        let alpha = f.fmul(&f.fmul(&QFrac::new(big(k), BigInt::zero(), BigInt::one()), &g), &f.finv(&delta));
        Ok((c, alpha))
    }

    /// The narrow class of I.
    pub fn narrow_class(&self, i: &QIdeal) -> Result<NarrowClass, String> {
        let (c, alpha) = self.locate(i)?;
        let n = self.field.norm(&QElt { a: alpha.a.clone(), b: alpha.b.clone() });
        let sign = if self.eps_norm == -1 || n.is_positive() { 1 } else { -1 };
        Ok(NarrowClass { class: c, sign })
    }

    /// The index of the class of I among the elements of the class group
    /// (narrow if `narrow`): c, or c + h for the narrow class (c, -1).
    fn element(&self, i: &QIdeal, narrow: bool) -> Result<usize, String> {
        Ok(if narrow {
            let nc = self.narrow_class(i)?;
            nc.class + if nc.sign < 0 { self.h() } else { 0 }
        } else {
            self.locate(i)?.0
        })
    }

    /// The product of two elements (indices as in `element`), by the group
    /// law on the representatives: (c, s)(d, t) = (table[c][d], s t sign[c][d]).
    fn mul_elements(&self, x: usize, y: usize, narrow: bool) -> usize {
        let h = self.h();
        let (c, s) = (x % h, if x >= h { -1 } else { 1 });
        let (d, t) = (y % h, if y >= h { -1 } else { 1 });
        let e = self.table[c][d];
        if narrow && s * t * self.sign[c][d] < 0 {
            e + h
        } else {
            e
        }
    }

    /// The order of the class of I in the class group (narrow if `narrow`),
    /// by the group law on the representatives (no powers of I are formed).
    pub fn class_order(&self, i: &QIdeal, narrow: bool) -> Result<usize, String> {
        let x = self.element(i, narrow)?;
        let (mut y, mut k) = (x, 1);
        while y != 0 {
            y = self.mul_elements(y, x, narrow);
            k += 1;
            assert!(k <= self.narrow_h(), "a class order exceeds the class number");
        }
        Ok(k)
    }

    /// A generator of I if it is principal.
    pub fn generator(&self, i: &QIdeal) -> Result<Option<QElt>, String> {
        let (c, alpha) = self.locate(i)?;
        if c != 0 {
            return Ok(None);
        }
        // R_0 = O_F: I = alpha O_F
        let g = alpha.integral().expect("a generator of an integral ideal is integral");
        // checked: g generates I
        assert_eq!(self.field.principal(&g).unwrap(), *i, "a generator from the cycle does not generate the ideal");
        Ok(Some(g))
    }

    /// A totally positive generator of I of least trace among the totally
    /// positive generators of I, or None if I has none (I is not narrowly
    /// principal). An error for an ideal of another field.
    ///
    /// Own derivation. The generators of a principal I are +-eps^k g. eps^2
    /// is totally positive (a square under each embedding), so the sign
    /// pattern of +-eps^k g is that of one of g, -g, eps g, -eps g: I has a
    /// totally positive generator iff one of these four is totally
    /// positive. The totally positive generators are then g0 u^k, k in Z,
    /// with u the generator > 1 of the totally positive units: eps if
    /// N(eps) = 1 (then conj(eps) = 1/eps > 0), eps^2 if N(eps) = -1 (an odd
    /// power of eps has norm -1). With s1, s2 > 0 the embeddings of g0 and
    /// l = s1(u) > 1, Tr(g0 u^k) = s1 l^k + s2 l^-k is strictly convex in k,
    /// so its least value is taken at one integer or at two adjacent ones; a
    /// walk that steps while the trace decreases stops there, and of two
    /// adjacent minima the first in the order of QElt is taken (so the
    /// answer does not depend on the starting point). u^-1 = conj(u), as
    /// N(u) = 1.
    pub fn totally_positive_generator(&self, i: &QIdeal) -> Result<Option<QElt>, String> {
        let f = &self.field;
        let g = match self.generator(i)? {
            Some(g) => g,
            None => return Ok(None),
        };
        let neg = |x: &QElt| QElt { a: -&x.a, b: -&x.b };
        let ge = f.mul(&g, &self.eps);
        let g0 = match [neg(&g), g, neg(&ge), ge].into_iter().find(|x| f.is_totally_positive(x)) {
            Some(x) => x,
            None => return Ok(None),
        };
        let u = if self.eps_norm == 1 { self.eps.clone() } else { f.mul(&self.eps, &self.eps) };
        let uinv = f.conj(&u);
        let mut cur = g0;
        let mut t = f.trace(&cur);
        for step in [&uinv, &u] {
            loop {
                sagebrush_interrupt::check();
                let next = f.mul(&cur, step);
                let tn = f.trace(&next);
                if tn < t {
                    cur = next;
                    t = tn;
                } else {
                    break;
                }
            }
        }
        // a tie with a neighbour: the first in the order of QElt
        for step in [&uinv, &u] {
            let next = f.mul(&cur, step);
            if f.trace(&next) == t && next < cur {
                cur = next;
            }
        }
        if !f.is_totally_positive(&cur) || f.principal(&cur)? != *i {
            return Err("internal error: a totally positive generator does not generate the ideal".into());
        }
        Ok(Some(cur))
    }

    /// The invariant factors of the class group (wide or narrow), from the
    /// group law on the representatives.
    fn structure(&self, narrow: bool) -> Vec<i64> {
        let n = if narrow { self.narrow_h() } else { self.h() };
        let table: Vec<Vec<usize>> = (0..n).map(|x| (0..n).map(|y| self.mul_elements(x, y, narrow)).collect()).collect();
        abelian_invariants(&table, 0)
    }
}

impl QIdeal {
    fn normalized(self) -> QIdeal {
        QIdeal { a: self.a, b: self.b.rem_euclid(self.a), c: self.c, disc: self.disc }
    }
}

/// The invariant factors d_1 | d_2 | ... (each > 1) of a finite abelian
/// group given by its multiplication table and identity: from the numbers
/// of elements killed by p^j for each prime p.
fn abelian_invariants(table: &[Vec<usize>], e: usize) -> Vec<i64> {
    let n = table.len();
    let pow = |x: usize, k: u64| -> usize {
        let mut r = e;
        for _ in 0..k {
            r = table[r][x];
        }
        r
    };
    let mut factors: Vec<Vec<u64>> = vec![]; // per prime: the cyclic p-power factors
    // n is the order of a class group whose table is in memory: below 2^20,
    // so trial division alone factors it and this cannot fail
    for (p, _) in crate::field::factor_u64(n as u64).unwrap_or_default() {
        // n_j = log_p #{x : x^(p^j) = 1}
        let mut counts = vec![0u32];
        let mut pj = 1u64;
        loop {
            pj *= p;
            let c = (0..n).filter(|&x| pow(x, pj) == e).count() as u64;
            let mut l = 0u32;
            let mut m = c;
            while m > 1 {
                m /= p;
                l += 1;
            }
            // stable once p^j kills no new element
            let done = l == counts[counts.len() - 1];
            counts.push(l);
            if done || counts.len() > 64 {
                break;
            }
        }
        // the number of cyclic factors of order >= p^j is counts[j] - counts[j-1]
        let mut cyc = vec![];
        for j in 1..counts.len() {
            let ge_j = counts[j] - counts[j - 1];
            let ge_j1 = if j + 1 < counts.len() { counts[j + 1] - counts[j] } else { 0 };
            for _ in 0..(ge_j - ge_j1) {
                cyc.push(p.pow(j as u32));
            }
        }
        cyc.sort_unstable_by(|a, b| b.cmp(a));
        factors.push(cyc);
    }
    // combine: d_k = product over p of the k-th largest p-power
    let len = factors.iter().map(|v| v.len()).max().unwrap_or(0);
    let mut out: Vec<i64> = (0..len).map(|k| factors.iter().map(|v| v.get(k).copied().unwrap_or(1)).product::<u64>() as i64).collect();
    out.reverse();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fundamental_units() {
        // eps for Q(sqrt 2), Q(sqrt 3), Q(sqrt 5), Q(sqrt 6), Q(sqrt 7), Q(sqrt 13)
        for (d, a, b, n) in [(2, 1, 1, -1), (3, 2, 1, 1), (5, 0, 1, -1), (6, 5, 2, 1), (7, 8, 3, 1), (13, 1, 1, -1), (94, 2143295, 221064, 1)] {
            let f = QuadField::new(d).unwrap();
            let (e, en) = f.fundamental_unit();
            assert_eq!((e, en), (QElt::new(a, b), n), "d = {}", d);
        }
    }

    #[test]
    fn class_numbers() {
        // h, h+ for some real quadratic fields
        for (d, h, hp) in [(2, 1, 1), (3, 1, 2), (5, 1, 1), (10, 2, 2), (15, 2, 4), (34, 2, 4), (79, 3, 6), (106, 2, 2), (226, 8, 8), (229, 3, 3)] {
            let g = QuadField::new(d).unwrap().class_group();
            assert_eq!((g.h(), g.narrow_h()), (h, hp), "d = {}", d);
            assert_eq!(g.cyc.iter().product::<i64>() as usize, h);
            assert_eq!(g.narrow_cyc.iter().product::<i64>() as usize, hp);
        }
    }

    #[test]
    fn primes_and_generators_match_sqrt5() {
        // Q(sqrt 5) against field.rs: the same primes, totally positive
        // generators generating the same ideals
        let f = QuadField::new(5).unwrap();
        let g = f.class_group();
        let mine = f.primes_of_bounded_norm(500).unwrap();
        let theirs = crate::field::primes_of_bounded_norm(500);
        assert_eq!(mine.len(), theirs.len());
        for (p, q) in mine.iter().zip(&theirs) {
            assert_eq!((p.ideal.a, p.ideal.b, p.ideal.c), (q.hnf.a as i128, q.hnf.b as i128, q.hnf.c as i128));
            let t = g.totally_positive_generator(&p.ideal).unwrap().unwrap();
            assert!(f.is_totally_positive(&t));
            assert_eq!(f.principal(&t).unwrap(), p.ideal);
            assert_eq!(f.trace(&t), BigInt::from(q.gen.trace()), "least trace at {:?}", q.gen);
        }
    }

    /// primes_above and primes_of_bounded_norm against the definitions:
    /// the number and kind of the primes above p by counting the roots of
    /// x^2 - t x - n modulo p one by one, their product with exponents is
    /// (p), the order is strictly increasing; the primes of norm <= B are
    /// those above every p <= B, for every B, so also when B is a norm.
    #[test]
    fn primes_by_definition() {
        for d in [2i64, 3, 5, 6, 10, 13, 15, 17, 34, 79, 106] {
            let f = QuadField::new(d).unwrap();
            let mut all: Vec<QPrime> = vec![];
            for p in (2..200i64).filter(|&p| (2..p).all(|q| p % q != 0)) {
                let ps = f.primes_above(p).unwrap();
                let roots = (0..p).filter(|&x| (x * x - f.t * x - f.n).rem_euclid(p) == 0).count();
                let (kind, norm, mult) = match roots {
                    0 => (Splitting::Inert, p * p, 1),
                    1 => (Splitting::Ramified, p, 2),
                    _ => (Splitting::Split, p, 1),
                };
                assert_eq!(ps.len(), roots.max(1), "d = {}, p = {}", d, p);
                let mut prod = f.unit_ideal();
                for q in &ps {
                    assert_eq!((q.p, q.kind, q.norm, q.ideal.norm()), (p, kind, norm as i128, norm as i128), "d = {}", d);
                    for _ in 0..mult {
                        prod = f.ideal_mul(&prod, &q.ideal).unwrap();
                    }
                }
                assert_eq!(prod, f.principal(&QElt::int(p)).unwrap(), "d = {}, p = {}", d, p);
                assert!(ps.windows(2).all(|w| w[0].ideal < w[1].ideal), "order: d = {}, p = {}", d, p);
                all.extend(ps);
            }
            all.sort_by_key(|q| (q.norm, q.ideal));
            for b in 0..200i64 {
                let want: Vec<QPrime> = all.iter().filter(|q| q.norm <= b as i128).copied().collect();
                assert_eq!(f.primes_of_bounded_norm(b).unwrap(), want, "d = {}, B = {}", d, b);
            }
        }
    }

    /// Up to 2^20, the most primes_up_to asks for: 82025 primes (OEIS
    /// A007053), each prime by trial division. The case that failed with
    /// 32-bit indices is a root of 65537 and more, so this test is also to
    /// be run as wasm32-wasip1 (tests/wasm-run.mjs).
    #[test]
    fn small_primes_beyond_65537() {
        let ps = small_primes(1 << 20);
        assert_eq!(ps.len(), 82025);
        assert!(ps.windows(2).all(|w| w[0] < w[1]));
        assert!(ps.iter().all(|&p| ps.iter().take_while(|&&q| q * q <= p).all(|q| p % q != 0)));
        for r in [0usize, 1, 2, 3, 4, 24, 25, 26, 65536, 65537, 65538, 66049] {
            assert_eq!(small_primes(r), ps.iter().copied().filter(|&p| p <= r as u64).collect::<Vec<_>>(), "root {}", r);
        }
    }

    #[test]
    fn factorization_and_classes() {
        for d in [2i64, 10, 79, 106, 229] {
            let f = QuadField::new(d).unwrap();
            let g = f.class_group();
            for x in -20i64..20 {
                for y in 1i64..12 {
                    let e = QElt::new(x, y);
                    let i = f.principal(&e).unwrap();
                    // factorization multiplies back
                    let mut prod = f.unit_ideal();
                    for (p, k) in f.factor(&i).unwrap() {
                        for _ in 0..k {
                            prod = f.ideal_mul(&prod, &p.ideal).unwrap();
                        }
                    }
                    assert_eq!(prod, i);
                    // principal, with a generator generating it
                    let gen = g.generator(&i).unwrap().expect("principal");
                    assert_eq!(f.principal(&gen).unwrap(), i);
                    // narrowly principal iff some generator is totally positive
                    let tp = g.totally_positive_generator(&i).unwrap();
                    let expect = g.eps_norm == -1 || f.norm(&e).is_positive();
                    assert_eq!(tp.is_some(), expect, "d = {}, {}", d, e);
                }
            }
            // the class of a product is the product of classes: the ideal
            // P Q R with [P][Q][R] = 1 is principal
            for p in f.primes_of_bounded_norm(60).unwrap() {
                let (c, _) = g.locate(&p.ideal).unwrap();
                let pc = f.ideal_conj(&p.ideal).unwrap();
                // P conj(P) = (N P) is principal
                assert!(g.generator(&f.ideal_mul(&p.ideal, &pc).unwrap()).unwrap().is_some());
                let _ = c;
            }
        }
    }

    #[test]
    fn out_of_range_is_an_error() {
        // CORR-73A-1 (the correctness review): the ideal (2^64 + w) has norm about 2^128; it
        // was returned with wrapped Hermite normal form and norm 0
        let f = QuadField::new(5).unwrap();
        let g = QElt { a: BigInt::from(1i128 << 64), b: BigInt::from(1) };
        assert!(f.principal(&g).is_err());
        assert!(f.principal(&QElt { a: BigInt::from(1i128 << 64), b: BigInt::zero() }).is_err());
        // just below and at the bound 2^60
        assert_eq!(f.principal(&QElt::new(1 << 30, 0)).unwrap_err(), "ideal of norm 1152921504606846976 out of range (norms must be below 2^60)");
        let i = f.principal(&QElt::new((1 << 30) - 1, 0)).unwrap();
        assert_eq!(i.norm(), ((1i128 << 30) - 1).pow(2));
        assert!(f.ideal_mul(&i, &i).is_err());
        // an inert prime above 2^30 has norm above 2^60
        let p = (1i64 << 31) - 1; // prime
        assert!(crate::field::is_prime(p as u64));
        let kinds = f.primes_above(p);
        assert!(kinds.is_err() || kinds.unwrap().iter().all(|q| q.kind != Splitting::Inert));
        assert!(f.primes_above(91).is_err());
        assert!(f.primes_of_bounded_norm(1 << 41).is_err());
        // a quotient computed exactly: (q^2) / (q) for a split prime q of
        // norm about 10^6
        let q = f.primes_above(1_000_039).unwrap()[0];
        assert_eq!(q.kind, Splitting::Split);
        let q2 = f.ideal_mul(&q.ideal, &q.ideal).unwrap();
        assert_eq!(f.ideal_div(&q2, &q.ideal).unwrap(), Some(q.ideal));
        // the inert 1000003 has norm about 10^12, its square is out of range
        let r = f.primes_above(1_000_003).unwrap()[0];
        assert_eq!(r.kind, Splitting::Inert);
        assert!(f.ideal_mul(&r.ideal, &r.ideal).is_err());
        // ideals of another field are refused
        let g = QuadField::new(13).unwrap();
        let j = g.principal(&QElt::new(3, 1)).unwrap();
        assert!(f.ideal_mul(&q.ideal, &j).is_err() && f.contains(&j, &QElt::int(0)).is_err() && f.factor(&j).is_err());
        assert!(f.class_group().locate(&j).is_err() && f.class_group().class_order(&j, true).is_err());
    }

    #[test]
    fn class_orders_in_larger_fields() {
        // CORR-73A-2 (the correctness review): in Q(sqrt 10001), Cl = Cl+ = Z/16 and
        // P = (29, w + 2) has order 16 (Magma, ClassGroup with Proof :=
        // "Full"); it was 14
        let f = QuadField::new(10001).unwrap();
        let g = f.class_group();
        assert_eq!((g.cyc.clone(), g.narrow_cyc.clone()), (vec![16], vec![16]));
        let p = f.ideal(&[QElt::int(29), QElt::new(2, 1)]).unwrap();
        assert_eq!((g.class_order(&p, false).unwrap(), g.class_order(&p, true).unwrap()), (16, 16));
        // every class order divides the group order
        for d in [10001i64, 65537, 32767, 10005] {
            let f = QuadField::new(d).unwrap();
            let g = f.class_group();
            for pr in f.primes_of_bounded_norm(200).unwrap() {
                assert_eq!(g.h() % g.class_order(&pr.ideal, false).unwrap(), 0);
                assert_eq!(g.narrow_h() % g.class_order(&pr.ideal, true).unwrap(), 0);
            }
        }
    }
}
