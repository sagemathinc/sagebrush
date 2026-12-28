//! Dense kernels: Householder QR (Gander, section 7), Cholesky (Higham 2008), and the quadratic program with equations only, by the null space
//! method (Benzi, Golub, Liesen, section 6). Full titles in PROVENANCE.md.

use crate::{Cancel, Error};

pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let (mut s, mut ca, mut cb) = ([0.0f64; 8], a.chunks_exact(8), b.chunks_exact(8));
    for (x, y) in (&mut ca).zip(&mut cb) {
        for k in 0..8 {
            s[k] += x[k] * y[k];
        }
    }
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    s.iter().sum::<f64>() + tail
}

pub fn axpy(t: f64, a: &[f64], b: &mut [f64]) {
    for (y, x) in b.iter_mut().zip(a) {
        *y += t * x;
    }
}

/// largest |a_i|; NaN if one of them is
pub fn inf(a: &[f64]) -> f64 {
    a.iter().fold(0.0, |s: f64, v| if s.is_nan() || v.is_nan() { f64::NAN } else { s.max(v.abs()) })
}

/// A x for a row-major A
pub fn mul(a: &[f64], x: &[f64]) -> Vec<f64> {
    a.chunks_exact(x.len()).map(|r| dot(r, x)).collect()
}

/// g - J'y
pub fn less_jt(g: &[f64], j: &[f64], y: &[f64]) -> Vec<f64> {
    let mut r = g.to_vec();
    for (row, &v) in j.chunks_exact(g.len()).zip(y) {
        if v != 0.0 {
            axpy(-v, row, &mut r);
        }
    }
    r
}

pub fn poll(c: Cancel) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// Q = H_1 H_2 ... H_k with H_i = I - 2 v_i v_i'; Q'A = [R; 0] for the columns kept.
pub struct Qr {
    v: Vec<Vec<f64>>,
    /// r[i] holds the i + 1 leading entries of column i
    r: Vec<Vec<f64>>,
}

/// A column counts as dependent on those before it if less than this part of its length is left.
const DEPENDENT: f64 = 1e-9;

impl Qr {
    /// `None` if a column is dependent and `skip` is false; with `skip` such columns are left out.
    pub fn new(cols: Vec<Vec<f64>>, skip: bool, cancel: Cancel) -> Result<Option<Qr>, Error> {
        let mut q = Qr { v: Vec::new(), r: Vec::new() };
        for mut a in cols {
            poll(cancel)?;
            let k = q.v.len();
            let size = inf(&a);
            if size > 0.0 && size.is_finite() {
                a.iter_mut().for_each(|t| *t /= size);
            }
            let len = dot(&a, &a).sqrt();
            q.transposed(&mut a);
            let rest = if k < a.len() { dot(&a[k..], &a[k..]).sqrt() } else { 0.0 };
            if !(size > 0.0 && size.is_finite() && rest > DEPENDENT * len) {
                if skip {
                    continue;
                }
                return Ok(None);
            }
            let alpha = if a[k] > 0.0 { -rest } else { rest };
            let mut v = a.clone();
            v[..k].fill(0.0);
            v[k] -= alpha;
            let s = dot(&v, &v).sqrt();
            v.iter_mut().for_each(|t| *t /= s);
            a[k] = alpha;
            a.truncate(k + 1);
            a.iter_mut().for_each(|t| *t *= size);
            q.v.push(v);
            q.r.push(a);
        }
        Ok(Some(q))
    }

    pub fn rank(&self) -> usize {
        self.v.len()
    }

    /// x := Q'x
    pub fn transposed(&self, x: &mut [f64]) {
        for v in &self.v {
            axpy(-2.0 * dot(v, x), v, x);
        }
    }

    /// x := Q x
    pub fn times(&self, x: &mut [f64]) {
        for v in self.v.iter().rev() {
            axpy(-2.0 * dot(v, x), v, x);
        }
    }

    /// solves R'p = b
    fn lower(&self, b: &[f64]) -> Vec<f64> {
        let mut p: Vec<f64> = Vec::with_capacity(b.len());
        for (r, &t) in self.r.iter().zip(b) {
            let i = p.len();
            p.push((t - dot(&r[..i], &p)) / r[i]);
        }
        p
    }

    /// solves R y = c
    fn upper(&self, c: &[f64]) -> Vec<f64> {
        let mut y = c.to_vec();
        for i in (0..y.len()).rev() {
            y[i] /= self.r[i][i];
            let t = y[i];
            axpy(-t, &self.r[i][..i], &mut y[..i]);
        }
        y
    }

