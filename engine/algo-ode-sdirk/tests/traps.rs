//! Faults that solvers of this kind have had: SPEC.md, "Traps".
mod common;
use common::Rng;
use ode_sdirk::*;
use sdirk_check::path::{examine, Task};

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn options(pair: Pair, rtol: f64, atol: f64) -> Options {
    Options { pair, rtol: Tol::Scalar(rtol), atol: Tol::Scalar(atol), ..Options::default() }
}

fn run(f: impl FnMut(f64, &[f64], &mut [f64]), y0: &[f64], out: &Output, o: &Options) -> Solution<()> {
    let mut f = f;
    let mut p = Problem::new(move |t: f64, y: &[f64], d: &mut [f64]| {
        f(t, y, d);
        Ok::<(), ()>(())
    });
    solve(&mut p, y0, out, o).unwrap()
}

/// Every step against Radau IIA; the largest local error in tolerances.
fn local(f: fn(f64, &[f64], &mut [f64]), mass: Option<Vec<f64>>, s: &Solution<()>, y0: &[f64], t0: f64, tf: f64, tol: (f64, f64)) -> f64 {
    let mut g = f;
    let mut task = Task { f: &mut g, mass, y0: y0.to_vec(), t0, tf, rtol: tol.0, atol: tol.1 };
    examine(&mut task, &s.t, &s.y, 50.0).unwrap()
}

/// y' = -L y with default options: no first step that jumps over the decay.
#[test]
fn decay() {
    let mut worst = [0.0f64; 3];
    for (k, pair) in PAIRS.into_iter().enumerate() {
        for (rtol, atol) in [(1e-3, 1e-6), (1e-2, 1e-4), (1e-6, 1e-9)] {
            for e in 0..=24 {
                let l = 10f64.powf(e as f64 / 2.0);
                for tf in [15.0 / l, 1.0, 2.0 / l, 0.1 / l] {
                    let s = run(move |_, y, o| o[0] = -l * y[0], &[1.0], &Output::Steps(0.0, tf), &options(pair, rtol, atol));
                    assert_eq!(s.status, Status::Done);
                    for (t, w) in s.t.windows(2).zip(s.y.windows(2)) {
                        let e = (w[1] - w[0] * (-l * (t[1] - t[0])).exp()).abs() / (rtol * w[0].abs().max(w[1].abs()) + atol);
                        worst[k] = worst[k].max(e);
                    }
                }
            }
        }
    }
    println!("decay: largest local error of a step, in tolerances: {worst:?}");
    assert!(worst.iter().all(|x| *x < 1.1));
}

/// A small fast oscillation beside a large slow part must not be damped away unseen.
#[test]
fn oscillation() {
    for pair in PAIRS {
        for w in [10.0, 300.0, 1e4] {
            for a in [1.0, 0.1, 0.02] {
                let tf = 100.0 / w;
                let s = run(move |_, y, o| o.copy_from_slice(&[w * (y[1] - 0.0), -w * (y[0] - 1.0)]), &[1.0 + a, 0.0], &Output::Steps(0.0, tf), &options(pair, 1e-3, 1e-3));
                assert_eq!(s.status, Status::Done);
                let mut e = 0.0f64;
                for (t, y) in s.t.windows(2).zip(s.y.chunks(2).collect::<Vec<_>>().windows(2)) {
                    let (c, d) = ((w * (t[1] - t[0])).cos(), (w * (t[1] - t[0])).sin());
                    let (u, v) = (y[0][0] - 1.0, y[0][1]);
                    e = e.max((y[1][0] - 1.0 - c * u - d * v).abs()).max((y[1][1] - c * v + d * u).abs());
                }
                assert!(e < 2.5e-3, "{pair:?} {w} {a}: {e}");
            }
        }
    }
}

