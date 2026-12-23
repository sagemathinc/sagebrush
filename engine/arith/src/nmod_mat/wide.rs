//! Products of dense matrices over Z/n for n of any number of words (n
//! prime or not: nothing here divides by a residue).
//!
//! Multimodular (von zur Gathen and Gerhard, Modern Computer Algebra,
//! section 5.5): the factors' entries are taken as integers in [0, n), so
//! an entry x of the integer product satisfies 0 <= x <= k (n - 1)^2.  With
//! word primes p_j whose product P is above 2 k (n - 1)^2, the products
//! modulo each p_j ([`Mat::mul`]) determine x, and x mod n is read from the
//! residues without forming x:
//!
//!   t_j = x (P / p_j)^-1 mod p_j,   sum_j t_j (P / p_j) = x + q P,
//!
//! where q = floor(sum_j t_j / p_j), so x = sum_j t_j (P / p_j) - q P, taken
//! mod n with P / p_j and -P reduced beforehand ([`Recombine`]).
//!
//! The primes are the largest whose sums of k products fit a u64
//! (k (p - 1)^2 < 2^64) and below 2^29, so every product takes the 32-bit
//! kernel with one reduction an entry.  All the arithmetic on n's words is
//! on 32-bit halves with 64-bit products, which wasm32 has as single
//! instructions.
//!
//! Units: multiply-adds of halves (MulSchool), reductions (ModArith),
//! entries stored (Move); the products count their own.

use super::{product_peak, reduce32, Mat, Poll};
use crate::cost::Family;
use crate::nmod::Modulus;

/// The primes are below 2^29: a residue and seven products of a half by a
/// residue fit a u64 ([`residues`]), for at most one prime in sixteen more
/// than below 2^31.
const PRIME_CAP: u64 = 1 << 29;

/// The scale of [`Recombine`]'s quotient estimate, and the primes it is
/// proved for.
const Q_BITS: u32 = 48;
const MAX_PRIMES: usize = 1 << 16;

/// The bits of a little-endian number (0 for 0).
fn bit_len(n: &[u64]) -> u64 {
    match n.iter().rposition(|&w| w != 0) {
        Some(i) => 64 * i as u64 + u64::from(64 - n[i].leading_zeros()),
        None => 0,
    }
}

/// The primes' search starts below this: the largest s + 1 with
/// k s^2 < 2^64, at most [`PRIME_CAP`].
fn prime_start(k: usize) -> u64 {
    let s = (u64::MAX / (k as u64).max(1)).isqrt();
    PRIME_CAP.min(s + 1)
}

/// A lower bound for log2 p in units of 2^-32: with 2^e <= p < 2^(e + 1),
/// log2 p >= e + (p - 2^e) / 2^e (log2(1 + x) >= x on [0, 1]).
fn log2_floor(p: u64) -> u64 {
    let e = 63 - p.leading_zeros();
    (u64::from(e) << 32) + (((p - (1 << e)) << 32) >> e)
}

/// Whether n < 2^32 is prime: the strong test to the bases 2, 7 and 61,
/// which no composite below 4759123141 passes (G. Jaeschke, On strong
/// pseudoprimes to several bases, Math. Comp. 61 (1993)).  In 64-bit
/// remainders: several times faster in wasm32 than the 64-bit test, and the
/// search is most of a small product's time.
fn is_prime32(n: u64) -> bool {
    debug_assert!(n < 1 << 32);
    for p in [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 61] {
        if n % p == 0 {
            return n == p;
        }
    }
    if n < 2 {
        return false;
    }
    let s = (n - 1).trailing_zeros();
    [2u64, 7, 61].iter().all(|&a| {
        let (mut x, mut b, mut e) = (1, a, (n - 1) >> s);
        while e > 0 {
            if e & 1 == 1 {
                x = x * b % n;
            }
            b = b * b % n;
            e >>= 1;
        }
        x == 1
            || (0..s).any(|_| {
                let hit = x == n - 1;
                x = x * x % n;
                hit
            })
    })
}

