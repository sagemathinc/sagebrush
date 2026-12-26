//! Gaussian measures (SPEC.md, section 5).  Matrices are d x d, row by row.

use crate::grid::{ldexp, log2_floor};
use crate::{all_finite, fin, mix, product, sum, Cancel, Error};

/// [`gaussian_w2`]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GaussianDistance {
    /// |m1 - m2|^2
    pub mean_part: f64,
    /// tr(S1 + S2 - 2 (S1^(1/2) S2 S1^(1/2))^(1/2))
    pub bures_squared: f64,
    /// Their sum, W_2^2.
    pub squared: f64,
    /// W_2
    pub distance: f64,
}

/// [`gaussian_barycenter`]
#[derive(Debug, Clone, PartialEq)]
pub struct GaussianBarycenter {
    pub mean: Vec<f64>,
    pub cov: Vec<f64>,
    pub iterations: usize,
    /// |S - sum lambda_j (S^(1/2) S_j S^(1/2))^(1/2)| / |S|, Frobenius norms
    pub residual: f64,
    pub converged: bool,
    /// sum lambda_j W_2^2
    pub objective: f64,
}

const EPS: f64 = f64::EPSILON;

fn mul(a: &[f64], b: &[f64], d: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut c = vec![0.0; d * d];
    for i in 0..d {
        cancel.row(i, d * d)?;
        for k in 0..d {
            let t = a[i * d + k];
            for j in 0..d {
                c[i * d + j] += t * b[k * d + j];
            }
        }
    }
    Ok(c)
}

fn transpose(a: &[f64], d: usize) -> Vec<f64> {
    (0..d * d).map(|k| a[k % d * d + k / d]).collect()
}

fn symmetrise(a: &mut [f64], d: usize) {
    for i in 0..d {
        for j in 0..i {
            let t = 0.5 * a[i * d + j] + 0.5 * a[j * d + i];
            a[i * d + j] = t;
            a[j * d + i] = t;
        }
    }
}

fn norm(a: &[f64]) -> f64 {
    let top = a.iter().fold(0.0, |t: f64, x| t.max(x.abs()));
    if top == 0.0 {
        return 0.0;
    }
    top * a.iter().map(|x| (x / top) * (x / top)).sum::<f64>().sqrt()
}

/// The rotation (c, s) that makes [[p, r], [r, q]] diagonal (Borges, formula for delta, t, c, s).
fn rotation(p: f64, q: f64, r: f64) -> (f64, f64) {
    let tau = (q - p) / (2.0 * r);
    let t = if tau.abs() > 1e150 {
        0.5 / tau
    } else {
        tau.signum() / (tau.abs() + (1.0 + tau * tau).sqrt())
    };
    let c = 1.0 / (1.0 + t * t).sqrt();
    (c, t * c)
}

/// Eigenvalues and eigenvectors (rows of the second result) of a symmetric matrix, by cyclic Jacobi rotations.
fn eigen(s: &[f64], d: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let mut a = s.to_vec();
    let mut v = vec![0.0; d * d];
    for i in 0..d {
        v[i * d + i] = 1.0;
    }
    let size = norm(&a);
    for _ in 0..60 {
        let mut off = 0.0f64;
        for p in 0..d {
            for q in p + 1..d {
                cancel.row(q, 8 * d)?;
                let r = a[p * d + q];
                off = off.max(r.abs());
                if r.abs() <= 1e-18 * size {
                    continue;
                }
                let (c, s) = rotation(a[p * d + p], a[q * d + q], r);
                for k in 0..d {
                    let (x, y) = (a[k * d + p], a[k * d + q]);
                    a[k * d + p] = c * x - s * y;
                    a[k * d + q] = s * x + c * y;
                }
                for k in 0..d {
                    let (x, y) = (a[p * d + k], a[q * d + k]);
                    a[p * d + k] = c * x - s * y;
                    a[q * d + k] = s * x + c * y;
                    let (x, y) = (v[p * d + k], v[q * d + k]);
                    v[p * d + k] = c * x - s * y;
                    v[q * d + k] = s * x + c * y;
                }
                a[p * d + q] = 0.0;
                a[q * d + p] = 0.0;
            }
        }
        if off <= 1e-17 * size {
            break;
        }
    }
    Ok(((0..d).map(|i| a[i * d + i]).collect(), v))
}

