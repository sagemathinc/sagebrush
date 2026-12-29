//! Shared types: the complex scalar, the error value, the cancel check and the size bound.

/// A cancel check: polled in every long loop; when it returns true the computation stops with
/// [`EigError::Cancelled`]. Pass `&never` for no cancellation.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// The cancel check that never cancels.
pub fn never() -> bool {
    false
}

/// The largest order of a matrix: from the next one on, an n x n array of C64 has more bytes than an address can
/// count (isize::MAX, the most a Vec holds), so n * n and every index below it are exact. 11585 where addresses have
/// 32 bits, 759250124 where they have 64. No limit on work or memory: those are the caller's business.
pub const MAX_N: usize = (isize::MAX as usize / core::mem::size_of::<C64>()).isqrt();

/// Errors are values; no routine panics.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EigError {
    /// `n > MAX_N`: the matrix can't be addressed
    TooLarge,
    /// a buffer is shorter than n*n (or than n for vectors)
    BadLength,
    /// a NaN or an infinity in the part of the input that is read
    NonFinite,
    /// the QR iteration (or the tridiagonal solver) did not converge within its iteration limit;
    /// `index` is LAPACK's INFO (1-based position above which eigenvalues had converged)
    NoConvergence { index: usize },
    /// the cancel check returned true
    Cancelled,
    /// an option outside its range (e.g. a range index out of bounds)
    BadArgument,
    /// the input is finite but a result (an eigenvalue, or an entry of T, H, Z or a vector) is not
    /// representable in f64; returned instead of an output holding an infinity or a NaN
    Overflow,
}

impl core::fmt::Display for EigError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            EigError::TooLarge => write!(f, "matrix order exceeds MAX_N"),
            EigError::BadLength => write!(f, "buffer shorter than the matrix order requires"),
            EigError::NonFinite => write!(f, "array must not contain infs or NaNs"),
            EigError::NoConvergence { index } => write!(f, "eigenvalues did not converge (info {index})"),
            EigError::Cancelled => write!(f, "cancelled"),
            EigError::BadArgument => write!(f, "bad argument"),
            EigError::Overflow => write!(f, "a result overflows the floating-point range"),
        }
    }
}

/// `Err(Overflow)` unless every value is finite: the last step of every front end, so that a success
/// never carries an infinity or a NaN.
pub(crate) fn finite_out(x: &[f64]) -> Result<(), EigError> {
    if x.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(EigError::Overflow)
    }
}

/// Complex form of [`finite_out`].
pub(crate) fn finite_out_c(x: &[C64]) -> Result<(), EigError> {
    if x.iter().all(|v| v.re.is_finite() && v.im.is_finite()) {
        Ok(())
    } else {
        Err(EigError::Overflow)
    }
}

/// floor(log2 |x|) for finite nonzero x (subnormals included).
pub(crate) fn exponent(x: f64) -> i32 {
    let bits = x.abs().to_bits();
    let ef = ((bits >> 52) & 0x7ff) as i32;
    if ef == 0 {
        // subnormal: x * 2^54 is normal
        let y = (x.abs() * 2f64.powi(54)).to_bits();
        ((y >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        ef - 1023
    }
}

/// x * 2^e in steps that cannot overflow or underflow before the final product (|e| up to a few
/// thousand).
pub(crate) fn ldexp(mut x: f64, mut e: i32) -> f64 {
    while e > 1000 {
        x *= 2f64.powi(1000);
        e -= 1000;
    }
    while e < -1000 {
        x *= 2f64.powi(-1000);
        e += 1000;
    }
    x * 2f64.powi(e)
}

/// Multiplies every entry of `x` by the power of 2 that brings max|x| into [1, 2) (no-op for x = 0 or a
/// non-finite max). Exact unless an entry becomes subnormal.
pub(crate) fn scale_max_to_one(x: &mut [f64]) {
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if m > 0.0 && m.is_finite() {
        let e = exponent(m);
        if e != 0 {
            x.iter_mut().for_each(|v| *v = ldexp(*v, -e));
        }
    }
}

/// Polls the cancel check.
#[inline]
pub fn cancelled(c: Cancel) -> bool {
    c()
}

/// Checks `n` and that `len >= n*n`.
pub fn check_square(n: usize, len: usize) -> Result<usize, EigError> {
    if n > MAX_N {
        return Err(EigError::TooLarge);
    }
    let nn = n * n; // n <= MAX_N: no overflow
    if len < nn {
        return Err(EigError::BadLength);
    }
    Ok(nn)
}

/// What `gebal`/`zgebal` do (LAPACK's JOB = N, P, S, B).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BalanceJob {
    None,
    Permute,
    Scale,
    Both,
}

/// The result of balancing: the active block is rows/columns `ilo..ihi` (0-based, half-open; `ilo == ihi`
/// when n = 0 or everything was isolated). `scale[j]` is, for `j` in `ilo..ihi`, the power-of-2 scaling
/// factor d_j; outside it, the 0-based index (as f64) of the row/column interchanged with j (dgebal's SCALE,
/// shifted to 0-based).
#[derive(Clone, Debug, PartialEq)]
pub struct Balanced {
    pub ilo: usize,
    pub ihi: usize,
    pub scale: Vec<f64>,
}

/// Options of `eig`/`zeig`: balance (default true, MATLAB's 'nobalance' sets false), and which eigenvectors.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EigOpts {
    pub balance: bool,
    pub left: bool,
    pub right: bool,
}

