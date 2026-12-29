//! Symmetric, Hermitian and complex symmetric indefinite factorization with Bunch-Kaufman or rook pivoting:
//! A(p, p) = L D L^H (or L D L^T), L unit triangular, D block diagonal with 1x1 and 2x2 blocks; inertia with an optional
//! certificate, solves, inverse, determinant and an estimate of the reciprocal condition number. See SPEC.md.
//!
//! ```
//! use ldl_bk::{ldl, Inertia, Mat, Options};
//! let a = Mat::new(2, 2, vec![0.0, 1.0, 1.0, 0.0])?;
//! let f = ldl(&a, &Options::default(), &|| false)?;
//! assert_eq!(f.block_sizes()?, [2, 0]);
//! assert_eq!(f.inertia()?, Inertia { positive: 1, negative: 1, zero: 0 });
//! # Ok::<(), ldl_bk::LdlError>(())
//! ```

mod cert;
mod factor;
pub mod front;
mod scalar;
mod solve;
mod types;

pub use cert::{backward_error_bound, certify_inertia, InertiaCertificate};
pub use factor::ALPHA;
pub use scalar::{Norm, Scalar};
pub use types::{LdlError, Mat, Options, Order, Pivoting, Symmetry, Triangle, C64};

use factor::{load, norm1, Core};
use scalar::{exponent, ldexp, ldexp_t, part, Ctx};
use types::zeros;

/// The numbers of positive, negative and exactly zero eigenvalues of the matrix L D L^H.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Inertia {
    pub positive: usize,
    pub negative: usize,
    pub zero: usize,
}

/// mantissa * 2^exponent, the mantissa's larger part in [1, 2) (or the mantissa 0): a determinant that can't overflow.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Det<T> {
    pub mantissa: T,
    pub exponent: i64,
}
impl<T: Scalar> Det<T> {
    fn one() -> Det<T> {
        Det { mantissa: T::ONE, exponent: 0 }
    }
    fn times(&mut self, x: T) {
        for f in [x] {
            let (y, e) = split(f);
            let (z, g) = split(self.mantissa * y);
            self.mantissa = z;
            self.exponent = self.exponent.saturating_add(e).saturating_add(g);
        }
    }
    /// As one number; it may be infinite, or round to zero.
    pub fn value(&self) -> T {
        ldexp_t(self.mantissa, self.exponent)
    }
    /// (sign, ln |det|): the sign is det / |det|, and for det = 0 the answer is (0, -infinity), as numpy.linalg.slogdet.
    pub fn sign_log(&self) -> (T, f64) {
        let m = self.mantissa.mag(scalar::Norm::Two);
        if m == 0.0 {
            return (T::default(), f64::NEG_INFINITY);
        }
        (T::from_parts(self.mantissa.re() / m, self.mantissa.im() / m), m.ln() + self.exponent as f64 * std::f64::consts::LN_2)
    }
}
fn split<T: Scalar>(x: T) -> (T, i64) {
    let m = x.re().abs().max(x.im().abs());
    if m == 0.0 || !m.is_finite() {
        return (x, 0);
    }
    let e = exponent(m) as i64;
    (ldexp_t(x, -e), e)
}

/// A factorization. Everything it returns is in the order that was asked for: [`Order::Forward`] gives a lower factor L,
/// [`Order::Backward`] an upper factor U, and "the factor" F below is that one: A(p, p) = F D F^H (F^T).
pub struct Ldl<T> {
    core: Core<T>,
    opts: Options,
    herm: bool,
    exp: i64,
    /// 0, or if that is far from 0 the exponent of the largest entry of the scaled matrix: what a computation with
    /// sums or products of entries divides out first
    top: i64,
    exact: bool,
    /// |A|_1 = norm 2^(exp + top)
    norm: f64,
}

