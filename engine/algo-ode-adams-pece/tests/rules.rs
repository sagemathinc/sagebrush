//! The choice of order and step against a replay from SPEC.md (check/src/rules.rs), and what else SPEC.md promises that a wrong answer wouldn't show.
mod common;
use adams_check::rules::{replay, Options as Rules, Replay};
use adams_check::Claim;
use common::*;
use ode_adams_pece::*;

type Rhs = Box<dyn Fn(f64, &[f64], &mut [f64])>;

fn replayed(f: &Rhs, y0: &[f64], s: &Solution, tf: f64, o: &Options) -> Replay {
    let n = y0.len();
    let atol = match &o.atol { Tol::Scalar(a) => vec![*a; n], Tol::Vector(v) => v.clone() };
    let norm = match o.norm { Norm::Max => adams_check::Norm::Max, Norm::Whole => adams_check::Norm::Whole, Norm::Rms => adams_check::Norm::Rms };
    let orders: Vec<usize> = s.steps.iter().map(|i| i.order).collect();
    let mut g = |t: f64, y: &[f64]| { let mut d = vec![f64::NAN; n]; f(t, y, &mut d); d };
    let c = Claim { start: (s.t[0], y0), end: s.t_end, t: &s.t, y: &s.y, orders: &orders, rtol: s.rtol, atol: &atol, norm };
    replay(&mut g, &c, tf, &Rules { first_step: o.first_step, max_step: o.max_step, max_order: o.max_order })
}

