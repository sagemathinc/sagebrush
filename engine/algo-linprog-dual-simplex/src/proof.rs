//! Certificates on the given data, decided by sums without rounding error.

use crate::exact::Sum;
use crate::mat::{Pace, Stop};
use crate::problem::{Problem, Proof};

/// A Farkas proof with a smaller radius than this is not given.
const LEAST_RADIUS: f64 = 1e7;
/// 2^-968
const LEAST_PRODUCT: f64 = f64::from_bits((1023 - 968) << 52);
/// The largest defect of a ray that is given.
const MOST_DEFECT: f64 = 1e-9;

/// Adds a b; false when `Sum` does not promise an exact product: not 0 and below 2^-968. An overflow shows in the
/// value of the sum, which then is not finite.
fn add_exact(s: &mut Sum, a: f64, b: f64) -> bool {
    s.add_product(a, b);
    a == 0.0 || b == 0.0 || (a * b).abs() >= LEAST_PRODUCT
}

/// The smallest q <= 2000 with q t within 1e-7 of an integer among the denominators of the continued fraction of t.
fn denominator(t: f64) -> Option<f64> {
    let (mut q0, mut q1) = (0.0, 1.0);
    let mut r = t.abs();
    while q1 <= 2000.0 {
        if (q1 * t - (q1 * t).round()).abs() <= 1e-7 {
            return Some(q1);
        }
        r = 1.0 / (r - r.floor());
        (q0, q1) = (q1, r.floor() * q1 + q0);
    }
    None
}

/// An integral multiple of v if v looks rational with a small common denominator, then v itself; the largest entry
/// of v is scaled to 1 in the second.
fn candidates(v: &[f64]) -> Vec<Vec<f64>> {
    let top = v.iter().fold(0.0, |s: f64, t| s.max(t.abs()));
    if top == 0.0 || !top.is_finite() {
        return Vec::new();
    }
    let v: Vec<f64> = v.iter().map(|t| t / top).map(|t| if t.abs() < 1e-13 { 0.0 } else { t }).collect();
    let mut den = 1.0;
    for t in &v {
        match denominator(t * den) {
            Some(q) if den * q <= 1e6 => den *= q,
            _ => return vec![v],
        }
    }
    vec![v.iter().map(|t| (t * den).round()).collect(), v]
}

pub fn farkas(p: &Problem, y: &[f64], pace: &mut Pace) -> Result<Option<Proof>, Stop> {
    let mut best: Option<Proof> = None;
    for mut y in candidates(y) {
        for i in 0..p.m {
            if (y[i] > 0.0 && p.rl[i] == f64::NEG_INFINITY) || (y[i] < 0.0 && p.ru[i] == f64::INFINITY) {
                y[i] = 0.0;
            }
        }
        let mut total = Sum::default();
        let mut exact = true;
        for i in 0..p.m {
            if y[i] != 0.0 {
                exact &= add_exact(&mut total, y[i], if y[i] > 0.0 { p.rl[i] } else { p.ru[i] });
            }
        }
        let mut slack = 0.0;
        let mut dust = Sum::default(); // exact: there can be millions of terms
        let mut z = vec![0.0; p.n];
        let mut s = Sum::default();
        for j in 0..p.n {
            s.clear();
            pace.tick(1 + p.colptr[j + 1] - p.colptr[j])?;
            for k in p.colptr[j]..p.colptr[j + 1] {
                exact &= add_exact(&mut s, -p.values[k], y[p.rowind[k]]);
            }
            let v = s.value();
            exact &= v.is_finite();
            z[j] = v;
            if v != 0.0 {
                let b = if v > 0.0 { p.l[j] } else { p.u[j] };
                if b.is_finite() {
                    exact &= add_exact(&mut total, v, b);
                    slack += (v * b).abs() * 1e-15; // v is z_j up to a few units in the last place
                } else {
                    dust.add(v.abs());
                }
            }
        }
        let margin = total.value() * (1.0 - 1e-15) - slack * 1.001;
        if !exact || !margin.is_finite() || margin <= 0.0 {
            continue;
        }
        let dust = dust.value();
        let radius = if dust == 0.0 { f64::INFINITY } else { (margin / dust * (1.0 - 1e-10)).min(f64::MAX) };
        if !(radius >= LEAST_RADIUS) {
            continue;
        }
        let done = radius == f64::INFINITY;
        if best.as_ref().is_none_or(|b| matches!(b, Proof::Farkas { radius: r, .. } if radius > *r)) {
            best = Some(Proof::Farkas { y, z, margin, radius });
        }
        if done {
            break;
        }
    }
    Ok(best)
}

