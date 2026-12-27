//! Traps, limits and bad input.
mod common;
use common::*;
use common::{solve, solve_fixed};
use ode_rosenbrock::*;

type Out = Result<Solution, Error<std::convert::Infallible>>;
fn go(m: Method, t: (f64, f64), y0: &[f64], o: &Options, f: impl FnMut(f64, &[f64], &mut [f64])) -> Out {
    solve(&mut Fun(f), m, t.0, t.1, y0, o)
}
fn tol(r: f64) -> Options {
    Options { rtol: r, atol: Tol::Scalar(r), ..Options::default() }
}
fn stop(r: &Out) -> Stop {
    match r {
        Err(Error::Stopped(w, _)) => *w,
        other => panic!("{other:?}"),
    }
}

/// The decay must not be stepped over: by default, and with a first step of the whole interval.
#[test]
fn fast_decay() {
    let d = Options::default();
    let long = Options { first_step: Some(1.0), max_step: Some(1.0), ..d.clone() };
    for m in METHODS {
        for l in [1.0, 30.0, 1e3, 1e5, 1e6, 1e8, 1e12, 1e20, 1e100, 1e300] {
            for (o, limit) in [(&d, 1e-3), (&long, 2e-3)] {
                let s = go(m, (0.0, 1.0), &[1.0], o, |_, y, o| o[0] = -l * y[0]).unwrap();
                assert!((s.y_end[0] - (-l).exp()).abs() < limit, "{m:?} {l:e} {:?}", s.y_end);
                // the default start resolves the decay
                if *o == d && l > 1e4 {
                    assert!(s.steps[0].to * l < 0.5 && s.y_end[0].abs() < 1e-8);
                }
            }
        }
        // t = 1 can't resolve 1e-20: an answer in tolerance or none
        match go(m, (1.0, 2.0), &[1.0], &d, |_, y, o| o[0] = -1e20 * y[0]) {
            Ok(s) => assert!(s.y_end[0].abs() < 1e-3),
            e => assert_eq!(stop(&e), Stop::StepTooSmall),
        }
        // a slow start that leaves a stiff equilibrium
        let s = go(m, (0.0, 1.0), &[0.0], &d, |t, y, o| o[0] = -1e6 * (y[0] - t * t * t)).unwrap();
        assert!((s.y_end[0] - 1.0).abs() < 1e-3);
    }
}

/// Why ROS3P has a second estimate: the published one is 0 for y' = J y whatever the step.
#[test]
fn ros3p_estimate_sees_linear_problems() {
    for h in [0.1, 1.0, 100.0] {
        let f = |_: f64, y: &[f64], o: &mut [f64]| o[0] = -3.0 * y[0];
        let s = solve_fixed(&mut Fun(f), Method::Ros3p, 0.0, h, &[1.0], 1, &tol(1e-3)).unwrap();
        let truth = (s.y_end[0] - (-3.0 * h).exp()).abs() / 2e-3;
        println!("h {h}: estimate {:.3e}, truth {truth:.3e} tolerances", s.steps[0].error);
        assert!(s.steps[0].error > 0.4 * truth && s.steps[0].error > 1.0);
    }
}

