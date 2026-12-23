//! Polynomials over Z/n (word-size n), as coefficient vectors with the
//! constant term first and no trailing zeros (the zero polynomial is
//! empty).  Products use schoolbook multiplication with delayed reduction
//! for short inputs and the NTT ([`crate::ntt::mul_mod`]) otherwise;
//! division by long divisors uses Newton iteration for the inverse of the
//! reversed divisor (von zur Gathen and Gerhard, Modern Computer Algebra,
//! section 9.1).

use crate::cost::Family;
use crate::nmod::Modulus;
use crate::cost::FAMILIES;
use crate::cost::{publish_progress, tally, tally_all};
use crate::ntt;

pub type Poly = Vec<u64>;

/// Where products get their transform tables: the shared cache, or a
/// computation's own ([`ntt::LocalTables`], bounded by its sizes).
#[derive(Clone, Copy)]
enum Tabs<'a> {
    Shared,
    Local(&'a ntt::LocalTables),
    Resultant(&'a ntt::LocalTables),
}

/// Asks for Stop (check_coarse, which asks the wasm host at every call)
/// about every 2^16 units of work; counts the units by family
/// ([`cost::tally`](crate::cost::tally)) and publishes a metered region's
/// progress at each poll.
pub(crate) struct Poll {
    since: u64,
    /// The part of `since` already counted: the rest is multiply-adds
    /// (MulSchool), so on the hot path the Stop counter is the unit
    /// counter and a row costs one add, as before metering.
    mark: u64,
    /// Units counted since the last flush, per family: flushed to the
    /// thread's counter at each poll and when the Poll drops (one
    /// thread-local access per kernel call, not per row).
    acc: [u64; FAMILIES],
}

impl Poll {
    pub(crate) fn new() -> Poll {
        Poll { since: 0, mark: 0, acc: [0; FAMILIES] }
    }
    /// `work` units of family `f`, of which `poll` count toward the next
    /// Stop poll (the poll interval keeps its old weights where a unit is
    /// cheaper than its weight: an inverse).
    #[inline]
    pub(crate) fn add_weighted(&mut self, f: Family, work: usize, poll: usize) {
        self.settle();
        self.acc[f as usize] += work as u64;
        self.since += poll as u64;
        self.mark = self.since;
        self.check();
    }
    /// `work` multiply-adds (MulSchool), all counting toward the next poll.
    #[inline]
    pub(crate) fn mul_adds(&mut self, work: usize) {
        self.since += work as u64;
        self.check();
    }
    #[inline]
    fn settle(&mut self) {
        self.acc[Family::MulSchool as usize] += self.since - self.mark;
        self.mark = self.since;
    }
    #[inline]
    fn check(&mut self) {
        if self.since >= 1 << 16 {
            self.flush();
            self.since = 0;
            self.mark = 0;
            sagebrush_interrupt::check_coarse();
            publish_progress();
        }
    }
    fn flush(&mut self) {
        self.settle();
        if self.acc.iter().any(|&x| x != 0) {
            tally_all(&self.acc);
            self.acc = [0; FAMILIES];
        }
    }
}

impl Drop for Poll {
    fn drop(&mut self) {
        // (also while unwinding: work done before a Stop is still counted)
        self.flush();
    }
}

/// Products with a factor shorter than this are schoolbook.
pub const MUL_CUTOFF: usize = 40;
/// Divisions with divisor and quotient both at least this long use Newton.
pub const DIV_CUTOFF: usize = 60;

pub fn trim(mut v: Poly) -> Poly {
    while v.last() == Some(&0) {
        v.pop();
    }
    v
}

/// The degree (-1 for zero).
pub fn degree(a: &[u64]) -> isize {
    a.len() as isize - 1
}

/// How many products of reduced residues fit in a u128 sum.
fn batch(m: &Modulus) -> usize {
    let sq = (m.n as u128 - 1) * (m.n as u128 - 1);
    if sq == 0 {
        usize::MAX
    } else {
        (u128::MAX / sq).min(usize::MAX as u128) as usize
    }
}

/// mul_classical's Stop poll and unit count.  The poll keeps its weight
/// from before metering, min(la, lb) per output row (a poll at least that
/// often); the units are the exact multiply-adds of the rows completed,
/// from their closed form, charged at each poll and at the end (also when
/// a Stop unwinds: only the rows done), never ahead of the work.
struct SchoolRows {
    since: u64,
    next: u64,
    w: u64,
    la: u64,
    lb: u64,
    credited: u64,
    complete: bool,
}

impl SchoolRows {
    fn new(la: usize, lb: usize) -> SchoolRows {
        let w = la.min(lb) as u64;
        SchoolRows { since: 0, next: 1 << 16, w, la: la as u64, lb: lb as u64, credited: 0, complete: false }
    }
    /// The start of an output row (the poll, as before metering).
    #[inline]
    fn row(&mut self) {
        self.since += self.w;
        if self.since >= self.next {
            self.next = self.since + (1 << 16);
            // (the rows before this one are done)
            self.credit(self.since / self.w - 1);
            sagebrush_interrupt::check_coarse();
            publish_progress();
        }
    }
    /// The multiply-adds of output rows 0..rows: row r has
    /// min(r, la - 1) - max(0, r - (lb - 1)) + 1 of them.
    fn units(&self, rows: u64) -> u64 {
        let (c, d) = (self.la - 1, self.lb - 1);
        let upto_c = if rows <= c + 1 { rows * rows.saturating_sub(1) / 2 } else { c * (c + 1) / 2 + (rows - c - 1) * c };
        let past_d = if rows <= d + 1 {
            0
        } else {
            let k = rows - d - 1;
            k * (k + 1) / 2
        };
        upto_c - past_d + rows
    }
    fn credit(&mut self, rows: u64) {
        let u = self.units(rows);
        if u > self.credited {
            tally(Family::MulSchool, u - self.credited);
            self.credited = u;
        }
    }
}

impl Drop for SchoolRows {
    fn drop(&mut self) {
        // all rows on completion; on an unwind (a Stop at a row's poll) the
        // rows before that one
        let started = self.since / self.w;
        self.credit(if self.complete { started } else { started.saturating_sub(1) });
    }
}

fn mul_classical(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    let len = a.len() + b.len() - 1;
    let k = batch(m);
    let mut c = Vec::with_capacity(len);
    let mut poll = SchoolRows::new(a.len(), b.len());
    for i in 0..len {
        poll.row();
        let lo = i.saturating_sub(b.len() - 1);
        let hi = i.min(a.len() - 1);
        let mut acc = 0u128;
        let mut cnt = 0;
        let mut r = 0u64;
        for j in lo..=hi {
            acc += a[j] as u128 * b[i - j] as u128;
            cnt += 1;
            if cnt == k {
                r = m.add(r, m.reduce_u128(acc));
                acc = 0;
                cnt = 0;
            }
        }
        c.push(m.add(r, m.reduce_u128(acc)));
    }
    poll.complete = true;
    c
}

/// a * b mod n.
pub fn mul(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    mul_t(a, b, m, Tabs::Shared)
}

/// [`mul`] with the caller's transform tables (for products of length at
/// least a.len() + b.len() - 1).
pub fn mul_in(a: &[u64], b: &[u64], m: &Modulus, lt: &ntt::LocalTables) -> Poly {
    mul_t(a, b, m, Tabs::Local(lt))
}

fn mul_t(a: &[u64], b: &[u64], m: &Modulus, t: Tabs) -> Poly {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let square = std::ptr::eq(a, b);
    let c = if a.len().min(b.len()) < MUL_CUTOFF {
        mul_classical(a, b, m)
    } else {
        let b = if square { a } else { b };
        match t {
            Tabs::Shared => ntt::mul_mod(a, b, m),
            Tabs::Local(lt) | Tabs::Resultant(lt) => ntt::mul_mod_in(a, b, m, lt),
        }
    };
    trim(c)
}

/// The longest product [`mul_in`] transforms for factors of these lengths
/// (0 when the product is schoolbook): the LocalTables to build.
pub fn mul_table_len(la: usize, lb: usize) -> usize {
    if la == 0 || lb == 0 || la.min(lb) < MUL_CUTOFF {
        0
    } else {
        la + lb - 1
    }
}

/// a * b mod (n, x^k).
pub fn mullow(a: &[u64], b: &[u64], k: usize, m: &Modulus) -> Poly {
    mullow_t(a, b, k, m, Tabs::Shared)
}

fn mullow_t(a: &[u64], b: &[u64], k: usize, m: &Modulus, t: Tabs) -> Poly {
    let a = &a[..a.len().min(k)];
    let b = &b[..b.len().min(k)];
    let mut c = mul_t(a, b, m, t);
    c.truncate(k);
    trim(c)
}

pub fn add(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    let (long, short) = if a.len() >= b.len() { (a, b) } else { (b, a) };
    tally(Family::Move, long.len() as u64);
    tally(Family::ModArith, short.len() as u64);
    let mut c = long.to_vec();
    for (x, &y) in c.iter_mut().zip(short) {
        *x = m.add(*x, y);
    }
    trim(c)
}

pub fn sub(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    tally(Family::Move, a.len().max(b.len()) as u64);
    tally(Family::ModArith, b.len() as u64);
    let mut c = a.to_vec();
    if c.len() < b.len() {
        c.resize(b.len(), 0);
    }
    for (x, &y) in c.iter_mut().zip(b) {
        *x = m.sub(*x, y);
    }
    trim(c)
}

pub fn scale(a: &[u64], s: u64, m: &Modulus) -> Poly {
    tally(Family::ModArith, a.len() as u64);
    trim(a.iter().map(|&x| m.mul(x, s)).collect())
}

pub fn neg(a: &[u64], m: &Modulus) -> Poly {
    tally(Family::ModArith, a.len() as u64);
    a.iter().map(|&x| m.neg(x)).collect()
}

/// The monic associate (n prime, or a's leading coefficient a unit).
pub fn monic(a: &[u64], m: &Modulus) -> Poly {
    match a.last() {
        None => vec![],
        Some(&l) => {
            // (the inverse: one ModArith unit; the scaling: a.len())
            tally(Family::ModArith, 1);
            scale(a, m.inv(l).expect("leading coefficient not a unit"), m)
        }
    }
}

pub fn derivative(a: &[u64], m: &Modulus) -> Poly {
    tally(Family::ModArith, a.len().saturating_sub(1) as u64);
    trim(a.iter().enumerate().skip(1).map(|(i, &c)| m.mul(m.reduce(i as u64), c)).collect())
}

pub fn eval(a: &[u64], x: u64, m: &Modulus) -> u64 {
    tally(Family::MulSchool, a.len() as u64);
    a.iter().rev().fold(0, |acc, &c| m.add(m.mul(acc, x), c))
}

/// The inverse of f modulo x^k (f[0] a unit), by Newton iteration.
pub fn inv_series(f: &[u64], k: usize, m: &Modulus) -> Poly {
    inv_series_t(f, k, m, Tabs::Shared)
}

fn inv_series_t(f: &[u64], k: usize, m: &Modulus, t: Tabs) -> Poly {
    let _phase = sagebrush_interrupt::enter("newton-inverse");
    let mut g = vec![m.inv(f[0]).expect("constant term not a unit")];
    if k == 0 {
        // (modulo x^0 the inverse has no coefficients)
        return vec![];
    }
    let mut len = 1;
    while len < k {
        sagebrush_interrupt::check_coarse();
        len = (2 * len).min(k);
        // g <- g (2 - f g) mod x^len
        let mut h = neg(&mullow_t(f, &g, len, m, t), m);
        if h.is_empty() {
            h.push(0);
        }
        h[0] = m.add(h[0], 2 % m.n);
        g = mullow_t(&g, &trim(h), len, m, t);
    }
    g
}

/// A copy of a polynomial, counted as Move.
#[inline]
fn copy(a: &[u64]) -> Poly {
    tally(Family::Move, a.len() as u64);
    a.to_vec()
}

fn rev(a: &[u64], len: usize) -> Poly {
    tally(Family::Move, len.max(a.len()) as u64);
    let mut r: Poly = a.iter().rev().cloned().collect();
    r.resize(len, 0);
    r
}

/// dst += c * src (mod n), c reduced.
#[inline]
fn axpy(dst: &mut [u64], src: &[u64], c: u64, m: &Modulus) {
    if m.n < 1 << 63 {
        let cp = m.shoup(c);
        for (x, &y) in dst.iter_mut().zip(src) {
            *x = m.add(*x, crate::nmod::mul_shoup(y, c, cp, m.n));
        }
    } else {
        for (x, &y) in dst.iter_mut().zip(src) {
            *x = m.add(*x, m.mul(y, c));
        }
    }
}

/// x mod n for x < 2^64 and 2 <= n < 2^32, given v = floor(2^64 / n):
/// v > 2^64/n - 1, so q = floor(x v / 2^64) > x/n - x/2^64 - 1 > x/n - 2,
/// hence 0 <= x - q n < 2n, and one masked subtraction reduces it.
#[inline(always)]
fn barrett(x: u64, n: u64, v: u64) -> u64 {
    let q = ((x as u128 * v as u128) >> 64) as u64;
    let r = x - q * n;
    r - (n & ((r >= n) as u64).wrapping_neg())
}

// On wasm a high word of a 64 x 64 product takes several multiplies
// and carries. Fuse the two products before reducing, where possible.
#[cfg(any(test, target_arch = "wasm32"))]
fn fused_row(r: &mut [u64], b: &[u64], x: u64, y: u64, p: u64) -> bool {
    if p < 1 << 31 && p & 1 != 0 {
        // Montgomery with radix R=2^32. Starting at one correct bit,
        // five Newton lifts give p' = -1/p mod R.
        let mut inv = 1u32;
        for _ in 0..5 {
            inv = inv.wrapping_mul(2u32.wrapping_sub(inv.wrapping_mul(p as u32)));
        }
        let (x, y) = ((x << 32) % p, (y << 32) % p);
        let mut prev = 0;
        for (v, &w) in r.iter_mut().zip(b) {
            let t = w * x + prev * y;
            // t < 2p² < Rp, so the sum fits and its high half is < 2p.
            let u = (t as u32).wrapping_mul(inv.wrapping_neg());
            let a = ((t + u as u64 * p) >> 32) + *v;
            let a = if a >= p { a - p } else { a };
            *v = if a >= p { a - p } else { a };
            prev = w;
        }
        return true;
    }
    if p == (1 << 61) - 1 {
        // Split at bit 31. Two low products fit in 63 bits, the
        // four cross products in 63, and two high products in 61.
        // Fold 2^61 = 1 before adding the row (< 6p in total).
        const MASK: u64 = (1 << 31) - 1;
        let (xl, xh, yl, yh) = (x & MASK, x >> 31, y & MASK, y >> 31);
        let (mut al, mut ah) = (0, 0);
        for (v, &w) in r.iter_mut().zip(b) {
            let (bl, bh) = (w & MASK, w >> 31);
            let lo = xl * bl + yl * al;
            let mid = xl * bh + xh * bl + yl * ah + yh * al;
            let hi = xh * bh + yh * ah;
            let a = *v + (lo & p) + (lo >> 61) + ((mid << 31) & p) + (mid >> 30) + 2 * hi;
            let a = (a & p) + (a >> 61);
            *v = if a >= p { a - p } else { a };
            (al, ah) = (bl, bh);
        }
        return true;
    }
    false
}

/// r <- r mod b in place, recording the quotient if asked.
/// (Stop is polled through `poll`, a row of db multiply-adds at a time.)
fn rem_in_place(r: &mut Poly, b: &[u64], linv: u64, m: &Modulus, mut q: Option<&mut Poly>, poll: &mut Poll) {
    let db = b.len() - 1;
    if r.len() <= db {
        return;
    }
    if let Some(q) = q.as_deref_mut() {
        q.clear();
        q.resize(r.len() - db, 0);
    }
    if r.len() - db <= 2 && db >= 1 && m.n < 1 << 62 {
        // the usual Euclid step: both quotient coefficients first, then one
        // fused pass (row by row, each row would wait on the previous one)
        let ql = r.len() - db;
        poll.mul_adds(2 * db);
        let q1 = m.mul(r[r.len() - 1], linv);
        let q0 = if ql == 2 { m.mul(m.sub(r[db], m.mul(q1, b[db - 1])), linv) } else { 0 };
        let (q0, q1) = if ql == 2 { (q0, q1) } else { (q1, 0) };
        if let Some(q) = q.as_deref_mut() {
            q[0] = q0;
            if ql == 2 {
                q[1] = q1;
            }
        }
        let (n0, n1) = (m.neg(q0), m.neg(q1));
        #[cfg(any(test, target_arch = "wasm32"))]
        if fused_row(&mut r[..db], b, n0, n1, m.n) {
            r.truncate(db);
            while r.last() == Some(&0) {
                r.pop();
            }
            return;
        }
        let (p0, p1) = (m.shoup(n0), m.shoup(n1));
        let n = m.n;
        if db > 0 {
            r[0] = m.add(r[0], crate::nmod::mul_shoup(b[0], n0, p0, n));
        }
        for j in 1..db {
            // < 3n < 2^64, then two branch-free conditional subtractions
            let s = r[j] + crate::nmod::mul_shoup(b[j], n0, p0, n) + crate::nmod::mul_shoup(b[j - 1], n1, p1, n);
            let s = s - (n & ((s >= n) as u64).wrapping_neg());
            r[j] = s - (n & ((s >= n) as u64).wrapping_neg());
        }
        r.truncate(db);
        while r.last() == Some(&0) {
            r.pop();
        }
        return;
    }
    if m.n >= 2 && m.n < 1 << 32 {
        // A half-word modulus: every row update x + c' y (x, c', y < n) is
        // below n + n^2 <= 2^64 and is reduced by one Barrett step with no
        // division and no data-dependent branch.  The Shoup rows below ran
        // about 3x slower on varying inputs than on a repeated one (and 5x
        // slower than these) on an AMD Zen 3; the results are identical.
        let n = m.n;
        let v = ((1u128 << 64) / n as u128) as u64;
        for i in (0..r.len() - db).rev() {
            poll.mul_adds(db + 1);
            let c = barrett(r[i + db] * linv, n, v);
            if let Some(q) = q.as_deref_mut() {
                q[i] = c;
            }
            if c != 0 {
                let nc = n - c;
                for (x, &y) in r[i..i + db].iter_mut().zip(&b[..db]) {
                    *x = barrett(*x + nc * y, n, v);
                }
            }
        }
    } else {
        for i in (0..r.len() - db).rev() {
            poll.mul_adds(db + 1);
            let c = m.mul(r[i + db], linv);
            if let Some(q) = q.as_deref_mut() {
                q[i] = c;
            }
            if c != 0 {
                axpy(&mut r[i..i + db], &b[..db], m.neg(c), m);
            }
        }
    }
    r.truncate(db);
    while r.last() == Some(&0) {
        r.pop();
    }
}

fn divrem_classical(a: &[u64], b: &[u64], linv: u64, m: &Modulus) -> (Poly, Poly) {
    let _phase = sagebrush_interrupt::enter("classical-divide");
    let mut r = copy(a);
    let mut q = vec![];
    rem_in_place(&mut r, b, linv, m, Some(&mut q), &mut Poll::new());
    (trim(q), r)
}

/// The monic gcd by Euclid's algorithm, in place: at most
/// lb (la + lb) + 129 lb + 128 multiply-adds for inputs of lengths la >=
/// lb (the quotient rows of all steps number at most la + lb), polled
/// every 2^16 of them.
fn gcd_euclid(mut a: Poly, mut b: Poly, m: &Modulus) -> Poly {
    let _phase = sagebrush_interrupt::enter("euclid");
    let mut poll = Poll::new();
    while !b.is_empty() {
        // (one inverse of the leading coefficient: one ModArith unit, weighted
        // 128 toward the next Stop poll as before)
        poll.add_weighted(Family::ModArith, 1, 128);
        let linv = m.inv(*b.last().unwrap()).expect("modulus not prime");
        rem_in_place(&mut a, &b, linv, m, None, &mut poll);
        std::mem::swap(&mut a, &mut b);
    }
    monic(&a, m)
}

/// The monic gcd by Euclid's algorithm alone (n prime), of a and b taken
/// by value (no copies); gcd(0, 0) = 0.  The same gcd as [`gcd`].
pub fn gcd_classical(a: Poly, b: Poly, m: &Modulus) -> Poly {
    let (mut a, mut b) = (trim(a), trim(b));
    if a.len() < b.len() {
        std::mem::swap(&mut a, &mut b);
    }
    gcd_euclid(a, b, m)
}

/// Quotient and remainder of a by b (b nonzero with unit leading
/// coefficient).
pub fn divrem(a: &[u64], b: &[u64], m: &Modulus) -> (Poly, Poly) {
    divrem_t(a, b, m, Tabs::Shared)
}

/// [`divrem`] with the caller's transform tables, for products up to
/// length a.len() (see [`divrem_table_len`]).
pub fn divrem_in(a: &[u64], b: &[u64], m: &Modulus, lt: &ntt::LocalTables) -> (Poly, Poly) {
    divrem_t(a, b, m, Tabs::Local(lt))
}

/// The longest product [`divrem_in`] computes for these lengths (0 when
/// it computes none): the LocalTables to build.
pub fn divrem_table_len(la: usize, lb: usize) -> usize {
    if lb == 0 || la < lb || lb < DIV_CUTOFF || la - lb + 1 < DIV_CUTOFF {
        return 0;
    }
    // inv_series and the quotient: factors cut to at most ql, products
    // shorter than 2 ql; the remainder: factors cut to lb - 1, shorter
    // than 2 lb
    let ql = la - lb + 1;
    2 * ql.max(lb)
}

fn divrem_t(a: &[u64], b: &[u64], m: &Modulus, t: Tabs) -> (Poly, Poly) {
    assert!(!b.is_empty(), "division by zero polynomial");
    if a.len() < b.len() {
        return (vec![], copy(a));
    }
    let linv = m.inv(*b.last().unwrap()).expect("leading coefficient not a unit");
    tally(Family::ModArith, 1);
    let ql = a.len() - b.len() + 1;
    if b.len() < DIV_CUTOFF || ql < DIV_CUTOFF {
        return divrem_classical(a, b, linv, m);
    }
    let binv = inv_series_t(&rev(b, b.len()), ql, m, t);
    divrem_with_inverse_t(a, b, &binv, m, t)
}

/// Division given binv = 1/rev(b) mod x^k with k >= the quotient length.
fn divrem_with_inverse_t(a: &[u64], b: &[u64], binv: &[u64], m: &Modulus, t: Tabs) -> (Poly, Poly) {
    let _phase = sagebrush_interrupt::enter("newton-divide");
    sagebrush_interrupt::check_coarse();
    if a.len() < b.len() {
        return (vec![], copy(a));
    }
    let ql = a.len() - b.len() + 1;
    let ra = rev(a, a.len());
    let mut q = mullow_t(&ra[..ql], binv, ql, m, t);
    q.resize(ql, 0);
    q.reverse();
    let q = trim(q);
    sagebrush_interrupt::check_coarse();
    let db = b.len() - 1;
    let r = sub(&a[..db.min(a.len())], &mullow_t(&q, b, db, m, t), m);
    (q, r)
}

pub fn rem(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    divrem(a, b, m).1
}

/// Field specialization of zpoly::subresultants. Inputs are nonzero,
/// trimmed, with m prime. All divisions are by nonzero leading factors.
pub fn subresultants(mut a: Poly, mut g: Poly, m: &Modulus) -> Vec<(usize, Poly)> {
    if a.len() < g.len() {
        std::mem::swap(&mut a, &mut g);
    }
    let mut out = Vec::new();
    if g.len() <= 1 {
        return out;
    }
    let l = g[g.len() - 1];
    let mut s = m.pow(l, (a.len() - g.len()) as u64);
    let mut factor = m.pow(m.neg(l), (a.len() - g.len() + 1) as u64);
    loop {
        sagebrush_interrupt::check();
        let n = g.len() - 1;
        rem_in_place(&mut a, &g, m.inv(g[n]).unwrap(), m, None, &mut Poll::new());
        if a.is_empty() {
            break;
        }
        let r = scale(&a, factor, m);
        let k = r.len() - 1;
        let d = n - k;
        let b = r[k];
        let ratio = m.mul(b, m.inv(s).unwrap());
        out.push((n - 1, r.clone()));
        if d > 1 {
            out.push((k, scale(&r, m.pow(ratio, (d - 1) as u64), m)));
        }
        if k == 0 {
            break;
        }
        let c = out.last().unwrap().1[k];
        factor = m.mul(m.mul(ratio, c), m.inv(g[n]).unwrap());
        if d % 2 == 0 {
            factor = m.neg(factor);
        }
        s = c;
        a = g;
        g = r;
    }
    out.reverse();
    out
}

/// The monic gcd (n prime): Euclid for short inputs, otherwise the
/// half-gcd ([`hgcd`]), O(M(n) log n).
pub fn gcd(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
    gcd_t(copy(a), copy(b), m, Tabs::Shared)
}

/// [`gcd`] of a and b taken by value, with the caller's transform tables
/// (for products up to [`gcd_table_len`] of their lengths).
pub fn gcd_in(a: Poly, b: Poly, m: &Modulus, lt: &ntt::LocalTables) -> Poly {
    gcd_t(a, b, m, Tabs::Local(lt))
}

/// The longest product [`gcd_in`] computes for inputs of these lengths (0
/// when it computes none: Euclid's algorithm alone): the LocalTables to
/// build.  Every product of the half-gcd and of the remainders between
/// its calls is shorter than 2 max(la, lb): a division of a polynomial of
/// length at most L needs tables of 2 max(ql, lb) <= 2 L
/// ([`divrem_table_len`]), and the matrix products are shorter than 3 L / 2.
pub fn gcd_table_len(la: usize, lb: usize) -> usize {
    if la.min(lb) <= GCD_CUTOFF {
        0
    } else {
        2 * la.max(lb)
    }
}

fn gcd_t(a: Poly, b: Poly, m: &Modulus, t: Tabs) -> Poly {
    let (mut a, mut b) = (trim(a), trim(b));
    if a.len() < b.len() {
        std::mem::swap(&mut a, &mut b);
    }
    while !b.is_empty() {
        sagebrush_interrupt::check();
        if b.len() <= GCD_CUTOFF {
            return gcd_euclid(a, b, m);
        }
        if a.len() > b.len() {
            let _phase = sagebrush_interrupt::enter("half-gcd");
            let n = hgcd_t(&a, &b, m, t);
            let (x, y) = n.apply_t(&a, &b, m, t);
            a = x;
            b = y;
            if b.is_empty() {
                break;
            }
        }
        let r = divrem_t(&a, &b, m, t).1;
        a = std::mem::replace(&mut b, r);
    }
    monic(&a, m)
}

// Dense random inputs in resultant_bench: the fused wasm row
// still wins at degree 4096. Keep the smaller native crossover.
pub const RESULTANT_CUTOFF: usize = if cfg!(target_arch = "wasm32") { 4097 } else { 3072 };

/// Resultant over F_p, p prime below 2^63. See von zur Gathen and
/// Gerhard, Modern Computer Algebra, Sections 6.10–11 and Cor. 11.18.
pub fn resultant(a: &[u64], b: &[u64], md: &Modulus) -> u64 {
    resultant_owned(copy(a), copy(b), md, None)
}

/// As [`resultant`], consuming the inputs. If supplied, local tables
/// must cover [`gcd_table_len`] for these lengths.
pub fn resultant_owned(a: Poly, b: Poly, md: &Modulus, lt: Option<&ntt::LocalTables>) -> u64 {
    resultant_t(a, b, md, lt.map_or(Tabs::Shared, Tabs::Resultant), RESULTANT_CUTOFF)
}

/// Force the crossover for benchmarks.
#[cfg(feature = "test-hooks")]
pub fn resultant_cutoff(a: Poly, b: Poly, md: &Modulus, cutoff: usize) -> u64 {
    let lt = (a.len().min(b.len()) > cutoff).then(|| ntt::LocalTables::new(md, 2 * a.len().max(b.len())));
    resultant_t(a, b, md, lt.as_ref().map_or(Tabs::Shared, Tabs::Resultant), cutoff)
}

// For a half-word prime all Euclidean cofactors fit in a signed
// word. Avoid emulating double-word arithmetic at every quotient.
fn resultant_inverse(lc: u64, md: &Modulus) -> u64 {
    if md.n >= 1 << 31 {
        return md.inv(lc).unwrap();
    }
    let (mut a, mut b) = (md.n as u32, lc as u32);
    let (mut x, mut y) = (0i64, 1i64);
    while b != 0 {
        let q = a / b;
        (a, b) = (b, a - q * b);
        (x, y) = (y, x - q as i64 * y);
    }
    if x < 0 { (x + md.n as i64) as u64 } else { x as u64 }
}

fn resultant_t(a: Poly, b: Poly, md: &Modulus, t: Tabs, cutoff: usize) -> u64 {
    let (mut a, mut b) = (trim(a), trim(b));
    let mut res = 1;
    let mut poll = Poll::new();
    while !a.is_empty() && !b.is_empty() {
        sagebrush_interrupt::check();
        let (da, db) = (a.len() - 1, b.len() - 1);
        if db == 0 {
            return md.mul(res, md.pow(b[0], da as u64));
        }
        if da > db && b.len() > cutoff && db >= da.div_ceil(2) {
            // The shifted inputs determine each divisor's leading term,
            // but the last remainder can lose arbitrary low terms. Defer
            // lc(b)^(da-dr) until the next divisor gives dr, or until we
            // apply the matrix to the full inputs for the last step.
            let mut pending = None;
            let mut prev = da;
            let mat = hgcd_steps(&a, &b, md, t, 0, &mut |degree, lc| {
                if let Some((d, c)) = pending {
                    res = md.mul(res, md.pow(c, (d - degree) as u64));
                }
                if prev & degree & 1 != 0 {
                    res = md.neg(res);
                }
                pending = Some((prev, lc));
                prev = degree;
            });
            (a, b) = mat.apply_t(&a, &b, md, t);
            if b.is_empty() {
                return 0;
            }
            let (d, c) = pending.unwrap();
            res = md.mul(res, md.pow(c, (d - (b.len() - 1)) as u64));
            continue;
        }
        // Res(a,b) = (-1)^(da db) lc(b)^(da-dr) Res(b,r).
        // For da < db this is just a swap.
        if da & db & 1 != 0 {
            res = md.neg(res);
        }
        if da >= db {
            let lc = b[db];
            if b.len() > cutoff {
                a = divrem_t(&a, &b, md, t).1;
            } else {
                poll.add_weighted(Family::ModArith, 1, 128);
                rem_in_place(&mut a, &b, resultant_inverse(lc, md), md, None, &mut poll);
            }
            if a.is_empty() {
                return 0;
            }
            let e = (da + 1 - a.len()) as u64;
            res = md.mul(res, if e == 2 { md.mul(lc, lc) } else { md.pow(lc, e) });
        }
        std::mem::swap(&mut a, &mut b);
    }
    0
}

/// Inputs to the half-gcd shorter than this use Euclid's steps directly.
pub const HGCD_CUTOFF: usize = 64;
/// gcds of inputs shorter than this use Euclid's algorithm.
pub const GCD_CUTOFF: usize = 1000;

/// A 2x2 matrix of polynomials: the product of Euclid steps
/// (a, b) -> (b, a - q b), acting on column vectors.
#[derive(Clone, Debug)]
pub struct Mat2 {
    pub m: [Poly; 4],
}

impl Mat2 {
    fn identity() -> Mat2 {
        Mat2 { m: [vec![1], vec![], vec![], vec![1]] }
    }

    /// self * o.
    fn mul_t(&self, o: &Mat2, md: &Modulus, t: Tabs) -> Mat2 {
        let [a, b, c, d] = &self.m;
        let [e, f, g, h] = &o.m;
        if let Tabs::Resultant(lt) = t {
            if self.m.iter().chain(&o.m).all(|x| x.len() >= MUL_CUTOFF) {
                // One cyclic transform per input and output in each
                // column. Only the highest coefficient can wrap onto
                // the constant term. Recover it from the leading terms.
                let degree = |m: &Mat2| m.m.iter().map(Vec::len).max().unwrap() - 1;
                let n = (degree(self) + degree(o)).next_power_of_two();
                let high = |x: &Poly, y: &Poly| {
                    if x.len() + y.len() == n + 2 {
                        md.mul(*x.last().unwrap(), *y.last().unwrap())
                    } else {
                        0
                    }
                };
                let col = |x: &Poly, y: &Poly| {
                    let mut pair = lt.cyclic_pair(&self.m, [x, y], n, md);
                    for (z, (u, v)) in pair.iter_mut().zip([(a, b), (c, d)]) {
                        let lead = md.add(high(u, x), high(v, y));
                        if lead != 0 {
                            z[0] = md.sub(z[0], lead);
                            z.reserve_exact(1);
                            z.push(lead);
                        }
                    }
                    pair.map(trim)
                };
                let [r, t] = col(e, g);
                let [s, u] = col(f, h);
                return Mat2 { m: [r, s, t, u] };
            }
        }
        let p = |x: &Poly, y: &Poly, z: &Poly, w: &Poly| add(&mul_t(x, y, md, t), &mul_t(z, w, md, t), md);
        Mat2 { m: [p(a, e, b, g), p(a, f, b, h), p(c, e, d, g), p(c, f, d, h)] }
    }

    /// The Euclid step for quotient q, times self.
    fn step_t(&self, q: &[u64], md: &Modulus, t: Tabs) -> Mat2 {
        let [a, b, c, d] = &self.m;
        Mat2 { m: [copy(c), copy(d), sub(a, &mul_t(q, c, md, t), md), sub(b, &mul_t(q, d, md, t), md)] }
    }

    /// self * (a, b).
    pub fn apply(&self, a: &[u64], b: &[u64], md: &Modulus) -> (Poly, Poly) {
        self.apply_t(a, b, md, Tabs::Shared)
    }

    fn apply_t(&self, a: &[u64], b: &[u64], md: &Modulus, t: Tabs) -> (Poly, Poly) {
        let [m11, m12, m21, m22] = &self.m;
        if let Tabs::Resultant(lt) = t {
            if !m12.is_empty() && a.len() > 1024 {
                // A nonidentity half-gcd produces two remainders of
                // degree strictly below deg a. Thus the high terms
                // cancel even in a cyclic product of length n >= deg a.
                // Only a's leading term may need folding.
                let n = (a.len() - 1).next_power_of_two();
                let mut folded;
                let a = if n < a.len() {
                    folded = copy(&a[..n]);
                    folded[0] = md.add(folded[0], a[n]);
                    &folded
                } else {
                    a
                };
                let [x, y] = lt.cyclic_pair(&self.m, [a, b], n, md);
                return (trim(x), trim(y));
            }
        }
        (
            add(&mul_t(m11, a, md, t), &mul_t(m12, b, md, t), md),
            add(&mul_t(m21, a, md, t), &mul_t(m22, b, md, t), md),
        )
    }

    /// (s, v) * self, a row vector times the matrix.
    fn row_t(self, s: &[u64], v: &[u64], md: &Modulus, t: Tabs) -> (Poly, Poly) {
        let [a, b, c, d] = self.m;
        let len = |x: &Poly, y: &Poly| (s.len() + x.len()).max(v.len() + y.len());
        let n = len(&a, &c).max(len(&b, &d)) - 1;
        if let Tabs::Resultant(lt) = t {
            if n > 1024 && !s.is_empty() && !v.is_empty() {
                // the transpose times a column, one transform per input:
                // every product has at most n terms, so none wraps
                let [x, y] = lt.cyclic_pair(&[a, c, b, d], [s, v], n.next_power_of_two(), md);
                return (trim(x), trim(y));
            }
        }
        (
            add(&mul_t(s, &a, md, t), &mul_t(v, &c, md, t), md),
            add(&mul_t(s, &b, md, t), &mul_t(v, &d, md, t), md),
        )
    }
}

fn shift(a: &[u64], k: usize) -> Poly {
    if a.len() <= k {
        vec![]
    } else {
        copy(&a[k..])
    }
}

/// The half-gcd (C. Yap, Fundamental Problems of Algorithmic Algebra,
/// Lecture VIII; Thull and Yap 1990): for deg a = n > deg b, the product N
/// of the Euclid steps after which (a', b') = N (a, b) are consecutive
/// remainders with deg a' >= ceil(n/2) > deg b'.
pub fn hgcd(a: &[u64], b: &[u64], md: &Modulus) -> Mat2 {
    hgcd_t(a, b, md, Tabs::Shared)
}

fn hgcd_t(a: &[u64], b: &[u64], md: &Modulus, t: Tabs) -> Mat2 {
    hgcd_steps(a, b, md, t, 0, &mut |_, _| {})
}

// Visit the divisors in quotient order. Each shift discards low
// coefficients, so add it back to the degrees of all visited terms.
fn hgcd_steps(a: &[u64], b: &[u64], md: &Modulus, t: Tabs, offset: usize,
              visit: &mut impl FnMut(usize, u64)) -> Mat2 {
    let n = a.len() - 1;
    let m = n.div_ceil(2);
    if b.len() <= m {
        return Mat2::identity();
    }
    #[cfg(any(test, target_arch = "wasm32"))]
    if matches!(t, Tabs::Resultant(_)) && n <= 1024 && (md.n == (1 << 61) - 1 || md.n < 1 << 31 && md.n & 1 != 0) {
        let (mut x, mut y) = (copy(a), copy(b));
        let mut mat = Mat2::identity();
        let mut q = vec![];
        let mut poll = Poll::new();
        while y.len() > m {
            let lc = *y.last().unwrap();
            visit(offset + y.len() - 1, lc);
            poll.add_weighted(Family::ModArith, 1, 128);
            rem_in_place(&mut x, &y, resultant_inverse(lc, md), md, Some(&mut q), &mut poll);
            std::mem::swap(&mut x, &mut y);
            if q.len() != 2 {
                mat = mat.step_t(&q, md, t);
                continue;
            }
            let [a, b, c, d] = &mut mat.m;
            for (u, v) in [(a, c), (b, d)] {
                if let Some(&lead) = v.last() {
                    poll.mul_adds(2 * v.len());
                    let k = v.len();
                    if u.len() <= k {
                        u.resize(k + 1, 0);
                    }
                    let done = fused_row(u, v, md.neg(q[0]), md.neg(q[1]), md.n);
                    debug_assert!(done);
                    u[k] = md.sub(u[k], md.mul(q[1], lead));
                    while u.last() == Some(&0) {
                        u.pop();
                    }
                }
                std::mem::swap(u, v);
            }
        }
        return mat;
    }
    if n < HGCD_CUTOFF {
        // Euclid's steps until the degree drops below m
        let mut m2 = Mat2::identity();
        let (mut x, mut y) = (copy(a), copy(b));
        while y.len() > m {
            visit(offset + y.len() - 1, *y.last().unwrap());
            let (q, r) = divrem_t(&x, &y, md, t);
            m2 = m2.step_t(&q, md, t);
            x = std::mem::replace(&mut y, r);
        }
        return m2;
    }
    let r = hgcd_steps(&shift(a, m), &shift(b, m), md, t, offset + m, visit);
    let (a1, b1) = r.apply_t(a, b, md, t);
    if b1.len() <= m {
        return r;
    }
    visit(offset + b1.len() - 1, *b1.last().unwrap());
    let (q, d) = divrem_t(&a1, &b1, md, t);
    let qr = r.step_t(&q, md, t);
    if d.len() <= m {
        return qr;
    }
    let l = b1.len() - 1;
    let k = 2 * m - l;
    let s = hgcd_steps(&shift(&b1, k), &shift(&d, k), md, t, offset + k, visit);
    s.mul_t(&qr, md, t)
}

/// Extended gcds whose shorter input has at most this many coefficients
/// use Euclid's algorithm ([`xgcd_euclid`]), longer ones the half-gcd.
/// Measured on dense random inputs of equal length (examples/xgcd_bench.rs,
/// also in wasm): there the fused rows put the crossover between 1000 and
/// 2000 for the primes tried, natively it is about 256.
pub const XGCD_CUTOFF: usize = if cfg!(target_arch = "wasm32") { 1024 } else { 256 };

/// (g, s, t) with g = s a + t b the monic gcd (n prime), and s, t the
/// cofactors that Euclid's algorithm on (a, b) ends with: for nonzero a
/// and b, (0, 1/lc(b)) when b divides a, (1/lc(a), 0) when a properly
/// divides b, and otherwise the unique pair with deg s < deg(b/g) and
/// deg t < deg(a/g).  (1/lc(a), 0) for b = 0; all zero for a = b = 0.
pub fn xgcd(a: &[u64], b: &[u64], m: &Modulus) -> (Poly, Poly, Poly) {
    xgcd_owned(copy(a), copy(b), m, None)
}

/// As [`xgcd`], consuming the inputs.  If supplied, local tables must
/// cover [`xgcd_table_len`] for these lengths.
pub fn xgcd_owned(a: Poly, b: Poly, m: &Modulus, lt: Option<&ntt::LocalTables>) -> (Poly, Poly, Poly) {
    xgcd_t(a, b, m, lt.map_or(Tabs::Shared, Tabs::Resultant), XGCD_CUTOFF)
}

/// Force the crossover for benchmarks and tests.
#[cfg(any(test, feature = "test-hooks"))]
pub fn xgcd_cutoff(a: Poly, b: Poly, m: &Modulus, cutoff: usize) -> (Poly, Poly, Poly) {
    let lt = (a.len().min(b.len()) > cutoff).then(|| ntt::LocalTables::new(m, 2 * a.len().max(b.len())));
    xgcd_t(a, b, m, lt.as_ref().map_or(Tabs::Shared, Tabs::Resultant), cutoff)
}

/// The longest product [`xgcd_owned`] computes for inputs of these lengths
/// (0: none, Euclid's algorithm alone): the LocalTables to build.  The
/// half-gcds and divisions are the gcd's ([`gcd_table_len`]); a product of
/// the back substitution is no longer than the cofactor it is a term of
/// (see [`xgcd_t`]), so at most max(la, lb).
pub fn xgcd_table_len(la: usize, lb: usize) -> usize {
    if la.min(lb) <= XGCD_CUTOFF {
        0
    } else {
        2 * la.max(lb)
    }
}

/// One stretch of the remainder sequence, (a, b) -> N (a, b): a division
/// step N = [0, 1; 1, -q], or a half-gcd's product of such steps.
enum Stretch {
    Quotient(Poly),
    Matrix(Mat2),
}

/// The remainder sequence from the top, as [`gcd_t`], keeping each
/// stretch's matrix N_1, ..., N_k; the last pair is (g, 0), or a short
/// one with g = s a_k + t b_k by Euclid.  Then g = (s, t) N_k ... N_1
/// (a, b)^T, multiplied out from the left: a row times a matrix, whose
/// sizes grow only as the cofactors do.  Every quotient after the first
/// has positive degree, so in each entry of a product of steps the degrees
/// strictly increase and the leading terms never cancel: the longest
/// product in a sum is as long as the sum.  The matrices are products of
/// exactly Euclid's steps, so s and t are Euclid's.
fn xgcd_t(a: Poly, b: Poly, m: &Modulus, t: Tabs, cutoff: usize) -> (Poly, Poly, Poly) {
    let (mut a, mut b) = (trim(a), trim(b));
    if a.is_empty() && b.is_empty() {
        return (vec![], vec![], vec![]);
    }
    // (Euclid's first step on a shorter a has quotient 0: a swap)
    let swapped = a.len() < b.len();
    if swapped {
        std::mem::swap(&mut a, &mut b);
    }
    let mut path = vec![];
    let (g, mut s, mut v) = loop {
        sagebrush_interrupt::check();
        if b.is_empty() {
            break (a, vec![1 % m.n], vec![]);
        }
        if b.len() <= cutoff {
            let (g, s, v, _) = xgcd_euclid(a, b, m);
            break (g, s, v);
        }
        if a.len() > b.len() && b.len() > (a.len() - 1).div_ceil(2) {
            let _phase = sagebrush_interrupt::enter("half-gcd");
            let n = hgcd_t(&a, &b, m, t);
            (a, b) = n.apply_t(&a, &b, m, t);
            path.push(Stretch::Matrix(n));
        } else {
            let (q, r) = divrem_t(&a, &b, m, t);
            path.push(Stretch::Quotient(q));
            a = std::mem::replace(&mut b, r);
        }
    };
    while let Some(step) = path.pop() {
        sagebrush_interrupt::check_coarse();
        (s, v) = match step {
            Stretch::Quotient(q) => {
                let w = sub(&s, &mul_t(&q, &v, m, t), m);
                (v, w)
            }
            Stretch::Matrix(n) => n.row_t(&s, &v, m, t),
        };
    }
    if swapped {
        std::mem::swap(&mut s, &mut v);
    }
    let li = m.inv(*g.last().unwrap()).expect("modulus not prime");
    (scale(&g, li, m), scale(&s, li, m), scale(&v, li, m))
}

/// u <- u - q v in place.
fn sub_mul_in_place(u: &mut Poly, q: &[u64], v: &[u64], m: &Modulus, poll: &mut Poll) {
    let Some(&lead) = v.last() else { return };
    if q.is_empty() {
        return;
    }
    let k = v.len();
    if u.len() < q.len() + k - 1 {
        u.resize(q.len() + k - 1, 0);
    }
    if q.len() == 2 && m.n < 1 << 62 {
        // the usual step: both coefficients in one pass, as rem_in_place
        poll.mul_adds(2 * k);
        let (n0, n1) = (m.neg(q[0]), m.neg(q[1]));
        #[cfg(any(test, target_arch = "wasm32"))]
        let fused = fused_row(&mut u[..k], v, n0, n1, m.n);
        #[cfg(not(any(test, target_arch = "wasm32")))]
        let fused = false;
        if !fused {
            let (p0, p1, n) = (m.shoup(n0), m.shoup(n1), m.n);
            u[0] = m.add(u[0], crate::nmod::mul_shoup(v[0], n0, p0, n));
            for j in 1..k {
                // < 3n < 2^64, then two branch-free conditional subtractions
                let s = u[j] + crate::nmod::mul_shoup(v[j], n0, p0, n) + crate::nmod::mul_shoup(v[j - 1], n1, p1, n);
                let s = s - (n & ((s >= n) as u64).wrapping_neg());
                u[j] = s - (n & ((s >= n) as u64).wrapping_neg());
            }
        }
        u[k] = m.add(u[k], m.mul(lead, n1));
    } else {
        for (i, &c) in q.iter().enumerate() {
            poll.mul_adds(k);
            if c != 0 {
                axpy(&mut u[i..i + k], v, m.neg(c), m);
            }
        }
    }
    while u.last() == Some(&0) {
        u.pop();
    }
}

/// Euclid's extended algorithm on nonzero, trimmed a and b (n prime), in
/// place: (g, s, t, Res(a, b)) with g = s a + t b the last nonzero
/// remainder, not made monic.  The resultant is tracked as in
/// [`resultant`].  With la >= lb: at most 5 la lb + la + 2 lb multiply-adds
/// and an inverse a step.  The first quotient costs a remainder row of lb
/// and a cofactor row of 1 per coefficient; the later ones have at most
/// 2 lb coefficients together, and the rows of one step (remainder, s, t)
/// at most la + lb + 1.
fn xgcd_euclid(mut a: Poly, mut b: Poly, m: &Modulus) -> (Poly, Poly, Poly, u64) {
    let _phase = sagebrush_interrupt::enter("euclid");
    let one = 1 % m.n;
    let mut poll = Poll::new();
    let row = |cap: usize, c: Option<u64>| {
        let mut v = Vec::with_capacity(cap);
        v.extend(c);
        v
    };
    let (la, lb) = (a.len(), b.len());
    let (mut s0, mut s1) = (row(lb, Some(one)), row(lb, None));
    let (mut t0, mut t1) = (row(la, None), row(la, Some(one)));
    let mut q = row(la.abs_diff(lb) + 1, None);
    let mut res = one;
    loop {
        let (da, db, lc) = (a.len() - 1, b.len() - 1, b[b.len() - 1]);
        poll.add_weighted(Family::ModArith, 1, 128);
        q.clear();
        rem_in_place(&mut a, &b, resultant_inverse(lc, m), m, Some(&mut q), &mut poll);
        // Res(a, b) = (-1)^(da db) lc(b)^(da - dr) Res(b, r); for r = 0 it
        // is lc(b)^da when b is constant, otherwise 0
        if da & db & 1 != 0 {
            res = m.neg(res);
        }
        if a.is_empty() {
            res = if db == 0 { m.mul(res, m.pow(lc, da as u64)) } else { 0 };
            return (b, s1, t1, res);
        }
        // (0 for da < db: the step is a swap)
        match da + 1 - a.len() {
            0 => {}
            2 => res = m.mul(res, m.mul(lc, lc)),
            e => res = m.mul(res, m.pow(lc, e as u64)),
        }
        sub_mul_in_place(&mut s0, &q, &s1, m, &mut poll);
        sub_mul_in_place(&mut t0, &q, &t1, m, &mut poll);
        std::mem::swap(&mut a, &mut b);
        std::mem::swap(&mut s0, &mut s1);
        std::mem::swap(&mut t0, &mut t1);
    }
}

/// (r, s, t) with s a + t b = r = Res(a, b), deg s < deg b and deg t <
/// deg a, for a and b of positive degree (n prime); None when r = 0.
pub fn xgcd_resultant(a: Poly, b: Poly, m: &Modulus) -> Option<(u64, Poly, Poly)> {
    let (a, b) = (trim(a), trim(b));
    assert!(a.len() > 1 && b.len() > 1, "a constant argument");
    let (g, s, t, r) = if a.len().min(b.len()) <= XGCD_CUTOFF {
        xgcd_euclid(a, b, m)
    } else {
        let r = resultant(&a, &b, m);
        if r == 0 {
            return None;
        }
        let (g, s, t) = xgcd_owned(a, b, m, None);
        (g, s, t, r)
    };
    if r == 0 {
        return None;
    }
    let c = m.mul(r, m.inv(g[0]).expect("a zero gcd"));
    Some((r, scale(&s, c, m), scale(&t, c, m)))
}

/// Reduction modulo a fixed polynomial f (unit leading coefficient), with
/// the inverse of its reversal precomputed.
pub struct PolyModulus {
    pub f: Poly,
    finv: Poly,
    /// The precision of finv: 1/rev(f) mod x^prec.  finv itself may be
    /// shorter (its top coefficients zero, as for a sparse f), so the
    /// branch in reduce reads this, never finv.len(), as reduce_work does.
    prec: usize,
    pub m: Modulus,
}

impl PolyModulus {
    pub fn new(f: &[u64], m: &Modulus) -> PolyModulus {
        PolyModulus::new_t(f, m, Tabs::Shared)
    }

    /// [`PolyModulus::new`] with the caller's transform tables (for
    /// products up to 2 f.len()).
    pub fn new_in(f: &[u64], m: &Modulus, lt: &ntt::LocalTables) -> PolyModulus {
        PolyModulus::new_t(f, m, Tabs::Local(lt))
    }

    fn new_t(f: &[u64], m: &Modulus, t: Tabs) -> PolyModulus {
        let f = trim(copy(f));
        assert!(!f.is_empty(), "zero modulus");
        let prec = f.len().max(2) - 1;
        let finv = inv_series_t(&rev(&f, f.len()), prec, m, t);
        PolyModulus { f, finv, prec, m: *m }
    }

    /// x mod f, for deg x < 2 deg f.
    pub fn reduce(&self, x: &[u64]) -> Poly {
        self.reduce_t(x, Tabs::Shared)
    }

    /// [`PolyModulus::reduce`] with the caller's transform tables.
    pub fn reduce_in(&self, x: &[u64], lt: &ntt::LocalTables) -> Poly {
        self.reduce_t(x, Tabs::Local(lt))
    }

    fn reduce_t(&self, x: &[u64], t: Tabs) -> Poly {
        if x.len() < self.f.len() {
            return trim(copy(x));
        }
        if self.f.len() < DIV_CUTOFF {
            let linv = self.m.inv(*self.f.last().unwrap()).unwrap();
            tally(Family::ModArith, 1);
            return divrem_classical(x, &self.f, linv, &self.m).1;
        }
        if x.len() - self.f.len() + 1 > self.prec {
            return divrem_t(x, &self.f, &self.m, t).1;
        }
        divrem_with_inverse_t(x, &self.f, &self.finv, &self.m, t).1
    }

    pub fn mulmod(&self, a: &[u64], b: &[u64]) -> Poly {
        self.mulmod_t(a, b, Tabs::Shared)
    }

    /// [`PolyModulus::mulmod`] with the caller's transform tables.
    pub fn mulmod_in(&self, a: &[u64], b: &[u64], lt: &ntt::LocalTables) -> Poly {
        self.mulmod_t(a, b, Tabs::Local(lt))
    }

    fn mulmod_t(&self, a: &[u64], b: &[u64], t: Tabs) -> Poly {
        self.reduce_t(&mul_t(a, b, &self.m, t), t)
    }

    /// a^e mod f, e given as little-endian 64-bit words.
    pub fn powmod(&self, a: &[u64], e: &[u64]) -> Poly {
        self.powmod_t(a, e, Tabs::Shared)
    }

    /// [`PolyModulus::powmod`] with the caller's transform tables.
    pub fn powmod_in(&self, a: &[u64], e: &[u64], lt: &ntt::LocalTables) -> Poly {
        self.powmod_t(a, e, Tabs::Local(lt))
    }

    fn powmod_t(&self, a: &[u64], e: &[u64], t: Tabs) -> Poly {
        let a = self.reduce_t(a, t);
        let mut r = self.reduce_t(&[1 % self.m.n], t);
        let bits = e.len() * 64;
        let mut started = false;
        for i in (0..bits).rev() {
            if started {
                r = self.mulmod_t(&r, &r, t);
            }
            if (e[i / 64] >> (i % 64)) & 1 == 1 {
                r = if started { self.mulmod_t(&r, &a, t) } else { copy(&a) };
                started = true;
            }
            if i % 64 == 0 {
                sagebrush_interrupt::check();
            }
        }
        r
    }
}

/// [`PolyModulus`] with the forward transforms of 1/rev(f) and of f kept
/// (through the shared tables), for many reductions modulo one f, as in a
/// Frobenius power x^q mod f.  A reduction of x (deg x < 2 deg f) is then
/// two products by kept factors, two transforms per prime each instead of
/// three, the second at N = 2^ceil(log2 f.len()) points (half the first's
/// length, except for f.len() = 2^k + 1, where both are 2^(k+1)): the
/// remainder is
/// r = (x mod (X^N - 1)) - (q f mod (X^N - 1)) on its deg f coefficients,
/// with N >= f.len() (x = q f + r and deg r < N, so r is unchanged by the
/// reduction mod X^N - 1).  The same results as [`PolyModulus`] (below
/// DIV_CUTOFF, for a quotient shorter than MUL_CUTOFF or a dividend too
/// long for the stored inverse, its own route is taken).  Memory: the
/// transforms, at most 3 (2^ceil(log2(2 f.len() - 3)) + 2^ceil(log2
/// f.len())) words ([`polymod_pre_bytes`]).  The modulus is read through
/// [`PolyModulusPre::modulus`], never replaced: the kept transforms are
/// its.
pub struct PolyModulusPre {
    pm: PolyModulus,
    pre: Option<Pre>,
}

struct Pre {
    finv: ntt::Fixed,
    f: ntt::Fixed,
}

impl PolyModulusPre {
    pub fn new(f: &[u64], m: &Modulus) -> PolyModulusPre {
        let pm = PolyModulus::new(f, m);
        let lf = pm.f.len();
        let pre = if lf >= DIV_CUTOFF {
            let (l2, l1) = pre_logs(lf).expect("a modulus of this length cannot exist");
            Some(Pre { finv: ntt::Fixed::new(&pm.finv, m, l2), f: ntt::Fixed::new(&pm.f, m, l1) })
        } else {
            None
        };
        PolyModulusPre { pm, pre }
    }

    /// x mod f, for deg x < 2 deg f (as [`PolyModulus::reduce`]).
    pub fn reduce(&self, x: &[u64]) -> Poly {
        let lf = self.pm.f.len();
        let Some(pre) = &self.pre else { return self.pm.reduce(x) };
        if x.len() < lf {
            return trim(copy(x));
        }
        let ql = x.len() - lf + 1;
        if ql > self.pm.prec || ql < MUL_CUTOFF {
            return self.pm.reduce(x);
        }
        let _phase = sagebrush_interrupt::enter("newton-divide");
        sagebrush_interrupt::check_coarse();
        let m = &self.pm.m;
        // q = rev(rev(x)[..ql] / rev(f) mod X^ql): the product has at most
        // 2 ql - 1 <= 2 lf - 3 coefficients, so the kept length never wraps
        let ra = rev(&x[x.len() - ql..], ql);
        let mut q = ntt::mul_fixed(&ra, &pre.finv, m, ql);
        q.reverse();
        let q = trim(q);
        sagebrush_interrupt::check_coarse();
        // r = fold(x) - q f mod (X^N - 1), its first deg f coefficients
        let db = lf - 1;
        let n = 1usize << pre.f.log();
        let qf = ntt::mul_fixed(&q, &pre.f, m, db);
        let mut r = vec![0u64; db];
        for (i, &v) in x.iter().enumerate() {
            let j = i & (n - 1);
            if j < db {
                r[j] = m.add(r[j], v);
            }
        }
        for (d, &s) in r.iter_mut().zip(&qf) {
            *d = m.sub(*d, s);
        }
        tally(Family::Move, (x.len() + 2 * db) as u64);
        trim(r)
    }

    /// a b mod f, a and b shorter than f (as [`PolyModulus::mulmod`]; a
    /// square when a and b are the same slice).
    pub fn mulmod(&self, a: &[u64], b: &[u64]) -> Poly {
        self.reduce(&mul(a, b, &self.pm.m))
    }

    /// a^e mod f, e given as little-endian 64-bit words (as
    /// [`PolyModulus::powmod`]).
    pub fn powmod(&self, a: &[u64], e: &[u64]) -> Poly {
        let a = self.pm.reduce(a);
        let mut r = self.pm.reduce(&[1 % self.pm.m.n]);
        let bits = e.len() * 64;
        let mut started = false;
        for i in (0..bits).rev() {
            if started {
                r = self.mulmod(&r, &r);
            }
            if (e[i / 64] >> (i % 64)) & 1 == 1 {
                r = if started { self.mulmod(&r, &a) } else { copy(&a) };
                started = true;
            }
            if i % 64 == 0 {
                sagebrush_interrupt::check();
            }
        }
        r
    }

    /// The modulus (f, 1/rev(f) and n), for reading.
    pub fn modulus(&self) -> &PolyModulus {
        &self.pm
    }

    /// The bytes of the kept transforms (beyond the PolyModulus).
    pub fn bytes(&self) -> usize {
        self.pre.as_ref().map_or(0, |p| p.finv.bytes() + p.f.bytes())
    }
}

/// The two forms of [`PolyModulus::compose`]'s matrix product C = A B (A:
/// g's blocks, r by k; B: the powers h^0 .. h^(k-1) mod f, k by n).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ComposeRoute {
    /// C as one dense product, then Horner over its rows (peak: B, the
    /// product's transposed copy of it, or a row below 2^32, and C).
    Blocked,
    /// Each row C_j = A_j B computed just before its Horner step (peak: B
    /// and O(n)).
    Streamed,
}

