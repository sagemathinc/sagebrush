//! The check on its own: known values accepted, wrong ones refused.  (Closed forms: e, sinh, cos, 1/x.)
use hyp1f1_check::*;

#[test]
fn closed_forms() {
    let e = std::f64::consts::E;
    assert!(check_m(1.5, 1.5, (1.0, 0.0), (e, 0.0), 2).is_ok());
    assert!(check_m(1.0, 2.0, (1.0, 0.0), (e - 1.0, 0.0), 3).is_ok());
    assert!(check_m(-1.0, 2.0, (4.0, 0.0), (-1.0, 0.0), 1).is_ok());
    // e^(i pi/2-ish): M(1, 1, i) = cos 1 + i sin 1
    assert!(check_m(1.0, 1.0, (0.0, 1.0), (0.5403023058681398, 0.8414709848078965), 2).is_ok());
    // 0F1(1/2; -1/4) = cos 1
    assert!(check_0f1(0.5, (-0.25, 0.0), (0.5403023058681398, 0.0), 2).is_ok());
    // U(1, 2, x) = 1/x, U(2, 3, x) = 1/x^2, U(3, 4, x) = 1/x^3
    assert!(check_u(1.0, 2.0, 4.0, [0.25, 0.0625, 0.015625], 2).is_ok());
}

#[test]
fn wrong_values() {
    let e = std::f64::consts::E;
    for f in [1.0 + 3e-14, 1.0 - 3e-14, -1.0, 2.0, 0.0] {
        assert!(check_m(1.5, 1.5, (1.0, 0.0), (e * f, 0.0), 100).is_err());
        assert!(check_0f1(0.5, (-0.25, 0.0), (0.5403023058681398 * f, 0.0), 100).is_err());
        assert!(check_u(1.0, 2.0, 4.0, [0.25 * f, 0.0625, 0.015625], 100).is_err());
        assert!(check_u(1.0, 2.0, 4.0, [0.25 * f, 0.0625 * f, 0.015625 * f], 100).is_err());
    }
    // the conjugate, and U(a, b) taken for U(a, b + 1)
    assert!(check_m(1.0, 1.0, (0.0, 1.0), (0.5403023058681398, -0.8414709848078965), 100).is_err());
    assert!(check_u(1.0, 3.0, 4.0, [0.25, 0.0625, 0.015625], 100).is_err());
}

#[test]
fn outside_its_range() {
    assert!(check_m(1.0, -1.0, (1.0, 0.0), (1.0, 0.0), 100).is_err());
    assert!(check_m(1.0, 1.0, (1e6, 0.0), (1.0, 0.0), 100).is_err());
    assert!(check_u(1.0, 1.0, -1.0, [1.0; 3], 100).is_err());
    assert!(check_u(1.0, 1.0, 1.0, [f64::NAN; 3], 100).is_err());
}
