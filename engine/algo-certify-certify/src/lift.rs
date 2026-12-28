//! Exact solution of M w = b over Q for an integer matrix M: Dixon's p-adic lifting with a sparse LU modulo p, and
//! rational reconstruction with a common denominator. Every solution is multiplied back before it is returned.

use crate::lu::Lu;
use crate::num::{words, Ctl, Error, Tick};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::nmod::{Modulus, Primes};
use sagebrush_bigint::{add_mul_assign, rem_u64, square, BigInt};

/// A sparse integer matrix by rows.
pub(crate) struct Csr {
    pub ptr: Vec<usize>,
    pub idx: Vec<u32>,
    pub val: Vec<BigInt>,
    /// The values as words, when a residual then fits in i128.
    small: Option<Vec<i64>>,
}

impl Csr {
    pub fn new(ptr: Vec<usize>, idx: Vec<u32>, val: Vec<BigInt>) -> Csr {
        let bits = val.iter().map(|v| v.bits()).max().unwrap_or(0);
        let longest = ptr.windows(2).map(|w| w[1] - w[0]).max().unwrap_or(0) as u64;
        // |sum of a row| <= longest 2^bits 2^62 < 2^125
        let fits = bits <= 62 && bits + 62 + (64 - longest.leading_zeros() as u64) <= 125;
        let small = if fits { val.iter().map(|v| v.to_i64()).collect() } else { None };
        Csr { ptr, idx, val, small }
    }
    pub fn order(&self) -> usize {
        self.ptr.len() - 1
    }
    fn row(&self, i: usize) -> std::ops::Range<usize> {
        self.ptr[i]..self.ptr[i + 1]
    }
    /// The transpose; `order` is the number of columns.
    pub fn transpose(&self, order: usize) -> Csr {
        let mut ptr = vec![0usize; order + 1];
        for &j in &self.idx {
            ptr[j as usize + 1] += 1;
        }
        for j in 0..order {
            ptr[j + 1] += ptr[j];
        }
        let mut next = ptr.clone();
        let mut from = vec![(0u32, 0usize); self.idx.len()];
        for i in 0..self.order() {
            for k in self.row(i) {
                let t = &mut next[self.idx[k] as usize];
                from[*t] = (i as u32, k);
                *t += 1;
            }
        }
        let idx = from.iter().map(|f| f.0).collect();
        let val = from.iter().map(|f| self.val[f.1].clone()).collect();
        Csr::new(ptr, idx, val)
    }
    fn residues(&self, p: &Modulus, ctl: &Ctl) -> Result<Vec<Vec<(u32, u64)>>, Error> {
        let mut tick = Tick::new(ctl);
        let mut rows = Vec::with_capacity(self.order());
        for i in 0..self.order() {
            let mut r = Vec::with_capacity(self.row(i).len());
            for k in self.row(i) {
                tick.add(words(&self.val[k]))?;
                let v = rem_u64(&self.val[k], p.n);
                if v != 0 {
                    r.push((self.idx[k], v));
                }
            }
            rows.push(r);
        }
        Ok(rows)
    }
    /// The part on these rows and columns, renumbered in the order given.
    fn part(&self, rows: &[u32], cols: &[u32], order: usize) -> Csr {
        let mut at = vec![u32::MAX; order];
        for (t, &j) in cols.iter().enumerate() {
            at[j as usize] = t as u32;
        }
        let (mut ptr, mut idx, mut val) = (vec![0], vec![], vec![]);
        for &i in rows {
            for k in self.row(i as usize) {
                let j = at[self.idx[k] as usize];
                if j != u32::MAX {
                    idx.push(j);
                    val.push(self.val[k].clone());
                }
            }
            ptr.push(idx.len());
        }
        Csr::new(ptr, idx, val)
    }
    /// Bits of an upper bound of the product of the rows' 2-norms (zero rows left out).
    fn norm_bits(&self, ctl: &Ctl) -> Result<u64, Error> {
        // a row's squared norm is below 2^bits
        let mut tick = Tick::new(ctl);
        let mut s = 0;
        for i in 0..self.order() {
            s += norm2_bits(&self.val[self.row(i)], &mut tick)?;
        }
        Ok(s / 2 + 1)
    }
    /// (M x)_i.
    fn times(&self, i: usize, x: &[BigInt], tick: &mut Tick) -> Result<BigInt, Error> {
        let mut s = BigInt::zero();
        for k in self.row(i) {
            let v = &x[self.idx[k] as usize];
            tick.pair(&self.val[k], v)?;
            add_mul_assign(&mut s, &self.val[k], v);
        }
        Ok(s)
    }
}

