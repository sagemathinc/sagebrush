//! Drivers for real nonsymmetric matrices: `hessenberg` (scipy.linalg.hessenberg, MATLAB hess), `schur`
//! (dgees: scipy.linalg.schur, MATLAB schur), `eig`/`eigvals` (dgeev: numpy.linalg.eig/eigvals,
//! scipy.linalg.eig, MATLAB eig), `condeig` (MATLAB condeig), `rsf2csf`, and `pack_complex`.

use crate::balance::{gebak, gebak_vectors, gebal};
use crate::blas::{gemm, SAFMIN, ULP};
use crate::hess::{gehrd, orghr};
use crate::hqr::{hseqr, ZAcc};
use crate::trevc;
use crate::types::{check_square, exponent, finite_out, finite_out_c, scale_max_to_one, BalanceJob, Balanced, Cancel, EigError, EigOpts, C64};

fn finite(a: &[f64]) -> Result<(), EigError> {
    if a.iter().all(|x| x.is_finite()) {
        Ok(())
    } else {
        Err(EigError::NonFinite)
    }
}

/// The power of 2 by which A is scaled into [sqrt(safmin)/ulp, ulp/sqrt(safmin)] in max-norm (dgeev's
/// range; a power of 2 so the scaling is exact): returns the exponent e (A := 2^e A), 0 when in range.
pub(crate) fn scale_exponent(anrm: f64) -> i32 {
    let smlnum = SAFMIN.sqrt() / ULP;
    let bignum = 1.0 / smlnum;
    if anrm > 0.0 && anrm < smlnum {
        let e = (smlnum / anrm).log2().ceil() as i32;
        e.clamp(0, 2000)
    } else if anrm > bignum {
        let e = -((anrm / bignum).log2().ceil() as i32);
        e.clamp(-2000, 0)
    } else {
        0
    }
}

/// The power of 2 that brings max|a| = anrm into [1, 2) (0 for anrm = 0). The real QR front ends apply it
/// before the iteration (SPEC.md D6): dlanv2's test z >= 4 eps and the 2x2 decisions built on it are
/// absolute, so without it [[-1,1],[2,1]] and 2^-60 times it gave their eigenvalues in opposite orders.
pub(crate) fn unit_exponent(anrm: f64) -> i32 {
    if anrm > 0.0 && anrm.is_finite() {
        -exponent(anrm)
    } else {
        0
    }
}

/// x * 2^e without intermediate overflow/underflow beyond the result's own
pub(crate) fn ldexp(x: f64, e: i32) -> f64 {
    let mut x = x;
    let mut e = e;
    while e > 1000 {
        x *= 2f64.powi(1000);
        e -= 1000;
    }
    while e < -1000 {
        x *= 2f64.powi(-1000);
        e += 1000;
    }
    x * 2f64.powi(e)
}

/// The result of [`hessenberg`]: H (exact zeros below the subdiagonal) and, if asked, Q with A = Q H Q^T.
#[derive(Clone, Debug)]
pub struct Hess {
    pub h: Vec<f64>,
    pub q: Option<Vec<f64>>,
}

/// Hessenberg decomposition A = Q H Q^T (no balancing). A is scaled into range by a power of 2 first, as
/// for eig, so that no column norm in the reduction overflows when the entries are near f64::MAX.
pub fn hessenberg(a: &[f64], n: usize, want_q: bool, cancel: Cancel) -> Result<Hess, EigError> {
    let nn = check_square(n, a.len())?;
    let mut h = a[..nn].to_vec();
    finite(&h)?;
    let e = scale_exponent(h.iter().fold(0.0f64, |m, x| m.max(x.abs())));
    if e != 0 {
        h.iter_mut().for_each(|x| *x = ldexp(*x, e));
    }
    let mut tau = vec![0.0; n.max(1)];
    gehrd(&mut h, n, 0, n, &mut tau, cancel)?;
    let q = if want_q { Some(orghr(&h, n, 0, n, &tau, cancel)?) } else { None };
    for c in 0..n {
        for r in (c + 2)..n {
            h[r + c * n] = 0.0;
        }
    }
    if e != 0 {
        h.iter_mut().for_each(|x| *x = ldexp(*x, -e));
    }
    finite_out(&h)?;
    finite_out(q.as_deref().unwrap_or(&[]))?;
    Ok(Hess { h, q })
}

