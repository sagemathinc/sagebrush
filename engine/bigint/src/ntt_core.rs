//! The transform machinery shared by the native and wasm limb widths.

use std::mem::size_of;
use std::ops::{Add, BitAnd, Shr, Sub};
use std::sync::{Arc, Mutex};

const BLOCK: usize = 1 << 12;

/// n zeros.  With TRY, None where the allocator has no room for them; without
/// it, never None (the program ends there, as for any `vec!`).
pub(crate) fn zeros<T: Clone + Default, const TRY: bool>(n: usize) -> Option<Vec<T>> {
    if !TRY {
        return Some(vec![T::default(); n]);
    }
    let mut v = room::<T, TRY>(n)?;
    v.resize(n, T::default());
    Some(v)
}

/// An empty vector with room for exactly n, as [`zeros`].
pub(crate) fn room<T, const TRY: bool>(n: usize) -> Option<Vec<T>> {
    if !TRY {
        return Some(Vec::with_capacity(n));
    }
    let mut v = Vec::new();
    v.try_reserve_exact(n).ok()?;
    Some(v)
}

/// What a call without TRY made (there is always something).
pub(crate) fn made<T>(x: Option<T>) -> T {
    x.expect("a call without TRY has no None")
}

// The work of this thread's transform products since it started, by kind:
// [butterflies and pointwise products, reductions mod p, words zero-filled].
// Cumulative and wrapping: a caller meters a product by the difference
// around it ([`units`]).
thread_local! {
    static UNITS: std::cell::Cell<[u64; 3]> = const { std::cell::Cell::new([0; 3]) };
}

#[inline]
fn tally(ntt: u64, reductions: u64, fills: u64) {
    UNITS.with(|u| {
        let v = u.get();
        u.set([v[0].wrapping_add(ntt), v[1].wrapping_add(reductions), v[2].wrapping_add(fills)]);
    });
}

/// This thread's transform-product work so far: [butterflies and pointwise
/// products, reductions mod p, words zero-filled], cumulative and wrapping.
/// The units of one product are the difference across it (wrapping_sub).
pub fn units() -> [u64; 3] {
    UNITS.with(|u| u.get())
}

/// Sets this thread's counters back to a value [`units`] gave: for
/// bookkeeping that runs inside a metered computation but is not part of
/// it (a progress forecast), restored when its scope ends.
#[doc(hidden)]
pub fn restore_units(v: [u64; 3]) {
    UNITS.with(|u| u.set(v));
}

/// Records `n` reductions mod p done outside the transforms (the CRT pass).
pub(crate) fn tally_reductions(n: u64) {
    tally(0, n, 0);
}

