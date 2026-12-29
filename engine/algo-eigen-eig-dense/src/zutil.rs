//! Complex level-1/3 helpers: scaled 2-norm, Householder generation (zlarfg semantics), complex GEMM on
//! top of the real `blas::gemm` (4 real products on split real/imaginary parts) and power-of-2 scaling.

use crate::blas;
use crate::types::C64;

/// Relative precision eps*base (dlamch 'P') = 2^-52.
pub(crate) const ULP: f64 = f64::EPSILON;
/// Safe minimum (dlamch 'S') = 2^-1022.
pub(crate) const SAFMIN: f64 = f64::MIN_POSITIVE;
/// Unit roundoff (dlamch 'E') = 2^-53.
pub(crate) const EPS: f64 = f64::EPSILON * 0.5;

pub(crate) const ZERO: C64 = C64::ZERO;
pub(crate) const ONE: C64 = C64::ONE;

#[inline]
pub(crate) fn cabs1(z: C64) -> f64 {
    z.re.abs() + z.im.abs()
}

/// The 2-norm of a complex vector without undue overflow or underflow: plain sum of squares when it stays in range,
/// else the scale/ssq loop of the reference BLAS dznrm2.f (LAPACK 3.7.1), see PROVENANCE.md.
pub(crate) fn nrm2(x: &[C64]) -> f64 {
    let mut s = 0.0f64;
    for z in x {
        s += z.re * z.re + z.im * z.im;
    }
    if s.is_finite() && s > 1e-280 && s < 1e280 {
        return s.sqrt();
    }
    let mut scale = 0.0f64;
    let mut ssq = 1.0f64;
    for z in x {
        for v in [z.re, z.im] {
            if v != 0.0 {
                let a = v.abs();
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

/// sqrt(x^2 + y^2 + z^2) without undue overflow.
pub(crate) fn lapy3(x: f64, y: f64, z: f64) -> f64 {
    let (xa, ya, za) = (x.abs(), y.abs(), z.abs());
    let w = xa.max(ya).max(za);
    if w == 0.0 || !w.is_finite() {
        return xa + ya + za;
    }
    w * ((xa / w).powi(2) + (ya / w).powi(2) + (za / w).powi(2)).sqrt()
}

#[inline]
fn sign(a: f64, b: f64) -> f64 {
    if b >= 0.0 {
        a.abs()
    } else {
        -a.abs()
    }
}

/// Elementary reflector (zlarfg semantics): finds H = I - tau v v^H, v = [1; x'], with
/// H^H [alpha; x] = [beta; 0] and beta real. Overwrites `x` with x' and returns (beta, tau).
/// If x = 0 and alpha is real, tau = 0 (H = I) and beta = alpha.
pub(crate) fn larfg(alpha: C64, x: &mut [C64]) -> (C64, C64) {
    let mut xnorm = nrm2(x);
    let mut alphr = alpha.re;
    let mut alphi = alpha.im;
    if xnorm == 0.0 && alphi == 0.0 {
        return (alpha, C64::ZERO);
    }
    let mut beta = -sign(lapy3(alphr, alphi, xnorm), alphr);
    let safmin = SAFMIN / EPS;
    let rsafmn = 1.0 / safmin;
    let mut knt = 0;
    if beta.abs() < safmin {
        loop {
            knt += 1;
            for v in x.iter_mut() {
                *v = v.scale(rsafmn);
            }
            beta *= rsafmn;
            alphi *= rsafmn;
            alphr *= rsafmn;
            if beta.abs() >= safmin || knt >= 20 {
                break;
            }
        }
        xnorm = nrm2(x);
        beta = -sign(lapy3(alphr, alphi, xnorm), alphr);
    }
    let tau = C64::new((beta - alphr) / beta, -alphi / beta);
    let s = C64::ONE.div(C64::new(alphr - beta, alphi));
    for v in x.iter_mut() {
        *v = *v * s;
    }
    for _ in 0..knt {
        beta *= safmin;
    }
    (C64::new(beta, 0.0), tau)
}

/// The operation applied to a GEMM operand.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Op {
    /// as is
    N,
    /// conjugate transpose
    C,
}

fn fits(len: usize, rows: usize, cols: usize, ld: usize) -> bool {
    if rows == 0 || cols == 0 {
        return true;
    }
    ld >= rows && (cols - 1).checked_mul(ld).and_then(|x| x.checked_add(rows)).is_some_and(|s| s <= len)
}

/// Copies op(A) (m x k) into split real and imaginary parts (column-major, ld m).
fn pack(op: Op, m: usize, k: usize, a: &[C64], lda: usize, re: &mut [f64], im: &mut [f64]) {
    match op {
        Op::N => {
            for p in 0..k {
                let src = &a[p * lda..p * lda + m];
                let (r, i) = (&mut re[p * m..p * m + m], &mut im[p * m..p * m + m]);
                for ((x, y), z) in r.iter_mut().zip(i.iter_mut()).zip(src) {
                    *x = z.re;
                    *y = z.im;
                }
            }
        }
        Op::C => {
            for i in 0..m {
                let src = &a[i * lda..i * lda + k];
                for (p, z) in src.iter().enumerate() {
                    re[i + p * m] = z.re;
                    im[i + p * m] = -z.im;
                }
            }
        }
    }
}

/// C (m x n, ldc) := alpha op(A) op(B) + beta C, op(A) m x k, op(B) k x n. Out-of-range views make this
/// return without writing (callers guarantee the views).
#[allow(clippy::too_many_arguments)]
pub(crate) fn zgemm(
    opa: Op,
    opb: Op,
    m: usize,
    n: usize,
    k: usize,
    alpha: C64,
    a: &[C64],
    lda: usize,
    b: &[C64],
    ldb: usize,
    beta: C64,
    c: &mut [C64],
    ldc: usize,
) {
    if m == 0 || n == 0 {
        return;
    }
    let (ar, ac) = if opa == Op::N { (m, k) } else { (k, m) };
    let (br, bc) = if opb == Op::N { (k, n) } else { (n, k) };
    if !fits(a.len(), ar, ac, lda) || !fits(b.len(), br, bc, ldb) || !fits(c.len(), m, n, ldc) {
        return;
    }
    if beta != C64::ONE {
        for j in 0..n {
            for x in c[j * ldc..j * ldc + m].iter_mut() {
                *x = if beta == C64::ZERO { C64::ZERO } else { *x * beta };
            }
        }
    }
    if k == 0 || alpha == C64::ZERO {
        return;
    }
    let work = m.saturating_mul(n).saturating_mul(k);
    if work >= 32 * 32 * 32 && m >= 16 && n >= 16 && k >= 8 {
        // split into real/imaginary parts: P = op(A) op(B) by 4 real products
        let mut are = vec![0.0; m * k];
        let mut aim = vec![0.0; m * k];
        let mut bre = vec![0.0; k * n];
        let mut bim = vec![0.0; k * n];
        pack(opa, m, k, a, lda, &mut are, &mut aim);
        pack(opb, k, n, b, ldb, &mut bre, &mut bim);
        let mut pre = vec![0.0; m * n];
        let mut pim = vec![0.0; m * n];
        blas::gemm(false, false, m, n, k, 1.0, &are, m, &bre, k, 0.0, &mut pre, m);
        blas::gemm(false, false, m, n, k, -1.0, &aim, m, &bim, k, 1.0, &mut pre, m);
        blas::gemm(false, false, m, n, k, 1.0, &are, m, &bim, k, 0.0, &mut pim, m);
        blas::gemm(false, false, m, n, k, 1.0, &aim, m, &bre, k, 1.0, &mut pim, m);
        for j in 0..n {
            let cc = &mut c[j * ldc..j * ldc + m];
            let (pr, pi) = (&pre[j * m..j * m + m], &pim[j * m..j * m + m]);
            if alpha == C64::ONE {
                for ((x, &r), &i) in cc.iter_mut().zip(pr).zip(pi) {
                    x.re += r;
                    x.im += i;
                }
            } else if alpha == C64::new(-1.0, 0.0) {
                for ((x, &r), &i) in cc.iter_mut().zip(pr).zip(pi) {
                    x.re -= r;
                    x.im -= i;
                }
            } else {
                for ((x, &r), &i) in cc.iter_mut().zip(pr).zip(pi) {
                    *x += alpha * C64::new(r, i);
                }
            }
        }
        return;
    }
    let bget = |p: usize, j: usize| -> C64 {
        match opb {
            Op::N => b[p + j * ldb],
            Op::C => b[j + p * ldb].conj(),
        }
    };
    match opa {
        Op::N => {
            for j in 0..n {
                for p in 0..k {
                    let s = alpha * bget(p, j);
                    if s != C64::ZERO {
                        let acol = &a[p * lda..p * lda + m];
                        let cc = &mut c[j * ldc..j * ldc + m];
                        for (x, &y) in cc.iter_mut().zip(acol) {
                            *x += s * y;
                        }
                    }
                }
            }
        }
        Op::C => {
            for j in 0..n {
                for i in 0..m {
                    let acol = &a[i * lda..i * lda + k];
                    let mut s = C64::ZERO;
                    for (p, y) in acol.iter().enumerate() {
                        s += y.conj() * bget(p, j);
                    }
                    c[i + j * ldc] += alpha * s;
                }
            }
        }
    }
}

/// Scales `x` by s.
#[inline]
pub(crate) fn scal(x: &mut [C64], s: C64) {
    for v in x.iter_mut() {
        *v = *v * s;
    }
}

/// The power of 2 that brings max|a_ij| = anrm into [smlnum, bignum] (zgeev's range, smlnum =
/// sqrt(safmin)/ulp), or None when no scaling is needed.
pub(crate) fn range_scale(anrm: f64) -> Option<f64> {
    let smlnum = SAFMIN.sqrt() / ULP;
    let bignum = 1.0 / smlnum;
    let target = if anrm > 0.0 && anrm < smlnum {
        smlnum
    } else if anrm > bignum {
        bignum
    } else {
        return None;
    };
    // f = 2^e with anrm * f in [smlnum, bignum]
    let mut e = (target / anrm).log2().round() as i32;
    for _ in 0..4 {
        let f = 2f64.powi(e);
        let v = anrm * f;
        if v < smlnum {
            e += 1;
        } else if v > bignum {
            e -= 1;
        } else {
            return Some(f);
        }
    }
    Some(2f64.powi(e))
}

/// max over the entries of max(|re|, |im|): within a factor √2 of zlange 'M', and finite for every finite
/// matrix (|z| itself overflows for components near f64::MAX, and an infinite norm would scale A to 0)
pub(crate) fn max_abs(a: &[C64]) -> f64 {
    a.iter().fold(0.0f64, |m, z| m.max(z.re.abs()).max(z.im.abs()))
}
