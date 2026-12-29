//! Symmetric tridiagonal eigensolvers.
//!
//! - [`sterf`]: eigenvalues only, Pal–Walker–Kahan root-free QL/QR (LAPACK dsterf).
//! - [`steqr`]: eigenvalues and vectors by implicit QL/QR with Wilkinson shifts (dsteqr); used for
//!   small matrices and the leaves of divide and conquer.
//! - [`stedc`]: divide and conquer (Cuppen 1981; Gu and Eisenstat 1995; LAPACK dstedc/dlaed0–dlaed6):
//!   rank-one tearing, deflation of small z-components and of close poles by Givens rotations, the secular
//!   equation solved as dlaed4 (Li 1993, the "middle way" with the fixed-weight two- and three-pole
//!   rational models), z recomputed by Löwner's formula so that the vectors are orthogonal to working
//!   accuracy, and the eigenvector update done by two GEMMs that skip the structural zero blocks.
//!
//! Deviation from LAPACK (safeguard, ours): after STALL = 8 QL/QR sweeps without a deflation, steqr and
//! sterf also accept the normwise test |e_m| <= eps ||T_block|| (backward stable). LAPACK's purely
//! relative test can stall when a zero diagonal meets a huge off-diagonal (the sweep underflows to the
//! identity); found by the adversarial test. dlaed4 is followed by a bracketed bisection safeguard that
//! has never been entered in the tests (instrumented counter).
//!
//! Sources: LAPACK 3.12.0 (BSD) dsterf.f, dsteqr.f, dstedc.f, dlaed0.f, dlaed1.f, dlaed2.f, dlaed3.f,
//! dlaed4.f, dlaed5.f, dlaed6.f, dlaev2.f, dlasr.f (rotation order only); Cuppen, Numer. Math. 36 (1981);
//! Gu and Eisenstat, SIMAX 16 (1995) §3–4 (Löwner recomputation of z); R.-C. Li, "Solving secular
//! equations stably and efficiently" (LAPACK Working Note 89, 1993); Golub and Van Loan 4th ed. §8.3
//! (implicit symmetric QR), §8.4.4 (divide and conquer).
//!
//! Every routine here assumes finite input (the public entry checks it) and reports failure as an
//! [`EigError`] value; nothing panics. Index arithmetic is bounded by the slice lengths set up by the callers.

use crate::blas::{gemm, nrm2, EPS, SAFMIN};
use crate::types::{cancelled, finite_out, Cancel, EigError, MAX_N};

/// LAPACK's MAXIT for dsteqr/dsterf (30 sweeps per eigenvalue on average).
const MAXIT: usize = 30;
/// Sweeps without a deflation after which the normwise test |e_m| <= eps ||T_block|| is accepted too
/// (our safeguard; LAPACK's purely relative test can stall when a zero diagonal meets a huge
/// off-diagonal, the sweep then underflowing to the identity).
const STALL: usize = 8;
/// Largest subproblem solved by QL/QR inside divide and conquer (ILAENV(9) = 25).
pub(crate) const SMLSIZ: usize = 25;

/// Fortran SIGN(a, b): |a| with the sign of b (b = -0.0 counts as nonnegative).
#[inline]
fn sign(a: f64, b: f64) -> f64 {
    if b >= 0.0 {
        a.abs()
    } else {
        -a.abs()
    }
}

/// Plane rotation (c, s, r) with [c s; -s c] [f; g] = [r; 0] (LAPACK >= 3.10 dlartg conventions:
/// r has the sign of f, c >= 0).
#[inline]
pub(crate) fn lartg(f: f64, g: f64) -> (f64, f64, f64) {
    if g == 0.0 {
        (1.0, 0.0, f)
    } else if f == 0.0 {
        (0.0, sign(1.0, g), g.abs())
    } else {
        // f and g scaled by a power of 2 to max in [1, 2) first (as dlartg 3.10 scales by u outside
        // [sqrt(safmin), sqrt(safmax/2)]): the hypot of subnormal numbers is rounded to the subnormal grid,
        // relative error up to 2^-1074/|d|, which made c^2 + s^2 differ from 1 by 1e-3 and the eigenvectors of
        // the QL iteration lose orthogonality
        let e = crate::types::exponent(f.abs().max(g.abs()));
        let (f1, g1) = (crate::types::ldexp(f, -e), crate::types::ldexp(g, -e));
        let d = f1.hypot(g1);
        let r = sign(d, f1);
        (f1.abs() / d, g1 / r, crate::types::ldexp(r, e))
    }
}

/// Eigen-decomposition of the symmetric 2x2 [[a, b], [b, c]] (dlaev2): rt1 has the larger absolute value,
/// (cs1, sn1) is the unit eigenvector of rt1.
pub(crate) fn laev2(a: f64, b: f64, c: f64) -> (f64, f64, f64, f64) {
    let sm = a + c;
    let df = a - c;
    let adf = df.abs();
    let tb = b + b;
    let ab = tb.abs();
    let (acmx, acmn) = if a.abs() > c.abs() { (a, c) } else { (c, a) };
    let rt = if adf > ab {
        adf * (1.0 + (ab / adf) * (ab / adf)).sqrt()
    } else if adf < ab {
        ab * (1.0 + (adf / ab) * (adf / ab)).sqrt()
    } else {
        ab * std::f64::consts::SQRT_2
    };
    let (rt1, rt2, sgn1) = if sm < 0.0 {
        let rt1 = 0.5 * (sm - rt);
        (rt1, (acmx / rt1) * acmn - (b / rt1) * b, -1)
    } else if sm > 0.0 {
        let rt1 = 0.5 * (sm + rt);
        (rt1, (acmx / rt1) * acmn - (b / rt1) * b, 1)
    } else {
        (0.5 * rt, -0.5 * rt, 1)
    };
    let (cs, sgn2) = if df >= 0.0 { (df + rt, 1) } else { (df - rt, -1) };
    let (mut cs1, mut sn1);
    if cs.abs() > ab {
        let ct = -tb / cs;
        sn1 = 1.0 / (1.0 + ct * ct).sqrt();
        cs1 = ct * sn1;
    } else if ab == 0.0 {
        cs1 = 1.0;
        sn1 = 0.0;
    } else {
        let tn = -cs / tb;
        cs1 = 1.0 / (1.0 + tn * tn).sqrt();
        sn1 = tn * cs1;
    }
    if sgn1 == sgn2 {
        let tn = cs1;
        cs1 = -sn1;
        sn1 = tn;
    }
    (rt1, rt2, cs1, sn1)
}

/// max(|d_i|, |e_i|) (dlanst 'M')
fn lanst_max(d: &[f64], e: &[f64]) -> f64 {
    d.iter().chain(e.iter()).fold(0.0f64, |m, &x| m.max(x.abs()))
}

/// A column-major view of `rows` x (number of eigenvalues) eigenvector columns with leading dimension `ld`.
/// The slice holds at least (cols-1)*ld + rows entries (callers construct it that way).
pub(crate) struct ZMat<'a> {
    pub z: &'a mut [f64],
    pub ld: usize,
    pub rows: usize,
}

impl ZMat<'_> {
    /// Columns (j, j+1) := (s*z_{j+1} + c*z_j, c*z_{j+1} - s*z_j) (dlasr 'R','V' on one pair).
    #[inline]
    fn rot_next(&mut self, j: usize, c: f64, s: f64) {
        if c == 1.0 && s == 0.0 {
            return;
        }
        let (ld, rows) = (self.ld, self.rows);
        let (lo, hi) = self.z.split_at_mut((j + 1) * ld);
        let zj = &mut lo[j * ld..j * ld + rows];
        let zk = &mut hi[..rows];
        for (x, y) in zj.iter_mut().zip(zk.iter_mut()) {
            let t = *y;
            *y = c * t - s * *x;
            *x = s * t + c * *x;
        }
    }
}

/// Sorts `d` ascending (stable) and permutes the matching columns of the view.
fn sort_with_vectors(d: &mut [f64], z: Option<&mut ZMat>) {
    let n = d.len();
    if d.windows(2).all(|w| w[0] <= w[1]) {
        return;
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| d[a].total_cmp(&d[b]));
    let dv: Vec<f64> = idx.iter().map(|&i| d[i]).collect();
    d.copy_from_slice(&dv);
    if let Some(zm) = z {
        let rows = zm.rows;
        let ld = zm.ld;
        let mut tmp = vec![0.0; rows * n];
        for (k, &i) in idx.iter().enumerate() {
            tmp[k * rows..(k + 1) * rows].copy_from_slice(&zm.z[i * ld..i * ld + rows]);
        }
        for k in 0..n {
            zm.z[k * ld..k * ld + rows].copy_from_slice(&tmp[k * rows..(k + 1) * rows]);
        }
    }
}

