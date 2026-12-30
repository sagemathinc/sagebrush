use implicit_dae_bdf::*;
use std::convert::Infallible;

type R = Result<(), Infallible>;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} {b}");
}
fn tight(r: f64, a: f64) -> Options {
    Options { rtol: Tol::Scalar(r), atol: Tol::Scalar(a), ..Options::default() }
}
fn steps(t0: f64, end: f64) -> Output {
    Output::Steps { t0, end, refine: 1 }
}
fn robertson(_: f64, y: &[f64], p: &[f64], r: &mut [f64]) -> R {
    r[0] = p[0] + 0.04 * y[0] - 1e4 * y[1] * y[2];
    r[1] = p[1] - 0.04 * y[0] + 1e4 * y[1] * y[2] + 3e7 * y[1] * y[1];
    r[2] = y[0] + y[1] + y[2] - 1.0;
    Ok(())
}
const Y0: [f64; 3] = [1.0, 0.0, 0.0];
const P0: [f64; 3] = [-0.04, 0.04, 0.0];

#[test]
fn robertson_at_40() {
    let o = Options { atol: Tol::Vector(vec![1e-10, 1e-14, 1e-10]), ..tight(1e-9, 0.0) };
    let s = solve(robertson, Jacobian::Differences, None, &Y0, &P0, &Output::Times(vec![0.0, 0.4, 40.0]), &o).unwrap();
    let y = &s.y[2];
    println!("{y:?} {:?}", s.stats);
    near(y[0], 0.715827069, 2e-9);
    near(y[1], 9.18553476e-6, 1e-13);
    near(y[2], 0.284163746, 2e-9);
    assert_eq!((s.end, s.start.index), (End::Reached, LocalIndex::One));
}

#[test]
fn a_slow_decay_over_a_long_time() {
    // y1' = -y1 y3, y2' = -1e4 (y2 - y1) - y1^2, y1 + y2 = 2 y3: all three are 1/(1 + t)
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = p[0] + y[0] * y[2];
        r[1] = p[1] + 1e4 * (y[1] - y[0]) + y[0] * y[0];
        r[2] = y[0] + y[1] - 2.0 * y[2];
        Ok(())
    };
    let o = Options { atol: Tol::Vector(vec![1e-9, 1e-10, 1e-9]), norm: Norm::Max, ..tight(1e-4, 0.0) };
    let s = solve(f, Jacobian::Differences, None, &[1.0; 3], &[-1.0; 3], &steps(0.0, 1e5), &o).unwrap();
    println!("to 1e5: {:?}", s.stats);
    assert_eq!((s.end, s.start.index), (End::Reached, LocalIndex::One));
    assert!(s.t.len() < 400, "{}", s.t.len());
    for (t, y) in s.t.iter().zip(&s.y) {
        let want = 1.0 / (1.0 + t);
        y.iter().for_each(|&y| near(y, want, 5e-3 * want + 1e-8));
        near(y[0] + y[1] - 2.0 * y[2], 0.0, 1e-4 * want + 1e-9);
    }
}

#[test]
fn linear_index_one() {
    // y1' = -y1 + y2, 0 = y2 - sin t: y1 = (sin t - cos t)/2 + (y1(0) + 1/2) e^-t
    for norm in [Norm::Rms, Norm::Max, Norm::Whole] {
        for (end, c) in [(5.0, 1.5), (-1.0, 1.5)] {
            let o = Options { norm, dense: true, ..tight(1e-9, 1e-11) };
            let s = solve(|t, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] - y[1]; r[1] = y[1] - t.sin(); Ok(()) }, Jacobian::Differences, None, &[1.0, 0.0], &[-1.0, 0.0], &steps(0.0, end), &o).unwrap();
            let exact = |t: f64| (t.sin() - t.cos()) / 2.0 + c * (-t).exp();
            for (t, y) in s.t.iter().zip(&s.y) {
                near(y[0], exact(*t), 3e-7);
                near(y[1], t.sin(), 1e-9);
            }
            let d = s.dense.as_ref().unwrap();
            assert_eq!(d.range(), Some((0.0, end)));
            for i in 0..=1000 {
                let t = end * i as f64 / 1000.0;
                let (y, yp) = d.eval(t).unwrap();
                near(y[0], exact(t), 3e-7);
                near(yp[0], -y[0] + y[1], 1e-5);
            }
            assert_eq!(d.eval(end * 1.01), None);
            assert_eq!(d.eval(f64::NAN), None);
        }
    }
}

