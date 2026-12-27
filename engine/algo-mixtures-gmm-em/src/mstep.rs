//! M-step: masses, means and covariances from responsibilities.

use crate::estep::{columns, BLOCK};
use crate::linalg::{dot, power, scale, split, sum, Sum, Tick};
use crate::{Data, Error, Kind, PART};

pub(crate) struct Moments {
    /// floor / N_k.
    pub floor_share: Vec<f64>,
    pub weights: Vec<f64>,
    pub means: Vec<f64>,
    pub cov: Vec<f64>,
}

/// Multiplies the columns of `resp` by the sample weights and by powers of two that bring the largest entry of each column to [1, 4), so that
/// products with squares of the data neither overflow nor lose digits at the small end. Returns the exponents e: true value = entry * 2^e.
fn normalise(resp: &mut [f64], k: usize, weight: Option<&[f64]>, floor: f64, tick: &mut Tick) -> Result<Vec<i32>, Error> {
    let mut e = vec![i32::MIN; k];
    match weight {
        None => {
            let mut top = vec![0.0f64; k];
            for row in resp.chunks_exact(k) {
                tick.work(k)?;
                top.iter_mut().zip(row).for_each(|(t, &r)| *t = t.max(r));
            }
            e.iter_mut().zip(&top).filter(|(_, &t)| t > 0.0).for_each(|(e, &t)| *e = split(t).1);
        }
        Some(w) => {
            for (row, &w) in resp.chunks_exact(k).zip(w).filter(|(_, &w)| w > 0.0) {
                tick.work(4 * k)?;
                let w = split(w).1;
                e.iter_mut().zip(row).filter(|(_, &r)| r > 0.0).for_each(|(e, &r)| *e = (*e).max(split(r).1 + w));
            }
        }
    }
    for e in &mut e {
        if *e == i32::MIN {
            *e = 0;
        } else if floor > 0.0 {
            // Keeps floor * 2^-e finite.
            *e = (*e).max(-1000);
        }
    }
    match weight {
        None => {
            let factor: Vec<(f64, f64)> = e.iter().map(|&e| power(-e)).collect();
            for row in resp.chunks_exact_mut(k) {
                tick.work(k)?;
                row.iter_mut().zip(&factor).for_each(|(r, f)| *r = *r * f.0 * f.1);
            }
        }
        Some(w) => {
            for (row, &w) in resp.chunks_exact_mut(k).zip(w) {
                tick.work(8 * k)?;
                if w == 0.0 {
                    row.fill(0.0);
                    continue;
                }
                let (w, ew) = split(w);
                for (r, e) in row.iter_mut().zip(&e).filter(|(r, _)| **r > 0.0) {
                    let (m, er) = split(*r);
                    *r = scale(m * w, er + ew - e);
                }
            }
        }
    }
    Ok(e)
}

