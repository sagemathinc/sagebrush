//! Right answers in closed form are accepted, broken ones are refused.
use mateq_check::{linear, riccati, Case, Eq};

const G: f64 = std::f64::consts::SQRT_2;

fn care(x: &[f64], k: &[f64]) -> Result<mateq_check::Report, String> {
    // x' = x + u, Q = R = 1: X = 1 + sqrt 2; the other solution 1 - sqrt 2 gives an unstable loop
    riccati(&Case { discrete: false, n: 1, m: 1, a: &[1.0], b: &[1.0], q: &[1.0], r: &[1.0], e: None, s: None, x, k }, 1e-15, 1e-14)
}

#[test]
fn scalar_care() {
    assert!(care(&[1.0 + G], &[1.0 + G]).is_ok());
    let e = care(&[1.0 - G], &[1.0 - G]).unwrap_err();
    assert!(e.contains("not stable") || e.contains("right half"), "{e}");
    assert!(care(&[(1.0 + G) * (1.0 + 1e-12)], &[1.0 + G]).unwrap_err().contains("residual"));
    assert!(care(&[1.0 + G], &[2.4142]).unwrap_err().contains("gain"));
    assert!(care(&[f64::NAN], &[1.0]).is_err());
    assert!(care(&[], &[1.0]).is_err());
    assert!(care(&[1.0 + G], &[]).is_err());
}

#[test]
fn double_integrator() {
    // A = [0 1; 0 0], B = e2, Q = I, R = 1: X = [s 1; 1 s], s = sqrt 3
    let s = 3f64.sqrt();
    let run = |x: &[f64], k: &[f64]| riccati(&Case { discrete: false, n: 2, m: 1, a: &[0.0, 0.0, 1.0, 0.0], b: &[0.0, 1.0], q: &[1.0, 0.0, 0.0, 1.0], r: &[1.0], e: None, s: None, x, k }, 1e-15, 1e-14);
    assert!(run(&[s, 1.0, 1.0, s], &[1.0, s]).is_ok());
    assert!(run(&[-s, 1.0, 1.0, -s], &[1.0, -s]).unwrap_err().contains("stable"));
    assert!(run(&[s, 1.0, 1.0 + f64::EPSILON, s], &[1.0, s]).unwrap_err().contains("Hermitian"));
}

#[test]
fn scalar_dare() {
    // x+ = 2 x + u, Q = 0, R = 1: X = 3 stabilizes (closed loop 1/2), X = 0 does not
    let run = |x: f64, k: f64| riccati(&Case { discrete: true, n: 1, m: 1, a: &[2.0], b: &[1.0], q: &[0.0], r: &[1.0], e: None, s: None, x: &[x], k: &[k] }, 1e-15, 1e-14);
    let ok = run(3.0, 1.5).unwrap();
    assert_eq!(ok.residual, 0.0);
    assert!(run(0.0, 0.0).unwrap_err().contains("stable"));
    assert!(run(3.0, 1.4).unwrap_err().contains("gain"));
    // the closed loop on the circle: x+ = x + u, Q = 0
    let c = Case { discrete: true, n: 1, m: 1, a: &[1.0], b: &[1.0], q: &[0.0], r: &[1.0], e: None, s: None, x: &[0.0], k: &[0.0] };
    assert!(riccati(&c, 1e-15, 1e-14).unwrap_err().contains("stable"));
}

#[test]
fn complex_dare_with_e_and_s() {
    // n = m = 1: a = 2i, b = 1, e = 2, q = 0, r = 1, s = 0: |a|^2 x - |e|^2 x - |a|^2 x^2 / (1 + x) = 0 has x = 0 only when
    // |a| = |e|; with a = 4i: 12 x = 16 x^2 / (1 + x), x = 3, gain x a / (1 + x) = 3i, loop (4i - 3i) / 2
    let run = |k: (f64, f64)| riccati(&Case { discrete: true, n: 1, m: 1, a: &[(0.0, 4.0)], b: &[(1.0, 0.0)], q: &[(0.0, 0.0)], r: &[(1.0, 0.0)], e: Some(&[(2.0, 0.0)]), s: Some(&[(0.0, 0.0)]), x: &[(3.0, 0.0)], k: &[k] }, 1e-15, 1e-14);
    assert!(run((0.0, 3.0)).is_ok());
    assert!(run((0.0, -3.0)).is_err());
}

