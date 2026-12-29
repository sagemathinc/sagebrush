//! The two number types, powers of two, and the matrix product everything large goes through.
use crate::reorder::{poll, Error};
use eig_dense::{Cancel, C64};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};
use std::fmt::Debug;
use std::ops::{Add, Mul, Neg, Sub};

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for eig_dense::C64 {}
}

/// What the elimination and the reflections of small blocks need of a number.
pub trait Num: Copy + Debug + Default + PartialEq + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> {
    fn of(x: f64) -> Self;
    fn conj(self) -> Self;
    fn over(self, d: Self) -> Self;
    /// The modulus.
    fn size(self) -> f64;
    /// The square root of a real number >= 0.
    fn root(self) -> Self;
    /// The real part as a double.
    fn round(self) -> f64;
    /// This number times 2^e.
    fn scaled(self, e: i32) -> Self;
}
impl Num for f64 {
    #[inline]
    fn of(x: f64) -> f64 {
        x
    }
    #[inline]
    fn conj(self) -> f64 {
        self
    }
    #[inline]
    fn over(self, d: f64) -> f64 {
        self / d
    }
    #[inline]
    fn size(self) -> f64 {
        self.abs()
    }
    fn root(self) -> f64 {
        self.sqrt()
    }
    fn round(self) -> f64 {
        self
    }
    fn scaled(self, e: i32) -> f64 {
        shift(self, e)
    }
}
impl Num for C64 {
    #[inline]
    fn of(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline]
    fn conj(self) -> C64 {
        C64::conj(self)
    }
    #[inline]
    fn over(self, d: C64) -> C64 {
        self.div(d)
    }
    #[inline]
    fn size(self) -> f64 {
        self.abs()
    }
    fn root(self) -> C64 {
        self.sqrt()
    }
    fn round(self) -> f64 {
        self.re
    }
    fn scaled(self, e: i32) -> C64 {
        shift(self, e)
    }
}

/// f64 (real quasi-triangular Schur forms) or [`C64`] (complex triangular ones).
pub trait Scalar: Num + sealed::Sealed + 'static {
    const COMPLEX: bool;
    fn new(re: f64, im: f64) -> Self;
    fn parts(self) -> (f64, f64);
}
impl Scalar for f64 {
    const COMPLEX: bool = false;
    #[inline]
    fn new(re: f64, _: f64) -> f64 {
        re
    }
    #[inline]
    fn parts(self) -> (f64, f64) {
        (self, 0.0)
    }
}
impl Scalar for C64 {
    const COMPLEX: bool = true;
    #[inline]
    fn new(re: f64, im: f64) -> C64 {
        C64::new(re, im)
    }
    #[inline]
    fn parts(self) -> (f64, f64) {
        (self.re, self.im)
    }
}

#[inline]
pub(crate) fn times<T: Scalar>(x: T, s: f64) -> T {
    let (a, b) = x.parts();
    T::new(a * s, b * s)
}
pub(crate) fn finite<T: Scalar>(a: &[T]) -> bool {
    a.iter().all(|x| x.parts().0.is_finite() && x.parts().1.is_finite())
}
/// The largest |re| or |im| of finite numbers.
pub(crate) fn largest<T: Scalar>(a: &[T]) -> f64 {
    a.iter().fold(0.0, |m: f64, x| m.max(x.parts().0.abs()).max(x.parts().1.abs()))
}

/// floor(log2 |x|) for finite x other than 0, and 0 for 0.
pub(crate) fn exponent(x: f64) -> i32 {
    let field = |x: f64| ((x.to_bits() >> 52) & 0x7ff) as i32;
    match field(x) {
        _ if x == 0.0 => 0,
        0 => field(x * 18014398509481984.0) - 1023 - 54,
        e => e - 1023,
    }
}
/// 2^e for -1022 <= e <= 1023.
pub(crate) fn pow2(e: i32) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}
/// x 2^e, rounded once: a large step first when growing, the small one last when shrinking.
pub(crate) fn shift<T: Scalar>(x: T, mut e: i32) -> T {
    let mut x = x;
    while e > 1000 {
        x = times(x, pow2(1000));
        e -= 1000;
    }
    if e < -1000 {
        // Exact down to the normal range, and what is left there in one step.
        let part = |v: f64| {
            let down = exponent(v) + e;
            if v == 0.0 || down < -1100 {
                return v * 0.0;
            }
            let first = (-1000 - exponent(v)).clamp(-1000, 0).max(e);
            let mut v = v * pow2(first);
            let mut rest = e - first;
            while rest < -1000 {
                v *= pow2(-1000);
                rest += 1000;
            }
            v * pow2(rest)
        };
        let (a, b) = x.parts();
        return T::new(part(a), part(b));
    }
    times(x, pow2(e))
}
pub(crate) fn shifted<T: Scalar>(a: &[T], e: i32) -> Vec<T> {
    a.iter().map(|x| if e == 0 { *x } else { shift(*x, e) }).collect()
}

