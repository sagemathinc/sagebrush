//! Every public function and every field of its result against fixed numbers. Those of tests/common/numbers.rs come from an
//! independent calculation with 40 digits (tools/fixed.py); those written here follow by hand from the rules of SPEC.md.
#[path = "common/numbers.rs"]
mod numbers;
use numbers::*;
use ode_rosenbrock::*;

const MASS: [f64; 4] = [2.0, 1.0, 0.5, 3.0];

/// y1' = y2, y2' = 10 (1 - y1^2) y2 - y1 + sin t with exact derivatives
struct Vdp;
impl System for Vdp {
    type Error = ();
    fn rhs(&mut self, t: f64, y: &[f64], o: &mut [f64]) -> Result<(), ()> {
        (o[0], o[1]) = (y[1], 10.0 * (1.0 - y[0] * y[0]) * y[1] - y[0] + t.sin());
        Ok(())
    }
    fn jacobian(&mut self, _: f64, y: &[f64], j: &mut [f64]) -> Result<bool, ()> {
        j.copy_from_slice(&[0.0, 1.0, -20.0 * y[0] * y[1] - 1.0, 10.0 * (1.0 - y[0] * y[0])]);
        Ok(true)
    }
    fn time_derivative(&mut self, t: f64, _: &[f64], o: &mut [f64]) -> Result<bool, ()> {
        o[1] = t.cos();
        Ok(true)
    }
}

#[track_caller]
fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs(), "{a:e} for {b:e}, off by {:e}", (a / b - 1.0).abs());
}

/// `solve_fixed`, `Dense::range`, `Dense::eval`, `Output::Times`, `refine`, with and without M.
#[test]
fn one_step() {
    for (m, with, y1, error, a, b) in ONE {
        let o = Options { rtol: 1e-2, atol: Tol::Vector(vec![1e-3, 2e-3]), mass: with.then(|| MASS.to_vec()), dense: true, ..Options::default() };
        let y0 = [1.5, -0.5];
        let s = solve_fixed(&mut Vdp, m, 0.3, 0.55, &y0, 1, &o).unwrap();
        let d = s.dense.as_ref().unwrap();
        let (h, t1) = (0.55 - 0.3, 0.3 + 0.3 * (0.55 - 0.3));
        let t2 = 0.3 + 0.7 * h;
        for i in 0..2 {
            near(s.y_end[i], y1[i], 1e-13);
            near(d.eval(t1).unwrap()[i], a[i], 1e-12);
            near(d.eval(t2).unwrap()[i], b[i], 1e-12);
        }
        near(s.steps[0].error, error, 1e-12);
        assert_eq!((s.steps[0].from, s.steps[0].to, s.steps.len()), (0.3, 0.55, 1));
        assert_eq!((s.t.as_slice(), s.y[0].as_slice(), &s.y[1], s.t_end, s.rtol, s.mass_doubt), (&[0.3, 0.55][..], &y0[..], &s.y_end, 0.55, 1e-2, with));
        assert_eq!((d.range(), d.eval(0.3), d.eval(0.55), d.eval(0.56), d.eval(0.29)), (Some((0.3, 0.55)), Some(y0.to_vec()), Some(s.y_end.clone()), None, None));
        let s = solve_fixed(&mut Vdp, m, 0.3, 0.55, &y0, 1, &Options { output: Output::Times(vec![t1, t2]), dense: false, ..o.clone() }).unwrap();
        assert!(s.dense.is_none() && s.t == [t1, t2]);
        (0..2).for_each(|i| (near(s.y[0][i], a[i], 1e-12), near(s.y[1][i], b[i], 1e-12)).0);
        let s = solve_fixed(&mut Vdp, m, 0.3, 0.55, &y0, 1, &Options { output: Output::Steps { refine: 10 }, ..o }).unwrap();
        assert_eq!(s.t.len(), 11);
        (0..2).for_each(|i| (near(s.y[3][i], a[i], 1e-12), near(s.y[7][i], b[i], 1e-12)).0);
    }
}

