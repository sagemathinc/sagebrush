//! Explicit CRT with room for a whole dot product in each accumulator.
//! For the coefficient bound and the NTT product see
//! W. Hart, Algorithms (private notes, Dec 2026), ch. 2, §2.8.

use super::{max_bits, trim, ZPoly};
use crate::cost::{Family, Local};
use crate::nmod::{mul_shoup, Modulus, Primes};
use sagebrush_bigint::{for_each_u64_limb, from_limbs, BigInt, Sign};

const B: u64 = 1 << 58;
const MASK: u64 = B - 1;
const TOP: u64 = 1 << 62;

// |c_i| < min(len) 2^(bits(a)+bits(b)) <= 2^(bound-1). Keep one
// more bit for rounding the CRT quotient. At most 64 base-B digits,
// so even 64 products of a digit and a residue sum to < 2^126.
fn prime_count(bound: u64) -> Option<usize> {
    let k = bound.checked_add(1)?.div_ceil(62);
    (k <= 64 * 58 / 62).then_some(k as usize)
}

// Pack magnitudes once for all primes. The last limb can contain a
// whole extra zero digit beyond width. Do not emit it into the next row.
fn digits(f: &[BigInt], work: &mut Local) -> Option<(Vec<u64>, usize)> {
    let width = max_bits(f).div_ceil(58).max(1) as usize;
    let mut data = Vec::new();
    data.try_reserve_exact(width.checked_mul(f.len())?).ok()?;
    for (i, x) in f.iter().enumerate() {
        if i % 512 == 0 {
            work.flush();
            sagebrush_interrupt::check_coarse();
        }
        let (mut acc, mut bits) = (0u128, 0);
        for_each_u64_limb(x, |w| {
            acc |= (w as u128) << bits;
            bits += 64;
            while bits >= 58 && data.len() < (i + 1) * width {
                data.push(acc as u64 & MASK);
                acc >>= 58;
                bits -= 58;
            }
        });
        if acc != 0 {
            data.push(acc as u64);
        }
        data.resize((i + 1) * width, 0);
        work.n(Family::Move, width as u64);
    }
    Some((data, width))
}

#[inline(always)]
fn dot(a: &[u64], b: &[u64]) -> u128 {
    assert_eq!(a.len(), b.len());
    // Fixed blocks give the compiler independent multiplies and a
    // straight-line tail even for odd prime counts.
    let mut sum = 0;
    let mut i = 0;
    macro_rules! block {
        ($size:expr) => {{
            let size = $size;
            if a.len() - i >= size {
                let x = &a[i..i + size];
                let y = &b[i..i + size];
                for j in 0..size {
                    sum += x[j] as u128 * y[j] as u128;
                }
                i += size;
            }
        }};
    }
    block!(64);
    block!(32);
    block!(16);
    block!(8);
    block!(4);
    block!(2);
    block!(1);
    assert_eq!(i, a.len());
    sum
}

fn residues(f: &[BigInt], data: &(Vec<u64>, usize), m: Modulus, scale: u64, work: &mut Local) -> Vec<u64> {
    let width = data.1;
    let mut powers = [0u64; 64];
    let powers = &mut powers[..width];
    // Montgomery powers scale R B^j mod p, R = 2^64. Since p = 1 mod
    // 2^32, p(2-p) = 1 mod R.
    let inv = 2u64.wrapping_sub(m.n);
    powers[0] = m.reduce_wide(scale, 0);
    for i in 1..width {
        powers[i] = m.mul(powers[i - 1], B);
    }
    work.n(Family::ModArith, width as u64);
    let mut out = Vec::with_capacity(f.len());
    for (block, rows) in f.chunks(512).enumerate() {
        work.flush();
        sagebrush_interrupt::check_coarse();
        for (x, d) in rows.iter().zip(data.0[block * 512 * width..].chunks_exact(width)) {
            // sum < 64 B p = R p. q p agrees in its low word,
            // hence p + (sum - q p)/R is in [0,2p). The NTT accepts
            // unreduced inputs, including 2p for a negated zero.
            let sum = dot(d, powers);
            let q = (sum as u64).wrapping_mul(inv);
            let r = (sum >> 64) as u64 + m.n - ((q as u128 * m.n as u128) >> 64) as u64;
            out.push(if x.sign() == Sign::Minus { 2 * m.n - r } else { r });
        }
        work.n(Family::MulSchool, (rows.len() * width) as u64);
        work.n(Family::ModArith, rows.len() as u64);
    }
    out
}

