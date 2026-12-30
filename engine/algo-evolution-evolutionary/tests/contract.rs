//! The promises of SPEC.md sections 1, 3 and 8, the errors, and attacks.
use nu_opt_evolutionary::*;

#[allow(dead_code)]
mod fixed;
use fixed::{KNAPSACK_10, KNAPSACK_8};

const INF: f64 = f64::INFINITY;

fn batch<'a>(n: usize, f: impl Fn(&[f64]) -> f64 + 'a) -> impl FnMut(&[f64], &mut [f64]) + 'a {
    move |p, v| p.chunks_exact(n).zip(v).for_each(|(x, o)| *o = f(x))
}
fn sphere(x: &[f64]) -> f64 {
    x.iter().map(|v| v * v).sum()
}
fn never() -> bool {
    false
}
fn seed(s: u64) -> DrawSource<'static> {
    DrawSource::Seed(s)
}
fn limited(evals: u64) -> Limits {
    Limits { max_evals: Some(evals), ..Limits::default() }
}

/// All methods on one box; `f` also sees every point.
fn every(x0: &[f64], sigma: f64, lo: &[f64], hi: &[f64], s: u64, evals: u64, f: &mut Batch) -> Vec<Result<Solution, Error>> {
    let limits = Limits { polish: Some(Polish { max_evals: 300, ..Polish::default() }), ..limited(evals) };
    let mut out = Vec::new();
    for bounds in [BoundMode::Penalty, BoundMode::Reflect] {
        for diagonal in [false, true] {
            let restarts = Restarts::Bipop { max_restarts: 5 };
            let o = CmaOptions { bounds, restarts, diagonal: Some(diagonal), limits: limits.clone(), ..CmaOptions::default() };
            out.push(minimize_cma(x0, sigma, lo, hi, &o, seed(s), f, &mut never));
        }
    }
    for topology in [Topology::Adaptive, Topology::Ring, Topology::Global] {
        let o = PsoOptions { topology, swarm: 12, limits: limits.clone(), ..PsoOptions::default() };
        out.push(minimize_pso(Some(x0), lo, hi, &o, seed(s), f, &mut never));
    }
    for (crossover, mutation, selection) in [
        (Crossover::Sbx(2.0), Mutation::Polynomial(5.0), Selection::Tournament(2)),
        (Crossover::Blend(0.5), Mutation::Power(3.0), Selection::StochasticUniform),
    ] {
        let o = GaOptions { crossover, mutation, selection, population: Some(20), mutation_probability: Some(0.3), limits: limits.clone(), ..GaOptions::default() };
        out.push(minimize_ga(Some(x0), lo, hi, &o, seed(s), f, None, &mut never));
    }
    for schedule in [Schedule::Fast, Schedule::Boltzmann] {
        let o = SaOptions { schedule, reanneal: 5, chains: 2, limits: limits.clone(), ..SaOptions::default() };
        out.push(minimize_sa(x0, lo, hi, &o, seed(s), f, &mut never));
    }
    out
}

/// Bounds, finiteness, the best value and the count are checked against a log of all calls.
#[test]
fn contract_on_hard_data() {
    let boxes: [(&[f64], &[f64], &[f64], f64); 8] = [
        (&[0.5, -0.5], &[-1.0, -1.0], &[1.0, 1.0], 0.5),
        (&[1.0, -1.0], &[-1.0, -1.0], &[1.0, 1.0], 100.0),
        (&[3.0, 0.0], &[3.0, -1.0], &[3.0, 1e-300], 1e-3),
        (&[1e300, -1e300], &[-1e300, -1e300], &[1e300, 1e300], 1e299),
        (&[0.0, 1e-9], &[-1e-300, 0.0], &[1e-300, 1e12], 1.0),
        (&[1e15, 1e15], &[1e15, 1e15], &[1e15 + 1.0, 1e15 + 2.0], 0.5),
        (&[7.0], &[-1e-3], &[1e5], 1e-200),
        (&[4e307, -4e307], &[-4e307, -4.9e307], &[4.9e307, 4e307], 3e307),
    ];
    let objectives: [fn(&[f64]) -> f64; 7] = [
        sphere,
        |x| -x[0],
        |_| 1.0,
        |_| f64::NAN,
        |x| if x[0] > 0.0 { f64::NEG_INFINITY } else { x[0] * 1e200 },
        |x| if x[0].to_bits() % 3 == 0 { INF } else { x[0] },
        |x| (x[0].to_bits() % 1000) as f64,
    ];
    let mut done = 0;
    for (k, (x0, lo, hi, sigma)) in boxes.iter().enumerate() {
        let n = x0.len();
        for (j, f) in objectives.iter().enumerate() {
            for which in 0..11 {
                let (mut calls, mut best) = (0u64, INF);
                let mut watched = |p: &[f64], v: &mut [f64]| {
                    for (x, o) in p.chunks_exact(n).zip(v) {
                        for d in 0..n {
                            assert!(x[d] >= lo[d] && x[d] <= hi[d], "{} outside, box {k}", x[d]);
                        }
                        *o = f(x);
                        calls += 1;
                        if o.is_finite() {
                            best = best.min(*o);
                        }
                    }
                };
                // one method at a time, so that the log belongs to it
                let s = one(which, x0, *sigma, lo, hi, (k * 10 + j) as u64, 600, &mut watched).unwrap();
                assert_eq!((s.evals, s.f), (calls, best), "method {which}, box {k}, objective {j}");
                assert!(s.evals <= 600 + 300);
                assert!(!s.stops.is_empty());
                let again = f(&s.x);
                assert!(again == s.f || !again.is_finite() && s.f == INF);
                let start = f(x0);
                assert!(!start.is_finite() || s.f <= start);
                done += 1;
            }
        }
    }
    assert_eq!(done, 8 * 7 * 11);
}

#[allow(clippy::too_many_arguments)]
fn one(which: usize, x0: &[f64], sigma: f64, lo: &[f64], hi: &[f64], s: u64, evals: u64, f: &mut Batch) -> Result<Solution, Error> {
    let limits = Limits { polish: Some(Polish { max_evals: 300, ..Polish::default() }), ..limited(evals) };
    match which {
        0..=3 => {
            let o = CmaOptions {
                bounds: if which < 2 { BoundMode::Penalty } else { BoundMode::Reflect },
                diagonal: Some(which % 2 == 1),
                restarts: Restarts::Bipop { max_restarts: 5 },
                limits,
                ..CmaOptions::default()
            };
            minimize_cma(x0, sigma, lo, hi, &o, seed(s), f, &mut never)
        }
        4..=6 => {
            let topology = [Topology::Adaptive, Topology::Ring, Topology::Global][which - 4];
            let o = PsoOptions { topology, swarm: 12, limits, ..PsoOptions::default() };
            minimize_pso(Some(x0), lo, hi, &o, seed(s), f, &mut never)
        }
        7 | 8 => {
            let (crossover, mutation, selection) = if which == 7 {
                (Crossover::Sbx(2.0), Mutation::Polynomial(5.0), Selection::Tournament(2))
            } else {
                (Crossover::Blend(0.5), Mutation::Power(3.0), Selection::StochasticUniform)
            };
            let o = GaOptions { crossover, mutation, selection, population: Some(20), mutation_probability: Some(0.3), limits, ..GaOptions::default() };
            minimize_ga(Some(x0), lo, hi, &o, seed(s), f, None, &mut never)
        }
        _ => {
            let schedule = if which == 9 { Schedule::Fast } else { Schedule::Boltzmann };
            let o = SaOptions { schedule, reanneal: 5, chains: 2, limits, ..SaOptions::default() };
            minimize_sa(x0, lo, hi, &o, seed(s), f, &mut never)
        }
    }
}

/// Bit for bit the same with 1 and 5 threads in the objective, and in a second run.
#[test]
fn threads_do_not_matter() {
    let f = |x: &[f64]| x.iter().map(|v| (v - 0.3) * (v - 0.3) + 0.1 * v.abs().sqrt()).sum::<f64>();
    let (lo, hi) = ([-2.0; 4], [2.0; 4]);
    let serial = every(&[1.0; 4], 0.5, &lo, &hi, 5, 200, &mut batch(4, f));
    let mut threaded = |p: &[f64], v: &mut [f64]| {
        let part = v.len().div_ceil(5);
        std::thread::scope(|s| {
            for (p, v) in p.chunks(4 * part).zip(v.chunks_mut(part)) {
                s.spawn(move || batch(4, f)(p, v));
            }
        });
    };
    let parallel = every(&[1.0; 4], 0.5, &lo, &hi, 5, 200, &mut threaded);
    assert_eq!(serial, parallel);
}

fn supplied(count: usize, s: u64) -> Vec<f64> {
    let mut d = Draws::new(seed(s)).unwrap();
    (0..count).map(|_| d.normal().unwrap()).collect()
}

