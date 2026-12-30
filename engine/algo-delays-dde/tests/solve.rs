//! Closed forms, options, events, restarts and failing input.
use nu_ode_dde::*;
use std::f64::consts::PI;

type R = Result<(), String>;
type F<'a> = &'a mut dyn FnMut(f64, &[f64], &[f64], &mut [f64]) -> R;

fn opts(rtol: f64, atol: f64) -> Options {
    Options { rtol, atol: vec![atol], ..Options::default() }
}
fn run(f: F, lags: &[f64], y: &[f64], tf: f64, o: &Options) -> Solution {
    solve(Rhs::Lagged(f), Problem::new(y.len(), lags, History::Constant(y), 0.0, tf), o).unwrap()
}
fn at(s: &Solution, t: f64) -> Vec<f64> {
    let mut y = vec![0.0; s.n()];
    assert!(s.eval(t, Side::Right, Some(&mut y), None));
    y
}
/// y' = -y(t-1), phi = 1
fn steps_exact(t: f64) -> f64 {
    let mut f = 1.0;
    (0..=(t.floor() as i32 + 1)).map(|k| {
        if k > 0 { f *= -k as f64 }
        (t - k as f64 + 1.0).powi(k) / f
    }).sum()
}

#[test]
fn method_of_steps() {
    assert!(steps_exact(1.0) == 0.0 && steps_exact(2.0) == -0.5);
    let mut last = f64::INFINITY;
    for tol in [1e-4, 1e-6, 1e-8, 1e-10] {
        let s = run(&mut |_, _, z, d| { d[0] = -z[0]; Ok(()) }, &[1.0], &[1.0], 10.0, &opts(tol, tol));
        assert_eq!(s.status, Status::Done);
        let e = (0..=1000).map(|i| (at(&s, i as f64 / 100.0)[0] - steps_exact(i as f64 / 100.0)).abs()).fold(0.0, f64::max);
        assert!(e < 3.0 * tol && e < last, "{tol} {e}");
        last = e;
        // cubics up to t = 2 are solved exactly
        assert!(at(&s, 1.0)[0].abs() < 1e-15 && (at(&s, 2.0)[0] + 0.5).abs() < 1e-15);
        assert_eq!(s.breaks().iter().map(|b| (b.t, b.order)).collect::<Vec<_>>(), [(0.0, 1), (1.0, 2), (2.0, 3)]);
    }
}

/// Fixed steps: rtol so large that nothing is rejected.
fn fixed(h: f64, atol: f64) -> Options {
    Options { max_step: Some(h), initial_step: Some(h), ..opts(0.0, atol) }
}

#[test]
fn order_three_also_with_steps_longer_than_the_lag() {
    // y' = -y(t-L) + cos(t-L) - sin t has the solution cos t for every L: with L = 1e-4 all steps but the first are implicit
    for lag in [PI / 2.0, 1e-4] {
        let mut errs = Vec::new();
        for k in 0..7 {
            let h = 0.2 / f64::powi(2.0, k);
            let mut phi = |t: f64, y: &mut [f64]| -> R { y[0] = t.cos(); Ok(()) };
            let mut f = |t: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = -z[0] + (t - lag).cos() - t.sin(); Ok(()) };
            let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[lag], History::Function(&mut phi), 0.0, 6.0), &fixed(h, 1.0)).unwrap();
            assert_eq!(s.status, Status::Done);
            assert_eq!(s.stats.rejected + s.stats.failed, 0);
            errs.push((0..=600).map(|i| (at(&s, i as f64 / 100.0)[0] - (i as f64 / 100.0).cos()).abs()).fold(0.0, f64::max));
        }
        println!("lag {lag}: {errs:?}");
        for w in errs.windows(2).skip(if lag > 1.0 { 1 } else { 3 }) {
            assert!((6.5..9.7).contains(&(w[0] / w[1])), "{errs:?}");
        }
    }
}

