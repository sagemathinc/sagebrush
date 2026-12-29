//! Balancing of a complex matrix (LAPACK 3.12 zgebal semantics; Parlett and Reinsch 1969) and the
//! back-transformation of eigenvectors (zgebak).

use crate::types::{cancelled, check_square, BalanceJob, Balanced, Cancel, EigError, C64};
use crate::zutil::{cabs1, nrm2, SAFMIN, ULP};

#[inline]
fn nz(z: C64) -> bool {
    z.re != 0.0 || z.im != 0.0
}

/// Balances A in place: B = D^-1 P^T A P D. See `Balanced` for the meaning of (ilo, ihi, scale). When the
/// row search isolates everything down to a single row, `ilo == ihi == 0` (LAPACK's ILO = IHI = 1 early
/// return, where that row is isolated too).
pub fn zgebal(a: &mut [C64], n: usize, job: BalanceJob, cancel: Cancel) -> Result<Balanced, EigError> {
    let nn = check_square(n, a.len())?;
    if a[..nn].iter().any(|z| !z.is_finite()) {
        return Err(EigError::NonFinite);
    }
    gebal_finite(&mut a[..nn], n, job, cancel)
}

/// MATLAB `[T, B] = balance(A)` for complex A: T = P D (real; one nonzero, a power of 2, per row and column)
/// and B = T^-1 A T, from zgebal with job 'B'.
pub fn zbalance_matlab(a: &[C64], n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<C64>), EigError> {
    let nn = check_square(n, a.len())?;
    let mut bm = a[..nn].to_vec();
    if bm.iter().any(|z| !z.is_finite()) {
        return Err(EigError::NonFinite);
    }
    let bal = gebal_finite(&mut bm, n, BalanceJob::Both, cancel)?;
    let mut tc = vec![C64::ZERO; nn];
    for i in 0..n {
        tc[i + i * n] = C64::ONE;
    }
    gebak(&bal, false, &mut tc, n, n);
    let t: Vec<f64> = tc.iter().map(|z| z.re).collect();
    crate::types::finite_out(&t)?;
    crate::types::finite_out_c(&bm)?;
    Ok((t, bm))
}

/// zgebal on a finite n x n matrix (`a.len() == n*n`).
pub(crate) fn gebal_finite(a: &mut [C64], n: usize, job: BalanceJob, cancel: Cancel) -> Result<Balanced, EigError> {
    if n == 0 {
        return Ok(Balanced { ilo: 0, ihi: 0, scale: Vec::new() });
    }
    let mut scale = vec![1.0f64; n];
    if job == BalanceJob::None {
        return Ok(Balanced { ilo: 0, ihi: n, scale });
    }
    // k = first active index, l = one past the last active index
    let (mut k, mut l) = (0usize, n);
    if job != BalanceJob::Scale {
        (k, l) = crate::balance::permute(a, n, nz, &mut scale, cancel)?;
        if l == 0 {
            return Ok(Balanced { ilo: 0, ihi: 0, scale });
        }
    }
    for s in scale[k..l].iter_mut() {
        *s = 1.0;
    }
    if job == BalanceJob::Permute {
        return Ok(Balanced { ilo: k, ihi: l, scale });
    }
    const SCLFAC: f64 = 2.0;
    const FACTOR: f64 = 0.95;
    let sfmin1 = SAFMIN / ULP;
    let sfmax1 = 1.0 / sfmin1;
    let sfmin2 = sfmin1 * SCLFAC;
    let sfmax2 = 1.0 / sfmin2;
    let mut noconv = true;
    // Each accepted step lowers sum(c + r) by a factor <= 0.95, so this terminates; the cap is a guard.
    let mut sweeps = 0usize;
    let mut colbuf = vec![C64::ZERO; n];
    while noconv && sweeps < 10_000 {
        noconv = false;
        sweeps += 1;
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        for i in k..l {
            let c = nrm2(&a[k + i * n..l + i * n]);
            for (t, cc) in colbuf[..l - k].iter_mut().zip(k..l) {
                *t = a[i + cc * n];
            }
            let r = nrm2(&colbuf[..l - k]);
            let ca = argmax_abs1((0..l).map(|rr| a[rr + i * n]));
            let ra = argmax_abs1((k..n).map(|cc| a[i + cc * n]));
            if c == 0.0 || r == 0.0 {
                continue;
            }
            let (mut c, mut r, mut ca, mut ra) = (c, r, ca, ra);
            let mut g = r / SCLFAC;
            let mut f = 1.0f64;
            let s = c + r;
            while c < g && f.max(c).max(ca) < sfmax2 && r.min(g).min(ra) > sfmin2 {
                f *= SCLFAC;
                c *= SCLFAC;
                ca *= SCLFAC;
                r /= SCLFAC;
                g /= SCLFAC;
                ra /= SCLFAC;
            }
            g = c / SCLFAC;
            while g >= r && r.max(ra) < sfmax2 && f.min(c).min(g).min(ca) > sfmin2 {
                f /= SCLFAC;
                c /= SCLFAC;
                g /= SCLFAC;
                ca /= SCLFAC;
                r *= SCLFAC;
                ra *= SCLFAC;
            }
            if c + r >= FACTOR * s {
                continue;
            }
            if f < 1.0 && scale[i] < 1.0 && f * scale[i] <= sfmin1 {
                continue;
            }
            if f > 1.0 && scale[i] > 1.0 && scale[i] >= sfmax1 / f {
                continue;
            }
            let g = 1.0 / f;
            scale[i] *= f;
            noconv = true;
            for cc in k..n {
                a[i + cc * n] = a[i + cc * n].scale(g);
            }
            for v in a[i * n..i * n + l].iter_mut() {
                *v = v.scale(f);
            }
        }
    }
    Ok(Balanced { ilo: k, ihi: l, scale })
}