/// The Frobenius norm of numbers of moderate size (squares neither overflow nor all vanish).
pub(crate) fn frobenius<T: Scalar>(a: &[T]) -> f64 {
    // in blocks, so that the rounding errors of long sums of like terms don't add up
    a.chunks(256).map(|a| a.iter().map(|x| x.parts().0 * x.parts().0 + x.parts().1 * x.parts().1).sum::<f64>()).sum::<f64>().sqrt()
}

/// Where a factor of a product lies in its array: every `ld`-th entry starts a column; `adj` takes A^H.
#[derive(Clone, Copy)]
pub(crate) struct View<'a, T> {
    pub a: &'a [T],
    pub ld: usize,
    pub adj: bool,
}
impl<T: Scalar> View<'_, T> {
    #[inline]
    fn at(&self, i: usize, j: usize) -> T {
        if self.adj { self.a[j + i * self.ld].conj() } else { self.a[i + j * self.ld] }
    }
    /// Rows r0.. and columns c0.. of the (possibly adjoint) factor, m x k, times s, into two real arrays.
    fn pack(&self, r0: usize, c0: usize, m: usize, k: usize, s: f64, re: &mut Vec<f64>, im: &mut Vec<f64>) {
        re.clear();
        im.clear();
        for j in 0..k {
            re.extend((0..m).map(|i| s * self.at(r0 + i, c0 + j).parts().0));
            if T::COMPLEX {
                im.extend((0..m).map(|i| s * self.at(r0 + i, c0 + j).parts().1));
            }
        }
    }
}
pub(crate) fn plain<T>(a: &[T], ld: usize) -> View<'_, T> {
    View { a, ld, adj: false }
}
pub(crate) fn adjoint<T>(a: &[T], ld: usize) -> View<'_, T> {
    View { a, ld, adj: true }
}

const BLOCK: usize = 256;

/// Whether a product goes by the definition. (n^2 k is above 2^32 from n = 4096 on, which a 32-bit usize doesn't hold.)
fn small(m: usize, n: usize, k: usize) -> bool {
    m.saturating_mul(n).saturating_mul(k) < 4096 || m < 8 || n < 4
}