    /// Z'WZ, Z the last columns of Q; W symmetric, n x n
    fn reduced(&self, mut w: Vec<f64>, n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        for v in &self.v {
            poll(cancel)?;
            let mut p = mul(&w, v);
            let a = dot(v, &p);
            axpy(-a, v, &mut p);
            for (i, row) in w.chunks_exact_mut(n).enumerate() {
                for ((t, &vj), &pj) in row.iter_mut().zip(v).zip(&p) {
                    *t -= 2.0 * (v[i] * pj + p[i] * vj);
                }
            }
        }
        let k = self.rank();
        Ok(w.chunks_exact(n).skip(k).flat_map(|r| r[k..].iter().copied()).collect())
    }
}

/// The lower factor of a k x k matrix (rows of length k), or `None` unless every pivot is above 1e-12 of `scale`.
fn cholesky(mut a: Vec<f64>, k: usize, scale: f64, cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
    for i in 0..k {
        if i % 32 == 0 {
            poll(cancel)?;
        }
        let (done, rest) = a.split_at_mut(i * k);
        let row = &mut rest[..k];
        for j in 0..i {
            let l = &done[j * k..j * k + j + 1];
            row[j] = (row[j] - dot(&l[..j], &row[..j])) / l[j];
        }
        let d = row[i] - dot(&row[..i], &row[..i]);
        if !(d > 1e-12 * scale) {
            return Ok(None);
        }
        row[i] = d.sqrt();
    }
    Ok(Some(a))
}

/// solves L L' x = b
fn cholesky_solve(l: &[f64], b: &mut [f64]) {
    let k = b.len();
    for i in 0..k {
        b[i] = (b[i] - dot(&l[i * k..i * k + i], &b[..i])) / l[i * k + i];
    }
    for i in (0..k).rev() {
        b[i] /= l[i * k + i];
        let t = b[i];
        axpy(-t, &l[i * k..i * k + i], &mut b[..i]);
    }
}

/// The columns of `a` (rows of length n) in `free`, for the rows in `rows`: each result is one row.
fn pick(a: &[f64], n: usize, rows: impl Iterator<Item = usize>, free: &[usize]) -> Vec<Vec<f64>> {
    rows.map(|i| free.iter().map(|&j| a[i * n + j]).collect()).collect()
}

fn free_of(n: usize, fixed: impl Iterator<Item = usize>) -> Vec<usize> {
    let mut is = vec![true; n];
    fixed.for_each(|j| is[j] = false);
    (0..n).filter(|&j| is[j]).collect()
}

/// Minimises g'd + d'Wd/2 subject to d_j = v for (j, v) in `fixed` and J_i d = t for (i, t) in `rows`. Gives d and the multipliers of
/// the rows. `None` unless the rows are independent on the free variables and the reduced Hessian is positive definite.
pub fn equations(w: &[f64], g: &[f64], jac: &[f64], fixed: &[(usize, f64)], rows: &[(usize, f64)], cancel: Cancel) -> Result<Option<(Vec<f64>, Vec<f64>)>, Error> {
    let n = g.len();
    let mut d = vec![0.0; n];
    fixed.iter().for_each(|&(j, v)| d[j] = v);
    let free = free_of(n, fixed.iter().map(|f| f.0));
    let nf = free.len();
    if rows.len() > nf {
        return Ok(None);
    }
    let Some(q) = Qr::new(pick(jac, n, rows.iter().map(|r| r.0), &free), false, cancel)? else { return Ok(None) };
    let k = q.rank();
    let b: Vec<f64> = rows.iter().map(|&(i, t)| t - dot(&jac[i * n..][..n], &d)).collect();
    let mut s = q.lower(&b);
    s.resize(nf, 0.0);
    q.times(&mut s);
    free.iter().zip(&s).for_each(|(&j, &v)| d[j] = v);
    let slope = |d: &[f64]| {
        let mut e: Vec<f64> = free.iter().map(|&j| g[j] + dot(&w[j * n..][..n], d)).collect();
        q.transposed(&mut e);
        e
    };
    let r = q.reduced(pick(w, n, free.iter().copied(), &free).concat(), nf.max(1), cancel)?;
    let Some(l) = cholesky(r, nf - k, inf(w), cancel)? else { return Ok(None) };
    let mut e = slope(&d);
    let mut z: Vec<f64> = e[k..].iter().map(|v| -v).collect();
    cholesky_solve(&l, &mut z);
    let mut p = vec![0.0; k];
    p.extend(z);
    q.times(&mut p);
    free.iter().zip(&p).for_each(|(&j, &v)| d[j] += v);
    e = slope(&d);
    let y = q.upper(&e[..k]);
    Ok(d.iter().chain(&y).all(|v| v.is_finite()).then_some((d, y)))
}

