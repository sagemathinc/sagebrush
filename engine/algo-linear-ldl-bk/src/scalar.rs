//! The two kinds of entries, real and complex, with their inner loops and the update C := C - A B. The matrix
//! product is engine/nd's; a complex product C - A B is one real product on the interleaved parts,
//! [re C; im C] - [re A, -im A; im A, re A] [re B; im B].

use crate::types::{zeros, LdlError, C64};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat as View};
use std::fmt::Debug;
use std::ops::{Add, Mul, Neg, Sub};

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::C64 {}
}

/// How the pivot tests measure a complex number (for a real one the two agree).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Norm {
    /// |re| + |im|, as LAPACK's partial pivoting does
    One,
    /// the modulus
    Two,
}

/// The matrix product's kernel and work arrays, and the cancel check.
pub struct Ctx<'a> {
    kern: Kernel,
    scratch: Vec<f64>,
    tb: Vec<f64>,
    tc: Vec<f64>,
    cancel: &'a dyn Fn() -> bool,
}
impl<'a> Ctx<'a> {
    pub(crate) fn new(cancel: &'a dyn Fn() -> bool) -> Ctx<'a> {
        Ctx { kern: Kernel::selected(), scratch: Vec::new(), tb: Vec::new(), tc: Vec::new(), cancel }
    }
    pub(crate) fn check(&self) -> Result<(), LdlError> {
        if (self.cancel)() {
            Err(LdlError::Cancelled)
        } else {
            Ok(())
        }
    }
}

fn grow(v: &mut Vec<f64>, n: usize) -> Result<(), LdlError> {
    if v.len() < n {
        *v = Vec::new();
        *v = zeros(n)?;
    }
    Ok(())
}

/// The left factor of a product, m x k, in the form the product wants.
#[doc(hidden)]
pub struct Left {
    data: Vec<f64>,
    m: usize,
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
    /// self / d for d != 0, over the whole range: its error is a few units of 2^-53 of |self / d| (as a complex number, not
    /// part by part), or of the subnormal grid; it overflows only if a part of the quotient does
    fn div(self, d: Self) -> Self;
    /// its size
    fn mag(self, n: Norm) -> f64;
    #[doc(hidden)]
    fn size(self, n: Norm) -> Size;
    /// The first (or last) index of an entry of the largest size, and that size; (0, zero) if all are zero.
    /// NaNs are passed over: callers check with [`all_finite`] first.
    #[doc(hidden)]
    fn argmax(x: &[Self], n: Norm, last: bool) -> (usize, Size);
    /// Packs the m x k matrix at a[0..], leading dimension lda, for [`Scalar::update`].
    #[doc(hidden)]
    fn left(a: &[Self], lda: usize, m: usize, k: usize) -> Result<Left, LdlError>;
    /// c := c - (rows r0..r0+m of a) b, with b k x n, leading dimension k.
    #[doc(hidden)]
    #[allow(clippy::too_many_arguments)]
    fn update(cx: &mut Ctx, a: &Left, r0: usize, m: usize, k: usize, b: &[Self], n: usize, c: &mut [Self], ldc: usize) -> Result<(), LdlError>;
}

/// The larger part's absolute value.
#[inline(always)]
pub(crate) fn part<T: Scalar>(x: T) -> f64 {
    x.re().abs().max(x.im().abs())
}
/// Whether there is no NaN or infinity in x.
pub(crate) fn all_finite<T: Scalar>(x: &[T]) -> bool {
    // (v * 0 is a NaN for those and 0 for the rest)
    let mut s = [0.0f64; 8];
    let mut c = x.chunks_exact(8);
    for b in &mut c {
        for (s, v) in s.iter_mut().zip(b) {
            *s += v.re() * 0.0 + v.im() * 0.0;
        }
    }
    for (s, v) in s.iter_mut().zip(c.remainder()) {
        *s += v.re() * 0.0 + v.im() * 0.0;
    }
    s.iter().sum::<f64>() == 0.0
}

/// 2^-900: below it, sizes are held times 2^200, so that comparing them and multiplying them by alpha is as accurate for
/// subnormal numbers as for others
pub(crate) const TINY: f64 = f64::from_bits((1023 - 900) << 52);
const UP: f64 = f64::from_bits((1023 + 200) << 52);
const DOWN: f64 = f64::from_bits((1023 - 200) << 52);

/// The size of an entry for the pivot tests: v, or v 2^-200 if `up`.
#[doc(hidden)]
#[derive(Clone, Copy, Debug)]
pub struct Size {
    v: f64,
    up: bool,
}
impl Size {
    fn of(v: f64) -> Size {
        if v < TINY && v != 0.0 {
            Size { v: v * UP, up: true }
        } else {
            Size { v, up: false }
        }
    }
    pub(crate) fn is_zero(self) -> bool {
        self.v == 0.0
    }
    pub(crate) fn is_finite(self) -> bool {
        self.v.is_finite()
    }
    pub(crate) fn value(self) -> f64 {
        if self.up {
            self.v * DOWN
        } else {
            self.v
        }
    }
    /// both on one scale (if one of them loses digits by that, it is under 2^-100 of the other)
    fn both(self, o: Size) -> (f64, f64) {
        match (self.up, o.up) {
            (true, false) if o.v != 0.0 => (self.value(), o.v),
            (false, true) if self.v != 0.0 => (self.v, o.value()),
            _ => (self.v, o.v),
        }
    }
    /// self >= f o
    pub(crate) fn at_least(self, f: f64, o: Size) -> bool {
        let (a, b) = self.both(o);
        a >= f * b
    }
    /// self > f o
    pub(crate) fn over(self, f: f64, o: Size) -> bool {
        let (a, b) = self.both(o);
        a > f * b
    }
    /// self / o
    pub(crate) fn ratio(self, o: Size) -> f64 {
        let q = self.v / o.v;
        match (self.up, o.up) {
            (true, false) => q * DOWN,
            (false, true) => q * UP,
            _ => q,
        }
    }
}

fn divc(x: C64, d: C64) -> C64 {
    let (xm, dm) = (part(x), part(d));
    // well inside the range nothing below can overflow, and what underflows is negligible beside the quotient
    const TOP: f64 = f64::from_bits((1023 + 1000) << 52);
    if dm >= TINY && dm <= TOP && (xm >= TINY || xm == 0.0) && xm <= TOP {
        return smith(x, d);
    }
    if xm == 0.0 || dm == 0.0 || !xm.is_finite() || !dm.is_finite() {
        return smith(x, d);
    }
    // else both are brought to [1, 2) exactly (but for parts under 2^-1022 of the other), and the quotient is scaled back
    let (ex, ed) = (exponent(xm) as i64, exponent(dm) as i64);
    ldexp_t(smith(ldexp_t(x, -ex), ldexp_t(d, -ed)), ex - ed)
}
fn smith(x: C64, d: C64) -> C64 {
    // the larger part of d divided out
    if d.re.abs() >= d.im.abs() {
        let r = d.im / d.re;
        let t = d.re + d.im * r;
        C64::new((x.re + x.im * r) / t, (x.im - x.re * r) / t)
    } else {
        let r = d.re / d.im;
        let t = d.im + d.re * r;
        C64::new((x.re * r + x.im) / t, (x.im * r - x.re) / t)
    }
}

/// Finds the largest f(x), then its position, in two passes so that the first can use vector instructions.
#[inline(always)]
fn scan<T: Copy>(x: &[T], last: bool, f: impl Fn(T) -> f64) -> (usize, f64) {
    let mut m = [0.0f64; 8];
    let mut c = x.chunks_exact(8);
    for b in &mut c {
        for (m, v) in m.iter_mut().zip(b) {
            let v = f(*v);
            *m = if v > *m { v } else { *m };
        }
    }
    for (m, v) in m.iter_mut().zip(c.remainder()) {
        let v = f(*v);
        *m = if v > *m { v } else { *m };
    }
    let big = m.iter().fold(0.0f64, |a, &b| if b > a { b } else { a });
    if big == 0.0 {
        return (0, 0.0);
    }
    let i = if last { x.iter().rposition(|v| f(*v) == big) } else { x.iter().position(|v| f(*v) == big) };
    (i.unwrap_or(0), big)
}

fn view(a: &[f64], m: usize, k: usize, ld: usize) -> Result<View<'_>, LdlError> {
    View::new(a, m, k, ld).ok_or(LdlError::Shape)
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
    fn div(self, d: f64) -> f64 {
        self / d
    }
    #[inline(always)]
    fn mag(self, _n: Norm) -> f64 {
        self.abs()
    }
    #[inline(always)]
    fn size(self, _n: Norm) -> Size {
        Size::of(self.abs())
    }
    fn argmax(x: &[f64], _n: Norm, last: bool) -> (usize, Size) {
        let (i, m) = scan(x, last, f64::abs);
        (i, Size::of(m))
    }
    fn left(a: &[f64], lda: usize, m: usize, k: usize) -> Result<Left, LdlError> {
        let mut data = zeros(m.checked_mul(k).ok_or(LdlError::TooLarge)?)?;
        if m > 0 {
            for (j, d) in data.chunks_exact_mut(m).enumerate() {
                d.copy_from_slice(&a[j * lda..j * lda + m]);
            }
        }
        Ok(Left { data, m })
    }
    fn update(cx: &mut Ctx, a: &Left, r0: usize, m: usize, k: usize, b: &[f64], n: usize, c: &mut [f64], ldc: usize) -> Result<(), LdlError> {
        if m == 0 || n == 0 || k == 0 {
            return Ok(());
        }
        grow(&mut cx.scratch, scratch_len())?;
        let (av, bv) = (view(&a.data[r0..], m, k, a.m)?, view(b, k, n, k)?);
        if cx.kern.gemm_update(&av, &bv, c, ldc, &mut cx.scratch) {
            Ok(())
        } else {
            Err(LdlError::Shape)
        }
    }
}

