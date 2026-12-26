//! Eigenvalues and eigenvectors of a dense symmetric matrix: Householder
//! tridiagonalisation and implicit QL.  Adapted from LAPACK 3.3.1 dsytd2.f
//! (lower) and dsteqr.f (the QL branch); see PROVENANCE.md.
use crate::math::{axpy, dot, hypot};
use crate::{Cancel, Meter};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EigError {
    /// `a` is not n x n with n >= 1.
    BadSize,
    /// An entry, or an eigenvalue beyond the range of f64.
    NotFinite,
    /// More than 30 n QL sweeps.
    NoConvergence,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SymEig {
    /// Ascending.
    pub values: Vec<f64>,
    /// Row i is the unit eigenvector of `values[i]`.
    pub vectors: Vec<f64>,
}

/// From here on one column's work is worth a question to `cancel` of its own.
const LARGE: usize = 1024;

/// The eigen-decomposition of the symmetric n x n matrix `a` (row-major; only the lower triangle is read).
pub fn sym_eig(n: usize, a: &[f64], cancel: &mut Cancel) -> Result<SymEig, EigError> {
    if n == 0 || n.checked_mul(n) != Some(a.len()) {
        return Err(EigError::BadSize);
    }
    let mut big = 0.0f64;
    for i in 0..n {
        for v in &a[i * n..=i * n + i] {
            if !v.is_finite() {
                return Err(EigError::NotFinite);
            }
            big = big.max(v.abs());
        }
    }
    let mut q = vec![0.0; n * n];
    for i in 0..n {
        q[i * n + i] = 1.0;
    }
    if big == 0.0 {
        return Ok(SymEig { values: vec![0.0; n], vectors: q });
    }
    let mut t = vec![0.0; n * n];
    let mut meter = Meter::default();
    let mut ask = |work: usize, cancel: &mut Cancel| meter.check(work, cancel).map_err(|_| EigError::Cancelled);
    for i in 0..n {
        ask(8 * i, cancel)?;
        for j in 0..=i {
            let v = a[i * n + j] / big;
            t[i * n + j] = v;
            t[j * n + i] = v;
        }
    }
    let mut d = vec![0.0; n];
    let mut e = vec![0.0; n];
    // reflectors: v_i in row i of `t`, right of the diagonal
    let mut tau = vec![0.0; n];
    let mut w = vec![0.0; n];
    for i in 0..n - 1 {
        if cancel() {
            return Err(EigError::Cancelled);
        }
        let (head, rest) = t.split_at_mut((i + 1) * n);
        let v = &mut head[i * n + i + 1..];
        let alpha = v[0];
        // entries are <= 1: a tail below 1e-140 is dropped (its square would lose digits)
        let tail = dot(&v[1..], &v[1..]);
        if tail < 1e-280 {
            e[i] = alpha;
            continue;
        }
        let norm = hypot(alpha, tail.sqrt());
        let beta = if alpha >= 0.0 { -norm } else { norm };
        let tau_i = (beta - alpha) / beta;
        let s = 1.0 / (alpha - beta);
        for x in &mut v[1..] {
            *x *= s;
        }
        v[0] = 1.0;
        e[i] = beta;
        tau[i] = tau_i;
        let v = &*v;
        let m = n - i - 1;
        let w = &mut w[..m];
        for (r, wr) in w.iter_mut().enumerate() {
            if n > LARGE {
                ask(m, cancel)?;
            }
            *wr = tau_i * dot(&rest[r * n + i + 1..(r + 1) * n], v);
        }
        let half = -0.5 * tau_i * dot(w, v);
        axpy(half, v, w);
        for r in 0..m {
            if n > LARGE {
                ask(m, cancel)?;
            }
            let row = &mut rest[r * n + i + 1..(r + 1) * n];
            let (vr, wr) = (v[r], w[r]);
            for ((x, vc), wc) in row.iter_mut().zip(v).zip(w.iter()) {
                *x -= vr * wc + wr * vc;
            }
        }
    }
    for i in 0..n {
        d[i] = t[i * n + i];
    }
    // the rows of q become the columns of H_0 H_1 ... H_(n-2)
    for i in (0..n - 1).rev() {
        if tau[i] == 0.0 {
            continue;
        }
        if cancel() {
            return Err(EigError::Cancelled);
        }
        let v = &t[i * n + i + 1..(i + 1) * n];
        for r in i + 1..n {
            if n > LARGE {
                ask(2 * (n - i), cancel)?;
            }
            let row = &mut q[r * n + i + 1..(r + 1) * n];
            let c = -tau[i] * dot(row, v);
            axpy(c, v, row);
        }
    }
    drop(t);
    ql(n, &mut d, &mut e, &mut q, cancel)?;
    if d.iter().any(|v| !(v * big).is_finite()) {
        return Err(EigError::NotFinite);
    }
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| d[i].total_cmp(&d[j]));
    let mut vectors = Vec::with_capacity(n * n);
    for &i in &order {
        vectors.extend_from_slice(&q[i * n..(i + 1) * n]);
    }
    Ok(SymEig { values: order.iter().map(|&i| d[i] * big).collect(), vectors })
}

/// Implicit QL on the tridiagonal (d, e); the rotations are applied to the rows of z.
fn ql(n: usize, d: &mut [f64], e: &mut [f64], z: &mut [f64], cancel: &mut Cancel) -> Result<(), EigError> {
    const EPS: f64 = f64::EPSILON / 2.0;
    let mut sweeps = 0usize;
    for l in 0..n {
        loop {
            let mut m = l;
            while m + 1 < n {
                let off = e[m] * e[m];
                if off <= EPS * EPS * d[m].abs() * d[m + 1].abs() + f64::MIN_POSITIVE {
                    break;
                }
                m += 1;
            }
            if m == l {
                break;
            }
            if sweeps == 30 * n {
                return Err(EigError::NoConvergence);
            }
            sweeps += 1;
            if cancel() {
                return Err(EigError::Cancelled);
            }
            let mut p = d[l];
            let g0 = (d[l + 1] - p) / (2.0 * e[l]);
            let r0 = hypot(g0, 1.0);
            let mut g = d[m] - p + e[l] / (g0 + if g0 >= 0.0 { r0 } else { -r0 });
            let (mut s, mut c) = (1.0, 1.0);
            p = 0.0;
            for i in (l..m).rev() {
                let f = s * e[i];
                let b = c * e[i];
                let r = hypot(g, f);
                if r == 0.0 {
                    c = 1.0;
                    s = 0.0;
                } else {
                    c = g / r;
                    s = f / r;
                }
                if i + 1 != m {
                    e[i + 1] = r;
                }
                g = d[i + 1] - p;
                let q = (d[i] - g) * s + 2.0 * c * b;
                p = s * q;
                d[i + 1] = g + p;
                g = c * q - b;
                let (lo, hi) = z.split_at_mut((i + 1) * n);
                for (x, y) in lo[i * n..].iter_mut().zip(&mut hi[..n]) {
                    let t = *y;
                    *y = c * t + s * *x;
                    *x = c * *x - s * t;
                }
            }
            d[l] -= p;
            e[l] = g;
            e[m] = 0.0;
        }
    }
    Ok(())
}
