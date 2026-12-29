//! Every public function and every field of the result against fixed numbers. Those in common/fixed.rs were computed by check/fixed.py with 50
//! digits from the definitions in SPEC.md; the others here follow by hand, as said beside them. `misfit` has more fixed numbers in
//! src/complete.rs (`fixed_misfits`), where the set judged can be given.
mod common;
#[path = "common/fixed.rs"]
mod numbers;
use common::refs;
use numbers::*;
use polyeig::*;

const ALL: Options = Options { left: true, refine: true, rank_tol: None, scale: None };
fn near(a: C64, b: C, tol: f64) -> bool {
    a.re == b.0 || (a.re - b.0).abs().max((a.im - b.1).abs()) <= tol
}
/// `rows`: each coefficient row by row, as in check/fixed.py.
fn columns<T: Copy>(n: usize, a: &[&[T]]) -> Vec<Vec<T>> {
    a.iter().map(|a| (0..n * n).map(|i| a[(i % n) * n + i / n]).collect()).collect()
}
fn compare(r: &Polyeig, want: &[Row], (scale, distance): (i32, f64), n: usize) {
    assert_eq!((r.n, r.degree * n, r.scale, r.scalings, r.refined), (n, want.len(), scale, 1, 0));
    assert_eq!([r.alpha.len(), r.beta.len(), r.z.len(), r.eta.len(), r.x.len() / n], [want.len(); 5]);
    for (j, (alpha, beta, z, x, y, kappa, chordal)) in want.iter().enumerate() {
        let tol = 1e-13;
        assert!(near(r.alpha[j], *alpha, tol) && (r.beta[j] - beta).abs() < tol, "{j}: {:?} {}", r.alpha[j], r.beta[j]);
        assert!(if z.0.is_infinite() { (r.z[j].re, r.z[j].im) == *z } else { near(r.z[j], *z, tol * (1.0 + z.0.hypot(z.1))) }, "{j}: {:?}", r.z[j]);
        assert!((0..n).all(|i| near(r.x[i + j * n], x[i], 20.0 * tol)), "{j}: {:?}", &r.x[j * n..][..n]);
        assert!(r.eta[j] < 3e-15 && r.worst >= r.eta[j] && r.worst < 3e-15);
        if !r.y.is_empty() {
            assert!((0..n).all(|i| near(r.y[i + j * n], y[i], 20.0 * tol)), "{j}: {:?}", &r.y[j * n..][..n]);
            assert!(r.eta_left[j] < 3e-15 && r.worst >= r.eta_left[j]);
            assert!(if kappa.is_nan() { r.kappa[j].is_nan() } else { (r.kappa[j] / kappa - 1.0).abs() < 1e-11 }, "{j}: {}", r.kappa[j]);
            assert!((r.chordal[j] / chordal - 1.0).abs() < 1e-11, "{j}: {}", r.chordal[j]);
        }
    }
    assert!((r.regularity.distance / distance - 1.0).abs() < 1e-13 && !r.regularity.singular, "{:?}", r.regularity);
    // 10 n 2^-52
    assert!((r.regularity.tol / (n as f64 * 2.220446049250313e-15) - 1.0).abs() < 1e-14);
    assert!(r.complete && r.misfit < 1e-2 && !r.blind);
}

#[test]
fn real() {
    let a = columns(2, &[&[2.0, -1.0, 4.0, 3.0], &[1.0, 5.0, -2.0, 7.0], &[0.1875, 0.0625, 0.0, 0.125]]);
    let r = polyeig(&refs(&a), 2, ALL, &never).unwrap();
    compare(&r, REAL, REAL_SCALE, 2);
    assert!(r.z[2].im == 0.0 && r.z[0] == r.z[1].conj());
    let r = polyeig(&refs(&a), 2, Options::default(), &never).unwrap();
    compare(&r, REAL, REAL_SCALE, 2);
    assert!(r.y.is_empty() && r.kappa.is_empty() && r.chordal.is_empty() && r.eta_left.is_empty());
    // another scaling: the same numbers, but for `distance`, which is of the scaled polynomial
    let r = polyeig(&refs(&a), 2, Options { scale: Some(4), ..ALL }, &never).unwrap();
    let d = r.regularity.distance;
    compare(&r, REAL, (4, d), 2);
    assert!((d / REAL_SCALE.1 - 1.0).abs() > 0.01);
}