impl Default for EigOpts {
    fn default() -> Self {
        EigOpts { balance: true, left: false, right: true }
    }
}

/// A complex double, `re + i im`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const ONE: C64 = C64 { re: 1.0, im: 0.0 };
    #[inline]
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
    #[inline]
    pub fn conj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
    /// |re| + |im| (LAPACK's CABS1)
    #[inline]
    pub fn abs1(self) -> f64 {
        self.re.abs() + self.im.abs()
    }
    /// |z| without undue overflow
    #[inline]
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    #[inline]
    pub fn norm_sqr(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    #[inline]
    pub fn scale(self, s: f64) -> C64 {
        C64 { re: self.re * s, im: self.im * s }
    }
    /// self / s for real s, by division (multiplying by 1/s overflows when s is subnormal)
    #[inline]
    pub fn unscale(self, s: f64) -> C64 {
        C64 { re: self.re / s, im: self.im / s }
    }
    /// self / |self| for self != 0, without overflow or underflow in |self| (scaled by a power of 2 first)
    pub fn unit(self) -> C64 {
        let m = self.re.abs().max(self.im.abs());
        if m == 0.0 || !m.is_finite() {
            return self.unscale(self.abs());
        }
        let e = exponent(m);
        let z = C64::new(ldexp(self.re, -e), ldexp(self.im, -e));
        z.unscale(z.abs())
    }
    #[inline]
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    /// self / d. Both operands are first scaled by powers of 2 so that their largest component lies in
    /// [1, 2); Smith's division of the scaled operands cannot overflow or underflow, and the quotient is
    /// scaled back once. So a quotient whose components are representable is returned as such over the whole
    /// range (plain Smith gives 0 for 1.2e308(1+i) / 1.2e308(1+i)): the error is a few ulps of |q|, plus an
    /// absolute 2^-1074 where a component is subnormal. Division by 0, and Inf or NaN operands, follow
    /// Smith's formula unscaled (IEEE results).
    pub fn div(self, d: C64) -> C64 {
        let dm = d.re.abs().max(d.im.abs());
        let am = self.re.abs().max(self.im.abs());
        if !(dm.is_finite() && am.is_finite()) || dm == 0.0 || am == 0.0 {
            return self.smith(d);
        }
        let (ed, ea) = (exponent(dm), exponent(am));
        let d1 = C64::new(ldexp(d.re, -ed), ldexp(d.im, -ed));
        let a1 = C64::new(ldexp(self.re, -ea), ldexp(self.im, -ea));
        let q = a1.smith(d1);
        C64::new(ldexp(q.re, ea - ed), ldexp(q.im, ea - ed))
    }
    #[inline]
    fn smith(self, d: C64) -> C64 {
        if d.re.abs() >= d.im.abs() {
            if d.re == 0.0 && d.im == 0.0 {
                return C64::new(self.re / 0.0, self.im / 0.0);
            }
            let r = d.im / d.re;
            let den = d.re + d.im * r;
            C64::new((self.re + self.im * r) / den, (self.im - self.re * r) / den)
        } else {
            let r = d.re / d.im;
            let den = d.re * r + d.im;
            C64::new((self.re * r + self.im) / den, (self.im * r - self.re) / den)
        }
    }
    /// principal square root; components near f64::MAX or subnormal are first scaled by an even power of 2,
    /// so |z| neither overflows nor loses its low bits
    pub fn sqrt(self) -> C64 {
        if self.re == 0.0 && self.im == 0.0 {
            return C64::ZERO;
        }
        let mx = self.re.abs().max(self.im.abs());
        if mx.is_finite() && (mx > 2f64.powi(1020) || mx < 2f64.powi(-1000)) {
            // sqrt(4^k z) = 2^k sqrt(z), exactly representable scalings
            let k = if mx > 1.0 { -2 } else { 300 };
            let s = C64::new(ldexp(self.re, 2 * k), ldexp(self.im, 2 * k)).sqrt_core();
            return C64::new(ldexp(s.re, -k), ldexp(s.im, -k));
        }
        self.sqrt_core()
    }
    fn sqrt_core(self) -> C64 {
        let m = self.abs();
        if self.re >= 0.0 {
            let t = (0.5 * (m + self.re)).sqrt();
            C64::new(t, self.im / (2.0 * t))
        } else {
            let t = (0.5 * (m - self.re)).sqrt();
            C64::new(self.im.abs() / (2.0 * t), if self.im < 0.0 { -t } else { t })
        }
    }
}

impl core::ops::Add for C64 {
    type Output = C64;
    #[inline]
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl core::ops::Sub for C64 {
    type Output = C64;
    #[inline]
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl core::ops::Mul for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl core::ops::Neg for C64 {
    type Output = C64;
    #[inline]
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}
impl core::ops::AddAssign for C64 {
    #[inline]
    fn add_assign(&mut self, o: C64) {
        self.re += o.re;
        self.im += o.im;
    }
}
impl core::ops::SubAssign for C64 {
    #[inline]
    fn sub_assign(&mut self, o: C64) {
        self.re -= o.re;
        self.im -= o.im;
    }
}