#[test]
fn a_cubic_in_the_slope() {
    // y'^3 + y' = exp(-3 y) + exp(-y) has the one real root y' = exp(-y), so y = ln(1 + t)
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = p[0].powi(3) + p[0] - (-3.0 * y[0]).exp() - (-y[0]).exp();
        Ok(())
    };
    let s = solve(f, Jacobian::Differences, None, &[0.0], &[1.0], &steps(0.0, 10.0), &Options::default()).unwrap();
    for (t, y) in s.t.iter().zip(&s.y) {
        near(y[0], t.ln_1p(), 2e-2);
    }
    let s = solve(f, Jacobian::Differences, None, &[0.0], &[1.0], &steps(0.0, 10.0), &tight(1e-10, 1e-10)).unwrap();
    near(s.y.last().unwrap()[0], 11f64.ln(), 1e-8);
}

#[test]
fn slopes() {
    let e = |k: usize, m: usize| -> f64 {
        let h = 1.0 / m as f64;
        let past: Vec<Vec<f64>> = (0..=k).map(|i| vec![(i as f64 * h).exp()]).collect();
        let (y, yp) = fixed_step(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) }, 0.0, h, m, &past).unwrap();
        near(yp[0], -y[0], 1e-12);
        (y[0] - (-1f64).exp()).abs()
    };
    for k in 1..=5 {
        let m = if k < 4 { 320 } else { 80 };
        let s = (e(k, m) / e(k, 2 * m)).log2();
        println!("order {k}: observed {s:.3}");
        near(s, k as f64, 0.12);
    }
}

