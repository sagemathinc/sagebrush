//! Is the pencil regular, by more than rounding? (SPEC.md, "Singular pencils")

use crate::pencil::Pencil;
use crate::scalar::{norm, Scalar};
use crate::types::{Cancel, QzError, Regularity, ULP};

/// Angles of the sampled points (c, s) = (cos, sin): 1/2 + k g mod pi with g = pi (sqrt(5) - 1)/2, so that no
/// two coincide and none is on an axis (the nearest is 0.04 away from one).
const POINTS: usize = 8;

pub(crate) fn regularity<F: Scalar>(p: &Pencil<F>, cancel: Cancel) -> Result<Regularity, QzError> {
    let n = p.n;
    let tol = 10.0 * n as f64 * ULP;
    let mut distance = 0.0f64;
    if n == 0 {
        return Ok(Regularity { distance: 1.0, tol, singular: false });
    }
    let (na, nb) = (norm(&p.h), norm(&p.t));
    for k in 0..POINTS {
        let pi = core::f64::consts::PI;
        let angle = (0.5 + k as f64 * pi * 0.5 * (5f64.sqrt() - 1.0)) % pi;
        let (s, c) = angle.sin_cos();
        let (wa, wb) = (if na > 0.0 { s / na } else { 0.0 }, if nb > 0.0 { c / nb } else { 0.0 });
        distance = distance.max(smallest(p, wa, wb, tol, cancel)?);
        if distance > tol {
            break;
        }
    }
    Ok(Regularity { distance, tol, singular: distance <= tol })
}

/// 1 / ||M^-1||_F for the Hessenberg matrix M = wa H - wb T, or 0 when R's diagonal shows that it is at most tol (then
/// this point proves nothing).
fn smallest<F: Scalar>(p: &Pencil<F>, wa: f64, wb: f64, tol: f64, cancel: Cancel) -> Result<f64, QzError> {
    let n = p.n;
    // M = Q R by rotations of the rows k, k+1; R by columns
    let mut r = vec![F::ZERO; n * n];
    let mut rot: Vec<(f64, F)> = Vec::with_capacity(n);
    for j in 0..n {
        let top = (j + 2).min(n);
        let col = &mut r[j * n..j * n + n];
        for i in 0..top {
            col[i] = p.h(i, j).scale(wa) - p.t(i, j).scale(wb);
        }
        for (k, &(c, s)) in rot.iter().enumerate() {
            let (x, y) = (col[k], col[k + 1]);
            col[k] = x.scale(c) + s * y;
            col[k + 1] = y.scale(c) - s.conj() * x;
        }
        if j + 1 < n {
            let (c, s, d) = F::rotation(col[j], col[j + 1]);
            col[j] = d;
            col[j + 1] = F::ZERO;
            rot.push((c, s));
        }
        // 1/||R^-1|| <= |r_jj|
        let d = col[j].modulus();
        if d <= tol {
            return Ok(0.0);
        }
    }
    // the columns of R^-1
    let mut sum = 0.0f64;
    let mut x = vec![F::ZERO; n];
    for j in 0..n {
        if j % 16 == 0 && cancel() {
            return Err(QzError::Cancelled);
        }
        x[..=j].iter_mut().for_each(|v| *v = F::ZERO);
        x[j] = F::ONE;
        for k in (0..=j).rev() {
            let col = &r[k * n..k * n + k + 1];
            // x_k / r_kk = x_k conj(r_kk) / |r_kk|^2 (|r_kk| is between tol and 2)
            let d = col[k].modulus();
            let y = (x[k] * col[k].conj()).scale(1.0 / (d * d));
            x[k] = y;
            if y != F::ZERO {
                for (u, &v) in x[..k].iter_mut().zip(col) {
                    *u = *u - v * y;
                }
            }
        }
        let c = norm(&x[..=j]);
        sum = sum.hypot(c);
    }
    let d = 1.0 / sum;
    // (an overflow in R^-1 gives 0 or NaN: not regular)
    Ok(if d.is_finite() { d } else { 0.0 })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// R^-1 leaves the doubles, with inf - inf on the way, though every pivot is above the tolerance: not regular.
    #[test]
    fn an_overflow_in_the_inverse_is_not_regular() {
        let n = 40;
        let mut p = Pencil::<f64> { n, h: vec![0.0; n * n], t: vec![0.0; n * n], q: Vec::new(), z: Vec::new() };
        for j in 0..n {
            for i in 0..=j {
                p.h[i + j * n] = if i == j { 1e-12 } else if (i * j) % 3 == 0 { -1.0 } else { 1.0 };
            }
        }
        assert_eq!(smallest(&p, 1.0, 0.0, 1e-13, &never), Ok(0.0));
        assert!(smallest(&p, 1.0, 1.0, 1e-13, &never).is_ok_and(|d| d == 0.0));
    }
}
