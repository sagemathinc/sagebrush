//! Closed forms and symmetries.
use remez::*;

fn power(x: f64, n: usize) -> Dd {
    (0..n).fold(Dd::ONE, |p, _| p * Dd::from(x))
}

fn run(f: &dyn Fn(f64) -> Dd, a: f64, b: f64, m: usize, k: usize, cuts: &[f64], eta: f64) -> Best {
    let p = Problem { f, w: None, a, b, m, k, breakpoints: cuts };
    best(&p, &Options { f_rel_err: eta, ..Options::default() }).unwrap()
}

fn holds(r: &Best, exact: f64) {
    assert!(r.lower <= exact * (1.0 + 1e-15) && exact <= r.upper * (1.0 + 1e-15), "{} {exact} {}", r.lower, r.upper);
}

#[test]
fn monic_power_has_error_two_to_minus_m() {
    for m in 0..=60 {
        let r = run(&|x| power(x, m + 1), -1.0, 1.0, m, 0, &[], 1e-30);
        holds(&r, 0.5f64.powi(m as i32));
        assert_eq!(r.status, Status::Converged, "m={m}");
        assert_eq!(r.reference.len(), m + 2);
    }
}

#[test]
fn simple_pole_closed_form() {
    for c in [1.01, 1.25, 2.0, 10.0] {
        for m in [0, 1, 2, 5, 10, 20, 40] {
            // 1/(x-c), c > 1: (c - sqrt(c^2-1))^m / (c^2-1)
            let c2 = Dd::from(c) * Dd::from(c) - Dd::ONE;
            let rho = Dd::from(c) - c2.sqrt();
            let exact = (0..m).fold(Dd::ONE / c2, |p, _| p * rho).hi;
            if exact < 1e-17 {
                continue;
            }
            let r = run(&|x| Dd::ONE / Dd::diff(x, c), -1.0, 1.0, m, 0, &[], 1e-29);
            holds(&r, exact);
            assert_eq!(r.status, Status::Converged, "c={c} m={m}");
        }
    }
}

#[test]
fn linear_and_constant_by_hand() {
    // sqrt on [0,1], degree 1: error 1/8; x^2 on [0,1], degree 1: 1/8; |x| degree 0: 1/2
    holds(&run(&|x| Dd::from(x).sqrt(), 0.0, 1.0, 1, 0, &[], 1e-30), 0.125);
    holds(&run(&|x| power(x, 2), 0.0, 1.0, 1, 0, &[], 1e-30), 0.125);
    holds(&run(&|x| Dd::from(x.abs()), -1.0, 1.0, 0, 0, &[], 0.0), 0.5);
    // a constant for 1/x on [1,2] with weight x: |1 - c x| levelled at c = 2/3, error 1/3
    let p = Problem {
        f: &|x| Dd::ONE / Dd::from(x),
        w: Some(&|x| x),
        a: 1.0,
        b: 2.0,
        m: 0,
        k: 0,
        breakpoints: &[],
    };
    holds(&best(&p, &Options { f_rel_err: 1e-30, ..Options::default() }).unwrap(), 1.0 / 3.0);
}

#[test]
fn even_function_gives_even_result() {
    let f = |x: f64| Dd::from(x.abs());
    for m in [2usize, 6, 20] {
        let even = run(&f, -1.0, 1.0, m, 0, &[0.0], 0.0);
        let odd = run(&f, -1.0, 1.0, m + 1, 0, &[0.0], 0.0);
        assert!((even.error - odd.error).abs() < 1e-11 * even.error);
        let c = odd.r.cheb.as_ref().unwrap();
        assert!(c.iter().skip(1).step_by(2).all(|c| c.hi.abs() < 1e-9), "m={m}");
    }
}

#[test]
fn abs_and_sqrt_have_the_same_errors() {
    // E_{2n,2n}(|x|,[-1,1]) = E_{n,n}(sqrt x,[0,1]) (Filip et al., Section 6)
    for n in [1, 2, 3, 5, 7] {
        let u = run(&|x| Dd::from(x.abs()), -1.0, 1.0, 2 * n, 2 * n, &[0.0], 0.0);
        let v = run(&|x| Dd::from(x).sqrt(), 0.0, 1.0, n, n, &[], 1e-30);
        assert_eq!((u.status, v.status), (Status::Converged, Status::Converged), "n={n}");
        assert!(u.lower <= v.upper && v.lower <= u.upper);
    }
}

#[test]
fn degenerate_types_are_recognised() {
    // even f: type (2n+1,2n+1) is not better than (2n,2n)
    for n in [0usize, 1, 2, 3] {
        let u = run(&|x| Dd::from(x.abs()), -1.0, 1.0, 2 * n + 1, 2 * n + 1, &[0.0], 0.0);
        assert_eq!((u.status, u.defect), (Status::Converged, 1), "n={n}");
        assert_eq!(u.reference.len(), 4 * n + 3);
        assert_eq!((u.r.m, u.r.k), (2 * n, 2 * n));
    }
}

#[test]
fn function_of_the_type_itself() {
    let f = |x: f64| (Dd::from(x) + Dd::from(3.0)) / (Dd::from(x) * Dd::from(x) + Dd::from(2.0));
    for (m, k) in [(1, 2), (2, 2), (2, 3), (5, 5)] {
        let r = run(&f, -1.0, 1.0, m, k, &[], 1e-30);
        assert!(r.error < 1e-26 && r.status != Status::Failed, "{m} {k} {:e} {:?}", r.error, r.status);
    }
    let r = run(&|x| power(x, 3), -1.0, 1.0, 5, 0, &[], 1e-30);
    assert!(r.error < 1e-28);
}

#[test]
fn published_values() {
    // Filip et al. 2018, Section 6: type (80,80) for |x|, 4.39e-12, is type (40,40) for sqrt.
    let r = run(&|x| Dd::from(x).sqrt(), 0.0, 1.0, 40, 40, &[], 1e-30);
    assert_eq!(r.status, Status::Converged);
    assert!((r.error - 4.39e-12).abs() < 0.005e-12, "{:e}", r.error);
    // Pachon and Trefethen 2009, Section 1: exp|x|, degree 100
    let r = run(&|x| Dd::from(x.abs().exp()), -1.0, 1.0, 100, 0, &[0.0], 1e-15);
    assert!((r.error - 0.002801440898864).abs() < 1e-11, "{:e}", r.error);
    // that is the error of their approximation, so it cannot be below E*
    assert!(r.lower <= 0.002801440898864);
}

#[test]
fn affine_and_scale_changes() {
    let base = run(&|x| Dd::from((3.0 * x).cos()), -1.0, 1.0, 4, 3, &[], 1e-15);
    // y = 2^40 x + 2^41 is exact on these points; f times 2^300
    let (s, c) = (2f64.powi(40), 2f64.powi(41));
    let big = 2f64.powi(300);
    let r = run(&|y| Dd::from(big * (3.0 * ((y - c) / s)).cos()), c - s, c + s, 4, 3, &[], 1e-15);
    assert!((r.error / big - base.error).abs() < 1e-9 * base.error, "{:e} {:e}", r.error / big, base.error);
}