/// k = ceil(sqrt(lg)) and r = ceil(lg / k): [`PolyModulus::compose`]'s
/// block length and number of blocks for g of lg coefficients (lg >= 1).
pub const fn compose_shape(lg: usize) -> (usize, usize) {
    if lg <= 1 {
        return (1, lg);
    }
    // (the integer square root, rounded up: k^2 >= lg > (k - 1)^2)
    let r = lg.isqrt();
    let k = if r * r == lg { r } else { r + 1 };
    (k, lg.div_ceil(k))
}

impl PolyModulus {
    /// g(h) mod f by Brent and Kung's algorithm (Fast algorithms for
    /// manipulating formal power series, J. ACM 25, 1978): with k about
    /// sqrt(deg g), the powers h^0 .. h^k mod f (k products mod f), one
    /// matrix product over Z/n of g's blocks by the powers' coefficients,
    /// and Horner in h^k over the product's rows (deg g / k products mod
    /// f).  The route by the lengths ([`compose_route_for`]).
    pub fn compose(&self, g: &[u64], h: &[u64]) -> Poly {
        let lg = (degree(g) + 1) as usize;
        self.compose_t(g, h, compose_route_for(self.f.len(), lg), Tabs::Shared)
    }

    /// [`PolyModulus::compose`] with the caller's transform tables.
    pub fn compose_in(&self, g: &[u64], h: &[u64], lt: &ntt::LocalTables) -> Poly {
        let lg = (degree(g) + 1) as usize;
        self.compose_t(g, h, compose_route_for(self.f.len(), lg), Tabs::Local(lt))
    }

