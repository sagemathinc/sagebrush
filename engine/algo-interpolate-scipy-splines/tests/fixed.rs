//! Every public function and every output field against fixed numbers: REF_* are 50-digit values of check/reference.py, rounded;
//! SCIPY_* (knots chosen automatically, fp, status) are answers of SciPy 1.18.1. Written by check/make_values.py.

mod values;

use splines::*;
use values::*;

fn on(_: ()) -> impl FnMut() -> bool {
    || false
}

macro_rules! go {
    () => {
        &mut on(())
    };
}

#[track_caller]
fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len(), "lengths");
    let scale = want.iter().filter(|v| !v.is_nan()).fold(1e-3, |m: f64, v| m.max(v.abs()));
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert_eq!(g.is_nan(), w.is_nan(), "entry {i}: {g} {w}");
        assert!(g.is_nan() || (g - w).abs() <= tol * scale, "entry {i}: {g:e}, not {w:e}");
    }
}

fn cubic() -> BSpline {
    BSpline::new(IN_T, IN_C, 3, 2).unwrap()
}

#[test]
fn eval() {
    let s = cubic();
    assert_eq!((s.degree(), s.dim(), s.count(), s.interval()), (3, 2, 8, (0.0, 4.0)));
    assert_eq!((s.knots(), s.coefficients()), (IN_T, IN_C));
    let inside = |i: usize| (0.0..=4.0).contains(&IN_P[i / 2]);
    for (nu, want) in [REF_EVAL_0, REF_EVAL_1, REF_EVAL_2, REF_EVAL_3].into_iter().enumerate() {
        near(&s.eval(IN_P, nu, Beyond::Extrapolate, go!()).unwrap(), want, 1e-13);
        let only = |v: f64| want.iter().enumerate().map(|(i, &w)| if inside(i) { w } else { v }).collect::<Vec<_>>();
        let at = |b| s.eval(IN_P, nu, b, go!()).unwrap();
        near(&at(Beyond::Zero), &only(0.0), 1e-13);
        near(&at(Beyond::Nan), &only(f64::NAN), 1e-13);
        if nu > 0 {
            near(&at(Beyond::Boundary), want, 1e-13);
        }
    }
    assert_eq!(s.eval(IN_P, 4, Beyond::Extrapolate, go!()).unwrap(), [0.0; 18]);
    let ends = s.eval(IN_P, 0, Beyond::Boundary, go!()).unwrap();
    near(&ends[..2], &IN_C[..2], 1e-15);
    near(&ends[14..], &[-0.25, 0.5, -0.25, 0.5], 1e-15);
    near(&s.eval(IN_P, 0, Beyond::Periodic, go!()).unwrap(), REF_PERIODIC, 1e-13);
    near(&s.eval(IN_P, 1, Beyond::Periodic, go!()).unwrap(), REF_PERIODIC_1, 1e-13);
    assert_eq!(s.eval(IN_P, 0, Beyond::Raise, go!()), Err(Error::Outside(0)));
    near(&s.eval(&IN_P[1..7], 0, Beyond::Raise, go!()).unwrap(), &REF_EVAL_0[2..14], 1e-13);
    near(&s.derivatives(1.75).unwrap(), REF_DERIVATIVES, 1e-13);
    let q = BSpline::new(IN_T2, IN_C2, 2, 1).unwrap();
    near(&q.eval(&[-0.2, 0.3, 0.7, 1.9, 2.1], 0, Beyond::Extrapolate, go!()).unwrap(), REF_EVAL2, 1e-14);
}

#[test]
fn calculus() {
    let s = cubic();
    let d = s.derivative(1).unwrap();
    assert_eq!((d.degree(), d.dim(), d.knots()), (2, 2, &IN_T[1..11]));
    near(d.coefficients(), REF_DERIVATIVE_1, 1e-14);
    let a = s.antiderivative(1, go!()).unwrap();
    assert_eq!((a.degree(), a.knots().len(), a.knots()[4], a.knots()[5]), (4, 14, 0.0, 1.0));
    near(a.coefficients(), REF_ANTI_1, 1e-14);
    near(s.antiderivative(2, go!()).unwrap().coefficients(), REF_ANTI_2, 1e-14);
    // the double knot leaves one continuous derivative, so the third derivative isn't a spline
    assert_eq!(s.derivative(3).unwrap_err(), Error::NotDifferentiable);
    near(&s.integrate(-0.5, 2.75, Extent::Zero, go!()).unwrap(), REF_INT_ZERO, 1e-14);
    near(&s.integrate(4.75, -0.5, Extent::Extrapolate, go!()).unwrap(), REF_INT_EXTRA, 1e-13);
    near(&s.integrate(-1.0, 9.5, Extent::Periodic, go!()).unwrap(), REF_INT_PERIODIC, 1e-13);
    let back: Vec<f64> = REF_INT_PERIODIC.iter().map(|v| -v).collect();
    near(&s.integrate(9.5, -1.0, Extent::Periodic, go!()).unwrap(), &back, 1e-13);
    assert_eq!(s.integrate(5.0, 7.0, Extent::Zero, go!()).unwrap(), [0.0, 0.0]);
    let q = BSpline::new(IN_T2, IN_C2, 2, 1).unwrap();
    near(&q.integrate(0.1, 1.8, Extent::Zero, go!()).unwrap(), &REF_INT2[..1], 1e-14);
    near(&q.integrate(-1.0, 3.0, Extent::Extrapolate, go!()).unwrap(), &REF_INT2[1..], 1e-14);
}

#[test]
fn pieces_and_roots() {
    let p = PPoly::from_spline(&BSpline::new(IN_T2, IN_C2, 2, 1).unwrap(), go!()).unwrap();
    assert_eq!((p.breakpoints(), p.degree(), p.dim()), (IN_T2, 2, 1));
    near(p.coefficients(), REF_PIECES, 1e-13);
    let p = PPoly::new(IN_PC, IN_PX, 2, 1).unwrap();
    let at = |x, nu, e| p.eval(&[x], nu, e, go!()).unwrap()[0];
    near(&[at(-0.5, 0, true), at(2.5, 0, true), at(4.75, 0, true), at(-0.5, 1, true), at(4.75, 1, true)], REF_PPEVAL, 1e-15);
    assert!(at(-0.5, 0, false).is_nan() && at(4.75, 0, false).is_nan() && at(4.5, 0, false).is_finite());
    for (y, jumps, beyond, want) in [
        (0.0, false, false, REF_SOLVE_0_00),
        (0.0, false, true, REF_SOLVE_0_01),
        (0.0, true, false, REF_SOLVE_0_10),
        (0.0, true, true, REF_SOLVE_0_11),
        (0.25, false, false, REF_SOLVE_Y_00),
        (0.25, false, true, REF_SOLVE_Y_01),
        (0.25, true, false, REF_SOLVE_Y_10),
        (0.25, true, true, REF_SOLVE_Y_11),
    ] {
        near(&p.solve(y, jumps, beyond, go!()).unwrap()[0], want, 1e-14);
    }
    near(&p.roots(true, true, go!()).unwrap()[0], REF_SOLVE_0_11, 1e-14);
    // touching zeros, a zero at a breakpoint, both ends
    let square = PPoly::new(&[1.0, 1.0, -2.0, 0.0, 1.0, 0.0], &[0.0, 1.0, 2.0], 2, 1).unwrap();
    near(&square.roots(true, false, go!()).unwrap()[0], &[1.0], 1e-15);
    // the same upside down: now it jumps from + to -
    let minus: Vec<f64> = IN_PC.iter().map(|v| -v).collect();
    near(&PPoly::new(&minus, IN_PX, 2, 1).unwrap().roots(true, true, go!()).unwrap()[0], REF_SOLVE_0_11, 1e-14);
    // (x - r)^2: the value at the minimum is only rounding, and there is one zero, not none or two
    for i in 1..60 {
        let r = i as f64 / 61.0;
        let touch = PPoly::new(&[1.0, -2.0 * r, r * r], &[0.0, 1.0], 2, 1).unwrap();
        near(&touch.roots(true, false, go!()).unwrap()[0], &[r], 1e-7);
        // (x - r)^2 (x + 1)
        let touch = PPoly::new(&[1.0, 1.0 - 2.0 * r, r * r - 2.0 * r, r * r], &[0.0, 1.0], 3, 1).unwrap();
        near(&touch.roots(true, false, go!()).unwrap()[0], &[r], 1e-7);
    }
    let first: Vec<f64> = IN_C.iter().step_by(2).copied().collect();
    near(&BSpline::new(IN_T, &first, 3, 1).unwrap().sproot(go!()).unwrap(), REF_SPROOT, 1e-14);
    // a rounding error in the first coefficient: no zero at the left end for `sproot`, one for `solve` (SPEC.md, section 6). At the end
    // the function is -1e-18 + 3 u (-1 + ..), so no sign changes there
    let end = |c0: f64| BSpline::new(&[0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0], &[c0, -1.0, -1.0, -1.0], 3, 1).unwrap();
    assert_eq!(end(0.0).sproot(go!()).unwrap(), [0.0]);
    assert_eq!(end(-1e-18).sproot(go!()).unwrap(), []);
    near(&PPoly::from_spline(&BSpline::new(IN_T, &first, 3, 1).unwrap(), go!()).unwrap().roots(false, false, go!()).unwrap()[0], REF_SPROOT, 1e-14);
}