#[test]
fn complex() {
    let c = C64::new;
    let a = columns(
        2,
        &[
            &[c(2.0, 1.0), c(-1.0, 0.0), c(4.0, 0.0), c(3.0, -2.0)],
            &[c(1.0, 0.0), c(0.0, 5.0), c(-2.0, 1.0), c(7.0, 0.0)],
            &[c(0.0, 1.0), c(1.0, 0.0), c(2.0, 0.0), c(0.5, 0.0)],
            &[c(0.0625, 0.0), c(0.0, 0.25), c(0.125, 0.0), c(0.375, 0.0)],
        ],
    );
    compare(&polyeig(&refs(&a), 2, ALL, &never).unwrap(), COMPLEX, COMPLEX_SCALE, 2);
}

/// A_0 and A_3 of rank 2, n = 3.
#[test]
fn ends() {
    let a = columns(3, &[&[1., 2., 0., 2., 4., 0., 1., 0., 30.], &[3., -1., 2., 0., 1., 4., 5., 2., -1.], &[1., 0., 2., -3., 1., 1., 0., 2., 2.], &[1., 1., 0., 0., 2., 0., 2., 0., 0.]]);
    let r = polyeig(&refs(&a), 3, ALL, &never).unwrap();
    compare(&r, ENDS, ENDS_SCALE, 3);
    assert_eq!((r.zeros, r.infinite), (1, 1));
    // zero coefficients at the ends add n each, with the backward error and `chordal` 0
    let zero = vec![0.0; 9];
    let b = [vec![zero.clone(); 2], a, vec![zero]].concat();
    let r = polyeig(&refs(&b), 3, ALL, &never).unwrap();
    assert_eq!((r.degree, r.zeros, r.infinite, r.z.len()), (6, 7, 4, 18));
    assert!(r.chordal[..7].iter().chain(&r.chordal[14..]).all(|c| *c == 0.0) && r.complete);
    assert!((r.kappa[7] / ENDS[1].5 - 1.0).abs() < 1e-11 && near(r.z[7], ENDS[1].2, 1e-13));
}

/// A coarse rank tolerance drops the smaller singular value of A_0 and of A_2: these are the backward errors, on both sides.
#[test]
fn dropped() {
    let a = columns(2, &[&[1.0, 2.0, 2.0, 4.01], &[1.0, -1.0, 2.0, 5.0], &[3.0, 1.0, 6.0, 2.03]]);
    let run = |t: Option<f64>| polyeig(&refs(&a), 2, Options { rank_tol: t, ..ALL }, &never).unwrap();
    let r = run(Some(1e-2));
    assert_eq!((r.zeros, r.infinite, r.beta[3]), (1, 1, 0.0));
    for (e, l) in [(r.eta[0], 0), (r.eta_left[0], 0), (r.eta[3], 1), (r.eta_left[3], 1), (r.worst, 1)] {
        assert!((e / DROPPED[l] - 1.0).abs() < 1e-10, "{e}");
    }
    assert!(!r.complete && r.misfit > 1.0);
    // between the two; and the default, 2 2^-52
    let (r, s) = (run(Some(1e-3)), run(None));
    assert_eq!((r.zeros, r.infinite, s.zeros, s.infinite), (1, 0, 0, 0));
    assert!(s.complete && s.worst < 3e-15);
    // diag(1, s) with s on both sides of the default tolerance, 2 2^-52 = 4.44e-16
    for (s, zeros) in [(3e-16, 1), (6e-16, 0)] {
        let r = polyeig(&[&[1.0, 0.0, 0.0, s], &[1.0, 0.5, 0.25, 1.0], &[1.0, 0.0, 0.0, 1.0]], 2, ALL, &never).unwrap();
        assert_eq!(r.zeros, zeros, "{s}");
    }
}

