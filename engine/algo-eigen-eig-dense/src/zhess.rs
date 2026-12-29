//! Householder reduction to upper Hessenberg form, A = Q H Q^H (zgehd2 / zgehrd with zlahr2-style panels
//! and a GEMM trailing update), and the formation of Q from the reflectors (zunghr, backward, blocked
//! with the compact WY form T of zlarft).

use crate::types::{cancelled, check_square, finite_out_c, Cancel, EigError, C64};
use crate::zutil::{larfg, max_abs, range_scale, zgemm, Op, ONE, ZERO};

/// The Hessenberg form H and, optionally, Q with A = Q H Q^H.
#[derive(Clone, Debug)]
pub struct ZHess {
    pub h: Vec<C64>,
    pub q: Option<Vec<C64>>,
}

/// Hessenberg reduction of A (n x n, column-major). Entries of H below the subdiagonal are exactly 0.
/// No balancing.
pub fn zhessenberg(a: &[C64], n: usize, want_q: bool, cancel: Cancel) -> Result<ZHess, EigError> {
    let nn = check_square(n, a.len())?;
    if a[..nn].iter().any(|z| !z.is_finite()) {
        return Err(EigError::NonFinite);
    }
    let mut h = a[..nn].to_vec();
    // scale into range by a power of 2 (as zgeev does before its reduction), so that no column norm
    // overflows for entries near f64::MAX; undone exactly afterwards
    let f = range_scale(max_abs(&h));
    if let Some(f) = f {
        h.iter_mut().for_each(|z| *z = z.scale(f));
    }
    let mut tau = vec![ZERO; n];
    gehrd(&mut h, n, 0, n, &mut tau, cancel)?;
    let q = if want_q { Some(unghr(&h, n, 0, n, &tau, cancel)?) } else { None };
    zero_below_sub(&mut h, n);
    if let Some(f) = f {
        let inv = 1.0 / f;
        h.iter_mut().for_each(|z| *z = z.scale(inv));
    }
    finite_out_c(&h)?;
    finite_out_c(q.as_deref().unwrap_or(&[]))?;
    Ok(ZHess { h, q })
}

/// Sets the entries below the subdiagonal (where the reflectors are stored) to zero.
pub(crate) fn zero_below_sub(h: &mut [C64], n: usize) {
    for j in 0..n {
        if j + 2 < n {
            for v in h[j * n + j + 2..j * n + n].iter_mut() {
                *v = ZERO;
            }
        }
    }
}

const NB: usize = 32;
const NX: usize = 128;

/// Reduces rows/columns ilo..ihi of A (n x n, ld n; A upper triangular outside that block, as after
/// balancing) to Hessenberg form. The reflector of column c (ilo <= c < ihi-1) is stored below the
/// subdiagonal of column c with an implicit 1 at row c+1; its tau in `tau[c]`.
pub(crate) fn gehrd(a: &mut [C64], n: usize, ilo: usize, ihi: usize, tau: &mut [C64], cancel: Cancel) -> Result<(), EigError> {
    if a.len() < n * n || tau.len() < n || ihi > n || ilo > ihi {
        return Err(EigError::BadArgument);
    }
    for t in tau.iter_mut() {
        *t = ZERO;
    }
    if ihi < ilo + 2 {
        return Ok(());
    }
    let mut c = ilo;
    if ihi - ilo > NX + NB {
        let mut ws = PanelWork::new(ihi, NB);
        while c + NB + NX < ihi {
            if cancelled(cancel) {
                return Err(EigError::Cancelled);
            }
            panel_step(a, n, c, ihi, tau, &mut ws, cancel)?;
            c += NB;
        }
    }
    let mut v = vec![ZERO; ihi];
    let mut w = vec![ZERO; n.max(ihi)];
    while c + 1 < ihi {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        hd2_step(a, n, c, ihi, tau, &mut v, &mut w);
        c += 1;
    }
    Ok(())
}

