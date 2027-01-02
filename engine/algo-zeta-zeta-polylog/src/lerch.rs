//! Lerch's Phi(z, s, a) = sum over k >= 0 of z^k (k+a)^-s, a > 0, where a simple method is enough: |z| <= 1/2,
//! z = -1, and a = 1. See SPEC.md, Lerch's Phi.

use crate::dd::{ilogb, ldexp, Cd, Dd, Num, Scaled};
use crate::elem::{exp, ln, ln1p};
use crate::gam::gamma_pos;
use crate::hurwitz::{exp_times, is_even, next_factor, pow, ratio, riemann, sincospi_wide, turn, Far, FAR_EXP, NEGLIGIBLE, S, ZERO};
use crate::polylog::{polylog, C};
use crate::tables::*;

type Parts = (S, S);

/// Phi(x + iy, s, a), y >= 0, z not 1 or -1: the parts. None: not covered, or the terms cancel too far.
pub(crate) fn lerch(x: f64, y: f64, s: f64, a: f64) -> Option<Parts> {
    if x.abs() <= 0.5 && y <= 0.5 && x * x + y * y <= 0.25 {
        let v = series(x, y, s, a);
        if v.is_some() || a != 1.0 {
            return v;
        }
    }
    if a != 1.0 || s < -1099511627776.0 {
        return None;
    }
    // Li_s(z)/z = Li_s(z) conj(z)/|z|^2, z = (xs + i ys) 2^e
    let (re, im) = polylog(s, x, y)?;
    let e = ilogb(x.abs().max(y));
    let (xs, ys) = (Dd::new(ldexp(x, -e)), scaled(y));
    let ys = Scaled { v: ys.v, e: ys.e - e };
    let n = Scaled { v: xs.sqr(), e: 0 }.add(ys.mul(ys)).inv();
    let n = Scaled { v: n.v, e: n.e - e };
    Some((re.times(xs).add(im.mul(ys)).mul(n), im.times(xs).add(re.mul(ys).neg()).mul(n)))
}
/// y of any size, with its exponent apart.
pub(crate) fn scaled(y: f64) -> S {
    if y == 0.0 {
        return ZERO;
    }
    let e = ilogb(y);
    Scaled { v: Dd::new(ldexp(y, -e)), e }
}
/// log2 of the size, roughly.
fn size(c: C) -> i64 {
    if c.v.re.hi == 0.0 && c.v.im.hi == 0.0 { i64::MIN / 2 } else { c.v.exponent().saturating_add(c.e) }
}

