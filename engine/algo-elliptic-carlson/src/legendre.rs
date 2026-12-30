//! Legendre's incomplete integrals over balls (SPEC.md, "Legendre").

use crate::ball::{adapt, cap, check_ball, check_prec, ladder, place, rc_at, rc_pv_at, rd_at, rf_at, rj_at, rj_pv_at, Place};
use crate::num::ball_is_zero;
use crate::Error;
use sagebrush_ball::{pi, Ball, Mag};

type R<T> = Result<T, Error>;

fn top(b: &Ball) -> i64 {
    let u = b.upper_abs();
    if u.is_zero() { i64::MIN / 4 } else { u.top() }
}

/// Most bits spent on phi next to a multiple of pi/2, beside the precision.
const LOST_MAX: u64 = 30_000;

/// sin x with p bits relative to |x| (|x| < 2), also for tiny x.
fn sin_small(x: &Ball, p: u64) -> R<Ball> {
    let t = top(x);
    if t < -(p as i64) / 2 - 1 {
        // |sin x - x| <= |x|^3/6 < |x| 2^(2t)
        let a = x.upper_abs();
        return Ok(x.rounded(p).add_error(a.mul(a).mul(a).div_u64(6)));
    }
    x.sin(p + (-t).max(0) as u64 + 8).ok_or(Error::Undetermined)
}

/// phi = k pi + r, |r| <= pi/2: (k, sin r, cos r, sin^2 r, cos^2 r).
struct Angle {
    k: Ball,
    s: Ball,
    s2: Ball,
    c2: Ball,
}

fn reduce(phi: &Ball, p: u64) -> R<Angle> {
    let t = top(phi).max(0) as u64;
    let (mut w, mut k, mut r, mut co);
    // the bits that r and pi/2 - |r| lose, next to a multiple of pi/2
    let mut lost = 0;
    loop {
        w = p + t + 8 + lost;
        (k, r) = (Ball::zero(), phi.clone());
        if t > 0 {
            let q = phi.div(&pi(w), w).ok_or(Error::Undetermined)?;
            let (n, _) = q.to_fixed(0).ok_or(Error::Undetermined)?;
            k = Ball::from_int(&n);
            if !ball_is_zero(&k) {
                r = phi.sub(&k.mul(&pi(w + 8), w + 8), w);
            }
        }
        co = pi(w).mul_2exp(-1).sub(&r.abs(), w);
        let short = if co.is_positive() { (p as i64).saturating_sub(r.rel_accuracy_bits().min(co.rel_accuracy_bits())) } else { i64::MAX };
        if short <= 0 || lost >= LOST_MAX {
            break;
        }
        lost = (lost + (short as u64).clamp(16, p + 16)).min(LOST_MAX);
    }
    // (k nearest: phi/pi is irrational, more precision decides)
    if !co.is_positive() {
        return Err(Error::Undetermined);
    }
    let s = sin_small(&r, p)?;
    let c = sin_small(&co, p)?;
    let (s2, c2) = (s.sqr(p), c.sqr(p));
    if !c2.is_positive() {
        return Err(Error::Undetermined);
    }
    Ok(Angle { k, s, s2, c2 })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    F,
    E,
    Pi,
}

fn or_undetermined<T>(x: Option<T>) -> R<T> {
    x.ok_or(Error::Undetermined)
}

/// 1 - m s^2 as c^2 + (1-m) s^2, two terms of one sign for m <= 1. (m is exact.)
fn one_minus(m: &Ball, a: &Angle, p: u64) -> Ball {
    a.c2.add(&Ball::one().sub(m, p).mul(&a.s2, p), p)
}

/// RJ with either sign of the last argument.
fn rj_any(v: [&Ball; 3], q: &Ball, p: u64) -> R<Ball> {
    match place(q) {
        Place::Positive => rj_at(v, q, p),
        Place::Negative => rj_pv_at(v[0], v[1], v[2], &q.neg(), p),
        _ => Err(Error::Undetermined),
    }
}

