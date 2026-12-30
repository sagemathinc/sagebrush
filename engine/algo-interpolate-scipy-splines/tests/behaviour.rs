//! Error cases, cancelling, limits, and properties that hold without a table: scaling, order, exact reproduction.

use splines::*;

fn never() -> impl FnMut() -> bool {
    || false
}

fn sites(n: usize) -> Vec<f64> {
    (0..n).map(|i| i as f64 + 0.25 * ((i * i) % 3) as f64).collect()
}

fn wave(x: &[f64]) -> Vec<f64> {
    x.iter().enumerate().map(|(i, &x)| (0.7 * x).sin() + 0.1 * ((i * 7) % 5) as f64).collect()
}

const NAN: f64 = f64::NAN;

#[test]
fn errors_of_splines() {
    let t = [0.0, 0.0, 1.0, 2.0, 2.0];
    assert_eq!(BSpline::new(&t, &[1.0, 2.0], 1, 1).unwrap_err(), Error::Length);
    assert_eq!(BSpline::new(&t, &[1.0, 2.0, NAN], 1, 1).unwrap_err(), Error::NotFinite(2));
    assert_eq!(BSpline::new(&t, &[], 1, 0).unwrap_err(), Error::Length);
    assert!(matches!(BSpline::new(&[0.0, 0.0, 3.0, 2.0, 2.0], &[1.0, 2.0, 3.0], 1, 1), Err(Error::Basis(_))));
    let s = BSpline::new(&t, &[1.0, 2.0, 3.0], 1, 1).unwrap();
    assert_eq!(s.derivatives(3.0), Err(Error::Outside(0)));
    assert_eq!(s.derivative(2).unwrap_err(), Error::Degree);
    assert_eq!(s.antiderivative(usize::MAX, &mut never()).unwrap_err(), Error::Degree);
    assert_eq!(s.integrate(NAN, 1.0, Extent::Zero, &mut never()), Err(Error::NotFinite(0)));
    assert_eq!(s.integrate(0.0, f64::INFINITY, Extent::Extrapolate, &mut never()), Err(Error::NotFinite(1)));
    assert_eq!(s.integrate(f64::NEG_INFINITY, f64::INFINITY, Extent::Zero, &mut never()), Ok(vec![4.0]));
    assert_eq!(s.sproot(&mut never()), Err(Error::Degree));
    assert!(s.eval(&[NAN, f64::INFINITY], 0, Beyond::Extrapolate, &mut never()).unwrap().iter().all(|v| v.is_nan()));
    let two = BSpline::new(&[0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0], &[1.0; 8], 3, 2).unwrap();
    assert_eq!(two.sproot(&mut never()), Err(Error::Length));
    let big = BSpline::new(&t, &[-1.7e308, 1.7e308, -1.7e308], 1, 1).unwrap();
    assert_eq!(big.derivative(1).unwrap_err(), Error::Overflow);
    assert!(big.eval(&[9.0], 0, Beyond::Extrapolate, &mut never()).unwrap()[0].is_nan());
}

#[test]
fn errors_of_polynomials() {
    let p = |c: &[f64], x: &[f64], k, dim| PPoly::new(c, x, k, dim).unwrap_err();
    assert_eq!(p(&[1.0], &[0.0], 0, 1), Error::TooFew);
    assert_eq!(p(&[1.0], &[0.0, 1.0], 1, 1), Error::Length);
    assert_eq!(p(&[1.0], &[1.0, 0.0], 0, 1), Error::NotIncreasing(1));
    assert_eq!(p(&[1.0], &[1.0, 1.0], 0, 1), Error::Bounds);
    assert_eq!(p(&[NAN], &[0.0, 1.0], 0, 1), Error::NotFinite(0));
    let q = PPoly::new(&[1.0, 0.0], &[0.0, 1.0], 1, 1).unwrap();
    assert_eq!(q.solve(NAN, true, true, &mut never()), Err(Error::NotFinite(0)));
}

#[test]
fn errors_of_interpolation() {
    let (x, y) = (sites(6), wave(&sites(6)));
    let f = |x: &[f64], y: &[f64], k, t, b: Boundary| match make_interp_spline(x, y, 1, k, t, &b, &mut never()) {
        Err(e) => e,
        Ok(s) => panic!("{b:?} {s:?}"),
    };
    assert_eq!(f(&x, &y[..5], 3, None, Boundary::NotAKnot), Error::Length);
    assert_eq!(f(&x[..3], &y[..3], 3, None, Boundary::NotAKnot), Error::TooFew);
    assert_eq!(f(&x, &y, 3, None, Boundary::Periodic), Error::NotPeriodic);
    // first and last ordinate may differ by 1e-5 of the last
    let closed = |last: f64| make_interp_spline(&x, &[1.0, 2.0, 0.5, 3.0, 1.5, last], 1, 3, None, &Boundary::Periodic, &mut never()).err();
    assert_eq!((closed(1.000009), closed(1.000012)), (None, Some(Error::NotPeriodic)));
    assert_eq!(f(&[0.0, 1.0, 1.0, 2.0, 3.0, 4.0], &y, 3, None, Boundary::NotAKnot), Error::NotIncreasing(2));
    assert_eq!(f(&x, &y, 101, None, Boundary::NotAKnot), Error::TooFew);
    let late = [0.0, 0.0, 0.0, 0.0, 4.5, 4.75, 5.25, 5.25, 5.25, 5.25];
    assert!(matches!(f(&x, &y, 3, Some(&late), Boundary::NotAKnot), Error::Basis(_) | Error::SchoenbergWhitney(_)));
    let g = |t: &[f64], w: Option<&[f64]>| make_lsq_spline(&x, &y, 1, t, 1, w, &mut never()).unwrap_err();
    assert_eq!(g(&[0.0, 0.0, 2.3, 2.35, 2.4, 6.0, 6.0], None), Error::SchoenbergWhitney(2));
    // only the square of a weight matters
    let h = |w: [f64; 6]| make_lsq_spline(&x, &y, 1, &[0.0, 0.0, 6.0, 6.0], 1, Some(&w), &mut never()).unwrap().coefficients().to_vec();
    let (p, q) = (h([1.0, 1.0, 1.0, -2.0, 1.0, 1.0]), h([1.0, 1.0, 1.0, 2.0, 1.0, 1.0]));
    assert!(p.iter().zip(&q).all(|(a, b)| (a - b).abs() < 1e-14));
    assert_eq!(g(&[0.0, 0.0, 6.0, 6.0], Some(&[1.0])), Error::Length);
}

#[test]
fn errors_of_smoothing() {
    let (x, y) = (sites(6), wave(&sites(6)));
    let f = |x: &[f64], y: &[f64], w: Option<&[f64]>, l| make_smoothing_spline(x, y, 1, w, l, &mut never()).unwrap_err();
    assert_eq!(f(&x[..4], &y[..4], None, Lambda::Gcv), Error::TooFew);
    assert_eq!(f(&x, &y, None, Lambda::Value(-1.0)), Error::Smoothing);
    assert_eq!(f(&x, &y, Some(&[1.0, 1.0, 0.0, 1.0, 1.0, 1.0]), Lambda::Gcv), Error::Weight(2));
    assert_eq!(f(&x, &y[..5], None, Lambda::Gcv), Error::Length);
    assert_eq!(gcv_score(&x, &y, None, NAN, &mut never()), Err(Error::Smoothing));
    assert_eq!(make_smoothing_spline(&[], &[], usize::MAX, None, Lambda::Gcv, &mut never()).unwrap_err(), Error::TooFew);
}

#[test]
fn errors_of_fits() {
    let (x, y) = (sites(12), wave(&sites(12)));
    let o = FitOptions::default();
    let f = |x: &[f64], y: &[f64], o: FitOptions| splrep(x, y, &o, &mut never()).unwrap_err();
    assert_eq!(f(&x, &y, FitOptions { degree: Some(6), ..o }), Error::Degree);
    assert_eq!(f(&x, &y, FitOptions { degree: Some(0), ..o }), Error::Degree);
    assert_eq!(f(&x[..3], &y[..3], o), Error::TooFew);
    assert_eq!(f(&x, &y[1..], o), Error::Length);
    assert_eq!(f(&x, &y, FitOptions { smoothing: Some(-1.0), ..o }), Error::Smoothing);
    assert_eq!(f(&x, &y, FitOptions { bounds: Some((0.5, 20.0)), ..o }), Error::Bounds);
    // the width has no double
    assert_eq!(f(&x, &y, FitOptions { bounds: Some((-1.7e308, 1.7e308)), ..o }), Error::Bounds);
    assert_eq!(f(&x, &y, FitOptions { max_knots: Some(12), ..o }), Error::KnotLimit);
    assert_eq!(f(&x, &y, FitOptions { knots: Some(&[3.0, 3.0]), ..o }), Error::InteriorKnots);
    assert_eq!(f(&x, &y, FitOptions { knots: Some(&[3.1, 3.2, 3.3, 3.4, 3.5]), ..o }), Error::SchoenbergWhitney(4));
    assert_eq!(f(&x, &y, FitOptions { weights: Some(&[1.0; 11]), ..o }), Error::Length);
    let mut w = [1.0; 12];
    w[4] = -1.0;
    assert_eq!(f(&x, &y, FitOptions { weights: Some(&w), ..o }), Error::Weight(4));
    assert_eq!(univariate(&x, &y, &FitOptions { periodic: true, ..o }, &mut never()).unwrap_err(), Error::Option);
    assert_eq!(lsq_univariate(&x, &y, &[1.0], &FitOptions { periodic: true, ..o }, &mut never()).unwrap_err(), Error::Option);
    let fit = splrep(&x, &y, &o, &mut never()).unwrap();
    assert_eq!(fit.refit_splrep(&x[1..], &y[1..], &o, &mut never()).unwrap_err(), Error::Option);
    let p = |p: &[f64], dim, u: Option<&[f64]>| splprep(p, dim, u, &o, &mut never()).unwrap_err();
    assert_eq!(p(&[1.0; 24], 2, None), Error::NoLength);
    assert_eq!(p(&[1.0; 23], 2, None), Error::Length);
    assert_eq!(p(&[1.0; 22], 11, None), Error::Length);
    assert_eq!(p(&y, 1, Some(&[0.0; 12])), Error::NotIncreasing(1));
    // bounds without parameter values
    let b = FitOptions { bounds: Some((-1.0, 2.0)), ..o };
    assert_eq!(splprep(&y, 1, None, &b, &mut never()).unwrap_err(), Error::Option);
    assert_eq!(splprep(&y, 1, Some(&x), &FitOptions { bounds: Some((-1.0, 20.0)), ..o }, &mut never()).unwrap().spline.interval(), (-1.0, 20.0));
}