#[test]
fn growth() {
    let d = Options::default();
    for m in METHODS {
        // far below atol, growing like exp(100 t)
        for y0 in [1e-10, 1e-30] {
            let s = go(m, (0.0, 1.0), &[y0], &d, |_, y, o| o[0] = 100.0 * y[0]).unwrap();
            // the rate to 10 %, and the sign
            assert!(((s.y_end[0] / y0).ln() / 100.0 - 1.0).abs() < 0.1, "{m:?} {:?}", s.y_end);
            assert!(s.stats.limited > 0);
        }
        // the same without the check: Rodas5P and the others may step over it
        let off = Options { growth_check: false, ..d.clone() };
        let s = go(m, (0.0, 1.0), &[1e-30], &off, |_, y, o| o[0] = 100.0 * y[0]).unwrap();
        println!("{m:?} without the check: {:e}", s.y_end[0]);
        // f_y singular (y1 + y2 + y3 constant) and differences: no false alarm in 1e11 seconds
        let o = Options { rtol: 1e-4, atol: Tol::Vector(vec![1e-8, 1e-12, 1e-8]), ..d.clone() };
        let s = go(m, (0.0, 4e10), &[1.0, 0.0, 0.0], &o, |_, y, o| {
            o[0] = -0.04 * y[0] + 1e4 * y[1] * y[2];
            o[2] = 3e7 * y[1] * y[1];
            o[1] = -o[0] - o[2];
        }).unwrap();
        println!("{m:?} {:?} {:?}", s.y_end, s.stats);
        assert_eq!(s.stats.failed, 0);
        assert!((s.y_end[0] / 5.208e-8 - 1.0).abs() < 0.05);
        // blow-up at t = 1
        let r = go(m, (0.0, 2.0), &[1.0], &d, |_, y, o| o[0] = y[0] * y[0]);
        let Err(Error::Stopped(Stop::StepTooSmall, s)) = &r else { panic!("{r:?}") };
        assert!((s.t_end - 1.0).abs() < 0.01);
    }
}

/// A wrong Jacobian costs steps, and ROS3P and Rodas5P their order, but no step passes with a wrong result.
#[test]
fn wrong_jacobians() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| {
        o[0] = y[1];
        o[1] = (1.0 - y[0] * y[0]) * y[1] - y[0] + t.sin();
    };
    let right = |y: &[f64]| [0.0, 1.0, -2.0 * y[0] * y[1] - 1.0, 1.0 - y[0] * y[0]];
    let truth = go(Method::Rodas5p, (0.0, 10.0), &[2.0, 0.0], &tol(1e-12), f).unwrap().y_end;
    for m in METHODS {
        for r in [1e-3, 1e-6] {
            for kind in 0..6 {
                let mut rng = Rng(9);
                let jac = move |_: f64, y: &[f64], j: &mut [f64]| {
                    let a = right(y);
                    for i in 0..4 {
                        j[i] = match kind {
                            0 => a[i],
                            1 => 0.0,
                            2 => 2.0 * a[i],
                            3 => a[[0, 2, 1, 3][i]],
                            4 => -a[i],
                            _ => rng.s(5.0),
                        };
                    }
                };
                let checked = solve(&mut FunJac(f, jac.clone()), m, 0.0, 10.0, &[2.0, 0.0], &tol(r));
                assert_eq!(matches!(checked, Err(Error::Jacobian { .. })), kind > 0);
                let o = Options { max_steps: Some(1_000_000), jacobian_check: false, ..tol(r) };
                let s = solve(&mut FunJac(f, jac), m, 0.0, 10.0, &[2.0, 0.0], &o).unwrap();
                let e = (0..2).map(|i| (s.y_end[i] - truth[i]).abs()).fold(0.0, f64::max);
                println!("{m:?} tol {r:e} Jacobian {kind}: error {:.1} tol, {} steps", e / r, s.stats.steps);
                // every step is within the tolerance, so the sum is what can be asked for
                assert!(e < r * s.stats.steps as f64, "{m:?} {kind} {e:e}");
                assert!(kind > 0 || m == Method::Ode23s || e < 3.0 * r);
            }
        }
    }
}

