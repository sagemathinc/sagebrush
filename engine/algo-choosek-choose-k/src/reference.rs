//! Reference data without clusters: uniform over the column ranges, or over a box along the principal axes.

use crate::data::{exponent, scale};
use crate::{filled, poll, Cancel, Error, Matrix, Meter};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scheme {
    /// (a) uniform over the range of each column.
    Ranges,
    /// (b) uniform over the ranges in the principal axes of the centred data, rotated back, mean added.
    PrincipalAxes,
}

/// The box from which reference data are made.
#[derive(Debug, Clone)]
pub struct Reference {
    n: usize,
    p: usize,
    scheme: Scheme,
    lo: Vec<f64>,
    hi: Vec<f64>,
    /// Scheme (b): column means, axes (rows, orthonormal), and the exponent of the scaling of lo and hi.
    mean: Vec<f64>,
    axes: Vec<f64>,
    exp: i32,
}

/// Inner product by a tree of additions of height at most 10 + ceil(log2(blocks of 64)). A plain loop is not enough:
/// over long runs of equal entries its error grows like the length and exceeds the tolerance of `principal_rows`.
fn dot(a: &[f64], b: &[f64]) -> f64 {
    if a.len() > 64 {
        let half = a.len().div_ceil(64) / 2 * 64;
        return dot(&a[..half], &b[..half]) + dot(&a[half..], &b[half..]);
    }
    let mut s = [0f64; 8];
    for (x, y) in a.chunks(8).zip(b.chunks(8)) {
        s.iter_mut().zip(x.iter().zip(y)).for_each(|(s, (x, y))| *s += x * y);
    }
    ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]))
}

/// Cells of whole rows taken at a time, never more than the matrix has: p * p alone can exceed a 32-bit `usize`.
fn block_cells(n: usize, p: usize) -> usize {
    p.max(256).min(n) * p
}

fn axpy(y: &mut [f64], a: f64, x: &[f64]) {
    y.iter_mut().zip(x).for_each(|(y, x)| *y += a * x);
}

/// Replaces the r x p row-major `a` by the triangular factor R of a QR factorization (Householder); keeps min(r,p) rows.
fn triangularise(a: &mut Vec<f64>, p: usize, cancel: Cancel) -> Result<(), Error> {
    let r = a.len() / p;
    let mut w = filled(p, 0f64, "axes")?;
    let mut meter = Meter::new(cancel);
    for j in 0..r.min(p) {
        poll(cancel)?;
        let mut big = 0f64;
        for i in j..r {
            big = big.max(a[i * p + j].abs());
        }
        if big == 0.0 {
            continue;
        }
        let e = exponent(big);
        let norm = scale((j..r).map(|i| scale(a[i * p + j], -e).powi(2)).sum::<f64>().sqrt(), e);
        let d = a[j * p + j];
        let beta = if d > 0.0 { -norm } else { norm };
        let tau = (beta - d) / beta;
        // v = (1, a[i][j] / (d - beta)); |d - beta| >= |a[i][j]|.
        for i in j + 1..r {
            a[i * p + j] /= d - beta;
        }
        w[j + 1..].copy_from_slice(&a[j * p + j + 1..(j + 1) * p]);
        for i in j + 1..r {
            meter.spend(p - j)?;
            let v = a[i * p + j];
            axpy(&mut w[j + 1..], v, &a[i * p + j + 1..(i + 1) * p]);
        }
        axpy(&mut a[j * p + j + 1..(j + 1) * p], -tau, &w[j + 1..]);
        for i in j + 1..r {
            meter.spend(p - j)?;
            let v = a[i * p + j];
            axpy(&mut a[i * p + j + 1..(i + 1) * p], -tau * v, &w[j + 1..]);
            a[i * p + j] = 0.0;
        }
        a[j * p + j] = beta;
    }
    a.truncate(r.min(p) * p);
    Ok(())
}

