//! Reading the points: checks, limits, and the choice of the arithmetic.

use crate::kernel::{cost, note, BigP, SMALL_BITS};
use crate::{Ctl, Error, Which, MAX_POINTS};
use sagebrush_bigint::{gcd, BigInt, BigRational};
use std::cmp::Ordering;

/// A list of points with D coordinates each.
#[derive(Clone, Copy, Debug)]
pub enum Points<'a, const D: usize> {
    I64(&'a [[i64; D]]),
    F64(&'a [[f64; D]]),
    Rat(&'a [[BigRational; D]]),
}

/// One coordinate: m 2^e with m odd (or 0), or a rational.
enum Num<'a> {
    Dy(i64, i32),
    Q(&'a BigRational),
}

fn dyadic(m: i64, e: i32) -> Num<'static> {
    if m == 0 {
        return Num::Dy(0, 0);
    }
    let t = m.trailing_zeros();
    Num::Dy(m >> t, e + t as i32)
}

/// A finite f64 as m 2^e.
fn split(x: f64) -> Num<'static> {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let frac = (b & ((1u64 << 52) - 1)) as i64;
    let (m, e) = if ex == 0 { (frac, -1074) } else { (frac | (1i64 << 52), ex - 1075) };
    dyadic(if x < 0.0 { -m } else { m }, e)
}

impl<const D: usize> Points<'_, D> {
    pub fn len(&self) -> usize {
        match self {
            Points::I64(p) => p.len(),
            Points::F64(p) => p.len(),
            Points::Rat(p) => p.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    fn get(&self, i: usize, k: usize) -> Num<'_> {
        if k >= D {
            return Num::Dy(0, 0);
        }
        match self {
            Points::I64(p) => dyadic(p[i][k], 0),
            Points::F64(p) => split(p[i][k]),
            Points::Rat(p) => Num::Q(&p[i][k]),
        }
    }
}

impl<const D: usize> Points<'_, D> {
    /// What reading a point costs: it is linear in the length of its numbers.
    fn length(&self, i: usize) -> u32 {
        match self {
            // (the clamp only keeps the count in its type)
            Points::Rat(p) => p[i].iter().map(|q| ((q.numer().bits() + q.denom().bits()) / 16).min(1 << 28) as u32).sum(),
            _ => 0,
        }
    }
    /// The f64 nearest to a coordinate: a nondecreasing function of it, the same for all kinds.
    fn near(&self, i: usize, k: usize) -> f64 {
        if k >= D {
            return 0.0;
        }
        match self {
            Points::I64(p) => p[i][k] as f64,
            Points::F64(p) => p[i][k],
            Points::Rat(p) => {
                let (n, d) = parts(&p[i][k]);
                nearest(&BigRational::new_raw(n, d))
            }
        }
    }
}

/// Grid coordinates times 2^e / l are the coordinates of the input.
#[derive(Clone, Debug)]
pub struct Unit {
    pub e: i64,
    pub l: BigInt,
}

pub enum Grid {
    Small(Vec<[i64; 3]>, Vec<[i64; 3]>),
    Big(Vec<BigP>, Vec<BigP>),
}

fn pow2(k: u64) -> BigInt {
    BigInt::from(1) << (k as usize)
}

/// The numerator and the (positive) denominator.
fn parts(q: &BigRational) -> (BigInt, BigInt) {
    if q.denom() < &BigInt::from(0) {
        (-q.numer(), -q.denom())
    } else {
        (q.numer().clone(), q.denom().clone())
    }
}

/// What a scan of all coordinates finds.
struct Scan {
    lo: i64,
    hi: i64,
    any: bool,
    /// lcm of the odd parts of the denominators, while it has at most 64 bits
    l: Option<BigInt>,
}

fn scan<const D: usize>(pts: &Points<D>, which: Which, s: &mut Scan, ctl: &Ctl) -> Result<(), Error> {
    for i in 0..pts.len() {
        if let Points::F64(p) = pts {
            if p[i].iter().any(|x| !x.is_finite()) {
                return Err(Error::NotFinite { which, index: i });
            }
        }
        ctl.tick(8 + pts.length(i))?;
        for k in 0..D {
            let (lo, hi) = match pts.get(i, k) {
                Num::Dy(0, _) => continue,
                Num::Dy(m, e) => (e as i64, e as i64 + (64 - m.unsigned_abs().leading_zeros()) as i64),
                Num::Q(q) => {
                    let (n, d) = (q.numer(), q.denom());
                    let Some(td) = d.trailing_zeros() else {
                        return Err(Error::ZeroDenominator { which, index: i });
                    };
                    let Some(tn) = n.trailing_zeros() else { continue };
                    if let Some(l) = &s.l {
                        let odd = parts(q).1 >> (td as usize);
                        let m = if odd == *l { odd } else { &odd / gcd(&odd, l) * l };
                        s.l = (m.bits() <= 64).then_some(m);
                    }
                    (tn as i64 - td as i64, n.bits() as i64 - d.bits() as i64 + 1)
                }
            };
            s.lo = if s.any { s.lo.min(lo) } else { lo };
            s.hi = if s.any { s.hi.max(hi) } else { hi };
            s.any = true;
        }
    }
    Ok(())
}