#[test]
fn interpolation() {
    let f = |k, t, b: Boundary| make_interp_spline(IN_X, IN_Y, 2, k, t, &b, go!()).unwrap();
    let s = f(3, None, Boundary::NotAKnot);
    assert_eq!(s.knots(), [0.0, 0.0, 0.0, 0.0, 1.25, 2.0, 2.6, 4.5, 4.5, 4.5, 4.5]);
    near(s.coefficients(), REF_NAK3, 1e-13);
    let s = f(2, None, Boundary::NotAKnot);
    near(s.knots(), REF_NAK2_T, 1e-15);
    near(s.coefficients(), REF_NAK2, 1e-13);
    near(f(3, None, Boundary::Natural).coefficients(), REF_NATURAL, 1e-13);
    near(f(3, None, Boundary::Clamped).coefficients(), REF_CLAMPED, 1e-13);
    let s = f(5, None, Boundary::Derivatives(vec![(1, vec![0.5, -1.0]), (2, vec![2.0, 0.25])], vec![(1, vec![-0.75, 1.0]), (3, vec![1.5, -2.0])]));
    assert_eq!((s.degree(), s.knots().len()), (5, 17));
    near(s.coefficients(), REF_ENDS5, 1e-12);
    let s = f(3, None, Boundary::Periodic);
    near(s.knots(), REF_PER3_T, 1e-15);
    near(s.coefficients(), REF_PER3, 1e-13);
    let s = f(2, None, Boundary::Periodic);
    near(s.knots(), SCIPY_PER2_T, 1e-15);
    near(s.coefficients(), REF_PER2, 1e-13);
    near(&periodic_knots(IN_X, 3).unwrap(), REF_PER3_T, 1e-15);
    near(&periodic_knots(IN_X, 2).unwrap(), SCIPY_PER2_T, 1e-15);
    near(f(3, Some(IN_OWN_T), Boundary::NotAKnot).coefficients(), REF_OWN, 1e-13);
    // degree 0 and 1 give the data, degree 1 up to one unit in the last place
    assert_eq!(f(1, None, Boundary::NotAKnot).coefficients(), IN_Y);
    let x: Vec<f64> = IN_LX.iter().map(|x| x / 3.0).collect();
    let line = make_interp_spline(&x, IN_LY, 1, 1, None, &Boundary::NotAKnot, go!()).unwrap();
    assert!(line.coefficients().iter().zip(IN_LY).all(|(c, y)| (c - y).abs() <= f64::EPSILON * y.abs()));
    assert_eq!(f(0, None, Boundary::NotAKnot).coefficients(), IN_Y);
}

#[test]
fn many_derivatives_at_one_end() {
    let list = |v: &[f64], dim: usize| v.chunks(dim).enumerate().map(|(i, v)| (i + 1, v.to_vec())).collect::<Vec<_>>();
    let s = make_interp_spline(IN_ENDS_X, IN_ENDS_Y, 1, 5, None, &Boundary::Derivatives(list(&IN_ENDS_L[..4], 1), vec![]), go!()).unwrap();
    near(s.coefficients(), REF_ENDS, 1e-11);
    let y: Vec<f64> = IN_ENDS_Y.iter().zip(IN_ENDS_Y.iter().rev()).flat_map(|(a, b)| [*a, *b]).collect();
    let s = make_interp_spline(IN_ENDS_X, &y, 2, 6, None, &Boundary::Derivatives(list(&IN_ENDS_L[..2], 2), list(IN_ENDS_R, 2)), go!()).unwrap();
    near(s.coefficients(), REF_ENDS_2, 1e-11);
    // no conditions at all: the knots of NotAKnot
    let plain = |b| make_interp_spline(IN_ENDS_X, IN_ENDS_Y, 1, 3, None, &b, go!()).unwrap();
    let (a, b) = (plain(Boundary::Derivatives(vec![], vec![])), plain(Boundary::NotAKnot));
    assert_eq!((a.knots(), a.coefficients()), (b.knots(), b.coefficients()));
}

#[test]
fn least_squares() {
    let y: Vec<f64> = IN_V.iter().zip(IN_V2).flat_map(|(a, b)| [*a, *b]).collect();
    let s = make_lsq_spline(IN_U, &y, 2, IN_LSQ_T, 2, Some(IN_W), go!()).unwrap();
    assert_eq!((s.knots(), s.degree(), s.dim()), (IN_LSQ_T, 2, 2));
    near(s.coefficients(), REF_LSQ, 1e-13);
    near(make_lsq_spline(IN_U, IN_V, 1, IN_LSQ_T, 2, None, go!()).unwrap().coefficients(), REF_LSQ_PLAIN, 1e-13);
}

#[test]
fn smoothing_spline() {
    let f = |w, l| make_smoothing_spline(IN_U, IN_V, 1, w, l, go!()).unwrap();
    // 0.001: the band system; 0.5 and 20: the orthogonal method
    for (w, lam, c, score) in
        [(Some(IN_W), 0.001, REF_SMOOTH_SMALL, REF_SCORE_SMALL), (Some(IN_W), 20.0, REF_SMOOTH_LARGE, REF_SCORE_LARGE), (None, 0.5, REF_SMOOTH_PLAIN, REF_SCORE_PLAIN)]
    {
        let s = f(w, Lambda::Value(lam));
        near(s.spline.coefficients(), c, 1e-13);
        near(&s.score, score, 1e-12);
        near(&[gcv_score(IN_U, IN_V, w, lam, go!()).unwrap()], score, 1e-12);
        assert_eq!(s.lambda, [lam]);
        assert_eq!((s.spline.knots().len(), s.spline.knots()[3], s.spline.knots()[4]), (20, IN_U[0], IN_U[1]));
    }
    for (l, tol) in [(Lambda::Gcv, 1e-6), (Lambda::GcvBounded, 2e-4)] {
        let s = f(Some(IN_W), l);
        near(&s.lambda, &REF_GCV[..1], tol);
        near(&s.score, &REF_GCV[1..], 1e-7);
        near(s.spline.coefficients(), REF_GCV_C, tol);
    }
    // the score has another minimum, 2 % higher, at lambda = 0
    let s = make_smoothing_spline(&IN_TWO[..6], &IN_TWO[6..], 1, None, Lambda::Gcv, go!()).unwrap();
    near(&s.lambda, &REF_TWO[..1], 1e-6);
    near(&s.score, &REF_TWO[1..], 1e-12);
    // the lowest value on the grid of the search lies beside the higher of two minima
    let s = make_smoothing_spline(IN_VALLEY_X, IN_VALLEY_Y, 1, None, Lambda::Gcv, go!()).unwrap();
    near(&s.lambda, &REF_VALLEY[..1], 1e-6);
    near(&s.score, &REF_VALLEY[1..], 1e-12);
    // the score falls up to the end of [0, n]: the bounded search ends there
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let y: Vec<f64> = (0..8).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let s = make_smoothing_spline(&x, &y, 1, None, Lambda::GcvBounded, go!()).unwrap();
    near(&s.lambda, &[8.0], 1e-5);
    near(&s.score, REF_END, 1e-5);
    near(s.spline.coefficients(), REF_END_C, 1e-5);
    // gaps from 1 to 1e5: the fitted values are known, by both methods; wider ones in behaviour.rs
    for (lam, want, score) in [(1e4, REF_WIDE_A, REF_WIDE_A_SCORE), (1e10, REF_WIDE_B, REF_WIDE_B_SCORE)] {
        let s = make_smoothing_spline(IN_WIDE, IN_WIDE_Y, 1, None, Lambda::Value(lam), go!()).unwrap();
        near(&s.spline.eval(IN_WIDE, 0, Beyond::Raise, go!()).unwrap(), want, 1e-9);
        near(&s.score, score, 1e-10);
    }
    // lambda = 0 interpolates; every component has its own parameter
    near(f(None, Lambda::Value(0.0)).spline.eval(IN_U, 0, Beyond::Raise, go!()).unwrap().as_slice(), IN_V, 1e-13);
    let y: Vec<f64> = IN_V.iter().zip(IN_V2).flat_map(|(a, b)| [*b, *a]).collect();
    let s = make_smoothing_spline(IN_U, &y, 2, Some(IN_W), Lambda::Gcv, go!()).unwrap();
    near(&s.lambda[1..], &REF_GCV[..1], 1e-6);
    assert!(s.lambda[0] != s.lambda[1]);
    let second: Vec<f64> = s.spline.coefficients().chunks(2).map(|c| c[1]).collect();
    near(&second, REF_GCV_C, 1e-6);
    let alone = make_smoothing_spline(IN_U, IN_V2, 1, Some(IN_W), Lambda::Gcv, go!()).unwrap();
    assert!(s.spline.coefficients().chunks(2).zip(alone.spline.coefficients()).all(|(c, a)| c[0] == *a));
}

