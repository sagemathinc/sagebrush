//! x^y - 1 and the Box-Cox transformations with their inverses.

use crate::elem::*;

/// Below this |exponent| the functions go through expm1, above it through the power itself.
const NEAR: f64 = 0.7;
/// 2^-20
const TINY: f64 = 1.0 / 1048576.0;

/// x^y - 1.
pub fn powm1(x: f64, y: f64) -> f64 {
    if y == 0.0 || x == 1.0 {
        return 0.0;
    }
    if x == 0.0 {
        return if y.is_nan() { NAN } else if y > 0.0 { -1.0 } else { INF };
    }
    if x < 0.0 && (y.is_infinite() || y.floor() != y) {
        return NAN;
    }
    let p = pow(x, y);
    if !(0.5..=2.0).contains(&p) {
        return p - 1.0;
    }
    expm1(y * log(x.abs()))
}
/// (e^z - 1)/lambda for z = lambda l, as l (e^z - 1)/z
fn near(l: f64, z: f64) -> f64 {
    if z == 0.0 { l } else { l * (expm1(z) / z) }
}
/// (s^q e^t - 1)/q, where s^q is not between 1/2 and 2, and |t| < 2^-10 unless s^(q/2) over- or underflows
fn far(s: f64, q: f64, t: f64) -> f64 {
    let p = pow(s, q);
    if p == 0.0 {
        return -1.0 / q;
    }
    let g = expm1(t);
    if p < 1e300 {
        return (p + p * g - 1.0) / q;
    }
    // s^q may overflow where s^q/q does not (the -1 is nothing here)
    let h = pow(s, 0.5 * q);
    if h == INF {
        return INF.copysign(q);
    }
    ((h + h * g) / q) * h
}
/// The value where the base x (or 1 + x) or the exponent q is 0, infinite or no number; l = log(base)
fn boxcox_edge(base: f64, q: f64, l: f64) -> Option<f64> {
    if base.is_nan() || q.is_nan() || base < 0.0 {
        Some(NAN)
    } else if q == 0.0 {
        Some(l)
    } else if base == 0.0 {
        Some(if q > 0.0 { -1.0 / q } else if q == -INF { NAN } else { -INF })
    } else if base == INF {
        Some(if q == INF { NAN } else if q > 0.0 { INF } else { -1.0 / q })
    } else if q.is_infinite() {
        // (0 - 1)/q where the power is 0; inf/inf and 1^inf have no value
        Some(if (l < 0.0) == (q > 0.0) && l != 0.0 { -1.0 / q } else { NAN })
    } else {
        None
    }
}
/// (x^lambda - 1)/lambda, and log x for lambda = 0.
pub fn boxcox(x: f64, lambda: f64) -> f64 {
    let l = log(x);
    if let Some(v) = boxcox_edge(x, lambda, l) {
        return v;
    }
    let z = lambda * l;
    if z.abs() <= NEAR { near(l, z) } else { far(x, lambda, 0.0) }
}
/// ((1 + x)^lambda - 1)/lambda, and log(1 + x) for lambda = 0.
pub fn boxcox1p(x: f64, lambda: f64) -> f64 {
    let l = log1p(x);
    let base = if x == -1.0 { 0.0 } else if x > -1.0 && x < INF { 1.0 } else { x };
    if let Some(v) = boxcox_edge(base, lambda, l) {
        return v;
    }
    let z = lambda * l;
    if z.abs() <= NEAR {
        return near(l, z);
    }
    if x.abs() > TINY {
        let (s, d) = two_sum(1.0, x);
        return far(s, lambda, lambda * (d / s));
    }
    // (1+x)^lambda = e^(lambda x) e^(lambda x (log(1+x)/x - 1)); lambda x may be large
    let a = lambda * x;
    if a.abs() > 1500.0 {
        return if a > 0.0 { INF.copysign(x) } else { -1.0 / lambda };
    }
    let e = Dw::from_product(lambda, x).lo;
    let (v, k) = exp_parts(a, e + a * log1p_ratio(x));
    if k < 60 {
        return (scale(v, k) - 1.0) / lambda;
    }
    // (divided first; for a large lambda in two steps, so that nothing underflows on the way)
    if lambda.abs() > 1e100 {
        let c = scale(1.0, -300);
        scale(v / (lambda * c), k - 300)
    } else {
        scale(v / lambda, k)
    }
}

