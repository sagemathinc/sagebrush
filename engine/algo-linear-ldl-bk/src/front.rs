//! The conventions of MATLAB, SciPy and LAPACK (which are also those of R's Matrix package). See SPEC.md, "Front ends".
//! If elimination overflows, A is scaled down and entries under 2^-970 of the largest can be lost; these results don't say so, [`Ldl::loaded_exactly`] of
//! [`ldl`] with the same options does.

use crate::factor::{cj, load};
use crate::scalar::{exponent, ldexp_t, Ctx, Norm};
use crate::types::zeros;
use crate::{ldl, ldl_for_output, Ldl, LdlError, Mat, Options, Order, Pivoting, Scalar, Symmetry, Triangle};

/// MATLAB's outputs. With P the matrix whose column i is column `p[i]` of the identity:
/// lower: P'AP = L D L'; upper: P'AP = L' D L, L unit upper triangular.
#[derive(Clone, Debug, PartialEq)]
pub struct MatlabLdl<T> {
    pub l: Mat<T>,
    pub d: Mat<T>,
    /// 1-based: `[L, D, p] = ldl(A, 'vector')`, A(p, p) = L D L' (upper: L' D L)
    pub p: Vec<usize>,
    pub triangle: Triangle,
    /// a diagonal entry had an imaginary part, which was ignored
    pub complex_diagonal: bool,
}

/// `[L, D, p] = ldl(A, triangle, 'vector')` for a full matrix, taken to be Hermitian. MATLAB doesn't document its pivoting
/// rule; `pivoting` chooses (Rook keeps L bounded).
pub fn matlab_ldl<T: Scalar>(a: &Mat<T>, triangle: Triangle, pivoting: Pivoting, cancel: &dyn Fn() -> bool) -> Result<MatlabLdl<T>, LdlError> {
    let f = ldl_for_output(a, &Options { triangle, pivoting, ignore_imaginary_diagonal: true, ..Options::default() }, cancel)?;
    let mut l = f.factor()?;
    if triangle == Triangle::Upper {
        l = adjoint(&l, cancel)?;
    }
    let mut p = f.perm()?;
    p.iter_mut().for_each(|p| *p += 1);
    Ok(MatlabLdl { l, d: f.d()?, p, triangle, complex_diagonal: imaginary_diagonal(a) })
}
impl<T: Scalar> MatlabLdl<T> {
    /// `Shape` unless p is a permutation of 1..=n (the fields are public, so it may have been changed)
    fn check_p(&self) -> Result<usize, LdlError> {
        let n = self.p.len();
        let mut seen: Vec<bool> = zeros(n)?;
        for p in &self.p {
            match p.checked_sub(1).and_then(|p| seen.get_mut(p)) {
                Some(s) if !*s => *s = true,
                _ => return Err(LdlError::Shape),
            }
        }
        Ok(n)
    }
    /// P of `[L, D, P] = ldl(A)`, a matrix of zeros and ones
    pub fn p_matrix(&self) -> Result<Mat<f64>, LdlError> {
        let n = self.check_p()?;
        let mut m = Mat::zeros(n, n)?;
        for (i, p) in self.p.iter().enumerate() {
            m.data_mut()[p - 1 + i * n] = 1.0;
        }
        Ok(m)
    }
    /// L of `[L, D] = ldl(A)`, with the permutation folded in: P L, and A = L D L'; for the upper triangle L P', and
    /// A = L' D L.
    pub fn l_two_outputs(&self) -> Result<Mat<T>, LdlError> {
        let n = self.check_p()?;
        if (self.l.rows(), self.l.cols()) != (n, n) {
            return Err(LdlError::Shape);
        }
        let mut m = Mat::zeros(n, n)?;
        for j in 0..n {
            for i in 0..n {
                let (r, c) = if self.triangle == Triangle::Lower { (self.p[i] - 1, j) } else { (i, self.p[j] - 1) };
                m.data_mut()[r + c * n] = self.l.data()[i + j * n];
            }
        }
        Ok(m)
    }
}

