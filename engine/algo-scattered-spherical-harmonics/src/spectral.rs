//! Operations on the degrees of an expansion: spectra, filters, the Laplacian, distances.
use crate::conv::{same, Expansion, Pair, KEY};
use crate::fft::C;
use crate::scaled::Sc;
use crate::{poll, zeros, Cancel, Error};
use std::f64::consts::{LN_2, PI};

/// What the sum over the degrees of a spectrum is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerNorm {
    /// The integral of |f|^2 over the sphere: S(l) = sum_m |c_lm|^2 with orthonormal harmonics.
    Energy,
    /// The mean of |f|^2 over the sphere: S(l)/(4 pi).
    Power,
    /// S(l)/(4 pi (2l+1)): the mean over the orders. Its sum has no meaning.
    PerCoefficient,
}

fn norm_factor(norm: PowerNorm, l: usize) -> f64 {
    match norm {
        PowerNorm::Energy => 1.0,
        PowerNorm::Power => 0.25 / PI,
        PowerNorm::PerCoefficient => 0.25 / PI / (2 * l + 1) as f64,
    }
}

/// Calls `put` with every degree l and the orthonormal coefficients of f and g of this degree. They and all sums of their products have
/// a wide exponent: a product can be an ordinary number although one factor is tiny beside the others of its expansion.
fn products<E: Expansion>(f: &E, g: &E, cancel: Cancel, mut put: impl FnMut(usize, &[Pair], &[Pair]) -> Result<(), Error>) -> Result<(), Error> {
    same(f, g)?;
    let n = E::orders(f.lmax(), KEY);
    let (mut a, mut b) = (zeros::<Pair>(n)?, zeros::<Pair>(n)?);
    for l in 0..=f.lmax() {
        poll(cancel)?;
        let n = E::orders(l, KEY);
        f.ortho(l, &mut a[..n], KEY);
        g.ortho(l, &mut b[..n], KEY);
        put(l, &a[..n], &b[..n])?;
    }
    Ok(())
}

fn complex(z: Pair) -> Result<C, Error> {
    Ok(C::new(z[0].finite()?, z[1].finite()?))
}

/// S_fg(l) = sum_m f_lm conj g_lm for l = 0..=lmax, in the orthonormal convention times the factor of `norm`.
/// For real functions the imaginary parts are 0.
pub fn cross_spectrum<E: Expansion>(f: &E, g: &E, norm: PowerNorm, cancel: Cancel) -> Result<Vec<C>, Error> {
    let mut out = zeros::<C>(f.lmax() + 1)?;
    products(f, g, cancel, |l, a, b| {
        let w = norm_factor(norm, l);
        out[l] = complex(E::product(a, b, KEY).map(|x| x.times(w)))?;
        Ok(())
    })?;
    Ok(out)
}

/// S_ff(l) for l = 0..=lmax.
pub fn power_spectrum<E: Expansion>(f: &E, norm: PowerNorm, cancel: Cancel) -> Result<Vec<f64>, Error> {
    Ok(cross_spectrum(f, f, norm, cancel)?.into_iter().map(|z| z.re).collect())
}

/// |S_fg(l)|^2/(S_ff(l) S_gg(l)), between 0 and 1; `None` where f or g has no part of degree l.
/// With one pair of functions and no averaging over degrees, degree 0 always gives 1.
pub fn coherence<E: Expansion>(f: &E, g: &E, cancel: Cancel) -> Result<Vec<Option<f64>>, Error> {
    let mut out = zeros::<Option<f64>>(f.lmax() + 1)?;
    products(f, g, cancel, |l, a, b| {
        let (aa, bb, ab) = (E::product(a, a, KEY)[0], E::product(b, b, KEY)[0], E::product(a, b, KEY));
        if aa.exponent().is_some() && bb.exponent().is_some() {
            let top = ab[0].mul(ab[0]).add(ab[1].mul(ab[1]));
            out[l] = Some(top.mul(aa.mul(bb).recip()).at(0).min(1.0));
        }
        Ok(())
    })?;
    Ok(out)
}

/// The integral of f conj g over the sphere (Parseval).
pub fn inner_product<E: Expansion>(f: &E, g: &E, cancel: Cancel) -> Result<C, Error> {
    let mut s = [Sc::default(); 2];
    products(f, g, cancel, |_, a, b| {
        let z = E::product(a, b, KEY);
        s = [s[0].add(z[0]), s[1].add(z[1])];
        Ok(())
    })?;
    complex(s)
}

/// The mean of f over the sphere.
pub fn mean<E: Expansion>(f: &E) -> Result<C, Error> {
    let mut c = [[Sc::default(); 2]];
    f.ortho(0, &mut c, KEY);
    complex(c[0].map(|x| x.times(0.5 / PI.sqrt())))
}