#[test]
fn linear_equations() {
    // A = [1 2; 0 3], B = [4], X = (1, 1)^T: A X + X B = (7, 7)^T; A X B - X = (11, 11)^T
    let a = [1.0, 0.0, 2.0, 3.0];
    assert_eq!(linear(Eq::Sylvester, &a, 2, &[4.0], 1, &[7.0, 7.0], &[1.0, 1.0], false, 1e-16), Ok(0.0));
    assert_eq!(linear(Eq::Stein, &a, 2, &[4.0], 1, &[-11.0, -11.0], &[1.0, 1.0], false, 1e-16), Ok(0.0));
    assert!(linear(Eq::Sylvester, &a, 2, &[4.0], 1, &[7.0, 7.0], &[1.0, 1.0 + 1e-14], false, 1e-16).is_err());
    assert!(linear(Eq::Stein, &a, 2, &[4.0], 1, &[11.0, 11.0], &[1.0, 1.0], false, 1e-3).is_err());
    assert!(linear(Eq::Sylvester, &a, 2, &[4.0], 1, &[7.0, 7.0], &[1.0], false, 1.0).is_err());
    assert!(linear(Eq::Sylvester, &a, 2, &[4.0], 1, &[7.0, 7.0], &[1.0, f64::INFINITY], false, 1.0).is_err());
    // Hermitian to one unit only
    let x = [1.0, 0.5, 0.5 + f64::EPSILON, 1.0];
    assert!(linear(Eq::Stein, &[0.0; 4], 2, &[0.0; 4], 2, &x, &x, false, 1e-16).is_ok());
    assert!(linear(Eq::Stein, &[0.0; 4], 2, &[0.0; 4], 2, &x, &x, true, 1e-16).unwrap_err().contains("Hermitian"));
}

/// Sizes that overflow or underflow must not hide the residual (each of these broken X was accepted by the first version).
#[test]
fn extreme_sizes_hide_nothing() {
    let run = |a: &[f64], m: usize, b: &[f64], c: &[f64], x: &[f64]| linear(Eq::Sylvester, a, m, b, 1, c, x, false, 1e-14);
    // diag(1e200, 1) X = (0, 1e200)
    let a = [1e200, 0.0, 0.0, 1.0];
    assert_eq!(run(&a, 2, &[0.0], &[0.0, 1e200], &[0.0, 1e200]), Ok(0.0));
    for bad in [5e199, -7e199, 0.0] {
        assert!(run(&a, 2, &[0.0], &[0.0, 1e200], &[0.0, bad]).is_err(), "{bad:e}");
    }
    // 2e-200 x = 0, and = 2e-320
    assert_eq!(run(&[1e-200], 1, &[1e-200], &[0.0], &[0.0]), Ok(0.0));
    assert!(run(&[1e-200], 1, &[1e-200], &[0.0], &[1e-200]).is_err());
    assert!(run(&[1e-200], 1, &[1e-200], &[2e-320], &[0.0]).is_err());
    assert!(run(&[1e-200], 1, &[1e-200], &[2e-320], &[2e-320 / 2e-200]).is_ok());
    // a x b - x + 1 = 0 with a b beyond the range: x = -1e-400 is not 0
    assert!(linear(Eq::Stein, &[1e200], 1, &[1e200], 1, &[1.0], &[-0.0], false, 1e-14).is_err());
    // the Riccati equations: 2 a x - x^2 b^2 / r + q = 0 with q far below r, and with all numbers small
    let ric = |discrete: bool, a: f64, q: f64, r: f64, x: f64, k: f64| riccati(&Case { discrete, n: 1, m: 1, a: &[a], b: &[1.0], q: &[q], r: &[r], e: None, s: None, x: &[x], k: &[k] }, 1e-14, 1e-3);
    assert!(ric(false, -1.0, 1e-20, 1e280, 5e-21, 5e-301).is_ok());
    assert!(ric(false, -1.0, 1e-20, 1e280, 0.0, 0.0).is_err());
    assert!(ric(false, -1.0, 1e-20, 1e280, 5.0001e-21, 5.0001e-301).is_err());
    assert!(ric(true, 0.5, 1e-20, 1e280, 4e-20 / 3.0, 2e-300 / 3.0).is_ok());
    assert!(ric(true, 0.5, 1e-20, 1e280, 0.0, 0.0).is_err());
    assert!(ric(false, -1.0, 1e300, 1e-12, 1e144, 1e156).is_ok());
    assert!(ric(false, -1.0, 1e300, 1e-12, 1.0001e144, 1.0001e156).is_err());
}

