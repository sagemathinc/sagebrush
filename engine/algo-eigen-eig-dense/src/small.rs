//! Small kernels of the real Schur form: the standardization of a 2x2 block (dlanv2's definition: equal
//! diagonal and opposite-signed off-diagonal for complex eigenvalues, upper triangular for real ones), the
//! swap of adjacent 1x1/2x2 diagonal blocks by the direct method of Bai and Demmel (1993) with its stability
//! test, and the reordering built from it (trexc).

use crate::blas::{SAFMIN, ULP};
use crate::house::{larfg, lartg, rot};

/// The result of [`lanv2`]: the standardized block [a b; c d], its eigenvalues and the rotation (cs, sn)
/// with [a b; c d] = [cs -sn; sn cs]^T [A B; C D] [cs -sn; sn cs].
#[derive(Clone, Copy, Debug)]
pub struct Std2 {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub rt1r: f64,
    pub rt1i: f64,
    pub rt2r: f64,
    pub rt2i: f64,
    pub cs: f64,
    pub sn: f64,
}

/// Schur factorization of a real 2x2 nonsymmetric matrix in standardized form (LAPACK 3.12 dlanv2).
pub fn lanv2(a: f64, b: f64, c: f64, d: f64) -> Std2 {
    const MULTPL: f64 = 4.0;
    let eps = ULP;
    // 2^-485 = 2^int(log2(safmin/eps)/2)
    let safmn2 = 2f64.powi(-485);
    let safmx2 = 1.0 / safmn2;
    let (mut a, mut b, mut c, mut d) = (a, b, c, d);
    let (cs, sn);
    if c == 0.0 {
        cs = 1.0;
        sn = 0.0;
    } else if b == 0.0 {
        // swap rows and columns
        cs = 0.0;
        sn = 1.0;
        let temp = d;
        d = a;
        a = temp;
        b = -c;
        c = 0.0;
    } else if a - d == 0.0 && b.signum() != c.signum() {
        cs = 1.0;
        sn = 0.0;
    } else {
        let temp = a - d;
        let mut p = 0.5 * temp;
        let bcmax = b.abs().max(c.abs());
        let bcmis = b.abs().min(c.abs()) * 1f64.copysign(b) * 1f64.copysign(c);
        let mut scale = p.abs().max(bcmax);
        let mut z = (p / scale) * p + (bcmax / scale) * bcmis;
        // dlanv2's test is absolute (z carries the units of the entries): the real front ends therefore bring
        // max|a| into [1, 2) by a power of 2 before the QR iteration (SPEC.md D6), so that the branch taken,
        // and with it the order of the eigenvalues and the signs of the vectors, is that of the unscaled
        // problem at every scale. A relative test here made the QR fail to converge on some matrices that
        // dlanv2's own test handles.
        if z >= MULTPL * eps {
            // real eigenvalues: compute a and d
            z = p + (scale.sqrt() * z.sqrt()).copysign(p);
            a = d + z;
            d -= (bcmax / z) * bcmis;
            let tau = c.hypot(z);
            cs = z / tau;
            sn = c / tau;
            b -= c;
            c = 0.0;
        } else {
            // complex eigenvalues, or real (almost) equal eigenvalues: make the diagonal equal
            let mut count = 0;
            let mut sigma = b + c;
            let mut temp = temp;
            loop {
                count += 1;
                scale = temp.abs().max(sigma.abs());
                if scale >= safmx2 {
                    sigma *= safmn2;
                    temp *= safmn2;
                    if count <= 20 {
                        continue;
                    }
                }
                if scale <= safmn2 {
                    sigma *= safmx2;
                    temp *= safmx2;
                    if count <= 20 {
                        continue;
                    }
                }
                break;
            }
            p = 0.5 * temp;
            let mut tau = sigma.hypot(temp);
            let mut cs1 = (0.5 * (1.0 + sigma.abs() / tau)).sqrt();
            let mut sn1 = -(p / (tau * cs1)) * 1f64.copysign(sigma);
            // [aa bb; cc dd] = [a b; c d] [cs1 -sn1; sn1 cs1]
            let aa = a * cs1 + b * sn1;
            let bb = -a * sn1 + b * cs1;
            let cc = c * cs1 + d * sn1;
            let dd = -c * sn1 + d * cs1;
            // [a b; c d] = [cs1 sn1; -sn1 cs1] [aa bb; cc dd]
            a = aa * cs1 + cc * sn1;
            b = bb * cs1 + dd * sn1;
            c = -aa * sn1 + cc * cs1;
            d = -bb * sn1 + dd * cs1;
            let temp2 = 0.5 * (a + d);
            a = temp2;
            d = temp2;
            if c != 0.0 {
                if b != 0.0 {
                    if b.signum() == c.signum() {
                        // real eigenvalues: reduce to upper triangular form
                        let sab = b.abs().sqrt();
                        let sac = c.abs().sqrt();
                        p = (sab * sac).copysign(c);
                        tau = 1.0 / (b + c).abs().sqrt();
                        a = temp2 + p;
                        d = temp2 - p;
                        b -= c;
                        c = 0.0;
                        let cs2 = sab * tau;
                        let sn2 = sac * tau;
                        let t = cs1 * cs2 - sn1 * sn2;
                        sn1 = cs1 * sn2 + sn1 * cs2;
                        cs1 = t;
                    }
                } else {
                    b = -c;
                    c = 0.0;
                    let t = cs1;
                    cs1 = -sn1;
                    sn1 = t;
                }
            }
            cs = cs1;
            sn = sn1;
        }
    }
    let (rt1r, rt2r) = (a, d);
    let (rt1i, rt2i) = if c == 0.0 {
        (0.0, 0.0)
    } else {
        let r = b.abs().sqrt() * c.abs().sqrt();
        (r, -r)
    };
    Std2 { a, b, c, d, rt1r, rt1i, rt2r, rt2i, cs, sn }
}