/// Units and offsets that spoil simple difference quotients.
#[test]
fn differences() {
    for m in METHODS {
        // y in units of 1e-12 with an absolute tolerance that suits it, beside a component of 1e6
        let o = Options { atol: Tol::Vector(vec![1e-18, 1.0]), ..tol(1e-6) };
        let s = go(m, (0.0, 1.0), &[1e-12, 1e6], &o, |_, y, o| {
            o[0] = -1e4 * (y[0] - 1e-18 * y[1]);
            o[1] = -y[1];
        }).unwrap();
        let y = 1e6 * (-1f64).exp();
        assert!((s.y_end[1] / y - 1.0).abs() < 1e-3, "{:?}", s.y_end);
        assert!((s.y_end[0] / (1e-18 * y * 1e4 / (1e4 - 1.0)) - 1.0).abs() < 1e-3, "{:?}", s.y_end);
        // a large constant in f hides small increments
        let s = go(m, (0.0, 5.0), &[0.0], &tol(1e-6), |_, y, o| o[0] = ((101325.0 + 10.0 * (1.0 - y[0])) - 101325.0) * 3.0).unwrap();
        assert!((s.y_end[0] - 1.0).abs() < 1e-5, "{:?}", s.y_end);
        // sqrt at the edge of its domain: y = (1 - t)^2 / 4 ... only y >= 0
        let s = go(m, (0.0, 1.0), &[0.0], &tol(1e-6), |_, y, o| o[0] = 1.0 - y[0].sqrt()).unwrap();
        assert!(s.y_end[0] > 0.0 && s.y_end[0] < 1.0);
        // huge and tiny y
        for y0 in [1e200, 1e-200, -1e300] {
            let o = Options { atol: Tol::Scalar(0.0), ..tol(1e-6) };
            let s = go(m, (0.0, 1.0), &[y0], &o, |_, y, o| o[0] = -y[0]).unwrap();
            assert!((s.y_end[0] / y0 - (-1f64).exp()).abs() < 1e-4);
        }
    }
}

/// A Jacobian that is far too large holds y still: without the check nothing is seen.
#[test]
fn a_jacobian_that_freezes_the_solution() {
    let system = || FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0], |_: f64, _: &[f64], j: &mut [f64]| j[0] = -1e12);
    for m in METHODS {
        let r = solve(&mut system(), m, 0.0, 1.0, &[1.0], &tol(1e-3));
        assert!(matches!(r, Err(Error::Jacobian { row: 0, .. })), "{r:?}");
        let s = solve(&mut system(), m, 0.0, 1.0, &[1.0], &Options { jacobian_check: false, ..tol(1e-3) }).unwrap();
        println!("{m:?}: y(1) = {} without the check", s.y_end[0]);
    }
    // right Jacobians that the check must let through: kinks, edges of the domain, other units, a zero start
    let d = tol(1e-4);
    type J = fn(f64, &[f64], &mut [f64]);
    let cases: [(J, J, [f64; 2]); 5] = [
        (|_, y, o| { o[0] = -y[0].abs(); o[1] = -y[1]; }, |_, y, j| { j[0] = -y[0].signum(); j[3] = -1.0; }, [0.0, 1.0]),
        (|_, y, o| { o[0] = -y[0].sqrt() * y[1]; o[1] = 0.0; }, |_, y, j| { j[0] = -0.5 * y[1] / y[0].sqrt(); j[1] = -y[0].sqrt(); }, [1e-3, 1.0]),
        (|_, y, o| { o[0] = -1e4 * y[0] + 1e-26 * y[1]; o[1] = -y[1]; }, |_, _, j| { j[0] = -1e4; j[1] = 1e-26; j[3] = -1.0; }, [1e-20, 1e10]),
        (|_, y, o| { o[0] = 1.0 - y[0] * y[0]; o[1] = y[0] - y[1]; }, |_, y, j| { j[0] = -2.0 * y[0]; j[2] = 1.0; j[3] = -1.0; }, [0.0, 0.0]),
        (|_, y, o| { o[0] = 1e9 * (y[1] - y[0]); o[1] = -y[0]; }, |_, _, j| { j[0] = -1e9; j[1] = 1e9; j[2] = -1.0; }, [1.0, 1.0]),
    ];
    for m in METHODS {
        for (k, (f, j, y0)) in cases.iter().enumerate() {
            let r = solve(&mut FunJac(f, j), m, 0.0, 0.01, y0, &d);
            assert!(r.is_ok(), "{m:?} {k}: {r:?}");
            let r = solve(&mut Fun(f), m, 0.0, 0.01, y0, &d);
            assert!(r.is_ok(), "{m:?} {k}, differences: {r:?}");
        }
    }
}