/// One unblocked step (zgehd2) on column c: reflector on rows c+1..ihi, applied from the right to
/// A(0..ihi, c+1..ihi) and its conjugate transpose from the left to A(c+1..ihi, c+1..n).
fn hd2_step(a: &mut [C64], n: usize, c: usize, ihi: usize, tau: &mut [C64], v: &mut [C64], w: &mut [C64]) {
    let m = ihi - c - 1; // >= 1
    let alpha = a[c + 1 + c * n];
    let (beta, t) = larfg(alpha, &mut a[c + 2 + c * n..ihi + c * n]);
    a[c + 1 + c * n] = beta;
    tau[c] = t;
    if t == ZERO {
        return;
    }
    let v = &mut v[..m];
    v[0] = ONE;
    v[1..].copy_from_slice(&a[c + 2 + c * n..ihi + c * n]);
    // right: w = A(0..ihi, c+1..ihi) v ; A -= t w v^H
    let w = &mut w[..ihi];
    for x in w.iter_mut() {
        *x = ZERO;
    }
    for (p, &vp) in v.iter().enumerate() {
        let col = &a[(c + 1 + p) * n..(c + 1 + p) * n + ihi];
        for (x, &y) in w.iter_mut().zip(col) {
            *x += y * vp;
        }
    }
    for (p, &vp) in v.iter().enumerate() {
        let s = -(t * vp.conj());
        let col = &mut a[(c + 1 + p) * n..(c + 1 + p) * n + ihi];
        for (x, &y) in col.iter_mut().zip(w.iter()) {
            *x += y * s;
        }
    }
    // left: A(c+1..ihi, j) -= conj(t) v (v^H A(c+1..ihi, j)), j in c+1..n
    let tc = t.conj();
    for j in c + 1..n {
        let col = &mut a[j * n + c + 1..j * n + ihi];
        let mut s = ZERO;
        for (x, &y) in col.iter().zip(v.iter()) {
            s += y.conj() * *x;
        }
        let s = -(tc * s);
        if s != ZERO {
            for (x, &y) in col.iter_mut().zip(v.iter()) {
                *x += y * s;
            }
        }
    }
}

/// Buffers of one panel: V (m x nb, explicit), T (nb x nb), Y (ihi x nb), plus scratch.
struct PanelWork {
    v: Vec<C64>,
    t: Vec<C64>,
    y: Vec<C64>,
    g: Vec<C64>,
    u: Vec<C64>,
    tmp: Vec<C64>,
}

impl PanelWork {
    fn new(ihi: usize, nb: usize) -> Self {
        PanelWork {
            v: vec![ZERO; ihi * nb],
            t: vec![ZERO; nb * nb],
            y: vec![ZERO; ihi * nb],
            g: vec![ZERO; nb],
            u: vec![ZERO; ihi],
            tmp: vec![ZERO; ihi * nb],
        }
    }
}