/// The L2 distance sqrt(integral |f - g|^2).
pub fn distance<E: Expansion>(f: &E, g: &E, cancel: Cancel) -> Result<f64, Error> {
    let mut s = Sc::default();
    products(f, g, cancel, |_, a, b| {
        for (x, y) in a.iter().flatten().zip(b.iter().flatten()) {
            let d = x.add(y.times(-1.0));
            s = s.add(d.mul(d));
        }
        Ok(())
    })?;
    s.sqrt().finite()
}

/// sqrt(sum_l (|f_l| - |g_l|)^2) with the L2 norms of the parts of degree l (Kazhdan, Funkhouser, Rusinkiewicz 2003).
/// It doesn't change when f or g is rotated, and is at most the L2 distance of f and any rotated g.
pub fn invariant_distance<E: Expansion>(f: &E, g: &E, cancel: Cancel) -> Result<f64, Error> {
    let mut s = Sc::default();
    products(f, g, cancel, |_, a, b| {
        let d = E::product(a, a, KEY)[0].sqrt().add(E::product(b, b, KEY)[0].sqrt().times(-1.0));
        s = s.add(d.mul(d));
        Ok(())
    })?;
    s.sqrt().finite()
}

/// Multiplies degree l by `factors[l]`; there must be lmax + 1 factors.
pub fn filter<E: Expansion>(f: &E, factors: &[f64], cancel: Cancel) -> Result<E, Error> {
    if factors.len() != f.lmax() + 1 {
        return Err(Error::Length { expected: f.lmax() + 1, got: factors.len() });
    }
    if let Some(index) = factors.iter().position(|x| !x.is_finite()) {
        return Err(Error::NonFinite { index });
    }
    by_degree(f, cancel, |l| (Sc::new(factors[l]), 1.0))
}

/// Multiplies degree l by a/b with (a, b) = g(l).
fn by_degree<E: Expansion>(f: &E, cancel: Cancel, g: impl Fn(usize) -> (Sc, f64)) -> Result<E, Error> {
    let mut factors = zeros::<(Sc, f64)>(f.lmax() + 1)?;
    factors.iter_mut().enumerate().for_each(|(l, x)| *x = g(l));
    f.map_degrees(&factors, cancel, KEY)
}

fn eigen(l: usize) -> f64 {
    (l * (l + 1)) as f64
}

/// The heat kernel for the time t >= 0: degree l is multiplied by exp(-l(l+1) t).
pub fn heat_smooth<E: Expansion>(f: &E, t: f64, cancel: Cancel) -> Result<E, Error> {
    if !(t >= 0.0 && t.is_finite()) {
        return Err(Error::Parameter("the time must be finite and not negative"));
    }
    by_degree(f, cancel, |l| {
        // as a power: the exponential alone can be below the range of f64 while the product is not. From 1e5 on every product is 0 in
        // f64, also as an orthonormal coefficient: the factor of the conventions is at most exp(33000)
        let a = (eigen(l) * t).min(1e5);
        let n = (a / 500.0).ceil().max(4.0);
        (Sc::new((-a / n).exp()).powi(n as usize), 1.0)
    })
}

/// The width of a Gaussian, in radians.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum GaussianWidth {
    /// The standard deviation.
    Sigma(f64),
    /// The full width at half maximum, sigma sqrt(8 ln 2).
    Fwhm(f64),
}

/// Gaussian smoothing: degree l is multiplied by exp(-l(l+1) sigma^2/2), the heat kernel with t = sigma^2/2.
pub fn gaussian_smooth<E: Expansion>(f: &E, width: GaussianWidth, cancel: Cancel) -> Result<E, Error> {
    let sigma = match width {
        GaussianWidth::Sigma(s) => s,
        GaussianWidth::Fwhm(w) => w / (8.0 * LN_2).sqrt(),
    };
    if !(sigma >= 0.0 && sigma.is_finite()) {
        return Err(Error::Parameter("the width must be finite and not negative"));
    }
    // (beyond 1e154 the square is no f64; every degree above 0 is long gone then)
    heat_smooth(f, (0.5 * sigma * sigma).min(f64::MAX), cancel)
}

/// The Laplace-Beltrami operator: degree l is multiplied by -l(l+1).
pub fn laplacian<E: Expansion>(f: &E, cancel: Cancel) -> Result<E, Error> {
    by_degree(f, cancel, |l| (Sc::new(-eigen(l)), 1.0))
}

/// The answer of `poisson`.
#[derive(Debug, Clone, PartialEq)]
pub struct Poisson<E> {
    /// The solution with mean 0.
    pub solution: E,
    /// The mean of the right hand side, which was subtracted.
    pub removed_mean: C,
}

/// Solves Laplacian u = f - mean(f) with mean(u) = 0: degree l >= 1 is divided by -l(l+1).
pub fn poisson<E: Expansion>(f: &E, cancel: Cancel) -> Result<Poisson<E>, Error> {
    Ok(Poisson { solution: by_degree(f, cancel, |l| if l == 0 { (Sc::default(), 1.0) } else { (Sc::new(-1.0), eigen(l)) })?, removed_mean: mean(f)? })
}
