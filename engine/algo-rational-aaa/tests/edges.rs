//! Limits met exactly, and numbers so small that scaling back rounds. All expected values are by hand.
use aaa::{aaa, clean_up, never, AaaError, CleanUp, Options, Rational, Scalar, C64};

/// The least number above 0.
const TINY: f64 = 5e-324;

/// f = 4 with the weights 1, 2 at 0 and 2: d(x) = 1/x + 2/(x - 2) is 0 at 2/3, where the residue is exactly 0. So the pole is spurious
/// for a clean-up tolerance of 0 too, and without the point 0, its nearest, the error is 0, which a tolerance of 0 allows.
#[test]
fn tolerances_of_zero() {
    let (z, f, o) = ([0.0, 1.0, 2.0, 3.0, 4.0], [4.0; 5], Options { tol: 0.0, clean_up: Some(0.0), ..Options::default() });
    let fit = clean_up(&z, &f, &[0, 2], &[1.0, 2.0], o, &never).unwrap();
    assert_eq!((fit.clean_up, &fit.support[..], fit.max_error, fit.converged), (CleanUp::Removed(1), &[2][..], 0.0, true));
    assert!(fit.reached);
    assert_eq!((fit.r.eval(-7.0), fit.r.poles(&never).unwrap().list.len()), (4.0, 0));
    let fit = aaa(&z, &f, o, &never).unwrap();
    assert_eq!((&fit.support[..], &fit.errors[..], fit.converged, fit.r.eval(0.5)), (&[0][..], &[0.0][..], true, 4.0));
}

/// 0 and -0 are one number: the first and the last point are equal, also with another between them in the order by sign bits.
#[test]
fn equal_points_of_either_sign_of_zero() {
    let z = [C64::new(-0.0, 1.0), C64::new(-0.0, 2.0), C64::new(0.0, 1.0)];
    let w = [C64::ONE; 3];
    assert_eq!(Rational::new(&z, &w, &w).unwrap_err(), AaaError::Duplicate { first: 0, second: 2 });
    assert_eq!(aaa(&z, &w, Options::default(), &never).unwrap_err(), AaaError::Duplicate { first: 0, second: 2 });
}

/// f = 1, 1, 1 + e at 0, 1, 10, e = 2^-20, weights 1 and 0.8 at 0 and 10. The error at 1 is 0.098 e, and the pole at 5.56 with the residue 2.47 e
/// is 4.44 from the nearest sample, 10: its share is 0.56 e, spurious for 0.6 e. Without the point 10 r is 1 and the error e. That is above
/// 0.098 e + 0.6 e, so the clean-up is undone; it stays if the tolerance is larger.
#[test]
fn a_clean_up_is_measured_by_the_tolerance() {
    let e = 2f64.powi(-20);
    for (tol, end, support) in [(0.0, CleanUp::Undone(1), &[0, 2][..]), (0.35 * e, CleanUp::Undone(1), &[0, 2]), (0.45 * e, CleanUp::Removed(1), &[0])] {
        let o = Options { tol, clean_up: Some(0.6 * e), ..Options::default() };
        let fit = clean_up(&[0.0, 1.0, 10.0], &[1.0, 1.0, 1.0 + e], &[0, 2], &[1.0, 0.8], o, &never).unwrap();
        assert_eq!((fit.clean_up, &fit.support[..]), (end, support), "{tol:e}");
        assert!((fit.max_error - if support.len() == 1 { e } else { 0.8 / 9.0 / (1.0 - 0.8 / 9.0) * e }).abs() < 1e-6 * e, "{tol:e}: {:e}", fit.max_error);
    }
}

/// Points nearer than 2^-400 times the largest are refused, those at just this distance are not. Half way between two points with the
/// weights 1 and -1 r is the mean of their values (the third's share is lost in the rounding).
#[test]
fn the_least_distance() {
    let d = 2f64.powi(-400);
    let run = |d: f64| Rational::new(&[0.0, d, 1.0], &[2.0, 4.0, 1.0], &[1.0, -1.0, 1.0]);
    assert_eq!(run(d).unwrap().eval(d / 2.0), 3.0);
    assert_eq!(run(d / 2.0).unwrap_err(), AaaError::Spread { first: 0, second: 1 });
}

