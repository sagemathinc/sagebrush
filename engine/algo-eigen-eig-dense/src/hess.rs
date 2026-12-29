//! Householder reduction to upper Hessenberg form, A = Q H Q^T (Golub and Van Loan §7.4.3), blocked as in
//! Quintana-Ortí and van de Geijn (2006) (the scheme of LAPACK's dlahr2/dgehrd): a panel of NB columns is
//! reduced with the right-hand update kept as Y = A V T, then the trailing matrix is updated with GEMMs.
//! Q is formed backward from the reflectors in compact-WY blocks (dorghr's idea).

use crate::blas::gemm;
use crate::house::{larfb_left, larfg, larft};
use crate::types::{cancelled, Cancel, EigError};

const NB: usize = 32;
const NX: usize = 128;

/// Reduces the n x n column-major `a` (ld n) in place, rows/columns ilo..ihi only (0-based half-open; the
/// rest is already triangular, as after balancing). On return the reflectors' vectors are stored below the
/// subdiagonal (as dgehrd stores them) and tau[i] for i in ilo..ihi-1 (others 0).
pub fn gehrd(a: &mut [f64], n: usize, ilo: usize, ihi: usize, tau: &mut [f64], cancel: Cancel) -> Result<(), EigError> {
    for t in tau.iter_mut() {
        *t = 0.0;
    }
    if ihi <= ilo + 1 || ihi > n || tau.len() + 1 < n {
        return Ok(());
    }
    let nh = ihi - ilo;
    let mut k = ilo;
    if nh > NX {
        // blocked panels while at least NX columns remain
        let mut y = vec![0.0; n * NB];
        let mut v = vec![0.0; n * NB];
        let mut t = vec![0.0; NB * NB];
        while k + NX < ihi - 1 {
            if cancelled(cancel) {
                return Err(EigError::Cancelled);
            }
            let ib = NB.min(ihi - 1 - k);
            panel(a, n, k, ib, ihi, tau, &mut y, &mut v, &mut t, cancel)?;
            k += ib;
        }
    }
    // unblocked tail
    let mut x = vec![0.0; n];
    for i in k..ihi - 1 {
        if i % 16 == 0 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let len = ihi - i - 1;
        let alpha = a[i + 1 + i * n];
        let (beta, ti) = larfg(alpha, &mut a[i + 2 + i * n..ihi + i * n]);
        tau[i] = ti;
        a[i + 1 + i * n] = 1.0;
        // v = a[i+1..ihi, i]
        x[..len].copy_from_slice(&a[i + 1 + i * n..ihi + i * n]);
        let v = &x[..len];
        // right: A[0..ihi, i+1..ihi] -= tau (A v) v^T
        if ti != 0.0 {
            let mut w = vec![0.0; ihi];
            for (q, &vq) in v.iter().enumerate() {
                let c = (i + 1 + q) * n;
                for r in 0..ihi {
                    w[r] += a[c + r] * vq;
                }
            }
            for (q, &vq) in v.iter().enumerate() {
                let c = (i + 1 + q) * n;
                let s = ti * vq;
                for r in 0..ihi {
                    a[c + r] -= w[r] * s;
                }
            }
            // left: A[i+1..ihi, i+1..n] -= tau v (v^T A)
            for c in i + 1..n {
                let col = &mut a[c * n + i + 1..c * n + ihi];
                let s: f64 = col.iter().zip(v).map(|(p, q)| p * q).sum();
                let s = s * ti;
                for (p, &q) in col.iter_mut().zip(v) {
                    *p -= s * q;
                }
            }
        }
        a[i + 1 + i * n] = beta;
    }
    Ok(())
}

