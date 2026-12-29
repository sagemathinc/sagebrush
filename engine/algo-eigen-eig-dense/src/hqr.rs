//! The real Hessenberg QR algorithm.
//!
//! - [`lahqr`]: the double-shift Francis QR for small (and window) problems: Francis (1961/62), Golub and
//!   Van Loan §7.5; the deflation criterion of Ahues and Tisseur (LAWN 122) and the exceptional shifts of
//!   LAPACK's dlahqr; 2x2 blocks standardized by [`lanv2`].
//! - [`laqr0`]: small-bulge multishift QR with aggressive early deflation, Braman, Byers and Mathias (2002,
//!   parts I and II), with LAPACK's dlaqr0 choice of window and shift counts (iparmq). The sweep ([`sweep`])
//!   is this pack's own arrangement of BBM part I: a chain of 3x3 bulges three rows apart, chased leading
//!   bulge first, with the transformations of each chunk of steps accumulated in a small orthogonal U and
//!   applied to the rest of H and Z with GEMM.
//!
//! Indices are 0-based; `ktop..=kbot` is the active block.

use crate::blas::{gemm, SAFMIN, ULP};
use crate::hess::{gehrd, orghr};
use crate::house::larfg;
use crate::small::{lanv2, std_block, trexc, QMat};
use crate::types::{cancelled, Cancel, EigError};

const KEXSH: usize = 10;

/// (feature "stats", development only) counts of sweeps, AED calls and deflations
#[cfg(feature = "stats")]
pub static STATS: [core::sync::atomic::AtomicUsize; 4] = [const { core::sync::atomic::AtomicUsize::new(0) }; 4];
#[inline]
fn stat(_i: usize, _v: usize) {
    #[cfg(feature = "stats")]
    STATS[_i].fetch_add(_v, core::sync::atomic::Ordering::Relaxed);
}
const DAT1: f64 = 0.75;
const DAT2: f64 = -0.4375;

/// The Schur-vector matrix the QR algorithm accumulates into: (data, ld, rows to update).
pub struct ZAcc<'a> {
    pub z: &'a mut [f64],
    pub ld: usize,
    pub rows: usize,
}

