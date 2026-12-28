//! Known values are accepted, broken ones refused.
use faddeeva_check::*;

/// w(i) = e erfc(1) and w(0) = 1; the first zero of w; the values are those of the entry's text, with room for their last digit.
#[test]
fn known_values() {
    assert_eq!(verify(F::W, 0.0, 0.0, [1.0, 0.0], [0.0, 0.0]), Ok(()));
    assert_eq!(verify(F::W, 0.0, 1.0, [0.427583576155807, 0.0], [1e-15, 0.0]), Ok(()));
    assert_eq!(verify(F::W, 1.9914668428338796, -1.3548101281120062, [0.0, 0.0], [1e-14, 1e-14]), Ok(()));
    // erf(1), erfc(1), Dawson's maximum: by mpmath
    assert_eq!(verify(F::Erf, 1.0, 0.0, [0.8427007929, 0.0], [1e-10, 0.0]), Ok(()));
    assert_eq!(verify(F::Erfc, 1.0, 0.0, [0.1572992071, 0.0], [1e-10, 0.0]), Ok(()));
    assert_eq!(verify(F::Dawson, 0.924138873, 0.0, [0.5410442246, 0.0], [1e-10, 0.0]), Ok(()));
    assert_eq!(verify(F::Erf, 0.0, 30.0, [0.0, f64::INFINITY], [0.0, f64::INFINITY]), Ok(()));
    // V(0; 1, 0) = 1/sqrt(2 pi), dV/ds = -V, dV/dg = -2/(2 pi)... = -1/pi
    let v = 0.3989422804014327;
    assert_eq!(verify_voigt(0.0, 1.0, 0.0, [v, 0.0, -v, -std::f64::consts::FRAC_1_PI], [1e-15; 4]), Ok(()));
    // C(1), S(1): by mpmath
    assert_eq!(verify_fresnel(1.0, [0.7798934, 0.4382591], [1e-7, 1e-7]), Ok(()));
}

#[test]
fn broken_values() {
    // the wrong reflection: w(z) = 2 e^(-z^2) + w(-z), or w(conj z) taken for conj w(-conj z)...
    let (x, y) = (0.75, 0.5);
    let (a, b, p) = value(F::W, x, y).unwrap();
    let f = |t: &faddeeva_check::Big| to_f64(t, p);
    let good = [f(&a), f(&b)];
    let e = [1.2e-16, 1.2e-16];
    assert_eq!(verify(F::W, x, y, good, e), Ok(()));
    assert_eq!(verify(F::W, -x, y, [good[0], -good[1]], e), Ok(()));
    assert_eq!(verify(F::W, -x, y, good, e), Err(Refusal::Wrong(1)));
    assert_eq!(verify(F::W, x, -y, good, e), Err(Refusal::Wrong(0)));
    let c = (-(x * x - y * y)).exp() * 2.0;
    let (gr, gi) = (c * (2.0 * x * y).cos(), c * (2.0 * x * y).sin());
    assert_eq!(verify(F::W, x, -y, [gr - good[0], gi + good[1]], [1e-14, 1e-14]), Ok(()));
    assert_eq!(verify(F::W, x, -y, [gr + good[0], gi - good[1]], [1e-14, 1e-14]), Err(Refusal::Wrong(0)));
    // an understated radius: the double itself is about 1e-17 off, and one unit more is refused
    assert_eq!(verify(F::W, x, y, good, [1e-19, 1.0]), Err(Refusal::Wrong(0)));
    assert_eq!(verify(F::W, x, y, good, [0.0, 0.0]), Err(Refusal::Wrong(0)));
    let up = f64::from_bits(good[1].to_bits() + 4);
    assert_eq!(verify(F::W, x, y, [good[0], up], e), Err(Refusal::Wrong(1)));
    // a tiny part of the wrong sign, or 0 with the bound 0
    assert_eq!(verify(F::Erf, 1.0, 1e-200, [0.8427007929497149, 4.151074974205947e-201], [1e-15, 1e-215]), Ok(()));
    assert_eq!(verify(F::Erf, 1.0, 1e-200, [0.8427007929497149, -4.151074974205947e-201], [1e-15, 1e-215]), Err(Refusal::Wrong(1)));
    assert_eq!(verify(F::Erf, 1.0, 1e-200, [0.8427007929497149, 0.0], [1e-15, 0.0]), Err(Refusal::Wrong(1)));
    // infinities where the value is a double, or of the wrong sign; NaN; no bound; out of range
    assert_eq!(verify(F::W, x, y, [f64::INFINITY, good[1]], [f64::INFINITY, 1.0]), Err(Refusal::Wrong(0)));
    assert_eq!(verify(F::W, 0.0, -30.0, [f64::NEG_INFINITY, 0.0], [f64::INFINITY, 0.0]), Err(Refusal::Wrong(0)));
    assert_eq!(verify(F::W, x, y, [f64::NAN, good[1]], e), Err(Refusal::NotANumber));
    assert_eq!(verify(F::W, x, y, good, [f64::INFINITY, 1.0]), Err(Refusal::NotANumber));
    assert_eq!(verify(F::W, 70.0, 0.0, good, e), Err(Refusal::Range));
    // Voigt: the half width in place of sigma, the derivative's sign
    let v = 0.3989422804014327;
    assert_eq!(verify_voigt(0.0, 2.0, 0.0, [v, 0.0, -v, -0.3183], [1e-3; 4]), Err(Refusal::Wrong(0)));
    assert_eq!(verify_voigt(0.0, 1.0, 0.0, [v, 0.0, v, -0.3183], [1e-3; 4]), Err(Refusal::Wrong(2)));
    // S and C exchanged
    assert_eq!(verify_fresnel(1.0, [0.4382591, 0.7798934], [1e-7, 1e-7]), Err(Refusal::Wrong(0)));
}

fn to_f64(t: &faddeeva_check::Big, p: u64) -> f64 {
    use num_traits::ToPrimitive;
    let s = t.bits().saturating_sub(64);
    (t >> s).to_f64().unwrap() * 2f64.powi((s as i64 - p as i64) as i32)
}
