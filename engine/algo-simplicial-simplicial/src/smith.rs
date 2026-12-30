//! Rank over Q and invariant factors of a dense integer matrix, proved by
//! enough primes and a determinant (SPEC.md 3.4 to 3.6).

use crate::modp::{big_primes, echelon, Dense, Echelon, Field};
use crate::nat::Nat;
use crate::{Ctx, Result};

/// The rank over Q and the invariant factors above 1, each dividing the next,
/// of the matrix with these diagonal blocks (each with a row and a column).
/// Entries are at most 2^62 in absolute value.
pub(crate) fn smith(ctx: &mut Ctx, blocks: &[Dense<i64>]) -> Result<(usize, Vec<Nat>)> {
    let mark = ctx.used;
    // The primes for the largest bound serve all blocks.
    let mut bits: Vec<u64> = ctx.vec(blocks.len())?;
    for m in blocks {
        let b = minor_bits(ctx, m)?;
        bits.push(b);
    }
    let Some(most) = bits.iter().max() else { return Ok((0, vec![])) };
    let enough = |b: u64| usize::try_from(b / 61 + 1).map_err(|_| crate::Error::TooLarge);
    let primes = big_primes(ctx, enough(*most)?)?;
    let mut rank = 0;
    let mut chain = Chain::default();
    for (m, &b) in blocks.iter().zip(&bits) {
        let here = ctx.used;
        // 61 * (number of primes) >= b + 1, so the product exceeds 2 * 2^b.
        let (r, factors) = smith_block(ctx, m, &primes[..enough(b)?])?;
        ctx.reset(here);
        rank += r;
        for t in factors {
            chain.insert(ctx, t)?;
        }
    }
    drop((bits, primes));
    let out = chain.list(ctx)?;
    ctx.reset(mark);
    Ok((rank, out))
}

/// Invariant factors, from the largest down: (value, how often), each value
/// a proper divisor of the one before.
#[derive(Default)]
struct Chain(Vec<(Nat, u64)>);

impl Chain {
    /// Adds a summand Z/x (SPEC.md 3.6).
    fn insert(&mut self, ctx: &mut Ctx, mut x: Nat) -> Result<()> {
        let mut i = 0;
        while !x.is_one() {
            let Some((c, n)) = self.0.get_mut(i) else {
                return self.put(ctx, i, x);
            };
            if *c == x {
                *n += 1;
                return Ok(());
            }
            let g = c.gcd(ctx, &x)?;
            if g == *c {
                // c divides x: x goes above all of the c's
                return self.put(ctx, i, x);
            }
            if g != x {
                // one c becomes the least common multiple, x the gcd
                ctx.tick(c.words().len().saturating_mul(x.words().len()))?;
                let l = c.div_rem(&g).0.mul(&x);
                *n -= 1;
                if *n == 0 {
                    self.0.remove(i);
                }
                i = match i.checked_sub(1).map(|j| &mut self.0[j]) {
                    Some((above, m)) if *above == l => {
                        *m += 1;
                        i
                    }
                    _ => {
                        self.put(ctx, i, l)?;
                        i + 1
                    }
                };
                // (what is left of the c's is a multiple of g: looked at next)
            } else {
                i += 1;
            }
            x = g;
        }
        Ok(())
    }

    fn put(&mut self, ctx: &mut Ctx, i: usize, x: Nat) -> Result<()> {
        ctx.charge(nat_words(&x) + 8)?;
        ctx.tick(self.0.len() - i)?;
        self.0.try_reserve(1).map_err(|_| crate::Error::OutOfMemory)?;
        self.0.insert(i, (x, 1));
        Ok(())
    }

    /// The factors, each dividing the next.
    fn list(&self, ctx: &mut Ctx) -> Result<Vec<Nat>> {
        let n = self.0.iter().map(|x| x.1).sum::<u64>();
        let mut out = ctx.vec(usize::try_from(n).map_err(|_| crate::Error::TooLarge)?)?;
        for (c, n) in self.0.iter().rev() {
            for _ in 0..*n {
                ctx.charge(nat_words(c))?;
                out.push(c.clone());
                ctx.tick(4)?;
            }
        }
        Ok(out)
    }
}

/// The words charged for a number: twice its length at capacity, and 7 more.
pub(crate) fn nat_words(x: &Nat) -> u64 {
    2 * x.words().len() as u64 + 7
}

