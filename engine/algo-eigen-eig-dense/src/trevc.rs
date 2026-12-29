//! Eigenvectors of a real quasi-triangular T in standard Schur form (the problem of LAPACK's dtrevc3):
//! right vectors by back substitution, left vectors by forward substitution on T^T, each 1x1 or 2x2 diagonal
//! solve perturbed to smin when nearly singular and scaled against overflow (the contract of dlaln2), with
//! the whole vector rescaled when the column-norm growth bound threatens overflow (dtrevc's bound).
//!
//! Output layout (dgeev's): column j real for a real eigenvalue; for a pair (j, j+1) with wi[j] > 0, columns j
//! and j+1 hold the real and imaginary parts of the vector for wr[j] + i wi[j]. Left vectors u satisfy
//! u^H T = lambda u^H.

use crate::blas::{SAFMIN, ULP};
use crate::types::{cancelled, Cancel, EigError, C64};

/// Solves (A - lambda I) x = s b for a 1x1 or 2x2 real A given column-major in `a` (ld 2), complex lambda and
/// b; |pivots| below smin are replaced by smin; s <= 1 keeps |x| <= bignum. If `trans`, A^T is used.
/// Returns (x, s).
fn solve_small(na: usize, a: &[f64; 4], trans: bool, lam: C64, b: [C64; 2], smin: f64, bignum: f64) -> ([C64; 2], f64) {
    if na == 1 {
        let mut d = C64::new(a[0] - lam.re, -lam.im);
        if d.abs1() < smin {
            d = C64::new(smin, 0.0);
        }
        let mut s = 1.0;
        let bn = b[0].abs1();
        let dn = d.abs1();
        if dn < 1.0 && bn > 1.0 && bn > bignum * dn {
            s = 1.0 / bn;
        }
        return ([b[0].scale(s).div(d), C64::ZERO], s);
    }
    // 2x2 complex system M = A - lambda I (or A^T - lambda I), complete pivoting
    let (a11, a21, a12, a22) = if trans { (a[0], a[2], a[1], a[3]) } else { (a[0], a[1], a[2], a[3]) };
    let mut m = [[C64::new(a11 - lam.re, -lam.im), C64::new(a12, 0.0)], [C64::new(a21, 0.0), C64::new(a22 - lam.re, -lam.im)]];
    let mut rhs = b;
    // pivot: largest |.|_1 entry
    let (mut pr, mut pc, mut pv) = (0, 0, -1.0);
    for (r, row) in m.iter().enumerate() {
        for (c, v) in row.iter().enumerate() {
            if v.abs1() > pv {
                pv = v.abs1();
                pr = r;
                pc = c;
            }
        }
    }
    if pv < smin {
        // the whole matrix is tiny: perturb to smin I
        let s = {
            let bn = rhs[0].abs1().max(rhs[1].abs1());
            if smin < 1.0 && bn > 1.0 && bn > bignum * smin {
                1.0 / bn
            } else {
                1.0
            }
        };
        let d = C64::new(smin, 0.0);
        return ([rhs[0].scale(s).div(d), rhs[1].scale(s).div(d)], s);
    }
    m.swap(0, pr);
    rhs.swap(0, pr);
    let swapped_cols = pc == 1;
    if swapped_cols {
        for row in m.iter_mut() {
            row.swap(0, 1);
        }
    }
    let l21 = m[1][0].div(m[0][0]);
    let mut u22 = m[1][1] - l21 * m[0][1];
    let u11 = m[0][0];
    let u12 = m[0][1];
    if u22.abs1() < smin {
        u22 = C64::new(smin, 0.0);
    }
    let mut r1 = rhs[0];
    let mut r2 = rhs[1] - l21 * r1;
    // overflow guard (dlaln2's: scale when |b| > bignum |u22| with |u22| < 1, likewise for u11)
    let mut s = 1.0;
    let bn = r1.abs1().max(r2.abs1());
    let un = u22.abs1();
    if un < 1.0 && bn > 1.0 && bn > bignum * un {
        s = 1.0 / bn;
        r1 = r1.scale(s);
        r2 = r2.scale(s);
    }
    let x2 = r2.div(u22);
    let mut t = r1 - u12 * x2;
    let tn = t.abs1();
    let un1 = u11.abs1();
    if un1 < 1.0 && tn > 1.0 && tn > bignum * un1 {
        let f = 1.0 / tn;
        s *= f;
        t = t.scale(f);
        let x2s = x2.scale(f);
        let x1 = t.div(u11);
        return (if swapped_cols { [x2s, x1] } else { [x1, x2s] }, s);
    }
    let x1 = t.div(u11);
    (if swapped_cols { [x2, x1] } else { [x1, x2] }, s)
}

