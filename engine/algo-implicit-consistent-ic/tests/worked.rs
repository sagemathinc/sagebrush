use implicit_consistent_ic::*;
use std::convert::Infallible;

type R = Result<(), Infallible>;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} {b}");
}

fn robertson(_: f64, y: &[f64], p: &[f64], r: &mut [f64]) -> R {
    r[0] = p[0] + 0.04 * y[0] - 1e4 * y[1] * y[2];
    r[1] = p[1] - 0.04 * y[0] + 1e4 * y[1] * y[2] + 3e7 * y[1] * y[1];
    r[2] = y[0] + y[1] + y[2] - 1.0;
    Ok(())
}
fn weissinger(t: f64, y: &[f64], p: &[f64], r: &mut [f64]) -> R {
    let (y, p) = (y[0], p[0]);
    r[0] = t * y * y * p.powi(3) - y.powi(3) * p * p + t * (t * t + 1.0) * p - t * t * y;
    Ok(())
}

#[test]
fn robertson_entry() {
    for guess in [[0.0; 3], [-1e-4, 1.0, 0.0]] {
        let c = consistent(robertson, None, 0.0, &[1.0, 0.0, 1e-3], &[true, true, false], &guess, &[], &Options::default()).unwrap();
        assert_eq!(c.y[..2], [1.0, 0.0]);
        near(c.y[2], 0.0, 1e-14);
        near(c.yp[0], -0.04, 1e-15);
        near(c.yp[1], 0.04, 1e-15);
        assert_eq!(c.yp[2], 0.0);
        assert_eq!(c.undetermined_yp, [false, false, true]);
        assert_eq!((c.rank, c.index), (3, LocalIndex::One));
        assert!(c.ratio <= 1.0 && c.resnorm < 1e-14, "{c:?}");
    }
}

#[test]
fn matlab_doc_linear() {
    // the example of MATLAB's decic page: y = (1, -1), y' = (-0.5, 0)
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = 2.0 * p[0] - y[1];
        r[1] = y[0] + y[1];
        Ok(())
    };
    let c = consistent(f, None, 0.0, &[1.0, 0.0], &[true, false], &[0.0; 2], &[], &Options::default()).unwrap();
    assert_eq!(c.y[0], 1.0);
    near(c.y[1], -1.0, 1e-15);
    near(c.yp[0], -0.5, 1e-15);
    assert_eq!(c.yp[1], 0.0);
}

#[test]
fn weissinger_entry() {
    let y0 = 1.5f64.sqrt();
    for g in [0.8, 0.0] {
        let c = consistent(weissinger, None, 1.0, &[y0], &[true], &[g], &[false], &Options::default()).unwrap();
        assert_eq!(c.y[0].to_bits(), y0.to_bits());
        near(c.yp[0], (2.0f64 / 3.0).sqrt(), 1e-14);
        assert_eq!(c.index, LocalIndex::Zero);
    }
    // the other way round: y' kept
    let p = (2.0f64 / 3.0).sqrt();
    let c = consistent(weissinger, None, 1.0, &[1.2], &[], &[p], &[true], &Options::default()).unwrap();
    near(c.y[0], y0, 1e-13);
}

fn pendulum(index: u8) -> impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> R {
    // x, y, u, v, lambda
    move |_, y, p, r| {
        r[0] = p[0] - y[2];
        r[1] = p[1] - y[3];
        r[2] = p[2] + y[4] * y[0];
        r[3] = p[3] + y[4] * y[1] + 9.81;
        r[4] = match index {
            3 => y[0] * y[0] + y[1] * y[1] - 1.0,
            2 => y[0] * y[2] + y[1] * y[3],
            _ => y[2] * y[2] + y[3] * y[3] - y[4] * (y[0] * y[0] + y[1] * y[1]) - 9.81 * y[1],
        };
        Ok(())
    }
}