/// Bits of the squared 2-norm.
fn norm2_bits(v: &[BigInt], tick: &mut Tick) -> Result<u64, Error> {
    let mut s = BigInt::zero();
    for x in v {
        tick.pair(x, x)?;
        s += square(x);
    }
    Ok(s.bits())
}

/// A square integer matrix, regular, ready for solves with it and with its transpose.
pub(crate) struct Regular {
    m: Csr,
    t: Csr,
    lu: Lu,
    p: Modulus,
    /// Bits of the row and of the column product of norms.
    row_bits: u64,
    col_bits: u64,
}

pub(crate) enum Factored {
    Regular(Box<Regular>),
    Singular {
        /// v != 0 with M v = 0.
        null: Vec<BigInt>,
        /// The rows and columns of a regular block. Its order is the rank of M modulo the prime, which may be below rank M.
        rows: Vec<u32>,
        cols: Vec<u32>,
    },
}

fn factor_mod(m: &Csr, p: Modulus, ctl: &Ctl) -> Result<Lu, Error> {
    Lu::new(p, m.order(), m.residues(&p, ctl)?, ctl)
}

fn regular(m: Csr, lu: Lu, p: Modulus, ctl: &Ctl) -> Result<Regular, Error> {
    let t = m.transpose(m.order());
    let (row_bits, col_bits) = (m.norm_bits(ctl)?, t.norm_bits(ctl)?);
    Ok(Regular { m, t, lu, p, row_bits, col_bits })
}

/// Decide whether M is regular, with the proof: a factorisation modulo a prime, or a vector of its kernel.
pub(crate) fn factor(m: Csr, ctl: &Ctl) -> Result<Factored, Error> {
    let k = m.order();
    for q in Primes::below(1 << 62) {
        ctl.check()?;
        let p = Modulus::new(q);
        let lu = factor_mod(&m, p, ctl)?;
        if lu.rank() == k {
            return Ok(Factored::Regular(Box::new(regular(m, lu, p, ctl)?)));
        }
        // a column without pivot, by the pivot columns on the pivot rows
        let (rows, cols) = lu.pivots();
        drop(lu);
        let mut piv = vec![false; k];
        for &j in &cols {
            piv[j as usize] = true;
        }
        let j = piv.iter().position(|&b| !b).ok_or(Error::Internal("rank"))?;
        let mut null = vec![BigInt::zero(); k];
        if cols.is_empty() {
            null[j] = BigInt::one();
        } else {
            let sub = m.part(&rows, &cols, k);
            let rhs: Vec<BigInt> = rows
                .iter()
                .map(|&i| m.row(i as usize).find(|&e| m.idx[e] as usize == j).map_or_else(BigInt::zero, |e| -&m.val[e]))
                .collect();
            let lu = factor_mod(&sub, p, ctl)?;
            if lu.rank() != cols.len() {
                return Err(Error::Internal("pivot block"));
            }
            let (num, den) = regular(sub, lu, p, ctl)?.solve(&rhs, false, ctl)?;
            for (&c, v) in cols.iter().zip(num) {
                null[c as usize] = v;
            }
            null[j] = den;
        }
        let mut tick = Tick::new(ctl);
        let mut zero = true;
        for i in 0..k {
            if !m.times(i, &null, &mut tick)?.is_zero() {
                zero = false;
                break;
            }
        }
        if zero {
            return Ok(Factored::Singular { null, rows, cols });
        }
        // the rank modulo p is too small: the next prime
    }
    Err(Error::Internal("no prime"))
}

