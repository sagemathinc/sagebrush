//! Solving with an upper triangle, blocked: SPEC.md, "Small loops derived here". (The form is that of nu.la-cod-lstsq's `solve_upper`.)

use crate::scalar::{axpy, Ctx, Scalar};
use crate::types::{size, RqError};

const NB: usize = 48;

/// B := R^-1 B for R the upper triangle of the leading k x k part of `r` (leading dimension ld), B with `nc` columns of leading dimension ldb. No look at
/// zeros on the diagonal: they give infinities or NaNs, and the callers look for those. In each column the lowest entry that isn't finite is
/// one that overflowed, or that a zero pivot made; those above may follow from it.
pub(crate) fn solve_upper<T: Scalar>(cx: &mut Ctx, r: &[T], ld: usize, k: usize, b: &mut [T], ldb: usize, nc: usize) -> Result<(), RqError> {
    if k == 0 || nc == 0 {
        return Ok(());
    }
    let mut w = cx.zeros::<T>(size(NB.min(k), nc)?)?;
    let mut hi = k;
    while hi > 0 {
        let lo = (hi - 1) / NB * NB;
        let nb = hi - lo;
        cx.check()?;
        let mut inv = [T::default(); NB];
        inv.iter_mut().zip(lo..hi).for_each(|(v, i)| *v = r[i + i * ld].recip());
        for j in 0..nc {
            cx.ask(j, nb * nb)?;
            let c = &mut b[j * ldb + lo..j * ldb + hi];
            for i in (0..nb).rev() {
                let x = c[i] * inv[i];
                c[i] = x;
                axpy(&mut c[..i], -x, &r[(lo + i) * ld + lo..(lo + i) * ld + lo + i]);
            }
            w[j * nb..(j + 1) * nb].copy_from_slice(c);
        }
        if lo > 0 {
            T::gemm(cx, true, lo, nc, nb, &r[lo * ld..], ld, &w, nb, b, ldb)?;
        }
        hi = lo;
    }
    Ok(())
}

/// R^-1 diag(f(0), f(1), ...) (k x k by columns, zeros below the diagonal), f(j) powers of two.
pub(crate) fn inverse<T: Scalar>(cx: &mut Ctx, r: &[T], k: usize, f: impl Fn(usize) -> f64) -> Result<Vec<T>, RqError> {
    let mut x = cx.zeros::<T>(size(k, k)?)?;
    let mut p = 0;
    while p < k {
        let w = NB.min(k - p);
        for j in p..p + w {
            x[j + j * k] = T::from_re(f(j));
        }
        solve_upper(cx, r, k, p + w, &mut x[p * k..], k, w)?;
        p += w;
    }
    Ok(x)
}
