//! The numbers of SPEC.md that are derived there or chosen by measurement: each test fails if its number is moved far, to
//! either side, or if the decision it is about is reversed.
use nu_ode_dde::*;

type R = Result<(), ()>;
const EPS: f64 = f64::EPSILON;

fn tiny_steps() -> Options {
    Options { max_step: Some(1e-300), ..Options::default() }
}

#[test]
fn the_smallest_step_is_8_spacings_at_its_own_start() {
    let run = |t0: f64, tf: f64, jumps: Vec<Break>| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
        let o = Options { jumps, max_steps: 100, ..tiny_steps() };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[0.0]), t0, tf), &o).unwrap();
        s.mesh().t.windows(2).map(|w| w[1] - w[0]).collect::<Vec<f64>>()
    };
    let steps = run(1.0, 1.0 + 160.0 * EPS, vec![]);
    // (the last two may be halves of a rest)
    assert!(steps.len() == 20 && steps[..18].iter().all(|&h| h == 8.0 * EPS), "{steps:?}");
    // the end of the run, or of the piece, doesn't matter
    assert!(run(1.0, 1e6, vec![]).iter().all(|&h| h == 8.0 * EPS));
    assert!(run(-1.0, 1e6, vec![Break { t: 1e5, order: 1 }]).iter().all(|&h| h <= 8.0 * EPS && h > 7.9 * EPS));
}

#[test]
fn a_short_first_step_at_0_is_possible_whatever_the_end_is() {
    // y' = -1e12 y needs steps of about 1e-12, although the run goes on to 1e6
    let mut f = |_: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = -1e12 * y[0]; Ok(()) };
    let o = Options { max_steps: 200, ..Options::default() };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[1.0]), 0.0, 1e6), &o).unwrap();
    assert!(s.status == Status::MaxSteps && s.step_count() > 50, "{:?} {}", s.status, s.step_count());
    let y = s.eval_many(&[1e-12], None).unwrap().0[0];
    assert!((y - (-1f64).exp()).abs() < 1e-2, "{y}");
    // f is never usable after 0: the run still ends soon
    let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = if t > 0.0 { f64::NAN } else { 1.0 }; Ok(()) };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[1.0]), 0.0, 1.0), &Options::default()).unwrap();
    assert!(s.status == Status::NonFinite && s.end() == 0.0 && s.stats.f_calls == 3200, "{:?} {:?}", s.status, s.stats);
}

/// SPEC.md, Method 5: 3 calls of f for each halving from the first step down to 8 times the least double, one more attempt, and the calls at 0.
#[test]
fn the_calls_before_a_run_that_cannot_start_ends() {
    let top = f64::MAX;
    // slope at 0, end, initial_step, max_step; attempts and calls of f
    for (slope, tf, first, longest, attempts, calls) in [
        (1.0, 1.0, None, None, 1066, 3200),
        // (the longest first step the rule gives at the default tolerances, 1e6)
        (1.0001e-8, 1e8, None, None, 1092, 3278),
        (1.0, 1e300, Some(1e299), None, 2066, 6199),
        (1.0, top, Some(top), None, 2093, 6280),
        (1.0, top, Some(top), Some(top), 2096, 6289),
    ] {
        let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = if t > 0.0 { f64::NAN } else { slope }; Ok(()) };
        let o = Options { initial_step: first, max_step: longest, ..Options::default() };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[1.0]), 0.0, tf), &o).unwrap();
        assert!(s.status == Status::NonFinite && s.end() == 0.0, "{:?}", s.status);
        assert_eq!((s.stats.failed, s.stats.f_calls), (attempts, calls), "{tf:e} {first:?} {longest:?}");
    }
    // usable, but the error test fails near 0
    let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = t.sqrt(); Ok(()) };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[0.0]), 0.0, 1.0), &Options { atol: vec![0.0], ..Options::default() }).unwrap();
    let near = s.mesh().t.iter().filter(|&&t| t < 1e-3).count();
    assert!(s.status == Status::Done && s.stats.f_calls > 5000 && 10 * near > 9 * s.step_count(), "{:?} {near}", s.stats);
}

