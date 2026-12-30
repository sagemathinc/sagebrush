//! Fixed numbers for every public function and every output field. They come from check/reference.py, which carries out
//! SPEC.md a second time in 50 digits. Needs nothing but this crate.
#[path = "fixed/values.rs"]
mod values;
use ode_adams_pece::*;
use values::{CASES, GRID, MESH, ORDERS};

/// step number, its end, order, error estimate, stiffness measure, y, y'
type Row = (usize, f64, usize, f64, f64, &'static [f64], &'static [f64]);
pub struct Case {
    name: &'static str, f: usize, t0: f64, tf: f64, y0: &'static [f64], rtol: f64, atol: &'static [f64], norm: &'static str,
    max_order: usize, first_step: Option<f64>, max_step: Option<f64>,
    /// steps, rejected, values of f
    counts: [usize; 3], stiff: Option<f64>, y_end: &'static [f64],
    steps: &'static [Row],
    /// t, y, y' between the steps
    between: &'static [(f64, &'static [f64], &'static [f64])],
    /// step number, coefficients of its polynomial in s = 0..1
    powers: (usize, &'static [&'static [f64]]),
}

fn rhs(which: usize, t: f64, y: &[f64], d: &mut [f64]) -> Result<(), ()> {
    match which {
        0 => d[0] = y[0] * t.cos(),
        1 => (d[0], d[1]) = (y[1] * t.cos(), -y[0]),
        2 => (d[0], d[1]) = (-3.0 * (y[0] - t.cos()), y[0] - y[1] / 2.0),
        3 => d[0] = (5.0 * t).sin(),
        4 => d[0] = -50.0 * (y[0] - t.cos()),
        6 => d[0] = if t < 1.3 { 1.0 } else { -10000.0 } - y[0],
        _ => (d[0], d[1]) = (y[1], 3.0 * (1.0 - y[0] * y[0]) * y[1] - y[0]),
    }
    Ok(())
}

fn options(c: &Case) -> Options {
    let atol = if c.atol.len() == 1 { Tol::Scalar(c.atol[0]) } else { Tol::Vector(c.atol.to_vec()) };
    let norm = match c.norm { "Max" => Norm::Max, "Whole" => Norm::Whole, _ => Norm::Rms };
    let d = Options::default();
    // (what the case leaves at its default is taken from `default`, so that this is tested too)
    if c.name == "defaults" { return d; }
    Options { rtol: c.rtol, atol, norm, max_order: c.max_order, first_step: c.first_step, max_step: c.max_step, ..d }
}

/// the largest |a - b| / max(|b|, floor), and that it is at most `most`
fn near(a: &[f64], b: &[f64], floor: f64, most: f64, what: &str) -> f64 {
    assert_eq!(a.len(), b.len(), "{what}");
    let e = a.iter().zip(b).map(|(a, b)| (a - b).abs() / b.abs().max(floor)).fold(0.0, |m, e| if e <= m { m } else { e });
    assert!(e <= most, "{what}: {a:?} instead of {b:?}, off by {e:e}");
    e
}

#[test]
fn coefficients_on_five_meshes() {
    for (h, back, k, g, beta, sigma, gap) in GRID {
        let c = coefficients(*h, back, *k).unwrap();
        for (a, b, what) in [(&c.g, g, "g"), (&c.beta, beta, "beta"), (&c.sigma, sigma, "sigma")] {
            near(&a[..=*k], b, 1e-300, 4e-15, what);
            assert!(a[k + 1..].iter().all(|x| *x == 0.0));
        }
        near(&[c.gap], &[*gap], 1e-300, 4e-15, "gap");
    }
    // the first on equal steps as fractions; the classical weights 3/2, -1/2; 23/12, -16/12, 5/12; ... are in tests/formula.rs
    near(&coefficients(1.0, &[0.0, 1.0, 2.0, 3.0, 4.0], 5).unwrap().g[..6], &[1.0, 0.5, 5.0 / 12.0, 0.375, 251.0 / 720.0, 95.0 / 288.0], 1.0, 4e-15, "g on equal steps");
}

#[test]
fn fixed_orders() {
    let start: Vec<Vec<f64>> = MESH.iter().map(|t| vec![1.0 - 0.5 * t * t / 4.0, 0.5 - t / 2.0]).collect();
    for (k, last_but_one, last) in ORDERS {
        let y = fixed_order(|t, y, d| rhs(1, t, y, d), *k, MESH, &start[..*k]).unwrap();
        assert_eq!((y.len(), &y[..*k]), (MESH.len(), &start[..*k]));
        near(&y[MESH.len() - 2], last_but_one, 1.0, 1e-12, "last but one");
        near(&y[MESH.len() - 1], last, 1.0, 1e-12, "last");
    }
}