#[track_caller]
fn same(f: Result<Fit, Error>, t: &[f64], numbers: &[f64], c: &[f64], status: Status) -> Fit {
    let f = f.unwrap();
    assert_eq!((f.status, f.status.code() as f64), (status, numbers[1]));
    near(f.spline.knots(), t, 1e-14);
    near(&[f.fp], &numbers[..1], 1e-10);
    near(f.spline.coefficients(), c, 1e-10);
    f
}

#[test]
fn curves() {
    let o = FitOptions { weights: Some(IN_W), smoothing: Some(0.6), ..Default::default() };
    let rep = |o: &FitOptions| splrep(IN_U, IN_V, o, go!());
    let f = same(rep(&o), SCIPY_REP_T, SCIPY_REP, REF_REP, Status::Fitted);
    assert_eq!((f.sites.as_slice(), f.spline.degree()), (IN_U, 3));
    same(rep(&FitOptions { smoothing: Some(0.25), degree: Some(2), ..o }), SCIPY_REP2_T, SCIPY_REP2, REF_REP2, Status::Fitted);
    same(rep(&FitOptions { smoothing: Some(0.3), degree: Some(5), weights: None, ..o }), SCIPY_REP5_T, SCIPY_REP5, REF_REP5, Status::Fitted);
    let twice: Vec<f64> = IN_W.iter().map(|w| 2.0 * w).collect();
    same(rep(&FitOptions { weights: Some(&twice), ..Default::default() }), SCIPY_REP_DEFAULT_T, SCIPY_REP_DEFAULT, REF_REP_DEFAULT, Status::Fitted);
    same(rep(&FitOptions { bounds: Some((-0.5, 4.5)), ..o }), SCIPY_REP_BOUNDS_T, SCIPY_REP_BOUNDS, REF_REP_BOUNDS, Status::Fitted);
    same(rep(&FitOptions { smoothing: Some(0.01), max_knots: Some(11), ..o }), SCIPY_REP_NEST_T, SCIPY_REP_NEST, REF_REP_NEST, Status::KnotLimit);
    same(rep(&FitOptions { smoothing: Some(60.0), ..o }), SCIPY_REP_POLY_T, SCIPY_REP_POLY, REF_REP_POLY, Status::Polynomial);
    // from the knots of a coarser fit: another path, the same criterion
    let g = rep(&FitOptions { smoothing: Some(2.0), ..o }).unwrap().refit_splrep(IN_U, IN_V, &o, go!()).unwrap();
    assert!(g.status == Status::Fitted && (g.fp - 0.6).abs() <= 0.0006);
    // the same on data where a fresh fit has other knots
    let o = FitOptions { degree: Some(SCIPY_ON[0] as usize), smoothing: Some(SCIPY_ON[1]), ..Default::default() };
    let g = splrep(IN_LX, IN_LY, &o, go!()).unwrap().refit_splrep(IN_LX, IN_LY, &FitOptions { smoothing: Some(SCIPY_ON[2]), ..o }, go!());
    same(g, SCIPY_ON_T, &[SCIPY_ON[3], 0.0], REF_ON, Status::Fitted);
    // no weights and no s: interpolation
    let f = rep(&FitOptions::default()).unwrap();
    assert_eq!((f.status, f.fp < 1e-25, f.spline.count()), (Status::Interpolating, true, 14));
    near(&f.spline.eval(IN_U, 0, Beyond::Raise, go!()).unwrap(), IN_V, 1e-13);
}

#[test]
fn periodic_curves() {
    let mut y = IN_V.to_vec();
    // the last ordinate counts as the first
    y[13] = 77.0;
    let o = FitOptions { weights: Some(IN_W), smoothing: Some(0.8), periodic: true, ..Default::default() };
    let rep = |o: &FitOptions| splrep(IN_U, &y, o, go!());
    same(rep(&o), SCIPY_REP_PER_T, SCIPY_REP_PER, REF_REP_PER, Status::Fitted);
    same(rep(&FitOptions { smoothing: Some(1e3), ..o }), SCIPY_REP_PER_CONST_T, SCIPY_REP_PER_CONST, REF_REP_PER_CONST, Status::Polynomial);
    let f = rep(&FitOptions { knots: Some(&[1.1, 2.3]), ..o });
    same(f, REF_PER_KNOTS_T, &[REF_PER_KNOTS_FP[0], 0.0], REF_PER_KNOTS, Status::Fitted);
}

#[test]
fn univariate_family() {
    let o = FitOptions { weights: Some(IN_W), ..Default::default() };
    let heavy: Vec<f64> = IN_W.iter().map(|w| 3.0 * w).collect();
    same(univariate(IN_U, IN_V, &FitOptions { weights: Some(&heavy), ..o }, go!()), SCIPY_UNI_T, SCIPY_UNI, REF_UNI, Status::Fitted);
    same(univariate(IN_U, IN_V, &FitOptions { smoothing: Some(0.02), ..o }, go!()), SCIPY_UNI_MORE_T, SCIPY_UNI_MORE, REF_UNI_MORE, Status::Fitted);
    let f = interpolated_univariate(IN_U, IN_V, &o, go!()).unwrap();
    assert_eq!((f.status, f.fp < 1e-25), (Status::Interpolating, true));
    near(&f.spline.eval(IN_U, 0, Beyond::Raise, go!()).unwrap(), IN_V, 1e-13);
    let f = lsq_univariate(IN_U, IN_V, &[1.1, 2.3], &o, go!()).unwrap();
    assert_eq!((f.status, f.spline.knots()[4], f.spline.knots()[5], f.spline.count()), (Status::Fitted, 1.1, 2.3, 6));
    near(f.spline.coefficients(), REF_LSQUNI, 1e-13);
    near(&[f.fp], REF_LSQUNI_FP, 1e-13);
    // another degree and interval
    let o = FitOptions { degree: Some(2), bounds: Some((-0.5, 4.5)), ..o };
    same(univariate(IN_U, IN_V, &FitOptions { smoothing: Some(0.6), ..o }, go!()), SCIPY_UNI_BOX_T, SCIPY_UNI_BOX, REF_UNI_BOX, Status::Fitted);
    let f = lsq_univariate(IN_U, IN_V, &[1.1, 2.3], &o, go!()).unwrap();
    assert_eq!(f.spline.knots(), [-0.5, -0.5, -0.5, 1.1, 2.3, 4.5, 4.5, 4.5]);
    near(f.spline.coefficients(), REF_LSQUNI_BOX, 1e-13);
    near(&[f.fp], REF_LSQUNI_BOX_FP, 1e-13);
    let f = interpolated_univariate(IN_U, IN_V, &o, go!()).unwrap();
    assert_eq!((f.spline.degree(), f.spline.interval(), f.fp < 1e-25), (2, (-0.5, 4.5), true));
}