/// A matrix to which the same column transformations are applied (Schur vectors): (data, ld, rows).
pub type QMat<'a> = Option<(&'a mut [f64], usize, usize)>;

/// Standardizes the 2x2 block at (j, j+1) of the n x n quasi-triangular t (ld), applying the rotation to the
/// rest of rows j, j+1 (columns j+2..n), columns j, j+1 (rows 0..j) and to q. Returns the block's standard
/// form.
pub fn std_block(t: &mut [f64], ld: usize, n: usize, j: usize, q: &mut QMat) -> Std2 {
    let at = |i: usize, k: usize| i + k * ld;
    let s = lanv2(t[at(j, j)], t[at(j, j + 1)], t[at(j + 1, j)], t[at(j + 1, j + 1)]);
    t[at(j, j)] = s.a;
    t[at(j, j + 1)] = s.b;
    t[at(j + 1, j)] = s.c;
    t[at(j + 1, j + 1)] = s.d;
    if j + 2 < n {
        rot(t, at(j, j + 2), at(j + 1, j + 2), ld, n - j - 2, s.cs, s.sn);
    }
    rot(t, at(0, j), at(0, j + 1), 1, j, s.cs, s.sn);
    if let Some((qd, ldq, nq)) = q {
        rot(qd, j * *ldq, (j + 1) * *ldq, 1, *nq, s.cs, s.sn);
    }
    s
}