pub fn ray(p: &Problem, d: &[f64], pace: &mut Pace) -> Result<Option<Proof>, Stop> {
    let mut best: Option<(f64, Proof)> = None;
    for mut d in candidates(d) {
        for j in 0..p.n {
            if (d[j] < 0.0 && p.l[j].is_finite()) || (d[j] > 0.0 && p.u[j].is_finite()) {
                d[j] = 0.0;
            }
        }
        let top = d.iter().fold(0.0, |s: f64, t| s.max(t.abs()));
        let mut cost = Sum::default();
        let mut rows = vec![Sum::default(); p.m];
        let mut exact = true;
        for j in 0..p.n {
            pace.tick(1 + p.colptr[j + 1] - p.colptr[j])?;
            if d[j] != 0.0 {
                exact &= add_exact(&mut cost, p.c[j], d[j]);
                for k in p.colptr[j]..p.colptr[j + 1] {
                    exact &= add_exact(&mut rows[p.rowind[k]], p.values[k], d[j]);
                }
            }
        }
        let mut worst = 0.0f64;
        for (i, r) in rows.iter().enumerate() {
            let v = r.value();
            exact &= v.is_finite();
            if (v < 0.0 && p.rl[i].is_finite()) || (v > 0.0 && p.ru[i].is_finite()) {
                worst = worst.max(v.abs());
            }
        }
        let cost = cost.value();
        let defect = if worst == 0.0 { 0.0 } else { worst / top * (1.0 + 1e-15) };
        if !exact || top == 0.0 || !cost.is_finite() || !(cost < 0.0) || defect > MOST_DEFECT || -cost / top < 100.0 * defect {
            continue;
        }
        if best.as_ref().is_none_or(|b| defect < b.0) {
            best = Some((defect, Proof::Ray { d, cost, defect }));
        }
        if defect == 0.0 {
            break;
        }
    }
    Ok(best.map(|b| b.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn farkas(p: &Problem, y: &[f64]) -> Option<Proof> {
        super::farkas(p, y, &mut Pace::new(&mut || false)).unwrap()
    }

    fn ray(p: &Problem, d: &[f64]) -> Option<Proof> {
        super::ray(p, d, &mut Pace::new(&mut || false)).unwrap()
    }

    const INF: f64 = f64::INFINITY;

    /// Free columns, rows a_i x >= b_i.
    fn rows(a: &[&[f64]], b: &[f64], c: &[f64]) -> Problem {
        let (m, n) = (a.len(), c.len());
        let mut p = Problem { m, n, c: c.to_vec(), rl: b.to_vec(), ru: vec![INF; m], ..Problem::default() };
        (p.l, p.u, p.colptr) = (vec![-INF; n], vec![INF; n], vec![0]);
        for j in 0..n {
            for (i, r) in a.iter().enumerate() {
                p.rowind.push(i);
                p.values.push(r[j]);
            }
            p.colptr.push(p.rowind.len());
        }
        p
    }

    #[test]
    fn overflow_proves_nothing() {
        // y = (1, 1, 1/2) is a proof; its integral multiple (2, 2, 1) makes inf - inf of the column
        let p = rows(&[&[1.5e308], &[-1.5e308], &[0.0]], &[1.0, 1.0, 0.0], &[0.0]);
        let Some(Proof::Farkas { y, z, radius, .. }) = farkas(&p, &[1.0, 1.0, 0.5]) else { panic!("no proof") };
        assert_eq!((y, z, radius), (vec![1.0, 1.0, 0.5], vec![0.0], INF));
        assert!(farkas(&p, &[1.0, 0.5, 0.0]).is_none());
        // the same for a ray: row 1 is inf - inf, and really leaves the cone
        let p = rows(&[&[1.7e308, 1.7e308, -1.7e308, -1.7e308, -1e300]], &[0.0], &[-1.0; 5]);
        assert!(ray(&p, &[1.0; 5]).is_none());
        let p = rows(&[&[1.5e308, -1.5e308, -1e300]], &[0.0], &[-1.0; 3]);
        assert!(ray(&p, &[1.0, 1.0, 0.5]).is_none());
    }

    #[test]
    fn rounded_products_prove_nothing() {
        // 1e-200 * 1e-200 is entered as 0
        let p = rows(&[&[1e-320, 1.0]], &[0.0], &[-1.0, 0.0]);
        assert!(matches!(ray(&p, &[1.0, 0.0]), None));
        let p = rows(&[&[1e-320], &[-1e-320]], &[1.0, 1.0], &[0.0]);
        assert!(farkas(&p, &[1.0, 1.0]).is_none());
        let p = rows(&[&[1e-280], &[-1e-280]], &[1.0, 1.0], &[0.0]);
        assert!(farkas(&p, &[1.0, 1.0]).is_some());
    }

    #[test]
    fn a_radius_beyond_the_range_is_not_infinite() {
        // 1e-160 x >= 1e160 has the solution 1e320
        let p = rows(&[&[1e-160]], &[1e160], &[0.0]);
        assert!(matches!(farkas(&p, &[1.0]), Some(Proof::Farkas { radius, .. }) if radius == f64::MAX));
    }

    /// Rows a_i x >= b_i over free columns whose multipliers are y = 1: the margin and the radius, or None.
    fn numbers(a: &[&[f64]], b: &[f64]) -> Option<(f64, f64)> {
        let p = rows(a, b, &vec![0.0; a[0].len()]);
        farkas(&p, &vec![1.0; a.len()]).map(|f| match f {
            Proof::Farkas { margin, radius, .. } => (margin, radius),
            _ => unreachable!(),
        })
    }

    #[test]
    fn the_least_radius() {
        // t x >= 1 with y = 1 excludes |x| < 1 / t; a radius below 1e7 is not given
        let (margin, radius) = numbers(&[&[0.99e-7]], &[1.0]).unwrap();
        assert!(margin <= 1.0 && margin > 1.0 - 1e-14, "{margin}");
        assert!(radius <= 1.0 / 0.99e-7 && radius > (1.0 - 2e-10) / 0.99e-7, "{radius}");
        assert_eq!(numbers(&[&[1.01e-7]], &[1.0]), None);
    }

    #[test]
    fn the_radius_of_many_columns() {
        // z = -(1, e, e, ...) with e = 2^-54 on 2^21 free columns: a plain sum from left to right stays at 1, and the radius would
        // be too large by 2^21 e = 1.2e-10 relative, more than the 1e-10 that is taken off
        let n = 1 << 21;
        let e = 0.5f64.powi(54);
        let mut a = vec![e; n];
        a[0] = 1.0;
        let (_, radius) = numbers(&[&a], &[1e9]).unwrap();
        let right = 1e9 / (1.0 + (n - 1) as f64 * e);
        assert!(radius <= right && radius > right * (1.0 - 2e-10), "{radius} {right}");
    }

    #[test]
    fn the_margin_is_a_lower_bound() {
        // t x >= t + 3 2^-48, 0 <= x <= 1, t = 1 + 2^-52: z = -t, and exactly 3 2^-48 is left. The rounding of z counts against it
        let t = 1.0 + 0.5f64.powi(52);
        let left = 3.0 * 0.5f64.powi(48);
        let mut p = rows(&[&[t]], &[t + left], &[0.0]);
        (p.l, p.u) = (vec![0.0], vec![1.0]);
        let Some(Proof::Farkas { z, margin, radius, .. }) = farkas(&p, &[1.0]) else { panic!("no proof") };
        assert_eq!((z, radius), (vec![-t], INF));
        assert!(margin < left - 0.9e-15 && margin > left - 1.1e-15, "{margin:e} {left:e}");
        // 2^-52 is less than the rounding that is counted: no proof
        p.rl[0] = t + 0.5f64.powi(52);
        assert!(farkas(&p, &[1.0]).is_none());
    }

    #[test]
    fn sides_and_whole_numbers() {
        // y > 0 takes the lower side, y < 0 the upper one: 5 - 2 * 1 = 3 for y = (1, -2) / 7; the multiple in whole numbers is given
        let mut p = rows(&[&[2.0], &[1.0]], &[5.0, -9.0], &[0.0]);
        p.ru = vec![90.0, 1.0];
        let Some(Proof::Farkas { y, margin, .. }) = farkas(&p, &[1.0 / 7.0, -2.0 / 7.0]) else { panic!("no proof") };
        assert_eq!(y, [1.0, -2.0]);
        assert!(margin <= 3.0 && margin > 3.0 - 1e-14);
        // 1/3 and 0.4 of the largest: the multiple by 15
        let p = rows(&[&[3.0, -1.0, 0.0], &[-2.5, 0.0, 1.0]], &[0.0; 2], &[-1.0, 0.0, 0.0]);
        let Some(Proof::Ray { d, cost, defect }) = ray(&p, &[0.1, 0.1 / 3.0, 0.25]) else { panic!("no ray") };
        assert_eq!((d, cost, defect), (vec![6.0, 2.0, 15.0], -6.0, 0.0));
    }

    #[test]
    fn the_largest_defect() {
        // -e x >= 0 with d = 1: outside the cone by e. Given up to 1e-9, and only when the cost falls 100 times as fast
        let of = |e: f64, cost: f64| ray(&rows(&[&[-e]], &[0.0], &[-cost]), &[1.0]);
        for e in [0.99e-9, 3e-11] {
            let Some(Proof::Ray { d, cost, defect }) = of(e, 0.5) else { panic!("no ray") };
            assert!(d == [1.0] && cost == -0.5 && defect >= e && defect < e * (1.0 + 1e-14), "{defect}");
        }
        assert_eq!(of(1.01e-9, 0.5), None);
        assert!(of(1e-10, 1.01e-8).is_some());
        assert_eq!(of(1e-10, 0.99e-8), None);
    }
}
