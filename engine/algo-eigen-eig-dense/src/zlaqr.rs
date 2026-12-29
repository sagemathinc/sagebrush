//! Complex Hessenberg QR for larger matrices, in the structure of LAPACK's zlaqr0: aggressive early deflation
//! (Braman, Byers and Mathias 2002, part II; zlaqr3) alternating with multishift QR sweeps (part I).
//!
//! The sweep is our own variant of zlaqr5: the ns shifts are chased as a train of single-shift bulges (2x2
//! reflectors, as in zlahqr) spaced 3 rows apart, which makes the pipelined sweep equal (in exact arithmetic)
//! to ns consecutive single-shift sweeps. The train is chased through a window at a time; inside the window
//! the reflectors update H directly and are accumulated in a unitary U. The parts of H and Z outside the window
//! receive U by GEMM (level 3). Blocks below NMIN = 75 use zlahqr (`zqr::lahqr`).

use crate::types::{cancelled, exponent, ldexp, Cancel, EigError, C64};
use crate::zhess::{gehrd, unghr};
use crate::zqr::{lahqr, ZRows};
use crate::zutil::{cabs1, larfg, zgemm, Op, ONE, SAFMIN, ULP, ZERO};

const NMIN: usize = 75;
const NIBBLE: usize = 14;
const KEXNW: usize = 5;
const KEXSH: usize = 6;
const WILK1: f64 = 0.75;

/// LAPACK's iparmq recommendation for the number of shifts.
fn ns_param(nh: usize) -> usize {
    let ns = if nh < 30 {
        2
    } else if nh < 60 {
        4
    } else if nh < 150 {
        10
    } else if nh < 590 {
        let l = ((nh as f64).ln() / 2f64.ln()).round().max(1.0) as usize;
        (nh / l).max(10)
    } else if nh < 3000 {
        64
    } else if nh < 6000 {
        128
    } else {
        256
    };
    (ns - ns % 2).max(2)
}

/// The deflation window size (iparmq INWIN, KNWSWP = 500).
fn nw_param(nh: usize) -> usize {
    let ns = ns_param(nh);
    if nh <= 500 {
        ns
    } else {
        3 * ns / 2
    }
}

/// Schur form (wantt) or eigenvalues of the Hessenberg block ilo..ihi of H, as `lahqr` but faster for
/// large blocks. Errors: NoConvergence { index } (1-based, eigenvalues index..ihi converged), Cancelled.
#[allow(clippy::too_many_arguments)]
pub(crate) fn hqr(wantt: bool, h: &mut [C64], n: usize, ilo: usize, ihi: usize, w: &mut [C64], zr: Option<ZRows>, cancel: Cancel) -> Result<(), EigError> {
    if ihi < ilo + NMIN || n < NMIN {
        let mut zr = zr;
        let reb = zr.as_mut().map(|z| ZRows { z: &mut *z.z, lo: z.lo, hi: z.hi });
        return match lahqr(wantt, h, n, ilo, ihi, w, reb, cancel) {
            // zhseqr 3.12: "A rare ZLAHQR failure! ZLAQR0 sometimes succeeds when ZLAHQR fails." The
            // unconverged block ilo..index is retried with the multishift iteration and aggressive early
            // deflation, padded with zeros to order NL = 49 when n is smaller.
            Err(EigError::NoConvergence { index }) if index > ilo && index <= ihi => retry_small(wantt, h, n, ilo, index, w, zr, cancel),
            r => r,
        };
    }
    hqr_impl(wantt, h, n, ilo, ihi, w, zr, cancel)
}

/// The deflation window's Schur form (zlaqr3 calls zlahqr, or zlaqr4 for large windows): zlahqr below NMIN,
/// the multishift iteration above, and no retry after a zlahqr failure (the unconverged part counts as
/// undeflatable, INFQR). Windows are at most (n-1)/3, so the recursion through AED is shallow.
fn hqr_window(t: &mut [C64], jw: usize, sh: &mut [C64], zr: Option<ZRows>, cancel: Cancel) -> Result<(), EigError> {
    if jw < NMIN {
        lahqr(true, t, jw, 0, jw, sh, zr, cancel)
    } else {
        hqr_impl(true, t, jw, 0, jw, sh, zr, cancel)
    }
}