/// The same for one block, with enough primes.
fn smith_block(ctx: &mut Ctx, m: &Dense<i64>, primes: &[u64]) -> Result<(usize, Vec<Nat>)> {
    // The rank: the largest of the ranks modulo the primes.
    let mut best: Option<Echelon> = None;
    for &p in primes {
        let mark = ctx.used;
        let e = echelon(ctx, &Field::new(p), m)?;
        if best.as_ref().is_none_or(|b| e.cols.len() > b.cols.len()) {
            best = Some(e); // (stays charged)
        } else {
            drop(e);
            ctx.reset(mark);
        }
        if best.as_ref().is_some_and(|b| b.cols.len() == m.rows.min(m.cols)) {
            break;
        }
    }
    let Some(Echelon { mut rows, mut cols, .. }) = best else { return Ok((0, vec![])) };
    let r = cols.len();
    if r == 0 {
        return Ok((0, vec![]));
    }
    rows.sort_unstable();
    cols.sort_unstable();
    let d = abs_det(ctx, m, &rows, &cols, primes)?;
    // The product of the r invariant factors divides d.
    let factors = match d.to_u64() {
        Some(1) => vec![],
        Some(d) if d < 1 << 63 => {
            let mut a: Vec<u64> = ctx.vec(m.a.len())?;
            for &x in &m.a {
                a.push((x as i128).rem_euclid(d as i128) as u64);
                ctx.tick(8)?;
            }
            smith_mod(ctx, &Word(d), Dense { rows: m.rows, cols: m.cols, a }, r)?
        }
        _ => {
            let each = nat_words(&d);
            ctx.charge(each.saturating_mul(m.a.len() as u64))?;
            let mut a: Vec<Nat> = crate::bare_vec(m.a.len())?;
            for &x in &m.a {
                let v = Nat::from(x.unsigned_abs());
                a.push(if x < 0 { d.sub(&v) } else { v });
                ctx.tick(8)?;
            }
            smith_mod(ctx, &Big(d), Dense { rows: m.rows, cols: m.cols, a }, r)?
        }
    };
    Ok((r, factors.into_iter().filter(|x| !x.is_one()).collect()))
}

/// b with |every minor of m| <= 2^b: Hadamard's bound, by rows and by columns.
fn minor_bits(ctx: &mut Ctx, m: &Dense<i64>) -> Result<u64> {
    let r = m.rows.min(m.cols);
    let mark = ctx.used;
    let mut best = u64::MAX;
    for by_rows in [true, false] {
        let mut sums = ctx.filled(if by_rows { m.rows } else { m.cols }, 0u128)?;
        for (i, row) in m.a.chunks_exact(m.cols).enumerate() {
            for (j, &x) in row.iter().enumerate() {
                let s = &mut sums[if by_rows { i } else { j }];
                // at most 2^32 squares of at most 2^124: saturated, it is
                // replaced by 2^156 below
                *s = s.saturating_add((x as i128 * x as i128) as u128);
            }
            ctx.tick(row.len())?;
        }
        let mut bits: Vec<u64> = ctx.vec(sums.len())?;
        // the least b with s <= 2^b
        let log = |&s: &u128| match s {
            0 | 1 => 0,
            u128::MAX => 156,
            s => 128 - (s - 1).leading_zeros() as u64,
        };
        ctx.fill(&mut bits, 1, sums.iter().map(log))?;
        ctx.sort_by(&mut bits, 1, |a, b| b.cmp(a))?;
        best = best.min(bits.iter().take(r).sum::<u64>().div_ceil(2));
    }
    ctx.reset(mark);
    Ok(best)
}

/// |det| of the submatrix on these rows and columns, which is not 0; the
/// product of the primes exceeds twice its value.
fn abs_det(ctx: &mut Ctx, m: &Dense<i64>, rows: &[usize], cols: &[usize], primes: &[u64]) -> Result<Nat> {
    let r = rows.len();
    let mut a: Vec<i64> = ctx.vec(r.saturating_mul(r))?;
    for &i in rows {
        ctx.fill(&mut a, 1, cols.iter().map(|&j| m.a[i * m.cols + j]))?;
    }
    let sub = Dense { rows: r, cols: r, a };
    // Mixed radix: det = v_0 + p_0 (v_1 + p_1 (v_2 + ...)) modulo the product.
    let mut digits: Vec<u64> = ctx.vec(primes.len())?;
    for &p in primes {
        let f = Field::new(p);
        let mark = ctx.used;
        let mut x = f.nat(echelon(ctx, &f, &sub)?.det);
        ctx.reset(mark);
        let (mut have, mut radix) = (0u64, f.one);
        for (&v, &q) in digits.iter().zip(primes) {
            have = f.sub(have, f.sub(0, f.mul(f.nat(v), radix)));
            radix = f.mul(radix, f.nat(q));
        }
        x = f.mul(f.sub(x, have), f.inv(radix));
        digits.push(f.value(x));
        ctx.tick(8 * digits.len())?;
    }
    ctx.charge(4 * primes.len() as u64 + 32)?;
    let (mut det, mut product) = (Nat::default(), Nat::from(1));
    for (&v, &p) in digits.iter().zip(primes).rev() {
        det.mul_add_small(p, v);
        product.mul_add_small(p, 0);
        ctx.tick(4 * digits.len())?;
    }
    let other = product.sub(&det);
    Ok(det.min(other))
}