#[test]
fn errors_of_surfaces() {
    let (x, y) = (sites(5), sites(4));
    let z = vec![1.0; 20];
    let g = |z: &[f64], o: GridOptions| rect_bivariate(&x, &y, z, &o, &mut never()).unwrap_err();
    let o = GridOptions::default();
    assert_eq!(g(&z[1..], o), Error::Length);
    assert_eq!(g(&z, GridOptions { degrees: (3, 4), ..o }), Error::TooFew);
    assert_eq!(g(&z, GridOptions { degrees: (6, 1), ..o }), Error::Degree);
    assert_eq!(g(&z, GridOptions { smoothing: NAN, ..o }), Error::Smoothing);
    assert_eq!(g(&z, GridOptions { maxit: 0, ..o }), Error::Option);
    assert_eq!(g(&z, GridOptions { bounds: Some((1.0, 9.0, 0.0, 9.0)), ..o }), Error::Bounds);
    assert_eq!(g(&z, GridOptions { bounds: Some((-1.7e308, 1.7e308, 0.0, 9.0)), ..o }), Error::Bounds);
    let (u, v): (Vec<f64>, Vec<f64>) = (0..30).map(|i| ((i % 6) as f64, (i / 6) as f64 + 0.1 * (i % 5) as f64)).unzip();
    let w = wave(&u);
    let s = |o: SurfaceOptions| bisplrep(&u, &v, &w, &o, &mut never()).unwrap_err();
    let o = SurfaceOptions::default();
    assert_eq!(s(SurfaceOptions { degrees: (0, 3), ..o }), Error::Degree);
    assert_eq!(s(SurfaceOptions { degrees: (5, 5), ..o }), Error::TooFew);
    assert_eq!(s(SurfaceOptions { eps: 1.0, ..o }), Error::Option);
    assert_eq!(s(SurfaceOptions { smoothing: Some(-0.5), ..o }), Error::Smoothing);
    assert_eq!(s(SurfaceOptions { weights: Some(&[1.0]), ..o }), Error::Length);
    assert_eq!(s(SurfaceOptions { max_knots: Some((7, 9)), ..o }), Error::KnotLimit);
    assert_eq!(s(SurfaceOptions { knots: Some((&[0.0], &[])), ..o }), Error::InteriorKnots);
    assert_eq!(s(SurfaceOptions { bounds: Some((0.0, 4.0, 0.0, 9.0)), ..o }), Error::Bounds);
    assert!(Bivariate::new(&[0.0, 0.0, 1.0, 1.0], &[0.0, 0.0, 1.0, 1.0], &[1.0; 3], 1, 1).is_err());
    let b = Bivariate::new(&[0.0, 0.0, 1.0, 1.0], &[0.0, 0.0, 1.0, 1.0], &[1.0; 4], 1, 1).unwrap();
    assert_eq!(b.derivative(2, 0).unwrap_err(), Error::Degree);
    assert_eq!(b.eval_points(&[0.0], &[], 0, 0, &mut never()), Err(Error::Length));
}

#[test]
fn cancelling() {
    // stops at the first question, and in the middle
    for after in [0, 2] {
        let n = 3000;
        let x = sites(n);
        let y = wave(&x);
        let stop = |name: &str, f: &dyn Fn(Cancel) -> Option<Error>| {
            let mut asked = 0;
            let e = f(&mut || {
                asked += 1;
                asked > after
            });
            assert_eq!(e, Some(Error::Cancelled), "{name}, {after}");
        };
        let s = make_interp_spline(&x, &y, 1, 3, None, &Boundary::NotAKnot, &mut never()).unwrap();
        let many = vec![1.5; 60000];
        stop("s.eval", &|c| s.eval(&many, 0, Beyond::Raise, c).err());
        stop("splrep", &|c| splrep(&x, &y, &FitOptions { smoothing: Some(1.0), ..Default::default() }, c).err());
        stop("splprep", &|c| splprep(&y, 1, None, &FitOptions { smoothing: Some(1.0), ..Default::default() }, c).err());
        stop("univariate", &|c| univariate(&x, &y, &FitOptions { smoothing: Some(1.0), ..Default::default() }, c).err());
        stop("make_smoothing_spline", &|c| make_smoothing_spline(&x, &y, 1, None, Lambda::Gcv, c).err());
        stop("make_smoothing_spline", &|c| make_smoothing_spline(&x, &y, 1, None, Lambda::GcvBounded, c).err());
        stop("s.antiderivative", &|c| s.antiderivative(100, c).err());
        stop("PPoly::from_spline", &|c| PPoly::from_spline(&s, c).err());
        let p = PPoly::from_spline(&s, &mut never()).unwrap();
        stop("p.solve", &|c| p.solve(0.5, true, true, c).err());
        stop("rect_bivariate", &|c| rect_bivariate(&x[..60], &x[..50], &y, &GridOptions::default(), c).err());
        let (u, v): (Vec<f64>, Vec<f64>) = (0..400).map(|i| ((i % 20) as f64, (i / 20) as f64)).unzip();
        stop("bisplrep", &|c| bisplrep(&u, &v, &y[..400], &SurfaceOptions { smoothing: Some(1.0), ..Default::default() }, c).err());
    }
    let x = sites(20);
    let y = wave(&x);
    assert_eq!(make_lsq_spline(&x, &y, 1, &[0.0, 0.0, 20.0, 20.0], 1, None, &mut || true).unwrap_err(), Error::Cancelled);
    assert_eq!(gcv_score(&x, &y, None, 1.0, &mut || true), Err(Error::Cancelled));
}

#[test]
fn scales_do_not_matter() {
    // powers of 2 scale without rounding: the coefficients must be the same to the last bit
    let x = sites(20);
    let y = wave(&x);
    let o = FitOptions { smoothing: Some(0.05), ..Default::default() };
    let a = splrep(&x, &y, &o, &mut never()).unwrap();
    assert_eq!(a.status, Status::Fitted);
    let g = make_smoothing_spline(&x, &y, 1, None, Lambda::Gcv, &mut never()).unwrap();
    for e in [-300, -40, 40, 300] {
        let f = 2f64.powi(e);
        let u: Vec<f64> = x.iter().map(|v| v * f).collect();
        let b = splrep(&u, &y, &o, &mut never()).unwrap();
        assert_eq!(a.spline.coefficients(), b.spline.coefficients());
        let h = make_smoothing_spline(&u, &y, 1, None, Lambda::Gcv, &mut never()).unwrap();
        assert_eq!((h.spline.coefficients(), h.lambda[0]), (g.spline.coefficients(), g.lambda[0] * f * f * f));
    }
}

/// The answers for sites in units of 2^e: knots, coefficients and fp. Beyond 2^900 sp.bspline takes another formula: equal up to rounding.
fn same_in_units(name: &str, fit: impl Fn(&dyn Fn(f64) -> f64) -> (Vec<f64>, Vec<f64>)) {
    let (t, c) = fit(&|v| v);
    for e in [-1000, -600, -520, -300, 300, 509, 512, 513, 514, 520, 800, 1000, 1010, 1020, 1022] {
        let (u, d) = fit(&|v| v * 2f64.powi(e));
        assert_eq!((t.len(), c.len()), (u.len(), d.len()), "{name}, 2^{e}");
        let u: Vec<f64> = u.iter().map(|v| v * 2f64.powi(-e / 2) * 2f64.powi(-e + e / 2)).collect();
        if e.abs() <= 800 {
            assert!(t == u && c == d, "{name}, 2^{e}");
        } else {
            for (a, b) in [(&t, &u), (&c, &d)] {
                let top = a.iter().fold(0.0, |m: f64, v| m.max(v.abs()));
                assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 1e-12 * top), "{name}, 2^{e}");
            }
        }
    }
}

