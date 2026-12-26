//! zeta(s), zeta(s) - 1 and zeta(s, q) for real s and q, in double-double.

use crate::dd::{ilogb, ldexp, Dd, Scaled};
use crate::elem::{exp, expm1, ln, sincospi};
use crate::gam::gamma_pos;
use crate::tables::*;

pub(crate) type S = Scaled<Dd>;
pub(crate) const ZERO: S = Scaled { v: Dd::ZERO, e: 0 };
/// 2^-110
pub(crate) const NEGLIGIBLE: f64 = 7.70371977754894e-34;
/// An exponent beyond which every value overflows (or, negated, underflows).
pub(crate) const FAR_EXP: i64 = 1 << 46;

/// a/b of the leading doubles, as a double (0 and inf where it leaves the range).
pub(crate) fn ratio(a: Dd, ae: i64, b: Dd, be: i64) -> f64 {
    crate::dd::ldexp(a.hi / b.hi, ae.saturating_sub(be)).abs()
}

/// exp(a l) for a double a and a double-double l; saturates (see `exp`).
pub(crate) fn exp_times(l: Dd, a: f64) -> S {
    let x = l.hi * a;
    if x == 0.0 && (a == 0.0 || l.hi == 0.0) {
        return Scaled { v: Dd::ONE, e: 0 };
    }
    if x.abs() > 1e13 {
        return Scaled { v: Dd::ONE, e: if x > 0.0 { FAR_EXP } else { -FAR_EXP } };
    }
    if a.abs() > 1e150 {
        let k = ilogb(a);
        return exp(l.scale(k).mul_d(a * crate::dd::pow2(-k)));
    }
    exp(l.mul_d(a))
}
/// w^a, w > 0.
pub(crate) fn pow(w: Dd, a: f64) -> S {
    exp_times(ln(w), a)
}

/// Is x an even integer (every double from 2^54 on is)?
pub(crate) fn is_even(x: f64) -> bool {
    (x * 0.5).fract() == 0.0
}

/// (sin, cos)(pi x / 2), with the reduction exact.
pub(crate) fn sincos_half(x: f64) -> (Dd, Dd) {
    // x = 4 m + r: r in (-4, 4), exactly
    let r = x % 4.0;
    let k = r.round();
    let (s, c) = sincospi(Dd::new((r - k) * 0.5));
    match (k as i64).rem_euclid(4) {
        0 => (s, c),
        1 => (c, s.neg()),
        2 => (s.neg(), c.neg()),
        _ => (c.neg(), s),
    }
}

/// When 24 terms of Euler and Maclaurin's formula at w leave less than 2^-107 w^-s:
/// w^47 >= 2^108 prod over j < 48 of |s+j|/(2 pi), or for |s| > 900 the radius 4.92 t (1 + 0.016 log2 t).
pub(crate) struct Far {
    c: f64,
    r: f64,
}
impl Far {
    pub fn new(s: f64) -> Far {
        if s.abs() <= 900.0 {
            let mut c = 3.2451855365842673e32;
            for j in 0..48 {
                c *= (s + j as f64).abs() * 0.15915494309189537;
            }
            return Far { c, r: 1.0 };
        }
        let t = (s.abs() + 24.0) * 0.15915494309189537;
        Far { c: 0.0, r: 4.92 * (1.0 + 0.016 * (ilogb(t) as f64 + 1.0)) * t }
    }
    pub fn reached(&self, w: f64) -> bool {
        if w < self.r {
            return false;
        }
        let w2 = w * w;
        let w4 = w2 * w2;
        let w8 = w4 * w4;
        let w16 = w8 * w8;
        w > 1048576.0 || w16 * w16 * w8 * w4 * w2 * w >= self.c
    }
}