/// Multiplies x by cto/cfrom (the callers keep the ratio inside the normal range).
fn lascl(x: &mut [f64], cfrom: f64, cto: f64) {
    let r = cto / cfrom;
    x.iter_mut().for_each(|v| *v *= r);
}

/// Eigenvalues of the symmetric tridiagonal (d, e) by the root-free QL/QR of Pal, Walker and Kahan (dsterf).
/// `e.len() >= d.len() - 1`; it is destroyed. On success `d` holds the eigenvalues in ascending order.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn sterf(d: &mut [f64], e: &mut [f64], cancel: Cancel) -> Result<(), EigError> {
    let n = d.len();
    if n <= 1 {
        return Ok(());
    }
    let e = &mut e[..n - 1];
    let eps = EPS;
    let eps2 = eps * eps;
    let safmax = 1.0 / SAFMIN;
    let ssfmax = safmax.sqrt() / 3.0;
    let ssfmin = SAFMIN.sqrt() / eps2;
    let nmaxit = n * MAXIT;
    let mut jtot = 0usize;
    let mut l1 = 0usize;
    loop {
        if l1 >= n {
            break;
        }
        if l1 > 0 {
            e[l1 - 1] = 0.0;
        }
        let mut m = l1;
        while m < n - 1 {
            if e[m].abs() <= (d[m].abs().sqrt() * d[m + 1].abs().sqrt()) * eps {
                e[m] = 0.0;
                break;
            }
            m += 1;
        }
        let mut l = l1;
        let lsv = l;
        let mut lend = m;
        let lendsv = lend;
        l1 = m + 1;
        if lend == l {
            continue;
        }
        let anorm = lanst_max(&d[l..=lend], &e[l..lend]);
        if anorm == 0.0 {
            continue;
        }
        let mut iscale = 0;
        if anorm > ssfmax {
            iscale = 1;
            lascl(&mut d[l..=lend], anorm, ssfmax);
            lascl(&mut e[l..lend], anorm, ssfmax);
        } else if anorm < ssfmin {
            iscale = 2;
            lascl(&mut d[l..=lend], anorm, ssfmin);
            lascl(&mut e[l..lend], anorm, ssfmin);
        }
        // normwise deflation level (squared, scaled), used only after STALL sweeps without progress
        let abs2 = {
            let a = lanst_max(&d[l..=lend], &e[l..lend]);
            eps2 * a * a
        };
        let mut stall = 0usize;
        for x in e[l..lend].iter_mut() {
            *x *= *x;
        }
        if d[lend].abs() < d[l].abs() {
            lend = lsv;
            l = lendsv;
        }
        if lend >= l {
            // QL iteration
            'ql: loop {
                let mut m = l;
                while m < lend {
                    if e[m].abs() <= eps2 * (d[m] * d[m + 1]).abs() || (stall >= STALL && e[m] <= abs2) {
                        break;
                    }
                    m += 1;
                }
                if m < lend {
                    e[m] = 0.0;
                }
                let mut p = d[l];
                if m == l {
                    stall = 0;
                    d[l] = p;
                    l += 1;
                    if l <= lend {
                        continue 'ql;
                    }
                    break 'ql;
                }
                if m == l + 1 {
                    stall = 0;
                    let rte = e[l].sqrt();
                    let (rt1, rt2, _, _) = laev2(d[l], rte, d[l + 1]);
                    d[l] = rt1;
                    d[l + 1] = rt2;
                    e[l] = 0.0;
                    l += 2;
                    if l <= lend {
                        continue 'ql;
                    }
                    break 'ql;
                }
                if jtot == nmaxit {
                    break 'ql;
                }
                jtot += 1;
                stall += 1;
                if cancelled(cancel) {
                    return Err(EigError::Cancelled);
                }
                let rte = e[l].sqrt();
                let mut sigma = (d[l + 1] - p) / (2.0 * rte);
                let r = sigma.hypot(1.0);
                sigma = p - (rte / (sigma + sign(r, sigma)));
                let mut c = 1.0;
                let mut s = 0.0;
                let mut gamma = d[m] - sigma;
                p = gamma * gamma;
                for i in (l..m).rev() {
                    let bb = e[i];
                    let r = p + bb;
                    if i != m - 1 {
                        e[i + 1] = s * r;
                    }
                    let oldc = c;
                    c = p / r;
                    s = bb / r;
                    let oldgam = gamma;
                    let alpha = d[i];
                    gamma = c * (alpha - sigma) - s * oldgam;
                    d[i + 1] = oldgam + (alpha - gamma);
                    p = if c != 0.0 { (gamma * gamma) / c } else { oldc * bb };
                }
                e[l] = s * p;
                d[l] = sigma + gamma;
            }
        } else {
            // QR iteration
            'qr: loop {
                let mut m = l;
                while m > lend {
                    if e[m - 1].abs() <= eps2 * (d[m] * d[m - 1]).abs() || (stall >= STALL && e[m - 1] <= abs2) {
                        break;
                    }
                    m -= 1;
                }
                if m > lend {
                    e[m - 1] = 0.0;
                }
                let mut p = d[l];
                if m == l {
                    stall = 0;
                    d[l] = p;
                    if l > lend {
                        l -= 1;
                        continue 'qr;
                    }
                    break 'qr;
                }
                if m + 1 == l {
                    stall = 0;
                    let rte = e[l - 1].sqrt();
                    let (rt1, rt2, _, _) = laev2(d[l], rte, d[l - 1]);
                    d[l] = rt1;
                    d[l - 1] = rt2;
                    e[l - 1] = 0.0;
                    if l >= lend + 2 {
                        l -= 2;
                        continue 'qr;
                    }
                    break 'qr;
                }
                if jtot == nmaxit {
                    break 'qr;
                }
                jtot += 1;
                stall += 1;
                if cancelled(cancel) {
                    return Err(EigError::Cancelled);
                }
                let rte = e[l - 1].sqrt();
                let mut sigma = (d[l - 1] - p) / (2.0 * rte);
                let r = sigma.hypot(1.0);
                sigma = p - (rte / (sigma + sign(r, sigma)));
                let mut c = 1.0;
                let mut s = 0.0;
                let mut gamma = d[m] - sigma;
                p = gamma * gamma;
                for i in m..l {
                    let bb = e[i];
                    let r = p + bb;
                    if i != m {
                        e[i - 1] = s * r;
                    }
                    let oldc = c;
                    c = p / r;
                    s = bb / r;
                    let oldgam = gamma;
                    let alpha = d[i + 1];
                    gamma = c * (alpha - sigma) - s * oldgam;
                    d[i] = oldgam + (alpha - gamma);
                    p = if c != 0.0 { (gamma * gamma) / c } else { oldc * bb };
                }
                e[l - 1] = s * p;
                d[l] = sigma + gamma;
            }
        }
        if iscale == 1 {
            lascl(&mut d[lsv..=lendsv], ssfmax, anorm);
        } else if iscale == 2 {
            lascl(&mut d[lsv..=lendsv], ssfmin, anorm);
        }
        if jtot >= nmaxit {
            let info = e.iter().filter(|&&x| x != 0.0).count();
            if info > 0 {
                return Err(EigError::NoConvergence { index: info });
            }
        }
    }
    sort_with_vectors(d, None);
    Ok(())
}

