//! Normalisations, phase conventions, and the two kinds of coefficient arrays.
use crate::fft::C;
use crate::scaled::Sc;
use crate::{poll, zeros, Cancel, Error, MAX_DEGREE};
use std::f64::consts::{PI, SQRT_2};

/// The normalisation of the harmonics (SPEC.md, section 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Norm {
    /// The integral of |Y|^2 over the sphere is 1.
    Orthonormal,
    /// The integral of |Y|^2 is 4 pi (geodesy).
    Geodesy4Pi,
    /// Schmidt semi-normalised: the integral of |Y|^2 is 4 pi/(2l+1).
    Schmidt,
    /// The associated Legendre functions without a factor.
    Unnormalized,
}

/// A normalisation and whether the Condon-Shortley factor (-1)^m is part of the functions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Convention {
    pub norm: Norm,
    pub cs_phase: bool,
}

impl Default for Convention {
    /// Orthonormal with the Condon-Shortley phase.
    fn default() -> Self {
        Convention { norm: Norm::Orthonormal, cs_phase: true }
    }
}

impl Convention {
    pub fn new(norm: Norm, cs_phase: bool) -> Convention {
        Convention { norm, cs_phase }
    }

    pub fn name(&self) -> &'static str {
        match (self.norm, self.cs_phase) {
            (Norm::Orthonormal, true) => "orthonormal, with Condon-Shortley phase",
            (Norm::Orthonormal, false) => "orthonormal, without Condon-Shortley phase",
            (Norm::Geodesy4Pi, true) => "4 pi normalised, with Condon-Shortley phase",
            (Norm::Geodesy4Pi, false) => "4 pi normalised, without Condon-Shortley phase",
            (Norm::Schmidt, true) => "Schmidt semi-normalised, with Condon-Shortley phase",
            (Norm::Schmidt, false) => "Schmidt semi-normalised, without Condon-Shortley phase",
            (Norm::Unnormalized, true) => "unnormalised, with Condon-Shortley phase",
            (Norm::Unnormalized, false) => "unnormalised, without Condon-Shortley phase",
        }
    }
}

impl std::fmt::Display for Convention {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.name())
    }
}

/// The convention of the inner loops.
pub(crate) const CANON: Convention = Convention { norm: Norm::Orthonormal, cs_phase: false };

/// (function in `norm`) / (orthonormal function), for degree l and order m; `w` = sqrt((l-|m|)!/(l+|m|)!).
/// `real`: the cos/sin functions; otherwise the complex ones, where m may be negative.
fn ratio(norm: Norm, l: usize, m: isize, real: bool, w: Sc) -> Sc {
    let d = (2 * l + 1) as f64;
    match norm {
        Norm::Orthonormal => Sc::ONE,
        Norm::Geodesy4Pi => Sc::new((4.0 * PI).sqrt()),
        Norm::Schmidt => Sc::new((4.0 * PI / d).sqrt()),
        Norm::Unnormalized => {
            let g = (d / (4.0 * PI)).sqrt();
            if m < 0 {
                w.times(1.0 / g)
            } else {
                let h = if real && m > 0 { SQRT_2 } else { 1.0 };
                w.times(g * h).recip()
            }
        }
    }
}

/// What a coefficient is multiplied by when the functions change from `a` to `b`.
fn factor(a: Convention, b: Convention, l: usize, m: isize, real: bool, w: Sc) -> Sc {
    let f = if a.norm == b.norm { Sc::ONE } else { ratio(a.norm, l, m, real, w).mul(ratio(b.norm, l, m, real, w).recip()) };
    if a.cs_phase != b.cs_phase && m % 2 != 0 {
        f.times(-1.0)
    } else {
        f
    }
}

/// N_lm of the complex functions times (-1)^m if asked: what the orthonormal Legendre function without phase is multiplied by.
pub(crate) fn function_factor(conv: Convention, l: usize, m: usize) -> Sc {
    let mut w = Sc::ONE;
    if conv.norm == Norm::Unnormalized {
        for k in 1..=m {
            w = next_w(w, l, k);
        }
    }
    factor(conv, CANON, l, m as isize, false, w)
}