/// The run on f(Q'x) from Qm with draws Qz is Q times the run on f.
#[test]
fn rotation_invariance() {
    let n = 5;
    // an orthogonal matrix from the eigenvectors of some symmetric one
    let a: Vec<f64> = (0..n * n).map(|k| ((k * 7 + 3) % 11) as f64).collect();
    let q = sym_eig(n, &a, &mut never).unwrap().vectors;
    let apply = |x: &[f64]| -> Vec<f64> { q.chunks(n).map(|r| r.iter().zip(x).map(|(a, b)| a * b).sum()).collect() };
    let back = |x: &[f64]| -> Vec<f64> { (0..n).map(|j| (0..n).map(|i| q[i * n + j] * x[i]).sum()).collect() };
    let f = |x: &[f64]| x.iter().enumerate().map(|(i, v)| 10f64.powi(i as i32) * v * v).sum::<f64>();
    let p = CmaParams::new(n, 8, true, false).unwrap();
    let z = supplied(40 * 8 * n, 1);
    let qz: Vec<f64> = z.chunks(n).flat_map(apply).collect();
    let m = [1.0, -2.0, 0.5, 3.0, 1.0];
    let mut one = Cma::new(p.clone(), false, &m, 0.7, None).unwrap();
    let mut two = Cma::new(p, false, &apply(&m), 0.7, None).unwrap();
    let mut d1 = Draws::new(DrawSource::Supplied { uniforms: &[], normals: &z }).unwrap();
    let mut d2 = Draws::new(DrawSource::Supplied { uniforms: &[], normals: &qz }).unwrap();
    for _ in 0..40 {
        one.ask(&mut d1, &mut never).unwrap();
        two.ask(&mut d2, &mut never).unwrap();
        let v: Vec<f64> = one.samples().chunks(n).map(f).collect();
        let w: Vec<f64> = two.samples().chunks(n).map(|x| f(&back(x))).collect();
        one.tell(&v, &mut never).unwrap();
        two.tell(&w, &mut never).unwrap();
        assert!((one.sigma() / two.sigma() - 1.0).abs() < 1e-9);
        for (a, b) in apply(one.mean()).iter().zip(two.mean()) {
            assert!((a - b).abs() < 1e-9);
        }
    }
    assert_eq!(one.ask(&mut d1, &mut never), Err(Stop::DrawsExhausted));
}

/// A strictly increasing transform leaves every bit of the path; C stays symmetric and positive definite.
#[test]
fn ranking_only_and_definite() {
    let n = 6;
    let run = |g: fn(f64) -> f64| {
        let p = CmaParams::new(n, 9, true, false).unwrap();
        assert_eq!(p.eig_gap, 1);
        let mut c = Cma::new(p, false, &[2.0; 6], 1.0, None).unwrap();
        let mut d = Draws::new(seed(8)).unwrap();
        for _ in 0..200 {
            c.ask(&mut d, &mut never).unwrap();
            let f = |x: &[f64]| g(x.iter().enumerate().map(|(i, v)| 30f64.powi(i as i32) * v * v).sum());
            let v: Vec<f64> = c.samples().chunks(n).map(f).collect();
            c.tell(&v, &mut never).unwrap();
            let a = c.cov();
            assert!((0..n * n).all(|k| a[k].to_bits() == a[k % n * n + k / n].to_bits()));
            assert!(sym_eig(n, a, &mut never).unwrap().values[0] > 0.0);
        }
        (c.mean().to_vec(), c.sigma(), c.cov().to_vec())
    };
    assert_eq!(run(|v| v), run(|v| 8.0 * v - 1.0));
    assert_eq!(run(|v| v), run(|v| v.sqrt()));
}

fn cma_stops(f: impl Fn(&[f64]) -> f64, x0: &[f64], sigma: f64, o: CmaOptions) -> Vec<Stop> {
    let n = x0.len();
    let s = minimize_cma(x0, sigma, &vec![-INF; n], &vec![INF; n], &o, seed(1), &mut batch(n, f), &mut never).unwrap();
    s.stops
}

#[test]
fn every_stopping_rule() {
    let base = || CmaOptions::default();
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, base()), [Stop::TolFun]);
    // tol_fun = 0 can never hold
    let quiet = || CmaOptions { tol_fun: 0.0, ..CmaOptions::default() };
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, quiet()), [Stop::TolX]);
    let early = CmaOptions { tol_x: Some(1e-3), ..quiet() };
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, early), [Stop::TolX]);
    assert_eq!(cma_stops(|x| x[0], &[0.0; 2], 1e-6, quiet()), [Stop::TolXUp]);
    let mut down = batch(2, |x| x[0]);
    let s = minimize_cma(&[0.0; 2], 1e-6, &[-INF; 2], &[INF; 2], &quiet(), seed(1), &mut down, &mut never).unwrap();
    // the longest axis passed 1e4 times its start, just
    let last = s.table.last().unwrap();
    assert!(last.spread * last.aux > 1e-2 && last.spread < 1e-1);
    // the best value never changes, the others do: not TolFun
    let turn = std::cell::Cell::new(0u32);
    let six = |_: &[f64]| {
        turn.set(turn.get() + 1);
        (turn.get() % 6) as f64
    };
    assert_eq!(cma_stops(six, &[1.0; 2], 0.5, base()), [Stop::EqualFunValues]);
    let flat = cma_stops(|_| 3.0, &[1.0; 2], 0.5, base());
    assert_eq!(flat, [Stop::TolFun, Stop::EqualFunValues]);
    assert_eq!(cma_stops(|_| 3.0, &[1.0; 2], 0.5, quiet()), [Stop::EqualFunValues]);
    // a mean far from 0: the steps vanish in it
    let still = CmaOptions { tol_x: Some(0.0), ..quiet() };
    let one = CmaOptions { diagonal: Some(true), ..still.clone() };
    assert_eq!(cma_stops(sphere, &[1e9, 0.0], 1e-9, one), [Stop::NoEffectCoord]);
    let s = cma_stops(|x| (x[0] - 1e9).abs() + (x[1] - 1e9).abs(), &[1e9, 1e9], 1e-9, still.clone());
    assert_eq!(s, [Stop::NoEffectAxis, Stop::NoEffectCoord]);
    let steep = CmaOptions { scales: Some(vec![1.0, 1e-8]), ..still };
    assert_eq!(cma_stops(sphere, &[1.0; 2], 0.5, steep), [Stop::ConditionCov]);
    let target = CmaOptions { limits: Limits { target: Some(1e-3), ..Limits::default() }, ..base() };
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, target.clone()), [Stop::Target]);
    assert_eq!(cma_stops(sphere, &[0.0; 3], 0.5, target), [Stop::Target]);
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, CmaOptions { limits: limited(50), ..base() }), [Stop::MaxEvals]);
    let ipop = |max_restarts| CmaOptions { restarts: Restarts::Ipop { max_restarts }, ..CmaOptions::default() };
    assert_eq!(cma_stops(sphere, &[1.0; 3], 0.5, ipop(1)), [Stop::TolFun, Stop::MaxRestarts]);
    // restarts end with the budget: the last population, which it doesn't allow, is listed with no evaluation
    let doubling = CmaOptions { tol_fun: INF, tol_x: Some(INF), lambda: Some(100), limits: limited(1000), ..ipop(9) };
    assert_eq!(cma_stops(|_| 1.0, &[1.0; 8], 0.5, doubling), [Stop::MaxEvals]);
    assert_eq!(cma_stops(|x| x[0], &[1e308; 2], 1e308, base()), [Stop::NumericalFailure]);
    // every name is the name of its variant
    for s in [
        Stop::TolFun, Stop::TolX, Stop::TolXUp, Stop::NoEffectAxis, Stop::NoEffectCoord, Stop::ConditionCov, Stop::EqualFunValues,
        Stop::Stagnation, Stop::Target, Stop::Stall, Stop::MaxEvals, Stop::MaxGenerations, Stop::MaxRestarts, Stop::PopulationLimit,
        Stop::NumericalFailure, Stop::DrawsExhausted, Stop::Cancelled,
    ] {
        assert_eq!(s.name(), format!("{s:?}"));
    }
}

#[test]
fn draws_run_out_and_cancel() {
    let (x, lo, hi) = ([0.5; 2], [-1.0; 2], [1.0; 2]);
    let (z, u) = (supplied(90, 2), vec![0.25; 90]);
    let few = DrawSource::Supplied { uniforms: &u, normals: &z };
    let f = &mut batch(2, sphere) as &mut Batch;
    let s = minimize_cma(&x, 0.3, &lo, &hi, &CmaOptions::default(), few, f, &mut never).unwrap();
    // 6 points of 2 normals in each of 7 generations, and the start
    assert_eq!((s.stops, s.evals), (vec![Stop::DrawsExhausted], 43));
    let small = PsoOptions { swarm: 5, ..PsoOptions::default() };
    let s = minimize_pso(None, &lo, &hi, &small, few, f, &mut never).unwrap();
    assert_eq!(s.stops, [Stop::DrawsExhausted]);
    assert!(s.evals == 15 && s.f.is_finite());
    let s = minimize_pso(Some(&x), &lo, &hi, &PsoOptions::default(), few, f, &mut never).unwrap();
    assert_eq!((s.evals, s.x), (0, x.to_vec()));
    let o = GaOptions { population: Some(10), ..GaOptions::default() };
    let s = minimize_ga(None, &lo, &hi, &o, few, f, None, &mut never).unwrap();
    assert_eq!(s.stops, [Stop::DrawsExhausted]);
    assert!(s.evals >= 10 && s.f.is_finite());
    let s = minimize_sa(&x, &lo, &hi, &SaOptions::default(), few, f, &mut never).unwrap();
    // 20 trials and 10 moves of 3 normals
    assert_eq!((s.stops, s.evals), (vec![Stop::DrawsExhausted], 31));
    let mut g = |_: &[u32], v: &mut [f64]| v.fill(1.0);
    let s = ga_permutation(9, None, &PermOptions::default(), few, &mut g, &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::DrawsExhausted], 0));

    for after in [0, 1, 7, 30] {
        for which in 0..5 {
            let mut left = after;
            let mut cancel = || {
                left -= 1;
                left < 0
            };
            let c = &mut cancel;
            let stops = match which {
                0 => minimize_cma(&x, 0.3, &lo, &hi, &CmaOptions::default(), seed(1), f, c).unwrap().stops,
                1 => minimize_pso(None, &lo, &hi, &PsoOptions::default(), seed(1), f, c).unwrap().stops,
                2 => minimize_ga(None, &lo, &hi, &GaOptions::default(), seed(1), f, None, c).unwrap().stops,
                3 => minimize_sa(&x, &lo, &hi, &SaOptions::default(), seed(1), f, c).unwrap().stops,
                _ => {
                    let mut k = 0.0;
                    let mut g = |_: &[u32], v: &mut [f64]| {
                        k -= 1.0;
                        v.fill(k)
                    };
                    ga_permutation(9, None, &PermOptions::default(), seed(1), &mut g, c).unwrap().stops
                }
            };
            assert_eq!(stops, [Stop::Cancelled], "method {which} after {after}");
        }
    }
    assert_eq!(sym_eig(2, &[1.0, 0.0, 2.0, 1.0], &mut || true), Err(EigError::Cancelled));
}

