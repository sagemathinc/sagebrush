//! Symmetric and Hermitian eigenproblems (dsyevd / zheevd):
//! Householder tridiagonalization A = Q T Qᴴ (dsytrd/zhetrd, lower storage; blocked with dlatrd-style
//! panels of nb = 32 and a GEMM rank-2k trailing update for n >= 128), then the tridiagonal solver
//! (implicit QL/QR with rotations for values only, SPEC.md D4; divide and conquer with vectors), then V = Q Z by applying the
//! reflectors blockwise in compact-WY form (dlarft + dlarfb, the dormtr/zunmtr product, all GEMM).
//!
//! Upper-triangle input is read as the conjugate transpose into lower storage, so there is one reduction
//! code path. In the Hermitian case the Householder vectors are chosen as zlarfg does, so the off-diagonal
//! of T is already real (this is the diagonal unitary scaling of the SPEC, folded into the reflectors:
//! each reflector's β is real), and T's diagonal is real by Hermitian symmetry; V = Q Z with Z real.
//!
//! Sources: LAPACK 3.12.0 (BSD) dsytrd.f, dlatrd.f, dsytd2.f, zlatrd.f, zhetd2.f, dlarfg.f, zlarfg.f,
//! dlarft.f, dsyevd.f (structure and scaling); Golub and Van Loan 4th ed. §8.3.1 (Householder
//! tridiagonalization), §5.1.6–5.1.7 (WY / compact-WY block reflectors).
//! Scaling: as the SPEC asks, max|a| is brought into [√safmin/ulp, ulp/√safmin] = [2^-459, 2^459] by an
//! exact power of two (dsyevd uses [√(safmin/ulp), √(ulp/safmin)] = [2^-485, 2^485] and a non-power-of-2
//! factor); eigenvalues are unscaled at the end.
//!
//! The code is generic over the scalar (f64 or C64) through the small [`Scalar`] trait; complex GEMM is
//! done with four real GEMMs on split real/imaginary planes.

use core::ops::{Add, AddAssign, Mul, Neg, Sub, SubAssign};

use crate::blas::{self, lapy2, nrm2, EPS, SAFMIN, ULP};
use crate::tridiag::{stedc, steqr};
use crate::types::{cancelled, check_square, finite_out, finite_out_c, Cancel, EigError, C64};

/// Which triangle of A is read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Uplo {
    Lower,
    Upper,
}

/// Real symmetric result: ascending eigenvalues and, if requested, orthonormal eigenvectors (n x n,
/// column-major, column j for w[j]).
#[derive(Clone, Debug, PartialEq)]
pub struct Eigh {
    pub w: Vec<f64>,
    pub v: Option<Vec<f64>>,
}

/// Hermitian result: real ascending eigenvalues and, if requested, unitary eigenvectors.
#[derive(Clone, Debug, PartialEq)]
pub struct ZEigh {
    pub w: Vec<f64>,
    pub v: Option<Vec<C64>>,
}

/// Panel width of the blocked reduction and of the compact-WY back-transformation.
const NB: usize = 32;
/// Below this order (of the trailing matrix) the reduction is unblocked (dsytrd's NX).
const NX: usize = 128;
/// Block of reflectors applied at once in the back-transformation, by order: the T and T·W products
/// cost about 3 n² nb extra flops against 2 n³, so small matrices use small blocks.
fn nbq(n: usize) -> usize {
    if n >= 1500 {
        128
    } else if n >= 600 {
        64
    } else {
        32
    }
}
/// Column chunk of the blocked rank-2k update.
const SYR2K_CHUNK: usize = 96;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Op {
    N,
    /// conjugate transpose (plain transpose for real)
    C,
}

pub(crate) trait Scalar:
    Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + AddAssign + SubAssign + PartialEq
{
    const ZERO: Self;
    const ONE: Self;
    fn conj(self) -> Self;
    fn re(self) -> f64;
    fn from_re(x: f64) -> Self;
    fn scl(self, s: f64) -> Self;
    /// drops the imaginary part (identity for real)
    fn real_part(self) -> Self;
    /// Householder generator (dlarfg / zlarfg): on return x holds v(2:), and (β, τ) with β real.
    fn larfg(alpha: Self, x: &mut [Self]) -> (f64, Self);
    /// y := A x, A Hermitian m x m in the lower triangle at (off, off) (see [`hemv_lower`]).
    fn hemv(a: &[Self], lda: usize, off: usize, m: usize, x: &[Self], y: &mut [Self]) {
        hemv_lower(a, lda, off, m, x, y)
    }
    /// C[m x n] := alpha op(A) op(B) + beta C (alpha, beta real).
    #[allow(clippy::too_many_arguments)]
    fn gemm(ta: Op, tb: Op, m: usize, n: usize, k: usize, alpha: f64, a: &[Self], lda: usize, b: &[Self], ldb: usize, beta: f64, c: &mut [Self], ldc: usize);
}

/// dlarfg's rescaling threshold
fn larfg_safmin() -> f64 {
    SAFMIN / EPS
}