/// diag(4 + 1.5 z + z^2, 4 s + 1.5 z + z^2) with s dropped: `misfit` for the set that has 0 in place of the small root, 8 s / 3 or so.
#[test]
fn misfits() {
    for (k, want) in MISFITS {
        let s = 2f64.powi(k);
        for left in [false, true] {
            let o = Options { left, rank_tol: Some(1.5 * s), ..Options::default() };
            let r = polyeig(&[&[4.0, 0.0, 0.0, 4.0 * s], &[1.5, 0.0, 0.0, 1.5], &[1.0, 0.0, 0.0, 1.0]], 2, o, &never).unwrap();
            assert_eq!((r.zeros, r.infinite, r.scale, r.z[0], r.worst, r.eta[0]), (1, 0, 1, C64::ZERO, s, s), "{k}");
            assert!((r.misfit / want - 1.0).abs() < 2e-3 && r.complete == (want <= 1.0), "{k}: {} {want}", r.misfit);
        }
        // not dropped: all is well (the root -8 s / 3 - ... has the condition number 2 / s)
        let r = polyeig(&[&[4.0, 0.0, 0.0, 4.0 * s], &[1.5, 0.0, 0.0, 1.5], &[1.0, 0.0, 0.0, 1.0]], 2, Options::default(), &never).unwrap();
        assert!(r.zeros == 0 && r.complete && (r.z[0].re / (-8.0 * s / 3.0) - 1.0).abs() < 1e-5f64.max(4e-15 / s), "{k}: {:?}", r.z[0]);
    }
}

/// The four points of the test for singular polynomials, one after the other.
#[test]
fn distances() {
    let points = [1.0f64, 2.2, 0.4, 2.9].map(|a| C64::new(a.cos(), a.sin()));
    let mut p = vec![C64::ONE];
    for (k, want) in POINTS.iter().enumerate() {
        let q: Vec<Vec<C64>> = if k == 0 { vec![vec![C64::new(-3.0, 0.0)], vec![C64::ONE]] } else { p.iter().map(|c| vec![*c]).collect() };
        let r = polyeig(&refs(&q), 1, ALL, &never).unwrap();
        assert!((r.regularity.distance / want - 1.0).abs() < 1e-12 && !r.regularity.singular, "{k} {:?}", r.regularity);
        let mut next = vec![C64::ZERO; p.len() + 1];
        for (i, c) in p.iter().enumerate() {
            next[i + 1] += *c;
            next[i] -= *c * points[k];
        }
        p = next;
    }
    // diag(z - 3, 0): exactly singular
    let r = polyeig(&[&[-3.0, 0.0, 0.0, 0.0], &[1.0, 0.0, 0.0, 0.0]], 2, ALL, &never).unwrap();
    assert!(r.regularity.distance == 0.0 && r.regularity.singular);
}

/// `refined` is the number of eigenvalues whose errors were above (10 + sqrt(d n)) 2^-52 before, conjugate ones counted both; `refine: false`
/// leaves them. Strongly damped polynomials in one scaling, so that any QZ loses digits of the small eigenvalues.
#[test]
fn refined() {
    let mut r = common::Rng(31);
    let (mut real, mut complex) = (0, 0);
    for case in 0..60 {
        let n = 3 + case % 4;
        let mut p = common::reals(&common::polynomial(&mut r, n, 2, 0, true));
        p[1].iter_mut().for_each(|x| *x *= 1e5);
        let o = Options { scale: Some(0), ..ALL };
        let (r, s) = (polyeig(&refs(&p), n, o, &never).unwrap(), polyeig(&refs(&p), n, Options { refine: false, ..o }, &never).unwrap());
        let limit = (10.0 + (2.0 * n as f64).sqrt()) * 2f64.powi(-52);
        let large: Vec<usize> = (0..2 * n).filter(|j| s.eta[*j].max(s.eta_left[*j]) > limit).collect();
        assert!(s.refined == 0 && r.refined == large.len() && r.worst <= limit, "{case}: {large:?} {} {:e} {:e}", r.refined, s.worst, r.worst);
        let c = large.iter().filter(|j| s.z[**j].im != 0.0).count();
        (real, complex) = (real + large.len() - c, complex + c);
    }
    println!("{real} {complex}");
    assert!(real > 10 && complex > 10, "{real} {complex}");
}

/// `complete` is misfit <= 1, also where the misfit isn't large: dropping a small singular value s of A_0 moves one eigenvalue by about s.
#[test]
fn the_limit_of_the_misfit() {
    let mut seen = 0;
    for k in 0..30 {
        let s = 1e-6 * 0.7f64.powi(k);
        let r = polyeig(&[&[1.0, 0.0, 0.0, s], &[1.0, 0.5, 0.25, 1.0], &[1.0, 0.0, 0.0, 1.0]], 2, Options { rank_tol: Some(1e-3), ..ALL }, &never).unwrap();
        assert!(r.zeros == 1 && r.complete == (r.misfit <= 1.0) && (r.eta[0] / s - 1.0).abs() < 1e-9);
        seen += (r.misfit > 1.0 && r.misfit < 100.0) as usize;
    }
    assert!(seen > 0);
}