#[test]
fn pendulum_warnings() {
    let (y, z, o) = ([0.6, -0.8, 0.5, 0.2, 0.0], [0.0; 5], Options::default());
    let keep = [true, true, false, false, false];
    // index 3: position kept, the constraint has no free unknown: rank 4 of 5
    let c = consistent(pendulum(3), None, 0.0, &y, &keep, &z, &[], &o).unwrap();
    assert_eq!((c.rank, c.equations, c.index), (4, 5, LocalIndex::Higher));
    // nothing kept: full rank, but the index test still sees it
    let c = consistent(pendulum(3), None, 0.0, &y, &[], &z, &[], &o).unwrap();
    assert_eq!((c.rank, c.index), (5, LocalIndex::Higher));
    let c = consistent(pendulum(2), None, 0.0, &y, &keep, &z, &[], &o).unwrap();
    assert_eq!((c.rank, c.index), (5, LocalIndex::Higher));
    let keep = [true, true, true, true, false];
    let c = consistent(pendulum(1), None, 0.0, &y, &keep, &z, &[], &o).unwrap();
    assert_eq!((c.rank, c.index), (5, LocalIndex::One));
    near(c.y[4], 0.29 + 9.81 * 0.8, 1e-13);
    // position off the circle and kept: no solution
    let e = consistent(pendulum(3), None, 0.0, &[0.6, -0.7, 0.5, 0.2, 0.0], &keep, &z, &[], &o);
    let Err(Error::NotConverged(Reason::Singular, b)) = e else { panic!("{e:?}") };
    assert_eq!(b.rank, 4);
    assert!(b.ratio > 1.0);
}

#[test]
fn refusals() {
    let o = Options::default();
    let one = |y: &[f64], ky: &[bool], p: &[f64], kp: &[bool], o: &Options| consistent(weissinger, None, 1.0, y, ky, p, kp, o);
    assert_eq!(one(&[1.0], &[true], &[1.0], &[true], &o), Err(Error::Input(BadInput::TooManyKept(2))));
    assert_eq!(one(&[], &[], &[], &[], &o), Err(Error::Input(BadInput::Size)));
    assert_eq!(one(&[1.0], &[], &[1.0, 2.0], &[], &o), Err(Error::Input(BadInput::Length)));
    assert_eq!(one(&[1.0], &[true, false], &[1.0], &[], &o), Err(Error::Input(BadInput::Length)));
    assert_eq!(one(&[f64::NAN], &[], &[1.0], &[], &o), Err(Error::Input(BadInput::Value)));
    for bad in [
        Options { rtol: -1.0, ..o.clone() },
        Options { atol: Atol::Scalar(f64::INFINITY), ..o.clone() },
        Options { size_y: Some(vec![0.0]), ..o.clone() },
    ] {
        assert_eq!(one(&[1.0], &[], &[1.0], &[], &bad), Err(Error::Input(BadInput::Value)));
    }
    assert_eq!(one(&[1.0], &[], &[1.0], &[], &Options { atol: Atol::Vector(vec![1.0; 2]), ..o.clone() }), Err(Error::Input(BadInput::Length)));
    // y^2 + 1 = 0 from many guesses, also from its stationary point
    for g in [0.0, 1.0, -2.5, 1e-3, 1e6, 3.0] {
        let e = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0] * y[0] + 1.0; Ok(()) }, None, 0.0, &[g], &[], &[0.0], &[], &o);
        let Err(Error::NotConverged(_, b)) = e else { panic!("{e:?}") };
        assert!(b.ratio > 1.0 && b.resnorm >= 1.0);
    }
    // an equation on kept components only, inconsistent
    let e = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - 1.0; r[1] = y[0]; Ok(()) }, None, 0.0, &[1.0, 0.0], &[true, false], &[0.0; 2], &[], &o);
    assert!(matches!(e, Err(Error::NotConverged(Reason::Singular, _))), "{e:?}");
}

#[test]
fn user_errors_and_nan() {
    let o = Options::default();
    let mut calls = 0;
    let e = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| { calls += 1; r[0] = p[0] - y[0]; if calls == 4 { Err("stop") } else { Ok(()) } }, None, 0.0, &[1.0], &[true], &[0.0], &[], &o);
    assert_eq!(e, Err(Error::User("stop")));
    let nan = |_: f64, _: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = f64::NAN; Ok(()) };
    assert_eq!(consistent(nan, None, 0.0, &[1.0], &[], &[0.0], &[], &o), Err(Error::NonFinite));
    // (a residual left unwritten is caught, not read as 0)
    assert_eq!(consistent(|_, _: &[f64], _: &[f64], _: &mut [f64]| -> R { Ok(()) }, None, 0.0, &[1.0], &[], &[0.0], &[], &o), Err(Error::NonFinite));
    // log(y) = -20: Newton's first step leaves the domain and is halved
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0].ln() + 20.0; Ok(()) }, None, 0.0, &[2.0], &[], &[0.0], &[], &o);
    let c = c.unwrap();
    near(c.y[0], (-20f64).exp(), 1e-6);
    // sqrt at the edge of its domain: one-sided differences
    let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - 2.0 - y[0].sqrt(); Ok(()) }, None, 0.0, &[0.0], &[true], &[0.0], &[], &o);
    near(c.unwrap().yp[0], 2.0, 1e-12);
    let j = &mut |_: f64, _: &[f64], _: &[f64], a: &mut [f64], _: &mut [f64]| -> Result<Filled, Infallible> { a[0] = f64::INFINITY; Ok(Filled::Fy) };
    assert_eq!(consistent(weissinger, Some(j), 1.0, &[1.2], &[], &[0.8], &[], &o), Err(Error::NonFiniteJacobian));
}