/// SPEC.md, Cost, to the call, with declared jumps of every order.
#[test]
fn the_calls_of_f_are_those_of_the_formula() {
    let mut late = 0;
    for case in 0..2000usize {
        let u = |k: usize| ((case * 7 + 3) as f64 * [0.618034, 0.414214, 0.732051, 0.236068, 0.302776, 0.645751][k]).fract();
        let jumps: Vec<Break> = (0..case % 5).map(|k| Break { t: 3.5 * u(k) - 0.5, order: ((case / 5 + k) % 5) as u8 }).collect();
        let mut f = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = t.cos() - y[0] - z[0]; Ok(()) };
        let first = (case % 3 == 0).then_some(0.01);
        let o = Options { jumps: jumps.clone(), y0: (case % 7 < 3).then(|| vec![0.5]), initial_step: first, ..Options::default() };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[0.05 + u(5)], History::Constant(&[1.0]), 0.0, 3.0), &o).unwrap();
        assert_eq!(s.status, Status::Done);
        let declared = |b: &Break| jumps.iter().any(|j| j.t == b.t);
        let inner: Vec<&Break> = s.breaks().iter().filter(|b| b.t > 0.0 && b.t < 3.0 && (b.order <= 1 || declared(b))).collect();
        late += inner.iter().filter(|b| b.order > 1).count();
        let c = s.stats;
        assert_eq!(c.f_calls, 3 * (c.steps + c.rejected + c.failed + c.sweeps) + 1 + inner.len() + first.is_none() as usize, "{case}: {inner:?}");
    }
    assert!(late > 500, "{late}");
}

#[test]
fn the_stages_of_the_shortest_steps_differ() {
    // starts at and next to powers of 2, and elsewhere; every length of the run from 4 eps to 48 eps
    let mut shortest = f64::INFINITY;
    for base in [1.0, -1.0, 1.2345, -1.999, 1.5e9, -7e-5] {
        for k in -4i64..=4 {
            let t0 = f64::from_bits((f64::to_bits(base) as i64 + k) as u64);
            for j in 8..=96 {
                let tf = t0 + 0.5 * j as f64 * EPS * t0.abs();
                let mut seen = Vec::new();
                let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { seen.push(t); d[0] = 1.0; Ok(()) };
                let o = Options { initial_step: Some(1e-300), ..tiny_steps() };
                let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[0.0]), t0, tf), &o).unwrap();
                assert!(s.status == Status::Done && seen.len() == 1 + 3 * s.step_count());
                assert!(seen.windows(2).all(|w| w[0] < w[1]), "{t0:e} {j}: {:?}", seen.iter().map(|t| (t - t0) / (EPS * t0.abs())).collect::<Vec<_>>());
                shortest = s.mesh().t.windows(2).map(|w| (w[1] - w[0]) / (EPS * t0.abs())).fold(shortest, f64::min);
            }
        }
    }
    assert!((3.0..=4.0).contains(&shortest), "{shortest}");
}

