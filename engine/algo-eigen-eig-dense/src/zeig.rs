//! Drivers: complex Schur form (zgees without sorting), eigenvalues and eigenvectors (zgeev), and
//! MATLAB-style eigenvalue condition numbers (condeig).

use crate::types::{cancelled, check_square, finite_out_c, BalanceJob, Balanced, C64, Cancel, EigError, EigOpts};
use crate::zbal::{gebak_vectors, gebal_finite};
use crate::zhess::{gehrd, unghr, zero_below_sub};
use crate::zlaqr::hqr;
use crate::zqr::ZRows;
use crate::zutil::{max_abs, range_scale, ZERO};
use crate::zvec::{back_transform, left_vectors, normalize_columns, right_vectors};

/// Complex Schur form A = Z T Z^H.
#[derive(Clone, Debug)]
pub struct ZSchur {
    pub t: Vec<C64>,
    pub z: Option<Vec<C64>>,
    pub w: Vec<C64>,
}

/// Eigenvalues and (unit 2-norm, largest component real positive) eigenvectors.
#[derive(Clone, Debug)]
pub struct ZEig {
    pub w: Vec<C64>,
    pub vl: Option<Vec<C64>>,
    pub vr: Option<Vec<C64>>,
}

/// Eigenvalues, right eigenvectors and the condition numbers c_i = ||x|| ||y|| / |y^H x|.
#[derive(Clone, Debug)]
pub struct ZCondEig {
    pub w: Vec<C64>,
    pub vr: Vec<C64>,
    pub c: Vec<f64>,
}

/// Checks the input and returns a copy of its n x n part.
fn prepare(a: &[C64], n: usize) -> Result<Vec<C64>, EigError> {
    let nn = check_square(n, a.len())?;
    let a = &a[..nn];
    if a.iter().any(|z| !z.is_finite()) {
        return Err(EigError::NonFinite);
    }
    Ok(a.to_vec())
}

/// Scales `a` by a power of 2 into zgeev's safe range; returns the factor (1 when none).
fn scale_into_range(a: &mut [C64]) -> f64 {
    match range_scale(max_abs(a)) {
        Some(f) => {
            for z in a.iter_mut() {
                *z = z.scale(f);
            }
            f
        }
        None => 1.0,
    }
}

/// Complex Schur form of A: T upper triangular (exact zeros below the diagonal), Z unitary,
/// A = Z T Z^H, w = diag(T). Permutation-only balancing, as zgees. A is scaled by a power of 2 into a safe range when its
/// largest entry is tiny or huge (as zgees does), and T is scaled back.
pub fn zschur(a: &[C64], n: usize, want_z: bool, cancel: Cancel) -> Result<ZSchur, EigError> {
    let mut h = prepare(a, n)?;
    if n == 0 {
        return Ok(ZSchur { t: Vec::new(), z: if want_z { Some(Vec::new()) } else { None }, w: Vec::new() });
    }
    let f = scale_into_range(&mut h);
    // permutation-only balancing, as zgees does (zgebal 'P'): rows and columns that isolate an eigenvalue are
    // moved out of the active block. Without it zlahqr failed on [[1,0,0],[1,0,0],[0,-1e93,1e55]] (already
    // Hessenberg, extremely nonnormal), whose eigenvalues the permutation alone exposes.
    let bal = gebal_finite(&mut h, n, BalanceJob::Permute, cancel)?;
    let (ilo, ihi) = (bal.ilo, bal.ihi);
    let mut tau = vec![ZERO; n];
    gehrd(&mut h, n, ilo, ihi, &mut tau, cancel)?;
    let mut z = if want_z { Some(unghr(&h, n, ilo, ihi, &tau, cancel)?) } else { None };
    zero_below_sub(&mut h, n);
    let mut w = vec![ZERO; n];
    let zr = z.as_mut().map(|z| ZRows { z: z.as_mut_slice(), lo: ilo, hi: ihi });
    hqr(true, &mut h, n, ilo, ihi, &mut w, zr, cancel)?;
    if let Some(zz) = z.as_mut() {
        crate::zbal::gebak(&bal, false, zz, n, n);
    }
    // exact zeros below the diagonal (all were set by deflation already)
    for j in 0..n {
        for v in h[j * n + j + 1..j * n + n].iter_mut() {
            *v = ZERO;
        }
    }
    if f != 1.0 {
        let g = 1.0 / f;
        for v in h.iter_mut() {
            *v = v.scale(g);
        }
    }
    let w: Vec<C64> = (0..n).map(|i| h[i + i * n]).collect();
    for x in [&h[..], z.as_deref().unwrap_or(&[]), &w[..]] {
        finite_out_c(x)?;
    }
    Ok(ZSchur { t: h, z, w })
}

/// Eigenvalues only (zgeev with JOBVL = JOBVR = 'N'; balancing on).
pub fn zeigvals(a: &[C64], n: usize, cancel: Cancel) -> Result<Vec<C64>, EigError> {
    Ok(zeig(a, n, EigOpts { balance: true, left: false, right: false }, cancel)?.w)
}

