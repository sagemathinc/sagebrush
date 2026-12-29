//! Elementary orthogonal transformations (real): Householder reflectors (dlarfg's definition), plane
//! rotations (dlartg's, LAPACK >= 3.10), and their application to small and large blocks.

use crate::blas::{nrm2, SAFMIN, ULP};

/// A reflector H = I - tau v v^T with v[0] = 1 such that H [alpha; x] = [beta; 0]. Returns (beta, tau) and
/// overwrites x with v[1..]. tau = 0 (H = I) when x = 0. beta = -sign(alpha) ||[alpha; x]||; rescaled as
/// dlarfg when beta would be tiny (at most 20 rescalings).
pub fn larfg(alpha: f64, x: &mut [f64]) -> (f64, f64) {
    let xnorm = nrm2(x);
    if xnorm == 0.0 {
        return (alpha, 0.0);
    }
    let mut alpha = alpha;
    let mut beta = -alpha.hypot(xnorm).copysign(alpha);
    let safmin = SAFMIN / ULP;
    let rsafmn = 1.0 / safmin;
    let mut knt = 0;
    if beta.abs() < safmin {
        // xnorm and beta may be inaccurate: scale x and recompute
        loop {
            knt += 1;
            x.iter_mut().for_each(|v| *v *= rsafmn);
            beta *= rsafmn;
            alpha *= rsafmn;
            if beta.abs() >= safmin || knt >= 20 {
                break;
            }
        }
        let xnorm = nrm2(x);
        beta = -alpha.hypot(xnorm).copysign(alpha);
    }
    let tau = (beta - alpha) / beta;
    let s = 1.0 / (alpha - beta);
    x.iter_mut().for_each(|v| *v *= s);
    for _ in 0..knt {
        beta *= safmin;
    }
    (beta, tau)
}

/// Plane rotation (c, s, r) with [c s; -s c] [f; g] = [r; 0], c >= 0 for f != 0, r = sign(f) sqrt(f^2+g^2)
/// (dlartg, LAPACK 3.10+ definition).
pub fn lartg(f: f64, g: f64) -> (f64, f64, f64) {
    if g == 0.0 {
        return (1.0, 0.0, f);
    }
    if f == 0.0 {
        return (0.0, 1.0f64.copysign(g), g.abs());
    }
    // scaled by a power of 2 to max in [1, 2) first, as dlartg 3.10 scales by u outside
    // [sqrt(safmin), sqrt(safmax/2)]: hypot of subnormal numbers rounds to the subnormal grid and c, s would
    // lose orthogonality (c^2 + s^2 != 1)
    let e = crate::types::exponent(f.abs().max(g.abs()));
    let (f1, g1) = (crate::types::ldexp(f, -e), crate::types::ldexp(g, -e));
    let r1 = f1.hypot(g1).copysign(f1);
    let c = (f1 / r1).abs();
    let s = g1 / r1;
    (c, s, crate::types::ldexp(r1, e))
}

/// Rotates two strided vectors: x_k := c x_k + s y_k, y_k := c y_k - s x_k for k in 0..len
/// (positions start_x + k*inc, start_y + k*inc in `a`).
#[inline]
pub fn rot(a: &mut [f64], start_x: usize, start_y: usize, inc: usize, len: usize, c: f64, s: f64) {
    for k in 0..len {
        let (ix, iy) = (start_x + k * inc, start_y + k * inc);
        let (x, y) = (a[ix], a[iy]);
        a[ix] = c * x + s * y;
        a[iy] = c * y - s * x;
    }
}



/// The compact-WY factor T (k x k upper triangular, column-major ldt = k) of H_0 H_1 ... H_{k-1} =
/// I - V T V^T, V m x k (ldv) unit lower trapezoidal with explicit ones and zeros (dlarft, forward,
/// columnwise).
pub fn larft(m: usize, k: usize, v: &[f64], ldv: usize, tau: &[f64], t: &mut [f64]) {
    for i in 0..k {
        let ti = tau[i];
        for r in 0..k {
            t[r + i * k] = 0.0;
        }
        if ti == 0.0 {
            continue;
        }
        // t[0..i, i] = -tau_i V[:, 0..i]^T v_i
        for c in 0..i {
            let mut s = 0.0;
            for r in i..m {
                s += v[r + c * ldv] * v[r + i * ldv];
            }
            t[c + i * k] = -ti * s;
        }
        // t[0..i, i] = T[0..i, 0..i] t[0..i, i] (upper triangular product, in place top-down)
        for r in 0..i {
            let mut s = 0.0;
            for c in r..i {
                s += t[r + c * k] * t[c + i * k];
            }
            t[r + i * k] = s;
        }
        t[i + i * k] = ti;
    }
}

/// C := (I - V T V^T)^T C (trans) or (I - V T V^T) C, C m x n (ldc), V m x k (ldv), T k x k: dlarfb (left,
/// forward, columnwise) through GEMM.
#[allow(clippy::too_many_arguments)]
pub fn larfb_left(trans: bool, m: usize, n: usize, k: usize, v: &[f64], ldv: usize, t: &[f64], c: &mut [f64], ldc: usize) {
    if m == 0 || n == 0 || k == 0 {
        return;
    }
    // W = V^T C (k x n)
    let mut w = vec![0.0; k * n];
    crate::blas::gemm(true, false, k, n, m, 1.0, v, ldv, c, ldc, 0.0, &mut w, k);
    // W = op(T) W, op(T) = T^T when trans, T otherwise
    let mut col = vec![0.0; k];
    for j in 0..n {
        let wj = &mut w[j * k..j * k + k];
        if trans {
            for r in 0..k {
                let mut s = 0.0;
                for q in 0..=r {
                    s += t[q + r * k] * wj[q];
                }
                col[r] = s;
            }
        } else {
            for r in 0..k {
                let mut s = 0.0;
                for q in r..k {
                    s += t[r + q * k] * wj[q];
                }
                col[r] = s;
            }
        }
        wj.copy_from_slice(&col);
    }
    // C -= V W
    crate::blas::gemm(false, false, m, n, k, -1.0, v, ldv, &w, k, 1.0, c, ldc);
}
