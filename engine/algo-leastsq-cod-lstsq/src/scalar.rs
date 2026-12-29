//! The two kinds of entries, real and complex, and their inner loops. The matrix product is engine/nd's
//! (its microkernel is the only code here compiled for AVX2); a complex product is one real product on
//! C = [Cr Ci], [Ar Ai] * [Br Bi; -Bi Br]. (Taken over from the pack la.svd-dense.)

use crate::types::{zeros, C64, LsError};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat as View};
use std::fmt::Debug;
use std::ops::{Add, Mul, Neg, Sub};

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::C64 {}
}

/// What a computation carries along: the product's kernel and scratch, and the cancel check.
pub struct Ctx<'a> {
    kern: Kernel,
    scratch: Vec<f64>,
    ta: Vec<f64>,
    tb: Vec<f64>,
    tc: Vec<f64>,
    cancel: &'a dyn Fn() -> bool,
}

impl<'a> Ctx<'a> {
    pub(crate) fn new(cancel: &'a dyn Fn() -> bool) -> Ctx<'a> {
        Ctx { kern: Kernel::selected(), scratch: Vec::new(), ta: Vec::new(), tb: Vec::new(), tc: Vec::new(), cancel }
    }
    /// [`ask`]
    pub(crate) fn ask(&self, j: usize, len: usize) -> Result<(), LsError> {
        ask(self.cancel, j, len)
    }
    /// Asks after a part of a step that took `work` operations, if that is many.
    pub(crate) fn after(&self, work: usize) -> Result<(), LsError> {
        if work >= 1 << 22 {
            self.check()?;
        }
        Ok(())
    }
    pub(crate) fn check(&self) -> Result<(), LsError> {
        if (self.cancel)() {
            Err(LsError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Asks the cancel check before column j of a pass over columns of `len` entries: about every 2^22 entries, and at the first column.
pub(crate) fn ask(cancel: &dyn Fn() -> bool, j: usize, len: usize) -> Result<(), LsError> {
    let len = len.max(1);
    if (j.wrapping_mul(len) & ((1 << 22) - 1)) < len && cancel() {
        return Err(LsError::Cancelled);
    }
    Ok(())
}

/// An entry: f64 or [`C64`] (sealed).
pub trait Scalar: sealed::Sealed + Copy + Default + Debug + PartialEq + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + 'static {
    const ONE: Self;
    const COMPLEX: bool;
    fn from_re(x: f64) -> Self;
    /// re + im i (a real entry drops im)
    fn from_parts(re: f64, im: f64) -> Self;
    fn re(self) -> f64;
    fn im(self) -> f64;
    fn conj(self) -> Self;
    /// times a real number
    fn scale(self, r: f64) -> Self;
    /// 1 / self, for any self whose parts are finite
    fn recip(self) -> Self;
    #[doc(hidden)]
    fn dot4(a: [&[Self]; 4], v: &[Self]) -> [Self; 4];
    #[doc(hidden)]
    fn axpy4(y: &mut [Self], a: [&[Self]; 4], c: [Self; 4]);
    /// C := A * B, or C := C - A * B; A is m x k, B is k x n
    #[doc(hidden)]
    #[allow(clippy::too_many_arguments)]
    fn gemm(cx: &mut Ctx, sub: bool, m: usize, n: usize, k: usize, a: &[Self], lda: usize, b: &[Self], ldb: usize, c: &mut [Self], ldc: usize) -> Result<(), LsError>;
}

/// Is x 2^ex > y 2^ey, for finite x, y >= 0? Exact, whatever the exponents.
pub(crate) fn greater(x: f64, ex: i32, y: f64, ey: i32) -> bool {
    if x == 0.0 || y == 0.0 {
        return x > y;
    }
    let (a, b) = (exponent(x), exponent(y));
    (a + ex, ldexp(x, -a)) > (b + ey, ldexp(y, -b))
}

/// The larger of the two parts' absolute values.
#[inline(always)]
pub(crate) fn amax1<T: Scalar>(x: T) -> f64 {
    let (a, b) = (x.re().abs(), x.im().abs());
    if a > b {
        a
    } else {
        b
    }
}
#[inline(always)]
pub(crate) fn sq<T: Scalar>(x: T) -> f64 {
    if T::COMPLEX {
        x.re() * x.re() + x.im() * x.im()
    } else {
        x.re() * x.re()
    }
}

/// Sums along a column are pairwise sums of blocks of so many terms, each block in running sums: equal terms, as in a constant column, all round the same way,
/// and the error of one running sum grows like the number of rows. (A multiple of 8.)
const BLOCK: usize = 256;
/// Where to halve n > BLOCK terms: after a whole number of blocks, so that ceil(n / BLOCK) blocks are at most ceil(log2 of that) additions deep.
#[inline]
fn half(n: usize) -> usize {
    n.div_ceil(BLOCK) / 2 * BLOCK
}

/// conj(a) . v. With n terms, d = ceil(log2(ceil(n / 256))) and u = 2^-53 the error is, to first order in u, at most (68 + d) u |a|^T |v| for real entries; for complex ones
/// at most (130 + d) u times the sum of the products' sizes, for the real and the imaginary part each. (`dot4` and `cdot` too.)
#[inline]
pub(crate) fn dotc<T: Scalar>(a: &[T], v: &[T]) -> T {
    let n = v.len().min(a.len());
    let (a, v) = (&a[..n], &v[..n]);
    if n > BLOCK { dotc_long(a, v) } else { dot_block(a, v) }
}
// (out of line, here and below, so that a short sum costs what it did)
#[inline(never)]
fn dotc_long<T: Scalar>(a: &[T], v: &[T]) -> T {
    let h = half(v.len());
    dotc(&a[..h], &v[..h]) + dotc(&a[h..], &v[h..])
}
#[inline(never)]
fn dot_block<T: Scalar>(a: &[T], v: &[T]) -> T {
    let n = v.len().min(a.len());
    let (a, v) = (&a[..n], &v[..n]);
    let (mut ca, mut cv) = (a.chunks_exact(4), v.chunks_exact(4));
    let mut s = [T::default(); 4];
    for (x, y) in (&mut ca).zip(&mut cv) {
        for l in 0..4 {
            s[l] = s[l] + x[l].conj() * y[l];
        }
    }
    let mut t = (s[0] + s[1]) + (s[2] + s[3]);
    for (x, y) in ca.remainder().iter().zip(cv.remainder()) {
        t = t + x.conj() * *y;
    }
    t
}
/// y += c a
#[inline]
pub(crate) fn axpy<T: Scalar>(y: &mut [T], c: T, a: &[T]) {
    for (y, a) in y.iter_mut().zip(a) {
        *y = *y + *a * c;
    }
}

/// y += M c (M's columns of y's length, starting `off` into each column of leading dimension ld)
pub(crate) fn gemv_add<T: Scalar>(y: &mut [T], m: &[T], ld: usize, off: usize, c: &[T]) {
    let r = y.len();
    let col = |j: usize| &m[j * ld + off..j * ld + off + r];
    let mut j = 0;
    while j + 4 <= c.len() {
        T::axpy4(y, [col(j), col(j + 1), col(j + 2), col(j + 3)], [c[j], c[j + 1], c[j + 2], c[j + 3]]);
        j += 4;
    }
    while j < c.len() {
        axpy(y, c[j], col(j));
        j += 1;
    }
}
/// `gemv_h` for a t of any length, which asks the cancel check on the way (by whole groups of four columns, so the bits don't depend on it)
pub(crate) fn gemv_h_long<T: Scalar>(cx: &Ctx, t: &mut [T], m: &[T], ld: usize, off: usize, v: &[T]) -> Result<(), LsError> {
    let piece = ((1usize << 24) / v.len().max(16) / 4 * 4).max(4);
    for (i, t) in t.chunks_mut(piece).enumerate() {
        gemv_h(t, &m[i * piece * ld..], ld, off, v);
        cx.after(t.len() * v.len().max(4))?;
    }
    Ok(())
}
/// t = M^H v
pub(crate) fn gemv_h<T: Scalar>(t: &mut [T], m: &[T], ld: usize, off: usize, v: &[T]) {
    let r = v.len();
    let col = |j: usize| &m[j * ld + off..j * ld + off + r];
    let mut j = 0;
    while j + 4 <= t.len() {
        t[j..j + 4].copy_from_slice(&T::dot4([col(j), col(j + 1), col(j + 2), col(j + 3)], v));
        j += 4;
    }
    while j < t.len() {
        t[j] = dotc(col(j), v);
        j += 1;
    }
}

/// The sum of f(x_i): blocks of 64, up to 64 of them one after the other, more of them pairwise.
fn squares<T: Scalar>(x: &[T], f: &impl Fn(T) -> f64) -> f64 {
    if x.len() > 4096 {
        let h = x.len().div_ceil(4096) / 2 * 4096;
        return squares(&x[..h], f) + squares(&x[h..], f);
    }
    let mut t = 0.0;
    for b in x.chunks(64) {
        let mut s = [0.0f64; 8];
        let mut c = b.chunks_exact(8);
        for q in &mut c {
            for l in 0..8 {
                s[l] += f(q[l]);
            }
        }
        for (s, v) in s.iter_mut().zip(c.remainder()) {
            *s += f(*v);
        }
        t += ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]));
    }
    t
}
/// The 2-norm, with no overflow or underflow on the way: a plain sum of squares when that is safely inside the
/// range, else the sum scaled by a power of two.
pub(crate) fn nrm2<T: Scalar>(x: &[T]) -> f64 {
    let t = squares(x, &sq);
    // (the largest entry's search below would skip a NaN, and a column of them look like zero)
    if (t > 1e-270 && t < 1e300) || t.is_nan() {
        return t.sqrt();
    }
    let big = x.iter().fold(0.0f64, |a, v| a.max(amax1(*v)));
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    // (two factors, so that a subnormal maximum is brought up without an overflowing multiplier)
    let e = exponent(big);
    let u = squares(x, &|v| sq(scale2(v, -e))).sqrt();
    ldexp(u, e)
}

/// The binary exponent e of a positive finite x: 2^e <= x < 2^(e+1).
pub(crate) fn exponent(x: f64) -> i32 {
    let b = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if b == 0 {
        let y = x * 18014398509481984.0; // 2^54
        ((y.to_bits() >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        b - 1023
    }
}
fn pow2(e: i32) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}
/// x * 2^e, rounded once (the steps before the last are exact, or already at zero or infinity).
pub(crate) fn ldexp(x: f64, e: i32) -> f64 {
    let (mut x, mut e) = (x, e.clamp(-2200, 2200));
    if e < -1022 {
        // (go down in a way that only the last step can round: first bring x's own exponent into account)
        if x == 0.0 || !x.is_finite() {
            return x;
        }
        let ex = exponent(x.abs());
        // a first step that leaves a normal number
        let first = (-1022 - ex).max(e).min(0);
        x = mul_steps(x, first);
        e -= first;
        return x * if e >= -1022 { pow2(e) } else { 0.0 };
    }
    while e > 1023 {
        x *= pow2(1023);
        e -= 1023;
    }
    x * pow2(e)
}
fn mul_steps(mut x: f64, mut e: i32) -> f64 {
    while e < -1022 {
        x *= pow2(-1022);
        e += 1022;
    }
    x * pow2(e)
}
pub(crate) fn scale2<T: Scalar>(x: T, e: i32) -> T {
    if (-1022..=1023).contains(&e) {
        x.scale(pow2(e))
    } else {
        T::from_parts(ldexp(x.re(), e), ldexp(x.im(), e))
    }
}
fn grow(v: &mut Vec<f64>, n: usize) -> Result<(), LsError> {
    if v.len() < n {
        *v = Vec::new();
        *v = zeros(n)?;
    }
    Ok(())
}

/// How many columns of a product with m x k x (any) go between two cancel checks: about 2^28 operations' worth, at least
/// 96 (a whole number of the kernels' tiles, 4 and 6 columns, so the bits don't depend on it).
fn piece(m: usize, k: usize) -> usize {
    ((1usize << 27) / (m * k).max(1) / 96 * 96).max(96)
}

/// Products with more than so many terms an entry (64 of the engine's blocks of 256, whose sums it adds one after the other) are done in halves.
const LONG: usize = 1 << 14;
/// C := A * B for k > LONG: the sum of two products of half the length. Asks the cancel check itself: a half of up to 96 columns or 2^28 operations doesn't.
#[allow(clippy::too_many_arguments)]
fn halves<T: Scalar>(cx: &mut Ctx, m: usize, n: usize, k: usize, a: &[T], lda: usize, b: &[T], ldb: usize, c: &mut [T], ldc: usize) -> Result<(), LsError> {
    cx.check()?;
    let h = k.div_ceil(LONG) / 2 * LONG;
    T::gemm(cx, false, m, n, h, a, lda, b, ldb, c, ldc)?;
    let mut t = zeros::<T>(m * n)?;
    T::gemm(cx, false, m, n, k - h, &a[h * lda..], lda, &b[h..], ldb, &mut t, m)?;
    for (c, t) in c.chunks_mut(ldc).zip(t.chunks_exact(m)) {
        axpy(&mut c[..m], T::ONE, t);
    }
    Ok(())
}

/// A product small enough that packing it costs more than it saves.
#[inline]
fn small(m: usize, n: usize, k: usize) -> bool {
    m.saturating_mul(n).saturating_mul(k) <= 2000
}
/// The terms of a small product that are summed by themselves.
const GROUP: usize = 32;
/// Up to GROUP terms one after the other (for `sub` straight into C). More of them by groups of GROUP, each summed from 0, and the groups' sums one after the
/// other: k <= 2000 here, so at most 63 groups, and a term of a real product goes through at most 1 + 31 + 63 = 95 roundings, one of a complex product through 96.
#[allow(clippy::too_many_arguments)]
fn gemm_small<T: Scalar>(sub: bool, m: usize, n: usize, k: usize, a: &[T], lda: usize, b: &[T], ldb: usize, c: &mut [T], ldc: usize) {
    // (m n k <= 2000, so m is at most 2000 / (GROUP + 1) = 60 where it is needed)
    let mut t = [T::default(); 64];
    for j in 0..n {
        let cj = &mut c[j * ldc..j * ldc + m];
        if !sub {
            cj.fill(T::default());
        }
        for from in (0..k).step_by(GROUP) {
            let g = from..k.min(from + GROUP);
            if k <= GROUP {
                for p in g {
                    let x = b[p + j * ldb];
                    axpy(cj, if sub { -x } else { x }, &a[p * lda..p * lda + m]);
                }
            } else {
                let t = &mut t[..m];
                t.fill(T::default());
                g.for_each(|p| axpy(t, b[p + j * ldb], &a[p * lda..p * lda + m]));
                axpy(cj, if sub { -T::ONE } else { T::ONE }, t);
            }
        }
    }
}
#[allow(clippy::too_many_arguments)]
fn gemm_nd(kern: Kernel, scratch: &mut Vec<f64>, sub: bool, m: usize, n: usize, k: usize, a: &[f64], lda: usize, b: &[f64], ldb: usize, c: &mut [f64], ldc: usize) -> Result<(), LsError> {
    grow(scratch, scratch_len())?;
    let (av, bv) = match (View::new(a, m, k, lda), View::new(b, k, n, ldb)) {
        (Some(x), Some(y)) => (x, y),
        _ => return Err(LsError::Shape),
    };
    let ok = if sub { kern.gemm_update(&av, &bv, c, ldc, scratch) } else { kern.gemm_cols(&av, &bv, c, ldc, 0, n, scratch) };
    if ok {
        Ok(())
    } else {
        Err(LsError::Shape)
    }
}

impl Scalar for f64 {
    const ONE: f64 = 1.0;
    const COMPLEX: bool = false;
    #[inline(always)]
    fn from_re(x: f64) -> f64 {
        x
    }
    #[inline(always)]
    fn from_parts(re: f64, _im: f64) -> f64 {
        re
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self
    }
    #[inline(always)]
    fn im(self) -> f64 {
        0.0
    }
    #[inline(always)]
    fn conj(self) -> f64 {
        self
    }
    #[inline(always)]
    fn scale(self, r: f64) -> f64 {
        self * r
    }
    #[inline(always)]
    fn recip(self) -> f64 {
        1.0 / self
    }
    #[inline]
    fn dot4(a: [&[f64]; 4], v: &[f64]) -> [f64; 4] {
        let n = v.len();
        if n > BLOCK {
            return dot4_long(a, v);
        }
        let (a0, a1, a2, a3) = (&a[0][..n], &a[1][..n], &a[2][..n], &a[3][..n]);
        let mut s = [[0.0f64; 4]; 4];
        let h = n / 4 * 4;
        for ((((v, x0), x1), x2), x3) in v.chunks_exact(4).zip(a0.chunks_exact(4)).zip(a1.chunks_exact(4)).zip(a2.chunks_exact(4)).zip(a3.chunks_exact(4)) {
            for l in 0..4 {
                s[0][l] += x0[l] * v[l];
            }
            for l in 0..4 {
                s[1][l] += x1[l] * v[l];
            }
            for l in 0..4 {
                s[2][l] += x2[l] * v[l];
            }
            for l in 0..4 {
                s[3][l] += x3[l] * v[l];
            }
        }
        let mut o = [0.0; 4];
        for q in 0..4 {
            o[q] = (s[q][0] + s[q][1]) + (s[q][2] + s[q][3]);
            for i in h..n {
                o[q] += a[q][i] * v[i];
            }
        }
        o
    }
    #[inline]
    fn axpy4(y: &mut [f64], a: [&[f64]; 4], c: [f64; 4]) {
        let n = y.len();
        let (a0, a1, a2, a3) = (&a[0][..n], &a[1][..n], &a[2][..n], &a[3][..n]);
        for i in 0..n {
            y[i] = y[i] + a0[i] * c[0] + a1[i] * c[1] + a2[i] * c[2] + a3[i] * c[3];
        }
    }
    fn gemm(cx: &mut Ctx, sub: bool, m: usize, n: usize, k: usize, a: &[f64], lda: usize, b: &[f64], ldb: usize, c: &mut [f64], ldc: usize) -> Result<(), LsError> {
        if m == 0 || n == 0 {
            return Ok(());
        }
        if small(m, n, k) {
            gemm_small(sub, m, n, k, a, lda, b, ldb, c, ldc);
            return Ok(());
        }
        if k > LONG && !sub {
            return halves(cx, m, n, k, a, lda, b, ldb, c, ldc);
        }
        let p = piece(m, k);
        let mut j = 0;
        while j < n {
            if n > p {
                cx.check()?;
            }
            let h = p.min(n - j);
            gemm_nd(cx.kern, &mut cx.scratch, sub, m, h, k, a, lda, &b[j * ldb..], ldb, &mut c[j * ldc..], ldc)?;
            j += h;
        }
        Ok(())
    }
}

impl Scalar for C64 {
    const ONE: C64 = C64::new(1.0, 0.0);
    const COMPLEX: bool = true;
    #[inline(always)]
    fn from_re(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline(always)]
    fn from_parts(re: f64, im: f64) -> C64 {
        C64::new(re, im)
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self.re
    }
    #[inline(always)]
    fn im(self) -> f64 {
        self.im
    }
    #[inline(always)]
    fn conj(self) -> C64 {
        C64::new(self.re, -self.im)
    }
    #[inline(always)]
    fn scale(self, r: f64) -> C64 {
        C64::new(self.re * r, self.im * r)
    }
    #[inline]
    fn recip(self) -> C64 {
        // conj(z) / |z|^2 for z times a power of two that brings the larger part to [1, 2): no square overflows or
        // underflows, and only an answer out of the range comes back as infinity or 0
        let big = amax1(self);
        if big == 0.0 || !self.re.is_finite() || !self.im.is_finite() {
            return C64::new(1.0 / big, if big == 0.0 { 0.0 } else { f64::NAN });
        }
        let e = exponent(big);
        let z = scale2(self, -e);
        let d = z.re * z.re + z.im * z.im;
        scale2(C64::new(z.re / d, -z.im / d), -e)
    }
    #[inline]
    fn dot4(a: [&[C64]; 4], v: &[C64]) -> [C64; 4] {
        [cdot(a[0], v), cdot(a[1], v), cdot(a[2], v), cdot(a[3], v)]
    }
    #[inline]
    fn axpy4(y: &mut [C64], a: [&[C64]; 4], c: [C64; 4]) {
        let n = y.len();
        let (a0, a1, a2, a3) = (&a[0][..n], &a[1][..n], &a[2][..n], &a[3][..n]);
        for i in 0..n {
            let (mut re, mut im) = (y[i].re, y[i].im);
            re = re + a0[i].re * c[0].re - a0[i].im * c[0].im + a1[i].re * c[1].re - a1[i].im * c[1].im;
            im = im + a0[i].im * c[0].re + a0[i].re * c[0].im + a1[i].im * c[1].re + a1[i].re * c[1].im;
            re = re + a2[i].re * c[2].re - a2[i].im * c[2].im + a3[i].re * c[3].re - a3[i].im * c[3].im;
            im = im + a2[i].im * c[2].re + a2[i].re * c[2].im + a3[i].im * c[3].re + a3[i].re * c[3].im;
            y[i] = C64::new(re, im);
        }
    }
    fn gemm(cx: &mut Ctx, sub: bool, m: usize, n: usize, k: usize, a: &[C64], lda: usize, b: &[C64], ldb: usize, c: &mut [C64], ldc: usize) -> Result<(), LsError> {
        if m == 0 || n == 0 {
            return Ok(());
        }
        if small(m, n, k) {
            gemm_small(sub, m, n, k, a, lda, b, ldb, c, ldc);
            return Ok(());
        }
        if k > LONG && !sub {
            return halves(cx, m, n, k, a, lda, b, ldb, c, ldc);
        }
        // (in pieces, as the real product, and so that the copies stay small)
        let p = piece(2 * m, 2 * k);
        if n > p {
            let mut j = 0;
            while j < n {
                cx.check()?;
                let h = p.min(n - j);
                C64::gemm(cx, sub, m, h, k, a, lda, &b[j * ldb..], ldb, &mut c[j * ldc..], ldc)?;
                j += h;
            }
            return Ok(());
        }
        grow(&mut cx.ta, 2 * m * k)?;
        grow(&mut cx.tb, 4 * k * n)?;
        grow(&mut cx.tc, 2 * m * n)?;
        {
            let (re, im) = cx.ta.split_at_mut(m * k);
            for j in 0..k {
                for ((x, r), i) in a[j * lda..j * lda + m].iter().zip(&mut re[j * m..j * m + m]).zip(&mut im[j * m..j * m + m]) {
                    (*r, *i) = (x.re, x.im);
                }
            }
            // B's real form, 2k x 2n: [Br Bi; -Bi Br]
            let (l, r) = cx.tb.split_at_mut(2 * k * n);
            for j in 0..n {
                let (l0, l1) = l[2 * k * j..2 * k * (j + 1)].split_at_mut(k);
                let (r0, r1) = r[2 * k * j..2 * k * (j + 1)].split_at_mut(k);
                for (p, x) in b[j * ldb..j * ldb + k].iter().enumerate() {
                    l0[p] = x.re;
                    l1[p] = -x.im;
                    r0[p] = x.im;
                    r1[p] = x.re;
                }
            }
        }
        gemm_nd(cx.kern, &mut cx.scratch, false, m, 2 * n, 2 * k, &cx.ta, m, &cx.tb, 2 * k, &mut cx.tc, m)?;
        let (re, im) = cx.tc.split_at(m * n);
        for j in 0..n {
            for ((x, r), i) in c[j * ldc..j * ldc + m].iter_mut().zip(&re[j * m..j * m + m]).zip(&im[j * m..j * m + m]) {
                *x = if sub { C64::new(x.re - r, x.im - i) } else { C64::new(*r, *i) };
            }
        }
        Ok(())
    }
}

#[inline(never)]
fn dot4_long(a: [&[f64]; 4], v: &[f64]) -> [f64; 4] {
    let h = half(v.len());
    let (x, y) = (f64::dot4(a.map(|a| &a[..h]), &v[..h]), f64::dot4(a.map(|a| &a[h..]), &v[h..]));
    [x[0] + y[0], x[1] + y[1], x[2] + y[2], x[3] + y[3]]
}
#[inline(never)]
fn cdot_long(a: &[C64], v: &[C64]) -> C64 {
    let h = half(v.len());
    cdot(&a[..h], &v[..h]) + cdot(&a[h..], &v[h..])
}
/// conj(a) . v for complex vectors, in two pairs of lanes
#[inline]
fn cdot(a: &[C64], v: &[C64]) -> C64 {
    let n = v.len();
    if n > BLOCK {
        return cdot_long(a, v);
    }
    let a = &a[..n];
    let (mut p, mut q) = ([0.0f64; 4], [0.0f64; 4]);
    for (x, y) in a.chunks_exact(2).zip(v.chunks_exact(2)) {
        // p: ar vr, ai vi ; q: ar vi, ai vr
        p[0] += x[0].re * y[0].re;
        p[1] += x[0].im * y[0].im;
        p[2] += x[1].re * y[1].re;
        p[3] += x[1].im * y[1].im;
        q[0] += x[0].re * y[0].im;
        q[1] += x[0].im * y[0].re;
        q[2] += x[1].re * y[1].im;
        q[3] += x[1].im * y[1].re;
    }
    let mut t = C64::new((p[0] + p[2]) + (p[1] + p[3]), (q[0] + q[2]) - (q[1] + q[3]));
    if n % 2 == 1 {
        t = t + a[n - 1].conj() * v[n - 1];
    }
    t
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    /// Reciprocals, moduli and norms with parts from 1e-308 to 1.7e308: checked after scaling by powers of two.
    #[test]
    fn complex_numbers_at_the_ends_of_the_range() {
        let parts = [0.0, 1e-308, 3e-300, 1e-160, 1e-20, 1.0, 1e20, 1e160, 1e300, 1.2e308, 1.7e308];
        for (&a, &b) in parts.iter().flat_map(|a| parts.iter().map(move |b| (a, b))) {
            for z in [C64::new(a, b), C64::new(-a, b), C64::new(b, -a)] {
                if amax1(z) == 0.0 {
                    continue;
                }
                let e = exponent(amax1(z));
                let (y, r) = (scale2(z, -e), z.recip());
                let q = scale2(r, e);
                // z / z = 1, unless 1 / z is out of the range
                if r.re.is_finite() && r.im.is_finite() && amax1(r) > 1e-307 {
                    let one = y * q;
                    assert!((one.re - 1.0).abs() < 1e-15 && one.im.abs() < 1e-15, "{z:?} {r:?}");
                } else {
                    assert!(amax1(z) < 6e-309 || amax1(z) > 4e306, "{z:?} {r:?}");
                    assert!(!r.re.is_nan() && !r.im.is_nan() && amax1(r) > 0.0, "{z:?} {r:?}");
                }
                let n = nrm2(&[z, z]);
                let m = ldexp((2.0 * sq(y)).sqrt(), e);
                assert!(n == m || (n / m - 1.0).abs() < 1e-15, "{z:?} {n:e} {m:e}");
            }
        }
        assert_eq!(C64::new(1.2e308, 1.2e308).recip(), C64::new(0.5 / 1.2e308, -0.5 / 1.2e308));
        assert!(nrm2(&[1.0, f64::NAN, 0.0]).is_nan() && nrm2(&[C64::new(f64::NAN, 1.0)]).is_nan());
        assert_eq!(nrm2(&[f64::INFINITY, 1.0]), f64::INFINITY);
    }
    #[test]
    fn exponents_and_scaling() {
        for (x, e) in [(1.0, 0), (1.5, 0), (2.0, 1), (0.75, -1), (5e-324, -1074), (f64::MIN_POSITIVE, -1022), (f64::MAX, 1023), (1e-320, -1064)] {
            assert_eq!(exponent(x), e, "{x}");
            let y = ldexp(x, -e);
            assert!((1.0..2.0).contains(&y));
            assert_eq!(ldexp(y, e), x);
        }
        assert_eq!(ldexp(1.0, -1075), 0.0); // (half of the least number: to even)
        assert_eq!(ldexp(1.5, -1075), 5e-324);
        assert_eq!(ldexp(1.0, 1024), f64::INFINITY);
        assert_eq!(ldexp(f64::MAX, -2100), 0.0);
        assert_eq!(ldexp(f64::MAX, -2098), 5e-324);
        assert_eq!(nrm2(&[3e-320, 4e-320]), 5e-320);
        assert!((nrm2(&[3e300, 4e300]) / 5e300 - 1.0).abs() < 1e-15);
        assert!((nrm2(&[C64::new(3e-200, 4e-200)]) / 5e-200 - 1.0).abs() < 1e-15);
    }
    /// x y 2^92 for x, y in [2^-4, 1), cut off to an integer
    pub(crate) fn int(x: f64, y: f64) -> i128 {
        ((x * 2f64.powi(56)) as i128 * (y * 2f64.powi(56)) as i128) >> 20
    }
    /// Is `got` within `g` units of 2^-53 of sum 2^-92? (A `got` over 2^-6 is a whole number of 2^-92, and compared exactly.)
    pub(crate) fn near(got: f64, sum: i128, g: f64, name: &str) {
        let e = exponent(got);
        let units = ((((got * 2f64.powi(52 - e)) as i128) << (e + 40)) - sum).abs() as f64 / (f64::EPSILON / 2.0 * sum as f64);
        assert!(units <= g, "{name}: {units} units, bound {g}");
    }
    /// Every sum along a column stays within its bound for constant and for grouped columns, whose terms all round one way (one running sum in four lanes is off by
    /// up to m / 30 units at these sizes): against the exact sum in 128-bit integers.
    #[test]
    fn long_sums_of_equal_terms() {
        let u = f64::EPSILON / 2.0;
        // (the product alone drifts too slowly to show under 10^6 rows)
        let full = std::env::var_os("COD_FULL").is_some();
        for m in [255usize, 256, 257, 1000, 4097, 100_000, 300_001, 4_000_000] {
            let d = (m.div_ceil(256) as f64).log2().ceil();
            for (x, y) in [(0.1, 0.1), (0.1, 0.7), (0.3, 0.9), (0.123, 1.0 - 1e-15)] {
                for half in [false, true] {
                    if m > 100_000 && !full && (half || x != 0.123 || m < 1_000_000) {
                        continue;
                    }
                    let a: Vec<f64> = (0..m).map(|i| if half && 2 * i < m { 0.0 } else { x }).collect();
                    let v = vec![y; m];
                    let terms = a.iter().filter(|x| **x > 0.0).count() as i128;
                    let sum = int(x, y) * terms;
                    let g = 68.0 + d;
                    near(dotc(&a, &v), sum, g, "dotc");
                    for t in f64::dot4([&a, &a, &a, &a], &v) {
                        near(t, sum, g, "dot4");
                    }
                    // (x + i x) times (y - i y), conjugated: 0 - 2 x y i
                    let (ca, cv): (Vec<C64>, Vec<C64>) = a.iter().map(|x| (C64::new(*x, *x), C64::new(y, -y))).unzip();
                    for t in [dotc(&ca, &cv), cdot(&ca, &cv)] {
                        near(-t.im, 2 * sum, 130.0 + d, "complex");
                        assert!(t.re.abs() <= (130.0 + d) * u * 2.0 * sum as f64 * 2f64.powi(-92));
                    }
                    let n = nrm2(&a);
                    near(n * n, int(x, x) * terms, 100.0 + d, "nrm2");
                    let (cx, mut c) = (&mut Ctx::new(&|| false), [0.0; 4]);
                    let (b, w): (Vec<f64>, Vec<f64>) = (a.iter().flat_map(|x| [*x, *x]).collect(), [&v[..], &v[..]].concat());
                    f64::gemm(cx, false, 2, 2, m, &b, 2, &w, m, &mut c, 2).unwrap();
                    c.iter().for_each(|c| near(*c, sum, 330.0 + d, "gemm"));
                    // (x + i x) times (y - i y): 2 x y
                    let (b, w): (Vec<C64>, Vec<C64>) = (ca.iter().flat_map(|x| [*x, *x]).collect(), [&cv[..], &cv[..]].concat());
                    let mut c = [C64::default(); 4];
                    C64::gemm(cx, false, 2, 2, m, &b, 2, &w, m, &mut c, 2).unwrap();
                    c.iter().for_each(|c| near(c.re, 2 * sum, 660.0 + d, "complex gemm"));
                }
            }
        }
    }
    /// The same for small products of long vectors (rows n k <= 2000), which don't go to the engine: C = A B, and C - A B.
    #[test]
    fn small_products_of_equal_terms() {
        let cx = &mut Ctx::new(&|| false);
        for k in [1usize, 31, 32, 33, 64, 65, 255, 500, 666, 1000, 1999, 2000] {
            for n in (1..=3).filter(|n| n * k <= 2000) {
                assert!(small(1, n, k));
                for (x, y) in [(0.1, 0.1), (0.1, 0.7), (0.3, 0.9), (0.123, 1.0 - 1e-15), (0.3, 0.3)] {
                    let sum = int(x, y) * k as i128;
                    let (a, b, mut c) = (vec![x; k], vec![y; n * k], vec![0.0; n]);
                    f64::gemm(cx, false, 1, n, k, &a, 1, &b, k, &mut c, 1).unwrap();
                    c.iter().for_each(|c| near(*c, sum, 95.0, "real"));
                    c.fill(0.0);
                    f64::gemm(cx, true, 1, n, k, &a, 1, &b, k, &mut c, 1).unwrap();
                    c.iter().for_each(|c| near(-*c, sum, 95.0, "real, subtracted"));
                    let (a, b, mut c) = (vec![C64::new(x, x); k], vec![C64::new(y, -y); n * k], vec![C64::default(); n]);
                    C64::gemm(cx, false, 1, n, k, &a, 1, &b, k, &mut c, 1).unwrap();
                    c.iter().for_each(|c| near(c.re, 2 * sum, 96.0, "complex"));
                }
            }
        }
        // every term once, in its place: small integers, so exactly (rows 1 to 60, a leading dimension that is too large)
        for (m, n, k) in [(1, 1, 2000), (2, 3, 333), (7, 5, 57), (60, 1, 33), (20, 3, 33), (4, 4, 32), (3, 2, 1)] {
            assert!(small(m, n, k));
            let (ld, lb) = (m + 2, k + 1);
            let a: Vec<f64> = (0..ld * k).map(|i| (i * 7 % 19) as f64 - 9.0).collect();
            let b: Vec<f64> = (0..lb * n).map(|i| (i * 5 % 23) as f64 - 11.0).collect();
            for sub in [false, true] {
                let mut c = vec![1000.0; ld * n];
                f64::gemm(cx, sub, m, n, k, &a, ld, &b, lb, &mut c, ld).unwrap();
                for (i, j) in (0..n).flat_map(|j| (0..ld).map(move |i| (i, j))) {
                    let s: f64 = (0..k).map(|p| a[i + p * ld] * b[p + j * lb]).sum();
                    assert_eq!(c[i + j * ld], if i >= m { 1000.0 } else if sub { 1000.0 - s } else { s }, "{m} {n} {k} {sub}: {i} {j}");
                }
            }
        }
    }
    /// A long product of fewer columns than go without a question in its halves (192 here) asks the cancel check all the same.
    #[test]
    fn long_products_ask_cancel() {
        let (m, n, k) = (32, 97, 1 << 16);
        let count = std::cell::Cell::new(0);
        let ask = || {
            count.set(count.get() + 1);
            false
        };
        let (a, b, mut c) = (vec![1.0; m * k], vec![1.0; n * k], vec![0.0; m * n]);
        f64::gemm(&mut Ctx::new(&ask), false, m, n, k, &a, m, &b, k, &mut c, m).unwrap();
        assert!(c.iter().all(|c| *c == k as f64));
        assert!(count.get() >= (2 * m * n * k) >> 28 && count.get() > 0, "{} questions", count.get());
        let r = f64::gemm(&mut Ctx::new(&|| true), false, m, n, k, &a, m, &b, k, &mut c, m);
        assert_eq!(r, Err(LsError::Cancelled));
    }
}
