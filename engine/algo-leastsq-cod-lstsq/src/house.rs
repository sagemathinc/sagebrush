//! Householder reflectors H = I - tau v v^H with v[0] = 1, blocks of them (compact WY, I - V T V^H), and products
//! with Q and Q^H. Adapted from LAPACK: dlarfg, dlarft, dlarfb, dormqr (PROVENANCE.md), by way of the pack la.svd-dense, without what isn't used here.

use crate::scalar::{amax1, axpy, dotc, nrm2, scale2, Ctx, Scalar};
use crate::types::{zeros, LsError};

/// The reflector with H^H [alpha; x] = [beta; 0], beta real, of the sign opposite to alpha's real part. x is
/// overwritten with v's tail; returns (beta, tau); tau = 0 (H = I) when x is zero and alpha is real.
pub(crate) fn larfg<T: Scalar>(alpha: T, x: &mut [T]) -> (f64, T) {
    let xn = nrm2(x);
    if xn == 0.0 && alpha.im() == 0.0 {
        return (alpha.re(), T::default());
    }
    let mut beta = -hyp3(alpha, xn).copysign(alpha.re());
    let (mut alpha, mut e) = (alpha, 0);
    if !(1e-290..=1e290).contains(&beta.abs()) {
        // (too near underflow or overflow for alpha - beta and the products with v: the same, 2^700 higher or lower)
        e = if beta.abs() < 1.0 { 700 } else { -700 };
        alpha = scale2(alpha, e);
        x.iter_mut().for_each(|v| *v = scale2(*v, e));
        beta = -hyp3(alpha, nrm2(x)).copysign(alpha.re());
    }
    let tau = T::from_parts((beta - alpha.re()) / beta, -alpha.im() / beta);
    let r = (alpha - T::from_re(beta)).recip();
    x.iter_mut().for_each(|v| *v = *v * r);
    (crate::scalar::ldexp(beta, -e), tau)
}
/// sqrt(|alpha|^2 + x^2)
fn hyp3<T: Scalar>(alpha: T, x: f64) -> f64 {
    if T::COMPLEX {
        alpha.re().hypot(alpha.im()).hypot(x)
    } else {
        alpha.re().hypot(x)
    }
}

/// `k` reflectors, the i-th with its 1 at row i + off of column i of `a` (leading dimension lda, m rows) and its tail
/// below it.
pub(crate) struct Reflectors<'a, T> {
    pub a: &'a [T],
    pub lda: usize,
    pub m: usize,
    pub off: usize,
    pub tau: &'a [T],
}

/// One block's explicit V (rows x k), V^H and T.
pub(crate) struct Block<T> {
    rows: usize,
    k: usize,
    v: Vec<T>,
    vh: Vec<T>,
    t: Vec<T>,
    w: Vec<T>,
}