#[test]
fn space_curves() {
    let rows = |a: &[f64], b: &[f64]| a.iter().zip(b).flat_map(|(a, b)| [*a, *b]).collect::<Vec<_>>();
    // SciPy's coefficients, component after component, are the columns here
    let p = rows(IN_V, IN_V2);
    let o = FitOptions { smoothing: Some(0.7), ..Default::default() };
    let f = same(splprep(&p, 2, None, &o, go!()), SCIPY_PREP_T, SCIPY_PREP, REF_PREP, Status::Fitted);
    near(&f.sites, REF_PREP_SITES, 1e-15);
    let w = FitOptions { weights: Some(IN_W), degree: Some(2), ..o };
    let f = same(splprep(&p, 2, Some(IN_U), &w, go!()), SCIPY_PREP_U_T, SCIPY_PREP_U, REF_PREP_U, Status::Fitted);
    assert_eq!((f.sites.as_slice(), f.spline.dim()), (IN_U, 2));
    let heavy: Vec<f64> = IN_W.iter().map(|w| 4.0 * w).collect();
    let d = FitOptions { weights: Some(&heavy), ..Default::default() };
    same(splprep(&p, 2, None, &d, go!()), SCIPY_PREP_DEFAULT_T, SCIPY_PREP_DEFAULT, REF_PREP_DEFAULT, Status::Fitted);
    let c = FitOptions { weights: Some(IN_W), smoothing: Some(20.0), periodic: true, ..Default::default() };
    same(splprep(&p, 2, Some(IN_U), &c, go!()), SCIPY_PREP_PER_T, SCIPY_PREP_PER, REF_PREP_PER, Status::Fitted);
    // on a closed curve the last point counts as the first, also for the chord lengths
    let (mut a, mut b) = (p.clone(), p.clone());
    a[26..].copy_from_slice(&[50.0, -70.0]);
    b.copy_within(..2, 26);
    let (a, b) = (splprep(&a, 2, None, &c, go!()).unwrap(), splprep(&b, 2, None, &c, go!()).unwrap());
    assert_eq!((&a.sites, a.spline.coefficients()), (&b.sites, b.spline.coefficients()));
    let g = splprep(&p, 2, None, &FitOptions { smoothing: Some(3.0), ..o }, go!()).unwrap().refit_splprep(&p, &o, go!()).unwrap();
    assert!(g.status == Status::Fitted && (g.fp - 0.7).abs() <= 0.0007);
    near(&g.sites, REF_PREP_SITES, 1e-15);
    // the same on data where a fresh fit has other knots
    let p = rows(IN_LX, IN_LY);
    let o = FitOptions { degree: Some(SCIPY_ON2[0] as usize), smoothing: Some(SCIPY_ON2[1]), ..Default::default() };
    let g = splprep(&p, 2, None, &o, go!()).unwrap().refit_splprep(&p, &FitOptions { smoothing: Some(SCIPY_ON2[2]), ..o }, go!());
    same(g, SCIPY_ON2_T, &[SCIPY_ON2[3], 0.0], REF_ON2, Status::Fitted);
}

#[track_caller]
fn same_grid(o: GridOptions, tx: &[f64], ty: &[f64], fp: &[f64], c: &[f64], status: Status) -> Bivariate {
    let f = rect_bivariate(IN_GX, IN_GY, IN_GZ, &o, go!()).unwrap();
    assert_eq!(f.status, status);
    near(f.spline.knots().0, tx, 1e-15);
    near(f.spline.knots().1, ty, 1e-15);
    near(&[f.fp], fp, 1e-10);
    near(f.spline.coefficients(), c, 1e-10);
    f.spline
}

#[test]
fn grids() {
    let o = |kx, ky, smoothing| GridOptions { degrees: (kx, ky), smoothing, ..Default::default() };
    let s = same_grid(o(3, 2, 0.0), SCIPY_GRID0_TX, SCIPY_GRID0_TY, SCIPY_GRID0_FP, REF_GRID0, Status::Interpolating);
    same_grid(o(2, 2, 0.15), SCIPY_GRID_TX, SCIPY_GRID_TY, SCIPY_GRID_FP, REF_GRID, Status::Fitted);
    same_grid(o(1, 2, 50.0), SCIPY_GRID_POLY_TX, SCIPY_GRID_POLY_TY, SCIPY_GRID_POLY_FP, REF_GRID_POLY, Status::Polynomial);
    let boxed = GridOptions { bounds: Some((-1.0, 3.5, -0.25, 4.0)), ..o(2, 1, 0.4) };
    same_grid(boxed, SCIPY_GRID_BOX_TX, SCIPY_GRID_BOX_TY, SCIPY_GRID_BOX_FP, REF_GRID_BOX, Status::Fitted);
    let short = rect_bivariate(IN_GX, IN_GY, IN_GZ, &GridOptions { maxit: 1, ..o(2, 2, 0.15) }, go!()).unwrap();
    assert_eq!((short.status, short.status.code()), (Status::Iterations, 3));

    // evaluation and calculus of the interpolating one
    assert_eq!(s.degrees(), (3, 2));
    for (nx, ny, want) in [(0, 0, REF_BI_00), (1, 0, REF_BI_10), (2, 1, REF_BI_21), (0, 2, REF_BI_02)] {
        near(&s.eval_grid(IN_AX, IN_AY, nx, ny, go!()).unwrap(), want, 1e-12);
        near(&s.eval_points(&IN_AX[1..], IN_AY, nx, ny, go!()).unwrap(), &[want[3], want[7], want[11]], 1e-12);
        let d = s.derivative(nx, ny).unwrap();
        assert_eq!(d.degrees(), (3 - nx, 2 - ny));
        near(&d.eval_grid(IN_AX, IN_AY, 0, 0, go!()).unwrap(), want, 1e-12);
    }
    near(&[s.integrate(-1.0, 2.25, 0.5, 9.0, go!()).unwrap()], REF_BI_INT, 1e-13);
    near(&[s.integrate(2.25, -1.0, 0.5, 9.0, go!()).unwrap()], &[-REF_BI_INT[0]], 1e-13);
    near(&[s.integrate(-1.0, 2.25, 9.0, 0.5, go!()).unwrap()], &[-REF_BI_INT[0]], 1e-13);
    let copy = Bivariate::new(s.knots().0, s.knots().1, s.coefficients(), 3, 2).unwrap();
    assert_eq!(copy.eval_grid(&[1.0], &[1.0], 0, 0, go!()), s.eval_grid(&[1.0], &[1.0], 0, 0, go!()));
}