/// Watches the sweeps from outside: the calls of f in an attempt are, sweep by sweep, those at a + h/2, a + 3h/4 and
/// b, where f is given the end value and returns the end slope.
#[test]
fn the_sweeps_end_as_stated() {
    let (mut most, mut taken, mut left, mut slow) = (0, 0.0f64, f64::INFINITY, 0);
    for case in 0..2000 {
        let u = |k: usize| ((case * 7 + 3) as f64 * [0.618034, 0.414214, 0.732051, 0.236068][k]).fract();
        let (lag, tol) = (10f64.powf(-3.0 + 2.0 * u(0)), 10f64.powf(-6.0 + 3.0 * u(1)));
        let (c, w) = (40.0 * (u(2) - 0.3), 1.0 + 3.0 * u(3));
        let mut calls: Vec<(f64, f64, f64)> = Vec::new();
        let mut f = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R {
            d[0] = -0.5 * c.abs() * y[0] - c * z[0].sin() + (w * t).cos();
            calls.push((t, y[0], d[0]));
            Ok(())
        };
        // (one tolerance for the whole run, whatever y is)
        let o = Options { rtol: 0.0, atol: vec![tol], initial_step: Some(0.5 * lag), ..Options::default() };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[lag], History::Constant(&[0.5]), 0.0, 3.0), &o).unwrap();
        assert_eq!(s.status, Status::Done);
        let mesh = s.mesh().t;
        // f is also called alone at 0, and at the breaks lag and (order 2, 3: not) 2 lag, 3 lag
        let sweeps: Vec<&[(f64, f64, f64)]> = calls[1..].chunks(3).collect();
        assert!(calls.len() % 3 == 1);
        let mut a = 0.0;
        let mut i = 0;
        while i < sweeps.len() {
            let b = sweeps[i][2].0;
            let mut n = 1;
            while i + n < sweeps.len() && sweeps[i + n][2].0 == b { n += 1 }
            most = most.max(n);
            let next = i + n == sweeps.len() || sweeps[i + n][0].0 > b;
            // (sweeps[i + n] starts from b if this attempt was accepted; one that was rejected by the error test settled too)
            let change: Vec<f64> = (1..n).map(|q| {
                let (p, r) = (sweeps[i + q - 1][2], sweeps[i + q][2]);
                ((r.1 - p.1).abs() + 4.0 / 27.0 * (b - a) * (r.2 - p.2).abs()) / tol
            }).collect();
            for q in 1..n {
                let c = change[q - 1];
                let halved = q == 1 || 2.0 * c <= change[q - 2] * (1.0 + 1e-6);
                if q + 1 == n && next {
                    taken = taken.max(c);
                    assert!(halved, "{case}: accepted after {change:?}");
                } else if q + 1 < n {
                    if c > 0.12 && halved { left = left.min(c) } else { slow += (c < 0.12) as usize }
                }
            }
            if next {
                assert!(mesh.contains(&b));
                a = b;
            }
            i += n;
        }
    }
    println!("most sweeps {most}, largest change taken {taken}, smallest one not taken {left}, not halved {slow}");
    assert!(most == 4 && taken > 0.124 && taken <= 0.125 * (1.0 + 1e-6) && left < 0.14 && slow > 0);
}

