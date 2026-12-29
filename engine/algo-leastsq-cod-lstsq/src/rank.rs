//! Rank decisions on a triangular factor.

use crate::scalar::{dotc, scale2, Scalar};
use crate::types::{zeros, LsError};

/// |x| for any finite x
pub(crate) fn abs<T: Scalar>(x: T) -> f64 {
    if T::COMPLEX {
        x.re().hypot(x.im())
    } else {
        x.re().abs()
    }
}

/// One step of incremental condition estimation (Bischof 1990; LAPACK's zlaic1): for a unit vector x with
/// ||x^H L|| = est (L lower triangular, est an estimate of its largest or smallest singular value), alpha = x^H w and
/// the new row (w^H, gamma), the unit vector (s x, c) that makes the new product largest or smallest, and its norm. (As in LAPACK, the smallest is |gamma| with
/// the vector e_k where |gamma| <= 2^-53 est; a large alpha could make it smaller.)
fn extend<T: Scalar>(largest: bool, est: f64, alpha: T, gamma: T) -> (f64, T, T) {
    const EPS: f64 = f64::EPSILON / 2.0;
    let (zero, one) = (T::default(), T::ONE);
    let (aa, ag) = (abs(alpha), abs(gamma));
    let unit = |s: T, c: T| {
        // (scaled first: the parts may be as large as 1 / eps^2)
        let big = abs(s).max(abs(c));
        let (s, c) = (s.scale(1.0 / big), c.scale(1.0 / big));
        let t = abs(s).hypot(abs(c));
        (s.scale(1.0 / t), c.scale(1.0 / t), t)
    };
    // z / r for a real r > 0 (no reciprocal: 1 / r may overflow)
    let div = |z: T, r: f64| T::from_parts(z.re() / r, z.im() / r);
    if est == 0.0 {
        let big = aa.max(ag);
        if big == 0.0 {
            return if largest { (0.0, zero, one) } else { (0.0, one, zero) };
        }
        let (a, g) = (div(alpha, big), div(gamma, big));
        return if largest {
            let (s, c, t) = unit(a, g);
            let m = abs(a).max(abs(g));
            (big * t * m, s, c)
        } else {
            let (s, c, _) = unit(-g.conj(), a.conj());
            (0.0, s, c)
        };
    }
    if largest {
        if ag <= EPS * est {
            return (est.hypot(aa), one, zero);
        }
        if aa <= EPS * est {
            return if ag <= est { (est, one, zero) } else { (ag, zero, one) };
        }
        if est <= EPS * aa || est <= EPS * ag {
            let big = aa.max(ag);
            let (s, c, _) = unit(div(alpha, big), div(gamma, big));
            return (aa.hypot(ag), s, c);
        }
        let (z1, z2) = (aa / est, ag / est);
        let b = (1.0 - z1 * z1 - z2 * z2) * 0.5;
        let c = z1 * z1;
        let t = if b > 0.0 { c / (b + (b * b + c).sqrt()) } else { (b * b + c).sqrt() - b };
        let (s, c, _) = unit(-div(div(alpha, est), t), -div(div(gamma, est), 1.0 + t));
        return ((t + 1.0).sqrt() * est, s, c);
    }
    if ag <= EPS * est {
        return (ag, zero, one);
    }
    if aa <= EPS * est {
        return if ag <= est { (ag, zero, one) } else { (est, one, zero) };
    }
    if est <= EPS * aa || est <= EPS * ag {
        let big = aa.max(ag);
        let (a, g) = (div(alpha, big), div(gamma, big));
        let (s, c, _) = unit(-g.conj(), a.conj());
        // est |gamma| / sqrt(|alpha|^2 + |gamma|^2)
        return (est * (abs(g) / abs(a).hypot(abs(g))), s, c);
    }
    let (z1, z2) = (aa / est, ag / est);
    let norma = (1.0 + z1 * z1 + z1 * z2).max(z1 * z2 + z2 * z2);
    let test = 1.0 + 2.0 * (z1 - z2) * (z1 + z2);
    let guard = 4.0 * EPS * EPS * norma;
    let (a, g) = (div(alpha, est), div(gamma, est));
    let (new, s, c) = if test >= 0.0 {
        // the root is near 0
        let b = (z1 * z1 + z2 * z2 + 1.0) * 0.5;
        let c = z2 * z2;
        let t = c / (b + (b * b - c).abs().sqrt());
        ((t + guard).sqrt() * est, div(a, 1.0 - t), -div(g, t))
    } else {
        // the root is near 1
        let b = (z2 * z2 + z1 * z1 - 1.0) * 0.5;
        let c = z1 * z1;
        let t = if b >= 0.0 { -c / (b + (b * b + c).sqrt()) } else { b - (b * b + c).sqrt() };
        // (t < 0)
        ((1.0 + t + guard).sqrt() * est, div(a, -t), -div(g, 1.0 + t))
    };
    let (s, c, _) = unit(s, c);
    (new, s, c)
}

