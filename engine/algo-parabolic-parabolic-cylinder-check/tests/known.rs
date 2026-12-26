//! The check itself against published and exact values.
use parabolic_cylinder_check::*;

#[test]
fn the_checks_know_these_values() {
    // D_0 = e^(-x^2/4), D_1 = x e^(-x^2/4)
    for x in [0.5f64, -1.5, 3.0] {
        let g = (-x * x / 4.0).exp();
        check(Fun::D, 0.0, x, g, -x / 2.0 * g, 8).unwrap();
        check(Fun::D, 1.0, x, x * g, (1.0 - x * x / 2.0) * g, 8).unwrap();
        hermite(1, x, x * g, (1.0 - x * x / 2.0) * g, 8).unwrap();
        // V(1/2, x) = sqrt(2/pi) e^(x^2/4) (DLMF 12.7.7 with n = 0)
        let v = (2.0 / std::f64::consts::PI).sqrt() / g;
        check(Fun::V, 0.5, x, v, x / 2.0 * v, 8).unwrap();
    }
    // mpmath 1.3.0 at 50 digits, rounded: pcfu(1.3, 2.1), pcfw(1.3, 2.1)
    let (p, _, e) = reference(Fun::U, 1.3, 2.1).unwrap();
    assert!(format!("{:.13}", (p >> (-e - 60) as u64).to_f64() / 2f64.powi(60)) == "0.0603018042913");
    let (p, _, e) = reference(Fun::W, 1.3, 2.1).unwrap();
    assert!(format!("{:.13}", (p >> (-e - 60) as u64).to_f64() / 2f64.powi(60)) == "0.1114245170815");
}

#[test]
fn broken_values_are_refused() {
    let g = (-1.0f64).exp();
    let up = |v: f64, n: u64| f64::from_bits(v.to_bits() + n);
    assert!(check(Fun::D, 0.0, 2.0, up(g, 40), -g, 8).is_err());
    assert!(check(Fun::D, 0.0, 2.0, g, g, 8).is_err());
    assert!(check(Fun::D, 0.0, 2.0, f64::NAN, -g, 8).is_err());
    assert!(check(Fun::D, 0.0, 200.0, 0.0, 0.0, 8).is_err());
    assert!(hermite(2, 1.0, 1e-20, 1.0, 8).is_err());
    assert!(hermite(0, 2.0, up(g, 40), -g, 8).is_err());
    // an exact 0 is only 0
    check(Fun::D, 1.0, 0.0, 0.0, 1.0, 8).unwrap();
    assert!(check(Fun::D, 1.0, 0.0, 5e-324, 1.0, 8).is_err());
    // x = 0, also for large n: a double factorial and an exact 0
    let odd = |n: u32| (1..=n).step_by(2).fold(1.0f64, |p, k| p * k as f64);
    for n in [2u32, 100, 187, 188, 200, 290] {
        // (n even: He_n(0) = (-1)^(n/2) (n - 1)!!; n odd: He_n'(0) = n He_(n-1)(0))
        let even = n % 2 == 0;
        let s = if (n / 2) % 2 == 0 { 1.0 } else { -1.0 } * odd(if even { n - 1 } else { n });
        let (y, d) = if even { (s, 0.0) } else { (0.0, s) };
        hermite(n, 0.0, y, d, 400).unwrap_or_else(|m| panic!("{n}: {m}"));
        hermite(n, -0.0, y, d, 400).unwrap_or_else(|m| panic!("{n}: {m}"));
        assert!(hermite(n, 0.0, -y, -d, 400).is_err() && hermite(n, 0.0, d, y, 400).is_err());
        assert!(hermite(n, 0.0, y * (1.0 + 1e-12), d * (1.0 + 1e-12), 400).is_err());
        assert!(hermite(n, 0.0, if even { y } else { 5e-324 }, if even { 5e-324 } else { d }, 400).is_err());
    }
    // the zero D_2(1) = 0, D_2'(1) = 2 e^(-1/4), which `check` cannot take (after 5 s: no two precisions agree)
    let d = 2.0 * (-0.25f64).exp();
    hermite(2, 1.0, 0.0, d, 8).unwrap();
    assert!(hermite(2, 1.0, 1e-300, d, 8).is_err());
    // a bound that is no number, infinite or negative bounds nothing
    let (m, _, e) = reference(Fun::U, 1.0, 2.0).unwrap();
    let v = distance_value(&m, e);
    assert!(distance(v, 1e-16, &m, e).0 && !distance(v, 0.0, &m, e).0 && !distance(5.0, 1e-16, &m, e).0);
    for bad in [f64::NAN, f64::INFINITY, -1e-3] {
        assert!(!distance(5.0, bad, &m, e).0 && !distance(v, bad, &m, e).0, "{bad}");
    }
    assert!(!distance(f64::NAN, 1.0, &m, e).0 && !distance(f64::INFINITY, 1.0, &m, e).0);
    assert!(wronskian(false, (1.0, 1.0), (1.0, 1.0), 8).is_err());
}

/// m 2^e, a number about 1/10, as a double
fn distance_value(m: &sagebrush_bigint::BigInt, e: i64) -> f64 {
    (m >> (-e - 60) as u64).to_f64() / 2f64.powi(60)
}
