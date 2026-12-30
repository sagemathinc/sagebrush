//! Independent checks of values of M(a, b, z), U(a, b, x) and 0F1(b; z), in integers: fixed point with a
//! few hundred fractional bits.  Nothing here is shared with the pack's src/.
//!
//! - M and 0F1: the power series, summed again; the value must agree to `ulps` units of 2^-53 relative.
//! - U: three values U(a, b, x), U(a+1, b+1, x), U(a+2, b+2, x) must satisfy the Wronskian with M
//!   (DLMF 13.2.34 with 13.3.15 and 13.3.22) and the relation 13.3.14.  Each residual is measured against
//!   its largest term.
//!
//! Range: |a|, |b| <= 400, |z| <= 400, arguments that are multiples of 2^-200; b not 0, -1, -2, ...

use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

/// x 2^s as an integer, for a double x that is a multiple of 2^-s
fn int(x: f64, s: u32) -> Option<BigInt> {
    if !x.is_finite() || x.abs() > 1e300 {
        return None;
    }
    if x == 0.0 {
        return Some(BigInt::zero());
    }
    let bits = x.to_bits();
    let ex = ((bits >> 52) & 0x7ff) as i64;
    let (m, e) = if ex == 0 { (bits & ((1 << 52) - 1), -1074) } else { ((bits & ((1 << 52) - 1)) | (1 << 52), ex - 1075) };
    let m = BigInt::from(if x < 0.0 { -(m as i64) } else { m as i64 });
    let k = e + s as i64;
    if k >= 0 {
        Some(m << k as u64)
    } else {
        let q = &m >> (-k) as u64;
        if (&q << (-k) as u64) == m { Some(q) } else { None }
    }
}
const S: u32 = 200;
type Cx = (BigInt, BigInt);

/// sum (a)_k / (b)_k z^k / k! 2^f (a: None for 0F1)
fn series(a: Option<f64>, b: f64, z: (f64, f64), f: u32) -> Option<Cx> {
    let r = z.0.abs().max(z.1.abs());
    if a.unwrap_or(0.0).abs() > 402.0 || b.abs() > 402.0 || r > 400.0 {
        return None;
    }
    let one = BigInt::from(1) << S;
    let (mut an, mut bn) = (match a { Some(a) => int(a, S)?, None => one.clone() }, int(b, S)?);
    let (x, y) = (int(z.0, S)?, int(z.1, S)?);
    let (mut t, mut s) = ((BigInt::from(1) << f, BigInt::zero()), (BigInt::from(1) << f, BigInt::zero()));
    for k in 0..200_000u64 {
        if bn.is_zero() {
            return None;
        }
        let d = &bn * BigInt::from(k + 1) << S;
        let (p, q) = (&t.0 * &an, &t.1 * &an);
        t = ((&p * &x - &q * &y) / &d, (&p * &y + &q * &x) / &d);
        s = (s.0 + &t.0, s.1 + &t.1);
        if a.is_some() {
            an += &one;
        }
        bn += &one;
        if t.0.is_zero() && t.1.is_zero() && (k as f64) > 2.0 * r + 1000.0 {
            return Some(s);
        }
    }
    None
}
fn near(v: &Cx, w: &Cx, ulps: u64) -> Result<(), String> {
    // |v - w| <= ulps 2^-53 |w|, in the maximum norm of the parts
    let d = (&v.0 - &w.0).abs().max((&v.1 - &w.1).abs());
    let n = w.0.abs().max(w.1.abs());
    if (d.clone() << 53u32) <= n.clone() * BigInt::from(ulps) {
        Ok(())
    } else {
        Err(format!("off by about {:.3e} units of 2^-53", (d.to_f64().unwrap_or(f64::MAX) / n.to_f64().unwrap_or(1.0)) * 9007199254740992.0))
    }
}
/// enough fractional bits: the largest term is below e^(2 sqrt(|a z|) + |z|) or so for moderate b; the
/// caller's answer is compared at two precisions, so a loss would show
fn two(a: Option<f64>, b: f64, z: (f64, f64)) -> Result<Cx, String> {
    let e = "outside the check's range";
    let lo = series(a, b, z, 3000).ok_or(e)?;
    let hi = series(a, b, z, 3400).ok_or(e)?;
    near(&(lo.0 << 400u32, lo.1 << 400u32), &hi, 1).map_err(|_| "the check's own series is not accurate here".to_string())?;
    Ok(hi)
}
fn fixed(v: (f64, f64)) -> Result<Cx, String> {
    match (int(v.0, 3400), int(v.1, 3400)) {
        (Some(x), Some(y)) => Ok((x, y)),
        _ => Err("the value is not finite".into()),
    }
}
/// M(a, b, x + iy) = v to `ulps`?
pub fn check_m(a: f64, b: f64, z: (f64, f64), v: (f64, f64), ulps: u64) -> Result<(), String> {
    near(&fixed(v)?, &two(Some(a), b, z)?, ulps)
}
/// 0F1(b; x + iy) = v to `ulps`?
pub fn check_0f1(b: f64, z: (f64, f64), v: (f64, f64), ulps: u64) -> Result<(), String> {
    near(&fixed(v)?, &two(None, b, z)?, ulps)
}