    /// [`PolyModulus::compose`] by the given route.  Units: the products mod
    /// f, the matrix product and the sums count themselves (nmod_poly,
    /// nmod_mat); this counts the matrices' fills (Move).
    pub fn compose_route(&self, g: &[u64], h: &[u64], route: ComposeRoute) -> Poly {
        self.compose_t(g, h, route, Tabs::Shared)
    }

    fn compose_t(&self, g: &[u64], h: &[u64], route: ComposeRoute, t: Tabs) -> Poly {
        let lf = self.f.len();
        let lg = (degree(g) + 1) as usize;
        if lf == 1 || lg == 0 {
            return vec![];
        }
        let n = lf - 1;
        let m = self.m;
        let h = if h.len() < lf.saturating_mul(2) - 1 { self.reduce_t(h, t) } else { divrem_t(h, &self.f, &m, t).1 };
        if lg == 1 {
            return self.reduce_t(&g[..1], t);
        }
        let (k, r) = compose_shape(lg);
        // the powers h^0 .. h^(k-1), each written into B (by rows, or by
        // columns for the streamed route's B^T) as it is computed, then
        // h^k (only one power held at a time)
        let mut b = crate::nmod_mat::Mat { rows: 0, cols: 0, m, d: vec![0; k * n] };
        tally(Family::Move, (k * n) as u64);
        let mut cur = self.reduce_t(&[1 % m.n], t);
        for i in 0..k {
            for (j, &c) in cur.iter().enumerate() {
                match route {
                    ComposeRoute::Blocked => b.d[i * n + j] = c,
                    ComposeRoute::Streamed => b.d[j * k + i] = c,
                }
            }
            if i + 1 < k || r > 1 {
                cur = self.mulmod_t(&cur, &h, t);
            }
        }
        let big = cur;
        (b.rows, b.cols) = match route {
            ComposeRoute::Blocked => (k, n),
            ComposeRoute::Streamed => (n, k),
        };
        // g's block j: coefficients jk .. jk + k (the last one padded)
        let block = |j: usize| -> Vec<u64> {
            let mut a = vec![0u64; k];
            let hi = ((j + 1) * k).min(lg);
            a[..hi - j * k].copy_from_slice(&g[j * k..hi]);
            tally(Family::Move, k as u64);
            a
        };
        match route {
            ComposeRoute::Blocked => {
                let mut a = crate::nmod_mat::Mat { rows: r, cols: k, m, d: Vec::with_capacity(r * k) };
                for j in 0..r {
                    a.d.extend_from_slice(&block(j));
                }
                let c = a.mul(&b);
                drop(b);
                let row = |j: usize| {
                    tally(Family::Move, n as u64);
                    trim(c.d[j * n..(j + 1) * n].to_vec())
                };
                let mut acc = row(r - 1);
                for j in (0..r - 1).rev() {
                    sagebrush_interrupt::check();
                    acc = add(&self.mulmod_t(&acc, &big, t), &row(j), &m);
                }
                acc
            }
            ComposeRoute::Streamed => {
                let mut acc = trim(b.mul_vec(&block(r - 1)));
                for j in (0..r - 1).rev() {
                    sagebrush_interrupt::check();
                    let cj = trim(b.mul_vec(&block(j)));
                    acc = add(&self.mulmod_t(&acc, &big, t), &cj, &m);
                }
                acc
            }
        }
    }
}