fn robertson(_: f64, y: &[f64], o: &mut [f64]) {
    let (a, b, c) = (0.04 * y[0], 1e4 * y[1] * y[2], 3e7 * y[1] * y[1]);
    o.copy_from_slice(&[b - a, a - b - c, c]);
}
fn robertson_dae(_: f64, y: &[f64], o: &mut [f64]) {
    let (a, b, c) = (0.04 * y[0], 1e4 * y[1] * y[2], 3e7 * y[1] * y[1]);
    o.copy_from_slice(&[b - a, a - b - c, y[0] + y[1] + y[2] - 1.0]);
}
/// Ours: slow along y2 = 2 y1 - y1^3, then a jump, after 1.4 and 1.9 in turn.
fn relaxation(_: f64, y: &[f64], o: &mut [f64]) {
    o.copy_from_slice(&[5e3 * (2.0 * y[0] - y[0].powi(3) - y[1]), y[0] + 0.2]);
}
fn prothero(t: f64, y: &[f64], o: &mut [f64]) {
    o[0] = -1e6 * (y[0] - t.cos()) - t.sin();
}
fn brusselator(_: f64, y: &[f64], o: &mut [f64]) {
    o.copy_from_slice(&[1.0 + y[0] * y[0] * y[1] - 4.0 * y[0], 3.0 * y[0] - y[0] * y[0] * y[1]]);
}

/// Each step of whole runs, recomputed by Radau IIA.
#[test]
fn every_step_against_radau() {
    type F = fn(f64, &[f64], &mut [f64]);
    let m = Some(vec![1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0]);
    let cases: [(&str, F, Option<Vec<f64>>, Vec<f64>, f64, f64); 6] = [
        ("robertson", robertson, None, vec![1.0, 0.0, 0.0], 0.0, 40.0),
        ("robertson as a DAE", robertson_dae, m, vec![1.0, 0.0, 0.0], 0.0, 40.0),
        ("relaxation", relaxation, None, vec![1.0, 1.0], 0.0, 4.0),
        ("prothero, off", prothero, None, vec![2.0], 0.0, 10.0),
        ("brusselator", brusselator, None, vec![1.5, 3.0], 0.0, 20.0),
        ("brusselator, back", brusselator, None, vec![1.5, 3.0], 2.0, -3.0),
    ];
    for (name, f, mass, y0, t0, tf) in cases {
        for pair in PAIRS {
            for tol in [(1e-3, 1e-6), (1e-6, 1e-9)] {
                let mut p = Problem::new(move |t: f64, y: &[f64], o: &mut [f64]| {
                    f(t, y, o);
                    Ok::<(), ()>(())
                });
                p.mass = mass.clone();
                let s = solve(&mut p, &y0, &Output::Steps(t0, tf), &options(pair, tol.0, tol.1)).unwrap();
                assert_eq!(s.status, Status::Done);
                let e = local(f, mass.clone(), &s, &y0, t0, tf, tol);
                println!("{name} {pair:?} {:.0e}: {} steps, largest local error {e:.2}", tol.0, s.stats.steps);
                assert!(e < if pair == Pair::Esdirk54 { 12.0 } else { 2.0 }, "{name} {pair:?}");
            }
        }
    }
}

/// The same over many tolerances on the problem with jumps: one mesh says little.
#[test]
fn local_errors_over_tolerances() {
    for (pair, most) in [(Pair::TrBdf2, 1.5), (Pair::Esdirk43, 1.5), (Pair::Esdirk54, 16.0)] {
        let mut worst = 0.0f64;
        for k in 0..20 {
            let r = 1e-3 * 10f64.powf(-(k as f64) / 20.0);
            let s = run(relaxation, &[1.0, 1.0], &Output::Steps(0.0, 4.0), &options(pair, r, r * 1e-3));
            assert_eq!(s.status, Status::Done);
            worst = worst.max(local(relaxation, None, &s, &[1.0, 1.0], 0.0, 4.0, (r, r * 1e-3)));
        }
        println!("relaxation {pair:?}, 20 tolerances: largest local error {worst:.2}");
        assert!(worst < most, "{pair:?} {worst}");
    }
}

/// The largest local errors known of `Esdirk54` (SPEC.md, "Measured"): a stirred reactor.
#[test]
fn reactor() {
    let f = |_: f64, y: &[f64], o: &mut [f64]| {
        let r = 7.2e10 * (-8750.0 / y[1]).exp() * y[0];
        o.copy_from_slice(&[1.0 - y[0] - r, 350.0 - y[1] + 209.2 * r + 2.09 * (305.0 - y[1])]);
    };
    for (pair, most) in [(Pair::TrBdf2, 2.0), (Pair::Esdirk43, 2.0), (Pair::Esdirk54, 30.0)] {
        for (r, a) in [(1e-3, 1e-6), (1e-4, 1e-6), (10f64.powf(-4.75), 10f64.powf(-7.75))] {
            let s = run(f, &[0.5, 350.0], &Output::Steps(0.0, 10.0), &options(pair, r, a));
            assert_eq!(s.status, Status::Done);
            let e = local(f, None, &s, &[0.5, 350.0], 0.0, 10.0, (r, a));
            println!("reactor {pair:?} {r:.1e}: largest local error {e:.2}");
            assert!(e < most, "{pair:?} {r:e}: {e}");
        }
    }
}

