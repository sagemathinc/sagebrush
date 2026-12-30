//! What the checks must accept and refuse, without the solver.
use sdirk_check::path::{examine, Fault, Task};
use sdirk_check::tableau::*;
use std::cmp::Ordering;

#[test]
fn number_of_trees() {
    assert_eq!((1..=6).map(|p| trees(p).len()).collect::<Vec<_>>(), [1, 1, 2, 4, 9, 20]);
}

/// TR-BDF2 and the main 4(3) method exactly; the rounded fractions of the paper to 24 digits.
#[test]
fn published_tableaux() {
    let mut t = tr_bdf2();
    assert_eq!(t.conditions(200), Ok(()));
    t.order = 3;
    assert!(t.conditions(5).is_err());
    let mut e = esdirk43();
    assert_eq!(e.conditions(24), Ok(()));
    e.d.clear();
    assert_eq!(e.conditions(200), Ok(()));
    e.order = 5;
    assert!(e.conditions(3).is_err());
    let mut e = esdirk54();
    assert_eq!(e.conditions(24), Ok(()));
    e.order = 6;
    assert!(e.conditions(3).is_err());
}

/// |R(iy)| <= 1 for every y: |Q|^2 - |P|^2 = x^m p(x), x = y^2, p > 0 for x > 0 (for 5(4) after dropping
/// coefficients below 1e-24, the rounding of the paper's fractions); R(infinity) = 0; g > 0.
#[test]
fn stability() {
    for (e, digits, zeros) in [(tr_bdf2(), None, 2), (esdirk43(), None, 3), (esdirk54(), Some(24), 3)] {
        assert_eq!(e.a[1][1].sign(), Ordering::Greater);
        let s = e.c.len();
        let small = |x: &Num| digits.map_or(x.sign() == Ordering::Equal, |d| x.below(d));
        let p = e.numerator(None);
        assert!(p[s - 1..].iter().all(small));
        let m = e.margin(&p);
        assert!(m[..zeros].iter().all(small) && small(&m[s]));
        assert!(positive(&m[zeros..s]));
    }
    // the first weights b^ of 4(3): R(infinity) = 0; those of 5(4): |R(infinity)| = 7/20
    let e = esdirk43();
    let p = e.numerator(Some(0));
    assert!(p[5].below(23) && p[6].below(23));
    let e = esdirk54();
    let (p, q) = (e.numerator(Some(0)), e.denominator());
    assert!(p[7].below(24));
    assert!(p[6].minus(&q[6].times(&frac(7, 20))).below(24));
    // (x - 3)^2 + 1/1000 passes, (x - 3)^2 - 1/1000 and x - 1 don't
    assert!(positive(&[frac(9001, 1000), frac(-6, 1), frac(1, 1)]));
    assert!(!positive(&[frac(8999, 1000), frac(-6, 1), frac(1, 1)]));
    assert!(!positive(&[frac(-1, 1), frac(1, 1)]));
}

#[test]
fn one_digit_is_enough() {
    let good = esdirk54();
    for i in 1..7 {
        for j in 1..=i {
            let mut e = good.clone();
            let x = frac(1, 10_000_000_000);
            e.a[i][j] = e.a[i][j].plus(&x);
            assert!(e.conditions(13).is_err(), "{i} {j}");
            // also with the row sum put right
            e.a[i][0] = e.a[i][0].minus(&x);
            assert!(e.conditions(13).is_err(), "{i} {j}");
        }
    }
    assert!(Num::from_double(f64::NAN).is_none());
    assert_eq!(Num::from_double(-0.375), Some(frac(-3, 8)));
}

#[test]
fn paths() {
    let mut f = |_: f64, y: &[f64], o: &mut [f64]| o[0] = -50.0 * y[0];
    let mut task = Task { f: &mut f, mass: None, y0: vec![1.0], t0: 0.0, tf: 1.0, rtol: 1e-6, atol: 1e-9 };
    let t: Vec<f64> = (0..=10).map(|k| k as f64 / 10.0).collect();
    let y: Vec<f64> = t.iter().map(|t| (-50.0 * t).exp()).collect();
    assert!(examine(&mut task, &t, &y, 1.0).unwrap() < 0.05);
    for k in 1..3 {
        let mut z = y.clone();
        z[k] *= 1.01;
        assert!(matches!(examine(&mut task, &t, &z, 1.0), Err(Fault::Step(..))), "{k}");
    }
    let mut z = y.clone();
    z[5] = f64::NAN;
    assert_eq!(examine(&mut task, &t, &z, 1.0), Err(Fault::NotFinite));
    assert_eq!(examine(&mut task, &t[1..], &y[1..], 1.0), Err(Fault::Order(0)));
    assert_eq!(examine(&mut task, &t[..10], &y[..10], 1.0), Err(Fault::Order(9)));
    let mut u = t.clone();
    u.swap(3, 4);
    assert_eq!(examine(&mut task, &u, &y, 1.0), Err(Fault::Order(4)));
    assert_eq!(examine(&mut task, &[], &[], 1.0), Err(Fault::Empty));
}
