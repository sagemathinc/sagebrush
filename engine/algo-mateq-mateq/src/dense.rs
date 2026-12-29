//! Small dense layer: C := C - A B (the engine's GEMM for large blocks), products with conjugate transposes,
//! norms, power-of-2 scaling, and LU with partial pivoting.

use crate::types::{poll, Error, Scalar};
use eig_dense::{Cancel, C64};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// Unit roundoff.
pub const U: f64 = f64::EPSILON * 0.5;

std::thread_local! {
    static SCRATCH: core::cell::RefCell<Vec<f64>> = const { core::cell::RefCell::new(Vec::new()) };
}

/// m n k in 64 bits: with a 32-bit usize it would overflow for orders above 1625.
pub fn work(m: usize, n: usize, k: usize) -> u64 {
    m as u64 * n as u64 * k as u64
}

fn fits(len: usize, rows: usize, cols: usize, ld: usize) -> bool {
    rows == 0 || cols == 0 || (ld >= rows && len >= (cols - 1) * ld + rows)
}

fn plain_sub_mul<T: Scalar>(m: usize, n: usize, k: usize, a: &[T], lda: usize, b: &[T], ldb: usize, c: &mut [T], ldc: usize) {
    for j in 0..n {
        let cj = &mut c[j * ldc..j * ldc + m];
        for p in 0..k {
            let s = b[p + j * ldb];
            if s != T::default() {
                for (x, &y) in cj.iter_mut().zip(&a[p * lda..p * lda + m]) {
                    *x = *x - y * s;
                }
            }
        }
    }
}

/// C := C - A B, real.
#[allow(clippy::too_many_arguments)]
pub fn dsub_mul(m: usize, n: usize, k: usize, a: &[f64], lda: usize, b: &[f64], ldb: usize, c: &mut [f64], ldc: usize) {
    if m == 0 || n == 0 || k == 0 || !fits(a.len(), m, k, lda) || !fits(b.len(), k, n, ldb) || !fits(c.len(), m, n, ldc) {
        debug_assert!(m == 0 || n == 0 || k == 0);
        return;
    }
    if work(m, n, k) >= 32 * 32 * 32 && m >= 8 && n >= 4 {
        if let (Some(av), Some(bv)) = (Mat::new(a, m, k, lda), Mat::new(b, k, n, ldb)) {
            let span = (n - 1) * ldc + m;
            let done = SCRATCH.with(|cell| match cell.try_borrow_mut() {
                Ok(mut s) => {
                    if s.len() < scratch_len() {
                        s.resize(scratch_len(), 0.0);
                    }
                    Kernel::selected().gemm_update(&av, &bv, &mut c[..span], ldc, &mut s)
                }
                Err(_) => false,
            });
            if done {
                return;
            }
        }
    }
    plain_sub_mul(m, n, k, a, lda, b, ldb, c, ldc);
}

/// C := C - A B, complex: four real products on split parts when the blocks are large.
#[allow(clippy::too_many_arguments)]
pub fn zsub_mul(m: usize, n: usize, k: usize, a: &[C64], lda: usize, b: &[C64], ldb: usize, c: &mut [C64], ldc: usize) {
    if m == 0 || n == 0 || k == 0 || !fits(a.len(), m, k, lda) || !fits(b.len(), k, n, ldb) || !fits(c.len(), m, n, ldc) {
        debug_assert!(m == 0 || n == 0 || k == 0);
        return;
    }
    if work(m, n, k) < 24 * 24 * 24 {
        return plain_sub_mul(m, n, k, a, lda, b, ldb, c, ldc);
    }
    let split = |x: &[C64], r: usize, cols: usize, ld: usize| -> (Vec<f64>, Vec<f64>) {
        let (mut re, mut im) = (Vec::with_capacity(r * cols), Vec::with_capacity(r * cols));
        for j in 0..cols {
            for z in &x[j * ld..j * ld + r] {
                re.push(z.re);
                im.push(z.im);
            }
        }
        (re, im)
    };
    let (ar, ai) = split(a, m, k, lda);
    let (br, bi) = split(b, k, n, ldb);
    let (mut cr, mut ci) = split(c, m, n, ldc);
    dsub_mul(m, n, k, &ar, m, &br, k, &mut cr, m);
    dsub_mul(m, n, k, &ar, m, &bi, k, &mut ci, m);
    dsub_mul(m, n, k, &ai, m, &br, k, &mut ci, m);
    let nai: Vec<f64> = ai.iter().map(|x| -x).collect();
    dsub_mul(m, n, k, &nai, m, &bi, k, &mut cr, m);
    for j in 0..n {
        for i in 0..m {
            c[i + j * ldc] = C64 { re: cr[i + j * m], im: ci[i + j * m] };
        }
    }
}