#[test]
fn scattered() {
    let o = SurfaceOptions { weights: Some(IN_SW), ..Default::default() };
    let fit = |o: SurfaceOptions, tx: &[f64], ty: &[f64], n: &[f64], c: &[f64], status| {
        let f = bisplrep(IN_SX, IN_SY, IN_SZ, &o, go!()).unwrap();
        assert_eq!((f.status, f.code() as f64, f.rank), (status, n[1], c.len()));
        near(f.spline.knots().0, tx, 1e-13);
        near(f.spline.knots().1, ty, 1e-13);
        near(&[f.fp], &n[..1], 1e-10);
        near(f.spline.coefficients(), c, 1e-10);
        f
    };
    let main = SurfaceOptions { degrees: (2, 1), smoothing: Some(2.2), ..o };
    fit(main, SCIPY_SURF_TX, SCIPY_SURF_TY, SCIPY_SURF, REF_SURF, Status::Fitted);
    let heavy: Vec<f64> = IN_SW.iter().map(|w| 8.5 * w).collect();
    let d = SurfaceOptions { weights: Some(&heavy), degrees: (1, 2), ..o };
    fit(d, SCIPY_SURF_DEFAULT_TX, SCIPY_SURF_DEFAULT_TY, SCIPY_SURF_DEFAULT, REF_SURF_DEFAULT, Status::Fitted);
    let l = SurfaceOptions { degrees: (1, 1), smoothing: Some(0.01), max_knots: Some((5, 5)), ..o };
    fit(l, SCIPY_SURF_LIMIT_TX, SCIPY_SURF_LIMIT_TY, SCIPY_SURF_LIMIT, REF_SURF_LIMIT, Status::KnotLimit);
    let b = SurfaceOptions { degrees: (1, 1), smoothing: Some(2.5), bounds: Some((-0.5, 2.5, -1.0, 2.0)), ..o };
    fit(b, SCIPY_SURF_BOX_TX, SCIPY_SURF_BOX_TY, SCIPY_SURF_BOX, REF_SURF_BOX, Status::Fitted);
    let coarse = bisplrep(IN_SX, IN_SY, IN_SZ, &SurfaceOptions { smoothing: Some(6.0), ..main }, go!()).unwrap();
    let again = coarse.refit(IN_SX, IN_SY, IN_SZ, &main, go!()).unwrap();
    // one knot at a time: the knots of the fresh fit, so all its numbers, with less work
    assert_eq!((again.status, again.code() as f64, again.rank), (Status::Fitted, SCIPY_SURF[1], REF_SURF.len()));
    near(again.spline.knots().0, SCIPY_SURF_TX, 1e-13);
    near(again.spline.knots().1, SCIPY_SURF_TY, 1e-13);
    near(&[again.fp], &SCIPY_SURF[..1], 1e-10);
    near(again.spline.coefficients(), REF_SURF, 1e-10);
    let work = |from: Option<&Surface>| {
        let mut asked = 0;
        let mut count = || {
            asked += 1;
            false
        };
        let o = SurfaceOptions { degrees: (3, 3), smoothing: Some(1.2), ..Default::default() };
        match from {
            Some(f) => f.refit(IN_Q1, IN_Q2, IN_QZ, &o, &mut count).unwrap(),
            None => bisplrep(IN_Q1, IN_Q2, IN_QZ, &o, &mut count).unwrap(),
        };
        asked
    };
    let near_by = bisplrep(IN_Q1, IN_Q2, IN_QZ, &SurfaceOptions { degrees: (3, 3), smoothing: Some(1.25), ..Default::default() }, go!()).unwrap();
    let (fresh, on) = (work(None), work(Some(&near_by)));
    assert!(2 * on < fresh, "{on} {fresh}");
    // given knots
    let f = bisplrep(IN_SX, IN_SY, IN_SZ, &SurfaceOptions { knots: Some((&[0.9], &[0.4, 0.7])), ..main }, go!()).unwrap();
    near(f.spline.coefficients(), REF_SURF_KNOTS, 1e-12);
    near(&[f.fp], REF_SURF_KNOTS_FP, 1e-12);
    assert_eq!((f.rank, f.code()), (16, 0));
    // a strip without data: rank 8 of 10. The matrix is singular exactly, and damping leaves the solution of smallest norm
    let keep = |v: &[f64]| IN_KEEP.iter().map(|&i| v[i as usize]).collect::<Vec<_>>();
    let (x, y, z, w) = (keep(IN_SX), keep(IN_SY), keep(IN_SZ), keep(IN_SW));
    let g = SurfaceOptions { weights: Some(&w), degrees: (1, 1), knots: Some((&[0.8, 1.0, 1.2], &[])), ..o };
    let f = bisplrep(&x, &y, &z, &g, go!()).unwrap();
    assert_eq!((f.rank, f.code(), f.status), (8, -8, Status::Fitted));
    near(f.spline.coefficients(), REF_SURF_RANK, 1e-11);
    near(&[f.fp], REF_SURF_RANK_FP, 1e-12);
    // rank 9 of 12 and a residual that isn't 0
    let g = SurfaceOptions { degrees: (2, 1), knots: Some((&[0.35, 0.5, 0.65], &[])), bounds: Some((0.0, 1.0, 0.0, 1.0)), ..Default::default() };
    let f = bisplrep(IN_BX, IN_BY, IN_BZ, &g, go!()).unwrap();
    assert_eq!((f.rank, f.code()), (9, -9));
    near(f.spline.coefficients(), REF_GAP, 1e-11);
    near(&[f.fp], REF_GAP_FP, 1e-11);
    let g = SurfaceOptions { degrees: (1, 1), knots: Some((&[0.11, 0.56], &[0.17, 0.46])), ..g };
    let f = bisplrep(IN_HX, IN_HY, IN_HZ, &g, go!()).unwrap();
    assert_eq!(f.rank, 13);
    near(f.spline.coefficients(), REF_HOLES, 1e-11);
    near(&[f.fp], REF_HOLES_FP, 1e-11);
    let g = SurfaceOptions { degrees: (1, 1), knots: Some((&[0.55, 0.65, 0.95], &[0.55])), ..g };
    let f = bisplrep(&IN_SPARSE[..7], &IN_SPARSE[7..14], &IN_SPARSE[14..], &g, go!()).unwrap();
    assert_eq!(f.rank, 7);
    near(f.spline.coefficients(), REF_SPARSE, 1e-11);
    // eps decides what counts as 0: 7 pivots of 16 are at most sqrt(0.4) of the largest, some of them in the middle; and how much is damped
    let f = bisplrep(IN_SX, IN_SY, IN_SZ, &SurfaceOptions { knots: Some((&[0.9], &[0.4, 0.7])), eps: 0.4, ..main }, go!()).unwrap();
    assert_eq!((f.rank, f.code()), (9, -9));
    near(f.spline.coefficients(), REF_SURF_EPS, 1e-12);
    near(&[f.fp], REF_SURF_EPS_FP, 1e-12);
}

/// Scattered points and as many coefficients: some pivots are a little below the bound, and the coefficients are large.
#[test]
fn small_pivots_of_surfaces() {
    let steps = |n: usize| (1..=n).map(|i| (i as f64 / (n + 1) as f64 * 1000.0).round() / 1000.0).collect::<Vec<_>>();
    for (data, p, q, rank, c, fp) in [(IN_SMALL0, 3, 3, 41, REF_SMALL0, REF_SMALL0_FP), (IN_SMALL1, 2, 5, 43, REF_SMALL1, REF_SMALL1_FP)] {
        let m = data.len() / 3;
        let (tx, ty) = (steps(p), steps(q));
        let o = SurfaceOptions { degrees: (2, 3), knots: Some((&tx, &ty)), bounds: Some((0.0, 1.0, 0.0, 1.0)), ..Default::default() };
        let f = bisplrep(&data[..m], &data[m..2 * m], &data[2 * m..], &o, go!()).unwrap();
        assert_eq!((f.rank, f.code()), (rank, -(rank as i32)));
        near(&[f.fp], fp, 1e-7);
        near(f.spline.coefficients(), c, 1e-8);
    }
}

#[test]
fn choice_of_knots() {
    // SciPy's knots for more data; the numbers are k, s, periodic?, fp, status
    for (t, n) in [
        (SCIPY_LONG0_T, SCIPY_LONG0),
        (SCIPY_LONG1_T, SCIPY_LONG1),
        (SCIPY_LONG2_T, SCIPY_LONG2),
        (SCIPY_LONG3_T, SCIPY_LONG3),
        (SCIPY_LONG4_T, SCIPY_LONG4),
        (SCIPY_LONG5_T, SCIPY_LONG5),
        (SCIPY_LONG6_T, SCIPY_LONG6),
    ] {
        let m = IN_LX.len() - n[2] as usize;
        let o = FitOptions { degree: Some(n[0] as usize), smoothing: Some(n[1]), periodic: n[2] == 1.0, ..Default::default() };
        let f = splrep(&IN_LX[..m], &IN_LY[..m], &o, go!()).unwrap();
        near(f.spline.knots(), t, 1e-14);
        near(&[f.fp, f.status.code() as f64], &n[3..], 1e-9);
    }
    // here the first bound on the number of knots, m/2, is reached and suffices
    let o = FitOptions { smoothing: Some(SCIPY_LONGU[0]), ..Default::default() };
    let f = univariate(IN_LX, IN_LY, &o, go!()).unwrap();
    near(f.spline.knots(), SCIPY_LONGU_T, 1e-14);
    near(&[f.fp], &SCIPY_LONGU[1..], 1e-9);
    assert_ne!(splrep(IN_LX, IN_LY, &o, go!()).unwrap().spline.knots().len(), SCIPY_LONGU_T.len());
    for (tx, ty, n) in [
        (SCIPY_LONGG0_TX, SCIPY_LONGG0_TY, SCIPY_LONGG0),
        (SCIPY_LONGG1_TX, SCIPY_LONGG1_TY, SCIPY_LONGG1),
        (SCIPY_LONGG2_TX, SCIPY_LONGG2_TY, SCIPY_LONGG2),
    ] {
        let o = GridOptions { degrees: (n[0] as usize, n[1] as usize), smoothing: n[2], ..Default::default() };
        let f = rect_bivariate(IN_G1, IN_G2, IN_GG, &o, go!()).unwrap();
        near(f.spline.knots().0, tx, 1e-14);
        near(f.spline.knots().1, ty, 1e-14);
        near(&[f.fp], &n[3..], 1e-9);
    }
    for (tx, ty, n) in [
        (SCIPY_LONGS0_TX, SCIPY_LONGS0_TY, SCIPY_LONGS0),
        (SCIPY_LONGS1_TX, SCIPY_LONGS1_TY, SCIPY_LONGS1),
        (SCIPY_LONGS2_TX, SCIPY_LONGS2_TY, SCIPY_LONGS2),
        // stopped by the default bound on the number of knots
        (SCIPY_LONGS3_TX, SCIPY_LONGS3_TY, SCIPY_LONGS3),
    ] {
        let o = SurfaceOptions { degrees: (n[0] as usize, n[1] as usize), smoothing: Some(n[2]), ..Default::default() };
        let f = bisplrep(IN_Q1, IN_Q2, IN_QZ, &o, go!()).unwrap();
        near(f.spline.knots().0, tx, 1e-12);
        near(f.spline.knots().1, ty, 1e-12);
        near(&[f.fp, f.code() as f64], &n[3..], 1e-8);
    }
}