/// f computed in single precision: the difference quotients are mostly noise.
#[test]
fn noisy_f() {
    for m in METHODS {
        for l in [1.0f32, 1e2, 1e4] {
            let o = Options { max_steps: Some(200_000), ..tol(1e-3) };
            let s = go(m, (0.0, 3.0), &[0.0], &o, |t, y, o| o[0] = f64::from(-l * (y[0] as f32 - (t as f32).cos()))).unwrap();
            // the same with a noise of 1e-7 that never repeats
            let mut r = Rng(3);
            let noisy = go(m, (0.0, 3.0), &[0.0], &o, |t, y, o| o[0] = -f64::from(l) * (y[0] - t.cos() + r.s(1e-7)));
            println!("noise: {:?}", noisy.as_ref().map(|s| (s.y_end[0], s.stats)).map_err(|e| e.to_string()));
            let k = f64::from(l);
            let want = (k * k * 3f64.cos() + k * 3f64.sin() - k * k * (-3.0 * k).exp()) / (1.0 + k * k);
            println!("{m:?} L {l:e}: error {:.2} tol, {:?}", (s.y_end[0] - want).abs() / 1e-3, s.stats);
            assert!((s.y_end[0] - want).abs() < 5e-3);
            if let Ok(s) = noisy {
                assert!((s.y_end[0] - want).abs() < 5e-3, "{:?} for {want}", s.y_end);
            }
        }
    }
}

#[test]
fn jumps_pulses_and_nan() {
    for m in METHODS {
        let s = go(m, (0.0, 2.0), &[0.0], &tol(1e-6), |t, y, o| o[0] = if t < 1.234 { 1.0 } else { -50.0 * y[0] }).unwrap();
        let want = 1.234 * (-50.0 * (2.0 - 1.234f64)).exp();
        assert!((s.y_end[0] - want).abs() < 1e-5, "{:?}", s.y_end);
        // SPEC.md, "Known limits": a pulse of width 1e-3 is seen with max_step, not without
        let pulse = |t: f64, _: &[f64], o: &mut [f64]| o[0] = (-((t - 5.3) / 1e-3).powi(2)).exp();
        let want = 1e-3 * std::f64::consts::PI.sqrt();
        let s = go(m, (0.0, 10.0), &[0.0], &tol(1e-6), pulse).unwrap();
        assert!(s.y_end[0].abs() < 1e-9);
        let s = go(m, (0.0, 10.0), &[0.0], &Options { max_step: Some(2e-3), ..tol(1e-6) }, pulse).unwrap();
        assert!((s.y_end[0] - want).abs() < 1e-5, "{m:?} {:e}", s.y_end[0] - want);
        assert!(s.steps.iter().all(|s| s.to - s.from <= 2e-3 + 1e-14));
        // NaN from t = 1 on
        let r = go(m, (0.0, 2.0), &[1.0], &tol(1e-4), |t, y, o| o[0] = if t > 1.0 { f64::NAN } else { -y[0] });
        let Err(Error::Stopped(Stop::NotFinite, s)) = &r else { panic!("{r:?}") };
        assert!(s.t_end <= 1.0 && s.t_end > 1.0 - 1e-10, "{}", s.t_end);
        assert_eq!(s.t.last(), Some(&s.t_end));
        for bad in [f64::NAN, f64::INFINITY] {
            assert_eq!(go(m, (0.0, 1.0), &[1.0], &tol(1e-4), |_, _, o| o[0] = bad), Err(Error::StartNotFinite));
        }
        // a Jacobian that isn't finite later on
        let r = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0], |t: f64, _: &[f64], j: &mut [f64]| j[0] = if t > 0.5 { f64::NAN } else { -1.0 }), m, 0.0, 1.0, &[1.0], &tol(1e-4));
        assert_eq!(stop(&r), Stop::NotFinite);
    }
}

