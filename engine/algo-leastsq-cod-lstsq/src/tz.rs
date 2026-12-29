//! The step from a trapezoidal to a triangular factor (LAPACK's xTZRZF), and triangular solves.
//!
//! [R11 R12] = [T 0] U^H, U = H_{r-1} ... H_1 H_0, H_i = I - tau_i v_i v_i^H with v_i = e_i + (0; g_i), g_i of length n - r.
//! The work is done on the conjugate transpose, [R11 R12]^H = [L; G], so that every v and every update lies in columns.

use crate::house::{gram, larfg};
use crate::scalar::{axpy, dotc, scale2, Ctx, Scalar};
use crate::types::{size, zeros, LsError};

const NB: usize = 32;

/// The reflectors of U: g is l x r by columns.
#[derive(Clone, Debug)]
pub(crate) struct Rz<T> {
    pub r: usize,
    pub l: usize,
    pub g: Vec<T>,
    pub tau: Vec<T>,
}

/// The triangular factors of a block of k reflectors: H_{p+k-1} ... H_p = I - V S V^H, S lower triangular.
fn small_factor<T: Scalar>(cx: &mut Ctx, z: &[T], l: usize, tau: &[T], zh: &mut [T], s: &mut [T]) -> Result<(), LsError> {
    let k = tau.len();
    for j in 0..k {
        for i in 0..l {
            zh[j + i * k] = z[i + j * l].conj();
        }
    }
    let w = gram(cx, zh, z, l, k)?;
    s[..k * k].fill(T::default());
    for j in (0..k).rev() {
        s[j + j * k] = tau[j];
        // S[j+1.., j] = -tau_j S[j+1.., j+1..] (V^H V)[j+1.., j]
        for q in j + 1..k {
            let c = -(w[q + j * k] * tau[j]);
            for i in q..k {
                let x = s[i + q * k] * c;
                s[i + j * k] = s[i + j * k] + x;
            }
        }
    }
    Ok(())
}

/// [B1; B2] := (I - V S V^H) [B1; B2], or with S^H: B1 is the k rows at `top` of columns of leading dimension ldt.
#[allow(clippy::too_many_arguments)]
fn apply_block<T: Scalar>(cx: &mut Ctx, adj: bool, k: usize, l: usize, z: &[T], zh: &[T], s: &[T], top: &mut [T], ldt: usize, bot: &mut [T], ldb: usize, nc: usize, w: &mut Vec<T>) -> Result<(), LsError> {
    if nc == 0 {
        return Ok(());
    }
    if w.len() < k * nc {
        *w = zeros(size(k, nc)?)?;
    }
    T::gemm(cx, false, k, nc, l, zh, k, bot, ldb, w, k)?;
    for j in 0..nc {
        let c = &mut w[j * k..(j + 1) * k];
        let b = &mut top[j * ldt..j * ldt + k];
        c.iter_mut().zip(b.iter()).for_each(|(c, b)| *c = *c + *b);
        if adj {
            for i in 0..k {
                c[i] = dotc(&s[i * k + i..(i + 1) * k], &c[i..]);
            }
        } else {
            for i in (0..k).rev() {
                let x = c[i];
                c[i] = T::default();
                axpy(&mut c[i..], x, &s[i * k + i..(i + 1) * k]);
            }
        }
        b.iter_mut().zip(c.iter()).for_each(|(b, c)| *b = *b - *c);
    }
    T::gemm(cx, true, l, nc, k, z, l, w, k, bot, ldb)
}

/// From R's first r rows (n columns, leading dimension ld): T's conjugate transpose L (r x r, lower triangular) and U. If `e` isn't empty, column j of R is
/// 2^e[j] times what `a` holds, and L is given with column i divided by 2^f[i]. (U doesn't depend on the scales of R's rows.)
pub(crate) fn tzrzf<T: Scalar>(cx: &mut Ctx, a: &[T], ld: usize, r: usize, n: usize, e: &[i32], f: &[i32]) -> Result<(Vec<T>, Rz<T>), LsError> {
    let l = n - r;
    if r == 0 {
        return Ok((Vec::new(), Rz { r, l, g: Vec::new(), tau: Vec::new() }));
    }
    let mut t = zeros::<T>(size(r, r)?)?;
    let mut g = zeros::<T>(size(l, r)?)?;
    for j in 0..r {
        cx.ask(j, r)?;
        for i in 0..=j {
            let x = a[i + j * ld].conj();
            t[j + i * r] = if e.is_empty() { x } else { scale2(x, e[j] - f[i]) };
        }
    }
    for j in 0..l {
        cx.ask(j, r)?;
        for i in 0..r {
            let x = a[i + (r + j) * ld].conj();
            g[j + i * l] = if e.is_empty() { x } else { scale2(x, e[r + j] - f[i]) };
        }
    }
    let mut tau = zeros::<T>(r)?;
    if l == 0 {
        return Ok((t, Rz { r, l, g, tau }));
    }
    let nb = NB.min(r.max(1));
    let (mut zh, mut s, mut w) = (zeros::<T>(size(l, nb)?)?, zeros::<T>(nb * nb)?, Vec::new());
    let mut e = r;
    while e > 0 {
        cx.check()?;
        let p = e.saturating_sub(nb);
        for i in (p..e).rev() {
            let (gl, gi) = g.split_at_mut(i * l);
            let gi = &mut gi[..l];
            let (beta, ti) = larfg(t[i + i * r], gi);
            tau[i] = ti;
            t[i + i * r] = T::from_re(beta);
            // H_i^H on the block's columns before it
            for j in p..i {
                let c = &mut gl[j * l..(j + 1) * l];
                let x = ti.conj() * (t[i + j * r] + dotc(gi, c));
                t[i + j * r] = t[i + j * r] - x;
                axpy(c, -x, gi);
            }
            cx.after(4 * l * (i - p))?;
        }
        if p > 0 {
            let (gl, gb) = g.split_at_mut(p * l);
            let gb = &gb[..(e - p) * l];
            small_factor(cx, gb, l, &tau[p..e], &mut zh, &mut s)?;
            apply_block(cx, true, e - p, l, gb, &zh, &s, &mut t[p..], r, gl, l, p, &mut w)?;
        }
        e = p;
    }
    Ok((t, Rz { r, l, g, tau }))
}

