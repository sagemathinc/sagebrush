//! Householder reflectors, one at a time and in blocks: the pieces the orthogonal factorizations share (QR,
//! [`crate::qr`]; the reductions to tridiagonal, Hessenberg and bidiagonal form use the same ones).
//!
//! **One reflector** ([`larfg`], LAPACK's dlarfg): H = I - tau [1; v] [1; v]' with H [alpha; x] = [beta; 0],
//! beta = -sign(alpha) |(alpha, x)|, tau = (beta - alpha) / beta, v = x / (alpha - beta); x = 0 gives tau = 0
//! (H = I, and beta = alpha keeps its sign). |(alpha, x)| is dlapy2's of alpha and |x|, not one sum of squares: what
//! the reflector leaves of a column dependent on this one is rounding, and with it the next pivot's sign, so the
//! operations are dlarfg's. The norm's squares are summed as they are where the sum proves that none overflowed and
//! that underflow can't matter; otherwise the vector is scaled by a power of two first.
//!
//! **A block** ([`Block`], the compact WY form of Schreiber and Van Loan 1989): H_1 H_2 ... H_k = I - V T V',
//! V m x k unit lower trapezoidal (the reflectors as columns), T k x k upper triangular (dlarft, forward and
//! columnwise). [`Block::apply`] is dlarfb from the left, on the GEMM layer: W = V'C, W := op(T) W, C := C - V W.
//!
//! Determinism: every element of W and C is the GEMM layer's ordered sum, so a column of C gets the same bits
//! whatever columns are updated with it ([`APPLY_COLS`], or a thread's share of them); reductions along a vector
//! ([`dot`]) use eight partial sums in one fixed tree and never fuse, the same bits on every target.

use crate::chol::sqrt;
use crate::gemm::{Kernel, Mat};
use crate::scale::{ilogb, ldexp};

/// The columns of C [`Block::apply`] updates at once: few enough that they stay in cache from W's product to
/// their own update. The bits don't depend on it.
pub(crate) const APPLY_COLS: usize = 96;

/// The fixed tree the eight partial sums are combined by (design/numeric-track.md, section 2).
#[inline(always)]
fn tree(s: &[f64; 8]) -> f64 {
    ((s[0] + s[4]) + (s[2] + s[6])) + ((s[1] + s[5]) + (s[3] + s[7]))
}

/// sum a_i b_i in eight partial sums by i mod 8, combined by [`tree`].
#[inline(always)]
pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len().min(b.len());
    let (ac, bc) = (a[..n].chunks_exact(8), b[..n].chunks_exact(8));
    let (ar, br) = (ac.remainder(), bc.remainder());
    let mut s = [0.0f64; 8];
    for (x, y) in ac.zip(bc) {
        for l in 0..8 {
            s[l] += x[l] * y[l];
        }
    }
    for (l, (x, y)) in ar.iter().zip(br).enumerate() {
        s[l] += x * y;
    }
    tree(&s)
}

/// The reflector of x = [alpha; x_1, ...] (dlarfg), in place: x[0] becomes beta, the rest v. Returns tau.
#[inline(always)]
pub(crate) fn larfg(x: &mut [f64]) -> f64 {
    let Some((alpha, tail)) = x.split_first_mut() else { return 0.0 };
    let (lo, hi) = (ldexp(1.0, -900), ldexp(1.0, 1000));
    let t = dot(tail, tail);
    // (an all-zero tail: H = I. The sum alone can't tell: tiny squares underflow to 0)
    if t == 0.0 && tail.iter().all(|&v| v == 0.0) {
        return 0.0;
    }
    let s = *alpha * *alpha + t;
    let mut e = 0;
    let norm = if s >= lo && s <= hi {
        lapy2(*alpha, sqrt(t))
    } else {
        // (out of range: the vector scaled by a power of two that brings its largest entry to [1, 2). An Inf or a
        // NaN isn't scaled: it goes through to beta and tau)
        e = to_unit(alpha, tail);
        lapy2(*alpha, sqrt(dot(tail, tail)))
    };
    let beta = -norm.copysign(*alpha);
    let tau = (beta - *alpha) / beta;
    let inv = 1.0 / (*alpha - beta);
    tail.iter_mut().for_each(|v| *v *= inv);
    *alpha = ldexp(beta, e);
    tau
}

/// |(x, y)| as LAPACK's dlapy2 computes it.
#[inline(always)]
fn lapy2(x: f64, y: f64) -> f64 {
    if x.is_nan() || y.is_nan() {
        return f64::NAN;
    }
    let (x, y) = (x.abs(), y.abs());
    let (w, z) = if x > y { (x, y) } else { (y, x) };
    if z == 0.0 || w > f64::MAX {
        return w;
    }
    w * sqrt(1.0 + (z / w) * (z / w))
}

/// [`larfg`]'s rare path: [alpha; tail] times 2^-e, its largest entry then in [1, 2); returns e (0 with an Inf).
#[cold]
#[inline(never)]
fn to_unit(alpha: &mut f64, tail: &mut [f64]) -> i32 {
    let e = ilogb(tail.iter().fold(alpha.abs(), |m, v| m.max(v.abs()))).unwrap_or(0);
    *alpha = ldexp(*alpha, -e);
    scale(tail, -e);
    e
}

/// x := x 2^e.
#[cold]
#[inline(never)]
pub(crate) fn scale(x: &mut [f64], e: i32) {
    x.iter_mut().for_each(|v| *v = ldexp(*v, e));
}