/// Double-shift QR on the active block ilo..=ihi of the n x n Hessenberg h (ld). wantt: compute the full
/// Schur form (update all of H); z: accumulate the transformations. Eigenvalues go to wr/wi[ilo..=ihi].
/// Err(i): the iteration failed to converge; eigenvalues i+1..=ihi have converged (dlahqr's INFO = i+1).
#[allow(clippy::too_many_arguments)]
pub fn lahqr(
    wantt: bool,
    n: usize,
    ilo: usize,
    ihi: usize,
    h: &mut [f64],
    ld: usize,
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    cancel: Cancel,
) -> Result<(), Result<usize, EigError>> {
    if n == 0 || ihi < ilo || ihi >= n {
        return Ok(());
    }
    let at = |i: usize, j: usize| i + j * ld;
    if ilo == ihi {
        wr[ilo] = h[at(ilo, ilo)];
        wi[ilo] = 0.0;
        return Ok(());
    }
    // clear out the trash below the subdiagonal
    for j in ilo..ihi.saturating_sub(2) {
        h[at(j + 2, j)] = 0.0;
        h[at(j + 3, j)] = 0.0;
    }
    if ilo + 2 <= ihi {
        h[at(ihi, ihi - 2)] = 0.0;
    }
    let nh = ihi - ilo + 1;
    let ulp = ULP;
    let smlnum = SAFMIN * (nh as f64 / ulp);
    let (mut i1, mut i2) = (0usize, n - 1);
    let itmax = 30 * nh.max(10);
    let mut kdefl = 0usize;
    // ie = i + 1: the active block is l..=i
    let mut ie = ihi + 1;
    while ie > ilo {
        let i = ie - 1;
        let mut l = ilo;
        let mut converged = false;
        for its in 0..=itmax {
            if its % 8 == 0 && cancelled(cancel) {
                return Err(Err(EigError::Cancelled));
            }
            // look for a single small subdiagonal element
            let mut k = i;
            while k > l {
                let hkk1 = h[at(k, k - 1)].abs();
                if hkk1 <= smlnum {
                    break;
                }
                let mut tst = h[at(k - 1, k - 1)].abs() + h[at(k, k)].abs();
                if tst == 0.0 {
                    if k >= ilo + 2 {
                        tst += h[at(k - 1, k - 2)].abs();
                    }
                    if k < ihi {
                        tst += h[at(k + 1, k)].abs();
                    }
                }
                if hkk1 <= ulp * tst {
                    let ab = hkk1.max(h[at(k - 1, k)].abs());
                    let ba = hkk1.min(h[at(k - 1, k)].abs());
                    let aa = h[at(k, k)].abs().max((h[at(k - 1, k - 1)] - h[at(k, k)]).abs());
                    let bb = h[at(k, k)].abs().min((h[at(k - 1, k - 1)] - h[at(k, k)]).abs());
                    let s = aa + ab;
                    if ba * (ab / s) <= smlnum.max(ulp * (bb * (aa / s))) {
                        break;
                    }
                }
                k -= 1;
            }
            l = k;
            if l > ilo {
                h[at(l, l - 1)] = 0.0;
            }
            if l + 1 >= i {
                converged = true;
                break;
            }
            kdefl += 1;
            if !wantt {
                i1 = l;
                i2 = i;
            }
            let (h11, h12, h21, h22);
            if kdefl % (2 * KEXSH) == 0 {
                let s = h[at(i, i - 1)].abs() + h[at(i - 1, i - 2)].abs();
                h11 = DAT1 * s + h[at(i, i)];
                h12 = DAT2 * s;
                h21 = s;
                h22 = h11;
            } else if kdefl % KEXSH == 0 {
                let s = h[at(l + 1, l)].abs() + h[at(l + 2, l + 1)].abs();
                h11 = DAT1 * s + h[at(l, l)];
                h12 = DAT2 * s;
                h21 = s;
                h22 = h11;
            } else {
                h11 = h[at(i - 1, i - 1)];
                h21 = h[at(i, i - 1)];
                h12 = h[at(i - 1, i)];
                h22 = h[at(i, i)];
            }
            let s = h11.abs() + h12.abs() + h21.abs() + h22.abs();
            let (rt1r, rt1i, rt2r, rt2i);
            if s == 0.0 {
                rt1r = 0.0;
                rt1i = 0.0;
                rt2r = 0.0;
                rt2i = 0.0;
            } else {
                let (h11, h21, h12, h22) = (h11 / s, h21 / s, h12 / s, h22 / s);
                let tr = (h11 + h22) / 2.0;
                let det = (h11 - tr) * (h22 - tr) - h12 * h21;
                let rtdisc = det.abs().sqrt();
                if det >= 0.0 {
                    rt1r = tr * s;
                    rt2r = rt1r;
                    rt1i = rtdisc * s;
                    rt2i = -rt1i;
                } else {
                    let a1 = tr + rtdisc;
                    let a2 = tr - rtdisc;
                    let r = if (a1 - h22).abs() <= (a2 - h22).abs() { a1 * s } else { a2 * s };
                    rt1r = r;
                    rt2r = r;
                    rt1i = 0.0;
                    rt2i = 0.0;
                }
            }
            // look for two consecutive small subdiagonal elements
            let mut m = i - 2;
            let mut v = [0.0f64; 3];
            loop {
                let h21s0 = h[at(m + 1, m)];
                let s = (h[at(m, m)] - rt2r).abs() + rt2i.abs() + h21s0.abs();
                let h21s = h21s0 / s;
                v[0] = h21s * h[at(m, m + 1)] + (h[at(m, m)] - rt1r) * ((h[at(m, m)] - rt2r) / s) - rt1i * (rt2i / s);
                v[1] = h21s * (h[at(m, m)] + h[at(m + 1, m + 1)] - rt1r - rt2r);
                v[2] = h21s * h[at(m + 2, m + 1)];
                let s = v[0].abs() + v[1].abs() + v[2].abs();
                if s != 0.0 {
                    v[0] /= s;
                    v[1] /= s;
                    v[2] /= s;
                }
                if m == l {
                    break;
                }
                let h00 = h[at(m, m - 1)].abs() * (v[1].abs() + v[2].abs());
                let h01 = ulp * v[0].abs() * (h[at(m - 1, m - 1)].abs() + h[at(m, m)].abs() + h[at(m + 1, m + 1)].abs());
                if h00 <= h01 {
                    break;
                }
                m -= 1;
            }
            // double-shift QR step
            for k in m..i {
                let nr = 3.min(i - k + 1);
                if k > m {
                    for q in 0..nr {
                        v[q] = h[at(k + q, k - 1)];
                    }
                }
                let alpha = v[0];
                let (beta, t1) = larfg(alpha, &mut v[1..nr]);
                v[0] = beta;
                if k > m {
                    h[at(k, k - 1)] = beta;
                    h[at(k + 1, k - 1)] = 0.0;
                    if k + 1 < i {
                        h[at(k + 2, k - 1)] = 0.0;
                    }
                } else if m > l {
                    // use the following instead of H(K,K-1) = -H(K,K-1) to avoid a bug when v(2) and v(3)
                    // underflow (dlahqr's remark)
                    h[at(k, k - 1)] *= 1.0 - t1;
                }
                let v2 = v[1];
                let t2 = t1 * v2;
                if nr == 3 {
                    let v3 = v[2];
                    let t3 = t1 * v3;
                    for j in k..=i2 {
                        let sum = h[at(k, j)] + v2 * h[at(k + 1, j)] + v3 * h[at(k + 2, j)];
                        h[at(k, j)] -= sum * t1;
                        h[at(k + 1, j)] -= sum * t2;
                        h[at(k + 2, j)] -= sum * t3;
                    }
                    for j in i1..=(k + 3).min(i) {
                        let sum = h[at(j, k)] + v2 * h[at(j, k + 1)] + v3 * h[at(j, k + 2)];
                        h[at(j, k)] -= sum * t1;
                        h[at(j, k + 1)] -= sum * t2;
                        h[at(j, k + 2)] -= sum * t3;
                    }
                    if let Some(za) = z.as_mut() {
                        let zl = za.ld;
                        for j in 0..za.rows {
                            let sum = za.z[j + k * zl] + v2 * za.z[j + (k + 1) * zl] + v3 * za.z[j + (k + 2) * zl];
                            za.z[j + k * zl] -= sum * t1;
                            za.z[j + (k + 1) * zl] -= sum * t2;
                            za.z[j + (k + 2) * zl] -= sum * t3;
                        }
                    }
                } else if nr == 2 {
                    for j in k..=i2 {
                        let sum = h[at(k, j)] + v2 * h[at(k + 1, j)];
                        h[at(k, j)] -= sum * t1;
                        h[at(k + 1, j)] -= sum * t2;
                    }
                    for j in i1..=i {
                        let sum = h[at(j, k)] + v2 * h[at(j, k + 1)];
                        h[at(j, k)] -= sum * t1;
                        h[at(j, k + 1)] -= sum * t2;
                    }
                    if let Some(za) = z.as_mut() {
                        let zl = za.ld;
                        for j in 0..za.rows {
                            let sum = za.z[j + k * zl] + v2 * za.z[j + (k + 1) * zl];
                            za.z[j + k * zl] -= sum * t1;
                            za.z[j + (k + 1) * zl] -= sum * t2;
                        }
                    }
                }
            }
        }
        if !converged {
            return Err(Ok(i));
        }
        if l == i {
            wr[i] = h[at(i, i)];
            wi[i] = 0.0;
        } else {
            // l == i - 1: a 2x2 block
            let s = if wantt {
                let mut q: QMat = z.as_mut().map(|za| (&mut *za.z, za.ld, za.rows));
                std_block(h, ld, n, i - 1, &mut q)
            } else {
                // only the block and Z
                let s = lanv2(h[at(i - 1, i - 1)], h[at(i - 1, i)], h[at(i, i - 1)], h[at(i, i)]);
                h[at(i - 1, i - 1)] = s.a;
                h[at(i - 1, i)] = s.b;
                h[at(i, i - 1)] = s.c;
                h[at(i, i)] = s.d;
                if let Some(za) = z.as_mut() {
                    crate::house::rot(za.z, (i - 1) * za.ld, i * za.ld, 1, za.rows, s.cs, s.sn);
                }
                s
            };
            wr[i - 1] = s.rt1r;
            wi[i - 1] = s.rt1i;
            wr[i] = s.rt2r;
            wi[i] = s.rt2i;
        }
        kdefl = 0;
        ie = l;
    }
    Ok(())
}