fn next_w(w: Sc, l: usize, m: usize) -> Sc {
    w.times(1.0 / ((l + m) as f64 * (l + 1 - m) as f64).sqrt())
}

/// Two numbers with a wide exponent: a cosine and a sine coefficient, or a real and an imaginary part.
pub(crate) type Pair = [Sc; 2];

/// For the orders m = 0..=l of degree l: (m, what the coefficient of order m is multiplied by when the functions change from `a` to `b`,
/// the same for order -m of the complex functions).
struct Factors {
    a: Convention,
    b: Convention,
    l: usize,
    real: bool,
    m: usize,
    w: Sc,
}

fn factors(a: Convention, b: Convention, l: usize, real: bool) -> Factors {
    Factors { a, b, l, real, m: 0, w: Sc::ONE }
}

impl Iterator for Factors {
    type Item = (usize, Sc, Sc);
    fn next(&mut self) -> Option<Self::Item> {
        let (a, b, l, m) = (self.a, self.b, self.l, self.m);
        if m > l {
            return None;
        }
        if m > 0 && a.norm != b.norm && (a.norm == Norm::Unnormalized || b.norm == Norm::Unnormalized) {
            self.w = next_w(self.w, l, m);
        }
        self.m += 1;
        let up = factor(a, b, l, m as isize, self.real, self.w);
        Some((m, up, if self.real { up } else { factor(a, b, l, -(m as isize), false, self.w) }))
    }
}

/// The f64 of a coefficient that comes from the convention `from`. In a normalised convention a number below 2^-1022 is rounded as
/// everywhere in f64: the error of the function is about 2^-1075. The unnormalised functions can be large, there the loss is refused.
fn settle(x: Sc, from: Convention, to: Convention) -> Result<f64, Error> {
    let y = x.finite()?;
    if to.norm == Norm::Unnormalized && from.norm != to.norm && y.abs() < f64::MIN_POSITIVE && x.exponent().is_some() {
        return Err(Error::Range);
    }
    Ok(y)
}

/// The f64 of a coefficient that an operator computed in the convention `conv` from coefficients in `conv`; `up`: what it is multiplied
/// by for the orthonormal convention. In the unnormalised convention it is refused if digits are lost although the orthonormal
/// coefficient isn't 0 in f64: if it is 0, the orthonormal convention would lose it too.
fn kept(x: Sc, conv: Convention, up: Sc) -> Result<f64, Error> {
    let y = x.finite()?;
    if conv.norm == Norm::Unnormalized && y.abs() < f64::MIN_POSITIVE && !x.is(y) && x.mul(up).at(0) != 0.0 {
        return Err(Error::Range);
    }
    Ok(y + 0.0) // no -0
}

/// Real coefficients times 2^-e, the largest in [2^head, 2^(head+1)), and e. `degree(l, out)` writes the pairs of degree l; it is
/// called twice for each degree. All in `CANON`. Nothing overflows; a number below 2^(-1074-head) times the largest is lost.
pub(crate) fn scaled(lmax: usize, head: i64, degree: &mut dyn FnMut(usize, &mut [Pair]), cancel: Cancel) -> Result<(RealCoeffs, i64), Error> {
    let mut r = RealCoeffs::zeros(lmax, CANON)?;
    let mut p = zeros::<Pair>(lmax + 1)?;
    let mut top = None;
    for l in 0..=lmax {
        poll(cancel)?;
        degree(l, &mut p[..=l]);
        top = p[..=l].iter().flatten().fold(top, |t, x| t.max(x.exponent()));
    }
    let e = top.unwrap_or(0) - head;
    for l in 0..=lmax {
        poll(cancel)?;
        degree(l, &mut p[..=l]);
        for (m, p) in p[..=l].iter().enumerate() {
            (r.c[tri(l, m)], r.s[tri(l, m)]) = (p[0].at(e), p[1].at(e));
        }
    }
    Ok((r, e))
}

pub(crate) fn check_degree(lmax: usize) -> Result<(), Error> {
    if lmax > MAX_DEGREE {
        return Err(Error::Degree { max: MAX_DEGREE, got: lmax });
    }
    Ok(())
}