#[test]
fn errors() {
    let f = &mut batch(2, sphere) as &mut Batch;
    let nan = f64::NAN;
    let mut cma = |x: &[f64], s: f64, l: &[f64], u: &[f64], o: CmaOptions| minimize_cma(x, s, l, u, &o, seed(0), f, &mut never).unwrap_err();
    let d = CmaOptions::default;
    let (x, l, u) = ([0.0; 2], [-1.0; 2], [1.0; 2]);
    assert_eq!(cma(&[], 1.0, &[], &[], d()), Error::Empty);
    assert_eq!(cma(&x, 1.0, &l, &[1.0], d()), Error::BadLength("bounds"));
    assert_eq!(cma(&x, 1.0, &[-1.0, nan], &u, d()), Error::BadBounds(1));
    assert_eq!(cma(&x, 1.0, &[2.0, 0.0], &u, d()), Error::BadBounds(0));
    assert_eq!(cma(&x, 1.0, &[-1e308; 2], &[1e308; 2], d()), Error::BadBounds(0));
    assert_eq!(cma(&x, 1.0, &[INF, 0.0], &[INF; 2], d()), Error::BadBounds(0));
    assert_eq!(cma(&[0.0, 3.0], 1.0, &l, &u, d()), Error::StartOutside(1));
    assert_eq!(cma(&[nan, 0.0], 1.0, &l, &u, d()), Error::NonFinite("x0"));
    for s in [0.0, -1.0, INF, nan] {
        assert_eq!(cma(&x, s, &l, &u, d()), Error::BadOption("sigma0"));
    }
    assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { lambda: Some(1), ..d() }), Error::BadOption("lambda"));
    assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { lambda: Some(usize::MAX), ..d() }), Error::TooLarge);
    assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { scales: Some(vec![1.0]), ..d() }), Error::BadLength("scales"));
    assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { scales: Some(vec![1.0, 0.0]), ..d() }), Error::BadOption("scales"));
    assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { tol_fun: nan, ..d() }), Error::BadOption("tol_fun"));
    for (limits, what) in [
        (Limits { max_evals: Some(0), ..Limits::default() }, "max_evals"),
        (Limits { max_generations: Some(0), ..Limits::default() }, "max_generations"),
        (Limits { target: Some(nan), ..Limits::default() }, "target"),
        (Limits { polish: Some(Polish { step: 0.0, ..Polish::default() }), ..Limits::default() }, "polish step"),
        (Limits { polish: Some(Polish { tol: 0.0, ..Polish::default() }), ..Limits::default() }, "polish tol"),
    ] {
        assert_eq!(cma(&x, 1.0, &l, &u, CmaOptions { limits, ..d() }), Error::BadOption(what));
    }

    let f = &mut batch(2, sphere) as &mut Batch;
    let mut pso = |o: PsoOptions, u: &[f64]| minimize_pso(None, &l, u, &o, seed(0), f, &mut never).unwrap_err();
    let d = PsoOptions::default;
    assert_eq!(pso(d(), &[1.0, INF]), Error::BadBounds(1));
    assert_eq!(pso(PsoOptions { swarm: 0, ..d() }, &u), Error::BadOption("swarm"));
    assert_eq!(pso(PsoOptions { swarm: usize::MAX, ..d() }, &u), Error::TooLarge);
    assert_eq!(pso(PsoOptions { inertia: nan, ..d() }, &u), Error::BadOption("inertia, c1, c2"));
    assert_eq!(pso(PsoOptions { stall: 0, ..d() }, &u), Error::BadOption("stall"));
    assert_eq!(pso(PsoOptions { tol: nan, ..d() }, &u), Error::BadOption("tol"));
    assert_eq!(pso(PsoOptions { limits: limited(39), ..d() }, &u), Error::BadOption("max_evals below one generation"));

    let f = &mut batch(2, sphere) as &mut Batch;
    let mut ga = |o: GaOptions, x: Option<&[f64]>, l: &[f64]| minimize_ga(x, l, &u, &o, seed(0), f, None, &mut never).unwrap_err();
    let d = GaOptions::default;
    let whole = GaOptions { integer: vec![true, false], ..d() };
    assert_eq!(ga(whole.clone(), Some(&[0.5, 0.5]), &l), Error::StartOutside(0));
    assert_eq!(ga(whole, None, &[-1e17, 0.0]), Error::BadBounds(0));
    assert_eq!(ga(GaOptions { integer: vec![true], ..d() }, None, &l), Error::BadLength("integer"));
    for (o, what) in [
        (GaOptions { population: Some(1), ..d() }, "population"),
        (GaOptions { elite: Some(0), ..d() }, "elite"),
        (GaOptions { population: Some(5), elite: Some(5), ..d() }, "elite"),
        (GaOptions { selection: Selection::Tournament(0), ..d() }, "tournament size"),
        (GaOptions { crossover: Crossover::Sbx(-1.0), ..d() }, "sbx eta"),
        (GaOptions { crossover: Crossover::Blend(nan), ..d() }, "blend alpha"),
        (GaOptions { mutation: Mutation::Polynomial(INF), ..d() }, "mutation eta"),
        (GaOptions { mutation: Mutation::Power(0.0), ..d() }, "mutation power"),
        (GaOptions { integer_power: 0.0, ..d() }, "integer_power"),
        (GaOptions { crossover_fraction: 1.1, ..d() }, "crossover_fraction"),
        (GaOptions { mutation_probability: Some(nan), ..d() }, "mutation_probability"),
    ] {
        assert_eq!(ga(o, None, &l), Error::BadOption(what));
    }

    let f = &mut batch(2, sphere) as &mut Batch;
    let mut sa = |o: SaOptions| minimize_sa(&x, &l, &u, &o, seed(0), f, &mut never).unwrap_err();
    let d = SaOptions::default;
    assert_eq!(sa(SaOptions { chains: 0, ..d() }), Error::BadOption("chains"));
    assert_eq!(sa(SaOptions { chains: usize::MAX, ..d() }), Error::TooLarge);
    assert_eq!(sa(SaOptions { scale: Some(vec![1.0]), ..d() }), Error::BadLength("scale"));
    assert_eq!(sa(SaOptions { scale: Some(vec![1.0, -1.0]), ..d() }), Error::BadOption("scale"));
    assert_eq!(sa(SaOptions { temperature: Some(0.0), ..d() }), Error::BadOption("temperature"));
    assert_eq!(sa(SaOptions { step_temperature: INF, ..d() }), Error::BadOption("step_temperature"));

    let mut g = |_: &[u32], _: &mut [f64]| {};
    let mut perm = |n, s: Option<&[u32]>, o: PermOptions| ga_permutation(n, s, &o, seed(0), &mut g, &mut never).unwrap_err();
    let d = PermOptions::default;
    assert_eq!(perm(0, None, d()), Error::Empty);
    assert_eq!(perm(usize::MAX, None, d()), Error::TooLarge);
    assert_eq!(perm(3, Some(&[0, 1]), d()), Error::BadLength("start"));
    assert_eq!(perm(3, Some(&[0, 1, 1]), d()), Error::BadOption("start is not a permutation"));
    let limits = Limits { polish: Some(Polish::default()), ..Limits::default() };
    assert_eq!(perm(3, None, PermOptions { limits, ..d() }), Error::BadOption("polish of a permutation"));

    assert!(Draws::new(DrawSource::Supplied { uniforms: &[1.0], normals: &[] }).is_err());
    assert!(Draws::new(DrawSource::Supplied { uniforms: &[], normals: &[nan] }).is_err());
    let e = |n, a: &[f64]| sym_eig(n, a, &mut never).unwrap_err();
    assert_eq!((e(0, &[]), e(2, &[1.0]), e(1, &[nan])), (EigError::BadSize, EigError::BadSize, EigError::NotFinite));
    let p = CmaParams::new(2, 6, true, false).unwrap();
    let mut c = Cma::new(p, false, &[0.0; 2], 1.0, None).unwrap();
    assert_eq!(c.tell(&[0.0; 6], &mut never), Err(Error::BadOption("tell without ask")));
    c.ask(&mut Draws::new(seed(1)).unwrap(), &mut never).unwrap();
    assert_eq!(c.tell(&[0.0; 5], &mut never), Err(Error::BadLength("values")));
    let shown = [Error::Empty, Error::TooLarge, Error::BadBounds(3), Error::StartOutside(4), Error::NonFinite("x"), Error::BadLength("y"), Error::BadOption("z")]
        .map(|e| e.to_string());
    let want = [
        "the problem has no variables", "the problem or the population is too large", "unusable bounds for coordinate 3",
        "coordinate 4 of the start violates its bounds", "x must be finite", "y has the wrong length", "option out of range: z",
    ];
    assert_eq!(shown, want);
    assert_eq!(Error::Cancelled.to_string(), "cancelled");
    // parameters that do not fit together are refused before they can index anything
    let good = CmaParams::new(2, 6, true, false).unwrap();
    let spoils: [fn(&mut CmaParams); 5] = [|p| p.mu = 9, |p| p.mu = 0, |p| p.lambda = 9, |p| p.lambda = 0, |p| p.weights.clear()];
    for spoil in spoils {
        let mut p = good.clone();
        spoil(&mut p);
        assert_eq!(Cma::new(p, false, &[0.0; 2], 1.0, None).unwrap_err(), Error::BadLength("weights"));
    }
    // an eigenvalue 2 M is beyond the range
    assert_eq!(e(2, &[1.7e308; 4]), EigError::NotFinite);
}

