//! Refusals, statuses, cancellation, extreme and adversarial input.
#[allow(dead_code)]
mod values;
use quad_laplace_inversion::*;
use std::cell::Cell;
use values::{CUBE_1, ROOT2_1, WILKINSON_3};

fn f(s: C64) -> C64 {
    (s + C64::ONE).recip()
}
type Method = fn(&mut dyn FnMut(C64) -> C64, &[f64], &Options) -> Result<Inversion, Error>;
fn real(g: &mut dyn FnMut(C64) -> C64, t: &[f64], o: &Options) -> Result<Inversion, Error> {
    invert_real_axis(&mut |s| g(c64(s, 0.0)).re, t, o)
}
fn salzer(g: &mut dyn FnMut(C64) -> C64, t: &[f64], o: &Options) -> Result<Inversion, Error> {
    stehfest(&mut |s| g(c64(s, 0.0)).re, t, Acceleration::Salzer, o).map(|r| r.inversion)
}
const ALL: [Method; 7] = [talbot, talbot_interval, euler, dehoog, invert, real, salzer];

#[test]
fn input_errors() {
    let o = Options::default();
    for m in ALL {
        assert_eq!(m(&mut f, &[1.0, 0.0], &o), Err(Error::TimeZero { index: 1 }));
        for t in [-1.0, f64::NAN, f64::INFINITY, 1e-300, 1e300] {
            assert_eq!(m(&mut f, &[t], &o), Err(Error::BadTime { index: 0 }));
        }
        let bad = |o: Options| assert!(matches!(m(&mut f, &[1.0], &o), Err(Error::BadParameter(_))));
        bad(Options { abs_tol: f64::NAN, ..o });
        bad(Options { rel_tol: -1.0, ..o });
        bad(Options { delay: -1.0, ..o });
        bad(Options { delay: f64::INFINITY, ..o });
        bad(Options { window: Some(0.5), ..o });
        bad(Options { abscissa: Some(f64::NAN), ..o });
        bad(Options { singularities: &[c64(f64::NAN, 0.0)], ..o });
        bad(Options { singularities: &[c64(1.0, 0.0)], abscissa: Some(0.0), ..o });
        for n in [0, 1, 3, 1 << 40, usize::MAX] {
            assert!(!matches!(m(&mut f, &[1.0], &Options { n: Some(n), ..o }), Ok(r) if n != 3 || r.values.len() != 1));
        }
        assert_eq!(m(&mut f, &[], &o).unwrap().values.len(), 0);
        // no F at a node: the node is named, the time too
        match m(&mut |s| if s.im == 0.0 || s.im > 1.0 { c64(f64::NAN, 0.0) } else { f(s) }, &[1.0], &o) {
            Err(Error::NonFiniteTransform { node, time_index: 0 }) => assert!(node.is_finite()),
            r => panic!("{r:?}"),
        }
        // cancel, at once and in the middle
        let stop = || true;
        assert_eq!(m(&mut f, &[1.0], &Options { cancel: Some(&stop), ..o }), Err(Error::Cancelled));
        let left = Cell::new(3);
        let later = || {
            left.set(left.get() - 1);
            left.get() < 0
        };
        let many: Vec<f64> = (0..40).map(|k| 10f64.powi(k - 20)).collect();
        assert_eq!(m(&mut f, &many, &Options { cancel: Some(&later), ..o }), Err(Error::Cancelled));
    }
    let text = Error::TimeZero { index: 0 }.to_string();
    assert!(text.contains("initial value theorem"));
    for (kind, n, t0, t1) in [(ContourKind::Cotangent, 9, 1.0, 1.0), (ContourKind::Parabola, 201, 1.0, 1.0), (ContourKind::Hyperbola, 8, 2.0, 1.0), (ContourKind::Parabola, 8, 1.0, 1e5), (ContourKind::FixedTalbot, 129, 1.0, 1.0)] {
        assert!(Contour::new(kind, n, t0, t1, 0.0, 0.0).is_err());
    }
    assert!(Contour::new(ContourKind::Hyperbola, 8, 1.0, 1.0, 0.0, 1.3).is_err());
    assert!(euler_weights(1).is_err() && euler_weights(31).is_err() && euler_weights(30).is_ok());
    assert!([0, 1, 3, 32, usize::MAX].iter().all(|&n| stehfest_coefficients(n).is_err()));
    assert_eq!(wynn_rho(&[]), Ok((Dd::ZERO, Dd::ZERO)));
    assert_eq!(wynn_rho(&[Dd::ONE; 5]), Ok((Dd::ONE, Dd::ONE)));
}

