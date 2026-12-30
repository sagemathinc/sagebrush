//! Where ODE codes fail silently, and every kind of refusal.
mod common;
use common::*;
use ode_adams_pece::*;

fn stopped(r: Result<Solution, Error<()>>) -> (Stop, Solution) {
    match r {
        Err(Error::Stopped(w, s)) => (w, *s),
        r => panic!("not stopped: {r:?}"),
    }
}

#[test]
fn fast_decay_is_right_or_not_done() {
    // y' = -l y, and y' = -l (y - cos t) with f = 0 at the start; default options and others
    let (mut done, mut other, mut worst) = (0, 0, 0.0f64);
    let mut r = Random(5);
    for trial in 0..4000 {
        let l = 10f64.powf(14.0 * r.unit() - 1.0);
        let t0 = [0.0, 0.0, 0.0, 1.0, -1e3, 1.7e9][r.below(6)];
        let span = 10f64.powf(4.0 * r.unit() - 2.0) * if r.below(4) == 0 { -1.0 } else { 1.0 };
        let l = if span < 0.0 { -l } else { l };
        let rtol = if trial % 2 == 0 { 1e-3 } else { 10f64.powf(-1.0 - 12.0 * r.unit()) };
        let norm = [Norm::Max, Norm::Whole, Norm::Rms][r.below(3)];
        let first_step = match r.below(4) { 0 => Some(span.abs()), 1 => Some(span.abs() * r.unit()), _ => None };
        let o = Options { norm, first_step, max_step: if r.below(3) == 0 { Some(f64::INFINITY) } else { None }, max_steps: Some(3000), ..options(rtol, 1e-3 * rtol) };
        let forced = r.below(2) == 0;
        // the forced one: y - cos(t - t0) decays like exp(-l t); y0 = 1 = cos 0
        let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = if forced { -l * (y[0] - (t - t0).cos()) } else { -l * y[0] };
        let exact = |s: f64| if forced { (l * l * s.cos() + l * s.sin() - l * l * (-l * s).exp()) / (l * l + 1.0) + (-l * s).exp() } else { (-l * s).exp() };
        match run(&f, t0, t0 + span, &[1.0], &o) {
            Ok(s) => {
                done += 1;
                for (t, y) in s.t.iter().zip(&s.y) {
                    let e = exact(t - t0);
                    // (t itself is known only to its rounding)
                    let e = (y[0] - e).abs() / (rtol * e.abs().max(if forced { 1.0 } else { 1e-3 }) + 1e-15 * l.abs() * t0.abs());
                    worst = worst.max(e);
                    assert!(e < 60.0, "l {l:e} t0 {t0} span {span} rtol {rtol:e} {forced} {norm:?} {first_step:?}: {e} at {t}");
                }
            }
            Err(Error::Stopped(Stop::MaxSteps, _)) => other += 1,
            Err(Error::Stopped(Stop::StepTooSmall, _)) if t0.abs() >= 1.0 => other += 1,
            r => panic!("{r:?}"),
        }
    }
    println!("{done} done, largest error {worst:.1} tolerances; {other} stopped");
    assert!(done > 1000 && other > 500);
}

#[test]
fn stiffness_is_reported() {
    for l in [300.0, 1e4, 1e5] {
        for (rtol, kmax) in [(1e-2, 12), (1e-3, 12), (1e-6, 12), (1e-6, 3), (1e-3, 1), (1e-10, 12)] {
            let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = -l * (y[0] - t.cos());
            let o = Options { max_order: kmax, ..options(rtol, rtol) };
            let s = run(&f, 0.0, if l < 1e3 { 10.0 } else { 1.0 }, &[1.0], &o).unwrap();
            assert!(s.stiff.is_some_and(|t| t < 0.75 * s.t_end), "{l} {rtol} {kmax}: {:?} of {}", s.stiff, s.stats.steps);
            // the run can be ended there
            let (w, p) = stopped(run(&f, 0.0, s.t_end, &[1.0], &Options { stop_if_stiff: true, ..o }));
            assert_eq!((w, Some(p.t_end)), (Stop::Stiff, s.stiff));
            assert_eq!(p.y.last(), Some(&p.y_end));
        }
    }
    // a run cut off by max_steps says so too
    let (w, s) = stopped(run(&|_, y, d| d[0] = -1e9 * y[0], 0.0, 1.0, &[1.0], &Options { max_steps: Some(100_000), ..Options::default() }));
    assert!(w == Stop::MaxSteps && s.stiff.is_some() && s.steps.len() as u64 + s.stats.rejected == 100_000);
    assert!(Error::<()>::Stopped(w, Box::new(s)).to_string().contains("stiff"));
    // not stiff, however loose the tolerance or low the order
    for (rtol, kmax) in [(0.1, 12), (1e-2, 12), (1e-3, 12), (1e-3, 4), (1e-3, 1), (1e-6, 12), (1e-6, 2), (1e-9, 12)] {
        let s = run(&|_, y, d| (d[0], d[1]) = (y[1], -y[0]), 0.0, 300.0, &[1.0, 0.0], &Options { max_order: kmax, ..options(rtol, 1e-3 * rtol) }).unwrap();
        assert_eq!(s.stiff, None, "{rtol} {kmax}");
    }
}

