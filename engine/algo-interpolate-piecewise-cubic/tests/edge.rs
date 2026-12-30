//! Edge cases with answers known without a computer, small examples of our own by exact fractions, and errors.
use pwcubic::*;
use Outside::*;

const N: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;
fn no() -> bool { false }
fn same(a: &[f64], b: &[f64]) {
    assert_eq!(a.len(), b.len());
    for (u, v) in a.iter().zip(b) {
        assert!(u == v || (u.is_nan() && v.is_nan()), "{a:?} is not {b:?}");
    }
}
fn near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (u, v) in a.iter().zip(b) {
        assert!((u - v).abs() <= tol, "{a:?} is not near {b:?}");
    }
}
fn d(x: &[f64], y: &[f64], r: Slopes) -> Vec<f64> { slopes(&Samples::new(x, y, 1, XOrder::Strict, &no).unwrap(), &r, &no).unwrap() }
fn pp(x: &[f64], y: &[f64], r: Slopes) -> Pp { Pp::interpolate(&Samples::new(x, y, 1, XOrder::Strict, &no).unwrap(), &r, NanY::Error, &no).unwrap() }
fn i1(x: &[f64], y: &[f64], q: &[f64], m: Method, o: Option<Outside>) -> Vec<f64> { interp1(x, y, y.len() / x.len(), q, m, o, NanY::Omit, &no).unwrap() }
const AK: Slopes = Slopes::Akima { tie: AKIMA_TIE };
const SMOOTH: [Method; 5] = [Method::Pchip, Method::Cubic, Method::Makima, Method::Akima, Method::Spline];
const STEPS: [Step; 4] = [Step::Nearest, Step::NearestDown, Step::Next, Step::Previous];

/// Our own data; pchip's values by exact fractions from the definition in SPEC.md, the lines' by hand.
#[test]
fn interp1_inside_and_outside() {
    let (x, v, q) = ([0., 1., 3., 4., 6.], [2., 5., 11., 4., 1.], [-1., 0.5, 2., 5., 7.]);
    near(&i1(&x, &v, &q, Method::Pchip, None), &[-1., 3.5, 8.75, 521. / 284., 569. / 284.], 1e-14);
    same(&i1(&x, &v, &q, Method::Linear, None), &[N, 3.5, 8., 2.5, N]);
    same(&i1(&x, &v, &q, Method::Linear, Some(Extrapolate)), &[-1., 3.5, 8., 2.5, -0.5]);
    let x: Vec<f64> = (-2..=2).map(f64::from).collect();
    let v: Vec<f64> = x.iter().map(|t| t * t * t + t).collect();
    near(&i1(&x, &v, &[-3., -1.5, -0.5, 0.25, 1.75, 2.5], Method::Pchip, Some(Constant(-7.))), &[-7., -5.025, -0.85, 0.44375, 7.353125, -7.], 1e-14);
}

/// Slopes 2 2 6 6 6 -3 -3: at the knots 2 and 5 both of Akima's weights are 0. Then one value moved by its last place.
#[test]
fn akima_undefined_case() {
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let mut v = [0., 2., 4., 10., 16., 22., 19., 16.];
    for tie in [0.0, AKIMA_TIE] {
        assert_eq!(d(&x, &v, Slopes::Akima { tie })[5], 1.5);
        assert_eq!(d(&x, &v, Slopes::Akima { tie })[2], 4.0);
    }
    assert_eq!(d(&x, &v, Slopes::Makima)[5], 0.0);
    assert_eq!(d(&x, &v, Slopes::Makima)[2], 3.0);
    v[6] = 19f64.next_up();
    assert_eq!(d(&x, &v, Slopes::Akima { tie: 0.0 })[5], 6.0);
    near(&d(&x, &v, AK)[5..6], &[1.5], 1e-14);
    // a corner on a decimal grid: slopes 1, 1, 3, 3 but for rounding
    let x: Vec<f64> = (0..5).map(|i| 0.1 * i as f64).collect();
    let v: Vec<f64> = x.iter().map(|t| if *t < x[2] { t - x[2] } else { 3.0 * (t - x[2]) }).collect();
    near(&d(&x, &v, AK)[2..3], &[2.0], 1e-14);
    // all slopes 0; and one side flat
    assert_eq!(d(&[0., 1., 2., 3.], &[5.; 4], Slopes::Makima), [0.0; 4]);
    assert_eq!(d(&[0., 1., 2., 3.], &[5.; 4], AK), [0.0; 4]);
    assert_eq!(d(&[0., 1., 2., 3., 4.], &[0., 0., 0., 1., 5.], Slopes::Makima)[2], 0.0);
}

#[test]
fn pchip_ends() {
    // the three-point slope has the wrong sign: 0. m = 1, 5 -> 1 + (1-5)/2 = -1
    assert_eq!(d(&[0., 1., 2.], &[0., 1., 6.], Slopes::Pchip)[0], 0.0);
    // the secants' signs differ and the slope is over 3 m: 3 m. m = 1, -6 -> 4.5
    assert_eq!(d(&[0., 1., 2.], &[0., 1., -5.], Slopes::Pchip)[0], 3.0);
    // they differ, but it is under 3 m: m = 1, -2 -> 2.5
    assert_eq!(d(&[0., 1., 2.], &[0., 1., -1.], Slopes::Pchip)[0], 2.5);
    // flat end piece: 0, whatever comes next
    assert_eq!(d(&[0., 1., 2.], &[1., 1., 9.], Slopes::Pchip)[0], 0.0);
    // the other end is the mirror image
    for y in [[0., 1., 6.], [0., 1., -5.], [0., 1., -1.], [1., 1., 9.]] {
        let r = d(&[0., 1., 2.], &[y[2], y[1], y[0]], Slopes::Pchip);
        assert_eq!(r[2], -d(&[0., 1., 2.], &y, Slopes::Pchip)[0]);
    }
    // Brodlie's mean, h = 1, 2, m = 1, 4: 3 / (5/3 + (4/3)/4) = 1.5
    near(&d(&[0., 1., 3.], &[0., 1., 9.], Slopes::Pchip)[1..2], &[1.5], 1e-15);
    // very small slopes don't become 0
    assert!((d(&[0., 1., 2.], &[0., 1e-309, 2e-309], Slopes::Pchip)[1] / 1e-309 - 1.0).abs() < 1e-10);
}

#[test]
fn two_and_three_points() {
    for m in SMOOTH {
        near(&i1(&[1., 3.], &[2., 6.], &[0., 1., 2., 3., 5.], m, Some(Extrapolate)), &[0., 2., 4., 6., 10.], 1e-14);
    }
    // three points: spline and convolution are the parabola; so is akima on equal steps
    for m in [Method::Spline, Method::Cubic, Method::Akima] {
        near(&i1(&[0., 1., 2.], &[0., 1., 4.], &[-1., 0.5, 1.5, 3.], m, Some(Extrapolate)), &[1., 0.25, 2.25, 9.], 1e-14);
    }
    near(&i1(&[0., 1., 4.], &[0., 1., 16.], &[-1., 0.5, 2., 5.], Method::Cubic, Some(Extrapolate)), &[1., 0.25, 4., 25.], 1e-13);
}

#[test]
fn reproduction() {
    let x = [0., 1., 2., 3., 4.];
    let y = x.map(|t| t * t);
    for r in [AK, Slopes::Convolution, Slopes::Spline] {
        near(&d(&x, &y, r), &[0., 2., 4., 6., 8.], 1e-13);
    }
    assert_eq!(d(&x, &y, Slopes::Makima)[1], 1.5); // SPEC.md, proof 5: not a parabola
    let x = [0., 1., 3., 3.5, 7.];
    let y = x.map(|t: f64| t * t * t - 2.0 * t);
    near(&d(&x, &y, Slopes::Spline), &x.map(|t| 3.0 * t * t - 2.0), 1e-11);
    for r in [Slopes::Pchip, AK, Slopes::Makima, Slopes::Spline] {
        near(&pp(&x, &x.map(|t| 3.0 - 2.0 * t), r).eval(&[-1., 0.7, 5., 9.], 0, Extrapolate, &no).unwrap(), &[5., 1.6, -7., -15.], 1e-13);
    }
}

#[test]
fn unsorted_and_repeated() {
    let (x, y) = ([3., 1., 2., 4.], [9., 1., 4., 16.]);
    for m in SMOOTH {
        assert_eq!(i1(&x, &y, &[1.5, 2.5], m, None), i1(&[1., 2., 3., 4.], &[1., 4., 9., 16.], &[1.5, 2.5], m, None));
    }
    assert_eq!(Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap_err(), Error::Unsorted(1));
    for how in [XOrder::Strict, XOrder::Sort] {
        assert_eq!(Samples::new(&[1., 2., 2., 3.], &y, 1, how, &no).unwrap_err(), Error::DuplicateX(2));
        assert_eq!(Samples::new(&[-1., -0.0, 0.0, 3.], &y, 1, how, &no).unwrap_err(), Error::DuplicateX(2));
        assert_eq!(Samples::new(&[1., N, 2., 3.], &y, 1, how, &no).unwrap_err(), Error::NotFiniteX(1));
        assert_eq!(Samples::new(&[1., 2., INF, 3.], &y, 1, how, &no).unwrap_err(), Error::NotFiniteX(2));
        assert_eq!(Samples::new(&[1.], &[1.], 1, how, &no).unwrap_err(), Error::TooFew);
        assert_eq!(Samples::new(&[], &[], 1, how, &no).unwrap_err(), Error::TooFew);
        assert_eq!(Samples::new(&x, &y, 2, how, &no).unwrap_err(), Error::Length);
        assert_eq!(Samples::new(&x, &[], 0, how, &no).unwrap_err(), Error::Length);
    }
    assert_eq!(Samples::new(&[3., 1., 3., 1.], &y, 1, XOrder::Sort, &no).unwrap_err(), Error::DuplicateX(2));
}

