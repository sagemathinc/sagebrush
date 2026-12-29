//! Level-3 kernel: C := alpha op(A) op(B) + beta C on column-major slices. Large products go to engine/nd's
//! blocked GEMM (`Kernel::gemm_update`, C := C - A B); small ones are done by plain loops here.
//! Copied from la.eig-dense, src/blas.rs.

use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// Below this many multiply-adds the loops here are used (packing would cost more than it saves).
const SMALL: usize = 48 * 48 * 48;

/// About the multiply-adds between two polls of `cancel`: some 20 ms of WebAssembly without SIMD.
const SLAB: usize = 1 << 25;

/// C[n x k] := alpha op(A) op(B) + beta C, op(A) n x n, op(B) n x k, all with leading dimension n, in slabs of columns with a poll of
/// `cancel` before each. False: cancelled.
#[allow(clippy::too_many_arguments)]
pub fn slabs(ta: bool, tb: bool, n: usize, k: usize, alpha: f64, a: &[f64], b: &[f64], beta: f64, c: &mut [f64], cancel: &dyn Fn() -> bool) -> bool {
    // (a multiple of both kernels' numbers of columns, 4 and 6: the slabs change no rounding)
    let width = (SLAB / n.saturating_mul(n).max(1) / 24 * 24).max(24);
    let mut j = 0;
    while j < k {
        if cancel() {
            return false;
        }
        let w = width.min(k - j);
        let from = if tb { j } else { j * n };
        gemm(ta, tb, n, w, n, alpha, a, n, &b[from..], n, beta, &mut c[j * n..(j + w) * n], n);
        j += w;
    }
    true
}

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

/// Gives back what this thread keeps between calls (`SCRATCH`): a WebAssembly instance that waits for its next call holds
/// nothing then, which is what the host's count of its memory takes for granted.
pub fn release() {
    SCRATCH.with(|cell| {
        if let Ok(mut s) = cell.try_borrow_mut() {
            *s = Vec::new();
        }
    });
}

std::thread_local! {
    static SCRATCH: core::cell::RefCell<Vec<f64>> = const { core::cell::RefCell::new(Vec::new()) };
}
