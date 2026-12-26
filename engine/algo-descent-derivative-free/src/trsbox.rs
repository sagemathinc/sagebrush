//! Subproblems of the trust-region methods and their radius rules.
//! Powell, "The BOBYQA algorithm ...", DAMTP 2009/NA06: section 3 and formulae (6.4), (6.6).

use std::cell::Cell;

use crate::eval::{Status, Stop};
use crate::la::{dot, exponent, norm, shifted};

pub(crate) struct Step {
    pub(crate) d: Vec<f64>,
    /// g.d + d.H d / 2 for the returned d.
    pub(crate) change: f64,
    /// Least curvature s.Hs / s.s over unrestricted conjugate gradient directions; +infinity if none.
    pub(crate) curvature: f64,
}

type Product<'a> = &'a dyn Fn(&[f64]) -> Vec<f64>;

/// Approximately minimise g.d + d.H d / 2 subject to sl <= d <= su and |d| <= delta, sl <= 0 <= su.
/// `hv` multiplies by H.  The problem is solved in units in which delta and the largest component of g lie in
/// [1, 2): the method forms squares of both, which can leave the range of a double when f does not.
/// The units are powers of two, so nothing is rounded.  `Stalled` if g or a product with H is not finite.
pub(crate) fn trsbox(g: &[f64], sl: &[f64], su: &[f64], delta: f64, hv: Product<'_>, cancel: &dyn Fn() -> bool) -> Result<Step, Stop> {
    let (kd, kg) = (exponent(&[delta]), exponent(g));
    let unit = |v: &[f64], k: i32| v.iter().map(|a| shifted(*a, k)).collect::<Vec<f64>>();
    // A product H v that is not finite: the model is not known, and the step would mean nothing.
    let broken = Cell::new(!g.iter().all(|a| a.is_finite()));
    // d = 2^kd e, so the model in units of 2^(kd + kg) is g'.e + e.H'e / 2 with g' = 2^-kg g, H' = 2^(kd - kg) H.
    let h = |v: &[f64]| {
        let w = unit(&hv(v), kd - kg);
        broken.set(broken.get() || !w.iter().all(|a| a.is_finite()));
        w
    };
    let s = unit_step(&unit(g, -kg), &unit(sl, -kd), &unit(su, -kd), shifted(delta, -kd), &h, cancel)?;
    if broken.get() {
        return Err(Status::Stalled);
    }
    let d = s.d.iter().zip(sl).zip(su).map(|((a, l), u)| shifted(*a, kd).max(*l).min(*u)).collect();
    Ok(Step { d, change: shifted(s.change, kd + kg), curvature: shifted(s.curvature, kg - kd) })
}

/// Truncated conjugate gradients with an active set, then moves round the trust-region boundary.
fn unit_step(g: &[f64], sl: &[f64], su: &[f64], delta: f64, hv: Product<'_>, cancel: &dyn Fn() -> bool) -> Result<Step, Stop> {
    let n = g.len();
    let mut d = vec![0.0; n];
    let mut r = g.to_vec(); // gradient at d
    let mut free: Vec<bool> = (0..n).map(|i| !((sl[i] >= 0.0 && g[i] >= 0.0) || (su[i] <= 0.0 && g[i] <= 0.0))).collect();
    let mut reduction = 0.0f64;
    let mut curvature = f64::INFINITY;
    let mut on_sphere = false;
    let mut s: Vec<f64> = Vec::new();
    let mut fresh = true;
    let mut last_rr = 0.0;
    for _ in 0..10 * n + 20 {
        if cancel() {
            return Err(Status::Cancelled);
        }
        let rr: f64 = (0..n).filter(|&i| free[i]).map(|i| r[i] * r[i]).sum();
        if !(rr > 0.0) || rr.sqrt() * delta <= 0.01 * reduction {
            break;
        }
        if fresh {
            s = (0..n).map(|i| if free[i] { -r[i] } else { 0.0 }).collect();
        } else {
            let beta = rr / last_rr;
            for i in 0..n {
                s[i] = if free[i] { beta * s[i] - r[i] } else { 0.0 };
            }
        }
        last_rr = rr;
        let (ss, ds, dd) = (dot(&s, &s), dot(&s, &d), dot(&d, &d));
        let slope = dot(&s, &r);
        if !(ss > 0.0 && slope < 0.0) {
            break;
        }
        let room = (delta * delta - dd).max(0.0);
        let q = (ds * ds + ss * room).sqrt();
        let to_sphere = if ds <= 0.0 { (q - ds) / ss } else { room / (q + ds) };
        let hs = hv(&s);
        let shs = dot(&s, &hs);
        let to_min = if shs > 0.0 { -slope / shs } else { f64::INFINITY };
        let (mut to_bound, mut hit) = (f64::INFINITY, n);
        for i in 0..n {
            if s[i] != 0.0 {
                let t = (if s[i] > 0.0 { su[i] - d[i] } else { sl[i] - d[i] }) / s[i];
                if t < to_bound {
                    to_bound = t.max(0.0);
                    hit = i;
                }
            }
        }
        let t = to_sphere.min(to_min).min(to_bound);
        if !t.is_finite() {
            break;
        }
        for i in 0..n {
            d[i] += t * s[i];
            r[i] += t * hs[i];
        }
        let gain = -t * (slope + 0.5 * t * shs);
        reduction += gain;
        if to_bound <= to_sphere && to_bound < to_min {
            d[hit] = if s[hit] > 0.0 { su[hit] } else { sl[hit] };
            free[hit] = false;
            fresh = true;
            if dot(&d, &d) >= delta * delta {
                on_sphere = true;
                break;
            }
            continue;
        }
        if to_sphere <= to_min {
            on_sphere = true;
            break;
        }
        curvature = curvature.min(shs / ss);
        if gain <= 0.01 * reduction {
            break;
        }
        fresh = false;
    }
    if on_sphere {
        curvature = 0.0;
        boundary(&mut d, &mut r, &mut free, (sl, su), &mut reduction, hv, cancel)?;
    }
    for i in 0..n {
        d[i] = d[i].max(sl[i]).min(su[i]);
    }
    let len = norm(&d);
    if len > delta * (1.0 + 1e-12) {
        for v in d.iter_mut() {
            *v *= delta / len;
        }
    }
    let change = dot(g, &d) + 0.5 * dot(&d, &hv(&d));
    Ok(Step { d, change, curvature })
}

