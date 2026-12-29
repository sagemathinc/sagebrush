//! Least squares from a singular value decomposition made elsewhere (the pack la.svd-dense): what xGELSD and xGELSS do
//! after their SVD.

use crate::cod::with_range;
use crate::scalar::{exponent, greater, ldexp, nrm2, Ctx, Scalar};
use crate::types::{size, zeros, LsError, Mat};

/// A = U diag(s) V^H, made by someone else: u is m x k or wider and v n x k or wider, k = min(m, n) (further columns aren't used),
/// s finite, nonnegative and descending. That U and V are orthonormal and that the product is A is the caller's word.
#[derive(Clone, Copy, Debug)]
pub struct SvdInput<'a, T> {
    pub u: &'a Mat<T>,
    pub s: &'a [f64],
    pub v: &'a Mat<T>,
}

/// Which singular values count: s_i > rcond s_1 in both.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SvdRule {
    /// xGELSD (NumPy, SciPy's default): an rcond outside (0, 1) means 2^-53
    Gelsd(f64),
    /// xGELSS: a negative rcond means 2^-53; any other is taken as it is
    Gelss(f64),
}
impl SvdRule {
    /// The relative cutoff. A NaN is refused.
    pub fn cut(self) -> Result<f64, LsError> {
        match self {
            SvdRule::Gelsd(r) | SvdRule::Gelss(r) if r.is_nan() => Err(LsError::Tolerance),
            // (LAPACK's dlamch('Epsilon') is 2^-53)
            SvdRule::Gelsd(r) if r <= 0.0 || r >= 1.0 => Ok(f64::EPSILON / 2.0),
            SvdRule::Gelss(r) if r < 0.0 => Ok(f64::EPSILON / 2.0),
            SvdRule::Gelsd(r) | SvdRule::Gelss(r) => Ok(r),
        }
    }
}

/// The solution from an SVD.
#[derive(Clone, Debug, PartialEq)]
pub struct SvdSolution<T> {
    pub x: Mat<T>,
    pub rank: usize,
    /// ||b - U_r U_r^H b||, the residual's norm for A with the singular values past the rank set to 0
    pub residual_norms: Vec<f64>,
}

/// x = sum over the counted i of v_i (u_i^H b) / s_i.
pub fn lstsq_from_svd<T: Scalar>(d: &SvdInput<T>, b: &Mat<T>, rule: SvdRule, cancel: &dyn Fn() -> bool) -> Result<SvdSolution<T>, LsError> {
    let (m, n, k) = (d.u.rows(), d.v.rows(), d.s.len());
    if k != m.min(n) || d.u.cols() < k || d.v.cols() < k || b.rows() != m {
        return Err(LsError::Shape);
    }
    if !d.s.iter().all(|x| x.is_finite() && *x >= 0.0) || d.s.windows(2).any(|w| w[1] > w[0]) {
        return Err(LsError::BadSvd);
    }
    let cut = rule.cut()?;
    // (cut s_1 as a number in [1, 4) and an exponent: it can be under the range)
    let top = *d.s.first().unwrap_or(&0.0);
    let (ec, et) = (if cut > 0.0 { exponent(cut) } else { 0 }, if top > 0.0 { exponent(top) } else { 0 });
    let least = ldexp(cut, -ec) * ldexp(top, -et);
    let r = d.s.iter().take_while(|x| **x > 0.0 && greater(**x, 0, least, ec + et)).count();
    let cx = &mut Ctx::new(cancel);
    cx.check()?;
    let mut uh = zeros::<T>(size(r, m)?)?;
    for j in 0..r {
        cx.ask(j, m)?;
        for i in 0..m {
            uh[j + i * r] = d.u.data()[i + j * m].conj();
        }
    }
    let (x, residual_norms) = with_range(b, m, n, cancel, |mut w, nb| {
        cx.check()?;
        let mut c = zeros::<T>(size(r, nb)?)?;
        let mut x = zeros::<T>(size(n, nb)?)?;
        if r > 0 && nb > 0 {
            T::gemm(cx, false, r, nb, m, &uh, r, &w, m, &mut c, r)?;
            T::gemm(cx, true, m, nb, r, d.u.data(), m, &c, r, &mut w, m)?;
            for c in c.chunks_exact_mut(r) {
                for (c, s) in c.iter_mut().zip(d.s) {
                    *c = T::from_parts(c.re() / s, c.im() / s);
                }
            }
            T::gemm(cx, false, n, nb, r, d.v.data(), n, &c, r, &mut x, n)?;
        }
        let res = (0..nb).map(|j| if r == m { 0.0 } else { nrm2(&w[j * m..(j + 1) * m]) }).collect();
        Ok((x, res))
    })?;
    Ok(SvdSolution { x, rank: r, residual_norms })
}
