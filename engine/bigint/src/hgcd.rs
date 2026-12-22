//! Subquadratic gcd: the half-gcd ("HGCD", Schonhage; Thull-Yap; Moller),
//! on dashu's integers, O(M(n) log n) instead of dashu's quadratic Lehmer
//! gcd for large inputs.
//!
//! `half(a, b)` returns a 2 x 2 integer matrix M of determinant +-1 with
//! (a, b) = M (a', b'), where a' >= b' >= 0 have about half the bits of a.
//! It works on the top bits: the matrix that halves the top half of (a, b)
//! takes (a, b) a quarter of the way, and a second recursion on the top
//! bits of the result takes it to half.
//!
//! Correctness does not depend on how good the matrices are: any integer
//! matrix of determinant +-1 preserves the gcd, and the reduced pair is
//! computed exactly from it.  A matrix found from truncated numbers can
//! only reduce less well (its results' signs and order are fixed by
//! negating or swapping columns), and the outer loop then takes a plain
//! division step, so the result is always right and progress is assured.

use dashu_base::{BitTest, DivRem, Gcd, UnsignedAbs};
use dashu_int::{IBig, UBig};

/// Below this many bits, `half` takes Euclidean steps in u128 arithmetic.
const BASE_BITS: usize = 126;
/// From this many bits on (the smaller operand), `gcd` uses the half-gcd;
/// below, dashu's Lehmer gcd is faster (crossover measured with bench/bigint:
/// about 800K bits).
pub const GCD_THRESHOLD_BITS: usize = 1 << 20;

/// (a; b) = M (a'; b'), M = [[m11, m12], [m21, m22]], det M = +-1: -1
/// when `neg`, kept as the matrices are formed (a quotient step's is -1, a
/// column negated or the columns swapped flip it), never recomputed.
struct Mat {
    m: [IBig; 4],
    neg: bool,
}