const NL: usize = 49;

#[allow(clippy::too_many_arguments)]
fn retry_small(wantt: bool, h: &mut [C64], n: usize, ilo: usize, kend: usize, w: &mut [C64], zr: Option<ZRows>, cancel: Cancel) -> Result<(), EigError> {
    if n >= NL {
        return hqr_impl(wantt, h, n, ilo, kend, w, zr, cancel);
    }
    let mut hl = vec![ZERO; NL * NL];
    for c in 0..n {
        hl[c * NL..c * NL + n].copy_from_slice(&h[c * n..c * n + n]);
    }
    let mut wl = vec![ZERO; NL];
    let r = match zr {
        Some(z) => {
            let mut zl = vec![ZERO; NL * NL];
            for c in 0..n {
                zl[c * NL..c * NL + n].copy_from_slice(&z.z[c * n..c * n + n]);
            }
            let r = hqr_impl(wantt, &mut hl, NL, ilo, kend, &mut wl, Some(ZRows { z: &mut zl, lo: z.lo, hi: z.hi }), cancel);
            for c in 0..n {
                z.z[c * n..c * n + n].copy_from_slice(&zl[c * NL..c * NL + n]);
            }
            r
        }
        None => hqr_impl(wantt, &mut hl, NL, ilo, kend, &mut wl, None, cancel),
    };
    for c in 0..n {
        h[c * n..c * n + n].copy_from_slice(&hl[c * NL..c * NL + n]);
    }
    w[ilo..kend].copy_from_slice(&wl[ilo..kend]);
    r
}