/// The largest local error known of `Esdirk54`: a fast jump of FitzHugh and Nagumo's equations, where the estimate passes
/// through 0. The step from t = 48.15 is off by 153 tolerances. A stated limit (RESULTS.md), not a wrong value: the method solved
/// in 40 digits gives 153.4 too [found in this pack's review].
#[test]
fn fitzhugh_nagumo() {
    let f = |_: f64, y: &[f64], o: &mut [f64]| {
        o.copy_from_slice(&[1000.0 * (y[0] - y[0].powi(3) / 3.0 - y[1] + 0.5), 0.08 * (y[0] + 0.7 - 0.8 * y[1])]);
    };
    let r = 2.4547089156850286e-5;
    for (pair, low, high) in [(Pair::TrBdf2, 0.0, 1.5), (Pair::Esdirk43, 0.0, 1.5), (Pair::Esdirk54, 100.0, 200.0)] {
        let s = run(f, &[-1.0, 1.0], &Output::Steps(0.0, 100.0), &options(pair, r, r / 1000.0));
        assert_eq!(s.status, Status::Done);
        let mut g = f;
        let mut task = Task { f: &mut g, mass: None, y0: vec![-1.0, 1.0], t0: 0.0, tf: 100.0, rtol: r, atol: r / 1000.0 };
        let e = examine(&mut task, &s.t, &s.y, 1e4).unwrap();
        println!("FitzHugh-Nagumo {pair:?}: largest local error {e:.2}");
        assert!(low <= e && e < high, "{pair:?} {e}");
    }
}

/// An unknown that falls far below atol and grows again can get the wrong sign with `Done`: a stated limit
/// (SPEC.md, "Not claimed"; counted here, not asserted). The stated cures must work.
#[test]
fn below_atol_and_back() {
    for pair in PAIRS {
        let mut wrong = 0;
        for l in [200.0, 300.0, 500.0, 1000.0, 2000.0, 5000.0, 1e4] {
            for y0 in [0.5, 0.1, 0.01, 0.001] {
                let f = move |t: f64, y: &[f64], o: &mut [f64]| o[0] = l * ((t - 0.3) * y[0] - y[0].powi(3));
                // below the smallest y, at t = 0.3
                let least = 0.3 * y0 * (-0.045 * l).exp();
                for atol in [1e-6, 0.0, least] {
                    let s = run(f, &[y0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, atol));
                    assert_eq!(s.status, Status::Done);
                    let y = s.y[s.y.len() - 1];
                    if atol == 1e-6 {
                        wrong += usize::from(y < 0.0);
                    } else {
                        // y^2 = t - 0.3 up to 1/L
                        assert!((y - 0.7f64.sqrt()).abs() < 0.01, "{pair:?} {l} {y0} {atol:e}: {y}");
                    }
                }
            }
        }
        println!("{pair:?} below atol and back: wrong sign at the defaults in {wrong} of 28 runs");
        for l in [1e2, 1e3, 1e4, 1e5, 1e6] {
            for y0 in [1e-9, 1e-8, 1e-7, 1e-6, 1e-5] {
                for atol in [y0, 0.0] {
                    let s = run(move |_, y, o| o[0] = l * (y[0] - y[0].powi(3)), &[y0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, atol));
                    assert!(s.status == Status::Done && (s.y[s.y.len() - 1] - 1.0).abs() < 0.01, "{pair:?} {l} {y0:e} {atol:e}");
                }
            }
        }
    }
}

/// The first step sees that f changes with t: y' = 1e6 t has y'' = 1e6, y'(0) = 0.
#[test]
fn first_step_and_time() {
    for pair in PAIRS {
        let s = run(|t, _, o| o[0] = 1e6 * t, &[0.0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, 1e-6));
        assert!(s.status == Status::Done && s.t[1] < 2e-6, "{}", s.t[1]);
        assert!((s.y[s.y.len() - 1] - 5e5).abs() < 1e-3 * 5e5);
    }
}

