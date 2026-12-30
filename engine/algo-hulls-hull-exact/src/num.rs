//! Small exact helpers: rounding to doubles, sums as balanced trees, the ring the measures are computed in.

use crate::{HullError, Stop};
use sagebrush_bigint::{gcd, rational, BigInt, BigRational, Sign};

pub fn is_zero(x: &BigInt) -> bool {
    x.sign() == Sign::NoSign
}

pub fn sgn(x: &BigInt) -> i32 {
    match x.sign() {
        Sign::Minus => -1,
        Sign::NoSign => 0,
        Sign::Plus => 1,
    }
}

pub fn int(x: i64) -> BigInt {
    BigInt::from(x)
}

pub fn q_int(x: BigInt) -> BigRational {
    BigRational::from_integer(x)
}

pub fn abs(x: &BigInt) -> BigInt {
    if x.sign() == Sign::Minus {
        -x
    } else {
        x.clone()
    }
}

/// m 2^e for m < 2^63, rounded to nearest, ties to even.  `sticky`: the true value lies strictly between m and m+1
/// (then m >= 2^55 is required).
fn compose(m: u64, sticky: bool, e: i64) -> f64 {
    if m == 0 {
        return 0.0;
    }
    let bits = 64 - m.leading_zeros() as i64;
    let top = e + bits; // the value is in [2^(top-1), 2^top)
    if top > 1024 {
        return f64::INFINITY;
    }
    // the exponent of the last place of the result
    let lsb = (top - 53).max(-1074);
    let drop = lsb - e;
    let mut k = if drop <= 0 {
        // exact: m < 2^53 here, as bits <= 53
        m << (-drop).min(63)
    } else if drop > 63 {
        0
    } else {
        let q = m >> drop;
        let rest = m & ((1u64 << drop) - 1);
        let half = 1u64 << (drop - 1);
        if rest > half || (rest == half && (sticky || q & 1 == 1)) {
            q + 1
        } else {
            q
        }
    };
    let mut lsb = lsb;
    if k == 1 << 53 {
        k = 1 << 52;
        lsb += 1;
    }
    if k < 1 << 52 {
        // subnormal: lsb = -1074
        return f64::from_bits(k);
    }
    let ex = lsb + 1075;
    if ex >= 2047 {
        return f64::INFINITY;
    }
    f64::from_bits(((ex as u64) << 52) | (k & ((1 << 52) - 1)))
}

fn low_u64(x: &BigInt) -> u64 {
    x.to_u64_digits().1.first().copied().unwrap_or(0)
}

/// q rounded to nearest, ties to even (infinity beyond the largest double).
pub fn to_f64(q: &BigRational) -> f64 {
    let n = abs(q.numer());
    if is_zero(&n) {
        return 0.0;
    }
    let d = q.denom();
    // a quotient of 60 or 61 bits
    let s = 60 - (n.bits() as i64 - d.bits() as i64);
    let (a, b) = if s >= 0 { (n << (s as u64), d.clone()) } else { (n, d << ((-s) as u64)) };
    let k = &a / &b;
    let sticky = &k * &b != a;
    let v = compose(low_u64(&k), sticky, -s);
    if q.numer().sign() == Sign::Minus {
        -v
    } else {
        v
    }
}

/// The square root of q >= 0, rounded to nearest, ties to even.
pub fn sqrt_f64(q: &BigRational) -> f64 {
    let n = q.numer();
    if sgn(n) <= 0 {
        return 0.0;
    }
    let d = q.denom();
    // n 2^s / d of 119 to 122 bits with s even: a root of 60 or 61 bits
    let mut s = 120 - (n.bits() as i64 - d.bits() as i64);
    if s % 2 != 0 {
        s += 1;
    }
    let (a, b) = if s >= 0 { (n << (s as u64), d.clone()) } else { (n.clone(), d << ((-s) as u64)) };
    let k = &a / &b;
    let r = match u128::try_from(&k) {
        Ok(k) => isqrt(k),
        Err(_) => low_u64(&k.sqrt()), // (never: k has at most 122 bits)
    };
    let sticky = &BigInt::from(r as u128 * r as u128) * &b != a;
    compose(r, sticky, -s / 2)
}

/// The arithmetic the measures need, for machine integers, big integers and rationals.
pub trait Ring: Clone {
    /// Whether sums should be balanced (rationals, whose denominators grow).
    const TREE: bool;
    fn zero() -> Self;
    fn add(&self, o: &Self) -> Self;
    fn sub(&self, o: &Self) -> Self;
    fn mul(&self, o: &Self) -> Self;
    fn to_q(&self) -> BigRational;
}

