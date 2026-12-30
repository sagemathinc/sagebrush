//! Barycentres of discrete measures (SPEC.md, section 6).

use crate::exact::{plan_squares, Entry};
use crate::grid::{check_weights, masses, Masses, Unit};
use crate::sinkhorn::{lse, ColumnLse, SinkhornOptions};
use crate::{all_finite, cells, exact_cells, fin, mix, points, sum, Cancel, Error};

/// [`barycenter_fixed`]
#[derive(Debug, Clone)]
pub struct FixedBarycenter {
    /// Weights on the support, with the mass of the measures.
    pub weights: Vec<f64>,
    /// sum_s lambda_s |P_s 1 - a|_1
    pub marginal_error: f64,
    /// A lower bound for min_a sum lambda_s L_e(a, b_s).
    pub dual_objective: f64,
    pub iterations: usize,
    pub converged: bool,
}

/// [`barycenter_free`]
#[derive(Debug, Clone)]
pub struct FreeBarycenter {
    /// k x d
    pub points: Vec<f64>,
    /// sum lambda_s W_2^2(result, measure s), masses normalised to 1
    pub objective: f64,
    pub iterations: usize,
    pub converged: bool,
}

struct Part<'a> {
    l: f64,
    c: &'a [f64],
    m: usize,
    cols: Vec<usize>,
    b: Vec<f64>,
    lb: Vec<f64>,
    f: Vec<f64>,
    g: Vec<f64>,
}

/// Entropic barycentre on a fixed support of n points; `costs[s]` is n x (length of `measures[s]`).
pub fn barycenter_fixed(
    n: usize,
    costs: &[&[f64]],
    measures: &[&[f64]],
    lambda: &[f64],
    opts: &SinkhornOptions,
    cancel: Cancel,
) -> Result<FixedBarycenter, Error> {
    if costs.len() != measures.len() {
        return Err(Error::Shape);
    }
    let l = mix(lambda, costs.len())?;
    let mut parts = Vec::new();
    let mut mass = None;
    let (mut range, mut top) = (0.0f64, 0.0f64);
    for ((&c, &b), &l) in costs.iter().zip(measures).zip(&l) {
        let m = b.len();
        if cells(n, m)? != c.len() {
            return Err(Error::Shape);
        }
        check_weights(b)?;
        all_finite(c)?;
        let s = fin(sum(b.iter().copied()))?;
        let t = *mass.get_or_insert(s);
        if (s - t).abs() > 1e-9 * s.max(t) {
            return Err(Error::Unbalanced);
        }
        if l > 0.0 {
            let cols: Vec<usize> = (0..m).filter(|&j| b[j] > 0.0).collect();
            // (only of the costs that count)
            let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
            for (i, row) in c.chunks_exact(m).enumerate() {
                cancel.row(i, m)?;
                (low, high) = cols.iter().fold((low, high), |(a, b), &j| (a.min(row[j]), b.max(row[j])));
            }
            range = range.max(fin(high - low)?);
            top = top.max(low.abs()).max(high.abs());
            let b: Vec<f64> = cols.iter().map(|&j| b[j] * (t / s)).collect();
            let lb = b.iter().map(|x| x.ln()).collect();
            parts.push(Part { l, c, m, g: vec![0.0; cols.len()], cols, b, lb, f: vec![0.0; n] });
        }
    }
    opts.check(top)?;
    let mass = mass.unwrap_or(0.0);
    let stages = opts.stages(range);
    let mut iterations = 0;
    let mut out = None;
    'all: for (q, &e) in stages.iter().enumerate() {
        let last = q + 1 == stages.len();
        let goal = if last { opts.tol } else { opts.tol.max(1e-2) } * mass;
        loop {
            if !last && iterations + 1 >= opts.max_iter {
                // the last round belongs to the e that was asked for
                continue 'all;
            }
            // g: the columns get the marginals b_s
            let mut lk = Vec::with_capacity(parts.len());
            for p in parts.iter_mut() {
                let mut s = ColumnLse::new(p.cols.len());
                let mut t = vec![0.0; p.cols.len()];
                for (i, row) in p.c.chunks_exact(p.m).enumerate() {
                    cancel.row(i, p.m)?;
                    t.iter_mut().zip(&p.cols).for_each(|(t, &j)| *t = (p.f[i] - row[j]) / e);
                    s.add(&t);
                }
                p.g = s.get().iter().zip(&p.lb).map(|(s, l)| e * (l - s)).collect();
                let mut r = Vec::with_capacity(n);
                for (i, row) in p.c.chunks_exact(p.m).enumerate() {
                    cancel.row(i, p.m)?;
                    t.iter_mut().zip(&p.cols).zip(&p.g).for_each(|((t, &j), g)| *t = (g - row[j]) / e);
                    r.push(lse(&t));
                }
                lk.push(r);
            }
            // a = the weighted geometric mean of K_s exp(g_s/e)
            let la: Vec<f64> = (0..n).map(|i| sum(parts.iter().zip(&lk).map(|(p, r)| p.l * r[i]))).collect();
            iterations += 1;
            let err = sum(parts.iter().zip(&lk).map(|(p, r)| {
                p.l * (0..n).map(|i| (r[i] + p.f[i] / e).exp() - la[i].exp()).map(f64::abs).sum::<f64>()
            }));
            let good = err <= goal;
            if last && (good || iterations >= opts.max_iter) {
                let pay = |p: &Part| p.l * sum(p.g.iter().zip(&p.b).map(|(g, b)| g * b));
                out = Some((la, err, fin(sum(parts.iter().map(pay)) - e * mass)?, good));
                break 'all;
            }
            if good {
                break;
            }
            for (p, r) in parts.iter_mut().zip(&lk) {
                p.f = la.iter().zip(r).map(|(a, r)| e * (a - r)).collect();
            }
        }
    }
    let Some((la, err, dual_objective, converged)) = out else { return Err(Error::BadParameter("epsilon")) };
    let t = lse(&la);
    let weights = la.iter().map(|x| fin(mass * (x - t).exp())).collect::<Result<Vec<_>, _>>()?;
    Ok(FixedBarycenter { weights, marginal_error: fin(err)?, dual_objective, iterations, converged })
}

