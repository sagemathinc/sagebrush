//! The test of the initial values: residual against its scale, and the index
//! (index.rs) of the linearised system.

use crate::lu::Shape;
use crate::index::{feel, first_steps, local_index};
use crate::step::{plateau, Halt, Stepper};
use crate::{poll, Filled, Jacobian, LocalIndex, Start, Stop};

/// 2^-17, near the cube root of the rounding unit
const STEP: f64 = 7.62939453125e-6;

pub(crate) fn check<E>(s: &mut Stepper<E>, h: f64, index_test: bool) -> Result<Start, Halt<E>> {
    let (t, y, yp) = (s.t, s.y.clone(), s.yp.clone());
    let n = y.len();
    let mut r = vec![0.0; n];
    if !s.call(t, &y, &yp, &mut r)? {
        return Err(Stop::NotFinite.into());
    }
    // (a zero weight is reported when the first step is made)
    s.weigh(h);
    let mut known = None;
    if !matches!(s.jac, Jacobian::Differences) {
        // (parts; or G = F_y + a F_y' at a = 0 and a = 1)
        let first = s.evaluate(t, &y, &yp, &r, h, 0.0)?.map_err(|_| Stop::NotFinite)?;
        known = match (first, &s.parts) {
            (Some(a), _) => {
                let b = s.evaluate(t, &y, &yp, &r, h, 1.0)?.map_err(|_| Stop::NotFinite)?.unwrap_or_default();
                let d = match separate(s, t, &y, &yp, &a, &b)? {
                    Some(d) => d,
                    None if index_test && s.shape.dense => return Err(Halt::Mixed),
                    None => b.iter().zip(&a).map(|(p, q)| p - q).collect(),
                };
                Some((a, d))
            }
            (None, Some(p)) => Some(p.clone()),
            _ => return Err(Stop::NotFinite.into()),
        };
    }
    // (what `Parts` left out came from one-sided differences; here central ones, as without a Jacobian)
    let (has_fy, has_fp) = match (&s.jac, s.filled) {
        (Jacobian::Differences, _) => (false, false),
        (Jacobian::Parts(_), w) => (w != Filled::Fyp, w != Filled::Fy),
        _ => (true, true),
    };
    let (mut fy, mut fp) = known.unwrap_or_default();
    if !has_fy {
        fy = central(s, t, &y, &yp, &r, true)?;
    }
    if !has_fp {
        fp = central(s, t, &y, &yp, &r, false)?;
    }
    if fy.iter().chain(&fp).any(|x| !x.is_finite()) {
        return Err(Stop::NotFinite.into());
    }
    let sh = s.shape;
    let mut ratio = 0.0f64;
    for i in 0..n {
        let scale: f64 = sh
            .cols(i)
            .map(|j| {
                let a = s.telling(&y, j);
                fy[sh.at(i, j)].abs() * (s.rtol[j] * y[j].abs() + a) + fp[sh.at(i, j)].abs() * (s.rtol[j] * yp[j].abs() + a)
            })
            .sum();
        if r[i] != 0.0 {
            ratio = ratio.max(r[i].abs() / scale);
        }
        if !scale.is_finite() {
            return Err(Stop::NotFinite.into());
        }
    }
    let index = if index_test && sh.dense {
        let cancel = s.cancel;
        if !has_fp {
            let mut h = first_steps(&yp, |_| 1.0);
            feel(&fy, &mut fp, &y, &yp, &r, &mut h, &mut |p: &[f64], out: &mut [f64]| s.call(t, &y, p, out), cancel)?;
        }
        let user = has_fy && has_fp;
        local_index(&fy, &fp, n, if user { 1e-10 } else { 1e-7 }, if user { f64::EPSILON } else { crate::index::ETA_DIFF }, cancel)?
    } else {
        LocalIndex::NotTested
    };
    s.absent = vec![true; n];
    for i in 0..n {
        sh.cols(i).filter(|&j| fp[sh.at(i, j)] != 0.0).for_each(|j| s.absent[j] = false);
    }
    Ok(Start { ratio, index })
}