#[inline(always)]
pub(crate) fn tri(l: usize, m: usize) -> usize {
    l * (l + 1) / 2 + m
}

/// A real function: cosine and sine coefficients for 0 <= m <= l <= lmax. All entries are finite.
#[derive(Debug, Clone, PartialEq)]
pub struct RealCoeffs {
    pub(crate) lmax: usize,
    pub(crate) conv: Convention,
    pub(crate) c: Vec<f64>,
    pub(crate) s: Vec<f64>,
}

impl RealCoeffs {
    /// All zero.
    pub fn zeros(lmax: usize, conv: Convention) -> Result<RealCoeffs, Error> {
        check_degree(lmax)?;
        let n = tri(lmax + 1, 0);
        Ok(RealCoeffs { lmax, conv, c: zeros(n)?, s: zeros(n)? })
    }

    /// From arrays in the order (0,0), (1,0), (1,1), (2,0), ...; the sine entries of order 0 must be 0.
    pub fn from_vecs(lmax: usize, conv: Convention, c: Vec<f64>, s: Vec<f64>) -> Result<RealCoeffs, Error> {
        check_degree(lmax)?;
        let n = tri(lmax + 1, 0);
        for v in [&c, &s] {
            if v.len() != n {
                return Err(Error::Length { expected: n, got: v.len() });
            }
            if let Some(index) = v.iter().position(|x| !x.is_finite()) {
                return Err(Error::NonFinite { index });
            }
        }
        if (0..=lmax).any(|l| s[tri(l, 0)] != 0.0) {
            return Err(Error::Parameter("a sine coefficient of order 0 is not 0"));
        }
        Ok(RealCoeffs { lmax, conv, c, s })
    }

    pub fn lmax(&self) -> usize {
        self.lmax
    }
    pub fn convention(&self) -> Convention {
        self.conv
    }
    /// The cosine coefficients in the order (0,0), (1,0), (1,1), (2,0), ...
    pub fn cos(&self) -> &[f64] {
        &self.c
    }
    /// The sine coefficients in the same order.
    pub fn sin(&self) -> &[f64] {
        &self.s
    }
    /// (C_lm, S_lm)
    pub fn get(&self, l: usize, m: usize) -> Result<(f64, f64), Error> {
        if m > l || l > self.lmax {
            return Err(Error::Order);
        }
        Ok((self.c[tri(l, m)], self.s[tri(l, m)]))
    }
    pub fn set(&mut self, l: usize, m: usize, c: f64, s: f64) -> Result<(), Error> {
        if m > l || l > self.lmax {
            return Err(Error::Order);
        }
        if !c.is_finite() || !s.is_finite() {
            return Err(Error::NonFinite { index: tri(l, m) });
        }
        if m == 0 && s != 0.0 {
            return Err(Error::Parameter("a sine coefficient of order 0 is not 0"));
        }
        self.c[tri(l, m)] = c;
        self.s[tri(l, m)] = s;
        Ok(())
    }

    /// out[m] = the coefficients of degree l in the convention `to`.
    pub(crate) fn wide(&self, l: usize, to: Convention, out: &mut [Pair]) {
        for ((m, f, _), o) in factors(self.conv, to, l, true).zip(out) {
            *o = [f.times(self.c[tri(l, m)]), f.times(self.s[tri(l, m)])];
        }
    }

    /// out[l + m] = the coefficients of degree l of the complex harmonics, orthonormal, with or without phase; `real`: work space.
    pub(crate) fn wide_complex(&self, l: usize, cs_phase: bool, real: &mut [Pair], out: &mut [Pair]) {
        let h = 0.5 * SQRT_2;
        self.wide(l, Convention { norm: Norm::Orthonormal, cs_phase }, real);
        out[l] = [real[0][0], Sc::default()];
        for m in 1..=l {
            let z = [real[m][0].times(h), real[m][1].times(-h)];
            let sign = if m % 2 == 0 { 1.0 } else { -1.0 };
            out[l + m] = z;
            out[l - m] = [z[0].times(sign), z[1].times(-sign)];
        }
    }