/// Eigenvalues and (optionally) eigenvectors of the symmetric tridiagonal (d, e) by implicit QL/QR with
/// Wilkinson shifts (dsteqr). If `z` is given, its columns are post-multiplied by the rotations: pass the
/// identity to get the eigenvectors of T. On success `d` is ascending and the columns follow.
pub(crate) fn steqr(d: &mut [f64], e: &mut [f64], mut z: Option<ZMat>, cancel: Cancel) -> Result<(), EigError> {
    let n = d.len();
    if n <= 1 {
        return Ok(());
    }
    let e = &mut e[..n - 1];
    let eps = EPS;
    let eps2 = eps * eps;
    let safmax = 1.0 / SAFMIN;
    let ssfmax = safmax.sqrt() / 3.0;
    let ssfmin = SAFMIN.sqrt() / eps2;
    let nmaxit = n * MAXIT;
    let mut jtot = 0usize;
    let mut wc = vec![0.0; n];
    let mut ws = vec![0.0; n];
    let mut l1 = 0usize;
    loop {
        if l1 >= n {
            break;
        }
        if l1 > 0 {
            e[l1 - 1] = 0.0;
        }
        let mut m = l1;
        while m < n - 1 {
            let tst = e[m].abs();
            if tst == 0.0 {
                break;
            }
            if tst <= (d[m].abs().sqrt() * d[m + 1].abs().sqrt()) * eps {
                e[m] = 0.0;
                break;
            }
            m += 1;
        }
        let mut l = l1;
        let lsv = l;
        let mut lend = m;
        let lendsv = lend;
        l1 = m + 1;
        if lend == l {
            continue;
        }
        let anorm = lanst_max(&d[l..=lend], &e[l..lend]);
        if anorm == 0.0 {
            continue;
        }
        let mut iscale = 0;
        if anorm > ssfmax {
            iscale = 1;
            lascl(&mut d[l..=lend], anorm, ssfmax);
            lascl(&mut e[l..lend], anorm, ssfmax);
        } else if anorm < ssfmin {
            iscale = 2;
            lascl(&mut d[l..=lend], anorm, ssfmin);
            lascl(&mut e[l..lend], anorm, ssfmin);
        }
        // normwise deflation level (scaled), used only after STALL sweeps without progress
        let absl = eps * lanst_max(&d[l..=lend], &e[l..lend]);
        let mut stall = 0usize;
        if d[lend].abs() < d[l].abs() {
            lend = lsv;
            l = lendsv;
        }
        if lend > l {
            // QL iteration: look for a small subdiagonal element going down
            'ql: loop {
                let mut m = l;
                while m < lend {
                    let tst = e[m].abs() * e[m].abs();
                    if tst <= (eps2 * d[m].abs()) * d[m + 1].abs() + SAFMIN || (stall >= STALL && e[m].abs() <= absl) {
                        break;
                    }
                    m += 1;
                }
                if m < lend {
                    e[m] = 0.0;
                }
                let mut p = d[l];
                if m == l {
                    stall = 0;
                    l += 1;
                    if l <= lend {
                        continue 'ql;
                    }
                    break 'ql;
                }
                if m == l + 1 {
                    stall = 0;
                    let (rt1, rt2, c, s) = laev2(d[l], e[l], d[l + 1]);
                    if let Some(zm) = z.as_mut() {
                        zm.rot_next(l, c, s);
                    }
                    d[l] = rt1;
                    d[l + 1] = rt2;
                    e[l] = 0.0;
                    l += 2;
                    if l <= lend {
                        continue 'ql;
                    }
                    break 'ql;
                }
                if jtot == nmaxit {
                    break 'ql;
                }
                jtot += 1;
                stall += 1;
                if cancelled(cancel) {
                    return Err(EigError::Cancelled);
                }
                // Wilkinson shift
                let mut g = (d[l + 1] - p) / (2.0 * e[l]);
                let mut r = g.hypot(1.0);
                g = d[m] - p + (e[l] / (g + sign(r, g)));
                let mut s = 1.0;
                let mut c = 1.0;
                p = 0.0;
                for i in (l..m).rev() {
                    let f = s * e[i];
                    let b = c * e[i];
                    let rot = lartg(g, f);
                    c = rot.0;
                    s = rot.1;
                    r = rot.2;
                    if i != m - 1 {
                        e[i + 1] = r;
                    }
                    g = d[i + 1] - p;
                    r = (d[i] - g) * s + 2.0 * c * b;
                    p = s * r;
                    d[i + 1] = g + p;
                    g = c * r - b;
                    wc[i] = c;
                    ws[i] = -s;
                }
                if let Some(zm) = z.as_mut() {
                    // dlasr('R','V','B'): pairs (j, j+1) for j = m-1 down to l
                    for j in (l..m).rev() {
                        zm.rot_next(j, wc[j], ws[j]);
                    }
                }
                d[l] -= p;
                e[l] = g;
            }
        } else {
            // QR iteration: look for a small subdiagonal element going up
            'qr: loop {
                let mut m = l;
                while m > lend {
                    let tst = e[m - 1].abs() * e[m - 1].abs();
                    if tst <= (eps2 * d[m].abs()) * d[m - 1].abs() + SAFMIN || (stall >= STALL && e[m - 1].abs() <= absl) {
                        break;
                    }
                    m -= 1;
                }
                if m > lend {
                    e[m - 1] = 0.0;
                }
                let mut p = d[l];
                if m == l {
                    stall = 0;
                    if l > lend {
                        l -= 1;
                        continue 'qr;
                    }
                    break 'qr;
                }
                if m + 1 == l {
                    stall = 0;
                    let (rt1, rt2, c, s) = laev2(d[l - 1], e[l - 1], d[l]);
                    if let Some(zm) = z.as_mut() {
                        zm.rot_next(l - 1, c, s);
                    }
                    d[l - 1] = rt1;
                    d[l] = rt2;
                    e[l - 1] = 0.0;
                    if l >= lend + 2 {
                        l -= 2;
                        continue 'qr;
                    }
                    break 'qr;
                }
                if jtot == nmaxit {
                    break 'qr;
                }
                jtot += 1;
                stall += 1;
                if cancelled(cancel) {
                    return Err(EigError::Cancelled);
                }
                let mut g = (d[l - 1] - p) / (2.0 * e[l - 1]);
                let mut r = g.hypot(1.0);
                g = d[m] - p + (e[l - 1] / (g + sign(r, g)));
                let mut s = 1.0;
                let mut c = 1.0;
                p = 0.0;
                for i in m..l {
                    let f = s * e[i];
                    let b = c * e[i];
                    let rot = lartg(g, f);
                    c = rot.0;
                    s = rot.1;
                    r = rot.2;
                    if i != m {
                        e[i - 1] = r;
                    }
                    g = d[i] - p;
                    r = (d[i + 1] - g) * s + 2.0 * c * b;
                    p = s * r;
                    d[i] = g + p;
                    g = c * r - b;
                    wc[i] = c;
                    ws[i] = s;
                }
                if let Some(zm) = z.as_mut() {
                    // dlasr('R','V','F'): pairs (j, j+1) for j = m up to l-1
                    for j in m..l {
                        zm.rot_next(j, wc[j], ws[j]);
                    }
                }
                d[l] -= p;
                e[l - 1] = g;
            }
        }
        if iscale == 1 {
            lascl(&mut d[lsv..=lendsv], ssfmax, anorm);
            lascl(&mut e[lsv..lendsv], ssfmax, anorm);
        } else if iscale == 2 {
            lascl(&mut d[lsv..=lendsv], ssfmin, anorm);
            lascl(&mut e[lsv..lendsv], ssfmin, anorm);
        }
        if jtot >= nmaxit {
            let info = e.iter().filter(|&&x| x != 0.0).count();
            if info > 0 {
                return Err(EigError::NoConvergence { index: info });
            }
        }
    }
    sort_with_vectors(d, z.as_mut());
    Ok(())
}

// ---------------------------------------------------------------------------------------------------------
// Divide and conquer
// ---------------------------------------------------------------------------------------------------------

/// Eigenvalues and eigenvectors of the tridiagonal (d, e) by divide and conquer (dstedc, COMPZ = 'I').
/// Returns Z (n x n, column-major); `d` becomes the ascending eigenvalues.
pub(crate) fn stedc(d: &mut [f64], e: &mut [f64], cancel: Cancel) -> Result<Vec<f64>, EigError> {
    let n = d.len();
    let mut z = vec![0.0; n * n];
    for i in 0..n {
        z[i + i * n] = 1.0;
    }
    if n <= 1 {
        return Ok(z);
    }
    let e = &mut e[..n - 1];
    if n <= SMLSIZ {
        steqr(d, e, Some(ZMat { z: &mut z, ld: n, rows: n }), cancel)?;
        return Ok(z);
    }
    if lanst_max(d, e) == 0.0 {
        return Ok(z);
    }
    let mut start = 0usize;
    while start < n {
        let mut finish = start;
        while finish < n - 1 {
            let tiny = EPS * d[finish].abs().sqrt() * d[finish + 1].abs().sqrt();
            if e[finish].abs() > tiny {
                finish += 1;
            } else {
                break;
            }
        }
        let m = finish - start + 1;
        if m == 1 {
            start = finish + 1;
            continue;
        }
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let off = start + start * n;
        if m > SMLSIZ {
            let nrm = lanst_max(&d[start..=finish], &e[start..finish]);
            d[start..=finish].iter_mut().for_each(|x| *x /= nrm);
            e[start..finish].iter_mut().for_each(|x| *x /= nrm);
            let res = dc(&mut d[start..=finish], &mut e[start..finish], &mut z[off..], n, 0, m, cancel);
            res.map_err(|err| shift_info(err, start))?;
            d[start..=finish].iter_mut().for_each(|x| *x *= nrm);
        } else {
            steqr(&mut d[start..=finish], &mut e[start..finish], Some(ZMat { z: &mut z[off..], ld: n, rows: m }), cancel)
                .map_err(|err| shift_info(err, start))?;
        }
        start = finish + 1;
    }
    sort_with_vectors(d, Some(&mut ZMat { z: &mut z, ld: n, rows: n }));
    Ok(z)
}