/// Solves A11 X - X A22 = scale * B for p x p A11, q x q A22, p x q B (p, q in {1, 2}), all column-major
/// with their own leading dimension = their row count, through the (pq x pq) Kronecker system with complete
/// pivoting; tiny pivots are replaced by smin (a perturbation of size smin, as dlasy2 does) and scale <= 1
/// prevents overflow. Returns (X column-major p x q, scale).
pub fn sylv_small(p: usize, q: usize, a11: &[f64], a22: &[f64], b: &[f64]) -> ([f64; 4], f64) {
    let m = p * q;
    let mut k = [[0.0f64; 4]; 4];
    let mut rhs = [0.0f64; 4];
    for j in 0..q {
        for i in 0..p {
            let row = i + j * p;
            for kk in 0..p {
                k[row][kk + j * p] += a11[i + kk * p];
            }
            for l in 0..q {
                k[row][i + l * p] -= a22[l + j * q];
            }
            rhs[row] = b[i + j * p];
        }
    }
    let eps = ULP;
    let smlnum = SAFMIN / eps;
    let mut kmax = 0.0f64;
    for r in k.iter().take(m) {
        for &v in r.iter().take(m) {
            kmax = kmax.max(v.abs());
        }
    }
    let smin = (eps * kmax).max(smlnum);
    let mut colp = [0usize, 1, 2, 3];
    let mut scale = 1.0;
    // elimination with complete pivoting
    for s in 0..m {
        let (mut pr, mut pc, mut pv) = (s, s, -1.0f64);
        for (r, row) in k.iter().enumerate().take(m).skip(s) {
            for (c, &v) in row.iter().enumerate().take(m).skip(s) {
                if v.abs() > pv {
                    pv = v.abs();
                    pr = r;
                    pc = c;
                }
            }
        }
        k.swap(s, pr);
        rhs.swap(s, pr);
        if pc != s {
            for row in k.iter_mut() {
                row.swap(s, pc);
            }
            colp.swap(s, pc);
        }
        if k[s][s].abs() < smin {
            k[s][s] = smin;
        }
        for r in s + 1..m {
            let f = k[r][s] / k[s][s];
            if f != 0.0 {
                for c in s..m {
                    k[r][c] -= f * k[s][c];
                }
                rhs[r] -= f * rhs[s];
            }
        }
    }
    // scale against overflow in the back substitution
    let bmax = rhs.iter().take(m).fold(0.0f64, |a, &v| a.max(v.abs()));
    let pmin = (0..m).fold(f64::INFINITY, |a, s| a.min(k[s][s].abs()));
    if 8.0 * smlnum * bmax > pmin {
        scale = 0.125 / bmax;
        rhs.iter_mut().for_each(|v| *v *= scale);
    }
    let mut y = [0.0f64; 4];
    for s in (0..m).rev() {
        let mut acc = rhs[s];
        for c in s + 1..m {
            acc -= k[s][c] * y[c];
        }
        y[s] = acc / k[s][s];
    }
    let mut x = [0.0f64; 4];
    for s in 0..m {
        x[colp[s]] = y[s];
    }
    (x, scale)
}