struct Consts {
    smlnum: f64,
    bignum: f64,
}

fn consts(n: usize) -> Consts {
    let smlnum = SAFMIN * (n.max(1) as f64 / ULP);
    Consts { smlnum, bignum: (1.0 - ULP) / smlnum }
}

/// Block structure of T: start index and size of each diagonal block.
pub fn blocks(t: &[f64], n: usize) -> Vec<(usize, usize)> {
    let mut v = Vec::new();
    let mut j = 0;
    while j < n {
        if j + 1 < n && t[j + 1 + j * n] != 0.0 {
            v.push((j, 2));
            j += 2;
        } else {
            v.push((j, 1));
            j += 1;
        }
    }
    v
}

/// The eigenvalue of block (j, size): (re, im), im > 0 for the first of a pair.
fn block_eig(t: &[f64], n: usize, j: usize, sz: usize) -> C64 {
    if sz == 1 {
        C64::new(t[j + j * n], 0.0)
    } else {
        let wi = t[j + (j + 1) * n].abs().sqrt() * t[j + 1 + j * n].abs().sqrt();
        C64::new(t[j + j * n], wi)
    }
}

fn block_mat(t: &[f64], n: usize, j: usize, sz: usize) -> [f64; 4] {
    if sz == 1 {
        [t[j + j * n], 0.0, 0.0, 0.0]
    } else {
        [t[j + j * n], t[j + 1 + j * n], t[j + (j + 1) * n], t[j + 1 + (j + 1) * n]]
    }
}