#[test]
fn runs() {
    let mut worst = [0.0f64; 7];
    for c in CASES {
        let f = |t: f64, y: &[f64], d: &mut [f64]| rhs(c.f, t, y, d);
        let o = Options { dense: true, ..options(c) };
        let s = solve(f, c.t0, c.tf, c.y0, &o).unwrap();
        let n = c.name;
        assert_eq!(s.stats, Stats { steps: c.counts[0] as u64, rejected: c.counts[1] as u64, failed: 0, rhs: c.counts[2] as u64 }, "{n}");
        assert_eq!((s.t_end, s.rtol, s.t[0], &s.y[0][..], s.t.len(), s.y.len(), s.steps.len()), (c.tf, c.rtol, c.t0, c.y0, c.counts[0] + 1, c.counts[0] + 1, c.counts[0]), "{n}");
        let span = (c.tf - c.t0).abs();
        let mut see = |i: usize, e: f64| worst[i] = worst[i].max(e);
        see(0, near(&s.y_end, c.y_end, 1.0, 1e-12, n));
        assert_eq!(s.stiff.is_some(), c.stiff.is_some(), "{n}");
        if let (Some(a), Some(b)) = (s.stiff, c.stiff) { see(1, near(&[a], &[b], span, 1e-10, n)); }
        let mut g = Integrator::new(f, c.t0, c.tf, c.y0, &o).unwrap();
        assert_eq!((g.t(), g.y(), g.rtol(), g.stats().rhs, g.piece(), g.stiff()), (c.t0, c.y0, c.rtol, 2, None, None));
        let mut from = c.t0;
        for (i, to, order, error, stiffness, y, yp) in c.steps {
            let what = format!("{n}, step {i}");
            let j = s.steps[*i];
            assert_eq!((j.from, j.to, j.order), (from, s.t[i + 1], *order), "{what}");
            see(1, near(&[j.to], &[*to], span, 1e-10, &what));
            see(2, near(&[j.error], &[*error], 1e-3, 1e-5, &what));
            // (in the short steps at the start y - p, or the change of f, is not far above rounding)
            if *stiffness > 0.05 { see(3, near(&[j.stiffness], &[*stiffness], 1e-3, 1e-5, &what)); } else { assert!((0.0..0.06).contains(&j.stiffness), "{what}"); }
            see(4, near(&s.y[i + 1], y, 1.0, 1e-10, &what));
            // one step at a time: the same numbers, and y' beside them
            assert_eq!(g.step(f), Ok(Progress::Step(j)), "{what}");
            assert_eq!((g.t(), g.y()), (j.to, &s.y[i + 1][..]), "{what}");
            see(4, near(g.yp(), yp, 1.0, 1e-9, &what));
            assert_eq!(g.piece().as_ref(), Some(&s.dense.as_ref().unwrap().pieces()[*i]), "{what}");
            from = j.to;
        }
        while let Progress::Step(_) = g.step(f).unwrap() {}
        assert_eq!((g.t(), g.y(), g.stats(), g.stiff()), (c.tf, &s.y_end[..], s.stats, s.stiff), "{n}");
        assert_eq!(g.step(f), Ok(Progress::AtEnd), "{n}");
        // between the steps
        let d = s.dense.as_ref().unwrap();
        assert_eq!((d.range(), d.pieces().len()), (Some((c.t0, c.tf)), s.steps.len()));
        let times: Vec<f64> = c.between.iter().map(|b| b.0).collect();
        let at = solve(f, c.t0, c.tf, c.y0, &Options { output: Output::Times(times.clone()), dense: false, ..o.clone() }).unwrap();
        assert_eq!((&at.t, at.dense), (&times, None));
        for ((t, y, yp), row) in c.between.iter().zip(&at.y) {
            let v = d.eval(*t).unwrap();
            assert_eq!(&v.0, row);
            see(5, near(&v.0, y, 1.0, 1e-10, n));
            see(5, near(&v.1, yp, 1.0, 1e-9, n));
        }
        let (i, rows) = c.powers;
        assert_eq!(d.pieces()[i].range(), (s.steps[i].from, s.steps[i].to));
        for (a, b) in d.pieces()[i].powers().iter().zip(rows) {
            see(6, near(a, b, 1e-3, 1e-8, n));
        }
        // refine: the first inner value of each step is that of the polynomial
        let r = solve(f, c.t0, c.tf, c.y0, &Options { output: Output::Steps { refine: 3 }, dense: false, ..o.clone() }).unwrap();
        assert_eq!((r.t.len(), &r.steps), (3 * s.steps.len() + 1, &s.steps));
        let (p, t) = (&d.pieces()[i], r.t[3 * i + 1]);
        near(&[t], &[(2.0 * s.steps[i].from + s.steps[i].to) / 3.0], 1.0, 1e-15, n);
        assert_eq!(r.y[3 * i + 1], p.eval(t).unwrap().0);
        near(&r.y[3 * i + 1], &rows.iter().map(|c| c.iter().rev().fold(0.0, |a, b| a / 3.0 + b)).collect::<Vec<_>>(), 1.0, 1e-8, n);
        // the run can be ended at the report
        if c.stiff.is_some() {
            let Err(Error::Stopped(Stop::Stiff, p)) = solve(f, c.t0, c.tf, c.y0, &Options { stop_if_stiff: true, ..o.clone() }) else { panic!("{n}") };
            assert_eq!((Some(p.t_end), p.stiff), (s.stiff, s.stiff));
        }
        // and by the number of tries
        let Err(Error::Stopped(Stop::MaxSteps, p)) = solve(f, c.t0, c.tf, c.y0, &Options { max_steps: Some(7), ..o }) else { panic!("{n}") };
        assert_eq!((p.stats.steps + p.stats.rejected, p.t_end, &p.y_end), (7, s.steps[p.stats.steps as usize - 1].to, &s.y[p.stats.steps as usize]));
    }
    println!("largest differences: y_end {:.1e}, times {:.1e}, estimates {:.1e}, stiffness {:.1e}, y and y' {:.1e}, between {:.1e}, powers {:.1e}", worst[0], worst[1], worst[2], worst[3], worst[4], worst[5], worst[6]);
}

