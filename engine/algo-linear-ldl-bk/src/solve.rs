//! Solves with the factors, one block of right-hand sides at a time, and the 1-norm estimate built on them.

use crate::factor::{cj, Core};
use crate::scalar::{ldexp, sub_cols, Ctx, Norm, Scalar};
use crate::types::{zeros, LdlError};

const B: usize = 48;

/// x := the solution of L D L^H x = x (or L^T), x being n x r; D has no zero pivot.
pub(crate) fn solve_core<T: Scalar>(f: &Core<T>, herm: bool, x: &mut [T], r: usize, cx: &mut Ctx) -> Result<(), LdlError> {
    let n = f.d.len();
    if n == 0 || r == 0 {
        return Ok(());
    }
    let l = f.l.data();
    // L y = x
    for k0 in (0..n).step_by(B) {
        cx.check()?;
        let k1 = (k0 + B).min(n);
        for c in x.chunks_exact_mut(n) {
            for j in k0..k1 {
                let (h, t) = c.split_at_mut(j + 1);
                sub_cols(&mut t[..k1 - j - 1], l, n, j + 1 + j * n, &h[j..]);
            }
        }
        let (m, k) = (n - k1, k1 - k0);
        if r >= 4 && m >= 8 {
            let mut b: Vec<T> = zeros(k * r)?;
            for (b, c) in b.chunks_exact_mut(k).zip(x.chunks_exact(n)) {
                b.copy_from_slice(&c[k0..k1]);
            }
            let left = T::left(&l[k1 + k0 * n..], n, m, k)?;
            T::update(cx, &left, 0, m, k, &b, r, &mut x[k1..], n)?;
        } else {
            for c in x.chunks_exact_mut(n) {
                let (h, t) = c.split_at_mut(k1);
                sub_cols(t, l, n, k1 + k0 * n, &h[k0..]);
            }
        }
    }
    // D z = y
    for c in x.chunks_exact_mut(n) {
        let mut k = 0;
        while k < n {
            let s = f.e[k];
            if s == T::default() {
                c[k] = c[k].div(f.d[k]);
                k += 1;
            } else {
                let s2 = cj(herm, s);
                let (ac, bc) = (f.d[k].div(s2), f.d[k + 1].div(s));
                let t = T::ONE.div(ac * bc - T::ONE);
                let (y1, y2) = (c[k].div(s2), c[k + 1].div(s));
                c[k] = t * (bc * y1 - y2);
                c[k + 1] = t * (ac * y2 - y1);
                k += 2;
            }
        }
    }
    // L^H x = z
    let mut k1 = n;
    while k1 > 0 {
        cx.check()?;
        let k0 = (k1 - 1) / B * B;
        let (m, k) = (n - k1, k1 - k0);
        if r >= 4 && m >= 8 {
            let mut lt: Vec<T> = zeros(k * m)?;
            for j in 0..k {
                for (i, v) in l[k1 + (k0 + j) * n..(k0 + j + 1) * n].iter().enumerate() {
                    lt[j + i * k] = cj(herm, *v);
                }
            }
            let left = T::left(&lt, k, k, m)?;
            let mut b: Vec<T> = zeros(m * r)?;
            for (b, c) in b.chunks_exact_mut(m).zip(x.chunks_exact(n)) {
                b.copy_from_slice(&c[k1..]);
            }
            T::update(cx, &left, 0, k, m, &b, r, &mut x[k0..], n)?;
        } else {
            for c in x.chunks_exact_mut(n) {
                let (h, t) = c.split_at_mut(k1);
                for j in k0..k1 {
                    h[j] = h[j] - dot(herm, &l[k1 + j * n..(j + 1) * n], t);
                }
            }
        }
        for c in x.chunks_exact_mut(n) {
            for j in (k0..k1).rev() {
                let s = dot(herm, &l[j + 1 + j * n..k1 + j * n], &c[j + 1..k1]);
                c[j] = c[j] - s;
            }
        }
        k1 = k0;
    }
    Ok(())
}

