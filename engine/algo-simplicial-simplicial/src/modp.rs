//! Arithmetic modulo a word prime, and dense elimination.

use crate::{Ctx, Result};

/// Z/n for odd n (Montgomery form with R = 2^64), or for n = 2 (plain).
#[derive(Clone, Copy)]
pub(crate) struct Field {
    n: u64,
    ninv: u64, // n * ninv = 1 mod 2^64
    r2: u64,   // R^2 mod n
    pub one: u64,
}

impl Field {
    /// n is 2 or odd and at least 3.  (A field when n is prime.)
    pub fn new(n: u64) -> Field {
        if n == 2 {
            return Field { n, ninv: 0, r2: 1, one: 1 };
        }
        // each step doubles the number of correct low bits, from 3
        let mut ninv = n;
        for _ in 0..5 {
            ninv = ninv.wrapping_mul(2u64.wrapping_sub(n.wrapping_mul(ninv)));
        }
        let one = ((1u128 << 64) % n as u128) as u64;
        let r2 = (one as u128 * one as u128 % n as u128) as u64;
        Field { n, ninv, r2, one }
    }

    #[inline(always)]
    pub fn mul(&self, a: u64, b: u64) -> u64 {
        if self.n == 2 {
            return a & b;
        }
        let t = a as u128 * b as u128;
        let m = (t as u64).wrapping_mul(self.ninv);
        let q = ((m as u128 * self.n as u128) >> 64) as u64;
        self.sub((t >> 64) as u64, q)
    }

    #[inline(always)]
    pub fn sub(&self, a: u64, b: u64) -> u64 {
        let (d, borrow) = a.overflowing_sub(b);
        if borrow {
            d.wrapping_add(self.n)
        } else {
            d
        }
    }

    pub fn int(&self, x: i64) -> u64 {
        let r = self.mul(x.unsigned_abs() % self.n, self.r2);
        if x < 0 {
            self.sub(0, r)
        } else {
            r
        }
    }

    pub fn nat(&self, x: u64) -> u64 {
        self.mul(x % self.n, self.r2)
    }

    /// The residue in [0, n).
    pub fn value(&self, a: u64) -> u64 {
        self.mul(a, 1)
    }

    pub fn pow(&self, mut a: u64, mut e: u64) -> u64 {
        let mut r = self.one;
        while e > 0 {
            if e & 1 == 1 {
                r = self.mul(r, a);
            }
            a = self.mul(a, a);
            e >>= 1;
        }
        r
    }

    /// 1/a for a != 0, n prime.
    pub fn inv(&self, a: u64) -> u64 {
        self.pow(a, self.n - 2)
    }
}

/// Whether n is prime: strong pseudoprime tests to the first twelve prime
/// bases, a proof below 3.18 * 10^23 (Sorenson and Webster).
pub fn is_prime(n: u64) -> bool {
    const BASES: [u64; 12] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
    if n < 2 {
        return false;
    }
    for p in BASES {
        if n.is_multiple_of(p) {
            return n == p;
        }
    }
    let f = Field::new(n);
    let minus = f.sub(0, f.one);
    let s = (n - 1).trailing_zeros();
    BASES.iter().all(|&b| {
        let mut x = f.pow(f.nat(b), (n - 1) >> s);
        if x == f.one || x == minus {
            return true;
        }
        for _ in 1..s {
            x = f.mul(x, x);
            if x == minus {
                return true;
            }
        }
        false
    })
}

/// The `count` largest primes below 2^62, all above 2^61.
pub(crate) fn big_primes(ctx: &mut Ctx, count: usize) -> Result<Vec<u64>> {
    let mut out = ctx.vec(count)?;
    let mut n = (1u64 << 62) - 1;
    while out.len() < count {
        if n < 1 << 61 {
            return Err(crate::Error::TooLarge);
        }
        if is_prime(n) {
            out.push(n);
        }
        n -= 2;
        ctx.tick(256)?;
    }
    Ok(out)
}

/// A dense matrix, by rows.
pub(crate) struct Dense<T> {
    pub rows: usize,
    pub cols: usize,
    pub a: Vec<T>,
}

/// What an elimination finds: the pivot rows and columns (a nonzero minor of
/// maximal size) and, for a nonsingular square matrix, its determinant.
pub(crate) struct Echelon {
    pub rows: Vec<usize>,
    pub cols: Vec<usize>,
    pub det: u64,
}