#[cfg(test)]
thread_local! {
    /// How many `dots` calls took the shared-transform path.
    static DOTS_SHARED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Sums of signed products: output k is the sum over its terms (i, j, neg)
/// of ops[i] ops[j], negated where `neg`.  When every operand is at the NTT's
/// size (crate::dashu_impl::NTT_MUL_WORDS words, as `mul_ibig` would
/// multiply each product by the NTT), the transforms are shared: each
/// operand transformed once, each output inverse-transformed once
/// (crate::ntt::sums_of_products); otherwise `mul_ibig`'s products, summed.
// (out of line: inlined into its four callers it moved code on paths that
// never reach it, xgcd's common-factor answers among them, measured)
#[inline(never)]
fn dots<const K: usize>(ops: &[&IBig], outs: [&[(usize, usize, bool)]; K]) -> [IBig; K] {
    #[cfg(target_pointer_width = "64")]
    if ops.iter().all(|x| x.bit_len() > (crate::dashu_impl::NTT_MUL_WORDS - 1) * 64) {
        #[cfg(test)]
        DOTS_SHARED.with(|c| c.set(c.get() + 1));
        let words: Vec<(bool, &[u64])> = ops
            .iter()
            .map(|x| {
                let (sign, w) = x.as_sign_words();
                // (dashu's Word is u64 on 64-bit targets)
                let w: &[u64] = w;
                (sign == dashu_base::Sign::Negative, w)
            })
            .collect();
        let mags: Vec<&[u64]> = words.iter().map(|&(_, w)| w).collect();
        // the operands' signs folded into each term's
        let signed: Vec<Vec<(usize, usize, bool)>> =
            outs.iter().map(|o| o.iter().map(|&(i, j, neg)| (i, j, neg ^ words[i].0 ^ words[j].0)).collect()).collect();
        let refs: Vec<&[(usize, usize, bool)]> = signed.iter().map(|o| o.as_slice()).collect();
        let mut r = crate::ntt::sums_of_products(&mags, &refs).into_iter().map(|(neg, w)| {
            let m = IBig::from(UBig::from_words(&w));
            if neg { -m } else { m }
        });
        return std::array::from_fn(|_| r.next().unwrap());
    }
    // (below the NTT's size: mul_ibig's products, summed, as before)
    let mm = crate::dashu_impl::mul_ibig;
    let term = |&(i, j, neg): &(usize, usize, bool)| {
        let p = mm(ops[i], ops[j]);
        if neg { -p } else { p }
    };
    outs.map(|o| match o {
        [] => IBig::ZERO,
        [t] => term(t),
        [t, rest @ ..] => rest.iter().fold(term(t), |acc, &(i, j, neg)| {
            let p = mm(ops[i], ops[j]);
            if neg { acc - p } else { acc + p }
        }),
    })
}

impl Mat {
    fn identity() -> Mat {
        Mat { m: [IBig::ONE, IBig::ZERO, IBig::ZERO, IBig::ONE], neg: false }
    }

    fn mul(&self, o: &Mat) -> Mat {
        let [a, b, c, d] = &self.m;
        let [e, f, g, h] = &o.m;
        // [[a, b], [c, d]] [[e, f], [g, h]], operands 0..8 = a, b, c, d, e, f, g, h
        let [m11, m12, m21, m22] = dots(
            &[a, b, c, d, e, f, g, h],
            [&[(0, 4, false), (1, 6, false)], &[(0, 5, false), (1, 7, false)], &[(2, 4, false), (3, 6, false)], &[(2, 5, false), (3, 7, false)]],
        );
        Mat { m: [m11, m12, m21, m22], neg: self.neg ^ o.neg }
    }

    /// self [[q, 1], [1, 0]]: two products, not the general product's eight.
    fn mul_step(&self, q: &IBig) -> Mat {
        let [m11, m12, m21, m22] = &self.m;
        let mm = crate::dashu_impl::mul_ibig;
        Mat { m: [mm(m11, q) + m12, m11.clone(), mm(m21, q) + m22, m21.clone()], neg: !self.neg }
    }

    fn det_is_one(&self) -> bool {
        !self.neg
    }

    /// (a', b') = M^-1 (a, b) = det [[m22, -m12], [-m21, m11]] (a, b).
    fn apply_inv(&self, a: &UBig, b: &UBig) -> (IBig, IBig) {
        let (a, b) = (IBig::from(a.clone()), IBig::from(b.clone()));
        let [m11, m12, m21, m22] = &self.m;
        // x = m22 a - m12 b, y = m11 b - m21 a; operands m11, m12, m21, m22, a, b
        let [x, y] = dots(&[m11, m12, m21, m22, &a, &b], [&[(3, 4, false), (1, 5, true)], &[(0, 5, false), (2, 4, true)]]);
        if self.det_is_one() {
            (x, y)
        } else {
            (-x, -y)
        }
    }

    /// Make (x, y) = M^-1 (a, b) satisfy x >= y >= 0, adjusting M's columns
    /// (negating a column negates that coordinate; swapping swaps them).
    fn normalize(&mut self, x: IBig, y: IBig) -> (UBig, UBig) {
        let (mut x, mut y) = (x, y);
        if x < IBig::ZERO {
            x = -x;
            self.m[0] = -std::mem::take(&mut self.m[0]);
            self.m[2] = -std::mem::take(&mut self.m[2]);
            self.neg = !self.neg;
        }
        if y < IBig::ZERO {
            y = -y;
            self.m[1] = -std::mem::take(&mut self.m[1]);
            self.m[3] = -std::mem::take(&mut self.m[3]);
            self.neg = !self.neg;
        }
        if x < y {
            std::mem::swap(&mut x, &mut y);
            self.m.swap(0, 1);
            self.m.swap(2, 3);
            self.neg = !self.neg;
        }
        (x.unsigned_abs(), y.unsigned_abs())
    }
}

fn bits(x: &UBig) -> usize {
    x.bit_len()
}

/// Euclidean steps on a >= b (both below 2^127) until b < 2^s, in machine
/// arithmetic: the matrix of the quotients.
fn euclid_small(a: &UBig, b: &UBig, s: usize) -> Mat {
    let (mut a, mut b) = (u128::try_from(a).unwrap(), u128::try_from(b).unwrap());
    // the entries stay below a's size, so they fit in i128
    let (mut m11, mut m12, mut m21, mut m22) = (1i128, 0i128, 0i128, 1i128);
    let mut neg = false;
    while 128 - b.leading_zeros() as usize > s {
        neg = !neg;
        let q = a / b;
        let r = a - q * b;
        let qi = q as i128;
        (m11, m12) = (qi * m11 + m12, m11);
        (m21, m22) = (qi * m21 + m22, m21);
        a = b;
        b = r;
    }
    Mat { m: [IBig::from(m11), IBig::from(m12), IBig::from(m21), IBig::from(m22)], neg }
}

/// M with (a, b) = M (a', b'), a' >= b' >= 0 of about half the bits of a
/// (a >= b).
fn half(a: &UBig, b: &UBig) -> Mat {
    let n = bits(a);
    let s = n / 2 + 1;
    if bits(b) <= s {
        return Mat::identity();
    }
    if n <= BASE_BITS {
        return euclid_small(a, b, s);
    }
    // the top half, halved, takes (a, b) to about 3n/4 bits
    let k1 = n / 2;
    let mut m1 = half(&(a >> k1), &(b >> k1));
    let (x, y) = m1.apply_inv(a, b);
    let (a1, b1) = m1.normalize(x, y);
    if bits(&b1) <= s {
        return m1;
    }
    // one division step, then the top of (b1, r), halved, takes it to n/2
    let (q, r) = (&a1).div_rem(&b1);
    let q = IBig::from(q);
    let mut m = m1.mul_step(&q);
    let (a2, b2) = (b1, r);
    if bits(&b2) <= s {
        return m;
    }
    let n2 = bits(&a2);
    let k2 = (2 * s).saturating_sub(n2).min(n2.saturating_sub(1));
    let m2 = half(&(&a2 >> k2), &(&b2 >> k2));
    m = m.mul(&m2);
    m
}

/// The multiple of the larger operand's bytes that [`gcd_peak_bytes`] and
/// [`xgcd_peak_bytes`] allow (see there).
pub const GCD_PEAK_PER_BYTE: u64 = 96;

/// The fixed part of [`gcd_peak_bytes`] and [`xgcd_peak_bytes`], by the
/// larger operand's size: 1 MiB from 2^16 bits (the multiplication tables
/// built near the dispatch sizes), 64 KiB below (no tables).
pub const fn gcd_peak_fixed_bytes(bits: u64) -> u64 {
    if bits >= 1 << 16 { 1 << 20 } else { 64 << 10 }
}

/// An upper bound on the bytes [`gcd`] allocates beyond its inputs, for
/// operands of `bits_a` and `bits_b` bits: [`GCD_PEAK_PER_BYTE`] (96) times
/// the larger operand's bytes, plus [`gcd_peak_fixed_bytes`].  None on
/// overflow (refuse: no such product fits anyway).  It bounds this
/// function's own allocations, not the facade's (`BigInt::gcd`,
/// `extended_gcd_metered`, `modinv_metered`), whose sign handling and
/// checks allocate more: `gcd_call_peak_bytes` in the crate root bounds
/// those.
///
/// For callers that admit memory before a gcd: the bytes live at once,
/// before the allocator's own overhead.  It covers the transforms' tables,
/// built inside the call when the cache doesn't hold them, and every route:
/// the half-gcd with its shared transforms, the divisions of a large
/// quotient, and dashu's Lehmer below the threshold.  Measured
/// (tests/ntt_local_peak.rs, each case with the table caches emptied first,
/// on 64-bit and 32-bit targets; random, Fibonacci, common-factor and
/// unequal operands from 2^10 to 2^22 bits, every multiple of 2^16 bits
/// from 2^18 to 2^22, multiples of 2^20 to 2^24, and sizes just past 2^k,
/// 3 2^k, 5 2^(k-1) and 7 2^(k-2) bits up to 2^25):
/// - at most 69.3 times the larger operand's bytes for gcd and 75.8 for
///   xgcd.  The worst cases are just past a transform length, whose
///   padding grows the products' transforms (75.8 at 17 2^16 bits); at
///   powers of two, at most 54.3;
/// - near the dispatch sizes, dashu's Lehmer just below the half-gcd
///   threshold builds multiplication tables of a fixed size (operands of
///   2^17 to 2^18 bits: 1.7 to 3.5 MB, up to 105 times the operand).  The
///   most beyond 96 times the operand is 307,256 bytes (xgcd of Fibonacci
///   numbers of 2^18 bits: 3,452,984 bytes against 3,145,728), which the
///   1 MiB covers about 3.4 times over.  Below 2^16 bits nothing is built,
///   and the peak is at most 14 times the operand.
pub const fn gcd_peak_bytes(bits_a: u64, bits_b: u64) -> Option<u64> {
    let bits = if bits_a > bits_b { bits_a } else { bits_b };
    let words = bits.div_ceil(64);
    match words.checked_mul(8 * GCD_PEAK_PER_BYTE) {
        Some(x) => x.checked_add(gcd_peak_fixed_bytes(bits)),
        None => None,
    }
}

/// An upper bound on the bytes [`xgcd`] allocates beyond its inputs, its
/// outputs included: the same as [`gcd_peak_bytes`] (measurements there),
/// and likewise this function's own, not the facade's.
pub const fn xgcd_peak_bytes(bits_a: u64, bits_b: u64) -> Option<u64> {
    gcd_peak_bytes(bits_a, bits_b)
}

/// gcd(a, b) by half-gcd reductions down to GCD_THRESHOLD_BITS, then dashu's.
pub fn gcd(a: &UBig, b: &UBig) -> UBig {
    gcd_from(a, b, GCD_THRESHOLD_BITS)
}

/// gcd with half-gcd reductions while the smaller operand has `threshold`
/// bits or more (tests use small thresholds to exercise the reductions).
fn gcd_from(a: &UBig, b: &UBig, threshold: usize) -> UBig {
    let (mut a, mut b) = if a >= b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) };
    loop {
        if b.is_zero() {
            return a;
        }
        if bits(&b) < threshold {
            return (&a).gcd(&b);
        }
        let n = bits(&a);
        if n - bits(&b) > 64 {
            // a large quotient: one division
            let r = &a % &b;
            (a, b) = (b, r);
            continue;
        }
        let mut m = half(&a, &b);
        let (x, y) = m.apply_inv(&a, &b);
        let (x, y) = m.normalize(x, y);
        if bits(&y) > n - n / 8 {
            // too little progress (cannot happen for exact matrices; a
            // safeguard): one division.  Progress is the smaller number's:
            // a pair that reaches (g, 0) in a few steps, a large common
            // factor g, keeps a's size and is done
            let r = &a % &b;
            (a, b) = (b, r);
        } else {
            (a, b) = (x, y);
        }
        crate::check_interrupt();
    }
}