    /// Writes degree l from its coefficients in the convention `from`.
    pub(crate) fn store(&mut self, l: usize, from: Convention, p: &[Pair]) -> Result<(), Error> {
        for ((m, f, _), p) in factors(from, self.conv, l, true).zip(p) {
            self.c[tri(l, m)] = settle(f.mul(p[0]), from, self.conv)?;
            self.s[tri(l, m)] = settle(f.mul(p[1]), from, self.conv)?;
        }
        Ok(())
    }

    /// The same function in another convention.
    pub fn convert(&self, conv: Convention, cancel: Cancel) -> Result<RealCoeffs, Error> {
        let mut r = RealCoeffs::zeros(self.lmax, conv)?;
        let mut p = zeros::<Pair>(self.lmax + 1)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            self.wide(l, self.conv, &mut p);
            r.store(l, self.conv, &p)?;
        }
        Ok(r)
    }

    /// The same function as an expansion in complex harmonics, in the same convention.
    pub fn to_complex(&self, cancel: Cancel) -> Result<ComplexCoeffs, Error> {
        let mut r = ComplexCoeffs::zeros(self.lmax, self.conv)?;
        let (mut p, mut z) = (zeros::<Pair>(self.lmax + 1)?, zeros::<Pair>(2 * self.lmax + 1)?);
        for l in 0..=self.lmax {
            poll(cancel)?;
            self.wide_complex(l, self.conv.cs_phase, &mut p, &mut z);
            r.store(l, Convention { norm: Norm::Orthonormal, cs_phase: self.conv.cs_phase }, &z)?;
        }
        Ok(r)
    }
}

/// A complex function: coefficients c_lm for |m| <= l <= lmax. All entries are finite.
#[derive(Debug, Clone, PartialEq)]
pub struct ComplexCoeffs {
    pub(crate) lmax: usize,
    pub(crate) conv: Convention,
    pub(crate) v: Vec<C>,
}

impl ComplexCoeffs {
    /// All zero.
    pub fn zeros(lmax: usize, conv: Convention) -> Result<ComplexCoeffs, Error> {
        check_degree(lmax)?;
        Ok(ComplexCoeffs { lmax, conv, v: zeros((lmax + 1) * (lmax + 1))? })
    }

    /// From an array in the order (0,0), (1,-1), (1,0), (1,1), (2,-2), ...: c_lm is entry l^2 + l + m.
    pub fn from_vec(lmax: usize, conv: Convention, v: Vec<C>) -> Result<ComplexCoeffs, Error> {
        check_degree(lmax)?;
        let n = (lmax + 1) * (lmax + 1);
        if v.len() != n {
            return Err(Error::Length { expected: n, got: v.len() });
        }
        if let Some(index) = v.iter().position(|x| !x.re.is_finite() || !x.im.is_finite()) {
            return Err(Error::NonFinite { index });
        }
        Ok(ComplexCoeffs { lmax, conv, v })
    }

    pub fn lmax(&self) -> usize {
        self.lmax
    }
    pub fn convention(&self) -> Convention {
        self.conv
    }
    /// Entry l^2 + l + m is c_lm.
    pub fn values(&self) -> &[C] {
        &self.v
    }
    fn index(&self, l: usize, m: isize) -> Result<usize, Error> {
        if l > self.lmax || m.unsigned_abs() > l {
            return Err(Error::Order);
        }
        Ok(((l * l + l) as isize + m) as usize)
    }
    pub fn get(&self, l: usize, m: isize) -> Result<C, Error> {
        Ok(self.v[self.index(l, m)?])
    }
    pub fn set(&mut self, l: usize, m: isize, z: C) -> Result<(), Error> {
        let i = self.index(l, m)?;
        if !z.re.is_finite() || !z.im.is_finite() {
            return Err(Error::NonFinite { index: i });
        }
        self.v[i] = z;
        Ok(())
    }

    /// out[l + m] = the coefficients of degree l in the convention `to`.
    pub(crate) fn wide(&self, l: usize, to: Convention, out: &mut [Pair]) {
        let v = &self.v[l * l..(l + 1) * (l + 1)];
        for (m, up, down) in factors(self.conv, to, l, false) {
            out[l + m] = [up.times(v[l + m].re), up.times(v[l + m].im)];
            out[l - m] = [down.times(v[l - m].re), down.times(v[l - m].im)];
        }
    }