// ---- log, exp and Gamma with G fractional bits, for the Wronskian
const G: u32 = 320;
fn mul(a: &BigInt, b: &BigInt) -> BigInt {
    (a * b) >> G
}
fn one() -> BigInt {
    BigInt::from(1) << G
}
/// log(p/q) by 2 atanh((p - q)/(p + q)) for p/q in [1/2, 2]
fn log_ratio(p: &BigInt, q: &BigInt) -> BigInt {
    let s = ((p - q) << G) / (p + q);
    let s2 = mul(&s, &s);
    let (mut t, mut r) = (s.clone(), s);
    for k in 1..400u32 {
        t = mul(&t, &s2);
        r += &t / BigInt::from(2 * k + 1);
        if t.is_zero() || t == BigInt::from(-1) {
            break;
        }
    }
    r << 1u32
}
fn log(x: &BigInt) -> BigInt {
    // x > 0
    let k = x.bits() as i64 - G as i64;
    let o = one();
    let m = if k >= 0 { x >> k as u64 } else { x << (-k) as u64 };
    log_ratio(&m, &o) + log_ratio(&BigInt::from(2), &BigInt::from(1)) * BigInt::from(k)
}
/// (m, k): e^x = m 2^k
fn exp(x: &BigInt) -> (BigInt, i64) {
    let l2 = log_ratio(&BigInt::from(2), &BigInt::from(1));
    let k = (x / &l2).to_i64().unwrap_or(0);
    let r = (x - &l2 * BigInt::from(k)) >> 16u32;
    let (mut t, mut s) = (one(), one());
    for j in 1..80u32 {
        t = mul(&t, &r) / BigInt::from(j);
        s += &t;
    }
    for _ in 0..16 {
        s = mul(&s, &s);
    }
    (s, k)
}
/// 1/Gamma(x) = m 2^k, x 2^G given, x > -402: (x)_n / Gamma(x + n), x + n >= 60, Stirling's series
fn rgamma(x: &BigInt) -> (BigInt, i64) {
    let (mut y, mut p, o, big) = (x.clone(), one(), one(), BigInt::from(60) << G);
    let mut e = 0i64;
    while y < big {
        p = mul(&p, &y);
        y += &o;
        // (kept near 1)
        if !p.is_zero() {
            let d = p.bits() as i64 - G as i64;
            p = if d >= 0 { p >> d as u64 } else { p << (-d) as u64 };
            e += d;
        }
    }
    // B_2 ... B_40 by the recurrence sum_j C(m+1, j) B_j = 0, in fixed point
    let mut b: Vec<BigInt> = vec![one()];
    for m in 1..=40u32 {
        let (mut c, mut s) = (BigInt::from(1), BigInt::zero());
        for (j, bj) in b.iter().enumerate() {
            s += bj * &c;
            c = c * BigInt::from(m + 1 - j as u32) / BigInt::from(j as u32 + 1);
        }
        b.push(-s / BigInt::from(m + 1));
    }
    let iy = (&o << G) / &y;
    let (i2, mut pw, mut s) = (mul(&iy, &iy), iy, BigInt::zero());
    for k in 1..=20u32 {
        s += mul(&b[2 * k as usize], &pw) / BigInt::from(2 * k * (2 * k - 1));
        pw = mul(&pw, &i2);
    }
    // pi by Machin's formula
    let at = |n: u32| {
        let (mut t, mut r) = (&o / BigInt::from(n), BigInt::zero());
        for k in 0..200u32 {
            let q = &t / BigInt::from(2 * k + 1);
            r = if k % 2 == 0 { r + q } else { r - q };
            t /= BigInt::from(n * n);
        }
        r
    };
    let pi = at(5) * BigInt::from(16) - at(239) * BigInt::from(4);
    let half = &o >> 1u32;
    let lg = mul(&(&y - half), &log(&y)) - &y + (log(&(pi << 1u32)) >> 1u32) + s;
    let (m, k) = exp(&-lg);
    (mul(&m, &p), k + e)
}