/// The entry's values at t = 40.
#[test]
fn robertson_at_40() {
    for pair in PAIRS {
        let s = run(robertson, &[1.0, 0.0, 0.0], &Output::Times(vec![0.0, 40.0]), &options(pair, 1e-8, 1e-12));
        let e: Vec<f64> = s.y[3..].iter().zip([0.715827069, 9.18553476e-6, 0.284163746]).map(|(a, b)| (a - b).abs() / b).collect();
        println!("{pair:?} {:?} relative {e:?}", &s.y[3..]);
        assert!(e.iter().all(|x| *x < if pair == Pair::TrBdf2 { 3e-6 } else { 1e-8 }));
    }
}

/// To t = 4e11, where y_2 is 1e-15: increments of 0.01 tolerances give slopes far too large, and with them
/// the run took over 70000 steps. Smaller ones must be found and kept.
#[test]
fn robertson_long() {
    for pair in PAIRS {
        for (tf, right) in [(4e9, 5.20827661e-07), (4e11, 5.20835314e-09)] {
            // right: y_1, by SciPy's Radau at 1e-10 with the exact Jacobian
            let s = run(robertson, &[1.0, 0.0, 0.0], &Output::Steps(0.0, tf), &options(pair, 1e-3, 1e-6));
            println!("{pair:?} to {tf:e}: {:?}", s.stats);
            assert!(s.status == Status::Done && s.stats.steps < 1000);
            let y = &s.y[s.y.len() - 3..];
            assert!((y[0] - right).abs() < 5e-6 && (y[2] - 1.0).abs() < 1e-5 && y[1].abs() < 1e-6, "{pair:?} {y:?}");
        }
    }
}

/// Wrong Jacobians: a right answer or an error, never a wrong answer.
#[test]
fn wrong_jacobians() {
    wrong(5000, (160, 128));
}

/// The same with the 20000 steps of RESULTS.md, a quarter of a minute: cargo test --test traps -- --ignored
#[test]
#[ignore]
fn wrong_jacobians_long() {
    wrong(20_000, (166, 122));
}

fn wrong(max_steps: u64, counts: (usize, usize)) {
    // largest errors of the runs that are done, and of what the others return
    let (mut worst, mut partial) = (0.0f64, 0.0f64);
    let (mut done, mut other) = (0, 0);
    for pair in PAIRS {
        let good = run(robertson, &[1.0, 0.0, 0.0], &Output::Times(vec![0.0, 0.1, 1.0, 40.0]), &options(Pair::Esdirk54, 1e-10, 1e-14)).y;
        for entry in 0..12 {
            for factor in [0.0, -1.0, 0.1, 10.0, 1e3, 1e6, 1e9, 1e12] {
                let mut p = Problem::new(|t: f64, y: &[f64], o: &mut [f64]| {
                    robertson(t, y, o);
                    Ok::<(), ()>(())
                });
                p.jacobian = Some(Box::new(move |_, y, j| {
                    j.copy_from_slice(&[-0.04, 1e4 * y[2], 1e4 * y[1], 0.04, -1e4 * y[2] - 6e7 * y[1], -1e4 * y[1], 0.0, 6e7 * y[1], 0.0]);
                    if entry < 9 {
                        j[entry] *= factor;
                    } else {
                        j[(entry - 9) * 3..(entry - 8) * 3].iter_mut().for_each(|x| *x *= factor);
                    }
                    Ok(())
                }));
                let o = Options { max_steps: Some(max_steps), ..options(pair, 1e-3, 1e-8) };
                let s = solve(&mut p, &[1.0, 0.0, 0.0], &Output::Times(vec![0.0, 0.1, 1.0, 40.0]), &o).unwrap();
                if s.status == Status::Done {
                    done += 1;
                } else {
                    other += 1;
                }
                for (a, b) in s.y.iter().zip(&good) {
                    let e = (a - b).abs() / (1e-3 * b.abs() + 1e-8);
                    if s.status == Status::Done {
                        worst = worst.max(e);
                    } else {
                        partial = partial.max(e);
                    }
                }
            }
        }
    }
    println!("wrong Jacobians: {done} done, {other} ended with an error, largest error {worst:.2} and {partial:.2}");
    assert!(worst < 10.0 && partial < 1000.0);
    assert_eq!((done, other), counts);
}