impl Scalar for f64 {
    const ZERO: f64 = 0.0;
    const ONE: f64 = 1.0;
    #[inline]
    fn conj(self) -> f64 {
        self
    }
    #[inline]
    fn re(self) -> f64 {
        self
    }
    #[inline]
    fn from_re(x: f64) -> f64 {
        x
    }
    #[inline]
    fn scl(self, s: f64) -> f64 {
        self * s
    }
    #[inline]
    fn real_part(self) -> f64 {
        self
    }
    fn larfg(alpha: f64, x: &mut [f64]) -> (f64, f64) {
        if x.is_empty() {
            return (alpha, 0.0);
        }
        let mut xnorm = nrm2(x);
        if xnorm == 0.0 {
            return (alpha, 0.0);
        }
        let mut alpha = alpha;
        let mut beta = -lapy2(alpha, xnorm).copysign(alpha);
        let safmin = larfg_safmin();
        let rsafmn = 1.0 / safmin;
        let mut knt = 0;
        if beta.abs() < safmin {
            loop {
                knt += 1;
                x.iter_mut().for_each(|v| *v *= rsafmn);
                beta *= rsafmn;
                alpha *= rsafmn;
                if beta.abs() >= safmin || knt >= 20 {
                    break;
                }
            }
            xnorm = nrm2(x);
            beta = -lapy2(alpha, xnorm).copysign(alpha);
        }
        let tau = (beta - alpha) / beta;
        let s = 1.0 / (alpha - beta);
        x.iter_mut().for_each(|v| *v *= s);
        for _ in 0..knt {
            beta *= safmin;
        }
        (beta, tau)
    }
    fn hemv(a: &[f64], lda: usize, off: usize, m: usize, x: &[f64], y: &mut [f64]) {
        symv_lower_f64(a, lda, off, m, x, y)
    }
    fn gemm(ta: Op, tb: Op, m: usize, n: usize, k: usize, alpha: f64, a: &[f64], lda: usize, b: &[f64], ldb: usize, beta: f64, c: &mut [f64], ldc: usize) {
        blas::gemm(ta == Op::C, tb == Op::C, m, n, k, alpha, a, lda, b, ldb, beta, c, ldc);
    }
}

/// 2-norm of a complex vector, scaled: the scale/ssq loop of the reference BLAS dznrm2.f (LAPACK 3.7.1), see PROVENANCE.md
fn znrm2(x: &[C64]) -> f64 {
    let mut scale = 0.0f64;
    let mut ssq = 1.0f64;
    for v in x {
        for a in [v.re.abs(), v.im.abs()] {
            if a != 0.0 {
                if scale < a {
                    ssq = 1.0 + ssq * (scale / a) * (scale / a);
                    scale = a;
                } else {
                    ssq += (a / scale) * (a / scale);
                }
            }
        }
    }
    scale * ssq.sqrt()
}

/// Packs op(X) (rows x cols) from a column-major complex view into split real/imaginary planes.
fn pack_split(op: Op, rows: usize, cols: usize, x: &[C64], ldx: usize, re: &mut [f64], im: &mut [f64]) {
    match op {
        Op::N => {
            for j in 0..cols {
                let src = &x[j * ldx..j * ldx + rows];
                for (i, v) in src.iter().enumerate() {
                    re[i + j * rows] = v.re;
                    im[i + j * rows] = v.im;
                }
            }
        }
        Op::C => {
            // op(X)[i, j] = conj(X[j, i]); X is cols x rows
            for i in 0..rows {
                let src = &x[i * ldx..i * ldx + cols];
                for (j, v) in src.iter().enumerate() {
                    re[i + j * rows] = v.re;
                    im[i + j * rows] = -v.im;
                }
            }
        }
    }
}

fn view_fits(len: usize, rows: usize, cols: usize, ld: usize) -> bool {
    if rows == 0 || cols == 0 {
        return true;
    }
    ld >= rows && (cols - 1).checked_mul(ld).and_then(|x| x.checked_add(rows)).is_some_and(|s| s <= len)
}

