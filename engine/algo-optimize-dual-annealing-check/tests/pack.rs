//! Runs of the pack, checked from their logs; and wrong logs and claims, which must be refused.
use annealing::*;
use annealing_check::{verify_annealing, verify_hopping, Anneal, Call, Claim, Draw, Hop};

/// xorshift64*
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(53)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
    fn pick<T: Clone>(&mut self, v: &[T]) -> T {
        v[self.below(v.len())].clone()
    }
}

struct Recorder {
    rng: Rng,
    draws: Vec<Draw>,
}
impl Source for Recorder {
    fn uniform(&mut self) -> f64 {
        let u = self.rng.unit();
        self.draws.push(Draw::Uniform(u));
        u
    }
    fn normal(&mut self) -> f64 {
        // Box and Muller, one of the two
        let r = (-2.0 * (1.0 - self.rng.unit()).ln()).sqrt();
        let g = r * (std::f64::consts::TAU * self.rng.unit()).cos();
        self.draws.push(Draw::Normal(g));
        g
    }
}

/// A function and a local minimizer that sometimes misbehaves.
struct World {
    kind: usize,
    rng: Rng,
    bad: bool,
    stop: usize,
    calls: Vec<Call>,
}
impl World {
    fn f(&self, x: &[f64]) -> f64 {
        let squares: f64 = x.iter().map(|v| v * v).sum();
        match self.kind {
            0 => squares,
            1 => x.iter().map(|v| (2.0 * v).floor().abs()).sum(),
            2 => if (3.0 * x[0]).floor() % 3.0 == 0.0 { f64::NAN } else { squares },
            3 => 0.5,
            // a random height for each cell
            6 => x.iter().map(|v| (((3.0 * v).floor() as i64).wrapping_mul(2654435761) & 0xffffffff) as f64).sum::<f64>() + squares,
            4 => x.iter().map(|v| v * v - 10.0 * (6.0 * v).cos()).sum(),
            _ => if x[0] > 0.0 { f64::NEG_INFINITY } else { -squares },
        }
    }
    fn local(&mut self, x: &[f64], fun: f64, out: &mut [f64]) -> Local {
        out.copy_from_slice(x);
        let mut new = self.f(x);
        for k in 1..4 {
            let y: Vec<f64> = x.iter().map(|v| v * (1.0 - 0.3 * k as f64)).collect();
            if self.f(&y) < new {
                new = self.f(&y);
                out.copy_from_slice(&y);
            }
        }
        if self.bad {
            match self.rng.below(8) {
                0 => new = f64::NAN,
                1 => new = f64::NEG_INFINITY,
                2 => out[0] = f64::NAN,
                3 => out[0] += 1e10,
                _ => {}
            }
        }
        let r = Local { fun: new, evaluations: self.rng.below(5) as u64, success: self.rng.below(4) > 0 };
        self.calls.push(Call::Search { from: x.to_vec(), fun, to: out.to_vec(), new, evaluations: r.evaluations, success: r.success });
        r
    }
    fn stops(&self) -> bool {
        self.calls.len() >= self.stop
    }
}
impl Landscape for World {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        self.calls.push(Call::Value(x.to_vec(), self.f(x)));
        Some(self.f(x))
    }
    fn search(&mut self, x: &[f64], fun: f64, out: &mut [f64]) -> Option<Local> {
        Some(self.local(x, fun, out))
    }
    fn best(&mut self, x: &[f64], fun: f64, by: Found) -> bool {
        let stop = self.stops();
        self.calls.push(Call::Best(x.to_vec(), fun, by as u8, stop));
        stop
    }
}
impl Surface for World {
    fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        Some(self.local(x, 0.0, out))
    }
    fn test(&mut self, new: (&[f64], f64), old: (&[f64], f64)) -> Test {
        let v = self.rng.pick(&[0, 0, 0, 0, 1, 2]);
        self.calls.push(Call::Test(new.0.to_vec(), new.1, old.0.to_vec(), old.1, v));
        [Test::Pass, Test::Reject, Test::Force][v as usize]
    }
    fn hopped(&mut self, x: &[f64], fun: f64, accepted: bool) -> bool {
        let stop = self.stops();
        self.calls.push(Call::Hopped(x.to_vec(), fun, accepted, stop));
        stop
    }
}