#[test]
fn tolerances_near_rounding() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] * t.cos();
    for rtol in [0.0, 1e-300, 1e-17, 1e-16, 1e-15, 1e-14, 2.2e-14, 3e-14] {
        let s = run(&f, 0.0, 20.0, &[1.0], &options(rtol, 0.0)).unwrap();
        assert_eq!(s.rtol, rtol.max(100.0 * f64::EPSILON));
        for (t, y) in s.t.iter().zip(&s.y) {
            assert!((y[0] / t.sin().exp() - 1.0).abs() < 1e-13);
        }
        assert!(s.stats.rhs < 2000);
    }
    // many steps: what rounding cuts off y is carried along. y' = 1 + (0.1 of rounding) over 10^5 steps
    let o = Options { max_step: Some(1e-5), max_steps: None, ..options(1e-13, 1e-13) };
    let s = run(&|_, _, d| d[0] = 0.1, 0.0, 1.0, &[1e3], &o).unwrap();
    println!("{} steps, error {:e}", s.stats.steps, s.y_end[0] - 1000.1);
    assert!(s.stats.steps >= 100_000 && (s.y_end[0] - 1000.1).abs() <= 2.0 * 1.2e-13);
    // weight 0
    let (w, _) = stopped(run(&|t, _, d| d[0] = t, 0.0, 1.0, &[0.0], &options(1e-3, 0.0)));
    assert_eq!(w, Stop::ZeroWeight);
    assert_eq!(run(&|_, y, d| (d[0], d[1]) = (0.0, y[1]), 0.0, 1.0, &[0.0, 1.0], &options(1e-3, 0.0)).unwrap().y_end[0], 0.0);
}

#[test]
fn a_narrow_pulse() {
    // y' = a pulse of height 1/w at c, integral 1; y = 0 before it. What SPEC.md says of max_step
    let pulse = |c: f64, w: f64| move |t: f64, _: &[f64], d: &mut [f64]| d[0] = (-((t - c) / w).powi(2)).exp() / (w * std::f64::consts::PI.sqrt());
    let mut missed = vec![];
    for w in [3e-2, 1e-2, 3e-3, 1e-3, 1e-4] {
        let mut m = [0; 2];
        for i in 0..200 {
            let c = 0.2 + 0.6 * i as f64 / 199.0;
            for (j, max_step) in [None, Some(2.0 * w)].into_iter().enumerate() {
                let s = run(&pulse(c, w), 0.0, 1.0, &[0.0], &Options { max_step, ..Options::default() }).unwrap();
                if s.y_end[0] < 0.5 { m[j] += 1 } else { assert!((s.y_end[0] - 1.0).abs() < 0.02, "{w} {c} {}", s.y_end[0]) }
            }
        }
        missed.push((w, m));
    }
    println!("missed of 200 by default, with max_step = 2 w: {missed:?}");
    assert!(missed.iter().all(|m| m.1[1] == 0));
    assert!(missed[4].1[0] > 100);
}