/// The bits the product of the primes needs, over a modulus of `bits` bits
/// and inner dimension k: P > 2^(2 bits + bitlen(k) + 1) > 2 k (n - 1)^2.
fn need_bits(k: usize, bits: u64) -> Option<u64> {
    bits.checked_mul(2)?.checked_add(u64::from(usize::BITS - k.leading_zeros()) + 1)
}

/// A bound for the number of primes [`each_prime`] gives, in closed form:
/// they are above half of their start, so [`log2_floor`] of each is at least
/// the start's less one, rounded down.
fn primes_bound(k: usize, bits: u64) -> Option<usize> {
    let e = u64::from(62 - prime_start(k).leading_zeros());
    usize::try_from(need_bits(k, bits)? / e + 1).ok().filter(|&n| n < MAX_PRIMES)
}

/// Calls `f` with each prime of the product with inner dimension k over a
/// modulus of `bits` bits, descending: as many as give [`need_bits`] by
/// [`log2_floor`].  Allocates nothing.  Returns their number; `None` when they run out.
fn each_prime(k: usize, bits: u64, mut f: impl FnMut(u64)) -> Option<usize> {
    let need = need_bits(k, bits)?.checked_mul(1 << 32)?;
    let (mut have, mut count, mut p) = (0u64, 0, prime_start(k) + 1);
    while have < need {
        p -= 1;
        while !is_prime32(p) {
            // (far above the primes a frame's modulus and k can ask for)
            if p < 1 << 12 {
                return None;
            }
            p -= 1;
        }
        have += log2_floor(p);
        count += 1;
        f(p);
    }
    (count < MAX_PRIMES).then_some(count)
}

/// The number of primes of [`mul_wide`]'s product; `None` when there are
/// not enough.
pub fn wide_primes(k: usize, n: &[u64]) -> Option<usize> {
    each_prime(k, bit_len(n), |_| ())
}

/// The bytes live at once at most in [`mul_wide`] for an r x k by k x c
/// product over n with a fast-route allowance of `allowance` words, the
/// factors it is given included: the constants (per prime a [`Modulus`],
/// n's halves and at most 64 bytes beside them, for [`primes_bound`]'s; n's halves a few times
/// over) and the result's residues (4 bytes for each prime and entry), with
/// the larger of
/// - the factors, one prime's residues of them (a word an entry) and its
///   product ([`product_peak`]);
/// - the result, the factors freed.
///
/// `None` on an overflow or too few primes.
pub fn wide_peak_bytes(r: usize, k: usize, c: usize, n: &[u64], allowance: u64) -> Option<u64> {
    let l = n.len() as u64;
    let (rk, kc, rc) = (r.checked_mul(k)? as u64, k.checked_mul(c)? as u64, r.checked_mul(c)? as u64);
    let (mut product, mut fits) = (0u64, true);
    each_prime(k, bit_len(n), |p| match product_peak(r, k, c, &Modulus::new(p), allowance) {
        Some((peak, _)) => product = product.max(peak),
        None => fits = false,
    })?;
    let np = primes_bound(k, bit_len(n))? as u64;
    if !fits {
        return None;
    }
    let each = (core::mem::size_of::<Modulus>() as u64 + 64).checked_add(l.checked_mul(8)?)?;
    let consts = np.checked_mul(each)?.checked_add(l.checked_mul(64)?)?.checked_add(256)?;
    let residues = rc.checked_mul(np)?.checked_mul(4)?;
    let entries = rk.checked_add(kc)?;
    let product = entries.checked_mul(l.checked_add(1)?)?.checked_add(product)?.checked_mul(8)?;
    let result = rc.checked_mul(l)?.checked_mul(8)?;
    consts.checked_add(residues)?.checked_add(product.max(result))
}

/// The 32-bit halves of words, low first.
fn halves(w: &[u64]) -> impl Iterator<Item = u32> + '_ {
    w.iter().flat_map(|&x| [x as u32, (x >> 32) as u32])
}

