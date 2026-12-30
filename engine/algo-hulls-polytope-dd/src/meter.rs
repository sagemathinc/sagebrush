//! The cancel function behind a counter of work, and the big-integer steps whose cost depends on the length of the numbers.
//! Every loop of the pack reports its work here, so that the question comes after a bounded amount of it (SPEC.md, "Stopping").

use std::cell::Cell;
use std::cmp::Ordering;

use num_integer::Integer;
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::BigInt;

use crate::{Error, Q};

/// Units of work (about one word operation each) between two questions.
const STEP: usize = 1 << 20;
/// Above this many bits a gcd is taken in steps with questions in between.
const LONG: u64 = 1 << 17;
/// Below this many bits a half gcd is done by plain division.
const LEAF: u64 = 1 << 11;

pub struct Meter<'a> {
    cancel: &'a dyn Fn() -> bool,
    work: Cell<usize>,
    long: u64,
}

/// The rows [p, q], [r, s] of a matrix of determinant 1 or -1.
type Mat = [BigInt; 4];

pub fn words(x: &BigInt) -> usize {
    (x.bits() / 64) as usize + 1
}

impl<'a> Meter<'a> {
    pub fn new(cancel: &'a dyn Fn() -> bool) -> Self {
        Meter { cancel, work: Cell::new(0), long: LONG }
    }

    /// Ask now.
    pub fn ask(&self) -> Result<(), Error> {
        self.work.set(0);
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }

    /// Report work that is about to be done; asks when enough has come together.
    #[inline]
    pub fn tick(&self, units: usize) -> Result<(), Error> {
        let w = self.work.get().saturating_add(units);
        self.work.set(w);
        if w > STEP {
            self.ask()
        } else {
            Ok(())
        }
    }

    /// A copy, counted.
    pub fn copy(&self, a: &BigInt) -> Result<BigInt, Error> {
        self.tick(words(a))?;
        Ok(a.clone())
    }

    pub fn copies(&self, r: &[BigInt]) -> Result<Vec<BigInt>, Error> {
        r.iter().map(|x| self.copy(x)).collect()
    }

    /// The order of two numbers; numbers of the same length may have to be read to the end.
    pub fn compare(&self, a: &BigInt, b: &BigInt) -> Result<Ordering, Error> {
        self.tick(if a.bits() == b.bits() { words(a) } else { 1 })?;
        Ok(a.cmp(b))
    }

    pub fn mul(&self, a: &BigInt, b: &BigInt) -> Result<BigInt, Error> {
        self.tick(words(a).saturating_mul(words(b)).saturating_add(8))?;
        Ok(a * b)
    }

    /// The quotient rounded towards zero; b is not 0.
    pub fn div(&self, a: &BigInt, b: &BigInt) -> Result<BigInt, Error> {
        if b.is_one() {
            return self.copy(a);
        }
        let (x, y) = (words(a), words(b));
        self.tick((x.saturating_sub(y) + 1).saturating_mul(y).saturating_add(8))?;
        Ok(a / b)
    }

    pub fn gcd(&self, a: &BigInt, b: &BigInt) -> Result<BigInt, Error> {
        if a.is_one() || b.is_one() {
            return Ok(BigInt::one());
        }
        self.tick(2 * (words(a) + words(b)))?;
        let (mut a, mut b) = (a.abs(), b.abs());
        if a < b {
            std::mem::swap(&mut a, &mut b);
        }
        while b.bits() > self.long {
            // Any unimodular step keeps the gcd. One that does not shorten the pair is not used, and the division
            // makes b smaller in any case, so this ends.
            let m = self.half(&a, &b)?;
            let (x, y, _) = self.apply(m, &a, &b)?;
            if x < a {
                (a, b) = (x, y);
            }
            if !b.is_zero() {
                let r = self.rem(&a, &b)?;
                a = std::mem::replace(&mut b, r);
            }
        }
        if b.is_zero() {
            return Ok(a);
        }
        if a.bits() > self.long {
            let r = self.rem(&a, &b)?;
            a = std::mem::replace(&mut b, r);
        }
        self.tick(words(&a).saturating_mul(8 * words(&b)).saturating_add(64))?;
        Ok(a.gcd(&b))
    }

    fn rem(&self, a: &BigInt, b: &BigInt) -> Result<BigInt, Error> {
        let q = self.div(a, b)?;
        Ok(a - self.mul(&q, b)?)
    }