#[test]
fn fits_do_not_depend_on_the_unit_of_x() {
    let curve = |f: Fit| (f.spline.knots().to_vec(), [f.spline.coefficients(), &[f.fp]].concat());
    let surface = |s: &Bivariate, fp| ([s.knots().0, s.knots().1].concat(), [s.coefficients(), &[fp]].concat());
    let i: Vec<f64> = (0..24).map(f64::from).collect();
    let y: Vec<f64> = i.iter().map(|i| (3.0 * i * i + i) % 13.0 / 10.0).collect();
    let i: Vec<f64> = i.iter().map(|i| i / 32.0).collect();
    for degree in 1..=5 {
        let o = FitOptions { degree: Some(degree), smoothing: Some(2.0), ..Default::default() };
        same_in_units("splrep", |f| {
            let a = splrep(&i.iter().map(|&v| f(v)).collect::<Vec<_>>(), &y, &o, &mut never()).unwrap();
            assert_eq!(a.status, Status::Fitted);
            curve(a)
        });
        let o = FitOptions { periodic: true, ..o };
        same_in_units("periodic splrep", |f| {
            let a = splrep(&i.iter().map(|&v| f(v)).collect::<Vec<_>>(), &y, &o, &mut never()).unwrap();
            assert_eq!(a.status, Status::Fitted);
            curve(a)
        });
    }
    let o = FitOptions { smoothing: Some(2.0), ..Default::default() };
    // an interval with the middle 0
    same_in_units("splprep", |f| curve(splprep(&y, 1, Some(&i.iter().map(|&v| f(v - 23.0 / 64.0)).collect::<Vec<_>>()), &o, &mut never()).unwrap()));

    let z: Vec<f64> = (0..120).map(|n| (n / 10, n % 10)).map(|(i, j)| ((3 * i * i + 5 * i * j + 7 * j) % 11) as f64 / 10.0).collect();
    let eighths = |n: usize, f: &dyn Fn(f64) -> f64| (0..n).map(|i| f(i as f64 / 8.0)).collect::<Vec<_>>();
    same_in_units("rect_bivariate", |f| {
        let a = rect_bivariate(&eighths(12, f), &eighths(10, f), &z, &GridOptions { smoothing: 6.0, ..Default::default() }, &mut never()).unwrap();
        assert_eq!(a.status, Status::Fitted);
        // the values of the hostile review of round 5 in unit 1
        for (x, y, v) in [(0.0, 0.0, 0.08152), (0.75, 0.625, 0.44360)] {
            assert!((a.spline.eval_points(&[f(x)], &[f(y)], 0, 0, &mut never()).unwrap()[0] - v).abs() < 1e-5);
        }
        surface(&a.spline, a.fp)
    });
    // large ordinates: the squared residuals times the places have no double in large units
    let (x, y) = noise(5, 80);
    let z: Vec<f64> = x.iter().zip(&y).map(|(x, y)| 1000.0 * ((5.0 * x).sin() * (4.0 * y).cos() + 0.3 * (90.0 * x + 70.0 * y).sin())).collect();
    for degrees in [(1, 1), (2, 1), (3, 3)] {
        let o = SurfaceOptions { degrees, smoothing: Some(3.2e6), ..Default::default() };
        same_in_units("bisplrep", |f| {
            let list = |v: &[f64]| v.iter().map(|&v| f(v)).collect::<Vec<_>>();
            let a = bisplrep(&list(&x), &list(&y), &z, &o, &mut never()).unwrap();
            assert!(a.status == Status::Fitted && a.spline.coefficients().len() > (degrees.0 + 1) * (degrees.1 + 1));
            surface(&a.spline, a.fp)
        });
    }
    // squares near the largest double
    let (x, z): (Vec<f64>, Vec<f64>) = x.iter().zip(&z).map(|(x, z)| (x * 2f64.powi(1022), z * 1e149)).unzip();
    let o = SurfaceOptions { smoothing: Some(1e304), ..Default::default() };
    assert_eq!(bisplrep(&x, &y, &z, &o, &mut never()).unwrap_err(), Error::Overflow);
}

#[test]
fn repeated_sites_and_zero_weights() {
    let mut x = sites(12);
    x[5] = x[4];
    let y = wave(&x);
    let mut w = [1.0; 12];
    w[8] = 0.0;
    let f = splrep(&x, &y, &FitOptions { weights: Some(&w), smoothing: Some(0.05), ..Default::default() }, &mut never()).unwrap();
    assert!(f.status == Status::Fitted && (f.fp - 0.05).abs() < 5e-5);
    // the point without weight doesn't matter
    let mut z = y.clone();
    z[8] = 1e6;
    let g = splrep(&x, &z, &FitOptions { weights: Some(&w), knots: Some(&[4.0]), ..Default::default() }, &mut never()).unwrap();
    let h = splrep(&x, &y, &FitOptions { weights: Some(&w), knots: Some(&[4.0]), ..Default::default() }, &mut never()).unwrap();
    assert_eq!(g.spline.coefficients(), h.spline.coefficients());
}

#[test]
fn smoothing_at_large_parameters_is_the_line() {
    // SPEC.md, section 5: the distance from the least-squares line is at most |r| n D^3 / (3 lambda). Uneven sites
    let x: Vec<f64> = (0..400).map(|i| (i as f64 + 0.4999999 * ((i * 7919) % 3) as f64 - 0.4999999) / 400.0).collect();
    let y = wave(&x);
    let n = 400.0;
    let (mx, my) = (x.iter().sum::<f64>() / n, y.iter().sum::<f64>() / n);
    let b = x.iter().zip(&y).map(|(x, y)| (x - mx) * y).sum::<f64>() / x.iter().map(|x| (x - mx) * (x - mx)).sum::<f64>();
    let r = x.iter().zip(&y).map(|(x, y)| (y - my - b * (x - mx)).powi(2)).sum::<f64>().sqrt();
    for lambda in [1e6, 1e10, 1e100] {
        let s = make_smoothing_spline(&x, &y, 1, None, Lambda::Value(lambda), &mut never()).unwrap();
        for (f, x) in s.spline.eval(&x, 0, Beyond::Raise, &mut never()).unwrap().iter().zip(&x) {
            assert!((f - my - b * (x - mx)).abs() <= r * n / (3.0 * lambda) + 1e-13);
        }
        // trace(I - S) tends to n - 2
        let limit = r * r / n / ((n - 2.0) / n).powi(2);
        assert!((s.score[0] / limit - 1.0).abs() < 1e-4);
    }
}

#[test]
fn grid_knots_in_order() {
    // 7 x 17 points, degrees (3, 4): all x knots are used up. SciPy 1.18.1 then overwrites the y knots
    let (x, y) = (sites(7), sites(17));
    let z: Vec<f64> = x.iter().flat_map(|&a| y.iter().map(move |&b| (1.3 * a).sin() * (0.9 * b).cos() + 0.3 * ((3.0 * a + 7.0 * b) % 1.0))).collect();
    for s in [3.0, 1.0, 0.3, 0.1, 0.01] {
        let f = rect_bivariate(&x, &y, &z, &GridOptions { degrees: (3, 4), smoothing: s, ..Default::default() }, &mut never()).unwrap();
        assert!(f.status == Status::Fitted && (f.fp - s).abs() <= 0.001 * s);
        assert!(f.spline.knots().1[5..].windows(2).take(f.spline.knots().1.len() - 10).all(|p| p[0] < p[1]));
        // fp is what it says
        let v = f.spline.eval_grid(&x, &y, 0, 0, &mut never()).unwrap();
        let sum: f64 = v.iter().zip(&z).map(|(a, b)| (a - b) * (a - b)).sum();
        assert!((sum / f.fp - 1.0).abs() < 1e-12);
    }
}

#[test]
fn surface_outcomes() {
    let n = 40;
    let u: Vec<f64> = (0..n).map(|i| ((i * 7) % n) as f64 / 39.0).collect();
    let v: Vec<f64> = (0..n).map(|i| ((i * 17 + 5) % n) as f64 / 39.0).collect();
    let z: Vec<f64> = (0..n).map(|i| (5.0 * u[i]).sin() * v[i] + 0.1 * ((i * 11) % 5) as f64).collect();
    let o = SurfaceOptions { degrees: (1, 1), smoothing: Some(1e-6), max_knots: Some((40, 40)), ..Default::default() };
    let f = bisplrep(&u, &v, &z, &o, &mut never()).unwrap();
    assert_eq!((f.status, f.code()), (Status::TooManyCoefficients, 4));
    // fp is the sum of the squared residuals, also where the rank is deficient
    let w = f.spline.eval_points(&u, &v, 0, 0, &mut never()).unwrap();
    let sum: f64 = w.iter().zip(&z).map(|(a, b)| (a - b) * (a - b)).sum();
    assert!((sum - f.fp).abs() <= 1e-9 * z.iter().map(|z| z * z).sum::<f64>());
}

#[test]
fn statuses_have_numbers() {
    use Status::*;
    assert_eq!([Interpolating, Polynomial, Fitted, KnotLimit, Impossible, Iterations, TooManyCoefficients, NoKnot].map(Status::code), [-1, -2, 0, 1, 2, 3, 4, 5]);
    assert_eq!(Error::SchoenbergWhitney(3).to_string(), "SchoenbergWhitney(3)");
}

