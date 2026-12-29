//! What the shared code needs of f64 and C64: arithmetic, plane rotations, square matrix products.

use crate::blas;
use crate::c64::C64;
use crate::types::{exponent, ldexp, Cancel, QzError};
use core::ops::{Add, Mul, Neg, Sub};

pub(crate) trait Scalar: Copy + PartialEq + core::fmt::Debug + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + 'static {
    const ZERO: Self;
    const ONE: Self;
    /// the type of real pencils: a nonzero imaginary part of alpha marks a pair
    const REAL: bool;
    fn conj(self) -> Self;
    /// self * s
    fn scale(self, s: f64) -> Self;
    /// self / s
    fn unscale(self, s: f64) -> Self;
    /// |self|
    fn modulus(self) -> f64;
    /// max(|re|, |im|)
    fn largest(self) -> f64;
    /// self * 2^e
    fn shift(self, e: i32) -> Self;
    fn finite(self) -> bool;
    fn c(self) -> C64;
    fn re(x: f64) -> Self;
    /// self / |self| for self != 0
    fn phase(self) -> Self;
    /// (c, s, r) with [c s; -conj(s) c] [f; g] = [r; 0], c real and >= 0
    fn rotation(f: Self, g: Self) -> (f64, Self, Self);
    /// op(A) op(B) for n x n matrices; `ha`, `hb`: take the conjugate transpose. `cancel` is polled all along
    fn product(n: usize, ha: bool, a: &[Self], hb: bool, b: &[Self], cancel: Cancel) -> Result<Vec<Self>, QzError>;
    /// A X for n x n A and complex n x k X
    fn times_c(n: usize, a: &[Self], x: &[C64], cancel: Cancel) -> Result<Vec<C64>, QzError>;
    /// one step of the QZ iteration on the window first..=last; `e`: the exponents of its norms in H and T
    fn step(p: &mut crate::pencil::Pencil<Self>, first: usize, last: usize, lo: usize, hi: usize, iter: usize, e: (i32, i32)) -> crate::qz::Step;
    /// exchanges two diagonal blocks, one of them at least 2 x 2 (only real pencils have such blocks)
    fn swap_blocks(p: &mut crate::pencil::Pencil<Self>, j: usize, n1: usize, n2: usize) -> bool;
}

impl Scalar for f64 {
    const ZERO: f64 = 0.0;
    const ONE: f64 = 1.0;
    const REAL: bool = true;
    #[inline]
    fn conj(self) -> f64 {
        self
    }
    #[inline]
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    #[inline]
    fn unscale(self, s: f64) -> f64 {
        self / s
    }
    #[inline]
    fn modulus(self) -> f64 {
        self.abs()
    }
    #[inline]
    fn largest(self) -> f64 {
        self.abs()
    }
    #[inline]
    fn shift(self, e: i32) -> f64 {
        ldexp(self, e)
    }
    #[inline]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline]
    fn c(self) -> C64 {
        C64::new(self, 0.0)
    }
    #[inline]
    fn re(x: f64) -> f64 {
        x
    }
    #[inline]
    fn phase(self) -> f64 {
        1f64.copysign(self)
    }
    /// copied from la.eig-dense, src/house.rs `lartg` (dlartg's definition, LAPACK 3.10)
    fn rotation(f: f64, g: f64) -> (f64, f64, f64) {
        if g == 0.0 {
            return (1.0, 0.0, f);
        }
        if f == 0.0 {
            return (0.0, 1f64.copysign(g), g.abs());
        }
        // scaled by a power of 2 first: hypot of subnormal numbers rounds to the subnormal grid and c, s
        // would lose orthogonality
        let e = exponent(f.abs().max(g.abs()));
        let (f1, g1) = (ldexp(f, -e), ldexp(g, -e));
        let r1 = f1.hypot(g1).copysign(f1);
        ((f1 / r1).abs(), g1 / r1, ldexp(r1, e))
    }
    fn product(n: usize, ha: bool, a: &[f64], hb: bool, b: &[f64], cancel: Cancel) -> Result<Vec<f64>, QzError> {
        let mut c = vec![0.0; n * n];
        add(ha, hb, n, n, 1.0, a, b, 0.0, &mut c, cancel)?;
        Ok(c)
    }
    fn times_c(n: usize, a: &[f64], x: &[C64], cancel: Cancel) -> Result<Vec<C64>, QzError> {
        let k = if n == 0 { 0 } else { x.len() / n };
        let (xr, xi) = split(x);
        let (mut r, mut i) = (vec![0.0; n * k], vec![0.0; n * k]);
        add(false, false, n, k, 1.0, a, &xr, 0.0, &mut r, cancel)?;
        add(false, false, n, k, 1.0, a, &xi, 0.0, &mut i, cancel)?;
        Ok(join(&r, &i))
    }
    fn step(p: &mut crate::pencil::Pencil<f64>, first: usize, last: usize, lo: usize, hi: usize, iter: usize, e: (i32, i32)) -> crate::qz::Step {
        crate::real::step(p, first, last, lo, hi, iter, e)
    }
    fn swap_blocks(p: &mut crate::pencil::Pencil<f64>, j: usize, n1: usize, n2: usize) -> bool {
        crate::reorder::swap_real_blocks(p, j, n1, n2)
    }
}