#[test]
fn unchanged_if_consistent() {
    // consistent to rounding: returned bit for bit, no step
    let (y, p) = ([1.5f64.sqrt()], [(2.0f64 / 3.0).sqrt()]);
    let c = consistent(weissinger, None, 1.0, &y, &[], &p, &[], &Options::default()).unwrap();
    assert_eq!((c.y[0], c.yp[0], c.iterations, c.change), (y[0], p[0], 0, 0.0));
    // consistent within the tolerance only: improved, unless polish = 0
    let c = consistent(weissinger, None, 1.0, &y, &[true], &[0.8165], &[], &Options::default()).unwrap();
    near(c.yp[0], p[0], 1e-14);
    let c = consistent(weissinger, None, 1.0, &y, &[true], &[0.8165], &[], &Options { polish: 0, ..Options::default() }).unwrap();
    assert_eq!((c.yp[0], c.iterations), (0.8165, 0));
}

#[test]
fn the_scale_does_not_depend_on_units() {
    // 1e-10 (y' - 1) = 0 with an absolute 1e-6 on the residual would accept the guess 0
    let o = Options { polish: 0, ..Options::default() };
    for k in [1e-10, 1.0, 1e200, 1e-290] {
        let c = consistent(|_, _: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = k * (p[0] - 1.0); Ok(()) }, None, 0.0, &[0.0], &[true], &[0.0], &[], &o).unwrap();
        near(c.yp[0], 1.0, 1e-9);
    }
}

#[test]
fn partial_jacobians_agree() {
    let o = Options::default();
    let base = consistent(robertson, None, 0.0, &[1.0, 0.0, 1e-3], &[true, true, false], &[0.0; 3], &[], &o).unwrap();
    for which in [Filled::Both, Filled::Fy, Filled::Fyp] {
        let j = &mut |_: f64, y: &[f64], _: &[f64], a: &mut [f64], b: &mut [f64]| -> Result<Filled, Infallible> {
            if which != Filled::Fyp {
                a.copy_from_slice(&[0.04, -1e4 * y[2], -1e4 * y[1], -0.04, 1e4 * y[2] + 6e7 * y[1], 1e4 * y[1], 1.0, 1.0, 1.0]);
            }
            if which != Filled::Fy {
                b[0] = 1.0;
                b[4] = 1.0;
            }
            Ok(which)
        };
        let c = consistent(robertson, Some(j), 0.0, &[1.0, 0.0, 1e-3], &[true, true, false], &[0.0; 3], &[], &o).unwrap();
        for i in 0..3 {
            near(c.y[i], base.y[i], 1e-14);
            near(c.yp[i], base.yp[i], 1e-14);
        }
        assert!(c.jac_evals > 0 && (which != Filled::Both || c.f_evals < 5));
    }
}