#[test]
fn order_and_step_follow_the_rules() {
    let cases: Vec<(&str, Rhs, f64, f64, Vec<f64>)> = vec![
        ("y cos t", Box::new(|t, y, d| d[0] = y[0] * t.cos()), 0.0, 20.0, vec![1.0]),
        ("van der Pol, backwards", Box::new(|_, y, d| { d[0] = -y[1]; d[1] = -(3.0 * (1.0 - y[0] * y[0]) * y[1] - y[0]); }), 30.0, 0.0, vec![2.0, 0.1]),
        ("Lorenz", Box::new(|_, y, d| { d[0] = 10.0 * (y[1] - y[0]); d[1] = y[0] * (28.0 - y[2]) - y[1]; d[2] = y[0] * y[1] - 8.0 / 3.0 * y[2]; }), 0.0, 15.0, vec![1.0; 3]),
        ("Kepler", Box::new(kepler_rhs), 0.0, 20.0, vec![0.4, 0.0, 0.0, 2.0]),
        ("stiff", Box::new(|t, y, d| d[0] = -40.0 * (y[0] - t.cos())), 0.0, 10.0, vec![1.0]),
        ("jumps", Box::new(|t, y, d| d[0] = if (t / 0.7).floor() % 2.0 == 0.0 { 1.0 } else { -1e4 } - y[0]), 0.0, 5.0, vec![1.0]),
        ("not a number from 2 on", Box::new(|t, y, d| d[0] = if t < 2.0 { -y[0] } else { f64::NAN }), 0.0, 5.0, vec![1.0]),
        ("not a number above 1", Box::new(|t, y, d| d[0] = if y[0] < 1.0 { (3.0 * t).cos() } else { f64::NAN }), 0.0, 5.0, vec![0.8]),
        ("pole", Box::new(|_, y, d| d[0] = 1.0 + y[0] * y[0]), 0.0, 5.0, vec![0.0]),
        ("from rest", Box::new(|t, _, d| d[0] = (5.0 * t).sin()), 0.0, 5.0, vec![1.0]),
        ("fast start", Box::new(|t, y, d| d[0] = -1e4 * (y[0] - t)), 0.0, 0.01, vec![1.0]),
        ("ripple", Box::new(|t, _, d| d[0] = t.cos() + (1e3 * t).sin()), 0.0, 1.0, vec![1.0]),
        ("slow start", Box::new(|t, y, d| d[0] = 0.01 * y[0] * (3.0 * t).cos()), 0.0, 10.0, vec![1.0]),
    ];
    let (mut steps, mut refused, mut failed, mut stuck) = (0, 0, 0, 0);
    let (mut unsure, mut rounding, mut equal, mut runs, mut compared, mut counts) = (0, 0, 0, 0, 0, vec![]);
    let mut seen = [0; 13];
    let mut bad: Vec<String> = vec![];
    let mut off = 0;
    for (name, f, t0, tf, y0) in &cases {
        for norm in [Norm::Max, Norm::Whole, Norm::Rms] {
            for (rtol, max_order, first_step, max_step) in [(1e-2, 12, None, None), (1e-3, 12, None, None), (1e-3, 3, None, None), (1e-3, 2, None, None), (1e-3, 1, None, None), (1e-5, 12, Some(1e-4), None), (1e-6, 5, None, Some(0.11)), (1e-7, 12, None, None), (1e-6, 12, Some(10.0), None)] {
                let o = Options { norm, max_order, first_step, max_step, ..options(rtol, 1e-2 * rtol) };
                let (s, stop) = match run(f, *t0, *tf, y0, &o) {
                    Ok(s) => (s, false),
                    Err(Error::Stopped(Stop::StepTooSmall | Stop::NotFinite, s)) => (*s, true),
                    r => panic!("{name}: {r:?}"),
                };
                let r = replayed(f, y0, &s, *tf, &o);
                let tries = (s.stats.rejected as usize, s.stats.failed as usize);
                off += r.off.len();
                if !r.off.is_empty() { bad.push(format!("{name} {norm:?} {rtol} {max_order}: {} of {} steps, first {:?}", r.off.len(), s.steps.len(), r.off[0])); }
                unsure += r.unsure;
                rounding += r.rounding;
                equal += r.equal;
                runs += 1;
                // (where rounding decides at some step, the count of refused tries can differ a little)
                if r.rounding == 0 {
                    compared += 1;
                } else if (r.rejected, r.failed, r.stuck) != (tries.0, tries.1, stop) {
                    counts.push((r.rejected + r.failed).abs_diff(tries.0 + tries.1));
                    assert!(r.stuck == stop);
                }
                if r.rounding == 0 && r.off.is_empty() && (r.rejected, r.failed, r.stuck) != (tries.0, tries.1, stop) { bad.push(format!("{name} {norm:?} {rtol} {max_order}: {r:?} {:?}", s.stats)); off += 1; }
                steps += s.steps.len();
                refused += r.rejected;
                failed += r.failed;
                stuck += usize::from(stop);
                for i in &s.steps { seen[i.order] += 1; }
            }
        }
    }
    println!("bad {off}: {bad:#?}");
    println!("{rounding} steps with an estimate near its rounding, {unsure} differences there, {equal} of them by two equal sizes only");
    println!("refusals and stop compared in {compared} of {runs} runs; in the others the refusals differ in {} runs, by {counts:?}", counts.len());
    println!("{steps} steps, {refused} refused, {failed} not finite, {stuck} runs stopped; steps of order 1 to 12: {:?}", &seen[1..]);
    // where two estimates are equal but for rounding, the replay may choose otherwise (counted, and few)
    assert!(off == 0 && counts.len() < 30 && counts.iter().all(|&c| c <= 3) && unsure <= 100 && rounding < steps / 10, "{off} {unsure} {rounding}");
    assert!(seen[1..].iter().all(|&c| c > 0) && failed > 100 && stuck > 30);
}