/// alpha and beta where z can't be written, or only just: |z| = 2^k is alpha = 2^(k - k/2), beta = 2^(-k/2) beyond 2^900, else one of them is 1.
#[test]
fn pairs_far_out() {
    for (k, alpha, beta) in [(900, 1.0, -900), (902, 0.0, -451), (-900, -900.0, 0), (-902, 0.0, 451), (1000, 0.0, -500)] {
        let r = polyeig(&[&[-(2f64.powi(k / 2))], &[2f64.powi(-k / 2)]], 1, ALL, &never).unwrap();
        let alpha = if alpha == 0.0 { 2f64.powi(k / 2) } else if alpha == 1.0 { 1.0 } else { 2f64.powf(alpha) };
        assert_eq!((r.z[0], r.alpha[0], r.beta[0]), (C64::new(2f64.powi(k), 0.0), C64::new(alpha, 0.0), 2f64.powi(beta)), "{k}");
        assert_eq!((r.kappa[0], r.scale), (2.0, k));
    }
    // the first beyond 2^900
    let r = polyeig(&[&[-(2f64.powi(451))], &[2f64.powi(-450)]], 1, ALL, &never).unwrap();
    assert_eq!((r.z[0].re, r.alpha[0].re, r.beta[0]), (2f64.powi(901), 2f64.powi(451), 2f64.powi(-450)));
    // 2^2000 is the last, 2^2002 is too far out
    let far = |k: i32| polyeig(&[&[-(2f64.powi(k / 2))], &[2f64.powi(-k / 2)]], 1, ALL, &never);
    let r = far(2000).unwrap();
    assert_eq!((r.z[0].re, r.alpha[0].re, r.beta[0]), (f64::INFINITY, 2f64.powi(1000), 2f64.powi(-1000)));
    assert_eq!(far(2002), Err(Error::Overflow));
    // 1 + 2^k z + z^2: the ends' norms are 2^-k next to the largest one, and 2^-1010 is the least (SPEC.md, "Range"); the roots are -2^-k and -2^k
    let ends = |k: i32| polyeig(&[&[1.0], &[2f64.powi(k)], &[1.0]], 1, ALL, &never);
    let r = ends(1010).unwrap();
    assert!((r.z[0].re * 2f64.powi(1010) + 1.0).abs() < 1e-14 && (r.z[1].re * 2f64.powi(-1010) + 1.0).abs() < 1e-14 && r.scalings == 2, "{:?}", r.z);
    assert_eq!(ends(1011), Err(Error::Overflow));
}

#[test]
fn small_things() {
    assert!(!never());
    assert_eq!(Options::default(), Options { left: false, refine: true, rank_tol: None, scale: None });
    let z = C64::new(3.0, -4.0);
    assert_eq!((Scalar::conj(z), Scalar::parts(z), <C64 as Scalar>::new(3.0, -4.0), <C64 as Scalar>::COMPLEX), (C64::new(3.0, 4.0), (3.0, -4.0), z, true));
    assert_eq!((Scalar::conj(-2.5), Scalar::parts(-2.5), <f64 as Scalar>::new(-2.5, 7.0), <f64 as Scalar>::COMPLEX), (-2.5, (-2.5, 0.0), -2.5, false));
    for (e, s) in [
        (Error::Degree, "at least two coefficient matrices are needed"),
        (Error::TooLarge, "the problem has more numbers than can be indexed"),
        (Error::BadLength, "the coefficient matrices must be square and of the same size"),
        (Error::NonFinite, "the input must not contain infs or NaNs"),
        (Error::Zero, "all coefficient matrices are zero"),
        (Error::BadTolerance, "the rank tolerance must be at least 0 and below 1"),
        (Error::Overflow, "an eigenvalue is too far beyond the floating-point range"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
    assert_eq!((Error::from(QzError::Cancelled), Error::from(QzError::Inaccurate)), (Error::Cancelled, Error::Qz(QzError::Inaccurate)));
    assert_eq!((Error::from(SvdError::Cancelled), Error::from(SvdError::NoConvergence)), (Error::Cancelled, Error::Svd(SvdError::NoConvergence)));
}