/// One blocked step: reduces columns p..p+NB (Quintana-Orti and van de Geijn's variant of the panel, as in
/// zlahr2), then updates the rest with GEMM: A := Q^H A Q with Q = I - V T V^H.
fn panel_step(a: &mut [C64], n: usize, p: usize, ihi: usize, tau: &mut [C64], ws: &mut PanelWork, cancel: Cancel) -> Result<(), EigError> {
    let b = NB;
    let m = ihi - p - 1; // rows p+1..ihi
    let ldy = ihi;
    let PanelWork { v, t, y, g, u, tmp } = ws;
    let v = &mut v[..m * b];
    let t = &mut t[..b * b];
    let y = &mut y[..ihi * b];
    for x in v.iter_mut() {
        *x = ZERO;
    }
    for x in t.iter_mut() {
        *x = ZERO;
    }
    for i in 0..b {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let col = p + i;
        if i > 0 {
            // right update of column col with the first i reflectors: a(p+1..ihi, col) -= Y_i V(i-1, 0..i)^H
            let vr = i - 1;
            {
                let acol = &mut a[col * n + p + 1..col * n + ihi];
                for j in 0..i {
                    let s = v[vr + j * m].conj();
                    if s != ZERO {
                        let ycol = &y[j * ldy + p + 1..j * ldy + ihi];
                        for (x, &yy) in acol.iter_mut().zip(ycol) {
                            *x -= yy * s;
                        }
                    }
                }
                // left: b -= V_i T_i^H (V_i^H b)
                let gw = &mut g[..i];
                for (j, gj) in gw.iter_mut().enumerate() {
                    let vc = &v[j * m..j * m + m];
                    let mut s = ZERO;
                    for (x, &vv) in acol.iter().zip(vc) {
                        s += vv.conj() * *x;
                    }
                    *gj = s;
                }
                // gw := T^H gw, T upper: (T^H g)[j] = sum_{k<=j} conj(T[k,j]) g[k]; descending j
                for j in (0..i).rev() {
                    let mut s = ZERO;
                    for kk in 0..=j {
                        s += t[kk + j * b].conj() * gw[kk];
                    }
                    gw[j] = s;
                }
                for (j, &gj) in gw.iter().enumerate() {
                    if gj != ZERO {
                        let vc = &v[j * m..j * m + m];
                        for (x, &vv) in acol.iter_mut().zip(vc) {
                            *x -= vv * gj;
                        }
                    }
                }
            }
        }
        // reflector on rows col+1..ihi of column col
        let alpha = a[col + 1 + col * n];
        let (beta, tt) = larfg(alpha, &mut a[col + 2 + col * n..ihi + col * n]);
        a[col + 1 + col * n] = beta;
        tau[col] = tt;
        // V(:, i): row i (matrix row col+1) = 1, rows below = the stored vector
        {
            let vc = &mut v[i * m..i * m + m];
            vc[i] = ONE;
            vc[i + 1..].copy_from_slice(&a[col + 2 + col * n..ihi + col * n]);
        }
        // u = A0(p+1..ihi, col+1..ihi) v_i  (columns col+1.. are still the block's original)
        let u = &mut u[..m];
        for x in u.iter_mut() {
            *x = ZERO;
        }
        // (the panel's main cost: four columns per pass over u, real and imaginary parts written out so the
        // loop vectorizes)
        let mut q = i;
        while q + 4 <= m {
            let (v0, v1, v2, v3) = (v[q + i * m], v[q + 1 + i * m], v[q + 2 + i * m], v[q + 3 + i * m]);
            let jc = p + 1 + q;
            let a0 = &a[jc * n + p + 1..jc * n + ihi];
            let a1 = &a[(jc + 1) * n + p + 1..(jc + 1) * n + ihi];
            let a2 = &a[(jc + 2) * n + p + 1..(jc + 2) * n + ihi];
            let a3 = &a[(jc + 3) * n + p + 1..(jc + 3) * n + ihi];
            for ((((x, c0), c1), c2), c3) in u.iter_mut().zip(a0).zip(a1).zip(a2).zip(a3) {
                let re = c0.re * v0.re - c0.im * v0.im + c1.re * v1.re - c1.im * v1.im + c2.re * v2.re - c2.im * v2.im + c3.re * v3.re - c3.im * v3.im;
                let im = c0.re * v0.im + c0.im * v0.re + c1.re * v1.im + c1.im * v1.re + c2.re * v2.im + c2.im * v2.re + c3.re * v3.im + c3.im * v3.re;
                x.re += re;
                x.im += im;
            }
            q += 4;
        }
        while q < m {
            let vq = v[q + i * m];
            if vq != ZERO {
                let jc = p + 1 + q; // matrix column
                let acol = &a[jc * n + p + 1..jc * n + ihi];
                for (x, &aa) in u.iter_mut().zip(acol) {
                    *x += aa * vq;
                }
            }
            q += 1;
        }
        // g = V_i^H v_i
        let gw = &mut g[..i];
        for (j, gj) in gw.iter_mut().enumerate() {
            let mut s = ZERO;
            for q in i..m {
                s += v[q + j * m].conj() * v[q + i * m];
            }
            *gj = s;
        }
        // u -= Y_i g ; Y(:, i) = tt u (rows p+1..ihi)
        for (j, &gj) in gw.iter().enumerate() {
            if gj != ZERO {
                let ycol = &y[j * ldy + p + 1..j * ldy + ihi];
                for (x, &yy) in u.iter_mut().zip(ycol) {
                    *x -= yy * gj;
                }
            }
        }
        {
            let ycol = &mut y[i * ldy + p + 1..i * ldy + ihi];
            for (x, &uu) in ycol.iter_mut().zip(u.iter()) {
                *x = tt * uu;
            }
        }
        // T(0..i, i) = -tt T_i g ; T(i,i) = tt
        for j in 0..i {
            let mut s = ZERO;
            for kk in j..i {
                s += t[j + kk * b] * gw[kk];
            }
            t[j + i * b] = -(tt * s);
        }
        t[i + i * b] = tt;
    }
    // Y_top = A0(0..=p, p+1..ihi) V T  (rows 0..p+1)
    let top = p + 1;
    {
        let tmp = &mut tmp[..top * b];
        zgemm(Op::N, Op::N, top, b, m, ONE, &a[(p + 1) * n..], n, v, m, ZERO, tmp, top);
        // y(0..top, :) = tmp T
        for j in 0..b {
            for r in 0..top {
                let mut s = ZERO;
                for kk in 0..=j {
                    s += tmp[r + kk * top] * t[kk + j * b];
                }
                y[r + j * ldy] = s;
            }
        }
    }
    // right update, rows 0..=p, columns p+1..ihi: A -= Y_top V^H
    zgemm(Op::N, Op::C, top, m, b, C64::new(-1.0, 0.0), y, ldy, v, m, ONE, &mut a[(p + 1) * n..], n);
    // right update, rows p+1..ihi, columns p+b..ihi: A -= Y_bot V(b-1.., :)^H
    let ncr = ihi - p - b;
    zgemm(Op::N, Op::C, m, ncr, b, C64::new(-1.0, 0.0), &y[p + 1..], ldy, &v[b - 1..], m, ONE, &mut a[(p + b) * n + p + 1..], n);
    // left update, rows p+1..ihi, columns p+b..n: C -= V T^H (V^H C)
    let ncl = n - p - b;
    if ncl > 0 {
        let mut wbuf = vec![ZERO; b * ncl];
        zgemm(Op::C, Op::N, b, ncl, m, ONE, v, m, &a[(p + b) * n + p + 1..], n, ZERO, &mut wbuf, b);
        // W := T^H W, column by column
        let mut colw = vec![ZERO; b];
        for jc in 0..ncl {
            let wc = &mut wbuf[jc * b..jc * b + b];
            for j in 0..b {
                let mut s = ZERO;
                for kk in 0..=j {
                    s += t[kk + j * b].conj() * wc[kk];
                }
                colw[j] = s;
            }
            wc.copy_from_slice(&colw);
        }
        zgemm(Op::N, Op::N, m, ncl, b, C64::new(-1.0, 0.0), v, m, &wbuf, b, ONE, &mut a[(p + b) * n + p + 1..], n);
    }
    Ok(())
}

