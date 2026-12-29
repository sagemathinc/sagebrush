//! Eigenvectors of an upper triangular T (ztrevc3 style): back substitution with the diagonal perturbed to
//! at least smin = max(ulp |t_kk|, safmin n / ulp), each solve scaled against overflow in the manner of
//! zlatrs' careful path. The vectors are then back-transformed by Z with GEMM (triangular blocks).

use crate::types::{cancelled, Cancel, EigError, C64};
use crate::zutil::{cabs1, nrm2, zgemm, Op, ONE, SAFMIN, ULP, ZERO};

/// zlatrs' overflow threshold for abs1 values (safmin/ulp inverted).
const fn bignum() -> f64 {
    1.0 / (f64::MIN_POSITIVE / f64::EPSILON)
}

#[inline]
fn shifted(tkk: C64, lam: C64, smin: f64) -> C64 {
    let d = tkk - lam;
    if cabs1(d) < smin {
        C64::new(smin, 0.0)
    } else {
        d
    }
}

fn scal_real(x: &mut [C64], s: f64) {
    for v in x.iter_mut() {
        *v = v.scale(s);
    }
}

/// Multiplies x by the power of 2 that brings its largest component (max of |re|, |im|) into [1, 2).
pub(crate) fn pow2_to_one(x: &mut [C64]) {
    let m = x.iter().fold(0.0f64, |m, z| m.max(z.re.abs()).max(z.im.abs()));
    if m > 0.0 && m.is_finite() {
        let e = crate::types::exponent(m);
        if e != 0 {
            x.iter_mut().for_each(|z| *z = C64::new(crate::types::ldexp(z.re, -e), crate::types::ldexp(z.im, -e)));
        }
    }
}

fn max_abs1(x: &[C64]) -> f64 {
    x.iter().fold(0.0f64, |m, z| m.max(cabs1(*z)))
}

/// Solves (T(0..k,0..k) - lam I) x = s b in place, returns s in (0, 1]. cnorm[j] = sum_{i<j} |T(i,j)|_1.
fn solve_upper(t: &[C64], n: usize, k: usize, lam: C64, smin: f64, cnorm: &[f64], x: &mut [C64]) -> f64 {
    let big = bignum();
    let mut scale = 1.0f64;
    let x = &mut x[..k];
    // xbound >= max_i |x_i|_1 over the unsolved part
    let mut xbound = max_abs1(x);
    for j in (0..k).rev() {
        let d = shifted(t[j + j * n], lam, smin);
        let tjj = cabs1(d);
        let xj = cabs1(x[j]);
        if tjj < 1.0 && xj > tjj * big {
            let rec = 1.0 / xj;
            scal_real(x, rec);
            scale *= rec;
            xbound *= rec;
        }
        x[j] = x[j].div(d);
        let mut xj = cabs1(x[j]);
        if j == 0 {
            break;
        }
        let cn = cnorm[j];
        let threat = |xj: f64, xb: f64| if xj > 1.0 { cn > (big - xb) / xj } else { xj * cn > big - xb };
        if threat(xj, xbound) {
            // tighten the bound before deciding to scale
            xbound = max_abs1(&x[..j]);
            if threat(xj, xbound) {
                let rec = rescale(xj * cn, xbound, xj, cn, big);
                scal_real(x, rec);
                scale *= rec;
                xj *= rec;
                xbound *= rec;
            }
        }
        let xjv = x[j];
        let col = &t[j * n..j * n + j];
        for (xi, &tij) in x[..j].iter_mut().zip(col) {
            *xi -= xjv * tij;
        }
        xbound += xj * cn;
    }
    scale
}

/// Solves (T(k0..k1, k0..k1) - lam I)^H x = s b in place (forward), returns s in (0, 1].
/// cnorm[j] = sum_{k0<=i<j} |T(i,j)|_1 (we pass the full column sums, an upper bound).
#[allow(clippy::too_many_arguments)]
fn solve_upper_ct(t: &[C64], n: usize, k0: usize, k1: usize, lam: C64, smin: f64, cnorm: &[f64], x: &mut [C64]) -> f64 {
    let big = bignum();
    let mut scale = 1.0f64;
    let m = k1 - k0;
    let x = &mut x[..m];
    let mut xmax = 0.0f64; // max over solved entries
    for jj in 0..m {
        let j = k0 + jj;
        let cn = cnorm[j];
        let xj = cabs1(x[jj]);
        // the dot product is bounded by cn * xmax; keep xj + cn * xmax below big
        let threat = if xmax > 1.0 { cn > (big - xj) / xmax } else { cn * xmax > big - xj };
        if threat {
            let rec = rescale(cn * xmax, xj, xmax, cn, big);
            scal_real(x, rec);
            scale *= rec;
            xmax *= rec;
        }
        let mut s = ZERO;
        let col = &t[j * n + k0..j * n + j];
        for (&tij, &xi) in col.iter().zip(x[..jj].iter()) {
            s += tij.conj() * xi;
        }
        x[jj] -= s;
        let d = shifted(t[j + j * n], lam, smin).conj();
        let tjj = cabs1(d);
        let xj = cabs1(x[jj]);
        if tjj < 1.0 && xj > tjj * big {
            let rec = 1.0 / xj;
            scal_real(x, rec);
            scale *= rec;
            xmax *= rec;
        }
        x[jj] = x[jj].div(d);
        xmax = xmax.max(cabs1(x[jj]));
    }
    scale
}