#[test]
fn delay() {
    let o = Options { delay: 1.0, abs_tol: 1e-4, rel_tol: 0.0, singularities: &[c64(-1.0, 0.0)], abscissa: Some(0.0), ..Options::default() };
    for (k, m) in ALL.into_iter().enumerate() {
        let r = m(&mut f, &[0.5, 1.0, 2.0], &o).unwrap();
        assert_eq!((r.values[0], r.errors[0], r.status[0]), (C64::ZERO, 0.0, Status::Converged));
        assert!(r.values[1].re.is_nan() && r.errors[1] == f64::INFINITY && r.status[1] == Status::AtJump);
        assert!((r.values[2].re - (-1.0f64).exp()).abs() < 1e-4);
        // only the methods with a contour around the singularities confirm anything
        assert_eq!(r.status[2], if [0, 1, 4].contains(&k) { Status::Converged } else { Status::Unverified });
    }
    let w = weeks_search(&mut f, 3.0, &o).unwrap();
    assert_eq!(w.eval(0.5), (C64::ZERO, 0.0));
    let r = w.inversion(&[0.5, 1.0, 2.0], &o).unwrap();
    assert_eq!((r.status[0], r.status[1], r.status[2]), (Status::Converged, Status::AtJump, Status::Unverified));
    assert!((r.values[2].re - (-1.0f64).exp()).abs() < 1e-10);
    assert!(weeks_search(&mut f, 1.0, &o).is_err());
}

#[test]
fn oscillation_is_not_missed() {
    // sin t at t = 1000: beyond every method. With the poles listed, all say so.
    let pair = [C64::I, -C64::I];
    let mut s = |s: C64| (s * s + C64::ONE).recip();
    let o = Options { singularities: &pair, ..Options::default() };
    for m in [talbot as Method, euler, dehoog, invert, real, salzer] {
        let r = m(&mut s, &[1000.0], &o).unwrap();
        assert!(matches!(r.status[0], Status::SingularityOutside { .. }), "{:?}", r.status);
    }
    for (contour, n) in [(ContourKind::Cotangent, 8), (ContourKind::FixedTalbot, 8), (ContourKind::Parabola, 4)] {
        let r = talbot(&mut s, &[20.0], &Options { contour, n: Some(n), ..o }).unwrap();
        assert!(matches!(r.status[0], Status::SingularityOutside { .. }) || r.status[0] == Status::ToleranceNotMet);
    }
    // the talbot rule: N > 1.2035 * 20 = 24.07, so 24 nodes fail and 26 enclose the pair
    let run = |n| talbot(&mut |s| (s * s + C64::ONE).recip(), &[20.0], &Options { n: Some(n), abs_tol: 1.0, ..o }).unwrap().status[0];
    assert_eq!(run(24), Status::SingularityOutside { index: 0 });
    assert!(!matches!(run(72), Status::SingularityOutside { .. }));
    // Euler: 2.5 M; de Hoog: M; Gaver: 0.15 N
    let with = |m: Method, n, t| m(&mut |s| (s * s + C64::ONE).recip(), &[t], &Options { n: Some(n), abs_tol: 1e9, ..o }).unwrap().status[0];
    let outside = Status::SingularityOutside { index: 0 };
    assert_eq!((with(euler, 10, 24.9), with(euler, 10, 25.1)), (Status::Unverified, outside));
    assert_eq!((with(dehoog, 10, 9.9), with(dehoog, 10, 10.1)), (Status::Unverified, outside));
    assert_eq!((with(salzer, 10, 1.49), with(salzer, 10, 1.51)), (Status::Unverified, outside));
    // not listed: nobody may say Converged
    for m in ALL {
        for t in [10.0, 100.0, 1000.0] {
            let r = m(&mut s, &[t], &Options::default()).unwrap();
            assert_ne!(r.status[0], Status::Converged);
        }
    }
    // the long sum of invert: right up to 400, no claim from 600 to 800
    for (t, claim) in [(150.0f64, true), (390.0, true), (650.0, false), (700.0, false), (790.0, false)] {
        let r = invert(&mut s, &[t], &Options::default()).unwrap();
        assert_eq!(matches!(r.status[0], Status::Unverified | Status::SingleMethod), claim, "{t} {r:?}");
        assert!(!claim || (r.values[0].re - t.sin()).abs() < 1e-8);
        assert!(claim || r.errors[0] > 1e-3);
    }
    // t cos t: there |F| rises up to the last nodes of the long sum, or the pair is beyond all of them
    for t in [720.0, 760.0, 850.0, 1000.0] {
        let r = invert(&mut |s| (s * s - C64::ONE) / ((s * s + C64::ONE) * (s * s + C64::ONE)), &[t], &Options::default()).unwrap();
        assert_eq!(r.status[0], Status::ToleranceNotMet, "{t} {r:?}");
    }
    // far to the left: damped below e^-37, no matter how high
    let left = [c64(-40.0, 1e6), C64::ZERO];
    let r = euler(&mut |s| s.recip(), &[1.0], &Options { singularities: &left, ..Options::default() }).unwrap();
    assert_eq!(r.status[0], Status::Unverified);
}