/// The multishift iteration of [`hqr`] without the switch to zlahqr for small blocks (zlaqr0 switches only
/// for N <= NTINY = 15).
#[allow(clippy::too_many_arguments)]
fn hqr_impl(wantt: bool, h: &mut [C64], n: usize, ilo: usize, ihi: usize, w: &mut [C64], zr: Option<ZRows>, cancel: Cancel) -> Result<(), EigError> {
    if n <= 15 || ihi <= ilo + 1 {
        return lahqr(wantt, h, n, ilo, ihi, w, zr, cancel);
    }
    if h.len() < n * n || w.len() < n || ihi > n {
        return Err(EigError::BadArgument);
    }
    let mut zr = zr;
    if let Some(z) = &zr {
        if z.z.len() < n * n || z.hi > n || z.lo > z.hi {
            return Err(EigError::BadArgument);
        }
    }
    let nh = ihi - ilo;
    let nwr = nw_param(nh).min(nh).min((n - 1) / 3).max(2);
    let nsr = {
        let v = ns_param(nh).min((n - 3) / 6).min(nh - 1);
        (v - v % 2).max(2)
    };
    let nwmax = (n - 1) / 3;
    let nsmax = {
        let v = (n - 3) / 6;
        (v - v % 2).max(2)
    };
    let itmax = 30 * nh.max(10);
    let mut kend = ihi; // one past KBOT
    let mut ndfl = 1usize;
    let mut nw = nwr;
    let mut ndec: isize = -1;
    let mut ws = Work::default();
    for _it in 0..itmax {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        if kend <= ilo {
            return Ok(());
        }
        let kbot = kend - 1;
        let mut ktop = kbot;
        while ktop > ilo && h[ktop + (ktop - 1) * n] != ZERO {
            ktop -= 1;
        }
        let nha = kbot - ktop + 1;
        let nwupbd = nha.min(nwmax);
        nw = if ndfl < KEXNW { nwupbd.min(nwr) } else { nwupbd.min(2 * nw) };
        if nw < nwmax {
            if nw + 1 >= nha {
                nw = nha;
            } else {
                let kwtop = kbot + 1 - nw;
                if cabs1(h[kwtop + (kwtop - 1) * n]) > cabs1(h[kwtop - 1 + (kwtop - 2) * n]) {
                    nw += 1;
                }
            }
        }
        if ndfl < KEXNW {
            ndec = -1;
        } else if ndec >= 0 || nw >= nwupbd {
            ndec += 1;
            if (nw as isize) - ndec < 2 {
                ndec = 0;
            }
            nw -= ndec as usize;
        }
        let (ls, ld) = aed(wantt, h, n, ktop, kbot, nw, w, &mut zr, &mut ws, cancel)?;
        kend -= ld;
        if ld > 0 && kend <= ktop {
            ndfl = 1;
            continue;
        }
        let kbot = kend - 1;
        let mut ks = kend - ls; // first undeflated shift
        if ld == 0 || (100 * ld <= nw * NIBBLE && kbot - ktop + 1 > NMIN.min(nwmax)) {
            let mut ns = nsmax.min(nsr).min((kbot - ktop).max(2));
            ns -= ns % 2;
            if ns > kbot - ktop {
                // too small a block for a sweep with these shifts; the next AED takes it whole
                ndfl = if ld > 0 { 1 } else { ndfl + 1 };
                continue;
            }
            if ndfl % KEXSH == 0 {
                ks = kbot + 1 - ns;
                let mut i = kbot;
                while i > ks {
                    w[i] = h[i + i * n] + C64::new(WILK1 * cabs1(h[i + (i - 1) * n]), 0.0);
                    w[i - 1] = w[i];
                    if i < ks + 2 {
                        break;
                    }
                    i -= 2;
                }
            } else {
                if kend - ks <= ns / 2 {
                    ks = kbot + 1 - ns;
                    let mut tmp = vec![ZERO; ns * ns];
                    for j in 0..ns {
                        let lim = (j + 2).min(ns);
                        for i in 0..lim {
                            tmp[i + j * ns] = h[ks + i + (ks + j) * n];
                        }
                    }
                    let mut wt = vec![ZERO; ns];
                    match lahqr(false, &mut tmp, ns, 0, ns, &mut wt, None, cancel) {
                        Ok(()) => {}
                        Err(EigError::NoConvergence { index }) => {
                            for (i, x) in wt.iter_mut().enumerate().take(index) {
                                *x = tmp[i + i * ns];
                            }
                            ks += index;
                        }
                        Err(e) => return Err(e),
                    }
                    w[kbot + 1 - ns..=kbot].copy_from_slice(&wt);
                    if ks >= kbot {
                        // the 2x2 trailing block's eigenvalues
                        let a = h[kbot - 1 + (kbot - 1) * n];
                        let c = h[kbot + (kbot - 1) * n];
                        let b = h[kbot - 1 + kbot * n];
                        let d = h[kbot + kbot * n];
                        let s = cabs1(a) + cabs1(b) + cabs1(c) + cabs1(d);
                        if s == 0.0 {
                            // a zero trailing block: zero shifts (zlaqr0 would divide by zero here)
                            w[kbot - 1] = ZERO;
                            w[kbot] = ZERO;
                        } else {
                            let (a, b, c, d) = (a.unscale(s), b.unscale(s), c.unscale(s), d.unscale(s));
                            let tr2 = (a + d).scale(0.5);
                            let det = (a - tr2) * (d - tr2) - b * c;
                            let rt = (-det).sqrt();
                            w[kbot - 1] = (tr2 + rt).scale(s);
                            w[kbot] = (tr2 - rt).scale(s);
                        }
                        ks = kbot - 1;
                    }
                }
                if kend - ks > ns {
                    // sort by decreasing |.|_1 (bubble sort, as zlaqr0) so the smallest are used
                    let sh = &mut w[ks..kend];
                    let m = sh.len();
                    for pass in 0..m {
                        let mut sorted = true;
                        for i in 0..m - 1 - pass {
                            if cabs1(sh[i]) < cabs1(sh[i + 1]) {
                                sh.swap(i, i + 1);
                                sorted = false;
                            }
                        }
                        if sorted {
                            break;
                        }
                    }
                }
            }
            if kend - ks == 2 {
                let hb = h[kbot + kbot * n];
                if cabs1(w[kbot] - hb) < cabs1(w[kbot - 1] - hb) {
                    w[kbot - 1] = w[kbot];
                } else {
                    w[kbot] = w[kbot - 1];
                }
            }
            ns = ns.min(kend - ks);
            ns -= ns % 2;
            if ns >= 2 {
                let ks = kend - ns;
                let shifts: Vec<C64> = w[ks..kend].to_vec();
                sweep(wantt, h, n, ktop, kbot, &shifts, &mut zr, &mut ws, cancel)?;
            }
        }
        ndfl = if ld > 0 { 1 } else { ndfl + 1 };
    }
    if kend > ilo {
        return Err(EigError::NoConvergence { index: kend });
    }
    Ok(())
}