    /// (x, y) = m (a, b), brought to x >= y >= 0 by changing m.
    fn apply(&self, m: Mat, a: &BigInt, b: &BigInt) -> Result<(BigInt, BigInt, Mat), Error> {
        let [mut p, mut q, mut r, mut s] = m;
        let mut x = self.mul(&p, a)? + self.mul(&q, b)?;
        let mut y = self.mul(&r, a)? + self.mul(&s, b)?;
        if x.is_negative() {
            (x, p, q) = (-x, -p, -q);
        }
        if y.is_negative() {
            (y, r, s) = (-y, -r, -s);
        }
        if x < y {
            std::mem::swap(&mut x, &mut y);
            (p, q, r, s) = (r, s, p, q);
        }
        Ok((x, y, [p, q, r, s]))
    }

    /// For a >= b >= 0 a unimodular matrix that usually takes both to about half the length. It is found from the
    /// leading bits alone (a recursive half gcd); how well it shortens is not relied upon.
    fn half(&self, a: &BigInt, b: &BigInt) -> Result<Mat, Error> {
        let one = || [BigInt::one(), BigInt::zero(), BigInt::zero(), BigInt::one()];
        let k = a.bits() / 2;
        if b.bits() <= k + 1 {
            return Ok(one());
        }
        if a.bits() <= LEAF {
            self.tick(1 << 17)?;
            let (mut a, mut b, mut m) = (a.clone(), b.clone(), one());
            while b.bits() > k + 1 {
                (a, b, m) = divide(&a, &b, m);
            }
            return Ok(m);
        }
        self.tick(2 * words(a))?;
        let m = self.half(&(a >> (k as usize)), &(b >> (k as usize)))?;
        let (x, y, m) = self.apply(m, a, b)?;
        if y.bits() <= k + 1 {
            return Ok(m);
        }
        self.tick(words(&x).saturating_mul(8))?;
        let q = self.div(&x, &y)?;
        let z = &x - self.mul(&q, &y)?;
        let [p, u, r, s] = m;
        let m = [r.clone(), s.clone(), p - self.mul(&q, &r)?, u - self.mul(&q, &s)?];
        let (x, y) = (y, z);
        if y.bits() <= k + 1 || x.bits() >= 2 * k {
            return Ok(m);
        }
        let l = (2 * k - x.bits()) as usize;
        let [e, f, g, h] = self.half(&(&x >> l), &(&y >> l))?;
        let [p, u, r, s] = m;
        Ok([
            self.mul(&e, &p)? + self.mul(&f, &r)?,
            self.mul(&e, &u)? + self.mul(&f, &s)?,
            self.mul(&g, &p)? + self.mul(&h, &r)?,
            self.mul(&g, &u)? + self.mul(&h, &s)?,
        ])
    }

    /// A positive common multiple; a, b are not 0.
    pub fn lcm(&self, a: &BigInt, b: &BigInt) -> Result<BigInt, Error> {
        self.tick(2 * (words(a) + words(b)))?;
        let (a, b) = (a.abs(), b.abs());
        if b.is_one() || a == b {
            return Ok(a);
        }
        if a.is_one() {
            return Ok(b);
        }
        let g = self.gcd(&a, &b)?;
        self.mul(&a, &self.div(&b, &g)?)
    }

    /// The gcd of the entries; 0 if all are 0.
    pub fn content(&self, r: &[BigInt]) -> Result<BigInt, Error> {
        let mut g = BigInt::zero();
        for x in r {
            if !x.is_zero() {
                g = if g.is_zero() { self.copy(x)?.abs() } else { self.gcd(&g, x)? };
                if g.is_one() {
                    break;
                }
            }
        }
        Ok(g)
    }

    /// n / d in lowest terms with a positive denominator; d is not 0.
    pub fn ratio(&self, n: &BigInt, d: &BigInt) -> Result<Q, Error> {
        if n.is_zero() {
            return Ok(Q::zero());
        }
        if d.is_one() {
            return Ok(Q::from_integer(self.copy(n)?));
        }
        let mut g = self.gcd(n, d)?;
        if d.is_negative() {
            g = -g;
        }
        Ok(Q::new_raw(self.div(n, &g)?, self.div(d, &g)?))
    }

