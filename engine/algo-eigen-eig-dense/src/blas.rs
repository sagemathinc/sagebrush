//! Level-3 kernel: C := alpha op(A) op(B) + beta C on column-major slices. Large products go to engine/nd's
//! blocked GEMM (`Kernel::gemm_update`, C := C - A B); small ones are done by plain loops here.
//! Also a few level-1/2 helpers shared by the real routines.

use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// Below this many multiply-adds the loops here are used (packing would cost more than it saves).
const SMALL: usize = 48 * 48 * 48;

/// C[m x n] := alpha op(A) op(B) + beta C. op(A) is m x k: A is m x k (lda) when !ta, k x m when ta.
/// op(B) is k x n: B is k x n (ldb) when !tb, n x k when tb. Slices must hold the views (callers guarantee
/// it; out-of-range views make this return without writing, never panic).
#[allow(clippy::too_many_arguments)]
pub fn gemm(
    ta: bool,
    tb: bool,
    m: usize,
    n: usize,
    k: usize,
    alpha: f64,
    a: &[f64],
    lda: usize,
    b: &[f64],
    ldb: usize,
    beta: f64,
    c: &mut [f64],
    ldc: usize,
) {
    if m == 0 || n == 0 {
        return;
    }
    // view checks (no panics on bad views)
    let (ar, ac) = if ta { (k, m) } else { (m, k) };
    let (br, bc) = if tb { (n, k) } else { (k, n) };
    if !fits(a.len(), ar, ac, lda) || !fits(b.len(), br, bc, ldb) || !fits(c.len(), m, n, ldc) {
        return;
    }
    if beta != 1.0 {
        for j in 0..n {
            let col = &mut c[j * ldc..j * ldc + m];
            if beta == 0.0 {
                col.iter_mut().for_each(|x| *x = 0.0);
            } else {
                col.iter_mut().for_each(|x| *x *= beta);
            }
        }
    }
    if k == 0 || alpha == 0.0 {
        return;
    }
    let work = m.saturating_mul(n).saturating_mul(k);
    if work >= SMALL && m >= 8 && n >= 8 && k >= 4 && big(ta, tb, m, n, k, alpha, a, lda, b, ldb, c, ldc) {
        return;
    }
    // small: loops (column-major friendly orders)
    match (ta, tb) {
        (false, false) => {
            for j in 0..n {
                for p in 0..k {
                    let s = alpha * b[p + j * ldb];
                    if s != 0.0 {
                        let ac = &a[p * lda..p * lda + m];
                        let cc = &mut c[j * ldc..j * ldc + m];
                        for (x, &y) in cc.iter_mut().zip(ac) {
                            *x += s * y;
                        }
                    }
                }
            }
        }
        (true, false) => {
            for j in 0..n {
                let bc = &b[j * ldb..j * ldb + k];
                for i in 0..m {
                    let ac = &a[i * lda..i * lda + k];
                    let s: f64 = ac.iter().zip(bc).map(|(x, y)| x * y).sum();
                    c[i + j * ldc] += alpha * s;
                }
            }
        }
        (false, true) => {
            for j in 0..n {
                for p in 0..k {
                    let s = alpha * b[j + p * ldb];
                    if s != 0.0 {
                        let ac = &a[p * lda..p * lda + m];
                        let cc = &mut c[j * ldc..j * ldc + m];
                        for (x, &y) in cc.iter_mut().zip(ac) {
                            *x += s * y;
                        }
                    }
                }
            }
        }
        (true, true) => {
            for j in 0..n {
                for i in 0..m {
                    let mut s = 0.0;
                    for p in 0..k {
                        s += a[p + i * lda] * b[j + p * ldb];
                    }
                    c[i + j * ldc] += alpha * s;
                }
            }
        }
    }
}

fn fits(len: usize, rows: usize, cols: usize, ld: usize) -> bool {
    if rows == 0 || cols == 0 {
        return true;
    }
    ld >= rows && (cols - 1).checked_mul(ld).and_then(|x| x.checked_add(rows)).is_some_and(|s| s <= len)
}

/// The engine path: pack -alpha op(A) and op(B) contiguous, then C -= A' B'.
#[allow(clippy::too_many_arguments)]
fn big(ta: bool, tb: bool, m: usize, n: usize, k: usize, alpha: f64, a: &[f64], lda: usize, b: &[f64], ldb: usize, c: &mut [f64], ldc: usize) -> bool {
    let mut ap = vec![0.0; m * k];
    let na = -alpha;
    if ta {
        for p in 0..k {
            for i in 0..m {
                ap[i + p * m] = na * a[p + i * lda];
            }
        }
    } else {
        for p in 0..k {
            let src = &a[p * lda..p * lda + m];
            for (d, &s) in ap[p * m..p * m + m].iter_mut().zip(src) {
                *d = na * s;
            }
        }
    }
    let bp_owned;
    let (bdata, bld): (&[f64], usize) = if tb {
        let mut bp = vec![0.0; k * n];
        for j in 0..n {
            for p in 0..k {
                bp[p + j * k] = b[j + p * ldb];
            }
        }
        bp_owned = bp;
        (&bp_owned, k)
    } else {
        (b, ldb)
    };
    let (Some(am), Some(bm)) = (Mat::new(&ap, m, k, m), Mat::new(bdata, k, n, bld)) else { return false };
    let span = (n - 1) * ldc + m;
    // the engine's packing scratch (about 1.2 MB) is kept per thread instead of allocated per call
    SCRATCH.with(|cell| match cell.try_borrow_mut() {
        Ok(mut s) => {
            if s.len() < scratch_len() {
                s.resize(scratch_len(), 0.0);
            }
            Kernel::selected().gemm_update(&am, &bm, &mut c[..span], ldc, &mut s)
        }
        Err(_) => Kernel::selected().gemm_update(&am, &bm, &mut c[..span], ldc, &mut vec![0.0; scratch_len()]),
    })
}

std::thread_local! {
    static SCRATCH: core::cell::RefCell<Vec<f64>> = const { core::cell::RefCell::new(Vec::new()) };
}


/// The 2-norm of x, scaled against overflow and underflow: the scale/ssq loop of the reference BLAS dnrm2.f
/// (LAPACK 3.7.1; Hammarling's algorithm), see PROVENANCE.md.
pub fn nrm2(x: &[f64]) -> f64 {
    let mut scale = 0.0f64;
    let mut ssq = 1.0f64;
    for &v in x {
        if v != 0.0 {
            let a = v.abs();
            if scale < a {
                ssq = 1.0 + ssq * (scale / a) * (scale / a);
                scale = a;
            } else {
                ssq += (a / scale) * (a / scale);
            }
        }
    }
    scale * ssq.sqrt()
}

/// sqrt(x^2 + y^2) without undue overflow (dlapy2)
#[inline]
pub fn lapy2(x: f64, y: f64) -> f64 {
    x.hypot(y)
}

/// Machine constants (dlamch): eps = 2^-53 relative unit roundoff ("E"), ulp = 2^-52 ("P"), safmin = 2^-1022.
pub const EPS: f64 = f64::EPSILON * 0.5;
pub const ULP: f64 = f64::EPSILON;
pub const SAFMIN: f64 = f64::MIN_POSITIVE;
