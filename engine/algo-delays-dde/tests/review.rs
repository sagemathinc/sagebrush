//! The findings of the hostile reviews; each of these tests failed on the code it was made for.
use nu_ode_dde::*;

type R = Result<(), ()>;

fn minus_lag(_: f64, _: &[f64], z: &[f64], d: &mut [f64]) -> R {
    d[0] = -z[0];
    Ok(())
}
fn from(y0: f64) -> Options {
    Options { y0: Some(vec![y0]), ..Options::default() }
}
/// y' = -y(t-1), phi = 1
fn go(prior: Option<Solution>, t0: f64, tf: f64, o: &Options) -> Solution {
    let mut p = Problem::new(1, &[1.0], History::Constant(&[1.0]), t0, tf);
    p.prior = prior;
    solve(Rhs::Lagged(&mut minus_lag), p, o).unwrap()
}
fn y(s: &Solution, t: f64) -> f64 {
    s.eval_many(&[t], None).unwrap().0[0]
}
fn left(s: &Solution, t: f64) -> f64 {
    let mut y = [0.0];
    assert!(s.eval(t, Side::Left, Some(&mut y), None));
    y[0]
}

#[test]
fn a_continued_run_keeps_the_start_value() {
    let d = Options::default();
    let whole = go(None, 0.0, 3.0, &from(5.0));
    // the first run made steps, or none
    for max_steps in [1000, 0] {
        let first = go(None, 0.0, 2.0, &Options { max_steps, ..from(5.0) });
        assert_eq!(first.mesh().y[0], 5.0);
        let s = go(Some(first), 0.0, 3.0, &d);
        assert_eq!(s.status, Status::Done);
        assert!(y(&s, 0.0) == 5.0 && (y(&s, 0.5) - 4.5).abs() < 1e-14 && (y(&s, 3.0) - y(&whole, 3.0)).abs() < 1e-2);
        assert_eq!(s.breaks(), whole.breaks());
    }
    // y0 still wins, and may take the jump back
    assert_eq!(y(&go(Some(whole.clone()), 0.0, 1.0, &from(3.0)), 0.5), 2.5);
}

#[test]
fn a_run_continued_at_an_earlier_jump_starts_after_it() {
    let d = Options::default();
    let first = go(None, 0.0, 1.0, &d); // 1 - t, so y(1) = 0
    for max_steps in [1000, 0] {
        let two = go(Some(first.clone()), 1.0, 2.0, &Options { max_steps, ..from(7.0) });
        assert!(y(&two, 1.0) == 7.0 && left(&two, 1.0).abs() < 1e-15);
        let m = two.mesh();
        assert!(m.t.windows(2).all(|w| w[0] < w[1]) && m.y[m.t.iter().position(|&t| t == 1.0).unwrap()] == 7.0);
        let s = go(Some(two), 1.0, 3.0, &d);
        // y' = -(1 - (t-1)) on [1, 2]; then -y(t-1) with y(1+) = 7
        assert!(y(&s, 1.0) == 7.0 && left(&s, 1.0).abs() < 1e-15 && (y(&s, 2.0) - 6.5).abs() < 1e-14);
        // y(1+u) = 7 - u + u^2/2: y(3) = 6.5 - (7 - 1/2 + 1/6)
        assert!((y(&s, 3.0) - (6.5 - 7.0 + 0.5 - 1.0 / 6.0)).abs() < 1e-13);
        assert!(s.breaks().contains(&Break { t: 1.0, order: 0 }) && s.breaks().contains(&Break { t: 2.0, order: 1 }));
    }
}