/// V^T diag(f(w)) V
fn rebuild(w: &[f64], v: &[f64], f: impl Fn(f64) -> f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let d = w.len();
    let mut s = vec![0.0; d * d];
    for k in 0..d {
        cancel.row(k, d * d)?;
        let t = f(w[k]);
        if t != 0.0 {
            for i in 0..d {
                let x = t * v[k * d + i];
                for j in 0..d {
                    s[i * d + j] += x * v[k * d + j];
                }
            }
        }
    }
    symmetrise(&mut s, d);
    Ok(s)
}

/// Eigenvalues of a covariance with those of rounding size set to 0.
fn spectrum(s: &[f64], d: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let (mut w, v) = eigen(s, d, cancel)?;
    let top = w.iter().fold(0.0, |t: f64, x| t.max(x.abs()));
    for x in w.iter_mut() {
        if *x < -1e-12 * top {
            return Err(Error::NotPsd);
        }
        if *x <= d as f64 * EPS * top {
            *x = 0.0;
        }
    }
    Ok((w, v))
}

/// The symmetric square root of a positive semidefinite matrix.
fn sqrt(s: &[f64], d: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let (w, v) = spectrum(s, d, cancel)?;
    rebuild(&w, &v, f64::sqrt, cancel)
}

fn check_cov(s: &[f64], d: usize) -> Result<Vec<f64>, Error> {
    if Some(s.len()) != d.checked_mul(d) {
        return Err(Error::Shape);
    }
    all_finite(s)?;
    let top = s.iter().fold(0.0, |t: f64, x| t.max(x.abs()));
    for i in 0..d {
        for j in 0..i {
            if (s[i * d + j] / 2.0 - s[j * d + i] / 2.0).abs() > 0.5e-12 * top {
                return Err(Error::NotPsd);
            }
        }
    }
    let mut s = s.to_vec();
    symmetrise(&mut s, d);
    Ok(s)
}

/// The orthogonal polar factor of x (some one, if x is singular), by one-sided Jacobi rotations
/// (Gao, Ma, Shao, section 2 and Algorithm 1): x = W diag(sigma) V^T, U = W V^T.
fn polar(x: &[f64], d: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    // (squares of entries are formed below: bring them to size 1)
    let size = fin(norm(x))?;
    let x: Vec<f64> = x.iter().map(|t| if size > 0.0 { t / size } else { 0.0 }).collect();
    // rows of g: columns of x V; rows of v: columns of V
    let mut g = vec![0.0; d * d];
    let mut v = vec![0.0; d * d];
    for i in 0..d {
        v[i * d + i] = 1.0;
        for j in 0..d {
            g[j * d + i] = x[i * d + j];
        }
    }
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
    let tiny = EPS.powi(4);
    for _ in 0..60 {
        let mut turned = false;
        for p in 0..d {
            for q in p + 1..d {
                cancel.row(q, 8 * d)?;
                let (gp, gq) = (&g[p * d..(p + 1) * d], &g[q * d..(q + 1) * d]);
                let (a, b, r) = (dot(gp, gp), dot(gq, gq), dot(gp, gq));
                if r.abs() <= 1e-16 * (a * b).sqrt() || r.abs() <= tiny {
                    continue;
                }
                turned = true;
                let (c, s) = rotation(a, b, r);
                for m in [&mut g, &mut v] {
                    for k in 0..d {
                        let (x, y) = (m[p * d + k], m[q * d + k]);
                        m[p * d + k] = c * x - s * y;
                        m[q * d + k] = s * x + c * y;
                    }
                }
            }
        }
        if !turned {
            break;
        }
    }
    let sigma: Vec<f64> = g.chunks_exact(d).map(norm).collect();
    let mut w: Vec<Vec<f64>> = vec![Vec::new(); d];
    let mut have: Vec<Vec<f64>> = Vec::new();
    // The columns are orthogonal relative to their own lengths, so a short one is as good as a long one; only those that
    // are nothing but rounding are not.  So: from the longest down, orthogonalised again, and left out if little remains.
    let mut order: Vec<usize> = (0..d).filter(|&k| sigma[k] > 0.0).collect();
    order.sort_by(|&i, &j| sigma[j].total_cmp(&sigma[i]));
    for k in order {
        cancel.check()?;
        let mut e: Vec<f64> = g[k * d..(k + 1) * d].iter().map(|x| x / sigma[k]).collect();
        let mut left = 1.0;
        for _ in 0..2 {
            for h in &have {
                let t = dot(h, &e);
                e.iter_mut().zip(h).for_each(|(x, y)| *x -= t * y);
            }
            left = norm(&e);
            if left < 0.5 {
                break;
            }
            e.iter_mut().for_each(|x| *x /= left);
        }
        if left >= 0.5 {
            have.push(e.clone());
            w[k] = e;
        }
    }
    // complete to an orthonormal basis: the unit vector with the largest rest, twice orthogonalised
    for k in 0..d {
        if w[k].is_empty() {
            cancel.check()?;
            let left = |i: usize| 1.0 - have.iter().map(|h| h[i] * h[i]).sum::<f64>();
            let i = (0..d).max_by(|&i, &j| left(i).total_cmp(&left(j))).unwrap_or(0);
            let mut e = vec![0.0; d];
            e[i] = 1.0;
            for _ in 0..2 {
                for h in &have {
                    let t = dot(h, &e);
                    e.iter_mut().zip(h).for_each(|(x, y)| *x -= t * y);
                }
                let t = norm(&e);
                e.iter_mut().for_each(|x| *x /= t);
            }
            have.push(e.clone());
            w[k] = e;
        }
    }
    let mut u = vec![0.0; d * d];
    for k in 0..d {
        cancel.row(k, d * d)?;
        for i in 0..d {
            for j in 0..d {
                u[i * d + j] += w[k][i] * v[k * d + j];
            }
        }
    }
    Ok(u)
}