// (tests only: the word operations Table::new and conv_table perform,
// counted where they happen, against table_work's and conv_work's closed
// forms)
#[cfg(test)]
thread_local! {
    pub(crate) static WORK: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    // (the butterflies among them, for the 32-bit product's stage test)
    pub(crate) static BUTTERFLIES: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
#[cfg(test)]
fn count_butterflies(n: u64) {
    count(n);
    BUTTERFLIES.with(|c| c.set(c.get() + n));
}
#[cfg(not(test))]
#[inline(always)]
fn count_butterflies(_: u64) {}
#[cfg(test)]
pub(crate) fn count(n: u64) {
    WORK.with(|c| c.set(c.get() + n));
}
#[cfg(not(test))]
#[inline(always)]
pub(crate) fn count(_: u64) {}

/// A bound on [`Table::new`]'s word operations at `1 << log` points, N =
/// max(2^log, 2): two zero-filled N-pair vectors (4N), the upper-half fill
/// (at most N / 2 steps of two products and two writes: at most 2N), the lower levels'
/// pair copies (fewer than 2N), two half-length Shoup maps at 4 each (4N),
/// and the root and its inverse (two powers, at most 4 * 64 products).
pub const fn table_work(log: u32) -> Option<u64> {
    if log >= 63 {
        return None;
    }
    let n = if log == 0 { 2 } else { 1u64 << log };
    match n.checked_mul(16) {
        Some(x) => x.checked_add(512),
        None => None,
    }
}
/// A bound on [`conv_table`]'s word operations for a product of length
/// `len` (N = len padded to a power of two, `log` = log2 N): two loads (a
/// zero-filled N-word vector and at most N reductions each: 4N), two
/// forward transforms and one inverse (each level visits at most N / 2
/// columns, counting a partial butterfly as one), at most N pointwise
/// products and at most N final reductions. The bound is
/// 3 (N / 2) log N + 6N, here 3 (N / 2) log N + 8N + 64.
/// A word square stopping at four terms saves two stages per transform
/// (2N butterflies) and uses at most 10N/4 products instead of N.
/// The same bound includes its loads and final reductions.
pub const fn conv_work(log: u32) -> Option<u64> {
    if log >= 63 {
        return None;
    }
    let n = 1u64 << log;
    let butterflies = match (n / 2).checked_mul(3 * log as u64) {
        Some(x) => x,
        None => return None,
    };
    match n.checked_mul(8) {
        Some(x) => match butterflies.checked_add(x) {
            Some(y) => y.checked_add(64),
            None => None,
        },
        None => None,
    }
}
const CACHE_BYTES: usize = 1 << 28;
/// The tables table_cached has started building, over every cache.
pub(crate) static CACHE_BUILDS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

pub(crate) trait NttWord:
    num_traits::WrappingSub + Copy + Default + Ord + BitAnd<Output = Self> + Shr<u32, Output = Self>
    + Add<Output = Self> + Sub<Output = Self> + Send + Sync + 'static
{
    type Modulus: Copy + Send + Sync;
    fn from_usize(x: usize) -> Self;
    fn modulus(p: Self) -> Self::Modulus;
    fn reduce(x: Self, m: Self::Modulus) -> Self;
    fn mul_mod(a: Self, b: Self, m: Self::Modulus) -> Self;
    // Return (x,y) -> x y / n mod p, accepting and returning values in [0,2p).
    fn pointwise(n: usize, p: Self) -> impl Fn(Self, Self) -> Self;
    fn root(m: Self::Modulus, primitive_root: Self, log: u32) -> (Self, Self);
    fn shoup(w: Self, p: Self::Modulus) -> Self;
    fn mul_shoup_lazy(a: Self, w: Self, wp: Self, p: Self) -> Self;
}

pub(crate) struct Table<W: NttWord> {
    pub(crate) p: W,
    pub(crate) log: u32,
    modulus: W::Modulus,
    // At each level m, stream the m (twiddle, Shoup quotient) pairs together.
    tw: Vec<[W; 2]>,
    itw: Vec<[W; 2]>,
}

impl<W: NttWord> Table<W> {
    pub(crate) fn new(p: W, primitive_root: W, max_root_log: u32, log: u32) -> Table<W> {
        made(Self::build::<false>(p, primitive_root, max_root_log, log))
    }

    /// The table (with TRY, None where there is no memory for it).
    pub(crate) fn build<const TRY: bool>(p: W, primitive_root: W, max_root_log: u32, log: u32) -> Option<Table<W>> {
        assert!(log <= max_root_log);
        let n = 1usize << log;
        let modulus = W::modulus(p);
        let (root, iroot) = W::root(modulus, primitive_root, log);
        let mut tw = zeros::<[W; 2], TRY>(n.max(2))?;
        let mut itw = zeros::<[W; 2], TRY>(n.max(2))?;
        count(256 + 4 * n.max(2) as u64);
        let half = n / 2;
        let (mut w, mut iw) = (W::from_usize(1), W::from_usize(1));
        for j in 0..half {
            if j & (BLOCK - 1) == 0 {
                sagebrush_interrupt::check_coarse();
            }
            tw[half + j][0] = w;
            itw[half + j][0] = iw;
            count(4);
            w = W::mul_mod(w, root, modulus);
            iw = W::mul_mod(iw, iroot, modulus);
        }
        // Compute each Shoup quotient just once. Every lower level
        // subsamples the previous level, including the quotient. Poll
        // twice as often per pair on the two shorter Shoup passes.
        for v in [&mut tw, &mut itw] {
            for (j, pair) in v[half..n].iter_mut().enumerate() {
                if j & (BLOCK / 2 - 1) == 0 {
                    sagebrush_interrupt::check_coarse();
                }
                pair[1] = W::shoup(pair[0], modulus);
                count(4);
            }
        }
        let mut k = half / 2;
        while k >= 1 {
            for j in 0..k {
                if j & (BLOCK - 1) == 0 {
                    sagebrush_interrupt::check_coarse();
                }
                tw[k + j] = tw[2 * k + 2 * j];
                itw[k + j] = itw[2 * k + 2 * j];
                count(4);
            }
            k /= 2;
        }
        Some(Table {
            p,
            log,
            modulus,
            tw,
            itw,
        })
    }

    pub(crate) fn bytes(&self) -> usize {
        self.tw.len() * 4 * size_of::<W>()
    }
}

// Four independent products per iteration. On one Genoa core at 2^23
// bits, groups of four took 34.5 ms vs 35.6 for two and 41.1 for one.
// Truncated rows may end with one to three more columns.
#[inline(always)]
fn weighted<W: NttWord>(
    lo: &mut [W],
    hi: &mut [W],
    w: &[[W; 2]],
    butterfly: impl Fn(W, W, [W; 2]) -> (W, W),
) {
    let m = lo.len();
    assert!(hi.len() == m && w.len() == m);
    count_butterflies(m as u64);
    for ((l, h), roots) in lo
        .chunks_exact_mut(4)
        .zip(hi.chunks_exact_mut(4))
        .zip(w.chunks_exact(4))
    {
        for j in 0..4 {
            (l[j], h[j]) = butterfly(l[j], h[j], roots[j]);
        }
    }
    for j in m / 4 * 4..m {
        (lo[j], hi[j]) = butterfly(lo[j], hi[j], w[j]);
    }
}

#[inline(always)]
fn fold<W: NttWord>(x: W, p2: W) -> W {
    x.min(x.wrapping_sub(&p2))
}

// D. Harvey, "Faster arithmetic for number-theoretic transforms",
// sections 3-4 (modified butterflies). Forward DIF stays below 2p, inverse
// DIT below 4p. In each direction the Shoup input can use the full word.
// For the other arm min(x, x - 2p mod 2^word_bits) subtracts 2p exactly
// when it fits. All additions fit because 4p < 2^word_bits.
#[inline(always)]
fn layer<W: NttWord, const INV: bool>(lo: &mut [W], hi: &mut [W], w: &[[W; 2]], p: W, unit: bool) {
    let p2 = p + p;
    let sub = |x| fold(x, p2);
    weighted(lo, hi, w, |x, y, [r, rp]| {
        // A single column in a partial layer can have a non-unit weight.
        let mul = |a| if unit { sub(a) } else { W::mul_shoup_lazy(a, r, rp, p) };
        if INV {
            let (u, z) = (sub(x), mul(y));
            (u + z, u + p2 - z)
        } else {
            (sub(x + y), mul(x + p2 - y))
        }
    });
}

#[inline(always)]
fn stage<W: NttWord, const INV: bool>(a: &mut [W], tw: &[[W; 2]], p: W, m: usize) {
    let w = &tw[m..2 * m];
    for chunk in a.chunks_exact_mut(2 * m) {
        let (lo, hi) = chunk.split_at_mut(m);
        layer::<_, INV>(lo, hi, w, p, m == 1);
    }
}

// BASE = 1 for scalar spectra, 4 for cyclic four-term squares. The
// latter stop before the two innermost stages in both directions.
fn transform<W: NttWord, const INV: bool, const BASE: usize>(a: &mut [W], tw: &[[W; 2]], p: W) {
    let n = a.len();
    if n <= BASE {
        return;
    }
    if n > BLOCK {
        let (lo, hi) = a.split_at_mut(n / 2);
        if INV {
            transform::<_, INV, BASE>(lo, tw, p);
            transform::<_, INV, BASE>(hi, tw, p);
        }
        // At most BLOCK butterflies per outer chunk. Charge only completed chunks.
        for j in (0..n / 2).step_by(BLOCK) {
            sagebrush_interrupt::check_coarse();
            let k = j + BLOCK;
            layer::<_, INV>(&mut lo[j..k], &mut hi[j..k], &tw[n / 2 + j..n / 2 + k], p, false);
            tally(BLOCK as u64, 0, 0);
        }
        if !INV {
            transform::<_, INV, BASE>(lo, tw, p);
            transform::<_, INV, BASE>(hi, tw, p);
        }
        return;
    }
    let mut m = if INV { BASE } else { n / 2 };
    while m >= BASE && m < n {
        // Give the compiler constant strides for the innermost stages.
        match m {
            1 => stage::<_, INV>(a, tw, p, 1),
            2 => stage::<_, INV>(a, tw, p, 2),
            4 => stage::<_, INV>(a, tw, p, 4),
            8 => stage::<_, INV>(a, tw, p, 8),
            _ => stage::<_, INV>(a, tw, p, m),
        }
        m = if INV { m * 2 } else { m / 2 };
    }
    tally((n / 2) as u64 * (n / BASE).trailing_zeros() as u64, 0, 0);
}

fn dif<W: NttWord>(a: &mut [W], t: &Table<W>) {
    transform::<_, false, 1>(a, &t.tw, t.p);
}

fn dit<W: NttWord>(a: &mut [W], t: &Table<W>) {
    transform::<_, true, 1>(a, &t.itw, t.p);
}

// J. van der Hoeven, "The truncated Fourier transform and applications", §3.
// D. Harvey, "A cache-friendly truncated FFT", §§3–4.
// W. Hart, Algorithms (private notes, Dec 2026), ch. 2.4.
// Use a two-row split. Each column then has just one butterfly, with
// weight tw[h+j]. No extra Fourier value is needed from a partial row.
// Complete rows use the ordinary kernels. As in dif/dit, the table may
// be larger than this transform. No scratch beyond O(log N) stack frames.
#[inline(always)]
fn columns<W: NttWord>(
    lo: &mut [W],
    hi: &mut [W],
    range: std::ops::Range<usize>,
    mut run: impl FnMut(&mut [W], &mut [W], std::ops::Range<usize>),
) {
    for i in (range.start..range.end).step_by(BLOCK) {
        // Match dif/dit: a transform fitting in a block runs between
        // polls. Larger layers poll before each chunk, even a partial one.
        if lo.len() >= BLOCK {
            sagebrush_interrupt::check_coarse();
        }
        let end = range.end.min(i + BLOCK);
        run(&mut lo[i..end], &mut hi[i..end], i..end);
        tally((end - i) as u64, 0, 0);
    }
}

// First n entries in bit-reversed groups of BASE, with only a[..z]
// supplied. Inputs and outputs are below 2p. Complete groups ensure
// recursion stops before a split would separate their coefficients.
fn tft<W: NttWord, const BASE: usize>(a: &mut [W], z: usize, n: usize, t: &Table<W>) {
    debug_assert!(z % BASE == 0 && n % BASE == 0);
    debug_assert!(z > 0 && n > 0 && z.max(n) <= a.len());
    if z == a.len() && n == a.len() {
        transform::<_, false, BASE>(a, &t.tw, t.p);
        return;
    }
    let h = a.len() / 2;
    let (lo, hi) = a.split_at_mut(h);
    let p = t.p;
    let p2 = p + p;
    let both = z.saturating_sub(h);
    let live = z.min(h);
    if n <= h {
        columns(lo, hi, 0..both, |l, r, _| {
            for j in 0..l.len() {
                l[j] = fold(l[j] + r[j], p2);
            }
            count_butterflies(l.len() as u64);
        });
        tft::<_, BASE>(lo, live, n, t);
    } else {
        let w = &t.tw[h..];
        columns(lo, hi, 0..both, |l, r, k| layer::<_, false>(l, r, &w[k], p, false));
        // The lower input alone contributes to both rows.
        columns(lo, hi, both..live, |l, r, k| {
            weighted(l, r, &w[k], |x, _, [w, wp]| (x, W::mul_shoup_lazy(x, w, wp, p)));
        });
        tft::<_, BASE>(lo, live, h, t);
        tft::<_, BASE>(hi, live, n - h, t);
    }
}

// Let N = a.len() / BASE. Input is n transformed entries followed by
// implicit zeros or the remaining N-scaled coefficients (below 2p).
// Return N times the first n coefficients, below 4p. Each column is
// visited at most once per level, including mixed and one-sided pairs.
fn itft<W: NttWord, const BASE: usize>(a: &mut [W], n: usize, zeros: bool, t: &Table<W>) {
    debug_assert!(n > 0 && n <= a.len());
    if n == a.len() {
        transform::<_, true, BASE>(a, &t.itw, t.p);
        return;
    }
    let h = a.len() / 2;
    let (lo, hi) = a.split_at_mut(h);
    let p = t.p;
    let p2 = p + p;
    let right = n.saturating_sub(h);
    if n <= h {
        // Supply (N/2)*(x+y) for the missing part of the first row.
        if !zeros {
            columns(lo, hi, n..h, |l, r, _| {
                for j in 0..l.len() {
                    let s = fold(l[j] + r[j], p2);
                    let one = W::from_usize(1);
                    l[j] = (if s & one == one { s + p } else { s }) >> 1;
                }
                count_butterflies(l.len() as u64);
            });
        }
        itft::<_, BASE>(lo, n, zeros, t);
    } else {
        transform::<_, true, BASE>(lo, &t.itw, t.p);
    }
    // With u = (N/2)*(x+y) and v = N*y known, recover N*x = 2u-v and,
    // for a partial second row, its known tail w*(u-v).
    columns(lo, hi, right..n.min(h), |l, r, k| {
        weighted(l, r, &t.tw[h + k.start..h + k.end], |x, y, [w, wp]| {
            let u = fold(x, p2);
            let d = if zeros { u } else { fold(u + p2 - y, p2) };
            (u + d, if right == 0 { y } else { W::mul_shoup_lazy(d, w, wp, p) })
        });
    });
    if right != 0 {
        itft::<_, BASE>(hi, right, false, t);
        columns(lo, hi, 0..right, |l, r, k| {
            layer::<_, true>(l, r, &t.itw[h + k.start..h + k.end], p, false);
        });
    }
}

/// Square for the fixed word primes, x.len() >= 2. Splitting X^N - 1
/// down to X^4 - 1 lets us square each block with ten products. At
/// 2^23 bits four terms took 23.89 ms vs 24.77 for scalar points on
/// one Genoa core. Both prefixes round up to whole groups. The inverse
/// scales by N/4, so the CRT pass removes (N/4)/2^64.
pub(crate) fn word_square(x: &[u64], t: &Table<u64>, log: u32) -> Vec<u64> {
    debug_assert!(x.len() >= 2 && log <= t.log);
    let n = 1usize << log;
    let len = x.len() * 2 - 1;
    debug_assert_eq!(n, len.next_power_of_two());
    let p = t.p;
    let size = len.next_multiple_of(4);
    sagebrush_interrupt::check_coarse();
    // 6p > 2^64, so removing 4p then 2p suffices for a lazy input.
    let mut a = Vec::with_capacity(n);
    for chunk in x.chunks(BLOCK) {
        sagebrush_interrupt::check_coarse();
        a.extend(chunk.iter().map(|&x| fold(fold(x, 4 * p), 2 * p)));
        count(chunk.len() as u64);
        tally(0, chunk.len() as u64, 0);
    }
    if n == 4 {
        a.resize(4, 0);
        count((4 - x.len()) as u64);
        tally(0, 0, (4 - x.len()) as u64);
    } else {
        let half = n / 2;
        let zeros = (half - x.len()) as u64;
        // With a zero upper input row, emit the twisted prefix straight
        // from the raw limbs. Only the two missing tails need a fill.
        a.resize(half, 0);
        count(zeros);
        tally(0, 0, zeros);
        for (i, part) in x.chunks(BLOCK).enumerate() {
            sagebrush_interrupt::check_coarse();
            let start = half + i * BLOCK;
            a.extend(part.iter().zip(&t.tw[start..]).map(|(&x, &[w, wp])| u64::mul_shoup_lazy(x, w, wp, p)));
            count_butterflies(part.len() as u64);
            tally(part.len() as u64, 0, 0);
        }
        a.resize(n, 0);
        count(zeros);
        tally(0, 0, zeros);
        let z = x.len().next_multiple_of(4);
        let (lo, hi) = a.split_at_mut(half);
        sagebrush_interrupt::check_coarse();
        tft::<_, 4>(lo, z, half, t);
        sagebrush_interrupt::check_coarse();
        tft::<_, 4>(hi, z, size - half, t);
    }
    // Four products of inputs below 2p sum to z < 16p² < 4pR,
    // R = 2^64. Since (p-1)^2 is divisible by R, 1/p = 2-p mod R.
    // Thus (z-qp)/R is integral in (-p,4p), within the inverse's
    // lazy bound after a single borrow correction.
    let reduce = |z: u128| {
        let q = (z as u64).wrapping_mul(2u64.wrapping_sub(p));
        let (r, borrow) = ((z >> 64) as u64).overflowing_sub(((q as u128 * p as u128) >> 64) as u64);
        if borrow { r.wrapping_add(p) } else { r }
    };
    for chunk in a[..size].chunks_mut(BLOCK) {
        sagebrush_interrupt::check_coarse();
        for x in chunk.as_chunks_mut::<4>().0 {
            let [a, b, c, d] = x.map(u128::from);
            x[0] = reduce(a * a + c * c + 2 * (b * d));
            x[1] = reduce(2 * (a * b + c * d));
            x[2] = reduce(b * b + d * d + 2 * (a * c));
            x[3] = reduce(2 * (a * d + b * c));
        }
        let products = (chunk.len() / 4) as u64 * 10;
        count(products);
        tally(products, 0, 0);
    }
    sagebrush_interrupt::check_coarse();
    itft::<_, 4>(&mut a, size, true, t);
    sagebrush_interrupt::check_coarse();
    a.truncate(len);
    a
}

pub(crate) fn conv_table<W: NttWord>(a: &[W], b: &[W], t: &Table<W>) -> Vec<W> {
    made(conv_table_in::<W, false>(a, b, t))
}

/// [`conv_table`] (with TRY, None where there is no memory for it).
pub(crate) fn conv_table_in<W: NttWord, const TRY: bool>(a: &[W], b: &[W], t: &Table<W>) -> Option<Vec<W>> {
    let len = (a.len() + b.len()).saturating_sub(1);
    let log = len.next_power_of_two().trailing_zeros();
    assert!(log <= t.log);
    let n = 1usize << log;
    let p = t.p;
    // The truncated recursion requires two positive prefix lengths.
    if a.is_empty() || b.is_empty() {
        // (a pending Stop is seen before the zeros are allocated and charged, as on every other path)
        sagebrush_interrupt::check_coarse();
        let zero = zeros::<W, TRY>(len)?;
        count(len as u64);
        tally(0, 0, len as u64);
        return Some(zero);
    }
    let square = std::ptr::eq(a, b);
    // (the units are counted as each stage is done, never ahead of it: a
    // load's n zero-filled words and its inputs reduced; each transform's
    // butterflies, including partial ones; the prefix of pointwise products;
    // the len final reductions)
    let load = |x: &[W]| -> Option<Vec<W>> {
        count((n + x.len()) as u64);
        let mut f = zeros::<W, TRY>(n)?;
        // Shoup multiplication by one reduces any input word into [0, 2p).
        let one = W::from_usize(1);
        let wp = W::shoup(one, t.modulus);
        for (d, &s) in f.iter_mut().zip(x) {
            *d = W::mul_shoup_lazy(s, one, wp, p);
        }
        tally(0, x.len() as u64, n as u64);
        Some(f)
    };
    sagebrush_interrupt::check_coarse();
    let mut fa = load(a)?;
    sagebrush_interrupt::check_coarse();
    tft::<_, 1>(&mut fa, a.len(), len, t);
    let product = W::pointwise(n, p);
    if square {
        for x in &mut fa[..len] {
            *x = product(*x, *x);
        }
    } else {
        let mut fb = load(b)?;
        sagebrush_interrupt::check_coarse();
        tft::<_, 1>(&mut fb, b.len(), len, t);
        for (x, &y) in fa[..len].iter_mut().zip(&fb) {
            *x = product(*x, y);
        }
    }
    count(len as u64);
    tally(len as u64, 0, 0);
    sagebrush_interrupt::check_coarse();
    // The scale is 1/N. All coefficients from len through N-1 are zero.
    itft::<_, 1>(&mut fa, len, true, t);
    sagebrush_interrupt::check_coarse();
    fa.truncate(len);
    count(len as u64);
    let p2 = p + p;
    for x in &mut fa {
        *x = (*x).min(x.wrapping_sub(&p2));
        *x = (*x).min(x.wrapping_sub(&p));
    }
    tally(0, len as u64, 0);
    Some(fa)
}

/// x loaded and forward-transformed at 2^log points (log <= the table's),
/// each value then in [0, p): an operand of [`accumulate`], transformed once
/// for every product it is in.  Counted as conv_table counts a load and a
/// forward transform.
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub(crate) fn forward<W: NttWord>(x: &[W], t: &Table<W>, log: u32) -> Vec<W> {
    assert!(log <= t.log);
    let n = 1usize << log;
    count((n + x.len()) as u64);
    let mut f = vec![W::default(); n];
    for (d, &s) in f.iter_mut().zip(x) {
        *d = W::reduce(s, t.modulus);
    }
    tally(0, x.len() as u64, n as u64);
    sagebrush_interrupt::check_coarse();
    dif(&mut f, t);
    let p = t.p;
    for v in &mut f {
        if *v >= p {
            *v = *v - p;
        }
    }
    f
}

/// The cyclic convolution of a and a kept operand, modulo X^n - 1 with n =
/// fb.len() (a power of two, at most the table's): `fb` from [`forward`] at
/// n points, a at most n coefficients.  The first `out` (<= n)
/// coefficients, each in [0, p).  Counted as conv_table counts a load, a
/// forward and an inverse transform, its pointwise products and its final
/// reductions: one transform fewer than [`conv_table`].
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub(crate) fn conv_with_forward<W: NttWord>(a: &[W], fb: &[W], t: &Table<W>, out: usize) -> Vec<W> {
    let n = fb.len();
    assert!(n.is_power_of_two() && n.trailing_zeros() <= t.log && a.len() <= n && out <= n);
    let mut fa = forward(a, t, n.trailing_zeros());
    let product = W::pointwise(n, t.p);
    count(n as u64);
    for (x, &y) in fa.iter_mut().zip(fb) {
        *x = product(*x, y);
    }
    tally(n as u64, 0, 0);
    sagebrush_interrupt::check_coarse();
    finish(fa, t, out)
}

/// A zeroed accumulator of 2^log points for [`accumulate`] (counted as a
/// load's zero fill).
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub(crate) fn accumulator<W: NttWord>(log: u32) -> Vec<W> {
    let n = 1usize << log;
    count(n as u64);
    tally(0, 0, n as u64);
    vec![W::default(); n]
}

/// acc += sign * a * b / 2^log pointwise, modulo p (a and b from
/// [`forward`] at acc's 2^log points, `true` subtracting); acc stays in
/// [0, p).  Counted as conv_table counts its pointwise products.
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub(crate) fn accumulate<W: NttWord>(acc: &mut [W], a: &[W], b: &[W], neg: bool, t: &Table<W>) {
    let n = acc.len();
    assert!(n.is_power_of_two() && n.trailing_zeros() <= t.log && a.len() == n && b.len() == n);
    let p = t.p;
    let product = W::pointwise(n, p);
    count(n as u64);
    for i in 0..n {
        let mut y = product(a[i], b[i]);
        if y >= p {
            y = y - p;
        }
        let x = acc[i];
        acc[i] = if neg {
            if x >= y { x - y } else { x + p - y }
        } else {
            let s = x + y;
            if s >= p { s - p } else { s }
        };
    }
    tally(n as u64, 0, 0);
    sagebrush_interrupt::check_coarse();
}

/// The inverse transform of an accumulator: its first `len` coefficients,
/// each in [0, p).  Counted as conv_table counts its inverse transform and
/// its final reduction.
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub(crate) fn finish<W: NttWord>(mut acc: Vec<W>, t: &Table<W>, len: usize) -> Vec<W> {
    assert!(len <= acc.len());
    let p = t.p;
    dit(&mut acc, t);
    sagebrush_interrupt::check_coarse();
    acc.truncate(len);
    count(len as u64);
    let p2 = p + p;
    for x in &mut acc {
        if *x >= p2 {
            *x = *x - p2;
        }
        if *x >= p {
            *x = *x - p;
        }
    }
    tally(0, len as u64, 0);
    acc
}

/// The convolution of a and b at exactly the table's 2^log points, for a
/// product of at most 2^log + 1 coefficients: when it has 2^log + 1, the
/// last, a_last b_last, wraps onto index 0 and is taken off there (modulo
/// p), and the caller adds it back exactly.  The first min(len, 2^log)
/// coefficients, each in [0, p).  Counted as conv_table at 2^log points
/// (one more for the fold).  With TRY, None where there is no memory for it.
#[cfg_attr(not(any(test, target_pointer_width = "32")), allow(dead_code))]
pub(crate) fn conv_table_cyclic<W: NttWord, const TRY: bool>(a: &[W], b: &[W], t: &Table<W>) -> Option<Vec<W>> {
    let len = a.len() + b.len() - 1;
    let n = 1usize << t.log;
    assert!(len <= n + 1);
    let p = t.p;
    // (counted as conv_table, stage by stage as done: two loads, three
    // transforms, n pointwise products, min(len, n) final reductions, and
    // the fold's product)
    let load = |x: &[W]| -> Option<Vec<W>> {
        count((n + x.len()) as u64);
        let mut f = zeros::<W, TRY>(n)?;
        for (d, &s) in f.iter_mut().zip(x) {
            *d = W::reduce(s, t.modulus);
        }
        tally(0, x.len() as u64, n as u64);
        Some(f)
    };
    sagebrush_interrupt::check_coarse();
    let mut fa = load(a)?;
    sagebrush_interrupt::check_coarse();
    dif(&mut fa, t);
    let fb = if std::ptr::eq(a, b) {
        None
    } else {
        let mut fb = load(b)?;
        sagebrush_interrupt::check_coarse();
        dif(&mut fb, t);
        Some(fb)
    };
    let product = W::pointwise(n, p);
    count(n as u64);
    for i in 0..n {
        let x = if fa[i] >= p { fa[i] - p } else { fa[i] };
        let y0 = fb.as_ref().map_or(x, |v| v[i]);
        let y = if y0 >= p { y0 - p } else { y0 };
        fa[i] = product(x, y);
    }
    tally(n as u64, 0, 0);
    drop(fb);
    sagebrush_interrupt::check_coarse();
    dit(&mut fa, t);
    sagebrush_interrupt::check_coarse();
    let kept = len.min(n);
    fa.truncate(kept);
    count(kept as u64 + 1);
    let p2 = p + p;
    for x in &mut fa {
        if *x >= p2 {
            *x = *x - p2;
        }
        if *x >= p {
            *x = *x - p;
        }
    }
    if len == n + 1 {
        // (index 0 holds c_0 + c_n, c_n = a_last b_last: take it off)
        let top = W::mul_mod(W::reduce(a[a.len() - 1], t.modulus), W::reduce(b[b.len() - 1], t.modulus), t.modulus);
        fa[0] = if fa[0] >= top { fa[0] - top } else { fa[0] + p - top };
        tally(0, 1, 0);
    }
    tally(0, kept as u64, 0);
    Some(fa)
}

fn table_bytes<W: NttWord>(t: &Table<W>) -> usize {
    t.bytes()
}

pub(crate) fn cache_stats<W: NttWord>(cache: &Mutex<Vec<Arc<Table<W>>>>) -> (usize, usize) {
    let cache = cache.lock().unwrap_or_else(|e| e.into_inner());
    (cache.len(), cache.iter().map(|t| table_bytes(t)).sum())
}

pub(crate) fn table_cached<W: NttWord>(
    cache: &Mutex<Vec<Arc<Table<W>>>>,
    p: W,
    primitive_root: W,
    max_root_log: u32,
    log: u32,
    max_tables: usize,
) -> Arc<Table<W>> {
    // Nothing under this lock (including Table::new) may reserve through
    // the ledger. Its reclaimer takes this same lock to evict the tables.
    let mut cache = cache.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(i) = cache.iter().position(|t| t.p == p && t.log >= log) {
        let t = cache.remove(i);
        cache.push(t.clone());
        return t;
    }
    // Built under the lock, so concurrent misses never build the same large
    // table twice.  Natively a Stop (or any panic) inside Table::new is
    // caught here: the partial table has dropped, the guard is released
    // normally (the mutex is not poisoned, nothing was published), and the
    // same payload continues outside the critical section.  In WebAssembly
    // a panic traps instead and the host discards the whole engine
    // instance, this cache with it.
    CACHE_BUILDS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| Table::new(p, primitive_root, max_root_log, log)));
    let t = match built {
        Ok(t) => Arc::new(t),
        Err(payload) => {
            drop(cache);
            std::panic::resume_unwind(payload)
        }
    };
    cache.retain(|t| t.p != p);
    let mut total = cache.iter().map(|t| table_bytes(t)).sum::<usize>() + table_bytes(&t);
    while !cache.is_empty() && (cache.len() >= max_tables || total > CACHE_BYTES) {
        total -= table_bytes(&cache[0]);
        cache.remove(0);
    }
    cache.push(t.clone());
    t
}