#[test]
fn no_unique_least_squares_spline() {
    let u = |x: &[f64], y: &[f64], k, s| univariate(x, y, &FitOptions { degree: Some(k), smoothing: s, ..Default::default() }, &mut never());
    // three doses with three readings each: no cubic is determined by them
    let x = [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 2.0, 2.0, 2.0];
    let y = [1.0, 1.2, 0.9, 2.1, 1.9, 2.2, 2.9, 3.1, 3.0];
    assert_eq!(u(&x, &y, 3, None).unwrap_err(), Error::SchoenbergWhitney(2));
    assert_eq!(splrep(&x, &y, &FitOptions { weights: Some(&[1.0; 9]), ..Default::default() }, &mut never()).unwrap_err(), Error::SchoenbergWhitney(2));
    let z = [-0.28, -0.43, -0.06, 0.25, 0.05, -0.47, -0.25, 0.125];
    assert_eq!(u(&[0.0, 0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 3.0], &z, 4, Some(1.0)).unwrap_err(), Error::SchoenbergWhitney(3));
    // a parabola is: it goes through the means
    let f = u(&x, &y, 2, None).unwrap();
    assert!(f.status == Status::Polynomial && (f.fp - 0.34 / 3.0).abs() < 1e-15);
    let v = f.spline.eval(&[0.0, 1.0, 2.0], 0, Beyond::Raise, &mut never()).unwrap();
    assert!(v.iter().zip([3.1 / 3.0, 6.2 / 3.0, 3.0]).all(|(a, b)| (a - b).abs() < 1e-14));
    // below the scatter of the readings (0.11333) no s can be reached
    assert_eq!(u(&x, &y, 2, Some(0.1)).unwrap_err(), Error::SchoenbergWhitney(2));
    assert_eq!(splrep(&x, &y, &FitOptions::default(), &mut never()).unwrap_err(), Error::SchoenbergWhitney(0));
    // sites that rounding can't tell apart: a solution made of rounding errors
    let near = [0.0, 1e-17, 2e-17, 1.0, 2.0, 2.0, 2.0];
    let o = FitOptions { smoothing: Some(5.0), ..Default::default() };
    assert_eq!(splrep(&near, &y[..7], &o, &mut never()).unwrap_err(), Error::Singular(2));
    let t = [0.0, 0.0, 0.0, 0.0, 2.0, 2.0, 2.0, 2.0];
    assert_eq!(make_lsq_spline(&near, &y[..7], 1, &t, 3, None, &mut never()).unwrap_err(), Error::Singular(2));
    // for data of any size
    let small: Vec<f64> = y[..7].iter().map(|v| v * 1e-12).collect();
    assert_eq!(make_lsq_spline(&near, &small, 1, &t, 3, None, &mut never()).unwrap_err(), Error::Singular(2));
    assert_eq!(splrep(&near, &small, &o, &mut never()).unwrap_err(), Error::Singular(2));
    // below the scatter, but the least-squares spline on the last knots is the only one: it is returned with its fp
    let f = u(&[0.0, 0.0, 1.0, 1.0, 2.0, 2.0], &[0.0, 1.0, 0.0, 1.0, 0.0, 1.0], 1, Some(0.1)).unwrap();
    assert!(f.status == Status::NoKnot && (f.fp - 1.5).abs() < 1e-15 && f.spline.coefficients().iter().all(|c| (c - 0.5).abs() < 1e-15));
    let e = u(&[0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 3.0, 3.0], &[0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0], 2, Some(0.1));
    assert_eq!(e.unwrap_err(), Error::SchoenbergWhitney(3));
    // the same on a circle
    let x: Vec<f64> = (0..7).map(f64::from).collect();
    let o = FitOptions { degree: Some(4), periodic: true, knots: Some(&[1.0, 1.5, 2.5, 4.5, 5.5]), ..Default::default() };
    assert_eq!(splrep(&x, &[0.0, 0.0, 3.0, -1.0, 1.0, 0.0, 0.0], &o, &mut never()).unwrap_err(), Error::Singular(5));
}

#[test]
fn univariate_goes_on_with_more_knots() {
    // m/2 knots end in a least-squares problem without a unique solution; with more knots fp falls below s
    let x: Vec<f64> = (0..14).map(|i| (i / 2) as f64).collect();
    let y = [-0.15, -0.15, 1.01, 1.06, 0.37, 0.37, -0.64, -0.54, -0.88, -0.88, 0.12, 0.32, 1.1, 0.85];
    let w = [1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    let o = FitOptions { weights: Some(&w), degree: Some(1), smoothing: Some(0.3), ..Default::default() };
    assert_eq!(splrep(&x, &y, &FitOptions { max_knots: Some(7), ..o }, &mut never()).unwrap_err(), Error::SchoenbergWhitney(2));
    let f = univariate(&x, &y, &o, &mut never()).unwrap();
    assert!(f.status == Status::Fitted && (f.fp - 0.3).abs() <= 3e-4);
    let v = f.spline.eval(&x, 0, Beyond::Raise, &mut never()).unwrap();
    let fp: f64 = v.iter().zip(&y).zip(&w).map(|((s, y), w)| (w * (y - s)).powi(2)).sum();
    assert!((fp / f.fp - 1.0).abs() < 1e-12);
}

#[test]
fn chord_lengths_at_all_scales() {
    let p = [0.0, 0.0, 3.0, 4.0, 3.0, 5.0, 1.0, 5.0, 1.0, 1.0];
    let want = [0.0, 5.0 / 12.0, 0.5, 8.0 / 12.0, 1.0];
    for e in [-1000, -533, -530, 0, 530, 540] {
        let q: Vec<f64> = p.iter().map(|v| v * 2f64.powi(e)).collect();
        let f = splprep(&q, 2, None, &FitOptions { smoothing: Some(0.0), ..Default::default() }, &mut never()).unwrap();
        assert!(f.sites.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-15), "2^{e}: {:?}", f.sites);
    }
    // the lengths are still right, but the squares of the residuals have no double
    let q: Vec<f64> = p.iter().map(|v| v * 2f64.powi(1000)).collect();
    assert_eq!(splprep(&q, 2, None, &FitOptions { smoothing: Some(0.0), ..Default::default() }, &mut never()).unwrap_err(), Error::Overflow);
    let f = splprep(&[1e-170, -1e-170, 1e-170, -1e-170, 1e-170], 1, None, &FitOptions::default(), &mut never()).unwrap();
    assert_eq!(f.sites, [0.0, 0.25, 0.5, 0.75, 1.0]);
}

#[test]
fn asked_often_enough() {
    let count = |f: &dyn Fn(Cancel)| {
        let mut asked = 0;
        f(&mut || {
            asked += 1;
            false
        });
        asked
    };
    let x: Vec<f64> = (0..100000).map(f64::from).collect();
    let y: Vec<f64> = (0..100000u64).map(|i| (i * i % 101) as f64).collect();
    // both methods do over 40 units of work per site: at least one question for every 2000 sites or so
    for lambda in [1e-4, 1e4] {
        let asked = count(&|c| assert!(make_smoothing_spline(&x, &y, 1, None, Lambda::Value(lambda), c).is_ok()));
        assert!((50..1000).contains(&asked), "{asked}");
    }
}

#[test]
fn large_numbers() {
    // the squared residuals that rounding leaves have no double
    let y: Vec<f64> = wave(&sites(12)).iter().map(|v| v * 1e200).collect();
    assert_eq!(splrep(&sites(12), &y, &FitOptions::default(), &mut never()).unwrap_err(), Error::Overflow);
    assert!(make_interp_spline(&sites(12), &y, 1, 3, None, &Boundary::NotAKnot, &mut never()).is_ok());
    // the sum of two sites overflows, their midpoint doesn't
    let x = [1e308, 1.2e308, 1.4e308, 1.6e308, 1.7e308];
    let t = periodic_knots(&x, 0).unwrap();
    assert!(t.iter().zip([1e308, 1.1e308, 1.3e308, 1.5e308, 1.7e308]).all(|(a, b)| (a / b - 1.0).abs() < 1e-15), "{t:?}");
    // a rectangle whose width overflows
    let (u, v): (Vec<f64>, Vec<f64>) = (0..30).map(|i| ((i % 6) as f64, (i / 6) as f64)).unzip();
    let o = SurfaceOptions { bounds: Some((-1.7e308, 1.7e308, 0.0, 4.0)), ..Default::default() };
    assert_eq!(bisplrep(&u, &v, &u, &o, &mut never()).unwrap_err(), Error::Bounds);
}

#[test]
fn default_knot_limit_of_surfaces() {
    // one point is far away in y, so the centre of the residuals is too close to the lower end for a knot there: all knots go
    // to x, up to the limit for s = 0, kx + sqrt(3m) = 1 + sqrt(120)
    let x: Vec<f64> = (0..40).map(|i| ((i * 7) % 40) as f64).collect();
    let y: Vec<f64> = (0..40).map(|i| if i == 20 { 1.0 } else { 0.01 * (i % 2) as f64 }).collect();
    let z: Vec<f64> = x.iter().map(|x| (0.9 * x).sin()).collect();
    let o = SurfaceOptions { degrees: (1, 1), smoothing: Some(0.0), ..Default::default() };
    let f = bisplrep(&x, &y, &z, &o, &mut never()).unwrap();
    assert_eq!((f.spline.knots().0.len(), f.spline.knots().1.len(), f.status), (11, 4, Status::NoKnot));
}