#[test]
fn matched_history_has_no_jump_but_the_breaks_are_kept() {
    let mut phi = |t: f64, y: &mut [f64]| -> R { y[0] = t.cos(); Ok(()) };
    let mut f = |_: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = -z[0]; Ok(()) };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[PI / 2.0], History::Function(&mut phi), 0.0, 20.0), &opts(1e-9, 1e-9)).unwrap();
    for i in 0..200 {
        let t = i as f64 / 10.0;
        assert!((at(&s, t)[0] - t.cos()).abs() < 1e-7);
    }
}

#[test]
fn breaks_for_two_lags() {
    let f = |_: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = z[0] - z[1]; Ok(()) };
    let want = |k: u32| {
        let mut v = Vec::new();
        for i in 0..=k { for j in 0..=k - i { v.push((i as f64 + 0.2 * j as f64, i + j)); } }
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        v
    };
    for (y0, k) in [(None, 2), (Some(vec![2.0]), 3)] {
        let o = Options { y0, ..Options::default() };
        let s = run(&mut { f }, &[1.0, 0.2], &[1.0], 5.0, &o);
        let got = s.breaks();
        let want = want(k);
        assert_eq!(got.len(), want.len());
        let mesh = s.mesh().t;
        for (g, w) in got.iter().zip(&want) {
            assert!((g.t - w.0).abs() < 1e-15 * 8.0 && g.order as u32 == w.1 + 3 - k, "{g:?} {w:?}");
            assert!(mesh.contains(&g.t));
        }
    }
    // commensurable lags: 0.1 + 0.2 and 0.3 are one point, with the lower order
    let mut g = |_: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = z[0]; Ok(()) };
    let s = run(&mut g, &[0.1, 0.2, 0.3], &[1.0], 1.0, &Options::default());
    assert_eq!(s.breaks().iter().map(|b| b.order).collect::<Vec<_>>(), [1, 2, 2, 2, 3, 3, 3]);
}

#[test]
fn without_lags_it_is_the_plain_pair_with_two_estimates() {
    // written out here again: the same first step, the same controller
    let f = |t: f64, y: f64| -2.0 * y + t.sin();
    let (rtol, atol) = (1e-5, 1e-8);
    let (mut t, mut y, mut h, mut mesh) = (0.0f64, 1.0f64, 0.01f64, vec![(0.0, 1.0)]);
    let mut k1 = f(t, y);
    let mut retry = false;
    while t < 10.0 {
        h = h.min(1.0);
        let left = 10.0 - t;
        let b = if h >= left { 10.0 } else if 2.0 * h > left { t + 0.5 * left } else { t + h };
        let s = b - t;
        let k2 = f(t + 0.5 * s, y + 0.5 * s * k1);
        let k3 = f(t + 0.75 * s, y + 0.75 * s * k2);
        let w = y + s * (2.0 * k1 + 3.0 * k2 + 4.0 * k3) / 9.0;
        let k4 = f(b, w);
        let e = f64::max((s * (-5.0 / 72.0 * k1 + k2 / 12.0 + k3 / 9.0 - k4 / 8.0)).abs(), (s * (3.0 * k2 - 2.0 * k3 - k1) / 36.0).abs()) / f64::max(rtol * y.abs().max(w.abs()), atol);
        let q = (0.9 / e.cbrt()).clamp(0.2, 5.0);
        if e <= 1.0 {
            h = if retry { s * q.min(1.0) } else { (s * q).max(if q >= 1.0 { h } else { 0.0 }) };
            (t, y, k1, retry) = (b, w, k4, false);
            mesh.push((t, y));
        } else {
            h = s * q.min(1.0);
            retry = true;
        }
    }
    let o = Options { initial_step: Some(0.01), ..opts(rtol, atol) };
    let s = run(&mut |t, y, _, d| { d[0] = f(t, y[0]); Ok(()) }, &[], &[1.0], 10.0, &o);
    let m = s.mesh();
    assert_eq!(m.t.len(), mesh.len());
    for (i, (t, y)) in mesh.iter().enumerate() {
        assert!((m.t[i] - t).abs() < 1e-9 && (m.y[i] - y).abs() < 1e-9, "{i} {t} {y} {} {}", m.t[i], m.y[i]);
    }
    assert_eq!(s.stats.f_calls, 1 + 3 * (s.stats.steps + s.stats.rejected));
}

