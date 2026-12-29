//! Principal angles between the column spaces of two matrices, and the distances made of them.
//!
//! For orthonormal bases Q (m x p) and W (m x q), p >= q, the singular values of C = Q^H W are the angles' cosines and those of
//! S = W - Q C their sines (Bjorck and Golub, theorem 1 and equation 13). Each angle is atan2(sine, cosine), the largest sine with
//! the least cosine. A pair with an error d, as a vector of the plane, has an angle wrong by at most arcsin d, at every angle:
//! no switch between arcsin and arccos is needed (SPEC.md).

use svd_dense::parts::{amax1, apply_q, exponent, geqrf, largest, scale2, size, svd_scaled, zeros, Ctx, Reflectors};
use svd_dense::{conj_transpose, Mat, Method, Scalar, SvdError, Vectors};

type Cancel<'a> = &'a dyn Fn() -> bool;

/// Which subspace a matrix stands for: how many dimensions its columns count for. Both rules are conventions, not proofs of a
/// rank: see [`Angles::margin`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Span {
    /// that of `scipy.linalg.subspace_angles`: directions with a singular value of at most max(m, n) eps s_max don't count
    Scipy,
    /// `Scipy`'s rule after each column was multiplied by a power of two that brings its largest part into [1, 2): the
    /// columns' lengths don't matter, only their directions
    Columns,
}

/// The min(dim_a, dim_b) principal angles between two subspaces, in radians, descending, each in [0, pi/2].
#[derive(Clone, Debug, PartialEq)]
pub struct Angles {
    pub theta: Vec<f64>,
    /// the dimensions of the two subspaces, as counted
    pub dim_a: usize,
    pub dim_b: usize,
    /// How far the counting was from another answer: of all singular values s of the two matrices (their columns scaled, for
    /// [`Span::Columns`]) the least factor, over or under, between s and the tolerance of its matrix. At least 1; infinite if
    /// every s was 0 or there was none. **Under about 4 a dimension, and with it every angle, may be a matter of rounding.**
    pub margin: f64,
}

impl Angles {
    /// The largest angle, 0 if there is none. How far the subspace of the smaller dimension is from lying in the other.
    pub fn largest(&self) -> f64 {
        self.theta.first().copied().unwrap_or(0.0)
    }
    /// The distance |P_A - P_B|_2 of the orthogonal projectors: the sine of the largest angle for equal dimensions, else 1.
    pub fn gap(&self) -> f64 {
        if self.dim_a == self.dim_b {
            self.largest().sin()
        } else {
            1.0
        }
    }
    /// The 2-norm of the sines; for equal dimensions |P_A - P_B|_F / sqrt 2.
    pub fn chordal(&self) -> f64 {
        norm(self.theta.iter().map(|t| t.sin()))
    }
    /// The 2-norm of the angles; for equal dimensions the geodesic distance on the Grassmann manifold.
    pub fn geodesic(&self) -> f64 {
        norm(self.theta.iter().copied())
    }
}
/// (relative to the largest, which is the first: tiny angles don't underflow)
fn norm(x: impl Iterator<Item = f64> + Clone) -> f64 {
    let big = x.clone().fold(0.0, f64::max);
    if big == 0.0 {
        return 0.0;
    }
    big * x.map(|x| (x / big) * (x / big)).sum::<f64>().sqrt()
}

/// The principal angles between the column spaces of `a` (m x n) and `b` (m x k), any m, n, k. `Err(Shape)` if the numbers of
/// rows differ, `Err(NotFinite)` for a NaN or an infinity.
pub fn principal_angles<T: Scalar>(a: &Mat<T>, b: &Mat<T>, span: Span, cancel: Cancel) -> Result<Angles, SvdError> {
    if a.rows() != b.rows() {
        return Err(SvdError::Shape);
    }
    let (q, near_a) = basis(a, span, cancel)?;
    let (w, near_b) = basis(b, span, cancel)?;
    let (dim_a, dim_b) = (q.cols(), w.cols());
    let (q, w) = if dim_a >= dim_b { (q, w) } else { (w, q) };
    Ok(Angles { theta: between(&q, &w, cancel)?, dim_a, dim_b, margin: near_a.min(near_b) })
}

/// The angles for orthonormal bases, q with at least as many columns as w.
fn between<T: Scalar>(q: &Mat<T>, w: &Mat<T>, cancel: Cancel) -> Result<Vec<f64>, SvdError> {
    let (m, p, k) = (q.rows(), q.cols(), w.cols());
    let mut theta = zeros::<f64>(k)?;
    if k == 0 {
        return Ok(theta);
    }
    let cx = &mut Ctx::new(cancel);
    let mut c = zeros::<T>(size::<T>(p, k)?)?;
    {
        let qh = conj_transpose(q)?;
        T::gemm(cx, false, p, k, m, qh.data(), p, w.data(), m, &mut c, p)?;
    }
    let mut s = zeros::<T>(size::<T>(m, k)?)?;
    s.copy_from_slice(w.data());
    T::gemm(cx, true, m, k, p, q.data(), m, &c, p, &mut s, m)?;
    let cos = values(Mat::new(p, k, c)?, cancel)?;
    let sin = values(Mat::new(m, k, s)?, cancel)?;
    for (t, (s, c)) in theta.iter_mut().zip(sin.iter().zip(cos.iter().rev())) {
        *t = s.atan2(*c);
    }
    // (sines descend and cosines ascend, so the angles descend, but for the rounding of atan2)
    theta.sort_unstable_by(|x, y| y.total_cmp(x));
    Ok(theta)
}
fn values<T: Scalar>(a: Mat<T>, cancel: Cancel) -> Result<Vec<f64>, SvdError> {
    svd_dense::singular_values(&a, cancel)
}