/// The real Schur form: A = Z T Z^T; wr/wi the eigenvalues in diagonal order (pairs: +wi first).
#[derive(Clone, Debug)]
pub struct Schur {
    pub t: Vec<f64>,
    pub z: Option<Vec<f64>>,
    pub wr: Vec<f64>,
    pub wi: Vec<f64>,
}

/// Real Schur decomposition (dgees without sorting: permutation-only balancing, no scaling of rows).
pub fn schur(a: &[f64], n: usize, want_z: bool, cancel: Cancel) -> Result<Schur, EigError> {
    let nn = check_square(n, a.len())?;
    let mut t = a[..nn].to_vec();
    finite(&t)?;
    let anrm = t.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let e = unit_exponent(anrm);
    if e != 0 {
        t.iter_mut().for_each(|x| *x = ldexp(*x, e));
    }
    let bal = gebal(&mut t, n, BalanceJob::Permute, cancel)?;
    let (t, z, wr, wi) = schur_core(t, n, &bal, true, want_z, cancel)?;
    let mut t = t;
    let mut z = z;
    if let Some(zz) = z.as_mut() {
        gebak(&bal, false, zz, n, n);
    }
    let (mut wr, mut wi) = (wr, wi);
    if e != 0 {
        t.iter_mut().for_each(|x| *x = ldexp(*x, -e));
        wr.iter_mut().for_each(|x| *x = ldexp(*x, -e));
        wi.iter_mut().for_each(|x| *x = ldexp(*x, -e));
        // Unscaling into the subnormal range can break a standardized 2x2 block (an off-diagonal entry
        // flushed to zero, the diagonal entries rounded apart). Such a block is standardized again by lanv2 on
        // the unscaled values (rotating T and Z), and every block's (wr, wi) is read off the final T.
        let mut j = 0;
        while j + 1 < n {
            if t[j + 1 + j * n] == 0.0 {
                j += 1;
                continue;
            }
            let (p, b, c) = (t[j + j * n], t[j + (j + 1) * n], t[j + 1 + j * n]);
            let standard = p == t[j + 1 + (j + 1) * n] && b != 0.0 && (b > 0.0) != (c > 0.0);
            if !standard {
                let mut q: crate::small::QMat = z.as_mut().map(|zz| (zz.as_mut_slice(), n, n));
                let s2 = crate::small::std_block(&mut t, n, n, j, &mut q);
                wr[j] = s2.rt1r;
                wi[j] = s2.rt1i;
                wr[j + 1] = s2.rt2r;
                wi[j + 1] = s2.rt2i;
                if s2.c == 0.0 {
                    j += 1;
                    continue;
                }
            } else {
                wr[j] = p;
                wr[j + 1] = p;
                wi[j] = b.abs().sqrt() * c.abs().sqrt();
                wi[j + 1] = -wi[j];
            }
            j += 2;
        }
    }
    for x in [&t[..], z.as_deref().unwrap_or(&[]), &wr[..], &wi[..]] {
        finite_out(x)?;
    }
    Ok(Schur { t, z, wr, wi })
}