#[test]
fn jumps_of_the_history() {
    // phi = 2, -3 and 1 on pieces of the lengths 1/4, 7/16 and 5/16, y' = y(t-1) on [0, 1]: piecewise linear
    let mut phi = |t: f64, y: &mut [f64]| -> R { y[0] = if t < -0.75 { 2.0 } else if t < -0.3125 { -3.0 } else { 1.0 }; Ok(()) };
    let mut f = |_: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = z[0]; Ok(()) };
    let mut o = Options::default();
    o.set_jumps(&[-1.0, -0.75, -0.3125], 0.0);
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[1.0], History::Function(&mut phi), 0.0, 1.0), &o).unwrap();
    for (t, y) in [(0.125, 1.25), (0.25, 1.5), (0.5, 0.75), (0.6875, 0.1875), (0.75, 0.25), (1.0, 0.5)] {
        assert!((at(&s, t)[0] - y).abs() < 1e-14, "{t}");
    }
    assert_eq!(s.stats.rejected, 0);
    let (_, yp) = s.eval_many(&[0.25, 0.6875], None).unwrap();
    assert_eq!(yp, [-3.0, 1.0]);
}

#[test]
fn a_jump_of_f_is_seen_from_the_right_side() {
    for closed in [false, true] {
        let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = if t < 0.3 || (closed && t == 0.3) { 1.0 } else { -2.0 }; Ok(()) };
        let mut o = Options::default();
        o.set_jumps(&[0.3], 0.0);
        let s = run(&mut f, &[], &[0.0], 1.0, &o);
        assert!((at(&s, 0.3)[0] - 0.3).abs() < 1e-15 && (at(&s, 1.0)[0] + 1.1).abs() < 1e-14);
        assert_eq!(s.stats.rejected, 0);
    }
}

#[test]
fn initial_value_that_differs_from_the_history() {
    // y' = y(t-1), phi = 1, y(0) = 3: 3 + t, then from t = 1 the jump has passed: 4 + int_0^{t-1} (3 + s) ds
    let o = Options { y0: Some(vec![3.0]), ..Options::default() };
    let s = run(&mut |_, _, z, d| { d[0] = z[0]; Ok(()) }, &[1.0], &[1.0], 2.0, &o);
    for t in [0.0, 0.5, 1.0, 1.25, 2.0f64] {
        let u = t - 1.0;
        let want = if t <= 1.0 { 3.0 + t } else { 4.0 + 3.0 * u + u * u / 2.0 };
        assert!((at(&s, t)[0] - want).abs() < 2e-14, "{t}");
    }
    let mut yp = [0.0];
    assert!(s.eval(1.0, Side::Left, None, Some(&mut yp)) && yp[0] == 1.0);
    assert!(s.eval(1.0, Side::Right, None, Some(&mut yp)) && yp[0] == 3.0);
}

/// Four laws one after another, the last with the lag: y' = 1 to 0.3, 2 y to 1, then y(t - 1), which has the first two in it.
#[test]
fn laws_that_change_at_given_times() {
    let mut f = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R {
        d[0] = if t <= 0.3 { 1.0 } else if t <= 1.0 { 2.0 * y[0] } else { z[0] };
        Ok(())
    };
    let mut o = opts(1e-9, 1e-11);
    o.set_jumps(&[0.3, 1.0], 0.0);
    let s = run(&mut f, &[1.0], &[1.0], 2.0, &o);
    let one = 1.3 * 1.4f64.exp();
    let want = |t: f64| {
        let u = t - 1.0;
        if t <= 0.3 { 1.0 + t } else if t <= 1.0 { 1.3 * (2.0 * (t - 0.3)).exp() } else if u <= 0.3 { one + u + u * u / 2.0 }
            else { one + 0.345 + 0.65 * ((2.0 * (u - 0.3)).exp() - 1.0) }
    };
    for t in [0.1, 0.3, 0.7, 1.0, 1.2, 1.3, 1.6, 2.0] {
        assert!((at(&s, t)[0] - want(t)).abs() < 1e-8 * want(t), "{t} {} {}", at(&s, t)[0], want(t));
    }
}