/// A sum of non-negative doubles, each with an exponent of its own.
struct Total {
    v: f64,
    e: i64,
}
impl Total {
    fn add(&mut self, v: f64, e: i64) {
        if e > self.e {
            self.v = ldexp(self.v, self.e.saturating_sub(e));
            self.e = e;
        }
        self.v += ldexp(v, e.saturating_sub(self.e));
    }
}
/// An estimate of the relative error of exp(-s l) as `pow` has it: 2^-101 + 2^-102 |s l| (SPEC.md, Rounding).
fn power_error(s: f64, l: Dd) -> f64 {
    3.944304526105059e-31 + 1.9721522630525295e-31 * (s * l.hi).abs().min(17592186044416.0)
}
/// The defining series, |z| <= 1/2, at most 5000 terms. The errors of the terms are added up; None if they come to more
/// than 2^-54 of the sum.
fn series(x: f64, y: f64, s: f64, a: f64) -> Option<Parts> {
    let part = |c: C| (Scaled { v: c.v.re, e: c.e }, Scaled { v: c.v.im, e: c.e });
    let l = ln(Dd::new(a));
    if x == 0.0 && y == 0.0 {
        return Some((exp_times(l, -s), ZERO));
    }
    // where a^-s is beyond 2^(10^12), the terms are taken relative to it: powers that large would lose their order
    let apart = s < 0.0 && l.hi * -s > 1e12;
    let l = if apart { Dd::ZERO } else { l };
    let first = exp_times(l, -s);
    let e = ilogb(x.abs().max(y));
    let z = Scaled { v: Cd { re: Dd::new(ldexp(x, -e)), im: Dd::new(ldexp(y, -e)) }, e };
    let r = ldexp(z.v.abs(), e);
    // (the terms from k = 1 on are summed apart: next to them the first can be large, and it is real)
    let mut sum = Scaled { v: Cd::real(Dd::ZERO), e: 0 };
    let mut err = Total { v: 0.0, e: i64::MIN / 2 };
    err.add(first.v.hi.abs() * power_error(s, l), first.e);
    let mut zk = z;
    let mut k = 1.0;
    loop {
        let w = Dd::sum(k, a);
        let (l, p) = if apart { log_ratio(k, a, -s) } else { (ln(w), -s) };
        let c = exp_times(l, p);
        let t = zk.mul(Scaled { v: Cd::real(c.v), e: c.e });
        sum = sum.add(t);
        // (2^-102 for each product in z^k, 2^-104 for the addition)
        err.add(t.v.abs() * (power_error(p, l) + k * 1.9721522630525295e-31), t.e);
        err.add(sum.v.abs() * 4.930380657631324e-32, sum.e);
        // the ratio of the next two terms is r (1 + 1/(k+a))^-s; it falls for s < 0
        let q = if s < 0.0 { r * step(w, -s) } else { r };
        if q < 0.75 && size(t) < size(sum) - 113 {
            break;
        }
        if k > 5e3 {
            return None;
        }
        zk = zk.mul(z);
        k += 1.0;
        if k % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
    let (re, im) = part(sum);
    let re = first.add(re);
    let out = |v: S| if apart { Scaled { v: v.v, e: v.e.saturating_add(FAR_EXP) } } else { v };
    let e = if im.v.hi == 0.0 { re.e } else if re.v.hi == 0.0 { im.e } else { re.e.max(im.e) };
    let whole = Cd { re: re.v.scale(re.e - e), im: im.v.scale(im.e - e) }.abs();
    // (2^-54)
    (ldexp(err.v, err.e.saturating_sub(e)) <= 5.551115123125783e-17 * whole).then(|| (out(re), out(im)))
}
/// (l, q) with q l = p log((k+a)/a), a > 1.
fn log_ratio(k: f64, a: f64, p: f64) -> (Dd, f64) {
    if a < 1e100 {
        return (ln1p(Dd::new(k).div(Dd::new(a))), p);
    }
    // log(1 + k/a) = k/a here; a and p can be near the largest double
    let e = ilogb(a);
    (Dd::new(k).div(Dd::new(ldexp(a, -e))), ldexp(p, -e))
}

/// (1 + 1/w)^p as a double, p > 0.
fn step(w: Dd, p: f64) -> f64 {
    if w.hi > 1e200 {
        // (log(1 + 1/w) = 1/w; the double-double division would overflow)
        let x = exp(Dd::new(p / w.hi));
        return ldexp(x.v.hi, x.e);
    }
    let x = exp_times(ln1p(Dd::ONE.div(w)), p);
    ldexp(x.v.hi, x.e)
}

/// Phi(-1, s, a) = sum (-1)^k (k+a)^-s.
pub(crate) fn alternating(s: f64, a: f64) -> Option<S> {
    if a < 8.673617379884035e-19 && s <= -0.5 {
        // a^-s - Phi(-1, s, 1+a), and Phi(-1, s, 1+a) = eta(s) - s a eta(s+1) + ..., relatively accurate where eta(s) = 0
        if s < -1000.0 {
            return None;
        }
        let d = eta(s + 1.0).mul(scaled(a)).times(Dd::new(s));
        return Some(pow(Dd::new(a), -s).add(eta(s).neg()).add(d));
    }
    if s < 0.0 {
        // the exact zeros of Euler's polynomials E_n(a)/2, n = -s: a = 1 for even n, a = 1/2 for odd n
        if a == 1.0 && s >= -1000.0 {
            return Some(eta(s));
        }
        if a == 0.5 && s == s.floor() && !is_even(s) {
            return Some(ZERO);
        }
    }
    // (the terms of Boole's formula at w are those of Euler and Maclaurin's at w/2, about)
    let far = Far::new(s);
    if far.reached(0.5 * a) && a >= -1.6 * s {
        return Some(boole(s, Dd::new(a), pow(Dd::new(a), -s)));
    }
    if s <= -9.0 {
        return if s < -1000.0 { None } else { Some(fourier(s, a)) };
    }
    let (mut sum, mut k) = (ZERO, 0.0);
    loop {
        let w = Dd::sum(k, a);
        let mut t = pow(w, -s);
        let odd = k % 2.0 != 0.0;
        if far.reached(0.5 * w.hi) {
            let b = boole(s, w, t);
            return Some(sum.add(if odd { b.neg() } else { b }));
        }
        // (for s > 0 the terms fall, and what is left is below the last)
        let last = s > 0.0 && k > 0.0 && ratio(t.v, t.e, sum.v, sum.e) < NEGLIGIBLE;
        if odd {
            t = t.neg();
        }
        sum = sum.add(t);
        // (beyond FAR_EXP the value is infinite or 0, whatever follows)
        if last || t.e.abs() >= FAR_EXP / 2 {
            return Some(sum);
        }
        k += 1.0;
        if k % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
}
/// eta(s) = (1 - 2^(1-s)) zeta(s), s <= 1/2.
pub(crate) fn eta(s: f64) -> S {
    let c = exp(LN2.mul(Dd::sum(1.0, -s)));
    riemann(s).mul(Scaled { v: c.v.neg(), e: c.e }.add(Scaled::new(Dd::ONE)))
}

/// Boole's formula (DLMF 24.17.1 for x^-s): t (1/2 + sum over k <= 24 of (4^k - 1) B_2k/(2k)! (s)_(2k-1) w^(1-2k)), t = w^-s.
fn boole(s: f64, w: Dd, t: S) -> S {
    if w.hi > 1e200 {
        return t.times(Dd::new(0.5));
    }
    let (s, u) = (Dd::new(s), Dd::ONE.div(w));
    let v = u.sqr();
    let mut p = u.mul(s);
    let mut a = Dd::new(0.5);
    let mut four = 1.0;
    for (i, c) in EM.iter().enumerate() {
        four *= 4.0;
        a = a.add(p.mul(c.mul_d(four - 1.0)));
        if p.hi.abs() * four < 1e-34 {
            break;
        }
        p = next_factor(p, s, u, v, 2.0 * i as f64);
    }
    t.times(a)
}

/// s <= -9, p = 1 - s: with a = a0 + m, 0 < a0 <= 1, Phi(-1, s, a0) = 2 Gamma(p) sum over odd n of (pi n)^-p cos(pi p/2 - pi n a0),
/// and Phi(-1, s, a) = (-1)^m (Phi(-1, s, a0) - sum over j < m of (-1)^j (a0+j)^-s).
fn fourier(s: f64, a: f64) -> S {
    let p = Dd::sum(1.0, -s);
    let m = a.ceil() - 1.0;
    let a0 = Dd::sum(a, -m);
    // cos(pi p/2 - pi n a0) = sin(pi x), x = s/2 + n a0; s/4 less a whole number is exact
    let quarter = (s % 4.0) * 0.25;
    let mut sum = ZERO;
    let mut first = 0;
    let mut n = 1.0;
    while n < 1200.0 {
        let t = exp(p.mul(ln(Dd::new(n))).neg());
        // (terms that are 0 do not count: for a0 = 1/4 and s = -300.5 the sum begins with n = 3)
        if sum.v.hi == 0.0 {
            first = t.e;
        }
        // (what is left is below n/(2p-2) times this)
        if t.e < first - 101 {
            break;
        }
        let half = turn(turn(a0.mul_d(0.5 * n)).add_d(quarter));
        sum = sum.add(t.times(sincospi_wide(half.mul_pow2(2.0)).0));
        // (n = 1 and n = 3 both vanish: then 2 a0 is whole, and all do)
        if n == 3.0 && sum.v.hi == 0.0 {
            break;
        }
        n += 2.0;
    }
    let mut r = exp(p.mul(ln(PI)).neg()).mul(gamma_pos(p)).times(Dd::new(2.0)).mul(sum);
    // the powers from the largest down: r = (-1)^m Phi(a0) + sum over i = 1..m of (-1)^(i+1) (a-i)^-s
    if m % 2.0 != 0.0 {
        r = r.neg();
    }
    let mut i = 1.0;
    while i <= m {
        let t = pow(Dd::sum(a, -i), -s);
        r = r.add(if i % 2.0 == 0.0 { t.neg() } else { t });
        i += 1.0;
        if i % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
    r
}