/// Divisions `xgcd` takes before each half-gcd round (see there).
const PRE_DIVISIONS: usize = 4;

/// From this many bits on (the smaller operand), `xgcd` uses the half-gcd;
/// below, dashu's Lehmer extended gcd.  Measured (xgcd of full-width n-bit
/// pairs, one core): the two tie at 2^17 bits (17.9 ms each), and at 2^18
/// the half-gcd is faster (58 ms against 64).
pub const XGCD_THRESHOLD_BITS: usize = 1 << 18;

/// Where `xgcd`'s half-gcd rounds hand the reduced pair to dashu's extended
/// gcd: half the smaller operand's bits, at most this.  Measured (one core,
/// medians of 7): the best hand-over grows with n, 2^17 bits at n = 2^18
/// (58.8 ms against 64.6), 2^18 at 2^19 (159 against 226), 2^19 at 2^20
/// (391 against 803: handing over at the dispatch size, as before, left the
/// half-gcd almost nothing to do there).  From 2^21 on the hand-over stays at
/// 2^20, as before (2^19 measured within a few percent either way).
const XGCD_TAIL_MAX_BITS: usize = 1 << 20;

/// (g, x, y) with x a + y b = g = gcd(a, b), the cofactors those of the
/// Euclidean algorithm (|x| <= b / 2g and |y| <= a / 2g, as dashu's
/// gcd_ext gives them): half-gcd reductions down to `xgcd_tail(a, b)` bits,
/// keeping the product M of their matrices, then dashu's extended gcd on
/// the reduced pair, mapped back through M^-1.
pub fn xgcd(a: &UBig, b: &UBig) -> (UBig, IBig, IBig) {
    use dashu_base::ExtendedGcd;
    if a == b {
        // (dashu's convention, and (0, 0) without its gcd_ext, which panics)
        return (a.clone(), IBig::ONE, IBig::ZERO);
    }
    if bits(a).min(bits(b)) < XGCD_THRESHOLD_BITS {
        // (below the dispatch size, dashu's Lehmer as the facade would)
        return a.gcd_ext(b);
    }
    xgcd_from(a, b, xgcd_tail(a, b))
}

#[cfg(test)]
thread_local! {
    /// The hand-over `xgcd_from` last received, or None (dashu's path).
    static XGCD_TAIL_USED: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
}

/// The hand-over size of `xgcd` (see XGCD_TAIL_MAX_BITS).
fn xgcd_tail(a: &UBig, b: &UBig) -> usize {
    XGCD_TAIL_MAX_BITS.min(bits(a).min(bits(b)) / 2).max(1)
}

/// `xgcd` with half-gcd reductions while the smaller operand has
/// `threshold` bits or more (tests use small thresholds).
fn xgcd_from(a: &UBig, b: &UBig, threshold: usize) -> (UBig, IBig, IBig) {
    use dashu_base::ExtendedGcd;
    #[cfg(test)]
    XGCD_TAIL_USED.with(|c| c.set(Some(threshold)));
    if a < b {
        let (g, y, x) = xgcd_from(b, a, threshold);
        return (g, x, y);
    }
    if a == b {
        // (dashu's convention)
        return (a.clone(), IBig::ONE, IBig::ZERO);
    }
    // (only where the half-gcd would run: below the threshold dashu's
    // Lehmer is as fast, and a large quotient is one division there anyway)
    if bits(b) >= threshold.max(CF_MIN_BITS) && bits(a) - bits(b) <= 64 {
        if let Some(r) = common_factor(a, b) {
            return r;
        }
    }
    // (a, b) = m (x, y)
    let (mut x, mut y) = (a.clone(), b.clone());
    let mut m = Mat::identity();
    loop {
        if y.is_zero() || bits(&y) < threshold {
            break;
        }
        // a few divisions first, each linear (its quotient is small): a pair
        // whose remainders collapse (a large common factor, as (5g, 2g) ->
        // (2g, g) -> (g, 0)) ends in these, where a half-gcd would recurse
        // over the whole size; on other pairs they are Euclidean steps of
        // the many, beside a half-gcd's O(M(n) log n)
        let mut done = false;
        for _ in 0..PRE_DIVISIONS {
            if bits(&x) - bits(&y) > 64 {
                break;
            }
            let (q, r) = (&x).div_rem(&y);
            m = m.mul_step(&IBig::from(q));
            (x, y) = (y, r);
            if y.is_zero() || bits(&y) < threshold {
                done = true;
                break;
            }
        }
        if done {
            break;
        }
        let n = bits(&x);
        let step = if n - bits(&y) > 64 {
            None
        } else {
            let mut h = half(&x, &y);
            let (p, q) = h.apply_inv(&x, &y);
            let (p, q) = h.normalize(p, q);
            // (too little progress cannot happen for exact matrices; a
            // safeguard, as in gcd_from: one division instead; progress is
            // the smaller number's, so (g, 0) reached in a few steps counts)
            if bits(&q) > n - n / 8 { None } else { Some((h, p, q)) }
        };
        match step {
            Some((h, p, q)) => {
                m = m.mul(&h);
                (x, y) = (p, q);
            }
            None => {
                // one division: (x, y) = [[q, 1], [1, 0]] (y, r), det -1
                let (q, r) = (&x).div_rem(&y);
                m = m.mul_step(&IBig::from(q));
                (x, y) = (y, r);
            }
        }
        crate::check_interrupt();
    }
    // u x + v y = g on the reduced pair, and (x, y) = m^-1 (a, b) with
    // m^-1 = det m [[m22, -m12], [-m21, m11]]
    let (g, u, v) = (&x).gcd_ext(&y);
    let [m11, m12, m21, m22] = &m.m;
    let mm = crate::dashu_impl::mul_ibig;
    let [mut cx, mut cy] = dots(&[m11, m12, m21, m22, &u, &v], [&[(4, 3, false), (5, 2, true)], &[(5, 0, false), (4, 1, true)]]);
    if m.neg {
        (cx, cy) = (-cx, -cy);
    }
    // a / g and b / g from M and the reduced pair: (a, b) = M (x, y), and
    // x / g, y / g are small (below the cutoff) where a / g at full size
    // is a division of the whole numbers
    let gi = IBig::from(g.clone());
    // (ended at (g, 0), a collapse: x / g = 1 with no division at full size)
    let (xg, yg) = if y.is_zero() { (IBig::ONE, IBig::ZERO) } else { (IBig::from(x) / &gi, IBig::from(y) / &gi) };
    let [ag, bg] = dots(&[m11, m12, m21, m22, &xg, &yg], [&[(0, 4, false), (1, 5, false)], &[(2, 4, false), (3, 5, false)]]);
    debug_assert!(mm(&ag, &gi) == IBig::from(a.clone()) && mm(&bg, &gi) == IBig::from(b.clone()));
    let (cx, cy) = euclid_form(cx, cy, &ag, &bg);
    (g, cx, cy)
}