fn pendulum(index: u8) -> impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> R {
    // x, y, u, v, lambda; g = 9.81, length 1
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
fn pendulum_forms() {
    let (y, p) = ([1.0, 0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, -9.81, 0.0]);
    let o = tight(1e-8, 1e-8);
    let one = solve(pendulum(1), Jacobian::Differences, None, &y, &p, &Output::Times(vec![0.0, 1.0, 2.0]), &o).unwrap();
    for q in &one.y {
        near(q[0] * q[0] + q[1] * q[1], 1.0, 1e-5);
        near((q[2] * q[2] + q[3] * q[3]) / 2.0 + 9.81 * q[1], 0.0, 1e-5);
    }
    for index in [2, 3] {
        let e = solve(pendulum(index), Jacobian::Differences, None, &y, &p, &steps(0.0, 2.0), &o);
        assert!(matches!(e, Err(Error::HigherIndex(_))), "{e:?}");
    }
    // without the test at the start the index-3 form still ends in an error value
    for tol in [1e-3, 1e-5, 1e-8] {
        let o = Options { index_test: false, ..tight(tol, tol) };
        match solve(pendulum(3), Jacobian::Differences, None, &y, &p, &steps(0.0, 2.0), &o) {
            Err(Error::Stopped(why, s)) => println!("index 3 at {tol:e}: {why:?} at t = {:?}", s.t.last()),
            e => println!("index 3 at {tol:e}: {:?}", e.map(|s| (s.y.last().cloned(), s.stats))),
        }
    }
    // daspk's nind: the index-2 form with lambda of kind 2
    let o = Options { variable_index: Some(vec![1, 1, 1, 1, 2]), ..tight(1e-7, 1e-7) };
    let two = solve(pendulum(2), Jacobian::Differences, None, &y, &p, &Output::Times(vec![0.0, 1.0, 2.0]), &o).unwrap();
    for i in 0..4 {
        near(two.y[2][i], one.y[2][i], 1e-4);
    }
}

#[test]
fn refuses_inconsistent() {
    let o = Options::default();
    for (y, p) in [([1.0, 0.0, 0.1], P0), (Y0, [0.0, 0.0, 0.0])] {
        let e = solve(robertson, Jacobian::Differences, None, &y, &p, &steps(0.0, 1.0), &o);
        let Err(Error::Inconsistent(s)) = e else { panic!("{e:?}") };
        assert!(s.ratio > 10.0);
    }
    // MATLAB doesn't check: with an infinite limit y0' may be wrong
    let s = solve(robertson, Jacobian::Differences, None, &Y0, &[0.0; 3], &Output::Times(vec![0.0, 40.0]), &Options { start_limit: f64::INFINITY, ..tight(1e-6, 1e-10) }).unwrap();
    near(s.y[1][0], 0.715827069, 1e-5);
}

#[test]
fn jacobians_agree_and_save_calls() {
    let o = tight(1e-6, 1e-10);
    let run = |j: Jacobian<Infallible>| solve(robertson, j, None, &Y0, &P0, &Output::Times(vec![0.0, 40.0]), &o).unwrap();
    let fy = |y: &[f64]| [0.04, -1e4 * y[2], -1e4 * y[1], -0.04, 1e4 * y[2] + 6e7 * y[1], 1e4 * y[1], 1.0, 1.0, 1.0];
    let base = run(Jacobian::Differences);
    let mut all = vec![run(Jacobian::Combined(Box::new(move |_, y, _, a, m| { m.copy_from_slice(&fy(y)); m[0] += a; m[4] += a; Ok(()) })))];
    for which in [Filled::Both, Filled::Fy, Filled::Fyp] {
        all.push(run(Jacobian::Parts(Box::new(move |_, y, _, a, b| {
            if which != Filled::Fyp { a.copy_from_slice(&fy(y)); }
            if which != Filled::Fy { b[0] = 1.0; b[4] = 1.0; }
            Ok(which)
        }))));
    }
    for s in &all {
        for i in 0..3 {
            near(s.y[1][i], base.y[1][i], 1e-5);
        }
        println!("{:?}", s.stats);
    }
    assert!(all[1].stats.f_evals < base.stats.f_evals);
}

#[test]
fn events_and_outputs() {
    // y = sin t, z = cos t as a DAE with an algebraic copy w = y
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[1]; r[1] = p[1] + y[0]; r[2] = y[2] - y[0]; Ok(()) };
    let pi = std::f64::consts::PI;
    let spec = |terminal, direction| EventSpec { terminal, direction };
    let go = |specs: Vec<EventSpec>, out: Output| {
        let ev = Some(Events { specs, g: Box::new(|_, y, p, g| { g[0] = y[2]; if g.len() > 1 { g[1] = p[0] } Ok(()) }) }).filter(|e| !e.specs.is_empty());
        solve(f, Jacobian::Differences, ev, &[0.0, 1.0, 0.0], &[1.0, 0.0, 1.0], &out, &tight(1e-10, 1e-10)).unwrap()
    };
    // zeros of sin (not the one at the start), and of y' = cos
    let s = go(vec![spec(false, 0), spec(false, 0)], steps(0.0, 10.0));
    let t: Vec<(usize, f64)> = s.events.iter().map(|e| (e.index, e.t)).collect();
    let want = [(1, 0.5), (0, 1.0), (1, 1.5), (0, 2.0), (1, 2.5), (0, 3.0)];
    assert_eq!(t.len(), want.len());
    for ((i, x), (j, y)) in t.iter().zip(want) {
        assert_eq!(*i, j);
        near(*x, y * pi, 1e-7);
    }
    // upwards only, terminal: 2 pi; outputs stop there
    let s = go(vec![spec(true, 1)], Output::Times(vec![0.0, 1.0, 2.0, 6.0, 7.0, 8.0]));
    assert_eq!((s.end, s.t.len(), &s.t[..4]), (End::Event, 5, &[0.0, 1.0, 2.0, 6.0][..]));
    near(s.t[4], 2.0 * pi, 1e-7);
    assert_eq!(s.y[4], s.events[0].y);
    // backwards, downwards along the way: sin(-t) falls at -0, rises at -pi, falls at -2 pi
    let s = go(vec![spec(true, -1)], steps(0.0, -10.0));
    near(*s.t.last().unwrap(), -2.0 * pi, 1e-7);
    // refine
    let a = go(vec![], steps(0.0, 1.0));
    let b = go(vec![], Output::Steps { t0: 0.0, end: 1.0, refine: 4 });
    assert_eq!(b.t.len(), 4 * (a.t.len() - 1) + 1);
    assert_eq!(b.y.last(), a.y.last());
    for (t, y) in b.t.iter().zip(&b.y) {
        near(y[0], t.sin(), 1e-7);
    }
    // the steps don't depend on the output times
    let c = go(vec![], Output::Times((0..=50).map(|i| i as f64 / 50.0).collect()));
    assert_eq!((c.steps, c.y.last()), (a.steps, a.y.last()));
}

