//! One step: from an exact trial value to a ball that is proved to contain W, three times as accurate
//! (SPEC.md, section 4), and the loop around it.

use crate::elem::{exp, pi};
use crate::num::{abs_bounds, add_error, crude_arg, exact_c, finite, is_zero, min, sign, split, top};
use crate::target::Target;
use crate::{trial, Error, Stop, MAX_WP};
use sagebrush_ball::{cmp_dyadic, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

pub(crate) struct Step {
    pub w: CBall,
    /// The radius of the disc the proof worked in: a measure of the distance from 0 and -1.
    pub disc: Mag,
}

fn less(a: &Ball, b: &Ball) -> bool {
    a.cmp(b) == Some(Ordering::Less)
}

/// Whether the disc of radius `rho` about w can be used, and whether arg is then to be taken in (0, 2 pi)
/// instead of (-pi, pi] (SPEC.md, section 4.3).
fn side(t: &Target, w: &CBall, rho: Mag) -> Option<bool> {
    let r = Ball::zero().add_error(rho);
    let (rm, re) = r.upper();
    let (im, ie) = w.im.abs().mid();
    let off_axis = cmp_dyadic(&im, ie, &rm, re) == Ordering::Greater;
    if off_axis || sign(&w.re) > 0 {
        return Some(false);
    }
    let one = Ball::one();
    let ok = if t.n >= 1 {
        // Re < -1 on the whole disc
        less(&w.re.add(&one, 64).add_error(rho), &Ball::zero())
    } else {
        // |v| < 1 on the whole disc: with d = 1 + w, |w|^2 = 1 - 2 Re d + |d|^2 < 1 - 2 rho <= (1 - rho)^2
        // (|w| itself is not known well enough next to -1)
        let d = w.re.add(&one, 64);
        less(&d.sqr(64).add(&w.im.sqr(64), 64).add_error(rho.mul_2exp(1)), &d.mul_2exp(1))
    };
    ok.then_some(true)
}

/// Whether log(z'/z), known to be a logarithm of a number near 1, is the principal one:
/// theta - Im w - arg w must be nearer 0 than another multiple of 2 pi (SPEC.md, section 4.4).
fn same_sheet(t: &Target, w: &CBall, upper_arg: bool, stop: &mut Stop) -> bool {
    let tau = std::f64::consts::TAU;
    let arg_z = if t.below { -std::f64::consts::PI } else { crude_arg(&t.z.re, &t.z.im) };
    let mut arg_w = crude_arg(&w.re, &w.im);
    if upper_arg && sign(&w.im) < 0 {
        arg_w += tau;
    }
    let Some(pi) = pi(160, stop) else { return false };
    let turns = pi.mul(&Ball::from_int(&BigInt::from(t.n)), 160).mul_2exp(1).sub(&w.im, 160);
    if !turns.rad().le_pow2(-10) || !turns.upper_abs().le_pow2(6) {
        return false;
    }
    let (f, e) = split(&turns);
    (arg_z - arg_w + crate::num::ldexp(f, e)).abs() < 3.0
}

/// The certificate and the correction in one. `w` is exact; None if nothing could be proved.
pub(crate) fn step(t: &Target, w: &CBall, wp: u64, out: u64, stop: &mut Stop) -> Option<Step> {
    if t.real && !is_zero(&w.im) {
        return None;
    }
    let one = CBall::real(Ball::one());
    let w1 = one.add(w, 64);
    let ((aw, bw), (a1, _)) = (abs_bounds(w), abs_bounds(&w1));
    if aw.is_zero() || a1.is_zero() {
        return None;
    }
    // u = z'/z - 1
    let back = w.mul(&exp(w, wp, stop)?, wp);
    let diff = back.sub(&t.z, wp);
    let gain = (top(t.z.upper_abs()) - top(diff.upper_abs())).clamp(0, wp as i64) as u64;
    let low = wp - gain + 40;
    let u = diff.div(&round(&t.z, low), low)?;
    let size = u.upper_abs();
    if !size.le_pow2(-1) {
        return None;
    }
    // |log(1 + u)| <= |u| / (1 - |u|) <= |u| (1 + 2 |u|)
    let delta = size.add(size.mul(size).mul_2exp(1));
    let near = min(aw, a1);
    for shift in [2i64, 4, 6, 9, 12, 16, 20, 25, 30, 40, 50] {
        let rho = near.mul_2exp(-shift);
        // |v / (1 + v)| on the disc; a1 - rho >= 3/4 a1
        let slope = bw.add(rho).div(a1.mul_down(Mag::from_u64(3).mul_2exp(-2)));
        let q = delta.mul(slope).div(rho);
        if !q.le_pow2(-1) {
            return None;
        }
        let Some(upper_arg) = side(t, w, rho) else { continue };
        if !same_sheet(t, w, upper_arg, stop) {
            return None;
        }
        // r = log(1 + u) = u - u^2/2 + (at most |u|^3); W = w - c1 r + c2 r^2 + (at most rho q^3 / (1 - q))
        let r = add_error(&u.sub(&u.sqr(low).mul_2exp(-1), low), size.mul(size).mul(size), t.real);
        let inv = round(&one.add(w, low.max(64)), low).recip(low)?;
        let c1 = round(w, low).mul(&inv, low);
        let c2 = c1.mul(&inv.sqr(low), low).mul_2exp(-1);
        let fix = r.mul(&c1.sub(&r.mul(&c2, low), low), low);
        let rest = rho.mul(q).mul(q).mul(q).mul_2exp(1);
        let v = add_error(&w.sub(&fix, out), rest, t.real);
        return finite(&v).then_some(Step { w: v, disc: rho });
    }
    None
}

fn round(w: &CBall, p: u64) -> CBall {
    CBall::new(w.re.rounded(p), w.im.rounded(p))
}

/// W for the target (before `finish`) with radius at most 2^-goal |W| in each part, from `start` (an earlier result)
/// or a trial value of about 40 bits. With it comes the number of bits a later call can start from.
pub(crate) fn solve(t: &Target, goal: u64, start: Option<(CBall, i64)>, stop: &mut Stop) -> Result<(CBall, i64), Error> {
    let mut starts = trial::Starts::new(t);
    let (mut w, mut bits) = match start {
        Some((w, bits)) => (exact_c(&w), bits),
        None => (starts.next(t).ok_or(Error::NoTrialValue)?, 40),
    };
    let (mut extra, mut lost) = (8i64, 0i64);
    // Each turn of the loop gains bits, raises `extra`, or takes the next trial value; the count ends it in any case.
    for _ in 0..100 {
        stop.check()?;
        let one = CBall::real(Ball::one());
        let (tw, t1) = (top(w.upper_abs()), top(one.add(&w, 64).upper_abs()));
        // log2 of slope / disc: with fewer bits than this nothing can be proved
        let least = tw - t1 - tw.min(t1);
        // enough for the rounding in e^w, and for the remainder of the series, which has three times the bits
        let cube = least + 8 + ((goal as i64 + tw.min(t1) - tw) / 3).max(0);
        let full = (goal as i64 - t1).max(goal as i64 / 4).max(cube) + extra;
        // what a step from `bits` can reach: three times as many
        let reach = 3 * bits + least + 24 + lost;
        let wp = full.min(reach).max(40);
        if wp > MAX_WP as i64 {
            return Err(Error::PrecisionLimit);
        }
        let out = (wp + t1.max(0) + 8).min(wp.max(goal as i64) + 16) as u64;
        let next = step(t, &w, wp as u64, out, stop);
        stop.check()?;
        match next {
            Some(s) => {
                let err = top(s.w.re.rad().max(s.w.im.rad()));
                let (low, _) = abs_bounds(&s.w);
                let now = top(s.disc) - err;
                if s.w.re.rad().max(s.w.im.rad()) <= low.mul_2exp(-(goal as i64)) {
                    return Ok((s.w, now.max(8)));
                }
                if wp == full {
                    extra += (err - (top(low) - goal as i64)).max(4) + 4;
                } else if now <= bits {
                    lost += 32;
                }
                bits = now.clamp(bits.max(8), 3 * bits.max(8));
                w = exact_c(&s.w);
            }
            None => match starts.next(t) {
                Some(v) if lost == 0 => (w, bits) = (v, 40),
                _ => (lost, extra) = (lost + 64, extra + 64),
            },
        }
    }
    Err(Error::NoTrialValue)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lambertw_check::interval::Dy;
    use lambertw_check::Verdict;

    /// Trial values from other sheets, mirrored ones and ones far off: what `step` accepts is W for the target.
    #[test]
    fn hostile_trial_values() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let mut x = 7u64;
        let mut random = move || {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (x >> 11) as f64 / 9007199254740992.0
        };
        let ball = crate::num::ball;
        let dy = |b: &Ball| { let (m, e) = b.mid(); Dy::new(m, e) };
        let pair = |w: &CBall| (dy(&w.re), dy(&w.im));
        let (mut accepted, mut refused) = (0, 0);
        // (LAMBERTW_MORE=15: 15 times as many)
        let more: usize = std::env::var("LAMBERTW_MORE").ok().and_then(|s| s.parse().ok()).unwrap_or(1);
        for i in 0..400 * more {
            let size = (-random() * 40.0).exp2();
            // next to the cuts, next to -1/e, and anywhere
            let (re, im) = match i % 4 {
                0 => (-2.0 * random(), (random() - 0.5) * size),
                1 => (-(-1f64).exp() + (random() - 0.5) * size, (random() - 0.5) * size),
                2 => (-0.5 * random(), 0.0),
                _ => (4.0 * random() - 2.0, 4.0 * random() - 2.0),
            };
            let k = (random() * 5.0) as i64 - 2;
            let j = if random() < 0.4 { k } else { (random() * 5.0) as i64 - 2 };
            let z = CBall::new(ball(re), ball(im));
            let t = Target::new(k, &z, stop).unwrap();
            let own = crate::lambertw(k, &z, 200, &mut || false).unwrap();
            let other = crate::lambertw(j, &z, 200, &mut || false).unwrap();
            let far = (-random() * 30.0).exp2();
            let mut w = (other.re.to_f64_approx() + far * (random() - 0.5), other.im.to_f64_approx() + far * (random() - 0.5));
            if random() < 0.5 { w.1 = -w.1 }
            if t.real || random() < 0.1 { w.1 = 0.0 }
            let Some(s) = step(&t, &CBall::new(ball(w.0), ball(w.1)), 150, 150, stop) else { refused += 1; continue };
            accepted += 1;
            let root = lambertw_check::root(k, &pair(&z), &pair(&own), 300).unwrap();
            let v = t.finish(s.w);
            let end = |b: &Ball| { let ((a, e), (c, f)) = (b.lower(), b.upper()); lambertw_check::interval::Iv::new(Dy::new(a, e), Dy::new(c, f)) };
            assert_eq!(root.is_in(&lambertw_check::Box2 { re: end(&v.re), im: end(&v.im) }), Verdict::Contained, "{k} {j} {re:e} {im:e} from {w:?}: {v}");
        }
        assert!(accepted > 40 * more && refused > 40 * more, "{accepted} {refused}");
    }

    /// Next to a value with a large |w| the disc is large, and only |u| <= 1/2 keeps out a trial value that is
    /// several units away.
    #[test]
    fn far_trial_values_beside_large_values() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let (mut accepted, mut refused) = (0, 0);
        for k in [100, 1000, 1_000_000] {
            let z = CBall::real(Ball::one());
            let t = Target::new(k, &z, stop).unwrap();
            let own = crate::lambertw(k, &z, 100, &mut || false).unwrap();
            for s in -64i64..=64 {
                for (a, b) in [(1, 0), (0, 1), (1, 1), (1, -1)] {
                    let shift = |b: &Ball, n: i64| crate::num::exact(&b.add(&Ball::exact(BigInt::from(-s * n), -4), 100));
                    match step(&t, &CBall::new(shift(&own.re, a), shift(&own.im, b)), 100, 100, stop) {
                        Some(v) => {
                            accepted += 1;
                            assert!(v.w.re.overlaps(&own.re) && v.w.im.overlaps(&own.im), "{k} {s} {a} {b}: {}", v.w);
                        }
                        None => refused += 1,
                    }
                }
            }
        }
        assert!(accepted > 60 && refused > 600, "{accepted} {refused}");
    }
    /// Where a disc may lie that meets the axis left of 0: |v| < 1 for n = 0 (at the latest it ends where |v| = 1), and
    /// Re v < -1 for n = 1.
    #[test]
    fn discs_that_meet_the_negative_axis() {
        let mut never = || false;
        let stop = &mut Stop::new(&mut never);
        let ball = crate::num::ball;
        let mut side = |k: i64, x: f64, y: f64, rho: u64| {
            let t = Target::new(k, &CBall::new(ball(-0.3), ball(0.1)), stop).unwrap();
            super::side(&t, &CBall::new(ball(x), ball(y)), Mag::from_u64(rho).mul_2exp(-10))
        };
        // n = 0: |1 + w|^2 + 2 rho < 2 Re(1 + w) allows rho < 7/32 around -3/4, and 1/4 is where |v| = 1
        assert_eq!([100, 223, 225, 255, 257, 300].map(|r| side(0, -0.75, 0.0, r)), [Some(true), Some(true), None, None, None, None]);
        assert_eq!([100, 200].map(|r| side(0, -0.75, 0.125, r)), [Some(false), Some(true)]);
        assert_eq!([200, 500, 520].map(|r| side(1, -1.5, 0.0, r)), [Some(true), Some(true), None]);
        // right of 0, and off the axis, log is the principal one
        assert_eq!([side(0, 0.5, 0.0, 100), side(1, -1.5, 0.5, 500), side(0, -1.5, 0.5, 500)], [Some(false); 3]);
    }
}