/// [`PolyModulus::compose`]'s route for a modulus of lf coefficients and g
/// of lg: the streamed one everywhere.  The two measured the same (within
/// 1%) at lf = 50 to 10^4, and the streamed one holds less; the lengths
/// are kept as arguments for a crossover a future measurement may show.
pub fn compose_route_for(lf: usize, lg: usize) -> ComposeRoute {
    let _ = (lf, lg);
    ComposeRoute::Streamed
}

// ------------------------------------------------------------------ work bounds

// Closed-form bounds on the work of the operations above, in
// multiply-adds and butterflies, for callers that charge a budget before
// each call (the units of the web ops' declared work).  Every bound is
// computed with checked arithmetic: None when it does not fit in a u64,
// which a caller treats as a refusal.

/// Checked arithmetic in const fns: the value, or None from the function.
macro_rules! ck {
    ($e:expr) => {
        match $e {
            Some(x) => x,
            None => return None,
        }
    };
}

/// The linear allowance per transform point of [`product_work`]: the
/// residues' combination and the linear passes around a product (sums,
/// differences, copies); also a bound on a schoolbook product per point
/// of its length, its shorter factor having fewer than MUL_CUTOFF
/// coefficients.
const LINEAR: u64 = 40;
const _: () = assert!(MUL_CUTOFF as u64 <= LINEAR);