/// One panel: reduces columns k..k+ib, updates the rest of rows/columns. Polls `cancel` before each column and
/// before each of the two trailing updates.
#[allow(clippy::too_many_arguments)]
fn panel(a: &mut [f64], n: usize, k: usize, ib: usize, ihi: usize, tau: &mut [f64], y: &mut [f64], v: &mut [f64], t: &mut [f64], cancel: Cancel) -> Result<(), EigError> {
    // V (rows 0..n, ib columns; rows below k+1 used), Y (n x ib, rows k+1..ihi during the panel), T (ib x ib)
    let m = ihi - k - 1; // rows k+1..ihi
    for x in v.iter_mut() {
        *x = 0.0;
    }
    for x in y.iter_mut() {
        *x = 0.0;
    }
    for x in t.iter_mut() {
        *x = 0.0;
    }
    let at = |i: usize, j: usize| i + j * n;
    let mut tmp = vec![0.0; ib];
    let mut col = vec![0.0; m];
    for i in 0..ib {
        // one column costs a GEMV over the trailing block, O(n^2)
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let j = k + i;
        if i > 0 {
            // right update of column j, rows k+1..ihi: a -= Y[:, 0..i] V[j, 0..i]^T
            for c in 0..i {
                let vjc = v[at(j, c)];
                if vjc != 0.0 {
                    let yc = &y[at(k + 1, c)..at(ihi, c)];
                    for (x, &yv) in a[at(k + 1, j)..at(ihi, j)].iter_mut().zip(yc) {
                        *x -= yv * vjc;
                    }
                }
            }
            // left update: b := (I - V T V^T)^T b = b - V T^T (V^T b), b = a[k+1..ihi, j]
            for c in 0..i {
                let mut s = 0.0;
                for r in k + 1..ihi {
                    s += v[at(r, c)] * a[at(r, j)];
                }
                tmp[c] = s;
            }
            // tmp := T^T tmp (T upper i x i, ld NB)
            for c in (0..i).rev() {
                let mut s = 0.0;
                for q in 0..=c {
                    s += t[q + c * NB] * tmp[q];
                }
                tmp[c] = s;
            }
            for c in 0..i {
                let s = tmp[c];
                if s != 0.0 {
                    for r in k + 1..ihi {
                        a[at(r, j)] -= v[at(r, c)] * s;
                    }
                }
            }
        }
        // reflector for a[j+1..ihi, j]
        let alpha = a[at(j + 1, j)];
        let (beta, ti) = larfg(alpha, &mut a[at(j + 2, j)..at(ihi, j)]);
        tau[j] = ti;
        v[at(j + 1, i)] = 1.0;
        for r in j + 2..ihi {
            v[at(r, i)] = a[at(r, j)];
        }
        a[at(j + 1, j)] = beta;
        for r in j + 2..ihi {
            a[at(r, j)] = 0.0; // kept in v; restored below
        }
        // Y[k+1..ihi, i] = tau (A[k+1..ihi, j+1..ihi] v_i - Y[:, 0..i] (V[:, 0..i]^T v_i))
        for x in col.iter_mut() {
            *x = 0.0;
        }
        // (the panel's main cost: a GEMV over the trailing columns, four columns at a time)
        {
            let vcol = &v[at(j + 1, i)..at(ihi, i)];
            let mut c = j + 1;
            while c + 4 <= ihi {
                let (v0, v1, v2, v3) = (vcol[c - j - 1], vcol[c - j], vcol[c - j + 1], vcol[c - j + 2]);
                let a0 = &a[at(k + 1, c)..at(ihi, c)];
                let a1 = &a[at(k + 1, c + 1)..at(ihi, c + 1)];
                let a2 = &a[at(k + 1, c + 2)..at(ihi, c + 2)];
                let a3 = &a[at(k + 1, c + 3)..at(ihi, c + 3)];
                for ((((x, p0), p1), p2), p3) in col.iter_mut().zip(a0).zip(a1).zip(a2).zip(a3) {
                    *x += p0 * v0 + p1 * v1 + p2 * v2 + p3 * v3;
                }
                c += 4;
            }
            while c < ihi {
                let vc = vcol[c - j - 1];
                let a0 = &a[at(k + 1, c)..at(ihi, c)];
                for (x, p0) in col.iter_mut().zip(a0) {
                    *x += p0 * vc;
                }
                c += 1;
            }
        }
        for c in 0..i {
            let mut s = 0.0;
            for r in j + 1..ihi {
                s += v[at(r, c)] * v[at(r, i)];
            }
            tmp[c] = s;
        }
        // T[0..i, i] = -tau T_{i-1} tmp, tmp = V_{i-1}^T v_i (dlarft's recurrence)
        let mut w = vec![0.0; i];
        for r in 0..i {
            let mut s = 0.0;
            for q in r..i {
                s += t[r + q * NB] * tmp[q];
            }
            w[r] = s;
        }
        for r in 0..i {
            t[r + i * NB] = -ti * w[r];
        }
        t[i + i * NB] = ti;
        // Y[:, i] = A V T[:, i] = A V_{i-1} T[0..i, i] + tau A v_i, and since Y_{i-1} = A V_{i-1} T_{i-1},
        // A V_{i-1} T[0..i, i] = -tau Y_{i-1} tmp: Y[:, i] = tau (A v_i - Y_{i-1} tmp). (A: the panel's
        // starting matrix; its columns j+1.. are still untouched here.)
        for (r, x) in col.iter().enumerate() {
            let rr = k + 1 + r;
            let mut s = *x;
            for c in 0..i {
                s -= y[at(rr, c)] * tmp[c];
            }
            y[at(rr, i)] = ti * s;
        }
    }
    // restore the reflectors below the subdiagonal (dgehrd's storage) and finish:
    // Y[0..k+1, :] = A[0..k+1, k+1..ihi] V T
    let top = k + 1;
    {
        let mut av = vec![0.0; top * ib];
        gemm(false, false, top, ib, m, 1.0, &a[at(0, k + 1)..], n, &v[k + 1..], n, 0.0, &mut av, top);
        for c in 0..ib {
            for r in 0..top {
                let mut s = 0.0;
                for q in 0..=c {
                    s += av[r + q * top] * t[q + c * NB];
                }
                y[at(r, c)] = s;
            }
        }
    }
    // right update of the panel columns' top rows: A[0..top, k+i] -= Y[0..top, 0..i] V[k+i, 0..i]^T
    for i in 1..ib {
        let j = k + i;
        for c in 0..i {
            let vjc = v[at(j, c)];
            if vjc != 0.0 {
                for r in 0..top {
                    a[at(r, j)] -= y[at(r, c)] * vjc;
                }
            }
        }
    }
    let kb = k + ib; // first trailing column
    // trailing right update: A[0..ihi, kb..ihi] -= Y V[kb..ihi, :]^T
    if kb < ihi {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let ncols = ihi - kb;
        let tail = &mut a[kb * n..];
        gemm(false, true, ihi, ncols, ib, -1.0, y, n, &v[kb..], n, 1.0, tail, n);
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        // left update of A[k+1..ihi, kb..n]
        let mut tt = vec![0.0; ib * ib];
        for c in 0..ib {
            for r in 0..ib {
                tt[r + c * ib] = t[r + c * NB];
            }
        }
        let ncols2 = n - kb;
        larfb_left(true, m, ncols2, ib, &v[k + 1..], n, &tt, &mut tail[k + 1..], n);
    }
    // store the reflector vectors below the subdiagonal
    for i in 0..ib {
        let j = k + i;
        for r in j + 2..ihi {
            a[at(r, j)] = v[at(r, i)];
        }
    }
    Ok(())
}