    /// out[m] = the cosine and sine coefficients of degree l of the real part (`part` = 0) or the imaginary part (1) of the function,
    /// orthonormal, with or without phase; `z`: work space.
    pub(crate) fn wide_real(&self, l: usize, cs_phase: bool, part: usize, z: &mut [Pair], out: &mut [Pair]) {
        self.wide(l, Convention { norm: Norm::Orthonormal, cs_phase }, z);
        out[0] = [z[l][part], Sc::default()];
        let h = 0.5 * SQRT_2;
        for m in 1..=l {
            // f = c_m Y_m + c_-m (-1)^m conj Y_m, and Y_m = (C function + i S function)/sqrt 2
            let q = if m % 2 == 0 { h } else { -h };
            let (p, n) = (z[l + m].map(|x| x.times(h)), z[l - m].map(|x| x.times(q)));
            out[m] = if part == 0 { [p[0].add(n[0]), n[1].add(p[1].times(-1.0))] } else { [p[1].add(n[1]), p[0].add(n[0].times(-1.0))] };
        }
    }

    /// Writes degree l from its coefficients in the convention `from`.
    pub(crate) fn store(&mut self, l: usize, from: Convention, p: &[Pair]) -> Result<(), Error> {
        for (m, up, down) in factors(from, self.conv, l, false) {
            for (j, f) in [(l + m, up), (l - m, down)] {
                self.v[l * l + j] = C::new(settle(f.mul(p[j][0]), from, self.conv)?, settle(f.mul(p[j][1]), from, self.conv)?);
            }
        }
        Ok(())
    }

    /// The same function in another convention.
    pub fn convert(&self, conv: Convention, cancel: Cancel) -> Result<ComplexCoeffs, Error> {
        let mut r = ComplexCoeffs::zeros(self.lmax, conv)?;
        let mut p = zeros::<Pair>(2 * self.lmax + 1)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            self.wide(l, self.conv, &mut p);
            r.store(l, self.conv, &p)?;
        }
        Ok(r)
    }

    /// The real and the imaginary part of the function, each as cosine and sine coefficients in the same convention.
    pub fn to_real(&self, cancel: Cancel) -> Result<(RealCoeffs, RealCoeffs), Error> {
        let mut r = [RealCoeffs::zeros(self.lmax, self.conv)?, RealCoeffs::zeros(self.lmax, self.conv)?];
        let (mut p, mut z) = (zeros::<Pair>(self.lmax + 1)?, zeros::<Pair>(2 * self.lmax + 1)?);
        for l in 0..=self.lmax {
            poll(cancel)?;
            for (part, r) in r.iter_mut().enumerate() {
                self.wide_real(l, self.conv.cs_phase, part, &mut z, &mut p);
                r.store(l, Convention { norm: Norm::Orthonormal, cs_phase: self.conv.cs_phase }, &p)?;
            }
        }
        let [g, h] = r;
        Ok((g, h))
    }
}

mod sealed {
    use super::Pair;
    use crate::{scaled::Sc, Cancel, Error};
    /// Only this crate can make a `Key`, so only this crate can call the methods of `Sealed`: they don't check their arguments. (Without
    /// it any program could call them through a bound `E: Expansion`, although the trait can't be named outside.)
    #[derive(Clone, Copy)]
    pub struct Key(());
    pub(crate) const KEY: Key = Key(());

    pub trait Sealed: Sized {
        /// The number of pairs that `ortho` writes for degree l.
        fn orders(l: usize, key: Key) -> usize;
        /// The coefficients of degree l <= lmax in the orthonormal convention: (C_lm, S_lm) or (re, im) of c_lm. `out` has `orders(l)` pairs.
        fn ortho(&self, l: usize, out: &mut [Pair], key: Key);
        /// The integral of f conj g over the parts with the coefficients a and b, which come from `ortho`.
        fn product(a: &[Pair], b: &[Pair], key: Key) -> Pair;
        /// Every stored number x of degree l becomes x a/b with (a, b) = `factors[l]`, l = 0..=lmax.
        fn map_degrees(&self, factors: &[(Sc, f64)], cancel: Cancel, key: Key) -> Result<Self, Error>;
        /// The numbers stored at the same place of `self` and `other` become a x + b y. `same` holds for the two.
        fn combine(&self, a: f64, other: &Self, b: f64, cancel: Cancel, key: Key) -> Result<Self, Error>;
    }
}
pub(crate) use sealed::KEY;
use sealed::Key;