/// Reduction modulo n >= 2^32 of numbers below 2^64 n: Knuth's algorithm D
/// (TAOCP 2, 4.3.1) with 32-bit digits, two quotient digits.
struct Wide {
    /// the number of n's halves, the top one nonzero: at least two
    m: usize,
    /// n shifted left until its top bit is set, m halves
    d: Vec<u32>,
    shift: u32,
}

impl Wide {
    fn new(n: &[u64]) -> Wide {
        let mut d = Vec::with_capacity(2 * n.len());
        d.extend(halves(n));
        while d.last() == Some(&0) {
            d.pop();
        }
        let m = d.len();
        assert!(m >= 2, "a modulus of at least two halves");
        let shift = d[m - 1].leading_zeros();
        if shift > 0 {
            for i in (0..m).rev() {
                let low = if i > 0 { d[i - 1] >> (32 - shift) } else { 0 };
                d[i] = (d[i] << shift) | low;
            }
        }
        Wide { m, d, shift }
    }

    /// v <- v mod n in v's low m halves, the rest cleared.
    fn reduce(&self, v: &mut [u32]) {
        let (m, s) = (self.m, self.shift);
        debug_assert_eq!(v.len(), m + 2);
        if s > 0 {
            // (v < 2^64 n, so v 2^s < 2^64 (n 2^s) keeps m + 2 halves)
            debug_assert_eq!(v[m + 1] >> (32 - s), 0);
            for i in (1..m + 2).rev() {
                v[i] = (v[i] << s) | (v[i - 1] >> (32 - s));
            }
            v[0] <<= s;
        }
        self.digit(&mut v[1..m + 2]);
        self.digit(&mut v[..m + 1]);
        if s > 0 {
            for i in 0..m - 1 {
                v[i] = (v[i] >> s) | (v[i + 1] << (32 - s));
            }
            v[m - 1] >>= s;
        }
    }

    /// One quotient digit: u (m + 1 halves, below 2^32 d) <- u mod d.
    #[inline]
    fn digit(&self, u: &mut [u32]) {
        let (m, d) = (self.m, &self.d[..]);
        let top = (u64::from(u[m]) << 32) | u64::from(u[m - 1]);
        let (d1, d2) = (u64::from(d[m - 1]), u64::from(d[m - 2]));
        // the estimate from two digits by one, corrected by the third: at
        // most one too large (Knuth, theorem B and step D3)
        let (mut q, mut r) = if u64::from(u[m]) >= d1 { (u64::from(u32::MAX), top - u64::from(u32::MAX) * d1) } else { (top / d1, top % d1) };
        while r >> 32 == 0 && q * d2 > (r << 32 | u64::from(u[m - 2])) {
            q -= 1;
            r += d1;
        }
        let (mut carry, mut borrow) = (0u64, 0i64);
        for (x, &y) in u[..m].iter_mut().zip(d) {
            carry += q * u64::from(y);
            let t = i64::from(*x) - (carry & 0xffff_ffff) as i64 + borrow;
            *x = t as u32;
            borrow = t >> 32;
            carry >>= 32;
        }
        let t = i64::from(u[m]) - carry as i64 + borrow;
        u[m] = t as u32;
        if t < 0 {
            let mut c = 0u64;
            for (x, &y) in u[..m].iter_mut().zip(d) {
                c += u64::from(*x) + u64::from(y);
                *x = c as u32;
                c >>= 32;
            }
            u[m] = u[m].wrapping_add(c as u32);
        }
        debug_assert_eq!(u[m], 0);
    }

    /// v += t h for h of m halves (v of m + 2, the sum below 2^64 n).
    #[inline]
    fn add_scaled(v: &mut [u32], h: &[u32], t: u32) {
        let mut carry = 0u64;
        for (x, &y) in v.iter_mut().zip(h) {
            // (below (2^32 - 1)^2 + 2 (2^32 - 1) < 2^64)
            carry += u64::from(t) * u64::from(y) + u64::from(*x);
            *x = carry as u32;
            carry >>= 32;
        }
        for x in &mut v[h.len()..] {
            carry += u64::from(*x);
            *x = carry as u32;
            carry >>= 32;
        }
        debug_assert_eq!(carry, 0);
    }
}