/// Moves round the sphere in the plane of the free parts of d and of the gradient.
fn boundary(
    d: &mut [f64],
    r: &mut [f64],
    free: &mut [bool],
    (sl, su): (&[f64], &[f64]),
    red: &mut f64,
    hv: Product<'_>,
    cancel: &dyn Fn() -> bool,
) -> Result<(), Stop> {
    let n = d.len();
    for _ in 0..2 * n + 10 {
        if cancel() {
            return Err(Status::Cancelled);
        }
        let p: Vec<f64> = (0..n).map(|i| if free[i] { d[i] } else { 0.0 }).collect();
        let w: Vec<f64> = (0..n).map(|i| if free[i] { r[i] } else { 0.0 }).collect();
        // The gradient here can be far larger than at 0 (strong curvature), so it gets a unit of its own.
        let k = -exponent(&w);
        let w: Vec<f64> = w.iter().map(|v| shifted(*v, k)).collect();
        let (pp, ww, pw) = (dot(&p, &p), dot(&w, &w), dot(&p, &w));
        let area = pp * ww - pw * pw;
        let least = shifted(*red, k);
        if !(area > 1e-4 * least * least) || !(area > 0.0) {
            return Ok(());
        }
        let turned = shifted(pw, -k);
        // s: in the plane, orthogonal to p, as long as p, downhill.
        let k = 1.0 / area.sqrt();
        let s: Vec<f64> = (0..n).map(|i| (pw * p[i] - pp * w[i]) * k).collect();
        let mut top = std::f64::consts::FRAC_PI_4;
        let mut hit = n;
        for i in 0..n {
            if !free[i] || (p[i] == 0.0 && s[i] == 0.0) {
                continue;
            }
            // p cos t + s sin t = a cos(t - phase)
            let a = p[i].hypot(s[i]);
            let phase = s[i].atan2(p[i]);
            for (lim, up) in [(su[i], true), (sl[i], false)] {
                if a <= lim.abs() {
                    continue;
                }
                let c = (lim / a).clamp(-1.0, 1.0).acos();
                // The crossing where the component moves outwards.
                let mut t = if up { phase - c } else { phase + c };
                let two = 2.0 * std::f64::consts::PI;
                t = t.rem_euclid(two);
                if two - t < 1e-14 {
                    t = 0.0;
                }
                if t < top {
                    top = t;
                    hit = i;
                }
            }
        }
        let (hp, hs) = (hv(&p), hv(&s));
        let (php, phs, shs) = (dot(&p, &hp), dot(&p, &hs), dot(&s, &hs));
        let slope = dot(&s, r);
        // Change of the model after turning by t; c - 1 is written without cancellation.
        let q = |t: f64| {
            let (sn, h) = (t.sin(), (0.5 * t).sin());
            let c1 = -2.0 * h * h;
            c1 * turned + sn * slope + 0.5 * (c1 * c1 * php + 2.0 * c1 * sn * phs + sn * sn * shs)
        };
        let m = 24;
        let mut best = (0usize, 0.0);
        for k in 1..=m {
            let v = q(top * k as f64 / m as f64);
            if v < best.1 {
                best = (k, v);
            } else {
                break;
            }
        }
        if best.0 == 0 && hit == n {
            return Ok(());
        }
        let mut t = top * best.0 as f64 / m as f64;
        let at_bound = best.0 == m;
        if best.0 == 0 {
            // The bound is met at once, or the least value lies in the first interval.
            let u = top / m as f64;
            let (v1, v2) = (q(0.5 * u), q(u));
            if !(v1 < 0.0) {
                if top <= 1e-12 {
                    free[hit] = false;
                    d[hit] = if (d[hit] - sl[hit]).abs() < (d[hit] - su[hit]).abs() { sl[hit] } else { su[hit] };
                    continue;
                }
                return Ok(());
            }
            t = vertex(0.0, 0.0, 0.5 * u, v1, u, v2);
        } else if !at_bound {
            let u = top / m as f64;
            t = vertex(t - u, q(t - u), t, best.1, t + u, q(t + u));
        }
        let gain = -q(t);
        if !(gain > 0.0) {
            return Ok(());
        }
        let (c1, sn) = (-2.0 * (0.5 * t).sin().powi(2), t.sin());
        for i in 0..n {
            if free[i] {
                d[i] += c1 * p[i] + sn * s[i];
            }
            r[i] += c1 * hp[i] + sn * hs[i];
        }
        *red += gain;
        if at_bound && hit < n {
            free[hit] = false;
            d[hit] = if (d[hit] - sl[hit]).abs() < (d[hit] - su[hit]).abs() { sl[hit] } else { su[hit] };
        } else if gain <= 0.01 * *red {
            return Ok(());
        }
    }
    Ok(())
}