/// The modulus, safe over the whole range.
fn modulus(x: C64) -> f64 {
    let s = x.re * x.re + x.im * x.im;
    if s > 1e-280 && s < 1e280 {
        return s.sqrt();
    }
    let (a, b) = (x.re.abs(), x.im.abs());
    let (a, b) = if a > b { (a, b) } else { (b, a) };
    if a == 0.0 || !a.is_finite() {
        return a;
    }
    let r = b / a;
    a * (1.0 + r * r).sqrt()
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
    #[inline(always)]
    fn div(self, d: C64) -> C64 {
        if d.im == 0.0 {
            return C64::new(self.re / d.re, self.im / d.re);
        }
        divc(self, d)
    }
    #[inline(always)]
    fn mag(self, n: Norm) -> f64 {
        match n {
            Norm::One => self.re.abs() + self.im.abs(),
            Norm::Two => modulus(self),
        }
    }
    #[inline]
    fn size(self, n: Norm) -> Size {
        // (part is exact; |re| + |im| is exact below 2^-900, the modulus isn't)
        if n == Norm::Two && part(self) < TINY && part(self) != 0.0 {
            return Size { v: modulus(self.scale(UP)), up: true };
        }
        Size::of(self.mag(n))
    }
    fn argmax(x: &[C64], n: Norm, last: bool) -> (usize, Size) {
        match n {
            Norm::One => {
                let (i, m) = scan(x, last, |v: C64| v.re.abs() + v.im.abs());
                (i, Size::of(m))
            }
            Norm::Two => {
                let (i, s) = scan(x, last, |v: C64| v.re * v.re + v.im * v.im);
                if s > 1e-280 && s < 1e280 {
                    return (i, Size::of(s.sqrt()));
                }
                if scan(x, last, part).1 < TINY {
                    let (i, v) = scan(x, last, |v: C64| modulus(v.scale(UP)));
                    return (i, Size { v, up: v != 0.0 });
                }
                let (i, m) = scan(x, last, modulus);
                (i, Size { v: m, up: false })
            }
        }
    }
    fn left(a: &[C64], lda: usize, m: usize, k: usize) -> Result<Left, LdlError> {
        // 2m x 2k: column 2j is (re, im) of column j, column 2j+1 is i times it
        let len = m.checked_mul(k).and_then(|x| x.checked_mul(4)).ok_or(LdlError::TooLarge)?;
        let mut data = zeros(len)?;
        if m > 0 {
            for (j, d) in data.chunks_exact_mut(4 * m).enumerate() {
                let (p, q) = d.split_at_mut(2 * m);
                for ((p, q), v) in p.chunks_exact_mut(2).zip(q.chunks_exact_mut(2)).zip(&a[j * lda..j * lda + m]) {
                    p[0] = v.re;
                    p[1] = v.im;
                    q[0] = -v.im;
                    q[1] = v.re;
                }
            }
        }
        Ok(Left { data, m: 2 * m })
    }
    fn update(cx: &mut Ctx, a: &Left, r0: usize, m: usize, k: usize, b: &[C64], n: usize, c: &mut [C64], ldc: usize) -> Result<(), LdlError> {
        if m == 0 || n == 0 || k == 0 {
            return Ok(());
        }
        grow(&mut cx.scratch, scratch_len())?;
        const COLS: usize = 48;
        grow(&mut cx.tb, 2 * k * COLS)?;
        grow(&mut cx.tc, 2 * m * COLS)?;
        let av = view(&a.data[2 * r0..], 2 * m, 2 * k, a.m)?;
        let mut j0 = 0;
        while j0 < n {
            cx.check()?;
            let w = COLS.min(n - j0);
            for (t, v) in cx.tb.chunks_exact_mut(2).zip(&b[j0 * k..(j0 + w) * k]) {
                t[0] = v.re;
                t[1] = v.im;
            }
            for (j, t) in cx.tc.chunks_exact_mut(2 * m).take(w).enumerate() {
                for (t, v) in t.chunks_exact_mut(2).zip(&c[(j0 + j) * ldc..(j0 + j) * ldc + m]) {
                    t[0] = v.re;
                    t[1] = v.im;
                }
            }
            let bv = view(&cx.tb, 2 * k, w, 2 * k)?;
            if !cx.kern.gemm_update(&av, &bv, &mut cx.tc, 2 * m, &mut cx.scratch) {
                return Err(LdlError::Shape);
            }
            for (j, t) in cx.tc.chunks_exact(2 * m).take(w).enumerate() {
                for (t, v) in t.chunks_exact(2).zip(&mut c[(j0 + j) * ldc..(j0 + j) * ldc + m]) {
                    *v = C64::new(t[0], t[1]);
                }
            }
            j0 += w;
        }
        Ok(())
    }
}

