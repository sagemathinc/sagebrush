//! Small dense linear algebra, column-major: Householder QR, a column-pivoted QR solver, the pseudoinverse.

const EPS: f64 = f64::EPSILON;

/// The caller asked to stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stopped;

/// Asked in every long loop: true ends the computation.
pub type Stop<'a> = &'a dyn Fn() -> bool;

pub fn ask(stop: Stop) -> Result<(), Stopped> {
    if stop() {
        Err(Stopped)
    } else {
        Ok(())
    }
}

/// The question once per column of an n x n matrix; small ones are left to the caller's loop.
#[inline]
pub fn poll(n: usize, stop: Stop) -> Result<(), Stopped> {
    if n >= 32 {
        ask(stop)
    } else {
        Ok(())
    }
}

/// Householder reflector for `v` (length >= 1): overwrites v with (r, tail of the reflector), returns tau.
fn house(v: &mut [f64]) -> f64 {
    let big = v.iter().fold(0.0f64, |a, b| a.max(b.abs()));
    if v.len() < 2 || big == 0.0 {
        return 0.0;
    }
    let sum: f64 = v.iter().map(|t| (t / big) * (t / big)).sum();
    let tail: f64 = v.iter().skip(1).map(|t| t.abs()).sum();
    if tail == 0.0 {
        return 0.0;
    }
    let norm = big * sum.sqrt();
    let a = v[0];
    let beta = if a > 0.0 { -norm } else { norm };
    let d = a - beta;
    for t in v.iter_mut().skip(1) {
        *t /= d;
    }
    v[0] = beta;
    (beta - a) / beta
}

/// Apply I - tau w w^T (w = (1, tail of refl)) to c.
fn reflect(refl: &[f64], tau: f64, c: &mut [f64]) {
    if tau == 0.0 {
        return;
    }
    let mut s = c[0];
    for (w, t) in refl.iter().zip(c.iter()).skip(1) {
        s += w * t;
    }
    s *= tau;
    c[0] -= s;
    for (w, t) in refl.iter().zip(c.iter_mut()).skip(1) {
        *t -= s * w;
    }
}

/// QR of the m x n matrix `a` (m >= n) in place. False if a column is numerically dependent on the earlier ones.
pub fn qr(a: &mut [f64], m: usize, n: usize, tau: &mut [f64], stop: Stop) -> Result<bool, Stopped> {
    let mut good = true;
    for j in 0..n {
        poll(n, stop)?;
        let (left, right) = a.split_at_mut((j + 1) * m);
        let col = &mut left[j * m..];
        let before = col.iter().fold(0.0f64, |x, y| x.max(y.abs()));
        tau[j] = house(&mut col[j..]);
        if !(col[j].abs() > EPS * before) {
            good = false;
        }
        for c in right.chunks_exact_mut(m) {
            reflect(&col[j..], tau[j], &mut c[j..]);
        }
    }
    Ok(good)
}

/// c := Q^T c for the factors of [`qr`].
pub fn qt(a: &[f64], m: usize, tau: &[f64], c: &mut [f64]) {
    for (j, &t) in tau.iter().enumerate() {
        reflect(&a[j * m + j..(j + 1) * m], t, &mut c[j..m]);
    }
}

/// Solve R x = x for the upper triangle stored in the first n rows of `a` (leading dimension m).
pub fn back(a: &[f64], m: usize, n: usize, x: &mut [f64]) {
    for j in (0..n).rev() {
        x[j] /= a[j * m + j];
        let t = x[j];
        for i in 0..j {
            x[i] -= a[j * m + i] * t;
        }
    }
}

/// A square system, equilibrated by rows and columns, factored by QR with column pivoting.
pub struct Dense {
    n: usize,
    a: Vec<f64>,
    tau: Vec<f64>,
    perm: Vec<usize>,
    row: Vec<f64>,
    col: Vec<f64>,
}