#[test]
fn fp_is_within_a_thousandth_of_s() {
    for i in 0..60 {
        let s = 0.4 * 1.05f64.powi(i);
        let f = splrep(IN_LX, IN_LY, &FitOptions { smoothing: Some(s), ..Default::default() }, go!()).unwrap();
        let g = rect_bivariate(IN_G1, IN_G2, IN_GG, &GridOptions { smoothing: s, ..Default::default() }, go!()).unwrap();
        let h = bisplrep(IN_Q1, IN_Q2, IN_QZ, &SurfaceOptions { smoothing: Some(4.0 * s), ..Default::default() }, go!()).unwrap();
        for (fp, s, status) in [(f.fp, s, f.status), (g.fp, s, g.status), (h.fp, 4.0 * s, h.status)] {
            assert!(status == Status::Polynomial && fp <= s || status == Status::Fitted && (fp - s).abs() <= 0.001 * s, "{fp} {s} {status:?}");
        }
    }
}

#[test]
fn degree_zero() {
    // the last datum is the value at the last site and beyond
    let s = make_interp_spline(IN_STEP_X, IN_STEP_Y, 1, 0, None, &Boundary::NotAKnot, go!()).unwrap();
    assert_eq!((s.knots(), s.coefficients()), (REF_STEP_T, IN_STEP_Y));
    assert_eq!(s.eval(IN_STEP_AT, 0, Beyond::Extrapolate, go!()).unwrap(), REF_STEP);
    assert_eq!(s.eval(IN_STEP_X, 0, Beyond::Nan, go!()).unwrap(), IN_STEP_Y);
    assert_eq!(s.eval(&[9.0], 0, Beyond::Boundary, go!()).unwrap(), [7.0]);
    assert_eq!(s.derivatives(4.0).unwrap(), [7.0]);
    // a point that needs the slow way (infinite) must not change the others
    assert_eq!(s.eval(&[f64::INFINITY, 4.0, 0.0], 0, Beyond::Extrapolate, go!()).unwrap(), [7.0, 7.0, 5.0]);
    let area = |a, b, e| s.integrate(a, b, e, go!()).unwrap()[0];
    let e = Extent::Extrapolate;
    near(&[area(1.5, 4.75, e), area(4.25, 4.75, e), area(1.5, 4.75, Extent::Zero), area(-1.0, 3.0, e)], REF_STEP_INT, 1e-15);
    let p = PPoly::from_spline(&s, go!()).unwrap();
    assert_eq!(p.coefficients(), IN_STEP_Y);
    assert_eq!(p.eval(IN_STEP_AT, 0, true, go!()).unwrap(), REF_STEP);
    let f = make_lsq_spline(&[1.0, 2.0, 3.0, 3.5, 4.0], &[5.0, 6.0, 7.0, 9.0, 2.0], 1, &[1.0, 3.0, 4.0, 4.0], 0, None, go!()).unwrap();
    near(f.coefficients(), REF_STEP_LSQ, 1e-15);
    let b = Bivariate::new(REF_STEP_T, &[0.0, 1.0], IN_STEP_Y, 0, 0).unwrap();
    assert_eq!(b.eval_points(&[3.0, 4.0, 5.0], &[0.5; 3], 0, 0, go!()).unwrap(), [6.0, 7.0, 7.0]);
}

#[test]
fn zeros_at_the_ends_of_zero_pieces() {
    let t = [0.0, 0.0, 0.0, 0.0, 1.0, 2.0, 3.0, 4.0, 4.0, 4.0, 4.0];
    for (c, want) in [(IN_ZERO0, REF_ZERO0), (IN_ZERO1, REF_ZERO1), (IN_ZERO2, REF_ZERO2)] {
        near(&BSpline::new(&t, c, 3, 1).unwrap().sproot(go!()).unwrap(), want, 1e-13);
    }
    // one B-spline, positive on (1, 5), between two stretches of zeros
    let t = [0.0, 0.0, 0.0, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 6.0, 6.0, 6.0];
    let c = [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];
    assert_eq!(BSpline::new(&t, &c, 3, 1).unwrap().sproot(go!()).unwrap(), [1.0, 5.0]);
}

#[test]
fn repeated_sites_and_weights_of_zero() {
    for (x, y, w, n, t, c, slope) in [
        // the least-squares spline on these knots isn't unique, the smoothing spline is
        (IN_ALONE_X, IN_ALONE_Y, IN_ALONE_W, IN_ALONE, REF_ALONE_T, REF_ALONE, REF_ALONE_SLOPE),
        // a site with two data becomes a knot only once
        (IN_TWICE_X, IN_TWICE_Y, IN_TWICE_W, IN_TWICE, REF_TWICE_T, REF_TWICE, REF_TWICE_SLOPE),
    ] {
        let o = FitOptions { weights: Some(w), degree: Some(n[0] as usize), smoothing: Some(n[1]), ..Default::default() };
        let f = splrep(x, y, &o, go!()).unwrap();
        assert!(f.status == Status::Fitted && (f.fp - n[1]).abs() <= 0.001 * n[1]);
        assert_eq!(f.spline.knots(), t);
        // the reference is for fp = s; to first order the coefficients change with fp by `slope`
        let want: Vec<f64> = c.iter().zip(slope).map(|(c, d)| c + d * (f.fp - n[1])).collect();
        near(f.spline.coefficients(), &want, 1e-6);
    }
    // s so close to the least-squares fp that this spline would do, if it were the only one. The coefficient of the function
    // without a site comes from the smoothing, it isn't 0
    let at = |s| {
        let o = FitOptions { weights: Some(IN_ALONE_W), degree: Some(1), smoothing: Some(s), ..Default::default() };
        splrep(IN_ALONE_X, IN_ALONE_Y, &o, go!()).unwrap()
    };
    let best = 0.27929372844990863; // REF, 90 digits
    let f = at(best * 1.0005);
    assert!(f.spline.knots() == REF_ALONE_T && f.status == Status::Fitted && f.spline.coefficients()[2].abs() > 0.1);
}