/// Forms Q (n x n) = H(ilo) H(ilo+1) ... H(ihi-2) from the reflectors stored by `gehrd`, backward.
pub(crate) fn unghr(a: &[C64], n: usize, ilo: usize, ihi: usize, tau: &[C64], cancel: Cancel) -> Result<Vec<C64>, EigError> {
    if a.len() < n * n || tau.len() < n || ihi > n || ilo > ihi {
        return Err(EigError::BadArgument);
    }
    let mut q = vec![ZERO; n * n];
    for i in 0..n {
        q[i + i * n] = ONE;
    }
    if ihi < ilo + 2 {
        return Ok(q);
    }
    let nref = ihi - 1 - ilo; // reflectors c = ilo..ihi-1
    // blocks of reflectors [c0, c1); the last `rem` are applied unblocked first (they come last in Q)
    let blocked = nref > NX;
    let nblk_end = if blocked {
        let nbl = (nref - NX).div_ceil(NB);
        ilo + (nbl * NB).min(nref)
    } else {
        ilo
    };
    // unblocked: reflectors nblk_end..ihi-1, backward
    ung2r(a, n, ihi, tau, &mut q, nblk_end, ihi - 1, ihi, cancel)?;
    if blocked {
        let mut vb = vec![ZERO; n * NB];
        let mut tb = vec![ZERO; NB * NB];
        let mut wb = vec![ZERO; NB * n];
        let mut g = vec![ZERO; NB];
        let mut c1 = nblk_end;
        while c1 > ilo {
            if cancelled(cancel) {
                return Err(EigError::Cancelled);
            }
            let c0 = if c1 - ilo >= NB { c1 - NB } else { ilo };
            let b = c1 - c0;
            let m = ihi - c0 - 1; // rows c0+1..ihi
            let vm = &mut vb[..m * b];
            for x in vm.iter_mut() {
                *x = ZERO;
            }
            for jj in 0..b {
                let cc = c0 + jj;
                let vc = &mut vm[jj * m..jj * m + m];
                vc[jj] = ONE;
                vc[jj + 1..].copy_from_slice(&a[cc + 2 + cc * n..ihi + cc * n]);
            }
            // T (zlarft, forward, columnwise)
            let tm = &mut tb[..b * b];
            for x in tm.iter_mut() {
                *x = ZERO;
            }
            for i in 0..b {
                let ti = tau[c0 + i];
                let gw = &mut g[..i];
                for (j, gj) in gw.iter_mut().enumerate() {
                    let mut s = ZERO;
                    for q2 in i..m {
                        s += vm[q2 + j * m].conj() * vm[q2 + i * m];
                    }
                    *gj = s;
                }
                for j in 0..i {
                    let mut s = ZERO;
                    for kk in j..i {
                        s += tm[j + kk * b] * gw[kk];
                    }
                    tm[j + i * b] = -(ti * s);
                }
                tm[i + i * b] = ti;
            }
            // the columns of the later reflectors: Q(c0+1..ihi, c1+1..ihi) := (I - V T V^H) Q(...). The block's
            // own columns are formed one reflector at a time below (as zungqr/zung2r do): by WY, their tiny
            // entries came out as differences of O(1) terms (see hess.rs::orghr)
            let ncols = ihi - (c1 + 1);
            let off = (c1 + 1) * n + c0 + 1;
            let wm = &mut wb[..b * ncols];
            if ncols > 0 {
                zgemm(Op::C, Op::N, b, ncols, m, ONE, vm, m, &q[off..], n, ZERO, wm, b);
            }
            let mut colw = [ZERO; NB];
            for jc in 0..ncols {
                let wc = &mut wm[jc * b..jc * b + b];
                for j in 0..b {
                    let mut s = ZERO;
                    for kk in j..b {
                        s += tm[j + kk * b] * wc[kk];
                    }
                    colw[j] = s;
                }
                wc.copy_from_slice(&colw[..b]);
            }
            if ncols > 0 {
                zgemm(Op::N, Op::N, m, ncols, b, C64::new(-1.0, 0.0), vm, m, wm, b, ONE, &mut q[off..], n);
            }
            ung2r(a, n, ihi, tau, &mut q, c0, c1, c1 + 1, cancel)?;
            c1 = c0;
        }
    }
    Ok(q)
}