/// F_y' from the user's G(a) = F_y + a F_y', given c = G(0) and g = G(1): SPEC.md, "F_y' from `Combined`".
/// None if that can't be done to rounding.
fn separate<E>(s: &mut Stepper<E>, t: f64, y: &[f64], yp: &[f64], c: &[f64], g: &[f64]) -> Result<Option<Vec<f64>>, Halt<E>> {
    let (sh, n) = (s.shape, y.len());
    let Jacobian::Combined(jac) = &mut s.jac else {
        // (refuted by F at a = 0 or 1: central differences take its place, this isn't used)
        return Ok(Some(vec![0.0; c.len()]));
    };
    for (k, a) in [2f64.powi(300), 2f64.powi(66)].into_iter().enumerate() {
        let (mut m, mut half) = (vec![0.0; c.len()], vec![0.0; c.len()]);
        s.stats.jac_evals += 1;
        jac(t, y, yp, a, &mut m).map_err(Halt::User)?;
        if m.iter().any(|x| !x.is_finite()) {
            continue;
        }
        s.stats.jac_evals += 1;
        jac(t, y, yp, a / 2.0, &mut half).map_err(Halt::User)?;
        let mut open = false;
        for ((x, c), h) in m.iter_mut().zip(c).zip(&half) {
            let d = *x - c;
            // the rounding of G(a) is that of a F_y' if this is the larger term; below that there is
            // nothing, or, at the smaller a, something that can't be told from nothing
            // (and what doesn't double with a is left of F_y, where the user's a F_y' has cancelled)
            let seen = d.abs() > 4.0 * c.abs() && (d - 2.0 * (h - c)).abs() <= 1e-6 * d.abs();
            open |= !seen && d != 0.0 && k > 0;
            *x = if seen { d / a } else { 0.0 };
        }
        // G(1) once more: is it linear in a? (against the largest term of the row and of the column)
        let (mut row, mut col) = (vec![0.0f64; n], vec![0.0f64; n]);
        let all = |f: &mut dyn FnMut(usize, usize, usize)| (0..n).for_each(|i| sh.cols(i).for_each(|j| f(i, j, sh.at(i, j))));
        all(&mut |i, j, k| {
            let q = c[k].abs() + m[k].abs();
            row[i] = row[i].max(q);
            col[j] = col[j].max(q);
        });
        let mut same = true;
        all(&mut |i, j, k| same &= (g[k] - c[k] - m[k]).abs() <= 1e-6 * row[i].min(col[j]));
        return Ok((same && !open).then_some(m));
    }
    Ok(None)
}

/// Central differences in y or in y'.
fn central<E>(s: &mut Stepper<E>, t: f64, y: &[f64], yp: &[f64], base: &[f64], in_y: bool) -> Result<Vec<f64>, Halt<E>> {
    let (sh, n): (Shape, usize) = (s.shape, y.len());
    let group = if sh.dense { n } else { sh.width().min(n) };
    let mut m = vec![0.0; sh.len()];
    let (mut a, mut b) = (y.to_vec(), yp.to_vec());
    let (mut hi, mut lo) = (vec![0.0; n], vec![0.0; n]);
    for g in 0..group {
        poll(s.cancel)?;
        let mut done = false;
        let mut shrink = 1.0;
        for _ in 0..4 {
            let step = |j: usize| {
                shrink * STEP * if in_y { y[j].abs().max(1.0) } else { yp[j].abs().max(1.0) }
            };
            let h: Vec<f64> = (0..n).map(step).collect();
            let mut at = |sign: f64, out: &mut [f64], s: &mut Stepper<E>| -> Result<bool, Halt<E>> {
                for j in (g..n).step_by(group) {
                    if in_y {
                        a[j] = y[j] + sign * h[j];
                    } else {
                        b[j] = yp[j] + sign * h[j];
                    }
                }
                let ok = s.call(t, &a, &b, out)?;
                for j in (g..n).step_by(group) {
                    a[j] = y[j];
                    b[j] = yp[j];
                }
                Ok(ok)
            };
            let (up, dn) = (at(1.0, &mut hi, s)?, at(-1.0, &mut lo, s)?);
            if up || dn {
                for j in (g..n).step_by(group) {
                    let c = if in_y { y[j] } else { yp[j] };
                    let p = if up { c + h[j] } else { c };
                    let q = if dn { c - h[j] } else { c };
                    for i in sh.rows(j) {
                        let (f1, f0) = (if up { hi[i] } else { base[i] }, if dn { lo[i] } else { base[i] });
                        let d = f1 - f0;
                        let noise = 4.0 * f64::EPSILON * f1.abs().max(f0.abs());
                        m[sh.at(i, j)] = if d.abs() <= noise { 0.0 } else { d / (p - q) };
                    }
                }
                done = true;
                break;
            }
            shrink /= 1024.0;
        }
        if !done {
            return Err(Stop::NotFinite.into());
        }
    }
    if in_y {
        small(s, t, y, yp, &mut m)?;
    }
    Ok(m)
}