/// Minimum of the parabola through three points, kept between the outer ones.
fn vertex(a: f64, fa: f64, b: f64, fb: f64, c: f64, fc: f64) -> f64 {
    let (u, v) = ((b - a) * (fb - fc), (b - c) * (fb - fa));
    let t = b - 0.5 * ((b - a) * u - (b - c) * v) / (u - v);
    if t > a && t < c {
        t
    } else {
        b
    }
}

/// The s with sl <= s <= su, |s| <= delta that minimises g.s: equations (3.13) to (3.15).  Solved in the units of `trsbox`.
pub(crate) fn linear_ball_box(g: &[f64], sl: &[f64], su: &[f64], delta: f64) -> Vec<f64> {
    let (kd, kg) = (exponent(&[delta]), exponent(g));
    let unit = |v: &[f64], k: i32| v.iter().map(|a| shifted(*a, k)).collect::<Vec<f64>>();
    let s = unit_ball_box(&unit(g, -kg), &unit(sl, -kd), &unit(su, -kd), shifted(delta, -kd));
    s.iter().zip(sl.iter().zip(su)).map(|(a, (l, u))| shifted(*a, kd).max(*l).min(*u)).collect()
}

fn unit_ball_box(g: &[f64], sl: &[f64], su: &[f64], delta: f64) -> Vec<f64> {
    let n = g.len();
    let far: Vec<f64> = (0..n).map(|i| if g[i] > 0.0 { sl[i] } else if g[i] < 0.0 { su[i] } else { 0.0 }).collect();
    let mut fixed: Vec<bool> = far.iter().map(|v| *v == 0.0).collect();
    let mut s = vec![0.0; n];
    for _ in 0..=n {
        let used: f64 = (0..n).filter(|&i| fixed[i]).map(|i| far[i] * far[i]).sum();
        let gg: f64 = (0..n).filter(|&i| !fixed[i]).map(|i| g[i] * g[i]).sum();
        if !(gg > 0.0) {
            break;
        }
        let mu = ((delta * delta - used).max(0.0) / gg).sqrt();
        let mut added = false;
        for i in 0..n {
            if !fixed[i] {
                s[i] = -mu * g[i];
                if s[i].abs() >= far[i].abs() {
                    s[i] = far[i];
                    fixed[i] = true;
                    added = true;
                }
            }
        }
        if !added {
            break;
        }
    }
    s
}

/// Formula (6.4) without the reset to rho.
pub(crate) fn next_delta(ratio: f64, delta: f64, len: f64, rho: f64) -> f64 {
    let v = if ratio <= 0.1 {
        (0.5 * delta).min(len)
    } else if ratio <= 0.7 {
        (0.5 * delta).max(len)
    } else {
        (0.5 * delta).max(2.0 * len)
    };
    if v <= 1.5 * rho {
        rho
    } else {
        v
    }
}