/// Reusable buffers.
#[derive(Default)]
struct Work {
    t: Vec<C64>,
    v: Vec<C64>,
    u: Vec<C64>,
    tmp: Vec<C64>,
}

#[inline]
fn zrot(x: &mut C64, y: &mut C64, c: f64, s: C64) {
    let t = x.scale(c) + s * *y;
    *y = y.scale(c) - s.conj() * *x;
    *x = t;
}

/// Plane rotation [c s; -conj(s) c] with c f + s g = r, -conj(s) f + c g = 0, c real (zlartg's contract).
/// f and g are first scaled by a common power of 2 (their largest component into [1, 2)), so no modulus or
/// reciprocal over- or underflows: with subnormal arguments (the eigenvalues of a numerically nilpotent block)
/// 1/|f| was infinite and the rotation NaN.
fn lartg(f: C64, g: C64) -> (f64, C64) {
    if g == ZERO {
        return (1.0, ZERO);
    }
    if f == ZERO {
        return (0.0, g.unit().conj());
    }
    let m = f.re.abs().max(f.im.abs()).max(g.re.abs()).max(g.im.abs());
    let e = exponent(m);
    let f1 = C64::new(ldexp(f.re, -e), ldexp(f.im, -e));
    let g1 = C64::new(ldexp(g.re, -e), ldexp(g.im, -e));
    if f1 == ZERO {
        // |f| below 2^-1074 relative to |g|: c = 0 to working precision
        return (0.0, g1.unit().conj());
    }
    let fa = f1.abs();
    let ga = g1.abs();
    let d = fa.hypot(ga);
    let c = fa / d;
    let s = f1.unit() * g1.conj().unscale(d);
    (c, s)
}

/// ztrexc for ifst > ilst: moves T(ifst, ifst) up to position ilst by adjacent swaps, updating V's columns.
fn trexc_up(t: &mut [C64], n: usize, v: &mut [C64], ifst: usize, ilst: usize) {
    let mut k = ifst;
    while k > ilst {
        k -= 1;
        let t11 = t[k + k * n];
        let t22 = t[k + 1 + (k + 1) * n];
        let (cs, sn) = lartg(t[k + (k + 1) * n], t22 - t11);
        for j in k + 2..n {
            let (a, b) = (k + j * n, k + 1 + j * n);
            let (mut x, mut y) = (t[a], t[b]);
            zrot(&mut x, &mut y, cs, sn);
            t[a] = x;
            t[b] = y;
        }
        let snc = sn.conj();
        for i in 0..k {
            let (a, b) = (i + k * n, i + (k + 1) * n);
            let (mut x, mut y) = (t[a], t[b]);
            zrot(&mut x, &mut y, cs, snc);
            t[a] = x;
            t[b] = y;
        }
        t[k + k * n] = t22;
        t[k + 1 + (k + 1) * n] = t11;
        for i in 0..n {
            let (a, b) = (i + k * n, i + (k + 1) * n);
            let (mut x, mut y) = (v[a], v[b]);
            zrot(&mut x, &mut y, cs, snc);
            v[a] = x;
            v[b] = y;
        }
    }
}

/// C (rows x cols at `off`, ld n) := C * U (U k x k = cols x cols), via a copy.
fn right_mul(a: &mut [C64], n: usize, off: usize, rows: usize, cols: usize, u: &[C64], tmp: &mut Vec<C64>) {
    if rows == 0 || cols == 0 {
        return;
    }
    tmp.clear();
    tmp.resize(rows * cols, ZERO);
    for j in 0..cols {
        tmp[j * rows..j * rows + rows].copy_from_slice(&a[off + j * n..off + j * n + rows]);
    }
    zgemm(Op::N, Op::N, rows, cols, cols, ONE, tmp, rows, u, cols, ZERO, &mut a[off..], n);
}