/// `solve`: first step, step control, refusals, counters, `max_step`, `first_step`, `autonomous`, `dense`, `mass`, backwards.
#[test]
fn controlled_runs() {
    for r in RUNS {
        let mut o = Options { rtol: 1e-2, atol: Tol::Scalar(1e-3), growth_check: false, jacobian_check: false, ..Options::default() };
        let mut t = (0.0, 10.0);
        match r.case {
            "dense" => o.dense = true,
            "mass" => o.mass = Some(MASS.to_vec()),
            "still" => o.autonomous = true,
            "back" => t = (1.0, 0.0),
            "steps" => (o.first_step, o.max_step) = (Some(2.0), Some(0.3)),
            "tolerances" => (o.rtol, o.atol) = (1e-3, Tol::Vector(vec![1e-2, 1e-6])),
            _ => {}
        }
        let s = solve(&mut Vdp, r.method, t.0, t.1, &[2.0, 0.0], &o).unwrap();
        let n = s.stats;
        println!("{:?} {} {n:?}", r.method, r.case);
        assert_eq!([n.steps, n.rejected, n.rhs], r.counts, "{:?} {}", r.method, r.case);
        // one Jacobian for each step; one LU for each try, one solve for each stage, two more for the interpolant of Rodas5P if it is needed
        let stages = r.method.tableau().stages;
        assert_eq!((n.jacobians, n.lu, n.failed, n.limited, n.spectra, n.unsure), (n.steps, n.steps + n.rejected, 0, 0, 0, 0));
        let more = if r.case == "dense" && r.method == Method::Rodas5p { 2 * n.steps } else { 0 };
        assert!(n.solves >= n.lu * stages + more && n.solves <= n.lu * stages + more.min(1) * 2 * n.lu, "{n:?}");
        assert_eq!((s.steps.len(), s.t.len(), s.t_end), (n.steps, n.steps + 1, t.1));
        near(s.steps[0].to, r.first, 1e-11);
        // the estimate of a very short step is a difference of nearly equal numbers
        near(s.steps[0].error, r.errors[0], 1e-6 + 1e-13 / r.errors[0]);
        near(s.steps[1].error, r.errors[1], 1e-6 + 1e-12 / r.errors[1]);
        near(s.steps.iter().fold(0.0, |a, s| s.error.max(a)), r.errors[2], 1e-6);
        (0..2).for_each(|i| near(s.y_end[i], r.end[i], 1e-7));
        // the middle, by an output time
        let mid = 0.5 * (t.0 + t.1);
        if r.case != "dense" && r.method == Method::Rodas5p {
            continue; // there an output time changes the steps
        }
        let y = match &s.dense {
            Some(d) => d.eval(mid).unwrap(),
            None => solve(&mut Vdp, r.method, t.0, t.1, &[2.0, 0.0], &Options { output: Output::Times(vec![mid]), ..o }).unwrap().y.remove(0),
        };
        (0..2).for_each(|i| near(y[i], r.at[i], 1e-7));
    }
}

/// The test of the interpolant of `Rodas5p`, which decides the steps of a stiff problem if values inside are asked for.
#[test]
fn inside_the_steps() {
    struct S;
    impl System for S {
        type Error = ();
        fn rhs(&mut self, t: f64, y: &[f64], o: &mut [f64]) -> Result<(), ()> {
            o[0] = -1e4 * (y[0] - t.sin()) + t.cos();
            Ok(())
        }
        fn jacobian(&mut self, _: f64, _: &[f64], j: &mut [f64]) -> Result<bool, ()> {
            j[0] = -1e4;
            Ok(true)
        }
        fn time_derivative(&mut self, t: f64, _: &[f64], o: &mut [f64]) -> Result<bool, ()> {
            o[0] = 1e4 * t.cos() - t.sin();
            Ok(true)
        }
    }
    let o = Options { rtol: 1e-6, dense: true, growth_check: false, jacobian_check: false, ..Options::default() };
    let s = solve(&mut S, Method::Rodas5p, 0.0, 10.0, &[0.5], &o).unwrap();
    println!("{:?}", s.stats);
    assert_eq!([s.stats.steps, s.stats.rejected, s.stats.rhs], INSIDE.0);
    s.steps.iter().rev().take(3).rev().zip(INSIDE.1).for_each(|(s, e)| near(s.error, e, 1e-4));
    near(s.y_end[0], INSIDE.2, 1e-9);
}