/// Two throws from the ground and a rocket, height and speed, each run going on from the one before it. The speed changes by a
/// multiple of what it was one unit of time earlier: -4, then -7.5, then 2 times. It was 1 before 0, so the first throw lands at 0.5 with
/// -1. The second leaves with 1.5 and lands at 0.9. The rocket leaves with 1; from t = 1 on it feels the speed 1 - 4 (t - 1) of the first
/// throw, and with u = t - 1 it is at 0.11 + 1.2 u + u^2 - 4/3 u^3. Its run ends at the height that it has for u = 0.4.
#[test]
fn restarts_with_two_events() {
    let top = 0.11 + 1.2 * 0.4 + 0.16 - 4.0 / 3.0 * 0.064;
    for (rtol, eps) in [(1e-5, 2e-4), (1e-9, 3e-8)] {
        let mut o = opts(rtol, rtol);
        let mut prior = None;
        let mut hits = Vec::new();
        let mut t0 = 0.0;
        let last = loop {
            let (pull, leave) = [(-4.0, 1.5), (-7.5, 1.0), (2.0, f64::NAN)][hits.len()];
            let mut f = |_: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = y[1]; d[1] = pull * z[1]; Ok(()) };
            let mut g = |_: f64, y: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = y[0]; v[1] = y[0] - top; Ok(()) };
            let mut p = Problem::new(2, &[1.0], History::Constant(&[0.0, 1.0]), t0, 5.0);
            p.prior = prior.take();
            p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[true, true], direction: &[0, 0] });
            let s = solve(Rhs::Lagged(&mut f), p, &o).unwrap();
            assert_eq!(s.status, Status::TerminalEvent);
            let e = s.events.last().unwrap();
            assert_eq!(e.t, s.end());
            hits.push(e.t);
            if e.index == 1 { break s }
            t0 = s.end();
            o.y0 = Some(vec![0.0, leave]);
            prior = Some(s);
        };
        println!("{rtol} {hits:?}");
        assert!(hits.len() == 3 && hits.iter().zip([0.5, 0.9, 1.4]).all(|(h, r)| (h - r).abs() < eps), "{hits:?}");
        // the zero at each start is reported again and doesn't end the run
        let all: Vec<f64> = last.events.iter().map(|e| e.t).collect();
        assert!(all.len() == 6 && all.iter().zip([0.0, 0.5, 0.5, 0.9, 0.9, 1.4]).all(|(h, r)| (h - r).abs() < eps), "{all:?}");
        assert_eq!(last.start(), 0.0);
        for (t, want) in [(0.25, 0.125), (0.7, 0.15), (1.0, 0.11), (1.2, 0.11 + 0.24 + 0.04 - 4.0 / 3.0 * 0.008)] {
            assert!((at(&last, t)[0] - want).abs() < 10.0 * eps, "{t} {}", at(&last, t)[0]);
        }
        let m = last.mesh();
        assert!(m.t.windows(2).all(|w| w[0] < w[1]));
    }
}

/// A heater that notices only after 2 that the temperature has passed 0: y' = -y + 3 s, and s = -1 or 1 changes whenever y(t - 2) = 0.
fn heater(o: &Options) -> Vec<f64> {
    let (mut state, mut prior, mut t0, mut hits) = (-1.0f64, None, 0.0, Vec::new());
    loop {
        let mut f = |_: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = -y[0] + 3.0 * state; Ok(()) };
        let mut g = |_: f64, _: &[f64], z: &[f64], v: &mut [f64]| -> R { v[0] = z[0]; Ok(()) };
        let mut p = Problem::new(1, &[2.0], History::Constant(&[1.0]), t0, 14.0);
        p.prior = prior.take();
        p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[true], direction: &[0] });
        let s = solve(Rhs::Lagged(&mut f), p, o).unwrap();
        if s.status == Status::Done { return hits }
        state = -state;
        t0 = s.end();
        hits.push(t0);
        assert!(hits.len() < 20);
        prior = Some(s);
    }
}