/// Half way between 0 and 1 r is the mean of the values 3 and 2 (times the least number), 2.5: whichever neighbour is returned is wrong by
/// half of that number, and the bound must say so.
#[test]
fn bound_of_a_tiny_value() {
    let v = Rational::new(&[0.0, 1.0], &[3.0 * TINY, 2.0 * TINY], &[1.0, -1.0]).unwrap().eval_bounded(0.5);
    assert!(v.value == 2.0 * TINY || v.value == 3.0 * TINY, "{v:?}");
    assert!(v.bound >= TINY && v.bound <= 4.0 * TINY, "{v:?}");
}

/// The same fit for whole numbers and for these times the least number: all but the last scaling is exact. The largest error is no whole number,
/// so that the bound has to be more than its nearest neighbour.
#[test]
fn bound_of_a_tiny_error() {
    let mut below = 0;
    for g in [[3.0, 9.0, 4.0, 7.0, 5.0], [20.0, 3.0, 8.0, 1.0, 13.0], [6.0, 1.0, 9.0, 2.0, 4.0], [11.0, 2.0, 5.0, 17.0, 3.0], [1.0, 7.0, 30.0, 12.0, 9.0], [8.0, 5.0, 1.0, 14.0, 6.0]] {
        let run = |s: f64| aaa(&[0.0, 1.0, 2.0, 3.0, 4.0], &g.map(|g| g * s), Options { mmax: 2, clean_up: None, ..Options::default() }, &never).unwrap();
        let (one, tiny) = (run(1.0), run(TINY));
        assert_eq!((&one.support, one.r.weights()), (&tiny.support, tiny.r.weights()), "{g:?}");
        let (error, bound) = (one.max_error, tiny.error_bound / TINY);
        below += usize::from(error.round() < error);
        assert!(bound >= error && bound <= error + 4.0, "{g:?}: {error} {bound}");
    }
    assert!(below > 0);
}

/// Points 0 and h, h = 16 times the least number. 1/x + 2/(x - h) is 0 at h/3 = 5.33, the residue of (1/x + 4/(x - h)) / (1/x + 2/(x - h)) there
/// is 2h/9 = 3.56, and the zero is h/5 = 3.2 (all times that number). None is a number of f64, so no radius may be 0 or less.
#[test]
fn radii_of_tiny_roots() {
    let r = Rational::new(&[0.0, 16.0 * TINY], &[1.0, 2.0], &[1.0, 2.0]).unwrap();
    let (p, q) = (r.poles(&never).unwrap(), r.zeros(&never).unwrap());
    let (pole, zero) = (p.list[0], q.list[0]);
    assert_eq!((p.list.len(), pole.value, pole.residue), (1, C64::new(5.0 * TINY, 0.0), C64::new(4.0 * TINY, 0.0)));
    assert_eq!((q.list.len(), zero.value), (1, C64::new(3.0 * TINY, 0.0)));
    for radius in [pole.radius, zero.radius] {
        assert!(radius >= TINY && radius <= 4.0 * TINY, "{radius:e}");
    }
}

/// 6 u / 2 = 3 u in all four directions; a finite number over an infinite one is 0, in both parts.
#[test]
fn quotients() {
    for (re, im) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
        assert_eq!(C64::new(6.0 * re, 6.0 * im).div(C64::new(2.0, 0.0)), C64::new(3.0 * re, 3.0 * im));
    }
    assert_eq!(C64::new(3.0, 4.0).div(C64::new(f64::INFINITY, 0.0)), C64::ZERO);
}

/// The refusal names the list whose length is wrong.
#[test]
fn lengths() {
    let run = |values: &[f64], weights: &[f64]| Rational::new(&[1.0, 2.0], values, weights).unwrap_err();
    assert_eq!(run(&[1.0; 3], &[1.0; 2]), AaaError::Length { points: 2, values: 3 });
    assert_eq!(run(&[1.0; 2], &[1.0]), AaaError::Length { points: 2, values: 1 });
}