enum Residual {
    Big(Vec<BigInt>),
    Small(Vec<i128>),
}

impl Regular {
    /// (N, d) with d > 0 and M N = d b, or M'N = d b.
    pub fn solve(&self, b: &[BigInt], transposed: bool, ctl: &Ctl) -> Result<(Vec<BigInt>, BigInt), Error> {
        let (a, col_bits) = if transposed { (&self.t, self.row_bits) } else { (&self.m, self.col_bits) };
        let k = a.order();
        if b.iter().all(|x| x.is_zero()) {
            return Ok((vec![BigInt::zero(); k], BigInt::one()));
        }
        // Hadamard: d < 2^h; Cramer: the numerators are below 2^(h + skew)
        let (h, skew) = (col_bits, norm2_bits(b, &mut Tick::new(ctl))? / 2 + 1);
        let pbits = 61; // p > 2^61
        let last = usize::try_from((2 * h + skew + 2) / pbits + 1).map_err(|_| Error::TooLarge("lifting steps"))?;
        let p = &self.p;
        let pinv = {
            // 1/p modulo 2^128, by Newton's iteration
            let q = p.n as u128;
            (0..7).fold(1u128, |x, _| x.wrapping_mul(2u128.wrapping_sub(q.wrapping_mul(x))))
        };
        let bp = BigInt::from(p.n);
        let mut r = Residual::Big(b.to_vec());
        let mut digits: Vec<Vec<u64>> = vec![];
        let mut powers = vec![bp.clone()];
        let mut first = 0usize;
        let mut next = 1usize;
        let mut tick = Tick::new(ctl);
        for step in 1..=last {
            ctl.check()?;
            ctl.admit(k.saturating_mul(step), 64, "p-adic digits")?;
            if let (Residual::Big(v), true) = (&r, a.small.is_some()) {
                if v.iter().all(|x| x.bits() <= 125) {
                    r = Residual::Small(v.iter().map(|x| x.to_i128().unwrap_or(0)).collect());
                }
            }
            let rp = match &r {
                Residual::Small(v) => v
                    .iter()
                    .map(|&x| {
                        let t = p.reduce_u128(x.unsigned_abs());
                        if x < 0 {
                            p.neg(t)
                        } else {
                            t
                        }
                    })
                    .collect(),
                Residual::Big(v) => v.iter().map(|x| rem_u64(x, p.n)).collect(),
            };
            tick.add(self.lu.work())?;
            let d = if transposed { self.lu.solve_t(rp) } else { self.lu.solve(rp) };
            match (&mut r, &a.small) {
                (Residual::Small(v), Some(val)) => {
                    for (i, x) in v.iter_mut().enumerate() {
                        let mut s = 0i128;
                        for e in a.row(i) {
                            s += val[e] as i128 * d[a.idx[e] as usize] as i128;
                        }
                        // the difference is a multiple of p, and below 2^127
                        *x = ((*x - s) as u128).wrapping_mul(pinv) as i128;
                    }
                    tick.add(a.idx.len())?;
                }
                (Residual::Big(v), _) => {
                    for (i, x) in v.iter_mut().enumerate() {
                        let mut s = std::mem::take(x);
                        for e in a.row(i) {
                            tick.add(words(&a.val[e]))?;
                            sub_mul_word(&mut s, &a.val[e], d[a.idx[e] as usize]);
                        }
                        tick.add(words(&s))?;
                        *x = s / &bp;
                    }
                }
                _ => return Err(Error::Internal("residual")),
            }
            digits.push(d);
            if step == next || step == last {
                next = step + (step / 2).max(1);
                // the bound 2^dbits for d; in the last step the one that is proved
                let total = pbits * step as u64;
                if step < last && total < skew {
                    continue;
                }
                let dbits = if step == last { h } else { (total - skew) / 2 };
                for short in [true, false] {
                    match reconstruct(&digits, &mut powers, &mut first, dbits, short, ctl)? {
                        // The short try can fail on a component it took wrongly. Before the last step that is left to the next
                        // step; in the last one the full try, which is the one with a proof, must follow.
                        None if step < last => break,
                        None => {}
                        Some(x) if check(a, &x.0, &x.1, b, ctl)? => return Ok(x),
                        _ => {}
                    }
                }
            }
        }
        Err(Error::Internal("lifting ended without a solution"))
    }
}