#[test]
fn restarts_where_a_lagged_value_passes_0() {
    // y = 4 e^-t - 3 passes 0 at ln(4/3); from there on the changes are 2 + ln(2 - e^-2) apart
    let want = |k: usize| 2.0 + (4.0f64 / 3.0).ln() + k as f64 * (2.0 + (2.0 - (-2f64).exp()).ln());
    for (o, eps) in [(Options::default(), 1e-2), (opts(1e-6, 1e-9), 1e-5), (opts(1e-9, 1e-11), 1e-8)] {
        let t = heater(&o);
        println!("{:?}", t.iter().enumerate().map(|(k, t)| t - want(k)).collect::<Vec<_>>());
        assert!(t.len() == 5 && t.iter().enumerate().all(|(k, t)| (t - want(k)).abs() < eps), "{t:?}");
    }
}

/// At rest but for a start of 0.001: y' = -3 y(t - 0.7) swings and grows. By steps it is 0.001 times the sum of (-3)^k (t - 0.7 k)^k / k! over
/// the k with 0.7 k <= t.
#[test]
fn a_small_start_that_grows() {
    let o = Options { y0: Some(vec![1e-3]), ..opts(1e-8, 1e-12) };
    let s = run(&mut |_, _, z, d| { d[0] = -3.0 * z[0]; Ok(()) }, &[0.7], &[0.0], 10.0, &o);
    let want = |t: f64| {
        let term = |k: i32| (1..=k).fold(1.0, |p, j| p * -3.0 * (t - 0.7 * k as f64) / j as f64);
        1e-3 * (0..).take_while(|&k| 0.7 * k as f64 <= t).map(term).sum::<f64>()
    };
    let times = || (1..=100).map(|k| 0.1 * k as f64 - 0.03);
    let size = times().map(|t| want(t).abs()).fold(0.0, f64::max);
    let off = times().map(|t| (at(&s, t)[0] - want(t)).abs()).fold(0.0, f64::max);
    println!("up to {size}, off by {off:e}");
    assert!(size > 0.01 && off < 1e-6 * size, "{size} {off:e}");
}

/// Three tanks in a ring, each emptied into the next at a rate of its level times a level some time ago: that of the next tank 0.5 earlier
/// for the first and the third, 1.25 earlier for the second. What is in all three together stays the same.
fn ring(_: f64, y: &[f64], z: &[f64], d: &mut [f64]) -> R {
    let (a, b, c) = (0.8 * y[0] * z[1], 0.5 * y[1] * z[5], 0.6 * y[2] * z[0]);
    d[0] = c - a;
    d[1] = a - b;
    d[2] = b - c;
    Ok(())
}
const LAGS: [f64; 2] = [0.5, 1.25];
const LEVELS: [f64; 3] = [1.5, 0.5, 1.0];

#[test]
fn a_sum_that_stays_and_maxima() {
    let mut g = |t: f64, y: &[f64], z: &[f64], v: &mut [f64]| ring(t, y, z, v);
    let mut f = ring;
    let mut p = Problem::new(3, &LAGS, History::Constant(&LEVELS), 0.0, 40.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[false; 3], direction: &[-1; 3] });
    let s = solve(Rhs::Lagged(&mut f), p, &opts(1e-8, 1e-10)).unwrap();
    assert!(s.mesh().y.chunks(3).all(|y| (y.iter().sum::<f64>() - 3.0).abs() < 1e-13));
    assert!(s.events.len() == 8 && s.events.windows(2).all(|w| w[0].t <= w[1].t));
    for e in &s.events {
        // a maximum of the dense output: lower on both sides
        for d in [-1e-3, 1e-3] {
            assert!(at(&s, e.t + d)[e.index] < e.y[e.index] + 1e-10);
        }
    }
}