impl Dense {
    /// None if the matrix is not finite or numerically singular: |r_nn| <= n eps |r_11| after equilibration.
    pub fn new(mut a: Vec<f64>, n: usize, stop: Stop) -> Result<Option<Dense>, Stopped> {
        let mut row = vec![0.0f64; n];
        for c in a.chunks_exact(n) {
            for (r, t) in row.iter_mut().zip(c) {
                if !t.is_finite() {
                    return Ok(None);
                }
                *r = r.max(t.abs());
            }
        }
        if row.contains(&0.0) {
            return Ok(None);
        }
        let mut col = vec![0.0f64; n];
        for (c, s) in a.chunks_exact_mut(n).zip(col.iter_mut()) {
            for (t, r) in c.iter_mut().zip(&row) {
                *t /= r;
            }
            *s = c.iter().fold(0.0, |x, y| x.max(y.abs()));
            if *s == 0.0 {
                return Ok(None);
            }
            for t in c.iter_mut() {
                *t /= *s;
            }
        }
        let mut perm: Vec<usize> = (0..n).collect();
        let mut tau = vec![0.0; n];
        for j in 0..n {
            poll(n, stop)?;
            let (mut best, mut at) = (-1.0, j);
            for q in j..n {
                let s: f64 = a[q * n + j..(q + 1) * n].iter().map(|t| t * t).sum();
                if s > best {
                    best = s;
                    at = q;
                }
            }
            if at != j {
                for i in 0..n {
                    a.swap(at * n + i, j * n + i);
                }
                perm.swap(at, j);
            }
            let (left, right) = a.split_at_mut((j + 1) * n);
            let c = &mut left[j * n..];
            tau[j] = house(&mut c[j..]);
            for d in right.chunks_exact_mut(n) {
                reflect(&c[j..], tau[j], &mut d[j..]);
            }
        }
        let first = a.first().map_or(0.0, |t| t.abs());
        let small = (0..n).fold(f64::INFINITY, |s, j| s.min(a[j * n + j].abs()));
        if n > 0 && !(small > n as f64 * EPS * first) {
            return Ok(None);
        }
        Ok(Some(Dense { n, a, tau, perm, row, col }))
    }

    pub fn solve(&self, b: &mut [f64]) {
        for (t, r) in b.iter_mut().zip(&self.row) {
            *t /= r;
        }
        qt(&self.a, self.n, &self.tau, b);
        back(&self.a, self.n, self.n, b);
        let x = b.to_vec();
        for (t, &j) in x.iter().zip(&self.perm) {
            b[j] = t / self.col[j];
        }
    }
}

/// Moore-Penrose inverse of the n x n matrix `a`, by one-sided Jacobi rotations.
pub fn pinv(a: &[f64], n: usize, stop: Stop) -> Result<Vec<f64>, Stopped> {
    // entries of size 1, so that no square overflows
    let big = a.iter().fold(0.0f64, |x, y| x.max(y.abs()));
    if big == 0.0 {
        return Ok(vec![0.0; n * n]);
    }
    let mut u: Vec<f64> = a.iter().map(|t| t / big).collect();
    let mut v = vec![0.0; n * n];
    for i in 0..n {
        v[i * n + i] = 1.0;
    }
    for _ in 0..60 {
        let mut rotated = false;
        for p in 0..n {
            poll(n, stop)?;
            for q in p + 1..n {
                let (mut aa, mut bb, mut ab) = (0.0, 0.0, 0.0);
                for i in 0..n {
                    let (x, y) = (u[p * n + i], u[q * n + i]);
                    aa += x * x;
                    bb += y * y;
                    ab += x * y;
                }
                if !(ab.abs() > EPS * (aa * bb).sqrt()) {
                    continue;
                }
                rotated = true;
                let z = (bb - aa) / (2.0 * ab);
                let t = if z >= 0.0 { 1.0 } else { -1.0 } / (z.abs() + z.hypot(1.0));
                let c = 1.0 / t.hypot(1.0);
                let s = c * t;
                for w in [&mut u, &mut v] {
                    for i in 0..n {
                        let (x, y) = (w[p * n + i], w[q * n + i]);
                        w[p * n + i] = c * x - s * y;
                        w[q * n + i] = s * x + c * y;
                    }
                }
            }
        }
        if !rotated {
            break;
        }
    }
    // a = u v^T with orthogonal columns of u, so a^+ = v diag(1/sigma^2) u^T over the non-zero sigma
    let sq: Vec<f64> = u.chunks_exact(n.max(1)).map(|c| c.iter().map(|t| t * t).sum()).collect();
    let top = sq.iter().fold(0.0f64, |x, y| x.max(*y));
    let cut = top * (n as f64 * EPS).powi(2);
    let mut out = vec![0.0; n * n];
    for (q, &s) in sq.iter().enumerate() {
        if s > cut {
            poll(n, stop)?;
            for j in 0..n {
                let t = u[q * n + j] / s / big;
                for i in 0..n {
                    out[j * n + i] += v[q * n + i] * t;
                }
            }
        }
    }
    Ok(out)
}