/// Nothing but memory and the caller's options bounds a size: each of these was refused before.
#[test]
fn sizes_have_no_limit() {
    let one = || Limits { max_generations: Some(1), table_rows: usize::MAX, ..Limits::default() };
    let f = &mut |_: &[f64], v: &mut [f64]| v.fill(1.0);
    let done = |s: Solution, evals| assert_eq!((s.stops, s.evals, s.table.len()), (vec![Stop::MaxGenerations], evals, 1));
    let (l, x, u) = (vec![-1.0; 100_001], vec![0.0; 100_001], vec![1.0; 100_001]);
    let o = CmaOptions { lambda: Some(4), limits: one(), ..CmaOptions::default() };
    done(minimize_cma(&x, 0.5, &l, &u, &o, seed(1), f, &mut never).unwrap(), 5);
    let o = PsoOptions { swarm: (1 << 16) + 1, limits: one(), ..PsoOptions::default() };
    done(minimize_pso(None, &[0.0], &[1.0], &o, seed(1), f, &mut never).unwrap(), 65537);
    let o = GaOptions { limits: one(), selection: Selection::Tournament(1001), ..GaOptions::default() };
    done(minimize_ga(None, &l[..20972], &u[..20972], &o, seed(1), f, None, &mut never).unwrap(), 200);
    let p = CmaParams::new(2100, 4, true, false).unwrap();
    assert!(Cma::new(p, false, &x[..2100], 1.0, None).is_ok());
    // a stall longer than the run keeps nothing and never holds
    let o = PsoOptions { stall: usize::MAX, limits: Limits { max_generations: Some(30), ..Limits::default() }, ..PsoOptions::default() };
    assert_eq!(minimize_pso(None, &[0.0], &[1.0], &o, seed(1), f, &mut never).unwrap().stops, [Stop::MaxGenerations]);
    let o = PsoOptions { stall: 29, ..o };
    assert_eq!(minimize_pso(None, &[0.0], &[1.0], &o, seed(1), f, &mut never).unwrap().stops, [Stop::Stall, Stop::MaxGenerations]);
}

/// Annealing with the defaults (`tol` in the unit of f) from many seeds: no run is far off, whatever the unit of f or a constant in it.  (With the mean
/// of the first increases as the temperature 1 run in 2 ended above 0.1 on the round bowl from (1, 1), by Stall.)
#[test]
fn annealing_settles() {
    let bowl = |x: &[f64]| x.iter().map(|v| v * v).sum::<f64>();
    let cone = |x: &[f64]| x.iter().map(|v| v.abs()).sum::<f64>();
    let steep = |x: &[f64]| x.iter().map(|v| v.powi(4)).sum::<f64>();
    let skew = |x: &[f64]| x.iter().enumerate().map(|(i, v)| (1.0 + 4.0 * i as f64) * (v - 0.3).powi(2)).sum::<f64>();
    let shapes: [(&str, &dyn Fn(&[f64]) -> f64, f64); 4] = [("bowl", &bowl, 1e-5), ("cone", &cone, 1e-3), ("steep", &steep, 1e-5), ("skew", &skew, 1e-5)];
    for (name, shape, most) in shapes {
        for (n, start, unit, chains) in [(1, 1.0, 1f64, 1), (2, 1.0, 1.0, 1), (2, 30.0, 1.0, 1), (2, 1.0, 1e6, 1), (2, 1.0, 1e-6, 1), (2, 1.0, 1.0, 3)] {
            let x0 = vec![start; n];
            let first = shape(&x0);
            for s in 0..60 {
                let tol = 1e-6 * unit.min(1.0);
                let o = SaOptions { chains, tol, limits: Limits { max_evals: Some(3000 * (n * chains) as u64), ..Limits::default() }, ..SaOptions::default() };
                let mut f = batch(n, |x| unit * shape(x) - 7.0 * unit);
                let r = minimize_sa(&x0, &vec![-INF; n], &vec![INF; n], &o, seed(s), &mut f, &mut never).unwrap();
                let off = r.f / unit + 7.0;
                assert!(off <= most * first, "{name}, {n} variables from {start}, unit {unit}, {chains} chains, seed {s}: {off:e}, {:?}", r.stops);
            }
        }
    }
    // a run without a limit ends by itself: a chain that is above its best point is cooled until it stays there
    for schedule in [Schedule::Fast, Schedule::Boltzmann] {
        let limits = Limits { max_evals: Some(u64::MAX), ..Limits::default() };
        for reanneal in [0, 100] {
            let o = SaOptions { schedule, reanneal, stall: Some(50), temperature: Some(1e9), limits: limits.clone(), ..SaOptions::default() };
            let r = minimize_sa(&[1.0; 2], &[-5.0; 2], &[5.0; 2], &o, seed(1), &mut batch(2, bowl), &mut never).unwrap();
            assert_eq!(r.stops, [Stop::Stall], "{schedule:?} {reanneal}");
        }
    }
}

/// The trial points of a polish step or a re-annealing come in blocks when they are many: every coordinate has its turn,
/// the best of all blocks wins, and `cancel` is asked between two of them.
#[test]
fn many_trial_points_come_in_blocks() {
    let n = 2100;
    let (l, x, u) = (vec![-1.0; n], vec![0.0; n], vec![1.0; n]);
    let polished = |best: usize, cancel: &mut Cancel| {
        let weight = |i: usize| if i == best { 9.0 } else { 1.0 + (i % 5) as f64 };
        let mut f = batch(n, move |x: &[f64]| x.iter().enumerate().map(|(i, v)| weight(i) * (v - 0.5) * (v - 0.5)).sum::<f64>());
        let polish = Some(Polish { step: 0.25, tol: 1e-3, max_evals: 2 * n as u64 });
        let o = SaOptions { limits: Limits { target: Some(INF), polish, ..Limits::default() }, ..SaOptions::default() };
        minimize_sa(&x, &l, &u, &o, seed(1), &mut f, cancel).unwrap()
    };
    // the first, second and third block
    for best in [0, 1200, n - 1] {
        let s = polished(best, &mut never);
        let mut want = x.clone();
        want[best] = 0.5;
        assert_eq!((s.x == want, s.evals, s.polish.unwrap().evals), (true, 4201, 4200), "{best}");
    }
    // cancelled after the first block of 1997 points: its best stays
    let mut calls = 0;
    let s = polished(0, &mut || { calls += 1; calls == 4 });
    assert_eq!((s.stops, s.x[0], s.evals), (vec![Stop::Target, Stop::Cancelled], 0.5, 1998));

    let moved = std::cell::RefCell::new(vec![0; n]);
    let mut f = |p: &[f64], v: &mut [f64]| {
        for (row, v) in p.chunks(n).zip(v.iter_mut()) {
            *v = 1.0;
            if let [i] = (0..n).filter(|&i| row[i] != x[i]).collect::<Vec<_>>()[..] {
                moved.borrow_mut()[i] += 1;
                *v = 2.0;
            }
        }
        // (the first candidate is worse than the start, and accepted)
    };
    let o = SaOptions { temperature: Some(1.0), reanneal: 1, limits: Limits { max_generations: Some(1), ..Limits::default() }, ..SaOptions::default() };
    let s = minimize_sa(&x, &l, &u, &o, seed(1), &mut f, &mut never).unwrap();
    assert_eq!((s.evals, moved.into_inner() == vec![1; n]), (2102, true));
}