/// Recursive divide and conquer on the diagonal block `lo..lo+len` (relative to `d`, `e` and the view `z`
/// with leading dimension `ld`). The block of `z` must hold the identity on entry. On return `d[lo..lo+len]`
/// is ascending and the block of `z` holds the matching eigenvectors.
fn dc(d: &mut [f64], e: &mut [f64], z: &mut [f64], ld: usize, lo: usize, len: usize, cancel: Cancel) -> Result<(), EigError> {
    if len <= SMLSIZ {
        let zm = ZMat { z: &mut z[lo + lo * ld..], ld, rows: len };
        let end = lo + len;
        return steqr(&mut d[lo..end], &mut e[lo..end - 1], Some(zm), cancel)
            .map_err(|err| shift_info(err, lo));
    }
    let n1 = len / 2;
    let cut = lo + n1 - 1;
    let beta = e[cut];
    d[cut] -= beta.abs();
    d[cut + 1] -= beta.abs();
    dc(d, e, z, ld, lo, n1, cancel)?;
    dc(d, e, z, ld, lo + n1, len - n1, cancel)?;
    if cancelled(cancel) {
        return Err(EigError::Cancelled);
    }
    merge(&mut d[lo..lo + len], &mut z[lo + lo * ld..], ld, n1, beta, cancel).map_err(|err| shift_info(err, lo))
}

/// Offsets the position in a NoConvergence error by the subproblem's start; other errors pass through.
fn shift_info(err: EigError, off: usize) -> EigError {
    match err {
        EigError::NoConvergence { index } => EigError::NoConvergence { index: index + off },
        other => other,
    }
}

/// Column type for the GEMM update (dlaed2's COLTYP).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Col {
    Top,
    Dense,
    Bottom,
    Deflated,
}

/// One merge (dlaed1/dlaed2/dlaed3): the block holds diag(Q1, Q2) with eigenvalues d[..n1], d[n1..]
/// (each ascending) of the two torn halves; T = diag(T1, T2) + |beta| u u^T, u = [e_last; sign(beta) e_first].
/// `q` starts at the block's (0,0) with leading dimension `ld`.
fn merge(d: &mut [f64], q: &mut [f64], ld: usize, n1: usize, beta: f64, cancel: Cancel) -> Result<(), EigError> {
    let n = d.len();
    let n2 = n - n1;
    // z = [last row of Q1, first row of Q2] / sqrt(2), rho = 2|beta|
    let mut zv = vec![0.0; n];
    for j in 0..n1 {
        zv[j] = q[(n1 - 1) + j * ld];
    }
    for j in n1..n {
        zv[j] = q[n1 + j * ld];
    }
    if beta < 0.0 {
        zv[n1..].iter_mut().for_each(|x| *x = -*x);
    }
    let t = std::f64::consts::FRAC_1_SQRT_2;
    zv.iter_mut().for_each(|x| *x *= t);
    let rho = (2.0 * beta).abs();

    // merged ascending order of the poles (dlamrg; ties keep the first half first)
    let mut perm = Vec::with_capacity(n);
    {
        let (mut i, mut j) = (0usize, n1);
        while i < n1 && j < n {
            if d[j] < d[i] {
                perm.push(j);
                j += 1;
            } else {
                perm.push(i);
                i += 1;
            }
        }
        perm.extend(i..n1);
        perm.extend(j..n);
    }
    let dmax = d.iter().fold(0.0f64, |m, &x| m.max(x.abs()));
    let zmax = zv.iter().fold(0.0f64, |m, &x| m.max(x.abs()));
    let tol = 8.0 * EPS * dmax.max(zmax);

    if rho * zmax <= tol {
        // everything deflates: T is already diagonal in this basis
        sort_with_vectors(d, Some(&mut ZMat { z: q, ld, rows: n }));
        return Ok(());
    }

    // deflation (dlaed2)
    let mut ctype = vec![Col::Top; n];
    ctype[n1..].iter_mut().for_each(|c| *c = Col::Bottom);
    let mut kept: Vec<usize> = Vec::with_capacity(n);
    let mut defl: Vec<usize> = Vec::new();
    let mut pj: Option<usize> = None;
    for &nj in &perm {
        if rho * zv[nj].abs() <= tol {
            ctype[nj] = Col::Deflated;
            defl.push(nj);
            continue;
        }
        let Some(p) = pj else {
            pj = Some(nj);
            continue;
        };
        let s0 = zv[p];
        let c0 = zv[nj];
        // (c, s) = (c0, -s0)/|(c0, s0)| via the scaled lartg: z components can be subnormal, and the hypot
        // of subnormals is rounded to the subnormal grid (c^2 + s^2 != 1)
        let (c, s_pos, tau) = lartg(c0, s0);
        let (c, s, tau) = if tau < 0.0 { (-c, s_pos, -tau) } else { (c, -s_pos, tau) };
        let tdiff = d[nj] - d[p];
        if (tdiff * c * s).abs() <= tol {
            // close poles: a Givens rotation zeroes z[p]
            zv[nj] = tau;
            zv[p] = 0.0;
            if ctype[nj] != ctype[p] {
                ctype[nj] = Col::Dense;
            }
            ctype[p] = Col::Deflated;
            rot_cols(q, ld, n, p, nj, c, s);
            let tt = d[p] * c * c + d[nj] * s * s;
            d[nj] = d[p] * s * s + d[nj] * c * c;
            d[p] = tt;
            defl.push(p);
        } else {
            kept.push(p);
        }
        pj = Some(nj);
    }
    if let Some(p) = pj {
        kept.push(p);
    }
    let k = kept.len();
    let dl: Vec<f64> = kept.iter().map(|&j| d[j]).collect();
    let w: Vec<f64> = kept.iter().map(|&j| zv[j]).collect();

    // group the kept columns by type: Top, Dense, Bottom (dlaed2's PSM/CTOT)
    let mut grp: Vec<usize> = Vec::with_capacity(k);
    for ty in [Col::Top, Col::Dense, Col::Bottom] {
        grp.extend((0..k).filter(|&i| ctype[kept[i]] == ty));
    }
    let ct1 = (0..k).filter(|&i| ctype[kept[i]] == Col::Top).count();
    let ct3 = (0..k).filter(|&i| ctype[kept[i]] == Col::Bottom).count();
    let ct2 = k - ct1 - ct3;
    let n12 = ct1 + ct2;
    let n23 = ct2 + ct3;
    let mut q2top = vec![0.0; n1 * n12];
    for (c, &g) in grp[..n12].iter().enumerate() {
        let col = kept[g];
        q2top[c * n1..(c + 1) * n1].copy_from_slice(&q[col * ld..col * ld + n1]);
    }
    let mut q2bot = vec![0.0; n2 * n23];
    for (c, &g) in grp[ct1..].iter().enumerate() {
        let col = kept[g];
        q2bot[c * n2..(c + 1) * n2].copy_from_slice(&q[col * ld + n1..col * ld + n]);
    }
    let nd = defl.len();
    let mut dcols = vec![0.0; n * nd];
    let mut dvals = vec![0.0; nd];
    for (c, &col) in defl.iter().enumerate() {
        dcols[c * n..(c + 1) * n].copy_from_slice(&q[col * ld..col * ld + n]);
        dvals[c] = d[col];
    }

    // secular equation (dlaed3 + dlaed4)
    let mut s = vec![0.0; k * k];
    let mut lam = vec![0.0; k];
    for j in 0..k {
        if j % 64 == 63 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        lam[j] = laed4(k, j, &dl, &w, &mut s[j * k..(j + 1) * k], rho).ok_or(EigError::NoConvergence { index: j + 1 })?;
    }
    let mut u = vec![0.0; k * k];
    if k == 1 {
        u[0] = 1.0;
    } else if k == 2 {
        u.copy_from_slice(&s);
    } else {
        // Löwner / Gu–Eisenstat: recompute z from the computed roots
        let mut what: Vec<f64> = (0..k).map(|i| s[i + i * k]).collect();
        for j in 0..k {
            let col = &s[j * k..(j + 1) * k];
            for i in 0..k {
                if i != j {
                    what[i] *= col[i] / (dl[i] - dl[j]);
                }
            }
        }
        for i in 0..k {
            what[i] = sign((-what[i]).max(0.0).sqrt(), w[i]);
        }
        for j in 0..k {
            let col = &s[j * k..(j + 1) * k];
            let uc = &mut u[j * k..(j + 1) * k];
            for i in 0..k {
                uc[i] = what[i] / col[i];
            }
            let nr = nrm2(uc);
            if nr > 0.0 {
                uc.iter_mut().for_each(|x| *x /= nr);
            }
        }
    }
    // rows in grouped order
    let mut ug = vec![0.0; k * k];
    for j in 0..k {
        for r in 0..k {
            ug[r + j * k] = u[grp[r] + j * k];
        }
    }
    // Q(top, 0..k) = Q2top * ug[0..n12, :],  Q(bottom, 0..k) = Q2bot * ug[ct1..k, :]
    // by blocks of 128 columns with a cancel check: the top merge at n = 8192 is about 5e11 flops
    let mut c0 = 0;
    while c0 < k {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let c1 = (c0 + 128).min(k);
        let (qo, uo) = (c0 * ld, c0 * k);
        gemm(false, false, n1, c1 - c0, n12, 1.0, &q2top, n1.max(1), &ug[uo..], k, 0.0, &mut q[qo..], ld);
        gemm(false, false, n2, c1 - c0, n23, 1.0, &q2bot, n2.max(1), &ug[uo + ct1..], k, 0.0, &mut q[qo + n1..], ld);
        c0 = c1;
    }
    for (c, col) in (k..n).enumerate() {
        q[col * ld..col * ld + n].copy_from_slice(&dcols[c * n..(c + 1) * n]);
    }
    d[..k].copy_from_slice(&lam);
    d[k..].copy_from_slice(&dvals);
    sort_with_vectors(d, Some(&mut ZMat { z: q, ld, rows: n }));
    Ok(())
}

