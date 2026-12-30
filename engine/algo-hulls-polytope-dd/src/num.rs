//! Homogeneous integer vectors: machine words while the entries are small and there are at most 13 of them, big integers otherwise.

use std::borrow::Cow;
use std::cmp::Ordering;

use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

use crate::meter::Meter;
use crate::Error;

/// The longest vector kept in machine words (dimension 12); longer ones are always `Row::B`.
pub const MAXN: usize = 13;
/// Entries of a small row are at most this in absolute value, so 13 products of two of them stay below 2^126.
const SMALL: u128 = 1 << 61;

/// No `Clone`: a copy of long numbers is work and has to be reported (`Row::copy`).
#[derive(Debug)]
#[cfg_attr(test, derive(PartialEq, Eq))]
pub enum Row {
    S([i64; MAXN]),
    B(Box<[BigInt]>),
}

/// (No `Clone` either.)
#[derive(Debug)]
pub enum Val {
    S(i128),
    B(BigInt),
}

fn sign(x: &BigInt) -> i32 {
    if x.is_zero() {
        0
    } else if x.is_negative() {
        -1
    } else {
        1
    }
}

impl Val {
    pub fn sign(&self) -> i32 {
        match self {
            Val::S(x) => x.signum() as i32,
            Val::B(x) => sign(x),
        }
    }
    pub fn neg(&self, m: &Meter) -> Result<Val, Error> {
        Ok(match self {
            // (|x| < 2^126 by the bound on small rows)
            Val::S(x) => Val::S(-x),
            Val::B(x) => Val::B(-m.copy(x)?),
        })
    }
    fn big(&self, m: &Meter) -> Result<BigInt, Error> {
        match self {
            Val::S(x) => Ok(BigInt::from(*x)),
            Val::B(x) => m.copy(x),
        }
    }
    /// Bytes outside the enum itself.
    pub fn heap(&self) -> usize {
        match self {
            Val::S(_) => 0,
            Val::B(x) => x.bits() as usize / 8,
        }
    }
}

fn gcd(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        if a <= u64::MAX as u128 && b <= u64::MAX as u128 {
            let (mut x, mut y) = (a as u64, b as u64);
            while y != 0 {
                (x, y) = (y, x % y);
            }
            return x as u128;
        }
        (a, b) = (b, a % b);
    }
    a
}

impl Row {
    /// Divide by the gcd of the entries (a zero vector stays zero) and choose the representation.
    pub fn primitive(mut v: Vec<BigInt>, m: &Meter) -> Result<Row, Error> {
        m.tick(8 * v.len())?;
        let g = m.content(&v)?;
        if g > BigInt::from(1) {
            for x in &mut v {
                *x = m.div(x, &g)?;
            }
        }
        if v.len() > MAXN {
            return Ok(Row::B(v.into_boxed_slice()));
        }
        let mut s = [0i64; MAXN];
        for (t, x) in s.iter_mut().zip(&v) {
            match x.to_i64() {
                Some(y) if y.unsigned_abs() as u128 <= SMALL => *t = y,
                _ => return Ok(Row::B(v.into_boxed_slice())),
            }
        }
        Ok(Row::S(s))
    }

    pub fn unit(i: usize, n: usize) -> Row {
        if n > MAXN {
            return Row::B((0..n).map(|j| BigInt::from(i32::from(i == j))).collect());
        }
        let mut s = [0; MAXN];
        s[i] = 1;
        Row::S(s)
    }

    pub fn copy(&self, m: &Meter) -> Result<Row, Error> {
        Ok(match self {
            Row::S(a) => Row::S(*a),
            Row::B(a) => Row::B(m.copies(a)?.into_boxed_slice()),
        })
    }

    pub fn big(&self, n: usize, m: &Meter) -> Result<Vec<BigInt>, Error> {
        match self {
            Row::S(a) => Ok(a[..n].iter().map(|&x| BigInt::from(x)).collect()),
            Row::B(a) => m.copies(a),
        }
    }