/// Differences lose the slope beside a large constant, or leave the domain of f.
#[test]
fn difficult_differences() {
    for pair in PAIRS {
        // slope 1e4 beside 1e10 at y = 0: increments of 1e-14 would be lost
        let s = run(|t, y, o| o[0] = (1e10 - 1e4 * (y[0] - t)) - 1e10, &[0.0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, 1e-6));
        assert_eq!(s.status, Status::Done);
        let y = s.y[s.y.len() - 1];
        assert!((y - (1.0 - 1e-4)).abs() < 5e-3, "{y}");
        println!("{pair:?} large constant: {:?}", s.stats);
        // y >= 0 only
        let s = run(|_, y, o| o[0] = -1e3 * y[0].sqrt() * y[0] - y[0], &[0.0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, 1e-6));
        assert_eq!((s.status, s.y[s.y.len() - 1]), (Status::Done, 0.0));
        let s = run(|_, y, o| o[0] = 1.0 - 1e4 * y[0].sqrt() * y[0], &[0.0], &Output::Steps(0.0, 1.0), &options(pair, 1e-3, 1e-6));
        assert_eq!(s.status, Status::Done);
        assert!((s.y[s.y.len() - 1] - 1e-8f64.cbrt()).abs() < 1e-5);
    }
}

/// A pulse of width 0.002 at t = 5: seen with max_step, and SPEC.md says that it can be missed without.
#[test]
fn narrow_feature() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0] + 1000.0 * (-((t - 5.0) / 1e-3).powi(2)).exp();
    let exact = 1000.0 * 1e-3 * std::f64::consts::PI.sqrt() * (-5f64).exp();
    for pair in PAIRS {
        let o = Options { max_step: Some(5e-3), ..options(pair, 1e-4, 1e-7) };
        let s = run(f, &[0.0], &Output::Steps(0.0, 10.0), &o);
        assert_eq!(s.status, Status::Done);
        assert!((s.y[s.y.len() - 1] - exact).abs() < 1e-3 * exact, "{pair:?} {} {exact}", s.y[s.y.len() - 1]);
        let s = run(f, &[0.0], &Output::Steps(0.0, 10.0), &options(pair, 1e-4, 1e-7));
        println!("{pair:?} without max_step: {:.3e}, right {exact:.3e}", s.y[s.y.len() - 1]);
    }
}

#[test]
fn times() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o[0] = -50.0 * (y[0] - t.cos());
    for pair in PAIRS {
        let o = Options { dense: true, ..options(pair, 1e-5, 1e-8) };
        // tf = t0, once or often
        let s = run(f, &[1.0], &Output::Steps(2.0, 2.0), &o);
        assert_eq!((s.status, s.t, s.y, s.stats.f_calls), (Status::Done, vec![2.0], vec![1.0], 0));
        let s = run(f, &[1.0], &Output::Times(vec![2.0; 3]), &o);
        assert_eq!((s.status, s.t.len(), s.y), (Status::Done, 3, vec![1.0; 3]));
        // forward and back
        for (a, b) in [(0.0, 3.0), (0.3, 0.1), (-1.0, 1.0), (1.0, -0.2)] {
            let s = run(f, &[1.0], &Output::Steps(a, b), &o);
            assert_eq!((s.status.clone(), s.reached, s.t[0], s.t[s.t.len() - 1]), (Status::Done, b, a, b));
            // times on the steps, between them, and twice: the same run
            let mut times = vec![];
            for w in s.t.windows(2) {
                times.extend([w[0], w[0], 0.5 * (w[0] + w[1]), w[1] - (w[1] - w[0]) * 1e-9]);
            }
            times.push(b);
            let u = run(f, &[1.0], &Output::Times(times.clone()), &o);
            assert_eq!(u.t, times);
            assert_eq!(u.dense, s.dense);
            let d = s.dense.unwrap();
            for (t, y) in times.iter().zip(&u.y) {
                assert_eq!(d.eval(*t).unwrap()[0].to_bits(), y.to_bits());
            }
            for (t, y) in s.t.iter().zip(&s.y) {
                assert_eq!(d.eval(*t).unwrap()[0], *y);
            }
            assert!(d.eval(b + (b - a) * 1e-9).is_none() && d.eval(a - (b - a) * 1e-9).is_none() && d.eval(f64::NAN).is_none());
        }
        // an interval of one and of 20 rounding units of t
        for units in [1, 20] {
            let tf = f64::from_bits(1.7e9f64.to_bits() + units);
            let s = run(|_, y, o| o[0] = -y[0], &[1.0], &Output::Steps(1.7e9, tf), &o);
            assert_eq!((s.status, s.reached), (Status::Done, tf));
            assert!((s.y[s.y.len() - 1] - (-(tf - 1.7e9)).exp()).abs() < 1e-8);
        }
        // far from 0: y' = -y / 1 s at 1.7e9 s
        let s = run(|_, y, o| o[0] = -y[0], &[1.0], &Output::Steps(1.7e9, 1.7e9 + 3.0), &o);
        assert_eq!(s.status, Status::Done);
        assert!((s.y[s.y.len() - 1] - (-3f64).exp()).abs() < 1e-4);
        // faster than t can show there
        let s = run(|t, y, o| o[0] = -1e12 * (y[0] - (t - 1.7e9).cos()), &[3.0], &Output::Steps(1.7e9, 1.7e9 + 3.0), &o);
        assert_eq!(s.status, Status::StepTooSmall);
        assert_eq!(s.reached, 1.7e9);
    }
}