#[test]
fn default_step_sizes() {
    // a tenth of the interval at most, so a square pulse of that width is always seen
    for i in 0..400 {
        let c = 0.2 + 0.6 * i as f64 / 399.0;
        let s = run(&|t, _, d| d[0] = if (t - c).abs() < 0.05 { 10.0 } else { 0.0 }, 0.0, 1.0, &[0.0], &Options::default()).unwrap();
        assert!((s.y_end[0] - 1.0).abs() < 0.02 && s.steps.iter().all(|i| i.to - i.from < 0.1 + 1e-12));
    }
    // the first step on y' = -l y: h l <= sqrt(0.2 rtol)
    for l in [1.0, 1e3, 1e5, 1e9] {
        for rtol in [1e-2, 1e-3, 1e-6, 1e-10] {
            let (_, s) = match run(&|_, y, d| d[0] = -l * y[0], 0.0, 1.0, &[1.0], &Options { max_steps: Some(1), ..options(rtol, 1e-3 * rtol) }) { Err(Error::Stopped(w, s)) => (w, s), r => panic!("{r:?}") };
            assert!(s.steps.len() == 1 && s.steps[0].to * l <= 1.01 * (0.2 * rtol).sqrt(), "{l} {rtol} {:?}", s.steps);
        }
    }
}

#[test]
fn ends_of_the_interval() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] * t.cos();
    let s = run(&|_, _, _| panic!("f is not needed"), 3.0, 3.0, &[1.0, 2.0], &Options::default()).unwrap();
    assert_eq!((s.t, s.y, s.t_end, s.stats.rhs), (vec![3.0], vec![vec![1.0, 2.0]], 3.0, 0));
    let s = run(&f, 3.0, 3.0, &[1.0], &Options { output: Output::Times(vec![3.0, 3.0]), ..Options::default() }).unwrap();
    assert_eq!((s.t.len(), s.y.len()), (2, 2));
    // f is never called outside, tf is hit to the bit, no step is longer than max_step
    for (t0, tf) in [(0.0, 1.0), (1.0, 0.0), (0.1, 0.7), (1e9, 1e9 + 0.3), (-1e-300, 1e-300), (5.0, 5.0f64.next_up()), (5.0f64.next_up(), 5.0), (0.0, 5e-324), (1.0, 1.0 + 1e-15), (1.7e9, 1.7e9 + 3e-6), (1e300, -1e300)] {
        for max_step in [None, Some(0.013)] {
            // (a growth of e over the interval, or next to none where t has no room for more than a few steps)
            let few = (tf - t0 as f64).abs() < 100.0 * (t0.next_up() - t0);
            let unit = if few { 1e-4 } else { 1.0 } / (tf - t0).abs().max(1e-300);
            let g = |t: f64, y: &[f64], d: &mut [f64]| { assert!(t >= t0.min(tf) && t <= t0.max(tf)); d[0] = unit * (tf - t0).signum() * y[0] };
            match run(&g, t0, tf, &[1.0], &Options { max_step, max_steps: Some(1000), ..Options::default() }) {
                Ok(s) => {
                    assert_eq!(s.t.last().unwrap().to_bits(), tf.to_bits());
                    if (tf - t0).abs() > 1e-20 {
                        assert!((s.y_end[0] - (unit * (tf - t0).abs()).exp()).abs() < 6e-3, "{t0} {tf} {:?}", s.y_end);
                    }
                    assert!(s.steps.iter().all(|i| (i.to - i.from).abs() <= max_step.unwrap_or(f64::INFINITY) + 1e-6));
                }
                Err(Error::Stopped(Stop::MaxSteps, _)) if (tf - t0).abs() > 20.0 => {}
                Err(Error::Stopped(Stop::StepTooSmall, _)) if t0 == 1e300 && max_step.is_some() => {}
                r => panic!("{t0} {tf}: {r:?}"),
            }
        }
    }
    let (w, _) = stopped(run(&f, 1e9, 1e9 + 1.0, &[1.0], &Options { max_step: Some(1e-8), ..Options::default() }));
    assert_eq!(w, Stop::StepTooSmall);
}

#[test]
fn units_of_time_and_direction_change_nothing() {
    // t in units of 2^-q and backwards: the same numbers to the bit
    let run_in = |u: f64| {
        let f = move |t: f64, y: &[f64], d: &mut [f64]| { let c = (t * u).cos(); (d[0], d[1]) = (u * (y[0] * c - y[1]), u * y[0]) };
        run(&f, 0.0, 10.0 / u, &[1.0, 0.0], &options(1e-7, 1e-9)).unwrap()
    };
    let a = run_in(1.0);
    for u in [2f64.powi(30), 2f64.powi(-40), -1.0, -(2f64.powi(7))] {
        let b = run_in(u);
        // (backwards f(t) = cos is even and u flips the sign: the mirrored problem)
        assert_eq!(a.stats, b.stats);
        assert_eq!(a.y, b.y);
    }
}