/// One inversion modulo n (an extended Euclid on words) and a step's
/// bookkeeping.
const INV_WORK: u64 = 129;

/// ceil(log2(x)) (0 for x <= 1).
const fn clog2(x: u64) -> u64 {
    if x <= 1 {
        0
    } else {
        64 - (x - 1).leading_zeros() as u64
    }
}

/// A bound on one product of length at most `len` (len >= 1), with N =
/// len padded to a power of two: at most three primes times three
/// transforms of (N / 2) log2 N butterflies, plus LINEAR N.  P(N) / N
/// grows with N, so P(N / 2) <= P(N) / 2.
pub const fn product_work(len: usize) -> Option<u64> {
    let n = ck!((if len == 0 { 1 } else { len } as u64).checked_next_power_of_two());
    let log = n.trailing_zeros() as u64;
    let butterflies = ck!(ck!((n / 2).checked_mul(9)).checked_mul(log));
    butterflies.checked_add(ck!(n.checked_mul(LINEAR)))
}

/// [`mul`] (and [`mul_in`]) of factors with la and lb coefficients: the
/// schoolbook's la lb multiply-adds and its result below MUL_CUTOFF, else
/// one product ([`product_work`]).
pub const fn mul_work(la: usize, lb: usize) -> Option<u64> {
    if la == 0 || lb == 0 {
        return Some(0);
    }
    let len = ck!(ck!(la.checked_add(lb)).checked_sub(1));
    if la < MUL_CUTOFF || lb < MUL_CUTOFF {
        return ck!((la as u64).checked_mul(lb as u64)).checked_add(len as u64);
    }
    product_work(len)
}

/// [`inv_series`] to k terms: per doubling step to `len` terms, two
/// products of factors of at most len coefficients, the linear passes
/// and a step's bookkeeping; and the inversion of the constant term.
pub const fn inv_series_work(k: usize) -> Option<u64> {
    let mut w = INV_WORK;
    let mut len = 1;
    while len < k {
        len = match len.checked_mul(2) {
            Some(d) if d < k => d,
            _ => k,
        };
        let step = ck!(ck!(ck!(mul_work(len, len)).checked_mul(2)).checked_add(ck!((len as u64).checked_mul(4))));
        w = ck!(w.checked_add(step));
    }
    Some(w)
}

/// [`divrem`] (and [`divrem_in`]) of a by b with la >= 0 and lb >= 1
/// coefficients.  Classical: ql rows of lb multiply-adds, the copy of a
/// and the inversion of b's leading coefficient.  Newton: the inverse
/// series to ql terms, then the quotient's product (factors of at most
/// ql coefficients) and the remainder's (at most ql and lb - 1), the
/// reversed copy and the difference.
pub const fn divrem_work(la: usize, lb: usize) -> Option<u64> {
    if lb == 0 {
        // (a zero divisor: refused, never charged)
        return None;
    }
    if la < lb {
        return Some(la as u64);
    }
    let ql = ck!(ck!(la.checked_sub(lb)).checked_add(1));
    if lb < DIV_CUTOFF || ql < DIV_CUTOFF {
        return ck!(ck!((ql as u64).checked_mul(lb as u64)).checked_add(la as u64)).checked_add(INV_WORK);
    }
    let products = ck!(ck!(mul_work(ql, ql)).checked_add(ck!(mul_work(ql, lb - 1))));
    ck!(ck!(inv_series_work(ql)).checked_add(products)).checked_add(ck!((la as u64).checked_mul(2)))
}