#[test]
fn nan_values() {
    let x: Vec<f64> = (0..12).map(f64::from).collect();
    let mut y: Vec<f64> = x.iter().map(|t| t.sin()).collect();
    let good = y.clone();
    y[5] = N;
    let s = Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap();
    assert_eq!(Pp::interpolate(&s, &Slopes::Pchip, NanY::Error, &no).unwrap_err(), Error::BadY(0, 5));
    // propagate: the knots' own values stay, far pieces are as without the NaN
    let q: Vec<f64> = (0..23).map(|i| 0.5 * i as f64).collect();
    for (r, reach) in [(Slopes::Pchip, 2.0), (AK, 3.0), (Slopes::Makima, 3.0), (Slopes::Convolution, 2.0)] {
        let p = Pp::interpolate(&s, &r, NanY::Propagate, &no).unwrap();
        let v = p.eval(&q, 0, Extrapolate, &no).unwrap();
        let w = pp(&x, &good, r).eval(&q, 0, Extrapolate, &no).unwrap();
        for i in 0..q.len() {
            if q[i] == 5.0 { assert!(v[i].is_nan()); }
            else if q[i].fract() == 0.0 { assert_eq!(v[i], good[q[i] as usize]); }
            else if (q[i] - 5.0).abs() < reach { assert!(v[i].is_nan(), "{r:?} {}", q[i]); }
            else { assert_eq!(v[i], w[i], "{r:?} {}", q[i]); }
        }
        assert!(p.integrate(0., 11., Nan, &no).unwrap()[0].is_nan());
        assert!(p.integrate(0., 1., Nan, &no).unwrap()[0].is_finite());
        assert!(p.roots(0, 0.0, true, true, &no).unwrap().len() >= 2);
    }
    // omit: as if the point weren't there; the other column keeps it
    let (xo, yo): (Vec<f64>, Vec<f64>) = x.iter().zip(&good).filter(|(t, _)| **t != 5.0).map(|(a, b)| (*a, *b)).unzip();
    let two: Vec<f64> = y.iter().chain(&good).copied().collect();
    for m in [Method::Pchip, Method::Makima, Method::Akima, Method::Spline] {
        let v = i1(&x, &two, &q, m, None);
        assert_eq!(v[..23], i1(&xo, &yo, &q, m, None)[..]);
        assert_eq!(v[23..], i1(&x, &good, &q, m, None)[..]);
    }
    assert_eq!(interp1(&[0., 1., 2.], &[N, N, 1.], 1, &[0.], Method::Pchip, None, NanY::Omit, &no).unwrap_err(), Error::TooFew);
    // linear and the steps: only what touches it, and a knot next to it is itself
    same(&i1(&[0., 1., 2., 3.], &[1., N, 3., 4.], &[0., 0.5, 1., 1.5, 2., 2.5], Method::Linear, None), &[1., N, N, N, 3., 3.5]);
    same(&i1(&[0., 1., 2.], &[1., N, 3.], &[0., 0.4, 0.6, 2.], Method::Step(Step::Nearest), None), &[1., 1., N, 3.]);
    same(&i1(&[0., 1., 2.], &[1., INF, 3.], &[0., 0.5, 1., 2.], Method::Linear, None), &[1., INF, INF, 3.]);
}

#[test]
fn outside_modes() {
    let (x, y) = ([1., 2., 4., 5.], [3., 5., 1., 2.]);
    let q = [N, 0.5, 1., 5., 5.5, INF, -INF];
    for m in SMOOTH.into_iter().chain([Method::Linear]) {
        same(&i1(&x, &y, &q, m, Some(Nan)), &[N, N, 3., 2., N, N, N]);
        same(&i1(&x, &y, &q, m, Some(Constant(9.))), &[N, 9., 3., 2., 9., 9., 9.]);
        same(&i1(&x, &y, &q, m, Some(Clamp)), &[N, 3., 3., 2., 2., 2., 3.]);
        let v = i1(&x, &y, &q, m, Some(Periodic));
        same(&v[2..], &[3., 3., i1(&x, &y, &[1.5], m, None)[0], N, N]);
        assert_eq!(v[1], i1(&x, &y, &[4.5], m, None)[0]);
        let e = i1(&x, &y, &q, m, Some(Extrapolate));
        assert!(e[0].is_nan() && e[1].is_finite() && e[5].is_infinite() && e[6].is_infinite());
    }
    // the default is MATLAB's
    for m in [Method::Cubic, Method::Linear, Method::Step(Step::Nearest)] { assert!(i1(&x, &y, &[0.], m, None)[0].is_nan()); }
    for m in [Method::Pchip, Method::Makima, Method::Spline] { assert!(i1(&x, &y, &[0.], m, None)[0].is_finite()); }
    // the limit of a constant is the constant
    same(&i1(&[0., 1., 2.], &[4.; 3], &[-INF, INF], Method::Pchip, None), &[4., 4.]);
    same(&i1(&[0., 1., 2.], &[0., 1., 2.], &[-INF, INF], Method::Pchip, None), &[-INF, INF]);
    // steps
    let e = Some(Extrapolate);
    same(&i1(&x, &y, &q, Method::Step(Step::Next), e), &[N, 3., 3., 2., N, N, 3.]);
    same(&i1(&x, &y, &q, Method::Step(Step::Previous), e), &[N, N, 3., 2., 2., 2., N]);
    same(&i1(&x, &y, &q, Method::Step(Step::Nearest), e), &[N, 3., 3., 2., 2., 2., 3.]);
    same(&i1(&x, &y, &[N, 0.], Method::Step(Step::Nearest), Some(Constant(9.))), &[N, 9.]);
    // derivatives outside
    let p = pp(&x, &y, Slopes::Pchip);
    same(&p.eval(&q[1..5], 1, Clamp, &no).unwrap()[..1], &[0.]);
    same(&p.eval(&[0., 6., N], 2, Constant(7.), &no).unwrap(), &[7., 7., N]);
    same(&p.eval(&[0., 3., N], 4, Nan, &no).unwrap(), &[N, 0., N]);
}

#[test]
fn steps_at_and_near_knots() {
    let x = [0.1, 0.2, 0.3, 0.7];
    let y = [1., 2., 3., 4.];
    for s in STEPS { same(&i1(&x, &y, &x, Method::Step(s), None), &y); }
    let up = x.map(f64::next_up);
    let down = x.map(f64::next_down);
    same(&i1(&x, &y, &up, Method::Step(Step::Next), None), &[2., 3., 4., N]);
    same(&i1(&x, &y, &up, Method::Step(Step::Previous), None), &[1., 2., 3., N]);
    same(&i1(&x, &y, &down, Method::Step(Step::Next), None), &[N, 2., 3., 4.]);
    same(&i1(&x, &y, &down, Method::Step(Step::Previous), None), &[N, 1., 2., 3.]);
    // half way, exactly and not
    same(&i1(&[0., 1., 2.], &y[..3], &[0.5, 1.5], Method::Step(Step::Nearest), None), &[2., 3.]);
    same(&i1(&[0., 1., 2.], &y[..3], &[0.5, 1.5], Method::Step(Step::NearestDown), None), &[1., 2.]);
    // the mean of 1 and 1+eps rounds to 1, which is not half way; no overflow for huge knots
    let one = 1.0f64.next_up();
    same(&i1(&[1., one], &[1., 2.], &[1., one], Method::Step(Step::Nearest), None), &[1., 2.]);
    same(&i1(&[-1., 1e-30], &[1., 2.], &[-0.5], Method::Step(Step::Nearest), None), &[1.]);
    same(&i1(&[1e308, 1.5e308], &[1., 2.], &[1.25e308f64.next_down(), 1.2500001e308], Method::Step(Step::Nearest), None), &[1., 2.]);
}

#[test]
fn integers_and_single_precision() {
    let v = [i64::MAX, i64::MAX - 1, i64::MIN + 1];
    let i = step_index(&[2., 0., 1.], &[0., 0.6, 1.9, 3., N], Step::Nearest, Nan, &no).unwrap();
    assert_eq!(i, [Some(1), Some(2), Some(0), None, None]);
    assert_eq!(i.iter().map(|i| i.map_or(0, |i| v[i])).collect::<Vec<_>>(), [i64::MAX - 1, i64::MIN + 1, i64::MAX, 0, 0]);
    // single precision: a float's knots, converted, are still hit exactly
    let x: Vec<f64> = (0..9).map(|i| f64::from(0.1f32 * i as f32)).collect();
    let y: Vec<f64> = x.iter().map(|t| f64::from((*t as f32).cos())).collect();
    for m in SMOOTH { assert_eq!(i1(&x, &y, &x, m, None), y); }
}

