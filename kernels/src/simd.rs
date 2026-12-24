//! Helpers of the kernels and the matrix product, shared with kernels/geev, a module of its own, which includes this file.

use core::arch::wasm32::*;

#[inline(always)]
pub(crate) unsafe fn ld(p: *const f64) -> v128 {
    v128_load(p as *const v128)
}

#[inline(always)]
pub(crate) unsafe fn st(p: *mut f64, v: v128) {
    v128_store(p as *mut v128, v)
}

#[inline(always)]
pub(crate) fn abs(x: f64) -> f64 {
    f64::from_bits(x.to_bits() & !(1u64 << 63))
}

#[inline(always)]
pub(crate) fn sqrt(x: f64) -> f64 {
    f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(x)))
}

/// y[0..len] += t * x[0..len]
#[inline(always)]
pub(crate) unsafe fn axpy(y: *mut f64, x: *const f64, t: f64, len: usize) {
    let tv = f64x2_splat(t);
    let mut i = 0;
    while i + 2 <= len {
        st(y.add(i), f64x2_add(ld(y.add(i)), f64x2_mul(tv, ld(x.add(i)))));
        i += 2;
    }
    if i < len {
        *y.add(i) += t * *x.add(i);
    }
}

/// y[0..len] -= f * x[0..len]
#[inline(always)]
pub(crate) unsafe fn axpy_neg(y: *mut f64, x: *const f64, f: f64, len: usize) {
    let fv = f64x2_splat(f);
    let mut t = 0;
    while t + 2 <= len {
        st(y.add(t), f64x2_sub(ld(y.add(t)), f64x2_mul(fv, ld(x.add(t)))));
        t += 2;
    }
    if t < len {
        *y.add(t) -= f * *x.add(t);
    }
}

/// x' = cs x + sn y, y' = -sn x + cs y
pub(crate) unsafe fn rot(x: *mut f64, y: *mut f64, len: usize, cs: f64, sn: f64) {
    let (c, s, ms) = (f64x2_splat(cs), f64x2_splat(sn), f64x2_splat(-sn));
    let mut i = 0;
    while i + 2 <= len {
        let (xv, yv) = (ld(x.add(i)), ld(y.add(i)));
        st(x.add(i), f64x2_add(f64x2_mul(c, xv), f64x2_mul(s, yv)));
        st(y.add(i), f64x2_add(f64x2_mul(ms, xv), f64x2_mul(c, yv)));
        i += 2;
    }
    if i < len {
        let (xv, yv) = (*x.add(i), *y.add(i));
        *x.add(i) = cs * xv + sn * yv;
        *y.add(i) = -sn * xv + cs * yv;
    }
}

/// C (m x n) = A (m x k) . B (k x n); `bp` is scratch of k * 4 doubles.
/// Each element of C sums its k products in order, starting from 0.
#[no_mangle]
pub unsafe extern "C" fn dgemm(a: *const f64, b: *const f64, c: *mut f64, m: usize, n: usize, k: usize, bp: *mut f64) {
    let mut j = 0;
    while j + 4 <= n {
        // pack the k x 4 panel of B contiguously
        for kk in 0..k {
            let src = b.add(kk * n + j);
            st(bp.add(4 * kk), ld(src));
            st(bp.add(4 * kk + 2), ld(src.add(2)));
        }
        let mut i = 0;
        while i + 4 <= m {
            let (mut c00, mut c01, mut c10, mut c11) = (f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0));
            let (mut c20, mut c21, mut c30, mut c31) = (f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0), f64x2_splat(0.0));
            let (r0, r1, r2, r3) = (a.add(i * k), a.add((i + 1) * k), a.add((i + 2) * k), a.add((i + 3) * k));
            for kk in 0..k {
                let b0 = ld(bp.add(4 * kk));
                let b1 = ld(bp.add(4 * kk + 2));
                let a0 = f64x2_splat(*r0.add(kk));
                let a1 = f64x2_splat(*r1.add(kk));
                let a2 = f64x2_splat(*r2.add(kk));
                let a3 = f64x2_splat(*r3.add(kk));
                c00 = f64x2_add(c00, f64x2_mul(a0, b0));
                c01 = f64x2_add(c01, f64x2_mul(a0, b1));
                c10 = f64x2_add(c10, f64x2_mul(a1, b0));
                c11 = f64x2_add(c11, f64x2_mul(a1, b1));
                c20 = f64x2_add(c20, f64x2_mul(a2, b0));
                c21 = f64x2_add(c21, f64x2_mul(a2, b1));
                c30 = f64x2_add(c30, f64x2_mul(a3, b0));
                c31 = f64x2_add(c31, f64x2_mul(a3, b1));
            }
            st(c.add(i * n + j), c00);
            st(c.add(i * n + j + 2), c01);
            st(c.add((i + 1) * n + j), c10);
            st(c.add((i + 1) * n + j + 2), c11);
            st(c.add((i + 2) * n + j), c20);
            st(c.add((i + 2) * n + j + 2), c21);
            st(c.add((i + 3) * n + j), c30);
            st(c.add((i + 3) * n + j + 2), c31);
            i += 4;
        }
        while i < m {
            let r = a.add(i * k);
            let (mut c0, mut c1) = (f64x2_splat(0.0), f64x2_splat(0.0));
            for kk in 0..k {
                let av = f64x2_splat(*r.add(kk));
                c0 = f64x2_add(c0, f64x2_mul(av, ld(bp.add(4 * kk))));
                c1 = f64x2_add(c1, f64x2_mul(av, ld(bp.add(4 * kk + 2))));
            }
            st(c.add(i * n + j), c0);
            st(c.add(i * n + j + 2), c1);
            i += 1;
        }
        j += 4;
    }
    // remaining columns, scalar
    while j < n {
        for i in 0..m {
            let mut s = 0.0;
            for kk in 0..k {
                s += *a.add(i * k + kk) * *b.add(kk * n + j);
            }
            *c.add(i * n + j) = s;
        }
        j += 1;
    }
}