/// C (rows x cols at `off`, ld n) := U^H C (U rows x rows), via a copy.
fn left_mul_h(a: &mut [C64], n: usize, off: usize, rows: usize, cols: usize, u: &[C64], tmp: &mut Vec<C64>) {
    if rows == 0 || cols == 0 {
        return;
    }
    tmp.clear();
    tmp.resize(rows * cols, ZERO);
    for j in 0..cols {
        tmp[j * rows..j * rows + rows].copy_from_slice(&a[off + j * n..off + j * n + rows]);
    }
    zgemm(Op::C, Op::N, rows, cols, rows, ONE, u, rows, tmp, rows, ZERO, &mut a[off..], n);
}

/// Aggressive early deflation on the trailing nw x nw window of the active block ktop..=kbot (zlaqr3's
/// algorithm). Returns (ns, nd): nd eigenvalues deflated at the bottom (in w[kbot+1-nd..=kbot]) and ns
/// undeflated eigenvalues of the window just above them in w, to be used as shifts.
#[allow(clippy::too_many_arguments)]
fn aed(wantt: bool, h: &mut [C64], n: usize, ktop: usize, kbot: usize, nw: usize, w: &mut [C64], zr: &mut Option<ZRows>, ws: &mut Work, cancel: Cancel) -> Result<(usize, usize), EigError> {
    let smlnum = SAFMIN * (n as f64 / ULP);
    let jw = nw.min(kbot - ktop + 1).max(1);
    let kwtop = kbot + 1 - jw;
    let mut s = if kwtop == ktop { ZERO } else { h[kwtop + (kwtop - 1) * n] };
    if kbot == kwtop {
        w[kwtop] = h[kwtop + kwtop * n];
        if cabs1(s) <= smlnum.max(ULP * cabs1(h[kwtop + kwtop * n])) {
            if kwtop > ktop {
                h[kwtop + (kwtop - 1) * n] = ZERO;
            }
            return Ok((0, 1));
        }
        return Ok((1, 0));
    }
    let Work { t, v, u: _, tmp } = ws;
    t.clear();
    t.resize(jw * jw, ZERO);
    v.clear();
    v.resize(jw * jw, ZERO);
    for j in 0..jw {
        let lim = (j + 2).min(jw);
        for i in 0..lim {
            t[i + j * jw] = h[kwtop + i + (kwtop + j) * n];
        }
        v[j + j * jw] = ONE;
    }
    let mut sh = vec![ZERO; jw];
    // the window's Schur form: the multishift driver itself for large windows (as dlaqr3 calls dlaqr4), which
    // falls back to zlahqr below NMIN; windows are at most (n-1)/3, so the recursion is shallow
    let infqr = match hqr_window(t, jw, &mut sh, Some(ZRows { z: v.as_mut_slice(), lo: 0, hi: jw }), cancel) {
        Ok(()) => 0,
        Err(EigError::NoConvergence { index }) => index,
        Err(e) => return Err(e),
    };
    // deflation detection
    let mut ns = jw;
    let mut ilst = infqr;
    for _ in infqr..jw {
        let mut foo = cabs1(t[ns - 1 + (ns - 1) * jw]);
        if foo == 0.0 {
            foo = cabs1(s);
        }
        if cabs1(s) * cabs1(v[(ns - 1) * jw]) <= smlnum.max(ULP * foo) {
            ns -= 1;
        } else {
            trexc_up(t, jw, v, ns - 1, ilst);
            ilst += 1;
        }
    }
    if ns == 0 {
        s = ZERO;
    }
    if ns < jw {
        // sort the undeflatable eigenvalues by decreasing |.|_1
        for i in infqr..ns {
            let mut ifst = i;
            for j in i + 1..ns {
                if cabs1(t[j + j * jw]) > cabs1(t[ifst + ifst * jw]) {
                    ifst = j;
                }
            }
            if ifst != i {
                trexc_up(t, jw, v, ifst, i);
            }
        }
    }
    for i in infqr..jw {
        w[kwtop + i] = t[i + i * jw];
    }
    for i in 0..infqr {
        w[kwtop + i] = t[i + i * jw];
    }
    if ns < jw || s == ZERO {
        if ns > 1 && s != ZERO {
            // reflect the spike back to a multiple of e_1, then restore Hessenberg form
            let mut work: Vec<C64> = (0..ns).map(|i| s * v[i * jw].conj()).collect();
            let (_beta, tau) = larfg(work[0], &mut work[1..]);
            work[0] = ONE;
            for j in 0..jw {
                for i in j + 2..jw {
                    t[i + j * jw] = ZERO;
                }
            }
            // T(0..ns, 0..jw) := (I - conj(tau) w w^H) T
            let tc = tau.conj();
            for j in 0..jw {
                let mut d = ZERO;
                for i in 0..ns {
                    d += work[i].conj() * t[i + j * jw];
                }
                let d = tc * d;
                for i in 0..ns {
                    t[i + j * jw] -= work[i] * d;
                }
            }
            // T(0..ns, 0..ns) := T (I - tau w w^H) ; V(0..jw, 0..ns) likewise
            for (mat, rows) in [(&mut *t, ns), (&mut *v, jw)] {
                for i in 0..rows {
                    let mut d = ZERO;
                    for j in 0..ns {
                        d += mat[i + j * jw] * work[j];
                    }
                    let d = tau * d;
                    for j in 0..ns {
                        mat[i + j * jw] -= d * work[j].conj();
                    }
                }
            }
            let mut tauh = vec![ZERO; jw];
            gehrd(t, jw, 0, ns, &mut tauh, cancel)?;
            let qh = unghr(t, jw, 0, ns, &tauh, cancel)?;
            for j in 0..jw {
                for i in j + 2..jw {
                    t[i + j * jw] = ZERO;
                }
            }
            // V(:, 0..ns) := V(:, 0..ns) Qh(0..ns, 0..ns)
            let mut q = vec![ZERO; ns * ns];
            for j in 0..ns {
                q[j * ns..j * ns + ns].copy_from_slice(&qh[j * jw..j * jw + ns]);
            }
            right_mul(v, jw, 0, jw, ns, &q, tmp);
        }
        if kwtop > 0 {
            h[kwtop + (kwtop - 1) * n] = s * v[0].conj();
        }
        for j in 0..jw {
            let lim = (j + 2).min(jw);
            for i in 0..lim {
                h[kwtop + i + (kwtop + j) * n] = t[i + j * jw];
            }
        }
        // off-diagonal parts
        let ltop = if wantt { 0 } else { ktop };
        right_mul(h, n, ltop + kwtop * n, kwtop - ltop, jw, v, tmp);
        if wantt && kbot + 1 < n {
            left_mul_h(h, n, kwtop + (kbot + 1) * n, jw, n - kbot - 1, v, tmp);
        }
        if let Some(z) = zr.as_mut() {
            right_mul(z.z, n, z.lo + kwtop * n, z.hi - z.lo, jw, v, tmp);
        }
    }
    let nd = jw - ns;
    Ok((ns - infqr.min(ns), nd))
}