#[test]
fn columns() {
    let x = [0., 1., 2.5, 3., 7.];
    let a = [1., 2., 0., 5., 5.];
    let b = [1e9, -3e9, 2e12, 0., 1.];
    let both = [a, b].concat();
    let q = [-1., 0.3, 2.5, 6., 7., 8.];
    for m in SMOOTH.into_iter().chain([Method::Linear]).chain(STEPS.map(Method::Step)) {
        for o in [None, Some(Extrapolate), Some(Periodic)] {
            let v = i1(&x, &both, &q, m, o);
            same(&v[..6], &i1(&x, &a, &q, m, o));
            same(&v[6..], &i1(&x, &b, &q, m, o));
            assert!(i1(&x, &both, &[], m, o).is_empty());
        }
    }
}

#[test]
fn many_queries_across_blocks() {
    let x: Vec<f64> = (0..1000).map(|i| (i as f64).powf(1.5)).collect();
    let y: Vec<f64> = x.iter().map(|t| (0.01 * t).sin()).collect();
    let q: Vec<f64> = (0..5000).map(|i| ((i * 7919) % 5000) as f64 * 6.5 - 200.0).collect();
    let p = pp(&x, &y, Slopes::Makima);
    let v = p.eval(&q, 0, Extrapolate, &no).unwrap();
    for i in 0..q.len() { assert_eq!(v[i], p.eval(&q[i..=i], 0, Extrapolate, &no).unwrap()[0]); }
}

#[test]
fn extreme_scales() {
    let y = [0., 1., 4., 5.];
    let q = [0.25, 1.25, 2.9];
    let want = pp(&[0., 1., 2., 3.], &y, Slopes::Pchip).eval(&q, 0, Nan, &no).unwrap();
    for e in [200, -200, 290, -290] {
        let f = 10f64.powi(e);
        let v = pp(&[0., f, 2. * f, 3. * f], &y, Slopes::Pchip).eval(&q.map(|t| t * f), 0, Nan, &no).unwrap();
        near(&v, &want, 1e-14);
    }
    // a secant of 1e310: no harm to pchip, whose curve is finite; the mean of the secants takes the next piece out of range
    let s = Samples::new(&[0., 1e-300, 1.], &[0., 1e10, 0.], 1, XOrder::Strict, &no).unwrap();
    near(&Pp::interpolate(&s, &Slopes::Pchip, NanY::Error, &no).unwrap().eval(&[0.5e-300, 0.5], 0, Nan, &no).unwrap(), &[0.625e10, 0.875e10], 1e-4);
    assert_eq!(Pp::interpolate(&s, &Slopes::Convolution, NanY::Error, &no).unwrap_err(), Error::Overflow(0, 1));
    assert_eq!(slopes(&s, &Slopes::Pchip, &no).unwrap_err(), Error::Overflow(0, 0));
    assert!(matches!(interp1(&[-1e308, 1e308], &[0., 1.], 1, &[0.], Method::Pchip, None, NanY::Error, &no), Err(Error::Overflow(0, 1))));
    same(&i1(&[-1e308, 1e308], &[0., 1.], &[0.], Method::Linear, None), &[0.5]);
    same(&i1(&[0., 1.], &[-1e308, 1e308], &[0.5], Method::Linear, None), &[0.]);
    assert_eq!(interp1(&[0., 1., 2.], &[0., INF, 0.], 1, &[0.], Method::Makima, None, NanY::Error, &no).unwrap_err(), Error::BadY(0, 1));
}

/// Not-a-knot with a first step far longer than the second: one cubic through 4 points, so the slopes are known.
#[test]
fn spline_with_a_long_end_step() {
    let f = |t: f64| ((t - 2.0) * t + 3.0) * t - 1.0;
    let g = |t: f64| (3.0 * t - 4.0) * t + 3.0;
    let e = 2f64.powi(-12);
    for x in [[-1.0, 1.0, 1.0 + e, 2.0], [-1.0, -1.0 + e, 1.0, 1.0 + e], [0.0, 1.0, 1.0 + e, 1.0 + 2.0 * e]] {
        // (the values are exact doubles: at most 3*13 bits)
        near(&d(&x, &x.map(f), Slopes::Spline), &x.map(g), 1e-14);
    }
    // refused beyond 2^40, but for 4 points, where there is no elimination
    let e = 2f64.powi(-45);
    near(&d(&[0.0, 1.0, 1.0 + e, 2.0], &[0.0, 1.0, 1.0 + e, 2.0], Slopes::Spline), &[1.0; 4], 0.0);
    let x = [0.0, 1.0, 1.0 + e, 2.0, 3.0];
    let s = Samples::new(&x, &x, 1, XOrder::Strict, &no).unwrap();
    assert_eq!(slopes(&s, &Slopes::Spline, &no).unwrap_err(), Error::Spacing);
}

#[test]
fn shape() {
    // steep then flat: never outside the data, never the wrong way beyond rounding
    let x = [0., 0.1, 0.2, 5., 5.1, 9.];
    let y = [0., 0., 0.1, 0.9, 1., 1.];
    let p = pp(&x, &y, Slopes::Pchip);
    let q: Vec<f64> = (0..=9000).map(|i| i as f64 / 1000.0).collect();
    let v = p.eval(&q, 0, Nan, &no).unwrap();
    assert!(v.iter().all(|t| (0.0..=1.0).contains(t)));
    assert!(v.windows(2).all(|w| w[1] >= w[0] - 1e-15));
    assert!(p.eval(&q, 1, Nan, &no).unwrap().iter().all(|t| *t >= -1e-14));
}

#[test]
fn calculus() {
    // (x-1)^2 (x-3) with exact slopes
    let f = |t: f64| (t - 1.) * (t - 1.) * (t - 3.);
    let g = |t: f64| 2. * (t - 1.) * (t - 3.) + (t - 1.) * (t - 1.);
    let x = [0., 2., 4.];
    let s = Samples::new(&x, &x.map(f), 1, XOrder::Strict, &no).unwrap();
    let p = Pp::hermite(&s, &x.map(g), &no).unwrap();
    near(&p.eval(&[-1., 1.5, 4., 5.], 0, Extrapolate, &no).unwrap(), &[f(-1.), f(1.5), f(4.), f(5.)], 1e-13);
    near(&p.eval(&[-1., 1.5, 4., 5.], 1, Extrapolate, &no).unwrap(), &[g(-1.), g(1.5), g(4.), g(5.)], 1e-13);
    let all = |t: f64| t.powi(4) / 4. - 5. * t.powi(3) / 3. + 7. * t * t / 2. - 3. * t;
    for (a, b) in [(0., 4.), (-1., 5.), (3.5, 0.5), (1., 1.)] {
        near(&p.integrate(a, b, Extrapolate, &no).unwrap(), &[all(b) - all(a)], 1e-12);
    }
    near(&p.integrate(-2., 6., Constant(0.5), &no).unwrap(), &[all(4.) - all(0.) + 2.], 1e-12);
    near(&p.integrate(-2., 6., Clamp, &no).unwrap(), &[all(4.) - all(0.) + 2. * f(0.) + 2. * f(4.)], 1e-12);
    near(&p.integrate(-2., 10., Periodic, &no).unwrap(), &[3. * (all(4.) - all(0.))], 1e-12);
    near(&p.integrate(-6., -5., Periodic, &no).unwrap(), &[all(3.) - all(2.)], 1e-12);
    near(&p.integrate(3., 9., Periodic, &no).unwrap(), &[all(4.) - all(3.) + all(4.) - all(0.) + all(1.)], 1e-12);
    assert!(p.integrate(-1., 1., Nan, &no).unwrap()[0].is_nan());
    assert!(p.integrate(N, 1., Extrapolate, &no).unwrap()[0].is_nan());
    assert_eq!(p.integrate(0., INF, Extrapolate, &no).unwrap_err(), Error::Param);
    let a = p.antiderivative(&no).unwrap();
    near(&a.eval(&[0., 1.5, 4., 5.], 0, Extrapolate, &no).unwrap(), &[0., all(1.5), all(4.), all(5.)], 1e-12);
    near(&a.derivative(1, &no).unwrap().eval(&[1.7], 0, Nan, &no).unwrap(), &[f(1.7)], 1e-13);
    // the double root is a Touch, the simple one a Point
    let r = p.roots(0, 0.0, true, true, &no).unwrap();
    assert!(matches!(r[..], [Root::Touch(a), Root::Point(b)] if (a - 1.).abs() < 1e-7 && (b - 3.).abs() < 1e-14), "{r:?}");
    // extrema: roots of the derivative
    let r = p.derivative(1, &no).unwrap().roots(0, 0.0, true, true, &no).unwrap();
    assert!(matches!(r[..], [Root::Point(a), Root::Point(b)] if (a - 1.).abs() < 1e-14 && (b - 7. / 3.).abs() < 1e-14), "{r:?}");
    // outside only when asked for
    assert_eq!(p.roots(0, f(5.), false, true, &no).unwrap(), []);
    let r = p.roots(0, f(5.), true, true, &no).unwrap();
    assert!(matches!(r[..], [Root::Point(a)] if (a - 5.).abs() < 1e-14), "{r:?}");
}