/// min over orthogonal U of |A - B U| for A A^T and B^2, B symmetric.
fn bures(a: &[f64], b: &[f64], d: usize, cancel: Cancel) -> Result<f64, Error> {
    if a == b {
        return Ok(0.0);
    }
    let u = polar(&mul(b, a, d, cancel)?, d, cancel)?;
    let bu = mul(b, &u, d, cancel)?;
    let diff: Vec<f64> = a.iter().zip(&bu).map(|(x, y)| x - y).collect();
    Ok(norm(&diff))
}

fn mean_distance(m1: &[f64], m2: &[f64]) -> f64 {
    norm(&m1.iter().zip(m2).map(|(x, y)| x - y).collect::<Vec<_>>())
}

/// 2 floor(log2 of the largest entry, halved)
fn even_shift(top: f64) -> i32 {
    if top == 0.0 {
        0
    } else {
        2 * log2_floor(top).div_euclid(2)
    }
}

fn dim(d: usize) -> Result<(), Error> {
    if d == 0 {
        Err(Error::Empty)
    } else {
        Ok(())
    }
}

/// W_2 between N(m1, s1) and N(m2, s2).
pub fn gaussian_w2(m1: &[f64], s1: &[f64], m2: &[f64], s2: &[f64], cancel: Cancel) -> Result<GaussianDistance, Error> {
    let d = m1.len();
    dim(d)?;
    if m2.len() != d {
        return Err(Error::Shape);
    }
    all_finite(m1)?;
    all_finite(m2)?;
    let (mut s1, mut s2) = (check_cov(s1, d)?, check_cov(s2, d)?);
    // work at size 1
    let shift = even_shift(s1.iter().chain(&s2).fold(0.0, |t: f64, x| t.max(x.abs())));
    s1.iter_mut().chain(s2.iter_mut()).for_each(|x| *x = ldexp(*x, -shift));
    let far = mean_distance(m1, m2);
    let b = bures(&sqrt(&s1, d, cancel)?, &sqrt(&s2, d, cancel)?, d, cancel)?;
    let (mean_part, bures_squared) = (fin(far * far)?, fin(ldexp(b * b, shift))?);
    let squared = fin(mean_part + bures_squared)?;
    // (the squares may be too small for f64, the distance not)
    let distance = if squared >= 1e-280 { squared.sqrt() } else { far.hypot(ldexp(b, shift / 2)) };
    Ok(GaussianDistance { mean_part, bures_squared, squared, distance })
}