/// A^H (n x m) of an m x n matrix.
pub fn ct<T: Scalar>(a: &[T], m: usize, n: usize) -> Vec<T> {
    let mut b = vec![T::default(); m * n];
    for j in 0..n {
        for i in 0..m {
            b[j + i * n] = a[i + j * m].conj();
        }
    }
    b
}

/// The multiplications of real numbers between two polls of the cancel check in a product.
const CHUNK: usize = 1 << 24;
/// Products smaller than this don't poll.
pub const SMALL: usize = 1 << 14;

/// C := C - A B as `Scalar::sub_mul`, in groups of columns, with the cancel check before each.
#[allow(clippy::too_many_arguments)]
pub fn sub_mul<T: Scalar>(m: usize, n: usize, k: usize, a: &[T], lda: usize, b: &[T], ldb: usize, c: &mut [T], ldc: usize, cancel: Cancel) -> Result<(), Error> {
    if m == 0 || n == 0 || k == 0 {
        return Ok(());
    }
    if work(m, n, k) < SMALL as u64 {
        T::sub_mul(m, n, k, a, lda, b, ldb, c, ldc);
        return Ok(());
    }
    // (a complex multiplication is four)
    let real = if size_of::<T>() > 8 { 4 } else { 1 };
    let cols = (CHUNK as u64 / (real * work(m, 1, k))).max(8) as usize;
    for j in (0..n).step_by(cols) {
        poll(cancel)?;
        T::sub_mul(m, cols.min(n - j), k, a, lda, &b[j * ldb..], ldb, &mut c[j * ldc..], ldc);
    }
    Ok(())
}