/// One-sided Jacobi: rotates pairs of rows of `a` until they are orthogonal. Then a = D V^T.
/// Returns the axes (unit rows, by decreasing length), without those of length <= `cut` times the largest.
fn principal_rows(mut a: Vec<f64>, p: usize, cut: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let m = a.len() / p;
    let tol = 2f64.powi(-50) * (p as f64).sqrt();
    let norm2 = |a: &[f64], i: usize| dot(&a[i * p..(i + 1) * p], &a[i * p..(i + 1) * p]);
    let mut done = m < 2;
    let mut meter = Meter::new(cancel);
    for _ in 0..60 {
        if done {
            break;
        }
        done = true;
        let top = (0..m).map(|i| norm2(&a, i)).fold(0.0, f64::max);
        for i in 0..m {
            poll(cancel)?;
            for j in i + 1..m {
                meter.spend(4 * p)?;
                let (head, tail) = a.split_at_mut(j * p);
                let (u, v) = (&mut head[i * p..(i + 1) * p], &mut tail[..p]);
                let (al, be, ga) = (dot(u, u), dot(v, v), dot(u, v));
                if al.min(be) <= cut * cut * top * 0.25 || ga.abs() <= tol * (al.sqrt() * be.sqrt()) {
                    continue;
                }
                done = false;
                let z = (be - al) / (2.0 * ga);
                let t = z.signum() / (z.abs() + z.hypot(1.0));
                let c = 1.0 / t.hypot(1.0);
                let s = c * t;
                for (x, y) in u.iter_mut().zip(v) {
                    let (g, h) = (*x, *y);
                    *x = c * g - s * h;
                    *y = s * g + c * h;
                }
            }
        }
    }
    if !done {
        return Err(Error::NoConvergence);
    }
    poll(cancel)?;
    let len: Vec<f64> = (0..m).map(|i| norm2(&a, i).sqrt()).collect();
    let top = len.iter().copied().fold(0.0, f64::max);
    let mut order: Vec<usize> = (0..m).filter(|&i| len[i] > cut * top).collect();
    order.sort_by(|&i, &j| len[j].total_cmp(&len[i]));
    let mut v = filled(order.len() * p, 0f64, "axes")?;
    for (o, &i) in v.chunks_exact_mut(p).zip(&order) {
        o.iter_mut().zip(&a[i * p..(i + 1) * p]).for_each(|(o, x)| *o = x / len[i]);
    }
    Ok(v)
}

impl Reference {
    pub fn new(x: &Matrix, scheme: Scheme, cancel: Cancel) -> Result<Reference, Error> {
        let (n, p) = (x.rows(), x.cols());
        let mut out = Reference { n, p, scheme, lo: Vec::new(), hi: Vec::new(), mean: Vec::new(), axes: Vec::new(), exp: 0 };
        let mut meter = Meter::new(cancel);
        if scheme == Scheme::Ranges {
            out.lo = x.row(0).to_vec();
            out.hi = out.lo.clone();
            for r in x.data().chunks_exact(p) {
                meter.spend(p)?;
                for ((l, h), &v) in out.lo.iter_mut().zip(&mut out.hi).zip(r) {
                    *l = l.min(v);
                    *h = h.max(v);
                }
            }
            return Ok(out);
        }
        let base = x.row(0);
        let mut mean = filled(p, 0f64, "axes")?;
        for r in x.data().chunks_exact(p) {
            meter.spend(p)?;
            for ((m, &v), &b) in mean.iter_mut().zip(r).zip(base) {
                *m += v - b;
            }
        }
        mean.iter_mut().zip(base).for_each(|(m, &b)| *m = b + *m / n as f64);
        let mut top = 0f64;
        for r in x.data().chunks_exact(p) {
            meter.spend(p)?;
            for (&v, &m) in r.iter().zip(&mean) {
                top = top.max((v - m).abs());
            }
        }
        if top == 0.0 {
            out.mean = mean;
            return Ok(out);
        }
        let e = exponent(top);
        // Triangular factor block by block, so that no second copy of tall data is needed.
        let mut a: Vec<f64> = Vec::new();
        a.try_reserve_exact((p.max(256) + p).min(n) * p).map_err(|_| Error::TooLarge("axes"))?;
        for block in x.data().chunks(block_cells(n, p)) {
            for r in block.chunks_exact(p) {
                meter.spend(p)?;
                a.extend(r.iter().zip(&mean).map(|(&v, &m)| scale(v - m, -e)));
            }
            if a.len() / p > p {
                triangularise(&mut a, p, cancel)?;
            }
        }
        let cut = 2f64.powi(-50) * n.max(p) as f64;
        let mut axes = principal_rows(a, p, cut, cancel)?;
        let r = axes.len() / p;
        let mut lo = filled(r, f64::INFINITY, "axes")?;
        let mut hi = filled(r, f64::NEG_INFINITY, "axes")?;
        let mut far = filled(r, 0f64, "axes")?;
        let mut c = filled(p, 0f64, "axes")?;
        poll(cancel)?;
        for row in x.data().chunks_exact(p) {
            meter.spend(p)?;
            c.iter_mut().zip(row).zip(&mean).for_each(|((c, &v), &m)| *c = scale(v - m, -e));
            for (j, ax) in axes.chunks_exact(p).enumerate() {
                meter.spend(p)?;
                let t = dot(&c, ax);
                lo[j] = lo[j].min(t);
                hi[j] = hi[j].max(t);
                if t.abs() > far[j].abs() {
                    far[j] = t;
                }
            }
        }
        for (j, ax) in axes.chunks_exact_mut(p).enumerate() {
            if far[j] < 0.0 {
                ax.iter_mut().for_each(|v| *v = -*v);
                (lo[j], hi[j]) = (-hi[j], -lo[j]);
            }
        }
        Ok(Reference { lo, hi, mean, axes, exp: e, ..out })
    }