#[test]
fn data_that_do_not_start_at_zero() {
    let o = FitOptions { periodic: true, ..Default::default() };
    let rep = |o: &FitOptions| splrep(IN_O_X, IN_O_Y, o, go!());
    // s = 0: all knots; the same function by interpolation
    let f = rep(&o).unwrap();
    assert_eq!((f.status, f.fp < 1e-25), (Status::Interpolating, true));
    let g = make_interp_spline(IN_O_X, IN_O_Y, 1, 3, None, &Boundary::Periodic, go!()).unwrap();
    for s in [&f.spline, &g] {
        near(s.knots(), REF_O_T, 1e-15);
        near(s.coefficients(), REF_O, 1e-13);
    }
    near(&periodic_knots(IN_O_X, 3).unwrap(), REF_O_T, 1e-15);
    // s so small that all knots are needed
    let f = rep(&FitOptions { smoothing: Some(1e-9), ..o }).unwrap();
    assert_eq!((f.status, f.spline.knots()), (Status::Fitted, g.knots()));
    assert!((f.fp - 1e-9).abs() <= 1e-12);
    let f = rep(&FitOptions { degree: Some(2), knots: Some(&[3.25, 4.75, 6.0]), bounds: Some((2.5, 7.0)), ..o }).unwrap();
    near(f.spline.knots(), REF_O_KNOTS_T, 1e-15);
    near(f.spline.coefficients(), REF_O_KNOTS, 1e-13);
    near(&[f.fp], REF_O_KNOTS_FP, 1e-11);
    near(rep(&FitOptions { knots: Some(&IN_O_X[1..6]), ..o }).unwrap().spline.coefficients(), REF_O, 1e-13);
    // one datum for each function only when they are taken in the right order
    let f = splrep(&[1.0, 2.0, 3.0, 4.0], &[-1.0, -1.0, 3.0, -1.0], &FitOptions { knots: Some(&[1.25, 1.75]), ..o }, go!()).unwrap();
    near(f.spline.coefficients(), REF_ROUND, 1e-13);
    // the interval around 0: only differences of sites count
    let x: Vec<f64> = IN_O_X.iter().map(|x| x - 4.75).collect();
    let s = make_smoothing_spline(&x, IN_O_Y, 1, Some(IN_O_W), Lambda::Value(0.3), go!()).unwrap();
    near(s.spline.coefficients(), REF_O_SMOOTH, 1e-13);
    // gaps from 1e-5 to 1 at a large lambda: the band system has no correct digits there
    let s = make_smoothing_spline(IN_UNEVEN, &IN_ALONE_Y[..8], 1, None, Lambda::Value(100.0), go!()).unwrap();
    near(s.spline.coefficients(), REF_UNEVEN, 1e-13);
    near(&s.score, REF_UNEVEN_SCORE, 1e-12);
    // five knots without a site between them; and between the last site and the first
    for inner in [[3.1, 3.2, 3.3, 3.4, 3.45], [2.55, 2.6, 6.7, 6.8, 6.9]] {
        assert_eq!(rep(&FitOptions { knots: Some(&inner), ..o }).unwrap_err(), Error::SchoenbergWhitney(0));
    }
    assert_eq!(rep(&FitOptions { bounds: Some((2.5, 7.5)), ..o }).unwrap_err(), Error::Bounds);
    let s = make_smoothing_spline(IN_O_X, IN_O_Y, 1, Some(IN_O_W), Lambda::Value(0.3), go!()).unwrap();
    near(s.spline.coefficients(), REF_O_SMOOTH, 1e-13);
    near(&s.score, REF_O_SCORE, 1e-13);
    // the cubic of `calculus`, moved by 1.5: whole periods and rests are the same
    let t: Vec<f64> = IN_T.iter().map(|t| t + 1.5).collect();
    let s = BSpline::new(&t, IN_C, 3, 2).unwrap();
    near(&s.integrate(0.5, 11.0, Extent::Periodic, go!()).unwrap(), REF_INT_PERIODIC, 1e-13);
}

#[test]
fn many_points_and_components() {
    // more points than are done at once, two components
    let s = cubic();
    let xs: Vec<f64> = IN_P.iter().copied().cycle().take(9 * 400).collect();
    for (got, want) in [(s.eval(&xs, 1, Beyond::Extrapolate, go!()).unwrap(), REF_EVAL_1), (PPoly::from_spline(&s, go!()).unwrap().eval(&[1.0, 2.75], 1, true, go!()).unwrap(), &[REF_EVAL_1[6], REF_EVAL_1[7], REF_EVAL_1[10], REF_EVAL_1[11]])] {
        for part in got.chunks_exact(want.len()) {
            near(part, want, 1e-13);
        }
    }
}

#[test]
fn roots_of_a_long_piece() {
    // (x+3)(x-1.5)(x-3)(x-9) in powers of x-2 on [2, 4.5]
    let p = PPoly::new(IN_FAR, &[2.0, 4.5], 4, 1).unwrap();
    near(&p.roots(true, true, go!()).unwrap()[0], &[-3.0, 1.5, 3.0, 9.0], 1e-14);
    near(&p.roots(true, false, go!()).unwrap()[0], &[3.0], 1e-14);
    // zeros little outside the piece count only when extrapolating
    let near_end = PPoly::new(&[1.0, -4.8, 5.64], &[0.0, 2.25], 2, 1).unwrap();
    let r = 0.12f64.sqrt();
    near(&near_end.roots(true, true, go!()).unwrap()[0], &[2.4 - r, 2.4 + r], 1e-14);
    near(&near_end.roots(true, false, go!()).unwrap()[0], &[2.4 - r], 1e-14);
    // a double zero outside or inside, near the end
    let double = |r: f64| PPoly::new(&[1.0, -2.0 * r, r * r], &[0.0, 1.0], 2, 1).unwrap();
    assert!(double(1.05).roots(true, false, go!()).unwrap()[0].is_empty());
    near(&double(1.05).roots(true, true, go!()).unwrap()[0], &[1.05], 1e-7);
    near(&double(0.95).roots(true, true, go!()).unwrap()[0], &[0.95], 1e-7);
    // a spline with stretches without zeros: 1 up to 6, then down through 0
    let t = [0.0, 0.0, 0.0, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 7.0, 7.0, 7.0];
    let c = [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0];
    // on the last piece the function is 1 - 2 (x-6)^3
    near(&BSpline::new(&t, &c, 3, 1).unwrap().sproot(go!()).unwrap(), &[6.0 + 0.5f64.cbrt()], 1e-14);
}

#[test]
fn a_surface_with_several_knots_in_both_directions() {
    let n = SCIPY_WAVY;
    let o = SurfaceOptions { degrees: (n[0] as usize, n[1] as usize), smoothing: Some(n[2]), ..Default::default() };
    let f = bisplrep(IN_Q1, IN_Q2, IN_QZ, &o, go!()).unwrap();
    near(f.spline.knots().0, SCIPY_WAVY_TX, 1e-12);
    near(f.spline.knots().1, SCIPY_WAVY_TY, 1e-12);
    near(&[f.fp, f.code() as f64], &n[3..], 1e-10);
    near(f.spline.coefficients(), REF_WAVY, 1e-10);
}

#[test]
fn large_weights_at_equal_sites_and_points() {
    // the rows of equal sites leave rounding errors of the large weights, which must not outweigh the data with weight 1
    let t = [0.0, 0.0, 0.0, 0.0, 4.0, 4.0, 4.0, 4.0];
    for (h, want, fp) in [(1e7, REF_HEAVY7, REF_HEAVY7_FP), (1e12, REF_HEAVY12, REF_HEAVY12_FP)] {
        let w: Vec<f64> = IN_HEAVY_AT.iter().map(|&v| if v > 0.0 { h } else { 1.0 }).collect();
        near(make_lsq_spline(IN_HEAVY_X, IN_HEAVY_Y, 1, &t, 3, Some(&w), go!()).unwrap().coefficients(), want, 1e-12);
        // the sign of a weight doesn't matter
        let minus: Vec<f64> = w.iter().enumerate().map(|(i, w)| if i % 2 == 1 { -w } else { *w }).collect();
        near(make_lsq_spline(IN_HEAVY_X, IN_HEAVY_Y, 1, &t, 3, Some(&minus), go!()).unwrap().coefficients(), want, 1e-12);
        let o = FitOptions { weights: Some(&w), smoothing: Some(1e30), ..Default::default() };
        for o in [o, FitOptions { knots: Some(&[]), ..o }] {
            let f = splrep(IN_HEAVY_X, IN_HEAVY_Y, &o, go!()).unwrap();
            assert_eq!(f.status, Status::Polynomial);
            near(f.spline.coefficients(), want, 1e-12);
            assert!((f.fp / fp[0] - 1.0).abs() < 1e-13);
        }
    }
    // four points on a line and one point twice, with weights 1e6
    let v: Vec<&[f64]> = IN_LINE.chunks_exact(14).collect();
    let o = SurfaceOptions { weights: Some(v[3]), degrees: (1, 1), knots: Some((&[0.5], &[])), ..Default::default() };
    let f = bisplrep(v[0], v[1], v[2], &o, go!()).unwrap();
    assert_eq!((f.rank, f.code()), (6, 0));
    near(f.spline.coefficients(), REF_LINE, 1e-12);
    assert!((f.fp / REF_LINE_FP[0] - 1.0).abs() < 1e-13);
}