/// `blas::slabs`, a cancellation as an error.
#[allow(clippy::too_many_arguments)]
fn add(ta: bool, tb: bool, n: usize, k: usize, alpha: f64, a: &[f64], b: &[f64], beta: f64, c: &mut [f64], cancel: Cancel) -> Result<(), QzError> {
    if blas::slabs(ta, tb, n, k, alpha, a, b, beta, c, cancel) { Ok(()) } else { Err(QzError::Cancelled) }
}

fn split(x: &[C64]) -> (Vec<f64>, Vec<f64>) {
    (x.iter().map(|z| z.re).collect(), x.iter().map(|z| z.im).collect())
}
fn join(r: &[f64], i: &[f64]) -> Vec<C64> {
    r.iter().zip(i).map(|(&a, &b)| C64::new(a, b)).collect()
}

impl Scalar for C64 {
    const ZERO: C64 = C64::ZERO;
    const ONE: C64 = C64::ONE;
    const REAL: bool = false;
    #[inline]
    fn conj(self) -> C64 {
        C64::conj(self)
    }
    #[inline]
    fn scale(self, s: f64) -> C64 {
        C64::scale(self, s)
    }
    #[inline]
    fn unscale(self, s: f64) -> C64 {
        C64::unscale(self, s)
    }
    #[inline]
    fn modulus(self) -> f64 {
        self.abs()
    }
    #[inline]
    fn largest(self) -> f64 {
        self.re.abs().max(self.im.abs())
    }
    #[inline]
    fn shift(self, e: i32) -> C64 {
        C64::new(ldexp(self.re, e), ldexp(self.im, e))
    }
    #[inline]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline]
    fn c(self) -> C64 {
        self
    }
    #[inline]
    fn re(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline]
    fn phase(self) -> C64 {
        self.unit()
    }
    /// c = |f| / h, s = (f/|f|) conj(g) / h, r = (f/|f|) h with h = sqrt(|f|^2 + |g|^2) (zlartg's definition)
    fn rotation(f: C64, g: C64) -> (f64, C64, C64) {
        if g == C64::ZERO {
            return (1.0, C64::ZERO, f);
        }
        if f == C64::ZERO {
            let e = exponent(g.largest());
            let g1 = g.shift(-e);
            let d = g1.abs();
            return (0.0, g1.conj().unscale(d), C64::new(ldexp(d, e), 0.0));
        }
        let e = exponent(f.largest().max(g.largest()));
        let (f1, g1) = (f.shift(-e), g.shift(-e));
        if f1 == C64::ZERO {
            // f vanishes beside g
            let d = g1.abs();
            let u = f.unit();
            return (0.0, u * g1.conj().unscale(d), u.scale(ldexp(d, e)));
        }
        let (fa, ga) = (f1.abs(), g1.abs());
        let h = fa.hypot(ga);
        let u = f1.unit();
        (fa / h, (u * g1.conj()).unscale(h), u.scale(ldexp(h, e)))
    }
    fn product(n: usize, ha: bool, a: &[C64], hb: bool, b: &[C64], cancel: Cancel) -> Result<Vec<C64>, QzError> {
        // four real products of the real and imaginary parts; a conjugate transpose is a transpose with the
        // sign of the imaginary part changed
        let (ar, ai) = split(a);
        let (br, bi) = split(b);
        let sa = if ha { -1.0 } else { 1.0 };
        let sb = if hb { -1.0 } else { 1.0 };
        let (mut r, mut i) = (vec![0.0; n * n], vec![0.0; n * n]);
        add(ha, hb, n, n, 1.0, &ar, &br, 0.0, &mut r, cancel)?;
        add(ha, hb, n, n, -sa * sb, &ai, &bi, 1.0, &mut r, cancel)?;
        add(ha, hb, n, n, sb, &ar, &bi, 0.0, &mut i, cancel)?;
        add(ha, hb, n, n, sa, &ai, &br, 1.0, &mut i, cancel)?;
        Ok(join(&r, &i))
    }
    fn times_c(n: usize, a: &[C64], x: &[C64], cancel: Cancel) -> Result<Vec<C64>, QzError> {
        let k = if n == 0 { 0 } else { x.len() / n };
        let (ar, ai) = split(a);
        let (xr, xi) = split(x);
        let (mut r, mut i) = (vec![0.0; n * k], vec![0.0; n * k]);
        add(false, false, n, k, 1.0, &ar, &xr, 0.0, &mut r, cancel)?;
        add(false, false, n, k, -1.0, &ai, &xi, 1.0, &mut r, cancel)?;
        add(false, false, n, k, 1.0, &ar, &xi, 0.0, &mut i, cancel)?;
        add(false, false, n, k, 1.0, &ai, &xr, 1.0, &mut i, cancel)?;
        Ok(join(&r, &i))
    }
    fn step(p: &mut crate::pencil::Pencil<C64>, first: usize, last: usize, lo: usize, hi: usize, iter: usize, e: (i32, i32)) -> crate::qz::Step {
        crate::cplx::step(p, first, last, lo, hi, iter, e)
    }
    fn swap_blocks(_: &mut crate::pencil::Pencil<C64>, _: usize, _: usize, _: usize) -> bool {
        false
    }
}

