//! What the obvious formulas and some libraries give must be refused, and the right values accepted.
//! The right values were computed with mpmath at 60 digits from the definitions.
use misc_check::{check, Fun::*, Refusal::*};

#[test]
fn right_values() {
    let tau = std::f64::consts::TAU;
    for (f, a, v) in [
        (Exprel, vec![1e-10], 1.00000000005),
        (Cosm1, vec![1e-6], -4.999999999999583e-13),
        (Powm1, vec![2.0, 1e-20], 6.931471805599453e-21),
        (Sindg, vec![30.0], 0.5),
        (Sindg, vec![1e200], 0.788010753606722),
        (Cotdg, vec![45.0], 1.0),
        (Sinc, vec![1.0], 0.0),
        (Diric, vec![tau, 2.0], -1.0),
        (Diric, vec![tau, 3.0], 1.0),
        (OwensT, vec![0.0, 1.0], 0.125),
        (Radian, vec![1.0, -60.0, 1e-10], 4.84813681109536e-16),
        (Round, vec![2.5], 2.0),
        (Gammasgn, vec![-0.5], -1.0),
        (Boxcox, vec![0.5, 0.0], -std::f64::consts::LN_2),
        // sums of numbers far below the doubles
        (Logsumexp, vec![0.0, -745.2, -745.2, -745.2, -745.2], 1e-323),
        (Logsumexp, vec![0.0, -1e308], 0.0),
        // poles, exact limits, and values beyond the doubles
        (Tandg, vec![90.0], f64::INFINITY),
        (Cotdg, vec![180.0], f64::INFINITY),
        (InvBoxcox, vec![-1.0, 1.0], 0.0),
        (InvBoxcox1p, vec![-1.0, 1.0], -1.0),
        (InvBoxcox, vec![1.0, -1.0], f64::INFINITY),
        (Powm1, vec![1e10, 1e10], f64::INFINITY),
        (Powm1, vec![-1e10, 1e10 + 1.0], f64::NEG_INFINITY),
        (Powm1, vec![1e10, -1e10], -1.0),
        (Softplus, vec![1e200], 1e200),
        (Boxcox, vec![0.3, 1e200], -1e-200),
        (Boxcox, vec![0.3, -1e200], f64::NEG_INFINITY),
        (InvBoxcox, vec![1e6 * 3.0, 1e-300], f64::INFINITY),
        (Xlogy, vec![-2.0, 0.0], f64::INFINITY),
        (Exprel, vec![1e300], f64::INFINITY),
        (Exprel, vec![-1e300], 1e-300),
        (Log1mexp, vec![-1e300], -0.0),
        (OwensT, vec![1000.0, 2.0], 0.0),
        (OwensT, vec![1e100, 0.5], 0.0),
        (OwensT, vec![300.0, -5e-324], -0.0),
        (OwensT, vec![1.0, 0.0], 0.0),
        (OwensT, vec![0.0, f64::MAX], 0.25),
        (Radian, vec![0.0, 0.0, -5e-324], -0.0),
    ] {
        assert_eq!(check(f, &a, v), Ok(()), "{f:?}{a:?}");
    }
    // 1 + lambda y < 0: outside the domain, whatever the value
    for v in [f64::NAN, 0.0, 1.0] {
        assert_eq!(check(InvBoxcox, &[-2.0, 1.0], v), Err(NotCovered));
        assert_eq!(check(InvBoxcox1p, &[-1.0, 1.0 + f64::EPSILON], v), Err(NotCovered));
    }
}
#[test]
fn broken_values() {
    let tau = std::f64::consts::TAU;
    let bad: Vec<(misc_check::Fun, Vec<f64>, f64)> = vec![
        // the textbook formulas next to their cancellation
        (Exprel, vec![1e-10], (1e-10f64.exp() - 1.0) / 1e-10),
        (Cosm1, vec![1e-6], 1e-6f64.cos() - 1.0),
        (Log1pmx, vec![1e-6], 1e-6f64.ln_1p() - 1e-6),
        (Powm1, vec![2.0, 1e-10], 2f64.powf(1e-10) - 1.0),
        (Powm1, vec![1.0 + 1e-10, 5e12], (5e12 * (1.0 + 1e-10f64).ln()).exp() * (1.0 + 1e-13) - 1.0),
        (Boxcox, vec![2.0, 1e-12], (2f64.powf(1e-12) - 1.0) / 1e-12),
        (InvBoxcox, vec![600.0, 1e-3], (600.0f64.mul_add(1e-3, 1.0).ln() / 1e-3).exp() * (1.0 + 1e-14)),
        (Diric, vec![tau, 2.0], 1.0),
        (Diric, vec![tau * 1024.0, 1e15], 1.0),
        (Sinc, vec![1.0], 3.8981718325193755e-17),
        (Sindg, vec![180.0], 1.2246467991473532e-16),
        (Cosdg, vec![90.0], 6.123233995736766e-17),
        (Sindg, vec![1e200], 0.0),
        (Tandg, vec![45.0], 0.9999999999999989),
        (Cotdg, vec![-1.3e-322], f64::INFINITY),
        (Radian, vec![1.0, -60.0, 1e-10], 0.0),
        (OwensT, vec![2.0, 1.0], -0.011116281722259825),
        (OwensT, vec![2.0, 1.0], 0.0111162817222600),
        (Round, vec![2.5], 3.0),
        (Gammasgn, vec![-1.5], -1.0),
        (Huber, vec![1.0, 3.0], 4.5),
        (Softplus, vec![-800.0], 1e-300),
        (Exprel, vec![715.0], f64::INFINITY),
        (Logaddexp, vec![-40.0, -1e-18], 1e-17),
        (Exprel, vec![1.0], f64::NAN),
        // infinities where the true value is a double, if only just
        (Exprel, vec![716.3], f64::INFINITY),
        (Exprel, vec![716.3], f64::NEG_INFINITY),
        (Cotdg, vec![3.3e-307], f64::INFINITY),
        (Powm1, vec![2.0, 1023.9], f64::INFINITY),
        (InvBoxcox, vec![709.7, 0.0], f64::INFINITY),
        (Boxcox, vec![1.7e308, 1.0], f64::INFINITY),
        (Xlogy, vec![1.7e308, std::f64::consts::E], f64::INFINITY),
        // poles, exact limits, and values beyond the doubles
        (Tandg, vec![90.0], 1.6e16),
        (Xlog1py, vec![2.0, -1.0], f64::INFINITY),
        (Cotdg, vec![180.0], 5.0),
        (InvBoxcox, vec![-1.0, 1.0], 0.5),
        (InvBoxcox, vec![1.0, -1.0], 3.0),
        (InvBoxcox, vec![1.0, -1.0], f64::NAN),
        (Powm1, vec![1e10, 1e10], 3.0),
        (Powm1, vec![1e10, 1e10], f64::NEG_INFINITY),
        (Powm1, vec![0.5, -1e300], 0.0),
        (Softplus, vec![1e200], 3.0),
        (Softplus, vec![1e200], f64::INFINITY),
        (Boxcox, vec![0.3, 1e200], 3.0),
        (Boxcox, vec![0.0 + 5e-324, 1e-300], f64::NEG_INFINITY),
        (OwensT, vec![1000.0, 2.0], 1e-300),
        (OwensT, vec![300.0, 2.0], 0.25),
        (Logsumexp, vec![0.0, -745.2, -745.2, -745.2, -745.2], 0.0),
        // the sign of what underflows
        (Radian, vec![0.0, 0.0, -5e-324], 0.0),
        (Sindg, vec![-5e-324], 0.0),
        (Xlogy, vec![5e-324, 0.9], 0.0),
    ];
    for (f, a, v) in bad {
        assert_eq!(check(f, &a, v), Err(Wrong), "{f:?}{a:?} {v:e}");
    }
    assert_eq!(check(Exprel, &[f64::NAN], 1.0), Err(NotCovered));
    assert_eq!(check(Exprel, &[], 1.0), Err(NotCovered));
    assert_eq!(check(Radian, &[1.0], 1.0), Err(NotCovered));
}
