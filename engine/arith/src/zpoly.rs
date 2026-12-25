//! Polynomials over Z, as coefficient vectors with the constant term
//! first and no trailing zeros.
//!
//! - [`mul`]: schoolbook for short factors, NTT for small coefficients,
//!   multimodular NTT with signed CRT for large products, and Kronecker
//!   substitution for the remaining shapes.
//! - [`gcd`]: modular (Brown, "On Euclid's algorithm and the computation of
//!   polynomial greatest common divisors", JACM 18 (1971); von zur Gathen
//!   and Gerhard, section 6.7): monic gcds modulo primes scaled by the gcd
//!   of the leading coefficients, combined by Chinese remaindering until
//!   stable, then certified by exact division.  Inputs with small
//!   coefficients try the heuristic gcd first (Char, Geddes and Gonnet,
//!   "GCDHEU: Heuristic polynomial GCD algorithm based on integer GCD
//!   computation", J. Symbolic Comput. 7 (1989)): evaluate at xi = 2^k,
//!   take one integer gcd, read off its balanced digits; for
//!   xi >= 2 min(|a|, |b|) + 2 a candidate dividing both inputs is the gcd.

use crate::nmod::{Modulus, Primes};
use crate::nmod_poly;
use crate::zmat::{mod_u64, Crt};
use crate::{coprime::Meter, zmul};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::ntt::{mul_words_local, mul_words_local_work};
use sagebrush_bigint::{for_each_u64_limb, from_limbs, BigInt, BigUint, Sign};

mod short_crt;

pub type ZPoly = Vec<BigInt>;

pub fn trim(mut v: ZPoly) -> ZPoly {
    while v.last().map_or(false, |c| c.is_zero()) {
        v.pop();
    }
    v
}

pub fn max_bits(a: &[BigInt]) -> u64 {
    a.iter().map(|c| c.bits()).max().unwrap_or(0)
}

fn log2_ceil(n: usize) -> u64 {
    (usize::BITS - n.saturating_sub(1).leading_zeros()) as u64
}

fn mul_classical(a: &[BigInt], b: &[BigInt]) -> ZPoly {
    let mut c = vec![BigInt::zero(); a.len() + b.len() - 1];
    if max_bits(a) + max_bits(b) + log2_ceil(a.len().min(b.len())) < 126 {
        if let (Some(x), Some(y)) = (
            a.iter().map(|c| c.to_i64()).collect::<Option<Vec<i64>>>(),
            b.iter().map(|c| c.to_i64()).collect::<Option<Vec<i64>>>(),
        ) {
            let mut acc = vec![0i128; c.len()];
            for (i, &u) in x.iter().enumerate() {
                for (j, &v) in y.iter().enumerate() {
                    acc[i + j] += u as i128 * v as i128;
                }
            }
            return trim(acc.into_iter().map(BigInt::from).collect());
        }
    }
    for (i, u) in a.iter().enumerate() {
        if u.is_zero() {
            continue;
        }
        for (j, v) in b.iter().enumerate() {
            c[i + j] += u * v;
        }
    }
    trim(c)
}

fn or_shifted(dst: &mut [u64], word: u64, bit: u64) {
    let (q, r) = ((bit / 64) as usize, bit % 64);
    dst[q] |= word << r;
    if r > 0 {
        dst[q + 1] |= word >> (64 - r);
    }
}

fn from_words(w: &[u64]) -> BigInt {
    let bytes: Vec<u8> = w.iter().flat_map(|x| x.to_le_bytes()).collect();
    BigInt::from_biguint(Sign::Plus, BigUint::from_bytes_le(&bytes))
}

/// sum a_i 2^(i b), exactly, for any a_i: OR-ing the digits into their
/// slots is only that when every |a_i| < 2^b, else (gcd_heuristic packs the
/// taller polynomial at the shorter one's width: x(x-1)(x+17) at 2^4 lost
/// its 16 and -17, and gcd(x(x-1)(x+17), x(x-1)) came out x) by Horner.
fn pack(a: &[BigInt], b: usize) -> BigInt {
    if a.iter().any(|c| c.bits() as usize >= b) {
        return a.iter().rev().fold(BigInt::zero(), |z, c| (z << b) + c);
    }
    let (words, negative) = pack_words(a, b as u64, (a.len() * b) / 64 + 2, false);
    let value = from_words(&words);
    if negative { -value } else { value }
}

fn pack_words(a: &[BigInt], slot: u64, words: usize, metered: bool) -> (Vec<u64>, bool) {
    let mut pos = vec![0u64; words];
    let mut neg = None;
    for (i, c) in a.iter().enumerate() {
        let dst = if c.sign() == Sign::Minus {
            neg.get_or_insert_with(|| vec![0u64; words])
        } else {
            &mut pos
        };
        let mut bit = i as u64 * slot;
        for_each_u64_limb(c, |word| {
            or_shifted(dst, word, bit);
            bit += 64;
        });
    }
    let negative = neg.is_some_and(|neg| zmul::subtract_packed(&mut pos, &neg, metered));
    while pos.last() == Some(&0) {
        pos.pop();
    }
    (pos, negative)
}

/// Bits [start, start + len) of a little-endian word array, as words.
fn extract(w: &[u64], start: usize, len: usize) -> Vec<u64> {
    let n = len.div_ceil(64);
    let (q, r) = (start / 64, start % 64);
    let mut out = vec![0u64; n];
    for (k, o) in out.iter_mut().enumerate() {
        let lo = w.get(q + k).copied().unwrap_or(0);
        let hi = w.get(q + k + 1).copied().unwrap_or(0);
        *o = if r == 0 { lo } else { (lo >> r) | (hi << (64 - r)) };
    }
    let extra = n * 64 - len;
    if extra > 0 {
        out[n - 1] &= u64::MAX >> extra;
    }
    out
}

/// The n balanced digits c_i in (-2^(b-1), 2^(b-1)] of z = sum c_i 2^(i b).
fn unpack(z: &BigInt, n: usize, b: usize) -> ZPoly {
    let (s, w) = z.to_u64_digits();
    let negate = s == Sign::Minus;
    let mut out = Vec::with_capacity(n);
    if b <= 126 {
        let half = 1u128 << (b - 1);
        let mut carry = 0u128;
        for i in 0..n {
            let e = extract(&w, i * b, b);
            let d = e[0] as u128 | (e.get(1).copied().unwrap_or(0) as u128) << 64;
            let t = d + carry;
            let c: i128 = if t >= half {
                carry = 1;
                -(((1u128 << b) - t) as i128)
            } else {
                carry = 0;
                t as i128
            };
            out.push(if negate { -BigInt::from(c) } else { BigInt::from(c) });
        }
    } else {
        let full = BigInt::one() << b;
        let half = BigInt::one() << (b - 1);
        let mut carry = BigInt::zero();
        for i in 0..n {
            let t = from_words(&extract(&w, i * b, b)) + &carry;
            let c = if t >= half {
                carry = BigInt::one();
                t - &full
            } else {
                carry = BigInt::zero();
                t
            };
            out.push(if negate { -c } else { c });
        }
    }
    trim(out)
}