#[test]
fn polish_and_table() {
    // compass search from the best annealed point; the table keeps its first rows
    let polish = Some(Polish { step: 0.25, tol: 1e-3, max_evals: 1000 });
    let limits = Limits { table_rows: 3, polish, max_generations: Some(5), ..Limits::default() };
    let o = SaOptions { limits: limits.clone(), ..SaOptions::default() };
    let f = |x: &[f64]| (x[0] - 0.5).abs() + (x[1] + 0.25).abs();
    let s = minimize_sa(&[0.0; 2], &[-1.0; 2], &[1.0; 2], &o, seed(1), &mut batch(2, f), &mut never).unwrap();
    assert_eq!((s.table.len(), s.table_truncated, s.generations), (3, true, 5));
    let o = PermOptions { limits: Limits { polish: None, ..limits.clone() }, ..PermOptions::default() };
    let t = ga_permutation(4, None, &o, seed(1), &mut |_, v| v.fill(1.0), &mut never).unwrap();
    assert_eq!((t.table.len(), t.table_truncated, t.generations), (3, true, 5));
    let p = s.polish.unwrap();
    assert_eq!(p.name, "compass search");
    assert!(s.f < 2e-3 && s.f <= p.before && s.evals == p.evals + 26);
    // f is called at the feasible points only, the polish counts all it tries
    let steps = Polish { step: 0.25, tol: 0.1, max_evals: 1000 };
    let o = GaOptions { population: Some(2), elite: Some(1), limits: Limits { max_generations: Some(1), polish: Some(steps), ..Limits::default() }, ..GaOptions::default() };
    let mut con = batch(1, |x| 0.375 - x[0]);
    let s = minimize_ga(Some(&[0.5]), &[0.0], &[1.0], &o, seed(3), &mut batch(1, |x| x[0]), Some(&mut con), &mut never).unwrap();
    // by hand, after the start and an infeasible point: 0.75, 0.25; 0.625, 0.375, which is best; 0.5, 0.25
    assert_eq!((s.x, s.f, s.violation, s.evals, s.constraint_evals), (vec![0.375], 0.375, 0.0, 1 + 4, 2 + 6));
    assert_eq!(s.polish, Some(Polished { name: "compass search", evals: 6, before: 0.5 }));
    // integers: from (0, 0) to (3, -2) with moves of at least 1, constraint x0 + x1 >= 2
    let o = GaOptions { population: Some(2), elite: Some(1), integer: vec![true; 2], limits: Limits { max_generations: Some(1), ..limits }, ..GaOptions::default() };
    let g = |x: &[f64]| (x[0] - 3.0).powi(2) + (x[1] + 2.0).powi(2);
    let mut con = batch(2, |x| 2.0 - x[0] - x[1]);
    let s = minimize_ga(Some(&[0.0; 2]), &[-9.5; 2], &[9.5; 2], &o, seed(3), &mut batch(2, g), Some(&mut con), &mut never).unwrap();
    assert_eq!((s.violation, s.x.iter().sum::<f64>()), (0.0, 2.0));
    assert!(s.x.iter().all(|v| v.fract() == 0.0));
    let p = s.polish.unwrap();
    assert_eq!(s.constraint_evals, 2 + p.evals);
    // by hand: from 3 on 0..8 the moves by 2 and by 1 fail, each is tried once: 5, 1, 4, 2
    let o = GaOptions { integer: vec![true], ..o };
    let s = minimize_ga(Some(&[3.0]), &[0.0], &[8.0], &o, seed(3), &mut batch(1, |x| (x[0] - 3.0).abs()), None, &mut never).unwrap();
    assert_eq!((s.x, s.evals), (vec![3.0], 6));
    assert_eq!(s.polish, Some(Polished { name: "compass search", evals: 4, before: 0.0 }));
}

/// Weights, values and capacity (half the weight, rounded down) of `check/fixed.py`: the pack's own generator, 10 + index(90).
fn instance(n: usize, s: u64, fixed: &[f64]) -> (Vec<f64>, Vec<f64>, f64, f64) {
    let mut d = Draws::new(seed(s)).unwrap();
    let all: Vec<f64> = (0..2 * n).map(|_| 10.0 + d.index(90).unwrap() as f64).collect();
    let (weight, value) = (all[..n].to_vec(), all[n..].to_vec());
    let most = (weight.iter().sum::<f64>() / 2.0).floor();
    let best = (0..1u32 << n)
        .map(|s| (0..n).map(|i| (s >> i & 1) as f64).collect::<Vec<_>>())
        .filter(|x| total(x, &weight) <= most)
        .map(|x| total(&x, &value))
        .fold(0.0, f64::max);
    assert_eq!([&all[..], &[most, best]].concat(), fixed);
    (weight, value, most, best)
}

fn total(x: &[f64], w: &[f64]) -> f64 {
    x.iter().zip(w).map(|(a, b)| a * b).sum()
}

/// Knapsack with 10 items against all 1024 subsets; feasible answers only.
#[test]
fn knapsack() {
    let (weight, value, most, best) = instance(10, 9000, KNAPSACK_10);
    let mut found = 0;
    for s in 0..10 {
        let o = GaOptions { integer: vec![true; 10], crossover: Crossover::Scattered, ..GaOptions::default() };
        let mut con = batch(10, |x| total(x, &weight) - most);
        let mut f = batch(10, |x| {
            assert!(total(x, &weight) <= most);
            -total(x, &value)
        });
        let r = minimize_ga(None, &[0.0; 10], &[1.0; 10], &o, seed(s), &mut f, Some(&mut con), &mut never).unwrap();
        assert!(r.violation == 0.0 && total(&r.x, &weight) <= most);
        found += (r.f == -best) as u32;
    }
    assert!(found >= 8, "{found} of 10");
}

/// SPEC.md section 5: where a crossed pair of 0/1 variables differs, the default `Sbx` gives each child a random bit
/// with probability 1/2, so a quarter of the bits change, and those of the two children independently of each other.
#[test]
fn sbx_moves_bits() {
    let n = 8000;
    // members: x0 = all 0, then twice all 1; both tournaments of one; the pair is crossed; the rest is random
    let mut us = vec![0.75; 2 * n];
    us.extend([0.0, 0.5, 0.0]);
    us.extend(supplied_uniforms(8 * n, 3));
    let run = |crossover_fraction| {
        let o = GaOptions {
            population: Some(3),
            elite: Some(1),
            selection: Selection::Tournament(1),
            crossover_fraction,
            mutation_probability: Some(0.0),
            integer: vec![true; n],
            limits: Limits { max_generations: Some(2), ..Limits::default() },
            ..GaOptions::default()
        };
        let mut last = Vec::new();
        let mut f = |p: &[f64], v: &mut [f64]| {
            last = p.to_vec();
            v.fill(1.0)
        };
        let source = DrawSource::Supplied { uniforms: &us, normals: &[] };
        let s = minimize_ga(Some(&vec![0.0; n]), &vec![0.0; n], &vec![1.0; n], &o, source, &mut f, None, &mut never).unwrap();
        assert_eq!((s.stops, last.len()), (vec![Stop::MaxGenerations], 2 * n));
        let (a, b) = last.split_at(n);
        let count = |g: &dyn Fn(usize) -> bool| (0..n).filter(|&i| g(i)).count();
        [count(&|i| a[i] == 1.0), count(&|i| b[i] == 0.0), count(&|i| a[i] == 1.0 && b[i] == 0.0)]
    };
    assert_eq!(run(0.0), [0; 3]);
    // n/4, n/4 and n/8, each within 5 standard deviations
    for (got, want) in run(1.0).into_iter().zip([2000usize, 2000, 1000]) {
        assert!(got.abs_diff(want) < 200, "{got} is not about {want}");
    }
}

#[test]
fn eigen_attacks() {
    let mut d = Draws::new(seed(4)).unwrap();
    for n in [1usize, 2, 3, 17, 60] {
        for kind in 0..6 {
            let mut a = vec![0.0; n * n];
            for i in 0..n {
                for j in 0..=i {
                    let z = d.normal().unwrap();
                    let v = match kind {
                        0 => z,
                        1 => z * 10f64.powi(-((i + j) as i32 % 40) * 4),
                        2 => 1.0,
                        3 => z * 1e300,
                        4 => z * 1e-310,
                        _ => (i == j || i == j + 1) as u8 as f64,
                    };
                    a[i * n + j] = v;
                    a[j * n + i] = v;
                }
            }
            let e = sym_eig(n, &a, &mut never).unwrap();
            let big = a.iter().fold(f64::MIN_POSITIVE, |m, v| v.abs().max(m));
            assert!(e.values.windows(2).all(|w| w[0] <= w[1]));
            for i in 0..n {
                for j in 0..n {
                    let (vi, vj) = (&e.vectors[i * n..(i + 1) * n], &e.vectors[j * n..(j + 1) * n]);
                    let dot: f64 = vi.iter().zip(vj).map(|(a, b)| a * b).sum();
                    assert!((dot - (i == j) as u8 as f64).abs() < 1e-13 * n as f64);
                    let residual: f64 = (0..n).map(|k| a[j * n + k] / big * vi[k]).sum::<f64>() - e.values[i] / big * vi[j];
                    assert!(residual.abs() < 1e-14 * (n * n) as f64, "n {n} kind {kind}: {residual:e}");
                }
            }
        }
    }
}

/// Known behaviour (entry): the 10-D sphere from sigma 0.5 to 1e-10 in about 1500 to 2000 evaluations.
#[test]
fn sphere_and_rosenbrock() {
    let median = |f: fn(&[f64]) -> f64, x0: f64, target| {
        let mut e: Vec<u64> = (0..21)
            .map(|s| {
                let limits = Limits { target: Some(target), ..Limits::default() };
                let o = CmaOptions { limits, ..CmaOptions::default() };
                let r = minimize_cma(&[x0; 10], 0.5, &[-INF; 10], &[INF; 10], &o, seed(s), &mut batch(10, f), &mut never).unwrap();
                if r.f <= target { r.evals } else { u64::MAX }
            })
            .collect();
        e.sort();
        e[10]
    };
    assert!((1500..=2000).contains(&median(sphere, 1.0, 1e-10)));
    let rosenbrock = |x: &[f64]| x.windows(2).map(|w| 100.0 * (w[1] - w[0] * w[0]).powi(2) + (1.0 - w[0]).powi(2)).sum();
    assert!(median(rosenbrock, 0.0, 1e-8) < 8000);
}