/// x := c x + s y, y := c y - s x on columns i, j (i != j) of q, rows 0..rows (drot).
fn rot_cols(q: &mut [f64], ld: usize, rows: usize, i: usize, j: usize, c: f64, s: f64) {
    let (a, b) = if i < j { (i, j) } else { (j, i) };
    let (lo, hi) = q.split_at_mut(b * ld);
    let ca = &mut lo[a * ld..a * ld + rows];
    let cb = &mut hi[..rows];
    let (x, y) = if i < j { (ca, cb) } else { (cb, ca) };
    for (xv, yv) in x.iter_mut().zip(y.iter_mut()) {
        let t = c * *xv + s * *yv;
        *yv = c * *yv - s * *xv;
        *xv = t;
    }
}

// ---------------------------------------------------------------------------------------------------------
// The secular equation  f(λ) = 1/ρ + Σ z_j² / (d_j − λ) = 0  (dlaed4, dlaed5, dlaed6)
// ---------------------------------------------------------------------------------------------------------

/// The i-th (0-based) root of the secular equation for d strictly ascending, z with no zero entry, rho > 0.
/// On return `delta[j] = d[j] - λ_i` computed without cancellation (for n = 1, 2: the unit eigenvector
/// instead, as dlaed4 does). Returns `None` only if no convergence (not observed; a bisection fallback
/// follows the rational iteration).
fn laed4(n: usize, i: usize, d: &[f64], z: &[f64], delta: &mut [f64], rho: f64) -> Option<f64> {
    if n == 1 {
        delta[0] = 1.0;
        return Some(d[0] + rho * z[0] * z[0]);
    }
    if n == 2 {
        return Some(laed5(i, d, z, delta, rho));
    }
    if i == n - 1 {
        laed4_last(n, d, z, delta, rho)
    } else {
        laed4_mid(n, i, d, z, delta, rho)
    }
}

/// delta_j = (d_j - d_org) - tau, recomputed from tau at every step. dlaed4 updates delta_j -= eta
/// instead, which keeps the absolute rounding error of the first guess: when that guess is far from
/// the root (e.g. 0.2 for a root 5.7e-9 from its pole), the final delta_j near the root are wrong in
/// the 9th digit relative to each other, and the Gu-Eisenstat vectors lose orthogonality (deviation
/// from LAPACK; see SPEC.md).
fn set_delta(delta: &mut [f64], d: &[f64], org: usize, tau: f64) {
    let dorg = d[org];
    for (x, &dj) in delta.iter_mut().zip(d) {
        *x = (dj - dorg) - tau;
    }
}

/// The largest root (it lies in (d_n, d_n + ρ)).
fn laed4_last(n: usize, d: &[f64], z: &[f64], delta: &mut [f64], rho: f64) -> Option<f64> {
    let eps = EPS;
    let i = n - 1;
    let rhoinv = 1.0 / rho;
    let midpt = rho / 2.0;
    for j in 0..n {
        delta[j] = (d[j] - d[i]) - midpt;
    }
    let psi0: f64 = (0..n - 2).map(|j| z[j] * z[j] / delta[j]).sum();
    let c = rhoinv + psi0;
    let w0 = c + z[n - 2] * z[n - 2] / delta[n - 2] + z[n - 1] * z[n - 1] / delta[n - 1];
    let quad = |c: f64| {
        let del = d[n - 1] - d[n - 2];
        let a = -c * del + z[n - 2] * z[n - 2] + z[n - 1] * z[n - 1];
        let b = z[n - 1] * z[n - 1] * del;
        if a < 0.0 {
            2.0 * b / ((a * a + 4.0 * b * c).sqrt() - a)
        } else {
            (a + (a * a + 4.0 * b * c).sqrt()) / (2.0 * c)
        }
    };
    let (mut tau, mut lb, mut ub);
    if w0 <= 0.0 {
        let temp = z[n - 2] * z[n - 2] / (d[n - 1] - d[n - 2] + rho) + z[n - 1] * z[n - 1] / rho;
        tau = if c <= temp { rho } else { quad(c) };
        lb = midpt;
        ub = rho;
    } else {
        tau = quad(c);
        lb = 0.0;
        ub = midpt;
    }
    for j in 0..n {
        delta[j] = (d[j] - d[i]) - tau;
    }
    let eval = |delta: &[f64], tau: f64| {
        let (mut psi, mut dpsi, mut erretm) = (0.0, 0.0, 0.0);
        for j in 0..n - 1 {
            let t = z[j] / delta[j];
            psi += z[j] * t;
            dpsi += t * t;
            erretm += psi;
        }
        erretm = erretm.abs();
        let t = z[n - 1] / delta[n - 1];
        let phi = z[n - 1] * t;
        let dphi = t * t;
        let erretm = 8.0 * (-phi - psi) + erretm - phi + rhoinv + tau.abs() * (dpsi + dphi);
        let w = rhoinv + phi + psi;
        (w, dpsi, dphi, erretm)
    };
    let (mut w, mut dpsi, mut dphi, mut erretm) = eval(delta, tau);
    for iter in 0..MAXIT {
        if w.abs() <= eps * erretm {
            return Some(d[i] + tau);
        }
        if w <= 0.0 {
            lb = lb.max(tau);
        } else {
            ub = ub.min(tau);
        }
        let (dm1, dn) = (delta[n - 2], delta[n - 1]);
        let mut c = w - dm1 * dpsi - dn * dphi;
        let a = (dm1 + dn) * w - dm1 * dn * (dpsi + dphi);
        let b = dm1 * dn * w;
        if iter == 0 && c < 0.0 {
            c = c.abs();
        }
        let mut eta = if c == 0.0 {
            -w / (dpsi + dphi)
        } else if a >= 0.0 {
            (a + (a * a - 4.0 * b * c).abs().sqrt()) / (2.0 * c)
        } else {
            2.0 * b / (a - (a * a - 4.0 * b * c).abs().sqrt())
        };
        if w * eta > 0.0 {
            eta = -w / (dpsi + dphi);
        }
        let temp = tau + eta;
        if !(temp <= ub && temp >= lb) {
            eta = if w < 0.0 { (ub - tau) / 2.0 } else { (lb - tau) / 2.0 };
        }
        tau += eta;
        set_delta(delta, d, i, tau);
        (w, dpsi, dphi, erretm) = eval(delta, tau);
    }
    // safeguard: bisection on the bracket
    #[cfg(test)]
    tests::FALLBACK.fetch_add(1, core::sync::atomic::Ordering::Relaxed);
    for _ in 0..200 {
        if w.abs() <= eps * erretm {
            return Some(d[i] + tau);
        }
        if w <= 0.0 {
            lb = lb.max(tau);
        } else {
            ub = ub.min(tau);
        }
        if ub - lb <= 2.0 * eps * tau.abs().max(f64::MIN_POSITIVE) {
            return Some(d[i] + tau);
        }
        let eta = 0.5 * (lb + ub) - tau;
        tau += eta;
        set_delta(delta, d, i, tau);
        (w, dpsi, dphi, erretm) = eval(delta, tau);
    }
    let _ = (dpsi, dphi);
    None
}

