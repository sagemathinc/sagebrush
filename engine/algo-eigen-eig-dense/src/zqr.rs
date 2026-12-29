//! Single-shift complex QR on an upper Hessenberg matrix (zlahqr semantics): Wilkinson shift, the
//! Ahues-Tisseur deflation criterion, exceptional shifts every 10 iterations without deflation, the
//! "two consecutive small subdiagonals" start, and the 30*max(10, nh) iteration limit per eigenvalue.

use crate::types::{cancelled, Cancel, EigError, C64};
use crate::zutil::{cabs1, larfg, scal, SAFMIN, ULP};

const DAT1: f64 = 0.75;
const KEXSH: usize = 10;

/// The Schur vectors to update: Z (ld n), rows iloz..ihiz (half-open).
pub(crate) struct ZRows<'a> {
    pub z: &'a mut [C64],
    pub lo: usize,
    pub hi: usize,
}

#[inline]
fn scale_row(h: &mut [C64], n: usize, row: usize, c0: usize, c1: usize, s: C64) {
    for j in c0..c1 {
        h[row + j * n] = h[row + j * n] * s;
    }
}

/// zlahqr on rows/columns ilo..ihi of H (n x n, ld n). With `wantt` the full Schur form is computed
/// (columns 0..n updated), otherwise only the eigenvalues. Eigenvalues ilo..ihi go to w.
/// Errors: NoConvergence { index } with LAPACK's 1-based INFO, Cancelled.
#[allow(clippy::too_many_arguments)]
pub(crate) fn lahqr(wantt: bool, h: &mut [C64], n: usize, ilo: usize, ihi: usize, w: &mut [C64], mut zr: Option<ZRows>, cancel: Cancel) -> Result<(), EigError> {
    if h.len() < n * n || w.len() < n || ihi > n || ilo > ihi {
        return Err(EigError::BadArgument);
    }
    if let Some(z) = &zr {
        if z.z.len() < n * n || z.hi > n || z.lo > z.hi {
            return Err(EigError::BadArgument);
        }
    }
    if ihi == ilo {
        return Ok(());
    }
    let ihl = ihi - 1; // last active index (inclusive)
    if ilo == ihl {
        w[ilo] = h[ilo + ilo * n];
        return Ok(());
    }
    let at = |r: usize, c: usize| r + c * n;
    // clear out the trash below the subdiagonal
    if ihl >= 3 {
        for j in ilo..=ihl - 3 {
            h[at(j + 2, j)] = C64::ZERO;
            h[at(j + 3, j)] = C64::ZERO;
        }
    }
    if ilo + 2 <= ihl {
        h[at(ihl, ihl - 2)] = C64::ZERO;
    }
    let (jlo, jhi) = if wantt { (0, n - 1) } else { (ilo, ihl) };
    // make the subdiagonal real
    for i in ilo + 1..=ihl {
        let hv = h[at(i, i - 1)];
        if hv.im != 0.0 {
            let sc = hv.unit().conj();
            h[at(i, i - 1)] = C64::new(hv.abs(), 0.0);
            scale_row(h, n, i, i, jhi + 1, sc);
            let rend = jhi.min(i + 1);
            scal(&mut h[at(jlo, i)..=at(rend, i)], sc.conj());
            if let Some(z) = zr.as_mut() {
                scal(&mut z.z[z.lo + i * n..z.hi + i * n], sc.conj());
            }
        }
    }
    let nh = ihl - ilo + 1;
    let smlnum = SAFMIN * (nh as f64 / ULP);
    let (mut i1, mut i2) = (0usize, n - 1);
    let itmax = 30 * nh.max(10);
    let mut kdefl = 0usize;
    // ie = one past the current last active index (LAPACK's I + 1)
    let mut ie = ihl + 1;
    while ie > ilo {
        let i = ie - 1;
        let mut l = ilo;
        let mut converged = false;
        for _its in 0..=itmax {
            if cancelled(cancel) {
                return Err(EigError::Cancelled);
            }
            // look for a single small subdiagonal element
            let mut k = i;
            while k > l {
                let hkk1 = h[at(k, k - 1)];
                if cabs1(hkk1) <= smlnum {
                    break;
                }
                let mut tst = cabs1(h[at(k - 1, k - 1)]) + cabs1(h[at(k, k)]);
                if tst == 0.0 {
                    if k >= ilo + 2 {
                        tst += h[at(k - 1, k - 2)].re.abs();
                    }
                    if k < ihl {
                        tst += h[at(k + 1, k)].re.abs();
                    }
                }
                if hkk1.re.abs() <= ULP * tst {
                    // Ahues and Tisseur (LAWN 122, 1997)
                    let a1 = cabs1(hkk1);
                    let a2 = cabs1(h[at(k - 1, k)]);
                    let ab = a1.max(a2);
                    let ba = a1.min(a2);
                    let b1 = cabs1(h[at(k, k)]);
                    let b2 = cabs1(h[at(k - 1, k - 1)] - h[at(k, k)]);
                    let aa = b1.max(b2);
                    let bb = b1.min(b2);
                    let s = aa + ab;
                    if ba * (ab / s) <= smlnum.max(ULP * (bb * (aa / s))) {
                        break;
                    }
                }
                k -= 1;
            }
            l = k;
            if l > ilo {
                h[at(l, l - 1)] = C64::ZERO;
            }
            if l >= i {
                converged = true;
                break;
            }
            kdefl += 1;
            if !wantt {
                i1 = l;
                i2 = i;
            }
            // shift
            let mut t;
            if kdefl % (2 * KEXSH) == 0 {
                let s = DAT1 * h[at(i, i - 1)].re.abs();
                t = h[at(i, i)] + C64::new(s, 0.0);
            } else if kdefl % KEXSH == 0 {
                let s = DAT1 * h[at(l + 1, l)].re.abs();
                t = h[at(l, l)] + C64::new(s, 0.0);
            } else {
                // Wilkinson's shift
                t = h[at(i, i)];
                let u = h[at(i - 1, i)].sqrt() * h[at(i, i - 1)].sqrt();
                let mut s = cabs1(u);
                if s != 0.0 {
                    let x = (h[at(i - 1, i - 1)] - t).scale(0.5);
                    let sx = cabs1(x);
                    s = s.max(sx);
                    let xs = x.unscale(s);
                    let us = u.unscale(s);
                    let mut y = (xs * xs + us * us).sqrt().scale(s);
                    if sx > 0.0 {
                        let xn = x.unscale(sx);
                        if xn.re * y.re + xn.im * y.im < 0.0 {
                            y = -y;
                        }
                    }
                    let d = x + y;
                    if d != C64::ZERO {
                        let tn = t - u * u.div(d);
                        if tn.is_finite() {
                            t = tn;
                        }
                    }
                }
            }
            // look for two consecutive small subdiagonal elements
            let mut m = i - 1;
            let mut v0;
            let mut v1;
            loop {
                let h11 = h[at(m, m)];
                let h22 = h[at(m + 1, m + 1)];
                let mut h11s = h11 - t;
                let mut h21 = h[at(m + 1, m)].re;
                let s = cabs1(h11s) + h21.abs();
                h11s = h11s.unscale(s);
                h21 /= s;
                v0 = h11s;
                v1 = C64::new(h21, 0.0);
                if m == l {
                    break;
                }
                let h10 = h[at(m, m - 1)].re;
                if h10.abs() * h21.abs() <= ULP * (cabs1(h11s) * (cabs1(h11) + cabs1(h22))) {
                    break;
                }
                m -= 1;
            }
            // the single-shift QR step
            for k in m..i {
                if k > m {
                    v0 = h[at(k, k - 1)];
                    v1 = h[at(k + 1, k - 1)];
                }
                let mut xv = [v1];
                let (beta, t1) = larfg(v0, &mut xv);
                let v2 = xv[0];
                if k > m {
                    h[at(k, k - 1)] = beta;
                    h[at(k + 1, k - 1)] = C64::ZERO;
                }
                let t2 = (t1 * v2).re;
                let t1c = t1.conj();
                for j in k..=i2 {
                    let c = j * n + k;
                    let (hk, hk1) = (h[c], h[c + 1]);
                    let sum = t1c * hk + hk1.scale(t2);
                    h[c] = hk - sum;
                    h[c + 1] = hk1 - sum * v2;
                }
                let v2c = v2.conj();
                let jend = (k + 2).min(i);
                {
                    let (left, right) = h.split_at_mut((k + 1) * n);
                    let ck = &mut left[k * n + i1..k * n + jend + 1];
                    let ck1 = &mut right[i1..jend + 1];
                    for (x, y) in ck.iter_mut().zip(ck1.iter_mut()) {
                        let sum = t1 * *x + y.scale(t2);
                        *x -= sum;
                        *y -= sum * v2c;
                    }
                }
                if let Some(z) = zr.as_mut() {
                    let (left, right) = z.z.split_at_mut((k + 1) * n);
                    let ck = &mut left[k * n + z.lo..k * n + z.hi];
                    let ck1 = &mut right[z.lo..z.hi];
                    for (x, y) in ck.iter_mut().zip(ck1.iter_mut()) {
                        let sum = t1 * *x + y.scale(t2);
                        *x -= sum;
                        *y -= sum * v2c;
                    }
                }
                if k == m && m > l {
                    // the first reflector perturbs H(m+1, m) etc.; restore a real subdiagonal
                    let temp = C64::ONE - t1;
                    let temp = temp.unit();
                    h[at(m + 1, m)] = h[at(m + 1, m)] * temp.conj();
                    if m + 2 <= i {
                        h[at(m + 2, m + 1)] = h[at(m + 2, m + 1)] * temp;
                    }
                    for j in m..=i {
                        if j != m + 1 {
                            if i2 > j {
                                scale_row(h, n, j, j + 1, i2 + 1, temp);
                            }
                            scal(&mut h[at(i1, j)..at(j, j)], temp.conj());
                            if let Some(z) = zr.as_mut() {
                                scal(&mut z.z[z.lo + j * n..z.hi + j * n], temp.conj());
                            }
                        }
                    }
                }
            }
            // make H(i, i-1) real
            let temp = h[at(i, i - 1)];
            if temp.im != 0.0 {
                let rtemp = temp.abs();
                h[at(i, i - 1)] = C64::new(rtemp, 0.0);
                let temp = temp.unit();
                if i2 > i {
                    scale_row(h, n, i, i + 1, i2 + 1, temp.conj());
                }
                scal(&mut h[at(i1, i)..at(i, i)], temp);
                if let Some(z) = zr.as_mut() {
                    scal(&mut z.z[z.lo + i * n..z.hi + i * n], temp);
                }
            }
        }
        if !converged {
            return Err(EigError::NoConvergence { index: i + 1 });
        }
        w[i] = h[at(i, i)];
        kdefl = 0;
        ie = l;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// A complex cyclic permutation times a phase: the Wilkinson shift from the trailing [[0, 0], [p, 0]] is
    /// 0 and the single-shift step maps the matrix to itself, so zlahqr converges only through its
    /// exceptional shifts (iterations 10 and 20). Called directly: zhseqr's fallback would hide it.
    #[test]
    fn lahqr_needs_its_exceptional_shifts() {
        for n in 2..=40 {
            for phase in [C64::ONE, C64::new(0.6, 0.8), C64::new(0.0, -2.0)] {
                let mut h = vec![C64::ZERO; n * n];
                for i in 0..n {
                    h[(i + 1) % n + i * n] = phase;
                }
                let mut w = vec![C64::ZERO; n];
                let r = lahqr(true, &mut h, n, 0, n, &mut w, None, &never);
                assert!(r.is_ok(), "n={n} phase={phase:?}: {r:?}");
                let m = phase.abs();
                for z in &w {
                    assert!((z.abs() - m).abs() <= 1e-12 * n as f64, "n={n}: |w| = {}", z.abs());
                }
            }
        }
    }

    #[test]
    fn lahqr_polls_cancel() {
        let n = 40;
        let mut h = vec![C64::ZERO; n * n];
        let mut s = 7u64;
        for j in 0..n {
            for i in 0..(j + 2).min(n) {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                let x = (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5;
                h[i + j * n] = C64::new(x, 0.5 - x * x);
            }
        }
        let mut w = vec![C64::ZERO; n];
        assert_eq!(lahqr(true, &mut h, n, 0, n, &mut w, None, &|| true), Err(EigError::Cancelled));
    }
}
