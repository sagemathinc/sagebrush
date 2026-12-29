//! Householder reflectors H = I - tau v v^H with v[0] = 1, blocks of them (compact WY, I - V T V^H), and products
//! with Q and Q^H. Adapted from LAPACK: dlarfg, dlarft, dlarfb, dormqr (PROVENANCE.md). (From the pack nu.la-cod-lstsq, which has it from la.svd-dense.)

use crate::scalar::{amax1, axpy, dotc, nrm2, scale2, Ctx, Scalar};
use crate::types::{zeros, RqError};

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
    pub(crate) fn new(cx: &Ctx, rows: usize, k: usize) -> Result<Block<T>, RqError> {
        Ok(Block { rows: 0, k: 0, v: cx.zeros(rows * k)?, vh: cx.zeros(rows * k)?, t: zeros(k * k)?, w: Vec::new() })
    }
    /// The block of the reflectors p..p+k.
    pub(crate) fn load(&mut self, cx: &mut Ctx, r: &Reflectors<T>, p: usize, k: usize) -> Result<(), RqError> {
        let r0 = p + r.off;
        let rows = r.m - r0;
        (self.rows, self.k) = (rows, k);
        for j in 0..k {
            cx.ask(j, rows)?;
            let col = &mut self.v[j * rows..(j + 1) * rows];
            col[..j].fill(T::default());
            col[j] = T::ONE;
            col[j + 1..].copy_from_slice(&r.a[(p + j) * r.lda + r0 + j + 1..(p + j) * r.lda + r.m]);
        }
        for i in 0..rows {
            if i % 4096 == 0 {
                cx.ask(i / 4096, 4096 * k)?;
            }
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
    pub(crate) fn apply(&mut self, cx: &mut Ctx, adj: bool, c: &mut [T], ldc: usize, nc: usize) -> Result<(), RqError> {
        let k = self.k;
        if nc == 0 || k == 0 {
            return Ok(());
        }
        if self.w.len() < k * nc {
            self.w = cx.zeros(k * nc)?;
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

/// V^H V for V (rows x k), by groups of 32 rows that are summed by themselves, up to 256 of them one after the other, more of them pairwise. (A sum of many equal terms, one after
/// the other, rounds the same way every time: on constant matrices Q's orthogonality lost a factor that grew with the rows and with the reflectors.)
pub(crate) fn gram<T: Scalar>(cx: &mut Ctx, vh: &[T], v: &[T], rows: usize, k: usize) -> Result<Vec<T>, RqError> {
    gram_of(cx, vh, v, rows, 0..rows, k)
}
/// The same for the rows `part` of V.
fn gram_of<T: Scalar>(cx: &mut Ctx, vh: &[T], v: &[T], rows: usize, part: std::ops::Range<usize>, k: usize) -> Result<Vec<T>, RqError> {
    const LONG: usize = 32 * 256;
    if part.len() > LONG {
        let mid = part.start + part.len().div_ceil(LONG) / 2 * LONG;
        let mut g = gram_of(cx, vh, v, rows, part.start..mid, k)?;
        let h = gram_of(cx, vh, v, rows, mid..part.end, k)?;
        axpy(&mut g, T::ONE, &h);
        return Ok(g);
    }
    cx.ask(part.start / LONG, LONG * k)?;
    let (mut g, mut h) = (zeros::<T>(k * k)?, zeros::<T>(k * k)?);
    for p in part.clone().step_by(32) {
        // (into an array of its own: a small product would add its terms to g one by one)
        T::gemm(cx, false, k, k, 32.min(part.end - p), &vh[p * k..], k, &v[p..], rows, &mut h, k)?;
        axpy(&mut g, T::ONE, &h);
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
pub(crate) fn apply_q<T: Scalar>(cx: &mut Ctx, r: &Reflectors<T>, adj: bool, c: &mut [T], ldc: usize, nc: usize) -> Result<(), RqError> {
    let k = r.tau.len();
    if k == 0 || nc == 0 {
        return Ok(());
    }
    let nb = block_size(k).min(k);
    let mut b = Block::new(cx, r.m - r.off, nb)?;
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

    /// V^H V of 10^6 equal rows, and of rows of which half are 0: each entry against the pairwise sum. (One sum after the other over the groups of 32 rows is off by thousands of units.)
    #[test]
    fn gram_of_equal_rows() {
        let (m, u) = (1_000_000usize, f64::EPSILON / 2.0);
        for from in [0, m / 2] {
            let (x, y) = (0.1, 0.7);
            let v: Vec<f64> = [x, y].iter().flat_map(|x| (0..m).map(move |i| if i < from { 0.0 } else { *x })).collect();
            let vh: Vec<f64> = (0..m).flat_map(|i| [v[i], v[m + i]]).collect();
            let g = gram(&mut Ctx::new(&|| false), &vh, &v, m, 2).unwrap();
            for (l, g) in g.iter().enumerate() {
                let s = dotc(&v[l / 2 * m..(l / 2 + 1) * m], &v[l % 2 * m..(l % 2 + 1) * m]);
                assert!((g - s).abs() <= 400.0 * u * s, "{l}: {} units", (g - s).abs() / (u * s));
            }
        }
    }
}