#[cfg(test)]
mod table_work_tests {
    use super::*;

    #[test]
    fn shoup_quotients_at_every_level() {
        for (p, g) in crate::ntt::PRIMES {
            let t = Table::<u64>::new(p, g, 50, 13);
            for &[w, q] in t.tw.iter().chain(&t.itw) {
                assert_eq!(q, (((w as u128) << 64) / p as u128) as u64);
            }
        }
        for (p, g, order) in crate::ntt::PRIMES32 {
            let t = Table::<u32>::new(p, g, order, 13);
            for &[w, q] in t.tw.iter().chain(&t.itw) {
                assert_eq!(q, (((w as u64) << 32) / p as u64) as u32);
            }
        }
    }

    #[test]
    fn table_work_bounds_the_counted_build() {
        for log in [0u32, 1, 2, 3, 8, 12, 13, 16, 18] {
            WORK.with(|c| c.set(0));
            let (p, g) = crate::ntt::PRIMES[0];
            let t = Table::<u64>::new(p, g, (p - 1).trailing_zeros(), log);
            let counted = WORK.with(|c| c.get());
            let bound = table_work(log).unwrap();
            assert_eq!(t.bytes(), 32 * (1usize << log).max(2));
            // Two words zeroed per slot in each table. Only the upper
            // level needs Shoup quotients (weight 4). At log 0 the slice
            // 0..1 still has one entry, but the power loop is empty.
            let n = 1u64 << log;
            let slots = n.max(2);
            let upper = n / 2; // two writes and two products per pair
            let lower = upper.saturating_sub(1); // n/4 + n/8 + ... + 1 pairs copied
            let shoup = n - upper; // per table
            let expected = 256 + 4 * slots + 4 * upper + 8 * shoup + 4 * lower;
            assert_eq!(counted, expected, "log {log}");
            assert!(counted <= bound, "log {}: counted {} > bound {}", log, counted, bound);
            drop(t);
        }
        // (16 * 2^59 + 512 fits a u64; 16 * 2^60 does not: None, never a wrapped bound)
        assert!(table_work(59).is_some() && table_work(60).is_none() && table_work(63).is_none());
    }