/// 0 and the powers of 10 from 10^from to 10^to.
fn powers(from: i32, to: i32) -> Vec<f64> {
    std::iter::once(0.0).chain((from..=to).map(|e| 10f64.powi(e))).collect()
}

fn signs(n: usize) -> Vec<f64> {
    (0..n).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect()
}

#[test]
fn rounding_errors_that_decide_are_an_error() {
    // smooth data on a grid of powers of 10: at degree 5 the surface misses them by 225, at degree 3 it doesn't
    let x = powers(-3, 3);
    let z: Vec<f64> = x.iter().flat_map(|a| x.iter().map(move |b| (a + 1e-3).ln().sin() * (b + 1e-3).ln().cos() + 1.0)).collect();
    for smoothing in [0.0, 1e-3] {
        let f = |k| rect_bivariate(&x, &x, &z, &GridOptions { degrees: (k, k), smoothing, ..Default::default() }, &mut never());
        assert!(matches!(f(5), Err(Error::Singular(_))));
        let f = f(3).unwrap();
        let v = f.spline.eval_grid(&x, &x, 0, 0, &mut never()).unwrap();
        // fp is the residual, also when the surface interpolates
        assert_eq!(f.fp, v.chunks(8).zip(z.chunks(8)).map(|(v, z)| v.iter().zip(z).map(|(v, z)| (z - v) * (z - v)).sum::<f64>()).sum::<f64>());
        assert!(f.fp > 0.0 && f.fp < 1.001 * smoothing + 1e-18);
    }
    // a smoothing surface that doesn't go through the data, too
    let o = GridOptions { degrees: (4, 4), smoothing: 0.1, ..Default::default() };
    assert_eq!(rect_bivariate(&x, &x, &z, &o, &mut never()).unwrap_err(), Error::Singular(4));
    // values of any size
    let large: Vec<f64> = z.iter().map(|v| v * 1e9).collect();
    assert!(rect_bivariate(&x, &x, &large, &GridOptions::default(), &mut never()).is_ok());
    let i = |x: &[f64], y: &[f64], k, b: Boundary| make_interp_spline(x, y, 1, k, None, &b, &mut never());
    let x = powers(-8, 3);
    let y = signs(12 + 1);
    assert!(matches!(i(&x, &y, 4, Boundary::NotAKnot), Err(Error::Singular(_))));
    assert!(matches!(i(&x, &y, 7, Boundary::Periodic), Err(Error::Singular(_))));
    assert!(i(&x, &y, 3, Boundary::NotAKnot).is_ok() && i(&x, &y, 3, Boundary::Periodic).is_ok());
    // for y of any size, and for conditions of any size at the ends
    for e in [-1060, -900, 900] {
        let y: Vec<f64> = y.iter().map(|v| v * 2f64.powi(e)).collect();
        assert!(matches!(i(&x, &y, 4, Boundary::NotAKnot), Err(Error::Singular(_))) || e == -1060);
        assert!(i(&sites(13), &y, 4, Boundary::NotAKnot).is_ok());
    }
    let ends = |v: f64| Boundary::Derivatives(vec![(1, vec![v])], vec![(2, vec![-v])]);
    assert!([0.0, 1.0, 1e12].into_iter().all(|v| i(&sites(9), &[0.0; 9], 3, ends(v)).is_ok()));
    // a large slope at the end, where the gaps are small, is no large ordinate
    let ends = Boundary::Derivatives(vec![(1, vec![1e4]), (2, vec![0.0])], vec![(1, vec![0.0]), (2, vec![0.0])]);
    assert!(matches!(i(&powers(-5, 2), &signs(9), 5, ends), Err(Error::Singular(_))));
    // least squares and smoothing: coefficients near 1e12 cancel at the data
    let x = powers(-9, 2);
    let y = signs(13);
    let o = FitOptions { degree: Some(5), smoothing: Some(0.013), ..Default::default() };
    assert!(matches!(splrep(&x, &y, &o, &mut never()), Err(Error::Singular(_))));
    assert!(splrep(&x, &y, &FitOptions { degree: Some(3), ..o }, &mut never()).is_ok());
    let t = [vec![0.0; 5], vec![0.1, 1.0, 10.0], vec![100.0; 5]].concat();
    assert_eq!(make_lsq_spline(&x, &y, 1, &t, 4, None, &mut never()).unwrap_err(), Error::Singular(11));
    // the values are wrong by 1e-5 here
    let t = [vec![0.0; 5], vec![0.1, 1.0, 10.0], vec![100.0; 5]].concat();
    assert_eq!(make_lsq_spline(&powers(-8, 2), &signs(12), 1, &t, 4, None, &mut never()).unwrap_err(), Error::Singular(10));
    let t = [vec![0.0; 6], vec![10.0], vec![100.0; 6]].concat();
    assert_eq!(make_lsq_spline(&powers(-3, 2), &signs(7), 1, &t, 5, None, &mut never()).unwrap_err(), Error::Singular(5));
    // an ordinate with weight 0 doesn't count
    let x = [vec![0.0], powers(-3, 2)].concat();
    let y: Vec<f64> = [vec![1e9], signs(7)].concat().into_iter().flat_map(|v| [v, -v]).collect();
    let w = [vec![0.0], vec![1.0; 7]].concat();
    assert_eq!(make_lsq_spline(&x, &y, 2, &t, 5, Some(&w), &mut never()).unwrap_err(), Error::Singular(6));
    // errors of 3e-7 are allowed
    let o = FitOptions { degree: Some(4), smoothing: Some(0.45), ..Default::default() };
    assert_eq!(splrep(&powers(-5, 2), &signs(9), &o, &mut never()).unwrap().status, Status::Fitted);
}

#[test]
fn a_point_given_twice_counts_as_one() {
    let n = 15;
    let mut x: Vec<f64> = (0..n).map(|i| ((i * 7) % 15) as f64 / 14.0).collect();
    let mut y: Vec<f64> = (0..n).map(|i| ((i * i + 3 * i) % 13) as f64 / 12.0).collect();
    let mut z = wave(&x);
    let mut w = vec![1.0; n];
    (x[n - 1], y[n - 1], z[n - 1]) = (x[2], y[2], z[2]);
    let fit = |x: &[f64], y: &[f64], z: &[f64], w: &[f64]| {
        let o = SurfaceOptions { weights: Some(w), degrees: (1, 1), knots: Some((&[0.5], &[])), ..Default::default() };
        bisplrep(x, y, z, &o, &mut never()).unwrap()
    };
    // two weights of 1000 are one of 1000 sqrt(2), to the last bit
    (w[2], w[n - 1]) = (1e3, 1e3);
    let twice = fit(&x, &y, &z, &w);
    let without = |v: &[f64]| [&v[..2], &v[3..]].concat();
    w[n - 1] = 1e3f64.hypot(1e3);
    let once = fit(&without(&x), &without(&y), &without(&z), &without(&w));
    assert_eq!(twice.spline.coefficients(), once.spline.coefficients());
    // 0 and -0 are one place
    let (mut p, mut q) = (x.clone(), x.clone());
    for i in [2, 5, 9, n - 1] {
        p[i] = 0.0;
        q[i] = if i == 9 { 0.0 } else { -0.0 };
    }
    assert_eq!(fit(&p, &y, &z, &w).spline.coefficients(), fit(&q, &y, &z, &w).spline.coefficients());
    // no weights are weights 1
    let o = SurfaceOptions { degrees: (1, 1), smoothing: Some(0.1), ..Default::default() };
    let (f, g) = (bisplrep(&x, &y, &z, &o, &mut never()).unwrap(), bisplrep(&x, &y, &z, &SurfaceOptions { weights: Some(&vec![1.0; n]), ..o }, &mut never()).unwrap());
    assert!(f.status == Status::Fitted && f.spline.coefficients() == g.spline.coefficients() && f.fp == g.fp);
    // different values there: fp has the part that no surface can reduce
    w[2] = 1.0;
    w[n - 1] = 1.0;
    z[n - 1] += 1e-3;
    let f = fit(&x, &y, &z, &w);
    let v = f.spline.eval_points(&x, &y, 0, 0, &mut never()).unwrap();
    let sum: f64 = v.iter().zip(&z).map(|(v, z)| (v - z) * (v - z)).sum();
    assert!((f.fp / sum - 1.0).abs() < 1e-12);
}

#[test]
fn small_ordinates_have_the_same_best_lambda() {
    let x = sites(12);
    let y = wave(&x);
    for l in [Lambda::Gcv, Lambda::GcvBounded] {
        let lambda = |e| make_smoothing_spline(&x, &y.iter().map(|v| v * 2f64.powi(e)).collect::<Vec<_>>(), 1, None, l, &mut never()).unwrap().lambda;
        let want = lambda(0);
        assert!([-560, -400, 400].into_iter().all(|e| lambda(e) == want));
    }
}

/// 2 n numbers in (0, 1) by Lehmer's generator, the first n sorted.
fn noise(seed: u64, n: usize) -> (Vec<f64>, Vec<f64>) {
    let mut v = seed;
    let mut next = || {
        v = v * 16807 % 2147483647;
        v as f64 / 2147483647.0
    };
    let mut x: Vec<f64> = (0..n).map(|_| next()).collect();
    x.sort_by(f64::total_cmp);
    (x, (0..n).map(|_| next()).collect())
}