#[test]
fn stiffness_follows_its_rule() {
    // the score of SPEC.md, from the steps given; time and value of the report. Sizes of |h| |df| / |dy| by a linear f
    let mut reported = 0;
    for l in [3.0, 30.0, 3000.0] {
        for (rtol, max_order) in [(1e-2, 12), (1e-3, 12), (1e-6, 12), (1e-6, 6), (1e-4, 2)] {
            let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = -l * (y[0] - t.cos());
            let s = run(&f, 0.0, 1500.0 / l, &[1.0], &Options { max_order, ..options(rtol, rtol) }).unwrap();
            let (mut score, mut at) = (0i64, None);
            for i in &s.steps {
                assert!(i.stiffness == 0.0 || (i.stiffness / (l * (i.to - i.from)) - 1.0).abs() < 1e-3, "{} {}", i.stiffness, l * (i.to - i.from));
                score = if i.order <= 6 && i.stiffness > 0.5 { score + 1 } else { (score - 2).max(0) };
                if score == 200 && at.is_none() { at = Some(i.to); }
            }
            assert_eq!(s.stiff, at, "{l} {rtol}");
            let Some(end) = at else { continue };
            reported += 1;
            let r = run(&f, 0.0, 1500.0 / l, &[1.0], &Options { max_order, stop_if_stiff: true, ..options(rtol, rtol) });
            assert!(matches!(r, Err(Error::Stopped(Stop::Stiff, p)) if p.t_end == end));
        }
    }
    assert!(reported >= 10, "{reported}");
}

#[test]
fn stiff_at_the_last_step_is_no_stop() {
    // ends close to the time of the report: for some of them it comes with the last step
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = -3.0 * (y[0] - t.cos());
    let mut at_end = 0;
    for rtol in [1e-1, 1e-2, 1e-3] {
        let o = Options { stop_if_stiff: true, ..options(rtol, rtol) };
        let Err(Error::Stopped(Stop::Stiff, s)) = run(&f, 0.0, 1000.0, &[1.0], &o) else { panic!() };
        let o = Options { max_step: Some(100.0), ..o };
        for i in 0..400 {
            let tf = s.t_end - 1.0 + 0.005 * i as f64;
            match run(&f, 0.0, tf, &[1.0], &o) {
                Ok(s) => at_end += usize::from(s.stiff == Some(tf)),
                Err(Error::Stopped(Stop::Stiff, p)) => assert!(p.t_end < tf),
                r => panic!("{r:?}"),
            }
        }
    }
    println!("reported at the very end: {at_end} of 1200 runs");
    assert!(at_end > 0);
}

#[test]
fn out_is_reset_before_every_call() {
    // f writes nothing at the second call with the same t (the corrected value) after t = 0.5
    let last = std::cell::Cell::new(f64::NAN);
    let f = |t: f64, y: &[f64], d: &mut [f64]| {
        assert!(d.iter().all(|x| x.is_nan()));
        if !(t > 0.5 && last.get() == t) { d[0] = -y[0]; }
        last.set(t);
    };
    assert!(matches!(run(&f, 0.0, 1.0, &[1.0], &Options::default()), Err(Error::Stopped(Stop::NotFinite, _))));
}