/// Product P and cofactors Q_j = P/p_j, in base B. All intermediate
/// products and division numerators are below B * 2^62.
fn product(primes: &[u64], work: &mut Local) -> Vec<u64> {
    let mut p = Vec::with_capacity((62 * primes.len()).div_ceil(58));
    p.push(1u64);
    for &m in primes {
        let mut carry = 0;
        work.n(Family::MulSchool, p.len() as u64);
        for d in &mut p {
            let t = *d as u128 * m as u128 + carry;
            *d = t as u64 & MASK;
            carry = t >> 58;
        }
        while carry != 0 {
            p.push(carry as u64 & MASK);
            carry >>= 58;
        }
    }
    p
}

fn cofactor(p: &[u64], m: Modulus, work: &mut Local) -> (Vec<u64>, u64) {
    let mut q = p.to_vec();
    let (mut rem, mut r) = (0u128, 0u64);
    for d in q.iter_mut().rev() {
        let t = (rem << 58) + *d as u128;
        *d = (t / m.n as u128) as u64;
        rem = t % m.n as u128;
        let v = ((r as u128) << 58) + *d as u128;
        r = m.reduce_wide((v >> 64) as u64, v as u64);
    }
    let (inv, steps) = m.inv_steps(r);
    work.n(Family::Div, q.len() as u64);
    work.n(Family::ModArith, q.len() as u64 + steps);
    (q, inv.unwrap())
}

// Evaluate sum y_j Q_j - round(sum y_j/p_j) P modulo B^n. Here
// 0 <= y_j < p_j. Replacing p_j by TOP and dropping the bottom 32
// bits of y_j costs at most 2^-10 + 2^-30 per term. P >= TOP^k
// (1-k/1024) >= (15/16) 2^(bound+1), so the true sum differs from
// the desired integer quotient by |c_i|/P < 4/15. Even with 64 terms
// the total error is < 1/2. No floating point or corrections needed.
fn reconstruct(cols: &[Vec<u64>], q: &[u64], minus_p: &[u64], i: usize) -> BigInt {
    let n = minus_p.len();
    let mut y = [0u64; 64];
    let y = &mut y[..cols.len()];
    let mut sum = 1u64 << 29;
    for (d, col) in y.iter_mut().zip(cols) {
        *d = col[i];
        sum += *d >> 32;
    }
    let quotient = sum >> 30;
    let mut words = [0u64; 64];
    let (mut buf, mut bits, mut len) = (0u128, 0, 0);
    let mut carry = 0;
    for (&d, row) in minus_p.iter().zip(q.chunks_exact(cols.len())) {
        // < 2^126 + 64 B + 2^69, including the incoming carry.
        let t = dot(y, row) + (quotient * d) as u128 + carry;
        carry = t >> 58;
        buf |= (t & MASK as u128) << bits;
        bits += 58;
        if bits >= 64 {
            words[len] = buf as u64;
            len += 1;
            buf >>= 64;
            bits -= 64;
        }
    }
    words[len] = buf as u64;
    let words = &mut words[..(58 * n).div_ceil(64)];
    let top = words.last_mut().unwrap();
    let extra = (64 - bits) % 64;
    let neg = *top >> (63 - extra) != 0;
    if neg {
        // Extend the sign to a full word, then take the magnitude.
        *top |= u64::MAX << (63 - extra);
        let mut one = 1;
        for w in &mut *words {
            let t = (!*w) as u128 + one;
            *w = t as u64;
            one = t >> 64;
        }
    }
    from_limbs(neg, words)
}

