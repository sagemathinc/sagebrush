//! The Voigt density V(x; s, g) = Re w((x + ig)/(s sqrt 2))/(s sqrt(2 pi)) and its first partial derivatives.
use crate::db::S;
use crate::tables::*;
use crate::{fast, known, precisions, round, slow, Error, Real, Status};

pub type Voigt = Real;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VoigtPartials {
    pub dx: Real,
    pub ds: Real,
    pub dg: Real,
}

const ZERO: Real = Real { value: 0.0, err: 0.0, status: Status::Ok };

fn check(x: f64, s: f64, g: f64) -> Result<(), Error> {
    if x.is_nan() || s.is_nan() || g.is_nan() {
        Err(Error::Nan)
    } else if s < 0.0 || g < 0.0 {
        Err(Error::Negative)
    } else if s == 0.0 && g == 0.0 {
        Err(Error::BothZero)
    } else {
        Ok(())
    }
}

/// Bits that w + z w' and Im w' lose for large z next to x = g: |z|^4.
fn lost(x: S, s: S, g: S) -> i64 {
    4 * (x.add(g).e - s.e + 2).max(0)
}

/// The density: s is the standard deviation of the normal part, g the half width at half maximum of the Lorentzian part.
pub fn voigt(x: f64, s: f64, g: f64) -> Result<Real, Error> {
    check(x, s, g)?;
    if x.is_infinite() || s.is_infinite() || g.is_infinite() {
        return Ok(ZERO); // V <= min(1/(pi g), 1/(s sqrt(2 pi))), and V -> 0 for |x| -> inf
    }
    let (xs, ss, gs) = (S::f(x.abs()), S::f(s), S::f(g));
    if s == 0.0 {
        return Ok(round(gs.div(xs.sqr().add(gs.sqr())).mul(S::c(RPI))));
    }
    let shift = lost(xs, ss, gs);
    let scale = S::c(RSQRT2PI).div(ss);
    let k = S::c(RSQRT2).div(ss);
    let mut u = fast::upper(xs.mul(k), gs.mul(k), false).w.0;
    if !known(u.mul(scale)) {
        for p in precisions(shift) {
            if let Some(v) = slow::voigt(x.abs(), s, g, p) {
                u = v[0];
                if known(u.mul(scale)) {
                    break;
                }
            }
        }
    }
    Ok(round(u.mul(scale)))
}

/// dV/dx, dV/ds, dV/dg; at s = 0 and at g = 0 the derivatives from the right.
pub fn voigt_partials(x: f64, s: f64, g: f64) -> Result<VoigtPartials, Error> {
    check(x, s, g)?;
    if x.is_infinite() || s.is_infinite() || g.is_infinite() {
        return Ok(VoigtPartials { dx: ZERO, ds: ZERO, dg: ZERO });
    }
    let (xs, ss, gs) = (S::f(x.abs()), S::f(s), S::f(g));
    let sx = |v: S| if x < 0.0 { v.neg() } else { v };
    if s == 0.0 {
        let n = xs.sqr().add(gs.sqr());
        let q = S::c(RPI).div(n.sqr());
        let dx = xs.mul(gs).mul(q).shl(1).neg();
        let dg = xs.sub(gs).mul(xs.add(gs)).mul(q);
        // (V is even in s)
        return Ok(VoigtPartials { dx: if x == 0.0 { Real { value: -x, ..ZERO } } else { round(sx(dx)) }, ds: ZERO, dg: round(dg) });
    }
    let k = S::c(RSQRT2).div(ss);
    let (zx, zy) = (xs.mul(k), gs.mul(k));
    let shift = lost(xs, ss, gs);
    let ks = S::d(crate::db::Db::ONE).div(ss.sqr());
    // dV/dx = Re w'/(2 sqrt(pi) s^2), dV/dg = -Im w'/(2 sqrt(pi) s^2), dV/ds = -Re (w + z w')/(sqrt(2 pi) s^2)
    let (kx, kh) = (ks.mul(S::c(RSQRTPI_2)), ks.mul(S::c(RSQRT2PI)).neg());
    let d = fast::deriv(zx, zy, false);
    let mut v = [d.0.mul(kx), fast::heat(zx, zy).mul(kh), d.1.mul(kx).neg()];
    let even = x == 0.0; // dV/dx = 0
    // g = 0: dV/ds = V (x - s)(x + s)/s^3, exactly 0 at x = +-s, which no precision would find
    let normal = (g == 0.0).then(|| {
        let v = fast::upper(zx, zy, false).w.0.mul(S::c(RSQRT2PI));
        v.mul(xs.sub(ss)).mul(xs.add(ss)).mul(ks.sqr())
    });
    if let Some(d) = normal {
        v[1] = d;
    }
    if !(even || known(v[0])) || !known(v[1]) || !known(v[2]) {
        for p in precisions(shift) {
            if let Some(b) = slow::voigt(x.abs(), s, g, p) {
                v = [b[1].mul(kx), normal.unwrap_or(b[3].mul(kh)), b[2].mul(kx).neg()];
                if (even || known(v[0])) && known(v[1]) && known(v[2]) {
                    break;
                }
            }
        }
    }
    let dx = if even { Real { value: -x, ..ZERO } } else { round(sx(v[0])) };
    Ok(VoigtPartials { dx, ds: round(v[1]), dg: round(v[2]) })
}