/// C := (I - tau [1; v] [1; v]') C for the `nc` columns of `c` (leading dimension `ldc`), each of length
/// v.len() + 1 (dlarf from the left).
#[inline(always)]
pub(crate) fn larf(v: &[f64], tau: f64, c: &mut [f64], ldc: usize, nc: usize) {
    if tau == 0.0 {
        return;
    }
    for j in 0..nc {
        let (c0, c1) = c[j * ldc..j * ldc + v.len() + 1].split_at_mut(1);
        let w = tau * (c0[0] + dot(v, c1));
        c0[0] -= w;
        c1.iter_mut().zip(v).for_each(|(x, y)| *x -= w * y);
    }
}

/// A block reflector I - V T V' in the caller's memory: V dense (its unit diagonal and zeros written out, for the
/// GEMM layer), V' beside it, T and T' dense.
pub(crate) struct Block<'a> {
    m: usize,
    k: usize,
    v: &'a [f64],
    vt: &'a [f64],
    t: &'a [f64],
    tt: &'a [f64],
}

/// What [`Block::new`] needs for k reflectors of length m.
pub(crate) fn block_len(m: usize, k: usize) -> Option<usize> {
    m.checked_mul(k)?.checked_add(k.checked_mul(k)?)?.checked_mul(2)
}

/// What [`Block::apply`] needs for k reflectors: W and op(T) W for [`APPLY_COLS`] columns.
pub(crate) const fn apply_len(k: usize) -> usize {
    2 * k * APPLY_COLS
}

impl<'a> Block<'a> {
    /// The block of the k reflectors stored below the diagonal of the m x k `a` (m >= k), scalars `tau`, built in
    /// `buf` ([`block_len`]). T's column j is -tau_j T_j (V' v_j) above its diagonal tau_j (dlarft), V'V one
    /// product on the GEMM layer.
    pub(crate) fn new(kern: Kernel, a: &[f64], lda: usize, m: usize, k: usize, tau: &[f64], buf: &'a mut [f64], scratch: &mut [f64]) -> Self {
        let (v, rest) = buf.split_at_mut(m * k);
        let (vt, rest) = rest.split_at_mut(m * k);
        let (t, rest) = rest.split_at_mut(k * k);
        let tt = &mut rest[..k * k];
        for (j, col) in v.chunks_exact_mut(m).enumerate() {
            col[..j].fill(0.0);
            col[j] = 1.0;
            col[j + 1..].copy_from_slice(&a[j * lda + j + 1..j * lda + m]);
            for (i, &x) in col.iter().enumerate() {
                vt[j + i * k] = x;
            }
        }
        product(kern, vt, k, m, v, k, t, scratch);
        for j in 0..k {
            for i in 0..j {
                let mut s = 0.0;
                for l in i..j {
                    s += t[i + l * k] * t[l + j * k];
                }
                t[i + j * k] = -tau[j] * s;
            }
            t[j + j * k] = tau[j];
            t[j * k + j + 1..(j + 1) * k].fill(0.0);
        }
        for j in 0..k {
            for i in 0..k {
                tt[j + i * k] = t[i + j * k];
            }
        }
        Block { m, k, v, vt, t, tt }
    }

    /// C := (I - V T V') C, or with T' (`trans`: the transpose, H_k ... H_1 C), for the m x nc C (leading
    /// dimension `ldc`), [`APPLY_COLS`] columns at a time (dlarfb, left). `w` holds [`apply_len`] elements.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn apply(&self, kern: Kernel, trans: bool, c: &mut [f64], ldc: usize, nc: usize, w: &mut [f64], scratch: &mut [f64]) {
        let (m, k) = (self.m, self.k);
        let (w1, w2) = w.split_at_mut(k * APPLY_COLS);
        let mut j = 0;
        while j < nc {
            let cols = APPLY_COLS.min(nc - j);
            let cj = &mut c[j * ldc..];
            let cm = Mat::new(cj, m, cols, ldc).expect("C's columns");
            let ok = kern.gemm_cols(&Mat::new(self.vt, k, m, k).expect("V'"), &cm, w1, k, 0, cols, scratch);
            debug_assert!(ok);
            product(kern, if trans { self.tt } else { self.t }, k, k, w1, cols, w2, scratch);
            self.subtract(kern, w2, cj, ldc, cols, scratch);
            j += cols;
        }
    }

    /// C := the first k columns of I - V T V' (m x k), from W = T V1', V1 V's first k rows.
    pub(crate) fn first_columns(&self, kern: Kernel, c: &mut [f64], ldc: usize, w: &mut [f64], scratch: &mut [f64]) {
        let k = self.k;
        product(kern, self.t, k, k, &self.vt[..k * k], k, w, scratch);
        for j in 0..k {
            c[j * ldc..j * ldc + self.m].fill(0.0);
            c[j * ldc + j] = 1.0;
        }
        self.subtract(kern, w, c, ldc, k, scratch);
    }

    /// C := C - V W, W k x cols.
    fn subtract(&self, kern: Kernel, w: &[f64], c: &mut [f64], ldc: usize, cols: usize, scratch: &mut [f64]) {
        let (v, w) = (Mat::new(self.v, self.m, self.k, self.m).expect("V"), Mat::new(w, self.k, cols, self.k).expect("W"));
        let ok = kern.gemm_update(&v, &w, c, ldc, scratch);
        debug_assert!(ok);
    }
}

/// The p x n C = A B of dense operands, A p x q and B q x n.
#[allow(clippy::too_many_arguments)]
fn product(kern: Kernel, a: &[f64], p: usize, q: usize, b: &[f64], n: usize, c: &mut [f64], scratch: &mut [f64]) {
    let (a, b) = (Mat::new(a, p, q, p).expect("A"), Mat::new(b, q, n, q).expect("B"));
    let ok = kern.gemm_cols(&a, &b, c, p, 0, n, scratch);
    debug_assert!(ok);
}