/// A root strictly between d_i and d_{i+1}.
fn laed4_mid(n: usize, i: usize, d: &[f64], z: &[f64], delta: &mut [f64], rho: f64) -> Option<f64> {
    let eps = EPS;
    let rhoinv = 1.0 / rho;
    let ip1 = i + 1;
    let del = d[ip1] - d[i];
    let midpt = del / 2.0;
    for j in 0..n {
        delta[j] = (d[j] - d[i]) - midpt;
    }
    let psi0: f64 = (0..i).map(|j| z[j] * z[j] / delta[j]).sum();
    let phi0: f64 = (i + 2..n).rev().map(|j| z[j] * z[j] / delta[j]).sum();
    let c = rhoinv + psi0 + phi0;
    let w0 = c + z[i] * z[i] / delta[i] + z[ip1] * z[ip1] / delta[ip1];
    let orgati;
    let mut tau;
    let (mut lb, mut ub);
    if w0 > 0.0 {
        // the root is closer to d_i
        orgati = true;
        let a = c * del + z[i] * z[i] + z[ip1] * z[ip1];
        let b = z[i] * z[i] * del;
        tau = if a > 0.0 {
            2.0 * b / (a + (a * a - 4.0 * b * c).abs().sqrt())
        } else {
            (a - (a * a - 4.0 * b * c).abs().sqrt()) / (2.0 * c)
        };
        lb = 0.0;
        ub = midpt;
    } else {
        orgati = false;
        let a = c * del - z[i] * z[i] - z[ip1] * z[ip1];
        let b = z[ip1] * z[ip1] * del;
        tau = if a < 0.0 {
            2.0 * b / (a - (a * a + 4.0 * b * c).abs().sqrt())
        } else {
            -(a + (a * a + 4.0 * b * c).abs().sqrt()) / (2.0 * c)
        };
        lb = -midpt;
        ub = 0.0;
    }
    let ii = if orgati { i } else { ip1 };
    for j in 0..n {
        delta[j] = (d[j] - d[ii]) - tau;
    }
    // (w, dw, psi, dpsi, phi, dphi, erretm) at the current tau
    let eval = |delta: &[f64], tau: f64| {
        let (mut psi, mut dpsi, mut erretm) = (0.0, 0.0, 0.0);
        for j in 0..ii {
            let t = z[j] / delta[j];
            psi += z[j] * t;
            dpsi += t * t;
            erretm += psi;
        }
        erretm = erretm.abs();
        let (mut phi, mut dphi) = (0.0, 0.0);
        for j in (ii + 1..n).rev() {
            let t = z[j] / delta[j];
            phi += z[j] * t;
            dphi += t * t;
            erretm += phi;
        }
        let t = z[ii] / delta[ii];
        let dw = dpsi + dphi + t * t;
        let t = z[ii] * t;
        let w = rhoinv + phi + psi + t;
        let erretm = 8.0 * (phi - psi) + erretm + 2.0 * rhoinv + 3.0 * t.abs() + tau.abs() * dw;
        Ev { w, dw, psi, dpsi, phi, dphi, erretm }
    };
    let mut ev = eval(delta, tau);
    let wpre = rhoinv + ev.phi + ev.psi;
    let swtch3 = ((orgati && wpre < 0.0) || (!orgati && wpre > 0.0)) && ii != 0 && ii != n - 1;
    let mut swtch = false;
    for iter in 0..MAXIT {
        if ev.w.abs() <= eps * ev.erretm {
            return Some(d[ii] + tau);
        }
        let w = ev.w;
        if w <= 0.0 {
            lb = lb.max(tau);
        } else {
            ub = ub.min(tau);
        }
        let (mut dpsi, mut dphi, dw) = (ev.dpsi, ev.dphi, ev.dw);
        let mut eta;
        if !swtch3 {
            let c = if !swtch {
                if orgati {
                    w - delta[ip1] * dw - (d[i] - d[ip1]) * (z[i] / delta[i]).powi(2)
                } else {
                    w - delta[i] * dw - (d[ip1] - d[i]) * (z[ip1] / delta[ip1]).powi(2)
                }
            } else {
                let t = z[ii] / delta[ii];
                if orgati {
                    dpsi += t * t;
                } else {
                    dphi += t * t;
                }
                w - delta[i] * dpsi - delta[ip1] * dphi
            };
            let mut a = (delta[i] + delta[ip1]) * w - delta[i] * delta[ip1] * dw;
            let b = delta[i] * delta[ip1] * w;
            if c == 0.0 {
                if a == 0.0 {
                    a = if !swtch {
                        if orgati {
                            z[i] * z[i] + delta[ip1] * delta[ip1] * (dpsi + dphi)
                        } else {
                            z[ip1] * z[ip1] + delta[i] * delta[i] * (dpsi + dphi)
                        }
                    } else {
                        delta[i] * delta[i] * dpsi + delta[ip1] * delta[ip1] * dphi
                    };
                }
                eta = b / a;
            } else if a <= 0.0 {
                eta = (a - (a * a - 4.0 * b * c).abs().sqrt()) / (2.0 * c);
            } else {
                eta = 2.0 * b / (a + (a * a - 4.0 * b * c).abs().sqrt());
            }
        } else {
            // three-pole model (dlaed6)
            let temp = rhoinv + ev.psi + ev.phi;
            let (c, zz0, zz2);
            if swtch {
                c = temp - delta[ii - 1] * dpsi - delta[ii + 1] * dphi;
                zz0 = delta[ii - 1] * delta[ii - 1] * dpsi;
                zz2 = delta[ii + 1] * delta[ii + 1] * dphi;
            } else if orgati {
                let t1 = (z[ii - 1] / delta[ii - 1]).powi(2);
                c = temp - delta[ii + 1] * (dpsi + dphi) - (d[ii - 1] - d[ii + 1]) * t1;
                zz0 = z[ii - 1] * z[ii - 1];
                zz2 = delta[ii + 1] * delta[ii + 1] * ((dpsi - t1) + dphi);
            } else {
                let t1 = (z[ii + 1] / delta[ii + 1]).powi(2);
                c = temp - delta[ii - 1] * (dpsi + dphi) - (d[ii + 1] - d[ii - 1]) * t1;
                zz0 = delta[ii - 1] * delta[ii - 1] * (dpsi + (dphi - t1));
                zz2 = z[ii + 1] * z[ii + 1];
            }
            let zz = [zz0, z[ii] * z[ii], zz2];
            let dd = [delta[ii - 1], delta[ii], delta[ii + 1]];
            eta = match laed6(iter == 0, orgati, c, &dd, &zz, w) {
                Some(t) => t,
                None => {
                    if w < 0.0 {
                        (ub - tau) / 2.0
                    } else {
                        (lb - tau) / 2.0
                    }
                }
            };
        }
        if w * eta >= 0.0 {
            eta = -w / dw;
        }
        let temp = tau + eta;
        if !(temp <= ub && temp >= lb) {
            eta = if w < 0.0 { (ub - tau) / 2.0 } else { (lb - tau) / 2.0 };
        }
        let prew = w;
        tau += eta;
        set_delta(delta, d, ii, tau);
        ev = eval(delta, tau);
        if iter == 0 {
            swtch = if orgati { -ev.w > prew.abs() / 10.0 } else { ev.w > prew.abs() / 10.0 };
        } else if ev.w * prew > 0.0 && ev.w.abs() > prew.abs() / 10.0 {
            swtch = !swtch;
        }
    }
    // safeguard: bisection on the bracket
    #[cfg(test)]
    tests::FALLBACK.fetch_add(1, core::sync::atomic::Ordering::Relaxed);
    for _ in 0..200 {
        if ev.w.abs() <= eps * ev.erretm {
            return Some(d[ii] + tau);
        }
        if ev.w <= 0.0 {
            lb = lb.max(tau);
        } else {
            ub = ub.min(tau);
        }
        if ub - lb <= 2.0 * eps * tau.abs().max(f64::MIN_POSITIVE) {
            return Some(d[ii] + tau);
        }
        let eta = 0.5 * (lb + ub) - tau;
        tau += eta;
        set_delta(delta, d, ii, tau);
        ev = eval(delta, tau);
    }
    None
}