type Record = (Claim, Vec<Draw>, Vec<Call>);

fn record(r: Minimum, s: Recorder, w: World) -> Record {
    let status = match r.status {
        Status::Completed => "completed",
        Status::MaxEvaluations => "evaluations",
        Status::NoProgress => "progress",
        Status::Stopped => "stopped",
    };
    (Claim { x: r.x, fun: r.fun, nit: r.nit as usize, nfev: r.nfev, status, success: r.success, failures: r.failures as usize }, s.draws, w.calls)
}

fn world(r: &mut Rng) -> (World, Recorder) {
    let stop = r.pick(&[usize::MAX, usize::MAX, usize::MAX, 20]);
    let w = World { kind: r.below(6), rng: Rng(r.next() | 1), bad: r.below(2) == 0, stop, calls: vec![] };
    (w, Recorder { rng: Rng(r.next() | 1), draws: vec![] })
}

fn anneal(r: &mut Rng, s: &Anneal, long: bool) -> Result<Record, Error> {
    let o = Annealing {
        maxiter: s.maxiter as u64,
        initial_temp: s.initial_temp,
        restart_temp_ratio: s.restart_temp_ratio,
        visit: s.visit,
        accept: s.accept,
        maxfun: s.maxfun,
        no_local_search: s.no_local_search,
        x0: s.x0.as_deref(),
    };
    let (mut w, mut source) = world(r);
    if long {
        (w.kind, w.stop) = (6, usize::MAX);
    }
    Ok(record(dual_annealing(&mut w, &s.lo, &s.hi, &o, &mut source)?, source, w))
}

fn annealing_setup(r: &mut Rng) -> Anneal {
    let n = r.pick(&[1, 1, 2, 3, 6]);
    let width = r.pick(&[1.0, 10.0, 1e4, 1e-3, 1e-8, 1e-11]);
    // (a narrow box is at 0, where its points have digits)
    let lo: Vec<f64> = (0..n).map(|_| if width < 1e-7 { 0.0 } else { 3.0 * r.unit() - 2.0 }).collect();
    let hi: Vec<f64> = lo.iter().map(|a| a + width * (0.5 + r.unit())).collect();
    let x0 = (r.below(3) == 0).then(|| lo.iter().zip(&hi).map(|(a, b)| (a + (b - a) * r.unit()).min(*b)).collect());
    Anneal {
        maxiter: r.pick(&[0, 1, 5, 30, 60]),
        initial_temp: r.pick(&[5230.0, 0.02, 5e4, 1.0]),
        restart_temp_ratio: r.pick(&[2e-5, 0.5, 0.05]),
        visit: r.pick(&[2.62, 2.62, 2.0, 1.5, 1.35, 1.01, 2.9]),
        accept: r.pick(&[-5.0, -5.0, -5000.0, 0.5]),
        maxfun: r.pick(&[10_000_000, 10_000_000, 1, 2, 40, 200]),
        no_local_search: r.below(4) == 0,
        x0,
        lo,
        hi,
    }
}

fn hop(r: &mut Rng, s: &Hop) -> Result<Record, Error> {
    let o = Hopping {
        niter: s.niter as u64,
        temperature: s.temperature,
        stepsize: s.stepsize,
        interval: s.interval as u64,
        niter_success: s.niter_success.map(|n| n as u64),
        target_accept_rate: s.target_accept_rate,
        stepwise_factor: s.stepwise_factor,
    };
    let (mut w, mut source) = world(r);
    Ok(record(basin_hopping(&mut w, &s.x0, &o, &mut source)?, source, w))
}