/// A coordinate in units of 2^e / l; exact because of the scan.
fn on_grid(x: &Num, u: &Unit) -> BigInt {
    match x {
        Num::Dy(0, _) => BigInt::from(0),
        Num::Dy(m, e) => (BigInt::from(*m) * &u.l) << ((*e as i64 - u.e).max(0) as usize),
        Num::Q(q) => {
            let (n, d) = parts(q);
            let (mut n, mut d) = (n * &u.l, d);
            if u.e >= 0 {
                d = d << (u.e as usize);
            } else {
                n = n << (-u.e as usize);
            }
            n / d
        }
    }
}

fn to_small<const D: usize>(pts: &Points<D>, u: &Unit, neg: bool, ctl: &Ctl) -> Result<Vec<[i64; 3]>, Error> {
    use sagebrush_bigint::Sign;
    let l = u.l.to_u64_digits();
    let l = if l.0 == Sign::Plus && l.1.len() == 1 { l.1[0] as i64 } else { 0 };
    let mut out = Vec::with_capacity(pts.len());
    for i in 0..pts.len() {
        ctl.tick(1 + pts.length(i))?;
        let mut p = [0i64; 3];
        for (k, c) in p.iter_mut().enumerate() {
            let x = pts.get(i, k);
            let v = match x {
                Num::Dy(0, _) => 0,
                Num::Dy(m, e) => m.wrapping_mul(l) << ((e as i64 - u.e).clamp(0, 63)),
                Num::Q(_) => {
                    let (s, d) = on_grid(&x, u).to_u64_digits();
                    let a = d.first().copied().unwrap_or(0) as i64;
                    if s == Sign::Minus { a.wrapping_neg() } else { a }
                }
            };
            if v.unsigned_abs() > 1 << SMALL_BITS {
                return Err(Error::Internal("small grid"));
            }
            *c = if neg { -v } else { v };
        }
        out.push(p);
    }
    Ok(out)
}

fn to_big<const D: usize>(pts: &Points<D>, u: Option<&Unit>, neg: bool, ctl: &Ctl) -> Result<Vec<BigP>, Error> {
    let zero = BigInt::from(0);
    let mut out = Vec::with_capacity(pts.len());
    for i in 0..pts.len() {
        ctl.tick(64 + pts.length(i))?;
        let near = [0, 1, 2].map(|k| pts.near(i, k));
        let mut p = if let Some(u) = u {
            BigP { near, x: [0, 1, 2].map(|k| on_grid(&pts.get(i, k), u)), w: None }
        } else if let [Num::Dy(m0, e0), Num::Dy(m1, e1), Num::Dy(m2, e2)] = [0, 1, 2].map(|k| pts.get(i, k)) {
            let t = 0.max(-e0).max(-e1).max(-e2);
            let x = [(m0, e0), (m1, e1), (m2, e2)].map(|(m, e)| BigInt::from(m) << ((e + t) as usize));
            BigP { near, x, w: (t > 0).then(|| pow2(t as u64)) }
        } else {
            // each point over the lcm of its own denominators
            let c = [0, 1, 2].map(|k| match pts.get(i, k) {
                Num::Dy(m, e) if e >= 0 => (BigInt::from(m) << (e as usize), BigInt::from(1)),
                Num::Dy(m, e) => (BigInt::from(m), pow2(e.unsigned_abs() as u64)),
                Num::Q(q) => parts(q),
            });
            let mut w = BigInt::from(1);
            for (_, d) in &c {
                if *d != w {
                    ctl.tick(8 * cost(d.bits().max(w.bits())))?;
                    note(d, &w);
                    w = d / gcd(d, &w) * &w;
                }
            }
            let x = c.map(|(n, d)| if d == w { n } else { n * (&w / d) });
            BigP { near, x, w: (w != BigInt::from(1)).then_some(w) }
        };
        if neg {
            for x in &mut p.x {
                *x = &zero - &*x;
            }
            p.near = p.near.map(|x| -x);
        }
        out.push(p);
    }
    Ok(out)
}

/// Can the points of both lists, n and m, be numbered?
fn count(n: u64, m: u64) -> Result<(), Error> {
    if n.saturating_add(m) > MAX_POINTS { Err(Error::TooManyPoints) } else { Ok(()) }
}