/// The Frobenius norm, scaled by a power of 2 so that it neither overflows nor underflows.
pub(crate) fn norm<F: Scalar>(x: &[F]) -> f64 {
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.largest()));
    if m == 0.0 || !m.is_finite() {
        return if x.iter().all(|v| v.finite()) { m } else { f64::NAN };
    }
    let e = exponent(m);
    let mut s = 0.0;
    if e.abs() < 400 {
        // (terms below 2^-1074 are lost beside a sum above 2^-800)
        for v in x {
            let z = v.c();
            s += z.re * z.re + z.im * z.im;
        }
        return s.sqrt();
    }
    for v in x {
        let z = v.shift(-e).c();
        s += z.re * z.re + z.im * z.im;
    }
    ldexp(s.sqrt(), e)
}

#[cfg(test)]
mod tests {
    #[test]
    fn norms_of_any_size() {
        for e in [-1060, -1000, -520, -399, 0, 399, 520, 1000, 1020] {
            let u = crate::scalar::ldexp(1.0, e);
            let d = super::norm(&[3.0 * u, 0.0, -4.0 * u]);
            assert_eq!(d, 5.0 * u, "2^{e}");
        }
        assert!(super::norm(&[1.0, f64::NAN]).is_nan());
        assert!(super::norm(&[1.0, f64::INFINITY]).is_nan());
    }
}