/// The Ahues-Tisseur test (zlaqr5 3.12, the "vigilant" deflation after each bulge step) on H(j+1, j) of the
/// window `hw` (leading dimension ld): `above` is |H(j, j-1)|_1 (0 when outside the active block; the entry
/// can lie left of the window, so the caller reads it), `down` says whether H(j+2, j+1) is in the active
/// block. Sets H(j+1, j) to zero when it is negligible.
fn vigilant(hw: &mut [C64], ld: usize, j: usize, above: f64, down: bool, smlnum: f64) {
    let at = |r: usize, c: usize| r + c * ld;
    let sub = hw[at(j + 1, j)];
    if sub == ZERO {
        return;
    }
    let mut tst1 = cabs1(hw[at(j, j)]) + cabs1(hw[at(j + 1, j + 1)]);
    if tst1 == 0.0 {
        tst1 += above;
        if down {
            tst1 += cabs1(hw[at(j + 2, j + 1)]);
        }
    }
    if cabs1(sub) <= smlnum.max(ULP * tst1) {
        let a = cabs1(sub);
        let b = cabs1(hw[at(j, j + 1)]);
        let h12 = a.max(b);
        let h21 = a.min(b);
        let d = cabs1(hw[at(j, j)] - hw[at(j + 1, j + 1)]);
        let e = cabs1(hw[at(j + 1, j + 1)]);
        let h11 = e.max(d);
        let h22 = e.min(d);
        let scl = h11 + h12;
        let tst2 = h22 * (h11 / scl);
        if tst2 == 0.0 || h21 * (h12 / scl) <= smlnum.max(ULP * tst2) {
            hw[at(j + 1, j)] = ZERO;
        }
    }
}