#[test]
fn not_finite() {
    for pair in PAIRS {
        let o = options(pair, 1e-4, 1e-7);
        // a wall at t = 1: the run ends before it
        for bad in [f64::NAN, f64::INFINITY] {
            let s = run(move |t, y, d| d[0] = if t > 1.0 { bad } else { -y[0] }, &[1.0], &Output::Steps(0.0, 2.0), &o);
            assert_eq!(s.status, Status::NonFinite, "{pair:?}");
            assert!(s.reached <= 1.0 && s.reached > 0.95, "{}", s.reached);
            assert!(s.stats.f_calls < 5000);
        }
        let s = run(|_, _, d| d[0] = f64::NAN, &[1.0], &Output::Steps(0.0, 2.0), &o);
        assert_eq!((s.status, s.t), (Status::NonFinite, vec![0.0]));
        // one that is left unset
        let s = run(|_, y, d| d[0] = -y[0], &[1.0, 1.0], &Output::Steps(0.0, 2.0), &o);
        assert_eq!(s.status, Status::NonFinite);
        // blow-up at t = 1
        let s = run(|_, y, d| d[0] = y[0] * y[0], &[1.0], &Output::Steps(0.0, 2.0), &o);
        assert!(s.status != Status::Done && (s.reached - 1.0).abs() < 1e-2, "{:?} {}", s.status, s.reached);
        // the end of the domain: y' = -1 / (2 y), y = sqrt(1 - t)
        let s = run(|_, y, d| d[0] = -0.5 / y[0].max(0.0).sqrt() / y[0].max(0.0).sqrt(), &[1.0], &Output::Steps(0.0, 2.0), &o);
        assert!(s.status != Status::Done, "{pair:?} {:?}", s.y[s.y.len() - 1]);
        // the Jacobian
        let mut p = Problem::new(|_: f64, y: &[f64], o: &mut [f64]| {
            o[0] = -y[0];
            Ok::<(), ()>(())
        });
        p.jacobian = Some(Box::new(|_, _, j| {
            j[0] = f64::NAN;
            Ok(())
        }));
        assert_eq!(solve(&mut p, &[1.0], &Output::Steps(0.0, 1.0), &o).unwrap().status, Status::JacobianNotFinite);
    }
}