#[test]
fn surfaces_through_points_on_a_line() {
    // noise on the line y = x: the matrix is singular in many ways, with pivots of every size below 1. No surface may be worse than the
    // surface 0 or the polynomial, and none is refused
    let square = |z: &[f64]| z.iter().map(|z| z * z).sum::<f64>();
    let o = |s: f64| SurfaceOptions { smoothing: Some(s), ..Default::default() };
    let x: Vec<f64> = (0..310).map(|i| i as f64 / 310.0).collect();
    let z: Vec<f64> = (0..310).map(|i| ((i * i) as f64).cos()).collect();
    let f = bisplrep(&x, &x, &z, &o(31.0), &mut never()).unwrap();
    assert!(f.status == Status::KnotLimit && f.fp < 0.9 * square(&z), "{}", f.fp);
    let (x, z) = noise(755, 245);
    let z: Vec<f64> = z.iter().map(|z| 2.0 * z - 1.0).collect();
    let knots: (&[f64], &[f64]) = (&[0.1426, 0.2993, 0.4285, 0.546, 0.7837, 0.8928], &[0.2987, 0.4259, 0.5441, 0.6712, 0.7868, 0.8931]);
    for o in [o(4.9), SurfaceOptions { knots: Some(knots), ..Default::default() }] {
        let f = bisplrep(&x, &x, &z, &o, &mut never()).unwrap();
        assert!(f.fp < 0.85 * square(&z), "{}", f.fp);
    }
    // noise around 5; the polynomial has fp = 103.2
    let (x, z) = noise(181, 307);
    let z: Vec<f64> = z.iter().map(|z| 2.0 * z + 4.0).collect();
    assert!(bisplrep(&x, &x, &z, &o(6.14), &mut never()).unwrap().fp < 95.0);
    // two crossing lines
    let (x, z) = noise(269, 243);
    let y: Vec<f64> = x.iter().enumerate().map(|(i, x)| if i % 2 == 0 { *x } else { 1.0 - x }).collect();
    let z: Vec<f64> = z.iter().map(|z| 2.0 * z - 1.0).collect();
    assert!(bisplrep(&x, &y, &z, &o(4.86), &mut never()).unwrap().fp < 0.65 * square(&z));
}

#[test]
fn surfaces_that_are_refused() {
    // an eps far below the default keeps pivots made of rounding errors: coefficients that cancel at the data, whatever the unit of z
    let (x, z) = noise(68, 60);
    for e in [0, -30, 30] {
        let z: Vec<f64> = z.iter().map(|z| (2.0 * z - 1.0) * 2f64.powi(e)).collect();
        let o = SurfaceOptions { degrees: (2, 2), smoothing: Some(6.0 * 4f64.powi(e)), eps: 1e-24, ..Default::default() };
        assert_eq!(bisplrep(&x, &x, &z, &o, &mut never()).unwrap_err(), Error::Singular(4));
        // and a surface that is returned
        let (f, g) = (bisplrep(&x, &x, &z, &SurfaceOptions { eps: 1e-16, ..o }, &mut never()).unwrap(), 4f64.powi(e));
        assert!(f.fp / g > 6.0 && f.fp / g < 20.0, "{}", f.fp / g);
    }
    // the same on given knots
    let (x, y) = noise(3830, 30);
    let z: Vec<f64> = (0..30).map(|i| ((i * i) as f64).cos()).collect();
    let o = SurfaceOptions { degrees: (2, 2), bounds: Some((0.0, 1.0, 0.0, 1.0)), knots: Some((&[0.2, 0.35, 0.8], &[0.35])), eps: 1e-20, ..Default::default() };
    assert_eq!(bisplrep(&x, &y, &z, &o, &mut never()).unwrap_err(), Error::Singular(0));
    // a large eps damps so much that a surface with more knots is worse than the polynomial
    let (x, z) = noise(2, 60);
    for e in [0, -30, 30] {
        let z: Vec<f64> = z.iter().map(|z| (2.0 * z + 4.0) * 2f64.powi(e)).collect();
        let o = SurfaceOptions { degrees: (1, 1), smoothing: Some(1.98 * 4f64.powi(e)), eps: 0.5, ..Default::default() };
        assert_eq!(bisplrep(&x, &x, &z, &o, &mut never()).unwrap_err(), Error::Singular(14));
    }
}

#[test]
fn degree_zero_can_be_cancelled() {
    assert_eq!(make_interp_spline(&[0.0, 1.0], &[1.0, 2.0], 1, 0, None, &Boundary::NotAKnot, &mut || true).unwrap_err(), Error::Cancelled);
}

#[test]
fn asked_for_every_component() {
    let count = |f: &dyn Fn(Cancel)| {
        let mut asked = 0;
        f(&mut || {
            asked += 1;
            false
        });
        asked
    };
    let (n, k, dim) = (60, 30, 4000);
    let x: Vec<f64> = (0..n).map(|i| -(std::f64::consts::PI * i as f64 / (n - 1) as f64).cos()).collect();
    let mut y: Vec<f64> = (0..n * dim).map(|i| ((7919 * i) % 1000) as f64 / 1000.0).collect();
    let mut t = vec![-1.0; k + 1];
    t.resize(2 * k + 2, 1.0);
    // the last pass multiplies n (k+1) dim = 7.4 million numbers, 113 questions; before it was counted the calls asked 153, 201 and 120
    // times, and in the order below 1, 1, 2, 0 and 69 times
    let lsq = count(&|c| assert!(make_lsq_spline(&x, &y, dim, &t, k, None, c).is_ok()));
    let interp = count(&|c| assert!(make_interp_spline(&x, &y, dim, k, None, &Boundary::NotAKnot, c).is_ok()));
    y.copy_within(..dim, (n - 1) * dim);
    let u: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let periodic = count(&|c| assert!(make_interp_spline(&u, &y, dim, k + 1, None, &Boundary::Periodic, c).is_ok()));
    assert!(lsq >= 315 && interp >= 316 && periodic >= 235, "{lsq} {interp} {periodic}");
    // the last question still counts
    let mut left = lsq;
    let last = make_lsq_spline(&x, &y, dim, &t, k, None, &mut || {
        left -= 1;
        left == 0
    });
    assert_eq!(last.unwrap_err(), Error::Cancelled);
    let s = BSpline::new(&[0.0, 0.0, 0.0, 0.0, 0.5, 1.0, 1.0, 1.0, 1.0], &vec![1.0; 5 * 70000], 3, 70000).unwrap();
    let pieces = count(&|c| assert!(PPoly::from_spline(&s, c).is_ok()));
    let integral = count(&|c| assert!(s.integrate(0.1, 0.9, Extent::Zero, c).is_ok()));
    let p = PPoly::new(&vec![1.0; 41 * 3000], &[0.0, 1.0], 40, 3000).unwrap();
    let eval = count(&|c| assert!(p.eval(&[0.5], 20, true, c).is_ok()));
    let long = BSpline::new(&(0..20031).map(f64::from).collect::<Vec<_>>(), &vec![1.0; 20000], 30, 1).unwrap();
    let steps = count(&|c| assert!(long.integrate(100.5, 19000.5, Extent::Zero, c).is_ok()));
    let m = 30000;
    let (v, z) = (sites(m), (0..5 * m).map(|i| ((7919 * i) % 1000) as f64).collect::<Vec<_>>());
    let o = FitOptions { degree: Some(5), knots: Some(&[9.5]), ..Default::default() };
    let curve = count(&|c| assert!(splprep(&z, 5, Some(&v), &o, c).is_ok()));
    assert!(pieces >= 100 && integral >= 5 && eval >= 35 && steps >= 37 && curve >= 78, "{pieces} {integral} {eval} {steps} {curve}");
}