/// What incremental condition estimation says of the leading k x k part of R.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Estimate {
    pub rank: usize,
    /// estimates of the largest and least singular values of the leading part of that rank: never above, and never below, the
    /// true ones, but for rounding
    pub smax: f64,
    pub smin: f64,
}

/// xGELSY's rank: columns are taken while (estimated largest) rcond <= (estimated least singular value). R's column j is 2^up[j] times what
/// `r` holds (`up` empty: no such factors).
pub(crate) fn estimate<T: Scalar>(r: &[T], ld: usize, k: usize, up: &[i32], accept: impl Fn(f64, f64, usize) -> bool) -> Result<Estimate, LsError> {
    let mut e = Estimate { rank: 0, smax: 0.0, smin: 0.0 };
    if k == 0 {
        return Ok(e);
    }
    let first = if up.is_empty() { r[0] } else { scale2(r[0], up[0]) };
    let d = abs(first);
    if d == 0.0 {
        return Ok(e);
    }
    let (mut x, mut y) = (zeros::<T>(k)?, zeros::<T>(k)?);
    (x[0], y[0]) = (T::ONE, T::ONE);
    e = Estimate { rank: 1, smax: d, smin: d };
    let mut t = zeros::<T>(if up.is_empty() { 0 } else { k })?;
    while e.rank < k {
        let i = e.rank;
        let mut w = &r[i * ld..i * ld + i + 1];
        if !up.is_empty() {
            t.iter_mut().zip(w).for_each(|(t, w)| *t = scale2(*w, up[i]));
            w = &t[..i + 1];
        }
        let (lo, s1, c1) = extend(false, e.smin, dotc(&x[..i], &w[..i]), w[i]);
        let (hi, s2, c2) = extend(true, e.smax, dotc(&y[..i], &w[..i]), w[i]);
        if !accept(lo, hi, i) {
            break;
        }
        x[..i].iter_mut().for_each(|v| *v = *v * s1);
        y[..i].iter_mut().for_each(|v| *v = *v * s2);
        (x[i], y[i]) = (c1, c2);
        e = Estimate { rank: i + 1, smax: hi, smin: lo };
    }
    Ok(e)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::C64;
    /// One step against its definition: `extend` gives the extreme singular values of [est 0; alpha* gamma*], whose product is est |gamma| and whose squares add up
    /// to est^2 + |alpha|^2 + |gamma|^2, and the unit vector that belongs to each. In every branch: sizes next to each other, and more than 2^53 apart.
    #[test]
    fn a_step_is_its_definition() {
        let sizes = [1.0, 0.3, 2.5, 1.7e-3, 8e2, 3e-20, 6e19];
        let mut count = 0;
        for (est, a, g) in (0..343).map(|i| (sizes[i / 49], sizes[i / 7 % 7], sizes[i % 7])) {
            let (alpha, gamma) = (C64::new(0.6 * a, -0.8 * a), C64::new(0.28 * g, 0.96 * g));
            // the largest from sums and products of positive numbers alone, divided by the largest of the three first
            let big = est.max(a).max(g);
            let (e, a, g) = (est / big, a / big, g / big);
            let apart = ((e - g).hypot(a) * (e + g).hypot(a)).max(0.0);
            let hi = ((e * e + a * a + g * g + apart) / 2.0).sqrt();
            // (LAPACK's short cut: |gamma| itself where it is under 2^-53 est, though alpha could make the least value smaller still)
            let short = g <= f64::EPSILON / 2.0 * e;
            let lo = if short { g } else { e * g / hi };
            for (largest, want) in [(true, hi), (false, lo)] {
                let (new, s, c) = extend(largest, est, alpha, gamma);
                // (LAPACK's guard, 4 u^2 max(1, a^2 / e^2, g^2 / e^2) est^2 under the root, lifts a least value that is far under the others)
                let guard = if largest { 0.0 } else { f64::EPSILON * (e + a + g) };
                assert!((new / big - want).abs() <= 1e-14 * want + guard, "{largest} {est:e} {a:e} {g:e}: {new:e}, right {:e}", want * big);
                assert!((abs(s).hypot(abs(c)) - 1.0).abs() < 1e-15);
                let row = s.conj() * alpha + c.conj() * gamma;
                assert!(((est * abs(s)).hypot(abs(row)) / big - want).abs() < 1e-14, "{largest} {est:e} {a:e} {g:e}: not its vector");
                count += 1;
            }
            // where est is tiny beside alpha, exactly est |gamma| / hypot(alpha, gamma)
            if e < 1e-16 * a.max(g) && !short {
                let new = extend(false, est, alpha, gamma).0 / big;
                assert!((new / (e * g / a.hypot(g)) - 1.0).abs() < 1e-14, "{est:e} {a:e} {g:e}: {new:e}");
            }
        }
        assert_eq!(count, 2 * 343);
    }
}