/// W_2 barycentre with k free points of weights `a`, from the start `x0` (k x d); a local answer.
/// `measures`: (points, weights) each.
#[allow(clippy::too_many_arguments)]
pub fn barycenter_free(
    x0: &[f64],
    a: &[f64],
    measures: &[(&[f64], &[f64])],
    lambda: &[f64],
    d: usize,
    tol: f64,
    max_iter: usize,
    cancel: Cancel,
) -> Result<FreeBarycenter, Error> {
    let l = mix(lambda, measures.len())?;
    if !(tol.is_finite() && tol >= 0.0) {
        return Err(Error::BadParameter("tol"));
    }
    let k = points(x0, d)?;
    if a.len() != k {
        return Err(Error::Shape);
    }
    // measures of weight 0 and points of weight 0 take no part, wherever they are; work with mass 1
    let mut parts: Vec<(f64, Vec<f64>, Masses)> = Vec::new();
    let mut rows = Vec::new();
    for (&(y, b), &l) in measures.iter().zip(&l) {
        if points(y, d)? != b.len() {
            return Err(Error::Shape);
        }
        exact_cells(k, b.len())?;
        let mut w = masses(&[(k, Some(a)), (b.len(), Some(b))])?;
        w.unit = Unit::Div(w.total);
        if l > 0.0 {
            // (`a` comes first: its integers are the same every time)
            rows = (0..k).filter(|&i| w.q[0][i] > 0).collect();
            let y = y.chunks_exact(d).zip(&w.q[1]).filter(|q| *q.1 > 0).flat_map(|q| q.0).copied().collect();
            w.q.iter_mut().for_each(|q| q.retain(|&q| q > 0));
            parts.push((l, y, w));
        }
    }
    // the plans, and the distance (sum lambda_s W_2^2)^(1/2): its square may be too small or too large for f64
    let plans = |x: &[f64]| -> Result<(f64, Vec<Vec<Entry>>), Error> {
        let mut far = Vec::new();
        let mut out = Vec::new();
        for (_, y, w) in &parts {
            let (p, r) = plan_squares(x, y, d, w, cancel)?;
            far.push(r);
            out.push(p);
        }
        let top = far.iter().fold(0.0, |t: f64, &r| t.max(r));
        if top == 0.0 {
            return Ok((0.0, out));
        }
        let mean = sum(parts.iter().zip(&far).map(|(p, r)| p.0 * (r / top) * (r / top)));
        Ok((fin(top * mean.min(1.0).sqrt())?, out))
    };
    let mut x: Vec<f64> = rows.iter().flat_map(|&i| &x0[i * d..(i + 1) * d]).copied().collect();
    let (mut far, mut p) = plans(&x)?;
    let mut iterations = 0;
    let mut converged = far == 0.0;
    while !converged && iterations < max_iter {
        let mut got = vec![0.0; rows.len()];
        for ((l, _, _), p) in parts.iter().zip(&p) {
            p.iter().for_each(|q| got[q.i] += l * q.mass);
        }
        let mut next = vec![0.0; x.len()];
        for ((l, y, _), p) in parts.iter().zip(&p) {
            for q in p {
                // (first the quotient: the product with a small length could leave the range)
                let part = l * q.mass / got[q.i];
                for z in 0..d {
                    next[q.i * d + z] += part * y[q.j * d + z];
                }
            }
        }
        all_finite(&next).map_err(|_| Error::Overflow)?;
        let (v, q) = plans(&next)?;
        iterations += 1;
        // 1 - (v/far)^2 <= tol, and nothing is below 0
        converged = v == 0.0 || (far - v) / far * (1.0 + v / far) <= tol;
        if v <= far {
            (x, far, p) = (next, v, q);
        }
    }
    let mut points = x0.to_vec();
    rows.iter().zip(x.chunks_exact(d)).for_each(|(&i, x)| points[i * d..(i + 1) * d].copy_from_slice(x));
    Ok(FreeBarycenter { points, objective: fin(far * far)?, iterations, converged })
}
