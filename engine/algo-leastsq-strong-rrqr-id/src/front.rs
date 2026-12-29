//! What `scipy.linalg.interpolative` (SciPy 1.18.1) calls serve. SPEC.md lists each difference.

use crate::core::{check_arguments, factor, scaled, Options, Pick};
use crate::id::{finite_t, interp, interp_random, Interp};
use crate::scalar::{Ctx, Scalar};
use crate::types::{size, zeros, Mat, RqError};

/// `interp_decomp(A, eps_or_k, rand)`. eps_or_k < 1 is SciPy's tolerance: k is the number of leading |R_kk| > eps |R_11| in QR with column pivoting; from 1 on it is a
/// rank, its fraction dropped. `rand`: None is `rand=False`; Some(seed) uses a sketch for a rank, and A itself for a tolerance. SciPy's return values are `idx`
/// and `t` (its `proj`), and before them `k` if a tolerance was given.
pub fn scipy_interp_decomp<T: Scalar>(a: &Mat<T>, eps_or_k: f64, rand: Option<u64>, cancel: &dyn Fn() -> bool) -> Result<Interp<T>, RqError> {
    let pick = asked(a, eps_or_k)?;
    match rand {
        None => interp(a, pick, Options::default(), cancel),
        Some(seed) => interp_random(a, pick, seed, Options::default(), cancel),
    }
}

fn asked<T: Scalar>(a: &Mat<T>, eps_or_k: f64) -> Result<Pick, RqError> {
    if eps_or_k.is_nan() || eps_or_k < 1.0 {
        Ok(Pick::Diagonal(eps_or_k))
    } else if eps_or_k.floor() > a.rows().min(a.cols()) as f64 {
        Err(RqError::Rank)
    } else {
        Ok(Pick::Rank(eps_or_k as usize))
    }
}

/// `idx` and `t` of [`scipy_interp_decomp`] without a sketch, bit for bit, but not the error, which SciPy doesn't give: that takes as many operations
/// again and more memory. A is given up as soon as its scaled copy is there.
pub fn scipy_idx_proj<T: Scalar>(a: Mat<T>, eps_or_k: f64, cancel: &dyn Fn() -> bool) -> Result<(Vec<usize>, Mat<T>), RqError> {
    let (m, n, opts) = (a.rows(), a.cols(), Options::default());
    let pick = asked(&a, eps_or_k)?;
    check_arguments(m, n, pick, opts)?;
    let s = scaled(&a, cancel)?;
    drop(a);
    let (idx, t, _) = factor(&mut Ctx::new(cancel), m, n, s, pick, opts, false)?.into_parts();
    finite_t(&t)?;
    Ok((idx, t))
}

fn permutation(idx: &[usize]) -> Result<(), RqError> {
    let mut seen = zeros::<bool>(idx.len())?;
    for &i in idx {
        match seen.get_mut(i) {
            Some(s) if !*s => *s = true,
            _ => return Err(RqError::Index),
        }
    }
    Ok(())
}

/// `reconstruct_interp_matrix(idx, proj)`: the k x n matrix with A ~ A[:, idx[:k]] P.
pub fn scipy_reconstruct_interp_matrix<T: Scalar>(idx: &[usize], proj: &Mat<T>) -> Result<Mat<T>, RqError> {
    let k = proj.rows();
    if k.checked_add(proj.cols()) != Some(idx.len()) {
        return Err(RqError::Shape);
    }
    permutation(idx)?;
    let mut p = Mat::zeros(k, idx.len())?;
    for (j, &i) in idx.iter().enumerate() {
        if j < k {
            p.data_mut()[i * k + j] = T::ONE;
        } else {
            p.data_mut()[i * k..(i + 1) * k].copy_from_slice(&proj.data()[(j - k) * k..(j - k + 1) * k]);
        }
    }
    Ok(p)
}

/// `reconstruct_skel_matrix(A, k, idx)`: A[:, idx[:k]].
pub fn scipy_reconstruct_skel_matrix<T: Scalar>(a: &Mat<T>, k: usize, idx: &[usize]) -> Result<Mat<T>, RqError> {
    let idx = idx.get(..k).ok_or(RqError::Index)?;
    if idx.iter().any(|i| *i >= a.cols()) {
        return Err(RqError::Index);
    }
    Mat::new(a.rows(), k, crate::id::take(&Ctx::new(&|| false), a.data(), a.rows(), idx)?)
}

/// `reconstruct_matrix_from_id(B, idx, proj)`: hstack([B, B proj])[:, argsort(idx)].
pub fn scipy_reconstruct_matrix_from_id<T: Scalar>(b: &Mat<T>, idx: &[usize], proj: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, RqError> {
    let (m, k, rest) = (b.rows(), b.cols(), proj.cols());
    if proj.rows() != k || k.checked_add(rest) != Some(idx.len()) {
        return Err(RqError::Shape);
    }
    permutation(idx)?;
    let mut cx = Ctx::new(cancel);
    cx.check()?;
    let mut y = cx.zeros::<T>(size(m, rest)?)?;
    if k > 0 {
        T::gemm(&mut cx, false, m, rest, k, b.data(), m, proj.data(), k, &mut y, m)?;
    }
    let mut a = Mat::zeros(m, idx.len())?;
    for (j, &i) in idx.iter().enumerate() {
        cx.ask(j, m)?;
        let c = if j < k { &b.data()[j * m..(j + 1) * m] } else { &y[(j - k) * m..(j - k + 1) * m] };
        a.data_mut()[i * m..(i + 1) * m].copy_from_slice(c);
    }
    Ok(a)
}

/// `estimate_rank(A, eps)`, by [`scipy_interp_decomp`]'s rule on A itself, not on a sketch: no estimate, and no seed.
pub fn scipy_estimate_rank<T: Scalar>(a: &Mat<T>, eps: f64, cancel: &dyn Fn() -> bool) -> Result<usize, RqError> {
    check_arguments(a.rows(), a.cols(), Pick::Diagonal(eps), Options::default())?;
    // (no interchanges are needed for the rank: f is infinite)
    let s = scaled(a, cancel)?;
    crate::core::rank_only(&mut Ctx::new(cancel), a.rows(), a.cols(), s, eps)
}

/// `estimate_spectral_norm(A, its)`: a lower estimate by the power method with a start given by `seed`.
pub fn scipy_estimate_spectral_norm<T: Scalar>(a: &Mat<T>, its: usize, seed: u64, cancel: &dyn Fn() -> bool) -> Result<f64, RqError> {
    let s = scaled(a, cancel)?;
    let mut cx = Ctx::new(cancel);
    let e = crate::scalar::nrm2_asked(cancel, &s.a)?;
    let x = crate::core::norm_estimate(&mut cx, a.rows(), a.rows(), a.cols(), &s.a, 0.0, e, seed, its)?;
    Ok(crate::scalar::ldexp(x, -s.up))
}