#[test]
fn constants_and_messages() {
    assert_eq!((MAX_ORDER, STIFF_STEPS), (12, 200));
    let f = |_: f64, y: &[f64], d: &mut [f64]| { d[0] = -y[0]; Err::<(), _>("stop") };
    let e = solve(f, 0.0, 1.0, &[1.0], &Options::default()).unwrap_err();
    assert_eq!(e.to_string(), "the user's function returned \"stop\"");
    let g = |v: f64| move |_: f64, _: &[f64], d: &mut [f64]| { d[0] = v; Ok::<(), ()>(()) };
    assert_eq!(solve(g(f64::NAN), 0.0, 1.0, &[1.0], &Options::default()).unwrap_err().to_string(), "f is not finite at the start");
    assert_eq!(solve(g(1.0), 0.0, 1.0, &[], &Options::default()).unwrap_err().to_string(), "bad input: Size");
    assert_eq!(solve(g(1.0), 0.0, 1.0, &[1.0], &Options { max_steps: Some(0), ..Options::default() }).unwrap_err().to_string(), "stopped at t = 0e0: MaxSteps");
    let c = CASES.iter().find(|c| c.stiff.is_some()).unwrap();
    let e = solve(|t, y, d| rhs(c.f, t, y, d), c.t0, c.tf, c.y0, &Options { stop_if_stiff: true, ..options(c) }).unwrap_err().to_string();
    assert!(e.starts_with("stopped at t = 2.50955") && e.contains(": Stiff; the problem looks stiff from t = 2.50955"), "{e}");
}

#[test]
fn default_options() {
    let o = Options { rtol: 1e-3, atol: Tol::Scalar(1e-6), norm: Norm::Max, max_order: 12, first_step: None, max_step: None, max_steps: None, output: Output::Steps { refine: 1 }, dense: false, stop_if_stiff: false };
    assert_eq!(Options::default(), o);
    // from y' = 1: a thousandth of the interval is tried, a hundred times that is the first step, a tenth of the interval the largest
    let run = |rate: f64, max_step| solve(|_: f64, _: &[f64], d: &mut [f64]| { d[0] = rate; Ok::<(), ()>(()) }, 0.0, 8.0, &[1.0], &Options { max_step, ..Options::default() }).unwrap();
    let longest = |s: &Solution| s.steps.iter().map(|i| i.to - i.from).fold(0.0, f64::max);
    assert!((longest(&run(1.0, None)) - 0.8).abs() < 1e-14);
    assert!((run(1e-9, Some(5.0)).steps[0].to - 0.8).abs() < 1e-14);
    // (from rest: a hundred times a millionth)
    assert!((run(0.0, Some(5.0)).steps[0].to - 8e-4).abs() < 1e-17);
    // the smallest step tried: 4 spacings of t
    let s = solve(|t: f64, _: &[f64], d: &mut [f64]| { d[0] = t; Ok::<(), ()>(()) }, 1.0, 2.0, &[1.0], &Options { first_step: Some(1e-30), ..Options::default() }).unwrap();
    assert_eq!(s.steps[0].to, 1.0 + 4.0 * f64::EPSILON);
}

/// y' = -a (y - cos t) can be reported at |f_y| t well below 200 (SPEC.md, "Stiffness").
#[test]
fn an_early_report() {
    let a = 1.0776479940371968;
    let rtol = 0.05277649421454368;
    let s = solve(|t: f64, y: &[f64], d: &mut [f64]| { d[0] = -a * (y[0] - t.cos()); Ok::<(), ()>(()) }, 0.0, 2000.0 / a, &[1.0], &Options { rtol, atol: Tol::Scalar(rtol / 1000.0), ..Options::default() }).unwrap();
    let least = a * s.stiff.unwrap();
    assert!((148.0..149.5).contains(&least), "{least}");
}