    #[test]
    fn truncated_frequencies_and_mixed_inverse() {
        let (p, g) = crate::ntt::PRIMES[0];
        let t = Table::<u64>::new(p, g, 50, 8);
        // Direct evaluation at powers 0,4,2,6,1 of 3^((p-1)/8) mod p.
        // Poison both omitted regions, including the ones used as scratch.
        let mut a = [p - 1, 2, 0, 5, 3, u64::MAX, u64::MAX, u64::MAX];
        tft::<_, 1>(&mut a, 5, 5, &t);
        assert_eq!(
            a[..5].iter().map(|x| x % p).collect::<Vec<_>>(),
            [9, p - 5, 3521641613112368082, 1079911306153436211, 1412883441069978144]
        );
        a[5..].fill(u64::MAX);
        itft::<_, 1>(&mut a, 5, true, &t);
        assert_eq!(a[..5].iter().map(|x| x % p).collect::<Vec<_>>(), [p - 8, 16, 0, 40, 24]);

        // Every input/output split, including a supplied nonzero tail
        // scaled by N. Use a larger cached table and compare to full DIF.
        for log in 0..=6 {
            let size = 1 << log;
            for z in 1..=size {
                let mut full = vec![0; size];
                for (i, x) in full[..z].iter_mut().enumerate() {
                    *x = p - 1 - (i * i + i) as u64;
                }
                let input = full.clone();
                dif(&mut full, &t);
                for n in 1..=size {
                    let mut got = input.clone();
                    got[z..].fill(u64::MAX);
                    tft::<_, 1>(&mut got, z, n, &t);
                    for i in 0..n {
                        assert!(got[i] < 2 * p);
                        assert_eq!(got[i] % p, full[i] % p);
                    }
                    for i in n..size {
                        got[i] = if n >= z { u64::MAX } else { t.modulus.mul(input[i], size as u64) };
                    }
                    itft::<_, 1>(&mut got, n, n >= z, &t);
                    for i in 0..n {
                        assert!(got[i] < 4 * p);
                        assert_eq!(got[i] % p, t.modulus.mul(input[i], size as u64), "{size} {z} {n} {i}");
                    }
                }
            }
        }
    }