#[test]
fn values_that_are_not_numbers() {
    let o = Options::default();
    // from the start
    for v in [f64::NAN, f64::INFINITY] {
        assert_eq!(run(&|_, _, d| d[0] = v, 0.0, 1.0, &[1.0], &o), Err(Error::StartNotFinite));
    }
    assert_eq!(run(&|_, _, _| {}, 0.0, 1.0, &[1.0], &o), Err(Error::StartNotFinite), "f that writes nothing");
    // from some time on: stops just before it
    let (w, s) = stopped(run(&|t, y, d| d[0] = if t < 0.5 { y[0] } else { f64::NAN }, 0.0, 1.0, &[1.0], &o));
    assert!(w == Stop::NotFinite && s.t_end < 0.5 && s.t_end > 0.5 - 1e-12 && s.stats.rhs < 1000, "{} {}", s.t_end, s.stats.rhs);
    assert!((s.y_end[0] - 0.5f64.exp()).abs() < 5e-3);
    // y' = -sqrt(y) can't be evaluated below 0, and y = 0 is reached at t = 2: an error, or 0 from there on
    match run(&|_, y, d| d[0] = -y[0].sqrt(), 0.0, 3.0, &[1.0], &o) {
        Ok(s) => assert!(s.y_end[0].abs() < 1e-3),
        Err(Error::Stopped(Stop::NotFinite, s)) => assert!((s.t_end - 2.0).abs() < 0.1),
        r => panic!("{r:?}"),
    }
    // poles: y = 1/(1 - t), tan t
    for (f, pole) in [(Box::new(|_: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] * y[0]) as Box<dyn Fn(f64, &[f64], &mut [f64])>, 1.0), (Box::new(|_, y, d| d[0] = 0.25 + 0.75 * y[0] * y[0]), 0.0)] {
        let (w, s) = stopped(run(&f, 0.0, 10.0, &[1.0], &o));
        assert!(matches!(w, Stop::StepTooSmall | Stop::NotFinite), "{w:?}");
        assert!(pole == 0.0 || (s.t_end - pole).abs() < 0.01, "{}", s.t_end);
    }
    // growth beyond the largest number
    let (w, s) = stopped(run(&|_, y, d| d[0] = 10.0 * y[0], 0.0, 100.0, &[1.0], &o));
    assert!(w == Stop::NotFinite && s.t_end > 70.0);
    // huge and tiny numbers
    for scale in [1e-300, 1e-160, 1e160, 1e300] {
        for norm in [Norm::Max, Norm::Whole, Norm::Rms] {
            let s = run(&|_, y, d| (d[0], d[1]) = (y[1], -y[0]), 0.0, 5.0, &[scale, 0.0], &Options { norm, ..options(1e-6, 1e-9 * scale) }).unwrap();
            assert!((s.y_end[0] / scale - 5f64.cos()).abs() < 1e-4 && s.stats.rhs < 300, "{scale} {norm:?} {}", s.stats.rhs);
        }
    }
}

#[test]
fn values_that_are_not_numbers_only_at_one_of_the_two_calls() {
    // f at the predicted value is fine, at the corrected one (the second call with the same t) it isn't
    let last = std::cell::Cell::new(f64::NAN);
    let f = |t: f64, y: &[f64], d: &mut [f64]| { d[0] = if t > 0.5 && last.get() == t { f64::NAN } else { -y[0] }; last.set(t); };
    let (w, s) = stopped(run(&f, 0.0, 1.0, &[1.0], &Options::default()));
    assert!(w == Stop::NotFinite && s.t_end <= 0.5 && s.t_end > 0.499);
    // f that doesn't look at y: y runs over the largest number, at the predictor or only at the corrector
    for i in 0..400 {
        let c = 1e305 * (1.0 + i as f64 / 4.0);
        let f = |t: f64, y: &[f64], d: &mut [f64]| { assert!(y[0].is_finite()); d[0] = c * t };
        match run(&f, 0.0, 10.0, &[0.0], &options(1e-3, 1e290)) {
            Ok(s) => assert!(50.0 * c < f64::MAX && s.y.iter().all(|y| y[0].is_finite())),
            Err(Error::Stopped(Stop::NotFinite, s)) => assert!(50.0 * c > 0.3 * f64::MAX && s.y.iter().all(|y| y[0].is_finite()), "{c}"),
            r => panic!("{r:?}"),
        }
    }
}