/// a * b with every |a_i|, |b_i| < 2^63 and the product's coefficients
/// below 2^bound in absolute value (bound <= 185), by NTT over one, two
/// or three primes chosen from the bound.
fn mul_small(a: &[i64], b: &[i64], bound: u64) -> ZPoly {
    use crate::ntt::{conv_prime, crt, PRIMES};
    let square = std::ptr::eq(a, b);
    let conv = |i: usize| {
        let m = Modulus::new(PRIMES[i].0);
        let x: Vec<u64> = a.iter().map(|&c| m.from_i64(c)).collect();
        if square {
            conv_prime(&x, &x, i)
        } else {
            let y: Vec<u64> = b.iter().map(|&c| m.from_i64(c)).collect();
            conv_prime(&x, &y, i)
        }
    };
    let (p0, p1) = (PRIMES[0].0, PRIMES[1].0);
    // coefficients lie in (-P/2, P/2) for P the product of the primes used
    let out: Vec<BigInt> = if bound < 61 {
        let m = Modulus::new(p0);
        conv(0).into_iter().map(|r| BigInt::from(m.to_signed(r))).collect()
    } else if bound < 123 {
        let (r0, r1) = (conv(0), conv(1));
        let m1 = Modulus::new(p1);
        let c01 = m1.inv(p0 % p1).unwrap();
        let p01 = p0 as u128 * p1 as u128;
        r0.iter()
            .zip(&r1)
            .map(|(&x, &y)| {
                let t1 = m1.mul(m1.sub(y, m1.reduce(x)), c01);
                let v = x as u128 + p0 as u128 * t1 as u128;
                BigInt::from(if v > p01 / 2 { -((p01 - v) as i128) } else { v as i128 })
            })
            .collect()
    } else {
        let (r0, r1, r2) = (conv(0), conv(1), conv(2));
        let c = crt();
        let p012 = BigInt::from(c.p01) * BigInt::from(PRIMES[2].0);
        let half = &p012 / 2u32;
        let p01 = BigInt::from(c.p01);
        (0..r0.len())
            .map(|i| {
                let (v, t2) = c.garner(r0[i], r1[i], r2[i]);
                let x = BigInt::from(v) + &p01 * BigInt::from(t2);
                if x > half {
                    x - &p012
                } else {
                    x
                }
            })
            .collect()
    };
    trim(out)
}

/// a * b modulo enough primes p = 1 mod 2^32 (one transform each) for
/// coefficients below 2^bound, then Chinese remaindering.
fn mul_multimodular(a: &[BigInt], b: &[BigInt], bound: u64) -> ZPoly {
    use crate::crt::MultiCrt;
    let k = (bound as usize + 1).div_ceil(61);
    let primes: Vec<u64> = Primes::ntt().take(k).collect();
    let crt = MultiCrt::new(&primes);
    let words = (max_bits(a).max(max_bits(b)) as usize).div_ceil(64).max(1);
    let pw = crt.word_powers(words);
    // (Stop is polled about every 2^16 word operations in the residue and
    // reconstruction loops: a coefficient's residues cost k words, its
    // reconstruction about k^2.  This bounds only how long a Stop waits:
    // poly_mul itself admits no work bound yet)
    let res_every = (1usize << 16) / (k * words).max(1);
    let crt_every = (1usize << 16) / (k * k).max(1);
    let res = |f: &[BigInt]| -> Vec<Vec<u64>> {
        let mut out = vec![Vec::with_capacity(f.len()); k];
        for (i, c) in f.iter().enumerate() {
            if i % res_every.max(1) == 0 {
                sagebrush_interrupt::check_coarse();
            }
            for (o, r) in out.iter_mut().zip(crt.residues_with(c, &pw)) {
                o.push(r);
            }
        }
        out
    };
    let ra = res(a);
    let square = std::ptr::eq(a, b);
    let rb = if square { vec![] } else { res(b) };
    let conv: Vec<Vec<u64>> = (0..k)
        .map(|j| {
            sagebrush_interrupt::check();
            let x = &ra[j];
            if square {
                crate::ntt::conv_ntt_prime(x, x, primes[j])
            } else {
                crate::ntt::conv_ntt_prime(x, &rb[j], primes[j])
            }
        })
        .collect();
    let len = a.len() + b.len() - 1;
    let mut r = vec![0u64; k];
    let out: ZPoly = (0..len)
        .map(|i| {
            if i % crt_every.max(1) == 0 {
                sagebrush_interrupt::check_coarse();
            }
            for j in 0..k {
                r[j] = conv[j][i];
            }
            crt.reconstruct(&r)
        })
        .collect();
    trim(out)
}

/// a * b.
pub fn mul(a: &[BigInt], b: &[BigInt]) -> ZPoly {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    if a.len().min(b.len()) <= 8 {
        return mul_classical(a, b);
    }
    let bound = max_bits(a) + max_bits(b) + log2_ceil(a.len().min(b.len())) + 1;
    if bound > 184 && a.len().min(b.len()) >= 16 {
        return short_crt::mul(a, b, bound).unwrap_or_else(|| mul_multimodular(a, b, bound));
    }
    if bound <= 184 && max_bits(a) <= 62 && max_bits(b) <= 62 {
        let x: Vec<i64> = a.iter().map(|c| c.to_i64().unwrap()).collect();
        if std::ptr::eq(a, b) {
            return mul_small(&x, &x, bound);
        }
        let y: Vec<i64> = b.iter().map(|c| c.to_i64().unwrap()).collect();
        return mul_small(&x, &y, bound);
    }
    // |c_i| <= min(len) 2^(bits a + bits b) < 2^(slot - 1)
    let slot = (max_bits(a) + max_bits(b) + log2_ceil(a.len().min(b.len())) + 2) as usize;
    let z = if std::ptr::eq(a, b) {
        let x = pack(a, slot);
        &x * &x
    } else {
        pack(a, slot) * pack(b, slot)
    };
    unpack(&z, a.len() + b.len() - 1, slot)
}

pub(crate) const COMPOSE_WORK: &str = "the composition exceeds the polynomial work budget (use smaller inputs)";

pub(crate) fn compose_charge(meter: &mut Meter, work: u64) -> Result<(), String> {
    let work = usize::try_from(work).map_err(|_| COMPOSE_WORK.to_string())?;
    meter.add(work).map_err(|_| COMPOSE_WORK.to_string())
}

