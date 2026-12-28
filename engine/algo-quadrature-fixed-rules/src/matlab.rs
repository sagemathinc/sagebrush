//! `trapz` and `cumtrapz` with MATLAB's arguments: arrays in column-major order, dimensions from 1.
use crate::{cumulative_trapezoid, filled, trapezoid, Error, Samples, Spacing};

/// Values in column-major order and their size vector
pub type Array = (Vec<f64>, Vec<usize>);

struct Call {
    /// the size vector backwards: the same array in C order
    shape: Vec<usize>,
    axis: usize,
    /// the dimension, from 0; None beyond the array's
    dim: Option<usize>,
}
fn call(y: &[f64], size: &[usize], dim: Option<usize>) -> Result<Call, Error> {
    let total = if size.contains(&0) { Some(0) } else { size.iter().try_fold(1usize, |a, &b| a.checked_mul(b)) };
    if size.len() < 2 || total != Some(y.len()) {
        return Err(Error::Shape);
    }
    let d = match dim {
        Some(0) => return Err(Error::Shape),
        Some(d) => d - 1,
        None => size.iter().position(|&s| s != 1).unwrap_or(0),
    };
    let inside = d < size.len();
    Ok(Call { shape: size.iter().rev().copied().collect(), axis: if inside { size.len() - 1 - d } else { 0 }, dim: inside.then_some(d) })
}
fn spacing(x: Option<&[f64]>) -> Spacing<'_> {
    match x {
        None => Spacing::Step(1.0),
        Some([h]) => Spacing::Step(*h),
        Some(x) => Spacing::Points(x),
    }
}
/// A dimension beyond the array's has size 1: X can only be one number
fn beyond(x: Option<&[f64]>, y: &[f64], size: &[usize]) -> Result<Array, Error> {
    if x.is_some_and(|x| x.len() != 1) {
        return Err(Error::Shape);
    }
    Ok((filled(0.0, y.len())?, size.to_vec()))
}

/// trapz(Y), trapz(X, Y), trapz(Y, dim), trapz(X, Y, dim)
pub fn trapz(x: Option<&[f64]>, y: &[f64], size: &[usize], dim: Option<usize>, cancel: &dyn Fn() -> bool) -> Result<Array, Error> {
    let c = call(y, size, dim)?;
    let Some(d) = c.dim else { return beyond(x, y, size) };
    let r = trapezoid(&Samples { y, shape: &c.shape, axis: c.axis as isize }, spacing(x), cancel)?;
    let mut size = size.to_vec();
    size[d] = 1;
    Ok((r, size))
}

/// cumtrapz(Y), cumtrapz(X, Y), cumtrapz(Y, dim), cumtrapz(X, Y, dim)
pub fn cumtrapz(x: Option<&[f64]>, y: &[f64], size: &[usize], dim: Option<usize>, cancel: &dyn Fn() -> bool) -> Result<Array, Error> {
    let c = call(y, size, dim)?;
    let Some(d) = c.dim else { return beyond(x, y, size) };
    if y.is_empty() {
        let fits = x.is_none_or(|x| x.len() == 1 || x.len() == size[d]);
        return if fits { Ok((Vec::new(), size.to_vec())) } else { Err(Error::Shape) };
    }
    let r = cumulative_trapezoid(&Samples { y, shape: &c.shape, axis: c.axis as isize }, spacing(x), true, cancel)?;
    Ok((r, size.to_vec()))
}