/// Hessenberg + QR on the balanced matrix: returns (T or H-after-QR, Z, wr, wi).
fn schur_core(mut h: Vec<f64>, n: usize, bal: &Balanced, wantt: bool, want_z: bool, cancel: Cancel) -> Result<(Vec<f64>, Option<Vec<f64>>, Vec<f64>, Vec<f64>), EigError> {
    let mut tau = vec![0.0; n.max(1)];
    gehrd(&mut h, n, bal.ilo, bal.ihi, &mut tau, cancel)?;
    let mut z = if want_z { Some(orghr(&h, n, bal.ilo, bal.ihi, &tau, cancel)?) } else { None };
    for c in 0..n {
        for r in (c + 2)..n {
            h[r + c * n] = 0.0;
        }
    }
    let mut wr = vec![0.0; n];
    let mut wi = vec![0.0; n];
    if n > 0 {
        let ihi = bal.ihi.max(1) - 1;
        let ilo = bal.ilo.min(ihi);
        let mut za = z.as_mut().map(|zz| ZAcc { z: zz.as_mut_slice(), ld: n, rows: n });
        if bal.ihi > bal.ilo {
            hseqr(wantt || want_z, n, ilo, ihi, &mut h, &mut wr, &mut wi, &mut za, cancel)?;
        } else {
            for i in 0..n {
                wr[i] = h[i + i * n];
            }
        }
        // read the remaining diagonal outside the active block
        for i in (0..bal.ilo).chain(bal.ihi..n) {
            wr[i] = h[i + i * n];
            wi[i] = 0.0;
        }
    }
    Ok((h, z, wr, wi))
}

/// The result of [`eig`]: eigenvalues and eigenvectors in dgeev's layout (SPEC.md §3).
#[derive(Clone, Debug)]
pub struct Eig {
    pub wr: Vec<f64>,
    pub wi: Vec<f64>,
    pub vl: Option<Vec<f64>>,
    pub vr: Option<Vec<f64>>,
}

/// Eigenvalues and (optionally) left/right eigenvectors of a real general matrix (dgeev).
pub fn eig(a: &[f64], n: usize, opts: EigOpts, cancel: Cancel) -> Result<Eig, EigError> {
    let (e, _) = eig_full(a, n, opts, cancel)?;
    Ok(e)
}

/// Eigenvalues only.
pub fn eigvals(a: &[f64], n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), EigError> {
    let e = eig(a, n, EigOpts { balance: true, left: false, right: false }, cancel)?;
    Ok((e.wr, e.wi))
}

fn eig_full(a: &[f64], n: usize, opts: EigOpts, cancel: Cancel) -> Result<(Eig, ()), EigError> {
    let nn = check_square(n, a.len())?;
    let mut h = a[..nn].to_vec();
    finite(&h)?;
    // Balance first, then scale into range (deviation D2 in SPEC.md: dgeev scales first, which can flush the
    // small entries of a widely graded matrix to zero before balancing could rescue them). This is measured
    // to help on graded matrices, not proved never worse (SPEC.md D2). Only when max|a| > 2^1000, where the
    // balancing norms could overflow, is A scaled first, as dgeev does.
    //
    // A matrix with max|a| < 1 is first scaled up exactly to max|a| in [1, 2): dgebal's guards (sfmin1,
    // sfmax1) are absolute, so without this, 2^-1000 A was balanced differently from A (no scaling step
    // passed the guard), and the vectors of 2^k A differed from those of A. Scaling up loses nothing.
    let anrm = h.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let pre = anrm > 2f64.powi(1000);
    let mut e = 0;
    if pre {
        e = scale_exponent(anrm);
    } else if anrm > 0.0 && anrm < 1.0 {
        e = -exponent(anrm);
    }
    if e != 0 {
        h.iter_mut().for_each(|x| *x = ldexp(*x, e));
    }
    let bal = gebal(&mut h, n, if opts.balance { BalanceJob::Both } else { BalanceJob::None }, cancel)?;
    // then max|b| into [1, 2) (D6; for the prescaled case too)
    let bnrm = h.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let e1 = unit_exponent(bnrm);
    if e1 != 0 {
        h.iter_mut().for_each(|x| *x = ldexp(*x, e1));
    }
    e += e1;
    let want_v = opts.left || opts.right;
    let (t, z, mut wr, mut wi) = schur_core(h, n, &bal, want_v, want_v, cancel)?;
    let mut vr = None;
    let mut vl = None;
    // the column groups of the eigenvector matrices: one column per real eigenvalue, two per complex pair
    let groups = trevc::blocks(&t, n);
    if let Some(z) = z {
        for left in [false, true] {
            if (left && !opts.left) || (!left && !opts.right) {
                continue;
            }
            let mut x = if left { trevc::left(&t, n, cancel)? } else { trevc::right(&t, n, cancel)? };
            // each vector (pair) to max entry in [1, 2) before the product with Z, so Z X cannot overflow;
            // then the balancing is undone with a per-vector power of 2 (gebak_vectors), then the unit norm
            for &(j0, cnt) in &groups {
                scale_max_to_one(&mut x[j0 * n..(j0 + cnt) * n]);
            }
            let mut v = vec![0.0; nn];
            gemm_cancel(n, &z, &x, &mut v, cancel)?;
            gebak_vectors(&bal, left, &mut v, n, &groups);
            trevc::normalize(&mut v, n, &groups);
            if left {
                vl = Some(v);
            } else {
                vr = Some(v);
            }
        }
    }
    if e != 0 {
        wr.iter_mut().for_each(|x| *x = ldexp(*x, -e));
        wi.iter_mut().for_each(|x| *x = ldexp(*x, -e));
    }
    // a complex pair whose imaginary part underflowed in the unscaling keeps the pair layout: wi = +-2^-1074,
    // so that wi != 0 still marks the two columns as the real and imaginary parts of one vector
    for &(j0, cnt) in &groups {
        if cnt == 2 && wi[j0] == 0.0 {
            wi[j0] = f64::from_bits(1);
            wi[j0 + 1] = -f64::from_bits(1);
        }
    }
    for x in [&wr[..], &wi[..], vl.as_deref().unwrap_or(&[]), vr.as_deref().unwrap_or(&[])] {
        finite_out(x)?;
    }
    Ok((Eig { wr, wi, vl, vr }, ()))
}