/// Z/m with residues in [0, m), m >= 2.
trait Ring {
    type T: Clone;
    fn is_zero(x: &Self::T) -> bool;
    /// (g, s) with g = gcd(x, m) and s x = g mod m.
    fn gcd(&self, x: &Self::T) -> (Self::T, Self::T);
    fn is_one(x: &Self::T) -> bool;
    fn less(x: &Self::T, y: &Self::T) -> bool;
    /// Quotient and remainder as integers.
    fn div_rem(x: &Self::T, y: &Self::T) -> (Self::T, Self::T);
    fn mul(&self, x: &Self::T, y: &Self::T) -> Self::T;
    /// x - q y
    fn sub_mul(&self, x: &Self::T, q: &Self::T, y: &Self::T) -> Self::T;
    fn add(&self, x: &Self::T, y: &Self::T) -> Self::T;
    fn zero() -> Self::T;
    fn nat(x: &Self::T) -> Nat;
    fn modulus(&self) -> Nat;
    /// Steps of one product and reduction.
    fn cost(&self) -> usize;
}

/// m < 2^63.
struct Word(u64);

impl Ring for Word {
    type T = u64;
    fn is_zero(x: &u64) -> bool {
        *x == 0
    }
    fn gcd(&self, x: &u64) -> (u64, u64) {
        // r_i = s_i x mod m
        let (mut r0, mut r1, mut s0, mut s1) = (self.0, *x, 0u64, 1u64 % self.0);
        while r1 != 0 {
            let q = r0 / r1;
            (r0, r1) = (r1, r0 % r1);
            (s0, s1) = (s1, self.sub_mul(&s0, &q, &s1));
        }
        (r0, s0)
    }
    fn is_one(x: &u64) -> bool {
        *x == 1
    }
    fn less(x: &u64, y: &u64) -> bool {
        x < y
    }
    fn div_rem(x: &u64, y: &u64) -> (u64, u64) {
        (x / y, x % y)
    }
    fn mul(&self, x: &u64, y: &u64) -> u64 {
        (*x as u128 * *y as u128 % self.0 as u128) as u64
    }
    #[inline]
    fn sub_mul(&self, x: &u64, q: &u64, y: &u64) -> u64 {
        let p = self.mul(q, y);
        if *x >= p {
            x - p
        } else {
            x + (self.0 - p)
        }
    }
    fn add(&self, x: &u64, y: &u64) -> u64 {
        (x + y) % self.0
    }
    fn zero() -> u64 {
        0
    }
    fn nat(x: &u64) -> Nat {
        Nat::from(*x)
    }
    fn modulus(&self) -> Nat {
        Nat::from(self.0)
    }
    fn cost(&self) -> usize {
        8
    }
}

struct Big(Nat);