/// The constants that take the residues of x, 0 <= x < P / 2, to x mod n.
struct Recombine {
    wide: Wide,
    mods: Vec<Modulus>,
    /// (P / p_j)^-1 mod p_j, and its floor(w 2^32 / p_j) (Shoup)
    w: Vec<(u32, u32)>,
    /// floor(2^Q_BITS / p_j)
    f: Vec<u64>,
    /// P / p_j mod n, m halves each, then -P mod n
    q: Vec<u32>,
}

impl Recombine {
    fn new(k: usize, n: &[u64], poll: &mut Poll) -> Option<Recombine> {
        let bits = bit_len(n);
        let mut mods = Vec::with_capacity(primes_bound(k, bits)?);
        let np = each_prime(k, bits, |p| mods.push(Modulus::new(p)))?;
        let wide = Wide::new(n);
        let m = wide.m;
        let mut w = Vec::with_capacity(np);
        let mut f = Vec::with_capacity(np);
        let mut q = Vec::with_capacity((np + 1) * m);
        let mut v = vec![0u32; m + 2];
        let mut x = vec![0u32; m];
        // (row np: the whole product, negated below)
        for j in 0..=np {
            x.fill(0);
            x[0] = 1;
            let mut inv = 1;
            for (i, pi) in mods.iter().enumerate() {
                if i == j {
                    continue;
                }
                v.fill(0);
                Wide::add_scaled(&mut v, &x, pi.n as u32);
                wide.reduce(&mut v);
                x.copy_from_slice(&v[..m]);
                if let Some(pj) = mods.get(j) {
                    inv = pj.mul(inv, pj.reduce(pi.n));
                }
            }
            q.extend_from_slice(&x);
            if let Some(pj) = mods.get(j) {
                let u = pj.inv(inv).expect("distinct primes");
                w.push((u as u32, ((u << 32) / pj.n) as u32));
                f.push((1u64 << Q_BITS) / pj.n);
            }
            poll.count(Family::MulSchool, (2 * np * m) as u64);
            poll.count(Family::ModArith, 2 * np as u64);
            poll.add(4 * np * m);
        }
        // -P mod n (P is not a multiple of n in general, but may be: then 0)
        let last = &mut q[np * m..];
        if last.iter().any(|&h| h != 0) {
            let mut borrow = 0i64;
            for (x, y) in last.iter_mut().zip(halves(n)) {
                let t = i64::from(y) - i64::from(*x) + borrow;
                *x = t as u32;
                borrow = t >> 32;
            }
        }
        Some(Recombine { wide, mods, w, f, q })
    }

    /// x mod n into v's low m halves, from x mod p_j = r(j).
    ///
    /// The quotient: with t_j / p_j summing to q + x / P, 0 <= x / P < 1/2,
    /// and s = sum_j t_j floor(2^48 / p_j), each term less than t_j < 2^29
    /// below 2^48 t_j / p_j, and fewer than 2^16 terms:
    /// 2^48 (q + x / P) - 2^47 < s <= 2^48 (q + x / P), so
    /// floor((s + 2^47) / 2^48) = q.  And v is at most
    /// (sum_j t_j + q) n < 2^48 n, within [`Wide::reduce`]'s 2^64 n.
    #[inline]
    fn value(&self, r: impl Fn(usize) -> u32, v: &mut [u32]) {
        let m = self.wide.m;
        v.fill(0);
        let mut s = 1u64 << (Q_BITS - 1);
        for (j, ((md, &(w, wp)), &f)) in self.mods.iter().zip(&self.w).zip(&self.f).enumerate() {
            let (r, p) = (u64::from(r(j)), md.n);
            // (Shoup: below 2 p < 2^32)
            let t = r * u64::from(w) - ((r * u64::from(wp)) >> 32) * p;
            let t = if t >= p { t - p } else { t };
            s += t * f;
            Wide::add_scaled(v, &self.q[j * m..(j + 1) * m], t as u32);
        }
        Wide::add_scaled(v, &self.q[self.mods.len() * m..], (s >> Q_BITS) as u32);
        self.wide.reduce(v);
    }
}