/// Gaussian elimination modulo the prime of f.
pub(crate) fn echelon(ctx: &mut Ctx, f: &Field, m: &Dense<i64>) -> Result<Echelon> {
    let n = m.cols;
    let rank_max = m.rows.min(n);
    let mut order: Vec<usize> = ctx.vec(m.rows)?;
    ctx.fill(&mut order, 1, 0..m.rows)?;
    let mut cols = ctx.vec(rank_max)?;
    let mark = ctx.used;
    let mut a: Vec<u64> = ctx.vec(m.a.len())?;
    for &x in &m.a {
        a.push(f.int(x));
        ctx.tick(4)?;
    }
    let mut det = f.one;
    for c in 0..n {
        let t = cols.len();
        if t == m.rows {
            break;
        }
        ctx.tick(m.rows - t)?;
        let Some(i) = (t..m.rows).find(|&i| a[i * n + c] != 0) else { continue };
        if i != t {
            for j in c..n {
                a.swap(t * n + j, i * n + j);
            }
            order.swap(t, i);
            det = f.sub(0, det);
        }
        let (above, below) = a.split_at_mut((t + 1) * n);
        let pivot = &above[t * n + c..];
        det = f.mul(det, pivot[0]);
        let inv = f.inv(pivot[0]);
        for row in below.chunks_exact_mut(n) {
            if row[c] != 0 {
                let q = f.mul(row[c], inv);
                for (x, y) in row[c..].chunks_mut(1 << 12).zip(pivot.chunks(1 << 12)) {
                    for (x, &y) in x.iter_mut().zip(y) {
                        *x = f.sub(*x, f.mul(q, y));
                    }
                    ctx.tick(x.len())?;
                }
            }
        }
        cols.push(c);
    }
    drop(a);
    ctx.reset(mark);
    order.truncate(cols.len());
    if cols.len() < rank_max || m.rows != n {
        det = 0;
    }
    Ok(Echelon { rows: order, cols, det: f.value(det) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn field_arithmetic() {
        for n in [2u64, 3, 5, 7, 65_537, (1 << 61) - 1, u64::MAX - 58] {
            let f = Field::new(n);
            let xs = [0, 1, 2, 3, n / 2, n - 1, n.wrapping_mul(7) / 3];
            for x in xs {
                assert_eq!(f.value(f.nat(x)), x % n);
                for y in xs {
                    let (a, b) = (f.nat(x), f.nat(y));
                    let want = (x % n) as u128 * (y % n) as u128 % n as u128;
                    assert_eq!(f.value(f.mul(a, b)) as u128, want);
                    let want = ((x % n) as u128 + n as u128 - (y % n) as u128) % n as u128;
                    assert_eq!(f.value(f.sub(a, b)) as u128, want);
                }
                if x % n != 0 && is_prime(n) {
                    assert_eq!(f.value(f.mul(f.nat(x), f.inv(f.nat(x)))), 1);
                }
            }
            assert_eq!(f.value(f.int(i64::MIN)) as i128, (i64::MIN as i128).rem_euclid(n as i128));
        }
    }

    /// Pivots and determinants by hand, modulo 101.
    #[test]
    fn elimination() {
        let mut no = || false;
        let mut ctx = Ctx::new(crate::Limits::default(), &mut no);
        let f = Field::new(101);
        for (rows, cols, a, want) in [
            (2, 2, vec![0, 1, 1, 0], (vec![1, 0], vec![0, 1], 100)),
            (2, 2, vec![2, 3, 5, 4], (vec![0, 1], vec![0, 1], 94)), // 8 - 15 = -7
            (3, 3, vec![0, 2, 0, 0, 0, 3, 5, 0, 0], (vec![2, 0, 1], vec![0, 1, 2], 30)),
            (2, 3, vec![0, 1, 2, 0, 2, 4], (vec![0], vec![1], 0)),
            (1, 2, vec![0, 7], (vec![0], vec![1], 0)),
        ] {
            let e = echelon(&mut ctx, &f, &Dense { rows, cols, a }).unwrap();
            assert_eq!((e.rows, e.cols, e.det), want);
        }
    }

    #[test]
    fn primes() {
        let sieve = |n: u64| n > 1 && (2..n).take_while(|d| d * d <= n).all(|d| !n.is_multiple_of(d));
        for n in 0..5000 {
            assert_eq!(is_prime(n), sieve(n), "{n}");
        }
        // strong pseudoprimes to the first 1, 2, 3, 4 bases; squares; extremes
        for n in [2047, 1_373_653, 25_326_001, 3_215_031_751, 4_294_967_291 * 4_294_967_291, u64::MAX, 1 << 63] {
            assert!(!is_prime(n), "{n}");
        }
        for n in [(1 << 61) - 1, u64::MAX - 58, 4_294_967_291] {
            assert!(is_prime(n), "{n}");
        }
        // the largest below 2^62 (check/fixed.py)
        let mut no = || false;
        let mut ctx = Ctx::new(crate::Limits::default(), &mut no);
        assert_eq!(big_primes(&mut ctx, 4).unwrap(), [57, 87, 117, 143].map(|d| (1 << 62) - d));
    }
}