/// C := C + s A B for the m x n matrix C, s = 1 or -1, and k columns of A. Small products by the definition, large ones
/// by the engine's real product, block by block; `cancel` is asked before each block (256 columns of A and of C).
#[allow(clippy::too_many_arguments)]
pub(crate) fn add_product<T: Scalar>(m: usize, n: usize, k: usize, s: f64, a: View<T>, b: View<T>, c: &mut [T], ldc: usize, cancel: Cancel) -> Result<(), Error> {
    if m == 0 || n == 0 || k == 0 {
        return Ok(());
    }
    if small(m, n, k) {
        for j in 0..n {
            let c = &mut c[j * ldc..j * ldc + m];
            for p in 0..k {
                let f = times(b.at(p, j), s);
                if a.adj {
                    c.iter_mut().enumerate().for_each(|(i, c)| *c = *c + a.at(i, p) * f);
                } else {
                    c.iter_mut().zip(&a.a[p * a.ld..]).for_each(|(c, a)| *c = *c + *a * f);
                }
            }
        }
        return Ok(());
    }
    // the engine's work space (over 1 MB) is kept per thread
    SCRATCH.with(|x| match x.try_borrow_mut() {
        Ok(mut x) => {
            x.resize(scratch_len(), 0.0);
            large_product(m, n, k, s, a, b, c, ldc, cancel, &mut x)
        }
        Err(_) => large_product(m, n, k, s, a, b, c, ldc, cancel, &mut vec![0.0; scratch_len()]),
    })
}
std::thread_local! {
    static SCRATCH: core::cell::RefCell<Vec<f64>> = const { core::cell::RefCell::new(Vec::new()) };
}
#[allow(clippy::too_many_arguments)]
fn large_product<T: Scalar>(m: usize, n: usize, k: usize, s: f64, a: View<T>, b: View<T>, c: &mut [T], ldc: usize, cancel: Cancel, scratch: &mut [f64]) -> Result<(), Error> {
    let kernel = Kernel::selected();
    let [mut ar, mut ai, mut br, mut bi, mut cr, mut ci]: [Vec<f64>; 6] = Default::default();
    for p0 in (0..k).step_by(BLOCK) {
        let kb = BLOCK.min(k - p0);
        a.pack(0, p0, m, kb, -s, &mut ar, &mut ai);
        for j0 in (0..n).step_by(BLOCK) {
            let nb = BLOCK.min(n - j0);
            poll(cancel)?;
            b.pack(p0, j0, kb, nb, 1.0, &mut br, &mut bi);
            // the engine computes C := C - A B
            let mut sub = |a: &[f64], b: &[f64], c: &mut [f64]| {
                if let (Some(a), Some(b)) = (Mat::new(a, m, kb, m), Mat::new(b, kb, nb, kb)) {
                    kernel.gemm_update(&a, &b, c, m, scratch);
                }
            };
            cr.clear();
            cr.resize(m * nb, 0.0);
            sub(&ar, &br, &mut cr);
            if T::COMPLEX {
                ci.clear();
                ci.resize(m * nb, 0.0);
                sub(&ar, &bi, &mut ci);
                sub(&ai, &br, &mut ci);
                ai.iter_mut().for_each(|x| *x = -*x);
                sub(&ai, &bi, &mut cr);
                ai.iter_mut().for_each(|x| *x = -*x);
            }
            for j in 0..nb {
                for (i, c) in c[(j0 + j) * ldc..(j0 + j) * ldc + m].iter_mut().enumerate() {
                    *c = *c + T::new(cr[i + j * m], if T::COMPLEX { ci[i + j * m] } else { 0.0 });
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn powers() {
        for x in [1.0, 1.5, 3e-320, 5e-324, 1.7e308, -2.2e-308, 0.3] {
            let e = exponent(x);
            let y = shift(x, -e).abs();
            assert!((1.0..2.0).contains(&y), "{x} {e} {y}");
            assert_eq!(shift(shift(x, -e), e), x);
        }
        assert_eq!(exponent(0.0), 0);
        // one rounding on the way down: a little above 3.5 units goes to 4, 1.5 to the even 2, 0.6 to 1
        let x: f64 = 1.75 + f64::EPSILON;
        assert_eq!(shift(x, -1073), 4.0 * 5e-324);
        assert_eq!(shift(1.7e308f64, -2100), 0.0);
        assert_eq!(shift(1.5f64, -1074), 1e-323);
        assert_eq!(shift(1.25 * pow2(1000), -2074), 5e-324);
    }
    /// The product of the three sizes may be beyond usize: here it is 2^BITS.
    #[test]
    fn sizes_beyond_usize() {
        let b = usize::BITS as usize;
        assert!(!small(1 << (b - 2 * (b / 3)), 1 << (b / 3), 1 << (b / 3)));
        assert!(small(8, 8, 63) && !small(8, 8, 64) && small(7, 4096, 4096) && small(4096, 3, 4096));
    }
    #[test]
    fn products() {
        // integers: every way of computing the product is exact
        fn one<T: Scalar>() {
            for (m, n, k) in [(1, 1, 1), (3, 2, 5), (20, 30, 40), (70, 9, 300), (9, 300, 20), (40, 3, 50)] {
                for (aa, ba) in [(false, false), (true, false), (false, true), (true, true)] {
                    let mut x = 7u64;
                    let mut fill = |l: usize| -> Vec<T> {
                        (0..l)
                            .map(|_| {
                                x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                                T::new((x >> 60) as f64 - 7.0, ((x >> 50) & 15) as f64 - 8.0)
                            })
                            .collect()
                    };
                    let (lda, ldb) = (if aa { k } else { m } + 2, if ba { n } else { k } + 1);
                    let a = fill(lda * if aa { m } else { k });
                    let b = fill(ldb * if ba { k } else { n });
                    let c0 = fill((m + 3) * n);
                    let mut c = c0.clone();
                    let (va, vb) = (View { a: &a, ld: lda, adj: aa }, View { a: &b, ld: ldb, adj: ba });
                    add_product(m, n, k, -1.0, va, vb, &mut c, m + 3, &|| false).unwrap();
                    for j in 0..n {
                        for i in 0..m + 3 {
                            let mut want = c0[i + j * (m + 3)];
                            if i < m {
                                (0..k).for_each(|p| want = want - va.at(i, p) * vb.at(p, j));
                            }
                            assert_eq!(c[i + j * (m + 3)], want);
                        }
                    }
                }
            }
        }
        one::<f64>();
        one::<C64>();
    }
}