fn compose_mul(a: &[BigInt], b: &[BigInt], meter: &mut Meter) -> Result<ZPoly, String> {
    if a.is_empty() || b.is_empty() {
        return Ok(vec![]);
    }
    let (ab, bb) = (max_bits(a), max_bits(b));
    let (aw, bw) = (ab.div_ceil(64) + 1, bb.div_ceil(64) + 1);
    let short = a.len().min(b.len());
    if short <= 4 {
        compose_charge(meter, (a.len() as u64).saturating_mul(b.len() as u64).saturating_mul(aw * bw))?;
        if short == 1 {
            let (poly, scalar) = if a.len() == 1 { (b, &a[0]) } else { (a, &b[0]) };
            return Ok(poly.iter().map(|c| c * scalar).collect());
        }
        return Ok(mul_classical(a, b));
    }
    let slot = ab + bb + log2_ceil(short) + 2;
    let words = |len: usize| {
        (len as u64).checked_mul(slot).and_then(|bits| usize::try_from(bits.div_ceil(64)).ok())
            .ok_or_else(|| COMPOSE_WORK.to_string())
    };
    let (wa, wb) = (words(a.len())?, words(b.len())?);
    let schoolbook = wa.min(wb) as u64 <= zmul::SCHOOLBOOK_WORDS;
    let work = if schoolbook {
        zmul::schoolbook_work(wa, wb)
    } else {
        mul_words_local_work(wa, wb)
    }.ok_or_else(|| COMPOSE_WORK.to_string())?;
    compose_charge(meter, work.saturating_add(32 * (wa as u64 + wb as u64)))?;
    // One spare word lets the final shifted limb write its zero high part.
    let (x, xneg) = pack_words(a, slot, wa + 1, true);
    let y = (!std::ptr::eq(a, b)).then(|| pack_words(b, slot, wb + 1, true));
    let (yw, yneg) = y.as_ref().map_or((x.as_slice(), xneg), |(w, neg)| (w.as_slice(), *neg));
    let z = if schoolbook { zmul::mul_words_schoolbook(&x, yw) } else { mul_words_local(&x, yw) };
    let terms = a.len() + b.len() - 1;
    let mut result = Vec::with_capacity(terms);
    zmul::unpack_digits(&z, xneg != yneg, terms, slot, |limbs, neg| {
        result.push(from_limbs(neg, limbs));
        Ok(())
    })?;
    Ok(trim(result))
}

// For a small affine substitution, keep the entire composition in the
// same Kronecker base. Squaring and combining on integers avoids unpacking
// (and repacking) every intermediate polynomial. Larger packed operands
// use the general path, which chooses a new slot for each product.
fn compose_affine(f: &[BigInt], g: &[BigInt], meter: &mut Meter) -> Result<Option<ZPoly>, String> {
    let grow = (g[0].abs() + g[1].abs() - BigInt::one()).bits();
    let slot = max_bits(f) + (f.len() as u64 - 1) * grow + log2_ceil(f.len()) + 2;
    let size = (f.len() as u64).saturating_mul(slot).div_ceil(64);
    if size > 8 * zmul::SCHOOLBOOK_WORDS {
        return Ok(None);
    }
    let mut power = pack(g, slot as usize);
    let mut values = f.to_vec();
    let multiply = |a: &BigInt, b: &BigInt, meter: &mut Meter| {
        compose_charge(meter, (a.bits().div_ceil(64) + 1) * (b.bits().div_ceil(64) + 1))?;
        Ok::<_, String>(a * b)
    };
    let mut k = 1;
    loop {
        for i in (0..f.len() - k).step_by(2 * k) {
            let high = std::mem::take(&mut values[i + k]);
            if !high.is_zero() {
                values[i] += multiply(&high, &power, meter)?;
            }
        }
        k *= 2;
        if k >= f.len() {
            break;
        }
        power = multiply(&power, &power, meter)?;
    }
    let (sign, words) = values[0].to_u64_digits();
    let mut result = Vec::with_capacity(f.len());
    zmul::unpack_digits(&words, sign == Sign::Minus, f.len(), slot, |limbs, neg| {
        result.push(from_limbs(neg, limbs));
        Ok(())
    })?;
    Ok(Some(trim(result)))
}

/// Compose two normalized integer polynomials within the caller's admitted
/// memory and work. Split f at powers of two so every node shares the same
/// precomputed powers of g. A constant g uses scalar Horner.
pub fn compose(f: &[BigInt], g: &[BigInt], meter: &mut Meter) -> Result<ZPoly, String> {
    fn combine(f: &[BigInt], powers: &[ZPoly], meter: &mut Meter) -> Result<ZPoly, String> {
        sagebrush_interrupt::check_coarse();
        compose_charge(meter, 1)?;
        if f.len() <= 1 {
            return Ok(trim(f.to_vec()));
        }
        let level = (f.len() - 1).ilog2() as usize;
        let (lo, hi) = f.split_at(1 << level);
        let low = combine(lo, powers, meter)?;
        let high = combine(hi, powers, meter)?;
        let mut result = compose_mul(&high, &powers[level], meter)?;
        if result.len() < low.len() {
            result.resize(low.len(), BigInt::zero());
        }
        for (a, b) in result.iter_mut().zip(low) {
            *a += b;
        }
        Ok(trim(result))
    }

    if f.len() <= 1 || g.is_empty() {
        return Ok(trim(f.iter().take(1).cloned().collect()));
    }
    if g.len() == 1 {
        let mut value = BigInt::zero();
        let words = g[0].bits().div_ceil(64) + 1;
        for c in f.iter().rev() {
            compose_charge(meter, (value.bits().div_ceil(64) + 1) * words + c.bits().div_ceil(64))?;
            value = value * &g[0] + c;
        }
        return Ok(trim(vec![value]));
    }
    if g.len() == 2 {
        if let Some(result) = compose_affine(f, g, meter)? {
            return Ok(result);
        }
    }
    let mut powers = vec![g.to_vec()];
    for _ in 0..(f.len() - 1).ilog2() {
        let last = powers.last().unwrap();
        powers.push(compose_mul(last, last, meter)?);
    }
    combine(f, &powers, meter)
}

pub fn add(a: &[BigInt], b: &[BigInt]) -> ZPoly {
    let (long, short) = if a.len() >= b.len() { (a, b) } else { (b, a) };
    let mut c = long.to_vec();
    for (x, y) in c.iter_mut().zip(short) {
        *x += y;
    }
    trim(c)
}

pub fn sub(a: &[BigInt], b: &[BigInt]) -> ZPoly {
    let mut c = a.to_vec();
    if c.len() < b.len() {
        c.resize(b.len(), BigInt::zero());
    }
    for (x, y) in c.iter_mut().zip(b) {
        *x -= y;
    }
    trim(c)
}

/// The gcd of the coefficients (nonnegative; 0 for the zero polynomial).
pub fn content(a: &[BigInt]) -> BigInt {
    let mut g = BigInt::zero();
    for c in a {
        g = g.gcd(c);
        if g.is_one() {
            break;
        }
    }
    g
}

/// a / content(a), with positive leading coefficient.
pub fn primitive_part(a: &[BigInt]) -> ZPoly {
    let mut c = content(a);
    if c.is_zero() {
        return vec![];
    }
    if a.last().unwrap().is_negative() {
        c = -c;
    }
    a.iter().map(|x| x / &c).collect()
}

/// a / b if b divides a exactly in Z[x], else None.
pub fn divexact(a: &[BigInt], b: &[BigInt]) -> Option<ZPoly> {
    if b.len() > 32 && a.len() >= b.len() + 32 {
        return divexact_modular(a, b);
    }
    divexact_classical(a, b)
}