/// y := a x for a column-major n-row matrix.
pub fn mul_vec(a: &[f64], n: usize, x: &[f64], y: &mut [f64]) {
    y.fill(0.0);
    for (c, t) in a.chunks_exact(n).zip(x) {
        for (o, v) in y.iter_mut().zip(c) {
            *o += v * t;
        }
    }
}

/// c := a b, a with n rows and columns, b with n rows.
pub fn mul(a: &[f64], b: &[f64], n: usize, c: &mut [f64], stop: Stop) -> Result<(), Stopped> {
    for (x, y) in b.chunks_exact(n).zip(c.chunks_exact_mut(n)) {
        poll(n, stop)?;
        mul_vec(a, n, x, y);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pseudoinverse_axioms() {
        // rank 2, 3 x 3
        let a = [1.0, 2.0, 3.0, 2.0, 4.0, 6.0, 0.5, -1.0, 2.0];
        let g = pinv(&a, 3, &|| false).unwrap();
        let (mut ag, mut aga, mut ga, mut gag) = ([0.0; 9], [0.0; 9], [0.0; 9], [0.0; 9]);
        mul(&a, &g, 3, &mut ag, &|| false).unwrap();
        mul(&ag, &a, 3, &mut aga, &|| false).unwrap();
        mul(&g, &a, 3, &mut ga, &|| false).unwrap();
        mul(&ga, &g, 3, &mut gag, &|| false).unwrap();
        for i in 0..9 {
            assert!((aga[i] - a[i]).abs() < 1e-13 && (gag[i] - g[i]).abs() < 1e-13);
            let j = (i % 3) * 3 + i / 3;
            assert!((ag[i] - ag[j]).abs() < 1e-14 && (ga[i] - ga[j]).abs() < 1e-14);
        }
        assert_eq!(pinv(&[0.0; 4], 2, &|| false).unwrap(), vec![0.0; 4]);
    }
    #[test]
    fn dense_solves_and_refuses() {
        let dense = |a, n| Dense::new(a, n, &|| false).unwrap();
        let a = vec![1e9, 2.0, 0.0, 3e9, 1.0, 1e-7, 1e9, 1.0, 4e-7];
        let x = [1.0, -2.0, 3.0];
        let mut b = vec![0.0; 3];
        mul_vec(&a, 3, &x, &mut b);
        dense(a, 3).unwrap().solve(&mut b);
        for i in 0..3 {
            assert!((b[i] - x[i]).abs() < 1e-13);
        }
        assert!(dense(vec![1.0, 2.0, 2.0, 4.0], 2).is_none());
        assert!(dense(vec![1.0, 2.0, f64::NAN, 4.0], 2).is_none());
        // singular only up to rounding: the third column is a third of the sum of the others
        let (u, v) = ([0.1, 0.7, 0.3], [0.9, 0.2, 0.6]);
        let w: Vec<f64> = u.iter().zip(&v).map(|(a, b)| (a + b) / 3.0).collect();
        assert!(dense([&u[..], &v[..], &w[..]].concat(), 3).is_none());
    }
}