    pub fn neg(&self, m: &Meter) -> Result<Row, Error> {
        Ok(match self {
            Row::S(a) => Row::S(a.map(|x| -x)),
            Row::B(a) => Row::B(m.copies(a)?.into_iter().map(|x| -x).collect()),
        })
    }

    /// The sign of an entry; reads no more than that.
    pub fn sign(&self, i: usize) -> i32 {
        match self {
            Row::S(a) => a[i].signum() as i32,
            Row::B(a) => sign(&a[i]),
        }
    }

    pub fn entry(&self, i: usize, m: &Meter) -> Result<Val, Error> {
        Ok(match self {
            Row::S(a) => Val::S(a[i] as i128),
            Row::B(a) => Val::B(m.copy(&a[i])?),
        })
    }

    /// An entry as a big integer, without copying a long one.
    fn at(&self, i: usize) -> Cow<'_, BigInt> {
        match self {
            Row::S(a) => Cow::Owned(BigInt::from(a[i])),
            Row::B(a) => Cow::Borrowed(&a[i]),
        }
    }

    /// Lexicographic by entries.
    pub fn lex(&self, o: &Row, n: usize, m: &Meter) -> Result<Ordering, Error> {
        if let (Row::S(a), Row::S(b)) = (self, o) {
            return Ok(a[..n].cmp(&b[..n]));
        }
        for i in 0..n {
            let c = m.compare(&self.at(i), &o.at(i))?;
            if c != Ordering::Equal {
                return Ok(c);
            }
        }
        Ok(Ordering::Equal)
    }

    /// Lexicographic by the quotients of the entries by the first one, which is positive in both.
    pub fn lex_value(&self, o: &Row, n: usize, m: &Meter) -> Result<Ordering, Error> {
        for i in 1..n {
            let c = if let (Row::S(a), Row::S(b)) = (self, o) {
                (a[i] as i128 * b[0] as i128).cmp(&(b[i] as i128 * a[0] as i128))
            } else {
                m.compare(&m.mul(&self.at(i), &o.at(0))?, &m.mul(&o.at(i), &self.at(0))?)?
            };
            if c != Ordering::Equal {
                return Ok(c);
            }
        }
        Ok(Ordering::Equal)
    }

    /// Bytes outside the enum itself.
    pub fn heap(&self) -> usize {
        match self {
            Row::S(_) => 0,
            Row::B(a) => a.iter().map(|x| 32 + x.bits() as usize / 8).sum(),
        }
    }

    pub fn dot(&self, o: &Row, n: usize, m: &Meter) -> Result<Val, Error> {
        m.tick(n)?;
        Ok(match (self, o) {
            (Row::S(a), Row::S(b)) => Val::S(a[..n].iter().zip(&b[..n]).map(|(&x, &y)| x as i128 * y as i128).sum()),
            _ => {
                let mut s = BigInt::zero();
                for i in 0..n {
                    if self.sign(i) != 0 && o.sign(i) != 0 {
                        s += m.mul(&self.at(i), &o.at(i))?;
                    }
                }
                Val::B(s)
            }
        })
    }

    /// The primitive vector on the ray of alpha a + beta b (alpha, beta not both zero).
    pub fn combine(alpha: &Val, a: &Row, beta: &Val, b: &Row, n: usize, m: &Meter) -> Result<Row, Error> {
        // (gcds of machine words)
        m.tick(256)?;
        if let (Row::S(x), Row::S(y), Val::S(p), Val::S(q)) = (a, b, alpha, beta) {
            let g = gcd(p.unsigned_abs(), q.unsigned_abs()).max(1) as i128;
            let (p, q) = (p / g, q / g);
            if p.unsigned_abs() <= SMALL && q.unsigned_abs() <= SMALL {
                let mut t = [0i128; MAXN];
                let mut g = 0u128;
                for i in 0..n {
                    t[i] = p * x[i] as i128 + q * y[i] as i128;
                    if g != 1 {
                        g = gcd(t[i].unsigned_abs(), g);
                    }
                }
                let g = g.max(1) as i128;
                let mut s = [0i64; MAXN];
                let mut ok = true;
                for i in 0..n {
                    let z = if g == 1 { t[i] } else { t[i] / g };
                    ok &= z.unsigned_abs() <= SMALL;
                    s[i] = z as i64;
                }
                if ok {
                    return Ok(Row::S(s));
                }
                return Ok(Row::B(t[..n].iter().map(|&z| BigInt::from(z / g)).collect()));
            }
        }
        let (mut p, mut q) = (alpha.big(m)?, beta.big(m)?);
        let g = m.gcd(&p, &q)?;
        if g > BigInt::from(1) {
            p = m.div(&p, &g)?;
            q = m.div(&q, &g)?;
        }
        let mut v = Vec::with_capacity(n);
        for i in 0..n {
            v.push(m.mul(&p, &a.at(i))? + m.mul(&q, &b.at(i))?);
        }
        Row::primitive(v, m)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The machine-word path against big integers at the ends of its range.
    #[test]
    fn word_limits() {
        let no = || false;
        let m = &Meter::new(&no);
        for e in [60u32, 61, 62, 63] {
            for off in [-1i128, 0, 1] {
                let x = BigInt::from((1i128 << e) + off);
                for n in 2..=MAXN {
                    // (the last entry makes the vector primitive)
                    let mut v = vec![x.clone(); n];
                    v[n - 1] = BigInt::from((1i128 << e) + off - 1);
                    let w: Vec<BigInt> = v.iter().map(|x| -x).collect();
                    let (a, b) = (Row::primitive(v.clone(), m).unwrap(), Row::primitive(w.clone(), m).unwrap());
                    assert_eq!(a.big(n, m).unwrap(), v);
                    assert_eq!(a.neg(m).unwrap(), b);
                    let want = v.iter().zip(&w).fold(BigInt::zero(), |s, (x, y)| s + x * y);
                    let s = a.dot(&b, n, m).unwrap();
                    assert_eq!(s.big(m).unwrap(), want);
                    assert_eq!((s.sign(), s.neg(m).unwrap().sign()), (-1, 1));
                    // alpha a + beta u for huge and small factors
                    let u = Row::unit(0, n);
                    for (p, q) in [(s.neg(m).unwrap(), Val::S(1)), (Val::S(1), s.neg(m).unwrap().neg(m).unwrap()), (Val::S((1 << 61) - 1), Val::S(1 << 61))] {
                        let mut r: Vec<BigInt> = v.iter().map(|x| x * &p.big(m).unwrap()).collect();
                        r[0] += q.big(m).unwrap();
                        assert_eq!(Row::combine(&p, &a, &q, &u, n, m), Row::primitive(r, m));
                    }
                }
            }
        }
    }

    /// Scalar products that meet only zeros of a long row cost nothing that depends on its length.
    #[test]
    fn dots_do_not_copy() {
        let no = || false;
        let m = &Meter::new(&no);
        let mut v = vec![BigInt::from(1) << 8_000_000usize; MAXN];
        v[0] = BigInt::zero();
        v[1] = BigInt::from(1);
        let long = Row::primitive(v, m).unwrap();
        let u = Row::unit(0, MAXN);
        // (12 MB in each row: with copies about a second at the very least)
        let best = (0..5)
            .map(|_| {
                let t = std::time::Instant::now();
                for _ in 0..1000 {
                    assert_eq!(long.dot(&u, MAXN, m).unwrap().sign() + u.dot(&long, MAXN, m).unwrap().sign(), 0);
                }
                t.elapsed().as_secs_f64()
            })
            .fold(f64::MAX, f64::min);
        assert!(best < 0.1, "{best} s");
    }
}
