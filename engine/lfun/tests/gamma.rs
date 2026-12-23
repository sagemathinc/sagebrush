// ln Gamma(z) and Gamma(a, z) against tests/gamma_reference.txt: mpmath at 40 digits (run as an
// oracle by gen/gamma_reference.py) at 200 points for ln Gamma and 1,064 for Gamma(a, z), over
// the region the L-series uses, near and at the poles of Gamma(a), and on the real line.
use sagebrush_lfun::{gamma_inc, ln_gamma, C64};

fn lines(kind: &str) -> Vec<Vec<f64>> {
    include_str!("gamma_reference.txt")
        .lines()
        .filter(|l| l.starts_with(kind))
        .map(|l| l.split_whitespace().skip(1).map(|x| x.parse().unwrap()).collect())
        .collect()
}

#[test]
fn ln_gamma_against_mpmath() {
    let mut worst = 0f64;
    for v in lines("lg ") {
        let z = C64::new(v[0], v[1]);
        let want = C64::new(v[2], v[3]);
        let got = ln_gamma(z).unwrap();
        // the values' relative error; the logarithm's imaginary part grows like |z| ln |z|, and its
        // rounding with it, so the bound allows for that
        let err = ((got - want).exp() - 1.0).abs();
        let allow = 1e-15 * (got.abs() + 20.0);
        worst = worst.max(err / allow);
        assert!(err < allow, "ln Gamma({:?}) = {:?}, mpmath {:?} (error {:.1e})", z, got, want, err);
    }
    eprintln!("ln Gamma: largest error {:.2} of the allowance", worst);
}

#[test]
fn gamma_inc_against_mpmath() {
    let mut worst = 0f64;
    for v in lines("inc ") {
        let (a, z) = (C64::new(v[0], v[1]), C64::new(v[2], v[3]));
        let (want, ln_scale) = (C64::new(v[4], v[5]), v[6]);
        let g = gamma_inc(a, z).unwrap();
        // |Gamma(a, z) - reference| / max(|Gamma(a, z)|, |Gamma(a)|) (|z^a e^-z| at the poles)
        let err = ((g.ln - ln_scale).exp() * g.m - (want - ln_scale).exp()).abs();
        worst = worst.max(err);
        assert!(err < 2e-12, "Gamma({:?}, {:?}): error {:.1e}", a, z, err);
    }
    eprintln!("Gamma(a, z): largest error {:.2e}", worst);
}

// Codex EN09 F2: Re a < 0, against tests/gamma_negative_reference.txt (mpmath at 60 digits, by
// gen/gamma_negative_reference.py), each value against |Gamma(a, z)| itself: the series' sum and
// its difference Gamma(a) - gamma(a, z) both cancel there far beyond the L-series' rays.
#[test]
fn gamma_inc_with_negative_re_a_against_mpmath() {
    let neg: Vec<Vec<f64>> = include_str!("gamma_negative_reference.txt")
        .lines()
        .filter(|l| l.starts_with("neg "))
        .map(|l| l.split_whitespace().skip(1).map(|x| x.parse().unwrap()).collect())
        .collect();
    assert!(neg.len() > 400);
    let mut worst = 0f64;
    for v in neg {
        let (a, z) = (C64::new(v[0], v[1]), C64::new(v[2], v[3]));
        let want = C64::new(v[4], v[5]);
        let g = gamma_inc(a, z).unwrap();
        let err = ((g.ln - want).exp() * g.m - 1.0).abs();
        worst = worst.max(err);
        assert!(err < ALLOW_NEG, "Gamma({:?}, {:?}): relative error {:.1e}", a, z, err);
    }
    eprintln!("Gamma(a, z), Re a < 0: largest relative error {:.2e}", worst);
}

const ALLOW_NEG: f64 = 4e-12;

// Where the fraction's terms fall, rise again and then fall for good: a loop that stops at the first small term was off
// by up to 3e-4 of max(|Gamma(a)|, |Gamma(a, z)|) (at the first point), against tests/gamma_late_reference.txt (mpmath,
// by gen/gamma_late_reference.py).
#[test]
fn gamma_inc_where_the_fraction_converges_late() {
    let rows: Vec<Vec<f64>> = include_str!("gamma_late_reference.txt")
        .lines()
        .map(|l| l.split_whitespace().skip(1).map(|x| x.parse().unwrap()).collect())
        .collect();
    assert_eq!(rows.len(), 60);
    let mut worst = 0f64;
    for v in rows {
        let (a, z) = (C64::new(v[0], v[1]), C64::new(v[2], v[3]));
        let want = C64::new(v[4], v[5]);
        let g = gamma_inc(a, z).unwrap();
        let scale = (ln_gamma(a).unwrap().re - want.re).max(0.0).exp();
        let err = ((g.ln - want).exp() * g.m - 1.0).abs() / scale;
        worst = worst.max(err);
        assert!(err < 2e-12, "Gamma({:?}, {:?}): error {:.1e}", a, z, err);
    }
    eprintln!("Gamma(a, z), late convergence: largest error {:.2e}", worst);
}

