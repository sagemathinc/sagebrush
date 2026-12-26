//! The barycentric form r(x) = sum w_j f_j / (x - z_j) / sum w_j / (x - z_j) and its evaluation.

use crate::scalar::{ldexp, exponent, Scalar, C64, U};
use crate::types::{cancelled, filled, never, sort_polled, AaaError, Cancel};

/// A rational function given by support points, the values there and weights (none of them zero).
#[derive(Clone, Debug, PartialEq)]
pub struct Rational<T> {
    pub(crate) points: Vec<T>,
    pub(crate) values: Vec<T>,
    pub(crate) weights: Vec<T>,
    /// points 2^-ez and values 2^-ef: largest component in [1, 2)
    pub(crate) z: Vec<T>,
    pub(crate) f: Vec<T>,
    /// weights times a power of 2: largest component in [1, 2)
    pub(crate) w: Vec<T>,
    pub(crate) ez: i32,
    pub(crate) ef: i32,
}

/// A value with a bound for its rounding error.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value<T> {
    pub value: T,
    /// |value - r(x)| <= bound, r with exactly these points, values and weights; infinite when nothing can be said
    /// (at a pole or too close to one).
    pub bound: f64,
}

/// The exponent that brings the largest component of `x` into [1, 2); 0 for zeros.
pub(crate) fn scale_of<T: Scalar>(x: &[T]) -> i32 {
    let big = x.iter().fold(0.0f64, |m, x| m.max(x.re().abs()).max(x.im().abs()));
    if big == 0.0 {
        0
    } else {
        exponent(big)
    }
}

/// The order by real, then imaginary part, then index.
pub(crate) fn before<T: Scalar>(z: &[T], i: usize, j: usize) -> bool {
    // (x + 0.0 makes -0 to 0)
    let key = |i: usize| (z[i].re() + 0.0, z[i].im() + 0.0);
    let (a, b) = (key(i), key(j));
    a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)).then(i.cmp(&j)).is_lt()
}

/// Two entries of a list that are equal (first < second), if there are any.
pub(crate) fn duplicate<T: Scalar>(z: &[T], cancel: Cancel) -> Result<Option<(usize, usize)>, AaaError> {
    let mut idx = filled(z.len(), 0usize)?;
    idx.iter_mut().enumerate().for_each(|(i, x)| *x = i);
    sort_polled(&mut idx, |i, j| before(z, i, j), cancel)?;
    cancelled(cancel)?;
    Ok(idx.windows(2).filter(|p| z[p[0]] == z[p[1]]).map(|p| (p[0], p[1])).min_by_key(|p| p.1))
}

/// The least distance allowed between a support point and another point, both scaled.
pub(crate) const NEAR: f64 = 3.872591914849318e-121; // 2^-400

/// Numerator and denominator of r(x), both times x - z_k for the nearest point z_k, and the sums of the moduli.
pub(crate) struct Parts<S> {
    n: S,
    d: S,
    an: f64,
    ad: f64,
}

/// r(x) for scaled x, points and values, x finite, m > 0.
/// With delta = x - z_k the factors delta / (x - z_j) have modulus at most 1 and the k-th is 1.
fn parts<S: Scalar>(x: S, m: usize, node: impl Fn(usize) -> (S, S, S)) -> Result<Parts<S>, S> {
    let (mut k, mut near) = (0, f64::INFINITY);
    for j in 0..m {
        let (z, f, _) = node(j);
        if x == z {
            return Err(f);
        }
        let a = (x - z).abs();
        if a < near {
            (k, near) = (j, a);
        }
    }
    let delta = x - node(k).0;
    let mut p = Parts { n: S::default(), d: S::default(), an: 0.0, ad: 0.0 };
    for j in 0..m {
        let (z, f, w) = node(j);
        let t = if j == k { w } else { w * delta.div(x - z) };
        let s = t * f;
        p.n = p.n + s;
        p.d = p.d + t;
        p.an += s.abs();
        p.ad += t.abs();
    }
    Ok(p)
}

impl<S: Scalar> Parts<S> {
    fn value(&self) -> S {
        if self.d == S::default() {
            return if self.n == S::default() { S::nan() } else { S::infinity() };
        }
        self.n.div(self.d)
    }
    fn bounded(&self, m: usize) -> Value<S> {
        let value = self.value();
        // SPEC.md, "Rounding error of a value"
        let g = (m + 16) as f64 * U * (1.0 + 1e-10f64.max(m as f64 * U));
        let tiny = m as f64 * 1e-300;
        let (en, ed) = (g * self.an + tiny, g * self.ad + tiny);
        let low = self.d.abs() * (1.0 - 1e-10) - ed;
        let bound = if low > 0.0 && value.finite() { ((en + value.abs() * ed) / low + 10.0 * U * value.abs()) * (1.0 + 1e-10) } else { f64::INFINITY };
        Value { value, bound }
    }
}

impl<T: Scalar> Rational<T> {
    /// From support points, values and weights. Points with weight 0 are left out: they take no part in the formula.
    /// The weights need not have length 1; they are kept as they are.
    pub fn new(points: &[T], values: &[T], weights: &[T]) -> Result<Rational<T>, AaaError> {
        Rational::new_polled(points, values, weights, &never)
    }