#[test]
fn jumps_and_growth() {
    // the unit step at 1, without the delay option: right away from the jump, never Converged at it
    let mut step = |s: C64| (-s).exp() / s;
    let o = Options { singularities: &[C64::ZERO], ..Options::default() };
    let r = invert(&mut step, &[0.2, 1.0, 4.0, 50.0], &o).unwrap();
    assert!(r.values[0].abs() < 1e-8 && (r.values[2].re - 1.0).abs() < 1e-8 && (r.values[3].re - 1.0).abs() < 1e-8);
    assert!(!matches!(r.status[1], Status::Converged | Status::SingleMethod));
    // e^(2t) at t = 300 and 400: the second overflows
    let pole = [c64(2.0, 0.0)];
    let mut grow = |s: C64| (s - c64(2.0, 0.0)).recip();
    let o = Options { singularities: &pole, ..Options::default() };
    for m in ALL {
        let r = m(&mut grow, &[300.0, 400.0], &Options { rel_tol: 1e-3, ..o }).unwrap();
        assert_eq!(r.status[1], Status::OutOfRange);
        assert!((r.values[0].re / 600f64.exp() - 1.0).abs() < 1e-3);
    }
    // F = 0, and times over the whole range
    let zero = [C64::ZERO];
    let o = Options { singularities: &zero, ..Options::default() };
    for m in ALL {
        // the contours see F = 0 around the singularity; for the others it may have underflowed
        let r = m(&mut |_| C64::ZERO, &[1.0], &o).unwrap();
        assert_eq!(r.values[0], C64::ZERO);
        assert!(matches!(r.status[0], Status::Converged | Status::SingleMethod | Status::Unverified) || r.errors[0] == f64::INFINITY);
        let r = m(&mut |s| s.recip(), &[1e-280, 1e-100, 1.0, 1e100, 1e280], &Options { abs_tol: 1e-3, rel_tol: 0.0, ..o }).unwrap();
        for v in &r.values {
            assert!((v.re - 1.0).abs() < 1e-3, "{:?}", r.values);
        }
    }
}