#[test]
fn both_directions_and_no_length() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0] * t.cos();
    for m in METHODS {
        let o = Options { dense: true, ..tol(1e-6) };
        let s = go(m, (3.0, -1.0), &[1.0], &o, f).unwrap();
        assert!((s.y_end[0] - (3f64.sin() - (-1f64).sin()).exp()).abs() < 2e-3);
        assert!(s.t.windows(2).all(|w| w[1] < w[0]) && s.t.last() == Some(&-1.0));
        let d = s.dense.unwrap();
        assert_eq!(d.range(), Some((3.0, -1.0)));
        assert!((d.eval(0.5).unwrap()[0] - (3f64.sin() - 0.5f64.sin()).exp()).abs() < 2e-3);
        assert!(d.eval(3.1).is_none() && d.eval(f64::NAN).is_none());

        let mut calls = 0;
        let s = go(m, (2.0, 2.0), &[7.0], &o, |_, _, _| calls += 1).unwrap();
        assert_eq!((s.t, s.y, s.t_end, s.y_end, calls), (vec![2.0], vec![vec![7.0]], 2.0, vec![7.0], 0));
        assert_eq!(s.dense.unwrap().range(), None);
        let o = Options { output: Output::Times(vec![2.0, 2.0]), ..o };
        assert_eq!(go(m, (2.0, 2.0), &[7.0], &o, f).unwrap().t, vec![2.0, 2.0]);
    }
}

#[test]
fn output_times() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o[0] = -5.0 * (y[0] - t.cos());
    for m in METHODS {
        let steps = go(m, (0.0, 3.0), &[0.0], &tol(1e-5), f).unwrap();
        let on = steps.t[7];
        // on a step, between, twice, at both ends, next to a step
        let times = vec![0.0, 0.0, on.next_down(), on, on, on.next_up(), 1.7, 2.9999, 3.0];
        let s = go(m, (0.0, 3.0), &[0.0], &Options { output: Output::Times(times.clone()), ..tol(1e-5) }, f).unwrap();
        assert_eq!(s.t, times);
        assert_eq!(s.y[0], vec![0.0]);
        assert_eq!(s.y[3], s.y[4]);
        assert_eq!(s.y[8], s.y_end);
        assert!((s.y[2][0] - s.y[3][0]).abs() < 1e-13 && (s.y[5][0] - s.y[3][0]).abs() < 1e-13);
        if m != Method::Rodas5p {
            // the times don't move the steps, and a time on a step gives the step's own value
            assert_eq!(s.steps, steps.steps);
            assert_eq!(s.y[3], steps.y[7]);
        }
        // the dense output agrees with both
        let d = go(m, (0.0, 3.0), &[0.0], &Options { dense: true, output: Output::Steps { refine: 3 }, ..tol(1e-5) }, f).unwrap();
        assert_eq!(d.t.len(), 3 * d.steps.len() + 1);
        let e = d.dense.as_ref().unwrap();
        for (t, y) in d.t.iter().zip(&d.y) {
            assert!((e.eval(*t).unwrap()[0] - y[0]).abs() < 1e-13);
        }
        for i in 0..=300 {
            let t = i as f64 / 100.0;
            // y = (25 cos t + 5 sin t - 25 e^(-5t)) / 26
            let want = (25.0 * t.cos() + 5.0 * t.sin() - 25.0 * (-5.0 * t).exp()) / 26.0;
            assert!((e.eval(t).unwrap()[0] - want).abs() < 5e-4, "{m:?} {t}");
        }
        for (bad, t) in [(vec![-0.1], 3.0), (vec![3.1], 3.0), (vec![1.0, 0.5], 3.0), (vec![f64::NAN], 3.0), (vec![1.0], -3.0), (vec![-1.0, 0.0], -3.0)] {
            assert_eq!(go(m, (0.0, t), &[0.0], &Options { output: Output::Times(bad), ..tol(1e-5) }, f), Err(Error::Input(BadInput::Times)));
        }
        assert!(go(m, (0.0, 3.0), &[0.0], &Options { output: Output::Times(vec![]), ..tol(1e-5) }, f).unwrap().t.is_empty());
    }
}

