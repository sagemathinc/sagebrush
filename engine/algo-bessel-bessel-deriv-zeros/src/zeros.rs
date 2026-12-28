//! Zeros of J, Y, J', Y' of order nu >= 0, each with its index known from the phase (SPEC.md, Zeros).
use crate::order::{shifted, Kind};
use crate::scaled::U;
use crate::{Error, MAX_INDEX, MAX_ORDER};
use std::f64::consts::{FRAC_PI_2, PI};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Function {
    J,
    Y,
    /// J'
    DJ,
    /// Y'
    DY,
}
use Function::*;

/// A zero: x is the double found, and the true zero is in lo < zero < hi (sign and phase differ there)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Zero {
    pub x: f64,
    pub lo: f64,
    pub hi: f64,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Side {
    Left,
    Right,
    Unknown,
}

/// t - nu atan(t/nu), t = sqrt(x^2 - nu^2): the phase of Debye's expansion for x > nu
fn debye(nu: f64, t: f64) -> f64 {
    if nu == 0.0 { t } else { t - nu * (t / nu).atan() }
}
fn root(nu: f64, x: f64) -> f64 {
    (x - nu).sqrt() * (x + nu).sqrt()
}

struct Point {
    side: Side,
    /// phase minus the phase at the zero, over the derivative of the phase
    step: f64,
}

/// Where x > nu is seen from the m-th zero
fn look(f: Function, nu: f64, m: u64, x: f64) -> Point {
    let (j, y) = (shifted(Kind::J, nu, 0, x), shifted(Kind::Y, nu, 0, x));
    let (ej, ey) = (crate::scaled::ldexp(j.err, j.e), crate::scaled::ldexp(y.err, y.e));
    let (j, y) = (j.to_f64(), y.to_f64());
    // (A), (C): theta is within pi/8 of this
    let mid = if nu < 0.5 { x - (0.375 + 0.25 * nu) * PI } else { debye(nu, root(nu, x)) - 0.375 * PI };
    let alpha = y.atan2(j);
    let k = ((mid - alpha) / (2.0 * PI)).round();
    let turns = 2.0 * k - m as f64;
    let odd = m % 2 != 0;
    let side = |v: f64, e: f64, positive_left: bool| {
        if !(v.abs() > e) {
            Side::Unknown
        } else if (v > 0.0) == positive_left {
            Side::Left
        } else {
            Side::Right
        }
    };
    let coarse = |d: f64| if d < 0.0 { Side::Left } else { Side::Right };
    if matches!(f, J | Y) {
        let d = alpha + PI * (turns + if f == J { 0.5 } else { 1.0 });
        let n = j.hypot(y);
        let rate = 2.0 / (PI * x) / n / n;
        if d.abs() > 1.0 {
            return Point { side: coarse(d), step: d / rate };
        }
        return if f == J {
            Point { side: side(j, ej, odd), step: -angle(j, y, rate) }
        } else {
            Point { side: side(y, ey, !odd), step: angle(y, j, rate) }
        };
    }
    let (j1, y1) = (shifted(Kind::J, nu, 1, x), shifted(Kind::Y, nu, 1, x));
    let r = nu / x;
    let first = |c: f64, ec: f64, n: crate::scaled::T| {
        let (v, e) = (n.to_f64(), crate::scaled::ldexp(n.err, n.e));
        let d = r * c - v;
        (d, r * ec + e + U * (2.0 * (r * c).abs() + d.abs()))
    };
    let ((dj, edj), (dy, edy)) = (first(j, ej, j1), first(y, ey, y1));
    let beta = dy.atan2(dj);
    let ahead = if beta < alpha { beta - alpha + 2.0 * PI } else { beta - alpha };
    let d = alpha + ahead + PI * (turns + if f == DJ { 0.5 } else { 0.0 });
    let n = dj.hypot(dy);
    let rate = 2.0 * r_factor(nu, x) / (PI * x) / n / n;
    let step = if d.abs() > 1.0 {
        d / rate
    } else if f == DJ {
        -angle(dj, dy, rate)
    } else {
        angle(dy, dj, rate)
    };
    // theta from the start of the quarter turn that holds the zero
    let q = alpha + PI * (turns + if f == DJ { 1.5 } else { 1.0 });
    let side = if q < 0.0 {
        Side::Left
    } else if q > FRAC_PI_2 {
        Side::Right
    } else if f == DJ {
        side(dj, edj, odd)
    } else {
        side(dy, edy, odd)
    };
    Point { side, step }
}
/// atan(p/q)/rate, also where p/q is below the normal doubles
fn angle(p: f64, q: f64, rate: f64) -> f64 {
    let r = p / q;
    if r.abs() < 1e-9 { p / (q * rate) } else { r.atan() / rate }
}
/// 1 - nu^2/x^2
fn r_factor(nu: f64, x: f64) -> f64 {
    (x - nu) / x * ((x + nu) / x)
}