/// Growth from far below atol: `Stats::limited`, the longest step allowed, and y(0.4), which is that far from e^40 1e-30 (SPEC.md, "Growth").
#[test]
fn steps_beside_growth() {
    for (m, cap, steps, end) in GROW {
        let s = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = 100.0 * y[0], |_: f64, _: &[f64], j: &mut [f64]| j[0] = 100.0), m, 0.0, 0.4, &[1e-30], &Options::default()).unwrap();
        assert_eq!((s.stats.steps, s.stats.rejected, s.stats.failed, s.stats.unsure), (steps, 0, 0, 0), "{m:?}");
        for w in &s.steps[2..steps - 2] {
            near(w.to - w.from, cap, 1e-12);
        }
        near(s.y_end[0], end, 1e-10);
        // shortened at every step but the first two (0.004 and five times that at most) and the last ones, which share what is left
        assert!(s.stats.limited >= steps - 4 && s.stats.limited < steps, "{m:?} {:?}", s.stats);
        // the same f_y all the way: its modes are found once, and again for sizes more than twice as long
        assert!(s.stats.spectra >= 1 && s.stats.spectra <= 3, "{m:?} {:?}", s.stats);
    }
}

/// The three bounds of the first step, and the halving to agreement with f at the end of an Euler step.
#[test]
fn first_steps() {
    for ([c, b, y0, tf], h) in FIRST {
        let mut f = Fun(|t: f64, _: &[f64], o: &mut [f64]| o[0] = c + b * t * t);
        for m in [Method::Ode23s, Method::Ros3p, Method::Rodas5p] {
            let s = solve(&mut f, m, 0.0, tf, &[y0], &Options::default()).unwrap();
            // f_t by differences: 0 to about 1e-5 at the start
            near(s.steps[0].to, h, 1e-4);
        }
    }
}

/// y' = 0: no error, so all sizes follow from the rules: 1/100, five times that, a tenth of the interval; the last two are equal.
/// Where f is NaN: a quarter; W singular: a half; never below 16 spacings of t.
#[test]
fn sizes_by_hand() {
    let same = |s: &Solution, want: &[f64]| {
        println!("{:?}", s.t);
        assert_eq!(s.t.len(), want.len(), "{:?}", s.t);
        s.t.iter().zip(want).for_each(|(a, b)| assert!((a - b).abs() < 1e-14, "{:?}", s.t));
    };
    let d = Options::default();
    for m in [Method::Ode23s, Method::Ros3p, Method::Rodas5p] {
        let s = solve(&mut Fun(|_, _: &[f64], _: &mut [f64]| {}), m, 0.0, 1.0, &[1.0], &d).unwrap();
        same(&s, &[0.0, 0.01, 0.06, 0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.76, 0.86, 0.93, 1.0]);
        assert!(s.steps.iter().all(|s| s.error == 0.0) && s.y_end == [1.0]);
        // two unknowns, so that a value away from the solution is not needed at once; NaN beyond 0.5
        let mut f = FunJac(|t: f64, _: &[f64], o: &mut [f64]| o[0] = if t > 0.5 { f64::NAN } else { 0.0 }, |_: f64, _: &[f64], _: &mut [f64]| {});
        let Err(Error::Stopped(Stop::NotFinite, s)) = solve(&mut f, m, 0.0, 1.0, &[1.0], &Options { autonomous: true, ..d.clone() }) else { panic!("{m:?}") };
        same(&Solution { t: s.t[..10].to_vec(), ..*s.clone() }, &[0.0, 0.01, 0.06, 0.16, 0.26, 0.36, 0.46, 0.485, 0.49125, 0.4975]);
        assert!(s.stats.failed > 3 && s.t_end > 0.5 - 1e-14 && s.t_end <= 0.5);
        // no step is shorter than 16 spacings, also if it is asked for
        let s = solve(&mut Fun(|_, _: &[f64], _: &mut [f64]| {}), m, 1.0, 2.0, &[1.0], &Options { first_step: Some(1e-30), ..d.clone() }).unwrap();
        assert_eq!(s.steps[0].to, 1.0 + 16.0 * f64::EPSILON);
    }
    // W = 1 - h gamma lambda = 0 for h = 1
    let g = Method::Ode23s.tableau().gamma;
    let o = Options { growth_check: false, first_step: Some(1.0), max_step: Some(1.0), atol: Tol::Scalar(1e6), ..d };
    let s = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = y[0] / g, |_: f64, _: &[f64], j: &mut [f64]| j[0] = 1.0 / g), Method::Ode23s, 0.0, 1.0, &[1.0], &o).unwrap();
    same(&s, &[0.0, 0.5, 1.0]);
    assert_eq!((s.stats.failed, s.stats.lu, s.stats.steps), (1, 3, 2));
}