/// Large t: the spacing of the numbers is 2.4e-7 at 1.7e9.
#[test]
fn spacing_of_t() {
    let t0 = 1.7e9;
    for m in METHODS {
        let s = go(m, (t0, t0 + 10.0), &[1.0], &tol(1e-4), |_, y, o| o[0] = -y[0]).unwrap();
        assert!((s.y_end[0] - (-10f64).exp()).abs() < 1e-3);
        // a decay in 1e-9 s can't be resolved there
        match go(m, (t0, t0 + 10.0), &[1.0], &tol(1e-4), |_, y, o| o[0] = -1e9 * y[0]) {
            Ok(s) => assert!(s.y_end[0].abs() < 1e-3),
            e => assert_eq!(stop(&e), Stop::StepTooSmall),
        }
        // intervals of 1, 5 and 100 spacings
        for k in [1.0, 5.0, 100.0] {
            let t1 = t0 + k * 2f64.powi(-22);
            let s = go(m, (t0, t1), &[1.0], &tol(1e-4), |_, y, o| o[0] = -y[0]).unwrap();
            assert!((s.y_end[0] - (-(t1 - t0)).exp()).abs() < 1e-8);
            assert_eq!(s.t_end, t1);
        }
        for w in [0.0, 1e-300, 5e-324] {
            let s = go(m, (0.0, w), &[1.0], &tol(1e-4), |_, y, o| o[0] = -y[0]).unwrap();
            assert_eq!(s.y_end, vec![1.0]);
        }
    }
}

#[test]
fn limits() {
    let decay = |_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0];
    for m in METHODS {
        let r = go(m, (0.0, 10.0), &[1.0], &Options { max_steps: Some(5), ..tol(1e-4) }, decay);
        let Err(Error::Stopped(Stop::MaxSteps, s)) = r else { panic!() };
        assert!(s.steps.len() <= 5 && s.y.len() == s.steps.len() + 1 && s.t_end > 0.0);
        // more than the 10^5 steps that were the default limit once, and more values in a step than the 10^4 that were
        if m == Method::Ode23s {
            let o = Options { max_step: Some(8e-5), output: Output::None, ..tol(1e-4) };
            assert!(go(m, (0.0, 10.0), &[1.0], &o, decay).unwrap().stats.steps > 100_000);
            let o = Options { output: Output::Steps { refine: 20_000 }, ..tol(1e-4) };
            let s = go(m, (0.0, 0.1), &[1.0], &o, decay).unwrap();
            assert_eq!(s.t.len(), 20_000 * s.steps.len() + 1);
        }
        // y stays 0 with atol = 0; a y that leaves 0 does not fit
        let zero = Options { atol: Tol::Scalar(0.0), ..tol(1e-4) };
        assert_eq!(go(m, (0.0, 1.0), &[0.0], &zero, decay).unwrap().y_end, vec![0.0]);
        let s = go(m, (0.0, 1.0), &[0.0], &zero, |_, _, o| o[0] = 1.0);
        println!("{m:?} {:?}", s.as_ref().map(|s| s.y_end[0]));
        // rtol below 100 rounding units is raised
        let s = go(m, (0.0, 1e-3), &[1.0], &Options { rtol: 1e-20, ..tol(1e-12) }, decay).unwrap();
        assert_eq!(s.rtol, 100.0 * f64::EPSILON);
    }
    // W = 1 - h gamma lambda = 0 with the growth check off
    let g = Method::Ode23s.tableau().gamma;
    let o = Options { growth_check: false, first_step: Some(1.0), max_step: Some(1.0), ..tol(1e-4) };
    let s = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = y[0] / g, |_: f64, _: &[f64], j: &mut [f64]| j[0] = 1.0 / g), Method::Ode23s, 0.0, 1.0, &[1.0], &o).unwrap();
    assert!(s.stats.failed > 0 && (s.y_end[0] / (1.0 / g).exp() - 1.0).abs() < 0.02);
}