#[test]
fn first_step_and_refine() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] * t.cos();
    let free = run(&f, 0.0, 10.0, &[1.0], &Options::default()).unwrap().steps[0].to;
    for h in [1e-9, 1e-6, 1e-4, 0.3 * free] {
        let s = run(&f, 0.0, 10.0, &[1.0], &Options { first_step: Some(h), ..Options::default() }).unwrap();
        assert_eq!(s.steps[0].to, h);
    }
    assert_eq!(run(&f, 0.0, 10.0, &[1.0], &Options { first_step: Some(5.0), ..Options::default() }).unwrap().steps[0].to, free);
    // the trial step, a thousandth of the interval, meets a value that isn't a number: a quarter of it is taken
    let gap = |t: f64, _: &[f64], d: &mut [f64]| d[0] = if (t - 0.01).abs() < 1e-3 { f64::NAN } else { 1e-9 };
    assert_eq!(run(&gap, 0.0, 10.0, &[1.0], &Options::default()).unwrap().steps[0].to, 0.0025);
    // below 4 spacings of t0 it can't be
    let s = run(&f, 1.0, 10.0, &[1.0], &Options { first_step: Some(1e-20), ..Options::default() }).unwrap();
    assert_eq!(s.steps[0].to - 1.0, 4.0 * f64::EPSILON);
    for refine in [2, 3, 7] {
        let s = run(&f, 0.0, 10.0, &[1.0], &Options { output: Output::Steps { refine }, ..Options::default() }).unwrap();
        for (i, w) in s.steps.iter().enumerate() {
            for j in 0..=refine {
                assert!((s.t[i * refine + j] - (w.from + (w.to - w.from) * j as f64 / refine as f64)).abs() < 1e-14 * 10.0);
            }
        }
    }
    // steps with room for a few doubles only: no time twice, all in order
    for tf in [1.0 + 3.0 * f64::EPSILON, 1.0 + 40.0 * f64::EPSILON] {
        let s = run(&f, 1.0, tf, &[1.0], &Options { output: Output::Steps { refine: 100 }, ..Options::default() }).unwrap();
        assert!(s.t.windows(2).all(|w| w[0] < w[1]));
    }
}

/// No limit on the unknowns, the output or the tries but the caller's own.
#[test]
fn no_limits_of_size() {
    let f = |t: f64, _: &[f64], d: &mut [f64]| d.fill(t.cos());
    let s = run(&f, 0.0, 1.0, &vec![0.0; 1_000_001], &options(1e-3, 1e-3)).unwrap();
    assert!(s.y_end.iter().all(|y| (y - 1f64.sin()).abs() < 1e-3));
    let s = run(&f, 0.0, 1.0, &[0.0], &Options { output: Output::Steps { refine: 20_000 }, ..Options::default() }).unwrap();
    assert_eq!(s.t.len(), 20_000 * s.steps.len() + 1);
    let s = run(&f, 0.0, 1.0, &[0.0], &Options { max_step: Some(1.0 / 150_000.0), ..Options::default() }).unwrap();
    assert!(s.stats.steps >= 150_000 && s.t_end == 1.0);
}

/// `stop` is asked before every try, also of those that never call f, and inside a step of many unknowns.
#[test]
fn stop_is_asked_where_f_is_not() {
    // the predicted y overflows until the step is lost in rounding: no call of f
    let f = |_: f64, _: &[f64], d: &mut [f64]| { d[0] = 1.7e308; Ok::<(), ()>(()) };
    let mut i = Integrator::new(f, 0.0, 1.0, &[f64::MAX], &options(1e-3, 0.0)).unwrap();
    let (calls, asked) = (std::cell::Cell::new(0), std::cell::Cell::new(0));
    let count = |t: f64, y: &[f64], d: &mut [f64]| { calls.set(calls.get() + 1); f(t, y, d) };
    let r = i.step_or_stop(count, || { asked.set(asked.get() + 1); if asked.get() == 15 { Err(()) } else { Ok(()) } });
    assert_eq!((r, calls.get(), i.stats().failed), (Err(()), 0, 14));
    // one step of many unknowns, stopped at each place that asks: nothing of it is taken, and it can go on
    let n = 200_000;
    let f = |t: f64, _: &[f64], d: &mut [f64]| { d.fill(t.cos()); Ok::<(), usize>(()) };
    let mut i = Integrator::new(f, 0.0, 1.0, &vec![0.0; n], &Options::default()).unwrap();
    for _ in 0..5 { i.step(f).unwrap(); }
    let (t, y) = (i.t(), i.y().to_vec());
    let mut ended = 0;
    for at in 1.. {
        let mut asked = 0;
        match i.step_or_stop(f, || { asked += 1; if asked == at { Err(at) } else { Ok(()) } }) {
            Err(e) => { ended += 1; assert!(e == at && i.t() == t && i.y() == y); }
            Ok(_) => break,
        }
    }
    assert!(ended > 3 && i.t() > t && (i.y()[n - 1] - i.t().sin()).abs() < 1e-3, "{ended}");
    let p = i.piece().unwrap();
    let mut all = vec![0.0; n * p.terms()];
    assert_eq!(p.powers_into(&mut all, || Err(7)), Err(7));
    assert_eq!(p.powers_into(&mut all, || Ok::<(), ()>(())), Ok(()));
    assert_eq!(all[(n - 1) * p.terms()..], p.powers()[n - 1]);
}