/// zung2r on reflectors lo..hi (reflector c acts on rows c+1..ihi; v = (1, a[c+2..ihi, c])), last first:
/// Q(c+1..ihi, c+1..jend) := (I - tau_c v v^H) Q(...), with Q holding the identity in the columns not yet
/// formed.
#[allow(clippy::too_many_arguments)]
fn ung2r(a: &[C64], n: usize, ihi: usize, tau: &[C64], q: &mut [C64], lo: usize, hi: usize, jend: usize, cancel: Cancel) -> Result<(), EigError> {
    let mut v = vec![ZERO; n];
    let mut c = hi;
    while c > lo {
        if (hi - c) % 32 == 31 && cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        c -= 1;
        let t = tau[c];
        if t == ZERO {
            continue;
        }
        let m = ihi - c - 1;
        let vv = &mut v[..m];
        vv[0] = ONE;
        vv[1..].copy_from_slice(&a[c + 2 + c * n..ihi + c * n]);
        for j in c + 1..jend {
            let col = &mut q[j * n + c + 1..j * n + ihi];
            let mut s = ZERO;
            for (x, &y) in col.iter().zip(vv.iter()) {
                s += y.conj() * *x;
            }
            let s = -(t * s);
            if s != ZERO {
                for (x, &y) in col.iter_mut().zip(vv.iter()) {
                    *x += y * s;
                }
            }
        }
    }
    Ok(())
}
