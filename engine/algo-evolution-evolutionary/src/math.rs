//! Elementary functions with the same bits on every platform.
use sagebrush_glibm as glibm;

#[inline]
pub(crate) fn ln(x: f64) -> f64 {
    glibm::log(x)
}

#[inline]
pub(crate) fn pow(x: f64, y: f64) -> f64 {
    glibm::pow(x, y)
}

#[inline]
pub(crate) fn exp(x: f64) -> f64 {
    glibm::pow(std::f64::consts::E, x)
}

pub(crate) fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    let (big, small) = if a > b { (a, b) } else { (b, a) };
    if big == 0.0 {
        return 0.0;
    }
    let r = small / big;
    big * (1.0 + r * r).sqrt()
}

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut lanes = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            lanes[i] += x[i] * y[i];
        }
    }
    let half = [lanes[0] + lanes[4], lanes[1] + lanes[5], lanes[2] + lanes[6], lanes[3] + lanes[7]];
    (half[0] + half[2]) + (half[1] + half[3]) + tail
}

/// y += a x
pub(crate) fn axpy(a: f64, x: &[f64], y: &mut [f64]) {
    for (v, u) in y.iter_mut().zip(x) {
        *v += a * u;
    }
}