impl Ring for i128 {
    const TREE: bool = false;
    fn zero() -> Self {
        0
    }
    // (wrapping only so that a wrong bound could not panic: assemble.rs proves that nothing wraps)
    #[inline]
    fn add(&self, o: &Self) -> Self {
        self.wrapping_add(*o)
    }
    #[inline]
    fn sub(&self, o: &Self) -> Self {
        self.wrapping_sub(*o)
    }
    #[inline]
    fn mul(&self, o: &Self) -> Self {
        self.wrapping_mul(*o)
    }
    fn to_q(&self) -> BigRational {
        q_int(BigInt::from(*self))
    }
}

impl Ring for BigInt {
    const TREE: bool = false;
    fn zero() -> Self {
        int(0)
    }
    fn add(&self, o: &Self) -> Self {
        self + o
    }
    fn sub(&self, o: &Self) -> Self {
        self - o
    }
    fn mul(&self, o: &Self) -> Self {
        self * o
    }
    fn to_q(&self) -> BigRational {
        q_int(self.clone())
    }
}

impl Ring for BigRational {
    const TREE: bool = true;
    fn zero() -> Self {
        q_int(int(0))
    }
    fn add(&self, o: &Self) -> Self {
        rational::add(self, o)
    }
    fn sub(&self, o: &Self) -> Self {
        rational::add(self, &BigRational::new_raw(-o.numer(), o.denom().clone()))
    }
    fn mul(&self, o: &Self) -> Self {
        rational::mul(self, o)
    }
    fn to_q(&self) -> BigRational {
        self.clone()
    }
}

/// A running sum; for rationals a balanced tree, so that long denominators meet late.
pub struct Sum<T: Ring> {
    parts: Vec<(u32, T)>,
}

impl<T: Ring> Sum<T> {
    pub fn new() -> Self {
        Sum { parts: Vec::new() }
    }
    pub fn push(&mut self, x: T, stop: &mut Stop) -> Result<(), HullError> {
        if !T::TREE {
            match self.parts.first_mut() {
                Some(p) => p.1 = p.1.add(&x),
                None => self.parts.push((0, x)),
            }
            return Ok(());
        }
        let (mut lev, mut x) = (0, x);
        while let Some((l, _)) = self.parts.last() {
            if *l != lev {
                break;
            }
            if let Some((_, y)) = self.parts.pop() {
                stop.exact(true)?;
                x = y.add(&x);
            }
            lev += 1;
        }
        self.parts.push((lev, x));
        Ok(())
    }
    pub fn total(mut self, stop: &mut Stop) -> Result<T, HullError> {
        let mut acc = match self.parts.pop() {
            Some((_, x)) => x,
            None => return Ok(T::zero()),
        };
        while let Some((_, x)) = self.parts.pop() {
            stop.exact(T::TREE)?;
            acc = x.add(&acc);
        }
        Ok(acc)
    }
}

/// n/d in lowest terms for d > 0; by shifts alone when d is a power of two.
pub fn ratio(n: BigInt, d: BigInt) -> BigRational {
    let e = d.trailing_zeros().unwrap_or(0);
    if e + 1 != d.bits() {
        return BigRational::new(n, d);
    }
    let z = n.trailing_zeros().unwrap_or(e).min(e);
    if z == 0 {
        BigRational::new_raw(n, d)
    } else {
        // (exact: the shifted bits are zeros)
        BigRational::new_raw(n >> z, d >> z)
    }
}

/// floor(sqrt(k)) for k < 2^124.
fn isqrt(k: u128) -> u64 {
    if k == 0 {
        return 0;
    }
    // Newton's step from above or below lands at or above the root, up to the floor
    let mut r = ((k as f64).sqrt() as u128).max(1);
    r = (r + k / r) / 2;
    while r * r > k {
        r -= 1;
    }
    while (r + 1) * (r + 1) <= k {
        r += 1;
    }
    r as u64
}

/// The gcd of three integers (>= 0).
pub fn gcd3(v: &[BigInt; 3]) -> BigInt {
    // powers of two first: they are long for doubles
    let z = v.iter().filter_map(|x| x.trailing_zeros()).min().unwrap_or(0);
    if z > 0 {
        return gcd3(&[&v[0] >> z, &v[1] >> z, &v[2] >> z]) << z;
    }
    let g = gcd(&v[0], &v[1]);
    if g == int(1) {
        return g;
    }
    gcd(&g, &v[2])
}