#[test]
fn banded_equals_dense() {
    // heat equation with algebraic boundary values, u = e^(-pi^2 t) sin(pi x) in space on 41 points
    let n = 41;
    let dx = 1.0 / (n - 1) as f64;
    let f = |_: f64, u: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = u[0];
        r[n - 1] = u[n - 1];
        for i in 1..n - 1 {
            r[i] = p[i] - (u[i - 1] - 2.0 * u[i] + u[i + 1]) / (dx * dx);
        }
        Ok(())
    };
    let pi = std::f64::consts::PI;
    let lam = 4.0 / (dx * dx) * (pi * dx / 2.0).sin().powi(2);
    let u0: Vec<f64> = (0..n).map(|i| if i == 0 || i == n - 1 { 0.0 } else { (pi * i as f64 * dx).sin() }).collect();
    let p0: Vec<f64> = u0.iter().map(|u| -lam * u).collect();
    let o = tight(1e-8, 1e-10);
    let a = solve(f, Jacobian::Differences, None, &u0, &p0, &Output::Times(vec![0.0, 0.1]), &o).unwrap();
    let b = solve(f, Jacobian::Differences, None, &u0, &p0, &Output::Times(vec![0.0, 0.1]), &Options { matrix: Matrix::Banded { lower: 1, upper: 1 }, ..o.clone() }).unwrap();
    for i in 0..n {
        near(a.y[1][i], u0[i] * (-lam * 0.1).exp(), 1e-7);
        near(b.y[1][i], a.y[1][i], 1e-9);
    }
    println!("dense {:?}\nbanded {:?}", a.stats, b.stats);
    assert!(b.stats.f_evals * 4 < a.stats.f_evals);
    // a user Jacobian in band form, wider than needed
    let j = Jacobian::Combined(Box::new(move |_: f64, _: &[f64], _: &[f64], a: f64, m: &mut [f64]| -> R {
        for i in 0..n {
            let row = &mut m[i * 4..i * 4 + 4]; // lower 2, upper 1: columns i-2 ..= i+1
            if i == 0 || i == n - 1 { row[2] = 1.0 } else { row[1] = -1.0 / (dx * dx); row[3] = row[1]; row[2] = a + 2.0 / (dx * dx) }
        }
        Ok(())
    }));
    let c = solve(f, j, None, &u0, &p0, &Output::Times(vec![0.0, 0.1]), &Options { matrix: Matrix::Banded { lower: 2, upper: 1 }, ..o }).unwrap();
    for i in 0..n {
        near(c.y[1][i], a.y[1][i], 1e-9);
    }
}