#[test]
fn a_jump_of_phi_at_t0() {
    let run = |o: &Options, prior: Option<Solution>, t0: f64, tf: f64| {
        let mut phi = |t: f64, y: &mut [f64]| -> R { y[0] = if t < 0.0 { 1.0 } else { 2.0 }; Ok(()) };
        let mut p = Problem::new(1, &[1.0], History::Function(&mut phi), t0, tf);
        p.prior = prior;
        solve(Rhs::Lagged(&mut minus_lag), p, o).unwrap()
    };
    let at0 = Options { jumps: vec![Break { t: 0.0, order: 0 }], ..Options::default() };
    let mut matlab = Options::default();
    matlab.set_jumps(&[0.0], 0.0);
    let given = Options { y0: Some(vec![2.0]), ..at0.clone() };
    // also when the run is continued before t0 + 1, and when phi jumps a few ulp before t0
    let part = |o: &Options| run(&Options::default(), Some(run(o, None, 0.0, 0.5)), 0.5, 4.0);
    let mut near = |t: f64, y: &mut [f64]| -> R { y[0] = if t < -3e-16 { 1.0 } else { 2.0 }; Ok(()) };
    let near = {
        let o = Options { jumps: vec![Break { t: -3e-16, order: 0 }], ..Options::default() };
        solve(Rhs::Lagged(&mut minus_lag), Problem::new(1, &[1.0], History::Function(&mut near), 0.0, 4.0), &o).unwrap()
    };
    for (i, s) in [run(&at0, None, 0.0, 4.0), run(&matlab, None, 0.0, 4.0), run(&given, None, 0.0, 4.0), part(&at0), near].iter().enumerate() {
        let mut yp = [0.0];
        // (phi's jump at -3e-16 puts the break 3e-16 before 1)
        let at = s.breaks().iter().find(|b| (b.t - 1.0).abs() < 1e-15).unwrap().t;
        assert!(s.eval(at, Side::Left, None, Some(&mut yp)) && yp[0] == -1.0, "{i}: {yp:?}");
        assert!(s.eval(at, Side::Right, None, Some(&mut yp)) && yp[0] == -2.0, "{i}: {yp:?}");
        for k in 1..=3 {
            assert!(s.breaks().iter().any(|b| (b.t - k as f64).abs() < 1e-15 && b.order == k), "{i}: {:?}", s.breaks());
        }
        assert!((y(s, 1.0) - 1.0).abs() < 1e-15 && (y(s, 2.0) + 0.5).abs() < 1e-14);
    }
}

#[test]
fn times_that_are_not_finite_are_refused() {
    for s in [f64::INFINITY, f64::NEG_INFINITY, f64::NAN] {
        for lags in [&[][..], &[1.0]] {
            let mut f = |_: f64, _: &[f64], past: &mut Past<'_, ()>, d: &mut [f64]| -> R { past.value(s, d); Ok(()) };
            let r = solve(Rhs::Past(&mut f), Problem::new(1, lags, History::Constant(&[5.0]), 0.0, 1.0), &Options::default());
            assert!(matches!(r, Err(Error::Future { t, s: q }) if t == 0.0 && q.to_bits() == s.to_bits()), "{s} {lags:?} {r:?}");
        }
    }
}

#[test]
fn only_distinct_breaks_count() {
    let run = |lags: &[f64], tf: f64, o: &Options| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
        solve(Rhs::Lagged(&mut f), Problem::new(1, lags, History::Constant(&[0.0]), 0.0, tf), o).map(|s| s.breaks().len())
    };
    let limit = |max_breaks: usize| Options { max_breaks, ..Options::default() };
    assert_eq!(run(&[1.0; 6], 5.0, &limit(3)), Ok(3));
    assert_eq!(run(&[1.0; 6], 5.0, &limit(2)), Err(Error::TooManyBreaks));
    let grid: Vec<f64> = (1..=400).map(|i| 0.01 * i as f64).collect();
    let jump = Options { y0: Some(vec![1.0]), ..Options::default() };
    assert_eq!(run(&grid, 5.0, &jump), Ok(501));
    assert_eq!(run(&grid, 5.0, &Options { max_breaks: 501, ..jump.clone() }), Ok(501));
    assert_eq!(run(&grid, 5.0, &Options { max_breaks: 500, ..jump }), Err(Error::TooManyBreaks));
    let many = Options { jumps: (1..=2000).map(|i| Break { t: 0.01 * i as f64, order: 1 }).collect(), ..Options::default() };
    assert_eq!(run(&grid[..60], 20.0, &many), Ok(2001));
}

