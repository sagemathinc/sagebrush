//! E-step: log densities through the precision factors, log-sum-exp over the components.

use crate::linalg::Tick;
use crate::{Data, Error, Kind, Model, PART};

const LN_2PI: f64 = 1.837_877_066_409_345_5;

/// Points per block. A block is stored by columns, so the inner loops run over points.
pub(crate) const BLOCK: usize = 128;

/// Copies rows `r0 .. r0 + m` of a row-major matrix with `c` columns into column order.
pub(crate) fn columns(x: &[f64], c: usize, r0: usize, m: usize, out: &mut [f64], tick: &mut Tick) -> Result<(), Error> {
    for from in (0..c).step_by(PART) {
        let to = c.min(from + PART);
        tick.work(m * (to - from))?;
        for (r, row) in x[r0 * c..(r0 + m) * c].chunks_exact(c).enumerate() {
            for (j, &v) in (from..to).zip(&row[from..to]) {
                out[j * m + r] = v;
            }
        }
    }
    Ok(())
}

#[inline]
fn add_squares(y: &[f64], out: &mut [f64]) {
    for (o, &v) in out.iter_mut().zip(y) {
        *o += v * v;
    }
}

/// y = sum_j p(j) * column j of `diff`, for j in 0..=i.
fn combine(diff: &[f64], m: usize, d: usize, p: &[f64], i: usize, y: &mut [f64]) {
    y.fill(0.0);
    let mut j = 0;
    while j + 4 <= i + 1 {
        let c: [f64; 4] = std::array::from_fn(|t| p[(j + t) * d + i]);
        let (a, rest) = diff[j * m..(j + 4) * m].split_at(m);
        let (b, rest) = rest.split_at(m);
        let (e, f) = rest.split_at(m);
        for ((((y, a), b), e), f) in y.iter_mut().zip(a).zip(b).zip(e).zip(f) {
            *y += (c[0] * a + c[1] * b) + (c[2] * e + c[3] * f);
        }
        j += 4;
    }
    while j <= i {
        let c = p[j * d + i];
        for (y, a) in y.iter_mut().zip(&diff[j * m..(j + 1) * m]) {
            *y += c * a;
        }
        j += 1;
    }
}

/// ln p(x_i) into `log_prob`; responsibilities and labels where asked for. A point whose log densities are all -inf gets -inf,
/// or is an error when responsibilities or labels are wanted. A row of weight 0 is no error: responsibilities 0, label 0.
pub(crate) fn run(model: &Model, data: &Data, weight: Option<&[f64]>, mut resp: Option<&mut [f64]>, log_prob: &mut [f64], mut labels: Option<&mut [usize]>, tick: &mut Tick) -> Result<(), Error> {
    let (k, d, n) = (model.k, model.d, data.n);
    let mut constant = Vec::with_capacity(k);
    for c in 0..k {
        let mut ln_det = 0.0;
        if model.kind == Kind::Spherical {
            tick.work(8)?;
            ln_det = d as f64 * model.chol[c].ln();
        } else {
            for j in 0..d {
                tick.work(8)?;
                let at = match model.kind {
                    Kind::Full => (c * d + j) * d + j,
                    Kind::Tied => j * d + j,
                    _ => c * d + j,
                };
                ln_det += model.chol[at].ln();
            }
        }
        constant.push(ln_det + model.weights[c].ln() - 0.5 * d as f64 * LN_2PI);
    }
    let size = BLOCK.min(n);
    let (mut xb, mut diff) = (vec![0.0; size * d], vec![0.0; size * d]);
    let (mut y, mut quad) = (vec![0.0; size], vec![0.0; size]);
    let mut l = vec![0.0; size * k];
    let mut r0 = 0;
    while r0 < n {
        let m = size.min(n - r0);
        columns(data.x, d, r0, m, &mut xb, tick)?;
        for c in 0..k {
            let quad = &mut quad[..m];
            quad.fill(0.0);
            for j in 0..d {
                tick.work(m)?;
                let mu = model.means[c * d + j];
                let s = match model.kind {
                    Kind::Diag => model.chol[c * d + j],
                    Kind::Spherical => model.chol[c],
                    _ => 1.0,
                };
                for (o, &x) in diff[j * m..(j + 1) * m].iter_mut().zip(&xb[j * m..(j + 1) * m]) {
                    *o = (x - mu) * s;
                }
            }
            let y = &mut y[..m];
            match model.kind {
                Kind::Diag | Kind::Spherical => {
                    for j in 0..d {
                        tick.work(m)?;
                        add_squares(&diff[j * m..(j + 1) * m], quad);
                    }
                }
                Kind::Full | Kind::Tied => {
                    let p = if model.kind == Kind::Full { &model.chol[c * d * d..(c + 1) * d * d] } else { &model.chol[..] };
                    for i in 0..d {
                        tick.work(m * (i + 1))?;
                        combine(&diff, m, d, p, i, y);
                        add_squares(y, quad);
                    }
                }
            }
            for (r, &q) in quad.iter().enumerate() {
                l[r * k + c] = constant[c] - 0.5 * q;
            }
        }
        for r in 0..m {
            tick.work(4 * k)?;
            let row = &mut l[r * k..(r + 1) * k];
            let mut top = 0;
            for c in 1..k {
                if row[c] > row[top] {
                    top = c;
                }
            }
            let max = row[top];
            if max == f64::NEG_INFINITY {
                if (resp.is_some() || labels.is_some()) && weight.is_none_or(|w| w[r0 + r] > 0.0) {
                    return Err(Error::FarPoint { row: r0 + r });
                }
                log_prob[r0 + r] = max;
                if let Some(out) = resp.as_deref_mut() {
                    out[(r0 + r) * k..(r0 + r + 1) * k].fill(0.0);
                }
                if let Some(out) = labels.as_deref_mut() {
                    out[r0 + r] = 0;
                }
                continue;
            }
            let mut rest = 0.0;
            for (c, v) in row.iter_mut().enumerate() {
                let e = *v - max;
                // exp is below 2^-1075 there
                *v = if e < -746.0 { 0.0 } else if c == top { 1.0 } else { e.exp() };
                if c != top {
                    rest += *v;
                }
            }
            log_prob[r0 + r] = max + rest.ln_1p();
            if let Some(out) = resp.as_deref_mut() {
                let s = 1.0 + rest;
                for (o, v) in out[(r0 + r) * k..(r0 + r + 1) * k].iter_mut().zip(row.iter()) {
                    *o = v / s;
                }
            }
            if let Some(out) = labels.as_deref_mut() {
                out[r0 + r] = top;
            }
        }
        r0 += m;
    }
    Ok(())
}
