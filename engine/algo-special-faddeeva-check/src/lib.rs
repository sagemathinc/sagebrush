//! An independent check of values of the Faddeeva family: every function here is summed from its own power series about 0 in fixed
//! point (integers times 2^-P), so nothing of the pack's method (trapezoidal rule, asymptotic series, double-double) is used.
//! With v = -z^2, k = 2/sqrt(pi) and (3/2)_n = (3/2)(5/2)...:
//!   D(z) = z sum v^n/(3/2)_n,  w(z) = sum v^n/n! + i k D(z),  erf(z) = k z sum v^n/(n! (2n+1))   (DLMF 7.6.1-7.6.3, 7.5.1).
//! `verify` compares a claimed value and its claimed bound with the sum; |z| <= 64.
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
pub use sagebrush_bigint::BigInt as Big;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum F {
    W,
    WPrime,
    Erf,
    Erfc,
    Erfcx,
    Erfi,
    Dawson,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Refusal {
    /// The argument is outside what this check can do.
    Range,
    /// A claimed value or bound is NaN, or a bound is negative.
    NotANumber,
    /// The part (0 real, 1 imaginary) is further from the truth than its bound.
    Wrong(usize),
}

/// Fixed-point numbers with p fractional bits; every product and quotient is rounded down, an error below one unit.
struct Fix {
    p: u64,
}
type Z = (BigInt, BigInt);

fn isqrt(n: &BigInt) -> BigInt {
    // Newton's iteration from above: x -> (x + n/x)/2 decreases until floor(sqrt n)
    if n.is_zero() {
        return n.clone();
    }
    let mut x = BigInt::one() << (n.bits() / 2 + 1);
    loop {
        let y = (&x + n / &x) >> 1u64;
        if y >= x {
            return x;
        }
        x = y;
    }
}

impl Fix {
    fn mul(&self, a: &BigInt, b: &BigInt) -> BigInt {
        (a * b) >> self.p
    }
    fn cmul(&self, a: &Z, b: &Z) -> Z {
        (((&a.0 * &b.0) - (&a.1 * &b.1)) >> self.p, ((&a.0 * &b.1) + (&a.1 * &b.0)) >> self.p)
    }
    /// A double times 2^p (exact when p >= 1074).
    fn f(&self, x: f64) -> BigInt {
        dyadic(x, self.p as i64)
    }
    /// arctan(1/n) = sum (-1)^k / ((2k+1) n^(2k+1))
    fn atan_inv(&self, n: i64) -> BigInt {
        let mut t = (BigInt::one() << self.p) / BigInt::from(n);
        let (mut s, mut k) = (t.clone(), 1i64);
        while !t.is_zero() {
            t = t / BigInt::from(-n * n);
            s = s + &t / BigInt::from(2 * k + 1);
            k += 1;
        }
        s
    }
    /// pi = 48 arctan(1/18) + 32 arctan(1/57) - 20 arctan(1/239) (Gauss)
    fn pi(&self) -> BigInt {
        self.atan_inv(18) * BigInt::from(48) + self.atan_inv(57) * BigInt::from(32) - self.atan_inv(239) * BigInt::from(20)
    }
    /// 2/sqrt(pi)
    fn k(&self) -> BigInt {
        // sqrt(4/pi) = sqrt(2^(2p) 4/pi)/2^p
        isqrt(&((BigInt::from(4) << (3 * self.p)) / self.pi()))
    }
    /// (sum v^n/n!, sum v^n/(3/2)_n, sum v^n/(n!(2n+1)))
    fn sums(&self, v: &Z) -> [Z; 3] {
        let one = (BigInt::one() << self.p, BigInt::zero());
        let (mut a, mut b) = (one.clone(), one.clone());
        let mut s = [one.clone(), one.clone(), one];
        let size = ((v.0.abs() + v.1.abs()) >> self.p).to_i64().unwrap_or(i64::MAX);
        let add = |s: &mut Z, t: &Z| {
            s.0 = &s.0 + &t.0;
            s.1 = &s.1 + &t.1;
        };
        let over = |t: Z, n: i64| (t.0 / BigInt::from(n), t.1 / BigInt::from(n));
        let mut n = 1i64;
        // (from n > 2 |v| on the terms fall by a half at least, down to 0 or -1 units)
        while n < 2 * size + 10 || a.0.bits() + a.1.bits() + b.0.bits() + b.1.bits() > 4 {
            a = over(self.cmul(&a, v), n);
            b = over(self.cmul(&b, v), 2 * n + 1);
            b = (&b.0 * BigInt::from(2), &b.1 * BigInt::from(2));
            add(&mut s[0], &a);
            add(&mut s[1], &b);
            add(&mut s[2], &over(a.clone(), 2 * n + 1));
            n += 1;
        }
        s
    }
}

/// x 2^p, rounded towards 0
fn dyadic(x: f64, p: i64) -> BigInt {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let m = (b & ((1 << 52) - 1)) | if e > 0 { 1 << 52 } else { 0 };
    let s = e.max(1) - 1075 + p;
    let m = BigInt::from(m);
    let m = if s >= 0 { m << s as u64 } else { m >> (-s) as u64 };
    if x < 0.0 { -m } else { m }
}

/// Bits: 1200 hold every double (at least 2^-1074) exactly, the rest covers the growth of rounding errors by e^|z|^2 <= 2^(1.443 |z|^2)
/// and by fewer than 2^40 of them; what is left is below 2^-1100.
fn setup(r2: f64) -> Fix {
    Fix { p: 1200 + (1.5 * r2) as u64 }
}

/// The value of f at x + iy times 2^p, and p; |x + iy| <= 64.
pub fn value(f: F, x: f64, y: f64) -> Option<(BigInt, BigInt, u64)> {
    let r2 = x * x + y * y;
    if !(r2 <= 4096.0) {
        return None;
    }
    let q = setup(r2);
    let z = (q.f(x), q.f(y));
    let i = |a: &Z| (-&a.1, a.0.clone());
    let scale = |a: &Z, k: &BigInt| (q.mul(&a.0, k), q.mul(&a.1, k));
    let add = |a: &Z, b: &Z| (&a.0 + &b.0, &a.1 + &b.1);
    let one = (BigInt::one() << q.p, BigInt::zero());
    let k = q.k();
    // f(z) through the series at z or at iz
    let u = if matches!(f, F::Erfcx | F::Erfi) { i(&z) } else { z };
    let s2 = q.cmul(&u, &u);
    let s = q.sums(&(-&s2.0, -&s2.1));
    let dawson = q.cmul(&u, &s[1]);
    let w = add(&s[0], &i(&scale(&dawson, &k)));
    let erf = scale(&q.cmul(&u, &s[2]), &k);
    let v = match f {
        F::W | F::Erfcx => w,
        F::Dawson => dawson,
        F::Erf => erf,
        F::Erfc => add(&one, &(-&erf.0, -&erf.1)),
        // -i erf(iz)
        F::Erfi => (erf.1.clone(), -&erf.0),
        F::WPrime => {
            let t = q.cmul(&u, &w);
            (&t.0 * BigInt::from(-2), &t.1 * BigInt::from(-2) + &k)
        }
    };
    Some((v.0, v.1, q.p))
}

/// |v 2^p - t| <= e 2^p, with 2^-1100 for the errors made here
fn within(v: f64, e: f64, t: &BigInt, p: u64) -> Result<bool, Refusal> {
    if v.is_nan() || !(e >= 0.0) {
        return Err(Refusal::NotANumber);
    }
    let slack = BigInt::one() << (p - 1100);
    if v.is_infinite() {
        // beyond the largest double, on the right side
        return Ok(t.is_negative() == (v < 0.0) && t.abs() + slack >= dyadic(f64::MAX, p as i64));
    }
    if e.is_infinite() {
        return Err(Refusal::NotANumber); // (a finite value with no bound says nothing)
    }
    Ok((dyadic(v, p as i64) - t).abs() <= dyadic(e, p as i64) + slack)
}

/// Does the claim "f(x + iy) = v0 + i v1 within e0 and e1, part by part" hold?
pub fn verify(f: F, x: f64, y: f64, v: [f64; 2], e: [f64; 2]) -> Result<(), Refusal> {
    let (a, b, p) = value(f, x, y).ok_or(Refusal::Range)?;
    for (j, t) in [a, b].iter().enumerate() {
        if !within(v[j], e[j], t, p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}

/// The claim "C(x) = v0 and S(x) = v1 within e0 and e1", |x| <= 20: C(x) = Re, S(x) = -Im of x sum u^n/(n! (2n+1)), u = -i pi x^2/2.
pub fn verify_fresnel(x: f64, v: [f64; 2], e: [f64; 2]) -> Result<(), Refusal> {
    if !(x.abs() <= 20.0) {
        return Err(Refusal::Range);
    }
    let q = setup(1.5708 * x * x);
    let xf = q.f(x);
    let u = q.mul(&q.mul(&xf, &xf), &q.pi()) >> 1u64;
    let s = &q.sums(&(BigInt::zero(), -u))[2];
    for (j, t) in [q.mul(&xf, &s.0), -q.mul(&xf, &s.1)].iter().enumerate() {
        if !within(v[j], e[j], t, q.p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}

/// The claims "V = v0, dV/dx = v1, dV/ds = v2, dV/dg = v3 within e" for the Voigt density at (x; s, g), s > 0, with
/// |x + ig| <= 50 s and 2^-60 <= s <= 2^60.
pub fn verify_voigt(x: f64, s: f64, g: f64, v: [f64; 4], e: [f64; 4]) -> Result<(), Refusal> {
    let r2 = (x / s) * (x / s) / 2.0 + (g / s) * (g / s) / 2.0;
    if !(r2 <= 1250.0) || !(8.6e-19..=1.2e18).contains(&s) || g < 0.0 {
        return Err(Refusal::Range);
    }
    let q = setup(r2 + 200.0);
    // z = (x + ig)/(s sqrt 2) = (x + ig)/s * sqrt(1/2)
    let half = isqrt(&(BigInt::one() << (2 * q.p - 1)));
    let sf = q.f(s);
    let over = |t: BigInt| (t << q.p) / &sf;
    let z = (q.mul(&over(q.f(x)), &half), q.mul(&over(q.f(g)), &half));
    let zz = q.cmul(&z, &z);
    let t = q.sums(&(-&zz.0, -&zz.1));
    let k = q.k();
    let d = q.cmul(&z, &t[1]);
    let w = (&t[0].0 - q.mul(&d.1, &k), &t[0].1 + q.mul(&d.0, &k));
    // w' = -2 z w + i k, h = w + z w'
    let zw = q.cmul(&z, &w);
    let dw = (&zw.0 * BigInt::from(-2), &zw.1 * BigInt::from(-2) + &k);
    let h = &w.0 + q.cmul(&z, &dw).0;
    // 1/(s sqrt(2 pi)) = (k/2)/(s sqrt 2)
    let c = over(q.mul(&k, &half) >> 1u64);
    let c2 = q.mul(&over(c.clone()), &half);
    let truth = [q.mul(&w.0, &c), q.mul(&dw.0, &c2), -q.mul(&h, &over(c)), -q.mul(&dw.1, &c2)];
    for (j, t) in truth.iter().enumerate() {
        // (the divisions by s^2 >= 2^-120 may have enlarged the errors by 2^120: p has 300 bits more here)
        if !within(v[j], e[j], t, q.p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}
