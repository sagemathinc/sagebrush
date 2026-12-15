//! Native signed operations on short magnitudes. Keep one-word inputs and
//! two-word results in dashu's inline representation.
use dashu_base::DivRem;
use dashu_int::{IBig, Sign, UBig};

#[inline(always)]
pub(super) fn add(a: &IBig, b: &IBig, subtract: bool) -> IBig {
    let (sa, x) = a.as_sign_words();
    let (sb, y) = b.as_sign_words();
    let sb = if subtract { -sb } else { sb };
    // Keep only the inline lengths in the caller. Pass fixed arrays
    // for the double-word case so the callee needs no length checks.
    if let (Ok(x), Ok(y)) = (x.try_into(), y.try_into()) {
        return add_pair(sa, x, sb, y);
    }
    if let ([u], [v]) = (x, y) {
        return if sa == sb {
            IBig::from_parts_const(sa, *u as u128 + *v as u128)
        } else if u >= v {
            IBig::from_parts_const(sa, (u - v) as u128)
        } else {
            IBig::from_parts_const(sb, (v - u) as u128)
        };
    }
    add_large(a, b, subtract)
}

#[inline(never)]
fn add_pair(sa: Sign, x: &[u64; 2], sb: Sign, y: &[u64; 2]) -> IBig {
    let (a, b) = (pair(x), pair(y));
    if sa != sb {
        return IBig::from_parts_const(if a >= b { sa } else { sb }, a.abs_diff(b));
    }
    let (z, carry) = a.overflowing_add(b);
    if carry {
        // The carry makes the magnitude nonzero. Give the unsigned
        // result its sign directly, without normalizing a signed zero.
        let mag = UBig::from_words(&[z as u64, (z >> 64) as u64, 1]);
        if sa == Sign::Negative { -mag } else { IBig::from(mag) }
    } else {
        IBig::from_parts_const(sa, z)
    }
}

#[inline(never)]
fn add_large(a: &IBig, b: &IBig, subtract: bool) -> IBig {
    let (sa, x) = a.as_sign_words();
    let (sb, y) = b.as_sign_words();
    let sb = if subtract { -sb } else { sb };
    if x.len() == y.len() {
        match x.len() {
            3 => return sum::<3, 4>(sa, x, sb, y),
            4 => return sum::<4, 5>(sa, x, sb, y),
            _ => {}
        }
    }
    if subtract {
        a - b
    } else {
        a + b
    }
}

#[inline(always)]
fn pair(x: &[u64]) -> u128 {
    x[0] as u128 | ((x[1] as u128) << 64)
}

