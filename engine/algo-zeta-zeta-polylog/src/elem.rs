//! Elementary functions in double-double: exp, expm1, log, atan2, sin and cos, by table reduction
//! and a short series, taken from the pack spf.gamma-complex (src/elem.rs there). The reductions are
//! derived in PROVENANCE.md. The errors stated are estimates from the bounds of dd.rs and the first
//! term left out; tests/ measure the results that use them.
use crate::dd::{ilogb, two_prod, Cd, Dd, Num, Scaled};
use crate::tables::*;

/// a_0 + a_1 v + ... : the terms from `cut` on in doubles (the caller sees to it that they are
/// below 2^-53 of the sum), the others in double-double.
#[inline]
fn poly(a: &[Dd], v: Dd, cut: usize) -> Dd {
    let cut = cut.min(a.len());
    let mut t = 0.0;
    for c in a[cut..].iter().rev() {
        t = t * v.hi + c.hi;
    }
    let mut s = Dd::new(t);
    for c in a[..cut].iter().rev() {
        s = s.mul(v).add(*c);
    }
    s
}

/// The same for either kind of number.
pub(crate) fn horner<T: Num>(a: &[Dd], v: T, cut: usize) -> T {
    let cut = cut.min(a.len());
    let (x, y) = (v.re().hi, v.im().hi);
    let (mut p, mut q) = (0.0, 0.0);
    for c in a[cut..].iter().rev() {
        let t = p * x - q * y + c.hi;
        q = p * y + q * x;
        p = t;
    }
    let mut s = T::real(Dd::new(p));
    if q != 0.0 {
        s = s.with_im(q);
    }
    for c in a[..cut].iter().rev() {
        s = s.mul(v).add_r(*c);
    }
    s
}

/// exp(x) = m 2^e, m in about [0.99, 2); relative error below 2^-101 + 2^-105 |x|.
/// Beyond |x| = 2^45 the exponent saturates at a size that overflows or underflows any use.
pub(crate) fn exp(x: Dd) -> Scaled<Dd> {
    if x.hi.abs() > 35184372088832.0 {
        return Scaled { v: Dd::ONE, e: if x.hi > 0.0 { 1 << 46 } else { -(1 << 46) } };
    }
    let n = (x.hi * INV_LN2_64).round();
    let r = reduce(x, n, &LN2_64);
    // (|r| <= log(2)/128 = 0.0055)
    let p = poly(&INV_FACT[..13], r, 6);
    let n = n as i64;
    Scaled { v: EXP2[(n & 63) as usize].mul(p), e: n >> 6 }
}

/// x - n (c0 + c1 + c2), n an integer.
#[inline]
fn reduce(x: Dd, n: f64, c: &[f64; 3]) -> Dd {
    let (p, e) = two_prod(n, c[0]);
    let (q, f) = two_prod(n, c[1]);
    Dd::sum(x.hi, -p).add(Dd::sum(x.lo, -e)).add(Dd::sum(-q, -f)).add_d(-n * c[2])
}

/// exp(x) - 1 for x <= 1, relatively accurate.
pub(crate) fn expm1(x: Dd) -> Dd {
    if x.hi.abs() < 0.0078125 {
        return poly(&INV_FACT[1..15], x, 6).mul(x);
    }
    if x.hi < -80.0 {
        return Dd::new(-1.0);
    }
    let s = exp(x);
    s.v.scale(s.e).add_d(-1.0)
}

/// 2 atanh(f/(2+f)) = log(1+f) for |f| <= 1/64, relatively accurate.
fn log_near(f: Dd) -> Dd {
    let s = f.div(f.add_d(2.0));
    poly(&INV_ODD[..9], s.sqr(), 4).mul(s).mul_pow2(2.0)
}

/// log(x), x > 0; absolute error below 2^-104 max(1, |log x|), relative near x = 1.
pub(crate) fn ln(x: Dd) -> Dd {
    let mut e = ilogb(x.hi);
    let mut m = x.scale(-e);
    if m.hi >= 1.5 {
        m = m.mul_pow2(0.5);
        e += 1;
    }
    let j = ((m.hi * 64.0).round() as usize).clamp(48, 96) - 48;
    let f = m.mul_d(LOG_C[j]).add_d(-1.0);
    let l = log_near(f).add(LOG_T[j]);
    if e == 0 { l } else { LN2.mul_d(e as f64).add(l) }
}

/// log(1 + w), w > -1, relatively accurate.
pub(crate) fn ln1p(w: Dd) -> Dd {
    if w.hi.abs() <= 0.015625 {
        log_near(w)
    } else {
        ln(w.add_d(1.0))
    }
}