/// An orthonormal basis of the space `a` stands for.
///
/// If every column counts, the space is the span of all columns, and Householder's QR factorization gives a basis whose error
/// doesn't depend on the columns' lengths (Bjorck and Golub, section 4), at less cost than singular vectors. Every column counts
/// if R's singular values are clearly over the tolerance, over 4 max(m, n) eps s_max; otherwise A's own are counted, and its left
/// singular vectors are the basis if it is not all of them.
///
/// Also returns [`Angles::margin`] for this matrix.
fn basis<T: Scalar>(a: &Mat<T>, span: Span, cancel: Cancel) -> Result<(Mat<T>, f64), SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let (big, finite) = largest(a.data());
    if !finite {
        return Err(SvdError::NotFinite);
    }
    let level;
    let a = if span == Span::Columns && big > 0.0 {
        let mut x = zeros::<T>(a.data().len())?;
        for (x, a) in x.chunks_exact_mut(m).zip(a.data().chunks_exact(m)) {
            let top = a.iter().fold(0.0f64, |t, v| t.max(amax1(*v)));
            let e = if top > 0.0 { exponent(top) } else { 0 };
            for (x, a) in x.iter_mut().zip(a) {
                *x = scale2(*a, -e);
            }
        }
        level = Mat::new(m, n, x)?;
        &level
    } else {
        a
    };
    let mut qr = None;
    if big > 0.0 && n <= m {
        let f = Qr::new(a, cancel)?;
        if f.least > 4.0 * m as f64 * f64::EPSILON {
            let margin = f.least / (m as f64 * f64::EPSILON);
            return Ok((f.q(cancel)?, margin));
        }
        qr = Some(f);
    }
    let r = svd_scaled(a, Vectors::Thin, Method::DivideAndConquer, cancel)?.svd;
    let tol = m.max(n) as f64 * f64::EPSILON * r.s.first().copied().unwrap_or(0.0);
    let count = r.s.iter().filter(|s| **s > tol).count();
    // (0 / 0 for a zero matrix, and tol / 0: neither is near)
    let margin = r.s.iter().map(|s| (s / tol).max(tol / s)).fold(f64::INFINITY, f64::min);
    match (qr, r.u) {
        (Some(f), _) if count == n => Ok((f.q(cancel)?, margin)),
        (_, Some(u)) => Ok((u.take_cols(count), margin)),
        _ => Err(SvdError::Shape),
    }
}

/// A = Q R for a nonzero m x n matrix, m >= n: the reflectors, and R's least singular value over the largest.
struct Qr<T> {
    m: usize,
    n: usize,
    x: Vec<T>,
    tau: Vec<T>,
    least: f64,
}
impl<T: Scalar> Qr<T> {
    fn new(a: &Mat<T>, cancel: Cancel) -> Result<Qr<T>, SvdError> {
        let (m, n) = (a.rows(), a.cols());
        let e = exponent(largest(a.data()).0);
        let mut x = zeros::<T>(size::<T>(m, n)?)?;
        for (x, a) in x.iter_mut().zip(a.data()) {
            *x = scale2(*a, -e);
        }
        let cx = &mut Ctx::new(cancel);
        let tau = geqrf(cx, &mut x, m, n)?;
        let mut r = zeros::<T>(size::<T>(n, n)?)?;
        for (j, (r, x)) in r.chunks_exact_mut(n).zip(x.chunks_exact(m)).enumerate() {
            r[..=j].copy_from_slice(&x[..=j]);
        }
        let s = svd_scaled(&Mat::new(n, n, r)?, Vectors::None, Method::DivideAndConquer, cancel)?.svd.s;
        let (first, last) = (s.first().copied().unwrap_or(0.0), s.last().copied().unwrap_or(0.0));
        Ok(Qr { m, n, x, tau, least: last / first })
    }
    /// Q's first n columns
    fn q(self, cancel: Cancel) -> Result<Mat<T>, SvdError> {
        let (m, n) = (self.m, self.n);
        let cx = &mut Ctx::new(cancel);
        let mut q = zeros::<T>(size::<T>(m, n)?)?;
        for (j, q) in q.chunks_exact_mut(m).enumerate() {
            q[j] = T::ONE;
        }
        apply_q(cx, &Reflectors { a: &self.x, lda: m, m, off: 0, tau: &self.tau }, &mut q, m, n)?;
        if !largest(&q).1 {
            return Err(SvdError::NoConvergence);
        }
        Mat::new(m, n, q)
    }
}
