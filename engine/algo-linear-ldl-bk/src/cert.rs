//! A rigorous bound on |A(p,p) - F D F^H| and, from it, a certificate that the inertia read off D is A's.
//! The derivation is in SPEC.md, "The certificate". Sizes of complex numbers here are |re| + |im|, which is at least
//! the modulus and submultiplicative.

use crate::factor::{cj, load, PIECE};
use crate::scalar::{ldexp, ldexp_t, Ctx, Norm, Scalar};
use crate::solve::solve_core;
use crate::types::{zeros, LdlError, Mat};
use crate::{Inertia, Ldl};

/// What [`certify_inertia`] found.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InertiaCertificate {
    /// the inertia of F D F^H
    pub inertia: Inertia,
    /// a bound on the 2-norm of E = F D F^H - A(p, p)
    pub error_bound: f64,
    /// a number not above the smallest |eigenvalue| of A (0 if none was found)
    pub smallest_eigenvalue_bound: f64,
    /// `inertia` is proved to be A's
    pub certified: bool,
}

/// m u / (1 - m u) with 8% to spare, which also covers the rounding of these few operations
fn gamma(m: usize) -> f64 {
    1.2e-16 * m as f64
}
fn row_max<T: Scalar>(x: &[T], n: usize, cx: &Ctx) -> Result<f64, LdlError> {
    let mut s: Vec<f64> = zeros(n)?;
    for (j, c) in x.chunks_exact(n).enumerate() {
        if j % 64 == 0 {
            cx.check()?;
        }
        for (s, v) in s.iter_mut().zip(c) {
            *s += v.mag(Norm::One);
        }
    }
    // (f64::max would drop a NaN)
    Ok(s.iter().fold(0.0, |a: f64, &b| if b > a || b.is_nan() { b } else { a }))
}
/// |M| v
fn abs_mul<T: Scalar>(m: &[T], n: usize, v: &[f64], cx: &Ctx) -> Result<Vec<f64>, LdlError> {
    let mut s: Vec<f64> = zeros(n)?;
    for (j, (c, v)) in m.chunks_exact(n).zip(v).enumerate() {
        if j % 64 == 0 {
            cx.check()?;
        }
        for (s, x) in s.iter_mut().zip(c) {
            *s += x.mag(Norm::One) * v;
        }
    }
    Ok(s)
}
fn top(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |a: f64, &b| if b > a || b.is_nan() { b } else { a })
}
/// the number of rounding errors on the longest path through c - sum of n products
fn depth<T: Scalar>(n: usize) -> usize {
    if T::COMPLEX {
        4 * n + 16
    } else {
        2 * n + 16
    }
}
/// n (8n + 16) times the smallest normal double: more than all underflows in a row of such sums
fn tiny(n: usize) -> f64 {
    n as f64 * (8.0 * n as f64 + 16.0) * f64::MIN_POSITIVE
}

/// A(p, p) times 2^-(exp + top), all of it; and the bound on the infinity norm of the error, scaled in the same way.
fn error<T: Scalar>(a: &Mat<T>, f: &Ldl<T>, cx: &mut Ctx) -> Result<(Vec<T>, f64), LdlError> {
    let n = f.n();
    if a.rows() != n || a.cols() != n {
        return Err(LdlError::Shape);
    }
    let herm = f.herm;
    let low = load(a, &f.opts, Some(f.exp + f.top), cx)?;
    let (low, p) = (low.c.data(), &f.core.perm);
    let mut c: Vec<T> = zeros(n * n)?;
    for j in 0..n {
        if j % 64 == 0 {
            cx.check()?;
        }
        for i in 0..n {
            let (r, s) = (p[i], p[j]);
            c[i + j * n] = if r >= s { low[r + s * n] } else { cj(herm, low[s + r * n]) };
        }
    }
    cx.check()?;
    // M = L D
    let l = f.core.l.data();
    let (mut d, mut e): (Vec<T>, Vec<T>) = (zeros(n)?, zeros(n)?);
    for k in 0..n {
        d[k] = ldexp_t(f.core.d[k], -f.top);
        e[k] = ldexp_t(f.core.e[k], -f.top);
    }
    let mut m: Vec<T> = zeros(n * n)?;
    for j in 0..n {
        if j % 64 == 0 {
            cx.check()?;
        }
        let up = if j > 0 { e[j - 1] } else { T::default() };
        for i in 0..n {
            let mut x = l[i + j * n] * d[j];
            if e[j] != T::default() {
                x = x + l[i + (j + 1) * n] * e[j];
            }
            if up != T::default() {
                x = x + l[i + (j - 1) * n] * cj(herm, up);
            }
            m[i + j * n] = x;
        }
    }
    let mut b: Vec<T> = zeros(n * n)?;
    let mut lt: Vec<f64> = zeros(n)?; // |L|^T 1
    for j in 0..n {
        if j % 64 == 0 {
            cx.check()?;
        }
        for i in j..n {
            b[j + i * n] = cj(herm, l[i + j * n]);
            lt[j] += l[i + j * n].mag(Norm::One);
        }
    }
    let mut dl: Vec<f64> = zeros(n)?; // |D| |L|^T 1
    for k in 0..n {
        dl[k] += d[k].mag(Norm::One) * lt[k];
        if e[k] != T::default() {
            let s = e[k].mag(Norm::One);
            dl[k] += s * lt[k + 1];
            dl[k + 1] += s * lt[k];
        }
    }
    let g = top(&abs_mul(l, n, &dl, cx)?);
    cx.check()?;
    let lmax = row_max(l, n, cx)?;
    let norm = row_max(&c, n, cx)?;
    let mut r: Vec<T> = zeros(n * n)?;
    r.copy_from_slice(&c);
    columns(cx, &m, &b, &mut r, n)?;
    let e = row_max(&r, n, cx)? + 1.02 * (gamma(depth::<T>(n)) * (norm + g) + gamma(16) * g) + tiny(n) * (1.0 + top(&lt)) * (1.0 + lmax);
    Ok((c, e * (1.0 + gamma(2 * n + 16))))
}
/// r := r - a b, all n x n, in pieces with the cancel check between them
fn columns<T: Scalar>(cx: &mut Ctx, a: &[T], b: &[T], r: &mut [T], n: usize) -> Result<(), LdlError> {
    let left = T::left(a, n, n, n)?;
    const W: usize = 96;
    for j in (0..n).step_by(W) {
        let w = W.min(n - j);
        let rows = (PIECE / (w * n * if T::COMPLEX { 4 } else { 1 })).div_ceil(48) * 48;
        for i in (0..n).step_by(rows) {
            cx.check()?;
            T::update(cx, &left, i, rows.min(n - i), n, &b[j * n..(j + w) * n], w, &mut r[j * n + i..], n)?;
        }
    }
    Ok(())
}