/// Random nonlinear systems with a known solution and rates from 1 to 1e7.
#[test]
fn known_solutions() {
    let mut g = Rng(5);
    let mut worst = [0.0f64; 3];
    let mut runs = 0;
    for _ in 0..400 {
        let n = 1 + g.below(6);
        let rates: Vec<f64> = (0..n).map(|_| 10f64.powf(7.0 * g.u())).collect();
        let s: Vec<f64> = (0..n * n).map(|k| g.s(0.4) + if k % (n + 1) == 0 { 1.5 } else { 0.0 }).collect();
        let (w, p, a): (Vec<f64>, Vec<f64>, Vec<f64>) = ((0..n).map(|_| 3.0 * g.u()).collect(), (0..n).map(|_| 6.0 * g.u()).collect(), (0..n).map(|_| 0.2 + g.u()).collect());
        let big = g.s(0.5);
        let sol = {
            let (w, p, a) = (w.clone(), p.clone(), a.clone());
            move |t: f64| (0..n).map(|i| a[i] * (w[i] * t + p[i]).sin()).collect::<Vec<f64>>()
        };
        let sol2 = sol.clone();
        // S^T D S is positive definite: y' = phi' - S^T D (S (y - phi)) + cubic coupling
        let f = move |t: f64, y: &[f64], o: &mut [f64]| {
            let v = sol2(t);
            let e: Vec<f64> = y.iter().zip(&v).map(|(a, b)| a - b).collect();
            let m: Vec<f64> = (0..n).map(|i| rates[i] * (0..n).map(|j| s[i * n + j] * e[j]).sum::<f64>()).collect();
            for i in 0..n {
                let k = (i + 1) % n;
                o[i] = a[i] * w[i] * (w[i] * t + p[i]).cos() - (0..n).map(|j| s[j * n + i] * m[j]).sum::<f64>() + big * (y[k].powi(3) - v[k].powi(3));
            }
        };
        let t0 = g.s(3.0);
        for (k, pair) in PAIRS.into_iter().enumerate() {
            let tol = [1e-3, 1e-5][g.below(2)];
            let r = run(f.clone(), &sol(t0), &Output::Steps(t0, t0 + 2.0), &options(pair, tol, tol));
            assert_eq!(r.status, Status::Done);
            runs += 1;
            for (t, y) in r.t.iter().zip(r.y.chunks(n)) {
                for (a, b) in y.iter().zip(sol(*t)) {
                    worst[k] = worst[k].max((a - b).abs() / (tol * b.abs() + tol));
                }
            }
        }
    }
    println!("{runs} runs, largest global error in tolerances {worst:?}");
    assert!(worst.iter().all(|x| *x < 60.0));
}

/// The same problem at t0 = 1.7e9: steps are differences of doubles, so nothing is lost to the size of t.
#[test]
fn far_from_zero() {
    for pair in PAIRS {
        let o = options(pair, 1e-6, 1e-9);
        let a = run(robertson, &[1.0, 0.0, 0.0], &Output::Steps(0.0, 40.0), &o);
        let b = run(robertson, &[1.0, 0.0, 0.0], &Output::Steps(1.7e9, 1.7e9 + 40.0), &o);
        assert_eq!(b.status, Status::Done);
        let e = (0..3).map(|j| {
            let (a, b) = (a.y[a.y.len() - 3 + j], b.y[b.y.len() - 3 + j]);
            (a - b).abs() / (1e-6 * a.abs() + 1e-9)
        });
        let e = e.fold(0.0, f64::max);
        println!("{pair:?} at 1.7e9: differs by {e:.2} tolerances, {} and {} steps", a.stats.steps, b.stats.steps);
        assert!(e < 3.0);
    }
}

/// Where f is called: never outside the interval by TR-BDF2; up to 0.04 steps beyond the end by the others.
/// With an f that ends at tf they get there by ever smaller steps, or stop with `NonFinite`.
#[test]
fn calls_of_f() {
    for (a, b) in [(0.0, 1.0), (1.0, 0.0)] {
        let inside = move |t: f64| (t - a) * (b - t) >= 0.0;
        for pair in PAIRS {
            let s = run(move |t, y, o| o[0] = if inside(t) { -y[0] } else { f64::NAN }, &[1.0], &Output::Steps(a, b), &options(pair, 1e-4, 1e-7));
            assert!(s.status == Status::Done || (pair != Pair::TrBdf2 && s.status == Status::NonFinite));
            assert!((s.y[s.y.len() - 1] - (a - s.reached).exp()).abs() < 1e-3);
            println!("{pair:?} f ends at tf: {:?}, {:?}", s.status, s.stats);
            if pair == Pair::TrBdf2 {
                assert_eq!(s.stats.newton_failures, 0);
            }
        }
    }
}