/// sum of conj(l) x, or of l x
fn dot<T: Scalar>(herm: bool, l: &[T], x: &[T]) -> T {
    let mut s = [T::default(); 4];
    let (mut a, mut b) = (l.chunks_exact(4), x.chunks_exact(4));
    for (p, q) in (&mut a).zip(&mut b) {
        for i in 0..4 {
            s[i] = s[i] + cj(herm, p[i]) * q[i];
        }
    }
    let mut t = (s[0] + s[1]) + (s[2] + s[3]);
    for (p, q) in a.remainder().iter().zip(b.remainder()) {
        t = t + cj(herm, *p) * *q;
    }
    t
}

/// 2^h times a lower bound (up to the rounding of the solves), usually within a factor of 3, of the 1-norm of the inverse
/// of L D L^H, computed with right-hand sides of size 2^h: the estimator of Hager as refined by Higham (LAPACK's xLACN2). Infinity if a solve overflows.
/// Higham's second start, with alternating signs, is taken in the order of A's rows, as LAPACK does, and a third one with
/// pseudorandom entries is added: matrices of a few small integers and tiny perturbations are often singular but for the perturbation, with a
/// null vector of small integers, to which the first two starts can both be orthogonal. A start that does better than what is
/// known is improved by the same iteration.
pub(crate) fn inverse_norm1<T: Scalar>(f: &Core<T>, herm: bool, h: i64, cx: &mut Ctx) -> Result<f64, LdlError> {
    let n = f.d.len();
    let unit = ldexp(1.0, h);
    let sum = |x: &[T]| x.iter().fold(0.0, |s, v| s + v.mag(Norm::Two));
    let mut x: Vec<T> = zeros(n)?;
    let (mut est, mut last, mut seed) = (0.0, usize::MAX, 0x9E37_79B9_7F4A_7C15u64);
    for start in 0..3 {
        let mut norm = 0.0;
        for (v, &p) in x.iter_mut().zip(&f.perm) {
            let t = match start {
                0 => 1.0,
                1 => (1.0 + p as f64 / (n - 1) as f64) * if p % 2 == 0 { 1.0 } else { -1.0 },
                _ => {
                    // (xorshift64: signed, between 1 and 2 in size)
                    seed ^= seed << 13;
                    seed ^= seed >> 7;
                    seed ^= seed << 17;
                    (1.0 + (seed >> 12) as f64 / (1u64 << 52) as f64) * if seed & 1 == 0 { 1.0 } else { -1.0 }
                }
            };
            norm += t.abs();
            *v = T::from_re(t).scale(unit);
        }
        solve_core(f, herm, &mut x, 1, cx)?;
        let s = sum(&x) / norm;
        if !s.is_finite() {
            return Ok(f64::INFINITY);
        }
        if n == 1 {
            return Ok(s);
        }
        if s <= est {
            continue;
        }
        est = s;
        for _ in 0..5 {
            // the subgradient: inverse^H sign(x). For a Hermitian matrix the inverse is its own adjoint; for a symmetric one
            // the adjoint is the conjugate, applied by conjugating before and after.
            for v in x.iter_mut() {
                let m = v.mag(Norm::Two);
                let s = if m > 0.0 { T::from_parts(v.re() / m, v.im() / m) } else { T::ONE };
                *v = cj(!herm, s).scale(unit);
            }
            solve_core(f, herm, &mut x, 1, cx)?;
            let (j, _) = T::argmax(&x, Norm::Two, false);
            if j == last {
                break;
            }
            last = j;
            x.fill(T::default());
            x[j] = T::from_re(unit);
            solve_core(f, herm, &mut x, 1, cx)?;
            let s = sum(&x);
            if !s.is_finite() {
                return Ok(f64::INFINITY);
            }
            if s <= est {
                break;
            }
            est = s;
        }
    }
    Ok(est)
}