#[test]
fn roots_at_knots_and_flats() {
    let r = |y: &[f64], v: f64, e: bool| {
        let x: Vec<f64> = (0..y.len()).map(|i| i as f64).collect();
        pp(&x, y, Slopes::Pchip).roots(0, v, e, true, &no).unwrap()
    };
    use Root::*;
    assert_eq!(r(&[0., 1., 0., 1.], 1.0, false), [Point(1.), Point(3.)]); // touching at a knot: once
    assert_eq!(r(&[0., 1., 0., 1.], 0.0, false), [Point(0.), Point(2.)]);
    assert_eq!(r(&[0., 1., 1., 1., 2.], 1.0, false), [Interval(1., 3.)]);
    assert_eq!(r(&[1., 1., 1., 2.], 1.0, true)[0], Interval(-INF, 2.));
    // the first piece is 1 + (t-1)^2 (t+2)/2: a root outside, and at the knot only once
    assert_eq!(r(&[2., 1., 1.], 1.0, true), [Point(-2.), Interval(1., INF)]);
    assert_eq!(r(&[0., 1.], 0.25, false), [Point(0.25)]);
    assert_eq!(r(&[1., 2., 3.], 9.0, false), []);
    // a jump of the second derivative across 0: slopes 1, then 0
    let s = Samples::new(&[0., 1., 2.], &[0., 0.5, 0.5], 1, XOrder::Strict, &no).unwrap();
    let p = Pp::hermite(&s, &[0., 1., 0.], &no).unwrap().derivative(2, &no).unwrap();
    assert!(p.roots(0, 0.0, false, true, &no).unwrap().contains(&Jump(1.)));
    assert!(!p.roots(0, 0.0, false, false, &no).unwrap().contains(&Jump(1.)));
}

#[test]
fn coefficients() {
    let x = [0., 1., 3., 3.25];
    let p = pp(&x, &[1., 4., 2., 2.5], Slopes::Spline);
    let q = Pp::from_coefs(&x, &p.coefs(), 3, 1, &no).unwrap();
    let t = [-1., 0.4, 1., 2.2, 3.1, 4.];
    near(&p.eval(&t, 0, Extrapolate, &no).unwrap(), &q.eval(&t, 0, Extrapolate, &no).unwrap(), 1e-12);
    // mkpp([0 1 3], [2 1; 0 5]): lines
    let q = Pp::from_coefs(&[0., 1., 3.], &[2., 1., 0., 5.], 1, 1, &no).unwrap();
    same(&q.eval(&[0.5, 1., 2., 3., 4.], 0, Extrapolate, &no).unwrap(), &[2., 5., 5., 5., 5.]);
    assert_eq!(q.roots(0, 4.0, false, true, &no).unwrap(), [Root::Jump(1.)]);
    assert_eq!(Pp::from_coefs(&[0., 1.], &[0.; 18], 17, 1, &no).unwrap_err(), Error::Degree);
    assert_eq!(Pp::from_coefs(&[0., 1.], &[0.; 3], 3, 1, &no).unwrap_err(), Error::Length);
    assert_eq!(Pp::from_coefs(&[0., 1.], &[N], 0, 1, &no).unwrap_err(), Error::BadY(0, 0));
}

#[test]
fn cancel_and_parameters() {
    let x: Vec<f64> = (0..300_000).map(f64::from).collect();
    for m in SMOOTH.into_iter().chain([Method::Linear]).chain(STEPS.map(Method::Step)) {
        for after in [0, 1, 2, 5] {
            let n = std::cell::Cell::new(0);
            let c = || { n.set(n.get() + 1); n.get() > after };
            assert_eq!(interp1(&x, &x, 1, &x, m, None, NanY::Error, &c).unwrap_err(), Error::Cancelled, "{m:?}");
        }
    }
    let s = Samples::new(&[0., 1., 2.], &[0., 1., 0.], 1, XOrder::Strict, &no).unwrap();
    for tie in [N, -1., 1.] { assert_eq!(slopes(&s, &Slopes::Akima { tie }, &no).unwrap_err(), Error::Param); }
    assert_eq!(Pp::hermite(&s, &[0.; 2], &no).unwrap_err(), Error::Length);
    let p = Pp::hermite(&s, &[0.; 3], &no).unwrap();
    assert_eq!(p.roots(1, 0., false, false, &no).unwrap_err(), Error::Param);
    assert_eq!(p.roots(0, N, false, false, &no).unwrap_err(), Error::Param);
    assert_eq!(p.antiderivative(&no).unwrap().roots(0, 0., false, false, &no).unwrap_err(), Error::Degree);
    // too large, without allocating
    assert_eq!(interp1(&[0., 1.], &[0., 1.], 1 << 60, &[0.; 3], Method::Linear, None, NanY::Error, &no).unwrap_err(), Error::TooLarge);
}

// ---- the cases of the hostile review of the first version