/// An unknown far below its atol: SPEC.md, "Not claimed". y' = l ((t - 0.3) y - y^3) falls and grows again.
#[test]
fn far_below_atol() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = 500.0 * ((t - 0.3) * y[0] - y[0] * y[0] * y[0]);
    // the fault exists (if this ever fails, SPEC.md and the doc comments can be made better)
    assert!((run(&f, 0.0, 1.0, &[0.9], &Options::default()).unwrap().y_end[0] + 0.836).abs() < 3e-3, "the example in the doc comment of atol");
    let wrong = [0.001, 0.02, 0.1, 0.3, 0.5, 0.9, 2.0].iter().filter(|&&y0| run(&f, 0.0, 1.0, &[y0], &Options::default()).unwrap().y_end[0] < 0.0).count();
    println!("wrong signs at the defaults: {wrong} of 7");
    assert!(wrong > 0);
    // the cure that the doc comment of atol names
    for y0 in [0.001, 0.02, 0.1, 0.3, 0.5, 0.9, 2.0] {
        for atol in [1e-14, 0.0] {
            assert!((run(&f, 0.0, 1.0, &[y0], &options(1e-3, atol)).unwrap().y_end[0] - 0.836).abs() < 3e-3);
            let g = |_: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] - y[0] * y[0] * y[0];
            assert!((run(&g, 0.0, 40.0, &[1e-8], &options(1e-3, atol * 1e4)).unwrap().y_end[0] - 1.0).abs() < 1e-2);
        }
    }
}

#[test]
fn never_beyond_the_end() {
    let mut r = Random(3);
    for _ in 0..20000 {
        let (t0, tf) = (r.unit() * 10f64.powi(r.below(8) as i32), r.unit() * 10f64.powi(r.below(8) as i32));
        let f = |t: f64, y: &[f64], d: &mut [f64]| { assert!(t >= t0.min(tf) && t <= t0.max(tf)); d[0] = y[0] / (t.abs() + 1.0) };
        let s = run(&f, t0, tf, &[1.0], &options(1e-3, 1e-6)).unwrap();
        assert_eq!(s.t_end, tf);
        for i in &s.steps {
            assert!((i.to - i.from).abs() >= 3.0 * (i.from.next_up() - i.from) || i.to == tf);
        }
    }
}