#[test]
fn rational_extremes() {
    let r = |x: f64| C64::from(x);
    let (one, o) = ([r(1.0)], Options::default());
    assert!(Rational::from_coefficients(&one, &[]).is_err());
    assert!(Rational::from_coefficients(&one, &[C64::ZERO; 3]).is_err());
    assert!(Rational::from_coefficients(&[r(f64::NAN)], &one).is_err());
    assert!(Rational::from_coefficients(&one, &[r(f64::INFINITY)]).is_err());
    assert!(Rational::from_poles(&one, C64::ZERO, &[]).is_err());
    assert!(Rational::from_poles(&one, r(1.0), &[(r(1.0), 0)]).is_err());
    assert!(Rational::from_poles(&one, r(1.0), &[(r(1.0), usize::MAX), (r(2.0), usize::MAX)]).is_err());
    assert!(Rational::from_poles(&one, r(1.0), &[(r(1.0), 1), (r(1.0), 1)]).is_err());
    // no poles: only impulses; no numerator: 0
    let a = Rational::from_coefficients(&[r(1.0), r(2.0)], &[r(4.0)]).unwrap();
    assert_eq!((a.impulses.clone(), a.poles.len(), a.eval(1.0).0), (vec![r(0.25), r(0.5)], 0, C64::ZERO));
    assert_eq!(Rational::from_coefficients(&[], &[r(1.0), r(1.0)]).unwrap().eval(1.0).0, C64::ZERO);
    // 1/s^5 and 1/(s+1)^m from expanded coefficients: found as one pole, f = t^(m-1) e^(-t)/(m-1)!
    let a = Rational::from_coefficients(&one, &[C64::ZERO, C64::ZERO, C64::ZERO, C64::ZERO, C64::ZERO, r(1.0)]).unwrap();
    assert_eq!((a.poles.len(), a.poles[0].multiplicity, a.eval(2.0).0.re), (1, 5, 16.0 / 24.0));
    for m in [2usize, 3, 7, 20] {
        let mut den = vec![0.0f64; m + 1];
        den[0] = 1.0;
        for _ in 0..m {
            for k in (1..=m).rev() {
                den[k] += den[k - 1];
            }
        }
        let den: Vec<C64> = den.into_iter().map(r).collect();
        let a = Rational::from_coefficients(&one, &den).unwrap();
        assert_eq!((a.poles.len(), a.poles[0].multiplicity), (1, m));
        let want = (1..m).fold((-2.0f64).exp(), |p, k| p * 2.0 / k as f64);
        let (v, e) = a.eval(2.0);
        assert!((v.re - want).abs() < 1e-14 * want && e < 1e-14 * want, "{m} {v:?} {want} {e}");
    }
    // (s^2 - 2)^2: double poles that no double represents; f = t cosh(at)/4 - sinh(at)/(4a), a = sqrt 2
    let a = Rational::from_coefficients(&one, &[r(4.0), C64::ZERO, r(-4.0), C64::ZERO, r(1.0)]).unwrap();
    assert_eq!(a.poles.iter().map(|p| p.multiplicity).collect::<Vec<_>>(), [2, 2]);
    assert!((a.eval(1.0).0.re - ROOT2_1).abs() < 1e-15);
    // (s^3 - s - 1)^2: here the Taylor coefficients at the computed double roots are rounding errors, not 0
    let a = Rational::from_coefficients(&one, &[1.0, 2.0, 1.0, -2.0, -2.0, 0.0, 1.0].map(r)).unwrap();
    assert_eq!(a.poles.iter().map(|p| p.multiplicity).collect::<Vec<_>>(), [2, 2, 2]);
    // (s + 0.1)^3 with rounded coefficients: not a triple pole, but f(1) = e^(-0.1)/2 to rounding
    let a = Rational::from_coefficients(&one, &[r(0.1 * 0.1 * 0.1), r(3.0 * 0.1 * 0.1), r(3.0 * 0.1), r(1.0)]).unwrap();
    let (v, e) = a.eval(1.0);
    assert!((v.re - CUBE_1).abs() < 1e-15 && e < 1e-14, "{v:?} {e}");
    // Wilkinson's (s+1)...(s+15): f(t) = e^(-t) (1 - e^(-t))^14 / 14!
    let mut den = vec![r(1.0)];
    for p in 1..=15 {
        den.push(C64::ZERO);
        for k in (0..den.len()).rev() {
            den[k] = den[k].scale(p as f64) + if k > 0 { den[k - 1] } else { C64::ZERO };
        }
    }
    let a = Rational::from_coefficients(&one, &den).unwrap();
    let (v, e) = a.eval(3.0);
    let want = WILKINSON_3;
    assert!((v.re - want).abs() <= e && e < 1e-14 * want, "{v:?} {e:e} {want:e}");
    // badly scaled: right or refused
    let a = Rational::from_coefficients(&one, &[r(1e-200), r(1.0)]).unwrap();
    assert!((a.eval(1e200).0.re - (-1.0f64).exp()).abs() < 1e-15);
    assert!(Rational::from_coefficients(&one, &[r(1e-300), r(1e300), r(1e-300)]).is_err());
    let a = Rational::from_poles(&one, r(1.0), &[(r(-1e200), 1), (r(-2e200), 1)]).unwrap();
    assert!((a.eval(1e-200).0.re / 1e-200 - ((-1.0f64).exp() - (-2.0f64).exp())).abs() < 1e-15);
    assert!(Rational::from_poles(&one, r(1.0), &[(r(-1e-300), 1), (r(-1e300), 1)]).is_err());
    // far times: damped to 0, overflow is told, an angle past 1e15 has no digits
    let a = Rational::from_poles(&one, r(1.0), &[(r(-1.0), 6)]).unwrap();
    assert_eq!(a.eval(1e10).0, C64::ZERO);
    let a = Rational::from_poles(&one, r(1.0), &[(r(1.0), 1)]).unwrap();
    assert_eq!(a.inversion(&[1e3], &o).unwrap().status[0], Status::OutOfRange);
    let a = Rational::from_poles(&one, r(1.0), &[(C64::I, 1)]).unwrap();
    assert!(a.eval(1e20).1 >= 0.5);
    assert!(a.eval(-1.0).0.re.is_nan() && a.eval(f64::NAN).1 == f64::INFINITY);
    assert_eq!(a.inversion(&[0.0], &o), Err(Error::TimeZero { index: 0 }));
    let stop = || true;
    assert_eq!(a.inversion(&[1.0], &Options { cancel: Some(&stop), ..o }), Err(Error::Cancelled));
}