/// Exact division by quotients modulo primes: a nonzero remainder modulo
/// any prime not dividing lc(b) proves b does not divide a; otherwise the
/// quotients are combined until stable and the candidate is checked by
/// one multiplication.  Since content(b) | content(a) is checked first,
/// b | a over Q implies the quotient is integral (Gauss), so this ends.
fn divexact_modular(a: &[BigInt], b: &[BigInt]) -> Option<ZPoly> {
    let lb = b.last().unwrap();
    if !(a.last().unwrap() % lb).is_zero() || (!b[0].is_zero() && !(&a[0] % &b[0]).is_zero()) {
        return None;
    }
    if !(content(a) % content(b)).is_zero() {
        return None;
    }
    let ql = a.len() - b.len() + 1;
    let mut crts: Vec<Crt> = (0..ql).map(|_| Crt::new()).collect();
    let mut last: Option<ZPoly> = None;
    for p in Primes::ntt() {
        let m = Modulus::new(p);
        if mod_u64(lb, &m) == 0 {
            continue;
        }
        let (q, r) = nmod_poly::divrem(&reduce(a, &m), &reduce(b, &m), &m);
        if !r.is_empty() {
            return None;
        }
        for (i, cr) in crts.iter_mut().enumerate() {
            cr.add(q.get(i).copied().unwrap_or(0), &m);
        }
        let cand: ZPoly = trim(crts.iter().map(|c| c.signed()).collect());
        if last.as_ref() == Some(&cand) {
            if mul(b, &cand) == a {
                return Some(cand);
            }
        }
        last = Some(cand);
        sagebrush_interrupt::check();
    }
    unreachable!()
}

fn divexact_classical(a: &[BigInt], b: &[BigInt]) -> Option<ZPoly> {
    assert!(!b.is_empty(), "division by zero polynomial");
    if a.is_empty() {
        return Some(vec![]);
    }
    if a.len() < b.len() {
        return None;
    }
    let lb = b.last().unwrap();
    // cheap necessary conditions: the constant and leading terms
    if !(a.last().unwrap() % lb).is_zero() {
        return None;
    }
    if !b[0].is_zero() && !(&a[0] % &b[0]).is_zero() {
        return None;
    }
    let db = b.len() - 1;
    let mut r = a.to_vec();
    let mut q = vec![BigInt::zero(); a.len() - db];
    for i in (0..q.len()).rev() {
        let (c, rem) = r[i + db].div_rem(lb);
        if !rem.is_zero() {
            return None;
        }
        if !c.is_zero() {
            for j in 0..db {
                r[i + j] -= &c * &b[j];
            }
        }
        q[i] = c;
        if i % 32 == 0 {
            sagebrush_interrupt::check();
        }
    }
    if r[..db].iter().all(|x| x.is_zero()) {
        Some(trim(q))
    } else {
        None
    }
}

fn reduce(a: &[BigInt], m: &Modulus) -> Vec<u64> {
    nmod_poly::trim(a.iter().map(|c| mod_u64(c, m)).collect())
}

/// The greatest common divisor, with positive leading coefficient (zero
/// if both are zero).
pub fn gcd(a: &[BigInt], b: &[BigInt]) -> ZPoly {
    let (a, b) = (trim(a.to_vec()), trim(b.to_vec()));
    if a.is_empty() {
        return primitive_sign(b);
    }
    if b.is_empty() {
        return primitive_sign(a);
    }
    let c = content(&a).gcd(&content(&b));
    let (mut pa, mut pb) = (primitive_part(&a), primitive_part(&b));
    if pa.len() < pb.len() {
        std::mem::swap(&mut pa, &mut pb);
    }
    if pb.len() == 1 {
        return vec![c];
    }
    if let Some(h) = gcd_heuristic(&pa, &pb) {
        return h.into_iter().map(|x| x * &c).collect();
    }
    let g = pa.last().unwrap().gcd(pb.last().unwrap());
    let mut deg = usize::MAX;
    let mut crts: Vec<Crt> = vec![];
    let mut last: Option<ZPoly> = None;
    for p in Primes::ntt() {
        let m = Modulus::new(p);
        if mod_u64(pa.last().unwrap(), &m) == 0 || mod_u64(pb.last().unwrap(), &m) == 0 {
            continue;
        }
        let gp = nmod_poly::gcd(&reduce(&pa, &m), &reduce(&pb, &m), &m);
        let d = gp.len() - 1;
        if d == 0 {
            return vec![c];
        }
        if d > deg {
            continue; // unlucky prime
        }
        if d < deg {
            deg = d;
            crts = (0..=d).map(|_| Crt::new()).collect();
            last = None;
        }
        let gm = mod_u64(&g, &m);
        for (cr, &x) in crts.iter_mut().zip(&gp) {
            cr.add(m.mul(x, gm), &m);
        }
        let cand: ZPoly = crts.iter().map(|c| c.signed()).collect();
        if last.as_ref() == Some(&cand) {
            let h = primitive_part(&cand);
            if divexact(&pa, &h).is_some() && divexact(&pb, &h).is_some() {
                return h.into_iter().map(|x| x * &c).collect();
            }
        }
        last = Some(cand);
        sagebrush_interrupt::check();
    }
    unreachable!()
}

/// GCDHEU for primitive a, b with deg a >= deg b > 0; None if it fails
/// (then the modular algorithm runs) or the integers would be large.
fn gcd_heuristic(a: &[BigInt], b: &[BigInt]) -> Option<ZPoly> {
    let bound = max_bits(a).min(max_bits(b)) as usize + 2;
    if bound > 128 {
        return None;
    }
    let mut k = bound + 1; // 2^k >= 2 min(|a|, |b|) + 2 with room
    for _ in 0..4 {
        if a.len() * k > 1 << 18 {
            return None;
        }
        let x = pack(a, k).abs();
        let y = pack(b, k).abs();
        let g = x.gcd(&y);
        if g.is_zero() {
            return None;
        }
        let n = (g.bits() as usize) / k + 2;
        let h = primitive_part(&unpack(&g, n, k));
        if h.len() > 1 && divexact(a, &h).is_some() && divexact(b, &h).is_some() {
            return Some(h);
        }
        if h.len() == 1 {
            // a constant gcd candidate: the inputs are coprime only if the
            // candidate's content is 1 and it divides; let the modular
            // algorithm decide
            return None;
        }
        k = k * 3 / 2 + 1;
    }
    None
}

fn primitive_sign(a: ZPoly) -> ZPoly {
    if a.last().map_or(false, |c| c.is_negative()) {
        a.into_iter().map(|x| -x).collect()
    } else {
        a
    }
}

// A unit degree drop makes the next Ducos row a linear combination
// of g, r and x*r. Amortize the divisions across the whole row on
// wasm. With l=lc(g), b=lc(r), the three multipliers are
//    (b^2, l*r[k-1] - b*g[k], -l*b) / (s*l).
// Truncate each toward zero on a grid of spacing 2^-h. Each input
// coefficient has magnitude < 2^(h-3), so the error in the sum is
// < 3/8. The exact sum is integral: rounding recovers it, even for
// cancellations and negative values. All operations are on integers.
fn next_linear(g: &[BigInt], r: &[BigInt], s: &BigInt, h: u64) -> ZPoly {
    let k = r.len() - 1;
    let (l, b) = (&g[k + 1], &r[k]);
    let den = l * s;
    let u = ((b * b) << h) / &den;
    let v = ((l * &r[k - 1] - b * &g[k]) << h) / den;
    let w = (b << h) / s;
    let half = BigInt::one() << (h - 1);
    let mut t = Vec::with_capacity(k);
    for j in 0..k {
        if j % 256 == 0 {
            sagebrush_interrupt::check();
        }
        let mut x = &u * &g[j] + &v * &r[j];
        if j > 0 {
            x -= &w * &r[j - 1];
        }
        t.push((x + &half) >> h);
    }
    trim(t)
}

