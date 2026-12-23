//! WebAssembly SIMD kernels for sagebrush's numpy (src/runtime/numpy*.ts):
//! matmul and LU here, QR, the symmetric eigenproblem and the SVD in
//! eigen.rs (the general eigenproblem, LAPACK's dgeev, is a module of its
//! own, kernels/geev), the FFT (NumPy's pocketfft) in the crate kernels/pocketfft, glibc's exp and log
//! over arrays in libm.rs, correctly rounded sin and cos in crsin.rs, radix
//! sorts in sort.rs, numpy.random's generators in random.rs.
//!
//! Plain exported functions on row-major f64 matrices in this module's
//! linear memory; the TypeScript side copies operands in and results out.
//! Every kernel performs exactly the floating-point operations of the
//! JavaScript code it replaces, in the same order (two lanes at a time, no
//! fused multiply-add), so results are bit-for-bit the same with or without
//! WebAssembly.
#![no_std]

use core::arch::wasm32::*;

mod crsin;
mod eigen;
mod libm;
mod random;
mod simd;
mod sort;

pub(crate) use simd::{abs, axpy, axpy_neg, ld, rot, sqrt, st};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// JavaScript's Math.max of two numbers that are not -0
#[inline(always)]
pub(crate) fn jsmax(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}
/// V8's Math.hypot of two numbers (src/builtins/math.tq, whose Kahan sum
/// has no compensation to carry with two terms), as hypot() in the TS.
pub(crate) fn hypot(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        return if abs(a) == f64::INFINITY || abs(b) == f64::INFINITY { f64::INFINITY } else { f64::NAN };
    }
    let (a, b) = (abs(a), abs(b));
    let max = if a > b { a } else { b };
    if max == f64::INFINITY {
        return f64::INFINITY;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (x, y) = (a / max, b / max);
    sqrt(x * x + y * y) * max
}

/// numpy.fft's transforms: kernels/pocketfft (NumPy's pocketfft), whose pocketfft_rows says what the arguments are.
#[no_mangle]
pub unsafe extern "C" fn pocketfft_rows(
    kind: u32,
    single: u32,
    hdr: *const i32,
    tab: *const u8,
    data: *mut f64,
    out: *mut f64,
    rows: usize,
    fct: f64,
    fwd: u32,
    work: *mut u8,
    status: *mut u8,
) -> usize {
    sagebrush_kernels_pocketfft::pocketfft_rows(kind, single, hdr, tab, data, out, rows, fct, fwd, work, status)
}

/// The dot product of x[0..n] and y[0..n] with four partial sums (of the
/// terms i = 0, 1, 2, 3 mod 4), combined as (s0 + s2) + (s1 + s3), then the
/// n mod 4 last terms in order: dot4() in the TS.
#[inline(always)]
pub(crate) unsafe fn dot4(x: *const f64, y: *const f64, n: usize) -> f64 {
    let mut a0 = f64x2_splat(0.0);
    let mut a1 = f64x2_splat(0.0);
    let mut i = 0;
    while i + 4 <= n {
        a0 = f64x2_add(a0, f64x2_mul(ld(x.add(i)), ld(y.add(i))));
        a1 = f64x2_add(a1, f64x2_mul(ld(x.add(i + 2)), ld(y.add(i + 2))));
        i += 4;
    }
    let t = f64x2_add(a0, a1);
    let mut r = f64x2_extract_lane::<0>(t) + f64x2_extract_lane::<1>(t);
    while i < n {
        r += *x.add(i) * *y.add(i);
        i += 1;
    }
    r
}

/// dst (cols x rows) = the transpose of src (rows x cols), both row-major
#[no_mangle]
pub unsafe extern "C" fn transpose(src: *const f64, rows: usize, cols: usize, dst: *mut f64) {
    const B: usize = 32;
    let mut i0 = 0;
    while i0 < rows {
        let i1 = if i0 + B < rows { i0 + B } else { rows };
        let mut j0 = 0;
        while j0 < cols {
            let j1 = if j0 + B < cols { j0 + B } else { cols };
            for i in i0..i1 {
                for j in j0..j1 {
                    *dst.add(j * rows + i) = *src.add(i * cols + j);
                }
            }
            j0 = j1;
        }
        i0 = i1;
    }
}

/// LU with partial pivoting of the n x n matrix a, in place (L below the
/// diagonal with unit diagonal, U on and above), as sagebrush's JS lu().
/// piv[i] receives the original row of row i.  Returns the sign of the
/// permutation, 1 or -1, doubled when a pivot was exactly zero (singular).
#[no_mangle]
pub unsafe extern "C" fn dgetrf(a: *mut f64, n: usize, piv: *mut i32) -> i32 {
    for i in 0..n {
        *piv.add(i) = i as i32;
    }
    let mut sign = 1i32;
    let mut singular = false;
    for k in 0..n {
        let mut p = k;
        let mut big = (*a.add(k * n + k)).abs();
        for i in k + 1..n {
            let v = (*a.add(i * n + k)).abs();
            if v > big {
                big = v;
                p = i;
            }
        }
        if p != k {
            for j in 0..n {
                let t = *a.add(k * n + j);
                *a.add(k * n + j) = *a.add(p * n + j);
                *a.add(p * n + j) = t;
            }
            let t = *piv.add(k);
            *piv.add(k) = *piv.add(p);
            *piv.add(p) = t;
            sign = -sign;
        }
        let d = *a.add(k * n + k);
        if d == 0.0 {
            singular = true;
            continue;
        }
        let rowk = a.add(k * n + k + 1);
        for i in k + 1..n {
            let f = *a.add(i * n + k) / d;
            *a.add(i * n + k) = f;
            if f == 0.0 {
                continue;
            }
            axpy_neg(a.add(i * n + k + 1), rowk, f, n - k - 1);
        }
    }
    if singular {
        2 * sign
    } else {
        sign
    }
}

/// Solve with the factors of dgetrf: x (n x m) holds B with rows already
/// permuted by piv; overwritten with the solution, as sagebrush's luSolve().
#[no_mangle]
pub unsafe extern "C" fn dgetrs(lu: *const f64, n: usize, x: *mut f64, m: usize) {
    for k in 0..n {
        for i in k + 1..n {
            let f = *lu.add(i * n + k);
            if f != 0.0 {
                axpy_neg(x.add(i * m), x.add(k * m), f, m);
            }
        }
    }
    for k in (0..n).rev() {
        let d = *lu.add(k * n + k);
        let row = x.add(k * m);
        for j in 0..m {
            *row.add(j) /= d;
        }
        for i in 0..k {
            let f = *lu.add(i * n + k);
            if f != 0.0 {
                axpy_neg(x.add(i * m), row, f, m);
            }
        }
    }
}