/// Swaps the adjacent diagonal blocks of sizes n1 (at j1) and n2 (at j1+n1) of the quasi-triangular t
/// (n x n, ld), updating q. Returns false (and leaves t, q unchanged) when the swap would not be backward
/// stable (dlaexc's test: the would-be zero block exceeds max(10 eps |D|_max, safmin/eps)).
pub fn swap(t: &mut [f64], ld: usize, n: usize, j1: usize, n1: usize, n2: usize, q: &mut QMat) -> bool {
    let at = |i: usize, k: usize| i + k * ld;
    if n == 0 || n1 == 0 || n2 == 0 || n1 > 2 || n2 > 2 || j1 + n1 + n2 > n {
        return true;
    }
    if n1 == 1 && n2 == 1 {
        let (j2, t11, t22) = (j1 + 1, t[at(j1, j1)], t[at(j1 + 1, j1 + 1)]);
        let (cs, sn, _) = lartg(t[at(j1, j2)], t22 - t11);
        if j1 + 2 < n {
            rot(t, at(j1, j1 + 2), at(j2, j1 + 2), ld, n - j1 - 2, cs, sn);
        }
        rot(t, at(0, j1), at(0, j2), 1, j1, cs, sn);
        t[at(j1, j1)] = t22;
        t[at(j2, j2)] = t11;
        if let Some((qd, ldq, nq)) = q {
            rot(qd, j1 * *ldq, j2 * *ldq, 1, *nq, cs, sn);
        }
        return true;
    }
    let nd = n1 + n2;
    let mut d = [0.0f64; 16];
    for c in 0..nd {
        for r in 0..nd {
            d[r + c * 4] = t[at(j1 + r, j1 + c)];
        }
    }
    let dnorm = d.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let eps = ULP;
    let thresh = (10.0 * eps * dnorm).max(SAFMIN / eps);
    let mut a11 = [0.0; 4];
    let mut a22 = [0.0; 4];
    let mut b = [0.0; 4];
    for c in 0..n1 {
        for r in 0..n1 {
            a11[r + c * n1] = d[r + c * 4];
        }
    }
    for c in 0..n2 {
        for r in 0..n2 {
            a22[r + c * n2] = d[n1 + r + (n1 + c) * 4];
        }
    }
    for c in 0..n2 {
        for r in 0..n1 {
            b[r + c * n1] = d[r + (n1 + c) * 4];
        }
    }
    let (x, scale) = sylv_small(n1, n2, &a11, &a22, &b);
    // M = [-X; scale I] (nd x n2); Householder QR: reflectors (v_k, tau_k), k < n2, v_k over rows k..nd
    let mut mm = [0.0f64; 8];
    for c in 0..n2 {
        for r in 0..n1 {
            mm[r + c * 4] = -x[r + c * n1];
        }
        mm[n1 + c + c * 4] = scale;
    }
    let mut refl: [([f64; 4], f64, usize); 2] = [([0.0; 4], 0.0, 0); 2];
    for kq in 0..n2 {
        let len = nd - kq;
        let mut v = [0.0f64; 4];
        let alpha = mm[kq + kq * 4];
        let mut tail = [0.0f64; 3];
        for r in 1..len {
            tail[r - 1] = mm[kq + r + kq * 4];
        }
        let (beta, tau) = larfg(alpha, &mut tail[..len - 1]);
        v[0] = 1.0;
        v[1..len].copy_from_slice(&tail[..len - 1]);
        mm[kq + kq * 4] = beta;
        // apply to the remaining columns of M
        for c in kq + 1..n2 {
            let mut s = 0.0;
            for r in 0..len {
                s += v[r] * mm[kq + r + c * 4];
            }
            for r in 0..len {
                mm[kq + r + c * 4] -= tau * s * v[r];
            }
        }
        refl[kq] = (v, tau, len);
    }
    // D := Q^T D Q on the copy, then test
    let apply_left = |dd: &mut [f64; 16], (v, tau, len): ([f64; 4], f64, usize), off: usize| {
        for c in 0..nd {
            let mut s = 0.0;
            for r in 0..len {
                s += v[r] * dd[off + r + c * 4];
            }
            for r in 0..len {
                dd[off + r + c * 4] -= tau * s * v[r];
            }
        }
    };
    let apply_right = |dd: &mut [f64; 16], (v, tau, len): ([f64; 4], f64, usize), off: usize| {
        for r in 0..nd {
            let mut s = 0.0;
            for c in 0..len {
                s += dd[r + (off + c) * 4] * v[c];
            }
            for c in 0..len {
                dd[r + (off + c) * 4] -= tau * s * v[c];
            }
        }
    };
    for (kq, rf) in refl.iter().enumerate().take(n2) {
        apply_left(&mut d, *rf, kq);
        apply_right(&mut d, *rf, kq);
    }
    let mut lower = 0.0f64;
    for c in 0..n2 {
        for r in n2..nd {
            lower = lower.max(d[r + c * 4].abs());
        }
    }
    if !(lower <= thresh) {
        return false;
    }
    // accepted: apply to t and q
    for (kq, (v, tau, len)) in refl.iter().enumerate().take(n2) {
        let r0 = j1 + kq;
        // left on rows r0..r0+len, columns j1..n
        for c in j1..n {
            let mut s = 0.0;
            for r in 0..*len {
                s += v[r] * t[at(r0 + r, c)];
            }
            let s = s * tau;
            for r in 0..*len {
                t[at(r0 + r, c)] -= s * v[r];
            }
        }
        // right on columns r0..r0+len, rows 0..j1+nd
        for r in 0..j1 + nd {
            let mut s = 0.0;
            for c in 0..*len {
                s += t[at(r, r0 + c)] * v[c];
            }
            let s = s * tau;
            for c in 0..*len {
                t[at(r, r0 + c)] -= s * v[c];
            }
        }
        if let Some((qd, ldq, nq)) = q {
            for r in 0..*nq {
                let mut s = 0.0;
                for c in 0..*len {
                    s += qd[r + (r0 + c) * *ldq] * v[c];
                }
                let s = s * tau;
                for c in 0..*len {
                    qd[r + (r0 + c) * *ldq] -= s * v[c];
                }
            }
        }
    }
    for c in 0..n2 {
        for r in n2..nd {
            t[at(j1 + r, j1 + c)] = 0.0;
        }
    }
    // zero what lies below the new blocks' structure
    if n2 == 1 {
        // new 1x1 then the old n1 block
    }
    if n1 == 1 && n2 == 2 {
        // new 2x2 at j1, 1x1 at j1+2: nothing else below
    }
    if n2 == 2 {
        std_block(t, ld, n, j1, q);
    }
    if n1 == 2 {
        // the old block, now at j1+n2: zero any fill below its subdiagonal is already done above
        std_block(t, ld, n, j1 + n2, q);
    }
    true
}