fn sub_mul_word(s: &mut BigInt, a: &BigInt, w: u64) {
    if w != 0 {
        sagebrush_bigint::sub_mul_assign(s, a, &BigInt::from(w));
    }
}

/// M N = d b, exactly.
fn check(a: &Csr, n: &[BigInt], d: &BigInt, b: &[BigInt], ctl: &Ctl) -> Result<bool, Error> {
    let mut tick = Tick::new(ctl);
    for (i, bi) in b.iter().enumerate() {
        tick.pair(bi, d)?;
        if a.times(i, n, &mut tick)? != bi * d {
            return Ok(false);
        }
    }
    Ok(true)
}

/// p^e from the table of p^(2^i), which grows as needed.
fn power(powers: &mut Vec<BigInt>, e: usize) -> BigInt {
    let mut r = BigInt::one();
    let mut i = 0;
    while e >> i != 0 {
        if i == powers.len() {
            powers.push(square(&powers[i - 1]));
        }
        if e >> i & 1 == 1 {
            r = &r * &powers[i];
        }
        i += 1;
    }
    r
}

/// The sum of digits[s][j] p^s over s. `powers` has p^(2^i) up to the number of digits.
fn assemble(digits: &[Vec<u64>], j: usize, powers: &[BigInt]) -> BigInt {
    const LEAF: usize = 5; // Horner's rule on 2^LEAF digits at a time, on words
    let p = digits_modulus(powers);
    let mut limbs: Vec<u64> = Vec::with_capacity(1 << LEAF);
    let mut v: Vec<BigInt> = digits
        .chunks(1 << LEAF)
        .map(|c| {
            limbs.clear();
            for d in c.iter().rev() {
                let mut carry = d[j] as u128;
                for x in limbs.iter_mut() {
                    carry += *x as u128 * p;
                    *x = carry as u64;
                    carry >>= 64;
                }
                if carry != 0 {
                    limbs.push(carry as u64);
                }
            }
            sagebrush_bigint::from_limbs(false, &limbs)
        })
        .collect();
    let mut i = LEAF;
    while v.len() > 1 {
        v = v
            .chunks_mut(2)
            .map(|c| match c {
                [a, b] => {
                    let mut s = std::mem::take(a);
                    add_mul_assign(&mut s, b, &powers[i]);
                    s
                }
                _ => std::mem::take(&mut c[0]),
            })
            .collect();
        i += 1;
    }
    v.pop().unwrap_or_else(BigInt::zero)
}

fn digits_modulus(powers: &[BigInt]) -> u128 {
    powers[0].to_u64().unwrap_or(0) as u128
}

