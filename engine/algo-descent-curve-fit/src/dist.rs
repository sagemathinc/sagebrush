//! The laws that limits, bands and tests need: the shared functions of `tails`.

pub use tails::{f_sf, ln_gamma, norm_sf as normal_sf, t_sf};

/// The two-sided critical value: the t with P(|T| > t) = `alpha`, 0 < alpha < 1; `nu` may be infinite.
pub fn t_critical(alpha: f64, nu: f64) -> f64 {
    if alpha > 0.0 && alpha < 1.0 { tails::t_two_sided_isf(alpha, nu) } else { f64::NAN }
}

/// The f with P(F > f) = `alpha`, 0 < alpha < 1; `d2` may be infinite.
pub fn f_critical(alpha: f64, d1: f64, d2: f64) -> f64 {
    if alpha > 0.0 && alpha < 1.0 { tails::f_isf(alpha, d1, d2) } else { f64::NAN }
}