#[test]
fn forward_extremes() {
    let o = Options::default();
    let mut e = |t: f64| C64::from((-t).exp());
    assert!(forward(&mut e, &[C64::ZERO], &o).is_err()); // Re s = abscissa
    assert!(forward(&mut e, &[c64(f64::NAN, 0.0)], &o).is_err());
    assert!(forward(&mut e, &[C64::ONE], &Options { delay: 1.0, ..o }).is_err());
    assert!(forward(&mut e, &[C64::ONE], &Options { n: Some(99), ..o }).is_err());
    match forward(&mut |t| if t > 1.0 { c64(f64::NAN, 0.0) } else { C64::ONE }, &[C64::ONE], &o) {
        Err(Error::NonFiniteFunction { t }) => assert!(t > 1.0),
        r => panic!("{r:?}"),
    }
    let stop = || true;
    assert_eq!(forward(&mut e, &[C64::ONE], &Options { cancel: Some(&stop), ..o }), Err(Error::Cancelled));
    // e^(3t), overflowing late; s near the abscissa; tiny and huge s
    let r = forward(&mut |t| C64::from((3.0 * t).exp()), &[c64(4.0, 0.0)], &Options { abscissa: Some(3.0), ..o }).unwrap();
    assert!((r.values[0].re - 1.0).abs() < 1e-8 && r.status[0] == Status::Unverified);
    for x in [1e-100, 1e100] {
        let r = forward(&mut |_| C64::ONE, &[c64(x, 0.0)], &o).unwrap();
        assert!((r.values[0].re * x - 1.0).abs() < 1e-8);
    }
    // a jump: slow, and it says so
    let r = forward(&mut |t| C64::from(if t < 1.0 { 1.0 } else { 0.0 }), &[C64::ONE], &o).unwrap();
    assert!(r.status[0] == Status::ToleranceNotMet && (r.values[0].re - 0.6321205588285577).abs() < 10.0 * r.errors[0]);
    // samples
    let v = [C64::ONE, C64::ONE];
    let s = [C64::ONE];
    let run = |t: &[f64], v: &[C64], tail, s: &[C64]| forward_samples(t, v, tail, s, &o);
    assert_eq!(run(&[1.0, 0.0], &v, Tail::None, &s), Err(Error::BadTime { index: 1 }));
    assert_eq!(run(&[-1.0, 0.0], &v, Tail::None, &s), Err(Error::BadTime { index: 0 }));
    assert_eq!(run(&[0.0, 5.0], &[C64::ONE, c64(0.0, f64::NAN)], Tail::None, &s), Err(Error::NonFiniteFunction { t: 5.0 }));
    assert!(run(&[0.0], &v, Tail::None, &s).is_err() && run(&[], &[], Tail::None, &s).is_err());
    assert!(run(&[0.0, 1.0], &v, Tail::Constant, &[C64::ZERO]).is_err());
    assert!(run(&[0.0, 1.0], &v, Tail::Exponential(f64::NAN), &s).is_err());
    assert_eq!(run(&[0.0, 1.0], &v, Tail::None, &[C64::ZERO]).unwrap().values[0], C64::ONE);
    assert!((run(&[0.0, 1e6], &v, Tail::Constant, &s).unwrap().values[0].re - 1.0).abs() < 1e-15);
    assert_eq!(run(&[0.0, 1e6], &v, Tail::None, &[c64(-1.0, 0.0)]).unwrap().status[0], Status::OutOfRange);
}

