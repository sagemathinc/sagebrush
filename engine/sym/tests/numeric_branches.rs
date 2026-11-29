//! Numeric values of the elementary functions where the double formulas used
//! to fail (Codex EN05), through the public path: api::call parse, then n.
//! Expected values are Sage 10.10's n() (53 bits) of the same input.
//!
//! - F1: exact real arguments on a branch cut take Sage's branch:
//!   arctanh(x) = arctanh(1/x) + sign(x) I*pi/2 for |x| > 1, and
//!   arccosh(x) = I*arccos(x) for |x| <= 1, I*pi - arccosh(-x) for x < -1;
//!   the other cuts (arcsin(2), arccos(-2)) keep the values they had;
//! - F2: complex arguments far from 1 in size: |z| by hypot (no squared
//!   magnitude), Kahan's forms of the inverse functions (no cancellation),
//!   tanh and tan where sinh and cosh both overflow;
//! - F3: gamma whose power t^(z + 1/2) overflows before the result does.
use sagebrush_sym::{api, parse::parse};

const SEP: char = '\x1f';

fn n(expr: &str) -> (f64, f64) {
    let e = api::encode(&parse(expr));
    let r = api::call(&format!("n{SEP}{e}"));
    let p: Vec<&str> = r.split(SEP).collect();
    assert_eq!(p.len(), 3, "{expr}: {r}");
    assert_eq!(p[0], "ok", "{expr}: {r}");
    (p[1].parse().unwrap(), p[2].parse().unwrap())
}

/// Within 4 ulps of the larger part (each part's error is measured against
/// the value's magnitude, as Sage's n() compares).
fn close(expr: &str, want: (f64, f64)) {
    let got = n(expr);
    let scale = want.0.abs().max(want.1.abs());
    let tol = 4.0 * f64::EPSILON * scale;
    assert!(got.0.is_finite() && got.1.is_finite(), "{expr}: {got:?}, Sage {want:?}");
    assert!((got.0 - want.0).abs() <= tol && (got.1 - want.1).abs() <= tol, "{expr}: {got:?}, Sage {want:?}");
}

#[test]
fn exact_real_arguments_on_a_cut_take_sages_branch() {
    close("arctanh(2)", (0.54930614433405489, 1.5707963267948966));
    close("arctanh(-2)", (-0.54930614433405489, -1.5707963267948966));
    close("arccosh(-2)", (-1.3169578969248168, 3.1415926535897931));
    close("arccosh(-1/2)", (0.0, 2.0943951023931957));
    close("arccosh(1/2)", (0.0, 1.0471975511965979));
    // the other cuts keep their values (Sage's too)
    close("arcsin(2)", (1.5707963267948966, -1.3169578969248168));
    close("arcsin(-2)", (-1.5707963267948966, 1.3169578969248168));
    close("arccos(2)", (0.0, 1.3169578969248168));
    close("arccos(-2)", (3.1415926535897931, -1.3169578969248168));
    // controls off the cuts (unchanged)
    close("arctanh(1/2)", (0.54930614433405489, 0.0));
    close("arccosh(2)", (1.3169578969248168, 0.0));
}

#[test]
fn complex_arguments_far_from_one_in_size_keep_finite_values() {
    close("log(10^160+I)", (368.41361487904732, 1e-160));
    // (its imaginary part, 1e-160, on its own scale: arg(10^160 + I))
    let y = n("log(10^160+I)").1;
    assert!((y / 1e-160 - 1.0).abs() < 1e-14, "{y:e}");
    close("log((1+I)/10^200)", (-460.17044500852916, 0.78539816339744828));
    close("arcsin(10^8+I)", (1.5707963167948966, 19.113827924512311));
    close("tanh(1000+I)", (1.0, 0.0));
    // the real-axis cuts of arcsin and arccos far out, and |z| past the
    // largest double while its log fits
    close("arccos(-10^8)", (3.1415926535897931, -19.113827924512311));
    close("arcsin(10^300)", (1.5707963267948966, -691.46867507877365));
    close("log(17*10^307+17*10^307*I)", (710.07341048350821, 0.78539816339744831));
    // the inverses near the top of the double range (their general forms
    // overflow there): leading asymptotic terms
    close("arcsinh(17*10^307+17*10^307*I)", (710.76655766406816, 0.78539816339744831));
    close("arcsin(17*10^307+17*10^307*I)", (0.78539816339744831, 710.76655766406816));
    close("arccosh(-17*10^307+17*10^307*I)", (710.76655766406816, 2.3561944901923448));
    close("arctanh(10^308+I*10^308)", (5e-309, 1.5707963267948966));
    // (a real part far below the imaginary one, on its own scale)
    let x = n("arctanh(10^200+I)").0;
    assert!((x / 1e-200 - 1.0).abs() < 1e-14, "{x:e}");
    close("arccos(10^200+I)", (1e-200, -461.21016577936910));
    close("arccos(10^200-I)", (1e-200, 461.21016577936910));
    close("arccos(-10^200+I)", (3.1415926535897931, -461.21016577936910));
    let x = n("arccos(10^200+I)").0;
    assert!((x / 1e-200 - 1.0).abs() < 1e-14, "{x:e}");
    // the same kernels just off the cuts (Sage 10.10)
    close("arcsin(2+I/1000)", (1.5702189766219321, 1.3169580893748476));
    close("arccos(2+I/1000)", (0.00057735017296462138, -1.3169580893748476));
    close("arcsinh(2+I/1000)", (1.4436355646215249, 0.0004472135746299908));
    close("arccosh(-2+I/1000)", (1.3169580893748476, 3.1410153034168284));
    close("arctanh(2+I/1000)", (0.54930592211195606, 1.5704629936220571));
    // next to the branch points +-1 (where 4x/|1 - z|^2 rounds to -1)
    close("arctanh(-1+I/10^20)", (-23.372424520220429, 0.78539816339744831));
    close("arctan(1/10^20+I)", (0.78539816339744831, 23.372424520220429));
    close("arctanh(-1+I/10^8)", (-9.556913962256155, 0.7853981658974483));
    // exact points of the imaginary axis (atan's and asinh's cuts; i z is
    // real there): Sage's values, as on master, and at 10^300
    close("arctan(-2*I)", (-1.5707963267948966, -0.5493061443340549));
    close("arctan(2*I)", (1.5707963267948966, 0.5493061443340549));
    close("arctan(I/2)", (0.0, 0.5493061443340549));
    close("arcsinh(I*10^8)", (19.113827924512311, 1.5707963267948966));
    close("arcsinh(-2*I)", (-1.3169578969248168, -1.5707963267948966));
    close("arcsinh(I/2)", (0.0, 0.52359877559829887));
    close("arcsinh(I*10^300)", (691.46867507877365, 1.5707963267948966));
}

#[test]
fn gamma_past_its_power_overflow_but_within_doubles() {
    // (finite now; its value is as close as the Lanczos sum's is at large
    // arguments, about 1e-13 relative from about 140 on, the same with or
    // without the split: that accuracy is its own matter)
    let (g, im) = n("gamma(601/4)");
    assert!(im == 0.0 && (g / 1.3321507761951635e261 - 1.0).abs() < 2e-13, "{g:e}");
}