/// Checks the input and puts both lists on a grid, B negated if `neg_b`.
pub fn read<const D: usize>(a: &Points<D>, b: &Points<D>, neg_b: bool, ctl: &Ctl) -> Result<(Grid, Unit), Error> {
    for (p, w) in [(a, Which::A), (b, Which::B)] {
        if p.is_empty() {
            return Err(Error::Empty(w));
        }
    }
    count(a.len() as u64, b.len() as u64)?;
    let one = BigInt::from(1);
    let mut s = Scan { lo: 0, hi: 0, any: false, l: Some(one.clone()) };
    scan(a, Which::A, &mut s, ctl)?;
    scan(b, Which::B, &mut s, ctl)?;
    if let Some(l) = s.l {
        let bits = s.hi - s.lo + l.bits() as i64;
        let u = Unit { e: s.lo, l };
        if bits <= SMALL_BITS as i64 {
            let g = Grid::Small(to_small(a, &u, false, ctl)?, to_small(b, &u, neg_b, ctl)?);
            return Ok((g, u));
        }
        if bits <= 320 {
            let g = Grid::Big(to_big(a, Some(&u), false, ctl)?, to_big(b, Some(&u), neg_b, ctl)?);
            return Ok((g, u));
        }
    }
    let g = Grid::Big(to_big(a, None, false, ctl)?, to_big(b, None, neg_b, ctl)?);
    Ok((g, Unit { e: 0, l: one }))
}

/// n 2^e / d (d > 0) in lowest terms.
pub fn ratio(n: BigInt, d: &BigInt, e: i64) -> BigRational {
    let Some(tn) = n.trailing_zeros() else {
        return BigRational::new_raw(n, BigInt::from(1));
    };
    let td = d.trailing_zeros().unwrap_or(0);
    let (n, d) = (n >> (tn as usize), d >> (td as usize));
    let one = BigInt::from(1);
    let (n, d) = if d == one {
        (n, one)
    } else {
        note(&n, &d);
        let g = gcd(&n, &d);
        if g == one { (n, d) } else { (n / &g, d / &g) }
    };
    let t = tn as i64 - td as i64 + e;
    if t >= 0 {
        BigRational::new_raw(n << (t as usize), d)
    } else {
        BigRational::new_raw(n, d << (-t as usize))
    }
}

/// The f64 nearest to q, ties to even; beyond the range an infinity.  NaN if the denominator is 0 (`new_raw`).
pub fn nearest(q: &BigRational) -> f64 {
    let (n, d) = parts(q);
    let neg = n < BigInt::from(0);
    let a = if neg { -n } else { n };
    if d.bits() == 0 {
        return f64::NAN;
    }
    if a.bits() == 0 {
        return 0.0;
    }
    // quotient with 64 or 65 bits, and whether something is left
    let k = 64 - (a.bits() as i64 - d.bits() as i64);
    let (a, d) = if k >= 0 { (a << (k as usize), d) } else { (a, d << (-k as usize)) };
    let quo = &a / &d;
    let rest = &quo * &d != a;
    let digits = quo.to_u64_digits().1;
    let m = digits.first().copied().unwrap_or(0) as u128 | (digits.get(1).copied().unwrap_or(0) as u128) << 64;
    // the value is m 2^-k (plus the rest); the last kept bit has weight 2^g
    let top = 127 - m.leading_zeros() as i64 - k;
    let g = (top - 52).max(-1074);
    let drop = g + k; // at least 11, since m has at least 64 bits
    let r = if g > 971 {
        f64::INFINITY
    } else if drop > 66 {
        0.0 // less than half of the smallest subnormal
    } else {
        let drop = drop.clamp(1, 127) as u32;
        let (mut keep, low, half) = (m >> drop, m & ((1u128 << drop) - 1), 1u128 << (drop - 1));
        let up = match low.cmp(&half) {
            Ordering::Greater => true,
            Ordering::Equal => rest || keep & 1 == 1,
            Ordering::Less => false,
        };
        keep += up as u128;
        // keep <= 2^53 and 2^g are exact, and so is their product, or it overflows
        let p = if g >= -1022 { f64::from_bits(((g + 1023) as u64) << 52) } else { f64::from_bits(1u64 << (g + 1074)) };
        keep as f64 * p
    };
    if neg { -r } else { r }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// (the lists themselves would take 16 GB)
    #[test]
    fn points_are_numbered() {
        assert_eq!((count(1 << 29, 1 << 29), count(1, (1 << 30) - 1)), (Ok(()), Ok(())));
        assert_eq!((count(1 << 29, (1 << 29) + 1), count(1 << 30, 1)), (Err(Error::TooManyPoints), Err(Error::TooManyPoints)));
    }
}