#[test]
fn output_times_dont_change_the_steps() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| (d[0], d[1]) = (y[1] * t.cos(), -y[0]);
    for (t0, tf) in [(0.0, 10.0), (10.0, 0.0)] {
        for q in [3, 6, 10, 13] {
            let o = Options { dense: true, ..options(10f64.powi(-q), 10f64.powi(-q - 2)) };
            let a = run(&f, t0, tf, &[1.0, 0.5], &o).unwrap();
            let d = a.dense.as_ref().unwrap();
            assert_eq!(d.range(), Some((t0, tf)));
            // at the steps, beside them, between them, twice the same
            let mut times: Vec<f64> = a.t.iter().flat_map(|&t| [t.next_down(), t, t, t.next_up()]).chain((0..=777).map(|i| i as f64 / 77.7)).filter(|t| (0.0..=10.0).contains(t)).collect();
            times.sort_by(f64::total_cmp);
            if tf < t0 { times.reverse() }
            let b = run(&f, t0, tf, &[1.0, 0.5], &Options { output: Output::Times(times.clone()), dense: false, ..o.clone() }).unwrap();
            assert_eq!((a.steps.clone(), a.stats, &a.y_end), (b.steps, b.stats, &b.y_end));
            assert_eq!(b.t, times);
            for (t, y) in b.t.iter().zip(&b.y) {
                let (e, _) = d.eval(*t).unwrap();
                assert_eq!(&e, y, "{t}");
                if let Some(i) = a.t.iter().position(|s| s == t) {
                    assert_eq!(&a.y[i], y, "at a step, to the bit");
                }
            }
            // y and y' are continuous at the joints, y' is f there
            for (i, p) in d.pieces().windows(2).enumerate() {
                let t = p[0].range().1;
                let (l, r) = (p[0].eval(t).unwrap(), p[1].eval(t).unwrap());
                let mut g = [0.0; 2];
                f(t, &a.y[i + 1], &mut g);
                for c in 0..2 {
                    assert_eq!(l.0[c], r.0[c]);
                    assert!((l.1[c] - r.1[c]).abs() < 1e-12 && (l.1[c] - g[c]).abs() < 1e-12, "{} {} {}", l.1[c], r.1[c], g[c]);
                }
            }
            // the coefficients in powers, for event locators
            for p in d.pieces() {
                let (u, v) = p.range();
                let c = p.powers();
                for s in [0.0, 0.3, 0.77, 1.0] {
                    let t = u + s * (v - u);
                    let (y, yp) = p.eval(if v > u { t.clamp(u, v) } else { t.clamp(v, u) }).unwrap();
                    for l in 0..2 {
                        let at = c[l].iter().rev().fold(0.0, |a, b| a * s + b);
                        let slope = c[l].iter().enumerate().skip(1).rev().fold(0.0, |a, (m, b)| a * s + m as f64 * b) / (v - u);
                        assert!((at - y[l]).abs() < 1e-12 && (slope - yp[l]).abs() < 1e-10, "{at} {} {slope} {}", y[l], yp[l]);
                    }
                }
            }
            assert_eq!((d.eval(-1e-9), d.eval(f64::NAN), d.eval(10.1)), (None, None, None));
            // refine
            let c = run(&f, t0, tf, &[1.0, 0.5], &Options { output: Output::Steps { refine: 4 }, ..o }).unwrap();
            assert_eq!(c.t.len(), 4 * a.steps.len() + 1);
            assert!(c.t.windows(2).all(|w| (w[1] > w[0]) == (tf > t0) && w[0] != w[1]));
        }
    }
}

#[test]
fn bad_input() {
    let f = |_: f64, y: &[f64], d: &mut [f64]| d.copy_from_slice(y);
    let d = Options::default;
    let bad = |t0: f64, tf: f64, y0: &[f64], o: Options| match run(&f, t0, tf, y0, &o) { Err(Error::Input(b)) => b, r => panic!("{r:?}") };
    let nan = f64::NAN;
    assert_eq!(bad(0.0, 1.0, &[], d()), BadInput::Size);
    assert_eq!(bad(0.0, 1.0, &[], Options { output: Output::Times(vec![0.5]), ..d() }), BadInput::Size);
    for (t0, tf, y) in [(nan, 1.0, 1.0), (0.0, nan, 1.0), (0.0, f64::INFINITY, 1.0), (-1.7e308, 1.7e308, 1.0), (0.0, 1.0, nan), (0.0, 1.0, f64::INFINITY)] {
        assert_eq!(bad(t0, tf, &[y], d()), BadInput::Value);
    }
    for o in [options(-1.0, 1.0), options(nan, 1.0), options(1e-3, -1.0), options(1e-3, nan), options(f64::INFINITY, 1.0), Options { max_order: 0, ..d() }, Options { max_order: 13, ..d() }, Options { first_step: Some(0.0), ..d() },
        Options { first_step: Some(nan), ..d() }, Options { max_step: Some(-1.0), ..d() }, Options { output: Output::Steps { refine: 0 }, ..d() }] {
        assert_eq!(bad(0.0, 1.0, &[1.0], o), BadInput::Value);
    }
    assert_eq!(bad(0.0, 1.0, &[1.0], Options { atol: Tol::Vector(vec![1.0; 2]), ..d() }), BadInput::Length);
    for t in [vec![0.5, 0.4], vec![-0.1], vec![1.1], vec![nan], vec![0.1, nan]] {
        assert_eq!(bad(0.0, 1.0, &[1.0], Options { output: Output::Times(t), ..d() }), BadInput::Times);
    }
    assert_eq!(run(&f, 0.0, 1.0, &[1.0], &Options { output: Output::Times(vec![]), ..d() }).unwrap().t.len(), 0);
    let (w, s) = stopped(run(&f, 0.0, 1.0, &[1.0], &Options { max_steps: Some(0), ..d() }));
    assert!(w == Stop::MaxSteps && s.t_end == 0.0 && s.y_end == [1.0]);
}