/// The bits of the operands' tops `common_factor` reads, and the smaller
/// operand's size from which `xgcd` tries it.
const CF_TOP_BITS: usize = 1024;
const CF_MIN_BITS: usize = 2 * CF_TOP_BITS;

#[cfg(test)]
thread_local! {
    /// `common_factor`'s outcomes (test counters): answered, and tried by
    /// the product check but refused (the pair took the half-gcd).
    static CF_ANSWERED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    static CF_REFUSED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };

}

/// Whether a Q = b P exactly, P and Q small (a few words).  One-word P and
/// Q: both products formed word by word from the bottom in one pass, nothing
/// allocated, refused at the first word that differs.  Longer P or Q: the
/// first STREAM_PREFIX columns are compared the same way (a candidate that
/// isn't the ratio differs there), and the allocated products decide the
/// rest, as their linear multiplication is faster than column sums.  The
/// columns below the first nonzero one of either product (the operands'
/// trailing zero words) are skipped after a scan.
fn proportional(a: &UBig, b: &UBig, p: &UBig, q: &UBig) -> bool {
    match stream_eq(a.as_words(), q.as_words(), b.as_words(), p.as_words(), STREAM_PREFIX) {
        Some(eq) => eq,
        None => a * q == b * p,
    }
}

/// Columns of a multiword check streamed before the products decide.
const STREAM_PREFIX: usize = 4;

/// x q = y p for little-endian words of either width (dashu's words), in
/// one pass of column sums; for multiword q or p, None (undecided) after
/// `limit` columns that agree.
// (out of line: inlined into common_factor it slowed unrelated paths by
// up to 5% through code layout, measured)
#[inline(never)]
fn stream_eq<W: Copy + Into<u64>>(x: &[W], q: &[W], y: &[W], p: &[W], limit: usize) -> Option<bool> {
    let bw = 8 * std::mem::size_of::<W>() as u32;
    let mask = if bw == 64 { u64::MAX as u128 } else { (1u128 << bw) - 1 };
    let tz = |v: &[W]| v.iter().position(|&w| w.into() != 0).unwrap_or(v.len());
    if let ([q0], [p0]) = (q, p) {
        // one-word P and Q (most ratios): a word times a word plus a carry
        // fits in 128 bits
        let (q0, p0) = ((*q0).into() as u128, (*p0).into() as u128);
        let word = |v: &[W], i: usize| v.get(i).map_or(0, |&w| w.into()) as u128;
        let (mut ca, mut cb) = (0u128, 0u128);
        for i in tz(x).min(tz(y))..x.len().max(y.len()) {
            let (ta, tb) = (word(x, i) * q0 + ca, word(y, i) * p0 + cb);
            if ta & mask != tb & mask {
                return Some(false);
            }
            (ca, cb) = (ta >> bw, tb >> bw);
        }
        return Some(ca == cb);
    }
    // (column k of x q has terms x[k - j] q[j] with k - j >= tz(x), j >= tz(q))
    let s = (tz(x) + tz(q)).min(tz(y) + tz(p));
    let n = (x.len() + q.len()).max(y.len() + p.len());
    // column k's sum with the carry in: (hi : lo), and the digit and carry out
    let col = |v: &[W], m: &[W], k: usize, carry: u128| -> (u64, u128) {
        let (mut lo, mut hi) = (carry, 0u128);
        let jlo = (k + 1).saturating_sub(v.len());
        for j in jlo..m.len().min(k + 1) {
            let t = v[k - j].into() as u128 * m[j].into() as u128;
            let (sum, o) = lo.overflowing_add(t);
            lo = sum;
            hi += o as u128;
        }
        ((lo & mask) as u64, (lo >> bw) | (hi << (128 - bw)))
    };
    let (mut ca, mut cb) = (0u128, 0u128);
    for k in s..=n {
        if k - s == limit {
            return None;
        }
        let (da, na) = col(x, q, k, ca);
        let (db, nb) = col(y, p, k, cb);
        if da != db {
            return Some(false);
        }
        (ca, cb) = (na, nb);
    }
    Some(ca == cb)
}

/// The extended gcd of a > b when a = P g and b = Q g with P and Q small
/// (a large common factor g): then P / Q is a convergent of the continued
/// fraction of a / b, and of the ratio of their tops (CF_TOP_BITS bits),
/// whose Euclidean remainder falls to the truncation's size at that step
/// (within the convergent's own size) where an ordinary pair's stays far
/// above it.  At that step, with P and Q within a third of the tops' bits,
/// one check decides: a Q = b P, two products by small numbers (P and Q up
/// to 341 bits, as (F_301 g, F_300 g)).  If it
/// holds, gcd(P, Q) = 1 (a convergent) makes g = a / P the gcd and P's and
/// Q's Euclidean cofactors a's and b's (the same quotients); otherwise, or
/// if no step falls that far, None, and the pair takes the half-gcd as any
/// other.  A pair the check refuses costs the two products; an ordinary
/// pair, the Euclidean steps on its tops.
fn common_factor(a: &UBig, b: &UBig) -> Option<(UBig, IBig, IBig)> {
    use dashu_base::ExtendedGcd;
    let sh = bits(a) - CF_TOP_BITS;
    let (mut r0, mut r1) = (a >> sh, b >> sh);
    // the convergents p_k / q_k of r0 / r1, (p_{k-2}, p_{k-1}), (q_{k-2}, q_{k-1})
    let (mut p0, mut p1) = (UBig::ZERO, UBig::ONE);
    let (mut q0, mut q1) = (UBig::ONE, UBig::ZERO);
    while !r1.is_zero() {
        let (c, r2) = (&r0).div_rem(&r1);
        let p2 = &c * &p1 + &p0;
        let q2 = &c * &q1 + &q0;
        let w = bits(&p2).max(bits(&q2));
        if w > CF_TOP_BITS / 3 {
            // beyond what the tops determine
            return None;
        }
        if bits(&r2) <= w + 8 {
            if !proportional(a, b, &p2, &q2) {
                #[cfg(test)]
                CF_REFUSED.with(|c| c.set(c.get() + 1));
                return None;
            }
            #[cfg(test)]
            CF_ANSWERED.with(|c| c.set(c.get() + 1));
            // (g is b when Q = 1: an exact multiple, no division)
            let g = if q2 == UBig::ONE { b.clone() } else if p2 == UBig::ONE { a.clone() } else { a / &p2 };
            // (a pending stop ends the call here, as the half-gcd's rounds
            // would have; the products and division above are linear)
            crate::check_interrupt();
            let (_, u, v) = (&p2).gcd_ext(&q2);
            let (u, v) = euclid_form(u, v, &IBig::from(p2), &IBig::from(q2));
            return Some((g, u, v));
        }
        (r0, r1) = (r1, r2);
        (p0, p1) = (p1, p2);
        (q0, q1) = (q1, q2);
    }
    None
}