#[test]
fn limits() {
    let o = Options::default();
    let pair = [C64::I];
    let r = final_value(&mut f, 1.0, &Options { singularities: &pair, ..o }).unwrap();
    assert_eq!((r.status, r.evaluations), (Status::SingularityOutside { index: 0 }, 0));
    // f = t has no limit; 1/sqrt(pi t) is not finite at 0+
    assert_eq!(final_value(&mut |s| (s * s).recip(), 1.0, &o).unwrap().status, Status::ToleranceNotMet);
    assert_eq!(initial_value(&mut |s| s.sqrt().recip(), 1.0, &o).unwrap().status, Status::ToleranceNotMet);
    // f = e^t has none either, though s F(s) goes to 0
    let right = [C64::ONE];
    let r = final_value(&mut |s| (s - C64::ONE).recip(), 0.5, &Options { singularities: &right, ..o }).unwrap();
    assert_eq!((r.status, r.evaluations), (Status::SingularityOutside { index: 0 }, 0));
    // 1 + s^0.1: slower than what SPEC.md accepts
    for tol in [1e-1, 1e-2, 1e-3] {
        let slow = &mut |s: C64| c64((1.0 + s.re.powf(0.1)) / s.re, 0.0);
        let r = final_value(slow, 1.0, &Options { abs_tol: tol, rel_tol: tol, ..o }).unwrap();
        assert_eq!(r.status, Status::ToleranceNotMet, "{tol} {r:?}");
    }
    assert!(final_value(&mut f, 0.0, &o).is_err() && final_value(&mut f, f64::NAN, &o).is_err());
    assert!(matches!(final_value(&mut |_| c64(f64::NAN, 0.0), 1.0, &o), Err(Error::NonFiniteTransform { .. })));
}

#[test]
fn weeks_extremes() {
    let o = Options::default();
    assert!(weeks_expand(&mut f, 0.0, 1.0, &o).is_err() && weeks_expand(&mut f, 1.0, 0.0, &o).is_err());
    for n in [0, 3, 48, 1 << 27, usize::MAX] {
        assert!(weeks_expand(&mut f, 1.0, 1.0, &Options { n: Some(n), ..o }).is_err());
    }
    let w = weeks_expand(&mut f, 1.0, 1.0, &Options { n: Some(4096), ..o }).unwrap();
    assert!((w.eval(1.0).0.re - (-1.0f64).exp()).abs() < 1e-13);
    assert!(w.eval(f64::NAN).0.re.is_nan());
    let r = w.inversion(&[1.0, 1e5], &o).unwrap();
    assert_eq!((r.status[0], r.status[1]), (Status::Unverified, Status::OutOfRange));
    let stop = || true;
    assert_eq!(weeks_search(&mut f, 1.0, &Options { cancel: Some(&stop), ..o }), Err(Error::Cancelled));
}

#[test]
fn identities() {
    // shift: F(s + a) <-> e^(-a t) f(t); scaling: F(s/a)/a <-> f(a t); linearity; the transform of the result
    let zero = [C64::ZERO];
    let o = Options { singularities: &zero, abs_tol: 1e-10, rel_tol: 1e-10, ..Options::default() };
    let mut e = |s: C64| (-s.sqrt()).exp() / s;
    let base = talbot(&mut e, &[2.0], &o).unwrap().values[0].re;
    let shifted = talbot(&mut |s| e(s + c64(0.5, 0.0)), &[2.0], &Options { abscissa: Some(-0.5), singularities: &[], ..o }).unwrap().values[0].re;
    assert!((shifted - base * (-1.0f64).exp()).abs() < 1e-10);
    let scaled = talbot(&mut |s| e(s.scale(1.0 / 4.0)).scale(0.25), &[0.5], &o).unwrap().values[0].re;
    assert!((scaled - base).abs() < 1e-10);
    let sum = talbot(&mut |s| e(s) * c64(1.0, 2.0) + s.recip(), &[2.0], &Options { real: false, ..o }).unwrap().values[0];
    assert!((sum - (c64(1.0, 2.0).scale(base) + C64::ONE)).abs() < 1e-9);
    let mut inner = |t: f64| talbot(&mut e, &[t.clamp(1e-200, 1e200)], &o).map_or(c64(f64::NAN, 0.0), |r| r.values[0]);
    let back = forward(&mut inner, &[c64(1.5, 0.5)], &Options { n: Some(5), ..o }).unwrap().values[0];
    assert!((back - e(c64(1.5, 0.5))).abs() < 1e-8, "{back:?}");
}