#[test]
fn failures_are_values() {
    let o = tight(1e-6, 1e-9);
    let lin = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let run = |y: &[f64], p: &[f64], out: Output, o: Options| solve(lin, Jacobian::Differences, None, y, p, &out, &o);
    use BadInput::*;
    let bad = |e: Result<Solution, Error<Infallible>>, w: BadInput| assert_eq!(e, Err(Error::Input(w)));
    bad(run(&[], &[], steps(0.0, 1.0), o.clone()), Size);
    bad(run(&[1.0], &[], steps(0.0, 1.0), o.clone()), Length);
    bad(run(&[f64::NAN], &[0.0], steps(0.0, 1.0), o.clone()), Value);
    bad(run(&[1.0], &[-1.0], steps(0.0, 0.0), o.clone()), Times);
    bad(run(&[1.0], &[-1.0], Output::Times(vec![0.0, 1.0, 1.0]), o.clone()), Times);
    bad(run(&[1.0], &[-1.0], Output::Times(vec![0.0, 2.0, 1.0]), o.clone()), Times);
    bad(run(&[1.0], &[-1.0], Output::Times(vec![0.0, f64::NAN]), o.clone()), Times);
    bad(run(&[1.0], &[-1.0], steps(0.0, f64::INFINITY), o.clone()), Value);
    bad(run(&[1.0], &[-1.0], steps(0.0, 1.0), Options { max_order: 6, ..o.clone() }), Value);
    bad(run(&[1.0], &[-1.0], steps(0.0, 1.0), Options { rtol: Tol::Scalar(-1.0), ..o.clone() }), Value);
    bad(run(&[1.0], &[-1.0], steps(0.0, 1.0), Options { atol: Tol::Vector(vec![1.0; 2]), ..o.clone() }), Length);
    let stop = |e: Result<Solution, Error<Infallible>>, w: Stop| {
        let Err(Error::Stopped(x, s)) = e else { panic!("{e:?}") };
        assert_eq!(x, w);
        s
    };
    let s = stop(run(&[1.0], &[-1.0], steps(0.0, 1.0), Options { max_steps: 5, ..o.clone() }), Stop::MaxSteps);
    assert_eq!((s.t.len(), s.stats.steps, s.end), (6, 5, End::Stopped));
    stop(run(&[1.0], &[-1.0], steps(0.0, 1.0), tight(1e-16, 0.0)), Stop::ToleranceTooSmall);
    stop(run(&[0.0], &[0.0], steps(0.0, 1.0), tight(1e-3, 0.0)), Stop::ZeroWeight);
    stop(run(&[1.0], &[-1.0], Output::Times(vec![0.0, 1.0]), Options { max_steps_between: Some(3), ..o.clone() }), Stop::MaxSteps);
    // y' = y^2 blows up at t = 1
    let e = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[0] * y[0]; Ok(()) }, Jacobian::Differences, None, &[1.0], &[1.0], &steps(0.0, 2.0), &o);
    let Err(Error::Stopped(w, s)) = e else { panic!("{e:?}") };
    println!("blow-up: {w:?} at {:?}", s.t.last());
    near(*s.t.last().unwrap(), 1.0, 1e-3);
    // F becomes NaN at t = 0.5
    let e = solve(|t, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] + (0.5 - t).sqrt() * 0.0; Ok(()) }, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &o);
    let Err(Error::Stopped(w, s)) = e else { panic!("{e:?}") };
    assert_eq!(w, Stop::NotFinite);
    assert!(*s.t.last().unwrap() <= 0.5);
    // a singular pencil: the same equation twice
    let twice = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[1]; r[1] = r[0]; Ok(()) };
    let e = solve(twice, Jacobian::Differences, None, &[1.0, 0.0], &[0.0; 2], &steps(0.0, 1.0), &o);
    assert!(matches!(e, Err(Error::HigherIndex(_))));
    let e = solve(twice, Jacobian::Differences, None, &[1.0, 0.0], &[0.0; 2], &steps(0.0, 1.0), &Options { index_test: false, ..o.clone() });
    stop(e, Stop::SingularMatrix);
    // user errors come back as they are; F left unwritten is caught
    let mut calls = 0;
    let e = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| { calls += 1; r[0] = p[0] + y[0]; if calls > 30 { Err("mine") } else { Ok(()) } }, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &o);
    assert_eq!(e, Err(Error::User("mine")));
    let e = solve(|_, _: &[f64], _: &[f64], _: &mut [f64]| -> R { Ok(()) }, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &o);
    assert_eq!(e, Err(Error::StartNotFinite));
}