impl Scalar for C64 {
    const ZERO: C64 = C64::ZERO;
    const ONE: C64 = C64::ONE;
    #[inline]
    fn conj(self) -> C64 {
        C64::conj(self)
    }
    #[inline]
    fn re(self) -> f64 {
        self.re
    }
    #[inline]
    fn from_re(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline]
    fn scl(self, s: f64) -> C64 {
        self.scale(s)
    }
    #[inline]
    fn real_part(self) -> C64 {
        C64::new(self.re, 0.0)
    }
    fn larfg(alpha: C64, x: &mut [C64]) -> (f64, C64) {
        let mut xnorm = znrm2(x);
        let mut alphr = alpha.re;
        let mut alphi = alpha.im;
        if xnorm == 0.0 && alphi == 0.0 {
            return (alphr, C64::ZERO);
        }
        let lapy3 = |a: f64, b: f64, c: f64| a.hypot(b).hypot(c);
        let mut beta = -lapy3(alphr, alphi, xnorm).copysign(alphr);
        let safmin = larfg_safmin();
        let rsafmn = 1.0 / safmin;
        let mut knt = 0;
        if beta.abs() < safmin {
            loop {
                knt += 1;
                x.iter_mut().for_each(|v| *v = v.scale(rsafmn));
                beta *= rsafmn;
                alphi *= rsafmn;
                alphr *= rsafmn;
                if beta.abs() >= safmin || knt >= 20 {
                    break;
                }
            }
            xnorm = znrm2(x);
            beta = -lapy3(alphr, alphi, xnorm).copysign(alphr);
        }
        let tau = C64::new((beta - alphr) / beta, -alphi / beta);
        let s = C64::ONE.div(C64::new(alphr - beta, alphi));
        x.iter_mut().for_each(|v| *v = *v * s);
        for _ in 0..knt {
            beta *= safmin;
        }
        (beta, tau)
    }
    fn hemv(a: &[C64], lda: usize, off: usize, m: usize, x: &[C64], y: &mut [C64]) {
        hemv_lower_c64(a, lda, off, m, x, y)
    }
    fn gemm(ta: Op, tb: Op, m: usize, n: usize, k: usize, alpha: f64, a: &[C64], lda: usize, b: &[C64], ldb: usize, beta: f64, c: &mut [C64], ldc: usize) {
        if m == 0 || n == 0 {
            return;
        }
        let (ar, ac) = if ta == Op::C { (k, m) } else { (m, k) };
        let (br, bc) = if tb == Op::C { (n, k) } else { (k, n) };
        if !view_fits(a.len(), ar, ac, lda) || !view_fits(b.len(), br, bc, ldb) || !view_fits(c.len(), m, n, ldc) {
            return;
        }
        let mut tr = vec![0.0; m * n];
        let mut ti = vec![0.0; m * n];
        if k > 0 && alpha != 0.0 {
            let mut are = vec![0.0; m * k];
            let mut aim = vec![0.0; m * k];
            let mut bre = vec![0.0; k * n];
            let mut bim = vec![0.0; k * n];
            pack_split(ta, m, k, a, lda, &mut are, &mut aim);
            pack_split(tb, k, n, b, ldb, &mut bre, &mut bim);
            let (mm, kk) = (m.max(1), k.max(1));
            blas::gemm(false, false, m, n, k, 1.0, &are, mm, &bre, kk, 0.0, &mut tr, mm);
            blas::gemm(false, false, m, n, k, -1.0, &aim, mm, &bim, kk, 1.0, &mut tr, mm);
            blas::gemm(false, false, m, n, k, 1.0, &are, mm, &bim, kk, 0.0, &mut ti, mm);
            blas::gemm(false, false, m, n, k, 1.0, &aim, mm, &bre, kk, 1.0, &mut ti, mm);
        }
        for j in 0..n {
            for i in 0..m {
                let cv = &mut c[i + j * ldc];
                let base = if beta == 0.0 { C64::ZERO } else { cv.scale(beta) };
                *cv = base + C64::new(tr[i + j * m], ti[i + j * m]).scale(alpha);
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// Level-2 kernels on lower storage
// ---------------------------------------------------------------------------------------------------------

/// y := A x with A Hermitian, m x m, stored in the lower triangle of `a` at (off, off) with leading
/// dimension lda; the diagonal's imaginary part is ignored.
fn hemv_lower<S: Scalar>(a: &[S], lda: usize, off: usize, m: usize, x: &[S], y: &mut [S]) {
    y[..m].iter_mut().for_each(|v| *v = S::ZERO);
    for j in 0..m {
        let col = &a[(off + j) * lda + off + j..(off + j) * lda + off + m];
        let xj = x[j];
        let mut t2 = S::ZERO;
        for ((&aij, yi), &xi) in col[1..].iter().zip(y[j + 1..m].iter_mut()).zip(x[j + 1..m].iter()) {
            *yi += aij * xj;
            t2 += aij.conj() * xi;
        }
        y[j] += xj.scl(col[0].re()) + t2;
    }
}

/// xᴴ y (four partial sums, so that the loop is not one long dependency chain)
#[inline]
fn dotc<S: Scalar>(x: &[S], y: &[S]) -> S {
    let len = x.len().min(y.len());
    let (x, y) = (&x[..len], &y[..len]);
    let mut acc = [S::ZERO; 4];
    for (xc, yc) in x.chunks_exact(4).zip(y.chunks_exact(4)) {
        for l in 0..4 {
            acc[l] += xc[l].conj() * yc[l];
        }
    }
    let r = len - len % 4;
    let mut s = (acc[0] + acc[1]) + (acc[2] + acc[3]);
    for (&a, &b) in x[r..].iter().zip(y[r..].iter()) {
        s += a.conj() * b;
    }
    s
}

/// The real symmetric y := A x on lower storage: two columns per pass over y, with four independent
/// partial-sum lanes per column (SSE2-vectorizable without spills; the fastest of the variants measured,
/// see RESULTS notes).
fn symv_lower_f64(a: &[f64], lda: usize, off: usize, m: usize, x: &[f64], y: &mut [f64]) {
    const L: usize = 4;
    y[..m].iter_mut().for_each(|v| *v = 0.0);
    let mut j = 0;
    while j + 2 <= m {
        let b0 = (off + j) * lda + off;
        let b1 = b0 + lda;
        // the 2x2 diagonal block
        y[j] += a[b0 + j] * x[j];
        y[j + 1] += a[b1 + j + 1] * x[j + 1];
        let a10 = a[b0 + j + 1];
        y[j + 1] += a10 * x[j];
        y[j] += a10 * x[j + 1];
        let r0 = j + 2;
        if r0 < m {
            let c0 = &a[b0 + r0..b0 + m];
            let c1 = &a[b1 + r0..b1 + m];
            let (x0, x1) = (x[j], x[j + 1]);
            let xs = &x[r0..m];
            let ys = &mut y[r0..m];
            let len = m - r0;
            let r = len - len % L;
            let mut t0 = [0.0f64; L];
            let mut t1 = [0.0f64; L];
            for (((yc, xc), a0), a1) in
                ys[..r].chunks_exact_mut(L).zip(xs[..r].chunks_exact(L)).zip(c0[..r].chunks_exact(L)).zip(c1[..r].chunks_exact(L))
            {
                for l in 0..L {
                    let xi = xc[l];
                    yc[l] += a0[l] * x0 + a1[l] * x1;
                    t0[l] += a0[l] * xi;
                    t1[l] += a1[l] * xi;
                }
            }
            for i in r..len {
                let xi = xs[i];
                ys[i] += c0[i] * x0 + c1[i] * x1;
                t0[0] += c0[i] * xi;
                t1[0] += c1[i] * xi;
            }
            y[j] += (t0[0] + t0[1]) + (t0[2] + t0[3]);
            y[j + 1] += (t1[0] + t1[1]) + (t1[2] + t1[3]);
        }
        j += 2;
    }
    if j < m {
        // the last column when m is odd: only its diagonal entry remains
        y[j] += a[(off + j) * lda + off + j] * x[j];
    }
}

/// The Hermitian y := A x on lower storage in split real arithmetic, two columns per pass over y with
/// two-lane partial sums (the complex analogue of [`symv_lower_f64`]); diagonal imaginary parts ignored.
fn hemv_lower_c64(a: &[C64], lda: usize, off: usize, m: usize, x: &[C64], y: &mut [C64]) {
    y[..m].iter_mut().for_each(|v| *v = C64::ZERO);
    let mut j = 0;
    while j + 2 <= m {
        let b0 = (off + j) * lda + off;
        let b1 = b0 + lda;
        let a10 = a[b0 + j + 1];
        let (x0, x1) = (x[j], x[j + 1]);
        y[j] += x0.scale(a[b0 + j].re) + a10.conj() * x1;
        y[j + 1] += x1.scale(a[b1 + j + 1].re) + a10 * x0;
        let r0 = j + 2;
        if r0 < m {
            let c0 = &a[b0 + r0..b0 + m];
            let c1 = &a[b1 + r0..b1 + m];
            let xs = &x[r0..m];
            let ys = &mut y[r0..m];
            let len = m - r0;
            let r = len - len % 2;
            let (x0r, x0i, x1r, x1i) = (x0.re, x0.im, x1.re, x1.im);
            let mut t0r = [0.0f64; 2];
            let mut t0i = [0.0f64; 2];
            let mut t1r = [0.0f64; 2];
            let mut t1i = [0.0f64; 2];
            for (((yc, xc), a0), a1) in
                ys[..r].chunks_exact_mut(2).zip(xs[..r].chunks_exact(2)).zip(c0[..r].chunks_exact(2)).zip(c1[..r].chunks_exact(2))
            {
                for l in 0..2 {
                    let (ar0, ai0) = (a0[l].re, a0[l].im);
                    let (ar1, ai1) = (a1[l].re, a1[l].im);
                    let (xr, xi) = (xc[l].re, xc[l].im);
                    yc[l].re += (ar0 * x0r - ai0 * x0i) + (ar1 * x1r - ai1 * x1i);
                    yc[l].im += (ar0 * x0i + ai0 * x0r) + (ar1 * x1i + ai1 * x1r);
                    t0r[l] += ar0 * xr + ai0 * xi;
                    t0i[l] += ar0 * xi - ai0 * xr;
                    t1r[l] += ar1 * xr + ai1 * xi;
                    t1i[l] += ar1 * xi - ai1 * xr;
                }
            }
            for i in r..len {
                ys[i] += c0[i] * x0 + c1[i] * x1;
                let t0 = c0[i].conj() * xs[i];
                let t1 = c1[i].conj() * xs[i];
                t0r[0] += t0.re;
                t0i[0] += t0.im;
                t1r[0] += t1.re;
                t1i[0] += t1.im;
            }
            y[j] += C64::new(t0r[0] + t0r[1], t0i[0] + t0i[1]);
            y[j + 1] += C64::new(t1r[0] + t1r[1], t1i[0] + t1i[1]);
        }
        j += 2;
    }
    if j < m {
        y[j] += x[j].scale(a[(off + j) * lda + off + j].re);
    }
}

// ---------------------------------------------------------------------------------------------------------
// Tridiagonalization
// ---------------------------------------------------------------------------------------------------------

/// Unblocked reduction (dsytd2/zhetd2, lower) of the trailing matrix starting at (i0, i0).
fn hetd2<S: Scalar>(a: &mut [S], n: usize, i0: usize, d: &mut [f64], e: &mut [f64], tau: &mut [S], cancel: Cancel) -> Result<(), EigError> {
    if i0 >= n {
        return Ok(());
    }
    let mut v = vec![S::ZERO; n];
    let mut w = vec![S::ZERO; n];
    for i in i0..n - 1 {
        if (i - i0) % 16 == 15 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let m = n - i - 1;
        let col = i * n;
        let alpha = a[col + i + 1];
        let (beta, taui) = S::larfg(alpha, &mut a[col + i + 2..col + n]);
        e[i] = beta;
        if taui != S::ZERO {
            v[0] = S::ONE;
            v[1..m].copy_from_slice(&a[col + i + 2..col + n]);
            S::hemv(a, n, i + 1, m, &v[..m], &mut w[..m]);
            w[..m].iter_mut().for_each(|x| *x = taui * *x);
            let alpha2 = (taui * dotc(&w[..m], &v[..m])).scl(-0.5);
            for (x, &vv) in w[..m].iter_mut().zip(v[..m].iter()) {
                *x += alpha2 * vv;
            }
            // A := A - v wᴴ - w vᴴ (lower)
            for j in 0..m {
                let cj = (i + 1 + j) * n + i + 1;
                let vj = v[j].conj();
                let wj = w[j].conj();
                let colj = &mut a[cj + j..cj + m];
                for ((x, &vi), &wi) in colj.iter_mut().zip(v[j..m].iter()).zip(w[j..m].iter()) {
                    *x -= vi * wj + wi * vj;
                }
                colj[0] = colj[0].real_part();
            }
        } else {
            let p = (i + 1) * n + i + 1;
            a[p] = a[p].real_part();
        }
        d[i] = a[col + i].re();
        tau[i] = taui;
    }
    d[n - 1] = a[(n - 1) * n + n - 1].re();
    Ok(())
}

/// One dlatrd/zlatrd panel (lower): reduces columns p..p+nb and returns in `wp` ((n-p) x nb, ld n-p) the
/// matrix W such that the trailing update is A := A - V Wᴴ - W Vᴴ. Leaves the unit of each reflector in A.
fn latrd<S: Scalar>(a: &mut [S], n: usize, p: usize, nb: usize, e: &mut [f64], tau: &mut [S], d: &mut [f64], wp: &mut [S]) {
    let ldw = n - p;
    let mut v = vec![S::ZERO; n];
    let mut y = vec![S::ZERO; n];
    let mut tmp = vec![S::ZERO; nb];
    for t in 0..nb {
        let c = p + t;
        // update column c (rows c..n) with the previous panel columns
        for s in 0..t {
            let wcs = wp[(c - p) + s * ldw].conj();
            let acs = a[c + (p + s) * n].conj();
            let (lo, hi) = a.split_at_mut(c * n);
            let vs = &lo[(p + s) * n + c..(p + s) * n + n];
            let ws = &wp[s * ldw + (c - p)..s * ldw + ldw];
            let colc = &mut hi[c..n];
            for ((x, &vv), &ww) in colc.iter_mut().zip(vs.iter()).zip(ws.iter()) {
                *x -= vv * wcs + ww * acs;
            }
        }
        let dc = c * n + c;
        a[dc] = a[dc].real_part();
        d[c] = a[dc].re();
        if c + 1 >= n {
            continue;
        }
        let m = n - c - 1;
        let alpha = a[c * n + c + 1];
        let (beta, tc) = S::larfg(alpha, &mut a[c * n + c + 2..c * n + n]);
        e[c] = beta;
        tau[c] = tc;
        a[c * n + c + 1] = S::ONE;
        v[..m].copy_from_slice(&a[c * n + c + 1..c * n + n]);
        // y = A22 v (the not yet updated trailing matrix)
        S::hemv(a, n, c + 1, m, &v[..m], &mut y[..m]);
        // y -= V (Wᴴ v) + W (Vᴴ v), with V = A[c+1.., p..c], W = wp[c+1-p.., 0..t]
        for s in 0..t {
            tmp[s] = dotc(&wp[s * ldw + (c + 1 - p)..s * ldw + ldw], &v[..m]);
        }
        for s in 0..t {
            let vs = &a[(p + s) * n + c + 1..(p + s) * n + n];
            let ts = tmp[s];
            for (yy, &vv) in y[..m].iter_mut().zip(vs.iter()) {
                *yy -= vv * ts;
            }
        }
        for s in 0..t {
            tmp[s] = dotc(&a[(p + s) * n + c + 1..(p + s) * n + n], &v[..m]);
        }
        for s in 0..t {
            let ws = &wp[s * ldw + (c + 1 - p)..s * ldw + ldw];
            let ts = tmp[s];
            for (yy, &ww) in y[..m].iter_mut().zip(ws.iter()) {
                *yy -= ww * ts;
            }
        }
        y[..m].iter_mut().for_each(|x| *x = tc * *x);
        let alpha2 = (tc * dotc(&y[..m], &v[..m])).scl(-0.5);
        for (yy, &vv) in y[..m].iter_mut().zip(v[..m].iter()) {
            *yy += alpha2 * vv;
        }
        let wcol = &mut wp[t * ldw..(t + 1) * ldw];
        wcol[..c + 1 - p].iter_mut().for_each(|x| *x = S::ZERO);
        wcol[c + 1 - p..].copy_from_slice(&y[..m]);
    }
}

/// A := A - V Wᴴ - W Vᴴ on the lower triangle of the trailing block at (q, q) (order m2 = n - q), with
/// V = A[q.., p..p+nb] and W = wp[q-p.., 0..nb]; blocked by column chunks, one GEMM with k = 2 nb each.
fn syr2k_lower<S: Scalar>(a: &mut [S], n: usize, p: usize, nb: usize, wp: &[S]) {
    let q = p + nb;
    if q >= n {
        return;
    }
    let m2 = n - q;
    let ldw = n - p;
    let k2 = 2 * nb;
    // VW = [V | W], WV = [W | V] (m2 x 2nb, contiguous)
    let mut vw = vec![S::ZERO; m2 * k2];
    let mut wv = vec![S::ZERO; m2 * k2];
    for s in 0..nb {
        let vs = &a[(p + s) * n + q..(p + s) * n + n];
        let ws = &wp[s * ldw + (q - p)..(s + 1) * ldw];
        vw[s * m2..(s + 1) * m2].copy_from_slice(vs);
        vw[(nb + s) * m2..(nb + s + 1) * m2].copy_from_slice(ws);
        wv[s * m2..(s + 1) * m2].copy_from_slice(ws);
        wv[(nb + s) * m2..(nb + s + 1) * m2].copy_from_slice(vs);
    }
    let mut j0 = 0;
    while j0 < m2 {
        let jb = SYR2K_CHUNK.min(m2 - j0);
        let rows = m2 - j0;
        let off = (q + j0) * n + q + j0;
        S::gemm(Op::N, Op::C, rows, jb, k2, -1.0, &vw[j0..], m2, &wv[j0..], m2, 1.0, &mut a[off..], n);
        j0 += jb;
    }
    // keep the diagonal real
    for j in q..n {
        let p = j * n + j;
        a[p] = a[p].real_part();
    }
}

/// Householder tridiagonalization of the Hermitian matrix in the lower triangle of `a` (n x n, ld n).
/// Returns (d, e, tau); the reflectors stay below the subdiagonal of `a` (their unit entries are not kept).
fn hetrd<S: Scalar>(a: &mut [S], n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>, Vec<S>), EigError> {
    let mut d = vec![0.0; n];
    let mut e = vec![0.0; n.saturating_sub(1)];
    let mut tau = vec![S::ZERO; n.saturating_sub(1)];
    if n == 0 {
        return Ok((d, e, tau));
    }
    let mut i = 0;
    if n > NX {
        let mut wp = vec![S::ZERO; n * NB];
        while n - i > NX {
            if cancelled(cancel) {
                return Err(EigError::Cancelled);
            }
            let ldw = n - i;
            latrd(a, n, i, NB, &mut e, &mut tau, &mut d, &mut wp[..ldw * NB]);
            syr2k_lower(a, n, i, NB, &wp[..ldw * NB]);
            i += NB;
        }
    }
    hetd2(a, n, i, &mut d, &mut e, &mut tau, cancel)?;
    Ok((d, e, tau))
}

/// Z := Q Z, Q = H(0) H(1) ... H(n-2) from `hetrd` (dormtr/zunmtr, SIDE = 'L', TRANS = 'N'), blocked:
/// each block of nbq(n) reflectors is applied as I - Y T Yᴴ (dlarft forward columnwise + dlarfb). The Gram
/// matrix Yᴴ Y for T, Yᴴ Z, T (Yᴴ Z) and the update Z -= Y (T Yᴴ Z) are all GEMMs.
fn apply_q<S: Scalar>(a: &[S], n: usize, tau: &[S], z: &mut [S], ncols: usize, cancel: Cancel) -> Result<(), EigError> {
    let nq = n.saturating_sub(1);
    if nq == 0 || ncols == 0 {
        return Ok(());
    }
    let nb = nbq(n);
    let nblocks = nq.div_ceil(nb);
    let mut y = vec![S::ZERO; n * nb];
    let mut t = vec![S::ZERO; nb * nb];
    let mut g = vec![S::ZERO; nb * nb];
    let mut wk = vec![S::ZERO; nb * ncols];
    let mut wk2 = vec![S::ZERO; nb * ncols];
    for blk in (0..nblocks).rev() {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let i0 = blk * nb;
        let kb = nb.min(nq - i0);
        let m = n - i0 - 1;
        // Y: m x kb, row r <-> absolute row i0+1+r; column s is reflector i0+s
        let y = &mut y[..m * kb];
        for s in 0..kb {
            let col = &mut y[s * m..(s + 1) * m];
            col[..s].iter_mut().for_each(|x| *x = S::ZERO);
            col[s] = S::ONE;
            let src = (i0 + s) * n + i0 + s + 2;
            col[s + 1..].copy_from_slice(&a[src..(i0 + s) * n + n]);
        }
        // T (kb x kb upper triangular) from G = Yᴴ Y
        let g = &mut g[..kb * kb];
        S::gemm(Op::C, Op::N, kb, kb, m, 1.0, y, m, y, m, 0.0, g, kb);
        let t = &mut t[..kb * kb];
        t.iter_mut().for_each(|x| *x = S::ZERO);
        for s in 0..kb {
            let ts = tau[i0 + s];
            if ts == S::ZERO {
                continue;
            }
            for r in 0..s {
                t[r + s * kb] = -(ts * g[r + s * kb]);
            }
            // T[0..s, s] = T[0..s, 0..s] T[0..s, s] (top-down in place)
            for r in 0..s {
                let mut acc = S::ZERO;
                for q in r..s {
                    acc += t[r + q * kb] * t[q + s * kb];
                }
                t[r + s * kb] = acc;
            }
            t[s + s * kb] = ts;
        }
        // W = Yᴴ Z[i0+1.., :], W2 = T W, Z[i0+1.., :] -= Y W2
        let wk = &mut wk[..kb * ncols];
        let wk2 = &mut wk2[..kb * ncols];
        S::gemm(Op::C, Op::N, kb, ncols, m, 1.0, y, m, &z[i0 + 1..], n, 0.0, wk, kb);
        S::gemm(Op::N, Op::N, kb, ncols, kb, 1.0, t, kb, wk, kb, 0.0, wk2, kb);
        S::gemm(Op::N, Op::N, m, ncols, kb, -1.0, y, m, wk2, kb, 1.0, &mut z[i0 + 1..], n);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------------------------------------------

/// 2^k for k in the normal exponent range (clamped to it)
fn pow2(k: i32) -> f64 {
    let k = k.clamp(-1022, 1023);
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// The power of two σ that brings anrm into [√safmin/ulp, ulp/√safmin] = [2^-459, 2^459] (1 if it is
/// already inside or anrm = 0).
fn scale_factor(anrm: f64) -> f64 {
    let rmin = SAFMIN.sqrt() / ULP;
    let rmax = 1.0 / rmin;
    if anrm == 0.0 || (anrm >= rmin && anrm <= rmax) {
        return 1.0;
    }
    let e = exponent(anrm);
    let target = if anrm < rmin { -459 } else { 458 };
    let mut sigma = pow2(target - e);
    // anrm * sigma lies in [2^-459, 2^-458) or [2^458, 2^459); a bounded guard all the same
    for _ in 0..4 {
        if anrm < rmin && anrm * sigma < rmin {
            sigma *= 2.0;
        } else if anrm > rmax && anrm * sigma > rmax {
            sigma *= 0.5;
        }
    }
    sigma
}

/// e with 2^e <= x < 2^(e+1), for finite x > 0 (subnormals included), from the bits.
fn exponent(x: f64) -> i32 {
    let bits = x.to_bits();
    let ex = ((bits >> 52) & 0x7ff) as i32;
    if ex == 0 {
        let mant = bits & ((1u64 << 52) - 1);
        -1074 + (63 - mant.leading_zeros() as i32)
    } else {
        ex - 1023
    }
}

/// The common back end: `a` holds the (scaled) Hermitian matrix in its lower triangle.
fn solve<S: Scalar>(mut a: Vec<S>, n: usize, want_v: bool, sigma: f64, cancel: Cancel) -> Result<(Vec<f64>, Option<Vec<S>>), EigError> {
    let (mut d, mut e, tau) = hetrd(&mut a, n, cancel)?;
    let v = if want_v {
        let zr = stedc(&mut d, &mut e, cancel)?;
        let mut z: Vec<S> = zr.into_iter().map(S::from_re).collect();
        apply_q(&a, n, &tau, &mut z, n, cancel)?;
        Some(z)
    } else {
        // eigenvalues alone: the implicit QL/QR with rotations (dsteqr without Z), not dsyevd's root-free dsterf,
        // which works with the squares e_i^2: they underflow for |e_i| below 1e-154 (1e-161 squared keeps a few
        // bits), and with zero diagonals that rounding is not small relative to anything (3.1623 returned for 3).
        // See SPEC.md, deviation D4.
        steqr(&mut d, &mut e, None, cancel)?;
        None
    };
    if sigma != 1.0 {
        let inv = 1.0 / sigma;
        d.iter_mut().for_each(|x| *x *= inv);
    }
    Ok((d, v))
}

/// Eigenvalues (ascending) and optionally orthonormal eigenvectors of the real symmetric n x n matrix `a`
/// (column-major, ld = n), of which only the `uplo` triangle is read (dsyevd).
pub fn eigh(a: &[f64], n: usize, uplo: Uplo, want_v: bool, cancel: Cancel) -> Result<Eigh, EigError> {
    let nn = check_square(n, a.len())?;
    if n == 0 {
        return Ok(Eigh { w: Vec::new(), v: if want_v { Some(Vec::new()) } else { None } });
    }
    let mut w = vec![0.0f64; nn];
    let mut anrm = 0.0f64;
    for j in 0..n {
        for i in j..n {
            let x = match uplo {
                Uplo::Lower => a[i + j * n],
                Uplo::Upper => a[j + i * n],
            };
            if !x.is_finite() {
                return Err(EigError::NonFinite);
            }
            anrm = anrm.max(x.abs());
            w[i + j * n] = x;
        }
    }
    let sigma = scale_factor(anrm);
    if sigma != 1.0 {
        for j in 0..n {
            w[j * n + j..(j + 1) * n].iter_mut().for_each(|x| *x *= sigma);
        }
    }
    let (w, v) = solve(w, n, want_v, sigma, cancel)?;
    finite_out(&w)?;
    finite_out(v.as_deref().unwrap_or(&[]))?;
    Ok(Eigh { w, v })
}

/// Eigenvalues (real, ascending) and optionally unitary eigenvectors of the Hermitian n x n matrix `a`
/// (column-major, ld = n), of which only the `uplo` triangle is read; the imaginary parts of the diagonal
/// are ignored (zheevd).
pub fn zeigh(a: &[C64], n: usize, uplo: Uplo, want_v: bool, cancel: Cancel) -> Result<ZEigh, EigError> {
    let nn = check_square(n, a.len())?;
    if n == 0 {
        return Ok(ZEigh { w: Vec::new(), v: if want_v { Some(Vec::new()) } else { None } });
    }
    let mut w = vec![C64::ZERO; nn];
    let mut anrm = 0.0f64;
    for j in 0..n {
        for i in j..n {
            let x = if i == j {
                // the diagonal's imaginary part is not read at all (zheevd, and so NumPy and SciPy, take it as 0):
                // a NaN or Inf there is ignored too (SPEC.md §1)
                C64::new(a[i + j * n].re, 0.0)
            } else {
                match uplo {
                    Uplo::Lower => a[i + j * n],
                    Uplo::Upper => a[j + i * n].conj(),
                }
            };
            if !x.is_finite() {
                return Err(EigError::NonFinite);
            }
            anrm = anrm.max(x.abs());
            w[i + j * n] = x;
        }
    }
    if !anrm.is_finite() {
        // |re + i im| overflowed: scale by the largest component instead
        anrm = f64::MAX;
    }
    let sigma = scale_factor(anrm);
    if sigma != 1.0 {
        for j in 0..n {
            w[j * n + j..(j + 1) * n].iter_mut().for_each(|x| *x = x.scale(sigma));
        }
    }
    let (w, v) = solve(w, n, want_v, sigma, cancel)?;
    finite_out(&w)?;
    finite_out_c(v.as_deref().unwrap_or(&[]))?;
    Ok(ZEigh { w, v })
}

/// Phase entry points for the profiling examples (feature `prof`; not part of the API).
#[cfg(feature = "prof")]
pub mod internals {
    use super::*;
    use crate::types::never;
    /// tridiagonalize the lower triangle of a (n x n) in place; returns (d, e, tau)
    pub fn tridiagonalize(a: &mut [f64], n: usize) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        hetrd(a, n, &never).unwrap_or_default()
    }
    /// Z := Q Z
    pub fn apply(a: &[f64], n: usize, tau: &[f64], z: &mut [f64]) {
        let _ = apply_q(a, n, tau, z, n, &never);
    }
    pub fn tridiagonalize_c(a: &mut [C64], n: usize) -> (Vec<f64>, Vec<f64>, Vec<C64>) {
        hetrd(a, n, &never).unwrap_or_default()
    }
    pub fn apply_c(a: &[C64], n: usize, tau: &[C64], z: &mut [C64]) {
        let _ = apply_q(a, n, tau, z, n, &never);
    }
    pub fn hemv_c(a: &[C64], n: usize, x: &[C64], y: &mut [C64]) {
        hemv_lower_c64(a, n, 0, n, x, y)
    }
    pub fn zgemm_nc(m: usize, n: usize, k: usize, a: &[C64], b: &[C64], c: &mut [C64]) {
        C64::gemm(Op::N, Op::C, m, n, k, -1.0, a, m, b, n, 1.0, c, m)
    }
    pub fn symv(a: &[f64], n: usize, x: &[f64], y: &mut [f64]) {
        symv_lower_f64(a, n, 0, n, x, y)
    }
    pub fn dc(d: &mut [f64], e: &mut [f64]) -> Vec<f64> {
        stedc(d, e, &never).unwrap_or_default()
    }
}