/// Ducos' subresultant PRS, in increasing determinant index. Both
/// arguments must be trimmed and nonzero. Keep the indices for QQ:
/// the exponent used to undo denominator clearing depends on the
/// index, which need not equal the degree.
pub fn subresultants(a: ZPoly, g: ZPoly) -> Vec<(usize, ZPoly)> {
    subresultants_impl(a, g, cfg!(target_arch = "wasm32"))
}

fn subresultants_impl(mut a: ZPoly, mut g: ZPoly, linear: bool) -> Vec<(usize, ZPoly)> {
    use sagebrush_bigint::div_exact;
    if a.len() < g.len() {
        std::mem::swap(&mut a, &mut g);
    }
    let mut out = Vec::new();
    if g.len() <= 1 {
        return out;
    }

    // S_(n-1) = prem(a,-g). Count all m-n+1 factors of -lc(g),
    // even when a cancellation drops the degree by more than one.
    let n = g.len() - 1;
    let mut s = const_pow(&g[n], a.len() - g.len());
    // Horner reduction keeps just n growing coefficients even
    // when the dividend is much longer than the divisor.
    let mut r = a.split_off(a.len() - n);
    let mut power = BigInt::one();
    while let Some(x) = a.pop() {
        sagebrush_interrupt::check();
        let lead = std::mem::take(&mut r[n - 1]);
        power = -(&power * &g[n]);
        for i in (1..n).rev() {
            if i % 256 == 0 {
                sagebrush_interrupt::check();
            }
            r[i] = &lead * &g[i] - &r[i - 1] * &g[n];
        }
        r[0] = &lead * &g[0] + x * &power;
    }
    r = trim(r);
    while !r.is_empty() {
        sagebrush_interrupt::check();
        let (n, k) = (g.len() - 1, r.len() - 1);
        let d = n - k;
        let (l, b) = (&g[n], &r[k]);
        // Structure theorem: r=S_(n-1), S_(n-2)..S_(k+1) vanish,
        // C=S_k=(b/s)^(d-1) r. Lazard's binary powering keeps each
        // intermediate b^i/s^(i-1) integral and determinant-sized.
        out.push((n - 1, r.clone()));
        if d > 1 {
            let e = d - 1;
            let mut t = b.clone();
            for bit in (0..e.ilog2()).rev() {
                sagebrush_interrupt::check();
                t = div_exact(&t * &t, &s);
                if e >> bit & 1 != 0 {
                    t = div_exact(t * b, &s);
                }
            }
            let mut row = Vec::with_capacity(k + 1);
            for (i, x) in r.iter().enumerate() {
                if i % 256 == 0 {
                    sagebrush_interrupt::check();
                }
                row.push(div_exact(x * &t, &s));
            }
            out.push((k, row));
        }
        if k == 0 {
            break;
        }
        let row = &out.last().unwrap().1;
        let c = &row[k];

        // Amortize setup only on wide rows with comparable operand
        // sizes. Keep short products short when a pivot is small.
        if linear && d == 1 && k >= 8 {
            let pivot = b.bits().min(l.bits()).min(s.bits());
            let bits = max_bits(&g).max(max_bits(&r));
            if pivot >= 256 && bits <= 2 * pivot {
                let t = next_linear(&g, &r, &s, bits + 3);
                s = c.clone();
                g = r;
                r = t;
                continue;
            }
        }

        // H_i = c*x^i mod r. Start at H_k=c*x^k-C and accumulate
        // T=sum_{i<n} g_i H_i. Ducos' exact divisions give T/l
        // and H_(i+1)=x H_i - lc_(k-1)(H_i) r/b. Leave the final
        // shift unreduced until multiplying by b. Thus the next row
        // is (-1)^(d+1) b*c*(g mod r)/(s*l) = prem(g,-r)/(l*s^d).
        let mut h = Vec::with_capacity(k);
        let mut t = Vec::with_capacity(k);
        for j in 0..k {
            if j % 256 == 0 {
                sagebrush_interrupt::check();
            }
            h.push(-&row[j]);
            t.push(&g[j] * c);
        }
        for i in k..n {
            sagebrush_interrupt::check();
            for j in 0..k {
                if j % 256 == 0 {
                    sagebrush_interrupt::check();
                }
                t[j] += &g[i] * &h[j];
            }
            if i + 1 < n {
                let lead = h[k - 1].clone();
                for j in (0..k).rev() {
                    if j % 256 == 0 {
                        sagebrush_interrupt::check();
                    }
                    let x = if j == 0 { BigInt::zero() } else { std::mem::take(&mut h[j - 1]) };
                    h[j] = x - div_exact(&lead * &r[j], b);
                }
            }
        }
        for j in 0..k {
            if j % 256 == 0 {
                sagebrush_interrupt::check();
            }
            let mut x = div_exact(std::mem::take(&mut t[j]), l);
            if j > 0 {
                x += &h[j - 1];
            }
            let y = div_exact(x * b - &h[k - 1] * &r[j], &s);
            t[j] = if d % 2 == 0 { -y } else { y };
        }
        s = c.clone();
        g = r;
        r = trim(t);
    }
    out.reverse();
    out
}

/// The resultant of a and b (constant term first), multimodular: the
/// resultant modulo primes not dividing either leading coefficient, by
/// Euclid's algorithm with Res(a, b) = (-1)^(deg a deg b) lc(b)^(deg a -
/// deg r) Res(b, r) for r = a mod b (von zur Gathen and Gerhard, "Modern
/// Computer Algebra", section 6.11), combined by Chinese remaindering
/// until the product of the primes exceeds twice Hadamard's bound
/// ||a||^deg b ||b||^deg a on the Sylvester determinant.  The resultant
/// of a nonzero constant c and a polynomial of degree n is c^n; with a
/// zero polynomial it is 0.
pub fn resultant(a: &[BigInt], b: &[BigInt]) -> BigInt {
    // (the trimmed lengths first: a constant operand's power copies neither
    // input, whose other operand may be a long run of zeros)
    let len = |v: &[BigInt]| v.iter().rposition(|c| !c.is_zero()).map_or(0, |i| i + 1);
    let (la, lb) = (len(a), len(b));
    if la == 0 || lb == 0 {
        return BigInt::zero();
    }
    let (m, n) = (la - 1, lb - 1);
    if m == 0 {
        return const_pow(&a[0], n);
    }
    if n == 0 {
        return const_pow(&b[0], m);
    }
    let (a, b) = (&a[..la], &b[..lb]);
    // ||a||² < len(a) 2^(2 max_bits(a)). Round up in integer
    // arithmetic. M.bits() > bound + 1 implies M >= 2^(bound+1)
    // > 2 |Res|, even if all residues so far happened to agree.
    let norm2_bits = |v: &[BigInt]| {
        2 * u128::from(max_bits(v)) + u128::from(log2_ceil(v.len()))
    };
    let bound = (n as u128 * norm2_bits(a) + m as u128 * norm2_bits(b)).div_ceil(2);
    #[cfg(target_arch = "wasm32")]
    if m.min(n) < nmod_poly::RESULTANT_CUTOFF {
        if let Some(r) = resultant_small_primes(a, b, bound) {
            return r;
        }
    }
    let mut crt = Crt::new();
    for p in Primes::new() {
        sagebrush_interrupt::check();
        let md = Modulus::new(p);
        if mod_u64(a.last().unwrap(), &md) == 0 || mod_u64(b.last().unwrap(), &md) == 0 {
            continue;
        }
        crt.add(nmod_poly::resultant_owned(reduce(a, &md), reduce(b, &md), &md, None), &md);
        if u128::from(crt.m.bits()) > bound + 1 {
            return crt.signed();
        }
        sagebrush_interrupt::check_coarse();
    }
    unreachable!()
}