/// The defaults SPEC.md names: budgets with an objective that always improves, and Stall with one that never does.
#[test]
fn defaults() {
    let k = std::cell::Cell::new(0u64);
    let next = || {
        k.set(k.get() + 1);
        -(k.get() as f64)
    };
    let falling = &mut batch(1, |_| next()) as &mut Batch;
    let (x, l, u) = ([0.0], [-1.0], [1.0]);
    let o = CmaOptions { lambda: Some(3), tol_fun: 0.0, tol_x: Some(0.0), restarts: Restarts::Ipop { max_restarts: 99 }, bounds: BoundMode::Reflect, ..CmaOptions::default() };
    let s = minimize_cma(&x, 1.0, &l, &u, &o, seed(1), falling, &mut never).unwrap();
    let last = s.runs.last().unwrap().lambda as u64;
    assert!(s.stops.contains(&Stop::MaxEvals) && s.evals <= 10_000 && s.evals + last > 10_000);
    let s = minimize_pso(None, &l, &u, &PsoOptions::default(), seed(1), falling, &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::MaxGenerations], 200 * 40));
    let s = minimize_ga(None, &l, &u, &GaOptions::default(), seed(1), falling, None, &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::MaxGenerations], 50 + 99 * 47));
    let s = minimize_sa(&x, &l, &u, &SaOptions { reanneal: 0, ..SaOptions::default() }, seed(1), falling, &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::MaxEvals], 3000));
    let mut perm = |_: &[u32], v: &mut [f64]| v.fill_with(next);
    let s = ga_permutation(1, None, &PermOptions::default(), seed(1), &mut perm, &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::MaxGenerations], 50 + 99 * 47));

    let flat = &mut batch(1, |_| 7.0) as &mut Batch;
    let s = minimize_pso(None, &l, &u, &PsoOptions::default(), seed(1), flat, &mut never).unwrap();
    assert_eq!((s.stops, s.generations), (vec![Stop::Stall], 21));
    let s = minimize_ga(None, &l, &u, &GaOptions::default(), seed(1), flat, None, &mut never).unwrap();
    assert_eq!((s.stops, s.generations), (vec![Stop::Stall], 51));
    let s = minimize_sa(&x, &l, &u, &SaOptions::default(), seed(1), flat, &mut never).unwrap();
    assert_eq!((s.stops, s.generations), (vec![Stop::Stall], 501));

    let (p, g, a, m) = (PsoOptions::default(), GaOptions::default(), SaOptions::default(), PermOptions::default());
    assert_eq!([p.tol, g.tol, a.tol, m.tol], [1e-6; 4]);
    assert_eq!((p.inertia, p.c1, p.c2, p.topology), (0.7298, 1.49618, 1.49618, Topology::Adaptive));
    assert_eq!((g.selection, g.crossover, g.mutation), (Selection::Tournament(2), Crossover::Sbx(15.0), Mutation::Polynomial(20.0)));
    assert_eq!((g.crossover_fraction, g.integer_power, g.stall, m.stall), (0.8, 4.0, 50, 50));
    assert_eq!((m.crossover_fraction, m.mutation_probability, m.mutation), (0.8, 0.2, PermMutation::Inversion));
    assert_eq!((a.reanneal, a.chains, a.step_temperature, a.schedule), (100, 1, 1.0, Schedule::Fast));
    assert_eq!(Polish::default(), Polish { step: 0.01, tol: 1e-9, max_evals: 100_000 });
    assert_eq!(Limits::default().table_rows, 10_000);
    let c = CmaOptions::default();
    assert_eq!((c.active, c.diagonal, c.tol_fun, c.bounds, c.restarts), (true, None, 1e-12, BoundMode::Penalty, Restarts::None));
}

#[test]
fn diagonal_above_200() {
    let run = |n: usize, diagonal| {
        let limits = Limits { max_generations: Some(2), ..Limits::default() };
        let o = CmaOptions { diagonal, limits, ..CmaOptions::default() };
        minimize_cma(&vec![1.0; n], 0.5, &vec![-INF; n], &vec![INF; n], &o, seed(1), &mut batch(n, sphere), &mut never).unwrap()
    };
    assert_eq!(run(200, None), run(200, Some(false)));
    assert_eq!(run(201, None), run(201, Some(true)));
    assert_ne!(run(201, None), run(201, Some(false)));
}

/// TolXUp looks at the longest axis: it holds from the first generation on in which sigma sqrt(lmax) is above 1e4 times
/// its start, lmax being the largest eigenvalue of the C that the generation was sampled from.
#[test]
fn tol_x_up_uses_the_longest_axis() {
    let p = CmaParams::new(2, 6, true, false).unwrap();
    let mut c = Cma::new(p, false, &[0.0; 2], 1e-6, None).unwrap();
    let mut d = Draws::new(seed(1)).unwrap();
    let mut between = 0;
    loop {
        let axes = sym_eig(2, c.cov(), &mut never).unwrap().values;
        c.ask(&mut d, &mut never).unwrap();
        let v: Vec<f64> = c.samples().chunks(2).map(|x| x[0]).collect();
        c.tell(&v, &mut never).unwrap();
        let up = c.sigma() * axes[1].sqrt() > 1e-2;
        assert_eq!(c.stops(0.0, 0.0).contains(&Stop::TolXUp), up, "generation {}", c.generation());
        between += (up && c.sigma() * axes[0].sqrt() < 1e-2) as u32;
        if c.sigma() * axes[0].sqrt() > 1e-2 {
            break;
        }
    }
    assert!(between > 0);
}

/// The points of the compass search by hand: units 4 and 1 (no bounds), step 1/4, move, halve.
#[test]
fn compass_steps() {
    let polish = Some(Polish { step: 0.25, tol: 0.1, max_evals: 12 });
    let o = CmaOptions { limits: Limits { polish, ..limited(1) }, ..CmaOptions::default() };
    let mut seen = Vec::new();
    let mut f = |p: &[f64], v: &mut [f64]| {
        seen.extend_from_slice(p);
        batch(2, |x| (x[0] - 4.625).abs() + x[1].abs())(p, v)
    };
    let s = minimize_cma(&[4.0, 0.0], 1.0, &[-INF; 2], &[INF; 2], &o, seed(1), &mut f, &mut never).unwrap();
    let want = [
        [4.0, 0.0], [5.0, 0.0], [3.0, 0.0], [4.0, 0.25], [4.0, -0.25], // moves to 5
        [6.0, 0.0], [4.0, 0.0], [5.0, 0.25], [5.0, -0.25], // no better: half steps
        [5.5, 0.0], [4.5, 0.0], [5.0, 0.125], [5.0, -0.125], // moves to 4.5
    ];
    assert_eq!(seen, want.concat());
    assert_eq!((s.x, s.f, s.evals, s.stops), (vec![4.5, 0.0], 0.125, 13, vec![Stop::MaxEvals]));
    assert_eq!(s.polish, Some(Polished { name: "compass search", evals: 12, before: 0.625 }));
}

fn ending(k: u64, evals: u64, target: Option<f64>) -> Limits {
    Limits { max_evals: Some(evals), max_generations: Some(k), target, ..Limits::default() }
}

/// Reasons that hold in the same generation are all named; counts by hand.
#[test]
fn all_reasons() {
    let f = &mut batch(1, |_| 1.0) as &mut Batch;
    let all = [Stop::Target, Stop::Stall, Stop::MaxEvals, Stop::MaxGenerations];
    // 4 generations of 5; one more needs 25
    let o = |evals, target| PsoOptions { swarm: 5, stall: 3, limits: ending(4, evals, target), ..PsoOptions::default() };
    let mut pso = |evals, target| minimize_pso(None, &[0.0], &[1.0], &o(evals, target), seed(1), f, &mut never).unwrap();
    let s = pso(24, Some(1.0));
    assert_eq!((s.evals, s.stops, s.generations), (5, vec![Stop::Target], 1));
    let s = pso(24, None);
    assert_eq!((s.evals, s.stops, s.generations), (20, all[1..].to_vec(), 4));
    assert_eq!(pso(25, None).stops, [Stop::Stall, Stop::MaxGenerations]);
    // 10 + 3 times 9; one more needs 46
    let o = |evals, target| GaOptions { population: Some(10), stall: 3, limits: ending(4, evals, target), ..GaOptions::default() };
    let mut ga = |evals, target| minimize_ga(None, &[0.0], &[1.0], &o(evals, target), seed(1), f, None, &mut never).unwrap();
    assert_eq!(ga(45, Some(1.0)).evals, 10);
    let s = ga(45, None);
    assert_eq!((s.evals, s.stops), (37, all[1..].to_vec()));
    assert_eq!(ga(46, None).stops, [Stop::Stall, Stop::MaxGenerations]);
    let o = |evals, target| PermOptions { population: Some(10), stall: 3, limits: ending(4, evals, target), ..PermOptions::default() };
    let perm = |evals, target| ga_permutation(3, None, &o(evals, target), seed(1), &mut |_, v| v.fill(1.0), &mut never).unwrap();
    let s = perm(45, Some(1.0));
    assert_eq!((s.evals, s.stops), (10, vec![Stop::Target]));
    let s = perm(45, None);
    assert_eq!((s.evals, s.stops), (37, all[1..].to_vec()));
    assert_eq!(perm(46, None).stops, [Stop::Stall, Stop::MaxGenerations]);
    // the start, 4 generations of 2; a value that falls to the target in the last generation
    let mut left = 9;
    let mut falling = |_: &[f64], v: &mut [f64]| {
        left -= v.len() as i32;
        v.fill(if left > 0 { 1.0 } else { 0.9999999 })
    };
    let o = SaOptions { chains: 2, temperature: Some(1.0), stall: Some(3), limits: ending(4, 10, Some(0.9999999)), ..SaOptions::default() };
    let s = minimize_sa(&[0.5], &[0.0], &[1.0], &o, seed(1), &mut falling, &mut never).unwrap();
    assert_eq!((s.evals, s.stops), (9, all.to_vec()));
}

/// Bounds of integers that are no integers: exactly the integers inside are used.
#[test]
fn integers_inside_the_bounds() {
    let mut seen = std::collections::BTreeSet::new();
    let mut f = |p: &[f64], v: &mut [f64]| {
        seen.extend(p.iter().map(|x| (x * 10.0) as i64));
        v.fill(1.0)
    };
    let o = GaOptions { integer: vec![true], ..GaOptions::default() };
    minimize_ga(None, &[-2.5], &[1.75], &o, seed(1), &mut f, None, &mut never).unwrap();
    assert_eq!(seen.into_iter().collect::<Vec<_>>(), [-20, -10, 0, 10]);
}