/// The M-step for responsibilities `resp` (n x K, overwritten) and sample weights.
#[allow(clippy::too_many_arguments)]
pub(crate) fn run(data: &Data, k: usize, kind: Kind, reg: f64, floor: f64, resp: &mut [f64], weight: Option<&[f64]>, tick: &mut Tick) -> Result<Moments, Error> {
    let (n, d) = (data.n, data.d);
    let size = BLOCK.min(n);
    let exponent = normalise(resp, k, weight, floor, tick)?;
    let floors: Vec<f64> = exponent.iter().map(|&e| scale(floor, -e)).collect();
    let (mut xb, mut rb) = (vec![0.0; size * d], vec![0.0; size * k]);
    let mut raw = vec![Sum::default(); k];
    let mut first = vec![Sum::default(); k * d];
    let mut r0 = 0;
    while r0 < n {
        let m = size.min(n - r0);
        columns(data.x, d, r0, m, &mut xb, tick)?;
        columns(resp, k, r0, m, &mut rb, tick)?;
        for c in 0..k {
            let r = &rb[c * m..(c + 1) * m];
            tick.work(m)?;
            raw[c].add(sum(r));
            for j in 0..d {
                tick.work(m)?;
                first[c * d + j].add(dot(r, &xb[j * m..(j + 1) * m]));
            }
        }
        r0 += m;
    }
    // From here on, masses and sums of component c are in units of 2^exponent[c].
    let raw: Vec<f64> = raw.iter().map(Sum::value).collect();
    let mass: Vec<f64> = raw.iter().zip(&floors).map(|(v, f)| v + f).collect();
    if let Some(component) = mass.iter().position(|&v| v == 0.0) {
        return Err(Error::Empty { component });
    }
    let common = mass.iter().zip(&exponent).fold(i32::MIN, |t, (&v, e)| t.max(split(v).1 + e));
    let share: Vec<f64> = mass.iter().zip(&exponent).map(|(&v, e)| scale(v, e - common)).collect();
    let mut total = Sum::default();
    share.iter().for_each(|&v| total.add(v));
    let total = total.value();
    let weights: Vec<f64> = share.iter().map(|v| v / total).collect();
    if let Some(component) = weights.iter().position(|&v| v < f64::MIN_POSITIVE) {
        return Err(Error::Empty { component });
    }
    // A first approximation of the means; the second pass corrects it.
    let mut means = Vec::with_capacity(k * d);
    for (i, v) in first.iter().enumerate() {
        tick.work(1)?;
        means.push(v.value() / mass[i / d]);
    }

    let matrix = matches!(kind, Kind::Full | Kind::Tied);
    let width = if matrix { d * d } else { d };
    let mut second = vec![0.0; k * width];
    let mut first = vec![Sum::default(); k * d];
    let (mut diff, mut wd) = (vec![0.0; size * d], vec![0.0; size * d]);
    let mut r0 = 0;
    while r0 < n {
        let m = size.min(n - r0);
        columns(data.x, d, r0, m, &mut xb, tick)?;
        columns(resp, k, r0, m, &mut rb, tick)?;
        for c in 0..k {
            tick.work(m)?;
            let r = &rb[c * m..(c + 1) * m];
            if r.iter().all(|&v| v == 0.0) {
                continue;
            }
            let out = &mut second[c * width..(c + 1) * width];
            for j in 0..d {
                tick.work(3 * m)?;
                let mu = means[c * d + j];
                let (dj, wj) = (&mut diff[j * m..(j + 1) * m], &mut wd[j * m..(j + 1) * m]);
                for (((o, w), &x), &r) in dj.iter_mut().zip(wj.iter_mut()).zip(&xb[j * m..(j + 1) * m]).zip(r) {
                    *o = x - mu;
                    *w = r * *o;
                }
                first[c * d + j].add(sum(wj));
            }
            for i in 0..d {
                let wi = &wd[i * m..(i + 1) * m];
                if matrix {
                    tick.work(m * (i + 1))?;
                    for j in 0..=i {
                        out[i * d + j] += dot(wi, &diff[j * m..(j + 1) * m]);
                    }
                } else {
                    tick.work(m)?;
                    out[i] += dot(wi, &diff[i * m..(i + 1) * m]);
                }
            }
        }
        r0 += m;
    }
    // Move the sums from the approximate mean m0 to mu = m0 + delta: with s = sum R (x - m0), the scatter about mu is
    // second - delta s^T - s delta^T + raw delta delta^T, and delta = (s - floor m0) / mass.
    let (mut s, mut delta) = (vec![0.0; d], vec![0.0; d]);
    for c in 0..k {
        for j in 0..d {
            tick.work(4)?;
            s[j] = first[c * d + j].value();
            let m0 = means[c * d + j];
            let mu = m0 + (s[j] - floors[c] * m0) / mass[c];
            // The mean that is returned is the rounded one, and the scatter is taken about it.
            delta[j] = mu - m0;
            means[c * d + j] = mu;
        }
        let out = &mut second[c * width..(c + 1) * width];
        let term = |i: usize, j: usize| raw[c] * delta[i] * delta[j] - delta[i] * s[j] - s[i] * delta[j];
        for i in 0..d {
            tick.work(if matrix { i + 1 } else { 1 })?;
            if matrix {
                for j in 0..=i {
                    out[i * d + j] += term(i, j);
                }
            } else {
                out[i] = (out[i] + term(i, i)).max(0.0);
            }
        }
    }
    let mut cov = match kind {
        Kind::Full | Kind::Diag => {
            for (c, s) in second.chunks_exact_mut(width).enumerate() {
                for s in s.chunks_mut(PART) {
                    tick.work(s.len())?;
                    s.iter_mut().for_each(|v| *v /= mass[c]);
                }
            }
            second
        }
        Kind::Tied => {
            let mut pooled = vec![0.0; width];
            for (s, e) in second.chunks_exact(width).zip(&exponent) {
                let f = power(e - common);
                for (p, s) in pooled.chunks_mut(PART).zip(s.chunks(PART)) {
                    tick.work(s.len())?;
                    p.iter_mut().zip(s).for_each(|(a, b)| *a += b * f.0 * f.1);
                }
            }
            for p in pooled.chunks_mut(PART) {
                tick.work(p.len())?;
                p.iter_mut().for_each(|v| *v /= total);
            }
            pooled
        }
        Kind::Spherical => {
            let mut out = Vec::with_capacity(k);
            for (s, m) in second.chunks_exact(d).zip(&mass) {
                let mut t = 0.0;
                for s in s.chunks(PART) {
                    tick.work(s.len())?;
                    t += sum(s);
                }
                out.push(t / m / d as f64);
            }
            out
        }
    };
    if matrix {
        for s in cov.chunks_exact_mut(d * d) {
            for i in 0..d {
                tick.work(4 * d)?;
                for j in 0..i {
                    s[j * d + i] = s[i * d + j];
                }
                s[i * d + i] += reg;
            }
        }
    } else {
        for s in cov.chunks_mut(PART) {
            tick.work(s.len())?;
            s.iter_mut().for_each(|v| *v += reg);
        }
    }
    let floor_share = floors.iter().zip(&mass).map(|(f, m)| f / m).collect();
    Ok(Moments { weights, floor_share, means, cov })
}