#[test]
fn bad_input() {
    use BadInput::*;
    let f = |_: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(y);
    let d = Options::default();
    let nan = f64::NAN;
    let try_ = |t0, tf, y0: &[f64], o: &Options| match go(Method::Ros3p, (t0, tf), y0, o, f) {
        Err(Error::Input(b)) => Some(b),
        Ok(_) => None,
        Err(e) => panic!("{e:?}"),
    };
    assert_eq!(try_(0.0, 1.0, &[1.0], &d), None);
    assert_eq!(try_(0.0, 1.0, &[], &d), Some(Size));
    // (2000 was the most once)
    assert_eq!(try_(0.0, 0.0, &vec![0.0; 2100], &d), None);
    for (a, b, y) in [(nan, 1.0, 1.0), (0.0, f64::INFINITY, 1.0), (-1e308, 1e308, 1.0), (0.0, 1.0, nan), (0.0, 1.0, f64::INFINITY)] {
        assert_eq!(try_(a, b, &[y], &d), Some(Value));
    }
    for x in [nan, -1.0, 0.0, f64::INFINITY] {
        assert_eq!(try_(0.0, 1.0, &[1.0], &Options { rtol: x, ..d.clone() }), Some(Value));
    }
    for x in [nan, -1.0, 0.0] {
        assert_eq!(try_(0.0, 1.0, &[1.0], &Options { first_step: Some(x), ..d.clone() }), Some(Value));
        assert_eq!(try_(0.0, 1.0, &[1.0], &Options { max_step: Some(x), ..d.clone() }), Some(Value));
        assert_eq!(try_(0.0, 1.0, &[1.0], &Options { first_step_most: Some(x), ..d.clone() }), Some(Value));
    }
    assert_eq!(try_(0.0, 1.0, &[1.0], &Options { atol: Tol::Scalar(-1.0), ..d.clone() }), Some(Value));
    assert_eq!(try_(0.0, 1.0, &[1.0], &Options { atol: Tol::Vector(vec![1.0, 1.0]), ..d.clone() }), Some(Length));
    assert_eq!(try_(0.0, 1.0, &[1.0], &Options { mass: Some(vec![]), ..d.clone() }), Some(Length));
    assert_eq!(try_(0.0, 1.0, &[1.0], &Options { mass: Some(vec![nan]), ..d.clone() }), Some(Value));
    assert_eq!(try_(0.0, 1.0, &[1.0], &Options { output: Output::Steps { refine: 0 }, ..d.clone() }), Some(Value));
    assert_eq!(solve_fixed(&mut Fun(f), Method::Ros3p, 0.0, 1.0, &[1.0], 0, &d), Err(Error::Input(Value)));
    for m in [vec![0.0; 4], vec![1.0, 2.0, 2.0, 4.0], vec![1.0, 1.0, 1.0, 1.0 + 1e-16], vec![1.0, 0.0, 0.0, 0.0]] {
        assert_eq!(go(Method::Rodas5p, (0.0, 1.0), &[1.0, 1.0], &Options { mass: Some(m), ..d.clone() }, f), Err(Error::MassSingular));
    }
    // more steps than numbers between t0 and tf
    let r = solve_fixed(&mut Fun(f), Method::Ros3p, 1.0, 1.0 + 1e-15, &[1.0], 100, &d);
    assert_eq!(stop(&r), Stop::StepTooSmall);
}