/// A start that meets the target is the only point evaluated.
#[test]
fn start_at_target() {
    let limits = Limits { target: Some(1.0), ..Limits::default() };
    let f = &mut batch(1, sphere) as &mut Batch;
    let o = CmaOptions { limits: limits.clone(), restarts: Restarts::Ipop { max_restarts: 3 }, ..CmaOptions::default() };
    let a = minimize_cma(&[0.3], 0.5, &[-1.0], &[1.0], &o, seed(1), f, &mut never).unwrap();
    let b = minimize_sa(&[0.3], &[-1.0], &[1.0], &SaOptions { limits, ..SaOptions::default() }, seed(1), f, &mut never).unwrap();
    for s in [a, b] {
        assert_eq!((s.x, s.f, s.evals, s.generations, s.table, s.stops), (vec![0.3], 0.09, 1, 0, vec![], vec![Stop::Target]));
    }
}

/// The automatic temperature of increases near the end of the range of f64: 1.5e308/ln(1.25) is beyond it, 1e307/ln(1.25) is not.
#[test]
fn huge_increases() {
    for (up, want) in [(1.5e308, f64::MAX), (1e307, 4.4814201177245494e307)] {
        let o = SaOptions { limits: Limits { max_generations: Some(1), ..Limits::default() }, ..SaOptions::default() };
        let f = &mut batch(1, |x| if x[0] == 0.5 { 0.0 } else { up }) as &mut Batch;
        let s = minimize_sa(&[0.5], &[0.0], &[1.0], &o, seed(1), f, &mut never).unwrap();
        assert!((s.table[0].spread / want - 1.0).abs() < 1e-14, "{:e}", s.table[0].spread);
    }
}

/// Annealing draws its acceptance uniforms after the evaluation (SPEC.md 2 and 6).  A restart without draws keeps the reasons.
#[test]
fn draws_run_out_late() {
    let f = &mut batch(1, |x| (x[0] - 0.3) * (x[0] - 0.3)) as &mut Batch;
    for (uniforms, evals) in [(&[][..], 2), (&[0.1, 0.2, 0.3], 5)] {
        let source = DrawSource::Supplied { uniforms, normals: &[0.5; 50] };
        let o = SaOptions { temperature: Some(1.0), ..SaOptions::default() };
        let s = minimize_sa(&[0.4], &[-2.0], &[3.0], &o, source, f, &mut never).unwrap();
        assert_eq!((s.evals, s.generations, s.table.len(), s.stops), (evals, evals - 1, evals as usize - 1, vec![Stop::DrawsExhausted]));
    }
    let z = supplied(100, 1);
    let o = CmaOptions { restarts: Restarts::Ipop { max_restarts: 3 }, ..CmaOptions::default() };
    let source = DrawSource::Supplied { uniforms: &[], normals: &z };
    let s = minimize_cma(&[0.4], 0.5, &[-1.0], &[1.5], &o, source, &mut batch(1, |_| 1.0), &mut never).unwrap();
    assert_eq!((s.stops, s.evals), (vec![Stop::TolFun, Stop::EqualFunValues, Stop::DrawsExhausted], 73));
}

/// One run of each method with 3 generations and a polish.
fn polished(which: usize, f: &mut Batch, cancel: &mut Cancel) -> Solution {
    let limits = Limits { max_generations: Some(3), polish: Some(Polish::default()), ..Limits::default() };
    let (x, lo, hi) = ([0.5; 2], [-1.0; 2], [1.0; 2]);
    match which {
        0 => minimize_cma(&x, 0.3, &lo, &hi, &CmaOptions { limits, ..CmaOptions::default() }, seed(1), f, cancel),
        1 => minimize_pso(Some(&x), &lo, &hi, &PsoOptions { limits, ..PsoOptions::default() }, seed(1), f, cancel),
        2 => minimize_ga(Some(&x), &lo, &hi, &GaOptions { limits, ..GaOptions::default() }, seed(1), f, None, cancel),
        _ => minimize_sa(&x, &lo, &hi, &SaOptions { limits, ..SaOptions::default() }, seed(1), f, cancel),
    }
    .unwrap()
}

/// A `cancel` that answers true once ends the call, polish included; a cancelled polish is reported.
#[test]
fn cancel_and_polish() {
    let f = &mut batch(2, sphere) as &mut Batch;
    for which in 0..4 {
        // the calls of `cancel` up to the end of the polish, and the evaluations of its first step
        let mut calls = 0;
        let whole = polished(which, f, &mut || {
            calls += 1;
            false
        });
        assert_eq!(whole.stops, [Stop::MaxGenerations]);
        assert!(whole.polish.unwrap().evals > 100);
        for at in 1..=calls {
            let (mut k, mut evals) = (0, 0u64);
            let mut counted = |p: &[f64], v: &mut [f64]| {
                evals += v.len() as u64;
                batch(2, sphere)(p, v)
            };
            let s = polished(which, &mut counted, &mut || {
                k += 1;
                k == at
            });
            assert_eq!((k, s.evals), (at, evals), "method {which}: asked again, or evaluated after call {at}");
            assert_eq!(s.stops.last(), Some(&Stop::Cancelled), "method {which}, call {at}");
            if s.stops.len() == 1 {
                assert_eq!(s.polish, None);
            }
        }
        let s = polished(which, f, &mut || {
            calls -= 1;
            calls == 0
        });
        assert_eq!(s.stops, [Stop::MaxGenerations, Stop::Cancelled]);
        assert!(s.polish.unwrap().evals > 100);
    }
}

/// Long generations ask `cancel` inside: true from the third call on ends each of these runs
/// before a second generation is evaluated.
#[test]
fn cancel_inside_a_generation() {
    let mut calls = 0;
    let third = &mut || {
        calls += 1;
        calls % 3 == 0
    };
    let evals = std::cell::Cell::new(0u64);
    let f = &mut |_: &[f64], v: &mut [f64]| {
        evals.set(evals.get() + v.len() as u64);
        v.fill_with(|| -(evals.get() as f64))
    };
    let stopped = |s: Solution, evals| assert_eq!((s.stops, s.evals, s.generations), (vec![Stop::Cancelled], evals, 1));
    // about 2^22 informants
    let o = PsoOptions { swarm: 4096, ..PsoOptions::default() };
    stopped(minimize_pso(None, &[0.0], &[1.0], &o, seed(1), f, third).unwrap(), 4096);
    // many tournaments, then many coordinates
    let (l, u) = (vec![0.0; 5000], vec![1.0; 5000]);
    for (n, size, k) in [(1, 2048, 1000), (5000, 40, 1)] {
        let o = GaOptions { population: Some(size), selection: Selection::Tournament(k), ..GaOptions::default() };
        stopped(minimize_ga(None, &l[..n], &u[..n], &o, seed(1), f, None, third).unwrap(), size as u64);
        let o = PermOptions { population: Some(size), selection: Selection::Tournament(k), ..PermOptions::default() };
        let s = ga_permutation(n, None, &o, seed(1), &mut |_, v| v.fill(1.0), third).unwrap();
        assert_eq!((s.stops, s.evals), (vec![Stop::Cancelled], size as u64));
    }
    // one member's informants or tournament, longer than 2^20 draws
    let o = GaOptions { population: Some(2), selection: Selection::Tournament(1 << 30), ..GaOptions::default() };
    stopped(minimize_ga(None, &[0.0], &[1.0], &o, seed(1), f, None, third).unwrap(), 2);
    // the first of three re-annealings: the start and one candidate per chain are evaluated
    let o = SaOptions { chains: 3, reanneal: 1, temperature: Some(1.0), ..SaOptions::default() };
    stopped(minimize_sa(&[0.5; 4], &[0.0; 4], &[1.0; 4], &o, seed(1), f, third).unwrap(), 4);

    // eigenvectors: once per reflector when it is made and once when it is applied
    let mut k = 0;
    let a: Vec<f64> = (0..2500).map(|i| if i % 51 == 0 { i as f64 } else { 1e-9 * (i % 50 * (i / 50) % 7) as f64 }).collect();
    sym_eig(50, &a, &mut || { k += 1; false }).unwrap();
    // 200 with the QL sweeps; 154 if the second pass did not ask, 220 with a poor shift
    assert!((181..=210).contains(&k), "{k}");
}

/// The bare iteration: sampling asks too, and a cancelled `tell` leaves everything as it was.
#[test]
fn cancel_ask_and_tell() {
    let n = 256;
    let calls = |lambda| {
        let mut c = Cma::new(CmaParams::new(n, lambda, true, false).unwrap(), false, &[1.0; 256], 0.5, None).unwrap();
        let mut k = 0;
        c.ask(&mut Draws::new(seed(1)).unwrap(), &mut || { k += 1; false }).unwrap();
        (k, c)
    };
    // 64 samples of 2^16 products
    let (k, mut c) = calls(64);
    assert_eq!(k, calls(2).0 + 4);
    let v: Vec<f64> = c.samples().chunks(n).map(sphere).collect();
    let before = c.clone();
    assert_eq!(c.tell(&v, &mut || true), Err(Error::Cancelled));
    assert_eq!((c.generation(), c.sigma(), c.mean(), c.cov()), (0, 0.5, before.mean(), before.cov()));
    assert_eq!((c.p_sigma(), c.p_c()), (before.p_sigma(), before.p_c()));
    c.tell(&v, &mut never).unwrap();
    let mut other = before;
    other.tell(&v, &mut never).unwrap();
    assert_eq!((c.generation(), c.sigma(), c.mean(), c.cov()), (1, other.sigma(), other.mean(), other.cov()));

    // a whole run whose `cancel` answers true once, in the first update: the generation counts, sigma has not moved
    let seen = std::cell::Cell::new(false);
    let mut f = |p: &[f64], v: &mut [f64]| {
        seen.set(v.len() > 1);
        batch(n, sphere)(p, v)
    };
    let o = CmaOptions { lambda: Some(64), diagonal: Some(false), ..CmaOptions::default() };
    let s = minimize_cma(&[1.0; 256], 0.5, &[-INF; 256], &[INF; 256], &o, seed(1), &mut f, &mut || seen.replace(false)).unwrap();
    assert_eq!((s.stops, s.evals, s.generations, s.table.len()), (vec![Stop::Cancelled], 65, 1, 1));
    assert_eq!((s.table[0].spread, s.mean), (0.5, vec![1.0; 256]));
}