/// x times 2^a and y times 2^b give the same curve times 2^b, bit for bit, over the whole range; for each column alone and all together.
#[test]
fn scaling_by_powers_of_two() {
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    let grids: [&[f64]; 6] = [
        &[0., 1., 1.125, 1.25],                  // a long first step
        &[0., 0.125, 0.25, 1.25],                // a long last step
        &[-9., 0., 1., 1.5, 12.],                // both
        &[0., 1., 2., 3., 4., 5.],
        &[0., 0.3, 1.1, 1.7, 2.9],
        &[-0.7, 0.6, 0.9],
    ];
    for x in grids {
        let n = x.len();
        let flat = vec![5.0; n];
        let zero = vec![0.0; n];
        let some: Vec<f64> = (0..n).map(|i| [1., 2., 3., 5., -1., 0.5][i]).collect();
        let more: Vec<f64> = (0..n).map(|i| [0.1, 0.3, 0.3, -0.7, -0.2, 0.9][i]).collect();
        let q: Vec<f64> = (0..40).map(|i| x[0] - 0.5 + (x[n - 1] - x[0] + 1.0) * i as f64 / 39.0).chain(x.iter().copied()).collect();
        let all = [&flat[..], &some, &zero, &more].concat();
        for m in SMOOTH.into_iter().chain([Method::Linear]) {
            let want = i1(x, &all, &q, m, Some(Extrapolate));
            assert!(want[..q.len()].iter().all(|v| *v == 5.0), "{m:?} {x:?}");
            for a in (-960..=1000).step_by(56) {
                let xs: Vec<f64> = x.iter().map(|v| v * two(a)).collect();
                let qs: Vec<f64> = q.iter().map(|v| v * two(a)).collect();
                for b in (-900..=1000).step_by(100).chain([0]) {
                    let ys: Vec<f64> = all.iter().map(|v| v * two(b)).collect();
                    let v = i1(&xs, &ys, &qs, m, Some(Extrapolate));
                    let back: Vec<f64> = v.iter().map(|v| v * two(-b)).collect();
                    assert_eq!(back, want, "{m:?} {x:?} 2^{a} 2^{b}");
                    if b == 0 {
                        for (c, y) in all.chunks(n).enumerate() {
                            assert_eq!(i1(&xs, y, &qs, m, Some(Extrapolate)), want[c * q.len()..][..q.len()]);
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn constant_data_at_small_steps() {
    for (x, q) in [([0., 1e-7, 1.1e-7, 1.2e-7], 5e-8), ([0., 1e-8, 1.1e-8, 1.2e-8], 5e-9), ([0.1, 0.1 + 9e-17, 0.1 + 1.1e-16, 0.1 + 1.3e-16], 0.1)] {
        if x[1] == x[2] || x[0] == x[1] || x[2] == x[3] { continue; }
        for m in SMOOTH {
            for y in [5.0, 0.0, -1e-300] { assert_eq!(i1(&x, &[y; 4], &[q], m, None), [y]); }
            // a constant column beside another
            let v = i1(&x, &[1., 2., 3., 5., 7., 7., 7., 7.], &[q], m, None);
            assert_eq!(v, [i1(&x, &[1., 2., 3., 5.], &[q], m, None)[0], 7.0]);
        }
    }
    let x = [0., 5e-8, 6e-8, 7e-8, 8e-8];
    assert_eq!(i1(&x, &[3.; 5], &[1e-8], Method::Spline, None), [3.0]);
}

#[test]
fn large_steps_with_small_values() {
    let (x, y) = ([0., 1e200, 2e200], [0., 1e-130, 3e-130]);
    let q = [0.5e200, 0.9999999e200, 1e200, 1.5e200, 2e200];
    let one = i1(&[0., 1., 2.], &[0., 1., 3.], &[0.5, 0.9999999, 1., 1.5, 2.], Method::Pchip, None);
    near(&i1(&x, &y, &q, Method::Pchip, None), &[one[0] * 1e-130, one[1] * 1e-130, 1e-130, one[3] * 1e-130, 3e-130], 1e-144);
    for m in SMOOTH {
        near(&i1(&[0., 1e200], &[0., 1e-120], &[0.5e200], m, None), &[5e-121], 1e-136);
    }
    // plain slopes can't say this: refused; nor can the derivative as a curve. Its values are doubles near 0
    let s = Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap();
    assert_eq!(slopes(&s, &Slopes::Pchip, &no).unwrap_err(), Error::Overflow(0, 0));
    let p = Pp::interpolate(&s, &Slopes::Pchip, NanY::Error, &no).unwrap();
    assert!(matches!(p.derivative(1, &no), Err(Error::Overflow(0, _))));
    assert_eq!(p.eval(&[0.5e200], 1, Nan, &no).unwrap(), [0.0]);
    near(&p.integrate(0., 1e200, Nan, &no).unwrap(), &[pp(&[0., 1., 2.], &[0., 1., 3.], Slopes::Pchip).integrate(0., 1., Nan, &no).unwrap()[0] * 1e70], 1e55);
}

#[test]
fn spline_with_two_long_end_steps() {
    // exact: 750000000000.7812, -749999999999.1562
    let v = i1(&[-1e12, 0., 1., 1e12], &[0., 1., -1., 0.5], &[-5e11, 5e11], Method::Spline, None);
    near(&v, &[750000000000.7812, -749999999999.1562], 2e-4);
    // the check review's: exact -374999999999.8125, 375000000000.0625
    let v = i1(&[-1e12, 0., 1., 1e12], &[1., 0., 1., 0.], &[-5e11, 5e11], Method::Spline, None);
    near(&v, &[-374999999999.8125, 375000000000.0625], 2e-4);
}

#[test]
fn integrals_out_of_range() {
    let p = pp(&[0., 1., 2., 3.], &[0., 1., 4., 5.], Slopes::Pchip);
    for (a, b, i) in [(-1e200, 0., 0), (-1e308, 0., 0), (0., 1e200, 2), (0., 1e308, 2)] {
        assert_eq!(p.integrate(a, b, Extrapolate, &no).unwrap_err(), Error::Overflow(0, i));
    }
    assert_eq!(p.integrate(-1e308, 1e308, Constant(0.), &no).unwrap()[0], p.integrate(0., 3., Nan, &no).unwrap()[0]);
    assert_eq!(p.integrate(-1e308, 1e308, Clamp, &no).unwrap_err(), Error::Overflow(0, 0));
    assert!(matches!(p.integrate(-1e308, 1e308, Periodic, &no), Err(Error::Overflow(0, _))));
    // b - a isn't rounded
    let p = pp(&[0., 0.25, 1.], &[-1., 2., -1.], Slopes::Pchip);
    let i = |a, b| p.integrate(a, b, Periodic, &no).unwrap()[0];
    assert_eq!(i(-1e16, 0.5) - i(-1e16, 0.), 0.0); // (the sum itself is rounded: 1e16 against 0.7)
    near(&[i(-1e8 - 0.25, 0.5)], &[1e8 * i(0., 1.) + i(0.75, 1.) + i(0., 0.5)], 1e-7);
}

#[test]
fn columns_and_indices_of_bad_values() {
    let bad = |x: &[f64], y: &[f64], m, nan| interp1(x, y, y.len() / 4, &[0.5], m, None, nan, &no).unwrap_err();
    for m in SMOOTH {
        assert_eq!(bad(&[0., 1., 2., 3.], &[1., 2., N, 3., 1., 2., INF, 3.], m, NanY::Omit), Error::BadY(1, 2));
        // unsorted: the caller's index
        assert_eq!(bad(&[3., 2., 1., 0.], &[1., 2., 5., 3., 1., 2., INF, 3.], m, NanY::Omit), Error::BadY(1, 2));
        assert_eq!(bad(&[3., 2., 0., 1.], &[1., 2., 5., 3., N, 2., 1., 3.], m, NanY::Error), Error::BadY(1, 0));
    }
    assert!(matches!(bad(&[0., 1., 2., 3.], &[1., 2., N, 3., 1., 2., -1.7e308, 1.7e308], Method::Pchip, NanY::Omit), Error::Overflow(1, _)));
}

#[test]
fn periodic_near_the_limit_and_infinite_values() {
    let (x, y) = ([-1e308, 0., 5e307], [1., 2., 1.]);
    let v = i1(&x, &y, &[1.7e308, 1e308], Method::Linear, Some(Periodic));
    near(&v, &[i1(&x, &y, &[2e307], Method::Linear, None)[0], i1(&x, &y, &[-5e307], Method::Linear, None)[0]], 1e-14);
    assert!(i1(&x, &y, &[1.7e308, 1e308, -1.7e308], Method::Pchip, Some(Periodic)).iter().all(|v| v.is_finite()));
    assert_eq!(step_index(&x, &[1.7e308], Step::Nearest, Periodic, &no).unwrap(), [Some(1)]);
    same(&i1(&[0., 1.], &[INF, 0.], &[1.5, 0.5, -1.], Method::Linear, Some(Extrapolate)), &[-INF, INF, INF]);
    assert!(i1(&[0., 1.], &[-1e308, 1e308], &[1.0f64.next_up(), -0.0f64.next_up()], Method::Linear, Some(Extrapolate)).iter().all(|v| v.is_finite()));
}

#[test]
fn minus_zero_at_knots() {
    for m in SMOOTH.into_iter().chain([Method::Linear]) {
        for v in i1(&[0., 1., 2., 3.], &[-0.0, 1., -0.0, -0.0], &[0., 2., 3.], m, None) {
            assert!(v == 0.0 && v.is_sign_negative(), "{m:?}");
        }
    }
}

/// Steps of a few subnormal units: the spline is as right as elsewhere.
#[test]
fn subnormal_steps() {
    let u = f64::from_bits(1);
    let x: Vec<f64> = [0., 3., 5., 6., 11.].iter().map(|k| k * u).collect();
    let y = [0.3, 1., -0.4, 0.2, 2.];
    let v = i1(&x, &y, &[u, 4. * u, 8. * u], Method::Spline, None);
    near(&v, &i1(&[0., 3., 5., 6., 11.], &y, &[1., 4., 8.], Method::Spline, None), 0.0);
}

/// No long stretch without a question: the count is at least the work over 2^17.
#[test]
fn cancel_is_asked_often() {
    let n = std::cell::Cell::new(0usize);
    let c = || { n.set(n.get() + 1); false };
    let k = 1 << 20;
    let s = Samples::new(&[0., 1.], &vec![1.0; 2 * k], k, XOrder::Strict, &no).unwrap();
    let p = Pp::hermite(&s, &vec![0.0; 2 * k], &no).unwrap();
    for o in [Extrapolate, Nan, Periodic] {
        n.set(0);
        p.integrate(0.1, 0.9, o, &c).unwrap();
        assert!(n.get() >= k >> 17, "{}", n.get());
    }
    let mut x: Vec<f64> = (0..1 << 20).map(f64::from).collect();
    x[0] = -9.0; // the pair solve
    let s = Samples::new(&x, &x, 1, XOrder::Strict, &no).unwrap();
    n.set(0);
    slopes(&s, &Slopes::Spline, &c).unwrap();
    assert!(n.get() >= 5 * (x.len() >> 17), "{}", n.get());
}

/// Three collinear points and makima: its weights do not make a straight line of them (SPEC.md).
#[test]
fn makima_and_collinear_points() {
    let v = d(&[0., 1., 2., 3., 4., 5.], &[0., 5., 6., 7., 8., 20.], Slopes::Makima);
    near(&v[1..5], &[4. / 3., 1., 1., 1.3728813559322033], 1e-12);
}

#[test]
fn infinite_intervals_of_roots() {
    let p = pp(&[0., 1., 2.], &[5., 5., 5.], Slopes::Pchip);
    assert_eq!(p.roots(0, 5.0, true, false, &no).unwrap(), [Root::Interval(-INF, INF)]);
    assert_eq!(p.roots(0, 5.0, false, false, &no).unwrap(), [Root::Interval(0., 2.)]);
}

/// Whatever the number of periods. Exact values from rational arithmetic.
#[test]
fn periodic_integrals_over_very_many_periods() {
    let p = pp(&[0., 0.25, 0.5, 0.75, 1.], &[1., 2., 3., 2., 1.], Slopes::Pchip);
    let i = |a, b| p.integrate(a, b, Periodic, &no).unwrap()[0];
    near(&[i(-1e20, 1e40) / 1e40, i(1e40, -1e20) / 1e40], &[2.0416666666666667, -2.0416666666666667], 1e-15);
    near(&[i(-1e20, 1e20) / 1e20, i(-1e300, 1e307) / 1e307], &[4.0833333333333333, 2.0416666666666667 * (1. + 1e-7)], 1e-14);
    // more periods than a double can count, and an interval longer than the largest double
    let p = pp(&[0., 1e-300, 2e-300], &[1e-3, 2e-3, 1e-3], Slopes::Pchip);
    let mean = pp(&[0., 1., 2.], &[1e-3, 2e-3, 1e-3], Slopes::Pchip).integrate(0., 2., Nan, &no).unwrap()[0] / 2.;
    near(&[p.integrate(-1.7e308, 1.7e308, Periodic, &no).unwrap()[0] / 1e308], &[3.4 * mean], 1e-15);
    // a short interval far away, and one ulp
    let p = pp(&[0., 1., 2.], &[1., 1., 1.], Slopes::Pchip);
    assert_eq!(p.integrate(1e6, 1e6f64.next_up(), Periodic, &no).unwrap()[0], 1e6f64.next_up() - 1e6);
}

/// q - x_0 isn't rounded before the remainder is taken: 1e20 is a multiple of 3 plus 2, and x_0 = -1 adds 1.
#[test]
fn periodic_far_away() {
    let (x, y) = ([-1., 0., 1., 2.], [10., 20., 30., 40.]);
    // 1e20 = 3k + 1; (1e20 + 1) mod 3 = 2, so the place is 1
    for m in [Method::Linear, Method::Step(Step::Previous), Method::Pchip, Method::Spline] {
        same(&i1(&x, &y, &[1e20, -1e20], m, Some(Periodic)), &[30., 10.]);
    }
    assert_eq!(step_index(&x, &[1e20], Step::Nearest, Periodic, &no).unwrap(), [Some(2)]);
}

/// A far first point with a value so large that it counts at the other end.
#[test]
fn four_points_at_any_ratio() {
    near(&i1(&[-1e33, 0., 1., 2.], &[1e99, 0., 1., 0.], &[0.5, 1.5], Method::Spline, None), &[0.375, 1.125], 1e-15);
    near(&i1(&[0., 1., 2., 1e33], &[0., 1., 0., 1e99], &[0.5, 1.5], Method::Spline, None), &[1.125, 0.375], 1e-15);
    near(&[i1(&[-1e25, 0., 1., 2.], &[1., 0., 0., 0.], &[1.5], Method::Spline, None)[0] * 1e76], &[3.75], 1e-14);
}

#[test]
fn extrapolation_with_tiny_and_huge_steps() {
    for m in SMOOTH.into_iter().chain([Method::Linear]) {
        near(&i1(&[0., 1e-300], &[0., 1e-300], &[1e10, -1e10], m, Some(Extrapolate)), &[1e10, -1e10], 1e-5);
        near(&[i1(&[0., 1e-300], &[0., 1e-300], &[1e300], m, Some(Extrapolate))[0] / 1e300], &[1.], 1e-15);
        near(&[i1(&[0., 1e300], &[0., 1e300], &[1e-25], m, Some(Extrapolate))[0] * 1e25], &[1.], 1e-15);
        same(&i1(&[0., 1e-300], &[0., 1.], &[1e10, -1e10], m, Some(Extrapolate)), &[INF, -INF]);
    }
    // the root there, too
    let p = pp(&[0., 1e-300], &[0., 1e-300], Slopes::Pchip);
    let r = p.roots(0, 1e10, true, false, &no).unwrap();
    assert!(matches!(r[..], [Root::Point(x)] if (x - 1e10).abs() < 1e-5), "{r:?}");
}

/// With not-a-knot the two end pieces are one cubic. Exact values from a review of itp.gridded-nd.
#[test]
fn spline_beyond_a_short_end_step() {
    let y = [0.3, -1.2, 0.8, 0.1, 1.4, -0.6, 0.5, 0.9];
    for (h, v) in [(1e-4, 905012.245895), (1e-6, 90589166.8228), (1e-8, 9059004691.5)] {
        let x = [0., 1., 2., 3., 4., 5., 6., 6. + h];
        near(&[i1(&x, &y, &[12.], Method::Spline, None)[0] / v], &[1.], 1e-10);
        let (mx, my): (Vec<f64>, Vec<f64>) = x.iter().zip(&y).rev().map(|(x, y)| (-x, *y)).unzip();
        assert_eq!(i1(&mx, &my, &[-12.], Method::Spline, None), i1(&x, &y, &[12.], Method::Spline, None));
    }
    // the longer piece's far end has large data: they mustn't drown the digits near the other end
    let x = [-1., 0., 1e9, 1e9 + 1.];
    let y = x.map(|t: f64| (t - 1e9).powi(3));
    near(&i1(&x, &y, &[1e9 + 3.], Method::Spline, None), &[138.838350090824], 1e-12);
    // a line stays one, a parabola too, however far
    let x: Vec<f64> = (0..7).map(f64::from).collect();
    for m in SMOOTH {
        assert_eq!(i1(&x, &x, &[1e60, -1e200, INF], m, Some(Extrapolate)), [1e60, -1e200, INF], "{m:?}");
    }
    let v: Vec<f64> = x.iter().map(|x| x * x).collect();
    near(&[i1(&x, &v, &[1e60], Method::Spline, None)[0] / 1e120], &[1.], 1e-15);
}

/// Refused only what no double can say. Cases of the check review.
#[test]
fn no_overflow_without_need() {
    let u = 2f64.powi(-990);
    let p = pp(&[0., 2., 4., 6.], &[0., u, 3. * u, 4. * u], Slopes::Pchip);
    for nu in 1..4 {
        same(&p.derivative(nu, &no).unwrap().eval(&[0.6, 3.1], 0, Nan, &no).unwrap(), &p.eval(&[0.6, 3.1], nu, Nan, &no).unwrap());
    }
    // pieces of 1, 1, 0, -1 times 1e308; and one piece over the limit
    let x = [0., 1e10, 2e10, 3e10, 4e10];
    let p = pp(&x, &[1e298, 1e298, 1e298, -1e298, -1e298], Slopes::Pchip);
    for o in [Nan, Extrapolate, Periodic, Clamp] {
        near(&[p.integrate(0., 4e10, o, &no).unwrap()[0] / 1e308], &[1.], 1e-14);
    }
    let p = pp(&x, &[3e298, 3e298, 0., -3e298, -2.5e298], Slopes::Pchip);
    assert!(p.integrate(0., 4e10, Nan, &no).unwrap()[0].is_finite());
    assert_eq!(p.integrate(0., 1e10, Nan, &no).unwrap_err(), Error::Overflow(0, 0));
    // only the queries of the piece that is out of range get an infinity
    let p = pp(&[0., 1e-10, 1., 2.], &[0., 1e300, 1e300, 2.], Slopes::Pchip);
    let v = p.eval(&[5e-11, 1.5], 1, Nan, &no).unwrap();
    assert_eq!(v[0], INF);
    near(&[v[1] / 1e300], &[-1.125], 1e-10);
    assert_eq!(p.derivative(1, &no).unwrap_err(), Error::Overflow(0, 0));
}

/// An order of derivative far over the degree is 0 at once (found by packcheck's fuzz: it was a loop over the order).
#[test]
fn enormous_orders_of_derivative() {
    let p = pp(&[0., 1., 3.], &[0., 1., 5.], Slopes::Pchip);
    for o in [Extrapolate, Nan, Constant(0.), Clamp, Periodic] {
        for nu in [4, 1 << 38, usize::MAX] {
            assert_eq!(p.eval(&[0.5, 3.], nu, o, &no).unwrap(), [0.0, 0.0]);
        }
    }
    assert_eq!(p.derivative(usize::MAX, &no).unwrap().eval(&[0.5], 0, Nan, &no).unwrap(), [0.0]);
}

/// Only what can't be addressed is refused, and before any work.
#[test]
fn too_large_is_said_at_once() {
    let x: Vec<f64> = (0..5).map(f64::from).collect();
    let k = MAX_LEN / 5;
    let asked = std::cell::Cell::new(0);
    let c = || { asked.set(asked.get() + 1); false };
    assert_eq!(interp1(&x, &[0.; 5], k, &[0.5], Method::Pchip, None, NanY::Error, &c).unwrap_err(), Error::TooLarge);
    assert_eq!(Samples::new(&x, &[0.; 5], k + 1, XOrder::Strict, &c).unwrap_err(), Error::TooLarge);
    assert_eq!(asked.get(), 0);
    assert_eq!(Samples::new(&x, &[0.; 5], k, XOrder::Strict, &c).unwrap_err(), Error::Length);
}

/// The coefficients can be cancelled at each chunk, and are those of `coefs`.
#[test]
fn coefs_can_be_cancelled() {
    let x: Vec<f64> = (0..200_001).map(f64::from).collect();
    let p = Pp::interpolate(&Samples::new(&x, &x, 1, XOrder::Strict, &no).unwrap(), &Slopes::Pchip, NanY::Error, &no).unwrap();
    for after in 0..4 {
        let n = std::cell::Cell::new(0);
        let c = || { n.set(n.get() + 1); n.get() > after };
        assert_eq!(p.clone().into_coefs(&c).unwrap_err(), Error::Cancelled);
    }
    assert_eq!(p.clone().into_coefs(&no).unwrap(), p.coefs());
}

/// Steps are equal if |h_i - h_0| <= max(4 ulp(max |x|), 2^-30 h_0). Both edges.
#[test]
fn equal_steps() {
    let is = |x: &[f64]| {
        // (half way in the first step the convolution gives -1/8)
        let y: Vec<f64> = (0..x.len()).map(|i| if i == 2 { 1.0 } else { 0.0 }).collect();
        let v = i1(x, &y, &[0.5 * (x[0] + x[1])], Method::Cubic, None)[0];
        let conv = (v + 0.125).abs() < 0.01;
        assert_eq!(conv, equally_spaced(x), "{x:?} {v}");
        conv
    };
    let big = |k: [f64; 5]| k.map(|v| 1e15 + v);
    // ulp = 1/8: 4 ulp is 1/2
    assert!(is(&big([0., 8., 16.5, 24.5, 32.5])));
    assert!(!is(&big([0., 8., 16.625, 24.625, 32.625])));
    assert!(!equally_spaced(&[1e15, 1e15 + 1., 1e15 + 2., 1e15 + 4.]));
    assert_eq!(i1(&[1e15, 1e15 + 1., 1e15 + 2., 1e15 + 4.], &[0., 1., 4., 16.], &[1e15 + 1.5], Method::Cubic, None), [2.25]);
    // near 0 the second term counts
    let e = 2f64.powi(-30);
    assert!(is(&[0., 1., 2. + e, 3. + e, 4. + e]));
    assert!(!is(&[0., 1., 2. + 1.01 * e, 3. + 1.01 * e, 4. + 1.01 * e]));
    // rounded in every usual way; and scaled to both ends of the range
    let x: Vec<f64> = (0..9).map(|i| 0.1 * i as f64).collect();
    assert!(equally_spaced(&x));
    let y = [0., 1., -1., 0., 2., 0., 0., 1., 0.];
    near(&i1(&x, &y, &[0.45], Method::Cubic, None), &[1.125], 1e-13);
    for p in [-1074, -1000, 1000, 1021] {
        let by = |k: f64| k * 2f64.powi(p.max(-1022)) * if p < -1022 { 2f64.powi(p + 1022) } else { 1.0 };
        assert!(equally_spaced(&[0., by(1.), by(2.), by(3.)]), "{p}");
        assert!(!equally_spaced(&[0., by(1.), by(2.), by(8.)]), "{p}");
    }
    // the mean step: slopes (y_2-y_0)/2H
    let x = [0., 1., 2. + e, 3. + e];
    assert_eq!(d(&x, &[0., 0., 3., 3.], Slopes::Convolution)[1], 1.5 / ((3. + e) / 3.));
}

/// Given coefficients are kept, or refused: none disappears because the interval is short. Fails on 0cb030781fc491dc.
#[test]
fn from_coefs_loses_nothing() {
    let of = |h: f64, c: &[f64]| Pp::from_coefs(&[0., h], c, c.len() - 1, 1, &no);
    let p = of(1e-100, &[1.; 4]).unwrap();
    assert_eq!(p.coefs(), [1.; 4]);
    assert_eq!(p.eval(&[1.], 0, Extrapolate, &no).unwrap(), [4.]);
    assert_eq!(p.eval(&[0.5e-100], 3, Nan, &no).unwrap(), [6.]);
    for h in [1e-108, 1e-200, 1e-320] {
        assert_eq!(of(h, &[1.; 4]).unwrap_err(), Error::Overflow(0, 0), "{h}");
        // (a coefficient that is 0 loses nothing)
        assert_eq!(of(h, &[0., 0., 0., 1.]).unwrap().coefs(), [0., 0., 0., 1.]);
    }
    // some digits only
    assert_eq!(of(1e-3, &[1e-305, 0., 0., 1.]).unwrap_err(), Error::Overflow(0, 0));
    // the piece and the column are named
    let two = Pp::from_coefs(&[0., 1., 1. + 1e-15], &[1., 1., 1., 1., 1., 1., 1e-300, 1.], 1, 2, &no);
    assert_eq!(two.unwrap_err(), Error::Overflow(1, 1));
}

/// SPEC.md, "Beyond the ends": the spline keeps lines and parabolas up to 8 2^-53 sum |c_j s^j| + 2^-94 R M |s| max(1, (s/h)^2); with up to 4 points, and
/// by the other rules, lines exactly.
#[test]
fn lines_and_parabolas_far_out() {
    let e = 2f64.powi(-20);
    let x = [0., 1., 1. + e, 1. + 2. * e, 2.];
    for deg in [1, 2] {
        let y = x.map(|x: f64| x.powi(deg));
        for q in [-2e6, -2e8, 2e8, 1e12] {
            let at = |y: &[f64]| i1(&x, y, &[q], Method::Spline, None)[0];
            let want = q.powi(deg);
            // (the terms about either end, 0 or 2)
            let s: f64 = if q < 0. { q } else { q - 2. };
            let terms = if q < 0. { s.abs().powi(deg) } else { (s + 2.).powi(deg) };
            let bound = 8. * 2f64.powi(-53) * terms + 2f64.powi(-94) * (2f64.powi(20) * if deg == 1 { 1. } else { 4. } * s.abs() * s * s);
            assert!((at(&y) - want).abs() <= bound, "{deg} {q}: {} {want} {bound}", at(&y));
        }
    }
    for m in [Method::Pchip, Method::Akima, Method::Makima] {
        assert_eq!(i1(&x, &x, &[-1e200, 1e200], m, None), [-1e200, 1e200], "{m:?}");
    }
    let four = [0., 1., 1. + e, 2.];
    assert_eq!(i1(&four, &four, &[-1e200, 1e200], Method::Spline, None), [-1e200, 1e200]);
    near(&i1(&four, &four.map(|x| x * x), &[-1e150, 1e150], Method::Spline, None).iter().map(|v| v / 1e300).collect::<Vec<_>>(), &[1., 1.], 1e-14);
}

/// The same for the curves made from another one. Fails on f4b37c0db39860bf.
#[test]
fn derived_curves_lose_nothing() {
    let of = |h: f64, c: &[f64]| Pp::from_coefs(&[0., h], c, c.len() - 1, 1, &no).unwrap();
    // x^3 + x^2 + x + 1: the integral's x^4/4 is 1e-400 at the scale of the step
    assert_eq!(of(1e-100, &[1.; 4]).antiderivative(&no).unwrap_err(), Error::Overflow(0, 0));
    near(&of(1e-100, &[1.; 4]).integrate(0., 1., Extrapolate, &no).unwrap(), &[25. / 12.], 1e-15);
    // near the threshold: 1/4 is a power of two and is kept though subnormal; 0.3/4 isn't
    near(&of(1e-78, &[1.; 4]).antiderivative(&no).unwrap().eval(&[1.], 0, Extrapolate, &no).unwrap(), &[25. / 12.], 1e-15);
    assert_eq!(of(1e-78, &[0.3, 1., 1., 1.]).antiderivative(&no).unwrap_err(), Error::Overflow(0, 0));
    near(&of(1e-76, &[0.3, 1., 1., 1.]).antiderivative(&no).unwrap().eval(&[1.], 0, Extrapolate, &no).unwrap(), &[0.075 + 11. / 6.], 1e-15);
    // the column and piece, an inner one
    let p = Pp::from_coefs(&[0., 1., 1. + 1e-15, 2.], &[1., 1., 1., 1., 1., 1., 0., 1., 1e-290, 1., 0., 1.], 1, 2, &no).unwrap();
    assert_eq!(p.antiderivative(&no).unwrap_err(), Error::Overflow(1, 1));
    // a lost constant beside a normal slope is below the rounding: no reason to refuse
    let s = Samples::new(&[0., 5.7e-186], &[-37801.5, -1.0934377635301724e-127], 1, XOrder::Strict, &no).unwrap();
    let a = Pp::interpolate(&s, &Slopes::Pchip, NanY::Error, &no).unwrap().antiderivative(&no).unwrap();
    near(&a.eval(&[5.7e-186], 0, Nan, &no).unwrap(), &[-37801.5 * 5.7e-186 / 2.], 1e-15);
    near(&a.eval(&[1.], 0, Extrapolate, &no).unwrap(), &[37801.5 / 5.7e-186 / 2.], 1e-15);
    // subnormal coefficients under a long step: scaled first
    let u = f64::from_bits(1);
    let a = of(1e300, &[0., u]).antiderivative(&no).unwrap();
    near(&[a.eval(&[1e300], 0, Nan, &no).unwrap()[0] / (u * 1e300)], &[1.], 1e-15);

    // given slopes: 1e-20 over a step of 1e-310
    let h = |d: f64, h: f64| Pp::hermite(&Samples::new(&[0., h], &[0., 0.], 1, XOrder::Strict, &no).unwrap(), &[d, d], &no);
    assert_eq!(h(1e-20, 1e-310).unwrap_err(), Error::Overflow(0, 0));
    // beside a step in y the same slope is far below the rounding: no reason to refuse
    let s = Samples::new(&[0., 1e-310], &[0., 1.], 1, XOrder::Strict, &no).unwrap();
    assert_eq!(Pp::hermite(&s, &[1e-20, 1e-20], &no).unwrap().eval(&[1e-310], 0, Nan, &no).unwrap(), [1.]);
    assert_eq!(h(1e-20, 1e-280).unwrap().eval(&[0.], 1, Nan, &no).unwrap(), [1e-20]);

    // a derivative over long steps: y'' = 2e-320 would keep 4 digits, and matters far outside
    let p = Pp::from_coefs(&[0., 2f64.powi(600)], &[2f64.powi(-1020) / 3., 2f64.powi(-600), 0.], 2, 1, &no);
    assert_eq!(p.unwrap().derivative(1, &no).map(|p| p.coefs()).unwrap(), [2. * (2f64.powi(-1020) / 3.), 2f64.powi(-600)]);
    let s = Samples::new(&[0., 1e100, 2e100, 4e100], &[0., 1e-215, 3e-215, 4e-215], 1, XOrder::Strict, &no).unwrap();
    let p = Pp::interpolate(&s, &Slopes::Pchip, NanY::Error, &no).unwrap();
    assert!(matches!(p.derivative(1, &no), Err(Error::Overflow(0, _))));
    let (v, w) = (p.eval(&[-1e200], 1, Extrapolate, &no).unwrap()[0], p.eval(&[-1e200], 0, Extrapolate, &no).unwrap()[0]);
    assert!((v * -1e200 / w - 3.).abs() < 1e-9, "{v} {w}"); // (x^3 dominates)
}

/// The higher derivatives at the end knots, and of a parabola (found in a review of itp.gridded-nd). Fails on f4b37c0db39860bf.
#[test]
fn derivatives_at_the_end_knots() {
    // three points: a parabola, third derivative 0 everywhere
    for (x, y) in [
        ([1e6, 1000000.3, 1000001.3], [4.542498731890893e-15, -785813810022388.9, 1.672858331862459e17]),
        ([1e6, 1000001., 1000001.0000000065], [-0.999999980442226, 0., 2.7707318804365155e-25]),
        ([1e6, 1000001., 1000002.], [0.11614079211402517, 0.9187868810156159, 0.6067345376393984]),
    ] {
        let s = Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap();
        let p = Pp::interpolate(&s, &Slopes::Spline, NanY::Error, &no).unwrap();
        let q = [x[0], 0.5 * (x[0] + x[1]), x[1], 0.5 * (x[1] + x[2]), x[2], x[2] + 1.];
        assert_eq!(p.eval(&q, 3, Extrapolate, &no).unwrap(), [0.; 6], "{x:?}");
        assert_eq!(p.derivative(3, &no).unwrap().eval(&q, 0, Extrapolate, &no).unwrap(), [0.; 6], "{x:?}");
    }
    // y = x^3 with a short step at the end, and mirrored: the derivatives 6x and 6 (0, 1, .., 4 and the short step are exact)
    let e = 2f64.powi(-33);
    let x = [0., 1., 2., 3., 4., 4. + e];
    let y = x.map(|t: f64| t * t * t);
    for sign in [1., -1.] {
        let (mut a, mut b) = (x.map(|t| sign * t), y.map(|t| sign * t));
        if sign < 0. {
            a.reverse();
            b.reverse();
        }
        let p = Pp::interpolate(&Samples::new(&a, &b, 1, XOrder::Strict, &no).unwrap(), &Slopes::Spline, NanY::Error, &no).unwrap();
        // (y at the end is rounded: 2^-54 64 / e moves the slope there, not c2 and c3 of the long piece by more than this)
        let q = [sign * (4. + e)];
        for (nu, want) in [(1, 3. * q[0] * q[0]), (2, 6. * q[0]), (3, 6.)] {
            for v in [p.eval(&q, nu, Extrapolate, &no).unwrap()[0], p.derivative(nu, &no).unwrap().eval(&q, 0, Extrapolate, &no).unwrap()[0]] {
                assert!((v - want).abs() < 1e-4, "{nu} {sign}: {v} {want}");
            }
            // the same as a hair outside
            let v = p.eval(&[q[0] * (1. + 2f64.powi(-52))], nu, Extrapolate, &no).unwrap()[0];
            assert!((v - p.eval(&q, nu, Extrapolate, &no).unwrap()[0]).abs() < 1e-10, "{nu} {sign}: {v}");
        }
    }
}

/// A root at a knot is given once; roots that only lie close to one are all kept (found in a review). Fails on a202878bdd68a307.
#[test]
fn one_root_at_a_knot() {
    let p = |x: &[f64], y: &[f64], r: Slopes| Pp::interpolate(&Samples::new(x, y, 1, XOrder::Strict, &no).unwrap(), &r, NanY::Error, &no).unwrap();
    // (the end slope is 3 m, so the piece beside the knot is 1 - t^3 exactly)
    for (x, y) in [([20., 23., 33.], [-5., 1., 0.]), ([11., 16., 54.], [19., 19.9, 18.3])] {
        for sign in [1., -1.] {
            assert_eq!(p(&x, &y.map(|v| sign * v), Slopes::Pchip).roots(0, sign * y[1], false, true, &no).unwrap(), [Root::Point(x[1])]);
            // the mirror image: the root is at the end of a piece
            let (a, b) = ([-x[2], -x[1], -x[0]], [sign * y[2], sign * y[1], sign * y[0]]);
            assert_eq!(p(&a, &b, Slopes::Pchip).roots(0, b[1], false, true, &no).unwrap(), [Root::Point(a[1])]);
        }
        // the critical points: the slope is 0 at the knot, and nowhere near it otherwise
        let d = p(&x, &y, Slopes::Pchip).derivative(1, &no).unwrap().roots(0, 0., false, false, &no).unwrap();
        assert_eq!(d, [Root::Point(x[1])], "{x:?}");
    }
    // two roots a few units in the last place on either side of a knot: x^2 = 2^-98 beside the knot 1
    let e = 2f64.powi(-49);
    let c = Pp::from_coefs(&[0., 1., 2.], &[1., -2., 1. - e * e, 1., 0., -e * e], 2, 1, &no).unwrap();
    let r = c.roots(0, 0., false, false, &no).unwrap();
    assert!(r.len() == 2 && matches!(r[0], Root::Point(v) | Root::Touch(v) if v < 1. && v > 1. - 1e-7) && r[1] == Root::Point(1. + e), "{r:?}");
    // the same with straight lines, which decide it exactly: |x-1| - e
    let c = Pp::from_coefs(&[0., 1., 2.], &[-1., 1. - e, 1., -e], 1, 1, &no).unwrap();
    assert_eq!(c.roots(0, 0., false, false, &no).unwrap(), [Root::Point(1. - e), Root::Point(1. + e)]);
    // by a rule: the values -tiny between 1 and 1 cross 0 on either side of the knot
    let r = p(&[0., 1., 2.], &[1., -4. * e, 1.], Slopes::Spline).roots(0, 0., false, false, &no).unwrap();
    assert!(r.len() == 2 && matches!((r[0], r[1]), (Root::Point(a), Root::Point(b)) if a < 1. && b > 1.), "{r:?}");
    // a root at the knot and another one 2^-49 beside it, both in the given coefficients: s (s - e)
    let c = Pp::from_coefs(&[0., 1., 2.], &[0., -1., 1., 1., -e, 0.], 2, 1, &no).unwrap();
    assert_eq!(c.roots(0, 0., false, false, &no).unwrap(), [Root::Point(1.), Root::Point(1. + e)]);
    // and by a rule, 5e-7 beside it on both sides: far enough to be told from rounding errors
    let s = Samples::new(&[0., 1., 2.], &[-1., 0., 1.], 1, XOrder::Strict, &no).unwrap();
    let c = Pp::hermite(&s, &[1., -1e-6, 1.], &no).unwrap();
    let r = c.roots(0, 0., false, false, &no).unwrap();
    assert!(matches!(r[..], [Root::Point(a), Root::Point(1.), Root::Point(b)] if (1. - a - 5e-7).abs() < 1e-9 && (b - 1. - 5e-7).abs() < 1e-9), "{r:?}");
}

/// Signs that differ mean a crossing, whatever the critical values are (found in a review). Fails on a202878bdd68a307.
#[test]
fn a_change_of_sign_is_a_crossing() {
    for (c, up) in [(0.4, 0.), (0.3, 0.), (0.7, 2.), (1.6, -1.)] {
        for h in [1., 0.5, 0.2] {
            for sign in [1., -1.] {
                let x = [0., h, 2. * h, 3. * h];
                let y = x.map(|x| sign * ((x - c * h) * (x - c * h) * (x - c * h)) + up);
                let p = Pp::interpolate(&Samples::new(&x, &y, 1, XOrder::Strict, &no).unwrap(), &Slopes::Spline, NanY::Error, &no).unwrap();
                let r = p.roots(0, up, true, false, &no).unwrap();
                assert!(matches!(r[..], [Root::Point(v)] if (v - c * h).abs() < 1e-4 * h), "{c} {h} {sign}: {r:?}");
            }
        }
    }
    // a double root stays one, before a crossing as well: (s - 1/4)^2 (s - 3/4)
    let p = Pp::from_coefs(&[0., 1.], &[1., -1.25, 0.4375, -0.046875], 3, 1, &no).unwrap();
    let r = p.roots(0, 0., false, false, &no).unwrap();
    assert!(matches!(r[..], [Root::Touch(a), Root::Point(b)] if (a - 0.25).abs() < 1e-7 && b == 0.75), "{r:?}");
}

/// The three limits whose change no test noticed (found in a review).
#[test]
fn limits_matter() {
    // 58 points decide an end of a spline: two huge values 24 and 25 steps inside whose effects at the end cancel; exact arithmetic at -10 and -1
    let x: Vec<f64> = (0..70).map(|i| i as f64).collect();
    let mut y = vec![0.; 70];
    (y[24], y[25]) = (2f64.powi(60), 2f64.powi(60) * (2. + 3f64.sqrt()));
    let v = i1(&x, &y, &[-10., -1.], Method::Spline, None);
    near(&[v[0] / 1.7191144958850496e-8, v[1] / 7.814156799477499e-11], &[1., 1.], 2e-15);
    // 2^-96: what is 2^-88 of its terms is no rounding error. y = x, but 2^-88 at 0: at -2^60 the cubic is 2^92/6 (1 + ..)
    let v = i1(&[0., 1., 2., 3.], &[2f64.powi(-88), 1., 2., 3.], &[-2f64.powi(60)], Method::Spline, None)[0];
    near(&[v / (2f64.powi(92) / 6. - 2f64.powi(60))], &[1.], 1e-15);
    // more than 2^50 periods: the length of the whole ones comes from b - a, not from their rounded number
    let p = Pp::interpolate(&Samples::new(&[0., 1., 3.], &[1., 1., 1.], 1, XOrder::Strict, &no).unwrap(), &Slopes::Pchip, NanY::Error, &no).unwrap();
    for k in 1..200 {
        let b = 2f64.powi(53) * (1. + k as f64 / 128.);
        assert_eq!(p.integrate(0., b, Periodic, &no).unwrap(), [b]);
    }
}

/// Secants that agree beyond 2^-106, under steps that differ by up to 2^194: the last digits of a quotient of pairs count. With the plain quotient of `dd.rs` d_0 of the first
/// is -7e25. (The numbers are from exact arithmetic.)
#[test]
fn secants_of_nice_data() {
    let d = |x: &[f64], y: &[f64]| slopes(&Samples::new(x, y, 1, XOrder::Strict, &no).unwrap(), &Slopes::Spline, &no).unwrap();
    near(&d(&[-2.701907294971042e85, 0., 1., 9.498266523760465e27], &[0., 0., 2., 1.899653304752093e28]), &[-4., 2., 2., 2.], 1e-15);
    let v = d(&[-3.1701537922522735e19, 0., 1., 1.9561840865885649e77], &[-3.1701537922522735e19, 1., 2., -1.9561840865885649e77]);
    near(&[v[0], v[1], v[2], v[3] / 1.9464760244663478e38], &[1.; 4], 1e-15);
}