#[test]
fn past_and_lagged_agree_to_the_bit() {
    let (mut f, o) = (ring, opts(1e-6, 1e-8));
    let a = run(&mut f, &LAGS, &LEVELS, 40.0, &o);
    let mut g = |t: f64, y: &[f64], past: &mut Past<'_, String>, d: &mut [f64]| -> R {
        let mut z = [0.0; 6];
        let (p, q) = z.split_at_mut(3);
        past.value(t - 0.5, p);
        past.value(t - 1.25, q);
        ring(t, y, &z, d)
    };
    let p = || Problem::new(3, &LAGS, History::Constant(&LEVELS), 0.0, 40.0);
    let b = solve(Rhs::Past(&mut g), p(), &o).unwrap();
    assert_eq!(a, b);
    // undeclared lags: no breaks, still right
    let mut q = p();
    q.lags = &[];
    let c = solve(Rhs::Past(&mut g), q, &o).unwrap();
    assert_eq!(c.breaks().len(), 1);
    assert!((at(&c, 40.0)[0] - at(&a, 40.0)[0]).abs() < 1e-4);
    let mut bad = |t: f64, _: &[f64], past: &mut Past<'_, String>, d: &mut [f64]| -> R { past.value(t + 1.0, d); Ok(()) };
    assert_eq!(solve(Rhs::Past(&mut bad), p(), &o), Err(Error::Future { t: 0.0, s: 1.0 }));
}

#[test]
fn a_run_in_two_parts() {
    let (mut f, o) = (ring, opts(1e-7, 1e-9));
    let whole = run(&mut f, &LAGS, &LEVELS, 40.0, &o);
    let first = run(&mut f, &LAGS, &LEVELS, 20.0, &o);
    // from its end, and from the middle of a step
    for t0 in [20.0, 13.37] {
        let mut p = Problem::new(3, &LAGS, History::Constant(&LEVELS), t0, 40.0);
        p.prior = Some(first.clone());
        let s = solve(Rhs::Lagged(&mut f), p, &o).unwrap();
        for i in 0..=80 {
            let t = i as f64 / 2.0;
            for (u, v) in at(&s, t).iter().zip(at(&whole, t)) {
                assert!((u - v).abs() < 3e-6, "{t} {u} {v}");
            }
            if t < t0 { assert_eq!(at(&s, t), at(&first, t)); }
        }
        assert!(s.breaks().iter().any(|b| (b.t - t0 - 0.5).abs() < 1e-12 && b.order == 2));
    }
}