impl Ring for Big {
    type T = Nat;
    fn is_zero(x: &Nat) -> bool {
        x.is_zero()
    }
    fn gcd(&self, x: &Nat) -> (Nat, Nat) {
        let (mut r0, mut r1, mut s0, mut s1) = (self.0.clone(), x.clone(), Nat::default(), Nat::from(1));
        while !r1.is_zero() {
            let (q, r) = r0.div_rem(&r1);
            let s = self.sub_mul(&s0, &q, &s1);
            (r0, r1) = (r1, r);
            (s0, s1) = (s1, s);
        }
        (r0, s0)
    }
    fn is_one(x: &Nat) -> bool {
        x.is_one()
    }
    fn less(x: &Nat, y: &Nat) -> bool {
        x < y
    }
    fn div_rem(x: &Nat, y: &Nat) -> (Nat, Nat) {
        x.div_rem(y)
    }
    fn mul(&self, x: &Nat, y: &Nat) -> Nat {
        x.mul(y).div_rem(&self.0).1
    }
    fn sub_mul(&self, x: &Nat, q: &Nat, y: &Nat) -> Nat {
        if y.is_zero() || q.is_zero() {
            return x.clone();
        }
        let p = self.mul(q, y);
        if *x >= p {
            x.sub(&p)
        } else {
            self.0.sub(&p.sub(x))
        }
    }
    fn add(&self, x: &Nat, y: &Nat) -> Nat {
        let s = x.add(y);
        if s < self.0 {
            s
        } else {
            s.sub(&self.0)
        }
    }
    fn zero() -> Nat {
        Nat::default()
    }
    fn nat(x: &Nat) -> Nat {
        x.clone()
    }
    fn modulus(&self) -> Nat {
        self.0.clone()
    }
    fn cost(&self) -> usize {
        let n = self.0.words().len();
        32 + 4 * n * n
    }
}

/// The first r values gcd(t_i, modulus), t_i the invariant factors of a.
fn smith_mod<R: Ring>(ctx: &mut Ctx, ring: &R, m: Dense<R::T>, r: usize) -> Result<Vec<Nat>> {
    let Dense { rows, cols, mut a } = m;
    let cost = ring.cost();
    let words = ring.modulus().words().len() as u64;
    let mut out: Vec<Nat> = ctx.vec(r)?;
    ctx.charge((r as u64).saturating_mul(2 * words + 7))?;
    // (every entry left is a multiple of g_done)
    let mut done: Option<R::T> = None;
    for t in 0..r {
        // the pivot: the least gcd with m, stopping at the least possible
        let mut best: Option<(R::T, usize, usize)> = None;
        'scan: for i in t..rows {
            for j in t..cols {
                let x = &a[i * cols + j];
                if R::is_zero(x) {
                    continue;
                }
                ctx.tick(8 * cost)?;
                let g = ring.gcd(x).0;
                if best.as_ref().is_none_or(|b| R::less(&g, &b.0)) {
                    let least = match &done {
                        None => R::is_one(&g),
                        Some(d) => !R::less(d, &g),
                    };
                    best = Some((g, i, j));
                    if least {
                        break 'scan;
                    }
                }
            }
            ctx.tick(cols - t)?;
        }
        let Some((_, i, j)) = best else {
            // only zeros are left: gcd(t_i, m) = m
            out.resize(r, ring.modulus());
            break;
        };
        swap_rows(&mut a, cols, t, i);
        swap_cols(&mut a, cols, t, t, j);
        let g = 'pivot: loop {
            let (g, s) = ring.gcd(&a[t * cols + t]);
            ctx.tick(8 * cost)?;
            // the column: y becomes y mod g
            for i in t + 1..rows {
                if R::is_zero(&a[i * cols + t]) {
                    continue;
                }
                let (q, rem) = R::div_rem(&a[i * cols + t], &g);
                let q = ring.mul(&q, &s);
                let (above, below) = a.split_at_mut(i * cols);
                let pivot = &above[t * cols + t + 1..(t + 1) * cols];
                for (x, y) in below[t + 1..cols].iter_mut().zip(pivot) {
                    *x = ring.sub_mul(x, &q, y);
                    ctx.tick(cost)?;
                }
                let stop = !R::is_zero(&rem);
                a[i * cols + t] = rem;
                if stop {
                    swap_rows(&mut a, cols, t, i);
                    continue 'pivot;
                }
            }
            // the row: the column below the pivot is 0, so only it changes
            loop {
                for j in t + 1..cols {
                    let rem = R::div_rem(&a[t * cols + j], &g).1;
                    ctx.tick(cost)?;
                    let stop = !R::is_zero(&rem);
                    a[t * cols + j] = rem;
                    if stop {
                        swap_cols(&mut a, cols, t, t, j);
                        continue 'pivot;
                    }
                }
                if R::is_one(&g) {
                    break 'pivot g;
                }
                // a row with an entry that g does not divide joins the pivot row
                let mut bad = None;
                for i in t + 1..rows {
                    ctx.tick(cost.saturating_mul(cols - t))?;
                    if a[i * cols + t + 1..(i + 1) * cols].iter().any(|x| !R::is_zero(&R::div_rem(x, &g).1)) {
                        bad = Some(i);
                        break;
                    }
                }
                let Some(i) = bad else { break 'pivot g };
                for j in t + 1..cols {
                    a[t * cols + j] = ring.add(&a[t * cols + j], &a[i * cols + j]);
                }
                ctx.tick(cost.saturating_mul(cols - t))?;
            }
        };
        a[t * cols + t] = R::zero();
        out.push(R::nat(&g));
        done = Some(g);
    }
    Ok(out)
}