/// V := Z X (n x n), by blocks of 64 columns with a cancel check between them (each block is a GEMM of
/// 2 n^2 64 flops; the whole product takes about 30 s at n = 8192).
fn gemm_cancel(n: usize, z: &[f64], x: &[f64], v: &mut [f64], cancel: Cancel) -> Result<(), EigError> {
    let mut j0 = 0;
    while j0 < n {
        if crate::types::cancelled(cancel) {
            return Err(EigError::Cancelled);
        }
        let j1 = (j0 + 64).min(n);
        gemm(false, false, n, j1 - j0, n, 1.0, z, n, &x[j0 * n..], n, 0.0, &mut v[j0 * n..], n);
        j0 = j1;
    }
    Ok(())
}

/// MATLAB condeig: eigenvalues, unit right eigenvectors (dgeev layout) and c_i = ||x_i|| ||y_i|| / |y_i^H x_i|
/// for the right and left eigenvectors x_i, y_i of A (computed with balancing, measured on A itself).
#[derive(Clone, Debug)]
pub struct CondEig {
    pub wr: Vec<f64>,
    pub wi: Vec<f64>,
    pub vr: Vec<f64>,
    pub c: Vec<f64>,
}

pub fn condeig(a: &[f64], n: usize, cancel: Cancel) -> Result<CondEig, EigError> {
    let e = eig(a, n, EigOpts { balance: true, left: true, right: true }, cancel)?;
    let (Some(vr), Some(vl)) = (e.vr, e.vl) else {
        return Ok(CondEig { wr: e.wr, wi: e.wi, vr: Vec::new(), c: Vec::new() });
    };
    let mut c = vec![0.0; n];
    let mut j = 0;
    while j < n {
        if e.wi[j] == 0.0 || j + 1 >= n {
            let x = &vr[j * n..j * n + n];
            let y = &vl[j * n..j * n + n];
            let d: f64 = x.iter().zip(y).map(|(p, q)| p * q).sum();
            let nx = crate::blas::nrm2(x);
            let ny = crate::blas::nrm2(y);
            c[j] = if d == 0.0 { f64::INFINITY } else { nx * ny / d.abs() };
            j += 1;
        } else {
            let (xr, xi) = (&vr[j * n..j * n + n], &vr[(j + 1) * n..(j + 1) * n + n]);
            let (yr, yi) = (&vl[j * n..j * n + n], &vl[(j + 1) * n..(j + 1) * n + n]);
            let mut re = 0.0;
            let mut im = 0.0;
            for k in 0..n {
                re += yr[k] * xr[k] + yi[k] * xi[k];
                im += yr[k] * xi[k] - yi[k] * xr[k];
            }
            let nx = crate::blas::nrm2(xr).hypot(crate::blas::nrm2(xi));
            let ny = crate::blas::nrm2(yr).hypot(crate::blas::nrm2(yi));
            let d = re.hypot(im);
            let cj = if d == 0.0 { f64::INFINITY } else { nx * ny / d };
            c[j] = cj;
            c[j + 1] = cj;
            j += 2;
        }
    }
    Ok(CondEig { wr: e.wr, wi: e.wi, vr, c })
}