/// Formula (6.6); its last line is printed as 0.1 rho_end, which would end below rho_end, while the
/// text before (6.2) gives the usual decrease as 0.1 rho_k.  That one is used.
pub(crate) fn next_rho(rho: f64, end: f64) -> f64 {
    if rho <= 16.0 * end {
        end
    } else if rho <= 250.0 * end {
        // In units of 2^k: the product of two radii can leave the range of a double.
        let k = exponent(&[end]);
        shifted((shifted(rho, -k) * shifted(end, -k)).sqrt(), k)
    } else {
        0.1 * rho
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: &[f64], b: &[f64]) {
        assert!(a.iter().zip(b).all(|(p, q)| (p - q).abs() < 1e-7), "{a:?} is not {b:?}");
    }

    /// Solutions found by hand; the problems are small enough for the method to reach them.
    #[test]
    fn steps_by_hand() {
        // -4a - b + 4ab, a <= 1, |d| <= 2: the first line stops at a = 1, b = 1/4; there the slope in b is +3,
        // so b goes back through 0 to the sphere.
        let no = || false;
        let far = [-9.0, -9.0];
        let s = trsbox(&[-4.0, -1.0], &far, &[1.0, 9.0], 2.0, &|v| vec![4.0 * v[1], 4.0 * v[0]], &no).unwrap();
        close(&s.d, &[1.0, -(3f64.sqrt())]);
        close(&[s.change], &[-4.0 - 3.0 * 3f64.sqrt()]);
        // -a - b - 2a^2, |d| <= 1: to the sphere at 45 degrees, then round it towards a until a = 4/5.
        let s = trsbox(&[-1.0, -1.0], &far, &[0.8, 9.0], 1.0, &|v| vec![-4.0 * v[0], 0.0], &no).unwrap();
        close(&s.d, &[0.8, 0.6]);
        close(&[s.change], &[-1.4 - 1.28]);
        let s = trsbox(&[1.0, 1.0], &[-0.8, -9.0], &[9.0, 9.0], 1.0, &|v| vec![-4.0 * v[0], 0.0], &no).unwrap();
        close(&s.d, &[-0.8, -0.6]);
        // The same way with a curvature far above the gradient: -a - b - 2^21 a^2.
        let k = 4194304.0;
        let s = trsbox(&[-1.0, -1.0], &far, &[0.8, 9.0], 1.0, &|v| vec![-k * v[0], 0.0], &no).unwrap();
        close(&s.d, &[0.8, 0.6]);
        // 3a^2/2 + b^2/2 + ab - 4a - 2b: the free minimum (1, 1), then with b <= 1/2 the minimum (7/6, 1/2).
        let h = |v: &[f64]| vec![3.0 * v[0] + v[1], v[0] + v[1]];
        close(&trsbox(&[-4.0, -2.0], &far, &[9.0, 9.0], 5.0, &h, &no).unwrap().d, &[1.0, 1.0]);
        close(&trsbox(&[-4.0, -2.0], &far, &[9.0, 0.5], 5.0, &h, &no).unwrap().d, &[7.0 / 6.0, 0.5]);
    }

    /// An infinite or undefined product with H, or an infinite gradient: the model is not known.
    #[test]
    fn a_model_out_of_range_is_refused() {
        let far = [9.0];
        for (g, h) in [(-1.0, f64::INFINITY), (-1.0, f64::NAN), (f64::INFINITY, 1.0)] {
            let s = trsbox(&[g], &[-9.0], &far, 1.0, &|v| vec![h * v[0]], &|| false);
            assert_eq!(s.err(), Some(Status::Stalled));
        }
    }

    /// (6.6): 16 and 250 times the end are the borders; between them the geometric mean, also beyond 1e154.
    #[test]
    fn radii_by_hand() {
        for k in [-600, 0, 600] {
            let r = |v: f64| next_rho(shifted(v, k), shifted(1.0, k));
            assert_eq!([r(16.0), r(64.0), r(250.0 * 2.0)], [shifted(1.0, k), shifted(8.0, k), 0.1 * shifted(500.0, k)]);
        }
    }

    #[test]
    fn linear_steps_by_hand() {
        let far = [-9.0, -9.0];
        close(&linear_ball_box(&[-3.0, 4.0], &far, &[9.0, 9.0], 1.0), &[0.6, -0.8]);
        close(&linear_ball_box(&[-4.0, -3.0], &far, &[0.6, 9.0], 1.0), &[0.6, 0.8]);
        close(&linear_ball_box(&[-4.0, 3.0], &[-9.0, -0.1], &[0.6, 9.0], 1.0), &[0.6, -0.1]);
    }
}