/// What the spectral functions need from an expansion; implemented by `RealCoeffs` and `ComplexCoeffs`, and by no other type.
///
/// The three methods here are all there is to call:
/// ```
/// use spherical_harmonics::*;
/// fn cut<E: Expansion>(f: &E) -> Result<E, Error> {
///     assert_eq!(f.convention(), Convention::default());
///     f.resized(f.lmax() - 1)
/// }
/// assert_eq!(cut(&RealCoeffs::zeros(3, Convention::default())?)?.lmax(), 2);
/// # Ok::<(), Error>(())
/// ```
/// The working methods don't check their arguments and can't be called from outside. Each of these must not compile:
/// ```compile_fail
/// use spherical_harmonics::*;
/// fn t<E: Expansion>(f: &E) { let _ = f.combine(1.0, f, 1.0); }
/// ```
/// ```compile_fail
/// use spherical_harmonics::*;
/// fn t<E: Expansion>(f: &E) { let _ = f.map_degrees(&[]); }
/// ```
/// ```compile_fail
/// use spherical_harmonics::*;
/// fn t<E: Expansion>(f: &E) { f.ortho(99, &mut [Default::default(); 9]); }
/// ```
/// ```compile_fail
/// use spherical_harmonics::*;
/// fn t<E: Expansion>() -> usize { E::orders(usize::MAX) }
/// ```
pub trait Expansion: Sized + Clone + sealed::Sealed {
    fn lmax(&self) -> usize;
    fn convention(&self) -> Convention;
    /// The same expansion cut or filled with zeros to degree `lmax`.
    fn resized(&self, lmax: usize) -> Result<Self, Error>;
}

/// Err unless the two expansions can be used together.
pub(crate) fn same<E: Expansion>(f: &E, g: &E) -> Result<(), Error> {
    if f.convention() != g.convention() {
        return Err(Error::ConventionMismatch);
    }
    if f.lmax() != g.lmax() {
        return Err(Error::DegreeMismatch);
    }
    Ok(())
}

/// a f + b g; both in the same convention and of the same degree. In the unnormalised convention this and the operators on degrees
/// (`filter`, `heat_smooth`, ...) answer `Range` where a coefficient becomes too small for f64 but the function doesn't (SPEC.md, section 1).
pub fn linear_combination<E: Expansion>(a: f64, f: &E, b: f64, g: &E, cancel: Cancel) -> Result<E, Error> {
    same(f, g)?;
    if !a.is_finite() || !b.is_finite() {
        return Err(Error::Parameter("the factors must be finite"));
    }
    f.combine(a, g, b, cancel, KEY)
}

/// a x + b y
fn mixed(a: f64, x: f64, b: f64, y: f64) -> Sc {
    Sc::new(a).times(x).add(Sc::new(b).times(y))
}

/// x a/b
fn scaled_by(x: f64, (a, b): (Sc, f64)) -> Sc {
    a.times(x).over(b)
}

impl RealCoeffs {
    /// The expansion whose numbers at the place i, which is of degree l, are f(l, i).
    fn computed(&self, cancel: Cancel, f: &dyn Fn(usize, usize) -> Pair) -> Result<RealCoeffs, Error> {
        let mut r = RealCoeffs::zeros(self.lmax, self.conv)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            for (m, up, _) in factors(self.conv, CANON, l, true) {
                let i = tri(l, m);
                let p = f(l, i);
                (r.c[i], r.s[i]) = (kept(p[0], self.conv, up)?, kept(p[1], self.conv, up)?);
            }
        }
        Ok(r)
    }
}

