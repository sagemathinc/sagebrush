//! The Taylor coefficients of W_k at a point (SPEC.md, section 6).

use crate::ball::{admit, lack, over, raised, rounded, Point};
use crate::elem::exp_over;
use crate::num::{finite, is_zero};
use crate::{Error, Stop, MAX_WP};
use sagebrush_ball::{Ball, CBall};

/// c_0 .. c_(n-1) with W_k(z + h) = sum c_j h^j; for a z on a cut, the coefficients of the branch continued from
/// above. For an exact z each radius of c_j is at most 2^-prec |c_j|; for a ball the balls contain the coefficients at
/// every point of it, or the answer is `Undetermined` if it is too wide for that.
pub fn taylor(k: i64, z: &CBall, n: usize, prec: u64, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<CBall>, Error> {
    let stop = &mut Stop::new(cancel);
    let z = admit(z, prec)?;
    if n == 0 {
        return Ok(Vec::new());
    }
    let mut point = if z.re.is_exact() && z.im.is_exact() { Some(Point::new(k, &z, stop)?) } else { None };
    let loss = point.as_ref().map_or(0, |p| p.loss());
    let mut goal = (n as u64).saturating_mul(2).saturating_add(prec + 20 + loss);
    // Each turn raises the goal; beyond MAX_WP the answer is `PrecisionLimit`.
    loop {
        if goal > MAX_WP {
            return Err(Error::PrecisionLimit);
        }
        let w = match &mut point {
            Some(p) => p.value(goal, stop)?,
            None => over(k, &z, goal, stop)?,
        };
        let c = coefficients(&w, n, goal + 16, stop);
        stop.check()?;
        let Some(c) = c else {
            if point.is_none() {
                return Err(Error::Undetermined);
            }
            goal = raised(goal, goal, loss);
            continue;
        };
        if !c.iter().all(finite) {
            return Err(Error::Range);
        }
        // (0 is the one point with a coefficient 0, and there only c_0)
        let first = usize::from(is_zero(&w.re) && is_zero(&w.im));
        let missing = if point.is_some() { c[first..].iter().map(|c| lack(c, prec + 2, goal)).max().unwrap_or(0) } else { 0 };
        if missing == 0 {
            return Ok(c.iter().map(|c| rounded(c, prec + 6)).collect());
        }
        goal = raised(goal, missing + 8, loss);
    }
}

/// With E = e^W: E' = E W' and W' (E + z + h) = 1, where E + z = E (1 + W) at h = 0.
fn coefficients(w: &CBall, n: usize, wp: u64, stop: &mut Stop) -> Option<Vec<CBall>> {
    if n == 1 {
        return Some(vec![w.clone()]);
    }
    let mut e = vec![exp_over(w, wp, stop)?];
    let inv = e[0].mul(&CBall::real(Ball::one()).add(w, wp), wp).recip(wp)?;
    // d: the coefficients of W'
    let mut d = vec![inv.clone()];
    for j in 1..n - 1 {
        let mut s = CBall::zero();
        for i in 0..j {
            if stop.ask() {
                return None;
            }
            s = s.add(&e[i].mul(&d[j - 1 - i], wp), wp);
        }
        e.push(s.div_i64(j as i64, wp));
        let mut s = d[j - 1].clone();
        for i in 1..=j {
            if stop.ask() {
                return None;
            }
            s = s.add(&e[i].mul(&d[j - i], wp), wp);
        }
        d.push(s.mul(&inv, wp).neg());
    }
    let mut c = vec![w.clone()];
    c.extend(d.iter().enumerate().map(|(j, d)| d.div_i64(j as i64 + 1, wp)));
    Some(c)
}