/// The factor (<= 1) that brings prod + other (prod = p1 * p2, possibly overflowing) down to about big / 2.
fn rescale(prod: f64, other: f64, p1: f64, p2: f64, big: f64) -> f64 {
    let denom = prod + other;
    let rec = if denom.is_finite() && denom > 0.0 {
        0.5 * big / denom
    } else {
        ((0.25 * big / p1.max(1.0)) / p2.max(1.0)).min(0.25 * big / other.max(1.0))
    };
    rec.min(1.0)
}

fn col_norms(t: &[C64], n: usize) -> Vec<f64> {
    (0..n).map(|j| t[j * n..j * n + j].iter().map(|z| cabs1(*z)).sum()).collect()
}

/// Right eigenvectors of T as columns of an upper triangular X (n x n), each scaled to max |.|_1 = 1.
pub(crate) fn right_vectors(t: &[C64], n: usize, cancel: Cancel) -> Result<Vec<C64>, EigError> {
    let mut xm = vec![ZERO; n * n];
    let cnorm = col_norms(t, n);
    let smlnum = SAFMIN * (n as f64 / ULP);
    let mut x = vec![ZERO; n];
    for ki in (0..n).rev() {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let lam = t[ki + ki * n];
        let smin = (ULP * cabs1(lam)).max(smlnum);
        for (k, xv) in x[..ki].iter_mut().enumerate() {
            *xv = -t[k + ki * n];
        }
        let s = if ki > 0 { solve_upper(t, n, ki, lam, smin, &cnorm, &mut x) } else { 1.0 };
        let col = &mut xm[ki * n..ki * n + ki + 1];
        col[..ki].copy_from_slice(&x[..ki]);
        col[ki] = C64::new(s, 0.0);
        // to max component in [1, 2) by a power of 2 (1/emax overflowed for a subnormal emax)
        pow2_to_one(col);
    }
    Ok(xm)
}

/// Left eigenvectors of T (y^H T = lam y^H) as columns of a lower triangular Y, each scaled to max 1.
pub(crate) fn left_vectors(t: &[C64], n: usize, cancel: Cancel) -> Result<Vec<C64>, EigError> {
    let mut ym = vec![ZERO; n * n];
    let cnorm = col_norms(t, n);
    let smlnum = SAFMIN * (n as f64 / ULP);
    let mut x = vec![ZERO; n];
    for ki in 0..n {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let lam = t[ki + ki * n];
        let smin = (ULP * cabs1(lam)).max(smlnum);
        let m = n - ki - 1;
        for (k, xv) in x[..m].iter_mut().enumerate() {
            let c = ki + 1 + k;
            *xv = -t[ki + c * n].conj();
        }
        let s = if m > 0 { solve_upper_ct(t, n, ki + 1, n, lam, smin, &cnorm, &mut x) } else { 1.0 };
        let col = &mut ym[ki * n + ki..ki * n + n];
        col[0] = C64::new(s, 0.0);
        col[1..].copy_from_slice(&x[..m]);
        // to max component in [1, 2) by a power of 2 (1/emax overflowed for a subnormal emax)
        pow2_to_one(col);
    }
    Ok(ym)
}

const BT: usize = 64;

/// V = Z X with X upper triangular (right vectors) or lower triangular (left), by blocks of columns.
pub(crate) fn back_transform(z: &[C64], x: &[C64], n: usize, upper: bool, cancel: Cancel) -> Result<Vec<C64>, EigError> {
    let mut v = vec![ZERO; n * n];
    let mut j0 = 0;
    while j0 < n {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let j1 = (j0 + BT).min(n);
        let nc = j1 - j0;
        if upper {
            // V(:, j0..j1) = Z(:, 0..j1) X(0..j1, j0..j1)
            zgemm(Op::N, Op::N, n, nc, j1, ONE, z, n, &x[j0 * n..], n, ZERO, &mut v[j0 * n..], n);
        } else {
            // V(:, j0..j1) = Z(:, j0..n) X(j0..n, j0..j1)
            zgemm(Op::N, Op::N, n, nc, n - j0, ONE, &z[j0 * n..], n, &x[j0 * n + j0..], n, ZERO, &mut v[j0 * n..], n);
        }
        j0 = j1;
    }
    Ok(v)
}

/// zgeev's normalization: unit 2-norm, then the component of largest re^2+im^2 (first on ties) is made
/// real and positive.
pub(crate) fn normalize_columns(v: &mut [C64], n: usize) {
    for j in 0..n {
        let col = &mut v[j * n..j * n + n];
        let nr = nrm2(col);
        if nr > 0.0 && nr.is_finite() {
            col.iter_mut().for_each(|z| *z = z.unscale(nr));
        }
        let mut k = 0;
        let mut best = -1.0f64;
        for (i, z) in col.iter().enumerate() {
            let m = z.re * z.re + z.im * z.im;
            if m > best {
                best = m;
                k = i;
            }
        }
        if best > 0.0 {
            let tmp = col[k].unit().conj();
            for x in col.iter_mut() {
                *x = *x * tmp;
            }
            col[k] = C64::new(col[k].re, 0.0);
        }
    }
}