#[test]
fn score_that_rounding_decides() {
    // sites 0, 1, 10, .., 10^top: the score is right or refused. The numbers: Reinsch's system in 120 digits (tools/uneven_score.py)
    let data = |top: i32| -> (Vec<f64>, Vec<f64>) {
        let x: Vec<f64> = std::iter::once(0.0).chain((0..=top).map(|j| 10f64.powi(j))).collect();
        let y = [1.0, 3.0, 0.0, 2.0, 5.0, 1.0, 4.0, 2.0].iter().cycle().take(x.len()).copied().collect();
        (x, y)
    };
    let near = |a: f64, b: f64, tol: f64| assert!((a - b).abs() <= tol * b.abs(), "{a} {b}");
    for (top, lambda, score) in [(8, 1e5, 11.45584901058408), (9, 1.0, 26.832901401698574), (9, 1e25, 3.0704613527275756)] {
        let (x, y) = data(top);
        near(gcv_score(&x, &y, None, lambda, &mut never()).unwrap(), score, 1e-11);
    }
    // more than 9 decades: always refused where the trace is a difference
    let (x, y) = data(10);
    assert!(matches!(gcv_score(&x, &y, None, 1e8, &mut never()), Err(Error::Singular(_))));
    // the exact scores are 14.892603713656559, 16.894227350231175, 18.100957875247687, 19.474943317858576; round 6 gave 14.892618, 17.18,
    // 0.3126 and 7.3e-11
    for (top, lambda) in [(11, 1e5), (12, 1e4), (13, 1e4), (15, 1e5)] {
        let (x, y) = data(top);
        assert_eq!(gcv_score(&x, &y, None, lambda, &mut never()), Err(Error::Singular(top as usize)));
        // the spline is returned, and right
        let s = make_smoothing_spline(&x, &y, 1, None, Lambda::Value(lambda), &mut never()).unwrap();
        assert!(s.score[0].is_nan());
        if top == 13 {
            let values = [1.4567031582993511, 1.4322139978226203, 1.2233245513465587, 1.8871221808187165, 5.0006376985093964, 0.99999840749669381];
            let f = s.spline.eval(&x[..6], 0, Beyond::Raise, &mut never()).unwrap();
            f.iter().zip(values).for_each(|(a, b)| near(*a, b, 1e-12));
        }
    }
    for top in [13, 15] {
        let (x, y) = data(top);
        assert!(matches!(make_smoothing_spline(&x, &y, 1, None, Lambda::Gcv, &mut never()), Err(Error::Singular(_))));
        assert!(make_smoothing_spline(&x, &y, 1, None, Lambda::GcvBounded, &mut never()).is_ok());
    }
    // the search in [0, n] meets such scores when the small gaps are 1e-5 long
    let (x, y) = data(13);
    let x: Vec<f64> = x.iter().map(|x| x * 1e-2).collect();
    assert_eq!(make_smoothing_spline(&x, &y, 1, None, Lambda::GcvBounded, &mut never()).unwrap_err(), Error::Singular(13));
    // fewer than 9 decades, but very different weights: the estimate alone refuses these. The exact scores are 205.58449657305644 and
    // 15.341457289891354; round 6 gave 43236.5 and 17.453
    let sums = |gaps: &[f64]| gaps.iter().fold(vec![0.0], |mut x, g| {
        x.push(x[x.len() - 1] + g);
        x
    });
    for (gaps, w, at) in [([9e8, 9.0, 6.0, 9e4, 6.0], [1e6, 1e-8, 1e-4, 10.0, 1e-4, 1e6], 0), ([6.0, 60.0, 3.0, 30.0, 9e7], [1e-7, 0.1, 1e4, 1e-6, 1e8, 1e-5], 4)] {
        assert_eq!(gcv_score(&sums(&gaps), &[1.0, 3.0, 0.0, 2.0, 5.0, 1.0], Some(&w), 1.0, &mut never()), Err(Error::Singular(at)));
    }
    // the unit of the weights doesn't matter, for the answer or for the refusal
    for unit in [2f64.powi(40), 2f64.powi(-40)] {
        for (top, lambda) in [(3, 1e4), (8, 1e5), (11, 1e5), (9, 1e25)] {
            let (x, y) = data(top);
            let w = vec![unit; x.len()];
            assert_eq!(gcv_score(&x, &y, Some(&w), lambda * unit, &mut never()), gcv_score(&x, &y, None, lambda, &mut never()));
        }
    }
    // eight decades: the best score is 3.2935830413558145
    let (x, y) = data(8);
    let s = make_smoothing_spline(&x, &y, 1, None, Lambda::Gcv, &mut never()).unwrap();
    near(s.score[0], 3.2935830413558145, 1e-9);
}

#[test]
fn no_size_is_refused_but_what_no_array_can_hold() {
    // sizes that were refused once are read now: the first complaint is about the numbers
    let zeros = |n: usize| vec![0.0; n];
    let (o, none) = (FitOptions::default(), Lambda::Value(1.0));
    let n = (1 << 23) + 1;
    assert_eq!(make_smoothing_spline(&zeros(n), &zeros(n), 1, None, none, &mut never()).unwrap_err(), Error::NotIncreasing(1));
    let n = (1 << 26) / 6 + 1;
    assert_eq!(splrep(&zeros(n), &zeros(n), &o, &mut never()).unwrap_err(), Error::Bounds);
    let n = 1 << 13;
    assert_eq!(rect_bivariate(&zeros(n), &zeros(n + 1), &[], &GridOptions::default(), &mut never()).unwrap_err(), Error::Length);
    let s = BSpline::new(&[0.0, 0.0, 1.0, 1.0], &[0.0; 4], 1, 2).unwrap();
    assert_eq!(s.antiderivative(MAX_CELLS, &mut never()).unwrap_err(), Error::Degree);
}

#[test]
fn polynomials_of_any_degree() {
    // x^1000 = 1/2 on [0, 1]
    let mut c = vec![0.0; 1001];
    (c[0], c[1000]) = (1.0, -0.5);
    let r = PPoly::new(&c, &[0.0, 1.0], 1000, 1).unwrap().roots(true, false, &mut never()).unwrap();
    assert!(r[0].len() == 1 && (r[0][0] - 0.5f64.powf(1e-3)).abs() < 1e-15, "{r:?}");
}