/// Entries lost against others of the same matrix (each broken answer was accepted by the version of round 2).
#[test]
fn entries_far_apart_hide_nothing() {
    // A = diag(2^e, 2^-75 or so), B = 2 A_22, C = (0, B): x = (0, 2/3)
    let p = |e: i32| 2f64.powi(e);
    for (big, small) in [(1000, -75), (900, -175)] {
        let run = |x: f64| linear(Eq::Sylvester, &[p(big), 0.0, 0.0, p(small)], 2, &[p(small + 1)], 1, &[0.0, p(small + 1)], &[0.0, x], false, 1e-14);
        assert!(run(1.0).unwrap_err().contains("out of range"));
        assert!(run(0.5).unwrap_err().contains("out of range"));
    }
    // the same with a spread that is no trouble: right is accepted, wrong refused
    let run = |x: f64| linear(Eq::Sylvester, &[p(500), 0.0, 0.0, p(-75)], 2, &[p(-74)], 1, &[0.0, p(-74)], &[0.0, x], false, 1e-14);
    assert!(run(2.0 / 3.0).is_ok());
    assert!(run(1.0).unwrap_err().contains("residual"));
}

/// A gain that underflows on both sides of the comparison; found while repairing the fault above.
#[test]
fn a_tiny_gain_hides_nothing() {
    // a x a - x - (a x b)^2 / (r + b x b) + q = 0 with a = 2^-600, b = 2^-500, r = 1: x = q, k = a b x
    let p = |e: i32| 2f64.powi(e);
    let run = |a: f64, b: f64, x: f64, k: f64| riccati(&Case { discrete: true, n: 1, m: 1, a: &[a], b: &[b], q: &[1.0], r: &[1.0], e: None, s: None, x: &[x], k: &[k] }, 1e-14, 1e-3);
    assert!(run(p(-600), p(-500), 1.0, 0.0).is_err(), "k = 0 is not 2^-1100");
    assert!(run(p(-600), p(-420), 1.0, p(-1020)).is_err() && run(p(-600), p(-420), 1.0, 1.25 * p(-1020)).is_err());
    assert!(run(p(-60), p(-50), 1.0, p(-110)).is_ok());
    assert!(run(p(-60), p(-50), 1.0, 1.25 * p(-110)).unwrap_err().contains("gain"));
    // b = 0: k = 0 exactly
    assert!(run(0.5, 0.0, 4.0 / 3.0, 0.0).is_ok());
    assert!(run(0.5, 0.0, 4.0 / 3.0, 1e-300).is_err());
    // Q = 2^-1074 is not 0, so X = 0 is no solution
    let c = Case { discrete: false, n: 1, m: 1, a: &[-1.0], b: &[1.0], q: &[5e-324], r: &[1.0], e: None, s: None, x: &[0.0], k: &[0.0] };
    assert!(riccati(&c, 1e-14, 1e-3).is_err());
}

/// The closed loop a r / (r + b^2 x) = 1e3 or so is unstable, but a - b k is lost in the rounding errors of
/// double-double arithmetic: often 0, which looks stable. (The version of round 2 accepted 63 of these 200.)
#[test]
fn a_cancelled_closed_loop_is_not_stable() {
    let run = |a: f64, b: f64, q: f64, r: f64, x: f64, k: f64| riccati(&Case { discrete: true, n: 1, m: 1, a: &[a], b: &[b], q: &[q], r: &[r], e: None, s: None, x: &[x], k: &[k] }, 1e-14, 1e-12);
    let mut accepted = 0;
    for i in 0..200 {
        let t = f64::from(i) / 200.0;
        let (a, b, r, x) = (1e93 * (1.0 + t), 1.3 - 0.21 * t, 1.9 - 0.7 * t, 1e90 * (1.7 + 0.3 * t));
        // q = x - a^2 x r / (r + b^2 x), about - a^2 r / b^2
        let q = x - a * (a / (r / x + b * b)) * r;
        accepted += usize::from(run(a, b, q, r, x, a * (b * x / (r + b * b * x))).is_ok());
    }
    assert_eq!(accepted, 0);
    // a loop of 1/2 with little cancellation: a = 2, r = 1, x = 3
    assert!(run(2.0, 1.0, 0.0, 1.0, 3.0, 1.5).is_ok());
}

/// Orders whose product overflows are a wrong length, not a panic.
#[test]
fn absurd_orders() {
    let (e, h): ([f64; 0], usize) = ([], 1 << (usize::BITS / 2));
    assert!(linear(Eq::Sylvester, &e, h, &e, 0, &e, &e, false, 1e-10).is_err());
    assert!(linear(Eq::Stein, &e, 0, &e, usize::MAX, &e, &e, false, 1e-10).is_err());
    let c = Case { discrete: false, n: h, m: 0, a: &e, b: &e, q: &e, r: &e, e: None, s: None, x: &e, k: &e };
    assert!(riccati(&c, 1e-10, 1e-3).is_err());
}