impl ComplexCoeffs {
    /// The expansion whose number at the place i, which is of degree l, is f(l, i).
    fn computed(&self, cancel: Cancel, f: &dyn Fn(usize, usize) -> Pair) -> Result<ComplexCoeffs, Error> {
        let mut r = ComplexCoeffs::zeros(self.lmax, self.conv)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            for (m, up, down) in factors(self.conv, CANON, l, false) {
                for (i, up) in [(l * l + l + m, up), (l * l + l - m, down)] {
                    let p = f(l, i);
                    r.v[i] = C::new(kept(p[0], self.conv, up)?, kept(p[1], self.conv, up)?);
                }
            }
        }
        Ok(r)
    }
}

impl sealed::Sealed for RealCoeffs {
    fn orders(l: usize, _: Key) -> usize {
        l + 1
    }
    fn ortho(&self, l: usize, out: &mut [Pair], _: Key) {
        self.wide(l, Convention { norm: Norm::Orthonormal, cs_phase: self.conv.cs_phase }, out);
    }
    fn product(a: &[Pair], b: &[Pair], _: Key) -> Pair {
        [a.iter().flatten().zip(b.iter().flatten()).fold(Sc::default(), |s, (x, y)| s.add(x.mul(*y))), Sc::default()]
    }
    fn map_degrees(&self, factors: &[(Sc, f64)], cancel: Cancel, _: Key) -> Result<Self, Error> {
        self.computed(cancel, &|l, i| [scaled_by(self.c[i], factors[l]), scaled_by(self.s[i], factors[l])])
    }
    fn combine(&self, a: f64, o: &Self, b: f64, cancel: Cancel, _: Key) -> Result<Self, Error> {
        self.computed(cancel, &|_, i| [mixed(a, self.c[i], b, o.c[i]), mixed(a, self.s[i], b, o.s[i])])
    }
}

impl Expansion for RealCoeffs {
    fn lmax(&self) -> usize {
        self.lmax
    }
    fn convention(&self) -> Convention {
        self.conv
    }
    fn resized(&self, lmax: usize) -> Result<Self, Error> {
        let mut r = RealCoeffs::zeros(lmax, self.conv)?;
        let n = r.c.len().min(self.c.len());
        r.c[..n].copy_from_slice(&self.c[..n]);
        r.s[..n].copy_from_slice(&self.s[..n]);
        Ok(r)
    }
}

impl sealed::Sealed for ComplexCoeffs {
    fn orders(l: usize, _: Key) -> usize {
        2 * l + 1
    }
    fn ortho(&self, l: usize, out: &mut [Pair], _: Key) {
        self.wide(l, Convention { norm: Norm::Orthonormal, cs_phase: self.conv.cs_phase }, out);
    }
    fn product(a: &[Pair], b: &[Pair], _: Key) -> Pair {
        a.iter().zip(b).fold([Sc::default(); 2], |s, (x, y)| {
            [s[0].add(x[0].mul(y[0])).add(x[1].mul(y[1])), s[1].add(x[1].mul(y[0])).add(x[0].mul(y[1]).times(-1.0))]
        })
    }
    fn map_degrees(&self, factors: &[(Sc, f64)], cancel: Cancel, _: Key) -> Result<Self, Error> {
        self.computed(cancel, &|l, i| [scaled_by(self.v[i].re, factors[l]), scaled_by(self.v[i].im, factors[l])])
    }
    fn combine(&self, a: f64, o: &Self, b: f64, cancel: Cancel, _: Key) -> Result<Self, Error> {
        self.computed(cancel, &|_, i| [mixed(a, self.v[i].re, b, o.v[i].re), mixed(a, self.v[i].im, b, o.v[i].im)])
    }
}

impl Expansion for ComplexCoeffs {
    fn lmax(&self) -> usize {
        self.lmax
    }
    fn convention(&self) -> Convention {
        self.conv
    }
    fn resized(&self, lmax: usize) -> Result<Self, Error> {
        let mut r = ComplexCoeffs::zeros(lmax, self.conv)?;
        let n = r.v.len().min(self.v.len());
        r.v[..n].copy_from_slice(&self.v[..n]);
        Ok(r)
    }
}