impl<T: Scalar> Rz<T> {
    /// C := U C, or U^H C (adj); C has r + l rows and nc columns, by columns without gaps.
    pub(crate) fn apply(&self, cx: &mut Ctx, adj: bool, c: &mut [T], nc: usize) -> Result<(), LsError> {
        let (r, l, n) = (self.r, self.l, self.r + self.l);
        if l == 0 || r == 0 || nc == 0 {
            return Ok(());
        }
        // (the block's rows and the last l rows of a column can't be borrowed apart: the last ones are copied)
        let mut bot = zeros::<T>(size(l, nc)?)?;
        for j in 0..nc {
            bot[j * l..(j + 1) * l].copy_from_slice(&c[j * n + r..(j + 1) * n]);
        }
        let nb = NB.min(r);
        let (mut zh, mut s, mut w) = (zeros::<T>(size(l, nb)?)?, zeros::<T>(nb * nb)?, Vec::new());
        let blocks = r.div_ceil(nb);
        for b in 0..blocks {
            cx.check()?;
            // (U = H_{r-1} ... H_0: the first block first; U^H the other way round)
            let p = if adj { blocks - 1 - b } else { b } * nb;
            let k = nb.min(r - p);
            let z = &self.g[p * l..(p + k) * l];
            small_factor(cx, z, l, &self.tau[p..p + k], &mut zh, &mut s)?;
            apply_block(cx, adj, k, l, z, &zh, &s, &mut c[p..], n, &mut bot, l, nc, &mut w)?;
        }
        for j in 0..nc {
            c[j * n + r..(j + 1) * n].copy_from_slice(&bot[j * l..(j + 1) * l]);
        }
        Ok(())
    }
}

/// x / d for a diagonal entry d (real or complex), with no overflow on the way
fn quotient<T: Scalar>(x: T, d: T) -> T {
    if d.im() == 0.0 {
        return T::from_parts(x.re() / d.re(), x.im() / d.re());
    }
    // (Smith)
    let (a, b) = (d.re(), d.im());
    if a.abs() >= b.abs() {
        let q = b / a;
        let e = a + b * q;
        T::from_parts((x.re() + x.im() * q) / e, (x.im() - x.re() * q) / e)
    } else {
        let q = a / b;
        let e = b + a * q;
        T::from_parts((x.re() * q + x.im()) / e, (x.im() * q - x.re()) / e)
    }
}

/// B := U^{-1} B for the upper triangle U of the first r rows and columns of u.
pub(crate) fn solve_upper<T: Scalar>(cx: &mut Ctx, u: &[T], ldu: usize, r: usize, b: &mut [T], ldb: usize, nc: usize) -> Result<(), LsError> {
    if r == 0 || nc == 0 {
        return Ok(());
    }
    let nb = if nc < 4 { 64 } else { 32 };
    let blocks = r.div_ceil(nb);
    let mut x = zeros::<T>(size(nb.min(r), nc)?)?;
    for q in (0..blocks).rev() {
        cx.check()?;
        let p = q * nb;
        let k = nb.min(r - p);
        for j in 0..nc {
            let c = &mut b[j * ldb + p..j * ldb + p + k];
            for i in (0..k).rev() {
                let y = quotient(c[i], u[p + i + (p + i) * ldu]);
                c[i] = y;
                axpy(&mut c[..i], -y, &u[(p + i) * ldu + p..(p + i) * ldu + p + i]);
            }
            x[j * k..(j + 1) * k].copy_from_slice(c);
        }
        T::gemm(cx, true, p, nc, k, &u[p * ldu..], ldu, &x, k, b, ldb)?;
    }
    Ok(())
}

/// B := L^{-1} B for the lower triangle L of the first r rows and columns of t.
pub(crate) fn solve_lower<T: Scalar>(cx: &mut Ctx, t: &[T], ldt: usize, r: usize, b: &mut [T], ldb: usize, nc: usize) -> Result<(), LsError> {
    if r == 0 || nc == 0 {
        return Ok(());
    }
    let nb = if nc < 4 { 64 } else { 32 };
    let mut x = zeros::<T>(size(nb.min(r), nc)?)?;
    let mut p = 0;
    while p < r {
        cx.check()?;
        let k = nb.min(r - p);
        for j in 0..nc {
            let c = &mut b[j * ldb + p..j * ldb + p + k];
            for i in 0..k {
                let y = quotient(c[i], t[p + i + (p + i) * ldt]);
                c[i] = y;
                axpy(&mut c[i + 1..], -y, &t[(p + i) * ldt + p + i + 1..(p + i) * ldt + p + k]);
            }
            x[j * k..(j + 1) * k].copy_from_slice(c);
        }
        let e = p + k;
        if e < r {
            T::gemm(cx, true, r - e, nc, k, &t[p * ldt + e..], ldt, &x, k, &mut b[e..], ldb)?;
        }
        p = e;
    }
    Ok(())
}