/// gaps, ordinates, weights, lambda; the values at the sites and the coefficients by Reinsch's equations in 400 digits
/// (tools/uneven_spline.py)
type Uneven = (&'static [f64], &'static [f64], &'static [f64], f64, &'static [f64], &'static [f64]);

fn running_sums(gaps: &[f64]) -> Vec<f64> {
    let mut x = vec![0.0];
    gaps.iter().for_each(|g| x.push(x[x.len() - 1] + g));
    x
}

fn uneven(cases: &[Uneven]) {
    let near = |a: f64, b: f64, tol: f64| assert!((a - b).abs() <= tol, "{a} {b}");
    for &(gaps, y, w, lambda, f, c) in cases {
        // both directions, another unit of x and of y, and two components at once
        for (mirror, ux, uy) in [(false, 1.0, 1.0), (true, 1.0, 1.0), (false, 2f64.powi(-30), 2f64.powi(400)), (true, 2f64.powi(20), -2f64.powi(-1000))] {
            let turned = |v: &[f64]| -> Vec<f64> { if mirror { v.iter().rev().copied().collect() } else { v.to_vec() } };
            let x: Vec<f64> = turned(&running_sums(gaps)).iter().map(|x| if mirror { -x * ux } else { x * ux }).collect();
            let (y, w, f, c) = (turned(y), turned(w), turned(f), turned(c));
            let two: Vec<f64> = y.iter().flat_map(|y| [y * uy, 0.0]).collect();
            let s = make_smoothing_spline(&x, &two, 2, Some(&w), Lambda::Value(lambda * ux * ux * ux), &mut never()).unwrap().spline;
            for (a, b) in s.coefficients().chunks(2).zip(&c) {
                near(a[0] / uy, *b, 1e-14 * b.abs().max(1.0));
                assert_eq!(a[1], 0.0);
            }
            // rounding coefficients near 1e11 to doubles costs 5e-7
            for (a, b) in s.eval(&x, 0, Beyond::Raise, &mut never()).unwrap().chunks(2).zip(&f) {
                near(a[0] / uy, *b, 1e-6);
            }
        }
    }
}

#[test]
fn smoothing_spline_for_very_uneven_sites() {
    // computed in doubles these were 148.24 at site 7, 3.055 at site 4 for 3, and -3.1 for 2; the score is NaN
    uneven(&[
        (
            &[10.0, 1.0, 1.0, 1e5, 10.0, 1e11, 1.0, 1e12],
            &[1.0, 2.0, 2.0, 0.0, 2.0, 0.0, 1.0, 3.0, 4.0],
            &[1.0; 9],
            6312.995200834614,
            &[1.1810239239984288, 1.2656720215415633, 1.273052237872358, 1.2802525432117715, 1.995064715489329, 0.004934557886549086, 1.000000517788297, 2.999999482211703, 4.0],
            &[
                1.1810239239984288, 1.21083300139034, 1.243622986521442, 1.2730854216767051, 240.16139518346438, 6635.533217312718, -6634201441.797449,
                -66666632146.23586, 666666321481.3586, 333333160742.51263, 4.0,
            ],
        ),
        (
            &[1e4, 1.0, 1e7, 1e11, 1e4, 1e11, 1e3],
            &[1.0, 3.0, 4.0, 2.0, 3.0, 3.0, 1.0, 5.0],
            &[1.0; 8],
            1e9,
            &[0.9999575617023726, 3.499895511108185, 3.5001469196419293, 2.0000000075475133, 3.000000007748165, 2.999999992251832, 1.0000001599999833, 4.99999984000002],
            &[
                0.9999575617023726, 1.830912528302785, 2.6619505903998575, 841.5287866267303, -4197641.723009104, -1.2528813840218866, 7.252882759327088,
                -133333321.22222328, 3.666666604444453, 4.99999984000002,
            ],
        ),
        (
            &[1.0, 1.0, 1e3, 1e9, 1e7, 1e9, 10.0, 1e11],
            &[3.0, 4.0, 4.0, 0.0, 0.0, 2.0, 5.0, 2.0, 2.0],
            &[10.0, 10.0, 1.0, 10.0, 1.0, 1.0, 10.0, 1.0, 10.0],
            1e5,
            &[3.514867406370823, 3.530053259242507, 3.5451954578192337, 0.0005597886047471709, -6.224264144328457e-12, 2.000000000006395, 4.999998794856667, 2.0000120514331505, 2.0],
            &[
                3.514867406370823, 3.519932217702531, 3.530061840365947, 8.587806223364483, -4291477.624073921, 342302.7582138676, -351683.903974053,
                99999562.78364451, -9999955875.36412, -4999977936.432061, 2.0,
            ],
        ),
    ]);
}

#[test]
fn smoothing_spline_for_uneven_sites_with_a_finite_score() {
    // computed in doubles this was 2.99734 at site 4
    uneven(&[
        (
            &[1.0, 1.0, 1e6, 1e8, 1e3, 1e9, 10.0],
            &[0.0, 2.0, 2.0, 1.0, 3.0, 2.0, 4.0, 0.0],
            &[1.0; 8],
            1e8,
            &[1.3267353876495376, 1.3333326701022465, 1.339929940398714, 1.000002002105191, 2.9999097127895764, 2.0000902871934274, 3.9841071512217763, 0.015892848539530966],
            &[
                1.3267353876495376, 1.3289344825375158, 1.3333326723134722, 2200.4281963801845, -110137.01698545326, 33334.996732417574, -333320.96800403175,
                132273813.63371328, 1.3386309582629732, 0.015892848539530966,
            ],
        ),
    ]);
}

#[test]
fn smoothing_splines_that_doubles_cannot_hold() {
    let near = |a: f64, b: f64, tol: f64| assert!((a - b).abs() <= tol, "{a} {b}");
    // no spline with coefficients in doubles has the right values here: refused, with the site
    let ask = |gaps: &[f64], y: &[f64], l| make_smoothing_spline(&running_sums(gaps), y, 1, None, l, &mut never()).map(|s| s.spline);
    assert_eq!(ask(&[1.0, 1e13, 1e13, 1e9], &[2.0, 1.0, 5.0, 1.0, 5.0], Lambda::Value(0.0)).unwrap_err(), Error::Singular(2));
    assert_eq!(ask(&[1.0, 1e13, 1e13, 100.0, 1e7, 1e13], &[1.0, 3.0, 0.0, 0.0, 1.0, 3.0, 3.0], Lambda::Value(1e11)).unwrap_err(), Error::Singular(2));
    // more than 16 decades: refused at the smallest gap, unless both ways to compute it agree
    assert_eq!(ask(&[1.0, 1e15, 1e20, 1e10, 1e6], &[0.0, 5.0, 5.0, 4.0, 4.0, 2.0], Lambda::Value(1e40)).unwrap_err(), Error::Singular(0));
    let s = ask(&[1.0, 1e15, 1e20, 1e10, 1e6], &[3.0; 6], Lambda::Value(1.0)).unwrap();
    s.coefficients().iter().for_each(|c| near(*c, 3.0, 1e-13));
}

/// The left end of a long piece: its value has the rounding of its own coefficient, not that of the far end.
#[test]
fn left_end_of_a_long_piece() {
    for k in [3usize, 5] {
        for h in [1e3, 1e6, 1e9] {
            // (x - 1) (x - 2) (x - 3), times (x^2 + 1) for k = 5
            let c = if k == 3 { vec![1.0, -6.0, 11.0, -6.0] } else { vec![1.0, -6.0, 12.0, -12.0, 11.0, -6.0] };
            let p = PPoly::new(&c, &[0.0, h], k, 1).unwrap();
            let near = |r: &[f64], want: &[f64]| r.len() == want.len() && r.iter().zip(want).all(|(r, w)| (r - w).abs() < 1e-7 * h.max(1e3) * 1e-3);
            let r = &p.roots(true, false, &mut never()).unwrap()[0];
            assert!(near(r, &[1.0, 2.0, 3.0]), "{k} {h} {r:?}");
            // the value there itself, and one a rounding error of it away
            for y in [-6.0, -6.0 * (1.0 - f64::EPSILON)] {
                let r = p.solve(y, true, false, &mut never()).unwrap();
                assert_eq!(r[0].first(), Some(&0.0), "{k} {h} {r:?}");
            }
        }
    }
}

/// Zeros are told apart by the values between them, not by their distance in rounding units of the largest site or piece.
#[test]
fn zeros_near_each_other_for_the_size_of_the_sites() {
    let cubic = [1.0, -6.0, 11.0, -6.0];
    let near = |r: &[f64], want: &[f64]| assert!(r.len() == want.len() && r.iter().zip(want).all(|(r, w)| (r - w).abs() < 1e-13), "{r:?} {want:?}");
    // sites in microseconds, where doubles are 1/4 apart; a very long piece
    let at = 1.7e15;
    for beyond in [false, true] {
        for h in [1e10, 1e16, 1e30] {
            near(&PPoly::new(&cubic, &[0.0, h], 3, 1).unwrap().roots(true, beyond, &mut never()).unwrap()[0], &[1.0, 2.0, 3.0]);
            // to the left of x = 0 too: (x + 1) (x + 2) (x - 1)
            let r = PPoly::new(&[1.0, 2.0, -1.0, -2.0], &[0.0, h], 3, 1).unwrap().roots(true, beyond, &mut never()).unwrap().remove(0);
            near(&r, if beyond { &[-2.0, -1.0, 1.0] } else { &[1.0] });
        }
        let r = PPoly::new(&cubic, &[at, at + 4.0], 3, 1).unwrap().roots(true, beyond, &mut never()).unwrap().remove(0);
        assert_eq!(r, [at + 1.0, at + 2.0, at + 3.0]);
    }
    // from one side to the other between any two sites
    for m in [20, 100, 1000] {
        let x: Vec<f64> = (0..m).map(|i| at + i as f64).collect();
        let y: Vec<f64> = (0..m).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
        let r = make_interp_spline(&x, &y, 1, 3, None, &Boundary::NotAKnot, &mut never()).unwrap().sproot(&mut never()).unwrap();
        assert_eq!(r.len(), m - 1);
        assert!(r.iter().zip(&x).all(|(r, x)| (r - x - 0.5).abs() <= 0.25));
    }
    // a zero that touches at a site is one, there and here: (x - 3)^2 (x - 10), at 1000 with rounding errors in the coefficients
    for shift in [0.0, 1000.0, 1e9] {
        let x: Vec<f64> = (0..8).map(|i| shift + i as f64).collect();
        let y: Vec<f64> = (0..8).map(|i| ((i - 3) * (i - 3) * (i - 10)) as f64).collect();
        let r = make_interp_spline(&x, &y, 1, 3, None, &Boundary::NotAKnot, &mut never()).unwrap().sproot(&mut never()).unwrap();
        assert!(!r.is_empty() && r.iter().all(|r| (r - shift - 3.0).abs() < 1e-6), "{r:?}");
    }
}

/// A value at the left end that differs from y isn't y, however little: the difference is exact.
#[test]
fn a_small_difference_at_the_left_end() {
    let (a, e) = (2f64.powi(-49), f64::EPSILON);
    for h in [1.0, 1e3, 1e16] {
        let p = PPoly::new(&[a, 0.0, 0.0, 1.0], &[0.0, h], 3, 1).unwrap();
        for beyond in [false, true] {
            assert_eq!(p.solve(1.0 + e, true, beyond, &mut never()).unwrap(), [[0.5]]);
            let below = p.solve(1.0 - e, true, beyond, &mut never()).unwrap().remove(0);
            assert_eq!(below, if beyond { vec![-0.5] } else { vec![] });
        }
    }
}

/// A piece of length 0 at an end says what the function is outside: its polynomial counts there, and at the last site.
#[test]
fn an_empty_piece_at_an_end() {
    let on = |a: [f64; 4], b: [f64; 4], x: [f64; 3], jumps, beyond| {
        let c: Vec<f64> = a.iter().zip(&b).flat_map(|(a, b)| [*a, *b]).collect();
        PPoly::new(&c, &x, 3, 1).unwrap().solve(0.0, jumps, beyond, &mut never()).unwrap().remove(0)
    };
    let (eight, one) = ([1.0, 0.0, 0.0, -8.0], [1.0, 0.0, 0.0, 1.0]);
    assert_eq!(on(eight, one, [0.0, 1.0, 1.0], false, true), []);
    assert_eq!(on(eight, one, [0.0, 1.0, 1.0], true, true), [1.0]);
    assert_eq!(on(one, eight, [0.0, 1.0, 1.0], false, true), [-1.0, 3.0]);
    assert_eq!(on(one, eight, [0.0, 1.0, 1.0], false, false), []);
    // the value at the last site is 0
    assert_eq!(on(one, [1.0, 0.0, 1.0, 0.0], [0.0, 1.0, 1.0], false, false), [1.0]);
    // on the left: x^3 + 8 to the left of 0, x^3 + 1 from 0 on; and one that would be 0 only inside
    assert_eq!(on([1.0, 0.0, 0.0, 8.0], one, [0.0, 0.0, 1.0], false, true), [-2.0]);
    assert_eq!(on(eight, one, [0.0, 0.0, 1.0], false, true), []);
    // the pieces of a spline: the empty ones at its ends go on with it
    let x: Vec<f64> = (0..9).map(f64::from).collect();
    let y: Vec<f64> = x.iter().map(|x| (x - 9.5) * (x + 1.5) * (x - 4.25)).collect();
    let s = make_interp_spline(&x, &y, 1, 3, None, &Boundary::NotAKnot, &mut never()).unwrap();
    let r = PPoly::from_spline(&s, &mut never()).unwrap().roots(true, true, &mut never()).unwrap().remove(0);
    assert!(r.len() == 3 && r.iter().zip([-1.5, 4.25, 9.5]).all(|(r, w)| (r - w).abs() < 1e-9), "{r:?}");
}
