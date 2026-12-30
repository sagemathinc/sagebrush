//! Gromov-Wasserstein by conditional gradient (SPEC.md, section 7).

use crate::exact::on_masses;
use crate::grid::{ldexp, log2_floor, masses, Unit};
use crate::{all_finite, cells, exact_cells, fin, product, sum, Cancel, Error};

/// [`gromov_wasserstein`]: a stationary coupling, not in general the best one.
#[derive(Debug, Clone)]
pub struct GromovPlan {
    /// n x m
    pub plan: Vec<f64>,
    /// sum |C1_ik - C2_jl|^2 T_ij T_kl
    pub value: f64,
    /// sqrt(value) / mass
    pub distance: f64,
    /// <grad, T - T'> >= 0, where T' minimises the linear part; 0 at a stationary point.
    pub gap: f64,
    pub iterations: usize,
    /// gap <= tol (sum |C1|^2 a a + sum |C2|^2 b b)
    pub converged: bool,
}

/// A B^T for A (n x k), B (m x k).
fn times_t(a: &[f64], b: &[f64], k: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut out = Vec::with_capacity(a.len() / k * (b.len() / k));
    for x in a.chunks_exact(k) {
        cancel.check()?;
        out.extend(b.chunks_exact(k).map(|y| x.iter().zip(y).map(|(p, q)| p * q).sum::<f64>()));
    }
    Ok(out)
}

/// A T for A (n x n), T (n x m).
fn times(a: &[f64], t: &[f64], n: usize, m: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut out = vec![0.0; n * m];
    for (o, a) in out.chunks_exact_mut(m).zip(a.chunks_exact(n)) {
        cancel.check()?;
        for (&w, t) in a.iter().zip(t.chunks_exact(m)) {
            if w != 0.0 {
                o.iter_mut().zip(t).for_each(|(o, t)| *o += w * t);
            }
        }
    }
    Ok(out)
}

/// The given rows and columns of a matrix with m columns.
fn pick(c: &[f64], m: usize, rows: &[usize], cols: &[usize]) -> Vec<f64> {
    rows.iter().flat_map(|&i| cols.iter().map(move |&j| c[i * m + j])).collect()
}

fn transpose(a: &[f64], n: usize) -> Vec<f64> {
    (0..n * n).map(|k| a[k % n * n + k / n]).collect()
}

fn inner(a: &[f64], b: &[f64]) -> f64 {
    sum(a.iter().zip(b).map(|(x, y)| x * y))
}

