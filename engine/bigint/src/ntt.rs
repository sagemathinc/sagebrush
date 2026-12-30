//! Number-theoretic transforms over three primes p = c 2^50 + 1 just
//! below 2^62, and the convolutions built on them: polynomial products
//! modulo any n < 2^64 ([`mul_mod`]) and products of big integers given
//! as 64-bit words ([`mul_words`]).
//!
//! The transforms are Harvey's ("Faster arithmetic for number-theoretic
//! transforms", J. Symbolic Comput. 60 (2014)): Gentleman-Sande forward
//! (natural order in, bit-reversed out) and Cooley-Tukey inverse, with
//! Shoup multiplications and lazy reduction (values stay in [0, 4p)), so
//! no bit-reversal permutation is ever done.  Large transforms recurse on
//! halves, so the inner levels run in cache. Ordinary convolutions use
//! only the first len bit-reversed frequencies of each operand. Cyclic
//! products and reusable spectra still use the full transform.
//!
//! The three primes multiply to about 2^186 > 2^57 (2^64)^2, so one
//! transform per prime suffices for 64-bit pieces at any feasible length.

use crate::nmod::Modulus;
use crate::ntt_core::{self, NttWord, Table};
pub use crate::ntt_core::{conv_work, restore_units, table_work, units};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};

/// (p, primitive root); 2^50 divides p - 1.
pub const PRIMES: [(u64, u64); 3] = [
    (4601552919265804289, 3),
    (4546383823830515713, 10),
    (4522739925786820609, 37),
];
const MAX_LOG: u32 = 50;

/// The 32-bit primes of wasm32's op-local product (`ntt32`): (p, primitive
/// root, the 2-adic order of p - 1).
pub const PRIMES32: [(u32, u32, u32); 3] = [(469_762_049, 3, 26), (998_244_353, 3, 23), (754_974_721, 11, 24)];
/// The longest 32-bit transform: 2^23 points.
pub const LOCAL32_MAX_LOG: u32 = 23;

// The 32-bit product's Chinese remaindering is exact and its roots exist at
// every transform length up to 2^LOCAL32_MAX_LOG: a convolution of that many
// 32-bit digits has coefficients below 2^23 (2^32 - 1)^2 < p1 p2 p3, and
// 2^LOCAL32_MAX_LOG divides each p - 1 (the stated 2-adic orders exact).
const _: () = {
    let (p0, p1, p2) = (PRIMES32[0].0 as u128, PRIMES32[1].0 as u128, PRIMES32[2].0 as u128);
    let digit = (1u128 << 32) - 1;
    assert!((1u128 << LOCAL32_MAX_LOG) * digit * digit < p0 * p1 * p2);
    let mut i = 0;
    while i < 3 {
        let (p, _, order) = PRIMES32[i];
        assert!((p - 1).trailing_zeros() == order && order >= LOCAL32_MAX_LOG);
        i += 1;
    }
};
impl NttWord for u64 {
    type Modulus = Modulus;
    #[inline(always)]
    fn from_usize(x: usize) -> Self {
        x as u64
    }
    #[inline(always)]
    fn modulus(p: Self) -> Self::Modulus {
        Modulus::new(p)
    }
    #[inline(always)]
    fn reduce(x: Self, m: Self::Modulus) -> Self {
        m.reduce(x)
    }
    #[inline(always)]
    fn mul_mod(a: Self, b: Self, m: Self::Modulus) -> Self {
        m.mul(a, b)
    }
    fn pointwise(n: usize, p: u64) -> impl Fn(u64, u64) -> u64 {
        // W. Hart, Algorithms (private notes, Dec 2026), ch. 2.8.
        // Montgomery reduction with R = 2^64. Newton doubles the number
        // of correct bits of 1/p each step, starting with p^2 = 1 mod 8.
        let mut inv = p;
        for _ in 0..5 {
            inv = inv.wrapping_mul(2u64.wrapping_sub(p.wrapping_mul(inv)));
        }
        // R/n is integral. Combine the undoing of Montgomery scaling
        // with the inverse transform's normalization in one Shoup product.
        let scale = ((1u128 << 64) / n as u128 % p as u128) as u64;
        let quotient = crate::nmod::shoup(scale, p);
        move |x: u64, y: u64| {
            // x,y < 2p, so z < 4p^2 < R p. The low words of z and qp
            // agree, hence p + (z - qp)/R is in [0,2p).
            let z = x as u128 * y as u128;
            let q = (z as u64).wrapping_mul(inv);
            let r = (z >> 64) as u64 + p - ((q as u128 * p as u128) >> 64) as u64;
            crate::nmod::mul_shoup_lazy(r, scale, quotient, p)
        }
    }
    fn root(m: Self::Modulus, primitive_root: Self, log: u32) -> (Self, Self) {
        let root = m.pow(primitive_root, (m.n - 1) >> log);
        (root, m.inv(root).unwrap())
    }
    #[inline(always)]
    fn shoup(w: Self, m: Self::Modulus) -> Self {
        m.shoup(w)
    }
    #[inline(always)]
    fn mul_shoup_lazy(a: Self, w: Self, wp: Self, p: Self) -> Self {
        crate::nmod::mul_shoup_lazy(a, w, wp, p)
    }
}

/// A generator of (Z/p)^*, for p - 1 = c 2^k with c small enough to
/// factor by trial division.
/// (the least such generator)
pub fn primitive_root(p: u64) -> u64 {
    let m = Modulus::new(p);
    let mut qs = vec![2u64];
    let mut c = (p - 1) >> (p - 1).trailing_zeros();
    let mut d = 3;
    while d * d <= c {
        // (trial division to 2^23 for an NTT prime near 2^62 with 2^16 | p - 1)
        if d & 0x1ffff == 1 {
            sagebrush_interrupt::check_coarse();
        }
        if c % d == 0 {
            qs.push(d);
            while c % d == 0 {
                c /= d;
            }
        }
        d += 2;
    }
    if c > 1 {
        qs.push(c);
    }
    (2..)
        .find(|&g| qs.iter().all(|&q| m.pow(g, (p - 1) / q) != 1))
        .unwrap()
}

fn root_cached(p: u64) -> u64 {
    static ROOTS: Mutex<Vec<(u64, u64)>> = Mutex::new(Vec::new());
    let mut r = ROOTS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(&(_, g)) = r.iter().find(|x| x.0 == p) {
        return g;
    }
    let g = primitive_root(p);
    r.push((p, g));
    g
}

/// The table for p of length at least 2^log (cached; at most a few primes
/// are kept, the most recently used).
static CACHE: Mutex<Vec<Arc<Table<u64>>>> = Mutex::new(Vec::new());
static TABLE_FOR_CALLS: AtomicUsize = AtomicUsize::new(0);

/// (calls of the shared table cache so far, its tables, their bytes): the
/// tests check that the op-local paths ([`LocalTables`]) never use it.
pub fn cache_stats() -> (usize, usize, usize) {
    let (tables, bytes) = ntt_core::cache_stats(&CACHE);
    (TABLE_FOR_CALLS.load(Relaxed), tables, bytes)
}

/// Whether the shared cache's lock is poisoned: a Stop inside a table's
/// build must never poison it (the tests check).
pub fn cache_poisoned() -> bool {
    CACHE.is_poisoned()
}

/// The tables the shared cache has built so far (two callers missing on
/// the same table build it once: the build is serialized under the lock).
pub fn cache_builds() -> usize {
    ntt_core::CACHE_BUILDS.load(Relaxed)
}