#[test]
fn errors_of_f_and_single_steps() {
    // an error at any call ends the run; the integrator can go on after it as if nothing had happened
    let count = std::cell::Cell::new(0);
    let f = |t: f64, y: &[f64], d: &mut [f64]| -> Result<(), u64> { count.set(count.get() + 1); d[0] = y[0] * t.cos(); Ok(()) };
    let s = solve(f, 0.0, 5.0, &[1.0], &Options::default()).unwrap();
    assert_eq!(count.get(), s.stats.rhs);
    for fail in 1..=s.stats.rhs {
        count.set(0);
        let g = |t: f64, y: &[f64], d: &mut [f64]| { f(t, y, d)?; if count.get() == fail { Err(fail) } else { Ok(()) } };
        assert_eq!(solve(g, 0.0, 5.0, &[1.0], &Options::default()), Err(Error::User(fail)));
        count.set(0);
        let Ok(mut i) = Integrator::new(g, 0.0, 5.0, &[1.0], &Options::default()) else { continue };
        assert!(i.piece().is_none());
        loop {
            match i.step(g) {
                Err(e) => assert_eq!(e, fail),
                Ok(Progress::Step(_)) => {
                    let p = i.piece().unwrap().eval(i.t()).unwrap();
                    assert_eq!(p.0, i.y());
                    assert!((p.1[0] - i.yp()[0]).abs() < 1e-13);
                }
                Ok(Progress::AtEnd) => break,
                Ok(w) => panic!("{w:?}"),
            }
        }
        // (the step begun again: its size may have changed after a refused try, not its accuracy)
        assert!(i.t() == 5.0 && (i.y()[0] - 5f64.sin().exp()).abs() < 5e-3);
    }
}

#[test]
fn odd_values_everywhere() {
    let odd = [0.0, -0.0, 5e-324, 1e-310, 1e-200, 1e-17, 1.0, -1.0, 3.7, 1e10, 1e200, 1.7e308, -1.7e308, f64::INFINITY, f64::NAN];
    let mut r = Random(11);
    let mut ends = [0; 4];
    for _ in 0..30000 {
        let mut v = || if r.below(3) == 0 { odd[r.below(odd.len())] } else { 10.0 * r.unit() - 5.0 };
        let (t0, tf, y0, c) = (v(), v(), [v(), v()], [v(), v(), v(), v()]);
        let o = Options {
            rtol: v().abs(), atol: Tol::Vector(vec![v().abs(), v().abs()]), norm: Norm::Max, max_order: 12,
            first_step: if v() > 0.0 { Some(v().abs()) } else { None }, max_step: if v() > 3.0 { Some(v().abs()) } else { None },
            max_steps: Some(300), output: Output::Steps { refine: 2 }, dense: v() > 0.0, stop_if_stiff: false,
        };
        let o = Options { norm: [Norm::Max, Norm::Whole, Norm::Rms][r.below(3)], max_order: 1 + r.below(12), ..o };
        let f = |t: f64, y: &[f64], d: &mut [f64]| (d[0], d[1]) = (c[0] * y[1] + c[1], c[2] * y[0] * y[0] + c[3] * t.sin());
        let s = match run(&f, t0, tf, &y0, &o) {
            Ok(s) => { ends[0] += 1; assert_eq!(s.t_end, tf); s }
            Err(Error::Stopped(_, s)) => { ends[1] += 1; *s }
            Err(Error::Input(_)) => { ends[2] += 1; continue }
            Err(_) => { ends[3] += 1; continue }
        };
        assert!(s.y.iter().flatten().chain(&s.y_end).all(|x| x.is_finite()), "{s:?}");
        assert!(s.t.windows(2).all(|w| if tf > t0 { w[1] > w[0] } else { w[1] < w[0] }));
        assert!(s.steps.iter().all(|i| i.error <= 1.0));
    }
    println!("Done, stopped, bad input, start: {ends:?}");
    assert!(ends[0] > 1000 && ends[1] > 1000);
}