/// Block size at position j of quasi-triangular t (n x n, ld): 2 if t[j+1, j] != 0.
#[inline]
fn bsize(t: &[f64], ld: usize, n: usize, j: usize) -> usize {
    if j + 1 < n && t[j + 1 + j * ld] != 0.0 {
        2
    } else {
        1
    }
}

/// Moves the diagonal block starting at (or containing) ifst to position ilst by adjacent swaps (dtrexc's
/// semantics, simplified: a moving 2x2 block that splits into two real eigenvalues is moved no further).
/// Returns (ok, final position of the moved block). `ok` is false when a swap was refused; t and q are then
/// still a valid (orthogonally similar) quasi-triangular pair.
pub fn trexc(t: &mut [f64], ld: usize, n: usize, ifst: usize, ilst: usize, q: &mut QMat) -> (bool, usize) {
    if n <= 1 || ifst >= n || ilst >= n {
        return (true, ifst.min(n.saturating_sub(1)));
    }
    let mut ifst = ifst;
    if ifst > 0 && t[ifst + (ifst - 1) * ld] != 0.0 {
        ifst -= 1;
    }
    let nbf = bsize(t, ld, n, ifst);
    let mut ilst = ilst;
    if ilst > 0 && t[ilst + (ilst - 1) * ld] != 0.0 {
        ilst -= 1;
    }
    let nbl = bsize(t, ld, n, ilst);
    if ifst == ilst {
        return (true, ilst);
    }
    let mut here = ifst;
    if ifst < ilst {
        // move down
        if nbf == 2 && nbl == 1 {
            ilst = ilst.saturating_sub(1);
        }
        if nbf == 1 && nbl == 2 {
            ilst += 1;
        }
        let mut nb = nbf;
        let mut guard = 0;
        while here < ilst && guard < 4 * n {
            guard += 1;
            let nxt = here + nb;
            if nxt >= n {
                break;
            }
            let nbnext = bsize(t, ld, n, nxt);
            if !swap(t, ld, n, here, nb, nbnext, q) {
                return (false, here);
            }
            here += nbnext;
            if nb == 2 && bsize(t, ld, n, here) == 1 {
                // the moving block split
                return (true, here);
            }
            nb = bsize(t, ld, n, here).min(nb);
        }
    } else {
        // move up
        let nb = nbf;
        let mut guard = 0;
        while here > ilst && guard < 4 * n {
            guard += 1;
            let nbprev = if here >= 2 && t[here - 1 + (here - 2) * ld] != 0.0 { 2 } else { 1 };
            if here < nbprev {
                break;
            }
            let prev = here - nbprev;
            if !swap(t, ld, n, prev, nbprev, nb, q) {
                return (false, here);
            }
            here = prev;
            if nb == 2 && bsize(t, ld, n, here) == 1 {
                return (true, here);
            }
        }
    }
    (true, here)
}