    /// `front` and r, times the least common multiple of the denominators.
    pub fn integral(&self, front: Option<u32>, r: &[Q]) -> Result<Vec<BigInt>, Error> {
        let mut l = BigInt::one();
        for x in r {
            l = self.lcm(&l, x.denom())?;
        }
        let mut out = Vec::with_capacity(r.len() + 1);
        if let Some(f) = front {
            out.push(self.mul(&l, &BigInt::from(f))?);
        }
        for x in r {
            let f = self.div(&l, x.denom())?;
            out.push(if f.is_one() { self.copy(x.numer())? } else { self.mul(x.numer(), &f)? });
        }
        self.tick(8 * out.len())?;
        Ok(out)
    }

    /// 0..n in stable increasing order (merge sort; the comparison can fail).
    pub fn sorted(&self, n: usize, cmp: &dyn Fn(usize, usize) -> Result<Ordering, Error>) -> Result<Vec<usize>, Error> {
        let mut a: Vec<usize> = (0..n).collect();
        let mut len = 1;
        while len < n {
            let mut out = Vec::with_capacity(n);
            for run in a.chunks(2 * len) {
                let (x, y) = run.split_at(len.min(run.len()));
                let (mut i, mut j) = (0, 0);
                while i < x.len() && j < y.len() {
                    self.tick(32)?;
                    if cmp(x[i], y[j])? == Ordering::Greater {
                        out.push(y[j]);
                        j += 1;
                    } else {
                        out.push(x[i]);
                        i += 1;
                    }
                }
                out.extend_from_slice(&x[i..]);
                out.extend_from_slice(&y[j..]);
            }
            a = out;
            len *= 2;
        }
        Ok(a)
    }
}

/// One division step on the pair and on the matrix.
fn divide(a: &BigInt, b: &BigInt, m: Mat) -> (BigInt, BigInt, Mat) {
    let q = a / b;
    let [p, u, r, s] = m;
    let (x, y) = (p - &q * &r, u - &q * &s);
    (b.clone(), a - &q * b, [r, s, x, y])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn number(bits: usize, seed: &mut u64) -> BigInt {
        let mut x = BigInt::one();
        for _ in 0..bits / 32 {
            *seed += 1;
            let mut h = std::collections::hash_map::DefaultHasher::new();
            std::hash::Hasher::write_u64(&mut h, *seed);
            x = (x << 32usize) + BigInt::from(std::hash::Hasher::finish(&h) >> 32);
        }
        x
    }

    /// The gcd in steps against the engine's.
    #[test]
    fn long_gcd() {
        let no = || false;
        let m = Meter { cancel: &no, work: Cell::new(0), long: 100 };
        let mut s = 0;
        for t in 0..300usize {
            let (a, b, c) = (number(t * 37 % 9000, &mut s), number(t * 101 % 9000, &mut s), number(t * 7 % 3000, &mut s));
            for (x, y) in [
                (&a * &c, -(&b * &c)),
                (a.clone(), &a * &b),
                (&a * &c + 1, &a * &c),
                (BigInt::one() << (40 * t), (BigInt::one() << (30 * t)) - 1),
                (a.clone(), a.clone()),
                (BigInt::zero(), b.clone()),
            ] {
                assert_eq!(m.gcd(&x, &y).unwrap(), x.gcd(&y), "{x} {y}");
                assert_eq!(m.gcd(&y, &x).unwrap(), x.gcd(&y));
            }
        }
        // consecutive Fibonacci numbers: every quotient is 1
        let (mut x, mut y) = (BigInt::one(), BigInt::one());
        for _ in 0..20_000 {
            (x, y) = (&x + &y, x);
        }
        assert!(m.gcd(&(&x * 6), &(&y * 6)).unwrap() == BigInt::from(6));
    }

    /// One gcd of long numbers asks many times, and can be stopped at each question.
    #[test]
    fn long_gcd_asks() {
        let mut s = 1 << 30;
        let (a, b) = (number(400_000, &mut s), number(400_000, &mut s));
        let n = Cell::new(0);
        let count = || {
            n.set(n.get() + 1);
            n.get() > 20
        };
        assert_eq!(Meter::new(&count).gcd(&a, &b), Err(Error::Cancelled));
        assert_eq!(n.get(), 21);
    }

    #[test]
    fn merge_sort() {
        let no = || false;
        let m = Meter::new(&no);
        for n in 0..200usize {
            let key: Vec<usize> = (0..n).map(|i| i * 7919 % 31).collect();
            let mut want: Vec<usize> = (0..n).collect();
            want.sort_by_key(|&i| key[i]);
            assert_eq!(m.sorted(n, &|a, b| Ok(key[a].cmp(&key[b]))).unwrap(), want);
        }
    }
}