#[test]
fn roots_at_extreme_scales() {
    // the zeros are known: the polynomials are products, or one power is a constant
    let on = |c: &[f64], x: &[f64], y, jumps, beyond| PPoly::new(c, x, c.len() / (x.len() - 1) - 1, 1).unwrap().solve(y, jumps, beyond, go!());
    let one = |c: &[f64], h, y, beyond| on(c, &[0.0, h], y, true, beyond).unwrap().concat();
    // the derivative overflows; sums of the coefficients overflow
    near(&one(&[1e308, -1.5e308, 0.66e308, -0.08e308], 1.0, 0.0, false), &[0.2, 0.5, 0.8], 1e-14);
    near(&one(&[1e308, 0.0, -0.25e308, 0.0], 1.0, 0.0, true), &[-0.5, 0.0, 0.5], 1e-15);
    let mut c = vec![0.0; 101];
    c[..3].copy_from_slice(&[1e160, -0.9e160, 0.18e160]);
    near(&one(&c, 1.0, 0.0, false), &[0.0, 0.3, 0.6], 1e-14);
    // two pieces in one unit: 1e308 (x-.5) and then 1 + x from the same value on
    near(&on(&[1e308, 1.0, -0.5e308, 0.5e308], &[0.0, 1.0, 2.0], 0.0, true, false).unwrap()[0], &[0.5], 1e-15);
    // far outside: many halvings
    let power = |a: f64, k: usize| (0..=k).map(|i| if i == 0 { a } else { 0.0 }).collect::<Vec<_>>();
    for (a, k, y, want) in [(1e-100, 5, 1e100, vec![1e40]), (1e-150, 5, 1e150, vec![1e60]), (1e-300, 20, 1e300, vec![-1e30, 1e30]), (1e-300, 1, -1.0, vec![-1e300])] {
        let r = one(&power(a, k), 1.0, y, true);
        assert!(r.len() == want.len() && r.iter().zip(&want).all(|(r, w)| (r / w - 1.0).abs() < 1e-13), "{r:?}");
    }
    // powers of a short piece underflow, the coefficients don't: 1e300 x^4 - 1e-100 at 1e-100, on [0, 2e-100]
    let r = one(&[1e300, 0.0, 0.0, 0.0, -1e-100], 2e-100, 0.0, false);
    assert!(r.len() == 1 && (r[0] / 1e-100 - 1.0).abs() < 1e-14, "{r:?}");
    // everything underflows: an error, not a piece that is 0 everywhere
    assert_eq!(on(&[1e-200, -5e-301, 0.0], &[0.0, 1e-100], 0.0, true, false), Err(Error::Overflow));
    // a double zero of a polynomial with the smallest coefficients
    let r = one(&[1e-310, -1e-310, 0.25e-310], 1.0, 0.0, false);
    assert!(!r.is_empty() && r.iter().all(|r| (r - 0.5).abs() < 1e-6), "{r:?}");
    assert_eq!(on(&[1.0, 1.0], &[-1.7e308, 1.7e308], 0.0, true, false), Err(Error::Overflow));
}

#[test]
fn zeros_that_only_touch_at_a_breakpoint() {
    // two pieces of degree 2, highest power first, on [0, 1] and [1, 2]
    let zeros = |l: [f64; 3], r: [f64; 3]| PPoly::new(&[l[0], r[0], l[1], r[1], l[2], r[2]], &[0.0, 1.0, 2.0], 2, 1).unwrap().roots(false, false, go!()).unwrap().remove(0);
    let e = 2f64.powi(-60);
    // (x-1)^2, on the right with a rounding error at the breakpoint
    assert_eq!(zeros([1.0, -2.0, 1.0], [1.0, 0.0, e]), [1.0]);
    assert_eq!(zeros([-1.0, 2.0, -1.0], [-1.0, 0.0, -e]), [1.0]);
    assert_eq!(zeros([1.0, -2.0, 1.0], [1.0, 0.0, 0.0]), [1.0]);
    // on the other side of 0 there are two, one in each piece, and no third one between them
    near(&zeros([1.0, -2.0, 1.0], [1.0, 0.0, -e]), &[1.0, 1.0 + 2f64.powi(-30)], 2e-8);
    // the minimum lies in one of the pieces, very near the breakpoint
    near(&zeros([1.0, -2.0, 1.0], [1.0, -2.0 * 2f64.powi(-30), e]), &[1.0], 2e-9);
    // or on the left: (x-1+d)^2 on both pieces, one zero
    let d = 2f64.powi(-27);
    near(&zeros([1.0, -2.0 * (1.0 - d), (1.0 - d) * (1.0 - d)], [1.0, 2.0 * d, d * d]), &[1.0 - d], 1e-9);
    // a simple zero close to the breakpoint is one zero
    assert_eq!(zeros([0.0, 1.0, -1.0], [0.0, 1.0, e]).len(), 1);
    assert_eq!(zeros([0.0, 1.0, -1.0], [0.0, 1.0, -e]).len(), 1);
    // above the rounding errors there is none, and none where one piece stays at a small value
    assert_eq!(zeros([1.0, -2.0, 1.0 + 1e-13], [1.0, 0.0, 1e-13]), []);
    assert_eq!(zeros([0.0, -1.0, 1.0], [0.0, 0.0, e]), []);
    // the other zeros stay: (x-1)^2 (x-1/2) and (x-1)^2 (x-5/4)
    let p = |l: [f64; 4], r: [f64; 4]| PPoly::new(&[l[0], r[0], l[1], r[1], l[2], r[2], l[3], r[3]], &[0.0, 1.0, 2.0], 3, 1).unwrap().roots(false, false, go!()).unwrap().remove(0);
    near(&p([1.0, -2.5, 2.0, -0.5], [1.0, 0.5, 0.0, e]), &[0.5, 1.0], 1e-14);
    near(&p([1.0, -3.25, 3.5, -1.25], [1.0, -0.25, 0.0, -e]), &[1.0, 1.25], 1e-14);
    // 0.1 (x-3)^2 (x-10) through the sites 0, .., 7: x = 3 is a knot
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let y: Vec<f64> = x.iter().map(|x| 0.1 * (x - 3.0) * (x - 3.0) * (x - 10.0)).collect();
    near(&make_interp_spline(&x, &y, 1, 3, None, &Boundary::NotAKnot, go!()).unwrap().sproot(go!()).unwrap(), &[3.0], 1e-7);
}

#[test]
fn roots_of_two_components_and_symmetric_jumps() {
    // on [0, 1] and [1, 3]: first x - 1/4, then x - 2: it jumps at 1 from 3/4 to -1; second 2 - 4x, then -2 everywhere: no jump
    let c = [1.0, -4.0, 1.0, 0.0, -0.25, 2.0, -1.0, -2.0];
    let p = PPoly::new(&c, &[0.0, 1.0, 3.0], 1, 2).unwrap();
    assert_eq!(p.solve(0.0, false, false, go!()).unwrap(), [vec![0.25, 2.0], vec![0.5]]);
    assert_eq!(p.solve(0.0, true, false, go!()).unwrap(), [vec![0.25, 1.0, 2.0], vec![0.5]]);
    assert_eq!(p.solve(-2.0, false, false, go!()).unwrap()[1][0], 1.0);
    // from -1 to 1 at x = 1: a jump, not a zero
    let p = PPoly::new(&[-1.0, 1.0, 0.0, 1.0], &[0.0, 1.0, 2.0], 1, 1).unwrap();
    assert_eq!(p.solve(0.0, false, false, go!()).unwrap(), [vec![0.0]]);
    assert_eq!(p.solve(0.0, true, false, go!()).unwrap(), [vec![0.0, 1.0]]);
    // two zeros just inside the right end are not found again from outside: (x - 0.93)(x - 0.96)
    near(&PPoly::new(&[1.0, -1.89, 0.8928], &[0.0, 1.0], 2, 1).unwrap().roots(false, true, go!()).unwrap()[0], &[0.93, 0.96], 1e-13);
}