#[test]
fn the_audit_witness() {
    // Gamma(-40 - 5i, 30i) (PARI and mpmath agree): it was -1.49e-54 + 2.77e-55 i
    let g = gamma_inc(C64::new(-40.0, -5.0), C64::new(0.0, 30.0)).unwrap().value();
    let want = C64::new(-3.25119992042747247e-58, 2.23460067439341943e-58);
    assert!((g - want).abs() < 1e-12 * want.abs(), "{:?}", g);
}

// Codex EN09 F1: ln |z| past the largest double (|z| itself overflows), and below the
// smallest normal one (|z| underflows)
#[test]
fn ln_of_extreme_arguments() {
    let l = C64::new(f64::MAX, f64::MAX).ln();
    assert!((l.re - 710.1292864836639).abs() < 1e-12 && (l.im - std::f64::consts::FRAC_PI_4).abs() < 1e-15, "{:?}", l);
    let l = C64::new(1e-310, 1e-310).ln();
    assert!((l.re - (-713.4548052378742)).abs() < 1e-12, "{:?}", l);
    // a real argument: ln |x| itself
    assert_eq!(C64::new(-7.5, 0.0).ln().re, 7.5f64.ln());
}

// a next to a large z (about 20,000 terms), against the leading terms of F(a, a) = sqrt(pi/(2a)) + ..., by mpmath; and an
// exponent past the doubles is an error, not a NaN
#[test]
fn gamma_inc_at_large_arguments() {
    let g = gamma_inc(C64::new(1e10, 0.0), C64::new(1e10 + 100.0, 0.0)).unwrap();
    assert!((g.m.re / 1.2523114303198e-5 - 1.0).abs() < 1e-13, "{:?}", g);
    // z a little past a: about 27,000 terms; then complex arguments with |a| up to 1e12 where the terms fall, rise and
    // fall again, F by its convergents near F - G and Stirling's G.  F = int_0^oo e^(-z t) (1 + t)^(a - 1) dt by mpmath
    let c = C64::new;
    for (a, z, want, tol) in [
        (c(1e12, 0.0), c(1000000111000.0, 0.0), c(1.1496016786080100544e-6, 0.0), 1e-13),
        (c(1e13, 0.0), c(10000000389000.0, 0.0), c(3.6024593482581621892e-7, 0.0), 1e-13),
        (c(3e6, -4e6), c(2986583.5921350014, -4013416.4078649986), c(-0.000038020136373442171692, 0.000037357445565928957573), 1e-13),
        (c(8e11, 5.6e11), c(799996047229.9348, 560006917347.614), c(-6.3935488918985820593e-8, -1.101227636843539538e-7), 1e-13),
    ] {
        let g = gamma_inc(a, z).unwrap();
        assert!((g.m - want).abs() < tol * want.abs(), "Gamma({:?}, {:?}): {:?}", a, z, g.m);
    }
    if let Ok(g) = gamma_inc(C64::new(1e308, 1.0), C64::new(1.2e308, 1.0)) {
        assert!(g.ln.is_finite() && g.m.is_finite(), "{:?}", g);
    }
}

#[test]
fn gamma_inc_refuses_outside_its_domain() {
    let a = C64::new(1.0, 2.0);
    assert!(gamma_inc(a, C64::new(-1.0, 0.5)).is_err());
    assert!(gamma_inc(a, C64::ZERO).is_err());
    assert!(gamma_inc(C64::new(f64::NAN, 0.0), C64::ONE).is_err());
    assert!(gamma_inc(C64::new(-2000.0, 0.0), C64::ONE).is_err());
    assert!(ln_gamma(C64::new(-3.0, 0.0)).is_none());
    assert!(ln_gamma(C64::ZERO).is_none());
}

#[test]
fn special_values() {
    // Gamma(1, z) = e^-z, Gamma(1/2, x) = sqrt(pi) erfc(sqrt x), Gamma(0, x) = E_1(x)
    for z in [C64::new(0.3, 0.0), C64::new(2.5, -1.0), C64::new(40.0, 7.0), C64::new(0.01, 3.0)] {
        let g = gamma_inc(C64::ONE, z).unwrap().value();
        assert!((g - (-z).exp()).abs() <= 1e-14 * (-z).exp().abs(), "Gamma(1, {:?}) = {:?}", z, g);
    }
    // E_1(1) = 0.219383934395520273677163775460...
    let e1 = gamma_inc(C64::ZERO, C64::ONE).unwrap().value();
    assert!((e1.re - 0.219_383_934_395_520_3).abs() < 1e-15 && e1.im.abs() < 1e-16, "E_1(1) = {:?}", e1);
    // ln Gamma(1/2) = ln sqrt(pi) (to a few units of 1e-15: the shift to |z| >= 15 adds fifteen
    // logarithms, and Stirling's leading term is about 40 there)
    let h = ln_gamma(C64::new(0.5, 0.0)).unwrap();
    assert!((h.re - 0.572_364_942_924_700_1).abs() < 1e-14 && h.im == 0.0, "ln Gamma(1/2) = {:?}", h);
}