/// Euclid's algorithm on inputs of hi >= lo coefficients (see [`gcd_work`]).
const fn euclid_work(hi: u64, lo: u64) -> Option<u64> {
    ck!(ck!(lo.checked_mul(ck!(hi.checked_add(lo)))).checked_add(ck!(lo.checked_mul(INV_WORK)))).checked_add(128)
}

/// A bound on a half-gcd base case (inputs shorter than HGCD_CUTOFF).
const HGCD_BASE_WORK: u64 = 1 << 14;
const _: () = assert!(HGCD_CUTOFF == 64);

/// [`gcd`] (and [`gcd_in`]) of polynomials with la and lb coefficients,
/// L = max(la, lb), l = min(la, lb).
/// - l = 0: the monic associate of the other (an inversion, a scale).
/// - l <= GCD_CUTOFF: Euclid, l (L + l) + 129 l + 128: the quotient rows
///   of all steps number at most L + l, each at most l multiply-adds; an
///   inversion per step and the final normalization.
/// - Otherwise the half-gcd.  With P = [`product_work`] at N = 2 L padded
///   ([`gcd_table_len`]): a half-gcd node for inputs of length L' does at
///   most 20 products' work at its own N' (4 applying its first matrix,
///   6 in its division, 2 in the Euclid step, 8 in the final matrix
///   product) and calls itself twice on inputs of at most ceil(L' / 2)
///   coefficients, whose N is at most half its own; so the 2^j nodes of
///   level j cost at most 20 P(N) together.  The levels whose inputs are
///   longer than HGCD_CUTOFF number at most ceil(log2(L / HGCD_CUTOFF))
///   (level j has inputs of at most ceil(L / 2^j) coefficients), and the
///   base cases below them at most 2^levels < 2 L / HGCD_CUTOFF, each at
///   most HGCD_BASE_WORK.  The gcd's loop: each turn's half-gcd, its
///   application and a division (10 products more), on lengths that at
///   least halve each turn, so at most twice the first turn's bound; then
///   Euclid's tail on a shorter input of at most GCD_CUTOFF coefficients.
pub const fn gcd_work(la: usize, lb: usize) -> Option<u64> {
    let (big, small) = if la >= lb { (la as u64, lb as u64) } else { (lb as u64, la as u64) };
    if small == 0 {
        return big.checked_add(INV_WORK);
    }
    if small <= GCD_CUTOFF as u64 {
        return euclid_work(big, small);
    }
    let p = ck!(product_work(ck!((big as usize).checked_mul(2))));
    let cut = HGCD_CUTOFF as u64;
    let levels = clog2(big.div_ceil(cut));
    let bases = ck!(HGCD_BASE_WORK.checked_mul(ck!(big.checked_mul(2)).div_ceil(cut)));
    let turn = ck!(ck!(ck!(ck!(p.checked_mul(20)).checked_mul(levels)).checked_add(bases)).checked_add(ck!(p.checked_mul(10))));
    ck!(turn.checked_mul(2)).checked_add(ck!(euclid_work(big, GCD_CUTOFF as u64)))
}

/// The bytes [`gcd`] (and [`gcd_in`]) allocates beyond its inputs (which
/// it owns), its transform tables and one product's transform buffers,
/// each polynomial counted by its capacity.  Euclid works in place and
/// allocates only the monic result (at most l words).  The half-gcd: a
/// frame for inputs of length L' holds at most 16.5 L' + 33 words, and
/// 11 L' + 20 while its second call runs, so the recursion holds at most
/// max(16.5 L + 33, 11 L + 20 + S(ceil(L / 2))) <= 23 L + 1024 words
/// (1024: a base case); the gcd's loop adds at most 0.5 L + 2 words (its
/// later operands' capacities): at most 188 L + 8208 bytes <= 320 L for
/// L > GCD_CUTOFF.
pub const fn gcd_frame_bytes(la: usize, lb: usize) -> Option<u64> {
    let (big, small) = if la >= lb { (la as u64, lb as u64) } else { (lb as u64, la as u64) };
    if small <= GCD_CUTOFF as u64 {
        // (l = 0: the monic associate of the other, a new vector)
        let l = if small == 0 { big } else { small };
        return l.checked_mul(8);
    }
    big.checked_mul(320)
}
const _: () = assert!(188 * (GCD_CUTOFF as u64 + 1) + 8208 <= 320 * (GCD_CUTOFF as u64 + 1));

/// The bytes [`xgcd_owned`] allocates beyond its inputs, its transform
/// tables and one product's transform buffers, L = max(la, lb).
/// - Euclid: the rows s0, s1 (lb words each) and t0, t1 (la words), the
///   quotient (la words) and the three scaled results (la + lb words, the
///   gcd's d + 1, s's lb - d and t's la - d): at most 4 la + 3 lb + 1
///   words, <= 64 L.
/// - The half-gcd: the gcd's frames, 188 L + 8208 bytes ([`gcd_frame_bytes`]:
///   the first turn's; a later turn, on at most half the length, is at most
///   half that), and the kept path.  A turn on length L' keeps a matrix
///   whose entries have at most L' / 2 + 1 coefficients and a quotient of
///   at most L' / 2 + 1, or one quotient and a divisor as much shorter; so
///   the path has at most 5 L + 5 log L words by length, twice that by
///   capacity, 80 L bytes.  Back substitution holds two rows of at most L
///   words, their products and the results, 8 L by capacity, when the
///   frames are gone; Euclid's tail, on at most XGCD_CUTOFF rows, the bound
///   above.  Together at most 188 L + 80 L + 64 L + 8208 <= 384 L for
///   L > XGCD_CUTOFF (from L = 158 on).
pub const fn xgcd_frame_bytes(la: usize, lb: usize) -> Option<u64> {
    let (big, small) = if la >= lb { (la as u64, lb) } else { (lb as u64, la) };
    big.checked_mul(if small <= XGCD_CUTOFF { 64 } else { 384 })
}

/// [`PolyModulus::new`] (and new_in) for a modulus with lf coefficients:
/// the inverse series of the reversal to k = max(lf - 1, 1) terms, and
/// the copies.
pub const fn polymod_new_work(lf: usize) -> Option<u64> {
    let k = if lf > 2 { lf - 1 } else { 1 };
    ck!(inv_series_work(k)).checked_add(ck!((lf as u64).checked_mul(2)))
}

/// [`PolyModulus::reduce`] (and reduce_in) of lx coefficients modulo one
/// of lf, branch by branch as it runs: a copy; the classical division;
/// the general division (a quotient longer than the stored inverse); or
/// the products with the stored inverse (the quotient's, of factors of at
/// most ql coefficients, and the remainder's, at most ql and lf - 1),
/// the reversed copy and the difference.
pub const fn reduce_work(lf: usize, lx: usize) -> Option<u64> {
    if lf == 0 {
        // (a zero modulus: refused, never charged)
        return None;
    }
    if lx < lf {
        return Some(lx as u64);
    }
    let ql = ck!(ck!(lx.checked_sub(lf)).checked_add(1));
    if lf < DIV_CUTOFF {
        return ck!(ck!((ql as u64).checked_mul(lf as u64)).checked_add(lx as u64)).checked_add(INV_WORK);
    }
    let k = if lf > 2 { lf - 1 } else { 1 };
    if ql > k {
        return divrem_work(lx, lf);
    }
    let products = ck!(ck!(mul_work(ql, ql)).checked_add(ck!(mul_work(ql, lf - 1))));
    products.checked_add(ck!((lx as u64).checked_mul(2)))
}

/// [`PolyModulus::mulmod`] (and mulmod_in) of factors with la and lb
/// coefficients modulo one of lf.
pub const fn mulmod_work(lf: usize, la: usize, lb: usize) -> Option<u64> {
    let lp = if la == 0 || lb == 0 { 0 } else { ck!(ck!(la.checked_add(lb)).checked_sub(1)) };
    ck!(mul_work(la, lb)).checked_add(ck!(reduce_work(lf, lp)))
}

/// [`PolyModulus::powmod`] (and powmod_in) of a (la coefficients) to an
/// exponent of `words` words whose highest set bit is bit ebits - 1 (0:
/// a zero exponent), modulo f with lf >= 1 coefficients: the reductions
/// of a and of 1; a check per bit of the words; and from the highest set
/// bit down, per bit at most a squaring and a multiplication of operands
/// shorter than f.
pub const fn powmod_work(lf: usize, la: usize, words: usize, ebits: u64) -> Option<u64> {
    let first = ck!(ck!(reduce_work(lf, la)).checked_add(ck!(reduce_work(lf, 1))));
    let l = lf.saturating_sub(1);
    let step = ck!(ck!(ck!(mulmod_work(lf, l, l)).checked_mul(2)).checked_add(1));
    let scan = ck!((words as u64).checked_mul(64));
    ck!(first.checked_add(scan)).checked_add(ck!(ebits.checked_mul(step)))
}

/// The transform logs [`PolyModulusPre`] keeps for f with lf >= DIV_CUTOFF
/// coefficients: 1/rev(f) at 2^log2(2 lf - 3) points (a quotient of up to
/// lf - 1 coefficients times lf - 1 of the inverse, unwrapped), f at
/// 2^log2(lf) (wrapped); None when 2 lf - 3 does not fit u64.
const fn pre_logs(lf: usize) -> Option<(u32, u32)> {
    let long = ck!(ck!((lf as u64).checked_mul(2)).checked_sub(3));
    Some((clog2(long) as u32, clog2(lf as u64) as u32))
}

/// The transform lengths of [`pre_logs`] as usize (None past usize: no
/// such transform on this target).
const fn pre_lens(lf: usize) -> Option<(usize, usize)> {
    let (l2, l1) = ck!(pre_logs(lf));
    Some((ck!(1usize.checked_shl(l2)), ck!(1usize.checked_shl(l1))))
}

/// A bound on [`PolyModulusPre::new`]'s work for f with lf >= 1
/// coefficients: [`polymod_new_work`] and the kept forward transforms (at
/// most three primes' each, within one product's bound at each length).
pub const fn polymod_pre_new_work(lf: usize) -> Option<u64> {
    let base = ck!(polymod_new_work(lf));
    if lf < DIV_CUTOFF {
        return Some(base);
    }
    let (n2, n1) = ck!(pre_lens(lf));
    ck!(base.checked_add(ck!(product_work(n2)))).checked_add(ck!(product_work(n1)))
}

/// A bound on the bytes [`PolyModulusPre::new`] keeps beyond its
/// PolyModulus for f with lf coefficients: three primes' transforms at
/// both lengths (0 below DIV_CUTOFF).
pub const fn polymod_pre_bytes(lf: usize) -> Option<u64> {
    if lf < DIV_CUTOFF {
        return Some(0);
    }
    let (l2, l1) = ck!(pre_logs(lf));
    let words = ck!(ck!(1u64.checked_shl(l2)).checked_add(ck!(1u64.checked_shl(l1))));
    ck!(words.checked_mul(3)).checked_mul(8)
}

/// A bound on [`PolyModulusPre::reduce`]'s work for x of lx coefficients
/// modulo f of lf >= 1: [`reduce_work`] where it takes PolyModulus's
/// route; otherwise the reversed copy, two products by kept factors
/// (within [`product_work`] at their lengths: two transforms per prime
/// instead of three) and the fold and difference.
pub const fn reduce_pre_work(lf: usize, lx: usize) -> Option<u64> {
    if lf < DIV_CUTOFF || lx < lf {
        return reduce_work(lf, lx);
    }
    let ql = lx - lf + 1;
    if ql > lf - 1 || ql < MUL_CUTOFF {
        return reduce_work(lf, lx);
    }
    let (n2, n1) = ck!(pre_lens(lf));
    let products = ck!(ck!(product_work(n2)).checked_add(ck!(product_work(n1))));
    let linear = ck!(ck!((ql as u64).checked_add(lx as u64)).checked_add(ck!((lf as u64).checked_mul(3))));
    products.checked_add(linear)
}

/// A bound on [`PolyModulusPre::mulmod`]'s work for factors of la and lb
/// coefficients modulo f of lf.
pub const fn mulmod_pre_work(lf: usize, la: usize, lb: usize) -> Option<u64> {
    let lp = if la == 0 || lb == 0 { 0 } else { ck!(ck!(la.checked_add(lb)).checked_sub(1)) };
    ck!(mul_work(la, lb)).checked_add(ck!(reduce_pre_work(lf, lp)))
}

/// A bound on [`PolyModulusPre::powmod`]'s work (as [`powmod_work`], with
/// its products mod f by [`mulmod_pre_work`]).
pub const fn powmod_pre_work(lf: usize, la: usize, words: usize, ebits: u64) -> Option<u64> {
    let first = ck!(ck!(reduce_work(lf, la)).checked_add(ck!(reduce_work(lf, 1))));
    let l = lf.saturating_sub(1);
    let step = ck!(ck!(ck!(mulmod_pre_work(lf, l, l)).checked_mul(2)).checked_add(1));
    let scan = ck!((words as u64).checked_mul(64));
    ck!(first.checked_add(scan)).checked_add(ck!(ebits.checked_mul(step)))
}

/// [`PolyModulus::compose`] (either route) of g with lg coefficients and h
/// with lh, modulo f with lf >= 1: h reduced; at most k + r - 1 products mod
/// f of operands shorter than f ((k, r) = [`compose_shape`]); the matrix
/// product's r k n multiply-adds and as many reductions, at most (n = lf -
/// 1); the fills, copies and sums, k n + r k + 3 r n.
pub const fn compose_work(lf: usize, lg: usize, lh: usize) -> Option<u64> {
    if lf == 0 {
        // (a zero modulus: refused, never charged)
        return None;
    }
    let red = if lh < ck!(lf.checked_mul(2)) - 1 { ck!(reduce_work(lf, lh)) } else { ck!(divrem_work(lh, lf)) };
    if lf == 1 || lg <= 1 {
        return red.checked_add(lg as u64);
    }
    let n = (lf - 1) as u64;
    let (k, r) = compose_shape(lg);
    let (k, r) = (k as u64, r as u64);
    let mulmods = ck!(ck!(k.checked_add(r)).checked_mul(ck!(mulmod_work(lf, lf - 1, lf - 1))));
    let matrix = ck!(ck!(ck!(r.checked_mul(k)).checked_mul(n)).checked_mul(2));
    let linear = ck!(ck!(ck!(k.checked_mul(n)).checked_add(ck!(r.checked_mul(k)))).checked_add(ck!(ck!(r.checked_mul(n)).checked_mul(3))));
    ck!(ck!(red.checked_add(mulmods)).checked_add(matrix)).checked_add(linear)
}