/// SPEC.md, Method 4: how far the estimates of a settled step are from those of the implicit formula. Here the sweeps change k2 and k3 by amounts that cancel
/// in the new value, so R is small; the pair's estimate keeps its bound 27/32 R, the second one has none.
#[test]
fn the_second_estimate_can_move_much_more_than_the_step() {
    // y' = c(t) y(t - 0.2) + g(t) from t = 4 on, y = 0 before; c and g: the cubics with 0 at 4 and these values at 4.5, 4.75 and 5
    let through = |v: [f64; 3], x: f64| -> f64 {
        let n = [0.0, 0.5, 0.75, 1.0];
        (1..4).map(|i| v[i - 1] * (0..4).filter(|&j| j != i).map(|j| (x - n[j]) / (n[i] - n[j])).product::<f64>()).sum()
    };
    let f = |t: f64, z: f64| if t <= 4.0 { 0.0 } else { through([-381.636, 109.4091, 0.0], t - 4.0) * z + through([0.0103, 0.2262, -0.1991], t - 4.0) };
    let mut calls = Vec::new();
    let mut run = |o: &Options| {
        calls.clear();
        let mut rhs = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = f(t, z[0]); calls.push((t, y[0], d[0])); Ok(()) };
        let s = solve(Rhs::Lagged(&mut rhs), Problem::new(1, &[0.2], History::Constant(&[0.0]), 0.0, 5.0), o).unwrap();
        (s, calls.clone())
    };
    let o = Options { rtol: 0.0, atol: vec![1.0], max_step: Some(1.0), initial_step: Some(1.0), jumps: vec![Break { t: 4.0, order: 3 }], ..Options::default() };
    let (s, calls) = run(&o);
    let step = s.step(s.step_count() - 1).unwrap();
    // one step from 4 to 5, one call at the declared jump and three sweeps
    assert!(s.status == Status::Done && (step.t0, step.t1) == (4.0, 5.0) && calls.iter().filter(|c| c.0 > 4.0).count() == 10);
    let seen = [calls[calls.len() - 3].2, calls[calls.len() - 2].2, calls[calls.len() - 1].2];
    // the same sweep, on and on: (y(5), y'(5)) of the last one gives the next; k1 and y(4) are 0
    let (first, mut end, mut k, mut last) = ((step.y1[0], seen[2]), (step.y1[0], seen[2]), seen, 0.125);
    for i in 0..60 {
        let y = |x: f64| end.0 * x * x * (3.0 - 2.0 * x) + end.1 * x * x * (x - 1.0);
        k = [f(4.5, y(0.3)), f(4.75, y(0.55)), f(5.0, y(0.8))];
        let next = (k[0] / 3.0 + 4.0 / 9.0 * k[1], k[2]);
        let change = (next.0 - end.0).abs() + 4.0 / 27.0 * (next.1 - end.1).abs();
        // (the premise: every further change is at most half the one before)
        assert!(change < 1e-12 || 2.0 * change <= last, "{i}: {change} {last}");
        (last, end) = (change, next);
    }
    let r = (end.0 - first.0).abs() + 4.0 / 27.0 * (end.1 - first.1).abs();
    let pair = |k: [f64; 3]| (6.0 * k[0] + 8.0 * k[1] - 9.0 * k[2]) / 72.0;
    let second = |k: [f64; 3]| (3.0 * k[0] - 2.0 * k[1]) / 36.0;
    println!("R {r}, pair {} -> {}, second {} -> {}", pair(seen), pair(k), second(seen), second(k));
    assert!(r < 0.125 && (pair(seen) - pair(k)).abs() <= 27.0 / 32.0 * r);
    assert!(second(seen).abs() < 0.72 && second(k).abs() > 2.8 && (second(seen) - second(k)).abs() > 20.0 * r);
    // The three stages don't see how large the solution becomes inside this step; with max_step it is found.
    let (fine, _) = run(&Options { rtol: 1e-6, atol: vec![1e-6], max_step: Some(0.01), ..o });
    let y = |s: &Solution| s.eval_many(&[5.0], None).unwrap().0[0];
    println!("y(5): {} and {}", y(&s), y(&fine));
    assert!(y(&s).abs() < 1.0 && (y(&fine) + 1064.0).abs() < 1.0);
}

#[test]
fn two_breaks_nearer_than_rounding_can_put_them_are_one() {
    let breaks = |t0: f64, tf: f64, lags: &[f64], jumps: Vec<Break>| -> Vec<f64> {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
        let o = Options { jumps, y0: Some(vec![1.0]), ..Options::default() };
        let s = solve(Rhs::Lagged(&mut f), Problem::new(1, lags, History::Constant(&[0.0]), t0, tf), &o).unwrap();
        s.breaks().iter().map(|b| b.t).collect()
    };
    // the worst cases of a random search over decimal numbers (scripts/times.py): the last two sums are equal on paper
    for (t0, a, b) in [(0.0, [2.03, 0.03, 0.01], [1.02, 0.68, 0.37]), (-0.81167, [1.98286, 0.60672, 0.27111], [0.49621, 0.98047, 1.38401])] {
        let (x, y): (f64, f64) = (t0 + a[0] + a[1] + a[2], t0 + b[0] + b[1] + b[2]);
        assert!((x - y).abs() > 1.9 * EPS * x, "{x} {y}");
        let lags = [a, b].concat();
        let v = breaks(t0, 3.0, &lags, vec![]);
        assert_eq!(v.iter().filter(|&&t| (t - x).abs() < 1e-13).count(), 1, "{v:?}");
    }
    // on both sides of the number
    let near = |k: f64| breaks(0.0, 3.0, &[1.0], vec![Break { t: 1.0 + k * EPS, order: 1 }]).iter().filter(|&&t| (t - 1.0).abs() < 1e-13).count();
    assert_eq!([0.0, 3.0, 6.0, -6.0, 8.0, 9.0, 10.0, -10.0, 12.0].map(near), [1, 1, 1, 1, 1, 2, 2, 2, 2]);
}