/// Eigenvalues and eigenvectors of A (zgeev). Balancing ('B') when `opts.balance`; A is scaled into a safe
/// range by a power of 2 as zgeev does. Vectors: unit 2-norm, component of largest re^2+im^2 (first on ties)
/// real and positive. Eigenvalues in Schur diagonal order.
pub fn zeig(a: &[C64], n: usize, opts: EigOpts, cancel: Cancel) -> Result<ZEig, EigError> {
    let mut h = prepare(a, n)?;
    let want_v = opts.left || opts.right;
    if n == 0 {
        let e = || if want_v { Some(Vec::new()) } else { None };
        return Ok(ZEig {
            w: Vec::new(),
            vl: if opts.left { e() } else { None },
            vr: if opts.right { e() } else { None },
        });
    }
    // Deviation from zgeev's order (scale, then balance): when balancing, balance first and scale the
    // balanced matrix into range afterwards. Balancing by powers of 2 is exact, while scaling a widely graded A
    // into [smlnum, bignum] first can underflow its small entries (which balancing would have brought to
    // O(||B||)). Only for max|a_ij| > 2^1000, where the row/column norms of balancing could overflow, is
    // A scaled first, as zgeev does.
    // A matrix with max|a| < 1 is first scaled up exactly to max in [1, 2), so that zgebal's absolute guards
    // act on 2^k A as on A (see real.rs::eig_full).
    use crate::types::{exponent, ldexp};
    let shift = |h: &mut [C64], k: i32| {
        for z in h.iter_mut() {
            *z = C64::new(ldexp(z.re, k), ldexp(z.im, k));
        }
    };
    let pow2 = |f: f64| if f == 1.0 { 0 } else { exponent(f) };
    let bal;
    // A was multiplied by 2^ek in total
    let mut ek = 0i32;
    let amax = max_abs(&h);
    if opts.balance && amax <= 2f64.powi(1000) {
        if amax > 0.0 && amax < 1.0 {
            ek = -exponent(amax);
            shift(&mut h, ek);
        }
        bal = gebal_finite(&mut h, n, BalanceJob::Both, cancel)?;
        ek += pow2(scale_into_range(&mut h));
    } else {
        ek = pow2(scale_into_range(&mut h));
        bal = gebal_finite(&mut h, n, if opts.balance { BalanceJob::Both } else { BalanceJob::None }, cancel)?;
    }
    let (ilo, ihi) = (bal.ilo, bal.ihi);
    let mut tau = vec![ZERO; n];
    gehrd(&mut h, n, ilo, ihi, &mut tau, cancel)?;
    let mut w = vec![ZERO; n];
    for i in (0..ilo).chain(ihi..n) {
        w[i] = h[i + i * n];
    }
    let mut vl = None;
    let mut vr = None;
    if want_v {
        let mut z = unghr(&h, n, ilo, ihi, &tau, cancel)?;
        zero_below_sub(&mut h, n);
        hqr(true, &mut h, n, ilo, ihi, &mut w, Some(ZRows { z: &mut z, lo: ilo, hi: ihi }), cancel)?;
        if cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        if opts.right {
            let x = right_vectors(&h, n, cancel)?;
            let mut v = back_transform(&z, &x, n, true, cancel)?;
            finish(&bal, false, &mut v, n);
            vr = Some(v);
        }
        if opts.left {
            let y = left_vectors(&h, n, cancel)?;
            let mut v = back_transform(&z, &y, n, false, cancel)?;
            finish(&bal, true, &mut v, n);
            vl = Some(v);
        }
    } else {
        zero_below_sub(&mut h, n);
        hqr(false, &mut h, n, ilo, ihi, &mut w, None, cancel)?;
    }
    if ek != 0 {
        shift(&mut w, -ek);
    }
    for x in [&w[..], vl.as_deref().unwrap_or(&[]), vr.as_deref().unwrap_or(&[])] {
        finite_out_c(x)?;
    }
    Ok(ZEig { w, vl, vr })
}

fn finish(bal: &Balanced, left: bool, v: &mut [C64], n: usize) {
    gebak_vectors(bal, left, v, n);
    normalize_columns(v, n);
}

/// MATLAB condeig: eigenvalues, right eigenvectors (as zeig) and c_i = ||x_i|| ||y_i|| / |y_i^H x_i| with x_i,
/// y_i the right and left eigenvectors of A itself (balancing undone); c_i = inf when y_i^H x_i = 0.
pub fn zcondeig(a: &[C64], n: usize, cancel: Cancel) -> Result<ZCondEig, EigError> {
    let e = zeig(a, n, EigOpts { balance: true, left: true, right: true }, cancel)?;
    let (Some(vr), Some(vl)) = (e.vr, e.vl) else {
        return Err(EigError::BadArgument);
    };
    let mut c = vec![0.0; n];
    for (j, cj) in c.iter_mut().enumerate() {
        let x = &vr[j * n..j * n + n];
        let y = &vl[j * n..j * n + n];
        let mut d = ZERO;
        for (yy, xx) in y.iter().zip(x) {
            d += yy.conj() * *xx;
        }
        let nx = crate::zutil::nrm2(x);
        let ny = crate::zutil::nrm2(y);
        let ad = d.abs();
        *cj = if ad == 0.0 { f64::INFINITY } else { (nx * ny) / ad };
    }
    Ok(ZCondEig { w: e.w, vr, c })
}