/// Is v'Wv > 0 for all v != 0 with v_j = 0 on `fixed` and J_i v = 0 on `rows`, up to rounding? Dependent rows are left out.
pub fn curved(w: &[f64], n: usize, jac: &[f64], fixed: &[usize], rows: &[usize], cancel: Cancel) -> Result<bool, Error> {
    let free = free_of(n, fixed.iter().copied());
    let Some(q) = Qr::new(pick(jac, n, rows.iter().copied(), &free), true, cancel)? else { return Ok(false) };
    let r = q.reduced(pick(w, n, free.iter().copied(), &free).concat(), free.len().max(1), cancel)?;
    Ok(cholesky(r, free.len() - q.rank(), 1e2 * inf(w), cancel)?.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn largest_entry() {
        assert_eq!((inf(&[]), inf(&[1.0, -3.0, 2.0])), (0.0, 3.0));
        // f64::max alone would forget a NaN that is not the last entry
        for a in [[f64::NAN, 1.0, 2.0], [1.0, f64::NAN, 2.0], [1.0, 2.0, f64::NAN]] {
            assert!(inf(&a).is_nan());
        }
    }

    #[test]
    fn small_equations() {
        // min x^2 + y^2 + z^2/2 - z, x + 2y = 5, z = 3 fixed: (1, 2, 3), multiplier 2
        let w = [2.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 1.0];
        let (d, y) = equations(&w, &[0.0, 0.0, -1.0], &[1.0, 2.0, 0.0], &[(2, 3.0)], &[(0, 5.0)], &|| false).unwrap().unwrap();
        assert!((d[0] - 1.0).abs() < 1e-14 && (d[1] - 2.0).abs() < 1e-14 && d[2] == 3.0 && (y[0] - 2.0).abs() < 1e-14, "{d:?} {y:?}");
        // the same with the fixed variable in the row: x + 2y + z = 8
        let (d, y) = equations(&w, &[0.0, 0.0, -1.0], &[1.0, 2.0, 1.0], &[(2, 3.0)], &[(0, 8.0)], &|| false).unwrap().unwrap();
        assert!((d[0] - 1.0).abs() < 1e-14 && (d[1] - 2.0).abs() < 1e-14 && d[2] == 3.0 && (y[0] - 2.0).abs() < 1e-14, "{d:?} {y:?}");
        // the coupling of a fixed and a free variable: min x^2/2 + x z, z = 3
        let w = [1.0, 1.0, 1.0, 0.0];
        let (d, _) = equations(&w, &[0.0, 0.0], &[], &[(1, 3.0)], &[], &|| false).unwrap().unwrap();
        assert_eq!(d, [-3.0, 3.0]);
        // dependent rows, and an indefinite reduced Hessian
        let id = [1.0, 0.0, 0.0, 1.0];
        assert!(equations(&id, &[0.0, 0.0], &[1.0, 2.0, 2.0, 4.0], &[], &[(0, 1.0), (1, 2.0)], &|| false).unwrap().is_none());
        // nearly dependent rows: an angle of 1e-7 is enough, 1e-11 is not
        let two = |t: f64| equations(&id, &[0.0, 0.0], &[1.0, 0.0, 1.0, t], &[], &[(0, 1.0), (1, 1.0)], &|| false).unwrap();
        assert!(two(1e-7).is_some_and(|r| r.0[0] == 1.0) && two(1e-11).is_none());
        assert!(equations(&[1.0, 0.0, 0.0, -1.0], &[0.0, 0.0], &[1.0, 0.0], &[], &[(0, 1.0)], &|| false).unwrap().is_none());
        assert!(curved(&[1.0, 0.0, 0.0, -1.0], 2, &[0.0, 1.0, 0.0, 2.0], &[], &[0, 1], &|| false).unwrap());
        assert!(!curved(&[1.0, 0.0, 0.0, -1.0], 2, &[1.0, 0.0], &[], &[0], &|| false).unwrap());
        assert!(curved(&[1.0, 0.0, 0.0, -1.0], 2, &[], &[1], &[], &|| false).unwrap());
        // pivots above 1e-10 of the largest entry
        assert!(curved(&[1.0, 0.0, 0.0, 1e-9], 2, &[], &[], &[], &|| false).unwrap() && !curved(&[1.0, 0.0, 0.0, 1e-11], 2, &[], &[], &[], &|| false).unwrap());
    }

    #[test]
    fn full_quadratic_program() {
        // n = 5, two rows: the KKT system holds
        let n = 5;
        let mut w = vec![0.0; 25];
        for i in 0..n {
            for j in 0..n {
                w[i * n + j] = 1.0 / (1.0 + (i + j) as f64) + if i == j { 2.0 } else { 0.0 };
            }
        }
        let g = [1.0, -2.0, 3.0, 0.5, -1.0];
        let a = [1.0, 2.0, 0.0, -1.0, 3.0, 0.0, 1.0, -4.0, 1.0, 1.0];
        let (d, y) = equations(&w, &g, &a, &[], &[(0, 2.0), (1, -1.0)], &|| false).unwrap().unwrap();
        let r = mul(&a, &d);
        assert!((r[0] - 2.0).abs() < 1e-13 && (r[1] + 1.0).abs() < 1e-13);
        let mut e = mul(&w, &d);
        axpy(1.0, &g, &mut e);
        assert!(inf(&less_jt(&e, &a, &y)) < 1e-13);
    }
}