fn hopping_setup(r: &mut Rng) -> Hop {
    let n = r.pick(&[1, 1, 2, 5]);
    Hop {
        x0: (0..n).map(|_| 4.0 * r.unit() - 2.0).collect(),
        niter: r.pick(&[0, 1, 10, 60, 120]),
        temperature: r.pick(&[1.0, 0.0, 10.0, 0.01]),
        stepsize: r.pick(&[0.5, 0.0, 3.0, 1e305]),
        interval: r.pick(&[1, 2, 7, 50]),
        niter_success: r.pick(&[None, None, Some(0), Some(3), Some(20)]),
        target_accept_rate: r.pick(&[0.5, 0.1, 0.9]),
        stepwise_factor: r.pick(&[0.9, 0.5]),
    }
}

type Seen = std::collections::BTreeMap<String, usize>;

fn annealing_runs(seed: u64) {
    let mut r = Rng(seed);
    let mut seen = Seen::new();
    for case in 0..6_000 {
        let mut s = annealing_setup(&mut r);
        // the search from the chain comes after 1000 iterations without improvement
        let long = case % 60 == 0;
        if long {
            let n = 1 + case / 60 % 2;
            (s.lo, s.hi, s.x0) = (vec![-1e3; n], vec![1e3; n], None);
            (s.maxiter, s.maxfun, s.no_local_search) = (2500, 10_000_000, false);
        }
        let key = match anneal(&mut r, &s, long) {
            Ok((claim, draws, calls)) => {
                if let Err(e) = verify_annealing(&s, &draws, &calls, &claim) {
                    // a decision within rounding is no error
                    assert_eq!(e, "undecided acceptance", "case {case}: {s:?}\n{claim:?}");
                }
                for by in 0..4 {
                    let n = calls.iter().filter(|c| matches!(c, Call::Best(_, _, b, _) if *b == by)).count();
                    *seen.entry(format!("best by {by}")).or_default() += n;
                }
                claim.status.to_string()
            }
            Err(e) => {
                assert_eq!(e, Error::NotFinite);
                e.to_string()
            }
        };
        *seen.entry(key).or_default() += 1;
    }
    println!("{seen:?}");
    assert!(seen.len() == 8 && seen.values().all(|&c| c > 20), "{seen:?}");
}

#[test]
fn annealing_is_as_specified_1() {
    annealing_runs(1);
}
#[test]
fn annealing_is_as_specified_2() {
    annealing_runs(2);
}
#[test]
fn annealing_is_as_specified_3() {
    annealing_runs(3);
}

#[test]
fn hopping_is_as_specified() {
    let mut r = Rng(5);
    let mut seen = Seen::new();
    for case in 0..20_000 {
        let s = hopping_setup(&mut r);
        let (claim, draws, calls) = hop(&mut r, &s).expect("run");
        if let Err(e) = verify_hopping(&s, &draws, &calls, &claim) {
            assert_eq!(e, "undecided acceptance", "case {case}: {s:?}\n{claim:?}");
        }
        *seen.entry(format!("{} {}", claim.status, claim.success)).or_default() += 1;
    }
    println!("{seen:?}");
    assert!(seen.len() == 6 && seen.values().all(|&c| c > 100), "{seen:?}");
}

/// Changes one thing; false if it can't here.
fn spoil(r: &mut Rng, k: usize, (c, draws, calls): &mut Record) -> bool {
    let i = r.below(calls.len());
    match k {
        0 => c.x[0] = c.x[0].next_up(),
        1 => c.fun = c.fun.next_down(),
        2 => c.nit += 1,
        3 => c.nfev += 1,
        4 => c.status = if c.status == "stopped" { "completed" } else { "stopped" },
        5 => c.success = !c.success,
        6 => c.failures += 1,
        7 => return draws.pop().is_some(),
        8 => draws.push(Draw::Uniform(0.5)),
        9 => return calls.pop().is_some(),
        10 => calls.push(calls[i].clone()),
        11 => {
            calls.remove(i);
        }
        12 => {
            // a point of the log a little off
            let (Call::Value(x, _) | Call::Best(x, ..) | Call::Test(x, ..) | Call::Hopped(x, ..) | Call::Search { from: x, .. }) = &mut calls[i];
            let last = x.len() - 1;
            if !x[last].is_finite() {
                return false;
            }
            x[last] += 1e-3 * (1.0 + x[last].abs());
        }
        _ => match &mut calls[i] {
            // a value of the log changed, so that it was the best
            Call::Value(_, y) => *y = -1e300,
            Call::Hopped(_, _, a, _) => *a = !*a,
            Call::Best(_, _, b, _) => *b = (*b + 1) % 4,
            Call::Test(_, y, ..) => *y = -7e77,
            Call::Search { evaluations, .. } => *evaluations += 1,
        },
    }
    true
}