    #[test]
    fn truncated_work_is_metered_and_bounded() {
        let (p, g) = crate::ntt::PRIMES[0];
        for log in [0, 1, 3, 8, 12, 13, 16, 18] {
            let size = 1usize << log;
            let t = Table::<u64>::new(p, g, 50, log);
            let a = vec![p - 1; size / 2 + 1];
            let b = a.clone();
            for len in [size / 2 + 1, size * 5 / 8, size * 3 / 4, size * 7 / 8, size - 1, size] {
                if len == 0 {
                    continue;
                }
                let x = &a[..len.div_ceil(2)];
                for y in [&b[..len + 1 - x.len()], x] {
                    WORK.with(|w| w.set(0));
                    let start = units();
                    let _ = conv_table(x, y, &t);
                    let end = units();
                    let measured: u64 = (0..3).map(|i| end[i].wrapping_sub(start[i])).sum();
                    assert_eq!(measured, WORK.with(|w| w.get()));
                    assert!(measured <= conv_work(log).unwrap());
                    // A full padded product would take 3N log(N)/2 + N.
                    if log >= 12 && len == size / 2 + 1 && !std::ptr::eq(x, y) {
                        assert!(end[0] - start[0] < (size * log as usize) as u64);
                    }
                }
            }
        }
    }
}