/// A proved upper bound on the infinity norm, hence for a Hermitian A also the 2-norm, of F D F^H - A(p, p): rounding in
/// its own computation is accounted for. `a` is the matrix `f` came from (another one gives a large bound, not a wrong one).
/// Cost: one n x n matrix product. Infinity if the bound can't be computed.
pub fn backward_error_bound<T: Scalar>(a: &Mat<T>, f: &Ldl<T>, cancel: &dyn Fn() -> bool) -> Result<f64, LdlError> {
    if f.n() == 0 {
        return if a.rows() == 0 && a.cols() == 0 { Ok(0.0) } else { Err(LdlError::Shape) };
    }
    let (_, e) = error(a, f, &mut Ctx::new(cancel))?;
    Ok(up(e, f.exp + f.top))
}
fn up(e: f64, exp: i64) -> f64 {
    if e.is_nan() {
        return f64::INFINITY;
    }
    ldexp(e, exp).next_up()
}

/// Tries to prove that the inertia read off D is the inertia of A itself: |E|_2 < the smallest |eigenvalue| of A, both
/// by bounds that account for all rounding. `certified: false` means only that this didn't succeed; a singular A is
/// never certified. Cost: about three matrix products and an n x n solve.
pub fn certify_inertia<T: Scalar>(a: &Mat<T>, f: &Ldl<T>, cancel: &dyn Fn() -> bool) -> Result<InertiaCertificate, LdlError> {
    let inertia = f.inertia()?;
    let n = f.n();
    if n == 0 {
        backward_error_bound(a, f, cancel)?;
        return Ok(InertiaCertificate { inertia, error_bound: 0.0, smallest_eigenvalue_bound: f64::INFINITY, certified: true });
    }
    let cx = &mut Ctx::new(cancel);
    let (c, e) = error(a, f, cx)?;
    let mut low = 0.0;
    if f.core.zero.is_none() {
        // X, about C^-1, and |I - X C| <= r
        let mut x: Vec<T> = zeros(n * n)?;
        for k in 0..n {
            x[k + k * n] = T::from_re(ldexp(1.0, f.top / 2));
        }
        solve_core(&f.core, f.herm, &mut x, n, cx)?;
        for x in x.chunks_mut(1 << 20) {
            cx.check()?;
            x.iter_mut().for_each(|x| *x = ldexp_t(*x, f.top - f.top / 2));
        }
        let mut r: Vec<T> = zeros(n * n)?;
        for k in 0..n {
            r[k + k * n] = T::ONE;
        }
        columns(cx, &x, &c, &mut r, n)?;
        cx.check()?;
        let mut one: Vec<f64> = zeros(n)?;
        one.fill(1.0);
        let xc = top(&abs_mul(&x, n, &abs_mul(&c, n, &one, cx)?, cx)?);
        let s = 1.0 + gamma(2 * n + 16);
        let res = (row_max(&r, n, cx)? + 1.02 * gamma(depth::<T>(n)) * (1.0 + xc) + tiny(n)) * s;
        let y = row_max(&x, n, cx)? * s;
        if res < 1.0 && y.is_finite() && y > 0.0 {
            low = (1.0 - res) / y * (1.0 - 1e-15);
        }
    }
    let certified = e < low;
    Ok(InertiaCertificate { inertia, error_bound: up(e, f.exp + f.top), smallest_eigenvalue_bound: ldexp(low, f.exp + f.top).next_down().max(0.0), certified })
}