fn adjoint<T: Scalar>(l: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LdlError> {
    let n = l.rows();
    let mut m = Mat::zeros(n, n)?;
    const B: usize = 32;
    for j0 in (0..n).step_by(B) {
        if cancel() {
            return Err(LdlError::Cancelled);
        }
        for i0 in (0..n).step_by(B) {
            for j in j0..(j0 + B).min(n) {
                for i in i0..(i0 + B).min(n) {
                    m.data_mut()[j + i * n] = l.data()[i + j * n].conj();
                }
            }
        }
    }
    Ok(m)
}
fn imaginary_diagonal<T: Scalar>(a: &Mat<T>) -> bool {
    let n = a.rows().min(a.cols());
    (0..n).any(|i| a.data()[i + i * a.rows()].im() != 0.0)
}
fn all_finite<T: Scalar>(a: &Mat<T>) -> bool {
    a.data().iter().all(|x| x.re().is_finite() && x.im().is_finite())
}

/// SciPy's outputs: a = lu d lu^H (or lu^T), and lu\[perm, :\] is unit triangular; perm is 0-based.
#[derive(Clone, Debug, PartialEq)]
pub struct ScipyLdl<T> {
    pub lu: Mat<T>,
    pub d: Mat<T>,
    pub perm: Vec<usize>,
    /// SciPy gives a ComplexWarning: imaginary parts on a Hermitian diagonal were ignored
    pub complex_warning: bool,
}
fn scipy_options(lower: bool, hermitian: bool) -> Options {
    Options {
        triangle: if lower { Triangle::Lower } else { Triangle::Upper },
        order: if lower { Order::Forward } else { Order::Backward },
        symmetry: if hermitian { Symmetry::Hermitian } else { Symmetry::Symmetric },
        pivoting: Pivoting::BunchKaufman,
        block: 0,
        ignore_imaginary_diagonal: true,
    }
}
/// `scipy.linalg.ldl(a, lower, hermitian)`. `d` is exact and `lu` fits it also where A is so small that D has to be rounded: then both are the factors
/// of A changed by less than a unit of 2^-1074 in each part of D's entries (SPEC.md, "D at A's size"); for solving use [`scipy_solve`]. A NaN or an infinity anywhere is an error, as with SciPy's check_finite=True.
pub fn scipy_ldl<T: Scalar>(a: &Mat<T>, lower: bool, hermitian: bool, cancel: &dyn Fn() -> bool) -> Result<ScipyLdl<T>, LdlError> {
    for a in a.data().chunks(1 << 20) {
        if cancel() {
            return Err(LdlError::Cancelled);
        }
        if !crate::scalar::all_finite(a) {
            return Err(LdlError::NotFinite);
        }
    }
    let f = ldl_for_output(a, &scipy_options(lower, hermitian), cancel)?;
    let (n, perm, mut lu) = (f.n(), f.perm()?, f.factor()?);
    let mut t: Vec<T> = zeros(n)?;
    for (j, c) in lu.data_mut().chunks_exact_mut(n.max(1)).enumerate() {
        if j % 64 == 0 && cancel() {
            return Err(LdlError::Cancelled);
        }
        for (i, p) in perm.iter().enumerate() {
            t[*p] = c[i];
        }
        c.copy_from_slice(&t);
    }
    Ok(ScipyLdl { lu, d: f.d()?, perm, complex_warning: hermitian && T::COMPLEX && imaginary_diagonal(a) })
}

/// SciPy's answer to `scipy.linalg.solve(a, b, lower=lower, assume_a='sym' or 'her')`.
#[derive(Clone, Debug, PartialEq)]
pub struct ScipySolve<T> {
    pub x: Mat<T>,
    pub rcond: f64,
    /// SciPy gives a LinAlgWarning: rcond is below 2^-52
    pub ill_conditioned: bool,
    /// Computed from `x` as it is returned: the largest over the columns of |b - A x| / (|A| |x| + |b|) in the infinity
    /// norm (0 if all is zero). Small means that x solves a system near the given one, not that it is near the solution.
    pub backward_error: f64,
}
/// `scipy.linalg.solve(a, b, lower, assume_a)`; `Singular` is SciPy's LinAlgError.
pub fn scipy_solve<T: Scalar>(a: &Mat<T>, b: &Mat<T>, lower: bool, hermitian: bool, cancel: &dyn Fn() -> bool) -> Result<ScipySolve<T>, LdlError> {
    if !all_finite(a) || !all_finite(b) {
        return Err(LdlError::NotFinite);
    }
    let f = ldl(a, &scipy_options(lower, hermitian), cancel)?;
    let x = f.solve(b, cancel)?;
    let rcond = f.rcond(cancel)?;
    let backward_error = backward_error(a, &f, b, &x, &mut Ctx::new(cancel))?;
    // (a NaN counts as ill conditioned)
    Ok(ScipySolve { x, rcond, ill_conditioned: !(rcond >= f64::EPSILON), backward_error })
}

fn backward_error<T: Scalar>(a: &Mat<T>, f: &Ldl<T>, b: &Mat<T>, x: &Mat<T>, cx: &mut Ctx) -> Result<f64, LdlError> {
    let n = f.n();
    if n == 0 {
        return Ok(0.0);
    }
    // everything is scaled so that the larger of |A| |x| and |b| is about 1
    let e = f.exp + f.top;
    let m = load(a, &f.opts, Some(e), cx)?;
    let c = m.c.data();
    let back = f.back();
    let big = |v: &[T]| v.iter().fold(0.0f64, |m, x| m.max(x.re().abs()).max(x.im().abs()));
    let mut worst = 0.0f64;
    let (mut r, mut y, mut s): (Vec<T>, Vec<T>, Vec<f64>) = (zeros(n)?, zeros(n)?, zeros(n)?);
    for (b, x) in b.data().chunks_exact(n).zip(x.data().chunks_exact(n)) {
        cx.check()?;
        let (bm, xm) = (big(b), big(x));
        if bm == 0.0 && xm == 0.0 {
            continue;
        }
        let ex = if xm > 0.0 { e + m.top + exponent(xm) as i64 } else { i64::MIN };
        let g = ex.max(if bm > 0.0 { exponent(bm) as i64 } else { i64::MIN });
        let at = |i: usize| if back { n - 1 - i } else { i };
        for i in 0..n {
            r[i] = ldexp_t(b[at(i)], -g);
            y[i] = ldexp_t(x[at(i)], e - g);
            s[i] = 0.0;
        }
        for j in 0..n {
            if j % 64 == 0 {
                cx.check()?;
            }
            let yj = y[j];
            let col = &c[j * n..(j + 1) * n];
            let mut t = col[j] * yj;
            let mut u = col[j].mag(Norm::Two);
            for i in j + 1..n {
                r[i] = r[i] - col[i] * yj;
                t = t + cj(f.herm, col[i]) * y[i];
                let v = col[i].mag(Norm::Two);
                s[i] += v;
                u += v;
            }
            r[j] = r[j] - t;
            s[j] += u;
        }
        let top = |v: f64, m: f64| if v > m || v.is_nan() { v } else { m };
        let num = r.iter().fold(0.0, |m, r| top(r.mag(Norm::Two), m));
        let norm = s.iter().fold(0.0, |m, s| top(*s, m));
        let bs = b.iter().fold(0.0, |m, v| top(ldexp_t(*v, -g).mag(Norm::Two), m));
        let q = num / (norm * y.iter().fold(0.0, |m, v| top(v.mag(Norm::Two), m)) + bs);
        worst = top(q, worst);
    }
    Ok(worst)
}

/// The compact format of LAPACK's xSYTRF, xHETRF and xSYTRF_ROOK; the `x` and `perm` slots of R's `Matrix::BunchKaufman`.
#[derive(Clone, Debug, PartialEq)]
pub struct LapackFactors<T> {
    /// D and the multipliers in the triangle that holds the factor; the rest is zero
    pub factors: Mat<T>,
    /// 1-based; a negative pair marks a 2x2 block
    pub ipiv: Vec<i64>,
    /// 0, or i if D(i, i) is exactly zero (1-based, the first one met)
    pub info: usize,
}
/// R's `Matrix::BunchKaufman(a, uplo)` for a real symmetric matrix (its default for a plain matrix is "U"): what LAPACK's xSYTRF returns.
pub fn r_bunch_kaufman(a: &Mat<f64>, uplo: Triangle, cancel: &dyn Fn() -> bool) -> Result<LapackFactors<f64>, LdlError> {
    ldl_for_output(a, &scipy_options(uplo == Triangle::Lower, false), cancel)?.lapack()
}
impl<T: Scalar> Ldl<T> {
    /// The factorization in LAPACK's format: `Forward` as uplo = 'L', `Backward` as 'U'; `BunchKaufman` as xSYTRF
    /// (Hermitian complex: xHETRF), `Rook` as xSYTRF_ROOK. D is rounded as in [`Ldl::d`].
    pub fn lapack(&self) -> Result<LapackFactors<T>, LdlError> {
        let n = self.n();
        let mut a = self.factor()?;
        let x = a.data_mut();
        if self.back() {
            x.reverse();
        }
        // LAPACK doesn't apply an interchange to the columns eliminated before it
        let mut first = 0;
        for (j, c) in x.chunks_exact_mut(n.max(1)).enumerate() {
            while first < self.core.steps.len() && self.core.steps[first].k <= j {
                first += 1;
            }
            for s in self.core.steps[first..].iter().rev() {
                c.swap(s.k + s.two as usize, s.q);
                c.swap(s.k, s.p);
            }
        }
        if self.back() {
            x.reverse();
        }
        let (d, e, sizes) = (self.diagonal()?, self.subdiagonal()?, self.block_sizes()?);
        for k in 0..n {
            x[k + k * n] = d[k];
            if sizes[k] == 2 {
                if self.back() {
                    x[k + (k + 1) * n] = cj(self.herm, e[k]);
                } else {
                    x[k + 1 + k * n] = e[k];
                }
            }
        }
        let mut ipiv: Vec<i64> = zeros(n)?;
        for s in &self.core.steps {
            let (p, q) = (self.at(s.p) as i64 + 1, self.at(s.q) as i64 + 1);
            if s.two {
                ipiv[self.at(s.k)] = if self.opts.pivoting == Pivoting::Rook { -p } else { -q };
                ipiv[self.at(s.k + 1)] = -q;
            } else {
                ipiv[self.at(s.k)] = q;
            }
        }
        Ok(LapackFactors { factors: a, ipiv, info: self.zero_pivot().map_or(0, |k| k + 1) })
    }
}