#[test]
fn semi_explicit_mode() {
    let rhs = |_: f64, y: &[f64], r: &mut [f64]| -> R {
        r[0] = -0.04 * y[0] + 1e4 * y[1] * y[2];
        r[1] = 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] * y[1];
        r[2] = y[0] + y[1] + y[2] - 1.0;
        Ok(())
    };
    let c = semi_explicit(rhs, None, 0.0, &[1.0, 0.0, 1e-3], &[false, false, true], &Options::default()).unwrap();
    assert_eq!(c.y[..2], [1.0, 0.0]);
    near(c.y[2], 0.0, 1e-13);
    near(c.yp[0], -0.04, 1e-11);
    assert_eq!((c.yp[2], &c.undetermined_yp[..], c.index), (0.0, &[false, false, true][..], LocalIndex::One));
    // no algebraic equation: y' = f(y), nothing else
    let c = semi_explicit(|_, y: &[f64], r: &mut [f64]| -> R { r[0] = -y[0]; Ok(()) }, None, 0.0, &[3.0], &[false], &Options::default()).unwrap();
    assert_eq!((c.y[0], c.yp[0], c.index, c.equations), (3.0, -3.0, LocalIndex::Zero, 0));
    // index 2: the constraint doesn't contain y_a; satisfied, then violated
    let two = |_: f64, y: &[f64], r: &mut [f64]| -> R { r[0] = y[1]; r[1] = y[0] - 1.0; Ok(()) };
    let c = semi_explicit(two, None, 0.0, &[1.0, 5.0], &[false, true], &Options::default()).unwrap();
    assert_eq!((c.index, c.rank, &c.undetermined_y[..]), (LocalIndex::Higher, 0, &[false, true][..]));
    let e = semi_explicit(two, None, 0.0, &[2.0, 5.0], &[false, true], &Options::default());
    assert!(matches!(e, Err(Error::NotConverged(Reason::Singular, _))));
    // a user Jacobian; the time argument
    let j = &mut |_: f64, y: &[f64], a: &mut [f64]| -> R { a.copy_from_slice(&[0.0, 1.0, 0.0, 2.0 * y[1]]); Ok(()) };
    let c = semi_explicit(|t, y: &[f64], r: &mut [f64]| -> R { r[0] = y[1]; r[1] = y[1] * y[1] - t; Ok(()) }, Some(j), 2.0, &[0.0, 1.0], &[false, true], &Options::default()).unwrap();
    near(c.y[1], 2f64.sqrt(), 1e-15);
    near(c.yp[0], 2f64.sqrt(), 1e-15);
}

type J<'a> = dyn FnMut(f64, &[f64], &[f64], &mut [f64], &mut [f64]) -> Result<Filled, Infallible> + 'a;

/// s_i by hand: kept columns count, differences at the edge of the domain are divided by the step
/// really taken, and a domain narrower than the first step is found.
#[test]
fn scales_by_hand() {
    let o = Options::default();
    let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + 5.0 * y[0]; Ok(()) }, None, 0.0, &[2.0], &[true], &[0.0], &[], &o).unwrap();
    near(c.scale[0], 1e-3 * 20.0 + 1e-6 * 6.0, 1e-10);
    for (lo, hi) in [(0.0, 1.0), (-1.0, 0.0), (-1e-7, 1e-7)] {
        let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = if y[0] < lo || y[0] > hi { f64::NAN } else { p[0] + 3.0 * y[0] }; Ok(()) }, None, 0.0, &[0.0], &[], &[0.0], &[], &o).unwrap();
        near(c.scale[0], 4e-6, 1e-12);
    }
}

/// The step is the least one in the sizes given; `change` is measured in max(|guess|, size).
#[test]
fn sizes_weigh_the_step() {
    let o = Options { size_y: Some(vec![1.0]), size_yp: Some(vec![3.0]), ..Options::default() };
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = y[0] + p[0] - 1.0; Ok(()) };
    let c = consistent(f, None, 0.0, &[0.0], &[], &[0.0], &[], &o).unwrap();
    near(c.y[0], 0.1, 1e-9);
    near(c.yp[0], 0.9, 1e-9);
    near(c.change, (0.1f64 * 0.1 + 0.3 * 0.3).sqrt(), 1e-9);
    let c = consistent(f, None, 0.0, &[5.0], &[], &[-4.0], &[true], &Options::default()).unwrap();
    assert_eq!((c.y[0], c.change), (5.0, 0.0));
    let c = consistent(f, None, 0.0, &[4.0], &[], &[-4.0], &[true], &Options::default()).unwrap();
    near(c.change, 0.25, 1e-9);
    for bad in [Options { size_yp: Some(vec![1.0; 2]), ..Options::default() }, Options { size_y: Some(vec![1.0; 2]), ..Options::default() }] {
        assert_eq!(consistent(f, None, 0.0, &[0.0], &[], &[0.0], &[], &bad), Err(Error::Input(BadInput::Length)));
    }
}