/// The words [`PolyModulus::compose`] holds at once besides its products'
/// own transients, by route (n = lf - 1; (k, r) = [`compose_shape`]):
/// - both: the powers' matrix B (k n); h reduced, the power being computed
///   or h^k, the running value and a row (4 n); a block (k);
/// - the blocked route also: the product's transposed copy of B (k n; a
///   modulus below 2^32 needs one row of n instead), g's blocks A (r k)
///   and the product C (r n).
pub const fn compose_words(lf: usize, lg: usize, route: ComposeRoute) -> Option<u64> {
    if lf <= 1 || lg <= 1 {
        return (lf as u64).checked_add(1);
    }
    let n = (lf - 1) as u64;
    let (k, r) = compose_shape(lg);
    let (k, r) = (k as u64, r as u64);
    let b = ck!(k.checked_mul(n));
    let common = ck!(ck!(b.checked_add(ck!(n.checked_mul(4)))).checked_add(k));
    match route {
        ComposeRoute::Streamed => Some(common),
        ComposeRoute::Blocked => {
            let extra = ck!(ck!(b.checked_add(ck!(r.checked_mul(k)))).checked_add(ck!(r.checked_mul(n))));
            common.checked_add(extra)
        }
    }
}

// (its helpers use dashu's u64-word API: native targets only)
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    /// The inverse modulo x^k has k coefficients at most: none for k = 0
    /// (Sage: (1/(1 + x)).truncate(0) is 0; it was [1]), and 1 - x + x^2 to
    /// x^3 as a control.
    #[test]
    fn inv_series_to_precision_zero() {
        let m = Modulus::new(7);
        assert_eq!(inv_series(&[1, 1], 0, &m), Vec::<u64>::new());
        assert_eq!(inv_series(&[1, 1], 1, &m), vec![1]);
        assert_eq!(inv_series(&[1, 1], 3, &m), vec![1, 6, 1]);
    }

    /// The table request of L22 (articles/lean/01-what-is-proved.md): 0
    /// when a factor is below MUL_CUTOFF (or empty), so no table is built and
    /// the product is schoolbook; otherwise a + b - 1, symmetric in a and b.
    #[test]
    fn mul_table_len_cutoff() {
        assert_eq!(MUL_CUTOFF, 40);
        for &(a, b) in &[(0, 0), (0, 40), (1, 1), (39, 40), (40, 39), (39, 1000), (39, 39)] {
            assert_eq!(mul_table_len(a, b), 0, "({a}, {b})");
        }
        assert_eq!(mul_table_len(40, 40), 79);
        assert_eq!(mul_table_len(40, 41), 80);
        assert_eq!(mul_table_len(41, 40), 80);
        assert_eq!(mul_table_len(40, 1000), 1039);
        // a request of 0 still multiplies (schoolbook), at the cutoff and below
        let m = Modulus::new(65537);
        let a: Poly = (1..=39).collect();
        let b: Poly = (1..=40).collect();
        assert_eq!(mul(&a, &b, &m), mul_classical(&a, &b, &m));
    }

    #[test]
    fn resultant_half_gcd() {
        let mut seed = 8390237;
        for p in [2, 101, 998244353, (1 << 61) - 1, 9223372036854775783] {
            let md = Modulus::new(p);
            assert_eq!(resultant(&[], &[1], &md), 0);
            assert_eq!(resultant(&[1], &[1, 0], &md), 1);
            for n in [63, 64, 65, 999, 1001, 2000, RESULTANT_CUTOFF - 1, RESULTANT_CUTOFF, RESULTANT_CUTOFF + 1] {
                let a = rand_poly(n + 1, &md, &mut seed);
                let b = rand_poly(n, &md, &mut seed);
                let euclid = resultant_cutoff(a.clone(), b.clone(), &md, usize::MAX);
                assert_eq!(resultant(&a, &b, &md), euclid, "{p} {n}");
                assert_eq!(resultant_cutoff(a, b, &md, 1), euclid, "{p} {n}");
            }
        }
        // All shifted divisions see zero remainder. The full inputs
        // differ by a constant: Res(x b + c, b) = lc(b)^(n+1) c^n.
        let md = Modulus::new(101);
        let n = RESULTANT_CUTOFF + 1;
        let mut b = vec![1; n + 1];
        b[n] = 7;
        let mut a = vec![0];
        a.extend_from_slice(&b);
        for c in [0, 3] {
            a[0] = c;
            let want = md.mul(md.pow(7, n as u64 + 1), md.pow(c, n as u64));
            assert_eq!(resultant(&a, &b, &md), want);
        }
    }

    fn rng(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn rand_poly(len: usize, m: &Modulus, s: &mut u64) -> Poly {
        let mut v: Poly = (0..len).map(|_| rng(s) % m.n).collect();
        if let Some(l) = v.last_mut() {
            if *l == 0 {
                *l = 1;
            }
        }
        v
    }

    /// g(h) mod f by Horner in h, one product mod f per coefficient.
    fn compose_naive(pm: &PolyModulus, g: &[u64], h: &[u64]) -> Poly {
        let h = if h.len() < 2 * pm.f.len() - 1 { pm.reduce(h) } else { divrem(h, &pm.f, &pm.m).1 };
        let mut acc: Poly = vec![];
        for &c in g.iter().rev() {
            acc = pm.reduce(&add(&pm.mulmod(&acc, &h), &trim(vec![c % pm.m.n]), &pm.m));
        }
        acc
    }

    /// compose against Horner: both routes, f of degree 0 to 60 and a few
    /// larger, g shorter, as long and longer than f, h longer than f, at
    /// p = 2, small, 2^32 - 5, 2^62 - 57 and nmod's largest, 2^64 - 59 (the
    /// matrix product's delayed reduction then sums one product at a time).
    #[test]
    fn compose_matches_horner() {
        let mut s = 0x1234_5678_9abc_def1u64;
        for &p in &[2u64, 3, 65537, (1 << 32) - 5, (1 << 62) - 57, u64::MAX - 58] {
            let m = Modulus::new(p);
            let mut sizes: Vec<usize> = (1..=60).collect();
            sizes.extend([97, 160, 301]);
            for &lf in &sizes {
                let mut f = rand_poly(lf, &m, &mut s);
                *f.last_mut().unwrap() = 1;
                let pm = PolyModulus::new(&f, &m);
                for lg in [0, 1, 2, lf.saturating_sub(1).max(1), lf, 2 * lf + 3] {
                    if lf > 60 && lg != lf.saturating_sub(1).max(1) {
                        continue;
                    }
                    let g = rand_poly(lg, &m, &mut s);
                    let h = rand_poly(if lg % 2 == 0 { lf + 2 } else { lf.saturating_sub(1) }, &m, &mut s);
                    let want = compose_naive(&pm, &g, &h);
                    for route in [ComposeRoute::Blocked, ComposeRoute::Streamed] {
                        assert_eq!(pm.compose_route(&g, &h, route), want, "p {} lf {} lg {} {:?}", p, lf, lg, route);
                    }
                    assert_eq!(pm.compose(&g, &h), want);
                }
            }
        }
    }

    /// g -> g(h) mod f is a ring map: (g1 g2)(h) = g1(h) g2(h) and
    /// (g1 + g2)(h) = g1(h) + g2(h) mod f; x(h) = h and g(x) = g mod f; at
    /// n = 600 (the NTT products).
    #[test]
    fn compose_is_a_ring_map() {
        let mut s = 7u64;
        let m = Modulus::new(65537);
        let mut f = rand_poly(601, &m, &mut s);
        *f.last_mut().unwrap() = 1;
        let pm = PolyModulus::new(&f, &m);
        let (g1, g2, h) = (rand_poly(300, &m, &mut s), rand_poly(300, &m, &mut s), rand_poly(600, &m, &mut s));
        let g12 = pm.reduce(&mul(&g1, &g2, &m));
        assert_eq!(pm.compose(&g12, &h), pm.mulmod(&pm.compose(&g1, &h), &pm.compose(&g2, &h)));
        assert_eq!(pm.compose(&add(&g1, &g2, &m), &h), add(&pm.compose(&g1, &h), &pm.compose(&g2, &h), &m));
        assert_eq!(pm.compose(&[0, 1], &h), trim(h.clone()));
        let g = rand_poly(900, &m, &mut s);
        assert_eq!(pm.compose(&g, &[0, 1]), divrem(&g, &f, &m).1);
        assert_eq!(pm.compose_route(&g1, &h, ComposeRoute::Blocked), pm.compose_route(&g1, &h, ComposeRoute::Streamed));
    }

    /// compose_work bounds the units compose does (every family), at many
    /// sizes and both routes, and refuses instead of overflowing.
    #[test]
    fn compose_work_bounds_the_units() {
        use crate::cost::{metered, Meter};
        let mut s = 3u64;
        for &p in &[2u64, 65537, (1 << 62) - 57] {
            let m = Modulus::new(p);
            for &lf in &[1usize, 2, 3, 10, 41, 70, 200, 650] {
                let mut f = rand_poly(lf, &m, &mut s);
                *f.last_mut().unwrap() = 1;
                let pm = PolyModulus::new(&f, &m);
                for lg in [0, 1, 5, lf, 3 * lf] {
                    let (g, h) = (rand_poly(lg, &m, &mut s), rand_poly(2 * lf + 1, &m, &mut s));
                    for route in [ComposeRoute::Blocked, ComposeRoute::Streamed] {
                        let mut meter = Meter::accounting(u64::MAX);
                        metered(&mut meter, || drop(pm.compose_route(&g, &h, route)));
                        let w = compose_work(lf, lg, h.len()).unwrap();
                        assert!(meter.used() <= w, "p {} lf {} lg {} {:?}: {} units > bound {}", p, lf, lg, route, meter.used(), w);
                    }
                }
            }
        }
        assert_eq!(compose_work(0, 5, 5), None);
        // every extreme shape: a value or None, never a panic
        let big = [0, 1, 2, usize::MAX / 2, usize::MAX / 2 + 1, usize::MAX - 1, usize::MAX];
        for &lf in &big {
            for &lg in &big {
                for &lh in &big {
                    let _ = compose_work(lf, lg, lh);
                }
                for route in [ComposeRoute::Blocked, ComposeRoute::Streamed] {
                    let _ = compose_words(lf, lg, route);
                }
            }
        }
        assert_eq!(compose_work(usize::MAX / 2 + 1, 0, 0), None);
        for lg in [0, 1] {
            assert_eq!(compose_work(usize::MAX, lg, 0), None);
            assert_eq!(compose_words(usize::MAX, lg, ComposeRoute::Streamed), None);
        }
        for lg in [0, 1, 2, usize::MAX / 2, usize::MAX] {
            let (k, r) = compose_shape(lg);
            assert!(k.checked_mul(r).is_none_or(|x| x >= lg), "lg {}", lg);
        }
        // the shape's terms: a long g's blocks counted by the blocked route
        // (A, r k = 10^4 words for g of 10^4 coefficients mod a quadratic)
        let (k, r) = compose_shape(10000);
        assert_eq!((k, r), (100, 100));
        assert_eq!(compose_words(3, 10000, ComposeRoute::Blocked), Some(2 * 100 * 2 + 100 * 100 + 100 * 2 + 4 * 2 + 100));
        assert_eq!(compose_words(3, 10000, ComposeRoute::Streamed), Some(100 * 2 + 4 * 2 + 100));
        assert_eq!(compose_work(usize::MAX / 2, usize::MAX / 2, 3), None);
        assert_eq!(compose_words(usize::MAX, usize::MAX, ComposeRoute::Blocked), None);
    }

    #[test]
    fn work_bounds_refuse_instead_of_panicking() {
        // every bound is None (a refusal) or a number at any lengths, never
        // an arithmetic overflow: callers debit them before the work.  A
        // Some is checked against a lower bound of the work it stands for,
        // so an intermediate that wrapped (release builds don't panic on
        // overflow) and gave a small number fails here as well
        let ls = [0usize, 1, 2, 39, 40, 59, 60, 1000, 1 << 32, usize::MAX / 2, usize::MAX / 2 + 1, usize::MAX - 1, usize::MAX];
        let at_least = |w: Option<u64>, lo: u128, what: &str| {
            if let Some(w) = w {
                assert!(w as u128 >= lo, "{what}: {w} < {lo}");
            }
        };
        for &a in &ls {
            let _ = product_work(a);
            at_least(product_work(a), a as u128, "product_work");
            if a > 1 {
                at_least(inv_series_work(a), 4 * a as u128, "inv_series_work");
            }
            at_least(polymod_new_work(a), 2 * a as u128, "polymod_new_work");
            for &b in &ls {
                if a > 0 && b > 0 {
                    at_least(mul_work(a, b), a.max(b) as u128, "mul_work");
                }
                at_least(divrem_work(a, b), a as u128, "divrem_work");
                at_least(gcd_work(a, b), a.max(b) as u128, "gcd_work");
                let _ = gcd_frame_bytes(a, b);
                at_least(reduce_work(a, b), b as u128, "reduce_work");
                for &c in &ls {
                    if b > 0 && c > 0 {
                        at_least(mulmod_work(a, b, c), b as u128 + c as u128 - 1, "mulmod_work");
                    }
                    for e in [0u64, 1, 64, u64::MAX] {
                        at_least(powmod_work(a, b, c, e), b as u128, "powmod_work");
                    }
                }
            }
        }
        // zero lengths where a nonzero one is required: refused
        for &x in &ls {
            assert_eq!(reduce_work(0, x), None, "reduce_work(0, {x})");
            assert_eq!(divrem_work(x, 0), None, "divrem_work({x}, 0)");
        }
        // the extremes that overflowed before
        assert_eq!(reduce_work(1, usize::MAX), None);
        assert_eq!(divrem_work(usize::MAX, 1), None);
        assert_eq!(mulmod_work(usize::MAX, usize::MAX, 2), None);
        assert_eq!(mulmod_work(1000, usize::MAX, 2), None);
        assert!(mulmod_work(1000, 999, 999).is_some());
    }

    #[test]
    fn barrett_reduction_edges() {
        let mut s = 5u64;
        // (powers of two: v = 2^64 / n exactly)
        for n in [2u64, 3, 1 << 16, 65537, 1 << 31, (1 << 31) - 1, (1 << 32) - 5, (1 << 32) - 1] {
            let v = ((1u128 << 64) / n as u128) as u64;
            let mut xs: Vec<u64> = vec![0, 1, n - 1, n, n + 1, 2 * n - 1, u64::MAX, u64::MAX - 1, u64::MAX - n];
            let top = u64::MAX / n * n;
            xs.extend([top, top - 1, top.wrapping_add(n - 1)]);
            xs.extend((0..2000).map(|_| rng(&mut s)));
            // the row inputs at their largest: (n - 1) + (n - 1)^2
            xs.push((n - 1) + (n - 1) * (n - 1));
            for x in xs {
                assert_eq!(barrett(x, n, v), x % n, "x={x} n={n}");
            }
        }
    }

    #[test]
    fn division_and_gcd() {
        let mut s = 99u64;
        for n in [2u64, 3, 101, 1_000_000_007, (1 << 62) - 57, 18446744073709551557] {
            let m = Modulus::new(n);
            for (la, lb) in [(1, 1), (5, 3), (80, 70), (300, 100), (400, 61), (1000, 500), (2000, 64)] {
                let a = rand_poly(la, &m, &mut s);
                let b = rand_poly(lb, &m, &mut s);
                let (q, r) = divrem(&a, &b, &m);
                assert!(r.len() < b.len());
                assert_eq!(add(&mul(&q, &b, &m), &r, &m), a, "n={n} {la}/{lb}");
                let pm = PolyModulus::new(&b, &m);
                assert_eq!(pm.reduce(&mul(&a[..a.len().min(b.len())], &a[..a.len().min(b.len())], &m)),
                           rem(&mul(&a[..a.len().min(b.len())], &a[..a.len().min(b.len())], &m), &b, &m));
                let c = rand_poly(lb / 2 + 1, &m, &mut s);
                let g = gcd(&mul(&a, &c, &m), &mul(&b, &c, &m), &m);
                assert!(rem(&g, &monic(&c, &m), &m).is_empty());
                let (g2, u, v) = xgcd(&a, &b, &m);
                assert_eq!(add(&mul(&u, &a, &m), &mul(&v, &b, &m), &m), g2);
            }
        }
    }

    #[test]
    fn gcd_in_its_own_tables() {
        // gcd_in with tables of exactly gcd_table_len (a product longer
        // than its tables panics): three-prime moduli, small ones, an NTT
        // prime's own table; random pairs (gcd 1), common factors, very
        // unequal lengths, and long quotients (powers of a linear factor)
        let mut s = 7u64;
        for p in [2u64, 7, 65537, 1_000_000_007, 4601552919265804289, (1 << 62) - 57, 18446744073709551557] {
            let m = Modulus::new(p);
            for (la, lb, lc) in [(1001, 1001, 0), (1500, 1200, 0), (3000, 1001, 0), (2048, 2047, 0), (1200, 1100, 600), (2000, 1500, 1400), (1002, 1001, 1001)] {
                let (mut a, mut b) = (rand_poly(la, &m, &mut s), rand_poly(lb, &m, &mut s));
                if lc > 0 {
                    let c = rand_poly(lc, &m, &mut s);
                    // (cofactors with leading coefficient 1: lengths exact)
                    let cut = |x: &[u64], k: usize| -> Poly {
                        let mut v = x[..k].to_vec();
                        v[k - 1] = 1;
                        v
                    };
                    let mut c = c;
                    c[lc - 1] = 1;
                    a = mul(&cut(&a, la - lc + 1), &c, &m);
                    b = mul(&cut(&b, lb - lc + 1), &c, &m);
                    assert_eq!((a.len(), b.len()), (la, lb));
                }
                let len = gcd_table_len(a.len(), b.len());
                assert!(len > 0, "p={p} {la}/{lb}");
                let lt = ntt::LocalTables::new(&m, len);
                assert_eq!(gcd_in(a.clone(), b.clone(), &m, &lt), gcd_slow(&a, &b, &m), "p={p} {la}/{lb}/{lc}");
            }
            let mut f = vec![1u64];
            for _ in 0..1500 {
                f = mul(&f, &[3 % p, 1], &m);
            }
            let mut h = rand_poly(400, &m, &mut s);
            h[399] = 1;
            let g = mul(&f[..1101], &h, &m);
            let lt = ntt::LocalTables::new(&m, gcd_table_len(f.len(), g.len()));
            assert_eq!(gcd_in(f.clone(), g.clone(), &m, &lt), gcd_slow(&f, &g, &m), "p={p} powers");
        }
        assert_eq!(gcd_table_len(16384, 1000), 0);
        assert_eq!(gcd_table_len(1001, 16384), 2 * 16384);
    }

    fn gcd_slow(a: &[u64], b: &[u64], m: &Modulus) -> Poly {
        let (mut a, mut b) = (trim(a.to_vec()), trim(b.to_vec()));
        while !b.is_empty() {
            let r = rem(&a, &b, m);
            a = std::mem::replace(&mut b, r);
        }
        monic(&a, m)
    }

    #[test]
    fn half_gcd() {
        let mut s = 31u64;
        for p in [2u64, 3, 7, 1_000_000_007, (1 << 62) - 57] {
            let m = Modulus::new(p);
            for (la, lb) in [(70, 69), (130, 100), (200, 199), (513, 300), (1000, 999), (1500, 20)] {
                let a = rand_poly(la, &m, &mut s);
                let b = rand_poly(lb, &m, &mut s);
                // the half-gcd property, and a', b' in the remainder sequence
                let n = hgcd(&a, &b, &m);
                let (x, y) = n.apply(&a, &b, &m);
                let half = (la - 1).div_ceil(2);
                assert!(x.len() > half && y.len() <= half, "p={p} {la}/{lb}: {} {}", x.len(), y.len());
                let (mut u, mut v) = (a.clone(), b.clone());
                while u.len() > x.len() && !v.is_empty() {
                    let r = rem(&u, &v, &m);
                    u = std::mem::replace(&mut v, r);
                }
                assert_eq!((&u, &v), (&x, &y), "remainder sequence p={p} {la}/{lb}");
                // gcds with a common factor
                let c = rand_poly(la / 3 + 1, &m, &mut s);
                let (ac, bc) = (mul(&a, &c, &m), mul(&b, &c, &m));
                assert_eq!(gcd(&ac, &bc, &m), gcd_slow(&ac, &bc, &m));
            }
        }
        // remainder sequences with long quotients: powers of a linear factor
        let m = Modulus::new(101);
        let mut f = vec![1u64];
        for _ in 0..300 {
            f = mul(&f, &[3, 1], &m);
        }
        let g = mul(&f[..150].to_vec(), &[5, 0, 1], &m);
        assert_eq!(gcd(&f, &g, &m), gcd_slow(&f, &g, &m));
    }

    /// The textbook algorithm, one allocation per operation.
    fn xgcd_slow(a: &[u64], b: &[u64], m: &Modulus) -> (Poly, Poly, Poly) {
        let (mut r0, mut r1) = (trim(a.to_vec()), trim(b.to_vec()));
        let (mut s0, mut s1, mut t0, mut t1) = (vec![1 % m.n], vec![], vec![], vec![1 % m.n]);
        while !r1.is_empty() {
            let (q, r) = divrem(&r0, &r1, m);
            (r0, r1) = (r1, r);
            let s = sub(&s0, &mul(&q, &s1, m), m);
            (s0, s1) = (s1, s);
            let t = sub(&t0, &mul(&q, &t1, m), m);
            (t0, t1) = (t1, t);
        }
        let li = m.inv(*r0.last().unwrap()).unwrap();
        (scale(&r0, li, m), scale(&s0, li, m), scale(&t0, li, m))
    }

    #[test]
    fn xgcd_paths_agree() {
        let mut seed = 5150913;
        // (la, lb, length of a common factor)
        let shapes = [
            (1, 1, 0), (1, 9, 0), (9, 1, 0), (2, 2, 0), (7, 5, 0), (5, 7, 0), (66, 65, 0), (300, 300, 0), (300, 299, 40), (900, 70, 0),
            (70, 900, 3), (2100, 130, 0), (1500, 1400, 1300), (1400, 1400, 1400), (2050, 1030, 1),
            (XGCD_CUTOFF - 1, XGCD_CUTOFF, 0), (XGCD_CUTOFF, XGCD_CUTOFF, 0), (XGCD_CUTOFF + 1, XGCD_CUTOFF, 0),
            (XGCD_CUTOFF + 1, XGCD_CUTOFF + 1, 0), (XGCD_CUTOFF + 1, XGCD_CUTOFF + 2, 30), (2 * XGCD_CUTOFF + 7, XGCD_CUTOFF + 1, 0),
        ];
        for p in [2, 3, 101, 998244353, 2147483647, (1 << 61) - 1, (1 << 62) - 57, 4601552919265804289, 9223372036854775783] {
            let m = Modulus::new(p);
            for (la, lb, lc) in shapes {
                let (mut a, mut b) = (rand_poly(la, &m, &mut seed), rand_poly(lb, &m, &mut seed));
                if lc > 0 {
                    let c = rand_poly(lc, &m, &mut seed);
                    a = mul(&rand_poly(la - lc + 1, &m, &mut seed), &c, &m);
                    b = mul(&rand_poly((lb + 1).saturating_sub(lc).max(1), &m, &mut seed), &c, &m);
                }
                let want = xgcd_slow(&a, &b, &m);
                let (g, s, t) = &want;
                assert_eq!(&add(&mul(s, &a, &m), &mul(t, &b, &m), &m), g);
                if !rem(&a, g, &m).is_empty() || !rem(&b, g, &m).is_empty() {
                    panic!("not a common divisor");
                }
                if g.len() < a.len() && g.len() < b.len() {
                    assert!(s.len() <= b.len() - g.len() && t.len() <= a.len() - g.len());
                }
                assert_eq!(xgcd(&a, &b, &m), want, "p={p} {la}/{lb}/{lc}");
                for cutoff in [1, 65, 1000, usize::MAX] {
                    assert_eq!(xgcd_cutoff(a.clone(), b.clone(), &m, cutoff), want, "p={p} {la}/{lb}/{lc} cutoff {cutoff}");
                }
                if la.min(lb) < 1000 || p == (1 << 61) - 1 {
                    let (g, s, t, r) = xgcd_euclid(a.clone(), b.clone(), &m);
                    assert_eq!(r, resultant(&a, &b, &m), "p={p} {la}/{lb}/{lc}");
                    assert_eq!(add(&mul(&s, &a, &m), &mul(&t, &b, &m), &m), g);
                }
            }
        }
    }

    #[test]
    fn xgcd_structured() {
        // long quotients inside the half-gcd (powers of a linear factor),
        // sparse inputs, equal and proportional ones, and zeros
        for p in [2u64, 101, (1 << 61) - 1, 9223372036854775783] {
            let m = Modulus::new(p);
            let mut f = vec![1u64];
            for _ in 0..1500 {
                f = mul(&f, &[1, 1], &m);
            }
            let g = mul(&f[..1101], &[1, 0, 1], &m);
            let mut x = vec![0; 1801];
            x[1800] = 1;
            let mut y = vec![0; 1301];
            (y[0], y[1300]) = (p - 1, 1);
            let twice = add(&f, &f, &m);
            let h = add(&mul(&f, &y, &m), &[1], &m);
            for (a, b) in [(&f, &g), (&g, &f), (&x, &y), (&y, &x), (&f, &f), (&f, &h), (&h, &f), (&x, &f)] {
                let want = xgcd_slow(a, b, &m);
                for cutoff in [1, 70, 1000] {
                    assert_eq!(xgcd_cutoff(a.clone(), b.clone(), &m, cutoff), want, "p={p} {}/{}", a.len(), b.len());
                }
            }
            if p != 2 {
                assert_eq!(xgcd_cutoff(f.clone(), twice.clone(), &m, 1), (monic(&f, &m), vec![], vec![m.inv(2 % p).unwrap()]));
            }
            assert_eq!(xgcd(&[], &[], &m), (vec![], vec![], vec![]));
            assert_eq!(xgcd(&f, &[0], &m), xgcd_slow(&f, &[], &m));
            assert_eq!(xgcd(&[], &f, &m), xgcd_slow(&[], &f, &m));
        }
    }

    #[test]
    fn powmod_frobenius() {
        // x^(p^d) = x mod f for f irreducible of degree d over GF(p):
        // f = x^2 + 1 is irreducible for p = 3 mod 4.
        let p = 1_000_000_007u64;
        let m = Modulus::new(p);
        let pm = PolyModulus::new(&[1, 0, 1], &m);
        let e = (p as u128 * p as u128) as u128;
        let words = [e as u64, (e >> 64) as u64];
        assert_eq!(pm.powmod(&[0, 1], &words), vec![0, 1]);
        // and the same with a long modulus: x^p - x has all of GF(p) as roots, so
        // gcd(x^p - x, f) for f a product of distinct linear factors is f
        let mut f = vec![1u64];
        for r in 0..100u64 {
            f = mul(&f, &[m.neg(r * 7 + 3), 1], &m);
        }
        let pm = PolyModulus::new(&f, &m);
        let xp = pm.powmod(&[0, 1], &[p]);
        let g = gcd(&sub(&xp, &[0, 1], &m), &f, &m);
        assert_eq!(g, f);
    }
}