/// Where y_j is small, F_y once more at the scale of y_j or its tolerance; an entry is
/// replaced when three steps in a row agree on another value: as in the pack
/// nu.implicit-consistent-ic (SPEC.md, "Small unknowns").
fn small<E>(s: &mut Stepper<E>, t: f64, y: &[f64], yp: &[f64], m: &mut [f64]) -> Result<(), Halt<E>> {
    let (sh, n): (Shape, usize) = (s.shape, y.len());
    let group = if sh.dense { n } else { sh.width().min(n) };
    let mut a = y.to_vec();
    let (mut hi, mut lo) = (vec![0.0; n], vec![0.0; n]);
    for g in 0..group {
        // the columns of this group with a small y_j, and their steps
        let cols: Vec<(usize, f64)> = (g..n)
            .step_by(group)
            .map(|j| (j, STEP * y[j].abs().max(s.rtol[j] * y[j].abs() + s.telling(y, j))))
            .filter(|&(_, h)| h > 0.0 && h < 0.5 * STEP)
            .collect();
        if cols.is_empty() {
            continue;
        }
        // (row, column, step) of the entries in question
        let mut open: Vec<(usize, usize, f64)> = cols.iter().flat_map(|&(j, h)| sh.rows(j).map(move |i| (i, j, h))).collect();
        let mut seen: Vec<Vec<f64>> = Vec::new();
        let mut scale = 1.0;
        while !open.is_empty() {
            poll(s.cancel)?;
            for (sign, out) in [(1.0, &mut hi), (-1.0, &mut lo)] {
                // (each column up to half the step of the first difference)
                for &(j, h) in cols.iter().filter(|c| scale * c.1 < 0.5 * STEP) {
                    a[j] = y[j] + sign * scale * h;
                }
                s.call(t, &a, yp, out)?;
                cols.iter().for_each(|&(j, _)| a[j] = y[j]);
            }
            let now: Vec<f64> = open.iter().map(|&(i, j, h)| (hi[i] - lo[i]) / ((y[j] + scale * h) - (y[j] - scale * h))).collect();
            seen.push(now);
            let keep: Vec<bool> = (0..open.len())
                .map(|k| {
                    let (i, j, h) = open[k];
                    let old = &mut m[sh.at(i, j)];
                    let more = 8.0 * scale * h < 0.5 * STEP;
                    match &seen[..] {
                        [d] => more && !((d[k] - *old).abs() <= 1e-3 * d[k].abs()),
                        [d0, d1, d2] => {
                            let settled = plateau(d0[k], d1[k], d2[k]);
                            // (within a tenth of it the first difference is the better one)
                            if settled && !((*old - d1[k]).abs() <= 0.1 * d1[k].abs()) {
                                *old = d1[k];
                            }
                            more && !settled
                        }
                        _ => more,
                    }
                })
                .collect();
            // the entries settled, or at their last step, leave with their column of `seen`
            open = (0..keep.len()).filter(|&k| keep[k]).map(|k| open[k]).collect();
            for d in seen.iter_mut() {
                *d = (0..keep.len()).filter(|&k| keep[k]).map(|k| d[k]).collect();
            }
            if seen.len() == 3 {
                seen.remove(0);
            }
            scale *= 8.0;
        }
    }
    Ok(())
}
