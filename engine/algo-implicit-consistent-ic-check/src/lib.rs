//! Certificate for consistent initial values, independent of the pack: F is
//! evaluated again at the returned point, the kept components are compared
//! bit for bit, and the scale of the test is rebuilt from fourth-order
//! differences of F (the pack uses second-order ones or the user's Jacobian).
//! Also `min_norm_step`, the weighted least-norm Newton step by normal
//! equations, a second method for the pack's pivoted QR.

#[derive(Debug, PartialEq)]
pub enum Refusal {
    Length,
    TooManyKept(usize),
    NotFinite,
    /// index into (y, yp)
    KeptChanged(usize),
    /// equation, |F_i| / s_i
    Residual(usize, f64),
}

pub struct Claim<'a> {
    pub t0: f64,
    pub guess: (&'a [f64], &'a [f64]),
    pub keep: (&'a [bool], &'a [bool]),
    pub rtol: f64,
    pub atol: &'a [f64],
    pub result: (&'a [f64], &'a [f64]),
}

/// n rows of 2n derivatives by (8 (f(h) - f(-h)) - (f(2h) - f(-2h))) / 12h
pub fn derivative(f: &mut dyn FnMut(f64, &[f64], &[f64]) -> Vec<f64>, t: f64, y: &[f64], yp: &[f64]) -> Vec<Vec<f64>> {
    let n = y.len();
    let mut out = vec![vec![0.0; 2 * n]; n];
    for j in 0..2 * n {
        let base = if j < n { y[j] } else { yp[j - n] };
        let h = 2f64.powi(-11) * base.abs().max(2f64.powi(-4));
        let mut at = |d: f64| {
            let (mut a, mut b) = (y.to_vec(), yp.to_vec());
            if j < n {
                a[j] += d
            } else {
                b[j - n] += d
            }
            f(t, &a, &b)
        };
        let (p1, m1, p2, m2) = (at(h), at(-h), at(2.0 * h), at(-2.0 * h));
        for i in 0..n {
            out[i][j] = (8.0 * (p1[i] - m1[i]) - (p2[i] - m2[i])) / (12.0 * h);
        }
    }
    out
}

/// The largest |F_i| / s_i, or why the claim is refused. The scale is
/// allowed 1 percent, for the differences.
pub fn verify(f: &mut dyn FnMut(f64, &[f64], &[f64]) -> Vec<f64>, c: &Claim) -> Result<f64, Refusal> {
    let n = c.guess.0.len();
    if [c.guess.1.len(), c.keep.0.len(), c.keep.1.len(), c.result.0.len(), c.result.1.len(), c.atol.len()] != [n; 6] {
        return Err(Refusal::Length);
    }
    let kept = c.keep.0.iter().chain(c.keep.1).filter(|k| **k).count();
    if kept > n {
        return Err(Refusal::TooManyKept(kept));
    }
    let both = |p: (&[f64], &[f64])| [p.0, p.1].concat();
    let (z, z0) = (both(c.result), both(c.guess));
    if z.iter().any(|x| !x.is_finite()) {
        return Err(Refusal::NotFinite);
    }
    for (j, k) in c.keep.0.iter().chain(c.keep.1).enumerate() {
        if *k && z[j].to_bits() != z0[j].to_bits() {
            return Err(Refusal::KeptChanged(j));
        }
    }
    let r = f(c.t0, c.result.0, c.result.1);
    if r.len() != n || r.iter().any(|x| !x.is_finite()) {
        return Err(Refusal::NotFinite);
    }
    let d = derivative(f, c.t0, c.result.0, c.result.1);
    let mut worst = 0.0f64;
    for i in 0..n {
        let s: f64 = (0..2 * n).map(|j| d[i][j].abs() * (c.rtol * z[j].abs() + c.atol[j % n])).sum();
        let q = if r[i] == 0.0 { 0.0 } else { r[i].abs() / s };
        if !(q <= 1.01) {
            return Err(Refusal::Residual(i, q));
        }
        worst = worst.max(q);
    }
    Ok(worst)
}

/// d minimising sum (d_j / w_j)^2 with J d = -r: d = -W^2 J^T (J W^2 J^T)^-1 r,
/// by Gaussian elimination with partial pivoting. None if singular.
pub fn min_norm_step(j: &[Vec<f64>], w: &[f64], r: &[f64]) -> Option<Vec<f64>> {
    let n = r.len();
    let mut a: Vec<Vec<f64>> = (0..n)
        .map(|i| {
            let mut row: Vec<f64> = (0..n).map(|k| (0..w.len()).map(|c| j[i][c] * j[k][c] * w[c] * w[c]).sum()).collect();
            row.push(-r[i]);
            row
        })
        .collect();
    for k in 0..n {
        let p = (k..n).max_by(|&x, &y| a[x][k].abs().total_cmp(&a[y][k].abs()))?;
        a.swap(k, p);
        if a[k][k] == 0.0 {
            return None;
        }
        for i in k + 1..n {
            let q = a[i][k] / a[k][k];
            for c in k..=n {
                a[i][c] -= q * a[k][c];
            }
        }
    }
    let mut x = vec![0.0; n];
    for i in (0..n).rev() {
        x[i] = (a[i][n] - (i + 1..n).map(|c| a[i][c] * x[c]).sum::<f64>()) / a[i][i];
    }
    Some((0..w.len()).map(|c| w[c] * w[c] * (0..n).map(|i| j[i][c] * x[i]).sum::<f64>()).collect())
}