/// u^q (1 + t), |t| small, also where u^q overflows or is subnormal and the product is not
fn power(u: f64, q: f64, t: f64) -> f64 {
    let p = pow(u, q);
    let g = expm1(t);
    if (1e-290..1e300).contains(&p) {
        return p + p * g;
    }
    let h = pow(u, 0.5 * q);
    if h == 0.0 || h == INF { h } else { (h + h * g) * h }
}
/// (1 + lambda y)^(1/lambda), lambda and y finite and not 0
enum Root {
    /// lambda y < -1
    Outside,
    /// lambda y = -1
    Zero,
    /// e^(y + c), |lambda y| < 2^-20
    Exp(f64),
    /// u^q (1 + t), and its logarithm
    Power { u: f64, q: f64, t: f64, log: f64 },
    /// (|lambda| |y|)^(1/lambda), where the product overflows
    Product { q: f64, qe: f64, log: f64 },
}
fn root(y: f64, lambda: f64) -> Root {
    let p = lambda * y;
    if p.abs() < TINY {
        // log(1 + p)/lambda = y log(1 + p)/p
        return Root::Exp(if y.abs() > 2000.0 { 0.0 } else { y * log1p_ratio(p) });
    }
    if p == -INF {
        return Root::Outside;
    }
    // 1/lambda = q + qe (J Algorithm 15 in dd.rs; q may be infinite, or so small that qe doesn't matter)
    let Dw { hi: q, lo: qe } = Dw::ONE.div_f64(lambda);
    if p == INF {
        return Root::Product { q, qe, log: (log(lambda.abs()) + log(y.abs())) / lambda };
    }
    // 1 + lambda y = u + c, |c| at most half an ulp of u: the product is exact, as |p| >= 2^-20, and the sum
    // (J Algorithm 4 in dd.rs) has a small relative error, so u has the right sign and is 0 only for -1
    let Dw { hi: u, lo: c } = Dw::from_product(lambda, y).add_f64(1.0);
    if u < 0.0 {
        return Root::Outside;
    }
    if u == 0.0 {
        return Root::Zero;
    }
    let (l, r) = (log(u), c / u);
    let t = qe * l + q * r;
    Root::Power { u, q, t: if t.is_finite() { t } else { 0.0 }, log: (l + r) / lambda }
}
/// The inverse's value where the general formula has none
fn inverse_edge(y: f64, lambda: f64) -> Option<f64> {
    if y.is_nan() || !lambda.is_finite() {
        Some(NAN)
    } else if lambda == 0.0 {
        Some(exp(y))
    } else if y == 0.0 {
        Some(1.0)
    } else if y.is_infinite() {
        Some(if (y > 0.0) != (lambda > 0.0) { NAN } else if y > 0.0 { INF } else { 0.0 })
    } else {
        None
    }
}
fn product(y: f64, lambda: f64, q: f64, qe: f64) -> f64 {
    let (a, b) = (lambda.abs(), y.abs());
    power(a, q, qe * log(a)) * power(b, q, qe * log(b))
}
/// (1 + lambda y)^(1/lambda), and e^y for lambda = 0: the x with boxcox(x, lambda) = y.
/// NaN for lambda y < -1.
pub fn inv_boxcox(y: f64, lambda: f64) -> f64 {
    if let Some(v) = inverse_edge(y, lambda) {
        return v;
    }
    match root(y, lambda) {
        Root::Outside => NAN,
        Root::Zero => if lambda > 0.0 { 0.0 } else { INF },
        Root::Exp(c) => exp_tail(y, c),
        Root::Power { u, q, t, .. } => power(u, q, t),
        Root::Product { q, qe, .. } => product(y, lambda, q, qe),
    }
}
/// (1 + lambda y)^(1/lambda) - 1, and e^y - 1 for lambda = 0: the x with boxcox1p(x, lambda) = y.
/// NaN for lambda y < -1.
pub fn inv_boxcox1p(y: f64, lambda: f64) -> f64 {
    if y == 0.0 && lambda.is_finite() {
        return y;
    }
    if lambda == 0.0 {
        return expm1(y);
    }
    if let Some(v) = inverse_edge(y, lambda) {
        return v - 1.0;
    }
    match root(y, lambda) {
        Root::Outside => NAN,
        Root::Zero => if lambda > 0.0 { -1.0 } else { INF },
        Root::Exp(c) => if y.abs() <= NEAR { expm1(y + c) } else { exp_tail(y, c) - 1.0 },
        Root::Power { u, q, t, log } => if log.abs() <= NEAR { expm1(log) } else { power(u, q, t) - 1.0 },
        Root::Product { q, qe, log } => if log.abs() <= NEAR { expm1(log) } else { product(y, lambda, q, qe) - 1.0 },
    }
}