// Keep the conversion scratch out of small products and gcds.
#[inline(never)]
pub(super) fn mul(a: &[BigInt], b: &[BigInt], bound: u64) -> Option<ZPoly> {
    // This is a fast path inside the existing unmetered slice API.
    // Bigger products still go through MultiCrt. Only the current
    // prime's input residues are live alongside the packed inputs.
    let k = prime_count(bound)?;
    let primes: Vec<_> = Primes::ntt().take(k).collect();
    if primes.iter().any(|&p| !(TOP - TOP / 1024..TOP).contains(&p)) {
        return None;
    }
    sagebrush_interrupt::check_coarse();
    let mut work = Local::new();
    let mut p = product(&primes, &mut work);
    // B^n >= 2^bound, so the low n digits suffice even for a
    // negative coefficient (two's complement with 58 n bits).
    let n = bound.div_ceil(58) as usize;
    let mut cols = Vec::with_capacity(k);
    let mut cofactors = vec![0; k * n];
    {
        let x = digits(a, &mut work)?;
        let y = if std::ptr::eq(a, b) {
            None
        } else {
            Some(digits(b, &mut work)?)
        };
        for prime in primes {
            work.flush();
            sagebrush_interrupt::check();
            let m = Modulus::new(prime);
            let (q, w) = cofactor(&p, m, &mut work);
            work.n(Family::Move, n as u64);
            for (row, &d) in cofactors.chunks_exact_mut(k).zip(&q) {
                row[cols.len()] = d;
            }
            // Fold the CRT weight into the first reduction. A square
            // keeps its single forward transform and scales afterwards.
            let scale = if y.is_some() { w } else { 1 };
            let ra = residues(a, &x, m, scale, &mut work);
            let rb = y.as_ref().map(|v| residues(b, v, m, 1, &mut work));
            let mut col = crate::ntt::conv_ntt_prime(&ra, rb.as_ref().unwrap_or(&ra), prime);
            if y.is_none() {
                let wp = m.shoup(w);
                for chunk in col.chunks_mut(4096) {
                    work.flush();
                    sagebrush_interrupt::check_coarse();
                    for r in &mut *chunk {
                        *r = mul_shoup(*r, w, wp, prime);
                    }
                    work.n(Family::ModArith, chunk.len() as u64);
                }
            }
            cols.push(col);
        }
    }
    // -P modulo B^n. P is odd, so the low digit is nonzero.
    p.truncate(n);
    for d in &mut p {
        *d = MASK - *d;
    }
    p[0] += 1;
    let mut out = Vec::with_capacity(cols[0].len());
    let every = (1 << 16) / ((k + 3) * n);
    for i in 0..cols[0].len() {
        if i % every == 0 {
            work.flush();
            sagebrush_interrupt::check_coarse();
        }
        out.push(reconstruct(&cols, &cofactors, &p, i));
        work.n(Family::MulSchool, ((k + 1) * n) as u64);
        work.n(Family::Move, (2 * n) as u64);
    }
    Some(trim(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zpoly::{log2_ceil, mul_classical, mul_multimodular};

    #[test]
    fn prime_boundary() {
        assert_eq!(prime_count(3657), Some(59));
        assert_eq!(prime_count(3658), None);
        assert_eq!(prime_count(u64::MAX), None);
    }

    #[test]
    fn signed_digit_boundary() {
        // The central coefficient needs 2030 magnitude bits, exactly 35
        // digits. The sign must go in a further digit.
        let c = (BigInt::from(1) << 1013usize) - 1;
        let a = vec![c; 16];
        for b in [a.clone(), a.iter().map(|x| -x).collect()] {
            assert_eq!(mul(&a, &b, 2031).unwrap(), mul_classical(&a, &b));
        }
    }

    #[test]
    fn matches_general_crt() {
        let mut seed = 73u64;
        let mut random = |len, bits: usize| -> ZPoly {
            (0..len)
                .map(|_| {
                    let mut x = BigInt::from(1);
                    for _ in 0..bits.div_ceil(64) {
                        seed ^= seed << 13;
                        seed ^= seed >> 7;
                        seed ^= seed << 17;
                        x = (x << 64usize) + BigInt::from(seed);
                    }
                    let x = x >> (bits.div_ceil(64) * 64 - bits + 1);
                    if seed & 1 == 0 {
                        x
                    } else {
                        -x
                    }
                })
                .collect()
        };
        for (la, lb, ab, bb) in [
            (16, 17, 90, 90),
            (16, 259, 1, 3651),
            (100, 100, 1000, 1000),
            (1000, 1000, 1000, 1000),
            (16, 16, 925, 925), // 32 digits, no partial high word
            (16, 16, 1826, 1826),
        ] {
            let a = random(la, ab);
            let b = random(lb, bb);
            for rhs in [&b, &a] {
                let bound = max_bits(&a) + max_bits(rhs) + log2_ceil(la.min(rhs.len())) + 1;
                let expected = mul_multimodular(&a, rhs, bound);
                assert_eq!(mul(&a, rhs, bound).unwrap(), expected);
            }
        }
    }
    #[test]
    fn sign_bit_at_exact_digit_boundary() {
        // bound = 1013 + 1012 + 4 + 1 = 2030 = 58 * 35: no spare sign-extension bit, and the
        // central coefficient uses bit 2028.
        let a = vec![(BigInt::from(1) << 1013usize) - 1; 16];
        let b = vec![(BigInt::from(1) << 1012usize) - 1; 16];
        for rhs in [b.clone(), b.iter().map(|x| -x).collect()] {
            assert_eq!(mul(&a, &rhs, 2030).unwrap(), mul_classical(&a, &rhs));
        }
    }
}