/// Forms Q (n x n, ld n) from gehrd's reflectors in `a` and `tau` (dorghr): Q = H_ilo ... H_{ihi-2}.
pub fn orghr(a: &[f64], n: usize, ilo: usize, ihi: usize, tau: &[f64], cancel: Cancel) -> Result<Vec<f64>, EigError> {
    let mut q = vec![0.0; n * n];
    for i in 0..n {
        q[i + i * n] = 1.0;
    }
    if ihi <= ilo + 1 {
        return Ok(q);
    }
    // dorgqr's split (LAPACK 3.12): with k reflectors, the first kk = ki + NB (ki = ((k - NX - 1)/NB) NB)
    // are applied in blocks of NB by compact WY, the rest are formed one by one (dorg2r); below NX all are.
    // Round 1 formed every column by WY, I - V T V^T, which computes the tiny entries of Q for a graded
    // matrix as differences of O(1) terms: the eigenvectors of row-graded matrices came out up to 100 times
    // less accurate than dgeev's (a reviewer's measurement). dorg2r forms column i+1 as -tau v (relative accuracy).
    let k = ihi - 1 - ilo;
    let kk = if k > NX { (((k - NX - 1) / NB) * NB + NB).min(k) } else { 0 };
    org2r(a, n, ihi, tau, &mut q, ilo + kk, ihi - 1, ihi);
    if kk == 0 {
        return Ok(q);
    }
    let mut v = vec![0.0; n * NB];
    let mut s = ilo + kk - NB;
    loop {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let e = s + NB;
        let kb = NB;
        let r0 = s + 1; // rows r0..ihi
        let m = ihi - r0;
        if e + 1 < ihi {
            // V: m x kb, column c is reflector s+c: 1 at row s+c+1, a[r, s+c] below
            for x in v[..m * kb].iter_mut() {
                *x = 0.0;
            }
            for c in 0..kb {
                let col = s + c;
                v[(col + 1 - r0) + c * m] = 1.0;
                for r in col + 2..ihi {
                    v[(r - r0) + c * m] = a[r + col * n];
                }
            }
            let mut tt = vec![0.0; kb * kb];
            larft(m, kb, &v, m, &tau[s..e], &mut tt);
            // the columns of the later reflectors, e+1..ihi: Q[r0..ihi, e+1..ihi] := (I - V T V^T) Q[...]
            let ncols = ihi - (e + 1);
            let qsub = &mut q[r0 + (e + 1) * n..];
            larfb_left(false, m, ncols, kb, &v, m, &tt, qsub, n);
        }
        // the block's own columns s+1..=e, one reflector at a time
        org2r(a, n, ihi, tau, &mut q, s, e, e + 1);
        if s == ilo {
            break;
        }
        s -= NB;
    }
    Ok(q)
}