#[test]
fn random_abuse() {
    // no panic, no silent NaN: random options and callbacks from the ends of the double range
    let mut x = 0x2545f4914f6cdd1du64;
    let mut next = move |n: u64| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x >> 16) % n
    };
    let odd = [0.0, 1.0, -1.0, 0.5, 1e-300, 1e300, -1e300, 5e-324, f64::MAX, 40.0, -700.0, 3e5, f64::NAN, f64::INFINITY];
    let (mut fine, mut refused) = (0, 0);
    for _ in 0..3000 {
        let mut pick = |k: u64| odd[next(k) as usize];
        let sing = [c64(pick(9), pick(12))];
        let (a, b, c) = (c64(pick(12), pick(12)), c64(pick(12), pick(12)), pick(4));
        let times = [pick(11).abs(), 1.0, pick(4)];
        let (len, m, kind) = (next(4) as usize, next(7) as usize, next(4) as usize);
        let o = Options {
            singularities: &sing[..next(2) as usize],
            abscissa: if next(3) == 0 { Some(odd[next(14) as usize]) } else { None },
            delay: [0.0, 0.0, 0.5, 1e300][next(4) as usize],
            real: next(2) == 0,
            abs_tol: [1e-8, 0.0, 1e300][next(3) as usize],
            n: if next(2) == 0 { Some([4usize, 8, 16, 30, 200][next(5) as usize]) } else { None },
            contour: [ContourKind::Cotangent, ContourKind::FixedTalbot, ContourKind::Parabola, ContourKind::Hyperbola][kind],
            window: [None, Some(1.0), Some(1e4)][next(3) as usize],
            ..Options::default()
        };
        match ALL[m](&mut |s| a / (s - b) + s.scale(c), &times[..len.min(3)], &o) {
            Ok(r) => {
                fine += 1;
                for k in 0..r.values.len() {
                    let good = matches!(r.status[k], Status::Converged | Status::Unverified | Status::SingleMethod);
                    assert!(!good || (r.values[k].is_finite() && r.errors[k].is_finite()), "{o:?} {r:?}", o = o.n);
                }
            }
            Err(e) => {
                refused += 1;
                assert!(!e.to_string().is_empty());
            }
        }
        let p = [c64(odd[next(12) as usize], odd[next(12) as usize]), a, b, sing[0], C64::ONE];
        for r in [
            Rational::from_coefficients(&p[..2], &p[next(3) as usize..]),
            Rational::from_poles(&p[..2], p[2], &[(p[3], 1 + next(5) as usize), (p[4], 2)]),
        ]
        .into_iter()
        .flatten()
        {
            let (v, e) = r.eval(times[0]);
            assert!(v.is_finite() || e == f64::INFINITY);
        }
        let (z, t) = ([p[0]], [0.0, times[0], times[0].max(1.0)]);
        if let Ok(r) = forward_samples(&t, &p[..3], Tail::Constant, &z, &o) {
            assert!(r.values[0].is_finite() || r.status[0] == Status::OutOfRange);
        }
        if next(20) == 0 {
            if let Ok(r) = forward(&mut |t| a.scale(1.0 / (1.0 + t)), &z, &Options { delay: 0.0, n: Some(3), ..o }) {
                assert!(r.values[0].is_finite() || r.status[0] == Status::OutOfRange);
            }
            let _ = weeks_search(&mut |s| a / (s - b), times[0], &Options { n: Some(8), ..o }).map(|w| w.eval(times[0]));
            let _ = final_value(&mut |s| a / (s - b), times[0], &o);
        }
    }
    assert!(fine > 300 && refused > 300, "{fine} {refused}");
}

fn sine(s: C64) -> C64 {
    (s * s + C64::ONE).recip()
}

