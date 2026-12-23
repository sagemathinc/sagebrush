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
/// has at least this many bits and the longer twice as many; three times as
/// many when the quotient is the longer and the divisor under 11/8 of this.
/// Measured with examples/newton_time.rs, both lengths in steps of an
/// eighth of this.
pub const NEWTON_DIV_BITS: usize = 1 << 18;
/// Reciprocals of at most this many bits are by dashu's division.
const BASE_BITS: usize = 1 << 16;
/// The quotient's first words, up to this many, are by dashu's division when
/// the rest fill whole blocks; with two such blocks or more, up to an eighth
/// of a block besides.
const FIRST_WORDS: usize = 32;
/// The most corrections of one quotient block.
const FIXUPS: usize = 16;

/// Whether an `la`-bit integer over an `ld`-bit one is divided here.  The
/// quotient's length is taken as `la - ld`, the least it can be: it may
/// have one bit more, so one of exactly the least length can stay with
/// dashu's division.
#[inline]
pub fn newton_route(la: usize, ld: usize) -> bool {
    const B: usize = NEWTON_DIV_BITS;
    let lq = la.saturating_sub(ld);
    let longer = if lq > ld && ld < B / 8 * 11 { 3 * B } else { 2 * B };
    ld.min(lq) >= B && ld.max(lq) >= longer
}

/// About 2^(2k)/d, k the bit length of d.
fn reciprocal(d: &UBig) -> UBig {
    crate::check_interrupt();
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
    // (a little more than a whole number of greatest blocks, as when both
    // lengths are round, is dashu's division's: not worth one more block)
    let (whole, over) = (words / (k / W), words % (k / W));
    let first = match whole {
        0 => 0,
        1 if over > FIRST_WORDS => 0,
        _ if over > FIRST_WORDS + k / W / 8 => 0,
        _ => over,
    };
    let n = (words - first).div_ceil(k / W);
    let w = (words - first).div_ceil(n);
    let t = w * W;
    let x = reciprocal(&(d >> (k - t)));
    let aw = a.as_words();
    let mut q = vec![0 as Word; w * n + first];
    let mut r = UBig::from_words(aw.get(w * n..).unwrap_or(&[]));
    if first > 0 {
        let (qi, ri) = r.div_rem(d);
        let qw = qi.as_words();
        q[w * n..w * n + qw.len()].copy_from_slice(qw);
        r = ri;
    }
    let mut top = Vec::with_capacity(w + d.as_words().len());
    for i in (0..n).rev() {
        // (a product of these sizes need not check for a stop itself)
        crate::check_interrupt();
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
        crate::check_interrupt();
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
        crate::check_interrupt();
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