/// Right eigenvectors X of T (n x n, ld n), dgeev layout, upper quasi-triangular (rows beyond each vector's
/// block are 0). Not normalized.
pub fn right(t: &[f64], n: usize, cancel: Cancel) -> Result<Vec<f64>, EigError> {
    let c = consts(n);
    let mut x = vec![0.0; n * n];
    // column norms of the strictly upper part
    let cnorm: Vec<f64> = (0..n).map(|j| (0..j).map(|i| t[i + j * n].abs()).sum()).collect();
    let bl = blocks(t, n);
    let mut xr = vec![0.0; n];
    let mut xi = vec![0.0; n];
    for (bi, &(ki, ksz)) in bl.iter().enumerate().rev() {
        if bi % 8 == 0 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let lam = block_eig(t, n, ki, ksz);
        let smin = (ULP * (lam.re.abs() + lam.im.abs())).max(c.smlnum);
        let top = ki + ksz; // entries 0..top
        xr[..top].iter_mut().for_each(|v| *v = 0.0);
        xi[..top].iter_mut().for_each(|v| *v = 0.0);
        let cplx = ksz == 2;
        if !cplx {
            xr[ki] = 1.0;
            for k in 0..ki {
                xr[k] = -t[k + ki * n];
            }
        } else {
            let b = t[ki + (ki + 1) * n];
            let cc = t[ki + 1 + ki * n];
            if b.abs() >= cc.abs() {
                xr[ki] = 1.0;
                xi[ki + 1] = lam.im / b;
            } else {
                xr[ki] = -lam.im / cc;
                xi[ki + 1] = 1.0;
            }
            xr[ki + 1] = 0.0;
            xi[ki] = 0.0;
            for k in 0..ki {
                xr[k] = -xr[ki] * t[k + ki * n];
                xi[k] = -xi[ki + 1] * t[k + (ki + 1) * n];
            }
        }
        // back substitution over the blocks above
        for &(j, jsz) in bl[..bi].iter().rev() {
            let a = block_mat(t, n, j, jsz);
            let b = if jsz == 1 { [C64::new(xr[j], xi[j]), C64::ZERO] } else { [C64::new(xr[j], xi[j]), C64::new(xr[j + 1], xi[j + 1])] };
            let lam_eff = if cplx { lam } else { C64::new(lam.re, 0.0) };
            let (sol, s) = solve_small(jsz, &a, false, lam_eff, b, smin, c.bignum);
            if s != 1.0 {
                for v in xr[..top].iter_mut() {
                    *v *= s;
                }
                for v in xi[..top].iter_mut() {
                    *v *= s;
                }
            }
            xr[j] = sol[0].re;
            xi[j] = sol[0].im;
            if jsz == 2 {
                xr[j + 1] = sol[1].re;
                xi[j + 1] = sol[1].im;
            }
            // overflow guard for the update
            let mut xnorm = sol[0].abs1();
            if jsz == 2 {
                xnorm = xnorm.max(sol[1].abs1());
            }
            let cn = if jsz == 2 { cnorm[j].max(cnorm[j + 1]) } else { cnorm[j] };
            if xnorm > 1.0 && cn > c.bignum / xnorm {
                let f = 1.0 / xnorm;
                for v in xr[..top].iter_mut() {
                    *v *= f;
                }
                for v in xi[..top].iter_mut() {
                    *v *= f;
                }
            }
            // update the rhs above: x[0..j] -= T[0..j, j..j+jsz] x_j
            for q in 0..jsz {
                let (pr, pi) = (xr[j + q], xi[j + q]);
                let col = &t[(j + q) * n..(j + q) * n + j];
                if pr != 0.0 {
                    for (v, &tv) in xr[..j].iter_mut().zip(col) {
                        *v -= pr * tv;
                    }
                }
                if cplx && pi != 0.0 {
                    for (v, &tv) in xi[..j].iter_mut().zip(col) {
                        *v -= pi * tv;
                    }
                }
            }
        }
        x[ki * n..ki * n + top].copy_from_slice(&xr[..top]);
        if cplx {
            x[(ki + 1) * n..(ki + 1) * n + top].copy_from_slice(&xi[..top]);
        }
    }
    Ok(x)
}