/// dorg2r on reflectors lo..hi (reflector i acts on rows i+1..ihi, its v stored below the subdiagonal of
/// column i of `a`): forms columns i+1 of Q, last reflector first, applying each to the already formed
/// columns i+2..cend. Q must hold the identity in these columns on entry.
#[allow(clippy::too_many_arguments)]
fn org2r(a: &[f64], n: usize, ihi: usize, tau: &[f64], q: &mut [f64], lo: usize, hi: usize, cend: usize) {
    for i in (lo..hi).rev() {
        let c = i + 1;
        let t = tau[i];
        let vcol = &a[i * n..i * n + ihi];
        // H(i) on Q[c..ihi, c+1..cend]: v = (1, a[c+1..ihi, i])
        if t != 0.0 {
            for cc in c + 1..cend {
                let col = &mut q[cc * n..cc * n + ihi];
                let mut s = col[c];
                for r in c + 1..ihi {
                    s += vcol[r] * col[r];
                }
                let s = s * t;
                col[c] -= s;
                for r in c + 1..ihi {
                    col[r] -= s * vcol[r];
                }
            }
        }
        for r in c + 1..ihi {
            q[r + c * n] = -t * vcol[r];
        }
        q[c + c * n] = 1.0 - t;
        for r in 0..c {
            q[r + c * n] = 0.0;
        }
    }
}