#[inline(always)]
fn sum<const N: usize, const OUT: usize>(sa: Sign, x: &[u64], sb: Sign, y: &[u64]) -> IBig {
    debug_assert_eq!(OUT, N + 1);
    let mut z = [0; OUT];
    let x = &x[..N];
    let y = &y[..N];
    if sa == sb {
        let mut carry = false;
        for i in 0..N {
            (z[i], carry) = x[i].carrying_add(y[i], carry);
        }
        z[N] = carry as u64;
        IBig::from_sign_words(sa, &z)
    } else {
        let (s, x, y) = if x.iter().rev().cmp(y.iter().rev()).is_lt() { (sb, y, x) } else { (sa, x, y) };
        let mut borrow = false;
        for i in 0..N {
            (z[i], borrow) = x[i].borrowing_sub(y[i], borrow);
        }
        IBig::from_sign_words(s, &z[..N])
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
    // Keep both results inline. With the top bit of a two-word
    // divisor set, the quotient magnitude is at most one.
    if x.len() == 2 {
        let n = pair(x);
        if let [d] = y {
            let d = *d as u128;
            return (IBig::from_parts_const(sa * sb, n / d), IBig::from_parts_const(sa, n % d));
        }
        if y.len() == 2 && y[1] >> 63 != 0 {
            let d = pair(y);
            let q = n >= d;
            return (IBig::from_parts_const(sa * sb, q as u128), IBig::from_parts_const(sa, if q { n - d } else { n }));
        }
        return a.div_rem(b);
    }
    // Size the scratch space by range. Larger dividends stay on dashu.
    if let [d] = y {
        if !d.is_power_of_two() {
            match x.len() {
                4..=5 => return by_word::<5>(sa, x, sb, *d),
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
    // Fixed divisor lengths allow unrolling the multiply-subtract.
    if x.len() > y.len() && x.len() - y.len() <= y.len() {
        match y.len() {
            2 => return divide::<2>(sa, x, sb, y),
            3 => return divide::<3>(sa, x, sb, y),
            4 => return divide::<4>(sa, x, sb, y),
            5 => return divide::<5>(sa, x, sb, y),
            6 => return divide::<6>(sa, x, sb, y),
            7 => return divide::<7>(sa, x, sb, y),
            8 => return divide::<8>(sa, x, sb, y),
            _ => {}
        }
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

// Knuth, The Art of Computer Programming, vol. 2, Algorithm D. The
// normalized dividend becomes the remainder, keeping the extra top word.
#[inline(never)]
fn divide<const N: usize>(sa: Sign, x: &[u64], sb: Sign, y: &[u64]) -> (IBig, IBig) {
    debug_assert_eq!(N, y.len());
    debug_assert!(N <= 8 && x.len() > N && x.len() <= 2 * N);
    let n = N;
    let m = x.len() - n;
    let mut u = [0u64; 17];
    let mut v = [0u64; N];
    let mut q = [0u64; 9];
    let shift = y[n - 1].leading_zeros();
    let shl = |a: &[u64], z: &mut [u64]| {
        let mut carry = 0;
        for (&word, out) in a.iter().zip(z) {
            let t = ((word as u128) << shift) | carry;
            *out = t as u64;
            carry = t >> 64;
        }
        carry as u64
    };
    if shift == 0 {
        u[..x.len()].copy_from_slice(x);
        v.copy_from_slice(y);
    } else {
        u[x.len()] = shl(x, &mut u);
        shl(y, &mut v);
    }
    let d = v[n - 1];
    let inv = (!((d as u128) << 64) / d as u128) as u64;
    let top = m + usize::from(u[x.len()] != 0 || u[x.len() - 1] >= d);
    for j in (0..top).rev() {
        let hi = u[j + n];
        let lo = u[j + n - 1];
        let mut digit = if hi < d { step(hi, lo, d, inv).0 } else { !0 };
        let mut borrow = 0u64;
        for (z, &w) in u[j..j + n].iter_mut().zip(&v) {
            let t = digit as u128 * w as u128 + borrow as u128;
            let (diff, b) = z.overflowing_sub(t as u64);
            *z = diff;
            borrow = (t >> 64) as u64 + b as u64;
        }
        // Without D3's second-digit test the estimate may be two too
        // high. Each add-back repays one unit of the high-word debt
        // when it carries out of the low n words.
        while borrow > hi {
            digit -= 1;
            let mut carry = false;
            for (z, &w) in u[j..j + n].iter_mut().zip(&v) {
                (*z, carry) = z.carrying_add(w, carry);
            }
            borrow -= carry as u64;
        }
        q[j] = digit;
    }
    if shift != 0 {
        let mut carry = 0;
        for z in u[..n].iter_mut().rev() {
            let next = *z << (64 - shift);
            *z = (*z >> shift) | carry;
            carry = next;
        }
    }
    if N == 2 {
        // At most four dividend words, so only the quotient can spill.
        let quotient = if q[2] == 0 {
            IBig::from_parts_const(sa * sb, pair(&q))
        } else {
            IBig::from_sign_words(sa * sb, &q[..3])
        };
        return (quotient, IBig::from_parts_const(sa, pair(&u)));
    }
    (IBig::from_sign_words(sa * sb, &q[..=m]), IBig::from_sign_words(sa, &u[..n]))
}