/// The caller's own errors come back at once.
#[test]
fn errors_of_the_caller() {
    struct S(usize, usize);
    impl System for S {
        type Error = usize;
        fn rhs(&mut self, _: f64, y: &[f64], o: &mut [f64]) -> Result<(), usize> {
            self.0 += 1;
            o[0] = -y[0];
            if self.0 == self.1 { Err(self.0) } else { Ok(()) }
        }
    }
    for m in METHODS {
        for k in 1..50 {
            assert_eq!(solve(&mut S(0, k), m, 0.0, 1.0, &[1.0], &tol(1e-3)), Err(Error::User(k)));
        }
    }
}

/// The step after a refused one is not longer than that one.
#[test]
fn no_growth_after_a_refusal() {
    for m in METHODS {
        let mut log = vec![];
        let f = |t: f64, y: &[f64], o: &mut [f64]| {
            log.push(t);
            (o[0], o[1]) = (y[1], 300.0 * (1.0 - y[0] * y[0]) * y[1] - y[0]);
        };
        let j = |_: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[0.0, 1.0, -600.0 * y[0] * y[1] - 1.0, 300.0 * (1.0 - y[0] * y[0])]);
        let o = Options { autonomous: true, ..Options::default() };
        let s = solve(&mut FunJac(f, j), m, 0.0, 600.0, &[2.0, 0.0], &o).unwrap();
        let mut seen = 0;
        for w in s.steps.windows(2) {
            // from the same start, f was asked for beyond the end of the step first: a longer step was refused
            let Some(i) = log.iter().position(|t| *t == w[0].from) else { continue };
            if log[i..].iter().take_while(|t| **t != w[0].to).any(|t| *t > w[0].to) && w[1].to < 600.0 {
                seen += 1;
                assert!(w[1].to - w[1].from <= (w[0].to - w[0].from) * (1.0 + 1e-9), "{m:?} {w:?}");
            }
        }
        assert!(seen > 1, "{m:?} {seen}");
    }
}

/// Jacobians whose rows cancel along +-1: far too large ones are noticed, right ones are kept.
#[test]
fn coupled_jacobians() {
    for m in METHODS {
        for n in [2, 3, 8, 40] {
            for c in [-1e9, 1e6, -1e4] {
                let wrong = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o.iter_mut().zip(y).for_each(|(o, y)| *o = -y), |_: f64, _: &[f64], j: &mut [f64]| j.fill(c)), m, 0.0, 1.0, &vec![1.0; n], &tol(1e-3));
                assert!(matches!(wrong, Err(Error::Jacobian { .. })), "{m:?} {n} {c:e}");
                // y' = c (y1 + .. + yn) (1, .., 1) - y, stiff and right
                let c = -c.abs();
                let f = move |_: f64, y: &[f64], o: &mut [f64]| {
                    let s: f64 = y.iter().sum();
                    o.iter_mut().zip(y).for_each(|(o, y)| *o = c * s - y);
                };
                let j = move |_: f64, _: &[f64], j: &mut [f64]| {
                    j.fill(c);
                    j.iter_mut().step_by(n + 1).for_each(|j| *j -= 1.0);
                };
                let y0: Vec<f64> = (0..n).map(|i| (i as f64).cos()).collect();
                let mean = y0.iter().sum::<f64>() / n as f64;
                let s = solve(&mut FunJac(f, j), m, 0.0, 1.0, &y0, &tol(1e-5)).unwrap();
                for (y, y0) in s.y_end.iter().zip(&y0) {
                    assert!((y - (y0 - mean) * (-1f64).exp()).abs() < 1e-3, "{m:?} {n} {c:e} {y}");
                }
            }
        }
    }
}