/// Left eigenvectors Y of T, dgeev layout: for a pair, u = Y[:, j] + i Y[:, j+1] satisfies u^H T = lambda u^H
/// with lambda = wr + i wi, wi > 0. Lower quasi-triangular (rows before each vector's block are 0).
pub fn left(t: &[f64], n: usize, cancel: Cancel) -> Result<Vec<f64>, EigError> {
    let c = consts(n);
    let mut y = vec![0.0; n * n];
    let cnorm: Vec<f64> = (0..n).map(|j| (0..j).map(|i| t[i + j * n].abs()).sum()).collect();
    let bl = blocks(t, n);
    let mut wr = vec![0.0f64; n];
    let mut wim = vec![0.0f64; n];
    for (bi, &(ki, ksz)) in bl.iter().enumerate() {
        if bi % 8 == 0 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let lam = block_eig(t, n, ki, ksz);
        let smin = (ULP * (lam.re.abs() + lam.im.abs())).max(c.smlnum);
        wr[ki..].iter_mut().for_each(|v| *v = 0.0);
        wim[ki..].iter_mut().for_each(|v| *v = 0.0);
        let cplx = ksz == 2;
        // w: right eigenvector of T^T for lambda; u = conj(w)
        if !cplx {
            wr[ki] = 1.0;
        } else {
            // T^T block [[a, c], [b, a]]: (-i wi) w1 + c w2 = 0
            let b = t[ki + (ki + 1) * n];
            let cc = t[ki + 1 + ki * n];
            if b.abs() >= cc.abs() {
                // use the second row: b w1 - i wi w2 = 0 -> w1 = i wi w2 / b, take w2 = 1
                wim[ki] = lam.im / b;
                wr[ki + 1] = 1.0;
            } else {
                wr[ki] = 1.0;
                wim[ki + 1] = lam.im / cc;
            }
        }
        let mut vmax = 1.0f64.max(wr[ki].abs() + wim[ki].abs());
        if cplx {
            vmax = vmax.max(wr[ki + 1].abs() + wim[ki + 1].abs());
        }
        let vcrit = c.bignum;
        let end = ki + ksz;
        for &(j, jsz) in bl[bi + 1..].iter() {
            // rhs_j = -sum_{m in ki..j} T[m, j] w_m (for each of the block's columns)
            let cn = if jsz == 2 { cnorm[j].max(cnorm[j + 1]) } else { cnorm[j] };
            if cn * vmax > vcrit {
                let f = 1.0 / vmax;
                for v in wr[ki..j].iter_mut() {
                    *v *= f;
                }
                for v in wim[ki..j].iter_mut() {
                    *v *= f;
                }
                vmax = 1.0;
            }
            let mut b = [C64::ZERO; 2];
            for (q, bq) in b.iter_mut().enumerate().take(jsz) {
                let col = &t[(j + q) * n + ki..(j + q) * n + j];
                let sr: f64 = col.iter().zip(&wr[ki..j]).map(|(p, q)| p * q).sum();
                let si: f64 = if cplx { col.iter().zip(&wim[ki..j]).map(|(p, q)| p * q).sum() } else { 0.0 };
                *bq = C64::new(-sr, -si);
            }
            let a = block_mat(t, n, j, jsz);
            let lam_eff = if cplx { lam } else { C64::new(lam.re, 0.0) };
            let (sol, s) = solve_small(jsz, &a, true, lam_eff, b, smin, c.bignum);
            if s != 1.0 {
                for v in wr[ki..j].iter_mut() {
                    *v *= s;
                }
                for v in wim[ki..j].iter_mut() {
                    *v *= s;
                }
            }
            wr[j] = sol[0].re;
            wim[j] = sol[0].im;
            vmax = vmax.max(sol[0].abs1());
            if jsz == 2 {
                wr[j + 1] = sol[1].re;
                wim[j + 1] = sol[1].im;
                vmax = vmax.max(sol[1].abs1());
            }
        }
        let _ = end;
        y[ki * n + ki..ki * n + n].copy_from_slice(&wr[ki..n]);
        if cplx {
            // u = conj(w)
            for (d, &s) in y[(ki + 1) * n + ki..(ki + 1) * n + n].iter_mut().zip(&wim[ki..n]) {
                *d = -s;
            }
        }
    }
    Ok(y)
}

/// Normalizes eigenvector columns in dgeev's way: unit 2-norm; for a pair (a group of two columns, the real and
/// imaginary parts), also rotates so that the component of largest modulus is real (imaginary part exactly 0).
/// `groups` are (first column, 1 or 2). The columns are expected with largest entry near 1 (gebak_vectors);
/// the norms are divided by, never inverted, so a subnormal norm cannot give an infinite factor.
pub fn normalize(v: &mut [f64], n: usize, groups: &[(usize, usize)]) {
    for &(j, cnt) in groups {
        if cnt == 1 || j + 1 >= n {
            let nrm = crate::blas::nrm2(&v[j * n..j * n + n]);
            if nrm > 0.0 {
                v[j * n..j * n + n].iter_mut().for_each(|x| *x /= nrm);
            }
        } else {
            let nr = crate::blas::nrm2(&v[j * n..j * n + n]);
            let ni = crate::blas::nrm2(&v[(j + 1) * n..(j + 1) * n + n]);
            let nrm = nr.hypot(ni);
            if nrm > 0.0 {
                v[j * n..(j + 2) * n].iter_mut().for_each(|x| *x /= nrm);
            }
            let mut k = 0;
            let mut best = -1.0;
            for i in 0..n {
                let m = v[i + j * n].hypot(v[i + (j + 1) * n]);
                if m > best {
                    best = m;
                    k = i;
                }
            }
            let (cs, sn, _) = crate::house::lartg(v[k + j * n], v[k + (j + 1) * n]);
            crate::house::rot(v, j * n, (j + 1) * n, 1, n, cs, sn);
            v[k + (j + 1) * n] = 0.0;
        }
    }
}