/// The entries of a (l words each) modulo a prime p < 2^29: their halves
/// times the powers of 2^32 mod p, reduced every three words, as a residue
/// and seven products of a half by a residue are below 2^29 + 7 2^61 < 2^64.
fn residues(a: &[u64], l: usize, rows: usize, cols: usize, m: Modulus, pw: &mut Vec<(u32, u32)>, poll: &mut Poll) -> Mat {
    let (p, pinv) = (m.n, u64::MAX / m.n);
    let r = (1u64 << 32) % p;
    pw.clear();
    let mut x = 1;
    for _ in 0..l {
        let y = x * r % p;
        pw.push((x as u32, y as u32));
        x = y * r % p;
    }
    let mut d = Vec::with_capacity(rows * cols);
    // (about 2^14 words between two polls)
    for run in a.chunks(l * (1usize << 14).div_ceil(l)) {
        d.extend(run.chunks_exact(l).map(|e| {
            e.chunks(3).zip(pw.chunks(3)).fold(0, |s, (e, pw)| {
                let t = e.iter().zip(pw).fold(s, |t, (&x, &(lo, hi))| t + (x & 0xffff_ffff) * u64::from(lo) + (x >> 32) * u64::from(hi));
                reduce32(t, p, pinv)
            })
        }));
        poll.count(Family::MulSchool, 2 * run.len() as u64);
        poll.count(Family::ModArith, (run.len() / l * l.div_ceil(3)) as u64);
        poll.count(Family::Move, (run.len() / l) as u64);
        poll.add(2 * run.len());
    }
    Mat { rows, cols, m, d }
}

/// The product of an r x k matrix a by a k x c matrix b over Z/n, every
/// entry of the three n.len() little-endian words in [0, n), row-major;
/// n >= 2^32 with a nonzero top word, r, k, c >= 1.  `None` when there are
/// too few primes for n's size and k ([`wide_primes`]).  Holds at most
/// [`wide_peak_bytes`] at once, a and b (freed once their last residues are
/// taken) included.  Asks for Stop as the word-size product does.
pub fn mul_wide(n: &[u64], a: Vec<u64>, b: Vec<u64>, r: usize, k: usize, c: usize) -> Option<Vec<u64>> {
    let l = n.len();
    assert!(n.last().is_some_and(|&w| w != 0) && r.min(k).min(c) >= 1);
    assert!(a.len() == r * k * l && b.len() == k * c * l);
    let mut poll = Poll::new();
    let rec = Recombine::new(k, n, &mut poll)?;
    let np = rec.mods.len();
    // (by prime, then entry)
    let mut res: Vec<u32> = Vec::with_capacity(np * r * c);
    let mut pw = Vec::with_capacity(l);
    for &m in &rec.mods {
        let x = residues(&a, l, r, k, m, &mut pw, &mut poll);
        let y = residues(&b, l, k, c, m, &mut pw, &mut poll);
        let z = x.mul(&y);
        drop((x, y));
        for run in z.d.chunks(1 << 14) {
            res.extend(run.iter().map(|&e| e as u32));
            poll.count(Family::Move, run.len() as u64);
            poll.add(run.len());
        }
    }
    drop((a, b));
    let (m, rc) = (rec.wide.m, r * c);
    let mut out = Vec::with_capacity(rc * l);
    let mut v = vec![0u32; m + 2];
    for e in 0..rc {
        rec.value(|j| res[j * rc + e], &mut v);
        let half = |i: usize| if i < m { u64::from(v[i]) } else { 0 };
        out.extend((0..l).map(|i| half(2 * i) | half(2 * i + 1) << 32));
        poll.count(Family::MulSchool, ((np + 3) * m) as u64);
        poll.count(Family::ModArith, np as u64 + 1);
        poll.count(Family::Move, l as u64);
        poll.add((np + 3) * m);
    }
    Some(out)
}

#[cfg(test)]
mod tests;