#[test]
fn events_count_as_stored() {
    let n = 100;
    let run = |max_stored: usize| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d.fill(1.0); Ok(()) };
        let mut g = |t: f64, _: &[f64], _: &[f64], v: &mut [f64]| -> R { v.fill((50.0 * t).sin()); Ok(()) };
        let start = vec![0.0; n];
        let mut p = Problem::new(n, &[], History::Constant(&start), 0.0, 10.0);
        let (terminal, direction) = ([false; 1000], [0i8; 1000]);
        p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &terminal, direction: &direction });
        let o = Options { max_step: Some(0.06), max_stored, ..Options::default() };
        let s = solve(Rhs::Lagged(&mut f), p, &o).unwrap();
        (s.status, s.events.len() * (n + 2) + s.step_count() * (4 * n + 3), s.step_count())
    };
    // 1000 zeros at t0 at once, and 1000 more every pi/50
    assert_eq!(run(100_000), (Status::MemoryLimit, 0, 0));
    let (status, kept, steps) = run(1_000_000);
    assert!(status == Status::MemoryLimit && kept <= 1_000_000 && kept > 700_000 && steps > 0, "{kept} {steps}");
}

#[test]
fn a_continued_run_without_a_step_has_its_own_slope() {
    let run = |slope: f64, prior: Option<Solution>, t0: f64, max_steps: usize| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = slope; Ok(()) };
        let mut p = Problem::new(1, &[1.0], History::Constant(&[0.0]), t0, t0 + 1.0);
        p.prior = prior;
        solve(Rhs::Lagged(&mut f), p, &Options { max_steps, ..Options::default() }).unwrap()
    };
    let first = run(1.0, None, 0.0, 1000);
    // from the end, a mesh point, and the inside of a step
    let m = first.mesh().t;
    for t0 in [1.0, m[2], 0.5 * (m[2] + m[3])] {
        let s = run(10.0, Some(first.clone()), t0, 0);
        assert!(s.status == Status::MaxSteps && s.end() == t0);
        let (mut y, mut l, mut r) = ([0.0], [0.0], [0.0]);
        assert!(s.eval(t0, Side::Left, None, Some(&mut l)) && s.eval(t0, Side::Right, Some(&mut y), Some(&mut r)));
        assert!((l[0] - 1.0).abs() < 1e-13 && r[0] == 10.0 && (y[0] - t0).abs() < 1e-15, "{t0}: {l:?} {r:?}");
        assert_eq!(s.eval_many(&[t0], None).unwrap().1, [10.0]);
        assert_eq!(s.mesh().yp.last(), Some(&10.0));
        // and it can be continued
        let s = run(10.0, Some(s), t0, 1000);
        assert!(s.status == Status::Done && (s.mesh().y.last().unwrap() - t0 - 10.0).abs() < 1e-13);
    }
}

#[test]
fn a_smallest_step_that_fails_ends_the_run() {
    // a + (smallest step) may be rounded up; the step was then tried again until max_steps
    let o = Options { max_steps: 20_000, ..Options::default() };
    for (t0, wall, tf, lag) in [(0.0, 1.1, 1.3, 1.0), (0.0, 1.1, 1.5, 1.0), (0.0, 2.1, 2.6, 1.0), (1.7e12, 2.5, 4.0, 100.0), (1.7e12, 1.25, 3.5, 100.0)] {
        let mut f = |t: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = if t > t0 + wall { f64::NAN } else { -z[0] }; Ok(()) };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[lag], History::Constant(&[1.0]), t0, t0 + tf), &o).unwrap();
        // (it gets to within one smallest step of the wall; 2 for the rounding)
        let least = 2.0 * 8.0 * f64::EPSILON * (t0 + tf);
        assert!(s.status == Status::NonFinite && s.stats.f_calls < 1000 && (s.end() - t0 - wall).abs() <= least, "{t0} {tf}: {:?} {:?}", s.status, s.stats);
    }
    for tf in [1.1, 1.2, 1.3, 1.5, 2.0, 3.3] {
        let mut f = |_: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = y[0] * y[0]; Ok(()) };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[1.0]), 0.0, tf), &o).unwrap();
        assert!(s.status == Status::StepTooSmall && s.stats.f_calls < 2000, "{tf}: {:?} {:?}", s.status, s.stats);
    }
}
