//! What scipy.interpolate.AAA does with its input before the algorithm starts.

use crate::scalar::Scalar;
use crate::rational::before;
use crate::types::{filled, pass, sort_polled, AaaError, Cancel, Options};

/// SciPy's default options in our terms: rtol = eps^0.75, max_terms = 100, clean_up with 1e-13. (Its clean-up compares
/// with the geometric mean of |f|, ours with the maximum: SPEC.md, "Front ends".)
pub fn scipy_options() -> Options {
    Options { tol: f64::EPSILON.powf(0.75), mmax: 100, clean_up: Some(1e-13) }
}

/// The samples as SciPy uses them: those with a NaN or infinite value left out, sorted by real, then imaginary part,
/// of equal points the first. A point that is NaN or infinite is an error.
pub fn scipy_samples<T: Scalar>(z: &[T], f: &[T], cancel: Cancel) -> Result<(Vec<T>, Vec<T>), AaaError> {
    if z.len() != f.len() {
        return Err(AaaError::Length { points: z.len(), values: f.len() });
    }
    pass(z.len(), cancel, |index| if z[index].finite() { Ok(()) } else { Err(AaaError::NotFinite { index }) })?;
    let mut idx = filled(z.len(), 0usize)?;
    idx.iter_mut().enumerate().for_each(|(i, x)| *x = i);
    idx.retain(|&i| f[i].finite());
    sort_polled(&mut idx, |i, j| before(z, i, j), cancel)?;
    idx.dedup_by(|b, a| z[*a] == z[*b]);
    let pick = |v: &[T]| {
        let mut out = filled(idx.len(), T::default())?;
        pass(idx.len(), cancel, |k| {
            out[k] = v[idx[k]];
            Ok(())
        })?;
        Ok(out)
    };
    Ok((pick(z)?, pick(f)?))
}
