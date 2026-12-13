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
    if subtract { a - b } else { a + b }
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
    // Equally many words and the divisor's high bit set imply |a| < 2|b|.
    if x.len() == y.len() && (3..=16).contains(&x.len()) && y[y.len() - 1] >> 63 != 0 {
        if x.iter().rev().cmp(y.iter().rev()).is_lt() {
            return (IBig::ZERO, a.clone());
        }
        return (IBig::from_parts_const(sa * sb, 1), if sa == sb { a - b } else { a + b });
    }
    a.div_rem(b)
}