/// The W_2 barycentre of Gaussians: `means` is k x d, `covs` k x d x d.
pub fn gaussian_barycenter(
    d: usize,
    means: &[f64],
    covs: &[f64],
    lambda: &[f64],
    tol: f64,
    max_iter: usize,
    cancel: Cancel,
) -> Result<GaussianBarycenter, Error> {
    dim(d)?;
    if !(tol.is_finite() && tol >= 0.0) {
        return Err(Error::BadParameter("tol"));
    }
    let k = lambda.len();
    let l = mix(lambda, k)?;
    if Some(means.len()) != k.checked_mul(d) || Some(covs.len()) != d.checked_mul(d).and_then(|q| q.checked_mul(k)) {
        return Err(Error::Shape);
    }
    all_finite(means)?;
    all_finite(covs)?;
    // work at size 1
    let mut parts = Vec::new();
    let mut definite = false;
    // the size of the square root of the answer: about sum lambda_j |S_j|^(1/2), whatever a measure of weight 0 holds
    let mut size = 0.0;
    for j in 0..k {
        // each at its own size first
        let mut s = check_cov(&covs[j * d * d..(j + 1) * d * d], d)?;
        let own = even_shift(s.iter().fold(0.0, |t: f64, x| t.max(x.abs())));
        s.iter_mut().for_each(|x| *x = ldexp(*x, -own));
        let (w, v) = spectrum(&s, d, cancel)?;
        if l[j] > 0.0 {
            definite |= w.iter().all(|&x| x > 0.0);
            size += l[j] * ldexp(1.0, own / 2);
            parts.push((l[j], &means[j * d..(j + 1) * d], rebuild(&w, &v, f64::sqrt, cancel)?, own));
        }
    }
    if !definite {
        return Err(Error::NotPsd);
    }
    let shift = 2 * log2_floor(size);
    for (_, _, r, own) in parts.iter_mut() {
        r.iter_mut().for_each(|x| *x = ldexp(*x, (*own - shift) / 2));
    }
    let blend = |f: &dyn Fn(usize, usize) -> f64, len: usize| -> Vec<f64> {
        (0..len).map(|i| sum(parts.iter().enumerate().map(|(q, p)| p.0 * f(q, i)))).collect()
    };
    let mean = blend(&|q, i| parts[q].1[i], d);
    // F with S = F F^T instead of S: no square root and no inverse is taken on the way (SPEC.md, section 5)
    let mut f = blend(&|q, i| parts[q].2[i], d * d);
    let mut iterations = 0;
    let residual = loop {
        cancel.check()?;
        let mut next = vec![0.0; d * d];
        for (l, _, r, _) in &parts {
            let u = polar(&mul(r, &f, d, cancel)?, d, cancel)?;
            next.iter_mut().zip(mul(r, &u, d, cancel)?).for_each(|(x, y)| *x += l * y);
        }
        all_finite(&next).map_err(|_| Error::Overflow)?;
        let diff: Vec<f64> = f.iter().zip(&next).map(|(x, y)| x - y).collect();
        let ft = transpose(&f, d);
        let r = fin(norm(&mul(&ft, &diff, d, cancel)?) / norm(&mul(&ft, &f, d, cancel)?))?;
        if r <= tol || iterations >= max_iter {
            break r;
        }
        f = next;
        iterations += 1;
    };
    let mut objective = 0.0;
    for (l, m, r, _) in &parts {
        let (far, b) = (mean_distance(&mean, m), bures(&f, r, d, cancel)?);
        objective += product(&[*l, far, far]) + ldexp(product(&[*l, b, b]), shift);
    }
    let cov = mul(&f, &transpose(&f, d), d, cancel)?;
    let cov = cov.iter().map(|&x| fin(ldexp(x, shift))).collect::<Result<Vec<f64>, _>>()?;
    Ok(GaussianBarycenter { mean, cov, iterations, residual, converged: residual <= tol, objective: fin(objective)? })
}