/// A B, with A m x k and B k x n.
pub fn mul<T: Scalar>(a: &[T], b: &[T], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Vec<T>, Error> {
    let mut c = vec![T::default(); m * n];
    sub_mul(m, n, k, a, m.max(1), b, k.max(1), &mut c, m.max(1), cancel)?;
    c.iter_mut().for_each(|x| *x = -*x);
    Ok(c)
}

/// A^H B, with A k x m and B k x n.
pub fn ctmul<T: Scalar>(a: &[T], b: &[T], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Vec<T>, Error> {
    mul(&ct(a, k, m), b, m, k, n, cancel)
}

pub fn add<T: Scalar>(a: &[T], b: &[T]) -> Vec<T> {
    a.iter().zip(b).map(|(&x, &y)| x + y).collect()
}
pub fn sub<T: Scalar>(a: &[T], b: &[T]) -> Vec<T> {
    a.iter().zip(b).map(|(&x, &y)| x - y).collect()
}

pub fn identity<T: Scalar>(n: usize) -> Vec<T> {
    let mut a = vec![T::default(); n * n];
    for i in 0..n {
        a[i + i * n] = T::real(1.0);
    }
    a
}

/// J A J, conjugate-transposed: entry (i, j) is conj(a[n-1-j, n-1-i]). An upper (quasi-)triangular A gives an
/// upper (quasi-)triangular result.
pub fn flip_ct<T: Scalar>(a: &[T], n: usize) -> Vec<T> {
    let mut b = vec![T::default(); n * n];
    for j in 0..n {
        for i in 0..n {
            b[i + j * n] = a[(n - 1 - j) + (n - 1 - i) * n].conj();
        }
    }
    b
}

/// Reverses the order of the columns of an m-row matrix.
pub fn flip_cols<T: Scalar>(a: &mut [T], m: usize) {
    if m == 0 {
        return;
    }
    let n = a.len() / m;
    for j in 0..n / 2 {
        let (x, y) = a.split_at_mut((n - 1 - j) * m);
        x[j * m..j * m + m].swap_with_slice(&mut y[..m]);
    }
}

/// Reverses the order of the rows of an m-row matrix.
pub fn flip_rows<T: Scalar>(a: &mut [T], m: usize) {
    if m > 0 {
        a.chunks_exact_mut(m).for_each(|c| c.reverse());
    }
}

/// Replaces A by its Hermitian part (halves are added, so nothing overflows): exactly Hermitian afterwards.
pub fn hermitize<T: Scalar>(a: &mut [T], n: usize) {
    for j in 0..n {
        for i in 0..j {
            let v = a[i + j * n].scale(0.5) + a[j + i * n].conj().scale(0.5);
            a[i + j * n] = v;
            a[j + i * n] = v.conj();
        }
        a[j + j * n] = T::real(a[j + j * n].re());
    }
}

pub fn is_hermitian<T: Scalar>(a: &[T], n: usize) -> bool {
    (0..n).all(|j| (0..=j).all(|i| a[i + j * n] == a[j + i * n].conj()))
}

/// The largest |re| or |im|; NaN is reported as infinity.
pub fn max_abs<T: Scalar>(a: &[T]) -> f64 {
    a.iter().fold(0.0f64, |m, x| {
        let b = x.big();
        // (big() of a complex number with one NaN part may hide it: test the sum too)
        if b.is_nan() || !(x.abs() >= 0.0) {
            f64::INFINITY
        } else {
            m.max(b)
        }
    })
}

pub fn all_finite<T: Scalar>(a: &[T]) -> bool {
    a.iter().all(|x| x.abs() >= 0.0 && x.big() < f64::INFINITY)
}

/// The Frobenius norm, scaled against overflow and underflow.
pub fn fro<T: Scalar>(a: &[T]) -> f64 {
    let m = max_abs(a);
    if m == 0.0 || m == f64::INFINITY {
        return m;
    }
    let e = exponent(m);
    let s = a.iter().fold(0.0, |s, x| {
        let y = ldexp_t(*x, -e).abs();
        s + y * y
    });
    ldexp(s.sqrt(), e)
}

/// The largest column sum of moduli.
pub fn norm1<T: Scalar>(a: &[T], m: usize) -> f64 {
    if m == 0 {
        return 0.0;
    }
    a.chunks_exact(m).fold(0.0, |s, c| f64::max(s, c.iter().map(|x| x.abs()).sum()))
}

/// floor(log2 |x|) for finite nonzero x; 0 for 0.
pub fn exponent(x: f64) -> i32 {
    if x == 0.0 || !x.is_finite() {
        return 0;
    }
    let f = |y: f64| ((y.abs().to_bits() >> 52) & 0x7ff) as i32 - 1023;
    if x.abs() < f64::MIN_POSITIVE {
        f(x * 2f64.powi(60)) - 60
    } else {
        f(x)
    }
}

/// x 2^e without a premature overflow or underflow of the factor.
pub fn ldexp(mut x: f64, mut e: i32) -> f64 {
    while e > 1000 && x != 0.0 && x.is_finite() {
        x *= 2f64.powi(1000);
        e -= 1000;
    }
    while e < -900 && x != 0.0 {
        x *= 2f64.powi(-900);
        e += 900;
    }
    x * 2f64.powi(e.clamp(-900, 1000))
}

pub fn ldexp_t<T: Scalar>(x: T, e: i32) -> T {
    if (-900..=1000).contains(&e) {
        x.scale(2f64.powi(e))
    } else if e > 0 {
        ldexp_t(x.scale(2f64.powi(1000)), (e - 1000).min(3000))
    } else {
        ldexp_t(x.scale(2f64.powi(-900)), (e + 900).max(-3000))
    }
}

pub fn scaled<T: Scalar>(a: &[T], e: i32) -> Vec<T> {
    a.iter().map(|&x| ldexp_t(x, e)).collect()
}

/// a[i, j] 2^(r[i] + c[j]) (exact unless an entry leaves the normal range).
pub fn scale_rc<T: Scalar>(a: &[T], m: usize, r: &[i32], c: &[i32]) -> Vec<T> {
    let mut b = a.to_vec();
    if m > 0 {
        for (col, &cj) in b.chunks_exact_mut(m).zip(c) {
            for (x, &ri) in col.iter_mut().zip(r) {
                *x = ldexp_t(*x, ri + cj);
            }
        }
    }
    b
}

/// The smallest positive number.
pub const TINY: f64 = f64::from_bits(1);
/// 2^-1060, the error allowed for a number that was rounded to a subnormal one: far above what is lost (2^-1074), so
/// that products of the bound with ordinary numbers do not underflow themselves.
pub const LOST: f64 = f64::from_bits(1 << 14);

/// `scale_rc`, and for each entry a bound of what was lost by underflow; None if nothing was.
pub fn scale_rc_loss<T: Scalar>(a: &[T], m: usize, r: &[i32], c: &[i32]) -> (Vec<T>, Option<Vec<f64>>) {
    let b = scale_rc(a, m, r, c);
    let minus = |v: &[i32]| v.iter().map(|x| -x).collect::<Vec<i32>>();
    let back = scale_rc(&b, m, &minus(r), &minus(c));
    let lost: Vec<f64> = a.iter().zip(&back).map(|(x, y)| if x == y { 0.0 } else { LOST }).collect();
    let any = lost.iter().any(|&x| x > 0.0);
    (b, any.then_some(lost))
}

/// LU factors with partial pivoting: P A = L U.
pub struct Lu<T> {
    n: usize,
    f: Vec<T>,
    piv: Vec<usize>,
    /// an exactly zero or non-finite pivot occurred
    pub singular: bool,
}

const NB: usize = 32;

impl<T: Scalar> Lu<T> {
    /// Right-looking, in blocks of 32 columns. Adapted from dgetrf.f and dgetf2.f, LAPACK 3.12.0.
    pub fn new(mut f: Vec<T>, n: usize, cancel: Cancel) -> Result<Lu<T>, Error> {
        let mut piv = vec![0; n];
        let mut singular = false;
        let mut k0 = 0;
        while k0 < n {
            poll(cancel)?;
            let k1 = (k0 + NB).min(n);
            for k in k0..k1 {
                let mut p = k;
                let mut best = f[k + k * n].abs();
                for i in k + 1..n {
                    let v = f[i + k * n].abs();
                    if v > best {
                        best = v;
                        p = i;
                    }
                }
                piv[k] = p;
                if p != k {
                    for j in 0..n {
                        f.swap(k + j * n, p + j * n);
                    }
                }
                let d = f[k + k * n];
                if !(best > 0.0 && best < f64::INFINITY) {
                    singular = true;
                    continue;
                }
                for i in k + 1..n {
                    f[i + k * n] = f[i + k * n].div(d);
                }
                for j in k + 1..k1 {
                    let (left, right) = f.split_at_mut(j * n);
                    let s = right[k];
                    if s != T::default() {
                        for (x, &l) in right[k + 1..n].iter_mut().zip(&left[k * n + k + 1..k * n + n]) {
                            *x = *x - l * s;
                        }
                    }
                }
            }
            if k1 < n {
                let (left, right) = f.split_at_mut(k1 * n);
                for col in right.chunks_exact_mut(n) {
                    for k in k0..k1 {
                        let s = col[k];
                        if s != T::default() {
                            for i in k + 1..k1 {
                                col[i] = col[i] - left[i + k * n] * s;
                            }
                        }
                    }
                }
                let kb = k1 - k0;
                let mut top = vec![T::default(); kb * (n - k1)];
                for (t, col) in top.chunks_exact_mut(kb).zip(right.chunks_exact(n)) {
                    t.copy_from_slice(&col[k0..k1]);
                }
                sub_mul(n - k1, n - k1, kb, &left[k0 * n + k1..], n, &top, kb, &mut right[k1..], n, cancel)?;
            }
            k0 = k1;
        }
        Ok(Lu { n, f, piv, singular })
    }

    /// A^-1 B for an n x r matrix B. Adapted from dgetrs.f, LAPACK 3.12.0.
    pub fn solve(&self, b: &[T], r: usize, cancel: Cancel) -> Result<Vec<T>, Error> {
        let n = self.n;
        let mut x = b.to_vec();
        if n == 0 || r == 0 {
            return Ok(x);
        }
        for col in x.chunks_exact_mut(n) {
            for (k, &p) in self.piv.iter().enumerate() {
                col.swap(k, p);
            }
        }
        let grab = |x: &[T], k0: usize, k1: usize| -> Vec<T> {
            let mut t = Vec::with_capacity((k1 - k0) * r);
            x.chunks_exact(n).for_each(|c| t.extend_from_slice(&c[k0..k1]));
            t
        };
        let mut k0 = 0;
        while k0 < n {
            let k1 = (k0 + NB).min(n);
            for col in x.chunks_exact_mut(n) {
                for k in k0..k1 {
                    let s = col[k];
                    if s != T::default() {
                        for i in k + 1..k1 {
                            col[i] = col[i] - self.f[i + k * n] * s;
                        }
                    }
                }
            }
            if k1 < n {
                let t = grab(&x, k0, k1);
                sub_mul(n - k1, r, k1 - k0, &self.f[k0 * n + k1..], n, &t, k1 - k0, &mut x[k1..], n, cancel)?;
            }
            k0 = k1;
        }
        let mut k1 = n;
        while k1 > 0 {
            let k0 = (k1 - 1) / NB * NB;
            for col in x.chunks_exact_mut(n) {
                for k in (k0..k1).rev() {
                    col[k] = col[k].div(self.f[k + k * n]);
                    let s = col[k];
                    for i in k0..k {
                        col[i] = col[i] - self.f[i + k * n] * s;
                    }
                }
            }
            if k0 > 0 {
                let t = grab(&x, k0, k1);
                sub_mul(k0, r, k1 - k0, &self.f[k0 * n..], n, &t, k1 - k0, &mut x, n, cancel)?;
            }
            k1 = k0;
        }
        Ok(x)
    }
}

/// The inverse and the reciprocal condition number in the 1-norm; None when A is singular to working
/// precision (rcond < 2^-52, or a pivot is 0). `Err(Overflow)` if the inverse is not representable.
pub fn inverse<T: Scalar>(a: &[T], n: usize, cancel: Cancel) -> Result<Option<(Vec<T>, f64)>, Error> {
    if n == 0 {
        return Ok(Some((Vec::new(), 1.0)));
    }
    let e = exponent(max_abs(a));
    let a = scaled(a, -e);
    let lu = Lu::new(a.clone(), n, cancel)?;
    if lu.singular {
        return Ok(None);
    }
    let x = lu.solve(&identity(n), n, cancel)?;
    let rc = 1.0 / norm1(&a, n) / norm1(&x, n);
    if !(rc >= f64::EPSILON && all_finite(&x)) {
        return Ok(None);
    }
    let x = scaled(&x, -e);
    if all_finite(&x) { Ok(Some((x, rc))) } else { Err(Error::Overflow) }
}

/// The spectral norm of a Hermitian matrix.
pub fn herm_norm<T: Scalar>(a: &[T], n: usize, cancel: Cancel) -> Result<f64, Error> {
    let w = T::herm_eigs(a, n, cancel)?;
    Ok(w.first().map_or(0.0, |x| x.abs()).max(w.last().map_or(0.0, |x| x.abs())))
}

/// The Cholesky factor L (lower, A = L L^H) of a Hermitian matrix; None if a pivot is not positive.
/// Adapted from dpotf2.f, LAPACK 3.12.0.
pub fn cholesky<T: Scalar>(a: &[T], n: usize, cancel: Cancel) -> Result<Option<Vec<T>>, Error> {
    let mut l = a.to_vec();
    for j in 0..n {
        // (a column takes j (n - j) multiplications)
        if j % 32 == 0 || work(j, n - j, 1) >= SMALL as u64 {
            poll(cancel)?;
        }
        let (left, right) = l.split_at_mut(j * n);
        let col = &mut right[..n];
        for k in 0..j {
            let s = left[j + k * n].conj();
            if s != T::default() {
                for (x, &y) in col[j..].iter_mut().zip(&left[k * n + j..k * n + n]) {
                    *x = *x - y * s;
                }
            }
        }
        let d = col[j].re();
        if !(d > 0.0 && d < f64::INFINITY) {
            return Ok(None);
        }
        let r = d.sqrt();
        col[..j].iter_mut().for_each(|x| *x = T::default());
        col[j] = T::real(r);
        col[j + 1..].iter_mut().for_each(|x| *x = x.scale(1.0 / r));
    }
    Ok(Some(l))
}

#[cfg(test)]
mod tests {
    /// (with a 32-bit usize the plain products are 0 here, and no poll was made)
    #[test]
    fn work_is_counted_in_64_bits() {
        assert_eq!(super::work(4096, 4096, 4096), 1u64 << 36);
        assert_eq!(super::work(2048, 1024, 2048), 1u64 << 32);
    }
    /// one poll before each group of columns of a product of 2^14 multiplications or more; the cancel is passed on
    #[test]
    fn products_poll() {
        let polls = |n: usize| {
            let count = std::cell::Cell::new(0);
            let tick = || {
                count.set(count.get() + 1);
                false
            };
            let a = super::identity::<f64>(n);
            assert_eq!(super::mul(&a, &a, n, n, n, &tick).unwrap(), a);
            count.get()
        };
        assert_eq!((polls(25), polls(26)), (0, 1));
        let a = super::identity::<f64>(64);
        assert_eq!(super::mul(&a, &a, 64, 64, 64, &|| true), Err(crate::types::Error::Cancelled));
    }
}