/// Factors A. `cancel` is asked at least once per elimination step, column searched and piece of a matrix product.
///
/// The factorization is that of a matrix near A. **[`Ldl::inertia`] is often wrong for a singular or nearly singular A**; it is proved to be A's
/// only if [`certify_inertia`] says so.
pub fn ldl<T: Scalar>(a: &Mat<T>, opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Ldl<T>, LdlError> {
    attempts(a, opts, false, cancel)
}
/// For Bunch-Kaufman factors that are returned at A's size: D is exact there and L fits it, see `factor::factor`. Not for solving.
pub(crate) fn ldl_for_output<T: Scalar>(a: &Mat<T>, opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Ldl<T>, LdlError> {
    attempts(a, opts, opts.pivoting == Pivoting::BunchKaufman, cancel)
}
fn attempts<T: Scalar>(a: &Mat<T>, opts: &Options, grid: bool, cancel: &dyn Fn() -> bool) -> Result<Ldl<T>, LdlError> {
    // after an overflow: again from entries of size 2^960, then 2^480, then 1
    let mut next = [factor::HIGH, factor::HIGH / 2, 0].into_iter();
    let mut exp = None;
    let cx = &mut Ctx::new(cancel);
    loop {
        let m = load(a, opts, exp, cx)?;
        let top = if m.top.abs() > 400 { m.top } else { 0 };
        let norm = norm1(&m.c, top, cx)?;
        match factor::factor(m.c, opts, (grid && m.exp < 0).then_some(m.exp), cx) {
            Err(LdlError::Overflow) if m.top > 0 => match next.find(|s| *s < m.top) {
                Some(size) => exp = Some(m.exp + m.top - size),
                None => return Err(LdlError::Overflow),
            },
            r => return Ok(Ldl { core: r?, opts: *opts, herm: opts.symmetry == Symmetry::Hermitian, exp: m.exp, top, exact: m.exact, norm }),
        }
    }
}

impl<T: Scalar> Ldl<T> {
    pub fn n(&self) -> usize {
        self.core.d.len()
    }
    pub fn options(&self) -> &Options {
        &self.opts
    }
    fn back(&self) -> bool {
        self.opts.order == Order::Backward
    }
    /// where position i of the internal, forward factorization is in the caller's order
    fn at(&self, i: usize) -> usize {
        if self.back() {
            self.n() - 1 - i
        } else {
            i
        }
    }
    /// the index of A at position i of the internal factorization
    fn source(&self, i: usize) -> usize {
        self.at(self.core.perm[i])
    }
    /// p with A(p\[i\], p\[j\]) = (F D F^H)(i, j), 0-based
    pub fn perm(&self) -> Result<Vec<usize>, LdlError> {
        let mut p = zeros(self.n())?;
        for i in 0..self.n() {
            p[self.at(i)] = self.source(i);
        }
        Ok(p)
    }
    /// F: unit lower triangular for [`Order::Forward`], unit upper triangular for [`Order::Backward`]
    pub fn factor(&self) -> Result<Mat<T>, LdlError> {
        let n = self.n();
        let mut f = Mat::zeros(n, n)?;
        f.data_mut().copy_from_slice(self.core.l.data());
        if self.back() {
            f.data_mut().reverse();
        }
        Ok(f)
    }
    /// D's diagonal, at A's size: see [`Ldl::d`]
    pub fn diagonal(&self) -> Result<Vec<T>, LdlError> {
        self.unscale(&self.core.d, false)
    }
    /// Entry k is D(k+1, k), for k < n - 1. In a 2x2 block it isn't 0, unless D scaled back to A's size underflows
    /// ([`Ldl::d_is_exact`]).
    pub fn subdiagonal(&self) -> Result<Vec<T>, LdlError> {
        let n = self.n();
        self.unscale(&self.core.e[..n.saturating_sub(1)], true)
    }
    /// D / 2^e as it was computed: its diagonal, its subdiagonal, and e. D itself can be out of the range of
    /// a double (then `d` is an error), or round to subnormal numbers or 0 (then [`Ldl::d_is_exact`] is false).
    pub fn scaled_d(&self) -> Result<(Vec<T>, Vec<T>, i64), LdlError> {
        let n = self.n();
        Ok((self.arrange(&self.core.d, false)?, self.arrange(&self.core.e[..n.saturating_sub(1)], true)?, self.exp))
    }
    /// Whether D, as `d`, `diagonal`, `subdiagonal` and `lapack` return it, is the D that was computed: no entry was rounded
    /// or lost in scaling back to A's size.
    pub fn d_is_exact(&self) -> bool {
        self.core.d.iter().chain(&self.core.e).all(|x| ldexp_t(ldexp_t(*x, self.exp), -self.exp) == *x)
    }
    fn arrange(&self, x: &[T], sub: bool) -> Result<Vec<T>, LdlError> {
        let mut v: Vec<T> = zeros(x.len())?;
        v.copy_from_slice(x);
        if self.back() {
            v.reverse();
            if sub && self.herm {
                v.iter_mut().for_each(|v| *v = v.conj());
            }
        }
        Ok(v)
    }
    fn unscale(&self, x: &[T], sub: bool) -> Result<Vec<T>, LdlError> {
        let mut v = self.arrange(x, sub)?;
        v.iter_mut().for_each(|v| *v = ldexp_t(*v, self.exp));
        if scalar::all_finite(&v) {
            Ok(v)
        } else {
            Err(LdlError::Overflow)
        }
    }
    /// D as a full matrix, scaled back to A's size and rounded there. If [`Ldl::d_is_exact`] is false it can lose digits or entries; under
    /// Bunch-Kaufman pivoting, whose F is unbounded, it then need not fit F. `scaled_d` does, and so do the factors of [`front::scipy_ldl`].
    pub fn d(&self) -> Result<Mat<T>, LdlError> {
        let n = self.n();
        let (d, e) = (self.diagonal()?, self.subdiagonal()?);
        let mut m = Mat::zeros(n, n)?;
        let x = m.data_mut();
        for (k, d) in d.iter().enumerate() {
            x[k + k * n] = *d;
        }
        for (k, e) in e.iter().enumerate() {
            x[k + 1 + k * n] = *e;
            x[k + (k + 1) * n] = factor::cj(self.herm, *e);
        }
        Ok(m)
    }
    /// For each position of D: 1 for a 1x1 block, 2 where a 2x2 block starts, 0 for its second row.
    pub fn block_sizes(&self) -> Result<Vec<u8>, LdlError> {
        let mut b = zeros(self.n())?;
        for s in &self.core.steps {
            if s.two {
                b[self.at(s.k).min(self.at(s.k + 1))] = 2;
            } else {
                b[self.at(s.k)] = 1;
            }
        }
        Ok(b)
    }
    /// The first pivot met that is exactly zero, as a position in D.
    pub fn zero_pivot(&self) -> Option<usize> {
        self.core.zero.map(|k| self.at(k))
    }
    /// Whether A was factored as it is. False: elimination overflowed, it was scaled down for a second try, and
    /// some entries (each less than 2^-970 of the largest) were rounded, perhaps to zero. The front ends' results don't carry this.
    pub fn loaded_exactly(&self) -> bool {
        self.exact
    }
    /// The largest |F_ij|, a real number at least 1 (0 for n = 0).
    pub fn factor_max(&self) -> f64 {
        T::argmax(self.core.l.data(), scalar::Norm::Two, false).1.value()
    }
    /// The inertia of F D F^H, by Sylvester's law: exact for that matrix, which is near A. **For a singular or nearly singular A this is
    /// often not A's inertia, and nothing here tells:** of singular 3 x 3 matrices of small integers more than a quarter come out wrong, usually
    /// with no zero at all. Rely on it only if [`certify_inertia`] says `certified`.
    pub fn inertia(&self) -> Result<Inertia, LdlError> {
        if T::COMPLEX && !self.herm {
            return Err(LdlError::NotHermitian);
        }
        let mut r = Inertia { positive: 0, negative: 0, zero: 0 };
        for s in &self.core.steps {
            let x = self.core.d[s.k].re();
            if s.two {
                r.positive += 1;
                r.negative += 1;
            } else if x > 0.0 {
                r.positive += 1;
            } else if x < 0.0 {
                r.negative += 1;
            } else {
                r.zero += 1;
            }
        }
        Ok(r)
    }
    /// det A (computed as det D: the interchanges are symmetric, so they don't change the sign). For a complex Hermitian
    /// matrix it can have an imaginary part of rounding size; the exact determinant is real.
    pub fn det(&self) -> Det<T> {
        let mut r = Det::one();
        for s in &self.core.steps {
            let a = self.core.d[s.k];
            if s.two {
                let (b, c) = (self.core.d[s.k + 1], self.core.e[s.k]);
                let c2 = factor::cj(self.herm, c);
                r.times(-c);
                r.times(c2);
                r.times(T::ONE - a.div(c2) * b.div(c));
            } else {
                r.times(a);
            }
        }
        if r.mantissa == T::default() {
            return Det { mantissa: T::default(), exponent: 0 };
        }
        r.exponent = r.exponent.saturating_add(self.exp.saturating_mul(self.n() as i64));
        r
    }
    /// y := 2^-g b(p)
    fn gather(&self, b: &[T], g: i64, y: &mut [T]) {
        for (i, y) in y.iter_mut().enumerate() {
            let x = b[self.source(i)];
            *y = if g == 0 { x } else { ldexp_t(x, -g) };
        }
    }
    /// x(p) := 2^(g - exp) y; false if y isn't finite, `Overflow` if y is and x isn't: then the solution is out of range
    fn scatter(&self, y: &[T], g: i64, x: &mut [T]) -> Result<bool, LdlError> {
        if !scalar::all_finite(y) {
            return Ok(false);
        }
        for (i, y) in y.iter().enumerate() {
            x[self.source(i)] = if g == self.exp { *y } else { ldexp_t(*y, g - self.exp) };
        }
        if scalar::all_finite(x) {
            Ok(true)
        } else {
            Err(LdlError::Overflow)
        }
    }
    /// The size 2^low of right-hand sides with which no pivot can overflow a solution, nor the largest underflow it
    fn low(&self) -> i64 {
        (self.top - 1020).max(-900)
    }
    /// X with A X = B. `Singular` if a pivot is exactly zero; `Overflow` if X has an entry beyond the largest double.
    pub fn solve(&self, b: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LdlError> {
        let (n, r) = (self.n(), b.cols());
        if b.rows() != n {
            return Err(LdlError::Shape);
        }
        if b.data().iter().any(|x| !x.re().is_finite() || !x.im().is_finite()) {
            return Err(LdlError::NotFinite);
        }
        if let Some(pivot) = self.zero_pivot() {
            return Err(LdlError::Singular { pivot });
        }
        let mut out = Mat::zeros(n, r)?;
        if n == 0 || r == 0 {
            return Ok(out);
        }
        // Where A or a column of B is far from 1, the column is scaled to A's size: its solution is then about 1 or larger, and little is lost
        // below. If that overflows, once more with a smaller one, and then with one near the lower end.
        const COLS: usize = 256;
        let mut cx = Ctx::new(cancel);
        let mut y: Vec<T> = zeros(n * r.min(COLS))?;
        let mut exps = [[0i64; 3]; COLS];
        for (b, x) in b.data().chunks(n * COLS).zip(out.data_mut().chunks_mut(n * COLS)) {
            let y = &mut y[..b.len()];
            for ((y, b), g) in y.chunks_exact_mut(n).zip(b.chunks_exact(n)).zip(&mut exps) {
                let m = b.iter().fold(0.0f64, |m, x| m.max(part(*x)));
                let e = if m > 0.0 { exponent(m) as i64 } else { 0 };
                *g = if self.top != 0 {
                    [e - self.top.min(factor::HIGH), e - self.top / 2, e - self.low()]
                } else {
                    [if e.abs() > 300 { e } else { 0 }, 0, e - self.low()]
                };
                self.gather(b, g[0], y);
            }
            solve::solve_core(&self.core, self.herm, y, b.len() / n, &mut cx)?;
            for (((y, x), g), b) in y.chunks_exact_mut(n).zip(x.chunks_exact_mut(n)).zip(&exps).zip(b.chunks_exact(n)) {
                let mut done = self.scatter(y, g[0], x)?;
                for &g in &g[1..] {
                    if !done {
                        self.gather(b, g, y);
                        solve::solve_core(&self.core, self.herm, y, 1, &mut cx)?;
                        done = self.scatter(y, g, x)?;
                    }
                }
                if !done {
                    return Err(LdlError::Overflow);
                }
            }
        }
        Ok(out)
    }
    /// The inverse, exactly Hermitian (symmetric).
    pub fn inverse(&self, cancel: &dyn Fn() -> bool) -> Result<Mat<T>, LdlError> {
        let n = self.n();
        let mut i = Mat::zeros(n, n)?;
        for k in 0..n {
            i.data_mut()[k + k * n] = T::ONE;
        }
        let mut x = self.solve(&i, cancel)?;
        let d = x.data_mut();
        for j in 0..n {
            for i in j + 1..n {
                d[j + i * n] = factor::cj(self.herm, d[i + j * n]);
            }
            if self.herm {
                d[j + j * n] = T::from_re(d[j + j * n].re());
            }
        }
        Ok(x)
    }
    /// An estimate of 1 / (|A|_1 |A^-1|_1): 0 if a pivot is exactly zero or the estimate is below the smallest double, infinity for n = 0. The estimate of |A^-1|_1 is
    /// a lower bound but for rounding, so this is not below the true value by more than rounding.
    pub fn rcond(&self, cancel: &dyn Fn() -> bool) -> Result<f64, LdlError> {
        if self.n() == 0 {
            return Ok(f64::INFINITY);
        }
        if self.core.zero.is_some() {
            return Ok(0.0);
        }
        let mut cx = Ctx::new(cancel);
        let mut h = self.top / 2;
        let mut inv = solve::inverse_norm1(&self.core, self.herm, h, &mut cx)?;
        if inv == f64::INFINITY {
            // the inverse of the scaled matrix is under n 2^1074, but for growth: from the lower end of the range it fits
            h = self.low();
            inv = solve::inverse_norm1(&self.core, self.herm, h, &mut cx)?;
        }
        if inv == f64::INFINITY {
            return Ok(0.0);
        }
        // the exponents apart, as 1 / (norm inv) can underflow where the answer doesn't
        let ((a, e), (b, g)) = (split(self.norm), split(inv));
        Ok(ldexp(1.0 / (a * b), h - self.top - e - g))
    }
    /// |A|_1, of the matrix that was read (it may be infinite, by overflow)
    pub fn norm1(&self) -> f64 {
        ldexp(self.norm, self.exp + self.top)
    }
}