/// One multishift sweep on the active block ktop..=kbot with the given shifts (see the module comment).
#[allow(clippy::too_many_arguments)]
fn sweep(wantt: bool, h: &mut [C64], n: usize, ktop: usize, kbot: usize, shifts: &[C64], zr: &mut Option<ZRows>, ws: &mut Work, cancel: Cancel) -> Result<(), EigError> {
    let nsh = shifts.len();
    if nsh == 0 || kbot <= ktop {
        return Ok(());
    }
    let smlnum = SAFMIN * (n as f64 / ULP);
    let len = kbot - ktop; // steps per bulge: k = ktop..kbot-1
    let total = len + 3 * (nsh - 1);
    let (jbeg, jend) = if wantt { (0, n) } else { (ktop, kbot + 1) };
    let chunk = (3 * nsh).max(24);
    let Work { u, tmp, t: hw, .. } = ws;
    let mut t0 = 0;
    while t0 < total {
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let t1 = (t0 + chunk).min(total);
        let kmin = ktop + t0.saturating_sub(3 * (nsh - 1));
        let kmax = ktop + (len - 1).min(t1 - 1);
        let w0 = if kmin > ktop { kmin - 1 } else { ktop };
        let w1 = kbot.min(kmax + 2);
        let nwin = w1 - w0 + 1;
        u.clear();
        u.resize(nwin * nwin, ZERO);
        for i in 0..nwin {
            u[i + i * nwin] = ONE;
        }
        // nonzero row range of each column of U (U = I mixed by adjacent-column reflectors)
        let mut ulo: Vec<usize> = (0..nwin).collect();
        let mut uhi: Vec<usize> = (0..nwin).collect();
        // the window of H, contiguous (ld nwin)
        hw.clear();
        hw.resize(nwin * nwin, ZERO);
        for c in 0..nwin {
            hw[c * nwin..c * nwin + nwin].copy_from_slice(&h[w0 + (w0 + c) * n..w0 + (w0 + c) * n + nwin]);
        }
        let ld = nwin;
        for tau_t in t0..t1 {
            for (j, &sj) in shifts.iter().enumerate() {
                if tau_t < 3 * j {
                    break;
                }
                let st = tau_t - 3 * j;
                if st >= len {
                    continue;
                }
                let k = ktop + st;
                let kk = k - w0; // local index
                // the reflector
                let (v0, v1) = if k == ktop {
                    let h11s = hw[kk + kk * ld] - sj;
                    let h21 = hw[kk + 1 + kk * ld];
                    let s = cabs1(h11s) + cabs1(h21);
                    if s == 0.0 {
                        continue;
                    }
                    (h11s.unscale(s), h21.unscale(s))
                } else {
                    (hw[kk + (kk - 1) * ld], hw[kk + 1 + (kk - 1) * ld])
                };
                let mut xv = [v1];
                let (beta, tau) = larfg(v0, &mut xv);
                let v2 = xv[0];
                if k > ktop {
                    hw[kk + (kk - 1) * ld] = beta;
                    hw[kk + 1 + (kk - 1) * ld] = ZERO;
                }
                if tau == ZERO {
                    continue;
                }
                let tc = tau.conj();
                let v2c = v2.conj();
                // left: rows kk, kk+1, local columns kk..nwin
                for c in hw[kk * ld..].chunks_exact_mut(ld) {
                    let (x, y) = (c[kk], c[kk + 1]);
                    let sum = tc * (x + v2c * y);
                    c[kk] = x - sum;
                    c[kk + 1] = y - sum * v2;
                }
                // right: columns kk, kk+1, local rows 0..=min(k+2, kbot)-w0
                let rend = (k + 2).min(kbot) - w0;
                {
                    let (left, right) = hw.split_at_mut((kk + 1) * ld);
                    let ck = &mut left[kk * ld..kk * ld + rend + 1];
                    let ck1 = &mut right[..rend + 1];
                    for (x, y) in ck.iter_mut().zip(ck1.iter_mut()) {
                        let sum = tau * (*x + v2 * *y);
                        *x -= sum;
                        *y -= sum * v2c;
                    }
                }
                // accumulate U := U H_k on the rows that can be nonzero
                {
                    let r0 = ulo[kk].min(ulo[kk + 1]);
                    let r1 = uhi[kk].max(uhi[kk + 1]);
                    ulo[kk] = r0;
                    ulo[kk + 1] = r0;
                    uhi[kk] = r1;
                    uhi[kk + 1] = r1;
                    let (left, right) = u.split_at_mut((kk + 1) * nwin);
                    let ck = &mut left[kk * nwin + r0..kk * nwin + r1 + 1];
                    let ck1 = &mut right[r0..r1 + 1];
                    for (x, y) in ck.iter_mut().zip(ck1.iter_mut()) {
                        let sum = tau * (*x + v2 * *y);
                        *x -= sum;
                        *y -= sum * v2c;
                    }
                }
                // vigilant deflation (zlaqr5): the subdiagonal entry H(k, k-1) the bulge has just passed is set
                // to zero when negligible by the Ahues-Tisseur test. The driver splits the active block only at
                // exact zeros, so without this a negligible entry is never found in the middle of a large
                // block (low-rank matrices: NoConvergence).
                if k > ktop {
                    let above = if k - 1 > ktop {
                        if kk >= 2 {
                            cabs1(hw[kk - 1 + (kk - 2) * ld])
                        } else {
                            cabs1(h[k - 1 + (k - 2) * n])
                        }
                    } else {
                        0.0
                    };
                    vigilant(hw, ld, kk - 1, above, k + 1 <= kbot, smlnum);
                }
            }
        }
        for c in 0..nwin {
            h[w0 + (w0 + c) * n..w0 + (w0 + c) * n + nwin].copy_from_slice(&hw[c * nwin..c * nwin + nwin]);
        }
        // off-window updates
        if w1 + 1 < jend {
            left_mul_h(h, n, w0 + (w1 + 1) * n, nwin, jend - w1 - 1, u, tmp);
        }
        if w0 > jbeg {
            right_mul(h, n, jbeg + w0 * n, w0 - jbeg, nwin, u, tmp);
        }
        if let Some(z) = zr.as_mut() {
            right_mul(z.z, n, z.lo + w0 * n, z.hi - z.lo, nwin, u, tmp);
        }
        t0 = t1;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// The multishift driver on complex cyclic permutations (see zqr.rs's test): AED finds nothing to
    /// deflate and the sweeps leave the matrix unchanged until the exceptional shifts (KEXSH = 6) act.
    /// hqr_impl is called directly, without the retry that hqr adds.
    #[test]
    fn multishift_needs_its_exceptional_shifts() {
        for n in [75usize, 76, 90, 128, 150] {
            for phase in [C64::ONE, C64::new(0.6, 0.8)] {
                let mut h = vec![C64::ZERO; n * n];
                for i in 0..n {
                    h[(i + 1) % n + i * n] = phase;
                }
                let mut w = vec![C64::ZERO; n];
                let r = hqr_impl(true, &mut h, n, 0, n, &mut w, None, &never);
                assert!(r.is_ok(), "n={n} phase={phase:?}: {r:?}");
                for z in &w {
                    assert!((z.abs() - 1.0).abs() <= 1e-12 * n as f64, "n={n}: |w| = {}", z.abs());
                }
            }
        }
    }
}
