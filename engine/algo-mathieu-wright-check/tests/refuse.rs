//! What the check must accept and refuse. The accepted values are known in closed form or from published tables.
use wright_check::{check_log_phi, check_omega, check_phi, pi_f64, Verdict::*};

const EPS: f64 = f64::EPSILON;

#[test]
fn accepts_known_values() {
    assert!((pi_f64() - std::f64::consts::PI).abs() < 1e-15);
    // omega(0) = W_0(1), omega(1) = 1, omega(2 + log 2) = 2
    assert_eq!(check_omega(0.0, 0.0, (0.567143290409783872999968662210, 0.0), EPS), Right);
    assert_eq!(check_omega(1.0, 0.0, (1.0, 0.0), 1e-60), Right);
    assert_eq!(check_omega(2.0 + std::f64::consts::LN_2, 0.0, (2.0, 0.0), 2.0 * EPS), Right);
    // e^x/Gamma(b), 1/Gamma(1/2) = 1/sqrt(pi)
    assert_eq!(check_phi(0.0, 1.0, 1.0, std::f64::consts::E, EPS), Right);
    assert_eq!(check_phi(3.0, 0.5, 0.0, std::f64::consts::FRAC_2_SQRT_PI / 2.0, EPS), Right);
    // Phi(1, 1; 1) = I_0(2) (Abramowitz and Stegun, Table 9.11 gives sum 1/k!^2 = 2.2795853023360673)
    assert_eq!(check_phi(1.0, 1.0, 1.0, 2.2795853023360673, 2.0 * EPS), Right);
    assert_eq!(check_log_phi(0.0, 1.0, 5.0, 5.0, 1e-18), Right);
    assert_eq!(check_log_phi(1.0, 1.0, 0.0, 0.0, 1e-18), Right);
    assert_eq!(check_log_phi(1.0, 0.0, 0.0, f64::NEG_INFINITY, EPS), Right);
    assert_eq!(check_phi(0.0, 1.0, 710.0, f64::INFINITY, EPS), Right);
}

#[test]
fn refuses_broken_values() {
    let w = 0.5671432904097838;
    assert_eq!(check_omega(0.0, 0.0, (w * (1.0 + 6.0 * EPS), 0.0), 4.0 * EPS), Wrong);
    assert_eq!(check_omega(0.0, 0.0, (w, 1e-15), EPS), Wrong);
    assert_eq!(check_omega(0.0, 0.0, (0.0, 0.0), EPS), Wrong);
    assert_eq!(check_omega(0.0, 0.0, (f64::NAN, 0.0), EPS), Wrong);
    // the value of W_1 or the other side of the cut, z = -2 + i pi (below pi): W_0(-e^-2) = -0.1585943395...
    let pi = std::f64::consts::PI;
    assert_eq!(check_omega(-2.0, pi, (-0.15859433956303937, 2.3e-17), 1e-14), Right);
    assert_eq!(check_omega(-2.0, pi, (-3.1461932206205825, 0.0), 1e-14), Wrong);
    // the conjugate
    assert_ne!(check_omega(1.0, 2.0, (0.9, -1.0), 1e-3), Right);
    let i0 = 2.2795853023360673;
    assert_eq!(check_phi(1.0, 1.0, 1.0, i0 * (1.0 + 6.0 * EPS), 4.0 * EPS), Wrong);
    assert_eq!(check_phi(1.0, 1.0, 1.0, -i0, 4.0 * EPS), Wrong);
    assert_eq!(check_phi(1.0, 1.0, 1.0, f64::INFINITY, 4.0 * EPS), Wrong);
    assert_eq!(check_phi(1.0, 1.0, 1.0, f64::NAN, 4.0 * EPS), Wrong);
    // the first term forgotten, and a and b exchanged
    assert_eq!(check_phi(1.0, 1.0, 1.0, i0 - 1.0, 4.0 * EPS), Wrong);
    assert_eq!(check_phi(1.0, 2.0, 1.0, i0, 4.0 * EPS), Wrong);
    assert_eq!(check_log_phi(0.0, 1.0, 5.0, 5.0 * (1.0 + 3.0 * EPS), EPS), Wrong);
    // log(1 + 1e-20) is not 0
    assert_eq!(check_log_phi(1.0, 1.0, 1e-20, 0.0, EPS), Wrong);
    assert_eq!(check_log_phi(1.0, 1.0, 1e-20, 1e-20, EPS), Right);
}

/// Wrong real values at real z: the exponent of the zero imaginary part grew until it overflowed (round 2).
#[test]
fn refuses_real_values() {
    for u in [0.6, 1.0, 0.5, -1.0, 5e-324, 1e300, -1e300] {
        assert_eq!(check_omega(0.0, 0.0, (u, 0.0), 1e-14), Wrong, "{u:e}");
    }
    for x in [-1.0, 0.0, 1.0, 5.0, 600.0] {
        assert_eq!(check_omega(x, 0.0, (-1.0, 0.0), 1e-14), Wrong, "{x}");
        assert_eq!(check_omega(x, 0.0, (0.0, 1.0), 1e-14), Wrong, "{x}");
    }
}

/// Phi(0, 0; x) = Phi(a, 0; 0) = 0 exactly.
#[test]
fn phi_is_zero() {
    for (a, x) in [(0.0, 3.0), (2.0, 0.0), (0.0, 0.0)] {
        assert_eq!(check_phi(a, 0.0, x, 0.0, EPS), Right);
        assert_eq!(check_phi(a, 0.0, x, 7.0, EPS), Wrong);
        assert_eq!(check_log_phi(a, 0.0, x, f64::NEG_INFINITY, EPS), Right);
        assert_eq!(check_log_phi(a, 0.0, x, -700.0, EPS), Wrong);
    }
}

#[test]
fn says_when_it_cannot() {
    assert_eq!(check_phi(1.0, 1e5, 1.0, 0.0, EPS), Undecided);
    assert_eq!(check_phi(-1.0, 1.0, 1.0, 0.0, EPS), Undecided);
    assert_eq!(check_omega(f64::NAN, 1.0, (0.0, 1.0), EPS), Undecided);
}