struct Ev {
    w: f64,
    dw: f64,
    psi: f64,
    dpsi: f64,
    phi: f64,
    dphi: f64,
    erretm: f64,
}

/// The 2x2 secular equation (dlaed5): returns λ_i and the unit eigenvector in `delta`.
fn laed5(i: usize, d: &[f64], z: &[f64], delta: &mut [f64], rho: f64) -> f64 {
    let del = d[1] - d[0];
    let z0 = z[0] * z[0];
    let z1 = z[1] * z[1];
    let lam;
    if i == 0 {
        let w = 1.0 + 2.0 * rho * (z1 - z0) / del;
        if w > 0.0 {
            let b = del + rho * (z0 + z1);
            let c = rho * z0 * del;
            let tau = 2.0 * c / (b + (b * b - 4.0 * c).abs().sqrt());
            lam = d[0] + tau;
            delta[0] = -z[0] / tau;
            delta[1] = z[1] / (del - tau);
        } else {
            let b = -del + rho * (z0 + z1);
            let c = rho * z1 * del;
            let tau = if b > 0.0 { -2.0 * c / (b + (b * b + 4.0 * c).sqrt()) } else { (b - (b * b + 4.0 * c).sqrt()) / 2.0 };
            lam = d[1] + tau;
            delta[0] = -z[0] / (del + tau);
            delta[1] = -z[1] / tau;
        }
    } else {
        let b = -del + rho * (z0 + z1);
        let c = rho * z1 * del;
        let tau = if b > 0.0 { (b + (b * b + 4.0 * c).sqrt()) / 2.0 } else { 2.0 * c / (-b + (b * b + 4.0 * c).sqrt()) };
        lam = d[1] + tau;
        delta[0] = -z[0] / (del + tau);
        delta[1] = -z[1] / tau;
    }
    let t = delta[0].hypot(delta[1]);
    delta[0] /= t;
    delta[1] /= t;
    lam
}

/// One step of the three-pole rational model (dlaed6): the root τ of
/// g(τ) = rho + Σ_{k<3} z_k / (d_k (d_k − τ)) · τ + finit  closest to the origin pole, or `None`.
fn laed6(first: bool, orgati: bool, rho: f64, d: &[f64; 3], z: &[f64; 3], finit: f64) -> Option<f64> {
    const MAXIT6: usize = 40;
    let (mut lbd, mut ubd) = if orgati { (d[1], d[2]) } else { (d[0], d[1]) };
    if finit < 0.0 {
        lbd = 0.0;
    } else {
        ubd = 0.0;
    }
    let mut tau = 0.0;
    if first {
        let (mut a, mut b, mut c);
        if orgati {
            let temp = (d[2] - d[1]) / 2.0;
            c = rho + z[0] / ((d[0] - d[1]) - temp);
            a = c * (d[1] + d[2]) + z[1] + z[2];
            b = c * d[1] * d[2] + z[1] * d[2] + z[2] * d[1];
        } else {
            let temp = (d[0] - d[1]) / 2.0;
            c = rho + z[2] / ((d[2] - d[1]) - temp);
            a = c * (d[0] + d[1]) + z[0] + z[1];
            b = c * d[0] * d[1] + z[0] * d[1] + z[1] * d[0];
        }
        let temp = a.abs().max(b.abs()).max(c.abs());
        if temp > 0.0 {
            a /= temp;
            b /= temp;
            c /= temp;
        }
        tau = if c == 0.0 {
            b / a
        } else if a <= 0.0 {
            (a - (a * a - 4.0 * b * c).abs().sqrt()) / (2.0 * c)
        } else {
            2.0 * b / (a + (a * a - 4.0 * b * c).abs().sqrt())
        };
        if !(tau >= lbd && tau <= ubd) {
            tau = (lbd + ubd) / 2.0;
        }
        if d[0] == tau || d[1] == tau || d[2] == tau {
            tau = 0.0;
        } else {
            let temp = finit
                + tau * z[0] / (d[0] * (d[0] - tau))
                + tau * z[1] / (d[1] * (d[1] - tau))
                + tau * z[2] / (d[2] * (d[2] - tau));
            if temp <= 0.0 {
                lbd = tau;
            } else {
                ubd = tau;
            }
            if finit.abs() <= temp.abs() {
                tau = 0.0;
            }
        }
    }
    // scale against underflow near a pole: small1 = 2^-340 (base^(int(log(safmin)/log(base)/3)))
    let small1 = 2f64.powi(-340);
    let sminv1 = 1.0 / small1;
    let small2 = small1 * small1;
    let sminv2 = sminv1 * sminv1;
    let temp = if orgati { (d[1] - tau).abs().min((d[2] - tau).abs()) } else { (d[0] - tau).abs().min((d[1] - tau).abs()) };
    let mut sclinv = 1.0;
    let mut ds = *d;
    let mut zs = *z;
    if temp <= small1 {
        let (sclfac, inv) = if temp <= small2 { (sminv2, small2) } else { (sminv1, small1) };
        sclinv = inv;
        for k in 0..3 {
            ds[k] = d[k] * sclfac;
            zs[k] = z[k] * sclfac;
        }
        tau *= sclfac;
        lbd *= sclfac;
        ubd *= sclfac;
    }
    let (mut fc, mut df, mut ddf) = (0.0, 0.0, 0.0);
    for k in 0..3 {
        let t = 1.0 / (ds[k] - tau);
        let t1 = zs[k] * t;
        let t2 = t1 * t;
        let t3 = t2 * t;
        fc += t1 / ds[k];
        df += t2;
        ddf += t3;
    }
    let mut f = finit + tau * fc;
    if f.abs() <= 0.0 {
        return Some(tau * sclinv);
    }
    if f <= 0.0 {
        lbd = tau;
    } else {
        ubd = tau;
    }
    for _ in 1..MAXIT6 {
        let (t1, t2) = if orgati { (ds[1] - tau, ds[2] - tau) } else { (ds[0] - tau, ds[1] - tau) };
        let mut a = (t1 + t2) * f - t1 * t2 * df;
        let mut b = t1 * t2 * f;
        let mut c = f - (t1 + t2) * df + t1 * t2 * ddf;
        let temp = a.abs().max(b.abs()).max(c.abs());
        if temp > 0.0 {
            a /= temp;
            b /= temp;
            c /= temp;
        }
        let mut eta = if c == 0.0 {
            b / a
        } else if a <= 0.0 {
            (a - (a * a - 4.0 * b * c).abs().sqrt()) / (2.0 * c)
        } else {
            2.0 * b / (a + (a * a - 4.0 * b * c).abs().sqrt())
        };
        if f * eta >= 0.0 {
            eta = -f / df;
        }
        tau += eta;
        if !(tau >= lbd && tau <= ubd) {
            tau = (lbd + ubd) / 2.0;
        }
        fc = 0.0;
        let mut erretm = 0.0;
        df = 0.0;
        ddf = 0.0;
        for k in 0..3 {
            if ds[k] - tau == 0.0 {
                return Some(tau * sclinv);
            }
            let t = 1.0 / (ds[k] - tau);
            let tt1 = zs[k] * t;
            let tt2 = tt1 * t;
            let tt3 = tt2 * t;
            let tt4 = tt1 / ds[k];
            fc += tt4;
            erretm += tt4.abs();
            df += tt2;
            ddf += tt3;
        }
        f = finit + tau * fc;
        erretm = 8.0 * (finit.abs() + tau.abs() * erretm) + tau.abs() * df;
        if f.abs() <= 4.0 * EPS * erretm || (ubd - lbd) <= 4.0 * EPS * tau.abs() {
            return Some(tau * sclinv);
        }
        if f <= 0.0 {
            lbd = tau;
        } else {
            ubd = tau;
        }
    }
    None
}