#[test]
fn how_far_the_fourier_sums_reach() {
    let pair = [C64::I, -C64::I];
    let o = Options { singularities: &pair, abs_tol: 1e9, ..Options::default() };
    let outside = Status::SingularityOutside { index: 0 };
    // Euler chooses M up to 19: 2.5 * 19 = 47.5
    let at = |t| euler(&mut sine, &[t], &o).unwrap().status[0];
    assert_eq!((at(47.4), at(47.6)), (Status::Unverified, outside));
    // de Hoog: M, but never more than 28
    let at = |t| dehoog(&mut sine, &[t], &Options { n: Some(60), ..o }).unwrap().status[0];
    assert_eq!((at(27.9), at(28.1)), (Status::Unverified, outside));
    // M = 20, or 28 where the listed pair needs it: 2 (2 M + 1) nodes
    let nodes = |t| dehoog(&mut sine, &[t], &o).unwrap().evaluations;
    assert_eq!((nodes(19.9), nodes(20.1)), (82, 114));
}

#[test]
fn weeks_with_a_list_for_the_values_only() {
    let o = Options { n: Some(4), abscissa: Some(0.25), ..Options::default() };
    let far = [c64(-1.0, 0.0), c64(-0.1, 8.0)];
    let listed = Options { singularities: &far, ..o };
    let want = weeks_expand(&mut f, 0.75, 1.25, &listed).unwrap().eval(1.5).1;
    let w = weeks_expand(&mut f, 0.75, 1.25, &o).unwrap();
    assert!(w.eval(1.5).1 < want);
    assert_eq!(w.inversion(&[1.5], &listed).unwrap().errors[0], want);
    // N ln|w| = 16 ln(1 + 4/y^2) for N = 32, sigma = b = 1 and the pair +-iy; it is 2 at y = 5.48
    for (y, bad) in [(5.3, false), (5.7, true)] {
        let list = [c64(0.0, y), c64(0.0, -y)];
        let w = weeks_expand(&mut |s| (s * s + c64(y * y, 0.0)).recip(), 1.0, 1.0, &Options::default()).unwrap();
        let v = w.inversion(&[1.0], &Options { singularities: &list, ..Options::default() }).unwrap();
        assert_eq!(matches!(v.status[0], Status::SingularityOutside { .. }), bad, "{v:?}");
    }
    // high up, but damped by e^-40 at t = 1; by e^-20 only at t = 1/2
    let left = [c64(-40.0, 1e6), C64::ZERO];
    let w = weeks_expand(&mut |s| s.recip(), 1.0, 1.0, &Options::default()).unwrap();
    let v = w.inversion(&[1.0, 0.5], &Options { singularities: &left, ..Options::default() }).unwrap();
    assert!(!matches!(v.status[0], Status::SingularityOutside { .. }) && v.status[1] == Status::SingularityOutside { index: 0 }, "{v:?}");
    // the delay is that of the expansion
    let w = weeks_expand(&mut f, 1.0, 1.0, &Options { delay: 1.0, ..Options::default() }).unwrap();
    let v = w.inversion(&[0.5, 1.0], &Options::default()).unwrap();
    assert_eq!((v.values[0], v.status[0], v.status[1]), (C64::ZERO, Status::Converged, Status::AtJump));
}

#[test]
fn factors_beyond_the_doubles() {
    // f = v on [800, 801]: e^(-800) is 0 and e^800 infinite, their products with v are neither
    let (o, ln) = (Options { abs_tol: 0.0, ..Options::default() }, 300.0 * std::f64::consts::LN_10);
    for (v, s, want) in [(1e300, 1.0, (ln - 800.0).exp() * (1.0 - (-1f64).exp())), (1e-300, -1.0, (800.0 - ln).exp() * (1f64.exp() - 1.0))] {
        let r = forward_samples(&[800.0, 801.0], &[c64(v, 0.0); 2], Tail::None, &[c64(s, 0.0)], &o).unwrap();
        assert!((r.values[0].re / want - 1.0).abs() < 1e-11, "{r:?} instead of {want:e}");
    }
    // only what is missing beyond 40 time constants does not matter
    let r = forward(&mut |t| c64(if t < 30.0 { (-t).exp() } else { f64::NAN }, 0.0), &[C64::ONE], &Options::default());
    assert!(matches!(r, Err(Error::NonFiniteFunction { t }) if t >= 30.0), "{r:?}");
    for kind in [ContourKind::Hyperbola, ContourKind::Parabola] {
        assert!(Contour::new(kind, 8, 1.0, 1.0, 0.0, -0.1).is_err());
    }
}