/// At exact arguments, once, at precision p.
fn point(kind: Kind, n: &Ball, phi: &Ball, m: &Ball, p: u64) -> R<Ball> {
    let a = reduce(phi, p)?;
    let one = Ball::one();
    let y = one_minus(m, &a, p);
    let wraps = !ball_is_zero(&a.k);
    let m1 = one.sub(m, p);
    if y.is_negative() || (wraps && m1.is_negative()) {
        return Err(Error::Domain);
    }
    if wraps && kind != Kind::E && ball_is_zero(&m1) {
        return Err(Error::Divergent);
    }
    let n1 = one.sub(n, p);
    if wraps && kind == Kind::Pi && ball_is_zero(&n1) {
        return Err(Error::Divergent);
    }
    if !y.is_positive() {
        return Err(Error::Undetermined);
    }
    // |n| >= 4, 2 |m|: SPEC.md, "Large n"
    let large_n = kind == Kind::Pi && n.lower_abs() >= Mag::from_u64(4).max(m.upper_abs().mul_2exp(1));
    let part = |c2: &Ball, y: &Ball, q: Option<&Ball>, s: &Ball, s2: &Ball| -> R<Ball> {
        if let (true, Some(q)) = (large_n, q) {
            let k = or_undetermined(m.mul(s2, p).div(n, p))?;
            let other = one.sub(&k, p);
            let (xi, eta) = (c2.mul(y, p), q.mul(&other, p));
            let mut t = match place(&eta) {
                Place::Positive => rc_at(&xi, &eta, p)?,
                Place::Negative => rc_pv_at(&xi, &eta.neg(), p)?,
                _ => return Err(Error::Undetermined),
            };
            if !ball_is_zero(m) {
                t = t.sub(&k.mul(&rj_at([c2, y, &one], &other, p)?, p).div_i64(3, p), p);
            }
            return Ok(s.mul(&t, p));
        }
        // s RF + { 0, -m s^3 RD/3, n s^3 RJ/3 }
        let f = s.mul(&rf_at([c2, y, &one], p)?, p);
        let s3 = s.mul(s2, p);
        Ok(match (kind, q) {
            (Kind::E, _) if !ball_is_zero(m) => f.sub(&m.mul(&s3, p).mul(&rd_at([c2, y, &one], p)?, p).div_i64(3, p), p),
            (Kind::Pi, Some(q)) if !ball_is_zero(n) => f.add(&n.mul(&s3, p).mul(&rj_any([c2, y, &one], q, p)?, p).div_i64(3, p), p),
            _ => f,
        })
    };
    let q = one_minus(n, &a, p);
    let mut r = part(&a.c2, &y, Some(&q), &a.s, &a.s2)?;
    if wraps {
        let zero = Ball::zero();
        let full = if ball_is_zero(&m1) {
            // E(1) = 1
            Ball::one()
        } else {
            if !m1.is_positive() {
                return Err(Error::Undetermined);
            }
            part(&zero, &m1, Some(&n1), &one, &one)?
        };
        r = r.add(&a.k.mul(&full, p).mul_2exp(1), p);
    }
    Ok(r)
}

fn exact_value(kind: Kind, v: &[Ball; 3], prec: u64) -> R<Ball> {
    let [n, phi, m] = v;
    if ball_is_zero(phi) {
        return Ok(Ball::zero());
    }
    adapt(prec, prec + 32 + prec / 16, cap(prec), &|p| point(kind, n, phi, m, p))
}

/// Each function is monotone in each argument while m sin^2 < 1 and n sin^2 < 1: the extremes are
/// at the corners.
fn boxed(kind: Kind, n: &Ball, phi: &Ball, m: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, n.is_exact() && phi.is_exact() && m.is_exact(), &|w| boxed_once(kind, n, phi, m, w))
}
fn boxed_once(kind: Kind, n: &Ball, phi: &Ball, m: &Ball, prec: u64) -> R<Ball> {
    for b in [n, phi, m] {
        check_ball(b)?;
    }
    let ends = |b: &Ball| -> Vec<Ball> {
        let (l, le) = b.lower();
        let (u, ue) = b.upper();
        if b.is_exact() { vec![b.clone()] } else { vec![Ball::exact(l, le), Ball::exact(u, ue)] }
    };
    let wide = !(n.is_exact() && phi.is_exact() && m.is_exact());
    let mut hull: Option<Ball> = None;
    for nn in ends(n) {
        for ph in ends(phi) {
            for mm in ends(m) {
                if wide && kind == Kind::Pi && !below_pole(&nn, &ph)? {
                    return Err(Error::Undetermined);
                }
                let r = exact_value(kind, &[nn.clone(), ph.clone(), mm], prec)?;
                hull = Some(match hull {
                    None => r,
                    Some(h) => Ball::hull(&h, &r),
                });
            }
        }
    }
    hull.ok_or(Error::Undetermined)
}

/// n sin^2 < 1 on all of [0, phi].
fn below_pole(n: &Ball, phi: &Ball) -> R<bool> {
    if ball_is_zero(phi) || Ball::one().sub(n, 64).is_positive() {
        return Ok(true);
    }
    let mut p = 96;
    while p <= 12288 {
        if let Ok(a) = reduce(phi, p) {
            if !ball_is_zero(&a.k) {
                return Ok(false);
            }
            match place(&one_minus(n, &a, p)) {
                Place::Positive => return Ok(true),
                Place::Negative => return Ok(false),
                _ => {}
            }
        }
        p *= 2;
    }
    Err(Error::Undetermined)
}

/// F(phi | m), m = k^2.
pub fn ellip_f(phi: &Ball, m: &Ball, prec: u64) -> R<Ball> {
    boxed(Kind::F, &Ball::zero(), phi, m, prec)
}

/// E(phi | m).
pub fn ellip_e(phi: &Ball, m: &Ball, prec: u64) -> R<Ball> {
    boxed(Kind::E, &Ball::zero(), phi, m, prec)
}

/// Pi(n; phi | m) with the factor 1 - n sin^2; a principal value past a pole (exact arguments only).
pub fn ellip_pi(n: &Ball, phi: &Ball, m: &Ball, prec: u64) -> R<Ball> {
    boxed(Kind::Pi, n, phi, m, prec)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An exact x: no rounding hides a missing error of sin x = x.
    #[test]
    fn small_sines() {
        for k in [20, 33, 40, 70] {
            for p in [30, 60, 64] {
                let x = Ball::one().mul_2exp(-k);
                assert!(sin_small(&x, p).unwrap().contains(&x.sin(600).unwrap()), "{k} {p}");
            }
        }
    }
}