impl<T: Scalar> Block<T> {
    pub(crate) fn new(rows: usize, k: usize) -> Result<Block<T>, LsError> {
        Ok(Block { rows: 0, k: 0, v: zeros(rows * k)?, vh: zeros(rows * k)?, t: zeros(k * k)?, w: Vec::new() })
    }
    /// The block of the reflectors p..p+k.
    pub(crate) fn load(&mut self, cx: &mut Ctx, r: &Reflectors<T>, p: usize, k: usize) -> Result<(), LsError> {
        let r0 = p + r.off;
        let rows = r.m - r0;
        (self.rows, self.k) = (rows, k);
        for j in 0..k {
            let col = &mut self.v[j * rows..(j + 1) * rows];
            col[..j].fill(T::default());
            col[j] = T::ONE;
            col[j + 1..].copy_from_slice(&r.a[(p + j) * r.lda + r0 + j + 1..(p + j) * r.lda + r.m]);
        }
        for i in 0..rows {
            for j in 0..k {
                self.vh[j + i * k] = self.v[i + j * rows].conj();
            }
        }
        // T from G = V^H V: T[..j, j] = -tau_j T[..j, ..j] G[..j, j]
        let g = gram(cx, &self.vh, &self.v, rows, k)?;
        self.t[..k * k].fill(T::default());
        for j in 0..k {
            let tau = r.tau[p + j];
            for i in 0..j {
                let mut s = T::default();
                for l in i..j {
                    s = s + self.t[i + l * k] * g[l + j * k];
                }
                self.t[i + j * k] = -(tau * s);
            }
            self.t[j + j * k] = tau;
        }
        Ok(())
    }
    /// C := (I - V T V^H) C, or with T^H (adjoint); C is rows x nc.
    pub(crate) fn apply(&mut self, cx: &mut Ctx, adj: bool, c: &mut [T], ldc: usize, nc: usize) -> Result<(), LsError> {
        let k = self.k;
        if nc == 0 || k == 0 {
            return Ok(());
        }
        if self.w.len() < k * nc {
            self.w = zeros(k * nc)?;
        }
        T::gemm(cx, false, k, nc, self.rows, &self.vh, k, c, ldc, &mut self.w, k)?;
        for w in self.w[..k * nc].chunks_exact_mut(k) {
            if adj {
                // w := T^H w, from the last row up
                for i in (0..k).rev() {
                    w[i] = dotc(&self.t[i * k..i * k + i + 1], &w[..i + 1]);
                }
            } else {
                for i in 0..k {
                    let x = w[i];
                    w[i] = T::default();
                    axpy(&mut w[..i + 1], x, &self.t[i * k..i * k + i + 1]);
                }
            }
        }
        T::gemm(cx, true, self.rows, nc, k, &self.v, self.rows, &self.w, k, c, ldc)
    }
}

/// V^H V for V (rows x k), by groups of 32 rows, each summed from 0 in an array of its own, for every k; the groups' sums one after the other up to 4096 rows, and pairwise
/// over that. (A sum of many equal terms, one after the other, rounds the same way every time: on constant matrices Q's orthogonality lost a factor that grew with the rows
/// and with the reflectors. Subtracting a group's product from the running sum isn't the same: a small product, k <= 7, does so term by term.) So a term goes through at
/// most 1 + 31 + 128 + d roundings, d = ceil(log2(ceil(rows / 4096))), if it is real.
pub(crate) fn gram<T: Scalar>(cx: &mut Ctx, vh: &[T], v: &[T], rows: usize, k: usize) -> Result<Vec<T>, LsError> {
    let mut g = minus_gram(cx, vh, v, rows, k, 0, rows)?;
    g.iter_mut().for_each(|g| *g = -*g);
    Ok(g)
}
/// -V^H V from the rows from..to
fn minus_gram<T: Scalar>(cx: &mut Ctx, vh: &[T], v: &[T], rows: usize, k: usize, from: usize, to: usize) -> Result<Vec<T>, LsError> {
    const MANY: usize = 4096;
    if to - from > MANY {
        let h = from + (to - from).div_ceil(MANY) / 2 * MANY;
        let mut g = minus_gram(cx, vh, v, rows, k, from, h)?;
        axpy(&mut g, T::ONE, &minus_gram(cx, vh, v, rows, k, h, to)?);
        return Ok(g);
    }
    let (mut g, mut h) = (zeros::<T>(k * k)?, zeros::<T>(k * k)?);
    for p in (from..to).step_by(32) {
        T::gemm(cx, false, k, k, 32.min(to - p), &vh[p * k..], k, &v[p..], rows, &mut h, k)?;
        axpy(&mut g, -T::ONE, &h);
    }
    Ok(g)
}

fn block_size(k: usize) -> usize {
    match k {
        0..=400 => 32,
        401..=1000 => 64,
        _ => 96,
    }
}

/// C := Q C, or Q^H C (adj), for Q = H_1 H_2 ... H_k; C has r.m rows and nc columns.
pub(crate) fn apply_q<T: Scalar>(cx: &mut Ctx, r: &Reflectors<T>, adj: bool, c: &mut [T], ldc: usize, nc: usize) -> Result<(), LsError> {
    let k = r.tau.len();
    if k == 0 || nc == 0 {
        return Ok(());
    }
    let nb = block_size(k).min(k);
    let mut b = Block::new(r.m - r.off, nb)?;
    let blocks = k.div_ceil(nb);
    for i in 0..blocks {
        cx.check()?;
        let p = if adj { i } else { blocks - 1 - i } * nb;
        b.load(cx, r, p, nb.min(k - p))?;
        b.apply(cx, adj, &mut c[p + r.off..], ldc, nc)?;
    }
    Ok(())
}