/// x with debye(nu, x) = v > 0: Newton's method from above for a convex function
fn undebye(nu: f64, v: f64) -> f64 {
    let mut t = v + nu * FRAC_PI_2;
    if nu >= 0.5 {
        let c = (7.5 * nu * nu * v).cbrt();
        if c <= nu {
            t = t.min(c);
        }
        for _ in 0..60 {
            let r = nu / t;
            let s = (debye(nu, t) - v) * (1.0 + r * r);
            t -= s;
            if !(s.abs() > 1e-6 * t) {
                break;
            }
        }
    }
    t
}

/// A first value: the leading terms of Debye's expansions (DLMF 10.19.6-7) set to the phase of the zero
fn start(f: Function, nu: f64, m: u64) -> f64 {
    if f == DJ && m == 1 && nu < 0.5 {
        // two terms of the series of J'
        return 2.0 * nu.sqrt() * ((nu + 1.0) / (nu + 2.0)).sqrt();
    }
    let v = PI * (m as f64 - if matches!(f, J | DY) { 0.25 } else { 0.75 });
    let mut t = undebye(nu, v);
    for _ in 0..2 {
        let c = nu / t;
        let w = if matches!(f, J | Y) { (3.0 + 5.0 * c * c) / (24.0 * t) } else { -(9.0 + 7.0 * c * c) / (24.0 * t) };
        if w.abs() > 0.4 || v + w <= 0.0 {
            break;
        }
        t = undebye(nu, v + w);
    }
    (nu * nu + t * t).sqrt()
}

/// The m-th positive zero (m >= 1) of J_nu, Y_nu, J_nu' or Y_nu', nu >= 0. For nu = 0 the zero of J_0' at x = 0 is not
/// counted (DLMF counts it).
pub fn zero(f: Function, nu: f64, m: u64) -> Result<Zero, Error> {
    if !(nu >= 0.0) || m == 0 {
        return Err(Error::Argument);
    }
    if nu > MAX_ORDER || m > MAX_INDEX {
        return Err(Error::TooLarge);
    }
    if f == DJ && nu == 0.0 {
        return zero(J, 1.0, m);
    }
    let (mut lo, mut hi) = (nu, f64::INFINITY);
    let mut x = start(f, nu, m);
    let mut done = false;
    for _ in 0..200 {
        if !(x > lo && x < hi) {
            x = if hi.is_infinite() { 2.0 * lo.max(1e-300) } else { lo + (hi - lo) / 2.0 };
            if x <= lo || x >= hi {
                break;
            }
        }
        let p = look(f, nu, m, x);
        match p.side {
            Side::Left => lo = x,
            Side::Right => hi = x,
            Side::Unknown => {}
        }
        let s = p.step;
        if !s.is_finite() {
            x = f64::NAN;
            continue;
        }
        x -= s;
        if s.abs() <= 4.0 * U * x || (s / x) * (s / x) <= 0.02 * U * ((x - nu) / x) {
            done = true;
            break;
        }
    }
    if !done || !(x > 0.0) {
        return Err(Error::NoConvergence);
    }
    // the proof: the zero is right of lo and left of hi
    let bits = x.to_bits();
    let (mut lo, mut hi) = (None, None);
    for w in 0..24 {
        let w = 1u64 << w;
        if lo.is_none() {
            let y = f64::from_bits(bits.saturating_sub(w));
            if y <= nu || look(f, nu, m, y).side == Side::Left {
                lo = Some(y);
            }
        }
        if hi.is_none() {
            let y = f64::from_bits(bits + w);
            if y > nu && look(f, nu, m, y).side == Side::Right {
                hi = Some(y);
            }
        }
        if let (Some(lo), Some(hi)) = (lo, hi) {
            return Ok(Zero { x, lo, hi });
        }
    }
    Err(Error::NoConvergence)
}

/// The first `count` positive zeros. `stop` is asked before each; true ends the call with `Error::Cancelled`.
pub fn zeros(f: Function, nu: f64, count: usize, stop: &dyn Fn() -> bool) -> Result<Vec<Zero>, Error> {
    if count as u64 > MAX_INDEX {
        return Err(Error::TooLarge);
    }
    if !(nu >= 0.0) {
        return Err(Error::Argument);
    }
    let mut out = crate::list(count)?;
    for m in 1..=count as u64 {
        if stop() {
            return Err(Error::Cancelled);
        }
        out.push(zero(f, nu, m)?);
    }
    Ok(out)
}