#[test]
fn a_declared_lag_is_known_again_after_rounding() {
    // y' = y(t - l) with phi = -1, y(t0) = 3: at t0 + l the slope is -1 from the left and 3 from the right
    let slopes = |t0: f64, l: f64, asked: f64, jump: bool| {
        let mut f = |t: f64, _: &[f64], past: &mut Past<'_, ()>, d: &mut [f64]| -> R { past.value(t - asked, d); Ok(()) };
        let jumps = if jump { vec![Break { t: t0 + l, order: 1 }] } else { vec![] };
        let o = Options { y0: Some(vec![3.0]), jumps, ..Options::default() };
        let s = solve(Rhs::Past(&mut f), Problem::new(1, &[l], History::Constant(&[-1.0]), t0, t0 + 1.5 * l), &o).unwrap();
        let (mut a, mut b) = ([0.0], [0.0]);
        assert!(s.eval(t0 + l, Side::Left, None, Some(&mut a)) && s.eval(t0 + l, Side::Right, None, Some(&mut b)));
        (a[0], b[0])
    };
    for i in -300..300 {
        for jump in [false, true] {
            // the caller writes the lag as a sum of decimals, one rounding away from the declared one
            for (l, asked) in [(0.3, 0.1 + 0.2), (0.7, 0.1 + 0.6), (0.7, 0.7), (0.8, 0.1 + 0.7)] {
                let t0 = i as f64 / 100.0;
                let s = slopes(t0, l, asked, jump);
                // (3 is read from the interpolant)
                assert!(s.0 == -1.0 && (s.1 - 3.0).abs() < 1e-13, "{t0} {l} {asked} {jump}: {s:?}");
            }
        }
    }
    // on both sides of the number: a time that is 6 eps later is the lag's, one that is 12 eps later is what it is
    assert_eq!(slopes(1.0, 1.0, 1.0 - 12.0 * EPS, false).0, -1.0);
    assert!((slopes(1.0, 1.0, 1.0 - 24.0 * EPS, false).0 - 3.0).abs() < 1e-13);
}

#[test]
fn a_time_just_after_t_is_t() {
    // the value at t0 = 1 asked for k eps later: up to 8 eps after the next double (which the caller is told at a declared jump) it is y(t0)
    let ask = |k: f64, declared: bool, max_steps: usize| {
        let mut f = |t: f64, _: &[f64], past: &mut Past<'_, ()>, d: &mut [f64]| -> R { past.value(t + k * EPS, d); Ok(()) };
        let jumps = if declared { vec![Break { t: 1.0, order: 1 }] } else { vec![] };
        solve(Rhs::Past(&mut f), Problem::new(1, &[], History::Constant(&[3.0]), 1.0, 1.9), &Options { jumps, max_steps, ..Options::default() })
    };
    // (told is what f is told at t0, in eps after t0)
    for (declared, told) in [(false, 0.0), (true, 1.0)] {
        for k in 0..=16 {
            let r = ask(k as f64 - told, declared, 0);
            if k <= 9 {
                assert_eq!(r.unwrap().mesh().yp, [3.0], "{k} {declared}");
            } else {
                assert_eq!(r, Err(Error::Future { t: 1.0, s: 1.0 + k as f64 * EPS }), "{k} {declared}");
            }
        }
    }
    // and in a whole run: y' = y
    let s = ask(6.0, true, 1000).unwrap();
    assert!(s.status == Status::Done && (s.mesh().y.last().unwrap() - 3.0 * 0.9f64.exp()).abs() < 0.02);
}