/// y -= sum_j c_j (column j of m), columns of y's length starting at m[off + j ld].
pub(crate) fn sub_cols<T: Scalar>(y: &mut [T], m: &[T], ld: usize, off: usize, c: &[T]) {
    let r = y.len();
    if r == 0 {
        return;
    }
    let col = |j: usize| &m[off + j * ld..off + j * ld + r];
    let mut j = 0;
    while j + 4 <= c.len() {
        let (a0, a1, a2, a3) = (col(j), col(j + 1), col(j + 2), col(j + 3));
        let (c0, c1, c2, c3) = (c[j], c[j + 1], c[j + 2], c[j + 3]);
        for ((((y, a0), a1), a2), a3) in y.iter_mut().zip(a0).zip(a1).zip(a2).zip(a3) {
            *y = *y - ((*a0 * c0 + *a1 * c1) + (*a2 * c2 + *a3 * c3));
        }
        j += 4;
    }
    while j < c.len() {
        let x = c[j];
        for (y, a) in y.iter_mut().zip(col(j)) {
            *y = *y - *a * x;
        }
        j += 1;
    }
}

fn pow2(e: i32) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}
/// The exponent e of a positive finite x: 2^e <= x < 2^(e+1).
pub(crate) fn exponent(x: f64) -> i32 {
    let b = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if b == 0 {
        let y = x * 18014398509481984.0; // 2^54
        ((y.to_bits() >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        b - 1023
    }
}
/// x 2^e, rounded at most once.
pub(crate) fn ldexp(x: f64, e: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    // bring x to [1, 2), exactly
    let ex = exponent(x.abs());
    let m = if ex < -1000 { x * pow2(100) * pow2(-ex - 100) } else if ex > 1000 { x * pow2(-ex + 100) * pow2(-100) } else { x * pow2(-ex) };
    let t = e.saturating_add(ex as i64);
    if t > 1023 {
        return if x > 0.0 { f64::INFINITY } else { f64::NEG_INFINITY };
    }
    if t < -1080 {
        return if x > 0.0 { 0.0 } else { -0.0 };
    }
    let t = t as i32;
    if t >= -1022 {
        m * pow2(t)
    } else {
        m * pow2(-1000) * pow2(t + 1000)
    }
}
pub(crate) fn ldexp_t<T: Scalar>(x: T, e: i64) -> T {
    T::from_parts(ldexp(x.re(), e), ldexp(x.im(), e))
}