/// The Euclidean cofactors of a >= b > 0 (dashu's gcd_ext's), given
/// a / g and b / g: from any x a + y b = g, x reduced into (-b/2g, b/2g]
/// and y moved with it.  The half-gcd's matrices are the Euclidean ones, so
/// this leaves its result as it is; it pins the form down should a
/// safeguard step (a plain division instead of a half-gcd matrix) ever
/// leave a different but valid pair.
fn euclid_form(x: IBig, y: IBig, ag: &IBig, bg: &IBig) -> (IBig, IBig) {
    if bg.is_zero() {
        return (x, y);
    }
    let mut r = &x % bg;
    if r < IBig::ZERO {
        r += bg;
    }
    if (&r << 1usize) > *bg {
        r -= bg;
    }
    let k = (&x - &r) / bg;
    (r, y + crate::dashu_impl::mul_ibig(&k, ag))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `dots` with shared transforms (every operand at the NTT's size)
    /// against `mul_ibig`'s products summed: signed operands, both orders
    /// of a product, an output with one term and with four, and an operand
    /// one word short of the size, which takes the products' path.
    #[test]
    fn dots_share_transforms_exactly() {
        const SHARED: usize = cfg!(target_pointer_width = "64") as usize;
        let mut seed = 0x646f_7473u64;
        let w = crate::dashu_impl::NTT_MUL_WORDS;
        let mm = crate::dashu_impl::mul_ibig;
        for round in 0..6 {
            let ops: Vec<IBig> = (0..6)
                .map(|i| {
                    let x = IBig::from(rand_ubig(64 * (w + (round * 397 + i * 131) % 900) - (i % 3), &mut seed) | (UBig::ONE << (64 * w)));
                    if (round + i) % 3 == 0 { -x } else { x }
                })
                .collect();
            let refs: Vec<&IBig> = ops.iter().collect();
            let outs: [&[(usize, usize, bool)]; 3] = [&[(3, 4, false), (1, 5, true)], &[(5, 0, false)], &[(0, 1, false), (2, 3, true), (4, 4, false), (5, 2, true)]];
            let before = DOTS_SHARED.with(|c| c.get());
            let got = dots(&refs, outs);
            // (shared on 64-bit targets; 32-bit ones keep the products)
            assert_eq!(DOTS_SHARED.with(|c| c.get()), before + SHARED, "round {round}: shared");
            for (k, o) in outs.iter().enumerate() {
                let want = o.iter().fold(IBig::ZERO, |acc, &(i, j, neg)| if neg { acc - mm(&ops[i], &ops[j]) } else { acc + mm(&ops[i], &ops[j]) });
                assert_eq!(got[k], want, "round {round} output {k}");
            }
        }
        // one operand a word short: the products' path, the same sums
        let small = IBig::from(rand_ubig(64 * (w - 1), &mut seed));
        let big = IBig::from(rand_ubig(64 * w + 5, &mut seed));
        let before = DOTS_SHARED.with(|c| c.get());
        let got = dots(&[&small, &big], [&[(0, 1, true), (1, 1, false)]]);
        assert_eq!(DOTS_SHARED.with(|c| c.get()), before, "below the size: not shared");
        assert_eq!(got[0], mm(&big, &big) - mm(&small, &big));
        // the cutoff exactly: every operand of NTT_MUL_WORDS words shares; one of a word fewer doesn't
        let at = IBig::from((UBig::ONE << (64 * w - 1)) | rand_ubig(64 * w - 1, &mut seed));
        let at2 = IBig::from((UBig::ONE << (64 * w - 1)) | rand_ubig(64 * w - 2, &mut seed));
        let under = IBig::from((UBig::ONE << (64 * (w - 1) - 1)) | rand_ubig(64 * (w - 1) - 1, &mut seed));
        let before = DOTS_SHARED.with(|c| c.get());
        let got = dots(&[&at, &at2], [&[(0, 1, false)]]);
        assert_eq!(DOTS_SHARED.with(|c| c.get()), before + SHARED, "exactly NTT_MUL_WORDS words: shared");
        assert_eq!(got[0], mm(&at, &at2));
        let before = DOTS_SHARED.with(|c| c.get());
        let got = dots(&[&at, &under], [&[(0, 1, true)]]);
        assert_eq!(DOTS_SHARED.with(|c| c.get()), before, "one operand a word under: not shared");
        assert_eq!(got[0], -mm(&at, &under));
        // the smallest operand of NTT_MUL_WORDS words, 2^(64 (w - 1)): shared (a gate one bit higher misses it)
        let least = IBig::from(UBig::ONE << (64 * (w - 1)));
        let before = DOTS_SHARED.with(|c| c.get());
        let got = dots(&[&least, &at], [&[(0, 1, false)]]);
        assert_eq!(DOTS_SHARED.with(|c| c.get()), before + SHARED, "the smallest NTT_MUL_WORDS-word operand: shared");
        assert_eq!(got[0], mm(&least, &at));
    }

    /// The half-gcd and the extended gcd at sizes whose matrices take the
    /// shared transforms (entries of 2^18 bits and more): the matrix of
    /// `half` maps the reduced pair back to the input exactly, with
    /// determinant +-1; gcd and xgcd agree with dashu's, xgcd's cofactors
    /// Euclid's (dashu's).
    #[test]
    fn shared_transforms_keep_the_half_gcd_exact() {
        use dashu_base::{ExtendedGcd, Gcd};
        let mut seed = 0x7368_6172_6564u64;
        let n = (1usize << 21) + 77;
        let (a, b) = (rand_ubig(n, &mut seed) | (UBig::ONE << (n - 1)), rand_ubig(n - 3, &mut seed));
        let before = DOTS_SHARED.with(|c| c.get());
        let mut m = half(&a, &b);
        let (x, y) = m.apply_inv(&a, &b);
        let (x, y) = m.normalize(x, y);
        let shared = cfg!(target_pointer_width = "64");
        assert!(!shared || DOTS_SHARED.with(|c| c.get()) > before, "the shared path ran");
        assert!(bits(&x) < n - n / 4 && x >= y);
        let mm = crate::dashu_impl::mul_ibig;
        let [m11, m12, m21, m22] = &m.m;
        let (xi, yi) = (IBig::from(x), IBig::from(y));
        assert_eq!(mm(m11, &xi) + mm(m12, &yi), IBig::from(a.clone()));
        assert_eq!(mm(m21, &xi) + mm(m22, &yi), IBig::from(b.clone()));
        let det = mm(m11, m22) - mm(m12, m21);
        assert_eq!(det, if m.neg { -IBig::ONE } else { IBig::ONE });
        // gcd and xgcd at 2^20 bits, a common factor of 2^17 bits too
        let g = rand_ubig(1 << 17, &mut seed) | UBig::ONE;
        for (a, b) in [
            (rand_ubig(1 << 20, &mut seed) | (UBig::ONE << ((1 << 20) - 1)), rand_ubig(1 << 20, &mut seed)),
            (&g * rand_ubig((1 << 20) - (1 << 17), &mut seed), &g * rand_ubig((1 << 20) - (1 << 17) - 9, &mut seed)),
        ] {
            let before = DOTS_SHARED.with(|c| c.get());
            assert_eq!(gcd_from(&a, &b, 1 << 18), (&a).gcd(&b));
            assert_eq!(xgcd_from(&a, &b, 1 << 18), (&a).gcd_ext(&b));
            assert!(!shared || DOTS_SHARED.with(|c| c.get()) > before, "the shared path ran");
        }
    }

    fn rand_ubig(bits: usize, seed: &mut u64) -> UBig {
        let words = bits.div_ceil(64);
        let mut bytes = Vec::with_capacity(words * 8);
        for _ in 0..words {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            bytes.extend_from_slice(&seed.to_le_bytes());
        }
        UBig::from_le_bytes(&bytes) >> (words * 64 - bits)
    }

    /// Against dashu's gcd: random pairs, pairs with a large common factor,
    /// unequal sizes, consecutive Fibonacci numbers (all quotients 1); the
    /// half-gcd path from 200 bits on, and at the production threshold.
    #[test]
    fn half_gcd_agrees_with_lehmer() {
        let mut seed = 0x1234_5678_9abc_def1u64;
        for &bits in &[130usize, 200, 1000, 4097, 30_000, 100_003, GCD_THRESHOLD_BITS + 777] {
            for &t in &[128usize, 1000, GCD_THRESHOLD_BITS] {
                for _ in 0..3 {
                    let a = rand_ubig(bits, &mut seed);
                    let b = rand_ubig(bits - 3, &mut seed);
                    assert_eq!(gcd_from(&a, &b, t), (&a).gcd(&b), "random, {} bits, threshold {}", bits, t);
                    let g = rand_ubig(bits / 3 + 1, &mut seed);
                    let (ga, gb) = (&a * &g, &b * &g);
                    assert_eq!(gcd_from(&ga, &gb, t), (&ga).gcd(&gb), "common factor, {} bits", bits);
                    let c = rand_ubig(bits / 2 + 1, &mut seed);
                    assert_eq!(gcd_from(&a, &c, t), (&a).gcd(&c), "unequal, {} bits", bits);
                }
                if bits > 50_000 {
                    break;
                }
            }
        }
        // Fibonacci numbers F_k, F_{k+1}: gcd 1 after k steps of quotient 1
        let (mut f0, mut f1) = (UBig::ZERO, UBig::ONE);
        for _ in 0..200_000 {
            let f2 = &f0 + &f1;
            f0 = f1;
            f1 = f2;
        }
        assert_eq!(gcd_from(&f1, &f0, 128), UBig::ONE);
        let g = rand_ubig(5000, &mut seed);
        assert_eq!(gcd_from(&(&f1 * &g), &(&f0 * &g), 1000), g);
    }

    /// The half-gcd's extended gcd gives dashu's cofactors exactly (and
    /// x a + y b = g): random pairs, a large common factor, unequal sizes,
    /// b dividing a, b / g = 2 (the tie of the symmetric range), equal
    /// operands, consecutive Fibonacci numbers; with small thresholds so the
    /// reductions and their matrices run, and signed operands as the facade
    /// gives them.
    #[test]
    fn xgcd_gives_dashus_cofactors() {
        use dashu_base::ExtendedGcd;
        let mut seed = 0x7867_6364_6865_6c70u64;
        let mut cases: Vec<(UBig, UBig)> = Vec::new();
        for bits in [300usize, 1000, 3000, 9000] {
            for _ in 0..4 {
                let a = rand_ubig(bits, &mut seed);
                let b = rand_ubig(bits - 3, &mut seed);
                cases.push((a.clone(), b.clone()));
                let g = rand_ubig(bits / 3 + 1, &mut seed);
                cases.push((&a * &g, &b * &g));
                let c = rand_ubig(bits / 2 + 1, &mut seed);
                cases.push((a.clone(), c));
                cases.push((&b * &g, g.clone()));
                // b / g = 2, the symmetric range's tie: (5g, 2g) -> (g, 1, -2)
                cases.push((&g * UBig::from(5u8), &g * UBig::from(2u8)));
                cases.push((a.clone(), a.clone()));
            }
        }
        let (mut f0, mut f1) = (UBig::ONE, UBig::ONE);
        for _ in 0..3000 {
            (f0, f1) = (f1.clone(), f0 + f1);
        }
        cases.push((f1.clone(), f0.clone()));
        for (a, b) in &cases {
            let want = a.gcd_ext(b);
            for threshold in [130usize, 200, 700] {
                let (g, x, y) = xgcd_from(a, b, threshold);
                assert_eq!(IBig::from(a.clone()) * &x + IBig::from(b.clone()) * &y, IBig::from(g.clone()), "bits {} {}", a.bit_len(), b.bit_len());
                assert_eq!((g.clone(), x.clone(), y.clone()), want, "bits {} {}, threshold {threshold}", a.bit_len(), b.bit_len());
                // signed, as the facade applies the signs
                for (sa, sb) in [(1i8, -1i8), (-1, 1), (-1, -1)] {
                    let (ia, ib) = (IBig::from(a.clone()) * IBig::from(sa), IBig::from(b.clone()) * IBig::from(sb));
                    let (gs, xs, ys) = (&ia).gcd_ext(&ib);
                    let (xx, yy) = (&x * IBig::from(sa), &y * IBig::from(sb));
                    assert_eq!((gs, xs, ys), (g.clone(), xx, yy), "signs {sa} {sb}, bits {}", a.bit_len());
                }
            }
        }
    }

    /// `euclid_form` takes any valid pair x a + y b = g to dashu's: the
    /// Euclidean pair shifted by k (b/g, -a/g) for k of either sign and
    /// large, comes back to it.
    #[test]
    fn euclid_form_restores_the_euclidean_cofactors() {
        use dashu_base::ExtendedGcd;
        let mut seed = 0x6575_636c_6964_666fu64;
        for bits in [70usize, 300, 2000] {
            let a = rand_ubig(bits, &mut seed);
            let b = rand_ubig(bits - 5, &mut seed);
            let g0 = rand_ubig(20, &mut seed);
            for (a, b) in [(a.clone(), b.clone()), (&a * &g0, &b * &g0)] {
                let (g, x, y) = (&a).gcd_ext(&b);
                let gi = IBig::from(g.clone());
                let (bg, ag) = (IBig::from(b.clone()) / &gi, IBig::from(a.clone()) / &gi);
                for k in [1i64, -1, 7, -1000, 1 << 40] {
                    let k = IBig::from(k);
                    let (xs, ys) = (&x + &k * &bg, &y - &k * &ag);
                    assert_eq!(euclid_form(xs, ys, &ag, &bg), (x.clone(), y.clone()), "bits {bits}, k {k}");
                }
            }
        }
    }

    /// The tie of the symmetric range, exactly: (5g, 2g) gives (g, 1, -2)
    /// (dashu's and Sage's), through the half-gcd at a small threshold and
    /// with g of many bits; and the pair, done in two quotient steps, is not
    /// thrown back as too little progress (the result comes from the
    /// half-gcd's matrix, the reduced pair (g, 0)).
    #[test]
    fn xgcd_tie_and_large_common_factor() {
        let mut seed = 0x7469_6531_7469_6532u64;
        for bits in [300usize, 5000, 40_000] {
            let g = rand_ubig(bits, &mut seed) | (UBig::ONE << (bits - 1));
            let (a, b) = (&g * UBig::from(5u8), &g * UBig::from(2u8));
            for threshold in [130usize, 1000] {
                assert_eq!(xgcd_from(&a, &b, threshold), (g.clone(), IBig::ONE, IBig::from(-2)), "bits {bits}, threshold {threshold}");
            }
        }
    }

    /// The determinant's sign kept with each matrix is its determinant:
    /// half's matrices (quotient steps, normalized columns, products) and
    /// the quotient step's product, checked against m11 m22 - m12 m21.
    #[test]
    fn kept_determinant_sign_is_the_determinant() {
        let det = |m: &Mat| { let [a, b, c, d] = &m.m; a * d - b * c };
        let mut seed = 0x6465_7473_6967_6e31u64;
        for bits in [100usize, 400, 2000, 9000] {
            for _ in 0..6 {
                let a = rand_ubig(bits, &mut seed);
                let b = rand_ubig(bits - 2, &mut seed);
                let (a, b) = if a >= b { (a, b) } else { (b, a) };
                let mut h = half(&a, &b);
                assert_eq!(det(&h), if h.neg { IBig::NEG_ONE } else { IBig::ONE }, "half, bits {bits}");
                let (x, y) = h.apply_inv(&a, &b);
                let _ = h.normalize(x, y);
                assert_eq!(det(&h), if h.neg { IBig::NEG_ONE } else { IBig::ONE }, "normalized, bits {bits}");
                let s = h.mul_step(&IBig::from(rand_ubig(70, &mut seed)));
                assert_eq!(det(&s), if s.neg { IBig::NEG_ONE } else { IBig::ONE }, "step, bits {bits}");
                let p = s.mul(&h);
                assert_eq!(det(&p), if p.neg { IBig::NEG_ONE } else { IBig::ONE }, "product, bits {bits}");
            }
        }
    }

    /// `common_factor` against dashu's extended gcd (the plain Euclidean
    /// answer): pairs P g, Q g (P, Q coprime, of 1 to 330 bits, both orders)
    /// are answered by it, with dashu's exact cofactors; P of 600 bits is
    /// beyond the tops it reads and falls back; perturbed pairs (P g + e, Q g)
    /// pass the remainder test but fail the product check and fall back;
    /// ordinary pairs never reach the check.  Every result equals dashu's.
    #[test]
    fn common_factor_fuzz_against_euclid() {
        use dashu_base::{ExtendedGcd, Gcd};
        let mut seed = 0x6366_6675_7a7a_6572u64;
        let counts = || (CF_ANSWERED.with(|c| c.get()), CF_REFUSED.with(|c| c.get()));
        let check = |a: &UBig, b: &UBig, what: &str| {
            let want = a.gcd_ext(b);
            assert_eq!(xgcd_from(a, b, 130), want, "{what}, bits {} {}", a.bit_len(), b.bit_len());
            assert_eq!(xgcd_from(b, a, 130), { let (g, x, y) = b.gcd_ext(a); (g, x, y) }, "{what}, swapped");
        };
        let coprime = |seed: &mut u64, bits: usize| -> (UBig, UBig) {
            loop {
                let p = rand_ubig(bits, seed) | UBig::ONE;
                let q = rand_ubig(bits.max(2) - 1, seed) | UBig::ONE;
                if !q.is_zero() && (&p).gcd(&q) == UBig::ONE && p > q {
                    return (p, q);
                }
            }
        };
        for gbits in [3000usize, 20_000] {
            let g = rand_ubig(gbits, &mut seed) | (UBig::ONE << (gbits - 1));
            // answered: P / Q within a third of the tops
            for pbits in [3usize, 20, 64, 200, 330] {
                for _ in 0..3 {
                    let (p, q) = coprime(&mut seed, pbits);
                    let before = counts();
                    check(&(&g * &p), &(&g * &q), "answered");
                    assert_eq!(counts().0 - before.0, 2, "pbits {pbits}: answered both orders");
                }
            }
            // beyond the tops: falls back, never refused (no check made)
            let (p, q) = coprime(&mut seed, 600);
            let before = counts();
            check(&(&g * &p), &(&g * &q), "beyond");
            assert_eq!(counts(), before, "beyond the tops: no answer, no check");
            // perturbed: the tops look like a collapse, the check refuses
            for e in [1u64, 12345, u64::MAX] {
                let (p, q) = coprime(&mut seed, 40);
                let before = counts();
                check(&(&g * &p + UBig::from(e)), &(&g * &q), "perturbed");
                let after = counts();
                assert_eq!(after.0, before.0, "perturbed by {e}: never answered");
                assert!(after.1 > before.1, "perturbed by {e}: refused by the check");
            }
            // ordinary pairs: no check
            for _ in 0..3 {
                let (a, b) = (rand_ubig(gbits + 50, &mut seed), rand_ubig(gbits + 40, &mut seed));
                let before = counts();
                check(&a, &b, "ordinary");
                assert_eq!(counts(), before, "ordinary pair reached the check");
            }
        }
        // the review's pairs, and the tie
        let g = (UBig::ONE << 9000usize) - UBig::ONE;
        check(&(&g * UBig::from(89u8)), &(&g * UBig::from(55u8)), "89g, 55g");
        assert_eq!(xgcd_from(&(&g * UBig::from(89u8)), &(&g * UBig::from(55u8)), 130), (g.clone(), IBig::from(-21), IBig::from(34)));
        assert_eq!(xgcd_from(&(&g * UBig::from(5u8)), &(&g * UBig::from(2u8)), 130), (g.clone(), IBig::ONE, IBig::from(-2)));
    }

    /// `proportional` decides a Q = b P exactly, against the products:
    /// proportional pairs (P g, Q g) with powers of two on P, Q and g (long
    /// zero runs), near misses (one word off, at the bottom, in the middle,
    /// at the top, and a carry out of the top), and the review's pairs: the
    /// 64-bit quotient gap and the 1,023-bit tight ratio, refused, and
    /// (2 g, g) with g a power of two, accepted.
    #[test]
    fn proportional_decides_the_products_exactly() {
        let mut seed = 0x7072_6f70_6f72_7431u64;
        let check = |a: &UBig, b: &UBig, p: &UBig, q: &UBig, what: &str| {
            let want = a * q == b * p;
            assert_eq!(proportional(a, b, p, q), want, "{what}: bits {} {} {} {}", a.bit_len(), b.bit_len(), p.bit_len(), q.bit_len());
            // the column sums alone, to the end
            assert_eq!(stream_eq(a.as_words(), q.as_words(), b.as_words(), p.as_words(), usize::MAX), Some(want), "{what}: streamed");
        };
        for round in 0..400 {
            // (a quarter with one-word P and Q, the short path)
            let bits = 1 + (seed % if round % 4 == 0 { 64 } else { 340 }) as usize;
            let mut p = rand_ubig(bits, &mut seed) | UBig::ONE;
            let mut q = rand_ubig(bits.max(2) - 1, &mut seed) | UBig::ONE;
            let g = rand_ubig(1 + (seed % 4000) as usize, &mut seed) | UBig::ONE;
            let (sp, sq, sg) = ((seed % 70) as usize, (seed / 70 % 70) as usize, (seed / 4900 % 3000) as usize);
            if round % 4 != 0 {
                p <<= sp;
                q <<= sq;
            }
            let g = g << sg;
            let (a, b) = (&g * &p, &g * &q);
            assert!(proportional(&a, &b, &p, &q), "proportional, shifts {sp} {sq} {sg}");
            assert_eq!(stream_eq(a.as_words(), q.as_words(), b.as_words(), p.as_words(), usize::MAX), Some(true), "streamed, shifts {sp} {sq} {sg}");
            // near misses: a word off at the bottom, the middle, the top
            let n = a.bit_len();
            for e in [0usize, n / 2, n.saturating_sub(1), n + 3] {
                check(&(&a ^ (UBig::ONE << e)), &b, &p, &q, "flipped bit");
            }
            check(&a, &b, &(&p + UBig::ONE), &q, "P + 1");
            check(&a, &b, &p, &(&q << 1), "2 Q");
        }
        let n = 5000usize;
        let b = UBig::ONE << n;
        let qq = (UBig::ONE << 64usize) + UBig::ONE;
        let a = &qq * &b + (UBig::ONE << (n - 1500));
        assert!(!proportional(&a, &b, &qq, &UBig::ONE), "the gap pair");
        // refused within the streamed prefix, before any product
        assert_eq!(stream_eq(a.as_words(), UBig::ONE.as_words(), b.as_words(), qq.as_words(), STREAM_PREFIX), Some(false), "the gap pair, prefix");
        let g = (UBig::ONE << 4000usize) - UBig::ONE;
        let q = (UBig::ONE << 1023usize) - UBig::ONE;
        let p = &q + UBig::from(2u8);
        assert!(!proportional(&(&p * &g), &(&q * &g), &UBig::ONE, &UBig::ONE), "the tight pair");
        let g = UBig::ONE << 70_000usize;
        assert!(proportional(&(&g * UBig::from(2u8)), &g, &UBig::from(2u8), &UBig::ONE), "(2g, g)");
        // and through xgcd: exact multiples answer with b itself
        use dashu_base::ExtendedGcd;
        for (pa, pb) in [(2u8, 1u8), (3, 1), (89, 55)] {
            let (x, y) = (&g * UBig::from(pa), &g * UBig::from(pb));
            assert_eq!(xgcd_from(&x, &y, 130), (&x).gcd_ext(&y), "{pa} g, {pb} g");
        }
    }

    /// `normalize` keeps the determinant's sign through each of its arms
    /// alone and together: the first coordinate negative (its column
    /// negated), the second negative, and the swap; from [[1, 6], [1, 5]]
    /// (determinant -1).
    #[test]
    fn normalize_keeps_the_determinant_sign_in_every_arm() {
        let det = |m: &Mat| { let [a, b, c, d] = &m.m; a * d - b * c };
        let i = IBig::from;
        for (x, y, what) in [(-4, 3, "first negative"), (4, -3, "second negative"), (3, 4, "swap"), (-4, -3, "both negative"), (-3, 4, "first negative, swap"), (3, -4, "second negative, swap"), (-3, -4, "both negative, swap"), (4, 3, "none")] {
            let mut m = Mat { m: [i(1), i(6), i(1), i(5)], neg: true };
            let (p, q) = m.normalize(i(x), i(y));
            assert!(p >= q, "{what}");
            assert_eq!(det(&m), if m.neg { IBig::NEG_ONE } else { IBig::ONE }, "{what}");
        }
    }

    /// The hand-over: half the smaller operand, at most 2^20 bits; and the
    /// dispatch at 2^18 bits hands over at 2^17.
    #[test]
    fn xgcd_hands_over_at_half_the_size_up_to_2_20() {
        let p = |e: usize| UBig::ONE << e;
        assert_eq!(xgcd_tail(&p(XGCD_THRESHOLD_BITS), &p(XGCD_THRESHOLD_BITS)), 1 << 17);
        assert_eq!(xgcd_tail(&p(1 << 19), &p(1 << 20)), 1 << 18);
        assert_eq!(xgcd_tail(&p(1 << 20), &p(1 << 22)), 1 << 19);
        assert_eq!(xgcd_tail(&p(1 << 22), &p(1 << 21)), 1 << 20);
        assert_eq!(xgcd_tail(&p(1 << 26), &p(1 << 26)), XGCD_TAIL_MAX_BITS);
    }

    /// `xgcd` itself takes these paths: below the dispatch size dashu's
    /// Lehmer (no half-gcd rounds), and from it the half-gcd handing over at
    /// `xgcd_tail` (half the size at 2^18 bits, 2^19 at 2^20); answers
    /// dashu's in each case.
    #[test]
    fn xgcd_dispatches_and_hands_over_as_measured() {
        use dashu_base::ExtendedGcd;
        let mut seed = 0x6469_7370_6174_6368u64;
        let used = |a: &UBig, b: &UBig| -> Option<usize> {
            XGCD_TAIL_USED.with(|c| c.set(None));
            assert_eq!(xgcd(a, b), a.gcd_ext(b), "bits {} {}", a.bit_len(), b.bit_len());
            XGCD_TAIL_USED.with(|c| c.get())
        };
        // below: 8,192 bits, and one bit short of the dispatch size
        let (a, b) = (rand_ubig(8192, &mut seed), rand_ubig(8190, &mut seed));
        assert_eq!(used(&a, &b), None, "8,192 bits took the half-gcd");
        let top = |n: usize, seed: &mut u64| rand_ubig(n, seed) | (UBig::ONE << (n - 1));
        let (a, b) = (top(XGCD_THRESHOLD_BITS, &mut seed), top(XGCD_THRESHOLD_BITS - 1, &mut seed));
        assert_eq!(used(&a, &b), None, "one bit short took the half-gcd");
        // at the dispatch size (a common factor, answered quickly): half
        let g = top(XGCD_THRESHOLD_BITS, &mut seed);
        let (a, b) = (&g * UBig::from(5u8), &g * UBig::from(2u8));
        assert_eq!(used(&a, &b), Some(XGCD_THRESHOLD_BITS / 2), "the hand-over at the dispatch size");
        // the smaller operand at exactly the dispatch size takes the half-gcd
        let g = top(XGCD_THRESHOLD_BITS - 1, &mut seed);
        let (a, b) = (&g * UBig::from(5u8), &g * UBig::from(2u8));
        assert_eq!(b.bit_len(), XGCD_THRESHOLD_BITS);
        assert_eq!(used(&a, &b), Some(XGCD_THRESHOLD_BITS / 2), "exactly the dispatch size");
        // zeros and equal operands: dashu's convention, no panic
        XGCD_TAIL_USED.with(|c| c.set(None));
        assert_eq!(xgcd(&UBig::ZERO, &UBig::ZERO), (UBig::ZERO, IBig::ONE, IBig::ZERO));
        let x = top(XGCD_THRESHOLD_BITS + 5, &mut seed);
        assert_eq!(xgcd(&x, &UBig::ZERO), (&x).gcd_ext(&UBig::ZERO));
        assert_eq!(xgcd(&UBig::ZERO, &x), (&UBig::ZERO).gcd_ext(&x));
        assert_eq!(xgcd(&x, &x), (x.clone(), IBig::ONE, IBig::ZERO));
    }
}