/// w^s times the regular part of zeta(s, w): 1/2 + sum over k <= 24 of B_2k/(2k)! (s)_(2k-1) w^(1-2k), w >= 1.
pub(crate) fn em_sum(s: Dd, w: Dd) -> Dd {
    let u = Dd::ONE.div(w);
    let v = u.sqr();
    let mut p = u.mul(s);
    let mut a = Dd::new(0.5);
    for (i, c) in EM.iter().enumerate() {
        let t = p.mul(*c);
        a = a.add(t);
        if t.hi.abs() < 1e-36 {
            // (the terms fall by at least the factor 4.9^2 where `Far` is reached, or are all 0)
            if p.hi.abs() < 1e-30 {
                break;
            }
        }
        p = next_factor(p, s, u, v, 2.0 * i as f64);
    }
    a
}
/// p u^2 (s+j+1)(s+j+2), v = u^2: (s)_(2k-1) w^(1-2k) from one k to the next, u = 1/w.
pub(crate) fn next_factor(p: Dd, s: Dd, u: Dd, v: Dd, j: f64) -> Dd {
    let (a, b) = (s.add_d(j + 1.0), s.add_d(j + 2.0));
    if s.hi.abs() > 1e100 {
        // (a b can overflow)
        return p.mul(u.mul(a)).mul(u.mul(b));
    }
    p.mul(v).mul(a.mul(b))
}

/// zeta(s, q), q > 0, finite s != 1.
pub(crate) fn zeta_pos(s: f64, q: Dd) -> S {
    if s <= -15.0 {
        return negative(s, q);
    }
    let far = Far::new(s);
    let mut sum = ZERO;
    let mut k = 0u64;
    loop {
        if k & 63 == 63 {
            sagebrush_interrupt::check();
        }
        let w = q.add_d(k as f64);
        let t = pow(w, -s);
        if t.e.abs() >= FAR_EXP / 2 {
            // (s log q is beyond 1e13: the value is infinite or 0, whatever follows)
            return sum.add(t);
        }
        if s > 1.0 && k > 0 {
            // what is left is at most t (1 + w/(s-1))
            let r = ratio(t.v, t.e, sum.v, sum.e);
            if r * (1.0 + w.hi / (s - 1.0)) < NEGLIGIBLE {
                return sum;
            }
        }
        if far.reached(w.hi) {
            let v = sum.add(em(s, w, t));
            // (for s < 0 the powers can cancel; where at least 1/4 of the larger of 1 and q^-s is left they do not)
            if s <= -9.0 && k > 0 && ratio(v.v, v.e, Dd::ONE, pow(q, -s).e.max(0)) < 0.5 {
                return negative(s, q);
            }
            return v;
        }
        sum = sum.add(t);
        k += 1;
    }
}

/// t (w/(s-1) + 1/2 + ...), t = w^-s.
fn em(s: f64, w: Dd, t: S) -> S {
    let lead = Scaled::new(w).times(Dd::ONE.div(Dd::sum(s, -1.0)));
    // (the products of em_sum would overflow; and s/w is negligible or t has saturated)
    let rest = if w.hi > 1e200 { Dd::new(0.5) } else { em_sum(Dd::new(s), w) };
    t.mul(lead.add(Scaled::new(rest)))
}