#[test]
fn wrong_logs_are_refused() {
    let mut r = Rng(11);
    let mut refused = [[0; 14]; 2];
    for _ in 0..2_500 {
        let (a, h) = (annealing_setup(&mut r), hopping_setup(&mut r));
        for way in 0..2 {
            let run = if way == 0 { anneal(&mut r, &a, false) } else { hop(&mut r, &h) };
            // a step of size 1e305 hides an error of 1e-3
            let Ok(run) = run else { continue };
            if run.2.len() < 6 || (way == 1 && h.stepsize > 1e300) {
                continue;
            }
            let judge = |(c, d, l): &Record| if way == 0 { verify_annealing(&a, d, l, c) } else { verify_hopping(&h, d, l, c) };
            if judge(&run).is_err() {
                continue;
            }
            for k in 0..14 {
                let mut bad = run.clone();
                if spoil(&mut r, k, &mut bad) {
                    assert!(judge(&bad).is_err(), "{way} {k}\n{a:?}\n{h:?}\n{:?}", bad.0);
                    refused[way][k] += 1;
                }
            }
        }
    }
    println!("{refused:?}");
    assert!(refused.iter().flatten().all(|&c| c > 100), "{refused:?}");
}

/// All trials at one end of a narrow box, or on a few points in it, or one too near its lower end: no run gives them.
#[test]
fn trials_of_a_narrow_box() {
    let (mut r, mut refused) = (Rng(3), 0);
    for width in [1e-11, 1e-10, 3e-10, 1e-8] {
        for _ in 0..20 {
            let mut s = annealing_setup(&mut r);
            (s.lo, s.hi, s.x0) = (vec![0.0], vec![width], None);
            (s.maxiter, s.maxfun, s.no_local_search, s.restart_temp_ratio) = (30, 10_000_000, true, 2e-5);
            let (mut w, mut source) = world(&mut r);
            (w.kind, w.stop) = (3, usize::MAX);
            // steps of about the width (at q = 2 the scale is T): the rounding error of much longer ones hides the point
            (s.visit, s.initial_temp) = (2.0, width);
            let o = Annealing { maxiter: 30, no_local_search: true, visit: s.visit, accept: s.accept, initial_temp: s.initial_temp, ..Default::default() };
            let run = dual_annealing(&mut w, &s.lo, &s.hi, &o, &mut source).expect("run");
            let (claim, draws, calls) = record(run, source, w);
            let judge = |calls: &[Call]| verify_annealing(&s, &draws, calls, &claim);
            if judge(&calls).is_err() {
                continue;
            }
            // (the first call is the start)
            for forged in [|k: usize, _: f64, w: f64| if k == 0 { None } else { Some(w) }, |k, _, w| if k == 0 { None } else { Some(w * (k % 7) as f64 / 7.0) }, |k, _, w: f64| {
                // nearer to the lower end than any trial comes
                (k == 5).then_some(0.4 * (w / 1000.0).min(1e-10))
            }] {
                let bad: Vec<Call> = calls
                    .iter()
                    .enumerate()
                    .map(|(k, c)| match c {
                        Call::Value(x, y) => Call::Value(vec![forged(k, x[0], width).unwrap_or(x[0])], *y),
                        c => c.clone(),
                    })
                    .collect();
                assert!(judge(&bad).is_err(), "{width}");
                refused += 1;
            }
        }
    }
    assert!(refused > 150, "{refused}");
}