// Recombine by a product tree. At a node with product M, return the
// residue x in [0,M) such that weight*x agrees with all the leaves.
// Descend with the sibling product in the weight, reduced modulo the
// child's product. Then x = right*xl + left*xr needs at most one
// subtraction. Recompute subtree products to keep live space linear.
#[cfg(any(test, target_arch = "wasm32"))]
fn resultant_tree(rows: &[(u32, u32)], weight: BigInt) -> Crt {
    fn product(rows: &[(u32, u32)]) -> BigInt {
        if rows.len() == 1 {
            return BigInt::from(rows[0].0);
        }
        if rows.len() >= 1024 {
            sagebrush_interrupt::check_coarse();
        }
        let (l, r) = rows.split_at(rows.len() / 2);
        product(l) * product(r)
    }
    if rows.len() == 1 {
        let (p, r) = rows[0];
        let md = Modulus::new(p.into());
        let x = md.mul(r.into(), md.inv(weight.to_u64().unwrap()).unwrap());
        return Crt { x: BigInt::from(x), m: BigInt::from(p) };
    }
    sagebrush_interrupt::check();
    let (l, r) = rows.split_at(rows.len() / 2);
    let (a, b) = (product(l), product(r));
    let left = resultant_tree(l, (&weight * &b) % &a).x;
    let right = resultant_tree(r, (weight * &a) % &b).x;
    let x = left * &b + right * &a;
    let m = a * b;
    Crt { x: if x >= m { x - &m } else { x }, m }
}

// Coefficients modulo 31-bit primes by a dot product of base-2^32
// digits with the powers of 2^32. Each pair contributes < 2^64.
// Accumulate overflows separately, worth 2^64 mod p each (at most one
// per limb, < 2^32 on wasm).
struct SmallReducer {
    powers: Vec<u64>,
    p: u64,
}

impl SmallReducer {
    /// For coefficients of at most `bits` bits.
    fn new(bits: u64) -> SmallReducer {
        SmallReducer { powers: vec![1; 2 * bits.div_ceil(64) as usize], p: 1 }
    }

    fn set_prime(&mut self, p: u64) {
        self.p = p;
        for i in 1..self.powers.len() {
            self.powers[i] = (self.powers[i - 1] << 32) % p;
        }
    }

    fn reduce(&self, v: &[BigInt]) -> Vec<u64> {
        let (powers, p) = (&self.powers, self.p);
        let radix = powers.get(2).copied().unwrap_or(0); // one limb cannot carry
        v.iter().map(|c| {
            let (mut sum, mut carry, mut i) = (0u64, 0u64, 0);
            for_each_u64_limb(c, |w| {
                let term = (w as u32 as u64) * powers[i] + (w >> 32) * powers[i + 1];
                let (s, overflow) = sum.overflowing_add(term);
                sum = s;
                carry += overflow as u64;
                i += 2;
            });
            let r = if carry == 0 { sum % p } else { (sum % p + carry * radix) % p };
            if c.is_negative() && r != 0 { p - r } else { r }
        }).collect()
    }
}

// A 31-bit prime lets wasm use single-word products both in
// coefficient reduction and in the Euclidean remainder loop. Use
// the general kernel if the supply of such primes runs out.
#[cfg(any(test, target_arch = "wasm32"))]
fn resultant_small_primes(a: &[BigInt], b: &[BigInt], bound: u128) -> Option<BigInt> {
    let mut rows = Vec::new();
    let mut red = SmallReducer::new(max_bits(a).max(max_bits(b)));
    let mut p = 1 << 31;
    // Every accepted prime exceeds 2^30, so M > 2^(bound+1)
    // before reconstruction, independent of the residues.
    while 30 * (rows.len() as u128) < bound + 1 {
        sagebrush_interrupt::check_coarse();
        p = crate::nmod::prev_prime(p);
        if p < 1 << 30 {
            return None;
        }
        red.set_prime(p);
        let (aa, bb) = (red.reduce(a), red.reduce(b));
        if aa.last() == Some(&0) || bb.last() == Some(&0) {
            continue;
        }
        let r = nmod_poly::resultant_owned(aa, bb, &Modulus::new(p), None);
        rows.push((p as u32, r as u32));
    }
    Some(resultant_tree(&rows, BigInt::one()).signed())
}

/// c^e, the resultant of the constant c and a polynomial of degree e, by
/// left-to-right binary powering on the k 64-bit words of |c|: each square,
/// and each product by |c|, is zmul's schoolbook when a factor has at most
/// SCHOOLBOOK_WORDS words, otherwise mul_words_local (its own transform
/// tables, dropped with the product: the shared NTT cache never grows), so
/// its live bytes have a closed form, which the library admits before the
/// call (lib/_sage_poly.py, _resultant_pow_peak): at a product of la- and
/// lb-word factors into m = la + lb words, |c|, the power so far (the
/// previous product's m words, or k) and the product, 8 (k + previous m +
/// m), plus 64 N for a transform product (mul_words_local_peak, the product
/// included); at the end |c|, the last product and the result made from it
/// (dashu's buffer: m + m/8 + 2 words).  tests/resultant_const_alloc.rs
/// holds the two to a counting allocator.
fn const_pow(c: &BigInt, e: usize) -> BigInt {
    if e == 0 {
        return BigInt::one();
    }
    // (k words exactly: no spare capacity outside the closed form)
    let mut x = Vec::with_capacity(c.bits().div_ceil(64) as usize);
    for_each_u64_limb(c, |w| x.push(w));
    let mul = |p: &[u64], q: &[u64]| {
        let mut z = if p.len().min(q.len()) as u64 <= zmul::SCHOOLBOOK_WORDS {
            zmul::mul_words_schoolbook(p, q)
        } else {
            mul_words_local(p, q)
        };
        while z.last() == Some(&0) {
            z.pop();
        }
        z
    };
    let mut acc = x.clone();
    for i in (0..usize::BITS - 1 - e.leading_zeros()).rev() {
        acc = mul(&acc, &acc);
        if e >> i & 1 == 1 {
            acc = mul(&acc, &x);
        }
        sagebrush_interrupt::check_coarse();
    }
    from_limbs(c.is_negative() && e & 1 == 1, &acc)
}

mod xgcd;
pub use xgcd::{xgcd, xgcd_monic, XgcdSize, XgcdMonic};