/// `Cma::new` refuses every parameter outside the ranges of SPEC.md section 3, and takes all of `CmaParams::new`.
#[test]
fn parameters_are_checked() {
    let (inf, nan) = (INF, f64::NAN);
    let good = CmaParams::new(3, 7, true, false).unwrap();
    let new = |p: CmaParams| Cma::new(p, false, &[1.0, 2.0, 3.0], 0.5, None).map(|_| ());
    let refused = |what, change: &dyn Fn(&mut CmaParams)| {
        let mut p = good.clone();
        change(&mut p);
        assert_eq!(new(p), Err(Error::BadOption(what)));
    };
    for v in [nan, inf, -inf, -0.1, 0.0, 1.0 + 1e-15] {
        refused("c_sigma", &|p| p.c_sigma = v);
        refused("c_c", &|p| p.c_c = v);
    }
    for v in [nan, inf, -1.0, 0.0] {
        refused("d_sigma", &|p| p.d_sigma = v);
    }
    for v in [nan, inf, -1e-9, 1.1] {
        refused("c_1", &|p| p.c_1 = v);
        refused("c_mu", &|p| p.c_mu = v);
    }
    refused("c_mu", &|p| p.c_mu = 1.0 - p.c_1 + 1e-9);
    for v in [nan, inf, -inf, 0.0, -0.1, good.weights[0] + 1e-6] {
        refused("positive weights", &|p| p.weights[0] = v);
    }
    for factor in [3.0, 0.5] {
        refused("positive weights", &|p| p.weights.iter_mut().for_each(|w| *w *= factor));
    }
    // the sum stays 1, but the third weight is 0 or negative
    for v in [0.0, -0.1] {
        refused("positive weights", &|p| (p.weights[0], p.weights[2]) = (p.weights[0] + p.weights[2] - v, v));
    }
    for v in [nan, inf, -inf, 1e-3] {
        refused("negative weights", &|p| p.weights[6] = v);
    }
    // the limit (53) of the tutorial, that C stays positive definite: n c_mu sum |w_i| <= 1 - c_1 - c_mu over the negative ones
    let taken = -good.weights[good.mu..].iter().sum::<f64>() * 3.0 * good.c_mu;
    let room = (1.0 - good.c_1 - good.c_mu) / taken;
    refused("negative weights", &|p| p.weights[3..].iter_mut().for_each(|w| *w *= room * 1.0001));
    let mut p = good.clone();
    p.weights[3..].iter_mut().for_each(|w| *w *= room * 0.9999);
    assert_eq!(new(p), Ok(()));
    for v in [nan, inf, 1.0, good.mu_eff + 1e-6] {
        refused("mu_eff", &|p| p.mu_eff = v);
    }
    for v in [nan, inf, 0.0, -good.chi_n, 1.011 * good.chi_n, 0.989 * good.chi_n] {
        refused("chi_n", &|p| p.chi_n = v);
    }
    assert_eq!(good.eig_gap, 1);
    for v in [0, 2, u64::MAX] {
        refused("eig_gap", &|p| p.eig_gap = v);
    }
    // the ends of the ranges are allowed
    let mut p = good.clone();
    (p.c_sigma, p.c_c, p.c_1, p.c_mu, p.chi_n) = (1.0, 1.0, 1.0, 0.0, 1.009 * p.chi_n);
    assert_eq!(new(p), Ok(()));
    let mut p = good;
    (p.c_1, p.c_mu, p.eig_gap) = (0.0, 0.0, u64::MAX);
    assert_eq!(new(p), Ok(()));
    for n in [1, 2, 3, 5, 10, 40, 200, 1000, 100_000] {
        for lambda in [2, 3, 4, 5, 7, 30, 1001, (1 << 22) / n] {
            for (active, diagonal) in [(true, false), (true, true), (false, true)] {
                if lambda * n <= 1 << 22 && (diagonal || n <= 200) && (lambda * n < 1 << 21 || n == 1) {
                    let p = CmaParams::new(n, lambda, active, diagonal).unwrap();
                    let made = Cma::new(p, diagonal, &vec![0.0; n], 1.0, None);
                    assert!(made.is_ok(), "{n} {lambda} {active} {diagonal}: {:?}", made.err());
                }
            }
        }
    }
}

/// A variance beyond the range of f64 is a NumericalFailure of the generation that made it.
#[test]
fn infinite_variance() {
    let mut c = Cma::new(CmaParams::new(2, 6, true, true).unwrap(), true, &[0.0; 2], 1e-160, Some(&[1.3e154, 1.0])).unwrap();
    let mut draws = Draws::new(seed(1)).unwrap();
    while c.cov()[0].is_finite() {
        assert!(!c.stops(0.0, 0.0).contains(&Stop::NumericalFailure));
        c.ask(&mut draws, &mut never).unwrap();
        let v: Vec<f64> = c.samples().chunks(2).map(|x| x[0]).collect();
        c.tell(&v, &mut never).unwrap();
        assert!(c.generation() < 100);
    }
    assert_eq!(c.stops(0.0, 0.0), [Stop::NumericalFailure]);
    assert_eq!(c.ask(&mut draws, &mut never), Err(Stop::NumericalFailure));
}

/// Integer steps of the polish, by hand: a length that failed is not tried again, but two lengths clipped to the same points are.
#[test]
fn integer_polish_steps() {
    let polish = Some(Polish { step: 1.0, tol: 1e-9, max_evals: 400 });
    let limits = Limits { polish, max_generations: Some(1), ..Limits::default() };
    let o = GaOptions { population: Some(2), elite: Some(1), integer: vec![true], limits, ..GaOptions::default() };
    let mut seen = Vec::new();
    let mut f = |p: &[f64], v: &mut [f64]| {
        seen.push(p.to_vec());
        batch(1, |x| x[0].abs())(p, v)
    };
    let s = minimize_ga(Some(&[0.0]), &[-2.0], &[1.0], &o, seed(1), &mut f, None, &mut never).unwrap();
    assert_eq!(seen[1..], [[1.0, -2.0], [1.0, -2.0], [1.0, -1.0]]);
    assert_eq!((s.x, s.f, s.polish.unwrap().evals), (vec![0.0], 0.0, 6));
}

/// Optimum 262 by enumeration of the 256 subsets.  Before round 5 the mutation left a 0/1 variable as it was,
/// and this run ended by Stall at 247.
#[test]
fn knapsack_with_defaults() {
    let (weight, value, most, best) = instance(8, 5022, KNAPSACK_8);
    assert_eq!((most, best), (165.0, 262.0));
    let o = GaOptions { integer: vec![true; 8], ..GaOptions::default() };
    let mut con = batch(8, |x| total(x, &weight) - most);
    let r = minimize_ga(None, &[0.0; 8], &[1.0; 8], &o, seed(22), &mut batch(8, |x| -total(x, &value)), Some(&mut con), &mut never).unwrap();
    assert_eq!((r.f, r.violation), (-262.0, 0.0));
}

/// A population that is one single point, on bounds in every coordinate, still reaches every point: only mutation can do it.
#[test]
fn a_uniform_population_leaves_its_bounds() {
    let (size, n) = (10, 3);
    let run = |first: f64, hi: f64, whole: bool, mutation, goal: &[f64], tol: f64| {
        let mut us = vec![first; size * n];
        us.extend(supplied_uniforms(200_000, 7));
        let limits = Limits { target: Some(tol), max_generations: Some(2000), ..Limits::default() };
        let integer = if whole { vec![true; n] } else { vec![] };
        let o = GaOptions { population: Some(size), integer, mutation, stall: 3000, limits, ..GaOptions::default() };
        // the start, then nothing but "right" or "wrong" for integers
        let far = |x: &[f64]| x.iter().zip(goal).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
        let mut f = batch(n, |x| if whole { (far(x) > 0.0) as u8 as f64 } else { far(x) });
        let lists = DrawSource::Supplied { uniforms: &us, normals: &[] };
        let x0 = vec![if first == 0.0 { 0.0 } else { hi }; n];
        let r = minimize_ga(Some(&x0), &vec![0.0; n], &vec![hi; n], &o, lists, &mut f, None, &mut never).unwrap();
        assert_eq!(r.stops, [Stop::Target], "from {first} to {goal:?}, {mutation:?}");
    };
    // 1 - 2^-53 draws the largest integer
    for first in [0.0, 1.0 - f64::EPSILON / 2.0] {
        for hi in [1u32, 2] {
            let m = hi + 1;
            for k in 0..m.pow(3) {
                let goal = [k % m, k / m % m, k / m / m].map(f64::from);
                run(first, hi as f64, true, Mutation::Polynomial(20.0), &goal, 0.0);
            }
        }
    }
    // real coordinates: the start is x0 for all members but for the rounding of the draw
    for mutation in [Mutation::Polynomial(20.0), Mutation::Power(4.0)] {
        run(0.0, 1.0, false, mutation, &[0.3, 0.5, 0.8], 0.01);
    }
}

fn supplied_uniforms(count: usize, s: u64) -> Vec<f64> {
    let mut d = Draws::new(seed(s)).unwrap();
    (0..count).map(|_| d.uniform().unwrap()).collect()
}