/// Greatest common divisor by Euclid, on machine words as soon as both fit.
pub fn gcd_u128(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        if a >> 64 == 0 && b >> 64 == 0 {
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

/// The reduced row echelon form; zero rows are dropped.
pub fn rref(mut m: Vec<Vec<BigRational>>) -> Vec<Vec<BigRational>> {
    let cols = m.first().map_or(0, |r| r.len());
    let zero = q_int(int(0));
    let mut row = 0;
    for c in 0..cols {
        let Some(p) = (row..m.len()).find(|&i| m[i][c] != zero) else { continue };
        m.swap(row, p);
        let inv = &q_int(int(1)) / &m[row][c];
        for x in m[row].iter_mut() {
            *x = &*x * &inv;
        }
        let pivot = m[row].clone();
        for (i, r) in m.iter_mut().enumerate() {
            if i != row && r[c] != zero {
                let f = r[c].clone();
                for (x, y) in r.iter_mut().zip(&pivot) {
                    *x = &*x - &(&f * y);
                }
            }
        }
        row += 1;
        if row == m.len() {
            break;
        }
    }
    m.truncate(row);
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(n: i64, d: i64) -> BigRational {
        BigRational::new(int(n), int(d))
    }
    fn exact(x: f64) -> BigRational {
        let b = x.abs().to_bits();
        let (e, f) = ((b >> 52) as i64, b & ((1 << 52) - 1));
        let (m, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) };
        let m = if x < 0.0 { -BigInt::from(m) } else { BigInt::from(m) };
        if e >= 0 {
            q_int(m << e)
        } else {
            BigRational::new(m, int(1) << -e)
        }
    }

    #[test]
    fn rounding_is_correct_at_every_double_and_midpoint() {
        let mut s = 1u64;
        let mut xs = vec![f64::MIN_POSITIVE, 5e-324, 1e-320, f64::MAX, 1.0, 1.5, 0.1, f64::from_bits(0x000f_ffff_ffff_ffff)];
        for _ in 0..20000 {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            let x = f64::from_bits(s >> 1);
            if x.is_finite() && x != 0.0 {
                xs.push(x);
            }
        }
        for x in xs {
            let e = exact(x);
            assert_eq!(to_f64(&e), x);
            assert_eq!(to_f64(&-e.clone()), -x);
            let up = f64::from_bits(x.to_bits() + 1);
            let eu = if up.is_finite() { exact(up) } else { q_int(int(1) << 1024) };
            let mid = (&e + &eu) / q(2, 1);
            let even = if x.to_bits() & 1 == 0 { x } else { up };
            assert_eq!(to_f64(&mid), even, "tie at {x:e}");
            let tiny = BigRational::new(int(1), int(1) << 1300);
            assert_eq!(to_f64(&(&mid + &tiny)), up);
            assert_eq!(to_f64(&(&mid - &tiny)), x);
            // roots: of the squares, of the squared midpoints, and next to them
            assert_eq!(sqrt_f64(&(&e * &e)), x);
            assert_eq!(sqrt_f64(&(&mid * &mid)), even);
            let t2 = BigRational::new(int(1), int(1) << 5000);
            assert_eq!(sqrt_f64(&(&mid * &mid + &t2)), up);
            assert_eq!(sqrt_f64(&(&mid * &mid - &t2)), x);
        }
        assert_eq!(to_f64(&q_int(int(1) << 5000)), f64::INFINITY);
        assert_eq!(to_f64(&BigRational::new(int(1), int(1) << 5000)), 0.0);
        assert_eq!(to_f64(&q(0, 1)), 0.0);
        for i in 0..5000i64 {
            assert_eq!(sqrt_f64(&q_int(int(i))), (i as f64).sqrt());
            assert_eq!(to_f64(&q(i, 7)), i as f64 / 7.0);
        }
    }

    #[test]
    fn tree_sums_and_gcd() {
        for n in 0..40i64 {
            let mut never = || false;
            let stop = &mut Stop::new(&mut never);
            let mut s = Sum::new();
            let mut want = q(0, 1);
            for i in 1..=n {
                s.push(q(i, i + 1), stop).unwrap();
                want += q(i, i + 1);
            }
            assert_eq!(s.total(stop).unwrap(), want);
        }
        for k in (0..3000u128).chain((1..3000).map(|i| (1 << 124) - i)).chain((1..60).flat_map(|e| {
            let r = (1u128 << e) + 12345;
            [r * r - 1, r * r, r * r + 1]
        })) {
            let r = isqrt(k) as u128;
            assert!(r * r <= k && k < (r + 1) * (r + 1));
        }
        for n in -40..40i64 {
            for d in 1..40i64 {
                assert_eq!(ratio(int(n), int(d)), q(n, d));
                assert_eq!(ratio(int(n), int(d)).denom(), q(n, d).denom());
            }
            for m in -9..9 {
                assert_eq!(gcd3(&[int(n), int(4 * m), int(6)]), gcd(&gcd(&int(n), &int(4 * m)), &int(6)));
            }
        }
        assert_eq!(gcd3(&[int(0), int(0), int(0)]), int(0));
        assert_eq!(gcd_u128(0, 0), 0);
        assert_eq!(gcd_u128(6 << 100, 4 << 70), 4 << 70);
        assert_eq!(gcd_u128(0, 5), 5);
    }
}