/// The largest |re| or |im|, and whether every entry is finite.
pub(crate) fn largest<T: Scalar>(a: &[T]) -> (f64, bool) {
    let mut big = [0.0f64; 4];
    let mut c = a.chunks_exact(4);
    // (x * 0 is NaN for a NaN or an infinity, and stays in the sum)
    let mut z = 0.0;
    for q in &mut c {
        for l in 0..4 {
            let v = amax1(q[l]);
            if v > big[l] {
                big[l] = v;
            }
        }
        z += (q[0].re() * 0.0 + q[1].re() * 0.0) + (q[2].re() * 0.0 + q[3].re() * 0.0);
        if T::COMPLEX {
            z += (q[0].im() * 0.0 + q[1].im() * 0.0) + (q[2].im() * 0.0 + q[3].im() * 0.0);
        }
    }
    let mut m = big[0].max(big[1]).max(big[2]).max(big[3]);
    for v in c.remainder() {
        m = m.max(amax1(*v));
        z += v.re() * 0.0 + v.im() * 0.0;
    }
    (m, z == 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::C64;
    /// H^H [alpha; x] = [beta; 0] at every scale, and a NaN is never taken for a zero column.
    #[test]
    fn reflectors_at_the_ends_of_the_range() {
        for e in [-1070, -1020, -900, -500, 0, 500, 900, 1021, 1023] {
            let f = |a: f64, b: f64| scale2(C64::new(a, b), e);
            let a = [f(0.5, -0.25), f(-0.75, 0.5), f(0.0, 0.875), f(0.125, 0.0)];
            let mut x = a[1..].to_vec();
            let (beta, tau) = larfg(a[0], &mut x);
            let v = [C64::ONE, x[0], x[1], x[2]];
            // (in units of 2^e)
            let y: Vec<C64> = a.iter().map(|z| scale2(*z, -e)).collect();
            let w = tau.conj() * dotc(&v, &y);
            let t = if e < -1022 { 0.2 } else { 1e-15 };
            for (i, (y, v)) in y.iter().zip(&v).enumerate() {
                let z = *y - w * *v - if i == 0 { C64::new(crate::scalar::ldexp(beta, -e), 0.0) } else { C64::default() };
                assert!(z.re.abs() < t && z.im.abs() < t, "2^{e} {i}: {z:?}");
            }
        }
        let (beta, _) = larfg(1.0, &mut [0.0, f64::NAN]);
        assert!(beta.is_nan());
        let (beta, _) = larfg(C64::new(1.0, 0.0), &mut [C64::new(f64::NAN, 1.0)]);
        assert!(beta.is_nan());
    }
    /// V^H V of constant columns stays within its bound, whether a group's product is small (k <= 7) or the engine's.
    #[test]
    fn gram_of_equal_terms() {
        use crate::scalar::tests::{int, near};
        let cx = &mut Ctx::new(&|| false);
        for k in [1usize, 2, 3, 7, 8, 12] {
            for rows in [31usize, 32, 33, 1000, 4096, 4097, 20_000, 100_000] {
                let d = (rows.div_ceil(4096) as f64).log2().ceil();
                for x in [0.1, 0.3, 0.7, 0.123] {
                    let sum = int(x, x) * rows as i128;
                    let v = vec![x; rows * k];
                    let g = gram(cx, &v, &v, rows, k).unwrap();
                    g.iter().for_each(|g| near(*g, sum, 160.0 + d, &format!("{rows} x {k}, {x}")));
                    let (z, zh) = (vec![C64::new(x, x); rows * k], vec![C64::new(x, -x); rows * k]);
                    let g = gram(cx, &zh, &z, rows, k).unwrap();
                    g.iter().for_each(|g| near(g.re, 2 * sum, 192.0 + d, &format!("{rows} x {k}, {x}, complex")));
                }
            }
        }
    }
}