#[test]
fn the_reason_of_a_stop_is_the_last_one() {
    // y' = y^2 to its pole, with values that aren't finite above 1e6: tries of both kinds in the last step. The reason is that of the last try
    for limit in [1e2, 1e6, 1e10] {
        for rtol in [1e-3, 1e-6] {
            let good = std::cell::Cell::new(true);
            let f = |_: f64, y: &[f64], d: &mut [f64]| { good.set(y[0] < limit); d[0] = if y[0] < limit { y[0] * y[0] } else { f64::NAN } };
            let r = run(&f, 0.0, 5.0, &[1.0], &options(rtol, 1e-9));
            let Err(Error::Stopped(w, _)) = r else { panic!() };
            assert_eq!(w == Stop::NotFinite, !good.get(), "{w:?}");
        }
    }
    // first try not finite, all others refused by the error test: a jump right after t0 whose far side is not a number
    let f = |t: f64, _: &[f64], d: &mut [f64]| d[0] = if t <= 1.0 { 0.0 } else if t < 1.0 + 1e-9 { 1e30 } else { f64::NAN };
    match run(&f, 1.0, 2.0, &[1.0], &options(1e-3, 1e-3)) {
        Err(Error::Stopped(Stop::StepTooSmall, s)) => assert!(s.stats.failed > 0 && s.stats.rejected > 0),
        r => panic!("{r:?}"),
    }
}

#[test]
fn every_try_is_counted_against_max_steps() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = if t < 0.5 { y[0] } else { f64::NAN };
    let whole = run(&f, 0.0, 1.0, &[1.0], &Options::default());
    let Err(Error::Stopped(Stop::NotFinite, s)) = whole else { panic!() };
    let all = s.stats.steps + s.stats.rejected + s.stats.failed;
    for max_steps in 1..all {
        let Err(Error::Stopped(Stop::MaxSteps, s)) = run(&f, 0.0, 1.0, &[1.0], &Options { max_steps: Some(max_steps), ..Options::default() }) else { panic!("{max_steps} of {all}") };
        assert_eq!(s.stats.steps + s.stats.rejected + s.stats.failed, max_steps);
    }
}

#[test]
fn the_edge_of_the_number_range() {
    // f is given finite y in [t0, tf] only, also here
    let max = f64::MAX;
    for (t0, tf, y0, slope) in [(1e300, 0.0, 1.0, 1e30), (max, 1.0, 1.0, 0.0), (max, 0.0, 1.0, 1e-300), (-max, -1.0, 1.0, 0.0), (0.0, max, 0.0, 1.0), (0.0, 1.0, max, 1e306), (0.0, 1000.0, 0.0, 1e307), (0.0, 1.0, max, -1e308), (1e-320, 1e-310, 1.0, 1e300), (1.0, max, 1.0, -1.0)] {
        for o in [Options::default(), options(1e-3, 1e300), options(1e-9, 1e-9)] {
            let calls = std::cell::Cell::new(0);
            let f = |t: f64, y: &[f64], d: &mut [f64]| { assert!(y[0].is_finite() && t >= t0.min(tf) && t <= t0.max(tf), "{t} {y:?}"); calls.set(calls.get() + 1); d[0] = slope; };
            let s = match run(&f, t0, tf, &[y0], &o) { Ok(s) => s, Err(Error::Stopped(_, s)) => *s, r => panic!("{r:?}") };
            assert_eq!(calls.get(), s.stats.rhs);
            // tries without a call: at most h from the largest to the smallest number by fours, per step
            assert!(s.stats.failed <= 1100 * (s.stats.steps + 1));
        }
    }
    // p is finite and the corrected value isn't
    let f = |t: f64, y: &[f64], d: &mut [f64]| { assert!(y[0].is_finite()); d[0] = if t > 0.0 { 1.7e308 } else { 0.0 } };
    match run(&f, 0.0, 1e6, &[1.6e308], &Options { max_step: Some(1.0), ..options(1.0, 0.0) }) {
        Err(Error::Stopped(Stop::NotFinite, s)) => assert!(s.stats.failed > 0),
        r => panic!("{r:?}"),
    }
}