/// Empty the shared cache (tests: to make the next product build again).
#[doc(hidden)]
pub fn cache_clear() {
    CACHE.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

fn table_for(p: u64, log: u32) -> Arc<Table<u64>> {
    TABLE_FOR_CALLS.fetch_add(1, Relaxed);
    let g = PRIMES
        .iter()
        .find(|x| x.0 == p)
        .map_or_else(|| root_cached(p), |x| x.1);
    // (at least 2^8 entries, to be reused, but never beyond the 2-power of
    // p - 1: a table of 2^8 for p with v2(p - 1) = 7 squared 64 ones to a
    // wrong constant, the systematic review's ARITH finding)
    let max_root_log = (p - 1).trailing_zeros();
    let table_log = log.max(8).min(max_root_log).max(log);
    ntt_core::table_cached(&CACHE, p, g, max_root_log, table_log, 64)
}

fn table(idx: usize, log: u32) -> Arc<Table<u64>> {
    table_for(PRIMES[idx].0, log)
}

/// Whether products modulo m of length len can be done by one transform
/// modulo m itself (m prime below 2^62 with 2^log | m - 1).
pub fn is_ntt_prime(m: &Modulus, len: usize) -> bool {
    m.n > 1 << 32
        && m.n < 1 << 62
        && (m.n - 1).trailing_zeros() >= len.next_power_of_two().trailing_zeros()
        && crate::nmod::is_prime(m.n)
}

fn log2_len(len: usize) -> u32 {
    let log = len.next_power_of_two().trailing_zeros();
    assert!(log <= MAX_LOG, "transform too long");
    log
}

/// The product of a and b modulo PRIMES[idx], inputs arbitrary u64
/// (reduced here), length a.len() + b.len() - 1.
pub fn conv_prime(a: &[u64], b: &[u64], idx: usize) -> Vec<u64> {
    let log = log2_len(a.len() + b.len() - 1);
    conv_table(a, b, &table(idx, log))
}

/// The product modulo an NTT prime p (see [`is_ntt_prime`]).
pub fn conv_ntt_prime(a: &[u64], b: &[u64], p: u64) -> Vec<u64> {
    let log = log2_len(a.len() + b.len() - 1);
    if std::ptr::eq(a, b) {
        return conv_table(a, a, &table_for(p, log));
    }
    conv_table(a, b, &table_for(p, log))
}

fn conv_table(a: &[u64], b: &[u64], t: &Table<u64>) -> Vec<u64> {
    let _phase = sagebrush_interrupt::enter("ntt");
    ntt_core::conv_table(a, b, t)
}

/// Garner's constants for the three primes.
pub struct Crt {
    m1: Modulus,
    m2: Modulus,
    c01: u64,      // 1/p0 mod p1
    c012: u64,     // 1/(p0 p1) mod p2
    pub p01: u128, // p0 p1
}

pub fn crt() -> Crt {
    let (p0, p1, p2) = (PRIMES[0].0, PRIMES[1].0, PRIMES[2].0);
    let m1 = Modulus::new(p1);
    let m2 = Modulus::new(p2);
    let c01 = m1.inv(p0 % p1).unwrap();
    let c012 = m2.inv(m2.mul(p0 % p2, p1 % p2)).unwrap();
    Crt {
        m1,
        m2,
        c01,
        c012,
        p01: p0 as u128 * p1 as u128,
    }
}

impl Crt {
    /// x = r0 + p0 t1 + p0 p1 t2 (0 <= x < p0 p1 p2) as (v, t2) with
    /// v = r0 + p0 t1 < p0 p1.
    #[inline(always)]
    pub fn garner(&self, r0: u64, r1: u64, r2: u64) -> (u128, u64) {
        let p0 = PRIMES[0].0;
        let t1 = self.m1.mul(self.m1.sub(r1, self.m1.reduce(r0)), self.c01);
        let v = r0 as u128 + p0 as u128 * t1 as u128;
        let t2 = self
            .m2
            .mul(self.m2.sub(r2, self.m2.reduce_u128(v)), self.c012);
        (v, t2)
    }
}

/// How many of the primes a product with coefficients below `bound`
/// needs (bound as u128, saturating).
fn primes_needed(n: u64, len: usize) -> usize {
    let b = ((n - 1) as u128)
        .checked_mul((n - 1) as u128)
        .and_then(|x| x.checked_mul(len as u128));
    let p0 = PRIMES[0].0 as u128;
    match b {
        Some(b) if b < p0 => 1,
        Some(b) if b < p0 * PRIMES[1].0 as u128 => 2,
        _ => 3,
    }
}

/// The product of polynomials a and b (coefficients reduced mod m.n,
/// constant term first) modulo m.n, by NTT.  Length a.len() + b.len() - 1.
pub fn mul_mod(a: &[u64], b: &[u64], m: &Modulus) -> Vec<u64> {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let len = a.len() + b.len() - 1;
    let square = std::ptr::eq(a, b);
    if is_ntt_prime(m, len) {
        return if square {
            conv_ntt_prime(a, a, m.n)
        } else {
            conv_ntt_prime(a, b, m.n)
        };
    }
    let log = log2_len(len);
    combine(a, b, m, |i| {
        let t = table(i, log);
        if square {
            conv_table(a, a, &t)
        } else {
            conv_table(a, b, &t)
        }
    })
}

/// The products modulo the primes needed, combined modulo m.n (CRT).
fn combine(a: &[u64], b: &[u64], m: &Modulus, conv: impl Fn(usize) -> Vec<u64>) -> Vec<u64> {
    combine_k(a.len() + b.len() - 1, primes_needed(m.n, a.len().min(b.len())), m, conv)
}

/// [`combine`] of `len` coefficients from the products modulo the first
/// k (1 to 3) primes.
fn combine_k(len: usize, k: usize, m: &Modulus, mut conv: impl FnMut(usize) -> Vec<u64>) -> Vec<u64> {
    // (the CRT pass, counted once done: one reduction per prime per
    // coefficient)
    let crt_done = || crate::ntt_core::tally_reductions(k as u64 * len as u64);
    match k {
        1 => {
            let mut r = conv(0);
            sagebrush_interrupt::check_coarse();
            r.iter_mut().for_each(|x| *x = m.reduce(*x));
            crt_done();
            r
        }
        2 => {
            let (r0, r1) = (conv(0), conv(1));
            sagebrush_interrupt::check_coarse();
            let (p0, p1) = (PRIMES[0].0, PRIMES[1].0);
            let m1 = Modulus::new(p1);
            let c01 = m1.inv(p0 % p1).unwrap();
            let p0n = m.reduce(p0);
            let r = (0..len)
                .map(|i| {
                    let t1 = m1.mul(m1.sub(r1[i], m1.reduce(r0[i])), c01);
                    m.add(m.reduce(r0[i]), m.mul(p0n, m.reduce(t1)))
                })
                .collect();
            crt_done();
            r
        }
        _ => {
            let (r0, r1, r2) = (conv(0), conv(1), conv(2));
            sagebrush_interrupt::check_coarse();
            let c = crt();
            let p01n = m.reduce_u128(c.p01);
            let r = (0..len)
                .map(|i| {
                    let (v, t2) = c.garner(r0[i], r1[i], r2[i]);
                    m.add(m.reduce_u128(v), m.mul(p01n, m.reduce(t2)))
                })
                .collect();
            crt_done();
            r
        }
    }
}

/// A fixed factor b kept as its forward transforms at N = 2^log points
/// modulo m (through the shared tables, as [`mul_mod`]): for many cyclic
/// products by it ([`mul_fixed`]), each then two transforms per prime
/// instead of three.  Either m's own transform (m an NTT prime at N:
/// [`is_ntt_prime`]) or one per prime that products with a factor of at
/// most b.len() coefficients need, then combined modulo m; N words per
/// transform.
pub struct Fixed {
    own: bool,
    k: usize,
    log: u32,
    parts: Vec<Vec<u64>>,
}

impl Fixed {
    /// b (coefficients reduced mod m.n, at most 2^log of them) kept at 2^log
    /// points.
    pub fn new(b: &[u64], m: &Modulus, log: u32) -> Fixed {
        let n = 1usize << log;
        assert!(log <= MAX_LOG && b.len() <= n, "Fixed: a factor longer than its transform");
        let _phase = sagebrush_interrupt::enter("ntt");
        if is_ntt_prime(m, n) {
            let t = table_for(m.n, log);
            return Fixed { own: true, k: 1, log, parts: vec![ntt_core::forward(b, &t, log)] };
        }
        let k = primes_needed(m.n, b.len().max(1));
        let parts = (0..k).map(|i| ntt_core::forward(b, &table(i, log), log)).collect();
        Fixed { own: false, k, log, parts }
    }

    /// log2 of the transform length N.
    pub fn log(&self) -> u32 {
        self.log
    }

    /// The bytes the transforms hold.
    pub fn bytes(&self) -> usize {
        self.parts.iter().map(|v| v.len() * 8).sum()
    }
}

/// The cyclic product a b mod (X^N - 1, m.n) for b kept in `fb` (N =
/// 2^fb.log(); a at most N coefficients, reduced mod m.n; m the modulus fb
/// was made for): its first `out` (<= N) coefficients.  When a.len() +
/// b.len() - 1 <= N it is the ordinary product (zero past its length).
/// Exact: each coefficient is a sum of at most min(a.len(), b.len())
/// products, the bound [`Fixed::new`] chose its primes for.
pub fn mul_fixed(a: &[u64], fb: &Fixed, m: &Modulus, out: usize) -> Vec<u64> {
    let n = 1usize << fb.log;
    assert!(a.len() <= n && out <= n, "mul_fixed: a factor or result longer than the transform");
    if a.is_empty() || out == 0 {
        return vec![0; out];
    }
    if fb.own {
        return conv_with_forward(a, &fb.parts[0], &table_for(m.n, fb.log), out);
    }
    combine_k(out, fb.k, m, |i| conv_with_forward(a, &fb.parts[i], &table(i, fb.log), out))
}

fn conv_with_forward(a: &[u64], fb: &[u64], t: &Table<u64>, out: usize) -> Vec<u64> {
    let _phase = sagebrush_interrupt::enter("ntt");
    ntt_core::conv_with_forward(a, fb, t, out)
}

/// The transform tables of one computation modulo m with products of
/// length at most `max_len`, owned by the caller and freed with it: built
/// once at that length (a table serves every shorter transform), without
/// the shared cache ([`table_for`]) or its primitive-root list, so a
/// computation's memory is bounded by its own sizes, whatever other
/// computations left in the cache.  Either m's own table (when m is an NTT
/// prime at max_len: [`is_ntt_prime`]) or the tables of the primes that
/// products of that length need; 32 2^log bytes each, at most three.
pub struct LocalTables {
    own: bool,
    tabs: Vec<Table<u64>>,
}

impl LocalTables {
    pub fn new(m: &Modulus, max_len: usize) -> LocalTables {
        let max_len = max_len.max(1);
        let log = log2_len(max_len);
        let _phase = sagebrush_interrupt::enter("ntt");
        // The known small transform primes also have roots for these
        // lengths. Use the field itself instead of auxiliary primes.
        if let Some(&(p, g, k)) = PRIMES32.iter().find(|&&(p, _, k)| p as u64 == m.n && log <= k) {
            return LocalTables { own: true, tabs: vec![Table::new(p as u64, g as u64, k, log)] };
        }
        if is_ntt_prime(m, max_len) {
            let t = Table::new(m.n, primitive_root(m.n), (m.n - 1).trailing_zeros(), log);
            return LocalTables {
                own: true,
                tabs: vec![t],
            };
        }
        // (primes_needed grows with the shorter factor, at most max_len)
        let k = primes_needed(m.n, max_len);
        let mut tabs = Vec::with_capacity(k);
        for &(p, g) in &PRIMES[..k] {
            sagebrush_interrupt::check_coarse();
            tabs.push(Table::new(p, g, (p - 1).trailing_zeros(), log));
        }
        LocalTables { own: false, tabs }
    }

    /// m's own table for products of length at most `max_len`, built from
    /// `root`, a primitive root of the NTT prime m (the caller's verified
    /// constant: no search for one here, so the build is [`table_work`]).
    /// Panics unless m has the shape of an NTT prime at max_len (2^32 < m <
    /// 2^62, 2^log | m - 1); its primality is the caller's (a tested
    /// constant), not re-proved here.
    pub fn with_root(m: &Modulus, root: u64, max_len: usize) -> LocalTables {
        let max_len = max_len.max(1);
        assert!(
            m.n > 1 << 32 && m.n < 1 << 62 && (m.n - 1).trailing_zeros() >= max_len.next_power_of_two().trailing_zeros(),
            "LocalTables::with_root: not an NTT modulus at this length"
        );
        let log = log2_len(max_len);
        let _phase = sagebrush_interrupt::enter("ntt");
        LocalTables {
            own: true,
            tabs: vec![Table::new(m.n, root, (m.n - 1).trailing_zeros(), log)],
        }
    }

    /// Two rows times a column, modulo (X^n - 1, m). Tables for
    /// twice the longest input cover the term counts of both sums.
    /// Share each column transform across the rows. At most 8n words
    /// live: four previous residues, two accumulators, two transforms.
    pub fn cyclic_pair(&self, rows: &[Vec<u64>; 4], col: [&[u64]; 2], n: usize, m: &Modulus) -> [Vec<u64>; 2] {
        let log = n.trailing_zeros();
        assert!(n.is_power_of_two() && col.iter().all(|f| f.len() <= n) && rows.iter().all(|f| f.len() <= n));
        let conv = |i| {
            let t = self.get(i, n);
            let mut acc = [ntt_core::accumulator(log), ntt_core::accumulator(log)];
            for (j, y) in col.iter().enumerate() {
                let g = ntt_core::forward(y, t, log);
                for (r, sum) in acc.iter_mut().enumerate() {
                    let f = ntt_core::forward(&rows[2 * r + j], t, log);
                    ntt_core::accumulate(sum, &f, &g, false, t);
                }
            }
            acc.map(|s| ntt_core::finish(s, t, n))
        };
        if self.own {
            return conv(0);
        }
        let terms = |i: usize| rows[i].len().min(col[0].len()) + rows[i + 1].len().min(col[1].len());
        let k = primes_needed(m.n, terms(0).max(terms(2)));
        let mut pairs = (0..k).map(conv).collect::<Vec<_>>();
        [0, 1].map(|j| combine_k(n, k, m, |i| std::mem::take(&mut pairs[i][j])))
    }

    /// The bytes the tables hold.
    pub fn bytes(&self) -> usize {
        self.tabs.iter().map(Table::bytes).sum()
    }

    fn get(&self, i: usize, len: usize) -> &Table<u64> {
        let t = &self.tabs[i];
        assert!(
            log2_len(len) <= t.log,
            "LocalTables: a product longer than its tables"
        );
        t
    }
}

/// [`mul_mod`] with the caller's tables (built for products at least this
/// long): the same product.
pub fn mul_mod_in(a: &[u64], b: &[u64], m: &Modulus, lt: &LocalTables) -> Vec<u64> {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let len = a.len() + b.len() - 1;
    let square = std::ptr::eq(a, b);
    let conv = |i: usize| {
        let t = lt.get(i, len);
        if square {
            conv_table(a, a, t)
        } else {
            conv_table(a, b, t)
        }
    };
    if lt.own {
        // (exact modulo m.n itself: conv_table reduces into [0, p))
        return conv(0);
    }
    combine(a, b, m, conv)
}

/// The product of two nonnegative integers given as little-endian 64-bit
/// words; the result has a.len() + b.len() words. For N transform points,
/// the three residue buffers and one scratch buffer take at most 4N
/// words. Scratch drops before allocating the output (at most N+1 words).
/// A square uses only the three residue buffers before reconstruction.
/// Cached tables still use four words per point per prime.
pub fn mul_words(a: &[u64], b: &[u64]) -> Vec<u64> {
    if a.is_empty() || b.is_empty() {
        return vec![0u64; a.len() + b.len()];
    }
    if std::ptr::eq(a, b) && a.len() >= 2 {
        let log = log2_len(2 * a.len() - 1);
        let square = |i| {
            let t = table(i, log);
            let _phase = sagebrush_interrupt::enter("ntt");
            ntt_core::word_square(a, &t, log)
        };
        return combine_words(&square(0), &square(1), &square(2), log);
    }
    let conv = |i| conv_prime(a, b, i);
    ntt_core::made(garner_words::<false>(&conv(0), &conv(1), &conv(2), a.len() + b.len()))
}

/// [`mul_words`] with the op's own tables instead of the shared cache: each
/// prime's table is built here (from its root, no search) and dropped before
/// the next one, so the call's memory is its own sizes, whatever the cache
/// holds, and it never grows the cache.  Its word operations are at most
/// [`mul_words_local_work`], its live bytes at most [`mul_words_local_peak`].
///
/// On wasm32 the product runs on 32-bit digits instead (`ntt32`: three
/// primes below 2^30, whose products wasm32 has natively, where the 64-bit
/// primes' need u128), up to its longest transform (2^22 words) and on the
/// 64-bit path past it; native builds run the 64-bit path always.
pub fn mul_words_local(a: &[u64], b: &[u64]) -> Vec<u64> {
    ntt_core::made(mul_words_local_in::<false>(a, b))
}

/// [`mul_words_local`], or None where the allocator refuses any of its
/// memory: nothing of the product is left then.
pub fn try_mul_words_local(a: &[u64], b: &[u64]) -> Option<Vec<u64>> {
    mul_words_local_in::<true>(a, b)
}

fn mul_words_local_in<const TRY: bool>(a: &[u64], b: &[u64]) -> Option<Vec<u64>> {
    if a.is_empty() || b.is_empty() {
        return ntt_core::zeros::<u64, TRY>(a.len() + b.len());
    }
    #[cfg(target_arch = "wasm32")]
    {
        // (past the 32-bit transform's length, 2^22 words, the 64-bit path: slower there, within the same bytes)
        if a.len() + b.len() - 1 > 1 << (LOCAL32_MAX_LOG - 1) {
            return mul_words_local64_in::<TRY>(a, b);
        }
        crate::ntt32::mul_words_local_in::<TRY>(a, b)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        mul_words_local64_in::<TRY>(a, b)
    }
}

/// The 64-bit path of [`mul_words_local`].
fn mul_words_local64_in<const TRY: bool>(a: &[u64], b: &[u64]) -> Option<Vec<u64>> {
    let log = log2_len(a.len() + b.len() - 1);
    let conv = |i: usize| {
        let (p, g) = PRIMES[i];
        let t = {
            let _phase = sagebrush_interrupt::enter("ntt");
            Table::build::<TRY>(p, g, (p - 1).trailing_zeros(), log)?
        };
        let _phase = sagebrush_interrupt::enter("ntt");
        ntt_core::conv_table_in::<u64, TRY>(a, b, &t)
    };
    let (r0, r1, r2) = (conv(0)?, conv(1)?, conv(2)?);
    garner_words::<TRY>(&r0, &r1, &r2, a.len() + b.len())
}

#[cfg(test)]
pub(crate) fn mul_words_local64(a: &[u64], b: &[u64]) -> Vec<u64> {
    ntt_core::made(mul_words_local64_in::<false>(a, b))
}

/// Word operations of [`mul_words_local`] for factors of `la` and `lb`
/// words, on every target (one form, so a request is admitted or refused
/// the same everywhere).  A word operation is one 64-bit operation of the
/// native path, or two counted 32-bit operations of wasm32's 32-bit path
/// (rounded up: a u32 operation weighs 1/2, the 32-bit path's time per
/// operation measured at well under half; the counters prove the bound).
/// With m = la + lb and N = m - 1 padded to a power of two:
/// - per prime, a table ([`table_work`] at N points: the 32-bit table at 2N
///   points weighs half of table_work at 2N, less) and a convolution
///   ([`conv_work`] at N points, plus one more butterfly stage, ceil(3N /
///   2): the 32-bit transform has twice the points, one more stage);
/// - Garner's combination and the carry, 16 per output word (the 32-bit
///   path's 16 per digit, two digits a word, at half weight);
/// - the 32-bit path's split of the inputs into digits and the repacking of
///   its result, 1 each per word (two counted per word, at half weight).
///
/// So per prime table_work + conv_work + ceil(3N / 2), three times, plus 18 m.
/// None on overflow.  In u64, so that a wasm32 build can size a product it
/// can't hold, to refuse it by its bytes.
pub const fn mul_words_local_work64(la: u64, lb: u64) -> Option<u64> {
    if la == 0 || lb == 0 {
        return Some(0);
    }
    let m = match la.checked_add(lb) {
        Some(x) => x,
        None => return None,
    };
    let log = match (m - 1).checked_next_power_of_two() {
        Some(n) => n.trailing_zeros(),
        None => return None,
    };
    let stage = match (1u64 << log).checked_mul(3) {
        Some(x) => x.div_ceil(2),
        None => return None,
    };
    let per_prime = match (table_work(log), conv_work(log)) {
        (Some(t), Some(c)) => match t.checked_add(c) {
            Some(x) => match x.checked_add(stage) {
                Some(y) => y,
                None => return None,
            },
            None => return None,
        },
        _ => return None,
    };
    match (per_prime.checked_mul(3), m.checked_mul(18)) {
        (Some(x), Some(y)) => x.checked_add(y),
        _ => None,
    }
}

/// [`mul_words_local_work64`] for lengths in memory.
pub const fn mul_words_local_work(la: usize, lb: usize) -> Option<u64> {
    // (no sum of two lengths past usize: nothing in memory has them)
    match la.checked_add(lb) {
        Some(_) => mul_words_local_work64(la as u64, lb as u64),
        None => None,
    }
}

/// Live bytes of [`mul_words_local`] beyond its inputs, on every target: 64N
/// + 8m, with m = la + lb and N = m - 1 padded to a power of two.  The 64-bit
/// path's worst point (the third prime: the first two residue vectors at
/// their capacity N, the third's two transform buffers and its table of two
/// N-pair vectors), or its Garner pass (three residue vectors and the
/// output), is within 64N; the 32-bit path has the same bytes at 2N points of
/// 4 bytes, plus its digit copies of the inputs, 8m, live through the third
/// convolution (then dropped: its Garner pass holds the residues and m words
/// of digits, its repacking 16m).  None on overflow.
pub const fn mul_words_local_peak64(la: u64, lb: u64) -> Option<u64> {
    let m = match la.checked_add(lb) {
        Some(x) => x,
        None => return None,
    };
    if la == 0 || lb == 0 {
        return m.checked_mul(8);
    }
    let n = match (m - 1).checked_next_power_of_two() {
        Some(n) => n,
        None => return None,
    };
    match (n.checked_mul(64), m.checked_mul(8)) {
        (Some(x), Some(y)) => x.checked_add(y),
        _ => None,
    }
}

/// [`mul_words_local_peak64`] for lengths in memory.
pub const fn mul_words_local_peak(la: usize, lb: usize) -> Option<u64> {
    match la.checked_add(lb) {
        Some(_) => mul_words_local_peak64(la as u64, lb as u64),
        None => None,
    }
}

/// The three residue vectors combined (Garner) into `words` little-endian
/// words, with the carry; polled every 2^12 positions.
/// Signed sums of products of nonnegative integers (little-endian 64-bit
/// words), exactly: output k is the sum over its terms (i, j, neg) of
/// ops[i] ops[j], negated where `neg`, as (negative, magnitude words).  Each
/// operand is transformed once per prime, however many products it is in,
/// and each output is formed in the transform domain and inverse-transformed
/// once: a 2x2 matrix product takes 8 forward transforms and 4 inverse per
/// prime instead of 16 and 8.  At most 4 terms per output.  Only operands in
/// two or more terms are kept transformed (for one prime at a time); the
/// rest are transformed where used, so the live transforms are the kept
/// ones, one accumulator and two others.
///
/// Exact: with N = 2^log points (log <= MAX_LOG = 50) and every coefficient
/// of a product below min(la, lb) 2^128 <= 2^178, an output's coefficients
/// lie in (-2^180, 2^180), well inside (-P/2, P/2), P = p0 p1 p2 > 2^185:
/// the centered remainder modulo P is the coefficient itself.
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
pub fn sums_of_products(ops: &[&[u64]], outs: &[&[(usize, usize, bool)]]) -> Vec<(bool, Vec<u64>)> {
    let _phase = sagebrush_interrupt::enter("ntt");
    // (a product with an empty, zero, operand is zero)
    let terms: Vec<Vec<(usize, usize, bool)>> = outs
        .iter()
        .map(|o| o.iter().copied().filter(|&(i, j, _)| !ops[i].is_empty() && !ops[j].is_empty()).collect())
        .collect();
    assert!(terms.iter().all(|o| o.len() <= 4));
    // each output's coefficients: its longest product's
    let lens: Vec<usize> = terms.iter().map(|o| o.iter().map(|&(i, j, _)| ops[i].len() + ops[j].len() - 1).max().unwrap_or(0)).collect();
    let longest = lens.iter().copied().max().unwrap_or(0);
    if longest == 0 {
        return vec![(false, vec![]); outs.len()];
    }
    let log = log2_len(longest);
    assert!(log <= MAX_LOG);
    // an operand in two or more terms is transformed once per prime and kept
    // for that prime; the others are transformed where they're used and
    // dropped (the live transforms: the kept ones, one accumulator and at
    // most two of the others)
    let mut uses = vec![0usize; ops.len()];
    for o in &terms {
        for &(i, j, _) in o {
            uses[i] += 1;
            uses[j] += 1;
        }
    }
    let mut res: Vec<Vec<Vec<u64>>> = vec![Vec::with_capacity(3); outs.len()];
    for idx in 0..3 {
        let t = table(idx, log);
        let kept: Vec<Option<Vec<u64>>> = ops.iter().zip(&uses).map(|(x, &u)| (u >= 2).then(|| crate::ntt_core::forward(x, &t, log))).collect();
        for (k, o) in terms.iter().enumerate() {
            if o.is_empty() {
                continue;
            }
            let mut acc = crate::ntt_core::accumulator::<u64>(log);
            for &(i, j, neg) in o {
                let fi = kept[i].as_deref().map(std::borrow::Cow::Borrowed).unwrap_or_else(|| std::borrow::Cow::Owned(crate::ntt_core::forward(ops[i], &t, log)));
                let fj = if i == j { None } else { Some(kept[j].as_deref().map(std::borrow::Cow::Borrowed).unwrap_or_else(|| std::borrow::Cow::Owned(crate::ntt_core::forward(ops[j], &t, log)))) };
                crate::ntt_core::accumulate(&mut acc, &fi, fj.as_deref().unwrap_or(&fi), neg, &t);
            }
            res[k].push(crate::ntt_core::finish(acc, &t, lens[k]));
        }
    }
    res.iter()
        .zip(&lens)
        .map(|(r, &len)| if len == 0 { (false, vec![]) } else { garner_signed(&r[0], &r[1], &r[2], len) })
        .collect()
}

/// P = p0 p1 p2 as (low 128 bits, high 64), and P / 2 (floor).
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
fn p012() -> ((u128, u64), (u128, u64)) {
    let c = crt();
    let p2 = PRIMES[2].0;
    let (lo, hi) = mul_u128_u64(c.p01, p2);
    let half = ((lo >> 1) | ((hi as u128 & 1) << 127), hi >> 1);
    ((lo, hi), half)
}

/// x y for x < 2^128, y < 2^64, as (low 128 bits, high 64).
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
fn mul_u128_u64(x: u128, y: u64) -> (u128, u64) {
    let a = (x as u64) as u128 * y as u128;
    let b = (x >> 64) * y as u128;
    let (lo, c) = a.overflowing_add(b << 64);
    (lo, (b >> 64) as u64 + c as u64)
}

/// The integer whose coefficients (radix 2^64) are the centered values
/// modulo P of the residues (r0, r1, r2), each in (-P/2, P/2): as
/// (negative, magnitude words).
#[cfg_attr(target_pointer_width = "32", allow(dead_code))]
fn garner_signed(r0: &[u64], r1: &[u64], r2: &[u64], len: usize) -> (bool, Vec<u64>) {
    let c = crt();
    let ((plo, phi), (hlo, hhi)) = p012();
    let mut out = Vec::with_capacity(len + 3);
    // the carry, signed: |carry| < 2^123
    let mut carry: i128 = 0;
    for i in 0..len {
        if i & 0xfff == 0 {
            sagebrush_interrupt::check_coarse();
        }
        let (v, t2) = c.garner(r0[i], r1[i], r2[i]);
        // x = v + p0 p1 t2 in [0, P), as (lo, hi)
        let (lo, hi) = mul_u128_u64(c.p01, t2);
        let (lo, o) = lo.overflowing_add(v);
        let hi = hi + o as u64;
        // centered: x - P when x > P / 2, a 192-bit two's complement (hi
        // read as signed)
        let (lo, hi) = if (hi, lo) > (hhi, hlo) {
            let (l, b) = lo.overflowing_sub(plo);
            (l, hi.wrapping_sub(phi).wrapping_sub(b as u64))
        } else {
            (lo, hi)
        };
        let (w, o) = (lo as u64).overflowing_add(carry as u64);
        out.push(w);
        carry = (carry >> 64) + (lo >> 64) as i128 + ((hi as i64 as i128) << 64) + o as i128;
    }
    while carry != 0 && carry != -1 {
        out.push(carry as u64);
        carry >>= 64;
    }
    let negative = carry == -1;
    if negative {
        // the magnitude: 2^(64 len) - the words, the two's complement
        let mut c = true;
        for w in out.iter_mut() {
            let (x, o) = (!*w).overflowing_add(c as u64);
            *w = x;
            c = o;
        }
        if c {
            out.push(1);
        }
    }
    while out.last() == Some(&0) {
        out.pop();
    }
    (negative && !out.is_empty(), out)
}

/// Reconstruct with carry in one pass. For P = p0 p1 p2
/// and M_i = P/p_i, each coefficient is sum(c_i M_i) - q P. One Shoup
/// multiply per residue removes the factor (N/4)/2^64 left by word_square
/// and applies 1/M_i. No separate final reduction or scaling pass.
fn combine_words(r0: &[u64], r1: &[u64], r2: &[u64], log: u32) -> Vec<u64> {
    use crate::nmod::{mul_shoup, shoup};
    const P0: u64 = PRIMES[0].0;
    const P1: u64 = PRIMES[1].0;
    const P2: u64 = PRIMES[2].0;
    const M0: u128 = P1 as u128 * P2 as u128;
    const M1: u128 = P0 as u128 * P2 as u128;
    const M2: u128 = P0 as u128 * P1 as u128;
    // Keep the range proof and Montgomery inverse tied to these primes.
    const {
        assert!(MAX_LOG == 50);
        let mut i = 0;
        while i < 3 {
            let p = PRIMES[i].0;
            assert!(p > 31 << 57 && p < 1 << 62 && (p - 1).trailing_zeros() >= MAX_LOG);
            i += 1;
        }
    }
    let weight = |m: u128, p: u64| {
        let modulus = Modulus::new(p);
        let inv = modulus.inv((m % p as u128) as u64).unwrap();
        // R / (N/4) = 2^(66-log), with 2 <= log <= 50.
        let w = (((inv as u128) << (66 - log)) % p as u128) as u64;
        (w, shoup(w, p))
    };
    let (w0, wp0) = weight(M0, P0);
    let (w1, wp1) = weight(M1, P1);
    let (w2, wp2) = weight(M2, P2);
    let low = |m: u128| (m as u64) as u128;
    let mut carry = 0u128;
    let mut out = Vec::with_capacity(r0.len() + 1);
    for (i, chunk) in r0.chunks(4096).enumerate() {
        sagebrush_interrupt::check_coarse();
        let start = i * 4096;
        for ((&x, &y), &z) in chunk.iter().zip(&r1[start..]).zip(&r2[start..]) {
            let a = mul_shoup(x, w0, wp0, P0);
            let b = mul_shoup(y, w1, wp1, P1);
            let c = mul_shoup(z, w2, wp2, P2);
            // sum(c_i/p_i) = q + coefficient/P. The fraction is < 1/128
            // (at most 2^50 products of two limbs, P > 2^185). Replacing
            // p_i by 2^62 loses < 3/32 since each p_i > 31*2^57.
            let q = (a + b + c + (1 << 61)) >> 62;
            let (a, b, c, d) = (a as u128, b as u128, c as u128, (q * P2) as u128);
            // Sum the low and high halves separately. Each low product
            // is < 2^126 and the incoming carry < 2^115.
            let lo = a * low(M0) + b * low(M1) + c * low(M2) + carry;
            let hi = a * (M0 >> 64) + b * (M1 >> 64) + c * (M2 >> 64);
            let (s, borrow) = lo.overflowing_sub(d * low(M2));
            out.push(s as u64);
            carry = hi + (s >> 64) - d * (M2 >> 64) - ((borrow as u128) << 64);
        }
        let reductions = 3 * chunk.len() as u64;
        ntt_core::count(reductions);
        ntt_core::tally_reductions(reductions);
    }
    debug_assert!(carry <= u64::MAX as u128);
    out.push(carry as u64);
    out
}

fn garner_words<const TRY: bool>(r0: &[u64], r1: &[u64], r2: &[u64], words: usize) -> Option<Vec<u64>> {
    use crate::nmod::{mul_shoup, shoup};
    let mut out = ntt_core::zeros::<u64, TRY>(words)?;
    let c = crt();
    let (plo, phi) = (c.p01 as u64, (c.p01 >> 64) as u64);
    let (p0, p1, p2) = (PRIMES[0].0, PRIMES[1].0, PRIMES[2].0);
    // W. Hart, Algorithms (private notes, Dec 2026), ch. 2.8.
    // Expand (r2 - v)/(p0 p1) as (r2 - r0)/(p0 p1) - t1/p1.
    // The first term is independent of t1. Adding 2p before subtracting
    // r0 keeps each Shoup input in [0,3p), since p0 < 2p2 < 2p1.
    let c12 = c.m2.mul(p0 - p2, c.c012);
    let (q01, q012, q12) = (shoup(c.c01, p1), shoup(c.c012, p2), shoup(c12, p2));
    let mut carry: u128 = 0;
    for i in 0..r0.len() {
        if i & 0xfff == 0 {
            sagebrush_interrupt::check_coarse();
        }
        let t1 = mul_shoup(r1[i] + 2 * p1 - r0[i], c.c01, q01, p1);
        let x = mul_shoup(r2[i] + 2 * p2 - r0[i], c.c012, q012, p2);
        let y = mul_shoup(t1, c12, q12, p2);
        let t2 = if x < y { x + p2 - y } else { x - y };
        let v = r0[i] as u128 + p0 as u128 * t1 as u128;
        // x = v + p0 p1 t2 = lo + hi 2^64
        let (s, o) = v.overflowing_add(plo as u128 * t2 as u128);
        let hi = (s >> 64) + phi as u128 * t2 as u128 + ((o as u128) << 64);
        let (w, c1) = (s as u64).overflowing_add(carry as u64);
        out[i] = w;
        carry = (carry >> 64) + hi + c1 as u128;
    }
    let mut i = r0.len();
    while carry != 0 {
        out[i] = carry as u64;
        carry >>= 64;
        i += 1;
    }
    Some(out)
}

#[cfg(test)]
mod tests {

    /// `sums_of_products` against the products summed exactly: random
    /// lengths (empty, one word, odd, up to thousands), all-ones words (the
    /// largest coefficients), one to four terms of either sign per output,
    /// operands shared between outputs, results that cancel to zero, are
    /// negative, or are exactly minus a power of 2^64.
    #[test]
    fn sums_of_products_are_the_signed_sums_exactly() {
        use dashu_int::{IBig, UBig};
        let mut seed = 0x5375_6d5f_6f66_5f70u64;
        let mut next = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        // (from bytes: dashu's words are u32 on 32-bit targets)
        let val = |w: &[u64]| IBig::from(UBig::from_le_bytes(&w.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>()));
        let check = |ops: &[Vec<u64>], outs: &[Vec<(usize, usize, bool)>], what: &str| {
            let refs: Vec<&[u64]> = ops.iter().map(|v| v.as_slice()).collect();
            let orefs: Vec<&[(usize, usize, bool)]> = outs.iter().map(|o| o.as_slice()).collect();
            let got = sums_of_products(&refs, &orefs);
            for (k, o) in outs.iter().enumerate() {
                let want = o.iter().fold(IBig::ZERO, |acc, &(i, j, neg)| {
                    let p = val(&ops[i]) * val(&ops[j]);
                    if neg { acc - p } else { acc + p }
                });
                let (neg, w) = &got[k];
                let g = if *neg { -val(w) } else { val(w) };
                assert_eq!(g, want, "{what}: output {k}");
                assert!(w.last() != Some(&0) && !(*neg && w.is_empty()), "{what}: normalized");
            }
        };
        for case in 0..80 {
            let nops = 2 + case % 7;
            let ops: Vec<Vec<u64>> = (0..nops)
                .map(|i| {
                    let len = match (case + i) % 5 {
                        0 => 0,
                        1 => 1,
                        2 => 1 + (next() % 40) as usize,
                        _ => 1 + (next() % 3000) as usize,
                    };
                    if case % 9 == 0 { vec![u64::MAX; len] } else { (0..len).map(|_| next()).collect() }
                })
                .collect();
            let outs: Vec<Vec<(usize, usize, bool)>> = (0..1 + case % 4)
                .map(|_| (0..1 + next() % 4).map(|_| ((next() % nops as u64) as usize, (next() % nops as u64) as usize, next() % 2 == 1)).collect())
                .collect();
            check(&ops, &outs, &format!("case {case}"));
        }
        let x: Vec<u64> = (0..700).map(|i| i * 0x9e37_79b9 + 1).collect();
        let y: Vec<u64> = (0..500).map(|i| !(i * 7)).collect();
        // a b - a b = 0; - a b; b a - a b with the operands' roles swapped
        check(&[x.clone(), y.clone()], &[vec![(0, 1, false), (0, 1, true)], vec![(0, 1, true)], vec![(1, 0, false), (0, 1, true)]], "cancelling");
        // -2^128 = -(2^128 * 1): its words all zero below the top
        check(&[vec![0, 0, 1], vec![1]], &[vec![(0, 1, true)], vec![(1, 1, true), (0, 1, false)]], "minus a power of 2^64");
        // four all-ones products of the longest length, one sign
        let big = vec![u64::MAX; 3000];
        check(&[big.clone(), big.clone()], &[vec![(0, 1, false); 4], vec![(0, 1, true); 4]], "largest coefficients");
        // nothing to multiply
        check(&[vec![], vec![5]], &[vec![(0, 1, false)], vec![]], "empty");
    }

    /// `sums_of_products` counts its work as the products do: per prime, each
    /// transformed operand's load and the accumulator's zero fill (here two
    /// one-point loads and one accumulator, 3 words), its reductions and
    /// transforms.
    #[test]
    fn sums_of_products_count_their_zero_fills() {
        let u0 = units();
        let r = sums_of_products(&[&[2], &[3]], &[&[(0, 1, false)]]);
        let u1 = units();
        assert_eq!(r, vec![(false, vec![6])]);
        assert_eq!(u1[2].wrapping_sub(u0[2]), 9, "zero-filled words: 3 primes x (2 loads + 1 accumulator)");
        assert!(u1[0].wrapping_sub(u0[0]) >= 3 && u1[1].wrapping_sub(u0[1]) >= 3);
    }

    /// The per-thread work counter (units) against the butterflies the
    /// transforms count where they happen: for products modulo m of many
    /// lengths, by every route (the NTT prime itself, one, two or three
    /// primes), a square or not, the counter's transform part minus the
    /// pointwise products equals the butterflies performed; its reductions
    /// are the inputs, the result per prime and the CRT pass.
    #[test]
    fn units_count_exactly_what_the_transforms_do() {
        let moduli = [Modulus::new(7), Modulus::new(65537), Modulus::new((1u64 << 31) - 1), Modulus::new(0x3ffffffffffe0001), Modulus::new((1 << 61) - 1)];
        for m in &moduli {
            for (la, lb) in [(1usize, 1usize), (3, 5), (40, 40), (100, 37), (513, 300), (1000, 1000)] {
                for square in [false, true] {
                    if square && la != lb {
                        continue;
                    }
                    let a: Vec<u64> = (0..la as u64).map(|i| (i * 7 + 3) % m.n).collect();
                    let b: Vec<u64> = (0..lb as u64).map(|i| (i * 11 + 5) % m.n).collect();
                    crate::ntt_core::BUTTERFLIES.with(|w| w.set(0));
                    let u0 = units();
                    let c = if square { mul_mod(&a, &a, m) } else { mul_mod(&a, &b, m) };
                    let u1 = units();
                    let fly = crate::ntt_core::BUTTERFLIES.with(|w| w.get());
                    let len = la + lb - 1;
                    assert_eq!(c.len(), len);
                    let n = len.next_power_of_two() as u64;
                    let convs = if is_ntt_prime(m, len) { 1 } else { primes_needed(m.n, la.min(lb)) as u64 };
                    let d = [u1[0].wrapping_sub(u0[0]), u1[1].wrapping_sub(u0[1]), u1[2].wrapping_sub(u0[2])];
                    assert_eq!(d[0] - convs * len as u64, fly, "p={} {}x{} square={}: butterflies", m.n, la, lb, square);
                    let loads = if square { 1 } else { 2 };
                    assert_eq!(d[2], convs * loads * n, "zero fills");
                    let inputs = (la + if square { 0 } else { lb }) as u64;
                    let crt = if is_ntt_prime(m, len) { 0 } else { convs * len as u64 };
                    assert_eq!(d[1], convs * (inputs + len as u64) + crt, "reductions");
                }
            }
        }
    }
    use super::*;

    #[test]
    fn mul_words_local_matches_mul_words_within_its_work() {
        let mut s = 0x5eed_u64;
        for (la, lb) in [(1usize, 1usize), (2, 3), (50, 50), (1000, 7), (4097, 4096), (1 << 15, 3)] {
            let a: Vec<u64> = (0..la).map(|_| rng(&mut s)).collect();
            let b: Vec<u64> = (0..lb).map(|_| rng(&mut s)).collect();
            crate::ntt_core::WORK.with(|c| c.set(0));
            let z = mul_words_local(&a, &b);
            let counted = crate::ntt_core::WORK.with(|c| c.get());
            assert_eq!(z, mul_words(&a, &b), "{} x {}", la, lb);
            // (the tables and convolutions are counted at their loops; Garner's
            // pass is the formula's last term, 16 per output word)
            let w = mul_words_local_work(la, lb).unwrap();
            assert!(counted + 16 * (la + lb) as u64 <= w, "{} x {}: counted {} + Garner, bound {}", la, lb, counted, w);
        }
        assert_eq!(mul_words_local(&[], &[1, 2]), vec![0, 0]);
        assert_eq!(mul_words_local_work(0, 5), Some(0));
        // (the closed forms never wrap: None, not a small number)
        assert_eq!(mul_words_local_work(usize::MAX, 2), None);
        assert_eq!(mul_words_local_peak(usize::MAX, 2), None);
    }

    fn rng(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn naive_mod(a: &[u64], b: &[u64], m: &Modulus) -> Vec<u64> {
        let mut c = vec![0u64; a.len() + b.len() - 1];
        for (i, &x) in a.iter().enumerate() {
            for (j, &y) in b.iter().enumerate() {
                c[i + j] = m.add(c[i + j], m.mul(x, y));
            }
        }
        c
    }

    #[test]
    fn short_transforms_modulo_primes_with_few_twos() {
        // primes with v2(p - 1) = 1..8, each at the longest transform it has
        for (p, v) in [
            (4294967311u64, 1u32),
            (4294967357, 2),
            (4294967497, 3),
            (4294967377, 4),
            (4294967969, 5),
            (4294968001, 6),
            (4294967681, 7),
            (4294977793, 8),
        ] {
            assert_eq!((p - 1).trailing_zeros(), v);
            let len = (1usize << v) / 2;
            let a = vec![1u64; len];
            let m = Modulus::new(p);
            let want = naive_mod(&a, &a, &m);
            assert_eq!(conv_ntt_prime(&a, &a, p), want, "p = {}", p);
        }
    }

    #[test]
    fn primes_have_roots() {
        for &(p, g) in &PRIMES {
            assert!(crate::nmod::is_prime(p) && (p - 1) % (1 << 50) == 0 && p < 1 << 62);
            let m = Modulus::new(p);
            assert_eq!(m.pow(g, (p - 1) / 2), p - 1); // g is a non-residue: order divisible by 2^50
        }
    }

    #[test]
    fn mul_mod_matches_naive() {
        let mut s = 12345u64;
        for n in [
            2u64,
            17,
            65537,
            (1 << 31) - 1,
            1_000_000_007,
            (1 << 61) - 1,
            u64::MAX - 58,
        ] {
            let m = Modulus::new(n);
            for (la, lb) in [
                (1, 1),
                (1, 7),
                (3, 5),
                (64, 64),
                (100, 33),
                (1000, 999),
                (5000, 3),
            ] {
                let a: Vec<u64> = (0..la).map(|_| rng(&mut s) % n).collect();
                let b: Vec<u64> = (0..lb).map(|_| rng(&mut s) % n).collect();
                assert_eq!(
                    mul_mod(&a, &b, &m),
                    naive_mod(&a, &b, &m),
                    "n={n} {la}x{lb}"
                );
                assert_eq!(mul_mod(&a, &a, &m), naive_mod(&a, &a, &m));
            }
        }
    }

    #[test]
    fn primes_needed_boundaries_match_naive() {
        let p0 = PRIMES[0].0 as u128;
        for (name, target, range) in [
            ("just below p0", p0 - 1, 0),
            ("between p0 and twice p0", p0 + p0 / 2, 1),
        ] {
            // Four equal terms make the middle coefficient 4 * x^2.  Pin
            // both sides of primes_needed's first boundary with real
            // products, not just the selector's return value.
            let x = (target / 4).isqrt();
            let bound = 4 * x * x;
            if range == 0 {
                assert!(bound < p0, "{name}: {bound} is not below {p0}");
            } else {
                assert!(
                    p0 <= bound && bound < 2 * p0,
                    "{name}: {bound} is not in [{p0}, {})",
                    2 * p0
                );
            }
            let m = Modulus::new(x as u64 + 1);
            let a = vec![x as u64; 4];
            assert_eq!(mul_mod(&a, &a, &m), naive_mod(&a, &a, &m), "{name}");
        }
    }

    #[test]
    fn shared_cache_evicts_beyond_table_capacity() {
        // p = c*2^20 + 1 keeps primitive-root factorization cheap while
        // giving more than 64 distinct admissible NTT moduli above 2^32.
        let mut c = 4097u64;
        let mut found = 0;
        while found < 66 {
            let p = c * (1 << 20) + 1;
            let m = Modulus::new(p);
            if is_ntt_prime(&m, 2) {
                let a = [p - 1, p - 2];
                let b = [p - 3];
                assert_eq!(conv_ntt_prime(&a, &b, p), naive_mod(&a, &b, &m), "p={p}");
                found += 1;
            }
            c += 2;
        }
        assert!(
            cache_stats().1 <= 64,
            "the shared cache exceeded its 64-table capacity"
        );
    }

    #[test]
    fn local_tables_same_products_without_the_cache() {
        let mut s = 31u64;
        for n in [
            2u64,
            65537,
            (1 << 61) - 1,
            4601552919265804289,
            (1 << 20) * 4097 + 1,
        ] {
            let m = Modulus::new(n);
            let lt = LocalTables::new(&m, 5000);
            assert!(lt.bytes() <= 3 * 32 * 8192);
            let calls = cache_stats().0;
            for (la, lb) in [(1, 1), (40, 40), (1000, 999), (4000, 1001), (2500, 2500)] {
                let a: Vec<u64> = (0..la).map(|_| rng(&mut s) % n).collect();
                let b: Vec<u64> = (0..lb).map(|_| rng(&mut s) % n).collect();
                assert_eq!(
                    mul_mod_in(&a, &b, &m, &lt),
                    naive_mod(&a, &b, &m),
                    "n={n} {la}x{lb}"
                );
                assert_eq!(mul_mod_in(&a, &a, &m, &lt), naive_mod(&a, &a, &m));
            }
            // (other tests may use the cache meanwhile: only this thread's
            // calls are certain, so the count cannot have gone down)
            assert!(cache_stats().0 >= calls);
        }
    }

    #[test]
    fn cyclic_square_rows_and_work() {
        // Little-endian dashu square crossing the 4p load boundary.
        let a = [u64::MAX, 4 * PRIMES[0].0, 1 << 63, 17];
        assert_eq!(
            mul_words(&a, &a),
            [
                1, 0x011ffffffffffff6, 0xfa60000000000017, 0xfee050ffffffffe6,
                0xec500000000000af, 0x4000000000000022, 0x132, 0,
            ]
        );
        // Cross every group boundary with a larger cached table.
        let mut seed = 317;
        for words in 2..=129 {
            let x: Vec<_> = (0..words).map(|_| rng(&mut seed)).collect();
            assert_eq!(mul_words(&x, &x), mul_words_local64(&x, &x));
        }
        use crate::ntt_core::{BUTTERFLIES, WORK};
        for words in [2, 3, 4, 5, 11, 4095, 4096, 4097, 5120, 65537] {
            let x = vec![u64::MAX; words];
            let len = 2 * words - 1;
            let log = log2_len(len);
            let n = 1usize << log;
            let [r0, r1, r2] = PRIMES.map(|(p, g)| {
                WORK.with(|w| w.set(0));
                let t = Table::new(p, g, MAX_LOG, log);
                assert!(WORK.with(|w| w.replace(0)) <= table_work(log).unwrap());
                BUTTERFLIES.with(|w| w.set(0));
                let before = units();
                let r = ntt_core::word_square(&x, &t, log);
                let after = units();
                let delta = |i: usize| after[i].wrapping_sub(before[i]);
                let products = 10 * len.div_ceil(4) as u64;
                assert_eq!(delta(0), BUTTERFLIES.with(|w| w.get()) + products);
                assert_eq!(delta(1), words as u64);
                assert_eq!(delta(2), if n == 4 { 2 } else { (n - 2 * words) as u64 });
                let measured = delta(0) + delta(1) + delta(2);
                assert_eq!(measured, WORK.with(|w| w.get()));
                assert!(measured + len as u64 <= conv_work(log).unwrap());
                r
            });
            let before = units();
            WORK.with(|w| w.set(0));
            let got = combine_words(&r0, &r1, &r2, log);
            assert_eq!(units()[1].wrapping_sub(before[1]), 3 * len as u64);
            assert_eq!(WORK.with(|w| w.get()), 3 * len as u64);
            // (B^words - 1)^2 in base B = 2^64.
            let mut want = vec![0; words];
            want[0] = 1;
            want.extend_from_slice(&x);
            want[words] -= 1;
            assert_eq!(got, want);
        }
    }

    #[test]
    fn carry_rows_from_dashu() {
        let a = [u64::MAX, PRIMES[0].0, PRIMES[1].0, PRIMES[2].0, 1 << 63];
        assert_eq!(
            mul_words(&a, &[u64::MAX; 4]),
            [
                1,
                13845191154443747326,
                13900360249879035902,
                13924004147922731006,
                9223372036854775806,
                4601552919265804289,
                4546383823830515713,
                4522739925786820609,
                9223372036854775808
            ]
        );
        assert_eq!(
            mul_words(&a, &a),
            [
                1,
                9243638235177943036,
                9313444029402185729,
                1044277729874149378,
                1761542147388997638,
                3068406137561808899,
                15876381381719228420,
                5655261160371388417,
                4522739925786820609,
                4611686018427387904
            ]
        );
    }

    #[test]
    fn pointwise_accepts_lazy_endpoints() {
        // For p = 3 or 5 mod 8 the Newton seed p has exactly three
        // correct bits. Four doublings give only 48 of the required 64.
        for p in PRIMES.map(|(p, _)| p).into_iter().chain([4294967311, 4294967371, 4294967357]) {
            for n in [1, 2, 4, 4096, 1 << 18] {
                let product = u64::pointwise(n, p);
                let values = [0, 1, p - 1, p, p + 1, 2 * p - 1];
                for x in values {
                    for y in values {
                        let z = product(x, y);
                        assert!(z < 2 * p);
                        let rem = |a: u64, b: u64| (a as u128 * b as u128) % p as u128;
                        assert_eq!(rem(z, n as u64), rem(x, y), "{x} * {y} / {n} mod {p}");
                    }
                }
            }
        }
    }

    #[test]
    fn convolution_work_bounds_the_counted_stages() {
        let (p, g) = PRIMES[0];
        let t = Table::new(p, g, MAX_LOG, 18);
        for log in [0, 1, 2, 3, 4, 7, 11, 12, 13, 14, 18] {
            let n = 1usize << log;
            let a = vec![u64::MAX; (n / 2).max(1)];
            let b = vec![1; n + 1 - a.len()];
            for rhs in [&a, &b] {
                ntt_core::WORK.with(|c| c.set(0));
                ntt_core::BUTTERFLIES.with(|c| c.set(0));
                let before = units();
                let z = conv_table(&a, rhs, &t);
                let after = units();
                let counted = ntt_core::WORK.with(|c| c.get());
                let measured: u64 = (0..3).map(|i| after[i].wrapping_sub(before[i])).sum();
                assert_eq!(z.len(), a.len() + rhs.len() - 1);
                assert_eq!(measured, counted);
                assert!(measured <= conv_work(log).unwrap(), "log={log}, measured={measured}");
                // each counter on its own, from the stages' sizes: the
                // butterflies the truncated transforms performed (counted at
                // their loops) plus the len pointwise products; the loaded
                // words and the len final reductions; n words filled per load
                // (a square loads and forward-transforms once).  Truncation
                // never does more than the full transforms' (n/2) lg n each.
                let len = a.len() + rhs.len() - 1;
                let lg = len.next_power_of_two().trailing_zeros() as u64;
                let m = 1u64 << lg;
                let square = std::ptr::eq(a.as_ptr(), rhs.as_ptr());
                let (loads, loaded) = if square { (1, a.len()) } else { (2, a.len() + rhs.len()) };
                let fly = ntt_core::BUTTERFLIES.with(|c| c.get());
                assert!(fly <= (loads + 1) * (m / 2) * lg, "log={log}, square={square}: {fly} butterflies");
                let want = [fly + len as u64, (loaded + len) as u64, loads * m];
                let got: [u64; 3] = std::array::from_fn(|i| after[i].wrapping_sub(before[i]));
                assert_eq!(got, want, "log={log}, square={square}");
            }
        }
    }

    #[cfg(target_pointer_width = "64")]
    #[test]
    #[ignore = "large exactness grid through 2^23 bits"]
    fn word_grid_against_dashu() {
        use dashu_int::UBig;
        let mut seed = 0x9e37_79b9_7f4a_7c15;
        let mut random = |n: usize| {
            let mut a: Vec<_> = (0..n).map(|_| rng(&mut seed)).collect();
            a[n - 1] |= 1 << 63;
            a
        };
        let check = |a: &[u64], b: &[u64]| {
            let x = UBig::from_words(a);
            let y = UBig::from_words(b);
            let want = if std::ptr::eq(a, b) { x.sqr() } else { x * y };
            let got = UBig::from_words(&mul_words(a, b));
            assert!(got == want, "{} x {}, square={}", a.len(), b.len(), std::ptr::eq(a, b));
        };
        for n in [3999, 4000, 4001] {
            let a = random(n);
            check(&a, &random(n));
            check(&a, &a);
        }
        for k in 10..=17 {
            let m = 1 << k;
            for n in [m - 1, m, m + 1, 5 * m / 4, 3 * m / 2, 7 * m / 4] {
                if n > (1 << 17) + 1 {
                    continue;
                }
                let a = random(n);
                check(&a, &random(n));
                check(&a, &a);
                check(&a, &random(n / 3 + 1));
                check(&random(4001), &a);
                let mut top = vec![0; n];
                top[n - 1] = 1 << 63;
                let ones = vec![u64::MAX; n];
                for v in [&top, &ones] {
                    check(v, v);
                    check(v, &v.clone());
                }
                check(&ones, &top);
            }
        }
    }

    #[test]
    fn mul_words_matches_dashu() {
        use dashu_int::UBig;
        let mut s = 777u64;
        for (la, lb) in [
            (1, 1),
            (2, 3),
            (50, 50),
            (300, 7),
            (5000, 4999),
            (20000, 20000),
        ] {
            let a: Vec<u64> = (0..la).map(|_| rng(&mut s)).collect();
            let mut b: Vec<u64> = (0..lb).map(|_| rng(&mut s)).collect();
            if la == 2 {
                b = vec![u64::MAX; lb];
            }
            let words = |v: &[u64]| {
                UBig::from_le_bytes(&v.iter().flat_map(|w| w.to_le_bytes()).collect::<Vec<u8>>())
            };
            let want = words(&a) * words(&b);
            assert_eq!(words(&mul_words(&a, &b)), want);
            assert_eq!(words(&mul_words(&a, &a)), words(&a) * words(&a));
        }
        let ones = vec![u64::MAX; 4096];
        let w = |v: &[u64]| {
            UBig::from_le_bytes(&v.iter().flat_map(|w| w.to_le_bytes()).collect::<Vec<u8>>())
        };
        assert_eq!(w(&mul_words(&ones, &ones)), w(&ones) * w(&ones));
    }
}