    /// `new` with a cancel check: all pairs of points are compared.
    pub fn new_polled(points: &[T], values: &[T], weights: &[T], cancel: Cancel) -> Result<Rational<T>, AaaError> {
        let m = points.len();
        if values.len() != m || weights.len() != m {
            return Err(AaaError::Length { points: m, values: if values.len() != m { values.len() } else { weights.len() } });
        }
        if m == 0 {
            return Err(AaaError::TooFew);
        }
        if let Some(index) = (0..m).find(|&i| !(points[i].finite() && values[i].finite() && weights[i].finite())) {
            return Err(AaaError::NotFinite { index });
        }
        if let Some((first, second)) = duplicate(points, cancel)? {
            return Err(AaaError::Duplicate { first, second });
        }
        let ez = scale_of(points);
        for second in 1..m {
            cancelled(cancel)?;
            for first in 0..second {
                if (points[first].ldexp(-ez) - points[second].ldexp(-ez)).abs() < NEAR {
                    return Err(AaaError::Spread { first, second });
                }
            }
        }
        let keep: Vec<usize> = (0..m).filter(|&i| weights[i] != T::default()).collect();
        if keep.is_empty() {
            return Err(AaaError::NoWeight);
        }
        let pick = |v: &[T]| keep.iter().map(|&i| v[i]).collect::<Vec<T>>();
        let (points, values, weights) = (pick(points), pick(values), pick(weights));
        let (ez, ef) = (scale_of(&points), scale_of(&values));
        let z = points.iter().map(|x| x.ldexp(-ez)).collect();
        let f = values.iter().map(|x| x.ldexp(-ef)).collect();
        let ew = scale_of(&weights);
        let w = weights.iter().map(|x| x.ldexp(-ew)).collect();
        Ok(Rational { points, values, weights, z, f, w, ez, ef })
    }

    pub fn points(&self) -> &[T] {
        &self.points
    }
    pub fn values(&self) -> &[T] {
        &self.values
    }
    pub fn weights(&self) -> &[T] {
        &self.weights
    }

    /// r(x). At a support point its value exactly; at an infinite x the limit; NaN for a NaN; infinity (with no
    /// meaning in the sign) where the computed denominator is 0 and the numerator isn't.
    pub fn eval(&self, x: T) -> T {
        self.eval_bounded(x).value
    }

    /// r(x) with a bound for the rounding error.
    pub fn eval_bounded(&self, x: T) -> Value<T> {
        if let Some(k) = self.points.iter().position(|p| *p == x) {
            return Value { value: self.values[k], bound: 0.0 };
        }
        self.unscale(self.scaled(x.ldexp(-self.ez)))
    }

    /// r(x) for a complex x, also for a real r.
    pub fn eval_complex(&self, x: C64) -> Value<C64> {
        if let Some(k) = self.points.iter().position(|p| p.lift() == x) {
            return Value { value: self.values[k].lift(), bound: 0.0 };
        }
        let x = Scalar::ldexp(x, -self.ez);
        let v = self.formula(x, |t| t.lift());
        self.unscale(v)
    }

    /// The limit of r at infinity, sum w_j f_j / sum w_j; the bound is infinite if sum w_j can't be told from 0.
    pub fn at_infinity(&self) -> Value<T> {
        self.eval_bounded(T::infinity())
    }

    fn unscale<S: Scalar>(&self, v: Value<S>) -> Value<S> {
        let mut bound = ldexp(v.bound, self.ef);
        if self.ef + 60 < -900 && bound.is_finite() {
            // (the scaling back can round)
            bound += 1e-323;
        }
        let value = v.value.ldexp(self.ef);
        Value { value, bound: if value.finite() { bound } else { f64::INFINITY } }
    }

    /// r(x) 2^-ef for a scaled x
    pub(crate) fn scaled(&self, x: T) -> Value<T> {
        self.formula(x, |t| t)
    }

    fn formula<S: Scalar>(&self, x: S, up: impl Fn(T) -> S) -> Value<S> {
        if x.re().is_nan() || x.im().is_nan() {
            return Value { value: S::nan(), bound: f64::INFINITY };
        }
        let m = self.z.len();
        if !x.finite() {
            // the limit: every quotient delta / (x - z_j) is 1
            let mut p = Parts { n: S::default(), d: S::default(), an: 0.0, ad: 0.0 };
            for j in 0..m {
                let (t, f) = (up(self.w[j]), up(self.f[j]));
                p.n = p.n + t * f;
                p.d = p.d + t;
                p.an += (t * f).abs();
                p.ad += t.abs();
            }
            return p.bounded(m);
        }
        match parts(x, m, |j| (up(self.z[j]), up(self.f[j]), up(self.w[j]))) {
            Ok(p) => p.bounded(m),
            Err(f) => Value { value: f, bound: 0.0 },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_support_point_has_its_value_inside_too() {
        // (w f / w would be off in the last digit for some of these)
        for i in 1..200 {
            let f = 1.0 + i as f64 / 300.0;
            let r = Rational::new(&[1.0, 1.5], &[f, 1.0], &[1.0 + i as f64 / 700.0, -1.0]).unwrap();
            let v = r.scaled(1.0);
            assert_eq!((v.value, v.bound), (f, 0.0));
        }
    }
}