/// |z| of the first entry of largest |re| + |im| (izamax then abs), 0 for an empty sequence.
fn argmax_abs1(it: impl Iterator<Item = C64>) -> f64 {
    let mut best = -1.0f64;
    let mut val = C64::ZERO;
    for z in it {
        let m = cabs1(z);
        if m > best {
            best = m;
            val = z;
        }
    }
    val.abs()
}

/// zgebak for eigenvectors with a per-column power of 2 (see the real `gebak_vectors`): each entry is
/// multiplied by 2^(e_i - m), 2^e_i the balancing factor of row i (inverted for left vectors) and m the largest
/// exponent(v_ij) + e_i of the column, so no entry overflows and the column's largest entry lands in [1, 2).
pub(crate) fn gebak_vectors(bal: &Balanced, left: bool, v: &mut [C64], n: usize) {
    use crate::types::{exponent, ldexp};
    if n == 0 || bal.scale.len() < n || v.len() < n * n {
        return;
    }
    let ex: Vec<i32> = (0..n)
        .map(|i| {
            if i >= bal.ilo && i < bal.ihi && bal.scale[i] > 0.0 && bal.scale[i].is_finite() {
                let e = exponent(bal.scale[i]);
                if left {
                    -e
                } else {
                    e
                }
            } else {
                0
            }
        })
        .collect();
    for j in 0..n {
        let col = &mut v[j * n..j * n + n];
        let mut m = i32::MIN;
        for (i, z) in col.iter().enumerate() {
            let a = z.re.abs().max(z.im.abs());
            if a != 0.0 && a.is_finite() {
                m = m.max(exponent(a) + ex[i]);
            }
        }
        if m == i32::MIN {
            continue;
        }
        for (i, z) in col.iter_mut().enumerate() {
            *z = C64::new(ldexp(z.re, ex[i] - m), ldexp(z.im, ex[i] - m));
        }
    }
    let mut unit = bal.clone();
    for (i, s) in unit.scale.iter_mut().enumerate() {
        if i >= bal.ilo && i < bal.ihi {
            *s = 1.0;
        }
    }
    gebak(&unit, left, v, n, n);
}

/// zgebak: transforms the eigenvectors of the balanced matrix (columns of `v`, n x m, ld n) back to those
/// of A. `left` selects left eigenvectors (rows scaled by 1/d_i) instead of right (by d_i).
pub(crate) fn gebak(bal: &Balanced, left: bool, v: &mut [C64], n: usize, m: usize) {
    if n == 0 || m == 0 || bal.scale.len() < n || v.len() < n * m {
        return;
    }
    let (ilo, ihi) = (bal.ilo.min(n), bal.ihi.min(n));
    if ilo < ihi {
        for i in ilo..ihi {
            let s = if left { 1.0 / bal.scale[i] } else { bal.scale[i] };
            if s != 1.0 {
                for j in 0..m {
                    v[i + j * n] = v[i + j * n].scale(s);
                }
            }
        }
    }
    for ii in 0..n {
        if ii >= ilo && ii < ihi {
            continue;
        }
        let i = if ii < ilo { ilo - 1 - ii } else { ii };
        let kf = bal.scale[i];
        if !(kf >= 0.0 && kf < n as f64) {
            continue;
        }
        let k = kf as usize;
        if k != i {
            for j in 0..m {
                v.swap(i + j * n, k + j * n);
            }
        }
    }
}