/// SPEC.md, "Output": the smallest step is never below 2.2e-308, also near t = 0.
#[test]
fn the_smallest_step_at_zero() {
    let f = |_: f64, _: &[f64], d: &mut [f64]| d[0] = 1.0;
    let r = |h: f64| run(&f, 0.0, 1e-307, &[1.0], &Options { max_step: Some(h), ..Options::default() });
    assert!(matches!(r(1e-309), Err(Error::Stopped(Stop::StepTooSmall, _))) && r(3e-308).is_ok());
}

/// SPEC.md, "Not claimed", the row on large t: y' = -l y from t0 = 1.7e9.
#[test]
fn unix_times() {
    for rtol in [1e-3, 1e-6, 1e-9] {
        let mut row = vec![];
        for l in [1.0, 2.0, 10.0, 100.0, 1e3, 1e4, 1e5, 1e6] {
            let t0 = 1.7e9;
            row.push(match run(&|_, y, d| d[0] = -l * y[0], t0, t0 + 20.0 / l, &[1.0], &options(rtol, 1e-3 * rtol)) {
                Ok(s) => {
                    let e = s.t.iter().zip(&s.y).map(|(t, y)| (y[0] - (-l * (t - t0)).exp()).abs()).fold(0.0, f64::max);
                    assert!(e < 20.0 * rtol);
                    format!("{e:.1e}")
                }
                Err(Error::Stopped(Stop::StepTooSmall, _)) => {
                    // (the first step, sqrt(0.2 rtol) / l, is near or below 4 spacings of t)
                    assert!((0.2 * rtol).sqrt() / l < 10.0 * 9.6e-7, "{rtol} {l}");
                    "StepTooSmall".into()
                }
                r => panic!("{r:?}"),
            });
        }
        println!("t0 = 1.7e9, rtol {rtol:e}, l = 1, 2, 10, ..., 1e6: {row:?}");
    }
    // the largest l that ends well, and that there is one: every l below it does, none above
    for (rtol, limit) in [(1e-3, 4.69e4), (1e-6, 1480.0), (1e-9, 46.9)] {
        let ok = |l: f64| match run(&|_, y, d| d[0] = -l * y[0], 1.7e9, 1.7e9 + 20.0 / l, &[1.0], &options(rtol, 1e-3 * rtol)) {
            Ok(_) => true,
            Err(Error::Stopped(Stop::StepTooSmall, _)) => false,
            r => panic!("{r:?}"),
        };
        let l: Vec<f64> = (-300..300).map(|i| limit * 1.01f64.powi(i)).collect();
        let good: Vec<bool> = l.iter().map(|l| ok(*l)).collect();
        let (last, first) = (good.iter().rposition(|g| *g).unwrap(), good.iter().position(|g| !g).unwrap());
        println!("rtol {rtol:e}: Ok up to l = {:.4e}, StepTooSmall first at {:.4e}", l[last], l[first]);
        assert!((l[last] / limit - 1.0).abs() < 0.02 && (l[first] / limit - 1.0).abs() < 0.02);
    }
}