fn swap_rows<T>(a: &mut [T], cols: usize, i: usize, k: usize) {
    if i != k {
        for j in 0..cols {
            a.swap(i * cols + j, k * cols + j);
        }
    }
}

fn swap_cols<T>(a: &mut [T], cols: usize, from_row: usize, j: usize, k: usize) {
    if j != k {
        for row in a.chunks_exact_mut(cols).skip(from_row) {
            row.swap(j, k);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Limits;

    /// The gcds of all minors of each size, by expansion: a slow oracle.
    fn by_minors(rows: usize, cols: usize, a: &[i64]) -> (usize, Vec<Nat>) {
        fn det(m: &[Vec<i128>]) -> i128 {
            if m.is_empty() {
                return 1;
            }
            (0..m.len())
                .map(|j| {
                    let minor: Vec<Vec<i128>> =
                        m[1..].iter().map(|r| r.iter().enumerate().filter(|x| x.0 != j).map(|x| *x.1).collect()).collect();
                    m[0][j] * det(&minor) * if j % 2 == 0 { 1 } else { -1 }
                })
                .sum()
        }
        fn gcd(a: i128, b: i128) -> i128 {
            if b == 0 { a.abs() } else { gcd(b, a % b) }
        }
        let (mut last, mut out, mut rank) = (1, vec![], 0);
        for k in 1..=rows.min(cols) {
            let mut g = 0;
            for rs in (0u32..1 << rows).filter(|s| s.count_ones() as usize == k) {
                for cs in (0u32..1 << cols).filter(|s| s.count_ones() as usize == k) {
                    let m: Vec<Vec<i128>> = (0..rows)
                        .filter(|i| rs >> i & 1 == 1)
                        .map(|i| (0..cols).filter(|j| cs >> j & 1 == 1).map(|j| a[i * cols + j] as i128).collect())
                        .collect();
                    g = gcd(g, det(&m));
                }
            }
            if g == 0 {
                break;
            }
            rank = k;
            if g / last > 1 {
                out.push(Nat::from((g / last) as u64));
            }
            last = g;
        }
        (rank, out)
    }

    #[test]
    fn against_minors() {
        let mut s = 88_172_645_463_325_252u64;
        let mut next = |n: u64| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s % n
        };
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        let mut torsion = 0;
        for case in 0..6000u64 {
            let (rows, cols) = (1 + next(4) as usize, 1 + next(4) as usize);
            let size = [2, 3, 7, 13, 1000][case as usize % 5];
            let mut a: Vec<i64> = (0..rows * cols).map(|_| next(2 * size) as i64 - size as i64).collect();
            for i in 0..rows {
                // multiples of small numbers, and dependent rows
                let c = [1, 1, 2, 4, 6, 12][next(6) as usize];
                let k = next(rows as u64) as usize;
                for j in 0..cols {
                    a[i * cols + j] = if next(8) == 0 { 0 } else { a[i * cols + j] * c };
                    if case % 3 == 0 && k != i {
                        a[i * cols + j] = 2 * a[k * cols + j];
                    }
                }
            }
            let want = by_minors(rows, cols, &a);
            torsion += want.1.len();
            ctx.start().unwrap();
            let m = Dense { rows, cols, a };
            assert_eq!(smith(&mut ctx, std::slice::from_ref(&m)).unwrap(), want, "{rows} x {cols}: {:?}", m.a);
            // the big route on the same input, with a modulus over 2^64
            let (r, want) = want;
            let modulus = want.iter().fold(Nat::from(u64::MAX), |m, t| m.mul(t)).mul(&Nat::from(720_720));
            let b: Vec<Nat> = m
                .a
                .iter()
                .map(|&x| {
                    let v = Nat::from(x.unsigned_abs());
                    if x < 0 { modulus.sub(&v) } else { v }
                })
                .collect();
            let got = smith_mod(&mut ctx, &Big(modulus), Dense { rows, cols, a: b }, r).unwrap();
            assert_eq!(got.into_iter().filter(|x| !x.is_one()).collect::<Vec<_>>(), want);
        }
        assert!(torsion > 3000);
    }

    /// Hadamard's bound by hand: half the sum of the rounded-up logarithms of
    /// the largest row sums of squares, or of the columns' if that is less.
    #[test]
    fn hadamard_bounds() {
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        let e = 1i64 << 62;
        for (rows, cols, a, want) in [
            (1, 1, vec![1], 0),
            (1, 1, vec![3], 2),           // 9 <= 2^4
            (1, 1, vec![-4], 2),          // 16 = 2^4
            (2, 2, vec![3, 0, 0, 5], 5),  // 2^4 and 2^5: 9 / 2, up
            (1, 2, vec![1, e], 62),       // the columns are better than the row
            (16, 16, vec![e; 256], 1248), // sums of 2^128, saturated: 16 * 156 / 2
        ] {
            assert_eq!(minor_bits(&mut ctx, &Dense { rows, cols, a }), Ok(want), "{rows} x {cols}");
        }
    }

    #[test]
    fn diagonal_blocks() {
        // The invariant factors of diag(a_1, .., a_n): for each prime the
        // exponents, sorted.
        let primes = [2u64, 3, 5];
        let mut s = 5u64;
        let mut next = |n: u64| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s % n
        };
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        for _ in 0..20_000 {
            let n = next(9) as usize;
            let mut e = [[0u32; 9]; 3];
            for (i, row) in e.iter_mut().enumerate() {
                row[..n].fill_with(|| next(4 - i as u64) as u32);
            }
            let number = |e: &[[u32; 9]; 3], j: usize| (0..3).map(|i| primes[i].pow(e[i][j])).product::<u64>();
            let blocks: Vec<Dense<i64>> = (0..n).map(|j| Dense { rows: 1, cols: 1, a: vec![-(number(&e, j) as i64)] }).collect();
            ctx.start().unwrap();
            let got = smith(&mut ctx, &blocks).unwrap();
            for row in &mut e {
                row[..n].sort();
            }
            let want: Vec<Nat> = (0..n).map(|j| number(&e, j)).filter(|&x| x > 1).map(Nat::from).collect();
            assert_eq!(got, (n, want));
        }
        // beyond a word: coprime factors multiply up
        let odd = [(1i64 << 62) - 57, (1 << 61) - 1, 1 << 62];
        let blocks: Vec<Dense<i64>> = odd.iter().map(|&x| Dense { rows: 1, cols: 1, a: vec![x] }).collect();
        ctx.start().unwrap();
        let product = odd.iter().fold(Nat::from(1), |p, &x| p.mul(&Nat::from(x as u64)));
        assert_eq!(smith(&mut ctx, &blocks).unwrap(), (3, vec![product]));
    }

    #[test]
    fn large_entries_and_large_factors() {
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        let e = 1i64 << 62;
        // diag(2^62, 2^62, 2^62) hidden by nothing; and [[2^62, 1], [-1, 2^62]]
        let m = Dense { rows: 3, cols: 3, a: vec![e, 0, 0, 0, -e, 0, 0, 0, e] };
        let (r, t) = smith(&mut ctx, std::slice::from_ref(&m)).unwrap();
        assert_eq!((r, t), (3, vec![Nat::from(1 << 62); 3]));
        let m = Dense { rows: 2, cols: 2, a: vec![e, 1, -1, e] };
        let (r, t) = smith(&mut ctx, std::slice::from_ref(&m)).unwrap();
        let want = Nat::from(1 << 62).mul(&Nat::from(1 << 62)).add(&Nat::from(1));
        assert_eq!((r, t), (2, vec![want]));
        // rank 1 of full size entries, and a prime of the list as an entry
        let m = Dense { rows: 2, cols: 3, a: vec![e, e, e, -e, -e, -e] };
        assert_eq!(smith(&mut ctx, std::slice::from_ref(&m)).unwrap(), (1, vec![Nat::from(1 << 62)]));
        let p = big_primes(&mut ctx, 1).unwrap()[0];
        let m = Dense { rows: 2, cols: 2, a: vec![p as i64, 0, 0, p as i64] };
        assert_eq!(smith(&mut ctx, std::slice::from_ref(&m)).unwrap(), (2, vec![Nat::from(p); 2]));
        assert_eq!(smith(&mut ctx, &[Dense { rows: 2, cols: 2, a: vec![0; 4] }]).unwrap(), (0, vec![]));
    }
}