/// zeta(s, q) for s <= -9, q > 0. With p = 1 - s: directly by Euler and Maclaurin's formula for large q,
/// otherwise by Hurwitz's formula (DLMF 25.11.9) in (0, 1], less the powers between.
fn negative(s: f64, q: Dd) -> S {
    // (for an integer s `Far` asks for little, as the series ends; but its terms cancel for small q)
    if q.hi >= -0.8 * s && Far::new(s).reached(q.hi) {
        return em(s, q, pow(q, -s));
    }
    let p = Dd::sum(1.0, -s);
    // q = q0 + m, 0 < q0 <= 1 (here q < |s|)
    let mut m = q.hi.ceil() - 1.0;
    if q.sub(Dd::new(m)).hi <= 0.0 {
        m -= 1.0;
    }
    let q0 = q.add_d(-m);
    if q0.hi > 1.0 || (q0.hi == 1.0 && q0.lo > 0.0) {
        m += 1.0;
    }
    let q0 = q.add_d(-m);
    if s < -1e11 {
        return huge(s, q, q0);
    }
    let f = hurwitz_formula(s, p, q0);
    let scale = exp(p.mul(LN_2PI).neg()).mul(gamma_pos(p)).times(Dd::new(2.0));
    let mut r = scale.mul(f);
    let mut first: Option<S> = None;
    let mut sum = ZERO;
    let mut j = 1.0;
    while j <= m {
        let t = pow(q.add_d(-j), -s);
        match first {
            None => first = Some(t),
            // the ratio of the terms is falling
            Some(f) if ratio(t.v, t.e, f.v, f.e) < NEGLIGIBLE => break,
            _ => {}
        }
        sum = sum.add(t);
        j += 1.0;
        if j % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
    r = r.add(sum.neg());
    r
}

/// sum over n >= 1 of n^-p cos(pi p/2 - 2 pi n q), p >= 10, 0 < q <= 1.
fn hurwitz_formula(s: f64, p: Dd, q: Dd) -> S {
    let (sp, cp) = sincos_half(s);
    // cos(pi p/2 - x) with p = 1 - s: cos(pi/2 - (pi s/2 + x)) = sin(pi s/2 + x)
    let mut sum = ZERO;
    let mut n = 1.0;
    let mut l = Dd::ZERO;
    while n < 1100.0 {
        // (for huge p only the order of the terms matters)
        let a = if s < -1e11 { Scaled { v: Dd::ONE, e: -4096 * (n as i64) } } else { exp(p.mul(l).neg()) };
        let x = turn(q.mul_d(n));
        let (sx, cx) = sincospi_wide(x.mul_pow2(2.0));
        sum = sum.add(a.times(sp.mul(cx).add(cp.mul(sx))));
        n += 1.0;
        l = ln(Dd::new(n));
        let next = if s < -1e11 { 1e4 * n } else { p.mul(l).hi };
        if s > -15.0 && next > 69.4 {
            // (2^-100: what is left is below n/(p-1) times that)
            break;
        }
        if sum.v.hi != 0.0 && -next * std::f64::consts::LOG2_E < (ilogb(sum.v.hi) + sum.e - 112) as f64 {
            break;
        }
        if sum.v.hi == 0.0 && n > 5.0 {
            break;
        }
    }
    sum
}
/// x less its nearest integer.
pub(crate) fn turn(x: Dd) -> Dd {
    let y = x.add_d(-x.hi.round());
    y.add_d(-y.hi.round())
}
/// (sin, cos)(pi x) for |x| <= 1.
pub(crate) fn sincospi_wide(x: Dd) -> (Dd, Dd) {
    if x.hi > 0.5 {
        let (s, c) = sincospi(x.add_d(-1.0));
        (s.neg(), c.neg())
    } else if x.hi < -0.5 {
        let (s, c) = sincospi(x.add_d(1.0));
        (s.neg(), c.neg())
    } else {
        sincospi(x)
    }
}

/// s < -1e11 and q below the asymptotic range: the value overflows, and only its sign is wanted: that of
/// H = 2 Gamma(p+1) (2 pi)^(-p-1) f less the powers S = (q-1)^p + (q-2)^p + ..., p = -s (SPEC.md, The sign for s < -10^11).
fn huge(s: f64, q: Dd, q0: Dd) -> S {
    let p = -s;
    let f = hurwitz_formula(s, Dd::sum(1.0, -s), q0);
    let below = q.add_d(-1.0);
    if f.v.hi == 0.0 {
        // (s even and q0 = 1/2 or 1: only the powers are left, and q = 2 is not asked here)
        let e = if below.hi > 1.0 { FAR_EXP } else { -FAR_EXP };
        return if below.hi > 0.0 { Scaled { v: Dd::new(-1.0), e } } else { ZERO };
    }
    let far = |v: f64| Scaled { v: Dd::new(v), e: FAR_EXP };
    if f.v.hi < 0.0 || below.hi <= 0.0 {
        return far(f.v.hi.signum());
    }
    // `hurwitz_formula` has 2^(-4096 n) for n^-(p+1); the term n = 1 vanishes for odd s and q0 = 1/4 or 3/4, and n = 2 is then not 0
    let size = f.e + ilogb(f.v.hi);
    let n = if size > -6144 { 1.0 } else { 2.0 };
    let phase = LN2.mul_d((size + 4096 * n as i64) as f64).add(ln(Dd::new(ldexp(f.v.hi, -ilogb(f.v.hi)))));
    // log(H/S)/p but for the terms below, which are at most 1500 in all
    let l = ln(Dd::new(n)).add(LN_2PI);
    let d = ln(Dd::new(p)).sub(ln(below)).sub(l).add_d(-1.0);
    if d.hi.abs() > 1e-6 {
        return far(d.hi.signum());
    }
    // Stirling's formula for Gamma(p+1), and S = (q-1)^p/(1 - exp(-p/(q-1)))
    let rest = ln(Dd::new(p)).add(LN_2PI).mul_pow2(0.5).sub(l).add(LN2).add(phase).add_d(1.0 / (12.0 * p));
    let tail = exp(Dd::new(-p / below.hi));
    let v = d.mul_d(p).add(rest).add_d(-ldexp(tail.v.hi, tail.e));
    far(if v.hi > 0.0 { 1.0 } else { -1.0 })
}

/// zeta(s) - 1 for s >= -1, s != 1: relatively accurate for large s.
fn zetac_right(s: f64) -> S {
    zeta_pos(s, Dd::new(2.0))
}

/// zeta(s) for finite s != 1.
pub(crate) fn riemann(s: f64) -> S {
    if s >= -1.0 {
        return zetac_right(s).add(Scaled::new(Dd::ONE));
    }
    // 2 (2 pi)^(s-1) sin(pi s/2) Gamma(1-s) zeta(1-s) (DLMF 25.4.2)
    let sn = sincos_half(s).0;
    if sn.hi == 0.0 {
        return ZERO;
    }
    if s < -1e4 {
        return Scaled { v: sn, e: FAR_EXP };
    }
    let p = Dd::sum(1.0, -s);
    // (zeta at the double-double p: 1 + sum n^-p, or Euler and Maclaurin's formula)
    let z = riemann_dd(p);
    exp(p.mul(LN_2PI).neg()).mul(gamma_pos(p)).times(sn).times(z).times(Dd::new(2.0))
}
/// zeta(p) for a double-double p >= 2.
fn riemann_dd(p: Dd) -> Dd {
    let mut sum = Dd::ONE;
    let mut n = 2.0;
    while n < 14.0 {
        let t = exp(p.mul(ln(Dd::new(n))).neg());
        if t.e < -112 {
            return sum;
        }
        sum = sum.add(t.v.scale(t.e));
        n += 1.0;
    }
    // (at p <= 40, from 14 on: Far needs less than 14 only for p below about 1, so climb on)
    let far = Far::new(p.hi);
    loop {
        let w = Dd::new(n);
        let t = exp(p.mul(ln(w)).neg());
        if t.e < -120 {
            return sum;
        }
        let t = t.v.scale(t.e);
        if far.reached(n) {
            return sum.add(t.mul(w.div(p.add_d(-1.0)).add(em_sum(p, w))));
        }
        sum = sum.add(t);
        n += 1.0;
    }
}
/// zeta(s) - 1.
pub(crate) fn riemann_c(s: f64) -> S {
    if s >= -1.0 {
        return zetac_right(s);
    }
    riemann(s).add(Scaled::new(Dd::new(-1.0)))
}

/// zeta(s, 1+q) = zeta(s) - s q zeta(s+1) + s (s+1)/2 q^2 zeta(s+2) - ..., s <= -1/2, 0 < q < 2^-60, by two terms:
/// relatively accurate also for even s, where zeta(s) = 0 (there s + 1 is exact, and what is left out is
/// below 3 q of the second term); for other s it is below 2^-115 of the first.
fn beyond_one(s: f64, q: f64) -> S {
    riemann(s).add(riemann(s + 1.0).mul(Scaled::new(Dd::new(q))).times(Dd::new(-s)))
}

/// zeta(s, q) for finite s != 1 and finite q; None where it is not real or has a pole.
pub(crate) fn hurwitz(s: f64, q: f64) -> Option<S> {
    if q == 1.0 {
        return Some(riemann(s));
    }
    if q == 2.0 {
        return Some(riemann_c(s));
    }
    if q == 0.5 && s < 1.0 {
        // (2^s - 1) zeta(s)
        let c = if s > -100.0 { expm1(LN2.mul_d(s)) } else { Dd::new(-1.0) };
        return Some(riemann(s).times(c));
    }
    let tiny = q.abs() < 8.673617379884035e-19 && s <= -0.5;
    if q > 0.0 {
        return Some(if tiny { pow(Dd::new(q), -s).add(beyond_one(s, q)) } else { zeta_pos(s, Dd::new(q)) });
    }
    if q == 0.0 {
        // the term q^-s vanishes in the limit for s < 0; zeta(0, q) = 1/2 - q
        return if s < 0.0 { Some(riemann(s)) } else if s == 0.0 { Some(Scaled::new(Dd::new(0.5))) } else { None };
    }
    if s != s.floor() {
        return None;
    }
    let even = is_even(s);
    if s <= 0.0 {
        // Bernoulli polynomials: zeta(s, q) = (-1)^(1-s) zeta(s, 1-q)
        let r = if q == -1.0 { riemann_c(s) } else if tiny { beyond_one(s, -q) } else { zeta_pos(s, Dd::sum(1.0, -q)) };
        return Some(if even { r.neg() } else { r });
    }
    if q == q.floor() {
        return None;
    }
    // m = ceil(-q), r = q + m in (0, 1):
    // zeta(s, q) = zeta(s, r) + (-1)^s (zeta(s, 1-r) - zeta(s, 1-q))
    if !even && (2.0 * q).fract() == 0.0 {
        // (q is no integer, so it is an odd multiple of 1/2; q - floor(q) would round to 1/2 next to -1/2)
        // zeta(s, 1/2) - zeta(s, 1/2) + zeta(s, 1-q)
        return Some(zeta_pos(s, Dd::sum(1.0, -q)));
    }
    let m = -q.floor();
    let r = Dd::sum(m, q);
    if !even && s > 8796093022208.0 {
        // s > 2^43: both r^-s and (1-r)^-s can be beyond the exponents that `exp_times` keeps in order. The nearest pole decides:
        // the value is an infinity with the sign of 1/2 - r (SPEC.md, Odd s and q < 0)
        return Some(Scaled { v: Dd::new(-r.add_d(-0.5).hi.signum()), e: FAR_EXP });
    }
    let a = zeta_pos(s, r);
    let b = zeta_pos(s, Dd::sum(1.0 - m, -q)).add(zeta_pos(s, Dd::sum(1.0, -q)).neg());
    Some(a.add(if even { b } else { b.neg() }))
}

/// zeta(1+e) - 1/e, |e| <= 1/2 (Euler's constant at 0).
pub(crate) fn regular_at_one(e: f64, n: usize, lns: &[Dd]) -> Dd {
    // sum j^(-1-e), j < n, + (n^-e - 1)/e + n^(-1-e) (1/2 + ...)
    let mut sum = Dd::ONE;
    for (j, l) in lns.iter().enumerate().take(n).skip(2) {
        let t = exp(l.mul_d(-e));
        sum = sum.add(t.v.scale(t.e).div(Dd::new(j as f64)));
    }
    let l = lns[n.min(lns.len() - 1)];
    let x = l.mul_d(-e);
    let c = if e == 0.0 { l.neg() } else { expm1(x).div(Dd::new(e)) };
    let w = Dd::new(n as f64);
    let t = exp(x);
    sum.add(c).add(t.v.scale(t.e).div(w).mul(em_sum(Dd::sum(1.0, e), w)))
}
