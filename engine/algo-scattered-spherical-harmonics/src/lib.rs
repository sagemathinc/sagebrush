//! Spherical harmonics: analysis and synthesis on grids and at points, gradient and vector harmonics,
//! weighted (ridge) least squares fits, spectra, filters, the Laplacian, rotation. SPEC.md has the definitions.
//!
//! Errors are values (no input is known that makes a function panic), and long loops ask `cancel` whether to stop.

mod conv;
mod error;
mod fft;
mod grid;
mod legendre;
mod many;
mod rotate;
mod scaled;
mod scatter;
mod spectral;
mod transform;

pub use conv::{linear_combination, ComplexCoeffs, Convention, Expansion, Norm, RealCoeffs};
pub use error::Error;
pub use fft::Complex;
pub use grid::{Grid, GridKind};
pub use legendre::{legendre, Legendre};
pub use many::{legendre_at, legendre_table};
pub use rotate::{wigner_d, Rotation};
pub use scatter::{fit, Fit, Penalty, SearchEnd};
pub use spectral::{
    coherence, cross_spectrum, distance, filter, gaussian_smooth, heat_smooth, inner_product, invariant_distance, laplacian, mean,
    poisson, power_spectrum, GaussianWidth, Poisson, PowerNorm,
};
pub use transform::{
    analyze, analyze_complex, analyze_vector, gradient_at, gradient_on_grid, synthesize, synthesize_at, synthesize_at_complex,
    synthesize_complex, vector_at, vector_on_grid, AngleUnit, Points, VectorCoeffs, VectorField,
};

// The bounds of the index arithmetic, which must be right where an address has 32 bits (wasm32). Work and memory have no bound here.

/// The largest degree of an expansion: the squares of 2 (degree + 1) are 32-bit numbers. (Its coefficients take 16 GB.)
pub const MAX_DEGREE: usize = (1 << 15) - 2;
/// The largest degree where only one order, or one element, is computed: sums of four degrees are 32-bit numbers.
pub const MAX_SINGLE_DEGREE: usize = 1 << 29;
/// The largest number of values on a grid, or of entries of the matrix of a fit: as many f64 as 32-bit addresses can tell apart.
pub const MAX_VALUES: usize = 1 << 29;
/// The largest number of latitudes of a grid: its square, which the weights need, is a 32-bit number.
pub const MAX_LATITUDES: usize = (1 << 16) - 1;
/// The largest number of longitudes of a grid: the padded length of the Fourier transform is a 32-bit number.
pub const MAX_LONGITUDES: usize = 1 << 30;

/// A cancel check: return true to stop; the call then answers `Err(Error::Cancelled)`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A cancel check that never stops.
pub fn never() -> bool {
    false
}

pub(crate) fn zeros<T: Clone + Default>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    v.resize(n, T::default());
    Ok(v)
}

/// The angle x, brought to [-pi, pi] if it is outside [-2 pi, 2 pi]: m times a large angle has lost the digits that count.
pub(crate) fn wrap(x: f64) -> f64 {
    if x.abs() <= 2.0 * std::f64::consts::PI {
        x
    } else {
        let (s, c) = x.sin_cos();
        s.atan2(c)
    }
}

/// Asks `cancel` once for about so many elementary steps (a few milliseconds), however they are spread over the calls.
pub(crate) struct Pace<'a> {
    cancel: Cancel<'a>,
    done: usize,
}

impl<'a> Pace<'a> {
    const STEPS: usize = 1 << 21;

    pub(crate) fn new(cancel: Cancel<'a>) -> Pace<'a> {
        Pace { cancel, done: 0 }
    }

    /// Before a piece of work of so many steps.
    #[inline]
    pub(crate) fn step(&mut self, steps: usize) -> Result<(), Error> {
        self.done = self.done.saturating_add(steps);
        if self.done < Pace::STEPS {
            return Ok(());
        }
        self.done = 0;
        poll(self.cancel)
    }
}

pub(crate) fn poll(cancel: Cancel) -> Result<(), Error> {
    if cancel() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}