#[cfg(test)]
mod tests {
    #[test]
    fn subresultants_commute_with_reduction() {
        let mut seed = 41717;
        for (m, n, bits) in [(7, 7, 8), (11, 8, 4), (23, 18, 127), (30, 2, 16), (32, 32, 64)] {
            for _ in 0..12 {
                let mut a = rand_poly(m + 1, bits, &mut seed);
                let mut b = rand_poly(n + 1, bits, &mut seed);
                for x in a[..m].iter_mut().chain(&mut b[..n]) {
                    if rng(&mut seed) % 3 != 0 {
                        *x = BigInt::zero();
                    }
                }
                let rows = subresultants(a.clone(), b.clone());
                assert_eq!(subresultants_impl(a.clone(), b.clone(), true), rows);
                let r = rows.first().filter(|(j, _)| *j == 0).map(|(_, v)| v[0].clone()).unwrap_or_default();
                assert_eq!(r, resultant(&a, &b));
                for p in [2, 3, 1000003, 9223372036854775783] {
                    let md = Modulus::new(p);
                    let (x, y) = (reduce(&a, &md), reduce(&b, &md));
                    if x.len() != a.len() || y.len() != b.len() {
                        continue;
                    }
                    let want: Vec<_> = rows.iter().map(|(j, v)| (*j, reduce(v, &md))).filter(|(_, v)| !v.is_empty()).collect();
                    assert_eq!(nmod_poly::subresultants(x, y, &md), want);
                }
            }
        }
    }