/// iparmq's shift count for an active block of size nh.
fn shifts_for(nh: usize) -> usize {
    let mut ns = 2usize;
    if nh >= 30 {
        ns = 4;
    }
    if nh >= 60 {
        ns = 10;
    }
    if nh >= 150 {
        let lg = ((nh as f64).ln() / 2f64.ln()).round() as usize;
        ns = 10usize.max(nh / lg.max(1));
    }
    if nh >= 590 {
        ns = 64;
    }
    if nh >= 3000 {
        ns = 128;
    }
    if nh >= 6000 {
        ns = 256;
    }
    2usize.max(ns - ns % 2)
}

const NMIN: usize = 75;
const NIBBLE: usize = 14;
const KEXNW: usize = 5;
const KEXSH0: usize = 6;
const WILK1: f64 = 0.75;
const WILK2: f64 = -0.4375;

/// Multishift QR with aggressive early deflation on the active block ilo..=ihi (dlaqr0's driver logic).
/// Falls back to [`lahqr`] for small blocks. `depth` limits the recursion through the deflation window.
#[allow(clippy::too_many_arguments)]
pub fn laqr0(
    wantt: bool,
    n: usize,
    ilo: usize,
    ihi: usize,
    h: &mut [f64],
    ld: usize,
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    depth: usize,
    cancel: Cancel,
) -> Result<(), Result<usize, EigError>> {
    laqr0_impl(wantt, n, ilo, ihi, h, ld, wr, wi, z, depth, false, cancel)
}