/// Eigenvalues (ascending) and optionally eigenvectors of the symmetric tridiagonal matrix with diagonal
/// `d` (n = d.len()) and off-diagonal `e[..n-1]`. Z is n x n column-major (dstedc with COMPZ = 'I');
/// without vectors the implicit QL/QR of dsteqr is run without accumulating Z (not dsterf: SPEC.md D4).
pub fn tridiag_eig(d: &[f64], e: &[f64], want_z: bool, cancel: Cancel) -> Result<(Vec<f64>, Option<Vec<f64>>), EigError> {
    let n = d.len();
    // (the values alone need two vectors, no matrix)
    if want_z && n > MAX_N {
        return Err(EigError::TooLarge);
    }
    if n == 0 {
        return Ok((Vec::new(), if want_z { Some(Vec::new()) } else { None }));
    }
    if e.len() < n - 1 {
        return Err(EigError::BadLength);
    }
    if d.iter().chain(e[..n - 1].iter()).any(|x| !x.is_finite()) {
        return Err(EigError::NonFinite);
    }
    let mut dd = d.to_vec();
    let mut ee = e[..n - 1].to_vec();
    if want_z {
        let z = stedc(&mut dd, &mut ee, cancel)?;
        finite_out(&dd)?;
        finite_out(&z)?;
        Ok((dd, Some(z)))
    } else {
        // dsteqr without vectors rather than dsterf (deviation D4 in SPEC.md: dsterf's squares e_i^2 underflow)
        steqr(&mut dd, &mut ee, None, cancel)?;
        finite_out(&dd)?;
        Ok((dd, None))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;
    use core::sync::atomic::{AtomicUsize, Ordering};

    /// how often the bisection fallback after the dlaed4 iteration was entered
    pub(super) static FALLBACK: AtomicUsize = AtomicUsize::new(0);

    struct Rng(u64);
    impl Rng {
        fn uni(&mut self) -> f64 {
            self.0 ^= self.0 >> 12;
            self.0 ^= self.0 << 25;
            self.0 ^= self.0 >> 27;
            ((self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64) / ((1u64 << 53) as f64)
        }
    }

    /// f(λ) = 1/ρ + Σ z_j²/δ_j evaluated from the returned δ, and the interlacing bracket.
    fn check_roots(d: &[f64], z: &[f64], rho: f64) {
        let n = d.len();
        let mut delta = vec![0.0; n];
        let zn2: f64 = z.iter().map(|x| x * x).sum();
        let mut prev = f64::NEG_INFINITY;
        for i in 0..n {
            let lam = laed4(n, i, d, z, &mut delta, rho).expect("laed4 converged");
            assert!(lam >= d[i], "root {i} below its pole");
            if i + 1 < n {
                assert!(lam <= d[i + 1], "root {i} above the next pole");
            } else {
                assert!(lam <= d[n - 1] + rho * zn2 * (1.0 + 1e-14));
            }
            assert!(lam >= prev);
            prev = lam;
            if n >= 3 {
                // relative secular-function residual from the δ (as dlaed4's stopping test)
                let mut f = 1.0 / rho;
                let mut scale = 1.0 / rho;
                for j in 0..n {
                    let t = z[j] * z[j] / delta[j];
                    f += t;
                    scale += t.abs();
                }
                assert!(f.abs() <= 1e-12 * scale * n as f64, "secular residual {f} vs {scale} (root {i}, n {n})");
                // δ_j consistent with d_j - λ (up to the rounding of λ)
                for j in 0..n {
                    let dl = d[j] - lam;
                    let ratio = (delta[j] - dl).abs() / (EPS * (lam.abs() + d[j].abs()));
                    assert!(ratio <= 64.0, "delta inconsistent: ratio {ratio} n={n} i={i} j={j} rho={rho} lam={lam} dj={} delta={} dl={dl}", d[j], delta[j]);
                }
            }
        }
    }

    #[test]
    fn secular_equation_roots() {
        let before = FALLBACK.load(Ordering::Relaxed);
        let mut r = Rng(0x1234_5678_9abc_def1);
        for &n in &[2usize, 3, 4, 7, 20, 100, 400] {
            for trial in 0..20 {
                let mut d: Vec<f64> = (0..n).map(|_| r.uni() * 2.0 - 1.0).collect();
                d.sort_by(|a, b| a.total_cmp(b));
                // make some poles very close (but distinct) and some weights tiny
                if trial % 3 == 1 {
                    for k in (1..n).step_by(3) {
                        d[k] = d[k - 1] + (d[k] - d[k - 1]) * 1e-9;
                    }
                }
                d.dedup();
                let m = d.len();
                let mut z: Vec<f64> = (0..m).map(|_| r.uni() - 0.5).collect();
                if trial % 4 == 2 {
                    for k in (0..m).step_by(5) {
                        z[k] *= 1e-7;
                    }
                }
                let zn = z.iter().map(|x| x * x).sum::<f64>().sqrt();
                z.iter_mut().for_each(|x| *x /= zn);
                let rho = [1e-6, 0.3, 1.0, 7.0, 1e4][trial % 5];
                check_roots(&d, &z, rho);
            }
        }
        // Wilkinson-like: equally spaced poles, equal weights; and a huge rho
        let n = 50;
        let d: Vec<f64> = (0..n).map(|i| i as f64).collect();
        let z = vec![1.0 / (n as f64).sqrt(); n];
        check_roots(&d, &z, 1.0);
        check_roots(&d, &z, 1e8);
        let used = FALLBACK.load(Ordering::Relaxed) - before;
        eprintln!("bisection fallback entered {used} times");
    }

    #[test]
    fn lartg_laev2_basic() {
        let (c, s, r) = lartg(3.0, 4.0);
        assert!((c - 0.6).abs() < 1e-15 && (s - 0.8).abs() < 1e-15 && (r - 5.0).abs() < 1e-15);
        let (c, s, r) = lartg(-3.0, 4.0);
        assert!(c >= 0.0 && (r + 5.0).abs() < 1e-15 && (c * -3.0 + s * 4.0 - r).abs() < 1e-15);
        for &(a, b, cc) in &[(1.0, 2.0, 3.0), (2.0, 0.0, 1.0), (1.0, 1e-20, 1.0), (-4.0, 3.0, 5.0), (0.0, 1.0, 0.0)] {
            let (rt1, rt2, cs, sn) = laev2(a, b, cc);
            assert!(rt1.abs() >= rt2.abs());
            // [a b; b c] [cs; sn] = rt1 [cs; sn]
            assert!((a * cs + b * sn - rt1 * cs).abs() <= 1e-14 * (1.0 + rt1.abs()));
            assert!((b * cs + cc * sn - rt1 * sn).abs() <= 1e-14 * (1.0 + rt1.abs()));
            assert!((rt1 + rt2 - a - cc).abs() <= 1e-14 * (1.0 + rt1.abs()));
        }
    }

    #[test]
    fn steqr_and_sterf_agree_and_dc_needs_no_fallback() {
        steqr_sterf_dc_at(&[2, 5, 25, 26, 60, 300]);
    }

    /// The same at full size.
    #[test]
    #[ignore = "long"]
    fn steqr_and_sterf_agree_and_dc_needs_no_fallback_long() {
        steqr_sterf_dc_at(&[2, 5, 25, 26, 60, 300, 1200]);
    }

    fn steqr_sterf_dc_at(sizes: &[usize]) {
        let before = FALLBACK.load(Ordering::Relaxed);
        let mut r = Rng(99);
        for &n in sizes {
            let d: Vec<f64> = (0..n).map(|_| r.uni() - 0.5).collect();
            let e: Vec<f64> = (0..n - 1).map(|_| r.uni() - 0.5).collect();
            let (mut d1, mut e1) = (d.clone(), e.clone());
            sterf(&mut d1, &mut e1, &never).expect("sterf");
            let (mut d2, mut e2) = (d.clone(), e.clone());
            let mut z = vec![0.0; n * n];
            for i in 0..n {
                z[i + i * n] = 1.0;
            }
            steqr(&mut d2, &mut e2, Some(ZMat { z: &mut z, ld: n, rows: n }), &never).expect("steqr");
            let (mut d3, mut e3) = (d.clone(), e.clone());
            stedc(&mut d3, &mut e3, &never).expect("stedc");
            for k in 0..n {
                assert!((d1[k] - d2[k]).abs() <= 1e-13 && (d1[k] - d3[k]).abs() <= 1e-13, "n={n} k={k}");
            }
        }
        let used = FALLBACK.load(Ordering::Relaxed) - before;
        assert_eq!(used, 0, "the bisection safeguard was needed on random tridiagonals");
    }
}
