//! Native signed operations on short magnitudes. Keep one-word inputs and
//! two-word results in dashu's inline representation.
use dashu_base::DivRem;
use dashu_int::{IBig, Sign};

#[inline(always)]
pub(super) fn add(a: &IBig, b: &IBig, subtract: bool) -> IBig {
    let (sa, x) = a.as_sign_words();
    let (sb, y) = b.as_sign_words();
    if let ([u], [v]) = (x, y) {
        let s = if subtract { -sb } else { sb };
        return if sa == s {
            IBig::from_parts_const(sa, *u as u128 + *v as u128)
        } else if u >= v {
            IBig::from_parts_const(sa, (u - v) as u128)
        } else {
            IBig::from_parts_const(s, (v - u) as u128)
        };
    }
    fallback(a, b, subtract)
}

#[inline(never)]
fn fallback(a: &IBig, b: &IBig, subtract: bool) -> IBig {
    if subtract {
        a - b
    } else {
        a + b
    }
}

// The row carry fits one word: (B-1)^2 + 2(B-1) = B^2-1.
// Fixed lengths let the compiler unroll and keep the partial product local.
#[inline]
fn product<const N: usize, const OUT: usize>(s: Sign, x: &[u64], y: &[u64]) -> IBig {
    debug_assert_eq!(OUT, 2 * N);
    let mut z = [0u64; OUT];
    let x = &x[..N];
    let y = &y[..N];
    for (i, &a) in x.iter().enumerate() {
        let mut carry = 0;
        for (j, &b) in y.iter().enumerate() {
            let t = a as u128 * b as u128 + z[i + j] as u128 + carry;
            z[i + j] = t as u64;
            carry = t >> 64;
        }
        z[i + N] = carry as u64;
    }
    IBig::from_sign_words(s, &z)
}

// On EPYC 9B14 this won at 3–8 words for products and 3–4 for squares.
#[inline(never)]
pub(super) fn mul(s: Sign, x: &[u64], y: &[u64]) -> IBig {
    debug_assert_eq!(x.len(), y.len());
    match x.len() {
        3 => product::<3, 6>(s, x, y),
        4 => product::<4, 8>(s, x, y),
        5 => product::<5, 10>(s, x, y),
        6 => product::<6, 12>(s, x, y),
        7 => product::<7, 14>(s, x, y),
        8 => product::<8, 16>(s, x, y),
        _ => unreachable!(),
    }
}

#[inline(always)]
pub(super) fn div_rem(a: &IBig, b: &IBig) -> (IBig, IBig) {
    let (sa, x) = a.as_sign_words();
    let (sb, y) = b.as_sign_words();
    if let ([u], [v]) = (x, y) {
        return (IBig::from_parts_const(sa * sb, (u / v) as u128), IBig::from_parts_const(sa, (u % v) as u128));
    }
    // EPYC 9B14: reciprocal setup loses at four words and wins at eight.
    // Size the scratch space by range. Larger dividends stay on dashu.
    if let [d] = y {
        if !d.is_power_of_two() {
            match x.len() {
                6..=16 => return by_word::<16>(sa, x, sb, *d),
                17..=64 => return by_word::<64>(sa, x, sb, *d),
                65..=512 => return by_word::<512>(sa, x, sb, *d),
                513..=4096 => return by_word::<4096>(sa, x, sb, *d),
                _ => {}
            }
        }
    }
    // Equally many words and the divisor's high bit set imply |a| < 2|b|.
    if x.len() == y.len() && (3..=16).contains(&x.len()) && y[y.len() - 1] >> 63 != 0 {
        if x.iter().rev().cmp(y.iter().rev()).is_lt() {
            return (IBig::ZERO, a.clone());
        }
        return (IBig::from_parts_const(sa * sb, 1), if sa == sb { a - b } else { a + b });
    }
    a.div_rem(b)
}

// Möller and Granlund, Improved division by invariant integers, Algorithm 4
// (also used for reduction in nmod). d is normalized, hi < d, and v is
// floor((B^2-1)/d)-B. Both corrections must update the quotient too.
#[inline(always)]
fn step(hi: u64, lo: u64, d: u64, v: u64) -> (u64, u64) {
    let approx = v as u128 * hi as u128 + lo as u128;
    let q = ((approx >> 64) as u64).wrapping_add(hi);
    // Compute both candidates from the same estimate. Selecting the
    // remainder keeps a second correction off the usual dependency chain.
    let r = lo.wrapping_sub(q.wrapping_mul(d));
    let next = r.wrapping_sub(d);
    let take = next <= approx as u64;
    let r = if take { next } else { r };
    let q = q.wrapping_add(take as u64);
    if r >= d {
        correction(q, r, d)
    } else {
        (q, r)
    }
}

#[cold]
#[inline(never)]
fn correction(q: u64, r: u64, d: u64) -> (u64, u64) {
    (q + 1, r - d)
}

#[inline(never)]
fn by_word<const N: usize>(sa: Sign, x: &[u64], sb: Sign, divisor: u64) -> (IBig, IBig) {
    let shift = divisor.leading_zeros();
    let d = divisor << shift;
    // Remove the implicit B before dividing so the quotient fits one word.
    let v = (!((d as u128) << 64) / d as u128) as u64;
    let mut buf = [0; N];
    let q = &mut buf[..x.len()];
    let mut r = 0;
    // Division units belong to the caller, as for dashu. Poll on long
    // dividends. No temporary on the heap before constructing the result.
    for (i, (src, dst)) in x.rchunks(1024).zip(q.rchunks_mut(1024)).enumerate() {
        if i != 0 {
            sagebrush_interrupt::check_coarse();
        }
        if shift == 0 {
            for (&a, z) in src.iter().zip(dst).rev() {
                (*z, r) = step(r, a, d, v);
            }
        } else {
            // The normalized remainder has shift low zero bits, so
            // the carry-in from the next word can be merged directly.
            for (&a, z) in src.iter().zip(dst).rev() {
                (*z, r) = step(r | (a >> (64 - shift)), a << shift, d, v);
            }
        }
    }
    (IBig::from_sign_words(sa * sb, q), IBig::from_parts_const(sa, (r >> shift) as u128))
}