/// A stationary point of E(T) = sum |C1_ik - C2_jl|^2 T_ij T_kl over the plans from a to b, from `start` (n x m) or
/// from a b^T / mass.
#[allow(clippy::too_many_arguments)]
pub fn gromov_wasserstein(
    c1: &[f64],
    c2: &[f64],
    a: &[f64],
    b: &[f64],
    start: Option<&[f64]>,
    tol: f64,
    max_iter: usize,
    cancel: Cancel,
) -> Result<GromovPlan, Error> {
    let (n, m) = (a.len(), b.len());
    if cells(n, n)? != c1.len() || cells(m, m)? != c2.len() {
        return Err(Error::Shape);
    }
    exact_cells(n, m)?;
    if !(tol.is_finite() && tol >= 0.0) {
        return Err(Error::BadParameter("tol"));
    }
    let mut w = masses(&[(n, Some(a)), (m, Some(b))])?;
    all_finite(c1)?;
    all_finite(c2)?;
    // work with mass 1 and costs of size 1: products of four small numbers would leave the range of f64
    let full = w.unit.mass(w.total);
    w.unit = Unit::Div(w.total);
    let t: Option<Vec<f64>> = match start {
        None => None,
        Some(t) => {
            if t.len() != n * m {
                return Err(Error::Shape);
            }
            all_finite(t)?;
            let t: Vec<f64> = t.iter().map(|x| x / full).collect();
            let mut off = 0.0;
            for (row, &a) in t.chunks_exact(m).zip(&w.q[0]) {
                off += (row.iter().sum::<f64>() - w.unit.mass(a)).abs();
            }
            for (j, &b) in w.q[1].iter().enumerate() {
                off += ((0..n).map(|i| t[i * m + j]).sum::<f64>() - w.unit.mass(b)).abs();
            }
            if t.iter().any(|&x| x < 0.0) || !(off <= 1e-9) {
                return Err(Error::BadParameter("start"));
            }
            Some(t)
        }
    };
    // the lines of weight 0 take no part, whatever their costs are
    let used = |q: &[i128]| (0..q.len()).filter(|&i| q[i] > 0).collect::<Vec<_>>();
    let (rows, cols) = (used(&w.q[0]), used(&w.q[1]));
    let (c1, c2) = (&pick(c1, n, &rows, &rows)[..], &pick(c2, m, &cols, &cols)[..]);
    let t = t.map(|t| pick(&t, m, &rows, &cols));
    w.q.iter_mut().for_each(|q| q.retain(|&q| q > 0));
    let (all, (n, m)) = ((n, m), (rows.len(), cols.len()));
    let top = c1.iter().chain(c2).fold(0.0, |t: f64, x| t.max(x.abs()));
    let shift = if top > 0.0 { log2_floor(top) } else { 0 };
    let resize = |c: &[f64]| c.iter().map(|&x| ldexp(x, -shift)).collect::<Vec<f64>>();
    let (c1, c2) = (&resize(c1)[..], &resize(c2)[..]);
    let a: Vec<f64> = w.q[0].iter().map(|&q| w.unit.mass(q)).collect();
    let b: Vec<f64> = w.q[1].iter().map(|&q| w.unit.mass(q)).collect();
    let mut t = t.unwrap_or_else(|| a.iter().flat_map(|x| b.iter().map(move |y| x * y)).collect());
    let squares = |c: &[f64], w: &[f64]| {
        let n = w.len();
        sum(c.chunks_exact(n).zip(w).map(|(r, x)| x * r.iter().zip(w).map(|(c, y)| c * c * y).sum::<f64>()))
    };
    let scale = fin(squares(c1, &a) + squares(c2, &b))?;
    let (c1t, c2t) = (transpose(c1, n), transpose(c2, m));
    let symmetric = c1t == c1 && c2t == c2;
    // cross(T) = C1 T C2^T, and C1^T T C2 for the other half of the gradient
    let cross = |t: &[f64]| -> Result<(Vec<f64>, Vec<f64>), Error> {
        let x = times_t(&times(c1, t, n, m, cancel)?, c2, m, cancel)?;
        let y = if symmetric { Vec::new() } else { times_t(&times(&c1t, t, n, m, cancel)?, &c2t, m, cancel)? };
        Ok((x, y))
    };
    let (mut x, mut y) = cross(&t)?;
    let mut iterations = 0;
    let gap = loop {
        cancel.check()?;
        // the gradient without its terms r_i + s_j, which no plan can see
        let grad: Vec<f64> = if symmetric {
            x.iter().map(|x| -4.0 * x).collect()
        } else {
            x.iter().zip(&y).map(|(x, y)| -2.0 * (x + y)).collect()
        };
        all_finite(&grad).map_err(|_| Error::Overflow)?;
        let p = on_masses(&w, &grad, cancel)?;
        let mut to = vec![0.0; n * m];
        for e in &p.entries {
            to[e.i * m + e.j] = e.mass;
        }
        let dir: Vec<f64> = to.iter().zip(&t).map(|(p, q)| p - q).collect();
        let gap = fin(-inner(&grad, &dir))?;
        let (px, py) = cross(&to)?;
        let dx: Vec<f64> = px.iter().zip(&x).map(|(p, q)| p - q).collect();
        // E(T + s D) = E(T) - gap s + bend s^2
        let bend = fin(-2.0 * inner(&dx, &dir))?;
        let s = if bend > 0.0 { (gap / (2.0 * bend)).clamp(0.0, 1.0) } else { 1.0 };
        // (with bend < 0 a step can help although gap = 0: a saddle)
        let gain = gap * s - bend * s * s;
        let still = gap <= tol * scale && gain <= tol * scale;
        if still || gain <= 0.0 || iterations >= max_iter {
            break gap.max(0.0);
        }
        if s == 1.0 {
            (t, x, y) = (to, px, py);
        } else {
            t.iter_mut().zip(&dir).for_each(|(t, d)| *t += s * d);
            x.iter_mut().zip(&dx).for_each(|(x, d)| *x += s * d);
            y.iter_mut().zip(&py).for_each(|(y, p)| *y += s * (p - *y));
        }
        iterations += 1;
    };
    // the value: a sum of squares over the support, if that is short; else by the expansion
    let support: Vec<(usize, usize, f64)> =
        (0..n * m).filter(|&k| t[k] > 0.0).map(|k| (k / m, k % m, t[k])).collect();
    // (in units of `size`: 1, or the largest difference if huge costs that match leave only small ones)
    let mut size = 1.0;
    let mut value;
    if support.len() <= 1 << 13 {
        loop {
            let mut parts = Vec::with_capacity(support.len());
            let mut top = 0.0f64;
            for &(i, j, p) in &support {
                cancel.check()?;
                let row = support.iter().map(|&(k, l, q)| {
                    let d = (c1[i * n + k] - c2[j * m + l]).abs();
                    top = top.max(d);
                    (d / size) * (d / size) * q
                });
                parts.push(p * row.sum::<f64>());
            }
            value = sum(parts);
            if value >= 1e-280 || top == 0.0 || size != 1.0 {
                break;
            }
            size = top;
        }
    } else {
        value = (scale - 2.0 * inner(&x, &t)).max(0.0);
    }
    // back to the caller's sizes, with the powers of 2 in one step
    let e = log2_floor(full);
    let f = ldexp(full, -e);
    let back = |x: f64| fin(ldexp(x * f * f, 2 * (shift + e)));
    let unit = ldexp(size, shift);
    let mut plan = vec![0.0; all.0 * all.1];
    for (&i, t) in rows.iter().zip(t.chunks_exact(m)) {
        cols.iter().zip(t).for_each(|(&j, x)| plan[i * all.1 + j] = x * full);
    }
    Ok(GromovPlan {
        plan,
        value: if size == 1.0 { back(value)? } else { fin(product(&[value, unit, unit, full, full]))? },
        distance: fin(value.sqrt() * unit)?,
        gap: back(gap)?,
        iterations,
        converged: gap <= tol * scale,
    })
}
