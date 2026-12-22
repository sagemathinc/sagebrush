//! Division of huge integers by Newton's reciprocal, on the crate's own
//! products (the NTT from a few thousand words): Brent and Zimmermann,
//! Modern Computer Arithmetic, 3.4 and 1.4.3.
//!
//! The reciprocal is only an estimate.  Each quotient is made exact by its
//! remainder: a = q d + r is computed in full, q moved until 0 <= r < d, so
//! no error bound is relied on for the answer.  An estimate further off
//! than FIXUPS (none is known) goes to dashu's division.

use crate::dashu_impl::mul_ubig;
use dashu_base::{BitTest, DivRem, UnsignedAbs};
use dashu_int::{IBig, UBig, Word};

/// Division is by the reciprocal when the shorter of divisor and quotient
/// has at least this many bits and the longer twice as many.  Measured with
/// examples/newton_time.rs on one core of an EPYC 9B14, against dashu's
/// division: 1.1 to 1.2 of its time at 2^18 by 2^18 bits, 1.0 at 1.5 2^18,
/// 0.6 at 2^19 by 2^19, 0.6 at 2^18 by 2^20 either way, 0.3 at 2^22.
pub const NEWTON_DIV_BITS: usize = 1 << 18;
/// Reciprocals of at most this many bits are by dashu's division.
const BASE_BITS: usize = 1 << 16;
/// The most corrections of one quotient block.
const FIXUPS: usize = 16;

/// Whether an `la`-bit integer over an `ld`-bit one is divided here.
#[inline]
pub fn newton_route(la: usize, ld: usize) -> bool {
    let lq = la.saturating_sub(ld);
    ld.min(lq) >= NEWTON_DIV_BITS && ld.max(lq) >= 2 * NEWTON_DIV_BITS
}

/// About 2^(2k)/d, k the bit length of d.
fn reciprocal(d: &UBig) -> UBig {
    let k = d.bit_len();
    if k <= BASE_BITS {
        return (UBig::ONE << (2 * k)) / d;
    }
    // (x of the top h bits: d x = 2^(k+h) - e with |e| about 2^k, and the
    // correction x e / 2^(2h) needs only e's top half)
    let h = k / 2 + 8;
    let x = reciprocal(&(d >> (k - h)));
    let e = (IBig::ONE << (k + h)) - IBig::from(mul_ubig(d, &x));
    let neg = e < IBig::ZERO;
    let c = mul_ubig(&x, &(e.unsigned_abs() >> (k - h))) >> (3 * h - k);
    let x = x << (k - h);
    if neg {
        x - c
    } else {
        x + c
    }
}

/// (q, r) with a = q d + r, 0 <= r < d, for a < 2^t d: x is the
/// reciprocal of d's top t bits.
fn block(a: UBig, d: &UBig, x: &UBig, t: usize) -> (UBig, UBig) {
    let k = d.bit_len();
    let mut q = mul_ubig(&(&a >> k), x) >> t;
    let p = mul_ubig(&q, d);
    let mut r = if p <= a {
        a - p
    } else {
        // (q too large)
        let mut over = p - &a;
        for i in 0.. {
            if i == FIXUPS {
                return a.div_rem(d);
            }
            q -= UBig::ONE;
            if over <= *d {
                break;
            }
            over -= d;
        }
        return if over == *d { (q, UBig::ZERO) } else { (q, d - over) };
    };
    for i in 0.. {
        if r < *d {
            break;
        }
        if i == FIXUPS {
            let (m, s) = r.div_rem(d);
            return (q + m, s);
        }
        r -= d;
        q += UBig::ONE;
    }
    (q, r)
}

/// (q, r) with a = q d + r and 0 <= r < d, d > 0, by the reciprocal
/// whatever the sizes ([`newton_route`] says where it is faster; a divisor
/// shorter than a word is dashu's).
pub fn div_rem(a: &UBig, d: &UBig) -> (UBig, UBig) {
    const W: usize = Word::BITS as usize;
    let (la, k) = (a.bit_len(), d.bit_len());
    if k < W {
        return a.div_rem(d);
    }
    if a < d {
        return (UBig::ZERO, a.clone());
    }
    // the quotient's words in equal blocks of w, each of at most k bits:
    // cut from the dividend's words and written to the quotient's in place,
    // so a long quotient costs no copies of the whole
    let words = (la - k + 1).div_ceil(W);
    let n = words.div_ceil(k / W);
    let w = words.div_ceil(n);
    let t = w * W;
    let x = reciprocal(&(d >> (k - t)));
    let aw = a.as_words();
    let mut q = vec![0 as Word; w * n];
    let mut r = UBig::from_words(aw.get(w * n..).unwrap_or(&[]));
    let mut top = Vec::with_capacity(w + d.as_words().len());
    for i in (0..n).rev() {
        // r 2^t + the block's words
        top.clear();
        top.extend_from_slice(&aw[(w * i).min(aw.len())..(w * (i + 1)).min(aw.len())]);
        top.resize(w, 0);
        top.extend_from_slice(r.as_words());
        let (qi, ri) = block(UBig::from_words(&top), d, &x, t);
        let qw = qi.as_words();
        q[w * i..w * i + qw.len()].copy_from_slice(qw);
        r = ri;
    }
    (UBig::from_words(&q), r)
}

// The operators' way in.  The division of short integers is a few
// nanoseconds, so what they pay is one comparison of the divisor's length,
// `large`; the rest is out of line.

/// Signed integers: the truncated quotient, and the remainder with the
/// dividend's sign.
pub(crate) mod signed {
    use super::*;
    #[inline(always)]
    pub(crate) fn large(d: &IBig) -> bool {
        d.as_sign_words().1.len() >= NEWTON_DIV_BITS / Word::BITS as usize
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn div_rem(a: &IBig, d: &IBig) -> (IBig, IBig) {
        if !newton_route(a.bit_len(), d.bit_len()) {
            return a.div_rem(d);
        }
        let (q, r) = super::div_rem(&a.unsigned_abs(), &d.unsigned_abs());
        let (na, nd) = (*a < IBig::ZERO, *d < IBig::ZERO);
        let (q, r) = (IBig::from(q), IBig::from(r));
        (if na != nd { -q } else { q }, if na { -r } else { r })
    }
}

/// Unsigned integers.
pub(crate) mod unsigned {
    use super::*;
    #[inline(always)]
    pub(crate) fn large(d: &UBig) -> bool {
        d.as_words().len() >= NEWTON_DIV_BITS / Word::BITS as usize
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn div_rem(a: &UBig, d: &UBig) -> (UBig, UBig) {
        if newton_route(a.bit_len(), d.bit_len()) {
            super::div_rem(a, d)
        } else {
            a.div_rem(d)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The estimate itself: 2^(2k) - d x is at most a few d, so a quotient
    /// needs only a correction or two (a poorer one would still be made
    /// exact, slowly, and no other test would see it).
    #[test]
    fn reciprocal_is_close() {
        let one = UBig::ONE;
        for k in [BASE_BITS + 1, 2 * BASE_BITS - 17, 2 * BASE_BITS, 5 * BASE_BITS + 3, 9 * BASE_BITS] {
            for d in [&one << (k - 1), (&one << k) - &one, (&one << (k - 1)) + (&one << (k / 2)) - &one, (&one << k) / UBig::from(3u8) * UBig::from(2u8)] {
                let k = d.bit_len();
                let e = (IBig::ONE << (2 * k)) - IBig::from(mul_ubig(&d, &reciprocal(&d)));
                assert!(e.unsigned_abs() <= UBig::from(4u8) * &d, "k {k}");
            }
        }
    }
}