#[test]
fn errors() {
    let input = |lags: &[f64], y: &[f64], t0: f64, tf: f64, o: &Options| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d.fill(0.0); Ok(()) };
        solve(Rhs::Lagged(&mut f), Problem::new(1, lags, History::Constant(y), t0, tf), o).map(|s| s.status)
    };
    let d = Options::default();
    assert_eq!(input(&[1.0], &[1.0], 0.0, 1.0, &d), Ok(Status::Done));
    for (lags, y, t0, tf) in [
        (&[0.0][..], &[1.0][..], 0.0, 1.0), (&[-1.0], &[1.0], 0.0, 1.0), (&[f64::NAN], &[1.0], 0.0, 1.0), (&[f64::INFINITY], &[1.0], 0.0, 1.0),
        (&[1e-15], &[1.0], 0.0, 1.0), (&[1.0], &[1.0, 2.0], 0.0, 1.0), (&[1.0], &[f64::NAN], 0.0, 1.0), (&[1.0], &[1.0], 1.0, 1.0),
        (&[1.0], &[1.0], 1.0, 0.0), (&[1.0], &[1.0], 0.0, f64::NAN), (&[1.0], &[1.0], 0.0, f64::INFINITY),
    ] {
        assert!(matches!(input(lags, y, t0, tf, &d), Err(Error::Input(_))), "{lags:?} {y:?} {t0} {tf}");
    }
    for o in [opts(-1.0, 1.0), opts(f64::NAN, 1.0), opts(0.0, 0.0), opts(1e-3, f64::NAN), Options { atol: vec![], ..d.clone() }, Options { atol: vec![1.0; 2], ..d.clone() },
        Options { max_step: Some(0.0), ..d.clone() }, Options { initial_step: Some(f64::NAN), ..d.clone() }, Options { y0: Some(vec![]), ..d.clone() },
        Options { jumps: vec![Break { t: f64::NAN, order: 0 }], ..d.clone() }] {
        assert!(matches!(input(&[1.0], &[1.0], 0.0, 1.0, &o), Err(Error::Input(_))), "{o:?}");
    }
    let many: Vec<f64> = (1..200).map(|i| 1.0 + (i as f64).sqrt() / 100.0).collect();
    assert_eq!(input(&many, &[1.0], 0.0, 10.0, &Options { max_breaks: 1000, ..d.clone() }), Err(Error::TooManyBreaks));
    assert!(input(&[1.0], &[1.0], 0.0, 1.0, &opts(1e-15, 1e-20)).is_ok());
}

#[test]
fn runs_that_end_early() {
    let f = |g: fn(f64, f64) -> Result<f64, String>, o: &Options| {
        let mut f = |t: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = g(t, y[0])?; Ok(()) };
        solve(Rhs::Lagged(&mut f), Problem::new(1, &[0.5], History::Constant(&[1.0]), 0.0, 2.0), o)
    };
    let d = Options::default();
    // blow-up at t = 1
    let s = f(|_, y| Ok(y * y), &d).unwrap();
    assert!(matches!(s.status, Status::StepTooSmall | Status::NonFinite) && (s.end() - 1.0).abs() < 1e-2, "{:?} {}", s.status, s.end());
    let s = f(|t, _| Ok(if t > 0.7 { f64::NAN } else { 1.0 }), &d).unwrap();
    assert!(s.status == Status::NonFinite && (s.end() - 0.7).abs() < 1e-12);
    assert!((at(&s, s.end())[0] - 1.7).abs() < 1e-12);
    let s = f(|_, _| Ok(f64::INFINITY), &d).unwrap();
    assert!(s.status == Status::NonFinite && s.step_count() == 0 && s.end() == 0.0 && s.mesh().y == [1.0]);
    assert_eq!(f(|t, _| if t > 1.0 { Err("mine".into()) } else { Ok(1.0) }, &d), Err(Error::User("mine".into())));
    let s = f(|_, y| Ok(-y), &Options { max_steps: 5, ..d.clone() }).unwrap();
    assert!(s.status == Status::MaxSteps && s.end() < 2.0 && s.stats.steps + s.stats.rejected == 5);
    let s = f(|_, y| Ok(-y), &Options { max_stored: 50, ..d.clone() }).unwrap();
    assert_eq!((s.status, s.step_count()), (Status::MemoryLimit, 7));
}