/// 1/(x - 1) + 1/(x + 1) is exactly 0 at 0. With the values 1 and -1 the numerator is -2 there: a pole, infinite and not NaN, also for complex
/// numbers. With the values 1 and 1 it is 0 too, and nothing can be said.
#[test]
fn at_a_complex_pole() {
    let z = [C64::ONE, C64::new(-1.0, 0.0)];
    let run = |f: [C64; 2]| Rational::new(&z, &f, &[C64::ONE; 2]).unwrap().eval_bounded(C64::ZERO);
    let v = run(z);
    assert!(v.value.re.is_infinite() && !v.value.im.is_nan() && v.bound == f64::INFINITY, "{v:?}");
    let v = run([C64::ONE; 2]);
    assert!(v.value.re.is_nan() && v.bound == f64::INFINITY, "{v:?}");
}

/// Weights and values of 1e-200 and 1e200 times 1, -1, i and -i: their products leave the range of f64. 1/x + 3/(x - 1) is 0 at 1/4, 1/x + 1/(x - 1)
/// at 1/2, where the residue is (2 - 6) / (-4 - 4) = 1/2 times the values' size. At 2 the quotient is (1/2 + 3) / (1/2 + 1) = 7/3.
#[test]
fn sizes_and_directions() {
    for u in [C64::ONE, C64::new(-1.0, 0.0), C64::new(0.0, 1.0), C64::new(0.0, -1.0)] {
        for size in [1e-200, 1e200] {
            let s = u.scale(size);
            let r = Rational::new(&[C64::ZERO, C64::ONE], &[s, s.scale(3.0)], &[s; 2]).unwrap();
            let (p, q) = (r.poles(&never).unwrap(), r.zeros(&never).unwrap());
            assert_eq!((p.list.len(), p.at_infinity, q.list.len(), q.at_infinity), (1, 0, 1, 0), "{s:?}");
            assert!((p.list[0].value - C64::new(0.5, 0.0)).abs() < 1e-15 && (q.list[0].value - C64::new(0.25, 0.0)).abs() < 1e-15, "{s:?}");
            assert!((p.list[0].residue - s.scale(0.5)).abs() < 1e-14 * size, "{s:?}: {:?}", p.list[0].residue);
            assert!((r.eval(C64::new(2.0, 0.0)) - s.scale(7.0 / 3.0)).abs() < 1e-14 * size, "{s:?}");
        }
    }
}

/// n(x) = 1/(x - 1) + 2/(x - 4) is 0 at 2, and at 0 the value is 0. The two zeros are as far from the point 1, on either side of it: neither is near
/// the other.
#[test]
fn zeros_on_either_side_of_a_point() {
    let q = Rational::new(&[0.0, 1.0, 4.0], &[0.0, 1.0, 2.0], &[1.0; 3]).unwrap().zeros(&never).unwrap();
    assert_eq!(q.list.iter().map(|z| (z.support, z.isolated)).collect::<Vec<_>>(), [(0, true), (1, true)]);
    assert!(q.list[0].value == C64::ZERO && (q.list[1].value - C64::new(2.0, 0.0)).abs() < 1e-14 && q.at_infinity == 0, "{q:?}");
}

/// The values times -1, i or -i give the same support points, weights and errors, also where all but one value are so small that the squares in
/// a column of the matrix leave the range.
#[test]
fn the_same_weights_in_every_direction() {
    let z: Vec<C64> = (0..5).map(|i| C64::new(i as f64, 0.0)).collect();
    let run = |u: C64| {
        let f: Vec<C64> = [1.0, 8e-150, 3e-150, 2e-150, 1e-150].iter().map(|f| u.scale(*f)).collect();
        aaa(&z, &f, Options { tol: 0.0, clean_up: None, ..Options::default() }, &never).unwrap()
    };
    let one = run(C64::ONE);
    assert_eq!(one.support.len(), 3);
    for u in [C64::new(-1.0, 0.0), C64::new(0.0, 1.0), C64::new(0.0, -1.0)] {
        let fit = run(u);
        assert_eq!(fit.support, one.support, "{u:?}");
        assert!(fit.r.weights().iter().zip(one.r.weights()).all(|(a, b)| (*a - *b).abs() <= 1e-13 * b.abs()), "{u:?}: {:?} {:?}", fit.r.weights(), one.r.weights());
        assert!(fit.errors.iter().zip(&one.errors).all(|(a, b)| (a - b).abs() <= 1e-10 * b), "{u:?}: {:?} {:?}", fit.errors, one.errors);
    }
}