    #[test]
    fn resultant_matches_sylvester() {
        use crate::zmat::{det_bareiss, ZMat};
        let b = |v: &[i64]| v.iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>();
        // known values
        assert_eq!(resultant(&b(&[-2, 0, 1]), &b(&[-3, 0, 1])), BigInt::from(1));
        assert_eq!(resultant(&b(&[-1, 1]), &b(&[-1, 0, 1])), BigInt::from(0)); // shared root 1
        assert_eq!(resultant(&b(&[5]), &b(&[1, 2, 3])), BigInt::from(25));
        assert_eq!(resultant(&b(&[]), &b(&[1, 2])), BigInt::from(0));
        assert_eq!(resultant(&b(&[7]), &b(&[3])), BigInt::from(1));
        // (trailing zeros are trimmed before the constant case)
        assert_eq!(resultant(&b(&[-3, 0, 0]), &b(&[1, 2, 3, 0])), BigInt::from(9));
        assert_eq!(resultant(&b(&[1, 0, 0, 1]), &b(&[-2, 0])), BigInt::from(-8));
        assert_eq!(resultant(&b(&[0, 0]), &b(&[1, 2])), BigInt::from(0));
        // a constant's power, c^e, against num_traits' on both of its products
        // (schoolbook and the transform, past 128 words) and both signs
        for (bits, e) in [(1, 1), (1, 1000), (2, 63), (63, 2), (64, 3), (65, 129), (1000, 9), (4000, 5), (8191, 2), (100, 1000), (3, 70001)] {
            for neg in [false, true] {
                let c: BigInt = (BigInt::one() << bits as usize) - BigInt::from(1 + (bits > 1) as i64);
                let c = if neg { -c } else { c };
                let mut x = vec![BigInt::zero(); e + 1];
                x[e] = BigInt::one();
                let want = num_traits::pow::pow(c.clone(), e);
                assert_eq!(resultant(&[c.clone()], &x), want, "{bits} {e} {neg}");
                assert_eq!(resultant(&x, &[c.clone()]), want, "{bits} {e} {neg}");
            }
        }
        // (the dispatch replies in hex; a negative is a leading '-', as Python's int(s, 16) reads)
        assert_eq!(BigInt::from(-255).to_str_radix(16), "-ff");
        // against the Sylvester determinant on pseudo-random inputs
        let mut seed = 12345u64;
        let mut next = |lo: i64, hi: i64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            lo + (seed % (hi - lo + 1) as u64) as i64
        };
        for (m, n, h) in [(0, 0, 9), (0, 6, 9), (5, 0, 9), (12, 12, 1 << 55), (1, 1, 9), (3, 2, 50), (5, 5, 1000), (8, 3, 3), (6, 7, 1 << 30)] {
            let mut a: Vec<i64> = (0..=m).map(|_| next(-h, h)).collect();
            let mut c: Vec<i64> = (0..=n).map(|_| next(-h, h)).collect();
            if a[m] == 0 { a[m] = 1; }
            if c[n] == 0 { c[n] = -1; }
            let (pa, pb) = (b(&a), b(&c));
            let size = m + n;
            let mut s = ZMat::zero(size, size);
            for i in 0..n {
                for (j, x) in pa.iter().rev().enumerate() {
                    s.d[i * size + i + j] = x.clone();
                }
            }
            for i in 0..m {
                for (j, x) in pb.iter().rev().enumerate() {
                    s.d[(n + i) * size + i + j] = x.clone();
                }
            }
            assert_eq!(resultant(&pa, &pb), det_bareiss(&s), "{m} {n} {h}");
        }
    }

    use super::*;

    #[test]
    fn resultant_identities() {
        let mut seed = 731123;
        for n in 1..=12 {
            let a = rand_poly(n + 1, 96, &mut seed);
            let b = rand_poly(5, 23, &mut seed);
            let g = rand_poly(6, 50, &mut seed);
            let r = resultant(&a, &g);
            assert_eq!(resultant(&mul(&a, &b), &g), &r * resultant(&b, &g));
            assert_eq!(resultant(&g, &a), if n % 2 == 0 { r.clone() } else { -&r });
            for p in [101, 65537, 998244353] {
                let md = Modulus::new(p);
                let (u, v) = (reduce(&a, &md), reduce(&g, &md));
                if u.len() == a.len() && v.len() == g.len() {
                    assert_eq!(nmod_poly::resultant(&u, &v, &md), mod_u64(&r, &md));
                }
            }
            let mut f = vec![BigInt::from(-3)];
            let mut want = BigInt::from(-3).pow(5);
            for _ in 0..n {
                let root = BigInt::from((rng(&mut seed) % 41) as i64 - 20);
                f = mul(&f, &[-&root, BigInt::one()]);
                want *= g.iter().rev().fold(BigInt::zero(), |v, c| v * &root + c);
            }
            assert_eq!(resultant(&f, &g), want);
        }
    }

    #[test]
    fn resultant_small_prime_tree() {
        // Sage 10.10. Leading term lost at the first prime, negative
        // coefficients and a negative representative spanning many primes.
        let a = [BigInt::from(9981) + (BigInt::one() << 130usize), -(BigInt::one() << 190usize), BigInt::from(2147483647)];
        let b = [-(BigInt::one() << 147usize), (BigInt::one() << 108usize) + 23, BigInt::from(-3), BigInt::from(7)];
        let want: BigInt = "-4826195730214238886387637181494435176892077797319828900438675877266044962510474658349256966088018946613570233932619894795467350060473865804383100484349704095047395343900858476957361461165284625932708674758158345041501".parse().unwrap();
        assert_eq!(resultant(&a, &b), want);
        assert_eq!(resultant_small_primes(&a, &b, 900), Some(want));
        let mut seed = 845217;
        for n in [1, 7, 31, 63, 64, 65, 1033, 4096] {
            let a = rand_poly(7, n, &mut seed);
            let b = rand_poly(11, n, &mut seed);
            let bound = 16 * (u128::from(max_bits(&a).max(max_bits(&b))) + 2);
            assert_eq!(resultant_small_primes(&a, &b, bound), Some(resultant(&a, &b)));
        }
    }

    #[test]
    fn resultant_crt() {
        // The first residues agree at zero, well before the bound.
        let primes = Primes::new().take(5).map(BigInt::from).collect::<Vec<_>>();
        let product = primes.iter().fold(BigInt::one(), |a, p| a * p);
        let x = [BigInt::zero(), BigInt::one()];
        assert_eq!(resultant(&x, &[-&product, BigInt::one()]), -product);
        // One or both leading coefficients vanish at the first prime.
        let p = &primes[0];
        let f = [BigInt::one(), p.clone()];
        for c in [BigInt::from(2), p.clone()] {
            assert_eq!(resultant(&f, &[BigInt::from(3), c.clone()]), p * BigInt::from(3) - c);
        }
    }

    #[test]
    fn resultant_discriminants() {
        let check = |f: &[BigInt], want: BigInt| {
            let df = f.iter().enumerate().skip(1).map(|(i, c)| c * BigInt::from(i)).collect::<Vec<_>>();
            assert_eq!(resultant(f, &df), want);
        };
        // Res(x^n+c, n x^(n-1)) = n^n c^(n-1).
        for n in 1..=16u32 {
            let mut f = vec![BigInt::zero(); n as usize + 1];
            f[0] = BigInt::from(-7);
            f[n as usize] = BigInt::one();
            check(&f, BigInt::from(n).pow(n) * f[0].pow(n - 1));
        }
        // For prime p, Phi_p = 1 + ... + x^(p-1), |disc| = p^(p-2).
        for p in [3, 5, 7, 11, 13, 31] {
            check(&vec![BigInt::one(); p as usize], BigInt::from(p).pow(p - 2));
        }
        // Phi_12 = x^4 - x^2 + 1, |disc| = 12^4 / (2^4 3^2).
        check(&[1, 0, -1, 0, 1].map(BigInt::from), BigInt::from(144));
    }

    fn rng(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn rand_poly(len: usize, bits: u32, s: &mut u64) -> ZPoly {
        let mut v: ZPoly = (0..len)
            .map(|_| {
                let mut x = BigInt::from(rng(s) >> (64 - bits.min(63)));
                let mut b = bits.min(63);
                while b < bits {
                    x = (x << 63) + BigInt::from(rng(s) >> 1);
                    b += 63;
                }
                if rng(s) & 1 == 1 {
                    -x
                } else {
                    x
                }
            })
            .collect();
        if v.last().map_or(false, |c| c.is_zero()) {
            *v.last_mut().unwrap() = BigInt::one();
        }
        v
    }

    #[test]
    fn kronecker_matches_classical() {
        let mut s = 4u64;
        for (la, lb, bits) in [(9, 9, 5), (20, 13, 60), (50, 50, 64), (100, 30, 1), (64, 64, 200), (300, 300, 30), (40, 40, 1000)] {
            let a = rand_poly(la, bits, &mut s);
            let b = rand_poly(lb, bits, &mut s);
            assert_eq!(mul(&a, &b), mul_classical(&a, &b), "{la}x{lb} {bits} bits");
            assert_eq!(mul(&a, &a), mul_classical(&a, &a));
        }
        // extreme digits: all coefficients -(2^k) or 2^k - 1
        for k in [1u32, 61, 62, 63, 64, 120, 130] {
            let a: ZPoly = (0..30).map(|i| if i % 3 == 0 { -(BigInt::one() << k) } else { (BigInt::one() << k) - 1 }).collect();
            assert_eq!(mul(&a, &a), mul_classical(&a, &a), "k={k}");
        }
    }

    /// The systematic review's POL: GCDHEU evaluates at 2^k with k from
    /// the smaller height; the taller polynomial must still be evaluated
    /// exactly.
    #[test]
    fn gcd_heuristic_with_taller_coefficients() {
        let z = |v: &[i64]| -> ZPoly { v.iter().map(|&c| BigInt::from(c)).collect() };
        // x (x - 1) (x + 17) = x^3 + 16 x^2 - 17 x, x (x - 1) = x^2 - x
        assert_eq!(gcd(&z(&[0, -17, 16, 1]), &z(&[0, -1, 1])), z(&[0, -1, 1]));
        // and against products of random factors with very different heights
        let mut s = 99u64;
        for _ in 0..300 {
            let g = rand_poly(1 + (rng(&mut s) % 4) as usize, 1 + (rng(&mut s) % 3) as u32, &mut s);
            let a = rand_poly(1 + (rng(&mut s) % 5) as usize, 1 + (rng(&mut s) % 40) as u32, &mut s);
            let b = rand_poly(1 + (rng(&mut s) % 5) as usize, 1 + (rng(&mut s) % 2) as u32, &mut s);
            if g.is_empty() || a.is_empty() || b.is_empty() {
                continue;
            }
            let (ga, gb) = (mul(&g, &a), mul(&g, &b));
            let h = gcd(&ga, &gb);
            // h is a common divisor, and the cofactors are coprime: their
            // gcd modulo some prime is constant (independent of gcd())
            let (qa, qb) = (divexact(&ga, &h).unwrap(), divexact(&gb, &h).unwrap());
            let coprime = Primes::ntt().take(4).any(|p| {
                let m = Modulus::new(p);
                nmod_poly::gcd(&reduce(&qa, &m), &reduce(&qb, &m), &m).len() == 1
            });
            assert!(coprime, "{:?} {:?} -> {:?}", ga, gb, h);
        }
    }

    #[test]
    fn gcd_of_products() {
        let mut s = 17u64;
        for (lg, la, bits) in [(1, 5, 10), (3, 10, 20), (10, 30, 40), (40, 40, 64), (25, 60, 150)] {
            let g = primitive_part(&rand_poly(lg, bits, &mut s));
            let a = rand_poly(la, bits, &mut s);
            let b = rand_poly(la + 3, bits, &mut s);
            let (ga, gb) = (mul(&g, &a), mul(&g, &b));
            let h = gcd(&ga, &gb);
            // g divides h, and h / g = gcd(a, b) which is almost always 1
            divexact(&h, &g).expect("g divides the gcd");
            let (ca, cb) = (divexact(&ga, &h).unwrap(), divexact(&gb, &h).unwrap());
            assert_eq!(gcd(&ca, &cb), vec![BigInt::one()], "cofactors coprime");
        }
        // content and coprime cases
        let a: ZPoly = [6, 12, 18].iter().map(|&x| BigInt::from(x)).collect();
        let b: ZPoly = [4, 8].iter().map(|&x| BigInt::from(x)).collect();
        assert_eq!(gcd(&a, &b), vec![BigInt::from(2)]);
        let x2m1: ZPoly = [-1, 0, 1].iter().map(|&x| BigInt::from(x)).collect();
        let xm1: ZPoly = [-1, 1].iter().map(|&x| BigInt::from(x)).collect();
        assert_eq!(gcd(&x2m1, &mul(&xm1, &xm1)), xm1);
    }
}