/// [`laqr0`]; with `force`, the multishift iteration runs even on a block of order <= NMIN (dlaqr0 itself
/// switches to dlahqr only for N <= NTINY = 15: this is the path of dhseqr's retry after a dlahqr failure).
#[allow(clippy::too_many_arguments)]
fn laqr0_impl(
    wantt: bool,
    n: usize,
    ilo: usize,
    ihi: usize,
    h: &mut [f64],
    ld: usize,
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    depth: usize,
    force: bool,
    cancel: Cancel,
) -> Result<(), Result<usize, EigError>> {
    if n == 0 || ihi < ilo || ihi >= n {
        return Ok(());
    }
    let nh0 = ihi - ilo + 1;
    if (!force && nh0 <= NMIN) || n <= 15 || depth > 2 {
        return lahqr(wantt, n, ilo, ihi, h, ld, wr, wi, z, cancel);
    }
    let at = |i: usize, j: usize| i + j * ld;
    let mut nwr = shifts_for(nh0);
    if nh0 > 500 {
        nwr = 3 * nwr / 2;
    }
    let nwr = nwr.max(2).min(nh0).min((n - 1) / 3);
    let nsr0 = shifts_for(nh0).min((n - 3) / 6).min(ihi - ilo);
    let nsr = 2usize.max(nsr0 - nsr0 % 2);
    let nwmax = (n - 1) / 3;
    let mut nw = nwmax;
    let nsmax0 = (n - 3) / 6;
    let nsmax = nsmax0 - nsmax0 % 2;
    let mut ndfl = 1usize;
    let mut ndec: isize = -1;
    let itmax = 30usize.max(2 * KEXSH0) * nh0.max(10);
    // kbe = kbot + 1 (so that "kbot < ilo" is kbe <= ilo)
    let mut kbe = ihi + 1;
    let mut it = 0usize;
    while kbe > ilo {
        it += 1;
        if it > itmax {
            return Err(Ok(kbe - 1));
        }
        if cancelled(cancel) {
            return Err(Err(EigError::Cancelled));
        }
        let kbot = kbe - 1;
        // locate the active block
        let mut k = kbot;
        while k > ilo && h[at(k, k - 1)] != 0.0 {
            k -= 1;
        }
        let ktop = k;
        let nh = kbot - ktop + 1;
        let nwupbd = nh.min(nwmax);
        if ndfl < KEXNW {
            nw = nwupbd.min(nwr);
        } else {
            nw = nwupbd.min(2 * nw);
        }
        if nw < nwmax {
            if nw + 1 >= nh {
                nw = nh;
            } else {
                let kwtop = kbot + 1 - nw;
                if kwtop >= 2 && h[at(kwtop, kwtop - 1)].abs() > h[at(kwtop - 1, kwtop - 2)].abs() {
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
            nw = (nw as isize - ndec).max(1) as usize;
        }
        // aggressive early deflation
        let (ls, ldf) = aed(wantt, n, ktop, kbot, nw, h, ld, wr, wi, z, depth, cancel)?;
        if depth == 0 {
            stat(1, 1);
            stat(2, ldf);
            stat(3, nw);
        }
        let kbot2 = kbot as isize - ldf as isize;
        kbe = (kbot2 + 1).max(0) as usize;
        if kbe <= ilo || kbot2 < ktop as isize {
            if ldf > 0 {
                ndfl = 1;
            } else {
                ndfl += 1;
            }
            continue;
        }
        let kbot = kbot2 as usize;
        let mut ks = (kbot + 1).saturating_sub(ls);
        if ldf == 0 || (100 * ldf <= nw * NIBBLE && kbot - ktop + 1 > NMIN.min(nwmax)) {
            let mut ns = nsmax.min(nsr).min(2usize.max(kbot - ktop));
            ns -= ns % 2;
            if ns < 2 {
                ns = 2;
            }
            if ndfl % KEXSH0 == 0 {
                // exceptional shifts
                ks = (kbot + 1).saturating_sub(ns);
                let lo = (ks + 1).max(ktop + 2);
                let mut i = kbot;
                while i >= lo && i >= 2 {
                    let ss = h[at(i, i - 1)].abs() + h[at(i - 1, i - 2)].abs();
                    let aa = WILK1 * ss + h[at(i, i)];
                    let s = lanv2(aa, ss, WILK2 * ss, aa);
                    wr[i - 1] = s.rt1r;
                    wi[i - 1] = s.rt1i;
                    wr[i] = s.rt2r;
                    wi[i] = s.rt2i;
                    if i < 2 {
                        break;
                    }
                    i -= 2;
                }
                if ks == ktop {
                    wr[ks + 1] = h[at(ks + 1, ks + 1)];
                    wi[ks + 1] = 0.0;
                    wr[ks] = wr[ks + 1];
                    wi[ks] = wi[ks + 1];
                }
            } else {
                if kbot + 1 - ks <= ns / 2 {
                    // too few shifts from the window: eigenvalues of the trailing ns x ns submatrix
                    ks = kbot + 1 - ns;
                    let mut tmp = vec![0.0; ns * ns];
                    for c in 0..ns {
                        for r in 0..ns {
                            tmp[r + c * ns] = h[at(ks + r, ks + c)];
                        }
                    }
                    let mut swr = vec![0.0; ns];
                    let mut swi = vec![0.0; ns];
                    let inf = match laqr0(false, ns, 0, ns - 1, &mut tmp, ns, &mut swr, &mut swi, &mut None, depth + 1, cancel) {
                        Ok(()) => 0,
                        Err(Ok(i)) => i + 1,
                        Err(Err(e)) => return Err(Err(e)),
                    };
                    wr[ks..ks + ns].copy_from_slice(&swr);
                    wi[ks..ks + ns].copy_from_slice(&swi);
                    ks += inf;
                    if ks >= kbot {
                        let s = lanv2(h[at(kbot - 1, kbot - 1)], h[at(kbot - 1, kbot)], h[at(kbot, kbot - 1)], h[at(kbot, kbot)]);
                        wr[kbot - 1] = s.rt1r;
                        wi[kbot - 1] = s.rt1i;
                        wr[kbot] = s.rt2r;
                        wi[kbot] = s.rt2i;
                        ks = kbot - 1;
                    }
                }
                if kbot + 1 - ks > ns {
                    // sort the shifts (decreasing |wr|+|wi|): the smallest are used
                    let mut sorted = false;
                    let mut kk = kbot;
                    while kk > ks && !sorted {
                        sorted = true;
                        for i in ks..kk {
                            if wr[i].abs() + wi[i].abs() < wr[i + 1].abs() + wi[i + 1].abs() {
                                sorted = false;
                                wr.swap(i, i + 1);
                                wi.swap(i, i + 1);
                            }
                        }
                        kk -= 1;
                    }
                }
                // shuffle so that complex conjugate pairs stay together
                let mut i = kbot;
                while i >= ks + 2 {
                    if wi[i] != -wi[i - 1] {
                        let (sr, si) = (wr[i], wi[i]);
                        wr[i] = wr[i - 1];
                        wi[i] = wi[i - 1];
                        wr[i - 1] = wr[i - 2];
                        wi[i - 1] = wi[i - 2];
                        wr[i - 2] = sr;
                        wi[i - 2] = si;
                    }
                    i -= 2;
                }
            }
            if kbot + 1 - ks == 2 && wi[kbot] == 0.0 {
                if (wr[kbot] - h[at(kbot, kbot)]).abs() < (wr[kbot - 1] - h[at(kbot, kbot)]).abs() {
                    wr[kbot - 1] = wr[kbot];
                } else {
                    wr[kbot] = wr[kbot - 1];
                }
            }
            ns = ns.min(kbot + 1 - ks);
            ns -= ns % 2;
            if ns >= 2 {
                ks = kbot + 1 - ns;
                let sr: Vec<f64> = wr[ks..=kbot].to_vec();
                let si: Vec<f64> = wi[ks..=kbot].to_vec();
                if depth == 0 {
                    stat(0, 1);
                }
                sweep(wantt, n, ktop, kbot, &sr, &si, h, ld, z, cancel)?;
            }
        }
        if ldf > 0 {
            ndfl = 1;
        } else {
            ndfl += 1;
        }
    }
    Ok(())
}

/// Aggressive early deflation (Braman, Byers and Mathias 2002, part II; dlaqr3's logic) on the trailing
/// nw x nw window of ktop..=kbot. Returns (ns, nd): nd eigenvalues deflated (now at the bottom, kbot-nd+1..),
/// and ns unconverged window eigenvalues left in wr/wi[kbot-nd-ns+1..=kbot-nd] to serve as shifts.
#[allow(clippy::too_many_arguments)]
fn aed(
    wantt: bool,
    n: usize,
    ktop: usize,
    kbot: usize,
    nw: usize,
    h: &mut [f64],
    ld: usize,
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    depth: usize,
    cancel: Cancel,
) -> Result<(usize, usize), Result<usize, EigError>> {
    let at = |i: usize, j: usize| i + j * ld;
    let ulp = ULP;
    let smlnum = SAFMIN * (n as f64 / ulp);
    let jw = nw.min(kbot - ktop + 1);
    if jw == 0 {
        return Ok((0, 0));
    }
    let kwtop = kbot + 1 - jw;
    let mut s = if kwtop == ktop { 0.0 } else { h[at(kwtop, kwtop - 1)] };
    if kbot == kwtop {
        // 1x1 deflation window
        wr[kwtop] = h[at(kwtop, kwtop)];
        wi[kwtop] = 0.0;
        if s.abs() <= smlnum.max(ulp * h[at(kwtop, kwtop)].abs()) {
            if kwtop > ktop {
                h[at(kwtop, kwtop - 1)] = 0.0;
            }
            return Ok((0, 1));
        }
        return Ok((1, 0));
    }
    // T = the window (upper Hessenberg part), V = I
    let mut t = vec![0.0; jw * jw];
    for c in 0..jw {
        for r in 0..jw.min(c + 2) {
            t[r + c * jw] = h[at(kwtop + r, kwtop + c)];
        }
    }
    let mut v = vec![0.0; jw * jw];
    for i in 0..jw {
        v[i + i * jw] = 1.0;
    }
    let mut swr = vec![0.0; jw];
    let mut swi = vec![0.0; jw];
    let infqr = {
        let mut za = Some(ZAcc { z: &mut v, ld: jw, rows: jw });
        let r = if jw > NMIN && depth < 2 {
            laqr0(true, jw, 0, jw - 1, &mut t, jw, &mut swr, &mut swi, &mut za, depth + 1, cancel)
        } else {
            lahqr(true, jw, 0, jw - 1, &mut t, jw, &mut swr, &mut swi, &mut za, cancel)
        };
        match r {
            Ok(()) => 0,
            Err(Ok(i)) => i + 1,
            Err(Err(e)) => return Err(Err(e)),
        }
    };
    for j in 0..jw.saturating_sub(3) {
        t[j + 2 + j * jw] = 0.0;
        t[j + 3 + j * jw] = 0.0;
    }
    if jw > 2 {
        t[jw - 1 + (jw - 3) * jw] = 0.0;
    }
    // deflation detection: ns = number of undeflated eigenvalues (window rows 0..ns)
    let mut ns = jw;
    let mut ilst = infqr;
    let mut guard = 0usize;
    while ilst < ns && guard < 4 * jw + 8 {
        guard += 1;
        let bulge = ns >= 2 && t[ns - 1 + (ns - 2) * jw] != 0.0;
        if !bulge {
            let mut foo = t[ns - 1 + (ns - 1) * jw].abs();
            if foo == 0.0 {
                foo = s.abs();
            }
            if (s * v[(ns - 1) * jw]).abs() <= smlnum.max(ulp * foo) {
                ns -= 1;
            } else {
                let mut q: QMat = Some((&mut v, jw, jw));
                let _ = trexc(&mut t, jw, jw, ns - 1, ilst, &mut q);
                ilst += 1;
            }
        } else {
            let mut foo = t[ns - 1 + (ns - 1) * jw].abs() + t[ns - 1 + (ns - 2) * jw].abs().sqrt() * t[ns - 2 + (ns - 1) * jw].abs().sqrt();
            if foo == 0.0 {
                foo = s.abs();
            }
            if (s * v[(ns - 1) * jw]).abs().max((s * v[(ns - 2) * jw]).abs()) <= smlnum.max(ulp * foo) {
                ns -= 2;
            } else {
                let mut q: QMat = Some((&mut v, jw, jw));
                let _ = trexc(&mut t, jw, jw, ns - 1, ilst, &mut q);
                ilst += 2;
            }
        }
    }
    if ns == 0 {
        s = 0.0;
    }
    if ns < jw {
        // sort the undeflated diagonal blocks (infqr..ns) by decreasing magnitude (bubble sort by swaps)
        let evmag = |t: &[f64], i: usize, end: usize| -> (f64, usize) {
            if i + 1 >= end || t[i + 1 + i * jw] == 0.0 {
                (t[i + i * jw].abs(), 1)
            } else {
                (t[i + i * jw].abs() + t[i + 1 + i * jw].abs().sqrt() * t[i + (i + 1) * jw].abs().sqrt(), 2)
            }
        };
        let mut kend = ns;
        let mut sorted = false;
        let mut passes = 0;
        while !sorted && passes < jw + 2 {
            passes += 1;
            sorted = true;
            let mut i = infqr;
            if i >= kend {
                break;
            }
            let (_, bi) = evmag(&t, i, kend);
            let mut kk = i + bi;
            let mut inner = 0;
            while kk < kend && inner < 4 * jw {
                inner += 1;
                let (evi, _) = evmag(&t, i, kend);
                let (evk, _) = evmag(&t, kk, kend);
                if evi >= evk {
                    i = kk;
                } else {
                    sorted = false;
                    let mut q: QMat = Some((&mut v, jw, jw));
                    let (ok, pos) = trexc(&mut t, jw, jw, i, kk, &mut q);
                    i = if ok { pos } else { kk };
                }
                let (_, bi) = evmag(&t, i, kend);
                kk = i + bi;
            }
            kend = i.max(infqr);
            if kend <= infqr {
                break;
            }
        }
    }
    // eigenvalues of the window (all, from infqr)
    let mut i = jw;
    while i > infqr {
        let ii = i - 1;
        if ii == infqr || t[ii + (ii - 1) * jw] == 0.0 {
            wr[kwtop + ii] = t[ii + ii * jw];
            wi[kwtop + ii] = 0.0;
            i -= 1;
        } else {
            let s2 = lanv2(t[ii - 1 + (ii - 1) * jw], t[ii - 1 + ii * jw], t[ii + (ii - 1) * jw], t[ii + ii * jw]);
            wr[kwtop + ii - 1] = s2.rt1r;
            wi[kwtop + ii - 1] = s2.rt1i;
            wr[kwtop + ii] = s2.rt2r;
            wi[kwtop + ii] = s2.rt2i;
            i -= 2;
        }
    }
    if ns < jw || s == 0.0 {
        if ns > 1 && s != 0.0 {
            // reflect the spike back into Hessenberg form
            let mut work: Vec<f64> = (0..ns).map(|c| v[c * jw]).collect();
            let beta = work[0];
            let (_, tau) = larfg(beta, &mut work[1..]);
            work[0] = 1.0;
            for c in 0..jw {
                for r in (c + 2)..jw {
                    t[r + c * jw] = 0.0;
                }
            }
            // T[0..ns, 0..jw] := H T ; T[0..jw?] right on rows 0..ns, cols 0..ns ; V[:, 0..ns] := V H
            for c in 0..jw {
                let mut sm = 0.0;
                for r in 0..ns {
                    sm += work[r] * t[r + c * jw];
                }
                let sm = sm * tau;
                for r in 0..ns {
                    t[r + c * jw] -= sm * work[r];
                }
            }
            for r in 0..ns {
                let mut sm = 0.0;
                for c in 0..ns {
                    sm += t[r + c * jw] * work[c];
                }
                let sm = sm * tau;
                for c in 0..ns {
                    t[r + c * jw] -= sm * work[c];
                }
            }
            for r in 0..jw {
                let mut sm = 0.0;
                for c in 0..ns {
                    sm += v[r + c * jw] * work[c];
                }
                let sm = sm * tau;
                for c in 0..ns {
                    v[r + c * jw] -= sm * work[c];
                }
            }
            // back to Hessenberg form on rows/cols 0..ns
            let mut tau2 = vec![0.0; jw];
            gehrd(&mut t, jw, 0, ns, &mut tau2, cancel).map_err(Err)?;
            let qh = orghr(&t, jw, 0, ns, &tau2, cancel).map_err(Err)?;
            for c in 0..jw {
                for r in (c + 2)..jw {
                    t[r + c * jw] = 0.0;
                }
            }
            let mut vq = vec![0.0; jw * ns];
            gemm(false, false, jw, ns, ns, 1.0, &v, jw, &qh, jw, 0.0, &mut vq, jw);
            v[..jw * ns].copy_from_slice(&vq);
        }
        if kwtop > 0 {
            h[at(kwtop, kwtop - 1)] = s * v[0];
        }
        for c in 0..jw {
            for r in 0..jw.min(c + 2) {
                h[at(kwtop + r, kwtop + c)] = t[r + c * jw];
            }
        }
        // the rest of H and Z
        let ltop = if wantt { 0 } else { ktop };
        if kwtop > ltop {
            let m = kwtop - ltop;
            let mut wv = vec![0.0; m * jw];
            gemm(false, false, m, jw, jw, 1.0, &h[at(ltop, kwtop)..], ld, &v, jw, 0.0, &mut wv, m);
            for c in 0..jw {
                for r in 0..m {
                    h[at(ltop + r, kwtop + c)] = wv[r + c * m];
                }
            }
        }
        if wantt && kbot + 1 < n {
            let nc = n - kbot - 1;
            let mut wt = vec![0.0; jw * nc];
            gemm(true, false, jw, nc, jw, 1.0, &v, jw, &h[at(kwtop, kbot + 1)..], ld, 0.0, &mut wt, jw);
            for c in 0..nc {
                for r in 0..jw {
                    h[at(kwtop + r, kbot + 1 + c)] = wt[r + c * jw];
                }
            }
        }
        if let Some(za) = z.as_mut() {
            let m = za.rows;
            let mut wz = vec![0.0; m * jw];
            gemm(false, false, m, jw, jw, 1.0, &za.z[kwtop * za.ld..], za.ld, &v, jw, 0.0, &mut wz, m);
            for c in 0..jw {
                for r in 0..m {
                    za.z[r + (kwtop + c) * za.ld] = wz[r + c * m];
                }
            }
        }
    }
    let nd = jw - ns;
    let ns_out = ns.saturating_sub(infqr);
    Ok((ns_out, nd))
}

/// The first column of (H - s1)(H - s2) for the 2x2 or 3x3 h at (k, k), scaled (dlaqr1's quantity, from
/// its definition).
fn first_col(h: &[f64], ld: usize, k: usize, nr: usize, s1: (f64, f64), s2: (f64, f64)) -> [f64; 3] {
    let at = |i: usize, j: usize| (k + i) + (k + j) * ld;
    let (sr1, si1) = s1;
    let (sr2, si2) = s2;
    let mut v = [0.0; 3];
    if nr == 2 {
        let s = (h[at(0, 0)] - sr2).abs() + si2.abs() + h[at(1, 0)].abs();
        if s == 0.0 {
            return v;
        }
        let h21s = h[at(1, 0)] / s;
        v[0] = h21s * h[at(0, 1)] + (h[at(0, 0)] - sr1) * ((h[at(0, 0)] - sr2) / s) - si1 * (si2 / s);
        v[1] = h21s * (h[at(0, 0)] + h[at(1, 1)] - sr1 - sr2);
    } else {
        let s = (h[at(0, 0)] - sr2).abs() + si2.abs() + h[at(1, 0)].abs() + h[at(2, 0)].abs();
        if s == 0.0 {
            return v;
        }
        let h21s = h[at(1, 0)] / s;
        let h31s = h[at(2, 0)] / s;
        v[0] = (h[at(0, 0)] - sr1) * ((h[at(0, 0)] - sr2) / s) - si1 * (si2 / s) + h[at(0, 1)] * h21s + h[at(0, 2)] * h31s;
        v[1] = h21s * (h[at(0, 0)] + h[at(1, 1)] - sr1 - sr2) + h[at(1, 2)] * h31s;
        v[2] = h31s * (h[at(0, 0)] + h[at(2, 2)] - sr1 - sr2) + h21s * h[at(2, 1)];
    }
    v
}

/// One small-bulge multishift QR sweep with the shifts (sr[i], si[i]) (pairs: complex conjugate or two
/// real) over ktop..=kbot. See the module comment.
#[allow(clippy::too_many_arguments)]
fn sweep(
    wantt: bool,
    n: usize,
    ktop: usize,
    kbot: usize,
    sr: &[f64],
    si: &[f64],
    h: &mut [f64],
    ld: usize,
    z: &mut Option<ZAcc>,
    cancel: Cancel,
) -> Result<(), Result<usize, EigError>> {
    if kbot < ktop + 2 {
        return Ok(());
    }
    let at = |i: usize, j: usize| i + j * ld;
    let nb = (sr.len().min(si.len()) / 2).min((kbot - ktop) / 3 + 1).max(1);
    if sr.len() < 2 {
        return Ok(());
    }
    let ulp = ULP;
    let smlnum = SAFMIN * (n as f64 / ulp);
    h[at(ktop + 2, ktop)] = 0.0;
    // global steps: bulge b is at q = ktop + s - 3b when ktop <= q <= kbot - 1
    let last = (kbot - 1 - ktop) + 3 * (nb - 1);
    let chunk = (3 * nb).max(6);
    let mut s0 = 0usize;
    let mut refl: Vec<([f64; 3], f64, usize)> = vec![([0.0; 3], 0.0, 0); nb];
    while s0 <= last {
        if cancelled(cancel) {
            return Err(Err(EigError::Cancelled));
        }
        let s1 = (s0 + chunk).min(last + 1); // steps s0..s1
        // window: rows/cols w0..=w1
        let qmin = (ktop + s0).saturating_sub(3 * (nb - 1)).max(ktop);
        let w0 = if qmin > ktop { qmin - 1 } else { ktop };
        let qmax = (ktop + s1 - 1).min(kbot - 1);
        let w1 = (qmax + 3).min(kbot);
        let wn = w1 - w0 + 1;
        let mut u = vec![0.0; wn * wn];
        for i in 0..wn {
            u[i + i * wn] = 1.0;
        }
        for s in s0..s1 {
            for b in 0..nb {
                // leading bulge first: b = 0 is the leading one
                let qs = ktop as isize + s as isize - 3 * b as isize;
                if qs < ktop as isize || qs > kbot as isize - 1 {
                    continue;
                }
                let q = qs as usize;
                let nr = 3.min(kbot - q + 1);
                let s1p = (sr[2 * b], si[2 * b]);
                let s2p = (sr[2 * b + 1], si[2 * b + 1]);
                let (mut v, tau);
                if q == ktop {
                    v = first_col(h, ld, q, nr, s1p, s2p);
                    let (beta, t) = larfg(v[0], &mut v[1..nr]);
                    let _ = beta;
                    tau = t;
                    v[0] = 1.0;
                } else {
                    let c = q - 1;
                    let mut x = [0.0; 3];
                    for r in 0..nr {
                        x[r] = h[at(q + r, c)];
                    }
                    let collapsed = nr == 3 && x[1] == 0.0 && x[2] == 0.0;
                    let (beta, t) = larfg(x[0], &mut x[1..nr]);
                    let mut use_normal = true;
                    if collapsed {
                        // the bulge has collapsed: try reintroducing it with this bulge's shifts
                        let mut vt = first_col(h, ld, q, nr, s1p, s2p);
                        let (_, tt) = larfg(vt[0], &mut vt[1..nr]);
                        let refsum = h[at(q, c)] + vt[1] * h[at(q + 1, c)] + vt[2] * h[at(q + 2, c)];
                        let fill = (h[at(q + 1, c)] - refsum * tt * vt[1]).abs() + (refsum * tt * vt[2]).abs();
                        if fill <= ulp * (h[at(c, c)].abs() + h[at(q, q)].abs() + h[at(q + 1, q + 1)].abs()) {
                            h[at(q, c)] -= refsum * tt;
                            h[at(q + 1, c)] = 0.0;
                            h[at(q + 2, c)] = 0.0;
                            v = [1.0, vt[1], vt[2]];
                            tau = tt;
                            use_normal = false;
                            // apply below
                            apply(h, ld, &mut u, wn, w0, w1, q, nr, &v, tau, kbot);
                            refl[b] = (v, tau, nr);
                        } else {
                            v = [1.0, x[1], x[2]];
                            tau = t;
                        }
                    } else {
                        v = [1.0, x[1], x[2]];
                        tau = t;
                    }
                    if use_normal {
                        h[at(q, c)] = beta;
                        for r in 1..nr {
                            h[at(q + r, c)] = 0.0;
                        }
                    } else {
                        continue;
                    }
                }
                apply(h, ld, &mut u, wn, w0, w1, q, nr, &v, tau, kbot);
                refl[b] = (v, tau, nr);
                // vigilant deflation check of the subdiagonal just passed
                if q > ktop {
                    let k = q - 1;
                    if h[at(k + 1, k)] != 0.0 {
                        let mut tst1 = h[at(k, k)].abs() + h[at(k + 1, k + 1)].abs();
                        if tst1 == 0.0 {
                            if k > ktop {
                                tst1 += h[at(k, k - 1)].abs();
                            }
                            if k + 2 <= kbot {
                                tst1 += h[at(k + 2, k + 1)].abs();
                            }
                        }
                        if h[at(k + 1, k)].abs() <= smlnum.max(ulp * tst1) {
                            let h12 = h[at(k + 1, k)].abs().max(h[at(k, k + 1)].abs());
                            let h21 = h[at(k + 1, k)].abs().min(h[at(k, k + 1)].abs());
                            let h11 = h[at(k + 1, k + 1)].abs().max((h[at(k, k)] - h[at(k + 1, k + 1)]).abs());
                            let h22 = h[at(k + 1, k + 1)].abs().min((h[at(k, k)] - h[at(k + 1, k + 1)]).abs());
                            let scl = h11 + h12;
                            let tst2 = h22 * (h11 / scl);
                            if tst2 == 0.0 || h21 * (h12 / scl) <= smlnum.max(ulp * tst2) {
                                h[at(k + 1, k)] = 0.0;
                            }
                        }
                    }
                }
            }
        }
        let _ = &refl;
        // deferred updates with U: columns right of the window, rows above it, Z
        let right_end = if wantt { n } else { kbot + 1 };
        if w1 + 1 < right_end {
            let nc = right_end - w1 - 1;
            let mut wt = vec![0.0; wn * nc];
            gemm(true, false, wn, nc, wn, 1.0, &u, wn, &h[at(w0, w1 + 1)..], ld, 0.0, &mut wt, wn);
            for c in 0..nc {
                for r in 0..wn {
                    h[at(w0 + r, w1 + 1 + c)] = wt[r + c * wn];
                }
            }
        }
        let top = if wantt { 0 } else { ktop };
        if w0 > top {
            let m = w0 - top;
            let mut wv = vec![0.0; m * wn];
            gemm(false, false, m, wn, wn, 1.0, &h[at(top, w0)..], ld, &u, wn, 0.0, &mut wv, m);
            for c in 0..wn {
                for r in 0..m {
                    h[at(top + r, w0 + c)] = wv[r + c * m];
                }
            }
        }
        if let Some(za) = z.as_mut() {
            let m = za.rows;
            let mut wz = vec![0.0; m * wn];
            gemm(false, false, m, wn, wn, 1.0, &za.z[w0 * za.ld..], za.ld, &u, wn, 0.0, &mut wz, m);
            for c in 0..wn {
                for r in 0..m {
                    za.z[r + (w0 + c) * za.ld] = wz[r + c * m];
                }
            }
        }
        s0 = s1;
    }
    Ok(())
}

/// Applies the reflector (v, tau) on rows/cols q..q+nr inside the window w0..=w1: from the left on columns
/// max(q-1, w0)..=w1 (the bulge column q-1 is already set by the caller, so from q), from the right on rows
/// w0..=min(q+3, kbot); accumulates U := U P.
#[allow(clippy::too_many_arguments)]
#[inline]
fn apply(h: &mut [f64], ld: usize, u: &mut [f64], wn: usize, w0: usize, w1: usize, q: usize, nr: usize, v: &[f64; 3], tau: f64, kbot: usize) {
    if tau == 0.0 {
        return;
    }
    let at = |i: usize, j: usize| i + j * ld;
    let (v2, v3) = (v[1], if nr == 3 { v[2] } else { 0.0 });
    let (t1, t2, t3) = (tau, tau * v2, tau * v3);
    if nr == 3 {
        for j in q..=w1 {
            let sum = h[at(q, j)] + v2 * h[at(q + 1, j)] + v3 * h[at(q + 2, j)];
            h[at(q, j)] -= sum * t1;
            h[at(q + 1, j)] -= sum * t2;
            h[at(q + 2, j)] -= sum * t3;
        }
        let rb = (q + 3).min(kbot);
        for i in w0..=rb {
            let sum = h[at(i, q)] + v2 * h[at(i, q + 1)] + v3 * h[at(i, q + 2)];
            h[at(i, q)] -= sum * t1;
            h[at(i, q + 1)] -= sum * t2;
            h[at(i, q + 2)] -= sum * t3;
        }
        let c0 = q - w0;
        for i in 0..wn {
            let sum = u[i + c0 * wn] + v2 * u[i + (c0 + 1) * wn] + v3 * u[i + (c0 + 2) * wn];
            u[i + c0 * wn] -= sum * t1;
            u[i + (c0 + 1) * wn] -= sum * t2;
            u[i + (c0 + 2) * wn] -= sum * t3;
        }
    } else {
        for j in q..=w1 {
            let sum = h[at(q, j)] + v2 * h[at(q + 1, j)];
            h[at(q, j)] -= sum * t1;
            h[at(q + 1, j)] -= sum * t2;
        }
        let rb = (q + 2).min(kbot);
        for i in w0..=rb {
            let sum = h[at(i, q)] + v2 * h[at(i, q + 1)];
            h[at(i, q)] -= sum * t1;
            h[at(i, q + 1)] -= sum * t2;
        }
        let c0 = q - w0;
        for i in 0..wn {
            let sum = u[i + c0 * wn] + v2 * u[i + (c0 + 1) * wn];
            u[i + c0 * wn] -= sum * t1;
            u[i + (c0 + 1) * wn] -= sum * t2;
        }
    }
}

const NL: usize = 49;

#[allow(clippy::too_many_arguments)]
fn retry_small(
    wantt: bool,
    n: usize,
    ilo: usize,
    kbot: usize,
    h: &mut [f64],
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    cancel: Cancel,
) -> Result<(), Result<usize, EigError>> {
    if n >= NL {
        return laqr0_impl(wantt, n, ilo, kbot, h, n, wr, wi, z, 0, true, cancel);
    }
    let mut hl = vec![0.0; NL * NL];
    for c in 0..n {
        hl[c * NL..c * NL + n].copy_from_slice(&h[c * n..c * n + n]);
    }
    let mut wrl = vec![0.0; NL];
    let mut wil = vec![0.0; NL];
    let r = laqr0_impl(wantt, NL, ilo, kbot, &mut hl, NL, &mut wrl, &mut wil, z, 0, true, cancel);
    for c in 0..n {
        h[c * n..c * n + n].copy_from_slice(&hl[c * NL..c * NL + n]);
    }
    wr[ilo..=kbot].copy_from_slice(&wrl[ilo..=kbot]);
    wi[ilo..=kbot].copy_from_slice(&wil[ilo..=kbot]);
    r
}

/// The Schur form driver (dhseqr): H upper Hessenberg on ilo..=ihi (rows/columns outside already
/// triangular). Eigenvalues outside the block are read off the diagonal. On success with wantt, H is
/// quasi-triangular with standardized 2x2 blocks and zeros below the first subdiagonal.
#[allow(clippy::too_many_arguments)]
pub fn hseqr(
    wantt: bool,
    n: usize,
    ilo: usize,
    ihi: usize,
    h: &mut [f64],
    wr: &mut [f64],
    wi: &mut [f64],
    z: &mut Option<ZAcc>,
    cancel: Cancel,
) -> Result<(), EigError> {
    if n == 0 {
        return Ok(());
    }
    for i in (0..ilo).chain(ihi + 1..n) {
        wr[i] = h[i + i * n];
        wi[i] = 0.0;
    }
    let r = if ihi >= ilo {
        if ihi - ilo + 1 > NMIN {
            laqr0(wantt, n, ilo, ihi, h, n, wr, wi, z, 0, cancel)
        } else {
            match lahqr(wantt, n, ilo, ihi, h, n, wr, wi, z, cancel) {
                // dhseqr 3.12: "A rare DLAHQR failure! DLAQR0 sometimes succeeds when DLAHQR fails." Retry the
                // unconverged block ilo..=kbot with the multishift iteration and aggressive early deflation, on
                // a copy padded with zeros to order NL = 49 when n is smaller (dlaqr0 needs the room).
                Err(Ok(kbot)) => retry_small(wantt, n, ilo, kbot, h, wr, wi, z, cancel),
                r => r,
            }
        }
    } else {
        Ok(())
    };
    match r {
        Ok(()) => {}
        Err(Ok(i)) => return Err(EigError::NoConvergence { index: i + 1 }),
        Err(Err(e)) => return Err(e),
    }
    if n > 2 {
        for c in 0..n - 2 {
            for r in c + 2..n {
                h[r + c * n] = 0.0;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// The cyclic permutation (ones on the subdiagonal, gamma in the corner): the Francis shifts from its
    /// trailing [[0, 0], [1, 0]] are 0 and the double-shift step maps it to itself, so lahqr converges only
    /// through its exceptional shifts (dlahqr's KEXSH). hseqr's fallback to laqr0 would hide a broken
    /// lahqr, so lahqr is called directly.
    fn cyclic(n: usize, gamma: f64) -> Vec<f64> {
        let mut h = vec![0.0; n * n];
        for i in 0..n {
            h[(i + 1) % n + i * n] = if i + 1 == n { gamma } else { 1.0 };
        }
        h
    }

    #[test]
    fn lahqr_needs_its_exceptional_shifts() {
        for n in 3..=40 {
            for gamma in [1.0, -1.0, 0.5, 3.0] {
                let mut h = cyclic(n, gamma);
                let (mut wr, mut wi) = (vec![0.0; n], vec![0.0; n]);
                let r = lahqr(true, n, 0, n - 1, &mut h, n, &mut wr, &mut wi, &mut None, &never);
                assert!(r.is_ok(), "n={n} gamma={gamma}: {r:?}");
                // the eigenvalues are the n-th roots of gamma: all of modulus |gamma|^(1/n)
                let m = gamma.abs().powf(1.0 / n as f64);
                for k in 0..n {
                    assert!((wr[k].hypot(wi[k]) - m).abs() <= 1e-12 * n as f64, "n={n} gamma={gamma}: |w| = {}", wr[k].hypot(wi[k]));
                }
            }
        }
    }

    /// laqr0 (n >= 75) on the same matrices, called directly with `force` so that no fallback hides it.
    #[test]
    fn laqr0_needs_its_exceptional_shifts() {
        for n in [75usize, 76, 90, 128, 150] {
            for gamma in [1.0, -1.0, 0.5] {
                let mut h = cyclic(n, gamma);
                let (mut wr, mut wi) = (vec![0.0; n], vec![0.0; n]);
                let r = laqr0_impl(true, n, 0, n - 1, &mut h, n, &mut wr, &mut wi, &mut None, 0, true, &never);
                assert!(r.is_ok(), "n={n} gamma={gamma}: {r:?}");
                let m = gamma.abs().powf(1.0 / n as f64);
                for k in 0..n {
                    assert!((wr[k].hypot(wi[k]) - m).abs() <= 1e-12 * n as f64, "n={n} gamma={gamma}");
                }
            }
        }
    }

    /// The small QR polls the cancel check (every 8 iterations): a cancel requested before the call ends it
    /// with Cancelled on a matrix that needs iterations.
    #[test]
    fn lahqr_polls_cancel() {
        let n = 40;
        let mut h = vec![0.0; n * n];
        let mut s = 1u64;
        for j in 0..n {
            for i in 0..(j + 2).min(n) {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                h[i + j * n] = (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5;
            }
        }
        let (mut wr, mut wi) = (vec![0.0; n], vec![0.0; n]);
        let r = lahqr(true, n, 0, n - 1, &mut h, n, &mut wr, &mut wi, &mut None, &|| true);
        assert_eq!(r, Err(Err(EigError::Cancelled)));
    }
}