/// Steps for a terminal event function that changes sign between `last` and the next double: where the run ended.
fn end_of_run(t0: f64, last: f64, initial_step: f64) -> (Status, f64, usize) {
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
    let mut g = |t: f64, _: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = if t > last { 1.0 } else { -1.0 }; Ok(()) };
    let mut p = Problem::new(1, &[], History::Constant(&[0.0]), t0, t0 + 1.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[true], direction: &[0] });
    let s = solve(Rhs::Lagged(&mut f), p, &Options { initial_step: Some(initial_step), ..Options::default() }).unwrap();
    (s.status, s.events[0].t, s.events.len())
}

#[test]
fn a_zero_at_t0_up_to_rounding_does_not_end_the_run() {
    let mut widest = 0.0f64;
    for t0 in [1.0, 1.37, 1.99, -1.0, -1.61, 1.7e9] {
        for i in 1..=60 {
            let h = 0.1 * i as f64 / 60.0;
            // g changes sign in the first double after t0
            let (status, t, n) = end_of_run(t0, t0, h);
            widest = widest.max((t - t0) / (EPS * t0.abs().max(t.abs())));
            assert!(status == Status::Done && n == 1, "{t0} {h}: {t}");
            // and 12 eps after it: that is a zero of its own
            let (status, t, _) = end_of_run(t0, t0 + 12.0 * EPS * t0.abs(), h);
            assert!(status == Status::TerminalEvent && t > t0, "{t0} {h}");
        }
    }
    assert!(widest > 3.0 && widest <= 4.0, "{widest}");
}

#[test]
fn a_zero_at_t0_with_a_direction_waits_for_the_first_step() {
    // g = slope (t - 1) or -(t - 1)^2: 0 at t0 = 1; the event is reported if g has the wanted sign at the first mesh point
    let run = |g: fn(f64) -> f64, direction: i8| {
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
        let mut e = |t: f64, _: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = g(t - 1.0); Ok(()) };
        let mut p = Problem::new(1, &[], History::Constant(&[0.0]), 1.0, 2.0);
        let d = [direction];
        p.events = Some(Events { g: Rhs::Lagged(&mut e), terminal: &[true], direction: &d });
        let s = solve(Rhs::Lagged(&mut f), p, &Options::default()).unwrap();
        // (never terminal)
        assert_eq!(s.status, Status::Done);
        s.events.iter().map(|e| e.t).collect::<Vec<_>>()
    };
    for (g, up, down) in [((|x| x) as fn(f64) -> f64, true, false), (|x| -x, false, true), (|x| -x * x, false, true), (|_| 0.0, false, false)] {
        assert_eq!(run(g, 0), [1.0]);
        assert_eq!(run(g, 1), if up { vec![1.0] } else { vec![] });
        assert_eq!(run(g, -1), if down { vec![1.0] } else { vec![] });
    }
}

#[test]
fn a_step_cut_by_a_break_does_not_shorten_the_next() {
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = 1.0; Ok(()) };
    let jumps = vec![Break { t: 0.5, order: 1 }, Break { t: 0.501, order: 1 }];
    let o = Options { initial_step: Some(0.1), max_step: Some(0.1), jumps, ..Options::default() };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[], History::Constant(&[0.0]), 0.0, 2.0), &o).unwrap();
    let t = s.mesh().t;
    let i = t.iter().position(|&t| t == 0.501).unwrap();
    // (growth from the short step alone would give at most 5 times 0.001)
    assert!((t[i + 1] - t[i] - 0.1).abs() < 1e-15 && t[i - 1] == 0.5, "{t:?}");
}
