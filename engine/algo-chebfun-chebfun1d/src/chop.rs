//! The chopping rule of Aurentz and Trefethen, "Chopping a Chebyshev series", written from the text of
//! Section 4 (three steps: envelope, plateau, chop). What the text leaves open is decided here, see SPEC.md 2.

use crate::scalar::Scalar;

/// Entries of the normalised envelope below this multiple of the tolerance count as equal in the last step:
/// two digits past the tolerance is all that is kept.
const DEPTH: f64 = 0.01;

/// Number of leading coefficients to keep. A result equal to `c.len()` means "no plateau found".
/// `tol >= 1` gives 1; fewer than 17 coefficients are never chopped; NaN counts as "no plateau".
pub fn standard_chop<S: Scalar>(c: &[S], tol: f64) -> usize {
    let n = c.len();
    if tol >= 1.0 {
        return n.min(1);
    }
    if n < 17 || !(tol > 0.0) || c.iter().any(|z| !z.finite()) {
        return n;
    }
    let mut env: Vec<f64> = c.iter().map(|z| z.abs()).collect();
    for i in (0..n - 1).rev() {
        env[i] = env[i].max(env[i + 1]);
    }
    let top = env[0];
    if top == 0.0 {
        return 1;
    }
    if !top.is_finite() {
        return n;
    }
    // level(i) = log(env_i)/log(tol): 0 at the start, 1 at the tolerance, infinite for a zero
    let digits = -tol.ln();
    let level = |i: usize| -(env[i] / top).ln() / digits;
    // The stretch from degree i on, 1.25 times as long plus 5, is a plateau if it falls by no more than the factor
    // 3 (1 - level(i)): anything goes at the tolerance, only a constant stretch at its power 2/3.
    let last = |i: usize| (1.25 * (i + 1) as f64 + 5.0).round() as usize - 1;
    let plateau = |i: &usize| env[*i] == 0.0 || env[last(*i)] >= 3.0 * (1.0 - level(*i)) * env[*i];
    let Some(start) = (1..n).take_while(|&i| last(i) < n).find(plateau) else {
        return n;
    };
    // the point deepest below a line that falls by tol^(1/3) from degree 0 to the end of the plateau
    let end = last(start);
    let bottom = 1.0 - DEPTH.ln() / digits;
    let depth = |i: usize| level(i).min(bottom) - i as f64 / (3.0 * end as f64);
    let deepest = (1..=end).fold(0, |m, i| if depth(i) > depth(m) { i } else { m });
    deepest.max(1)
}