/// sign(y) sqrt|y| = 0: the full Newton step from y goes to -y, no decrease; half of it is the root.
#[test]
fn a_step_must_decrease() {
    let j: &mut J = &mut |_, y, _, a, _| { a[0] = 0.5 / y[0].abs().sqrt().max(1e-9); Ok(Filled::Both) };
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0].abs().sqrt() * y[0].signum(); Ok(()) }, Some(j), 0.0, &[1.0], &[], &[0.0], &[], &Options::default()).unwrap();
    assert_eq!((c.y[0], c.iterations), (0.0, 1));
}

/// (y - 1e6)^2 + 1 passes at 1e6 + 1 (s = 2000); the improving step ends at 1e6, where s = 0: dropped.
#[test]
fn an_improvement_keeps_the_pass() {
    let j: &mut J = &mut |_, y, _, a, _| { a[0] = 2.0 * (y[0] - 1e6); Ok(Filled::Both) };
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = (y[0] - 1e6) * (y[0] - 1e6) + 1.0; Ok(()) }, Some(j), 0.0, &[1e6 + 1.0], &[], &[0.0], &[], &Options::default()).unwrap();
    assert_eq!((c.y[0], c.residual[0]), (1e6 + 1.0, 2.0));
    near(c.scale[0], 2000.0, 0.1);
}

/// The rank: rows that differ by 1e-11 are two rows with a Jacobian, by 1e-15 one.
#[test]
fn rank_tolerance() {
    for (e, want) in [(1e-11, 2), (1e-15, 1)] {
        let j: &mut J = &mut |_, _, _, a, _| { a.copy_from_slice(&[1.0, 1.0, 1.0, 1.0 + e]); Ok(Filled::Both) };
        let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0] + y[1]; r[1] = y[0] + (1.0 + e) * y[1]; Ok(()) }, Some(j), 0.0, &[0.0; 2], &[], &[0.0; 2], &[], &Options::default()).unwrap();
        assert_eq!(c.rank, want, "{e}");
    }
}

/// p y / y depends on y by rounding only: no dependence. And what F doesn't depend on keeps its bits.
#[test]
fn undetermined() {
    let o = Options { rtol: 1.0, atol: Atol::Scalar(1.0), polish: 0, ..Options::default() };
    for k in 0..40 {
        let y = 1.1 + 0.37 * k as f64;
        let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] * y[0] / y[0]; Ok(()) }, None, 0.0, &[y], &[], &[0.7], &[], &o).unwrap();
        assert_eq!((c.undetermined_y[0], c.undetermined_yp[0]), (true, false), "{y}");
    }
    let c = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0] - 1.0; r[1] = y[1] - 2.0; Ok(()) }, None, 0.0, &[0.0; 2], &[], &[-0.0, 7.0], &[], &Options::default()).unwrap();
    assert_eq!((c.yp[0].to_bits(), c.yp[1]), ((-0f64).to_bits(), 7.0));
}

/// Large constants beside a small unknown: solved with `size_y` where differences without it see nothing.
#[test]
fn constants_need_a_size() {
    for a in [1.7e9, 1.7e12, 1.7e15, 1.7e18] {
        let f = |_: f64, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = (a + y[0]) - (a + 1e-6 * a); Ok(()) };
        let c = consistent(f, None, 0.0, &[0.0], &[], &[0.0], &[], &Options { size_y: Some(vec![1e-6 * a]), ..Options::default() }).unwrap();
        near(c.y[0] / (1e-6 * a), 1.0, 2e-3);
        let c = consistent(f, None, 0.0, &[0.0], &[], &[0.0], &[], &Options::default());
        assert!(c.is_ok() == (a < 1e10), "{a} {c:?}");
    }
}

/// F varies on the scale 1e-6 beside a constant: of the three steps that agree the middle one is taken,
/// whose rounding error is an eighth of the smallest one's.
#[test]
fn the_middle_of_a_plateau() {
    let mut worst = 0.0f64;
    for k in 0..200 {
        let a = 5000.0 + 0.37 * k as f64;
        let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = (a + y[0] / (1e-6 + y[0].abs())) - a + 0.0 * p[0]; Ok(()) }, None, 0.0, &[0.0], &[], &[0.0], &[], &Options { atol: Atol::Scalar(1e-12), ..Options::default() }).unwrap();
        worst = worst.max((c.scale[0] / 1e-6 - 1.0).abs());
    }
    println!("largest error of the derivative {worst:.4}");
    assert!(worst < 0.02);
}