/// Do u = [U(a, b, x), U(a+1, b+1, x), U(a+2, b+2, x)] satisfy their identities to `ulps`?  a + 1 and
/// a + 2, b + 1 and b + 2 must be exact in doubles.  x > 0.
pub fn check_u(a: f64, b: f64, x: f64, u: [f64; 3], ulps: u64) -> Result<(), String> {
    if !(x > 0.0) || (a + 2.0) - 2.0 != a || (b + 2.0) - 2.0 != b || (a + 1.0) - 1.0 != a || (b + 1.0) - 1.0 != b {
        return Err("outside the check's range".into());
    }
    let r = |v: f64| int(v, S).map(|n| n << (G - S));
    let (Some(ia), Some(ib), Some(ix)) = (r(a), r(b), r(x)) else { return Err("outside the check's range".into()) };
    // values scaled by one power of 2, so that the largest is near 1
    let top = u.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if !top.is_finite() || top == 0.0 || top < 1e-280 || top > 1e280 {
        return Err("the values are 0, not finite, or outside the check's range".into());
    }
    let k = (top.to_bits() >> 52) as i64 - 1023;
    let get = |v: f64| int(v, 1400).map(|n| { let s = 1400 - G as i64 + k; if s >= 0 { n >> s as u64 } else { n << (-s) as u64 } }).unwrap_or_default();
    let v = [get(u[0]), get(u[1]), get(u[2])];
    let test = |t: &[BigInt], what: &str| {
        let s: BigInt = t.iter().fold(BigInt::zero(), |s, x| s + x);
        let m = t.iter().map(|x| x.abs()).max().unwrap_or_default();
        if (s.abs() << 53u32) <= m.clone() * BigInt::from(ulps) { Ok(()) } else { Err(format!("{what} fails by {:.3e} units of 2^-53", s.to_f64().unwrap_or(f64::MAX) / m.to_f64().unwrap_or(1.0) * 9007199254740992.0)) }
    };
    // (a+1) x U2 + (x - b) U1 - U0 = 0
    test(&[mul(&mul(&(&ia + one()), &ix), &v[2]), mul(&(&ix - &ib), &v[1]), -&v[0]], "13.3.14")?;
    // M(a, b) U1 + M(a+1, b+1) U0 / b = Gamma(b) x^-b e^x / Gamma(a+1)
    let m0 = two(Some(a), b, (x, 0.0))?.0 >> (3400 - G);
    let m1 = two(Some(a + 1.0), b + 1.0, (x, 0.0))?.0 >> (3400 - G);
    let t0 = mul(&m0, &v[1]);
    let t1 = (mul(&m1, &v[0]) << G) / &ib;
    let (g, h) = (rgamma(&(&ia + one())), rgamma(&ib));
    let (e, ek) = exp(&(&ix - mul(&ib, &log(&ix))));
    let w = (mul(&g.0, &e) << G) / &h.0;
    let s = g.1 + ek - h.1 - k;
    let w = if s >= 0 { w << s as u64 } else { w >> (-s) as u64 };
    test(&[t0, t1, -w], "the Wronskian")
}