#[test]
fn events_and_callbacks() {
    let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = t.cos(); Ok(()) };
    let mut go = |dir: i8, terminal: bool, t0: f64| {
        let mut g = |_: f64, y: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = y[0]; Ok(()) };
        let start = [t0.sin()];
        let mut p = Problem::new(1, &[], History::Constant(&start), t0, 10.0);
        let (t, d) = ([terminal], [dir]);
        p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &t, direction: &d });
        solve(Rhs::Lagged(&mut f), p, &opts(1e-10, 1e-12)).unwrap()
    };
    let near = |s: &Solution, want: &[f64]| {
        let t: Vec<f64> = s.events.iter().map(|e| e.t).collect();
        assert!(t.len() == want.len() && t.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-7), "{t:?} {want:?}");
    };
    near(&go(0, false, 0.0), &[0.0, PI, 2.0 * PI, 3.0 * PI]);
    near(&go(1, false, 0.0), &[0.0, 2.0 * PI]);
    near(&go(-1, false, 0.0), &[PI, 3.0 * PI]);
    let s = go(0, true, 0.0);
    near(&s, &[0.0, PI]);
    assert!(s.status == Status::TerminalEvent && s.end() == s.events[1].t && at(&s, s.end())[0].abs() < 1e-14);
    // NaN from an event function
    let mut g = |t: f64, _: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = if t > 1.0 { f64::NAN } else { 1.0 }; Ok(()) };
    let mut p = Problem::new(1, &[], History::Constant(&[0.0]), 0.0, 10.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[false], direction: &[0] });
    assert_eq!(solve(Rhs::Lagged(&mut f), p, &Options::default()).unwrap().status, Status::NonFiniteEvent);
    // the callback sees every mesh point and can stop
    let mut seen = Vec::new();
    let mut cb = |t: f64, _: &[f64]| -> Result<bool, String> { seen.push(t); Ok(t < 5.0) };
    let mut p = Problem::new(1, &[], History::Constant(&[0.0]), 0.0, 10.0);
    p.on_step = Some(&mut cb);
    let s = solve(Rhs::Lagged(&mut f), p, &Options::default()).unwrap();
    assert!(s.status == Status::Stopped && s.mesh().t[1..] == seen[..] && s.end() >= 5.0);
}

#[test]
fn an_event_when_the_lagged_value_jumps() {
    // y(0) = 3 but phi = -1: g = y(t-1) goes from -1 to 3 at t = 1 at once
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 0.1; Ok(()) };
    let mut g = |_: f64, _: &[f64], z: &[f64], v: &mut [f64]| -> R { v[0] = z[0]; Ok(()) };
    let mut p = Problem::new(1, &[1.0], History::Constant(&[-1.0]), 0.0, 3.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[true], direction: &[1] });
    let s = solve(Rhs::Lagged(&mut f), p, &Options { y0: Some(vec![3.0]), ..Options::default() }).unwrap();
    assert_eq!((s.status, s.end(), s.events.len()), (Status::TerminalEvent, 1.0, 1));
}

#[test]
fn norms_and_scaling() {
    // the same accuracy class for the three norms, and exact scaling of y and atol by a power of 2
    let mut f = ring;
    for norm in [Norm::Max, Norm::Two, Norm::Rms] {
        let o = Options { norm, ..opts(1e-6, 1e-8) };
        let s = run(&mut f, &LAGS, &LEVELS, 20.0, &o);
        let r = run(&mut f, &LAGS, &LEVELS, 20.0, &opts(1e-10, 1e-12));
        let off = (0..=40).map(|i| at(&s, i as f64 / 2.0).iter().zip(at(&r, i as f64 / 2.0)).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max)).fold(0.0, f64::max);
        println!("{norm:?} {off:e}");
        assert!(off < 3e-4, "{norm:?} {off:e}");
    }
    let g = |c: f64| run(&mut |_, _, z, d| { d[0] = -z[0]; Ok(()) }, &[1.0], &[c], 10.0, &opts(1e-6, 1e-8 * c)).mesh();
    let (a, b) = (g(1.0), g(1024.0));
    assert!(a.t == b.t && a.y.iter().zip(&b.y).all(|(a, b)| a * 1024.0 == *b));
}
/// SPEC.md, "How far the error can be from the tolerance", names this number.
#[test]
fn a_problem_that_makes_errors_grow() {
    let mut f = ring;
    let fine = run(&mut f, &LAGS, &LEVELS, 40.0, &opts(1e-11, 1e-13));
    let s = run(&mut f, &LAGS, &LEVELS, 40.0, &Options::default());
    let times = || (0..=4000).map(|i| i as f64 / 100.0);
    let off = times().map(|t| at(&s, t).iter().zip(at(&fine, t)).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max)).fold(0.0, f64::max);
    assert!((off - 0.33).abs() < 0.01, "{off}");
}
