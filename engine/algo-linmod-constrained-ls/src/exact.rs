//! The rank of a matrix of doubles without rounding: a double is m 2^e, so it has an image modulo the prime
//! P = 2^61 - 1, where multiplying by a power of two is a rotation of the 61 bits.
//!
//! The rank modulo P is at most the rank. It is smaller only when P divides every minor of the largest size.

use crate::{every, poll, Cancel, Error};

const P: u64 = (1 << 61) - 1;

fn fold(x: u128) -> u64 {
    let t = (x as u64 & P) + (x >> 61) as u64;
    let t = (t & P) + (t >> 61);
    if t >= P { t - P } else { t }
}
fn mul(a: u64, b: u64) -> u64 {
    fold(u128::from(a) * u128::from(b))
}
/// a + b c
fn mul_add(a: u64, b: u64, c: u64) -> u64 {
    fold(u128::from(b) * u128::from(c) + u128::from(a))
}
fn neg(a: u64) -> u64 {
    if a == 0 { 0 } else { P - a }
}
/// 1 / a = a^(P - 2)
fn inverse(a: u64) -> u64 {
    let (mut out, mut sq, mut e) = (1, a, P - 2);
    while e > 0 {
        if e & 1 == 1 {
            out = mul(out, sq);
        }
        sq = mul(sq, sq);
        e >>= 1;
    }
    out
}

/// A finite double modulo P.
pub fn image(x: f64) -> u64 {
    let bits = x.to_bits();
    let (e, m) = (((bits >> 52) & 0x7ff) as i32, bits & ((1 << 52) - 1));
    let (m, e) = if e == 0 { (m, -1074) } else { (m | (1 << 52), e - 1075) };
    let r = mul(m, 1 << e.rem_euclid(61));
    if x < 0.0 { neg(r) } else { r }
}

/// The span of the rows seen so far, modulo P: a basis, each row with 1 at its pivot and 0 at the other pivots; and a
/// random vector `probe` that is orthogonal to the span. A row outside the span is orthogonal to it with probability 1/P.
pub struct Span {
    basis: Vec<(usize, Vec<u64>)>,
    random: Vec<u64>,
    probe: Vec<u64>,
}

impl Span {
    pub fn new(len: usize) -> Span {
        let mut x = 0x5a11_c3d2_9b7f_4e61u64;
        let random: Vec<u64> = (0..len)
            .map(|_| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                1 + (x >> 4) % (P - 1)
            })
            .collect();
        Span { basis: Vec::new(), probe: random.clone(), random }
    }
    pub fn rank(&self) -> usize {
        self.basis.len()
    }
    pub fn add(&mut self, row: &[f64], cancel: Cancel) -> Result<(), Error> {
        let mut r: Vec<u64> = row.iter().map(|&x| image(x)).collect();
        if r.iter().zip(&self.probe).fold(0, |t, (&a, &b)| mul_add(t, a, b)) == 0 {
            return Ok(());
        }
        poll(cancel)?;
        let mut work = 0;
        for (c, b) in &self.basis {
            every(&mut work, r.len(), cancel)?;
            let t = neg(r[*c]);
            if t != 0 {
                r.iter_mut().zip(b).for_each(|(x, &y)| *x = mul_add(*x, t, y));
            }
        }
        let Some(c) = r.iter().position(|&x| x != 0) else { return Ok(()) };
        let t = inverse(r[c]);
        r.iter_mut().for_each(|x| *x = mul(*x, t));
        for (_, b) in &mut self.basis {
            every(&mut work, r.len(), cancel)?;
            let t = neg(b[c]);
            if t != 0 {
                b.iter_mut().zip(&r).for_each(|(x, &y)| *x = mul_add(*x, t, y));
            }
        }
        self.basis.push((c, r));
        self.probe.clone_from(&self.random);
        self.basis.iter().for_each(|(c, _)| self.probe[*c] = 0);
        let on: Vec<u64> = self.basis.iter().map(|(_, b)| neg(b.iter().zip(&self.probe).fold(0, |t, (&x, &y)| mul_add(t, x, y)))).collect();
        self.basis.iter().zip(on).for_each(|((c, _), v)| self.probe[*c] = v);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn images_and_ranks() {
        // 0.1 = 3602879701896397 / 2^55, and 2^61 = 1
        assert_eq!(mul(image(0.1), 1 << 55), 3602879701896397);
        assert_eq!((image(3.0), image(-3.0), image(0.0), image(2f64.powi(61)), image(2f64.powi(-61))), (3, P - 3, 0, 1, 1));
        assert_eq!(image(5e-324), 1 << (-1074i32).rem_euclid(61));
        assert_eq!(mul(inverse(7), 7), 1);
        let rank = |rows: &[&[f64]]| {
            let mut s = Span::new(rows[0].len());
            rows.iter().for_each(|r| s.add(r, &|| false).unwrap());
            s.rank()
        };
        let e = f64::EPSILON;
        assert_eq!(rank(&[&[1.0, 1.0], &[1.0, 1.0]]), 1);
        assert_eq!(rank(&[&[1.0 + e, 1.0], &[1.0, 1.0 - e]]), 2);
        assert_eq!(rank(&[&[0.1, 0.2, 0.3], &[0.2, 0.4, 0.6], &[1e300, 0.0, 1e-300], &[0.0, 0.0, 0.0]]), 2);
        assert_eq!(rank(&[&[1.0, 2.0, 3.0], &[4.0, 5.0, 6.0], &[7.0, 8.0, 9.0], &[-3.0, 1.0, 5.0]]), 2);
        assert_eq!(rank(&[&[1.0, 2.0, 3.0], &[4.0, 5.0, 6.0], &[7.0, 8.0, 10.0]]), 3);
    }
}