/// Values of f that differences cost, for `central`, `autonomous`, `jacobian_check`: 1 at the start, 1 or 2 for each unknown, 1 or 2
/// for f_t, 2 for the test of the Jacobian, and those of the stages: 2, 2, 7.
#[test]
fn values_for_differences() {
    for (m, stages, own) in [(Method::Ode23s, 2, false), (Method::Ros3p, 2, true), (Method::Rodas5p, 7, true)] {
        for central in [None, Some(false), Some(true)] {
            for (autonomous, jacobian_check) in [(false, false), (false, true), (true, false)] {
                let k = 1 + central.unwrap_or(own) as usize;
                let o = Options { central, autonomous, jacobian_check, ..Options::default() };
                let mut f = Fun(|t: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (y[1], t - y[0]));
                let s = solve_fixed(&mut f, m, 0.0, 0.1, &[1.0, 0.5], 1, &o).unwrap();
                assert_eq!(s.stats.rhs, 1 + 2 * k + if autonomous { 0 } else { k } + if jacobian_check { 2 } else { 0 } + stages, "{m:?} {o:?}");
                assert_eq!((s.stats.jacobians, s.stats.lu, s.stats.solves), (1, 1, m.tableau().stages));
            }
        }
        // y1 with f_y by differences is that with the exact one, also if atol is far above y: the increments don't follow it then
        let step = |atol, given: bool| {
            let f = |_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0].powi(3);
            let o = Options { atol: Tol::Scalar(atol), ..Options::default() };
            let s = if given { solve_fixed(&mut FunJac(f, |_: f64, y: &[f64], j: &mut [f64]| j[0] = -3.0 * y[0] * y[0]), m, 0.0, 0.5, &[1.0], 1, &o) } else { solve_fixed(&mut Fun(f), m, 0.0, 0.5, &[1.0], 1, &o) };
            s.unwrap().y_end[0]
        };
        near(step(1e6, false), step(1e6, true), 1e-7);
        near(step(1e-6, false), step(1e6, true), 1e-7);
    }
}

/// `Error::Jacobian` and its text; the other texts; constants.
#[test]
fn errors() {
    // f_y v for v = -1 (the first sign of the generator): given 1e12, found 1; the same in the second row
    let r = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (-y[0], -2.0 * y[1]), |_: f64, _: &[f64], j: &mut [f64]| (j[0], j[3]) = (-1.0, -1e12)), Method::Ros3p, 0.0, 1.0, &[1.0, 1.0], &Options::default());
    let Err(e) = r else { panic!() };
    let Error::Jacobian { row, given, found } = e.clone() else { panic!("{e:?}") };
    assert_eq!((row, given.abs(), given < 0.0), (1, 1e12, found < 0.0));
    near(found.abs(), 2.0, 1e-9);
    assert!(e.to_string().contains("component 1 of f"), "{e}");
    // 20 % off is refused, 5 % is not
    for (part, refused) in [(0.8, true), (1.2, true), (0.95, false), (1.05, false)] {
        let r = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0], |_: f64, _: &[f64], j: &mut [f64]| j[0] = -part), Method::Ros3p, 0.0, 1.0, &[1.0], &Options::default());
        assert_eq!(matches!(r, Err(Error::Jacobian { row: 0, .. })), refused, "{part}");
    }
    let text = |e: Error<&str>| e.to_string();
    assert_eq!(text(Error::User("no")), "the user's function returned \"no\"");
    assert_eq!(text(Error::Input(BadInput::Times)), "bad input: Times");
    assert_eq!(text(Error::MassSingular), "the mass matrix is singular");
    assert_eq!(text(Error::StartNotFinite), "f or its Jacobian is not finite at the start");
    let r = solve(&mut Fun(|_, _: &[f64], _: &mut [f64]| {}), Method::Ros3p, 0.0, 1.0, &[1.0], &Options { max_steps: Some(0), ..Options::default() });
    assert_eq!(r.unwrap_err().to_string(), "stopped at t = 0e0: MaxSteps");
    let d = Options::default();
    assert_eq!((d.rtol, d.atol, d.max_steps, d.growth_check, d.jacobian_check, d.weight), (1e-3, Tol::Scalar(1e-6), None, true, true, Weight::Sum));
}