/// Numerators and one denominator d with N = d x modulo p^s, d <= 2^dbits and 2 |N_i| 2^dbits < p^s, if there are any.
/// `first` is the component to begin with: the one that failed last time. With `short`, a numerator over the current d is
/// first sought modulo a smaller power of p, and taken if it is 40 bits shorter than that power. This can be wrong
/// (the caller multiplies back, and asks again without `short`), but nearly always saves half the length.
fn reconstruct(digits: &[Vec<u64>], powers: &mut Vec<BigInt>, first: &mut usize, dbits: u64, short: bool, ctl: &Ctl) -> Result<Option<(Vec<BigInt>, BigInt)>, Error> {
    let k = digits[0].len();
    let m = power(powers, digits.len());
    let dmax = BigInt::one() << usize::try_from(dbits).map_err(|_| Error::TooLarge("lifting steps"))?;
    let bound = (&m - BigInt::one()) / (&dmax + &dmax); // 2 bound dmax < m
    let mut den = BigInt::one();
    let mut got: Vec<Option<(BigInt, BigInt)>> = vec![None; k];
    let mut tick = Tick::new(ctl);
    let sym = |x: BigInt, m: &BigInt| {
        let x = x.mod_floor(m);
        if &x + &x > *m {
            x - m
        } else {
            x
        }
    };
    // the short modulus, its exponent, and how much longer than d the numerators were
    let (mut ms, mut es, mut extra) = (BigInt::one(), 0usize, 0u64);
    let start = *first;
    for j in (start..k).chain(0..start) {
        tick.add(digits.len() * 4)?;
        if short {
            let want = ((den.bits() + extra + 64) / 61 + 1) as usize;
            if es < want {
                es = want + want / 16;
                ms = if es < digits.len() { power(powers, es) } else { BigInt::one() };
            }
            if es < digits.len() {
                let v = sym(assemble(&digits[..es], j, powers) * &den, &ms);
                if v.bits() + 40 < ms.bits() {
                    extra = extra.max((v.bits() + 1).saturating_sub(den.bits()));
                    got[j] = Some((v, den.clone()));
                    continue;
                }
            }
        }
        let mut v = sym(assemble(digits, j, powers) * &den, &m);
        if v.abs() > bound {
            ctl.check()?;
            let Some((a, b)) = ratrecon(&v, &m, &bound, &(&dmax / &den), &mut tick)? else {
                *first = j;
                return Ok(None);
            };
            den *= b;
            v = a;
        }
        extra = extra.max((v.bits() + 1).saturating_sub(den.bits()));
        got[j] = Some((v, den.clone()));
    }
    let mut num = Vec::with_capacity(k);
    for (j, g) in got.into_iter().enumerate() {
        let (v, d) = g.ok_or(Error::Internal("reconstruction"))?;
        // a comparison, or a division and a product
        tick.add(if d == den { words(&d) } else { words(&den).saturating_mul(words(&d) + words(&v)) })?;
        let v = if d == den { v } else { v * (&den / d) };
        if v.abs() > bound {
            *first = j;
            return Ok(None);
        }
        num.push(v);
    }
    Ok(Some((num, den)))
}

/// (a, b) with a = b u modulo m, |a| <= nb, 0 < b <= db, gcd(a, b) = 1; unique when 2 nb db < m.
fn ratrecon(u: &BigInt, m: &BigInt, nb: &BigInt, db: &BigInt, tick: &mut Tick) -> Result<Option<(BigInt, BigInt)>, Error> {
    let (mut r0, mut r1) = (m.clone(), u.mod_floor(m));
    let (mut t0, mut t1) = (BigInt::zero(), BigInt::one());
    while &r1 > nb {
        tick.add(4 * (words(&r1) + words(&t1)))?;
        let (q, r) = r0.div_rem(&r1);
        r0 = std::mem::replace(&mut r1, r);
        sagebrush_bigint::sub_mul_assign(&mut t0, &q, &t1);
        std::mem::swap(&mut t0, &mut t1);
        if &t1.abs() > db {
            return Ok(None);
        }
    }
    if t1.is_zero() || &t1.abs() > db {
        return Ok(None);
    }
    let (a, b) = if t1.is_negative() { (-r1, -t1) } else { (r1, t1) };
    Ok(a.gcd(&b).is_one().then_some((a, b)))
}