    /// Lower and upper ends of the box; for scheme (b) in units of 2^(second value), along the axes.
    pub fn bounds(&self) -> (&[f64], &[f64], i32) {
        (&self.lo, &self.hi, self.exp)
    }
    /// Scheme (b): the axes, one unit row after the other. Empty for scheme (a).
    pub fn axes(&self) -> &[f64] {
        &self.axes
    }
    /// Scheme (b): the column means. Empty for scheme (a).
    pub fn mean(&self) -> &[f64] {
        &self.mean
    }

    /// The reference data for an n x p row-major array of uniforms in [0,1]. `b` only names the set in errors.
    pub fn sample(&self, u: &[f64], b: usize, cancel: Cancel) -> Result<Matrix, Error> {
        let mut m = Matrix::new(self.n, self.p, filled(self.n * self.p, 0f64, "reference data")?)?;
        self.sample_into(u, b, &mut m, cancel)?;
        Ok(m)
    }

    pub(crate) fn sample_into(&self, u: &[f64], b: usize, out: &mut Matrix, cancel: Cancel) -> Result<(), Error> {
        let p = self.p;
        if u.len() != self.n * p {
            return Err(Error::Length("uniforms", self.n * p, u.len()));
        }
        poll(cancel)?;
        if !u.iter().all(|v| (0.0..=1.0).contains(v)) {
            return Err(Error::BadDraw(b));
        }
        let place = |j: usize, u: f64| (self.lo[j] + u * (self.hi[j] - self.lo[j])).clamp(self.lo[j], self.hi[j]);
        poll(cancel)?;
        let mut meter = Meter::new(cancel);
        for (o, u) in out.data_mut().chunks_exact_mut(p).zip(u.chunks_exact(p)) {
            meter.spend(p)?;
            if self.scheme == Scheme::Ranges {
                for (j, (o, &u)) in o.iter_mut().zip(u).enumerate() {
                    *o = place(j, u);
                }
            } else {
                o.fill(0.0);
                for (j, ax) in self.axes.chunks_exact(p).enumerate() {
                    meter.spend(p)?;
                    axpy(o, place(j, u[j]), ax);
                }
                o.iter_mut().zip(&self.mean).for_each(|(o, &m)| *o = m + scale(*o, self.exp));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_are_whole_rows_and_never_larger_than_the_matrix() {
        for p in [1, 2, 255, 256, 257, 1024, 65535, 65536, 65537, 131073, 1 << 26] {
            for n in [1, 2, 4, 20, 255, 256, 257, 1024, 1 << 22] {
                if n * p <= 1 << 26 {
                    let b = block_cells(n, p);
                    assert!(b >= p && b % p == 0 && b <= n * p, "{n} {p}: {b}");
                }
            }
        }
    }

    #[test]
    fn dot_is_accurate_on_long_equal_runs() {
        // 0.1 * 0.7 added 2^20 times: the exact value is 2^20 times the rounded product.
        for n in [1usize, 7, 8, 63, 64, 65, 200, 1 << 20, (1 << 20) + 77] {
            let (a, b) = (vec![0.1; n], vec![0.7; n]);
            let want = n as f64 * (0.1 * 0.7);
            let e = (dot(&a, &b) - want).abs() / want;
            assert!(e <= 32.0 * f64::EPSILON / 2.0, "{n}: {e:e}");
        }
        let a: Vec<f64> = (0..1000).map(f64::from).collect();
        assert_eq!(dot(&a, &a), 332_833_500.0);
    }
}