/// The argument of x + iy in [-pi, pi]; relatively accurate for x > 0. (x, y) is not (0, 0).
pub(crate) fn atan2(y: Dd, x: Dd) -> Dd {
    let (ya, xa) = (if y.hi < 0.0 { y.neg() } else { y }, if x.hi < 0.0 { x.neg() } else { x });
    let swap = ya.hi > xa.hi;
    let (n, d) = if swap { (xa, ya) } else { (ya, xa) };
    let j = (n.hi / d.hi * 64.0).round();
    let t = if j == 0.0 {
        n.div(d)
    } else {
        // (n/d - j/64) / (1 + n j / (64 d))
        n.mul_pow2(64.0).sub(d.mul_d(j)).div(d.mul_pow2(64.0).add(n.mul_d(j)))
    };
    // atan t = t - t^3/3 + ..., |t| <= 1/128: the coefficients of atanh at -t^2
    let mut a = poly(&INV_ODD[..9], t.sqr().neg(), 4).mul(t).add(ATAN[(j as usize).min(64)]);
    if swap {
        a = PI.mul_pow2(0.5).sub(a);
    }
    if x.hi < 0.0 {
        a = PI.sub(a);
    }
    if y.hi < 0.0 { a.neg() } else { a }
}

/// (sin x, cos x) for |x| <= 2^45; absolute error below 2^-103 + 2^-105 |x|, and sin is
/// relatively accurate for |x| <= pi/4.
pub(crate) fn sincos(x: Dd) -> (Dd, Dd) {
    let k = (x.hi * TWO_OVER_PI).round();
    let r = if k == 0.0 { x } else { reduce(x, k, &HALF_PI3) };
    let j = (r.hi * 32.0).round();
    let d = r.add_d(-j / 32.0);
    let v = d.sqr();
    let w = v.neg();
    // sin d and cos d from 1/k!, |d| <= 1/64
    let odd = [INV_FACT[1], INV_FACT[3], INV_FACT[5], INV_FACT[7], INV_FACT[9], INV_FACT[11], INV_FACT[13], INV_FACT[15]];
    let even = [INV_FACT[0], INV_FACT[2], INV_FACT[4], INV_FACT[6], INV_FACT[8], INV_FACT[10], INV_FACT[12], INV_FACT[14]];
    let sd = poly(&odd, w, 4).mul(d);
    let cd = poly(&even, w, 4);
    let i = (j.abs() as usize).min(26);
    let (s, c) = if i == 0 {
        (sd, cd)
    } else {
        let (sj, cj) = (if j < 0.0 { SIN[i].neg() } else { SIN[i] }, COS[i]);
        (sj.mul(cd).add(cj.mul(sd)), cj.mul(cd).sub(sj.mul(sd)))
    };
    match (k as i64) & 3 {
        0 => (s, c),
        1 => (c, s.neg()),
        2 => (s.neg(), c.neg()),
        _ => (c.neg(), s),
    }
}

/// The principal logarithm of z != 0.
pub(crate) fn cln(z: Cd) -> Cd {
    let e = z.exponent();
    let (z, e) = if e.abs() > 200 { (z.scale(-e), e) } else { (z, 0) };
    let mut re = ln(z.re.sqr().add(z.im.sqr())).mul_pow2(0.5);
    if e != 0 {
        re = re.add(LN2.mul_d(e as f64));
    }
    Cd { re, im: atan2(z.im, z.re) }
}

/// log(1 + w) for |w| <= 1/4.
pub(crate) fn cln1p(w: Cd) -> Cd {
    let t = w.re.mul_pow2(2.0).add(w.re.sqr().add(w.im.sqr()));
    Cd { re: ln1p(t).mul_pow2(0.5), im: atan2(w.im, w.re.add_d(1.0)) }
}

/// exp(z) for |Im z| <= 2^45.
pub(crate) fn cexp(z: Cd) -> Scaled<Cd> {
    let m = exp(z.re);
    let (s, c) = sincos(z.im);
    Scaled { v: Cd { re: c.mul(m.v), im: s.mul(m.v) }, e: m.e }
}

/// (sin pi r, cos pi r) for |r| <= 1/2; both relatively accurate, exact at 0 and 1/2.
pub(crate) fn sincospi(r: Dd) -> (Dd, Dd) {
    if r.hi.abs() <= 0.25 {
        return sincos(PI.mul(r));
    }
    // (1/2 - |r| is exact enough: relatively accurate near 1/2)
    let neg = r.hi < 0.0;
    let q = Dd::new(0.5).sub(if neg { r.neg() } else { r });
    let (c, s) = sincos(PI.mul(q));
    (if neg { s.neg() } else { s }, c)
}