/// dgeev's packed real layout to complex columns: for a pair (j, j+1), v_j = V[:,j] + i V[:,j+1] and
/// v_{j+1} = conj(v_j). `v` is n x n.
/// Errors: `TooLarge`, `BadLength` (v shorter than n*n or wi shorter than n).
pub fn pack_complex(n: usize, wi: &[f64], v: &[f64]) -> Result<Vec<C64>, EigError> {
    let nn = check_square(n, v.len())?;
    if wi.len() < n {
        return Err(EigError::BadLength);
    }
    let mut out = vec![C64::ZERO; nn];
    let mut j = 0;
    while j < n {
        if wi[j] == 0.0 || j + 1 >= n {
            for i in 0..n {
                out[i + j * n] = C64::new(v[i + j * n], 0.0);
            }
            j += 1;
        } else {
            for i in 0..n {
                let (re, im) = (v[i + j * n], v[i + (j + 1) * n]);
                out[i + j * n] = C64::new(re, im);
                out[i + (j + 1) * n] = C64::new(re, -im);
            }
            j += 2;
        }
    }
    Ok(out)
}

/// Real Schur form to complex Schur form (scipy.linalg.rsf2csf, MATLAB rsf2csf): each 2x2 block with complex
/// eigenvalues is triangularized by one complex Givens rotation built from an eigenvector of the block (Golub
/// and Van Loan §7.4.1), the eigenvalue with positive imaginary part placed first. Returns (Tc, Zc) with
/// A = Zc Tc Zc^H when A = Z T Z^T. T must be quasi-upper-triangular (as from `schur`); its 2x2 blocks need
/// not be standardized. Tc is then exactly upper triangular. Errors: `BadLength`, `TooLarge`, `NonFinite`,
/// and `BadArgument` when T is not quasi-triangular (a nonzero entry below the first subdiagonal, or two
/// consecutive nonzero subdiagonal entries): one rotation per block would not give a triangular Tc that
/// is similar to T.
pub fn rsf2csf(t: &[f64], z: &[f64], n: usize) -> Result<(Vec<C64>, Vec<C64>), EigError> {
    let nn = check_square(n, t.len())?;
    if z.len() < nn {
        return Err(EigError::BadLength);
    }
    finite(&t[..nn])?;
    finite(&z[..nn])?;
    for j in 0..n {
        if t[j * n + (j + 2).min(n)..(j + 1) * n].iter().any(|&x| x != 0.0) {
            return Err(EigError::BadArgument);
        }
        if j + 2 < n && t[j + 1 + j * n] != 0.0 && t[j + 2 + (j + 1) * n] != 0.0 {
            return Err(EigError::BadArgument);
        }
    }
    let mut tc: Vec<C64> = t[..nn].iter().map(|&x| C64::new(x, 0.0)).collect();
    let mut zc: Vec<C64> = z[..nn].iter().map(|&x| C64::new(x, 0.0)).collect();
    let mut m = n;
    while m > 1 {
        m -= 1;
        let c = tc[m + (m - 1) * n];
        if c.re == 0.0 && c.im == 0.0 {
            continue;
        }
        // block B = [[a, b], [c, d]] at (m-1, m). Its unit eigenvector u is computed from a balanced, scaled
        // copy: D^-1 B D with D = diag(1, beta), beta = 2^k near sqrt|c/b| (so |b beta| ~ |c / beta|). Only
        // h = (a - d)/2 and the balanced off-diagonals enter u = (h + sqrt(h^2 + bc), c), so they are scaled
        // together by a power of 2, without a and d: a diagonal of 1e230 next to an off-diagonal product of
        // 1e-88 made the discriminant underflow to 0. Round 1 scaled only by the largest entry, which lost c
        // for blocks like [[1, 1e300], [-1e-300, 1]], and 1/max overflowed below 2^-1024; the block was then
        // skipped and a T with a nonzero subdiagonal returned as Ok.
        let (a0, b0, d0) = (tc[m - 1 + (m - 1) * n], tc[m - 1 + m * n], tc[m + m * n]);
        let mx = |z: C64| z.re.abs().max(z.im.abs());
        let kb = if mx(b0) > 0.0 { (exponent(mx(c)) - exponent(mx(b0))) / 2 } else { 0 };
        let sh = |z: C64, k: i32| C64::new(crate::types::ldexp(z.re, k), crate::types::ldexp(z.im, k));
        let (b1, c1) = (sh(b0, kb), sh(c, -kb));
        // h = (a - d)/2 without overflow: halve first
        let h0 = a0.scale(0.5) - d0.scale(0.5);
        let big = mx(h0).max(mx(b1)).max(mx(c1));
        let es = exponent(big);
        let (h, b, c) = (sh(h0, -es), sh(b1, -es), sh(c1, -es));
        // lam = (a + d)/2 + s disc, s = +-1, so lam - d = h + s disc. A complex pair: the eigenvalue with
        // positive imaginary part. Real eigenvalues (disc real): s = sign(h), so that h + s disc does not cancel
        // (round 2 took s = +1 there, and [[0,1],[1,1000]] lost the eigenvector of the small eigenvalue).
        let disc = (h * h + b * c).sqrt();
        let s_im = if disc.im > 0.0 || (disc.im == 0.0 && !(h.re < 0.0)) { 1.0 } else { -1.0 };
        let lmd = h + disc.scale(s_im);
        // eigenvector of the scaled balanced block (lam - d, c); of B: (lam - d, beta c), beta = 2^kb, taken
        // with its larger component not scaled up (a component below 2^-1074 of the other is then 0: the
        // subdiagonal it would remove is below 2^-1074 |b|)
        let (u1, u2) = if kb >= 0 { (sh(lmd, -kb), c) } else { (lmd, sh(c, kb)) };
        let r = u1.abs().hypot(u2.abs());
        if !(r > 0.0) || !r.is_finite() {
            return Err(EigError::NonFinite);
        }
        let (g1, g2) = (u1.unscale(r), u2.unscale(r));
        // rows m-1, m: T := G^H T (columns m-1..n)
        for j in m - 1..n {
            let (x, y) = (tc[m - 1 + j * n], tc[m + j * n]);
            tc[m - 1 + j * n] = g1.conj() * x + g2.conj() * y;
            tc[m + j * n] = -(g2 * x) + g1 * y;
        }
        // columns m-1, m: T := T G (rows 0..=m), Z := Z G
        for i in 0..=m {
            let (x, y) = (tc[i + (m - 1) * n], tc[i + m * n]);
            tc[i + (m - 1) * n] = x * g1 + y * g2;
            tc[i + m * n] = -(x * g2.conj()) + y * g1.conj();
        }
        for i in 0..n {
            let (x, y) = (zc[i + (m - 1) * n], zc[i + m * n]);
            zc[i + (m - 1) * n] = x * g1 + y * g2;
            zc[i + m * n] = -(x * g2.conj()) + y * g1.conj();
        }
        tc[m + (m - 1) * n] = C64::ZERO;
    }
    finite_out_c(&tc)?;
    finite_out_c(&zc)?;
    Ok((tc, zc))
}
