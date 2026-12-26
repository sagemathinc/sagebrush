//! Tails by integrating the density of ln X, whose logarithm is concave: Simpson's rule on both sides of the cut, each out to
//! where nothing is left, divided by their sum.  No gamma function, no series, no continued fraction.
//! About 11 digits, of the smaller tail too.

/// The integrals of exp(g) from -infinity to `cut` and from `cut` to infinity, both over their sum; g is concave.
fn shares(g: impl Fn(f64) -> f64, cut: f64) -> (f64, f64) {
    let top = g(cut);
    let side = |sign: f64| {
        // out from the cut until the integrand is e^-45 of the largest value met
        let h = |s: f64| g(cut + sign * s) - top;
        let (mut far, mut most) = (1e-9, 0.0f64);
        while h(far) > most - 45.0 {
            most = most.max(h(far));
            far *= 1.1;
        }
        let n = 40_000;
        let w = far / n as f64;
        let sum: f64 = (0..=n).map(|i| (if i == 0 || i == n { 1.0 } else if i % 2 == 1 { 4.0 } else { 2.0 }) * (h(i as f64 * w) - most).exp()).sum();
        (sum * w / 3.0, most)
    };
    let ((a, la), (b, lb)) = (side(-1.0), side(1.0));
    let most = la.max(lb);
    let (a, b) = (a * (la - most).exp(), b * (lb - most).exp());
    (a / (a + b), b / (a + b))
}

/// P(X <= x), P(X > x) for the gamma law with shape a.
pub fn gamma(a: f64, x: f64) -> (f64, f64) {
    let cut = x.ln();
    // x' = x e^s: a ln x' - x', its value at the cut taken off before anything is rounded
    shares(|u| a * (u - cut) - x * (u - cut).exp_m1(), cut)
}

/// P(R <= r), P(R > r) for the odds R = X/(1-X) of the beta law (a, b).
pub fn odds(a: f64, b: f64, r: f64) -> (f64, f64) {
    let cut = r.ln();
    // a ln r - (a+b) ln(1+r)
    shares(|u| a * (u - cut) - (a + b) * (r / (1.0 + r) * (u - cut).exp_m1()).ln_1p(), cut)
}
